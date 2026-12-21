import { startStreamConsumer, STREAM_BALLS } from '../infra/queue.js';
import { generateCommentaryLine } from '../infra/llm/index.js';
import { templateCommentary } from '../domain/ask-validator.js';
import { upsertCommentary } from '../infra/repos/commentary.js';
import { setCommentaryCache } from '../infra/cache.js';
import { publish } from '../infra/bus.js';

export function startCommentaryWorker(): () => void {
  return startStreamConsumer({
    stream: STREAM_BALLS,
    group: 'cg:commentary',
    consumer: `commentary-${process.pid}`,
    handler: async ({ payload }) => {
      const matchId = String(payload.matchId ?? 'demo');
      const seq = Number(payload.seq ?? 0);
      if (!seq) return;

      const ballInput = {
        runsBat: Number(payload.runs ?? 0),
        extras: Number(payload.extras ?? 0),
        extraType: (payload.extraType as 'wd' | 'nb' | 'b' | 'lb' | null) ?? null,
        isWicket: Boolean(payload.wicket),
        batter: String(payload.batter ?? 'Batter'),
        bowler: String(payload.bowler ?? 'Bowler'),
        dismissal: payload.dismissal ? String(payload.dismissal) : null,
        shotZone: payload.shotZone ? String(payload.shotZone) : null,
      };

      const scoreJson = (payload.score as Record<string, unknown>) ?? {};
      const llmLine = await generateCommentaryLine(ballInput, scoreJson);
      const line = llmLine ?? templateCommentary(ballInput);
      const source = llmLine ? 'llm' : 'template';

      const inserted = await upsertCommentary(matchId, seq, line, source);
      await setCommentaryCache(matchId, seq, line);

      if (inserted) {
        await publish(`match:${matchId}`, {
          type: 'commentary',
          matchId,
          seq,
          line,
          source,
        });
      }
    },
  });
}
