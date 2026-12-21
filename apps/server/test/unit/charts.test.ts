import { describe, expect, it } from 'vitest';
import { buildMatchChartData } from '../../../web/src/utils/chartData.js';
import type { BallEvent } from '../../../web/src/types.js';

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  return {
    type: 'ball',
    matchId: 'demo',
    innings: 1,
    over: 1,
    ball: 1,
    runs: 1,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: false,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ...overrides,
  };
}

describe('buildMatchChartData', () => {
  it('handles empty ball lists safely', () => {
    const res = buildMatchChartData([]);
    expect(res.innings1).toEqual([]);
    expect(res.innings2).toEqual([]);
    expect(res.maxOver).toBe(1);
    expect(res.sessionBreakOver).toBeNull();
  });

  it('computes dual-innings cumulative worm totals, wickets, and run rates', () => {
    const balls: BallEvent[] = [
      // Innings 1, over 1 (6 legal balls, 10 runs, 1 wicket)
      makeBall({ seq: 1, innings: 1, over: 1, ball: 1, runs: 4 }),
      makeBall({ seq: 2, innings: 1, over: 1, ball: 2, runs: 0, wicket: true }),
      makeBall({ seq: 3, innings: 1, over: 1, ball: 3, runs: 1 }),
      makeBall({ seq: 4, innings: 1, over: 1, ball: 3, runs: 0, extras: 1, extraType: 'wd', isLegal: false }),
      makeBall({ seq: 5, innings: 1, over: 1, ball: 4, runs: 4 }),
      // Innings 1, over 2 (2 legal balls, 6 runs)
      makeBall({ seq: 6, innings: 1, over: 2, ball: 1, runs: 6 }),
      // Innings 2, over 1 (1 legal ball, 2 runs)
      makeBall({ seq: 7, innings: 2, over: 1, ball: 1, runs: 2 }),
    ];

    const res = buildMatchChartData(balls, 'TEA BREAK');
    expect(res.innings1).toHaveLength(2);
    expect(res.innings1[0].runs).toBe(10);
    expect(res.innings1[0].cumulativeRuns).toBe(10);
    expect(res.innings1[0].wickets).toBe(1);
    expect(res.innings1[0].legalBalls).toBe(4);
    expect(res.innings1[1].cumulativeRuns).toBe(16);
    expect(res.innings1[1].cumulativeWickets).toBe(1);
    expect(res.innings2).toHaveLength(1);
    expect(res.innings2[0].cumulativeRuns).toBe(2);
    expect(res.maxOver).toBe(2);
    expect(res.maxCumulativeRuns).toBe(16);
    expect(res.maxOverRuns).toBe(10);
    expect(res.sessionBreakOver).toBe(2);
  });
});
