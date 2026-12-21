import React from 'react';
import { Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '../types';

interface LeaderboardProps {
  entries: LeaderboardEntry[];
  loading: boolean;
}

export const Leaderboard: React.FC<LeaderboardProps> = ({ entries, loading }) => {
  return (
    <section id="leaderboard" className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone overflow-hidden shadow-card">
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone bg-grad-card-header flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-terracotta" />
          <h2 className="font-display text-base font-bold text-charcoal">Leaderboard</h2>
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-taupe">
          Top 50
        </span>
      </div>

      {loading && entries.length === 0 ? (
        <div className="p-4 space-y-2 animate-pulse bg-parchment">
          <div className="h-8 rounded bg-sand-alt" />
          <div className="h-8 rounded bg-sand-alt" />
        </div>
      ) : entries.length === 0 ? (
        <div className="p-5 text-sm text-taupe bg-parchment">
          No points scored yet. Predict an over to lead the board!
        </div>
      ) : (
        <ul className="divide-y divide-sandstone/70">
          {entries.slice(0, 10).map((entry, idx) => (
            <li
              key={`${entry.user}-${idx}`}
              className={`px-4 sm:px-5 py-2.5 flex items-center justify-between text-sm ${
                idx % 2 === 0 ? 'bg-parchment' : 'bg-sand-alt'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full font-mono text-xs font-bold tabular-nums flex-shrink-0 ${
                    idx === 0
                      ? 'bg-terracotta text-white'
                      : idx < 3
                        ? 'bg-terracotta/15 text-terracotta border border-terracotta/30'
                        : 'bg-sand text-taupe border border-sandstone'
                  }`}
                >
                  {idx + 1}
                </span>
                <span className="font-semibold text-charcoal truncate">{entry.user}</span>
              </div>
              <span className="font-mono font-bold tabular-nums text-charcoal">
                {entry.points} <span className="text-[11px] font-normal text-taupe">pts</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
