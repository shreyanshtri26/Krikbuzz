import React from 'react';
import type { BallEvent, ScoreSnapshot } from '../types';
import { TeamFlag } from './TeamFlag';

interface ScoreboardCardProps {
  teamA: string;
  teamB: string;
  teamAShort?: string;
  teamBShort?: string;
  score: ScoreSnapshot | null;
  recentBalls: BallEvent[];
}

function ballBadgeClass(b: BallEvent): string {
  if (b.wicket) return 'bg-terracotta text-white border-terracotta font-extrabold';
  if (b.runs === 6) return 'bg-terracotta text-white border-terracotta font-bold';
  if (b.runs === 4) return 'bg-terracotta/15 text-terracotta border-terracotta font-bold';
  if (b.extraType === 'wd' || b.extraType === 'nb') return 'bg-sand text-charcoal border-sandstone font-semibold';
  return 'bg-parchment text-charcoal border-sandstone font-medium';
}

function ballLabel(b: BallEvent): string {
  if (b.wicket) return 'W';
  if (b.extraType === 'wd') return b.extras > 1 ? `${b.extras}Wd` : 'Wd';
  if (b.extraType === 'nb') return b.runs > 0 ? `${b.runs}Nb` : 'Nb';
  return String(b.runs);
}

export const ScoreboardCard: React.FC<ScoreboardCardProps> = ({
  teamA,
  teamB,
  teamAShort,
  teamBShort,
  score,
  recentBalls,
}) => {
  const lastTwelve = recentBalls.slice(-12);

  return (
    <div className="rounded-xl bg-grad-surface border border-sandstone p-4 sm:p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-pitch">
            <span className="w-2 h-2 rounded-full bg-pitch animate-live-pulse" />
            LIVE
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-charcoal">
            {teamAShort && <TeamFlag code={teamAShort} size="xs" />}
            {teamA}
            <span className="text-taupe font-normal">vs</span>
            {teamBShort && <TeamFlag code={teamBShort} size="xs" />}
            {teamB}
          </span>
          {score && (
            <span className="font-mono text-sm font-bold tabular-nums text-charcoal">
              {score.runs}/{score.wickets} ({score.overs})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" aria-label="Recent deliveries">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-taupe mr-1 flex-shrink-0">
            Recent:
          </span>
          {lastTwelve.length === 0 ? (
            <span className="text-xs text-taupe">Waiting for first ball…</span>
          ) : (
            lastTwelve.map((b, idx) => {
              const prev = idx > 0 ? lastTwelve[idx - 1] : null;
              const isNewOver = prev !== null && (prev.over !== b.over || prev.innings !== b.innings);
              return (
                <React.Fragment key={b.seq}>
                  {isNewOver && (
                    <span
                      aria-hidden="true"
                      data-testid="over-divider"
                      className="text-taupe font-mono font-bold text-base leading-none px-1 select-none flex-shrink-0"
                    >
                      |
                    </span>
                  )}
                  <span
                    title={`Over ${b.over}.${b.ball} · ${b.batter} vs ${b.bowler}`}
                    className={`inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-full text-xs border font-mono tabular-nums animate-ball-in ${ballBadgeClass(b)}`}
                  >
                    {ballLabel(b)}
                  </span>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
