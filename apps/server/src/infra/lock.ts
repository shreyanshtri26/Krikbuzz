import crypto from 'node:crypto';
import { getRedis } from './redis.js';

const RELEASE_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

const RENEW_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], ARGV[2])
else
  return 0
end
`;

export interface DistributedLock {
  acquire(): Promise<boolean>;
  renew(): Promise<boolean>;
  release(): Promise<void>;
}

/**
 * Leader-election lock using Redis `SET key id NX PX ttlMs`.
 * Without Redis (single-node dev), always grants leadership locally.
 */
export function createLeaderLock(key: string, ttlMs = 10_000): DistributedLock {
  const token = crypto.randomUUID();
  let heldLocally = false;

  return {
    async acquire(): Promise<boolean> {
      const redis = getRedis();
      if (!redis || redis.status !== 'ready') {
        heldLocally = true;
        return true;
      }
      try {
        const res = await redis.set(key, token, 'PX', ttlMs, 'NX');
        heldLocally = res === 'OK';
        return heldLocally;
      } catch {
        return false;
      }
    },

    async renew(): Promise<boolean> {
      const redis = getRedis();
      if (!redis || redis.status !== 'ready') return heldLocally;
      try {
        const res = await redis.eval(RENEW_LUA, 1, key, token, String(ttlMs));
        heldLocally = Number(res) === 1;
        return heldLocally;
      } catch {
        return false;
      }
    },

    async release(): Promise<void> {
      const redis = getRedis();
      heldLocally = false;
      if (!redis || redis.status !== 'ready') return;
      try {
        await redis.eval(RELEASE_LUA, 1, key, token);
      } catch {
        // ignore release error
      }
    },
  };
}
