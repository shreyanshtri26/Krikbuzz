import React from 'react';
import { Radio, Sparkles, ArrowDownRight } from 'lucide-react';
import type { MatchSummary, ScoreSnapshot } from '../types';
import type { ConnectionState } from '../hooks/useMatchSocket';
import { WinProbabilityBar } from './WinProbabilityBar';
import { TeamFlag } from './TeamFlag';

interface HeroSectionProps {
  match: MatchSummary | null;
  liveScore: ScoreSnapshot | null;
  connection: ConnectionState;
  onJumpToScorecard: () => void;
  onOpenAsk: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  match,
  liveScore,
  connection,
  onJumpToScorecard,
  onOpenAsk,
}) => {
  const score = liveScore ?? match?.score;
  const runRate = score?.runRate ?? 0;
  const inn1 = match?.inningsScores?.find((s) => s.innings === 1);
  const isSecondInnings = score?.innings === 2;
  const activeTeamName = match ? (isSecondInnings ? match.teams.b : match.teams.a) : '';
  const activeTeamShort = match ? (isSecondInnings ? match.teams.bShort : match.teams.aShort) : '';
  const oppTeamShort = match ? (isSecondInnings ? match.teams.aShort : match.teams.bShort) : '';
  // Simple heuristic win probability strictly rendered with Pitch Green (#2E6F40)
  const teamAProb = Math.min(82, Math.max(24, Math.round(52 + (runRate - 7.5) * 4.5 - (score?.wickets ?? 0) * 3)));

  return (
    <section className="hero-backdrop border-b border-sandstone relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left airiness zone: Headlines, format filters, and primary CTA */}
          <div className="lg:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-terracotta/10 text-terracotta border border-terracotta/25">
                {match?.format ?? 'T20'} MATCH CENTRE
              </span>
              {connection === 'live' ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-pitch/10 text-pitch border border-pitch/25">
                  <span className="w-2 h-2 rounded-full bg-pitch animate-live-pulse" />
                  LIVE
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-sand text-taupe border border-sandstone">
                  <Radio className="w-3 h-3" />
                  {connection}
                </span>
              )}
            </div>

            <div>
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-charcoal leading-[1.08] flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {match ? (
                  <>
                    <span className="inline-flex items-center gap-2.5">
                      <TeamFlag code={match.teams.aShort} size="lg" />
                      {match.teams.a}
                    </span>
                    <span className="text-terracotta text-2xl sm:text-4xl">vs</span>
                    <span className="inline-flex items-center gap-2.5">
                      <TeamFlag code={match.teams.bShort} size="lg" />
                      {match.teams.b}
                    </span>
                  </>
                ) : (
                  'Live Cricket, Every Ball.'
                )}
              </h1>
              <p className="mt-2.5 text-sm sm:text-base text-taupe max-w-xl">
                {match
                  ? `${match.series} · ${match.venue}`
                  : 'Real-time ball-by-ball scoreboard, over predictions, fan chat, and grounded match intelligence.'}
              </p>
            </div>

            {/* Primary CTA Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onJumpToScorecard}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-grad-terracotta bg-grad-terracotta-hover text-white text-sm font-bold shadow-elevated transition-all focus:outline-none focus:ring-2 focus:ring-burnt-orange focus:ring-offset-2 focus:ring-offset-parchment"
              >
                Full Scorecard
                <ArrowDownRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenAsk}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-grad-surface hover:border-terracotta/70 text-charcoal border border-sandstone text-sm font-semibold shadow-card transition-all focus:outline-none focus:ring-2 focus:ring-terracotta"
              >
                <Sparkles className="w-4 h-4 text-terracotta" />
                Ask the Match
              </button>
            </div>
          </div>

          {/* Right featured live match card layered cleanly over the sunlit parchment backdrop */}
          <div className="lg:col-span-5">
            {match && score ? (
              <div
                className="relative z-10 rounded-2xl bg-grad-surface border border-sandstone p-4 sm:p-6 shadow-elevated overflow-hidden"
                aria-live="polite"
                aria-atomic="true"
              >
                <div className="flex items-center justify-between border-b border-sandstone pb-3 mb-4">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-taupe">
                    Featured Match · Innings {score.innings}
                  </span>
                  {match.sessionNote ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-terracotta/15 text-terracotta border border-terracotta/30">
                      {match.sessionNote}
                    </span>
                  ) : match.status === 'live' ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-pitch">
                      <span className="w-2 h-2 rounded-full bg-pitch animate-live-pulse" />
                      LIVE
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-taupe">
                      FINAL
                    </span>
                  )}
                </div>

                {isSecondInnings && inn1 && (
                  <div className="flex items-center justify-between text-xs bg-parchment border border-sandstone/80 rounded-lg px-3 py-1.5 mb-3">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-taupe">
                      <TeamFlag code={match.teams.aShort} size="xs" />
                      1st Inn · {match.teams.aShort}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-charcoal">
                      {inn1.runs}/{inn1.wickets}
                      <span className="ml-1 text-[11px] font-normal text-taupe">({inn1.overs} ov)</span>
                    </span>
                  </div>
                )}

                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-terracotta">
                      {match.status === 'completed' ? '2nd Innings' : 'Batting Now'}
                    </div>
                    <div className="font-display text-2xl font-bold text-charcoal mt-0.5 flex items-center gap-2">
                      <TeamFlag code={activeTeamShort} size="md" />
                      <span>{activeTeamName}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-4xl sm:text-5xl font-bold tabular-nums text-charcoal leading-none">
                      {score.runs}
                      <span className="text-terracotta">/</span>
                      {score.wickets}
                    </div>
                    <div className="text-xs font-mono text-taupe mt-1.5 tabular-nums">
                      ({score.overs} ov · {match.totalOvers} ov)
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 mt-5 pt-4 border-t border-sandstone">
                  <div className="rounded-lg bg-parchment border border-sandstone p-2 sm:p-2.5 min-w-0">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-normal sm:tracking-wider text-taupe truncate">
                      Run Rate
                    </div>
                    <div className="font-mono text-sm sm:text-base font-bold tabular-nums text-charcoal">
                      {score.runRate.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-parchment border border-sandstone p-2 sm:p-2.5 min-w-0">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-normal sm:tracking-wider text-taupe truncate">
                      Projected
                    </div>
                    <div className="font-mono text-sm sm:text-base font-bold tabular-nums text-charcoal">
                      {Math.round(score.runRate * match.totalOvers)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-parchment border border-sandstone p-2 sm:p-2.5 min-w-0">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-normal sm:tracking-wider text-taupe truncate">
                      {isSecondInnings ? '1st Innings' : 'Bowling'}
                    </div>
                    <div className="font-mono text-sm sm:text-base font-bold text-charcoal truncate flex items-center gap-1.5">
                      <TeamFlag code={oppTeamShort} size="xs" />
                      <span>{oppTeamShort}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4">
                  <WinProbabilityBar
                    teamAShort={match.teams.aShort}
                    teamBShort={match.teams.bShort}
                    teamAPercent={teamAProb}
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-sand/90 border border-sandstone p-6 shadow-card animate-pulse h-64" />
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
