import React from 'react';

interface WinProbabilityBarProps {
  teamAShort: string;
  teamBShort: string;
  teamAPercent: number;
}

/**
 * Strictly uses Pitch Green (#2E6F40) for win probability, paired with Sandstone (#D6CBB9) background.
 */
export const WinProbabilityBar: React.FC<WinProbabilityBarProps> = ({
  teamAShort,
  teamBShort,
  teamAPercent,
}) => {
  const pctA = Math.min(99, Math.max(1, teamAPercent));
  const pctB = 100 - pctA;

  return (
    <div>
      <div className="flex items-center justify-between text-[11px] font-semibold mb-1.5">
        <span className="text-pitch tabular-nums">
          {teamAShort} {pctA}%
        </span>
        <span className="text-taupe uppercase tracking-wider text-[10px]">
          Win Probability
        </span>
        <span className="text-taupe tabular-nums">
          {teamBShort} {pctB}%
        </span>
      </div>
      <div
        className="w-full h-2 rounded-full bg-sandstone/70 overflow-hidden flex"
        role="progressbar"
        aria-valuenow={pctA}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${teamAShort} win probability ${pctA}%`}
      >
        <div
          className="h-full bg-grad-pitch transition-all duration-500 ease-out"
          style={{ width: `${pctA}%` }}
        />
      </div>
    </div>
  );
};
