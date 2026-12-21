import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { ensureMatchChannelSubscribed, subscribeMatchPattern } from '../infra/bus.js';
import { getCachedBallsSince, type CachedBall } from '../infra/cache.js';
import { formatBallWire, getBallsSince } from '../infra/repos/balls.js';
import { isRedisHealthy, hasRedisConfig } from '../infra/redis.js';
import { scaleMetrics } from '../infra/metrics.js';

const MAX_BUFFERED_BYTES = 1 * 1024 * 1024; // 1 MB backpressure guard
const HEARTBEAT_INTERVAL_MS = 15_000;
const DEGRADED_POLL_MS = 500;
const FANOUT_CHUNK_SIZE = 1000; // chunk writes so 20k+ sockets don't starve the event loop
const L1_REPLAY_TTL_MS = 800;

interface SocketMeta {
  ws: WebSocket;
  matchId: string;
  mode: 'BUFFERING' | 'LIVE';
  buffer: Array<{ seq?: number; raw: string }>;
  isAlive: boolean;
  lastSeq: number;
}

export interface WsHubHandle {
  wss: WebSocketServer;
  broadcastRoom(matchId: string, payload: string): void;
  getClientCount(matchId?: string): number;
  shutdown(): Promise<void>;
}

/**
 * WebSocket hub built for high fan-out (ARCHITECTURE.md §4.2 & §9.2):
 *   1. Subscribe FIRST in BUFFERING mode
 *   2. Single-flight coalesced replay (L1 TTL cache -> Redis ZSET -> Postgres fallback)
 *   3. Flush buffer dropping seq <= lastReplayedSeq, switch to LIVE
 *   4. Chunked room fan-out (1000 sockets/slice) with pre-serialized payload reuse
 */
export async function attachWsHub(server: http.Server): Promise<WsHubHandle> {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const rooms = new Map<string, Set<SocketMeta>>();
  const roomMaxSeq = new Map<string, number>();

  // Single-flight coalescing & tiny L1 snapshot cache to absorb reconnect storms
  const inFlightReplays = new Map<string, Promise<CachedBall[]>>();
  const l1Replays = new Map<string, { balls: CachedBall[]; expiresAt: number }>();

  async function loadReplayCoalesced(matchId: string, since: number): Promise<CachedBall[]> {
    const key = `${matchId}:${since}`;
    const now = Date.now();
    const cachedL1 = l1Replays.get(key);
    if (cachedL1 && cachedL1.expiresAt > now) {
      scaleMetrics.wsReplayCacheHits += 1;
      return cachedL1.balls;
    }

    const existing = inFlightReplays.get(key);
    if (existing) {
      scaleMetrics.wsReplayCoalesced += 1;
      return existing;
    }

    const promise = (async () => {
      try {
        const redisBalls = await getCachedBallsSince(matchId, since);
        if (redisBalls && redisBalls.length > 0) {
          scaleMetrics.wsReplayCacheHits += 1;
          l1Replays.set(key, { balls: redisBalls, expiresAt: Date.now() + L1_REPLAY_TTL_MS });
          return redisBalls;
        }
        scaleMetrics.wsReplayDbFallbacks += 1;
        const rows = await getBallsSince(matchId, since, 5000);
        const formatted = rows.map((r) => formatBallWire(r)) as CachedBall[];
        l1Replays.set(key, { balls: formatted, expiresAt: Date.now() + L1_REPLAY_TTL_MS });
        return formatted;
      } finally {
        inFlightReplays.delete(key);
      }
    })();

    inFlightReplays.set(key, promise);
    return promise;
  }

  function joinRoom(meta: SocketMeta): void {
    let set = rooms.get(meta.matchId);
    if (!set) {
      set = new Set();
      rooms.set(meta.matchId, set);
    }
    if (!set.has(meta)) {
      set.add(meta);
      scaleMetrics.wsActiveClients += 1;
    }
  }

  function leaveRoom(meta: SocketMeta): void {
    const set = rooms.get(meta.matchId);
    if (!set) return;
    if (set.delete(meta)) {
      scaleMetrics.wsActiveClients = Math.max(0, scaleMetrics.wsActiveClients - 1);
    }
    if (set.size === 0) rooms.delete(meta.matchId);
  }

  function safeSend(meta: SocketMeta, raw: string): void {
    if (meta.ws.readyState !== WebSocket.OPEN) return;
    if (meta.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      scaleMetrics.wsSlowClientsEvicted += 1;
      meta.ws.close(4008, 'Slow consumer');
      leaveRoom(meta);
      return;
    }
    meta.ws.send(raw);
  }

  function deliverToMeta(meta: SocketMeta, seq: number | undefined, raw: string): void {
    if (meta.mode === 'BUFFERING') {
      meta.buffer.push({ seq, raw });
    } else {
      if (seq !== undefined) {
        if (seq <= meta.lastSeq) return;
        meta.lastSeq = seq;
      }
      safeSend(meta, raw);
    }
  }

  function broadcastRoom(matchId: string, raw: string): void {
    const set = rooms.get(matchId);
    if (!set || set.size === 0) return;

    let seq: number | undefined;
    try {
      const parsed = JSON.parse(raw) as { type?: string; seq?: number };
      if (parsed.type === 'ball' && typeof parsed.seq === 'number') {
        seq = parsed.seq;
        const prev = roomMaxSeq.get(matchId) ?? 0;
        if (seq > prev) roomMaxSeq.set(matchId, seq);
      }
    } catch {
      // ignore parse errors; still forward raw message
    }

    // Fast path for small rooms (< 1000 clients)
    if (set.size <= FANOUT_CHUNK_SIZE) {
      for (const meta of set) {
        deliverToMeta(meta, seq, raw);
      }
      return;
    }

    // Chunked fan-out for massive rooms so the Node event loop stays responsive
    const snapshot = [...set];
    let idx = 0;
    const sendChunk = () => {
      scaleMetrics.wsBroadcastChunks += 1;
      const end = Math.min(snapshot.length, idx + FANOUT_CHUNK_SIZE);
      for (; idx < end; idx += 1) {
        deliverToMeta(snapshot[idx], seq, raw);
      }
      if (idx < snapshot.length) {
        setImmediate(sendChunk);
      }
    };
    sendChunk();
  }

  const unsubscribeBus = await subscribeMatchPattern((channel, message) => {
    if (!channel.startsWith('match:') || channel.endsWith(':control')) return;
    const matchId = channel.slice('match:'.length);
    broadcastRoom(matchId, message);
  });

  // Periodically prune expired L1 replay cache entries
  const pruneTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of l1Replays) {
      if (v.expiresAt <= now) l1Replays.delete(k);
    }
  }, 5_000);
  pruneTimer.unref();

  // Degraded-mode Postgres polling fallback when Redis is configured but currently down
  const pollTimer = setInterval(async () => {
    if (!hasRedisConfig() || isRedisHealthy()) return;
    for (const [matchId, set] of rooms) {
      if (set.size === 0) continue;
      const last = roomMaxSeq.get(matchId) ?? 0;
      try {
        const missed = await getBallsSince(matchId, last, 100);
        for (const row of missed) {
          const wire = JSON.stringify(formatBallWire(row));
          broadcastRoom(matchId, wire);
        }
      } catch {
        // retry on next tick
      }
    }
  }, DEGRADED_POLL_MS);
  pollTimer.unref();

  // Heartbeat ping every 15s
  const heartbeat = setInterval(() => {
    for (const set of rooms.values()) {
      for (const meta of set) {
        if (!meta.isAlive) {
          meta.ws.terminate();
          leaveRoom(meta);
          continue;
        }
        meta.isAlive = false;
        meta.ws.ping();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();

  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
      const matchId = url.searchParams.get('matchId') ?? 'demo';
      const sinceRaw = url.searchParams.get('since');
      const since = sinceRaw !== null ? Math.max(0, Number.parseInt(sinceRaw, 10) || 0) : 0;

      const meta: SocketMeta = {
        ws,
        matchId,
        mode: 'BUFFERING',
        buffer: [],
        isAlive: true,
        lastSeq: since,
      };

      // Step 1: Subscribe FIRST & buffer incoming live events
      joinRoom(meta);
      void ensureMatchChannelSubscribed(matchId);

      ws.on('pong', () => {
        meta.isAlive = true;
      });
      ws.on('close', () => leaveRoom(meta));
      ws.on('error', () => leaveRoom(meta));

      // Step 2: Single-flight coalesced replay
      const missed = await loadReplayCoalesced(matchId, since);

      // Step 3: Send missed balls in strict ascending order
      let maxReplayed = since;
      for (const ball of missed) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq > maxReplayed) maxReplayed = ball.seq;
        meta.lastSeq = maxReplayed;
        safeSend(meta, JSON.stringify(ball));
      }

      if (maxReplayed > (roomMaxSeq.get(matchId) ?? 0)) {
        roomMaxSeq.set(matchId, maxReplayed);
      }

      // Step 4: Flush buffered live messages, dropping seq <= maxReplayed, switch to LIVE
      for (const item of meta.buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (item.seq !== undefined && item.seq <= maxReplayed) continue;
        if (item.seq !== undefined && item.seq > meta.lastSeq) {
          meta.lastSeq = item.seq;
        }
        safeSend(meta, item.raw);
      }
      meta.buffer = [];
      meta.mode = 'LIVE';
    } catch (err) {
      console.error('[ws] connection setup failed:', (err as Error).message);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Replay failed');
      }
    }
  });

  return {
    wss,
    broadcastRoom,
    getClientCount(matchId?: string): number {
      if (matchId) return rooms.get(matchId)?.size ?? 0;
      let total = 0;
      for (const s of rooms.values()) total += s.size;
      return total;
    },
    async shutdown(): Promise<void> {
      clearInterval(heartbeat);
      clearInterval(pollTimer);
      clearInterval(pruneTimer);
      unsubscribeBus();
      for (const set of rooms.values()) {
        for (const meta of set) {
          if (meta.ws.readyState === WebSocket.OPEN) {
            meta.ws.close(1012, 'Service restart');
          }
        }
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
