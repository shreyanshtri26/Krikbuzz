import React from 'react';
import type { BattingStat, BowlingStat, WicketEvent } from '../types';

interface ScorecardGridProps {
  batting: BattingStat[];
  bowling: BowlingStat[];
  wickets: WicketEvent[];
  loading: boolean;
  error: string | null;
}

export const ScorecardGrid: React.FC<ScorecardGridProps> = ({
  batting,
  bowling,
  wickets,
  loading,
  error,
}) => {
  if (loading && batting.length === 0) {
    return (
      <div className="rounded-xl bg-sand border border-sandstone p-6 shadow-card space-y-3 animate-pulse">
        <div className="h-5 w-44 rounded bg-sandstone/70" />
        <div className="h-10 rounded bg-parchment" />
        <div className="h-10 rounded bg-sand-alt" />
        <div className="h-10 rounded bg-parchment" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-sand border border-terracotta/40 p-6 text-sm text-charcoal">
        <strong className="text-terracotta">Scorecard unavailable:</strong> {error}
      </div>
    );
  }

  return (
    <section id="scorecard" className="space-y-5">
      {/* Batting Table */}
      <div className="rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card">
        <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-charcoal">Batting Scorecard</h2>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-taupe">
            Milestones in Orange
          </span>
        </div>

        {batting.length === 0 ? (
          <div className="p-6 text-sm text-taupe bg-parchment">
            No deliveries bowled yet in this match.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-sand text-taupe text-[11px] font-bold uppercase tracking-wider border-b border-sandstone">
                  <th className="text-left px-4 sm:px-5 py-2.5">Batter</th>
                  <th className="text-right px-3 py-2.5">R</th>
                  <th className="text-right px-3 py-2.5">B</th>
                  <th className="text-right px-3 py-2.5">4s</th>
                  <th className="text-right px-3 py-2.5">6s</th>
                  <th className="text-right px-4 sm:px-5 py-2.5">SR</th>
                </tr>
              </thead>
              <tbody>
                {batting.map((row, idx) => {
                  const isMilestone = row.runs >= 50;
                  const isCentury = row.runs >= 100;
                  return (
                    <tr
                      key={`${row.innings}-${row.batter}`}
                      className={`border-b border-sandstone/70 last:border-b-0 ${
                        idx % 2 === 0 ? 'bg-parchment' : 'bg-sand-alt'
                      }`}
                    >
                      <td className="px-4 sm:px-5 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-charcoal">
                            {row.batter}
                            {!row.dismissal && (
                              <span className="text-terracotta ml-0.5" title="Not out">
                                *
                              </span>
                            )}
                          </span>
                          {isCentury ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-terracotta text-white">
                              100
                            </span>
                          ) : isMilestone ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-terracotta/15 text-terracotta border border-terracotta/30">
                              50
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-taupe mt-0.5">
                          {row.dismissal ? row.dismissal : 'not out'}
                        </div>
                      </td>
                      <td
                        className={`text-right px-3 py-3 font-mono font-bold tabular-nums ${
                          isMilestone ? 'text-terracotta' : 'text-charcoal'
                        }`}
                      >
                        {row.runs}
                      </td>
                      <td className="text-right px-3 py-3 font-mono tabular-nums text-taupe">
                        {row.balls}
                      </td>
                      <td
                        className={`text-right px-3 py-3 font-mono tabular-nums ${
                          row.fours > 0 ? 'text-terracotta font-semibold' : 'text-taupe'
                        }`}
                      >
                        {row.fours}
                      </td>
                      <td
                        className={`text-right px-3 py-3 font-mono tabular-nums ${
                          row.sixes > 0 ? 'text-terracotta font-semibold' : 'text-taupe'
                        }`}
                      >
                        {row.sixes}
                      </td>
                      <td className="text-right px-4 sm:px-5 py-3 font-mono tabular-nums text-charcoal">
                        {row.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bowling Table */}
      <div className="rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card">
        <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-charcoal">Bowling Figures</h2>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-taupe">
            Updated live
          </span>
        </div>

        {bowling.length === 0 ? (
          <div className="p-6 text-sm text-taupe bg-parchment">
            Bowling figures will appear after the first ball.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-sand text-taupe text-[11px] font-bold uppercase tracking-wider border-b border-sandstone">
                  <th className="text-left px-4 sm:px-5 py-2.5">Bowler</th>
                  <th className="text-right px-3 py-2.5">O</th>
                  <th className="text-right px-3 py-2.5">R</th>
                  <th className="text-right px-3 py-2.5">W</th>
                  <th className="text-right px-4 sm:px-5 py-2.5">Econ</th>
                </tr>
              </thead>
              <tbody>
                {bowling.map((row, idx) => (
                  <tr
                    key={`${row.innings}-${row.bowler}`}
                    className={`border-b border-sandstone/70 last:border-b-0 ${
                      idx % 2 === 0 ? 'bg-parchment' : 'bg-sand-alt'
                    }`}
                  >
                    <td className="px-4 sm:px-5 py-3 font-semibold text-charcoal">{row.bowler}</td>
                    <td className="text-right px-3 py-3 font-mono tabular-nums text-taupe">
                      {row.overs}
                    </td>
                    <td className="text-right px-3 py-3 font-mono tabular-nums text-charcoal">
                      {row.runs}
                    </td>
                    <td
                      className={`text-right px-3 py-3 font-mono font-bold tabular-nums ${
                        row.wickets > 0 ? 'text-terracotta' : 'text-taupe'
                      }`}
                    >
                      {row.wickets}
                    </td>
                    <td className="text-right px-4 sm:px-5 py-3 font-mono tabular-nums text-charcoal">
                      {row.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Fall of Wickets strip */}
      {wickets.length > 0 && (
        <div className="rounded-xl bg-sand border border-sandstone p-4 shadow-card">
          <div className="text-[11px] font-bold uppercase tracking-wider text-taupe mb-2.5">
            Fall of Wickets
          </div>
          <div className="flex flex-wrap gap-2">
            {wickets.map((w, i) => (
              <span
                key={w.seq}
                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md bg-parchment border border-sandstone text-charcoal"
              >
                <span className="font-mono font-bold text-terracotta">W{i + 1}</span>
                <span className="font-semibold">{w.batter}</span>
                <span className="text-taupe font-mono tabular-nums">
                  ({w.over}.{w.ball})
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
