import { getRedis } from './redis.js';

const BALL_CACHE_CAP = 600;
const COMMENTARY_TTL_SEC = 3600;

export interface CachedBall {
  seq: number;
  [key: string]: unknown;
}

/**
 * Write-after-commit cache helpers for balls, scoreboard, leaderboard, commentary, and reconciler watermark.
 * Redis is strictly a cache/transport layer; misses fall through to Postgres.
 */
export async function cacheBallAfterCommit(matchId: string, ball: CachedBall): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    const key = `balls:${matchId}`;
    const pipeline = redis.pipeline();
    pipeline.zadd(key, ball.seq, JSON.stringify(ball));
    pipeline.zremrangebyrank(key, 0, -(BALL_CACHE_CAP + 1));
    pipeline.set(`redis:last_published:${matchId}`, String(ball.seq));
    await pipeline.exec();
  } catch (err) {
    console.warn('[cache] cacheBallAfterCommit failed:', (err as Error).message);
  }
}

export async function clearBallCache(matchId: string): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    await redis.del(`balls:${matchId}`);
  } catch {
    // ignore cache clear failure
  }
}

export async function getCachedBallsSince(
  matchId: string,
  sinceSeq: number,
): Promise<CachedBall[] | null> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return null;
  try {
    const key = `balls:${matchId}`;
    const minEntries = await redis.zrange(key, 0, 0, 'WITHSCORES');
    if (minEntries.length < 2) return null;
    const lowestCachedSeq = Number(minEntries[1]);
    // Only trust cache if it covers the requested sinceSeq (or sinceSeq == 0 and lowest == 1)
    if (sinceSeq < lowestCachedSeq - 1) return null;

    const raw = await redis.zrangebyscore(key, `(${sinceSeq}`, '+inf');
    return raw.map((item) => JSON.parse(item) as CachedBall);
  } catch {
    return null;
  }
}

export async function setScoreboardCache(matchId: string, snapshot: unknown): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    await redis.set(`sb:${matchId}`, JSON.stringify(snapshot));
  } catch {
    // ignore cache failure
  }
}

export async function getScoreboardCache<T>(matchId: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return null;
  try {
    const raw = await redis.get(`sb:${matchId}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setLeaderboardCache(
  matchId: string,
  entries: Array<{ userId: string; user: string; points: number }>,
): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    const key = `lb:${matchId}`;
    const pipeline = redis.pipeline();
    pipeline.del(key);
    for (const e of entries) {
      pipeline.zadd(key, e.points, JSON.stringify({ userId: e.userId, user: e.user }));
    }
    await pipeline.exec();
  } catch {
    // ignore cache failure
  }
}

export async function getLeaderboardCache(
  matchId: string,
  limit = 50,
): Promise<Array<{ user: string; points: number }> | null> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return null;
  try {
    const res = await redis.zrevrange(`lb:${matchId}`, 0, limit - 1, 'WITHSCORES');
    if (res.length === 0) return null;
    const out: Array<{ user: string; points: number }> = [];
    for (let i = 0; i < res.length; i += 2) {
      const parsed = JSON.parse(res[i]) as { user: string };
      out.push({ user: parsed.user, points: Number(res[i + 1]) });
    }
    return out;
  } catch {
    return null;
  }
}

export async function setCommentaryCache(matchId: string, seq: number, line: string): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    await redis.set(`cm:${matchId}:${seq}`, line, 'EX', COMMENTARY_TTL_SEC);
  } catch {
    // ignore cache failure
  }
}

export async function getLastPublishedSeq(matchId: string): Promise<number> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return 0;
  try {
    const val = await redis.get(`redis:last_published:${matchId}`);
    return val ? Number(val) : 0;
  } catch {
    return 0;
  }
}
