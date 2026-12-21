import React from 'react';
import { Calendar, MapPin } from 'lucide-react';
import type { MatchSummary } from '../types';
import { TeamFlag } from './TeamFlag';

interface FixturesGridProps {
  matches: MatchSummary[];
  activeMatchId: string;
  onSelectMatch: (id: string) => void;
}

export const FixturesGrid: React.FC<FixturesGridProps> = ({
  matches,
  activeMatchId,
  onSelectMatch,
}) => {
  if (matches.length === 0) return null;

  return (
    <section id="fixtures" className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-terracotta" />
          <h2 className="font-display text-lg font-bold text-charcoal">Matches & Fixtures</h2>
        </div>
        <span className="text-xs text-taupe font-medium">{matches.length} matches</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {matches.map((m) => {
          const active = m.id === activeMatchId;
          const isLive = m.status === 'live';
          const inn1 = m.inningsScores?.find((s) => s.innings === 1) ?? (m.score.innings === 1 ? m.score : undefined);
          const inn2 = m.inningsScores?.find((s) => s.innings === 2) ?? (m.score.innings === 2 ? m.score : undefined);

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectMatch(m.id)}
              className={`text-left rounded-xl p-4 bg-sand border transition-all shadow-card focus:outline-none focus:ring-2 focus:ring-terracotta ${
                active
                  ? 'border-terracotta ring-1 ring-terracotta/40'
                  : 'border-sandstone hover:border-terracotta/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-parchment border border-sandstone text-terracotta">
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
                    {m.status === 'completed' ? 'FINAL' : m.status}
                  </span>
                )}
              </div>

              <div className="text-xs text-taupe font-medium truncate mb-2">{m.series}</div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-2 font-bold text-charcoal">
                    <TeamFlag code={m.teams.aShort} size="sm" />
                    {m.teams.a}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-charcoal">
                    {m.status === 'scheduled' || !inn1 ? '—' : `${inn1.runs}/${inn1.wickets}`}
                    {m.status !== 'scheduled' && inn1 && (
                      <span className="ml-1 text-[10px] font-normal text-taupe">({inn1.overs})</span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className={`inline-flex items-center gap-2 ${inn2 ? 'font-bold text-charcoal' : 'font-medium text-taupe'}`}>
                    <TeamFlag code={m.teams.bShort} size="sm" />
                    {m.teams.b}
                  </span>
                  <span className={`font-mono tabular-nums ${inn2 ? 'font-bold text-charcoal' : 'text-xs text-taupe'}`}>
                    {inn2 ? (
                      <>
                        {`${inn2.runs}/${inn2.wickets}`}
                        <span className="ml-1 text-[10px] font-normal text-taupe">({inn2.overs})</span>
                      </>
                    ) : m.status === 'scheduled' ? (
                      'TBD'
                    ) : (
                      'Yet to bat'
                    )}
                  </span>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-sandstone/80 flex items-center gap-1.5 text-[11px] text-taupe truncate">
                <MapPin className="w-3 h-3 flex-shrink-0 text-terracotta/80" />
                <span className="truncate">{m.venue}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
