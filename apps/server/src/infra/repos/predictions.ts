import type { Queryable } from '../db/pool.js';
import { pool } from '../db/pool.js';
import type { PredictionBucket } from '../../domain/predictions.js';

export interface LeaderboardEntry {
  userId: string;
  user: string;
  points: number;
}

export async function getLeaderboard(
  matchId: string,
  limit = 50,
  db: Queryable = pool,
): Promise<LeaderboardEntry[]> {
  const res = await db.query<{ user_id: string; name: string; points: number }>(
    `SELECT l.user_id, u.name, l.points
     FROM leaderboard l
     JOIN users u ON u.id = l.user_id
     WHERE l.match_id = $1
     ORDER BY l.points DESC, u.name ASC
     LIMIT $2`,
    [matchId, limit],
  );
  return res.rows.map((r) => ({
    userId: r.user_id,
    user: r.name,
    points: r.points,
  }));
}

export async function getUserPredictions(
  matchId: string,
  userId: string,
  db: Queryable = pool,
): Promise<Array<{ innings: number; over: number; bucket: PredictionBucket; points: number | null }>> {
  const res = await db.query<{
    innings: number;
    over_no: number;
    bucket: PredictionBucket;
    points: number | null;
  }>(
    `SELECT innings, over_no, bucket, points
     FROM predictions
     WHERE match_id = $1 AND user_id = $2
     ORDER BY innings DESC, over_no DESC`,
    [matchId, userId],
  );
  return res.rows.map((r) => ({
    innings: r.innings,
    over: r.over_no,
    bucket: r.bucket,
    points: r.points,
  }));
}

export async function getRecentOverResults(
  matchId: string,
  limit = 10,
  db: Queryable = pool,
): Promise<Array<{ innings: number; over: number; runs: number; bucket: PredictionBucket }>> {
  const res = await db.query<{
    innings: number;
    over_no: number;
    runs: number;
    bucket: PredictionBucket;
  }>(
    `SELECT innings, over_no, runs, bucket
     FROM over_results
     WHERE match_id = $1
     ORDER BY innings DESC, over_no DESC
     LIMIT $2`,
    [matchId, limit],
  );
  return res.rows.map((r) => ({
    innings: r.innings,
    over: r.over_no,
    runs: r.runs,
    bucket: r.bucket,
  }));
}
