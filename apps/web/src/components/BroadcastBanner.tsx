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

  return (
    <section
      data-testid="broadcast-banner"
      aria-label="Live broadcast summary"
      className="rounded-xl bg-grad-surface border border-sandstone overflow-hidden shadow-card"
    >
      <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Column 1: Flag + Huge Score + CRR */}
        <div className="lg:col-span-4 flex items-center gap-3.5 min-w-0">
          <TeamFlag code={match.teams.aShort} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold uppercase tracking-wider text-taupe truncate">
                {match.teams.aShort} vs {match.teams.bShort}
              </span>
              {match.sessionNote ? (
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-terracotta/15 text-terracotta border border-terracotta/30">
                  {match.sessionNote}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-pitch">
                  <span className="w-1.5 h-1.5 rounded-full bg-pitch animate-live-pulse" />
                  LIVE
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2.5 mt-0.5">
              <span className="font-mono text-3xl sm:text-4xl font-bold tabular-nums text-charcoal leading-none">
                {score.runs}
                <span className="text-terracotta">/</span>
                {score.wickets}
              </span>
              <span className="font-mono text-xs text-taupe tabular-nums">
                ({score.overs} ov · CRR {score.runRate.toFixed(2)})
              </span>
            </div>
          </div>
        </div>

        {/* Column 2: Active batting pair, Cricbuzz-style Partnership with RR & current bowler */}
        <div className="lg:col-span-4 lg:border-x lg:border-sandstone/80 lg:px-4 space-y-1.5 text-xs">
          {activeBatters.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {activeBatters.map((b, i) => (
                <span key={b.batter} className="inline-flex items-center gap-1 font-semibold text-charcoal">
                  <span className={i === 0 ? 'text-terracotta font-bold' : 'text-taupe'}>
                    {b.batter}{i === 0 ? '*' : ''}
                  </span>
                  <span className="font-mono tabular-nums text-charcoal">
                    {b.runs}({b.balls})
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <div className="text-taupe">Innings {inn} in progress</div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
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
        <div className="lg:col-span-4 flex flex-wrap items-center lg:justify-end gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-bold uppercase tracking-wider text-taupe mr-0.5">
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
                      className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-full text-[11px] font-mono font-bold border tabular-nums ${pillClass(b)}`}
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
