import { Router } from 'express';
import { checkDbHealth } from '../../infra/db/pool.js';
import { hasRedisConfig, isRedisHealthy } from '../../infra/redis.js';
import { llmBreaker } from '../../infra/llm/index.js';
import { getMetricsSnapshot } from '../../infra/metrics.js';

export const healthRouter = Router();

// Liveness probe: stays {"status":"ok"} per ARCHITECTURE.md §7
healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Runtime scale & latency metrics (cache hits, coalesced replays, event-loop lag)
healthRouter.get('/metrics', (_req, res) => {
  res.json(getMetricsSnapshot());
});

// Deep readiness probe: reports Postgres, Redis, and LLM breaker state
healthRouter.get('/health/deep', async (_req, res) => {
  const dbOk = await checkDbHealth();
  const redisConfigured = hasRedisConfig();
  const redisOk = redisConfigured ? isRedisHealthy() : true;
  const llmOk = !llmBreaker.isOpen();
  const status = dbOk && redisOk && llmOk ? 'ok' : 'degraded';
  res.status(dbOk ? 200 : 503).json({
    status,
    checks: {
      postgres: dbOk ? 'ok' : 'down',
      redis: redisConfigured ? (redisOk ? 'ok' : 'down') : 'in-memory',
      llmCircuit: llmOk ? 'closed' : 'open',
    },
  });
});
