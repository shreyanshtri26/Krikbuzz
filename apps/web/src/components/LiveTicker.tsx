import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MatchFormat, MatchSummary } from '../types';
import { TeamFlag } from './TeamFlag';

interface LiveTickerProps {
  allMatches: MatchSummary[];
  matches: MatchSummary[];
  activeMatchId: string;
  formatFilter: MatchFormat;
  onFormatChange: (fmt: MatchFormat) => void;
  onSelectMatch: (id: string) => void;
}

const FORMATS: MatchFormat[] = ['ALL', 'T20', 'ODI', 'TEST'];

export const LiveTicker: React.FC<LiveTickerProps> = ({
  allMatches,
  matches,
  activeMatchId,
  formatFilter,
  onFormatChange,
  onSelectMatch,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [progress, setProgress] = useState(0);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(maxScroll > 4 && el.scrollLeft < maxScroll - 4);
    setProgress(maxScroll > 4 ? Math.min(100, Math.max(0, (el.scrollLeft / maxScroll) * 100)) : 0);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [matches.length, formatFilter, updateScrollState]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
    const t = setTimeout(updateScrollState, 220);
    return () => clearTimeout(t);
  }, [formatFilter, updateScrollState]);

  const slideBy = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 500, behavior: 'smooth' });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const countFor = (fmt: MatchFormat) =>
    fmt === 'ALL' ? allMatches.length : allMatches.filter((m) => m.format === fmt).length;

  return (
    <div className="bg-grad-ticker border-b border-sandstone" role="region" aria-label="Live match ticker">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-2.5 pb-2">
        {/* Compact format tabs with counts synced with Hero filter */}
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Ticker format filter">
            {FORMATS.map((fmt) => {
              const active = formatFilter === fmt;
              const count = countFor(fmt);
              return (
                <button
                  key={fmt}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onFormatChange(fmt)}
                  className={`flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide transition-all border focus:outline-none focus:ring-2 focus:ring-terracotta ${
                    active
                      ? 'bg-grad-terracotta text-white border-terracotta shadow-sm'
                      : 'bg-parchment/85 text-charcoal border-sandstone hover:border-terracotta/60'
                  }`}
                >
                  <span>{fmt}</span>
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'text-white/85' : 'text-taupe'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => slideBy(-1)}
              disabled={!canPrev}
              aria-label="Previous matches"
              className="p-1 rounded-full bg-parchment border border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => slideBy(1)}
              disabled={!canNext}
              aria-label="Next matches"
              className="p-1 rounded-full bg-parchment border border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable carousel with soft Warm Sand edge fades */}
        <div className="relative">
          {canPrev && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 bottom-0 w-10 bg-gradient-to-r from-sand to-transparent z-10"
            />
          )}
          {canNext && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-0 bottom-0 w-12 bg-gradient-to-l from-sand to-transparent z-10"
            />
          )}

          <div
            ref={scrollRef}
            data-testid="ticker-matches"
            onScroll={updateScrollState}
            onWheel={handleWheel}
            className="flex items-stretch gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-smooth pb-1.5"
          >
            {matches.map((m) => {
              const isSelected = m.id === activeMatchId;
              const isLive = m.status === 'live';
              const inn1 = m.inningsScores?.find((s) => s.innings === 1) ?? (m.score.innings === 1 ? m.score : undefined);
              const inn2 = m.inningsScores?.find((s) => s.innings === 2) ?? (m.score.innings === 2 ? m.score : undefined);

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMatch(m.id)}
                  className={`group flex-shrink-0 snap-start min-w-[238px] text-left rounded-lg px-3.5 py-2.5 bg-parchment border transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-terracotta ${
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
                      <TeamFlag code={m.teams.aShort} size="xs" />
                      <span>{m.teams.aShort}</span>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-charcoal">
                      {m.status === 'scheduled' || !inn1 ? '—' : `${inn1.runs}/${inn1.wickets}`}
                      {m.status !== 'scheduled' && inn1 && (
                        <span className="ml-1 text-[11px] font-normal text-taupe">
                          ({inn1.overs})
                        </span>
                      )}
                    </span>
                  </div>

                  <div className={`flex items-center justify-between mt-1 ${inn2 ? 'text-sm text-charcoal' : 'text-xs text-taupe'}`}>
                    <div className={`flex items-center gap-1.5 ${inn2 ? 'font-bold' : 'font-medium'}`}>
                      <TeamFlag code={m.teams.bShort} size="xs" />
                      <span>{m.teams.bShort}</span>
                    </div>
                    {inn2 ? (
                      <span className="font-mono font-bold tabular-nums text-charcoal">
                        {`${inn2.runs}/${inn2.wickets}`}
                        <span className="ml-1 text-[11px] font-normal text-taupe">
                          ({inn2.overs})
                        </span>
                      </span>
                    ) : (
                      <span className="truncate max-w-[125px] text-[11px]">
                        {m.sessionNote
                          ? m.sessionNote
                          : m.status === 'live'
                            ? `RR ${m.score.runRate}`
                            : m.venue.split(',')[0]}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Subtle scroll progress bar when matches overflow */}
        {(canPrev || canNext) && (
          <div className="h-0.5 w-full bg-sandstone/60 rounded-full overflow-hidden mt-1" aria-hidden="true">
            <div
              className="h-full bg-terracotta rounded-full transition-all duration-150"
              style={{
                width: '32%',
                transform: `translateX(${progress * 2.12}%)`,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
