export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BallTrajectoryInput {
  seq: number;
  runs: number;
  extras: number;
  extraType: 'wd' | 'nb' | 'b' | 'lb' | null;
  wicket: boolean;
  shotZone?: string | null;
}

export const RUN_TYPE_COLORS: Record<6 | 4 | 3 | 2 | 1, string> = {
  6: '#B91C1C', // Deep Crimson — massive sixes clearing the rope
  4: '#E05A2B', // Terracotta Boundary Orange — crisp fours to the cushion
  3: '#D97706', // Golden Amber — deep outfield threes
  2: '#0F766E', // Deep Teal — sharp twos past the ring
  1: '#F7F3EB', // Sunlit Ivory — high-contrast singles over mowed green turf
};

export function colorForRunOutcome(runs: number, wicket = false): string {
  if (wicket) return '#1C1E21';
  if (runs >= 6) return RUN_TYPE_COLORS[6];
  if (runs === 4) return RUN_TYPE_COLORS[4];
  if (runs === 3) return RUN_TYPE_COLORS[3];
  if (runs === 2) return RUN_TYPE_COLORS[2];
  if (runs === 1) return RUN_TYPE_COLORS[1];
  return '#6B635B';
}

export interface DeliveryTrajectory {
  /** Bowling delivery segment: release -> pitch bounce -> stumps/bat */
  release: Vec3;
  bounce: Vec3;
  contact: Vec3;
  /** Post-contact shot arc (optional for dots/wides/wickets) */
  hasShot: boolean;
  shotApex: Vec3;
  shotEnd: Vec3;
  /** Angle in degrees around outfield (0 = straight down the ground toward bowler) */
  azimuthDeg: number;
  /** Visual accent color uniquely distinguishing 6 / 4 / 3 / 2 / 1 / W */
  colorHex: string;
  /** Human-readable outcome label for the broadcast chyron */
  outcomeLabel: string;
}

const ZONE_ANGLES_DEG: Record<string, number> = {
  'mid-off': 15,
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
  'mid-on': 345,
};

/**
 * Maps a simulated/live `BallEvent` to deterministic 3D stadium coordinates
 * (units ≈ meters, pitch runs along Z from bowler Z = -10.5 to batter Z = +10.5).
 * Explicitly illustrative — derived from outcome & `shotZone`, not Hawk-Eye tracking.
 */
export function buildDeliveryTrajectory(ball: BallTrajectoryInput): DeliveryTrajectory {
  const jitter = ((ball.seq * 17) % 16) - 8;
  const baseAngle = ZONE_ANGLES_DEG[ball.shotZone ?? 'cover'] ?? ((ball.seq * 43) % 360);
  const azimuthDeg = baseAngle + jitter;
  const rad = (azimuthDeg * Math.PI) / 180;

  // Bowler release slightly wide of the crease on Z = -10.5
  const overRoundSide = ball.seq % 2 === 0 ? 0.55 : -0.55;
  const release: Vec3 = { x: overRoundSide, y: 2.05, z: -10.5 };

  // Pitch bounce length varies deterministically (yorker, good length, short)
  const lengthShift = ((ball.seq * 11) % 30) / 10; // 0.0 .. 2.9 m
  const bounceZ = ball.runs === 6 ? 4.2 : 3.2 + lengthShift;
  const bounceX =
    ball.extraType === 'wd'
      ? (ball.seq % 2 === 0 ? 1.45 : -1.45)
      : ((ball.seq * 7) % 7 - 3) * 0.08;
  const bounce: Vec3 = { x: bounceX, y: 0.06, z: bounceZ };

  // Contact point near batting crease (Z = +9.8)
  const contactY = ball.wicket ? 0.68 : ball.extraType === 'wd' ? 0.9 : 0.6 + (ball.runs >= 4 ? 0.25 : 0.1);
  const contact: Vec3 = {
    x: ball.extraType === 'wd' ? bounceX * 1.15 : bounceX * 0.35,
    y: contactY,
    z: 9.8,
  };

  let shotDist = 0;
  let apexY = 0.5;
  if (ball.runs >= 6) {
    shotDist = 42.5; // sails cleanly over the 36m stadium rope
    apexY = 13.5;
  } else if (ball.runs === 4) {
    shotDist = 36.2; // reaches the boundary cushion
    apexY = ball.seq % 3 === 0 ? 4.8 : 1.3;
  } else if (ball.runs === 3) {
    shotDist = 29.5; // deep outfield run-three
    apexY = 3.1;
  } else if (ball.runs === 2) {
    shotDist = 22.8; // past 30-yard circle
    apexY = 2.0;
  } else if (ball.runs === 1) {
    shotDist = 14.8; // crisp single inside/around the ring
    apexY = 1.05;
  }

  // Coordinate frame: 0° = straight toward bowler (-Z), 90° = off-side (+X)
  const endX = Math.sin(rad) * shotDist;
  const endZ = -Math.cos(rad) * shotDist + 9.8 * (1 - Math.min(1, shotDist / 36));
  const clampedRadius = Math.hypot(endX, endZ);
  const finalScale = clampedRadius > 41 ? 41 / clampedRadius : 1;

  const shotEnd: Vec3 = {
    x: endX * finalScale,
    y: ball.runs >= 6 ? 1.4 : 0.14,
    z: endZ * finalScale,
  };

  const shotApex: Vec3 = {
    x: (contact.x + shotEnd.x) * 0.5,
    y: apexY,
    z: (contact.z + shotEnd.z) * 0.5,
  };

  const hasShot = !ball.wicket && ball.runs > 0 && ball.extraType !== 'wd';
  const colorHex = colorForRunOutcome(ball.runs, ball.wicket);

  const outcomeLabel = ball.wicket
    ? 'WICKET!'
    : ball.runs === 6
      ? 'SIX'
      : ball.runs === 4
        ? 'FOUR'
        : ball.extraType === 'wd'
          ? 'WIDE'
          : ball.extraType === 'nb'
            ? 'NO BALL'
            : ball.runs === 0
              ? 'DOT BALL'
              : `${ball.runs} RUN${ball.runs === 1 ? '' : 'S'}`;

  return {
    release,
    bounce,
    contact,
    hasShot,
    shotApex,
    shotEnd,
    azimuthDeg,
    colorHex,
    outcomeLabel,
  };
}
