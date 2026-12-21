import { monitorEventLoopDelay } from 'node:perf_hooks';

const loopMonitor = monitorEventLoopDelay({ resolution: 20 });
loopMonitor.enable();

export const scaleMetrics = {
  wsActiveClients: 0,
  wsReplayCacheHits: 0,
  wsReplayDbFallbacks: 0,
  wsReplayCoalesced: 0,
  wsBroadcastChunks: 0,
  wsSlowClientsEvicted: 0,
  askCacheHits: 0,
  askCacheMisses: 0,
  askRateLimited: 0,
  chatRoomThrottled: 0,
  moderationCacheHits: 0,
  moderationLlmCalls: 0,
};

export function getMetricsSnapshot() {
  return {
    ...scaleMetrics,
    eventLoopLagMs: {
      mean: Number((loopMonitor.mean / 1e6).toFixed(2)),
      p99: Number((loopMonitor.percentile(99) / 1e6).toFixed(2)),
      max: Number((loopMonitor.max / 1e6).toFixed(2)),
    },
    memoryMb: {
      rss: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      heapUsed: Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1)),
    },
    uptimeSec: Math.floor(process.uptime()),
  };
}
