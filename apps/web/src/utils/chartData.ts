export interface ChartBallInput {
  innings: number;
  over: number;
  ball?: number;
  runs: number;
  extras: number;
  isLegal: boolean;
  wicket: boolean;
  batter?: string;
  bowler?: string;
  dismissal?: string | null;
}

export interface WicketMarkerDetail {
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  dismissal: string;
}

export interface OverBucketPoint {
  over: number;
  overProgress: number;
  overLabel: string;
  isComplete: boolean;
  runs: number;
  cumulativeRuns: number;
  wickets: number;
  wicketDetails: WicketMarkerDetail[];
  cumulativeWickets: number;
  legalBalls: number;
  runRate: number;
}

export interface DualInningsChartData {
  innings1: OverBucketPoint[];
  innings2: OverBucketPoint[];
  maxOver: number;
  maxCumulativeRuns: number;
  maxOverRuns: number;
  maxRunRate: number;
  sessionBreakOver: number | null;
}

export interface PartnershipSummary {
  runs: number;
  balls: number;
  runRate: number;
  batterA?: { name: string; runs: number; balls: number };
  batterB?: { name: string; runs: number; balls: number };
}

/**
 * Formats 1-indexed DB (over, ball) into standard cricket over notation:
 * (1, 1) -> "0.1", (1, 6) -> "1.0", (20, 4) -> "19.4", (20, 6) -> "20.0".
 */
export function formatCricketOverBall(over: number, ball: number): string {
  const safeOver = Math.max(1, Math.floor(over));
  const safeBall = Math.max(0, Math.floor(ball));
  if (safeBall >= 6) return `${safeOver}.0`;
  return `${safeOver - 1}.${safeBall}`;
}

/**
 * Computes the true active partnership since the last wicket in the given innings
 * (Cricbuzz-style: runs(balls) · RR).
 */
export function computeCurrentPartnership(
  balls: ChartBallInput[],
  innings: number,
): PartnershipSummary {
  const innBalls = balls.filter((b) => b.innings === innings);
  if (innBalls.length === 0) return { runs: 0, balls: 0, runRate: 0 };

  let lastWicketIdx = -1;
  for (let i = innBalls.length - 1; i >= 0; i -= 1) {
    if (innBalls[i].wicket) {
      lastWicketIdx = i;
      break;
    }
  }

  const pBalls = innBalls.slice(lastWicketIdx + 1);
  let runs = 0;
  let legalBalls = 0;
  const byBatter = new Map<string, { runs: number; balls: number }>();

  for (const b of pBalls) {
    runs += (b.runs ?? 0) + (b.extras ?? 0);
    if (b.isLegal) legalBalls += 1;
    if (b.batter) {
      const prev = byBatter.get(b.batter) ?? { runs: 0, balls: 0 };
      prev.runs += b.runs ?? 0;
      if (b.isLegal) prev.balls += 1;
      byBatter.set(b.batter, prev);
    }
  }

  const runRate = legalBalls > 0 ? Number(((runs / legalBalls) * 6).toFixed(2)) : 0;
  const pairs = [...byBatter.entries()].map(([name, s]) => ({ name, ...s }));

  return {
    runs,
    balls: legalBalls,
    runRate,
    batterA: pairs[0],
    batterB: pairs[1],
  };
}

/**
 * Aggregates ball-by-ball events into per-over series for both innings:
 * - Cumulative runs (Worm line chart for T20 / ODI)
 * - Runs per over (Manhattan bars & Test Combo Bar layer)
 * - Cumulative run rate (Test Combo Line overlay)
 * - Wicket ball markers with exact dismissal details for hover tooltips
 */
export function buildMatchChartData(
  balls: ChartBallInput[],
  sessionNote?: string | null,
): DualInningsChartData {
  const aggregate = (innings: number): OverBucketPoint[] => {
    const filtered = balls.filter((b) => b.innings === innings);
    if (filtered.length === 0) return [];

    const byOver = new Map<
      number,
      { runs: number; wickets: number; wicketDetails: WicketMarkerDetail[]; legalBalls: number }
    >();
    for (const b of filtered) {
      const overNo = Math.max(1, b.over);
      const prev = byOver.get(overNo) ?? { runs: 0, wickets: 0, wicketDetails: [], legalBalls: 0 };
      prev.runs += (b.runs ?? 0) + (b.extras ?? 0);
      if (b.wicket) {
        prev.wickets += 1;
        prev.wicketDetails.push({
          over: overNo,
          ball: b.ball ?? 0,
          batter: b.batter ?? 'Batter',
          bowler: b.bowler ?? 'Bowler',
          dismissal: b.dismissal ?? 'out',
        });
      }
      if (b.isLegal) prev.legalBalls += 1;
      byOver.set(overNo, prev);
    }

    const sortedOvers = [...byOver.keys()].sort((a, b) => a - b);
    let cumRuns = 0;
    let cumWickets = 0;
    let cumLegal = 0;

    return sortedOvers.map((over) => {
      const entry = byOver.get(over)!;
      cumRuns += entry.runs;
      cumWickets += entry.wickets;
      cumLegal += entry.legalBalls;
      const runRate = cumLegal > 0 ? Number(((cumRuns / cumLegal) * 6).toFixed(2)) : 0;
      const isComplete = entry.legalBalls >= 6;
      const overProgress = isComplete
        ? over
        : entry.legalBalls > 0
          ? Number(((over - 1) + Math.min(6, entry.legalBalls) / 6).toFixed(3))
          : Number(((over - 1) + 0.08).toFixed(3));
      const overLabel = isComplete ? `${over}.0` : `${over - 1}.${entry.legalBalls}`;
      return {
        over,
        overProgress,
        overLabel,
        isComplete,
        runs: entry.runs,
        cumulativeRuns: cumRuns,
        wickets: entry.wickets,
        wicketDetails: entry.wicketDetails,
        cumulativeWickets: cumWickets,
        legalBalls: entry.legalBalls,
        runRate,
      };
    });
  };

  const innings1 = aggregate(1);
  const innings2 = aggregate(2);
  const all = [...innings1, ...innings2];

  const maxOver = Math.max(1, ...all.map((p) => p.over));
  const maxCumulativeRuns = Math.max(10, ...all.map((p) => p.cumulativeRuns));
  const maxOverRuns = Math.max(6, ...all.map((p) => p.runs));
  const maxRunRate = Math.max(3, ...all.map((p) => p.runRate));

  const sessionBreakOver =
    sessionNote && sessionNote.trim().length > 0 && innings1.length > 0
      ? innings1[innings1.length - 1].over
      : null;

  return {
    innings1,
    innings2,
    maxOver,
    maxCumulativeRuns,
    maxOverRuns,
    maxRunRate,
    sessionBreakOver,
  };
}
