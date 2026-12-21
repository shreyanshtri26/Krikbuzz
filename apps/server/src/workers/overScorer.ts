import { startStreamConsumer, STREAM_BALLS, STREAM_INNINGS_END, xadd } from '../infra/queue.js';
import { withTx } from '../infra/db/tx.js';
import { bucketOf, pointsForPrediction, type PredictionBucket } from '../domain/predictions.js';
import { getLeaderboard } from '../infra/repos/predictions.js';
import { setLeaderboardCache } from '../infra/cache.js';
import { publish } from '../infra/bus.js';

/**
 * Idempotent over scorer (ARCHITECTURE.md §4.3):
 *   INSERT INTO over_results ... ON CONFLICT DO NOTHING
 *   Only if a new row was inserted do we award points to predictions & leaderboard.
 */
export async function scoreOverIfReady(
  matchId: string,
  innings: number,
  overNo: number,
): Promise<boolean> {
  const scored = await withTx(async (client) => {
    const runsRes = await client.query<{ total: number }>(
      `SELECT COALESCE(SUM(runs_bat + extras), 0)::int AS total
       FROM balls
       WHERE match_id = $1 AND innings = $2 AND over_no = $3`,
      [matchId, innings, overNo],
    );
    const totalRuns = runsRes.rows[0]?.total ?? 0;
    const actualBucket = bucketOf(totalRuns);

    const ins = await client.query(
      `INSERT INTO over_results (match_id, innings, over_no, runs, bucket)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (match_id, innings, over_no) DO NOTHING
       RETURNING over_no`,
      [matchId, innings, overNo, totalRuns, actualBucket],
    );

    if ((ins.rowCount ?? 0) === 0) {
      return null; // already scored (idempotent no-op)
    }

    const predsRes = await client.query<{ id: string; user_id: string; bucket: PredictionBucket }>(
      `SELECT id, user_id, bucket
       FROM predictions
       WHERE match_id = $1 AND innings = $2 AND over_no = $3`,
      [matchId, innings, overNo],
    );

    for (const p of predsRes.rows) {
      const pts = pointsForPrediction(p.bucket, actualBucket);
      await client.query(`UPDATE predictions SET points = $1 WHERE id = $2`, [pts, p.id]);
      await client.query(
        `INSERT INTO leaderboard (match_id, user_id, points)
         VALUES ($1, $2, $3)
         ON CONFLICT (match_id, user_id)
         DO UPDATE SET points = leaderboard.points + EXCLUDED.points`,
        [matchId, p.user_id, pts],
      );
    }

    return { totalRuns, actualBucket };
  });

  if (!scored) return false;

  const top = await getLeaderboard(matchId, 50);
  await setLeaderboardCache(matchId, top);
  await publish(`match:${matchId}`, {
    type: 'leaderboard',
    matchId,
    over: overNo,
    innings,
    actualRuns: scored.totalRuns,
    actualBucket: scored.actualBucket,
    top: top.map((e) => ({ user: e.user, points: e.points })),
  });
  return true;
}

export function startOverScorerWorker(): () => void {
  return startStreamConsumer({
    stream: STREAM_BALLS,
    group: 'cg:scorer',
    consumer: `scorer-${process.pid}`,
    handler: async ({ payload }) => {
      const matchId = String(payload.matchId ?? 'demo');
      const innings = Number(payload.innings ?? 1);
      const overNo = Number(payload.over ?? 1);

      if (payload.isOverComplete) {
        await scoreOverIfReady(matchId, innings, overNo);
      }

      if (payload.isInningsEnd) {
        await xadd(STREAM_INNINGS_END, { matchId, innings });
      }
    },
  });
}
