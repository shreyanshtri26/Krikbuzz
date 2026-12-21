import { EventEmitter } from 'node:events';
import { config } from '../config.js';
import { getRedis, getRedisSubscriber, hasRedisConfig } from './redis.js';

export type BusHandler = (channel: string, message: string) => void;

const localEmitter = new EventEmitter();
localEmitter.setMaxListeners(100);

let psubscribed = false;
const shardedChannels = new Set<string>();
const patternHandlers = new Set<BusHandler>();

/**
 * Pub/sub bus backed by Redis `PUBLISH` / `PSUBSCRIBE match:*` (or opt-in sharded
 * `SPUBLISH` / `SSUBSCRIBE` via `REDIS_SHARDED_PUBSUB=true` for Redis Cluster scale-out).
 * Automatic in-memory fallback for single-node dev and unit tests.
 */
export async function publish(channel: string, payload: unknown): Promise<void> {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    try {
      if (config.redisShardedPubSub) {
        await redis.call('SPUBLISH', channel, serialized);
      } else {
        await redis.publish(channel, serialized);
      }
      return;
    } catch (err) {
      console.warn('[bus] redis publish failed, falling back to local:', (err as Error).message);
    }
  }
  localEmitter.emit(channel, serialized);
  localEmitter.emit('*', channel, serialized);
}

/**
 * In Redis Cluster sharded pub/sub mode, subscribe to a specific match channel
 * so only nodes hosting fans of that match receive its fan-out messages.
 */
export async function ensureMatchChannelSubscribed(matchId: string): Promise<void> {
  if (!config.redisShardedPubSub || !hasRedisConfig()) return;
  const channel = `match:${matchId}`;
  if (shardedChannels.has(channel)) return;
  const sub = getRedisSubscriber();
  if (!sub) return;
  shardedChannels.add(channel);
  try {
    await sub.call('SSUBSCRIBE', channel);
  } catch (err) {
    shardedChannels.delete(channel);
    console.warn('[bus] ssubscribe failed:', (err as Error).message);
  }
}

export async function subscribeMatchPattern(handler: BusHandler): Promise<() => void> {
  patternHandlers.add(handler);

  const localListener = (channel: string, msg: string) => {
    if (channel.startsWith('match:')) {
      handler(channel, msg);
    }
  };
  localEmitter.on('*', localListener);

  if (hasRedisConfig()) {
    const sub = getRedisSubscriber();
    if (sub && !psubscribed) {
      psubscribed = true;
      sub.on('pmessage', (_pattern, channel, message) => {
        for (const h of patternHandlers) {
          h(channel, message);
        }
      });
      sub.on('smessage', (channel: string, message: string) => {
        for (const h of patternHandlers) {
          h(channel, message);
        }
      });
      if (!config.redisShardedPubSub) {
        await sub.psubscribe('match:*').catch((err) => {
          psubscribed = false;
          console.warn('[bus] psubscribe failed:', (err as Error).message);
        });
      }
    }
  }

  return () => {
    patternHandlers.delete(handler);
    localEmitter.off('*', localListener);
  };
}

export function publishLocalOnly(channel: string, payload: unknown): void {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  localEmitter.emit(channel, serialized);
  localEmitter.emit('*', channel, serialized);
}
