import React from 'react';
import { FileText } from 'lucide-react';
import type { InningsSummaryData } from '../types';

interface InningsSummaryProps {
  summaries: InningsSummaryData[];
}

export const InningsSummary: React.FC<InningsSummaryProps> = ({ summaries }) => {
  if (summaries.length === 0) return null;

  return (
    <div className="rounded-xl bg-sand border border-sandstone p-4 sm:p-5 shadow-card space-y-3">
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-terracotta" />
        <h2 className="font-display text-base font-bold text-charcoal">AI Innings Highlights</h2>
      </div>
      {summaries.map((sum) => (
        <div key={sum.innings} className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-terracotta">
            Innings {sum.innings}
          </div>
          <ul className="space-y-1.5">
            {sum.highlights.map((h, i) => (
              <li
                key={i}
                className="text-sm text-charcoal bg-parchment border border-sandstone/80 rounded-lg px-3 py-2 flex items-start gap-2"
              >
                <span className="font-mono font-bold text-terracotta text-xs mt-0.5">
                  0{i + 1}
                </span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
};
