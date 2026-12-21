export type WagonLens = 'live' | 'players' | 'pitch' | 'compare';
export type PitchLengthBucket = 'all' | 'yorker' | 'full' | 'good' | 'short';

export interface WagonBallInput {
  seq: number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType: 'wd' | 'nb' | 'b' | 'lb' | null;
  wicket: boolean;
  batter: string;
  bowler: string;
  shotZone?: string | null;
  dismissal?: string | null;
}

export interface ZoneStat {
  id: string;
  label: string;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  pct: number;
}

export const EIGHT_ZONES: Array<{ id: string; label: string; startDeg: number; endDeg: number }> = [
  { id: 'straight', label: 'Straight', startDeg: 337.5, endDeg: 22.5 },
  { id: 'long-off', label: 'Long-off', startDeg: 22.5, endDeg: 67.5 },
  { id: 'cover', label: 'Covers', startDeg: 67.5, endDeg: 112.5 },
  { id: 'third-man', label: '3rd Man', startDeg: 112.5, endDeg: 157.5 },
  { id: 'keeper', label: 'Behind', startDeg: 157.5, endDeg: 202.5 },
  { id: 'fine-leg', label: 'Fine Leg', startDeg: 202.5, endDeg: 247.5 },
  { id: 'square-leg', label: 'Sq. Leg', startDeg: 247.5, endDeg: 292.5 },
  { id: 'mid-wicket', label: 'Mid-wkt', startDeg: 292.5, endDeg: 337.5 },
];

const SHOT_ZONE_TO_DEG: Record<string, number> = {
  'mid-off': 15,
  'mid-on': 345,
  'long-off': 32,
  'extra-cover': 55,
  cover: 76,
  point: 108,
  'third-man': 150,
  keeper: 180,
  'fine-leg': 212,
  'deep-square': 250,
  'mid-wicket': 285,
  'long-on': 326,
};

export function azimuthForShotZone(shotZone: string | null | undefined, seq: number): number {
  const jitter = ((seq * 17) % 16) - 8;
  const base = SHOT_ZONE_TO_DEG[shotZone ?? 'cover'] ?? ((seq * 43) % 360);
  return ((base + jitter) % 360 + 360) % 360;
}

export function wedgeIndexForDeg(deg: number): number {
  const norm = ((deg % 360) + 360) % 360;
  return Math.floor(((norm + 22.5) % 360) / 45);
}

/**
 * Deterministic pitch-length bucket matching `trajectory.ts` bounce Z coordinate:
 * yorker >= 5.5m, full 4.5..5.5m, good 3.7..4.5m, short < 3.7m.
 */
export function pitchLengthOfBall(ball: Pick<WagonBallInput, 'seq' | 'runs'>): Exclude<PitchLengthBucket, 'all'> {
  const lengthShift = ((ball.seq * 11) % 30) / 10;
  const bounceZ = ball.runs === 6 ? 4.2 : 3.2 + lengthShift;
  if (bounceZ >= 5.4) return 'yorker';
  if (bounceZ >= 4.6) return 'full';
  if (bounceZ >= 3.8) return 'good';
  return 'short';
}

export function computeEightZoneStats(balls: WagonBallInput[]): {
  zones: ZoneStat[];
  totalRuns: number;
  hotspotId: string | null;
} {
  const stats: ZoneStat[] = EIGHT_ZONES.map((z) => ({
    ...z,
    midDeg: z.id === 'straight' ? 0 : (z.startDeg + z.endDeg) / 2,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    pct: 0,
  }));

  let totalRuns = 0;
  for (const b of balls) {
    if (b.runs <= 0 || b.extraType === 'wd') continue;
    const deg = azimuthForShotZone(b.shotZone, b.seq);
    const idx = wedgeIndexForDeg(deg);
    const z = stats[idx];
    z.runs += b.runs;
    z.balls += 1;
    if (b.runs === 4) z.fours += 1;
    if (b.runs === 6) z.sixes += 1;
    totalRuns += b.runs;
  }

  let hotspotId: string | null = null;
  let bestRuns = 0;
  for (const z of stats) {
    z.pct = totalRuns > 0 ? Math.round((z.runs / totalRuns) * 100) : 0;
    if (z.runs > bestRuns) {
      bestRuns = z.runs;
      hotspotId = z.id;
    }
  }

  return { zones: stats, totalRuns, hotspotId };
}

export function extractUniquePlayers(balls: WagonBallInput[]): {
  batters: string[];
  bowlers: string[];
  innings: number[];
} {
  const batters = new Set<string>();
  const bowlers = new Set<string>();
  const innings = new Set<number>();
  for (const b of balls) {
    if (b.batter) batters.add(b.batter);
    if (b.bowler) bowlers.add(b.bowler);
    innings.add(b.innings);
  }
  return {
    batters: [...batters],
    bowlers: [...bowlers],
    innings: [...innings].sort((a, b) => a - b),
  };
}
