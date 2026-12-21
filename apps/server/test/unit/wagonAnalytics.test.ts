import { describe, expect, it } from 'vitest';
import {
  computeEightZoneStats,
  extractUniquePlayers,
  pitchLengthOfBall,
  wedgeIndexForDeg,
  type WagonBallInput,
} from '../../../web/src/utils/wagonAnalytics.js';

function makeBall(overrides: Partial<WagonBallInput> & { seq: number }): WagonBallInput {
  return {
    innings: 1,
    over: 1,
    ball: 1,
    runs: 1,
    extras: 0,
    extraType: null,
    wicket: false,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    shotZone: 'cover',
    ...overrides,
  };
}

describe('wagonAnalytics', () => {
  it('maps degrees to the correct 8 compass wedges', () => {
    expect(wedgeIndexForDeg(0)).toBe(0); // Straight
    expect(wedgeIndexForDeg(355)).toBe(0); // Straight
    expect(wedgeIndexForDeg(85)).toBe(2); // Covers
    expect(wedgeIndexForDeg(285)).toBe(6); // Sq. Leg (247.5..292.5)
    expect(wedgeIndexForDeg(305)).toBe(7); // Mid-wicket (292.5..337.5)
  });

  it('computes 8-zone run percentages and identifies hotspot', () => {
    const balls = [
      makeBall({ seq: 1, runs: 4, shotZone: 'cover' }),
      makeBall({ seq: 2, runs: 6, shotZone: 'cover' }),
      makeBall({ seq: 3, runs: 2, shotZone: 'mid-wicket' }),
      makeBall({ seq: 4, runs: 0, extras: 1, extraType: 'wd', shotZone: 'wide' }),
    ];
    const res = computeEightZoneStats(balls);
    expect(res.totalRuns).toBe(12);
    expect(res.hotspotId).toBe('cover');
    const covers = res.zones.find((z) => z.id === 'cover')!;
    expect(covers.runs).toBe(10);
    expect(covers.fours).toBe(1);
    expect(covers.sixes).toBe(1);
    expect(covers.pct).toBe(83);
  });

  it('buckets pitch lengths deterministically across yorker/full/good/short', () => {
    const buckets = new Set(
      Array.from({ length: 30 }, (_, i) => pitchLengthOfBall({ seq: i + 1, runs: 1 })),
    );
    expect(buckets.has('yorker')).toBe(true);
    expect(buckets.has('full')).toBe(true);
    expect(buckets.has('good')).toBe(true);
    expect(buckets.has('short')).toBe(true);
  });

  it('extracts unique batters, bowlers, and innings', () => {
    const balls = [
      makeBall({ seq: 1, innings: 1, batter: 'R. Sharma', bowler: 'M. Starc' }),
      makeBall({ seq: 2, innings: 2, batter: 'T. Head', bowler: 'J. Bumrah' }),
    ];
    const res = extractUniquePlayers(balls);
    expect(res.batters).toEqual(['R. Sharma', 'T. Head']);
    expect(res.bowlers).toEqual(['M. Starc', 'J. Bumrah']);
    expect(res.innings).toEqual([1, 2]);
  });
});
