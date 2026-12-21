import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { attachDatabasePool } from '@neon/functions';
import { upgradeWebSocket } from '@neon/functions/hono';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, checkDbHealth } from './infra/db/pool.js';
import { withTx } from './infra/db/tx.js';
import { createFanUser, findUserByEmail, findUserById } from './infra/repos/users.js';
import {
  formatBallWire,
  getBallsSince,
  getMatchById,
  getOverStatus,
  listMatches,
} from './infra/repos/balls.js';
import { getLeaderboard, getRecentOverResults, getUserPredictions } from './infra/repos/predictions.js';
import { insertChatMessage, listRecentChat } from './infra/repos/chat.js';
import { getInningsSummaries, upsertCommentary } from './infra/repos/commentary.js';
import { matchTools } from './infra/llm/tools.js';
import {
  answerMatchQuestion,
  generateCommentaryLine,
  llmBreaker,
  moderateMessage,
} from './infra/llm/index.js';
import { templateCommentary } from './domain/ask-validator.js';
import { overOf } from './domain/overs.js';
import { signToken, verifyToken } from './http/middleware/auth.js';
import { checkSlidingWindow } from './http/middleware/rateLimit.js';
import { simulateOneBall } from './workers/simulator.js';
import { scoreOverIfReady } from './workers/overScorer.js';
import { config } from './config.js';

// Prevent idle Postgres disconnects from crashing Neon Function isolates
attachDatabasePool(pool);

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

// ---- Health ----
app.get('/api/health', (c) => c.json({ status: 'ok' }));

app.get('/api/health/deep', async (c) => {
  const dbOk = await checkDbHealth();
  const llmOk = !llmBreaker.isOpen();
  return c.json(
    {
      status: dbOk && llmOk ? 'ok' : 'degraded',
      checks: {
        postgres: dbOk ? 'ok' : 'down',
        runtime: 'neon-functions',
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
  const rows = await listMatches();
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

  const mod = await moderateMessage(parsed.data.text);
  if (!mod.allowed) return c.json({ error: 'message_blocked', reason: mod.reason }, 422);

  const user = await findUserById(auth.id);
  const inserted = await insertChatMessage({
    matchId,
    userId: auth.id,
    text: parsed.data.text,
    moderation: mod.flaggedForReview ? 'flagged' : 'ok',
  });
  return c.json(
    {
      message: {
        type: 'chat',
        id: inserted.id,
        matchId,
        user: user?.name ?? 'Fan',
        text: parsed.data.text,
        moderation: mod.flaggedForReview ? 'flagged' : 'ok',
        createdAt: inserted.created_at,
      },
    },
    201,
  );
});

// ---- Ask the Match ----
app.post('/api/matches/:id/ask', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const parsed = askSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'validation_error', issues: parsed.error.issues }, 400);
  const matchId = c.req.param('id');
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);
  const result = await answerMatchQuestion(matchId, parsed.data.question);
  return c.json({ answer: result.answer, sources: result.sources, refused: result.refused });
});

// ---- Admin simulate (also runs inline commentary + over scoring on Neon Functions!) ----
app.post('/api/matches/:id/simulate', async (c) => {
  const auth = getBearerUser(c.req.header('Authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const dbUser = await findUserById(auth.id);
  if (!dbUser || dbUser.role !== 'admin') return c.json({ error: 'forbidden' }, 403);

  const matchId = c.req.param('id');
  const match = await getMatchById(matchId);
  if (!match) return c.json({ error: 'match_not_found' }, 404);

  const generated: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const wire = await simulateOneBall(matchId);
    if (!wire) break;
    generated.push(wire.seq);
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
    const llmLine = await generateCommentaryLine(ballInput, (wire as { score?: Record<string, unknown> }).score ?? {});
    await upsertCommentary(
      matchId,
      wire.seq,
      llmLine ?? templateCommentary(ballInput),
      llmLine ? 'llm' : 'template',
    );
    if (wire.isLegal && wire.ball === 6) {
      await scoreOverIfReady(matchId, wire.innings, wire.over);
    }
  }
  return c.json({ accepted: true, matchId, simulatedBalls: generated.length }, 202);
});

// ---- WebSocket (Neon Functions native upgradeWebSocket, cross-isolate Postgres polling) ----
app.get(
  '/ws',
  upgradeWebSocket((c) => {
    const matchId = c.req.query('matchId') ?? 'demo';
    let lastSeq = Math.max(0, Number.parseInt(c.req.query('since') ?? '0', 10) || 0);
    let lastChatId = 0;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    return {
      async onOpen(_ev, ws) {
        try {
          const match = await getMatchById(matchId);
          const missed = await getBallsSince(matchId, lastSeq, 5000);
          for (const row of missed) {
            lastSeq = row.seq;
            ws.send(JSON.stringify(formatBallWire(row, match?.score_snapshot)));
          }
          const recentChat = await listRecentChat(matchId, 1);
          lastChatId = recentChat.length > 0 ? Number(recentChat[recentChat.length - 1].id) : 0;
        } catch {
          // keep socket alive for next poll
        }

        // Cross-isolate Postgres poll every 2.5s
        pollTimer = setInterval(async () => {
          try {
            const match = await getMatchById(matchId);
            const newBalls = await getBallsSince(matchId, lastSeq, 50);
            for (const row of newBalls) {
              lastSeq = row.seq;
              ws.send(JSON.stringify(formatBallWire(row, match?.score_snapshot)));
            }
            const chats = await listRecentChat(matchId, 20);
            for (const msg of chats) {
              const idNum = Number(msg.id);
              if (idNum > lastChatId) {
                lastChatId = idNum;
                ws.send(JSON.stringify({ type: 'chat', ...msg }));
              }
            }
          } catch {
            // retry on next tick
          }
        }, 2500);

        // Application-level heartbeat every 25s (per neon-functions websockets guide)
        pingTimer = setInterval(() => {
          try {
            ws.send('{"type":"ping"}');
          } catch {
            // ignore closed socket
          }
        }, 25_000);
      },
      onClose() {
        if (pollTimer) clearInterval(pollTimer);
        if (pingTimer) clearInterval(pingTimer);
      },
    };
  }),
);

export default app;
