import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { subscribeMatchPattern } from '../infra/bus.js';
import { getCachedBallsSince } from '../infra/cache.js';
import { formatBallWire, getBallsSince } from '../infra/repos/balls.js';
import { isRedisHealthy, hasRedisConfig } from '../infra/redis.js';

const MAX_BUFFERED_BYTES = 1 * 1024 * 1024; // 1 MB backpressure guard
const HEARTBEAT_INTERVAL_MS = 15_000;
const DEGRADED_POLL_MS = 500;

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
 * WebSocket hub implementing ARCHITECTURE.md §4.2:
 *   1. Subscribe to match room FIRST, set socket mode = BUFFERING
 *   2. Replay balls with seq > since from Redis ZSET (fallback to Postgres)
 *   3. Send missed balls in strict ascending order
 *   4. Flush buffer dropping any ball with seq <= lastReplayedSeq, switch to LIVE
 */
export async function attachWsHub(server: http.Server): Promise<WsHubHandle> {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const rooms = new Map<string, Set<SocketMeta>>();
  const roomMaxSeq = new Map<string, number>();

  function joinRoom(meta: SocketMeta): void {
    let set = rooms.get(meta.matchId);
    if (!set) {
      set = new Set();
      rooms.set(meta.matchId, set);
    }
    set.add(meta);
  }

  function leaveRoom(meta: SocketMeta): void {
    const set = rooms.get(meta.matchId);
    if (!set) return;
    set.delete(meta);
    if (set.size === 0) rooms.delete(meta.matchId);
  }

  function safeSend(meta: SocketMeta, raw: string): void {
    if (meta.ws.readyState !== WebSocket.OPEN) return;
    if (meta.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      meta.ws.close(4008, 'Slow consumer');
      leaveRoom(meta);
      return;
    }
    meta.ws.send(raw);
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

    // Serialized once per room (ARCHITECTURE.md §9.2)
    for (const meta of set) {
      if (meta.mode === 'BUFFERING') {
        meta.buffer.push({ seq, raw });
      } else {
        if (seq !== undefined) {
          if (seq <= meta.lastSeq) continue;
          meta.lastSeq = seq;
        }
        safeSend(meta, raw);
      }
    }
  }

  const unsubscribeBus = await subscribeMatchPattern((channel, message) => {
    if (!channel.startsWith('match:') || channel.endsWith(':control')) return;
    const matchId = channel.slice('match:'.length);
    broadcastRoom(matchId, message);
  });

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

      ws.on('pong', () => {
        meta.isAlive = true;
      });
      ws.on('close', () => leaveRoom(meta));
      ws.on('error', () => leaveRoom(meta));

      // Step 2: Replay missed balls from Redis ZSET cache (or Postgres fallback)
      let missed: Array<{ seq: number; [key: string]: unknown }> | null =
        await getCachedBallsSince(matchId, since);
      if (!missed || missed.length === 0) {
        const rows = await getBallsSince(matchId, since, 5000);
        missed = rows.map((r) => formatBallWire(r));
      }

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
