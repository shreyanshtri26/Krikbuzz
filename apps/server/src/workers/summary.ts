import { startStreamConsumer, STREAM_INNINGS_END } from '../infra/queue.js';
import { generateInningsHighlights } from '../infra/llm/index.js';
import { upsertInningsSummary } from '../infra/repos/commentary.js';
import { publish } from '../infra/bus.js';

export function startSummaryWorker(): () => void {
  return startStreamConsumer({
    stream: STREAM_INNINGS_END,
    group: 'cg:summary',
    consumer: `summary-${process.pid}`,
    handler: async ({ payload }) => {
      const matchId = String(payload.matchId ?? 'demo');
      const innings = Number(payload.innings ?? 1);
      const highlights = await generateInningsHighlights(matchId, innings);
      await upsertInningsSummary(matchId, innings, highlights);
      await publish(`match:${matchId}`, {
        type: 'summary',
        matchId,
        innings,
        highlights,
      });
    },
  });
}
