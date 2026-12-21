import { describe, expect, it } from 'vitest';
import {
  buildMatchChartData,
  computeCurrentPartnership,
  formatCricketOverBall,
  type ChartBallInput,
} from '../../../web/src/utils/chartData.js';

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
    expect(res.innings1[0].wicketDetails).toHaveLength(1);
    expect(res.innings1[0].legalBalls).toBe(4);
    expect(res.innings1[0].isComplete).toBe(false);
    expect(res.innings1[0].overLabel).toBe('0.4');
    expect(res.innings1[0].overProgress).toBeCloseTo(4 / 6, 2);
    expect(res.innings1[1].cumulativeRuns).toBe(16);
    expect(res.innings1[1].cumulativeWickets).toBe(1);
    expect(res.innings1[1].overLabel).toBe('1.1');
    expect(res.innings2).toHaveLength(1);
    expect(res.innings2[0].cumulativeRuns).toBe(2);
    expect(res.innings2[0].overLabel).toBe('0.1');
    expect(res.innings2[0].overProgress).toBeCloseTo(1 / 6, 2);
    expect(res.maxOver).toBe(2);
    expect(res.maxCumulativeRuns).toBe(16);
    expect(res.maxOverRuns).toBe(10);
    expect(res.sessionBreakOver).toBe(2);
  });

  it('computes active partnership runs, balls, and run rate since the last wicket', () => {
    const balls: ChartBallInput[] = [
      makeBall({ innings: 1, over: 1, runs: 4, batter: 'R. Sharma' }),
      makeBall({ innings: 1, over: 1, runs: 0, wicket: true, batter: 'R. Sharma' }),
      makeBall({ innings: 1, over: 1, runs: 2, batter: 'S. Gill' }),
      makeBall({ innings: 1, over: 1, runs: 4, batter: 'V. Kohli' }),
      makeBall({ innings: 1, over: 1, runs: 0, extras: 1, isLegal: false, batter: 'V. Kohli' }),
      makeBall({ innings: 1, over: 1, runs: 6, batter: 'V. Kohli' }),
    ];

    const p = computeCurrentPartnership(balls, 1);
    expect(p.runs).toBe(13); // 2 + 4 + 1(wd) + 6
    expect(p.balls).toBe(3); // legal balls only
    expect(p.runRate).toBe(26);
    expect(p.batterA?.name).toBe('S. Gill');
    expect(p.batterB?.name).toBe('V. Kohli');
  });

  it('formats 1-indexed (over, ball) into standard cricket over notation', () => {
    expect(formatCricketOverBall(1, 1)).toBe('0.1');
    expect(formatCricketOverBall(1, 6)).toBe('1.0');
    expect(formatCricketOverBall(16, 6)).toBe('16.0');
    expect(formatCricketOverBall(20, 4)).toBe('19.4');
    expect(formatCricketOverBall(20, 6)).toBe('20.0');
  });
});
