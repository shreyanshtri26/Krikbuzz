import type { Queryable } from '../db/pool.js';
import { pool } from '../db/pool.js';
import type { ScoreSnapshot } from '../../domain/scoreboard.js';

export interface MatchRow {
  id: string;
  team_a: string;
  team_b: string;
  team_a_short: string;
  team_b_short: string;
  format: 'TEST' | 'ODI' | 'T20';
  series: string;
  venue: string;
  total_overs: number;
  status: 'scheduled' | 'live' | 'completed';
  session_note: string | null;
  next_seq: number;
  score_snapshot: ScoreSnapshot;
}

export interface BallRow {
  id: string;
  match_id: string;
  seq: number;
  innings: number;
  over_no: number;
  ball_in_over: number;
  is_legal: boolean;
  batter: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  extra_type: 'wd' | 'nb' | 'b' | 'lb' | null;
  is_wicket: boolean;
  dismissal: string | null;
  shot_zone: string | null;
  created_at: Date;
  commentary_line?: string | null;
}

export async function getAllInningsScores(
  db: Queryable = pool,
): Promise<Map<string, ScoreSnapshot[]>> {
  const res = await db.query<{
    match_id: string;
    innings: number;
    runs: number;
    wickets: number;
    legal_balls: number;
  }>(
    `SELECT match_id, innings,
            COALESCE(SUM(runs_bat + extras), 0)::int AS runs,
            COALESCE(SUM(CASE WHEN is_wicket THEN 1 ELSE 0 END), 0)::int AS wickets,
            COALESCE(SUM(CASE WHEN is_legal THEN 1 ELSE 0 END), 0)::int AS legal_balls
     FROM balls
     GROUP BY match_id, innings
     ORDER BY match_id ASC, innings ASC`,
  );

  const map = new Map<string, ScoreSnapshot[]>();
  for (const r of res.rows) {
    const overs = `${Math.floor(r.legal_balls / 6)}.${r.legal_balls % 6}`;
    const runRate = r.legal_balls > 0 ? Number(((r.runs / r.legal_balls) * 6).toFixed(2)) : 0;
    const list = map.get(r.match_id) ?? [];
    list.push({
      innings: r.innings,
      runs: r.runs,
      wickets: r.wickets,
      legalBalls: r.legal_balls,
      overs,
      runRate,
    });
    map.set(r.match_id, list);
  }
  return map;
}

export async function listMatches(db: Queryable = pool): Promise<MatchRow[]> {
  const res = await db.query<MatchRow>(
    `SELECT id, team_a, team_b, team_a_short, team_b_short, format, series, venue,
            total_overs, status, session_note, next_seq, score_snapshot
     FROM matches
     ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, id ASC`,
  );
  return res.rows;
}

export async function getMatchById(matchId: string, db: Queryable = pool): Promise<MatchRow | null> {
  const res = await db.query<MatchRow>(
    `SELECT id, team_a, team_b, team_a_short, team_b_short, format, series, venue,
            total_overs, status, session_note, next_seq, score_snapshot
     FROM matches WHERE id = $1`,
    [matchId],
  );
  return res.rows[0] ?? null;
}

export async function getBallsSince(
  matchId: string,
  sinceSeq: number,
  limit = 5000,
  db: Queryable = pool,
): Promise<BallRow[]> {
  const res = await db.query<BallRow>(
    `SELECT b.id, b.match_id, b.seq, b.innings, b.over_no, b.ball_in_over, b.is_legal,
            b.batter, b.bowler, b.runs_bat, b.extras, b.extra_type, b.is_wicket,
            b.dismissal, b.shot_zone, b.created_at,
            c.line AS commentary_line
     FROM balls b
     LEFT JOIN commentary c ON c.match_id = b.match_id AND c.seq = b.seq
     WHERE b.match_id = $1 AND b.seq > $2
     ORDER BY b.seq ASC
     LIMIT $3`,
    [matchId, sinceSeq, limit],
  );
  return res.rows;
}

export async function getRecentBalls(
  matchId: string,
  n: number,
  db: Queryable = pool,
): Promise<BallRow[]> {
  const safeN = Math.max(1, Math.min(50, Math.floor(n)));
  const res = await db.query<BallRow>(
    `SELECT b.id, b.match_id, b.seq, b.innings, b.over_no, b.ball_in_over, b.is_legal,
            b.batter, b.bowler, b.runs_bat, b.extras, b.extra_type, b.is_wicket,
            b.dismissal, b.shot_zone, b.created_at,
            c.line AS commentary_line
     FROM balls b
     LEFT JOIN commentary c ON c.match_id = b.match_id AND c.seq = b.seq
     WHERE b.match_id = $1
     ORDER BY b.seq DESC
     LIMIT $2`,
    [matchId, safeN],
  );
  return res.rows.reverse();
}

export async function getAllBallsForMatch(
  matchId: string,
  innings?: number,
  db: Queryable = pool,
): Promise<BallRow[]> {
  if (innings) {
    const res = await db.query<BallRow>(
      `SELECT id, match_id, seq, innings, over_no, ball_in_over, is_legal,
              batter, bowler, runs_bat, extras, extra_type, is_wicket,
              dismissal, shot_zone, created_at
       FROM balls WHERE match_id = $1 AND innings = $2 ORDER BY seq ASC`,
      [matchId, innings],
    );
    return res.rows;
  }
  const res = await db.query<BallRow>(
    `SELECT id, match_id, seq, innings, over_no, ball_in_over, is_legal,
            batter, bowler, runs_bat, extras, extra_type, is_wicket,
            dismissal, shot_zone, created_at
     FROM balls WHERE match_id = $1 ORDER BY seq ASC`,
    [matchId],
  );
  return res.rows;
}

export function formatBallWire(row: BallRow, score?: ScoreSnapshot) {
  return {
    type: 'ball' as const,
    seq: row.seq,
    matchId: row.match_id,
    innings: row.innings,
    over: row.over_no,
    ball: row.ball_in_over,
    runs: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    isLegal: row.is_legal,
    wicket: row.is_wicket,
    dismissal: row.dismissal,
    shotZone: row.shot_zone,
    batter: row.batter,
    bowler: row.bowler,
    commentary: row.commentary_line ?? undefined,
    createdAt: row.created_at,
    ...(score ? { score } : {}),
  };
}

export async function getOverStatus(
  matchId: string,
  innings: number,
  overNo: number,
  db: Queryable = pool,
): Promise<'open' | 'locked' | 'completed' | null> {
  const res = await db.query<{ status: 'open' | 'locked' | 'completed' }>(
    `SELECT status FROM overs WHERE match_id = $1 AND innings = $2 AND over_no = $3`,
    [matchId, innings, overNo],
  );
  return res.rows[0]?.status ?? null;
}
