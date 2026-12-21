import {
  getAllBallsForMatch,
  getMatchById,
  getRecentBalls,
  type BallRow,
} from '../repos/balls.js';
import { formatOvers, rebuildScore } from '../../domain/scoreboard.js';

export interface BattingStat {
  batter: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  dismissal: string | null;
  innings: number;
}

export interface BowlingStat {
  bowler: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
  innings: number;
}

function computeBattingStats(balls: BallRow[], innings?: number): BattingStat[] {
  const map = new Map<string, BattingStat>();
  for (const b of balls) {
    if (innings && b.innings !== innings) continue;
    const key = `${b.innings}:${b.batter}`;
    const existing = map.get(key) ?? {
      batter: b.batter,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      dismissal: null,
      innings: b.innings,
    };
    existing.runs += b.runs_bat;
    if (b.extra_type !== 'wd') existing.balls += 1;
    if (b.runs_bat === 4) existing.fours += 1;
    if (b.runs_bat === 6) existing.sixes += 1;
    if (b.is_wicket) existing.dismissal = b.dismissal ?? 'out';
    existing.strikeRate =
      existing.balls > 0 ? Number(((existing.runs * 100) / existing.balls).toFixed(2)) : 0;
    map.set(key, existing);
  }
  return [...map.values()].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
}

function computeBowlingStats(balls: BallRow[], innings?: number): BowlingStat[] {
  const map = new Map<string, BowlingStat>();
  for (const b of balls) {
    if (innings && b.innings !== innings) continue;
    const key = `${b.innings}:${b.bowler}`;
    const existing = map.get(key) ?? {
      bowler: b.bowler,
      legalBalls: 0,
      overs: '0.0',
      runs: 0,
      wickets: 0,
      economy: 0,
      innings: b.innings,
    };
    if (b.is_legal) existing.legalBalls += 1;
    // Byes & leg-byes don't count against bowler runs
    if (b.extra_type !== 'b' && b.extra_type !== 'lb') {
      existing.runs += b.runs_bat + b.extras;
    }
    if (b.is_wicket) existing.wickets += 1;
    existing.overs = formatOvers(existing.legalBalls);
    existing.economy =
      existing.legalBalls > 0
        ? Number(((existing.runs * 6) / existing.legalBalls).toFixed(2))
        : 0;
    map.set(key, existing);
  }
  return [...map.values()].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);
}

/**
 * The 7 fixed SQL tools specified in ARCHITECTURE.md §4.5 and README.md.
 * Tool names MUST stay exact.
 */
export const matchTools = {
  async get_scoreboard(match_id: string) {
    const match = await getMatchById(match_id);
    if (!match) return { error: 'match_not_found' };
    const balls = await getAllBallsForMatch(match_id);
    const innings1 = rebuildScore(
      balls.map((b) => ({
        innings: b.innings,
        runsBat: b.runs_bat,
        extras: b.extras,
        isLegal: b.is_legal,
        isWicket: b.is_wicket,
      })),
      1,
    );
    const hasInnings2 = balls.some((b) => b.innings === 2);
    const innings2 = hasInnings2
      ? rebuildScore(
          balls.map((b) => ({
            innings: b.innings,
            runsBat: b.runs_bat,
            extras: b.extras,
            isLegal: b.is_legal,
            isWicket: b.is_wicket,
          })),
          2,
        )
      : null;

    return {
      matchId: match.id,
      teams: { a: match.team_a, b: match.team_b },
      status: match.status,
      innings: innings2 ? [innings1, innings2] : [innings1],
      current: innings2 ?? innings1,
    };
  },

  async get_batting_stats(match_id: string, innings?: number) {
    const balls = await getAllBallsForMatch(match_id, innings);
    return { stats: computeBattingStats(balls, innings) };
  },

  async get_bowling_stats(match_id: string, innings?: number) {
    const balls = await getAllBallsForMatch(match_id, innings);
    return { stats: computeBowlingStats(balls, innings) };
  },

  async get_top_scorer(match_id: string) {
    const balls = await getAllBallsForMatch(match_id);
    const stats = computeBattingStats(balls);
    return stats[0] ?? null;
  },

  async get_over_summary(match_id: string, innings: number, over: number) {
    const balls = await getAllBallsForMatch(match_id, innings);
    const overBalls = balls.filter((b) => b.over_no === over);
    const totalRuns = overBalls.reduce((sum, b) => sum + b.runs_bat + b.extras, 0);
    const wickets = overBalls.filter((b) => b.is_wicket).length;
    return {
      innings,
      over,
      runs: totalRuns,
      wickets,
      balls: overBalls.map((b) => ({
        seq: b.seq,
        ball: b.ball_in_over,
        batter: b.batter,
        bowler: b.bowler,
        runs: b.runs_bat,
        extras: b.extras,
        extraType: b.extra_type,
        wicket: b.is_wicket,
      })),
    };
  },

  async get_recent_balls(match_id: string, n = 6) {
    const balls = await getRecentBalls(match_id, n);
    return {
      balls: balls.map((b) => ({
        seq: b.seq,
        innings: b.innings,
        over: b.over_no,
        ball: b.ball_in_over,
        overBall: `${b.over_no}.${b.ball_in_over}`,
        batter: b.batter,
        bowler: b.bowler,
        runs: b.runs_bat,
        extras: b.extras,
        extraType: b.extra_type,
        wicket: b.is_wicket,
      })),
    };
  },

  async get_wickets(match_id: string) {
    const balls = await getAllBallsForMatch(match_id);
    const wickets = balls
      .filter((b) => b.is_wicket)
      .map((b) => ({
        seq: b.seq,
        innings: b.innings,
        over: b.over_no,
        ball: b.ball_in_over,
        overBall: `${b.over_no}.${b.ball_in_over}`,
        batter: b.batter,
        bowler: b.bowler,
        dismissal: b.dismissal ?? 'out',
      }));
    const innings1Count = wickets.filter((w) => w.innings === 1).length;
    const innings2Count = wickets.filter((w) => w.innings === 2).length;
    return {
      count: wickets.length,
      innings1Count,
      innings2Count,
      byInnings: [
        { innings: 1, count: innings1Count },
        ...(innings2Count > 0 ? [{ innings: 2, count: innings2Count }] : []),
      ],
      wickets,
    };
  },
};

export type MatchToolName = keyof typeof matchTools;

export const MATCH_TOOL_DECLARATIONS = [
  {
    name: 'get_scoreboard',
    description: 'Returns runs, wickets, overs, and run rate per innings.',
    parameters: { type: 'object', properties: { match_id: { type: 'string' } }, required: ['match_id'] },
  },
  {
    name: 'get_batting_stats',
    description: 'Returns per batter: runs, balls, 4s, 6s, strike rate.',
    parameters: {
      type: 'object',
      properties: { match_id: { type: 'string' }, innings: { type: 'number' } },
      required: ['match_id'],
    },
  },
  {
    name: 'get_bowling_stats',
    description: 'Returns per bowler: overs, runs, wickets, economy.',
    parameters: {
      type: 'object',
      properties: { match_id: { type: 'string' }, innings: { type: 'number' } },
      required: ['match_id'],
    },
  },
  {
    name: 'get_top_scorer',
    description: 'Returns the batter with the most runs.',
    parameters: { type: 'object', properties: { match_id: { type: 'string' } }, required: ['match_id'] },
  },
  {
    name: 'get_over_summary',
    description: 'Returns balls and total runs of a specific over.',
    parameters: {
      type: 'object',
      properties: { match_id: { type: 'string' }, innings: { type: 'number' }, over: { type: 'number' } },
      required: ['match_id', 'innings', 'over'],
    },
  },
  {
    name: 'get_recent_balls',
    description: 'Returns the last n balls.',
    parameters: {
      type: 'object',
      properties: { match_id: { type: 'string' }, n: { type: 'number' } },
      required: ['match_id', 'n'],
    },
  },
  {
    name: 'get_wickets',
    description: 'Returns dismissals in order.',
    parameters: { type: 'object', properties: { match_id: { type: 'string' } }, required: ['match_id'] },
  },
] as const;

export function selectToolsForQuestion(question: string): Array<{
  name: MatchToolName;
  args: Record<string, unknown>;
}> {
  const q = question.toLowerCase();
  const calls: Array<{ name: MatchToolName; args: Record<string, unknown> }> = [];
  const pushUnique = (name: MatchToolName, args: Record<string, unknown> = {}) => {
    if (!calls.some((c) => c.name === name)) calls.push({ name, args });
  };

  if (/top\s*scorer|highest\s*run|most\s*runs|leading\s*run/.test(q)) {
    pushUnique('get_top_scorer');
    pushUnique('get_batting_stats');
  }
  if (/bowler|bowling|econo?m|ecno?m|\becon\b|expensive|conced|best\s*figure|most\s*wickets?|wickets?\s*taken|leading\s*wicket/.test(q)) {
    pushUnique('get_bowling_stats');
  }
  if (/how\s*many\s*wickets?|wickets?\s*(have\s*)?fall|dismissal|fall\s*of|out\b/.test(q)) {
    pushUnique('get_wickets');
  }
  if (/batter|batting|strike\s*rate|\bsr\b|six|6s|four|4s|boundar|scorecard|player|top\s*\d/.test(q)) {
    pushUnique('get_batting_stats');
  }
  const overMatch = q.match(/over\s*(\d+)/);
  if (overMatch) {
    const innMatch = q.match(/innings?\s*(\d)/);
    pushUnique('get_over_summary', {
      innings: innMatch ? Number(innMatch[1]) : 1,
      over: Number(overMatch[1]),
    });
  }
  if (/last|recent|previous|latest\s*ball/.test(q)) {
    const nMatch = q.match(/last\s*(\d+)/);
    pushUnique('get_recent_balls', { n: nMatch ? Math.min(20, Math.max(1, Number(nMatch[1]))) : 6 });
  }
  if (calls.length === 0 || /current\s*score|score\b|run\s*rate|\brr\b|summary|total|status/.test(q)) {
    pushUnique('get_scoreboard');
  }
  return calls.slice(0, 4);
}
