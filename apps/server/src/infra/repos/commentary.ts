import type { Queryable } from '../db/pool.js';
import { pool } from '../db/pool.js';

export async function upsertCommentary(
  matchId: string,
  seq: number,
  line: string,
  source: 'llm' | 'template',
  db: Queryable = pool,
): Promise<boolean> {
  const res = await db.query(
    `INSERT INTO commentary (match_id, seq, line, source)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (match_id, seq) DO NOTHING`,
    [matchId, seq, line, source],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function upsertInningsSummary(
  matchId: string,
  innings: number,
  highlights: string[],
  db: Queryable = pool,
): Promise<void> {
  await db.query(
    `INSERT INTO innings_summaries (match_id, innings, highlights)
     VALUES ($1, $2, $3)
     ON CONFLICT (match_id, innings) DO UPDATE SET highlights = EXCLUDED.highlights`,
    [matchId, innings, JSON.stringify(highlights)],
  );
}

export async function getInningsSummaries(
  matchId: string,
  db: Queryable = pool,
): Promise<Array<{ innings: number; highlights: string[]; createdAt: Date }>> {
  const res = await db.query<{ innings: number; highlights: string[]; created_at: Date }>(
    `SELECT innings, highlights, created_at
     FROM innings_summaries
     WHERE match_id = $1
     ORDER BY innings ASC`,
    [matchId],
  );
  return res.rows.map((r) => ({
    innings: r.innings,
    highlights: r.highlights,
    createdAt: r.created_at,
  }));
}
