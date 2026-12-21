import { describe, expect, it } from 'vitest';
import { buildMatchChartData, type ChartBallInput } from '../../../web/src/utils/chartData.js';

function makeBall(overrides: Partial<ChartBallInput> = {}): ChartBallInput {
  return {
    innings: 1,
    over: 1,
    runs: 1,
    extras: 0,
    isLegal: true,
    wicket: false,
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
    const balls: ChartBallInput[] = [
      // Innings 1, over 1 (4 legal balls, 10 runs, 1 wicket)
      makeBall({ innings: 1, over: 1, runs: 4 }),
      makeBall({ innings: 1, over: 1, runs: 0, wicket: true }),
      makeBall({ innings: 1, over: 1, runs: 1 }),
      makeBall({ innings: 1, over: 1, runs: 0, extras: 1, isLegal: false }),
      makeBall({ innings: 1, over: 1, runs: 4 }),
      // Innings 1, over 2 (1 legal ball, 6 runs)
      makeBall({ innings: 1, over: 2, runs: 6 }),
      // Innings 2, over 1 (1 legal ball, 2 runs)
      makeBall({ innings: 2, over: 1, runs: 2 }),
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
