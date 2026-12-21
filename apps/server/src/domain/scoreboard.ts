export interface ScoreSnapshot {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export interface BallInput {
  innings: number;
  runsBat: number;
  extras: number;
  isLegal: boolean;
  isWicket: boolean;
}

export function initialScoreState(innings = 1): ScoreSnapshot {
  return {
    innings,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
  };
}

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

/**
 * Pure event-sourced reducer: applies a single ball to the current score state.
 * Legal balls increment the over count; wides and no-balls do not.
 */
export function applyBall(state: ScoreSnapshot, ball: BallInput): ScoreSnapshot {
  const base =
    ball.innings !== state.innings
      ? initialScoreState(ball.innings)
      : state;

  const runs = base.runs + ball.runsBat + ball.extras;
  const wickets = base.wickets + (ball.isWicket ? 1 : 0);
  const legalBalls = base.legalBalls + (ball.isLegal ? 1 : 0);

  return {
    innings: ball.innings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
  };
}

export function rebuildScore(balls: BallInput[], innings = 1): ScoreSnapshot {
  let state = initialScoreState(innings);
  for (const ball of balls) {
    if (ball.innings === innings) {
      state = applyBall(state, ball);
    }
  }
  return state;
}
