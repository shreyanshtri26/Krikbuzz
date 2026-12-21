import React from 'react';
import type { BallEvent, ScoreSnapshot } from '../types';
import { TeamFlag } from './TeamFlag';

interface ScoreboardCardProps {
  teamA: string;
  teamB: string;
  teamAShort?: string;
  teamBShort?: string;
  score: ScoreSnapshot | null;
  innings1Score?: ScoreSnapshot;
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

/**
 * Compact Cricbuzz-style Over Timeline strip showing the active batting team,
 * CRR / Target context, and recent deliveries grouped with '|' over dividers.
 */
export const ScoreboardCard: React.FC<ScoreboardCardProps> = ({
  teamA,
  teamB,
  teamAShort,
  teamBShort,
  score,
  innings1Score,
  recentBalls,
}) => {
  const lastTwelve = recentBalls.slice(-12);
  const isSecondInnings = score?.innings === 2;
  const battingName = isSecondInnings ? teamB : teamA;
  const battingShort = isSecondInnings ? teamBShort : teamAShort;

  return (
    <div className="rounded-xl bg-grad-surface border border-sandstone px-4 py-3 sm:px-5 sm:py-3.5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-terracotta/10 text-terracotta border border-terracotta/25">
            {isSecondInnings ? 'Innings 2' : 'Innings 1'}
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-charcoal">
            {battingShort && <TeamFlag code={battingShort} size="xs" />}
            {battingName}
          </span>
          {score && (
            <span className="text-[11px] font-mono text-taupe tabular-nums">
              CRR <strong className="text-charcoal">{score.runRate.toFixed(2)}</strong>
              {isSecondInnings && innings1Score && (
                <>
                  {' · '}Target <strong className="text-terracotta">{innings1Score.runs + 1}</strong>
                </>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" aria-label="Recent deliveries">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-taupe mr-1 flex-shrink-0">
            Recent Overs:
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
