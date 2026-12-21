import type { Request, Response, NextFunction } from 'express';
import { getRedis } from '../../infra/redis.js';
import { RateLimitError } from './errorHandler.js';

// In-process sliding-window fallback when Redis is unavailable
const memoryBuckets = new Map<string, number[]>();

export async function checkSlidingWindow(
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const windowStart = now - windowMs;

  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    try {
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const pipeline = redis.pipeline();
      pipeline.zremrangebyscore(key, 0, windowStart);
      pipeline.zcard(key);
      pipeline.zadd(key, now, member);
      pipeline.pexpire(key, windowMs);
      const results = await pipeline.exec();
      const countBefore = Number(results?.[1]?.[1] ?? 0);
      if (countBefore >= maxRequests) {
        // Remove the entry we optimistically added
        await redis.zrem(key, member);
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil(windowMs / 1000)),
        };
      }
      return { allowed: true, retryAfterSec: 0 };
    } catch {
      // fall through to in-process limiter
    }
  }

  const hits = (memoryBuckets.get(key) ?? []).filter((t) => t > windowStart);
  if (hits.length >= maxRequests) {
    memoryBuckets.set(key, hits);
    const oldest = hits[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }
  hits.push(now);
  memoryBuckets.set(key, hits);
  return { allowed: true, retryAfterSec: 0 };
}

export function clearMemoryRateLimits(): void {
  memoryBuckets.clear();
}

export function rateLimitMiddleware(opts: {
  prefix: string;
  maxRequests: number;
  windowMs: number;
  keyFn: (req: Request) => string;
}) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const key = `${opts.prefix}:${opts.keyFn(req)}`;
      const res = await checkSlidingWindow(key, opts.maxRequests, opts.windowMs);
      if (!res.allowed) {
        next(new RateLimitError(res.retryAfterSec));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
