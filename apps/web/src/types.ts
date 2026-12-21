export type MatchFormat = 'ALL' | 'TEST' | 'ODI' | 'T20';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface ScoreSnapshot {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export interface MatchSummary {
  id: string;
  teams: {
    a: string;
    b: string;
    aShort: string;
    bShort: string;
  };
  format: 'TEST' | 'ODI' | 'T20';
  series: string;
  venue: string;
  totalOvers: number;
  status: 'scheduled' | 'live' | 'completed';
  sessionNote?: string | null;
  score: ScoreSnapshot;
  inningsScores?: ScoreSnapshot[];
  nextSeq: number;
}

export interface BallEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType: 'wd' | 'nb' | 'b' | 'lb' | null;
  isLegal: boolean;
  wicket: boolean;
  dismissal?: string | null;
  shotZone?: string | null;
  batter: string;
  bowler: string;
  commentary?: string;
  createdAt?: string;
  score?: ScoreSnapshot;
}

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

export interface WicketEvent {
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  dismissal: string;
}

export interface InningsSummaryData {
  innings: number;
  highlights: string[];
  createdAt?: string;
}

export interface ScorecardPayload {
  match: Omit<MatchSummary, 'score' | 'nextSeq'>;
  scoreboard: {
    matchId: string;
    teams: { a: string; b: string };
    status: string;
    innings: ScoreSnapshot[];
    current: ScoreSnapshot;
  };
  batting: BattingStat[];
  bowling: BowlingStat[];
  wickets: WicketEvent[];
  summaries: InningsSummaryData[];
  predictionWindow: {
    innings: number;
    over: number;
    status: 'open' | 'locked' | 'completed';
  };
}

export interface LeaderboardEntry {
  user: string;
  points: number;
}

export interface UserPrediction {
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
}

export interface OverResult {
  innings: number;
  over: number;
  runs: number;
  bucket: PredictionBucket;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  user: string;
  text: string;
  moderation: 'ok' | 'flagged';
  createdAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}
