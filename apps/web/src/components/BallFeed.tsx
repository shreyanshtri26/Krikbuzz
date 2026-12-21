import React from 'react';
import type { BallEvent } from '../types';

interface BallFeedProps {
  balls: BallEvent[];
}

function outcomeChip(b: BallEvent): { label: string; cls: string } {
  if (b.wicket) {
    return { label: 'W', cls: 'bg-terracotta text-white border-terracotta font-extrabold' };
  }
  if (b.runs === 6) {
    return { label: '6', cls: 'bg-terracotta text-white border-terracotta font-bold' };
  }
  if (b.runs === 4) {
    return { label: '4', cls: 'bg-terracotta/15 text-terracotta border-terracotta font-bold' };
  }
  if (b.extraType === 'wd') {
    return { label: 'WD', cls: 'bg-sand text-charcoal border-sandstone font-semibold text-[10px]' };
  }
  if (b.extraType === 'nb') {
    return { label: 'NB', cls: 'bg-sand text-charcoal border-sandstone font-semibold text-[10px]' };
  }
  return { label: String(b.runs), cls: 'bg-parchment text-charcoal border-sandstone font-medium' };
}

export const BallFeed: React.FC<BallFeedProps> = ({ balls }) => {
  const newestFirst = [...balls].reverse().slice(0, 24);

  return (
    <section id="commentary" className="scroll-mt-20 rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card">
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-charcoal">Ball-by-Ball Commentary</h2>
        <span className="text-[11px] font-mono text-taupe tabular-nums">
          {balls.length} deliveries
        </span>
      </div>

      {newestFirst.length === 0 ? (
        <div className="p-6 text-sm text-taupe bg-parchment">
          Waiting for the live feed…
        </div>
      ) : (
        <ul className="divide-y divide-sandstone/70 max-h-[460px] overflow-y-auto">
          {newestFirst.map((b, idx) => {
            const chip = outcomeChip(b);
            return (
              <li
                key={b.seq}
                className={`px-4 sm:px-5 py-3 flex items-start gap-3.5 animate-ball-in ${
                  idx % 2 === 0 ? 'bg-parchment' : 'bg-sand-alt'
                }`}
              >
                <div className="flex flex-col items-center gap-1 flex-shrink-0 w-10">
                  <span className="font-mono text-[11px] font-semibold text-taupe tabular-nums">
                    {b.over}.{b.ball}
                  </span>
                  <span
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-full border font-mono text-xs tabular-nums ${chip.cls}`}
                  >
                    {chip.label}
                  </span>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-charcoal">
                    {b.bowler} to {b.batter}
                    <span className="text-taupe font-normal ml-1.5">
                      {b.wicket
                        ? `· OUT`
                        : b.runs === 6
                          ? '· SIX'
                          : b.runs === 4
                            ? '· FOUR'
                            : b.extraType === 'wd'
                              ? '· Wide'
                              : b.extraType === 'nb'
                                ? '· No ball'
                                : `· ${b.runs} run${b.runs === 1 ? '' : 's'}`}
                    </span>
                  </div>
                  <p className="text-sm text-taupe mt-0.5 leading-snug">
                    {b.commentary ??
                      (b.wicket
                        ? `${b.batter} departs (${b.dismissal ?? 'out'}).`
                        : b.shotZone
                          ? `Played toward ${b.shotZone}.`
                          : 'Commentary arriving…')}
                  </p>
                </div>

                <span className="text-[10px] font-mono text-taupe/80 tabular-nums flex-shrink-0">
                  #{b.seq}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
