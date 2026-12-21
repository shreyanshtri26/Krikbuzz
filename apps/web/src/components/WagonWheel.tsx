import React from 'react';
import type { BallEvent } from '../types';

interface WagonWheelProps {
  balls: BallEvent[];
}

const ZONE_ANGLES: Record<string, number> = {
  'fine-leg': 210,
  'deep-square': 250,
  'mid-wicket': 285,
  'long-on': 325,
  'mid-on': 345,
  'mid-off': 15,
  'long-off': 35,
  cover: 75,
  'extra-cover': 55,
  point: 110,
  'third-man': 150,
};

/**
 * Turf wagon-wheel graphic using Pitch Green (#2E6F40) strictly as requested
 * with boundary shots (4s & 6s) plotted in Terracotta Orange (#E05A2B).
 */
export const WagonWheel: React.FC<WagonWheelProps> = ({ balls }) => {
  const scoringShots = balls.filter((b) => b.runs > 0 && b.shotZone && b.shotZone !== 'wide');
  const fours = scoringShots.filter((b) => b.runs === 4).length;
  const sixes = scoringShots.filter((b) => b.runs === 6).length;

  return (
    <div className="rounded-xl bg-sand border border-sandstone p-4 sm:p-5 shadow-card">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-base font-bold text-charcoal">Wagon Wheel</h2>
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="text-terracotta font-bold">{fours}×4</span>
          <span className="text-charcoal font-bold">{sixes}×6</span>
        </div>
      </div>

      <div className="flex justify-center">
        <svg
          viewBox="0 0 240 240"
          className="w-full max-w-[240px] h-auto"
          role="img"
          aria-label={`Wagon wheel showing ${scoringShots.length} scoring shots, ${fours} fours, and ${sixes} sixes`}
        >
          {/* Outer turf oval (Pitch Green) */}
          <circle cx="120" cy="120" r="108" fill="#2E6F40" fillOpacity="0.14" stroke="#2E6F40" strokeWidth="2" />
          {/* 30-yard inner circle */}
          <circle cx="120" cy="120" r="56" fill="#2E6F40" fillOpacity="0.12" stroke="#2E6F40" strokeWidth="1.2" strokeDasharray="4 4" />
          {/* Center pitch strip */}
          <rect x="114" y="98" width="12" height="44" rx="2" fill="#EBE3D5" stroke="#2E6F40" strokeWidth="1" />

          {/* Shot rays */}
          {scoringShots.map((b, idx) => {
            const baseAngle = ZONE_ANGLES[b.shotZone ?? 'cover'] ?? (idx * 37) % 360;
            const jitter = ((b.seq * 13) % 18) - 9;
            const rad = ((baseAngle + jitter - 90) * Math.PI) / 180;
            const radius = b.runs >= 6 ? 105 : b.runs === 4 ? 98 : b.runs >= 2 ? 70 : 48;
            const x2 = 120 + Math.cos(rad) * radius;
            const y2 = 120 + Math.sin(rad) * radius;
            const isBoundary = b.runs >= 4;

            return (
              <g key={b.seq}>
                <line
                  x1="120"
                  y1="120"
                  x2={x2}
                  y2={y2}
                  stroke={isBoundary ? '#E05A2B' : '#2E6F40'}
                  strokeWidth={b.runs >= 6 ? 2.6 : b.runs === 4 ? 2 : 1.2}
                  strokeOpacity={isBoundary ? 0.95 : 0.65}
                />
                {isBoundary && (
                  <circle
                    cx={x2}
                    cy={y2}
                    r={b.runs >= 6 ? 4 : 3}
                    fill="#E05A2B"
                    stroke="#F7F3EB"
                    strokeWidth="1"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex items-center justify-center gap-4 mt-2 text-[11px] text-taupe">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-terracotta inline-block" />
          Boundaries (4s & 6s)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-pitch inline-block" />
          1s / 2s / 3s
        </span>
      </div>
    </div>
  );
};
