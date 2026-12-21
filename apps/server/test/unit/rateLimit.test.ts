import { describe, it, expect, beforeEach } from 'vitest';
import {
  checkSlidingWindow,
  clearMemoryRateLimits,
} from '../../src/http/middleware/rateLimit.js';
import { hasBlocklistHit } from '../../src/infra/llm/index.js';

describe('rateLimit sliding window (5 per 10 s)', () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  it('allows 5 requests inside 10s window and rejects the 6th', async () => {
    const key = 'chat:rl:user-1';
    for (let i = 0; i < 5; i += 1) {
      const res = await checkSlidingWindow(key, 5, 10_000);
      expect(res.allowed).toBe(true);
    }
    const blocked = await checkSlidingWindow(key, 5, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it('tracks independent users separately', async () => {
    for (let i = 0; i < 5; i += 1) {
      await checkSlidingWindow('chat:rl:user-a', 5, 10_000);
    }
    const other = await checkSlidingWindow('chat:rl:user-b', 5, 10_000);
    expect(other.allowed).toBe(true);
  });
});

describe('chat moderation local blocklist', () => {
  it('flags obvious abusive or scam messages', () => {
    expect(hasBlocklistHit('Great shot by Sharma!')).toBe(false);
    expect(hasBlocklistHit('Click here for free crypto giveaway')).toBe(true);
  });
});
