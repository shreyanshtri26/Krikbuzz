import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { attachDatabasePool } from '@neon/functions';
import { upgradeWebSocket } from '@neon/functions/hono';
import bcrypt from 'bcryptjs';
import webpush from 'web-push';
import { z } from 'zod';
import { pool, checkDbHealth } from './infra/db/pool.js';
import { withTx } from './infra/db/tx.js';
import { createFanUser, findUserByEmail, findUserById } from './infra/repos/users.js';
import {
  formatBallWire,
  getBallsSince,
  getAllInningsScores,
  getMatchById,
  getOverStatus,
  listMatches,
} from './infra/repos/balls.js';
import { getLeaderboard, getRecentOverResults, getUserPredictions } from './infra/repos/predictions.js';
import { insertChatMessage, listRecentChat } from './infra/repos/chat.js';
import { getInningsSummaries, upsertCommentary, upsertInningsSummary } from './infra/repos/commentary.js';
import { matchTools } from './infra/llm/tools.js';
import {
  answerMatchQuestion,
  generateCommentaryLine,
  generateInningsHighlights,
  llmBreaker,
  moderateMessage,
} from './infra/llm/index.js';
import { templateCommentary } from './domain/ask-validator.js';
import { overOf } from './domain/overs.js';
import { signToken, verifyToken } from './http/middleware/auth.js';
import { checkSlidingWindow } from './http/middleware/rateLimit.js';
import { simulateOneBallDetailed } from './workers/simulator.js';
import { scoreOverIfReady } from './workers/overScorer.js';
import { getMetricsSnapshot, scaleMetrics } from './infra/metrics.js';
import { config } from './config.js';

// Prevent idle Postgres disconnects from crashing Neon Function isolates
attachDatabasePool(pool);

let pushConfigured = false;
if (config.vapidPublicKey && config.vapidPrivateKey) {
  try {
    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
    pushConfigured = true;
  } catch (err) {
    console.warn('[push] VAPID setup failed:', (err as Error).message);
  }
}

// ============================================================
// Shared Per-Isolate Room Hub (Single-Flight Replay + 1 Poll/Room)
// Prevents 50+ concurrent WS clients from exhausting Postgres pool!
// ============================================================
interface NeonWs {
  send(data: string): void;
  readyState: number;
}

interface RoomState {
  matchId: string;
  sockets: Set<NeonWs>;
  cachedBalls: Array<{ seq: number; raw: string }>;
  maxSeq: number;
  lastChatId: number;
  lastLoadedAt: number;
  inFlightLoad: Promise<void> | null;
  pollTimer: ReturnType<typeof setInterval> | null;
  pingTimer: ReturnType<typeof setInterval> | null;
  simTimer: ReturnType<typeof setInterval> | null;
  simBusy: boolean;
}

const rooms = new Map<string, RoomState>();
const socketLastSeq = new WeakMap<NeonWs, number>();
const CACHE_TTL_MS = 1200;
const POLL_INTERVAL_MS = 200;
const HEARTBEAT_MS = 25_000;
const DEMO_SIM_INTERVAL_MS = 2500;

function sendBallOnce(ws: NeonWs, seq: number, raw: string): boolean {
  const prev = socketLastSeq.get(ws) ?? 0;
  if (seq <= prev) return false;
  if (ws.readyState !== 1) return false;
  socketLastSeq.set(ws, seq);
  ws.send(raw);
  return true;
}

function broadcastBall(room: RoomState, seq: number, raw: string): void {
  for (const ws of room.sockets) {
    try {
      sendBallOnce(ws, seq, raw);
    } catch {
      room.sockets.delete(ws);
    }
  }
}

function broadcast(room: RoomState, raw: string): void {
  for (const ws of room.sockets) {
    try {
      if (ws.readyState === 1) ws.send(raw);
    } catch {
      room.sockets.delete(ws);
    }
  }
}

function getOrCreateRoom(matchId: string): RoomState {
  let room = rooms.get(matchId);
  if (room) return room;

  room = {
    matchId,
    sockets: new Set(),
    cachedBalls: [],
    maxSeq: 0,
    lastChatId: 0,
    lastLoadedAt: 0,
    inFlightLoad: null,
    pollTimer: null,
    pingTimer: null,
    simTimer: null,
    simBusy: false,
  };
  rooms.set(matchId, room);
  return room;
}

async function ensureRoomCacheLoaded(room: RoomState): Promise<void> {
  if (Date.now() - room.lastLoadedAt < CACHE_TTL_MS && room.cachedBalls.length > 0) {
    return;
  }
  if (room.inFlightLoad) {
    return room.inFlightLoad;
  }

  room.inFlightLoad = (async () => {
    try {
      const [match, rows, chats] = await Promise.all([
        getMatchById(room.matchId),
        getBallsSince(room.matchId, 0, 5000),
        listRecentChat(room.matchId, 1),
      ]);
      room.cachedBalls = rows.map((r) => ({
        seq: r.seq,
        raw: JSON.stringify(formatBallWire(r, match?.score_snapshot)),
      }));
      room.maxSeq = rows.length > 0 ? rows[rows.length - 1].seq : 0;
      room.lastChatId = chats.length > 0 ? Number(chats[chats.length - 1].id) : 0;
      room.lastLoadedAt = Date.now();
    } finally {
      room.inFlightLoad = null;
    }
  })();

  return room.inFlightLoad;
}

async function sendWicketPush(matchId: string, batter: string, bowler: string, dismissal?: string | null) {
  if (!pushConfigured) return;
  try {
    const res = await pool.query<{ endpoint: string; keys: { p256dh: string; auth: string } }>(
      `SELECT endpoint, keys FROM push_subscriptions WHERE match_id = $1 OR match_id IS NULL`,
      [matchId],
    );
    const notif = JSON.stringify({
      title: 'WICKET! Krikbuzz Live',
      body: `${batter} dismissed (${dismissal ?? 'out'}) off ${bowler}`,
      matchId,
    });
    for (const row of res.rows) {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: row.keys }, notif);
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 410 || statusCode === 404) {
          await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [row.endpoint]);
        }
      }
    }
  } catch {
    // non-blocking push best effort
  }
}

async function processSimulatedBallSideEffects(
  room: RoomState | undefined,
  matchId: string,
  sim: NonNullable<Awaited<ReturnType<typeof simulateOneBallDetailed>>>,
) {
  const { wire, isOverComplete, isInningsEnd, result } = sim;
  const rawBall = JSON.stringify(wire);

  // Immediately broadcast ball to every socket in this isolate BEFORE slow LLM call
  if (room) {
    if (sim.didReset) {
      room.cachedBalls = [];
      broadcast(room, JSON.stringify({ type: 'reset', matchId }));
    } else if (room.cachedBalls.length > 0) {
      // Defensive guard: if innings/over jumped backwards relative to cached tail, wipe stale match balls
      try {
        const lastCached = JSON.parse(room.cachedBalls[room.cachedBalls.length - 1].raw) as {
          innings?: number;
          over?: number;
        };
        if (
          (lastCached.innings ?? 1) > wire.innings ||
          ((lastCached.innings ?? 1) === wire.innings && (lastCached.over ?? 1) > wire.over)
        ) {
          room.cachedBalls = [];
          broadcast(room, JSON.stringify({ type: 'reset', matchId }));
        }
      } catch {
        // ignore parse error
      }
    }
    room.cachedBalls.push({ seq: wire.seq, raw: rawBall });
    if (room.cachedBalls.length > 800) room.cachedBalls.shift();
    if (wire.seq > room.maxSeq) room.maxSeq = wire.seq;
    room.lastLoadedAt = Date.now();
    broadcastBall(room, wire.seq, rawBall);
    if (result.overTransition) {
      broadcast(
        room,
        JSON.stringify({
          type: 'over',
          matchId,
          innings: wire.innings,
          over: result.overTransition.over,
          status: result.overTransition.status,
        }),
      );
    }
  }

  // Fire-and-forget async side effects (never blocks live ball broadcast!)
  void (async () => {
    try {
      const ballInput = {
        runsBat: wire.runs,
        extras: wire.extras,
        extraType: wire.extraType,
        isWicket: wire.wicket,
        batter: wire.batter,
        bowler: wire.bowler,
        dismissal: wire.dismissal,
        shotZone: wire.shotZone,
      };
      const llmLine = await generateCommentaryLine(
        ballInput,
        (wire as { score?: Record<string, unknown> }).score ?? {},
      );
      const line = llmLine ?? templateCommentary(ballInput);
      const source = llmLine ? 'llm' : 'template';
      await upsertCommentary(matchId, wire.seq, line, source);
      if (room) {
        broadcast(room, JSON.stringify({ type: 'commentary', matchId, seq: wire.seq, line, source }));
      }
    } catch {
      // ignore non-blocking commentary failure
    }

    if (wire.wicket) {
      void sendWicketPush(matchId, wire.batter, wire.bowler, wire.dismissal);
    }

    if (isOverComplete) {
      try {
        await scoreOverIfReady(matchId, wire.innings, wire.over);
        const top = await getLeaderboard(matchId, 50);
        if (room) {
          broadcast(
            room,
            JSON.stringify({
              type: 'leaderboard',
              matchId,
              over: wire.over,
              innings: wire.innings,
              top: top.map((e) => ({ user: e.user, points: e.points })),
            }),
          );
        }
      } catch {
        // ignore scoring retry error
      }
    }

    // G2: AI Innings Summary (3 grounded highlights) when innings ends
    if (isInningsEnd) {
      try {
        const highlights = await generateInningsHighlights(matchId, wire.innings);
        await upsertInningsSummary(matchId, wire.innings, highlights);
        if (room) {
          broadcast(room, JSON.stringify({ type: 'summary', matchId, innings: wire.innings, highlights }));
        }
      } catch {
        // ignore summary generation error
      }
    }
  })();
}

function startRoomTimers(room: RoomState): void {
  if (!room.pollTimer) {
    let pollBusy = false;
    let tickCount = 0;
    room.pollTimer = setInterval(async () => {
      if (room.sockets.size === 0 || pollBusy) return;
      pollBusy = true;
      tickCount += 1;
      try {
        // Single JOIN query: gets new balls + latest match score_snapshot in ONE round-trip
        const qRes = await pool.query(
          `SELECT b.id, b.match_id, b.seq, b.innings, b.over_no, b.ball_in_over, b.is_legal,
                  b.batter, b.bowler, b.runs_bat, b.extras, b.extra_type, b.is_wicket,
                  b.dismissal, b.shot_zone, b.created_at,
                  c.line AS commentary_line,
                  m.score_snapshot
           FROM balls b
           JOIN matches m ON m.id = b.match_id
           LEFT JOIN commentary c ON c.match_id = b.match_id AND c.seq = b.seq
           WHERE b.match_id = $1 AND b.seq > $2
           ORDER BY b.seq ASC
           LIMIT 50`,
          [room.matchId, room.maxSeq],
        );
        for (const row of qRes.rows) {
          const wireObj = formatBallWire(row, row.score_snapshot);
          if (room.cachedBalls.length > 0) {
            try {
              const lastCached = JSON.parse(room.cachedBalls[room.cachedBalls.length - 1].raw) as {
                innings?: number;
                over?: number;
              };
              if (
                (lastCached.innings ?? 1) > wireObj.innings ||
                ((lastCached.innings ?? 1) === wireObj.innings && (lastCached.over ?? 1) > wireObj.over)
              ) {
                room.cachedBalls = [];
                broadcast(room, JSON.stringify({ type: 'reset', matchId: room.matchId }));
              }
            } catch {
              // ignore parse error
            }
          }
          const raw = JSON.stringify(wireObj);
          room.cachedBalls.push({ seq: row.seq, raw });
          if (room.cachedBalls.length > 800) room.cachedBalls.shift();
          if (row.seq > room.maxSeq) room.maxSeq = row.seq;
          broadcastBall(room, row.seq, raw);
        }
        // Poll chat every 6th tick (~1.8s) to keep ball poll ultra-lean
        if (tickCount % 6 === 0) {
          const chats = await listRecentChat(room.matchId, 15);
          for (const msg of chats) {
            const idNum = Number(msg.id);
            if (idNum > room.lastChatId) {
              room.lastChatId = idNum;
              broadcast(room, JSON.stringify({ type: 'chat', ...msg }));
            }
          }
        }
      } catch {
        // retry on next interval
      } finally {
        pollBusy = false;
      }
    }, POLL_INTERVAL_MS);
  }

  if (!room.pingTimer) {
    room.pingTimer = setInterval(() => {
      if (room.sockets.size === 0) return;
      broadcast(room, '{"type":"ping"}');
    }, HEARTBEAT_MS);
  }

  // Always-live demo match ticker: ~1 ball every 2.5s while any client is connected
  if (room.matchId === config.demoMatchId && !room.simTimer) {
    room.simTimer = setInterval(async () => {
      if (room.sockets.size === 0 || room.simBusy) return;
      room.simBusy = true;
      try {
        // Atomic FOR UPDATE timestamp guard inside simulateOneBallDetailed prevents bursts
        const sim = await simulateOneBallDetailed(room.matchId, 2400);
        if (sim) {
          await processSimulatedBallSideEffects(room, room.matchId, sim);
        }
      } catch (err) {
        console.error('[demo-sim] tick failed:', (err as Error).message);
      } finally {
        room.simBusy = false;
      }
    }, DEMO_SIM_INTERVAL_MS);
  }
}

function maybeStopIdleRoom(room: RoomState): void {
  if (room.sockets.size > 0) return;
  if (room.pollTimer) {
    clearInterval(room.pollTimer);
    room.pollTimer = null;
  }
  if (room.pingTimer) {
    clearInterval(room.pingTimer);
    room.pingTimer = null;
  }
  if (room.simTimer) {
    clearInterval(room.simTimer);
    room.simTimer = null;
  }
}

// ============================================================
// Hono REST + WS App
// ============================================================
const app = new Hono();

// Apply CORS strictly to /api/* (NEVER on /ws — cors() rebuilds 101 and breaks upgrade)
app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return '*';
      if (
        config.corsOrigins.includes(origin) ||
        origin.endsWith('.vercel.app') ||
        origin.startsWith('http://localhost:')
      ) {
        return origin;
      }
      return config.corsOrigins[0] ?? '*';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  }),
);

function getBearerUser(authHeader: string | undefined) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const payload = verifyToken(authHeader.slice(7).trim());
  return payload ? { id: payload.sub, role: payload.role } : null;
}

const signupSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
});

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(90),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({ text: z.string().trim().min(1).max(280) });
const askSchema = z.object({ question: z.string().trim().min(2).max(300) });
const pushSubSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
  matchId: z.string().optional(),
});

// ---- Health & Metrics ----
app.get('/api/health', (c) => c.json({ status: 'ok' }));

app.get('/api/metrics', (c) => {
  let wsClients = 0;
  for (const r of rooms.values()) wsClients += r.sockets.size;
  return c.json({
    ...getMetricsSnapshot(),
    wsActiveClients: wsClients,
    activeRooms: rooms.size,
  });
});

app.get('/api/health/deep', async (c) => {
  const dbOk = await checkDbHealth();
  const llmOk = !llmBreaker.isOpen();
  return c.json(
    {
      status: dbOk && llmOk ? 'ok' : 'degraded',
      checks: {
        postgres: dbOk ? 'ok' : 'down',
        runtime: 'neon-functions',
        pushConfigured,
        llmCircuit: llmOk ? 'closed' : 'open',
      },
    },
    dbOk ? 200 : 503,
  );
});

// ---- Auth ----
app.post('/api/auth/signup', async (c) => {
  const parsed = signupSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);
  const { email, password, name } = parsed.data;
  const existing = await findUserByEmail(email);
  if (existing) return c.json({ error: 'email_taken', message: 'Email already exists.' }, 409);
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await withTx((client) => createFanUser({ email, passwordHash, name: name.trim() }, client));
  const token = signToken({ id: user.id, role: user.role });
  return c.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } }, 201);
});

app.post('/api/auth/login', async (c) => {
  const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);
  const user = await findUserByEmail(parsed.data.email);
  if (!user || !(await bcrypt.compare(parsed.data.password, user.password_hash))) {
    return c.json({ error: 'invalid_credentials', message: 'Invalid email or password.' }, 401);
  }
  const token = signToken({ id: user.id, role: user.role });
  return c.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

app.get('/api/auth/me', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const user = await findUserById(auth.id);
  if (!user) return c.json({ error: 'not_found' }, 404);
  return c.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

// ---- Matches ----
app.get('/api/matches', async (c) => {
  const [rows, inningsMap] = await Promise.all([listMatches(), getAllInningsScores()]);
  c.header('Cache-Control', 'public, max-age=1');
  return c.json(
    rows.map((m) => ({
      id: m.id,
      teams: { a: m.team_a, b: m.team_b, aShort: m.team_a_short, bShort: m.team_b_short },
      format: m.format,
      series: m.series,
      venue: m.venue,
      totalOvers: m.total_overs,
      status: m.status,
      sessionNote: m.session_note,
      score: m.score_snapshot,
      inningsScores: inningsMap.get(m.id) ?? [],
      nextSeq: m.next_seq,
    })),
  );
});

app.get('/api/matches/:id/balls', async (c) => {
  const matchId = c.req.param('id');
  const since = Math.max(0, Number.parseInt(c.req.query('since') ?? '0', 10) || 0);
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);
  const rows = await getBallsSince(matchId, since);
  return c.json({ balls: rows.map((b) => formatBallWire(b)) });
});

app.get('/api/matches/:id/scorecard', async (c) => {
  const matchId = c.req.param('id');
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);
  const [scoreboard, batting, bowling, wickets, summaries] = await Promise.all([
    matchTools.get_scoreboard(matchId),
    matchTools.get_batting_stats(matchId),
    matchTools.get_bowling_stats(matchId),
    matchTools.get_wickets(matchId),
    getInningsSummaries(matchId),
  ]);
  const currentScore =
    'current' in scoreboard && scoreboard.current ? scoreboard.current : match.score_snapshot;
  const currentInnings = currentScore?.innings ?? 1;
  const currentOver = overOf(currentScore?.legalBalls ?? 0);
  const currentOverStatus = await getOverStatus(matchId, currentInnings, currentOver);
  const targetOver =
    currentOverStatus === 'locked' || currentOverStatus === 'completed'
      ? currentOver + 1
      : currentOver;
  const targetOverStatus =
    targetOver === currentOver
      ? (currentOverStatus ?? 'open')
      : ((await getOverStatus(matchId, currentInnings, targetOver)) ?? 'open');

  return c.json({
    match: {
      id: match.id,
      teams: { a: match.team_a, b: match.team_b, aShort: match.team_a_short, bShort: match.team_b_short },
      format: match.format,
      series: match.series,
      venue: match.venue,
      totalOvers: match.total_overs,
      status: match.status,
      sessionNote: match.session_note,
    },
    scoreboard,
    batting: batting.stats,
    bowling: bowling.stats,
    wickets: wickets.wickets,
    summaries,
    predictionWindow: {
      innings: currentInnings,
      over: targetOver,
      status: targetOverStatus,
    },
  });
});

// ---- Predictions & Leaderboard ----
app.post('/api/matches/:id/predictions', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const parsed = predictionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);
  const matchId = c.req.param('id');
  const { innings, over, bucket } = parsed.data;
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);

  try {
    const created = await withTx(async (client) => {
      await client.query(
        `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,$2,$3,'open')
         ON CONFLICT (match_id, innings, over_no) DO NOTHING`,
        [matchId, innings, over],
      );
      const overRes = await client.query<{ status: string }>(
        `SELECT status FROM overs WHERE match_id=$1 AND innings=$2 AND over_no=$3 FOR SHARE`,
        [matchId, innings, over],
      );
      const status = overRes.rows[0]?.status ?? 'open';
      if (status !== 'open') throw { status: 409, code: 'over_locked', message: `Over ${over} is ${status}.` };

      const ins = await client.query<{ id: string }>(
        `INSERT INTO predictions (user_id, match_id, innings, over_no, bucket)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (match_id, user_id, innings, over_no) DO NOTHING
         RETURNING id`,
        [auth.id, matchId, innings, over, bucket],
      );
      if (ins.rowCount === 0) throw { status: 409, code: 'already_predicted', message: `Already predicted over ${over}.` };
      return { id: ins.rows[0].id, innings, over, bucket };
    });
    return c.json({ prediction: created }, 201);
  } catch (err: unknown) {
    const e = err as { status?: number; code?: string; message?: string };
    if (e.status === 409) return c.json({ error: e.code, message: e.message }, 409);
    throw err;
  }
});

app.get('/api/matches/:id/predictions/me', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const matchId = c.req.param('id');
  const [predictions, results] = await Promise.all([
    getUserPredictions(matchId, auth.id),
    getRecentOverResults(matchId),
  ]);
  return c.json({ predictions, results });
});

app.get('/api/matches/:id/leaderboard', async (c) => {
  const entries = await getLeaderboard(c.req.param('id'), 50);
  return c.json({ entries: entries.map((e) => ({ user: e.user, points: e.points })) });
});

// ---- Chat ----
app.get('/api/matches/:id/chat', async (c) => {
  const messages = await listRecentChat(c.req.param('id'), 50);
  return c.json({ messages });
});

app.post('/api/matches/:id/chat', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const rl = await checkSlidingWindow(`chat:rl:${auth.id}`, 5, 10_000);
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'rate_limited', retryAfter: rl.retryAfterSec }, 429);
  }
  const parsed = chatSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);

  const matchId = c.req.param('id');
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);

  const roomRl = await checkSlidingWindow(`chat:room:${matchId}`, 30, 2_000);
  if (!roomRl.allowed) {
    scaleMetrics.chatRoomThrottled += 1;
    c.header('Retry-After', String(roomRl.retryAfterSec));
    return c.json({ error: 'rate_limited', retryAfter: roomRl.retryAfterSec }, 429);
  }

  const mod = await moderateMessage(parsed.data.text);
  if (!mod.allowed) return c.json({ error: 'message_blocked', reason: mod.reason }, 422);

  const user = await findUserById(auth.id);
  const inserted = await insertChatMessage({
    matchId,
    userId: auth.id,
    text: parsed.data.text,
    moderation: mod.flaggedForReview ? 'flagged' : 'ok',
  });
  const wireChat = {
    type: 'chat',
    id: inserted.id,
    matchId,
    user: user?.name ?? 'Fan',
    text: parsed.data.text,
    moderation: mod.flaggedForReview ? 'flagged' : 'ok',
    createdAt: inserted.created_at,
  };
  const room = rooms.get(matchId);
  if (room) {
    const idNum = Number(inserted.id);
    if (idNum > room.lastChatId) room.lastChatId = idNum;
    broadcast(room, JSON.stringify(wireChat));
  }
  return c.json({ message: wireChat }, 201);
});

// ---- Ask the Match ----
app.post('/api/matches/:id/ask', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const rl = await checkSlidingWindow(`ask:rl:${auth.id}`, 10, 60_000);
  if (!rl.allowed) {
    scaleMetrics.askRateLimited += 1;
    c.header('Retry-After', String(rl.retryAfterSec));
    return c.json({ error: 'rate_limited', retryAfter: rl.retryAfterSec }, 429);
  }
  const parsed = askSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);
  const matchId = c.req.param('id');
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);
  const result = await answerMatchQuestion(matchId, parsed.data.question, match.next_seq);
  return c.json({ answer: result.answer, sources: result.sources, refused: result.refused });
});

// ---- Web Push (B1) ----
app.get('/api/push/public-key', (c) => {
  return c.json({ publicKey: config.vapidPublicKey || null });
});

app.post('/api/push/subscribe', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const parsed = pushSubSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, keys, match_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys, match_id = EXCLUDED.match_id`,
    [auth.id, parsed.data.endpoint, JSON.stringify(parsed.data.keys), parsed.data.matchId ?? config.demoMatchId],
  );
  return c.json({ subscribed: true }, 201);
});

// ---- Admin simulate (with inline commentary, scoring, push & G2 summary) ----
app.post('/api/matches/:id/simulate', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const dbUser = await findUserById(auth.id);
  if (!dbUser || dbUser.role !== 'admin') return c.json({ error: 'forbidden' }, 403);

  const matchId = c.req.param('id');
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);

  const room = rooms.get(matchId);
  const generated: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const sim = await simulateOneBallDetailed(matchId);
    if (!sim) break;
    generated.push(sim.wire.seq);
    await processSimulatedBallSideEffects(room, matchId, sim);
  }
  return c.json({ accepted: true, matchId, simulatedBalls: generated.length }, 202);
});

// ---- WebSocket (Single-Flight Shared Room Hub, NO cors() middleware!) ----
app.get(
  '/ws',
  upgradeWebSocket((c) => {
    const matchId = c.req.query('matchId') ?? 'demo';
    const since = Math.max(0, Number.parseInt(c.req.query('since') ?? '0', 10) || 0);
    const room = getOrCreateRoom(matchId);
    let socketRef: NeonWs | null = null;

    return {
      async onOpen(_ev, ws) {
        const rawWs = ws.raw as unknown as NeonWs;
        socketRef = rawWs;
        socketLastSeq.set(rawWs, since);
        room.sockets.add(rawWs);
        startRoomTimers(room);

        try {
          await ensureRoomCacheLoaded(room);
          for (const item of room.cachedBalls) {
            if (item.seq > since) {
              sendBallOnce(rawWs, item.seq, item.raw);
            }
          }
        } catch {
          // keep socket alive; next room poll tick will catch up
        }
      },
      onClose() {
        if (socketRef) room.sockets.delete(socketRef);
        maybeStopIdleRoom(room);
      },
    };
  }),
);

export default app;
