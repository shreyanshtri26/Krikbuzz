import React, { useEffect, useState } from 'react';
import { Flame, X } from 'lucide-react';
import type { BallEvent } from '../types';

interface MilestoneToastProps {
  latestBall: BallEvent | null;
}

export const MilestoneToast: React.FC<MilestoneToastProps> = ({ latestBall }) => {
  const [toast, setToast] = useState<{ key: string; title: string; subtitle: string; isWicket: boolean } | null>(null);
  const [lastSeenSeq, setLastSeenSeq] = useState<number>(0);

  useEffect(() => {
    if (!latestBall || latestBall.seq <= lastSeenSeq) return;
    setLastSeenSeq(latestBall.seq);

    // Only fire on exciting moments (skip initial historical replay bursts)
    if (lastSeenSeq === 0) return;

    if (latestBall.wicket) {
      setToast({
        key: `${latestBall.seq}-w`,
        title: 'WICKET!',
        subtitle: `${latestBall.batter} departs (${latestBall.dismissal ?? 'out'}) off ${latestBall.bowler}`,
        isWicket: true,
      });
    } else if (latestBall.runs >= 6) {
      setToast({
        key: `${latestBall.seq}-6`,
        title: 'MASSIVE SIX!',
        subtitle: `${latestBall.batter} clears the ropes${latestBall.shotZone ? ` over ${latestBall.shotZone}` : ''}`,
        isWicket: false,
      });
    }
  }, [latestBall, lastSeenSeq]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 max-w-xs w-[calc(100vw-2.5rem)] rounded-xl bg-sand border-2 border-terracotta shadow-elevated p-3.5 flex items-start gap-3 motion-safe:animate-ball-in"
    >
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${toast.isWicket ? 'bg-charcoal text-parchment' : 'bg-terracotta text-white'}`}>
        <Flame className="w-4 h-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-extrabold tracking-wider text-terracotta uppercase">
          {toast.title}
        </div>
        <p className="text-xs text-charcoal mt-0.5 leading-snug">{toast.subtitle}</p>
      </div>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="Dismiss milestone alert"
        className="text-taupe hover:text-charcoal p-0.5"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
