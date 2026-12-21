import React from 'react';

export interface SectionTab {
  id: string;
  label: string;
}

const DEFAULT_TABS: SectionTab[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'graphs', label: 'Graphs' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'wagon-wheel', label: '3D Replay' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'fan-zone', label: 'Fan Zone' },
  { id: 'ask-match', label: 'KrikStat AI' },
];

interface SectionNavTabsProps {
  activeSection: string;
  onSelect: (id: string) => void;
}

export const SectionNavTabs: React.FC<SectionNavTabsProps> = ({ activeSection, onSelect }) => {
  return (
    <nav
      data-testid="section-nav-tabs"
      aria-label="Match centre sections"
      className="sticky top-14 z-30 bg-grad-section-nav backdrop-blur border-b border-sandstone shadow-[0_1px_6px_rgba(28,30,33,0.03)]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {DEFAULT_TABS.map((tab) => {
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelect(tab.id)}
              className={`relative flex-shrink-0 px-3 py-2.5 text-xs font-bold tracking-wide transition-colors focus:outline-none focus:ring-2 focus:ring-terracotta ${
                active ? 'text-terracotta' : 'text-taupe hover:text-charcoal'
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute left-2 right-2 bottom-0 h-[3px] bg-grad-terracotta rounded-full" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
