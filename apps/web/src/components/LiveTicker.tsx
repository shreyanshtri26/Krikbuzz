import React from 'react';
import type { MatchSummary } from '../types';

interface LiveTickerProps {
  matches: MatchSummary[];
  activeMatchId: string;
  onSelectMatch: (id: string) => void;
}

export const LiveTicker: React.FC<LiveTickerProps> = ({
  matches,
  activeMatchId,
  onSelectMatch,
}) => {
  return (
    <div className="bg-sand border-b border-sandstone" role="region" aria-label="Live match ticker">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar py-2.5">
          {matches.map((m) => {
            const isSelected = m.id === activeMatchId;
            const isLive = m.status === 'live';

            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className={`group flex-shrink-0 min-w-[232px] text-left rounded-lg px-3.5 py-2.5 bg-parchment border transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-terracotta ${
                  isSelected
                    ? 'border-terracotta border-l-4 border-l-terracotta shadow-card'
                    : isLive
                      ? 'border-sandstone border-l-4 border-l-terracotta/80 hover:border-terracotta/70'
                      : 'border-sandstone hover:border-taupe/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-sand text-taupe border border-sandstone">
                    {m.format}
                  </span>
                  {m.sessionNote ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-terracotta/15 text-terracotta border border-terracotta/30">
                      {m.sessionNote}
                    </span>
                  ) : isLive ? (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-pitch">
                      <span className="w-2 h-2 rounded-full bg-pitch animate-live-pulse" />
                      LIVE
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-taupe">
                      {m.status === 'completed' ? 'FINAL' : 'UPCOMING'}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-1.5 font-bold text-charcoal">
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full ${
                        isLive ? 'bg-terracotta' : 'bg-sandstone'
                      }`}
                    />
                    <span>{m.teams.aShort}</span>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-charcoal">
                    {m.status === 'scheduled'
                      ? '—'
                      : `${m.score.runs}/${m.score.wickets}`}
                    {m.status !== 'scheduled' && (
                      <span className="ml-1 text-[11px] font-normal text-taupe">
                        ({m.score.overs})
                      </span>
                    )}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs mt-0.5 text-taupe">
                  <span className="pl-3 font-medium">{m.teams.bShort}</span>
                  <span className="truncate max-w-[125px] text-[11px]">
                    {m.sessionNote
                      ? m.sessionNote
                      : m.status === 'live'
                        ? `RR ${m.score.runRate}`
                        : m.venue.split(',')[0]}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
