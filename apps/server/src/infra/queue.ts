import { EventEmitter } from 'node:events';
import { getRedis } from './redis.js';

export const STREAM_BALLS = 'stream:balls';
export const STREAM_INNINGS_END = 'stream:innings_end';
export const STREAM_DLQ = 'stream:dlq';

export interface StreamEvent {
  id: string;
  payload: Record<string, unknown>;
}

const localQueueBus = new EventEmitter();
localQueueBus.setMaxListeners(50);

/**
 * Adds an event to a Redis Stream (`XADD`) when Redis is ready,
 * otherwise dispatches asynchronously in-process for single-node dev.
 */
export async function xadd(stream: string, payload: Record<string, unknown>): Promise<string> {
  const redis = getRedis();
  const dataStr = JSON.stringify(payload);
  if (redis && redis.status === 'ready') {
    try {
      const id = await redis.xadd(stream, 'MAXLEN', '~', '5000', '*', 'data', dataStr);
      return id ?? `${Date.now()}-0`;
    } catch (err) {
      console.warn(`[queue] xadd ${stream} failed, using local fallback:`, (err as Error).message);
    }
  }
  const id = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  setImmediate(() => {
    localQueueBus.emit(stream, { id, payload });
  });
  return id;
}

export async function ensureConsumerGroup(stream: string, group: string): Promise<void> {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    await redis.xgroup('CREATE', stream, group, '0', 'MKSTREAM');
  } catch (err) {
    const msg = (err as Error).message ?? '';
    if (!msg.includes('BUSYGROUP')) {
      console.warn(`[queue] xgroup ${stream}/${group}:`, msg);
    }
  }
}

export interface ConsumerOptions {
  stream: string;
  group: string;
  consumer: string;
  handler: (event: StreamEvent) => Promise<void>;
  maxDeliveries?: number;
}

/**
 * Starts an idempotent consumer loop backed by Redis Streams (`XREADGROUP` + `XAUTOCLAIM` + DLQ)
 * and simultaneously listens on the in-process EventEmitter for Redis-less single-node mode.
 */
export function startStreamConsumer(opts: ConsumerOptions): () => void {
  const { stream, group, consumer, handler, maxDeliveries = 5 } = opts;
  let stopped = false;

  // Local fallback listener
  const localHandler = async (event: StreamEvent) => {
    if (stopped) return;
    try {
      await handler(event);
    } catch (err) {
      console.error(`[queue-local] ${group} handler error:`, (err as Error).message);
    }
  };
  localQueueBus.on(stream, localHandler);

  const deliveryCounts = new Map<string, number>();
  // Each blocking XREADGROUP consumer MUST use its own Redis connection so it never
  // blocks shared commands (pub/sub, cache, rate limiting) or other consumer groups.
  let dedicatedRedis: ReturnType<NonNullable<ReturnType<typeof getRedis>>['duplicate']> | null = null;

  const ensureDedicated = () => {
    const base = getRedis();
    if (!base) return null;
    if (!dedicatedRedis) {
      dedicatedRedis = base.duplicate({
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        retryStrategy: (times) => Math.min(times * 250, 3000),
      });
      dedicatedRedis.on('error', (err) => {
        console.warn(`[queue:${group}] redis error:`, err.message);
      });
    }
    return dedicatedRedis;
  };

  const runLoop = async () => {
    const redis = ensureDedicated();
    if (!redis) return;
    await ensureConsumerGroup(stream, group);

    let lastClaimAt = Date.now();
    while (!stopped) {
      if (redis.status !== 'ready') {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }

      try {
        // Periodically reclaim stalled pending entries older than 30s
        if (Date.now() - lastClaimAt > 15_000) {
          lastClaimAt = Date.now();
          const claimed = (await redis.xautoclaim(
            stream,
            group,
            consumer,
            30_000,
            '0-0',
            'COUNT',
            10,
          )) as [string, Array<[string, string[]]>];
          const entries = claimed?.[1] ?? [];
          for (const [id, fields] of entries) {
            await processEntry(redis, id, fields);
          }
        }

        const resp = (await redis.xreadgroup(
          'GROUP',
          group,
          consumer,
          'COUNT',
          10,
          'BLOCK',
          2000,
          'STREAMS',
          stream,
          '>',
        )) as Array<[string, Array<[string, string[]]>]> | null;

        if (!resp) continue;
        for (const [, messages] of resp) {
          for (const [id, fields] of messages) {
            await processEntry(redis, id, fields);
          }
        }
      } catch (err) {
        const msg = (err as Error).message ?? '';
        if (msg.includes('NOGROUP')) {
          await ensureConsumerGroup(stream, group);
        } else if (!stopped) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    }
  };

  async function processEntry(
    redis: NonNullable<ReturnType<typeof getRedis>>,
    id: string,
    fields: string[],
  ): Promise<void> {
    const dataIdx = fields.indexOf('data');
    const raw = dataIdx >= 0 ? fields[dataIdx + 1] : '{}';
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      payload = { raw };
    }

    try {
      await handler({ id, payload });
      await redis.xack(stream, group, id);
      deliveryCounts.delete(id);
    } catch (err) {
      const count = (deliveryCounts.get(id) ?? 0) + 1;
      deliveryCounts.set(id, count);
      console.warn(`[queue] ${group} failed ${id} (attempt ${count}/${maxDeliveries}):`, (err as Error).message);
      if (count >= maxDeliveries) {
        await redis.xadd(
          STREAM_DLQ,
          'MAXLEN',
          '~',
          '1000',
          '*',
          'source',
          stream,
          'group',
          group,
          'originalId',
          id,
          'error',
          (err as Error).message,
          'data',
          raw,
        );
        await redis.xack(stream, group, id);
        deliveryCounts.delete(id);
      }
    }
  }

  void runLoop();

  return () => {
    stopped = true;
    localQueueBus.off(stream, localHandler);
    if (dedicatedRedis) {
      void dedicatedRedis.quit().catch(() => dedicatedRedis?.disconnect());
      dedicatedRedis = null;
    }
  };
}
