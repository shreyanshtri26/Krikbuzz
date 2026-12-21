import React from 'react';
import { Bell, BellRing } from 'lucide-react';
import type { BallEvent, BattingStat, BowlingStat, MatchSummary, ScoreSnapshot } from '../types';
import { computeCurrentPartnership } from '../utils/chartData';
import { TeamFlag } from './TeamFlag';

interface BroadcastBannerProps {
  match: MatchSummary;
  score: ScoreSnapshot;
  batting: BattingStat[];
  bowling: BowlingStat[];
  recentBalls: BallEvent[];
  pushSubscribed: boolean;
  onEnablePush: () => void;
}

function pillClass(b: BallEvent): string {
  if (b.wicket || b.runs >= 4) return 'bg-terracotta text-white border-terracotta';
  if (b.extraType === 'wd' || b.extraType === 'nb') return 'bg-sand text-charcoal border-sandstone';
  return 'bg-parchment text-charcoal border-sandstone';
}

function pillText(b: BallEvent): string {
  if (b.wicket) return 'W';
  if (b.extraType === 'wd') return 'Wd';
  if (b.extraType === 'nb') return b.runs > 0 ? `${b.runs}Nb` : 'Nb';
  return String(b.runs);
}

/** Computes a Cricbuzz-style match equation / status line for Innings 1, 2, or Final. */
function buildStatusEquation(
  match: MatchSummary,
  inn1: ScoreSnapshot | undefined,
  inn2: ScoreSnapshot | undefined,
  score: ScoreSnapshot,
): string {
  const maxLegal = Math.max(1, match.totalOvers * 6);

  if (match.status === 'completed' && inn1 && inn2) {
    if (inn2.runs > inn1.runs) {
      const wktsLeft = Math.max(1, 10 - inn2.wickets);
      return `${match.teams.b} won by ${wktsLeft} wkt${wktsLeft === 1 ? '' : 's'}`;
    }
    if (inn1.runs > inn2.runs) {
      const diff = inn1.runs - inn2.runs;
      return `${match.teams.a} won by ${diff} run${diff === 1 ? '' : 's'}`;
    }
    return 'Match tied';
  }

  if (score.innings === 2 && inn1) {
    const target = inn1.runs + 1;
    const needed = Math.max(0, target - score.runs);
    const ballsLeft = Math.max(0, maxLegal - score.legalBalls);
    if (needed === 0) {
      const wktsLeft = Math.max(1, 10 - score.wickets);
      return `${match.teams.b} won by ${wktsLeft} wkt${wktsLeft === 1 ? '' : 's'}`;
    }
    const rrr = ballsLeft > 0 ? ((needed / ballsLeft) * 6).toFixed(2) : '—';
    return `${match.teams.bShort} need ${needed} run${needed === 1 ? '' : 's'} in ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'} · RRR ${rrr}`;
  }

  const proj = Math.round(score.runRate * match.totalOvers);
  return `${match.teams.aShort} batting · CRR ${score.runRate.toFixed(2)} · Proj ${proj}`;
}

export const BroadcastBanner: React.FC<BroadcastBannerProps> = ({
  match,
  score,
  batting,
  bowling,
  recentBalls,
  pushSubscribed,
  onEnablePush,
}) => {
  const inn = score.innings || 1;
  const isCompleted = match.status === 'completed';

  // Resolve both innings snapshots accurately (live WS overrides matching innings)
  const storedInn1 = match.inningsScores?.find((s) => s.innings === 1);
  const storedInn2 = match.inningsScores?.find((s) => s.innings === 2);
  const inn1: ScoreSnapshot | undefined = inn === 1 ? score : storedInn1;
  const inn2: ScoreSnapshot | undefined = inn === 2 ? score : storedInn2;

  const teamAWon = isCompleted && inn1 && inn2 && inn1.runs > inn2.runs;
  const teamBWon = isCompleted && inn1 && inn2 && inn2.runs > inn1.runs;

  const teamABadge = teamAWon
    ? { label: 'WON', cls: 'bg-pitch/15 text-pitch border-pitch/30' }
    : inn === 1 && !isCompleted
      ? { label: 'BATTING', cls: 'bg-terracotta/15 text-terracotta border-terracotta/30' }
      : { label: 'BATTED', cls: 'bg-sand text-taupe border-sandstone' };

  const teamBBadge = teamBWon
    ? { label: 'WON', cls: 'bg-pitch/15 text-pitch border-pitch/30' }
    : inn === 2 && !isCompleted
      ? { label: 'BATTING', cls: 'bg-terracotta/15 text-terracotta border-terracotta/30' }
      : inn2
        ? { label: 'BATTED', cls: 'bg-sand text-taupe border-sandstone' }
        : { label: 'BOWLING', cls: 'bg-sand text-taupe border-sandstone' };

  const activeBatters = batting
    .filter((b) => b.innings === inn && !b.dismissal)
    .slice(0, 2);
  const lastBall = recentBalls[recentBalls.length - 1];
  const activeBowler =
    (lastBall && bowling.find((bw) => bw.innings === inn && bw.bowler === lastBall.bowler)) ??
    bowling.filter((bw) => bw.innings === inn)[0] ??
    null;

  const partnership = computeCurrentPartnership(recentBalls, inn);
  const lastSix = recentBalls.slice(-6);
  const maxLegal = Math.max(1, match.totalOvers * 6);
  const progressPct = Math.min(100, Math.round((score.legalBalls / maxLegal) * 100));
  const statusEquation = buildStatusEquation(match, inn1, inn2, score);

  return (
    <section
      data-testid="broadcast-banner"
      aria-label="Live broadcast summary"
      className="rounded-xl bg-grad-surface border border-sandstone overflow-hidden shadow-card"
    >
      <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Column 1: Cricbuzz-style Two-Team Score Stack (BATTED / BATTING / BOWLING / WON) */}
        <div className="lg:col-span-5 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-taupe">
              {match.format} · Innings {inn} {isCompleted ? '· Final' : ''}
            </span>
            {match.sessionNote ? (
              <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-terracotta/15 text-terracotta border border-terracotta/30">
                {match.sessionNote}
              </span>
            ) : !isCompleted ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-pitch">
                <span className="w-1.5 h-1.5 rounded-full bg-pitch animate-live-pulse" />
                LIVE
              </span>
            ) : null}
          </div>

          {/* Team A (Always Innings 1 Batting Team) */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TeamFlag code={match.teams.aShort} size="sm" />
              <span
                className={`font-display text-sm sm:text-base truncate ${
                  inn === 1 || teamAWon ? 'font-bold text-charcoal' : 'font-semibold text-taupe'
                }`}
              >
                {match.teams.a}
              </span>
              <span
                className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border flex-shrink-0 ${teamABadge.cls}`}
              >
                {teamABadge.label}
              </span>
            </div>
            <div className="font-mono tabular-nums text-right flex-shrink-0">
              {inn1 ? (
                <>
                  <span
                    className={`${
                      inn === 1 ? 'text-xl sm:text-2xl font-bold text-charcoal' : 'text-sm sm:text-base font-bold text-taupe'
                    }`}
                  >
                    {inn1.runs}
                    <span className={inn === 1 ? 'text-terracotta' : 'text-taupe/70'}>/</span>
                    {inn1.wickets}
                  </span>
                  <span className="ml-1.5 text-[11px] text-taupe">({inn1.overs})</span>
                </>
              ) : (
                <span className="text-xs text-taupe">—</span>
              )}
            </div>
          </div>

          {/* Team B (Innings 2 Batting Team / Bowling in Innings 1) */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TeamFlag code={match.teams.bShort} size="sm" />
              <span
                className={`font-display text-sm sm:text-base truncate ${
                  inn === 2 || teamBWon ? 'font-bold text-charcoal' : 'font-semibold text-taupe'
                }`}
              >
                {match.teams.b}
              </span>
              <span
                className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border flex-shrink-0 ${teamBBadge.cls}`}
              >
                {teamBBadge.label}
              </span>
            </div>
            <div className="font-mono tabular-nums text-right flex-shrink-0">
              {inn2 ? (
                <>
                  <span
                    className={`${
                      inn === 2 ? 'text-xl sm:text-2xl font-bold text-charcoal' : 'text-sm sm:text-base font-bold text-taupe'
                    }`}
                  >
                    {inn2.runs}
                    <span className={inn === 2 ? 'text-terracotta' : 'text-taupe/70'}>/</span>
                    {inn2.wickets}
                  </span>
                  <span className="ml-1.5 text-[11px] text-taupe">({inn2.overs})</span>
                </>
              ) : (
                <span className="text-xs font-sans text-taupe">Yet to bat</span>
              )}
            </div>
          </div>

          {/* Cricbuzz-style match equation / summary strip */}
          <div className="pt-1 text-[11px] sm:text-xs font-semibold text-terracotta truncate">
            {statusEquation}
          </div>
        </div>

        {/* Column 2: At the Crease + Current Bowler + Partnership RR */}
        <div className="lg:col-span-4 lg:border-x lg:border-sandstone/80 lg:px-4 space-y-1.5 text-xs">
          <div className="text-[9px] font-bold uppercase tracking-wider text-taupe">
            {isCompleted ? 'Innings Close' : 'At the Crease'}
          </div>
          {activeBatters.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {activeBatters.map((b, i) => (
                <span key={b.batter} className="inline-flex items-center gap-1 font-semibold text-charcoal">
                  <span className={i === 0 ? 'text-terracotta font-bold' : 'text-taupe'}>
                    {b.batter}
                    {i === 0 ? '*' : ''}
                  </span>
                  <span className="font-mono tabular-nums text-charcoal">
                    {b.runs}({b.balls})
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <div className="text-taupe">Innings {inn} summary updated</div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono pt-0.5">
            <span className="inline-flex items-center gap-1.5 text-taupe">
              P&apos;ship:{' '}
              <strong className="text-charcoal">
                {partnership.runs}({partnership.balls})
              </strong>
              <span className="px-1.5 py-0.5 rounded bg-parchment border border-sandstone text-[10px] font-bold text-terracotta">
                RR {partnership.runRate.toFixed(2)}
              </span>
            </span>
            {activeBowler && (
              <span className="text-taupe truncate">
                Bowl: <strong className="text-charcoal">{activeBowler.bowler}</strong>{' '}
                {activeBowler.wickets}-{activeBowler.runs} ({activeBowler.overs})
              </span>
            )}
          </div>
        </div>

        {/* Column 3: Last 6 balls + Wicket Alerts button */}
        <div className="lg:col-span-3 flex flex-col items-start lg:items-end gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
            <span className="text-[10px] font-bold uppercase tracking-wider text-taupe mr-0.5 flex-shrink-0">
              Last 6:
            </span>
            {lastSix.length === 0 ? (
              <span className="text-xs text-taupe">—</span>
            ) : (
              lastSix.map((b, idx) => {
                const prev = idx > 0 ? lastSix[idx - 1] : null;
                const isNewOver = prev !== null && (prev.over !== b.over || prev.innings !== b.innings);
                return (
                  <React.Fragment key={b.seq}>
                    {isNewOver && (
                      <span
                        aria-hidden="true"
                        className="text-taupe font-mono font-bold text-sm leading-none px-0.5 select-none flex-shrink-0"
                      >
                        |
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-full text-[11px] font-mono font-bold border tabular-nums flex-shrink-0 ${pillClass(b)}`}
                    >
                      {pillText(b)}
                    </span>
                  </React.Fragment>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={onEnablePush}
            disabled={pushSubscribed}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors flex-shrink-0 ${
              pushSubscribed
                ? 'bg-pitch/10 border-pitch/30 text-pitch'
                : 'bg-parchment border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta'
            }`}
          >
            {pushSubscribed ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            {pushSubscribed ? 'Alerts On' : 'Wicket Alerts'}
          </button>
        </div>
      </div>

      {/* Bottom Innings Progress Bar */}
      <div className="h-1.5 w-full bg-sandstone/60 relative" aria-label={`Innings progress ${progressPct}%`}>
        <div
          className="h-full bg-grad-terracotta transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </section>
  );
};
