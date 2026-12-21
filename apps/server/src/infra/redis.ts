import { Redis } from 'ioredis';
import { config } from '../config.js';

let redisClient: Redis | null = null;
let redisSubClient: Redis | null = null;
let redisHealthy = false;

export function hasRedisConfig(): boolean {
  return config.redisUrl.length > 0;
}

export function isRedisHealthy(): boolean {
  return redisHealthy && redisClient !== null && redisClient.status === 'ready';
}

export function getRedis(): Redis | null {
  if (!hasRedisConfig()) return null;
  if (!redisClient) {
    redisClient = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 250, 3000),
      lazyConnect: false,
    });
    redisClient.on('ready', () => {
      redisHealthy = true;
    });
    redisClient.on('error', (err) => {
      redisHealthy = false;
      console.warn('[redis] error:', err.message);
    });
    redisClient.on('close', () => {
      redisHealthy = false;
    });
  }
  return redisClient;
}

export function getRedisSubscriber(): Redis | null {
  if (!hasRedisConfig()) return null;
  if (!redisSubClient) {
    redisSubClient = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 250, 3000),
    });
    redisSubClient.on('error', (err) => {
      console.warn('[redis-sub] error:', err.message);
    });
  }
  return redisSubClient;
}

export async function closeRedis(): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  if (redisClient) tasks.push(redisClient.quit().catch(() => redisClient?.disconnect()));
  if (redisSubClient) tasks.push(redisSubClient.quit().catch(() => redisSubClient?.disconnect()));
  await Promise.all(tasks);
  redisClient = null;
  redisSubClient = null;
  redisHealthy = false;
}
