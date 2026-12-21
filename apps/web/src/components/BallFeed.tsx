import React, { useState, useEffect } from 'react';
import { Mic2 } from 'lucide-react';
import type { BallEvent } from '../types';
import {
  getStyledCommentary,
  outcomeLabelHi,
  type CommentaryLang,
} from '../utils/commentaryStyles';
import { formatCricketOverBall } from '../utils/chartData';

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
  // Always default to English (Shastri & Bhogle) on every fresh load
  const [lang, setLang] = useState<CommentaryLang>('en');

  useEffect(() => {
    try {
      window.localStorage.setItem('krikbuzz_comm_lang', lang);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('krikbuzz-lang-change', { detail: lang }));
  }, [lang]);

  const newestFirst = [...balls].reverse().slice(0, 30);

  return (
    <section
      id="commentary"
      data-testid="ball-feed"
      className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone overflow-hidden shadow-card"
    >
      {/* Two clean tabs: English (Shastri & Bhogle) | हिंदी (Razdan & Sidhu) */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone bg-grad-card-header flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-bold text-charcoal">
              {lang === 'hi' ? 'बॉल-दर-बॉल कमेंट्री' : 'Ball-by-Ball Commentary'}
            </h2>
            <span className="text-[11px] font-mono text-taupe tabular-nums">
              {balls.length} {lang === 'hi' ? 'गेंदें' : 'balls'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-taupe font-medium">
            <Mic2 className="w-3 h-3 text-terracotta flex-shrink-0" />
            <span data-testid="comm-duo-label">
              {lang === 'hi' ? 'Vivek Razdan & Navjot Sidhu' : 'Ravi Shastri & Harsha Bhogle'}
            </span>
          </div>
        </div>

        <div
          className="inline-flex items-center rounded-lg bg-parchment border border-sandstone p-0.5 text-xs font-bold"
          role="tablist"
          aria-label="Commentary language"
        >
          <button
            type="button"
            role="tab"
            aria-selected={lang === 'en'}
            data-testid="comm-tab-en"
            onClick={() => setLang('en')}
            className={`px-3.5 py-1.5 rounded-md transition-all ${
              lang === 'en' ? 'bg-grad-terracotta text-white shadow-sm' : 'text-taupe hover:text-charcoal'
            }`}
          >
            English
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lang === 'hi'}
            data-testid="comm-tab-hi"
            onClick={() => setLang('hi')}
            className={`px-3.5 py-1.5 rounded-md transition-all ${
              lang === 'hi' ? 'bg-grad-terracotta text-white shadow-sm' : 'text-taupe hover:text-charcoal'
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
        <ul className="divide-y divide-sandstone/70 max-h-[520px] overflow-y-auto">
          {newestFirst.map((b, idx) => {
            const chip = outcomeChip(b);
            const styled = getStyledCommentary(b, lang, 'mix', 'mix');
            const isHighEnergy = styled.speaker === 'Shastri' || styled.speaker === 'Sidhu';
            return (
              <li
                key={b.seq}
                className={`px-4 sm:px-5 py-3.5 flex items-start gap-3.5 animate-ball-in ${
                  idx % 2 === 0 ? 'bg-parchment' : 'bg-sand-alt'
                }`}
              >
                <div className="flex flex-col items-center gap-1 flex-shrink-0 w-10">
                  <span className="font-mono text-[11px] font-semibold text-taupe tabular-nums">
                    {formatCricketOverBall(b.over, b.ball)}
                  </span>
                  <span
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-full border font-mono text-xs tabular-nums ${chip.cls}`}
                  >
                    {chip.label}
                  </span>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-charcoal flex flex-wrap items-center gap-x-2 gap-y-0.5">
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
                    <span
                      className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                        isHighEnergy
                          ? 'bg-terracotta/12 text-terracotta border-terracotta/30'
                          : 'bg-sand text-charcoal border-sandstone'
                      }`}
                    >
                      {styled.speaker}
                    </span>
                  </div>
                  <p className="text-sm text-charcoal/85 mt-1 leading-relaxed">
                    {styled.text}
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
