import React, { useState, useEffect } from 'react';
import { Languages } from 'lucide-react';
import type { BallEvent } from '../types';
import { formatHindiCommentary, outcomeLabelHi } from '../utils/hindiCommentary';

interface BallFeedProps {
  balls: BallEvent[];
}

type CommentaryLang = 'en' | 'hi';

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
  const [lang, setLang] = useState<CommentaryLang>(() => {
    try {
      const saved = window.localStorage.getItem('krikbuzz_comm_lang');
      return saved === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('krikbuzz_comm_lang', lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const newestFirst = [...balls].reverse().slice(0, 30);

  return (
    <section
      id="commentary"
      data-testid="ball-feed"
      className="scroll-mt-20 rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-base font-bold text-charcoal">
            {lang === 'hi' ? 'बॉल-दर-बॉल कमेंट्री' : 'Ball-by-Ball Commentary'}
          </h2>
          <span className="text-[11px] font-mono text-taupe tabular-nums">
            {balls.length} {lang === 'hi' ? 'गेंदें' : 'deliveries'}
          </span>
        </div>

        {/* English / Hindi Commentary Language Toggle */}
        <div
          className="inline-flex items-center gap-1 rounded-lg bg-parchment border border-sandstone p-0.5 text-[11px] font-bold"
          role="tablist"
          aria-label="Commentary language"
        >
          <Languages className="w-3.5 h-3.5 text-taupe ml-1.5 mr-0.5" />
          <button
            type="button"
            role="tab"
            aria-selected={lang === 'en'}
            data-testid="comm-lang-en"
            onClick={() => setLang('en')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              lang === 'en' ? 'bg-terracotta text-white' : 'text-taupe hover:text-charcoal'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lang === 'hi'}
            data-testid="comm-lang-hi"
            onClick={() => setLang('hi')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              lang === 'hi' ? 'bg-terracotta text-white' : 'text-taupe hover:text-charcoal'
            }`}
          >
            हिंदी
          </button>
        </div>
      </div>

      {newestFirst.length === 0 ? (
        <div className="p-6 text-sm text-taupe bg-parchment">
          {lang === 'hi' ? 'लाइव फीड की प्रतीक्षा है…' : 'Waiting for the live feed…'}
        </div>
      ) : (
        <ul className="divide-y divide-sandstone/70 max-h-[500px] overflow-y-auto">
          {newestFirst.map((b, idx) => {
            const chip = outcomeChip(b);
            return (
              <li
                key={b.seq}
                className={`px-4 sm:px-5 py-3.5 flex items-start gap-3.5 animate-ball-in ${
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
                  <div className="text-xs font-semibold text-charcoal flex flex-wrap items-center gap-x-1.5">
                    <span>
                      {b.bowler} {lang === 'hi' ? 'से' : 'to'} {b.batter}
                    </span>
                    <span
                      className={`font-bold ${
                        b.wicket || b.runs >= 4 ? 'text-terracotta' : 'text-taupe font-normal'
                      }`}
                    >
                      ·{' '}
                      {lang === 'hi'
                        ? outcomeLabelHi(b)
                        : b.wicket
                          ? 'OUT'
                          : b.runs === 6
                            ? 'SIX'
                            : b.runs === 4
                              ? 'FOUR'
                              : b.extraType === 'wd'
                                ? 'Wide'
                                : b.extraType === 'nb'
                                  ? 'No ball'
                                  : `${b.runs} run${b.runs === 1 ? '' : 's'}`}
                    </span>
                  </div>
                  <p className="text-sm text-charcoal/80 mt-0.5 leading-relaxed">
                    {lang === 'hi'
                      ? formatHindiCommentary(b)
                      : b.commentary ??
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
