import { EventEmitter } from 'node:events';
import { getRedis, getRedisSubscriber, hasRedisConfig } from './redis.js';

export type BusHandler = (channel: string, message: string) => void;

const localEmitter = new EventEmitter();
localEmitter.setMaxListeners(100);

let psubscribed = false;
const patternHandlers = new Set<BusHandler>();

/**
 * Pub/sub bus backed by Redis `PUBLISH` / `PSUBSCRIBE match:*` when `REDIS_URL` is configured,
 * with automatic in-memory fallback for single-node dev and unit tests.
 */
export async function publish(channel: string, payload: unknown): Promise<void> {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    try {
      await redis.publish(channel, serialized);
      return;
    } catch (err) {
      console.warn('[bus] redis publish failed, falling back to local:', (err as Error).message);
    }
  }
  localEmitter.emit(channel, serialized);
  localEmitter.emit('*', channel, serialized);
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
      await sub.psubscribe('match:*').catch((err) => {
        psubscribed = false;
        console.warn('[bus] psubscribe failed:', (err as Error).message);
      });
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
