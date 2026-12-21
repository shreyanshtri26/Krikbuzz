import http from 'node:http';
import { config } from './config.js';
import { createApp } from './http/app.js';
import { attachWsHub, type WsHubHandle } from './ws/hub.js';
import { pool } from './infra/db/pool.js';
import { closeRedis, getRedis } from './infra/redis.js';
import { registerSimulateHook } from './http/routes/admin.js';
import { simulateOneBall, startSimulatorWorker } from './workers/simulator.js';
import { startCommentaryWorker } from './workers/commentary.js';
import { startOverScorerWorker } from './workers/overScorer.js';
import { startSummaryWorker } from './workers/summary.js';
import { startPushWorker } from './workers/push.js';
import { subscribeMatchPattern } from './infra/bus.js';

async function main() {
  const role = config.role;
  console.log(`[krikbuzz] starting with ROLE=${role}, redis=${config.redisUrl ? 'enabled' : 'in-memory'}`);

  // Eagerly initialize Redis if configured
  getRedis();

  let server: http.Server | null = null;
  let wsHub: WsHubHandle | null = null;
  const cleanups: Array<() => void | Promise<void>> = [];

  if (role === 'api' || role === 'all') {
    const app = createApp();
    server = http.createServer(app);
    wsHub = await attachWsHub(server);

    await new Promise<void>((resolve) => {
      server!.listen(config.port, () => {
        console.log(`[api] listening on http://localhost:${config.port} (ws: /ws)`);
        resolve();
      });
    });
  }

  if (role === 'worker' || role === 'all') {
    registerSimulateHook(async (matchId) => {
      for (let i = 0; i < 6; i += 1) {
        await simulateOneBall(matchId);
        await new Promise((r) => setTimeout(r, 300));
      }
    });

    // Listen for remote admin simulate burst commands across nodes
    const unsubControl = await subscribeMatchPattern((channel, msg) => {
      if (!channel.endsWith(':control')) return;
      try {
        const parsed = JSON.parse(msg) as { type?: string; matchId?: string };
        if (parsed.type === 'simulate_burst' && parsed.matchId) {
          void (async () => {
            for (let i = 0; i < 6; i += 1) {
              await simulateOneBall(parsed.matchId!);
              await new Promise((r) => setTimeout(r, 300));
            }
          })();
        }
      } catch {
        // ignore invalid control message
      }
    });
    cleanups.push(unsubControl);

    cleanups.push(startSimulatorWorker());
    cleanups.push(startCommentaryWorker());
    cleanups.push(startOverScorerWorker());
    cleanups.push(startSummaryWorker());
    cleanups.push(startPushWorker());
    console.log('[worker] simulator, commentary, overScorer, summary, and push workers started');
  }

  const shutdown = async (signal: string) => {
    console.log(`[krikbuzz] received ${signal}, shutting down gracefully...`);
    for (const fn of cleanups) {
      await Promise.resolve(fn()).catch(() => {});
    }
    if (wsHub) await wsHub.shutdown().catch(() => {});
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await closeRedis().catch(() => {});
    await pool.end().catch(() => {});
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[krikbuzz] fatal startup error:', err);
  process.exit(1);
});
