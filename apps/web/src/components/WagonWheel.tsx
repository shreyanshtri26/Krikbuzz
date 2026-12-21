import React, { useState, useEffect } from 'react';
import { Maximize2, X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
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

const FIELD_LABELS: Array<{ label: string; angle: number; r: number }> = [
  { label: 'Mid-off', angle: 12, r: 92 },
  { label: 'Long-off', angle: 34, r: 100 },
  { label: 'Cover', angle: 72, r: 92 },
  { label: 'Point', angle: 110, r: 92 },
  { label: '3rd Man', angle: 150, r: 96 },
  { label: 'Fine Leg', angle: 210, r: 96 },
  { label: 'Sq. Leg', angle: 252, r: 92 },
  { label: 'Mid-wkt', angle: 286, r: 92 },
  { label: 'Long-on', angle: 326, r: 100 },
  { label: 'Mid-on', angle: 348, r: 88 },
];

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;
const STEP_ZOOM = 0.25;

/**
 * Turf wagon-wheel graphic using Pitch Green (#2E6F40) strictly as requested
 * with boundary shots (4s & 6s) plotted in Terracotta Orange (#E05A2B).
 * Supports inline zoom, pop-up modal view, mouse-wheel zoom, and fielding labels.
 */
export const WagonWheel: React.FC<WagonWheelProps> = ({ balls }) => {
  const [zoom, setZoom] = useState(1);
  const [isOpen, setIsOpen] = useState(false);

  const scoringShots = balls.filter((b) => b.runs > 0 && b.shotZone && b.shotZone !== 'wide');
  const fours = scoringShots.filter((b) => b.runs === 4).length;
  const sixes = scoringShots.filter((b) => b.runs === 6).length;

  const zoomIn = () => setZoom((z) => Math.min(MAX_ZOOM, Number((z + STEP_ZOOM).toFixed(2))));
  const zoomOut = () => setZoom((z) => Math.max(MIN_ZOOM, Number((z - STEP_ZOOM).toFixed(2))));
  const resetZoom = () => setZoom(1);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) zoomIn();
    else zoomOut();
  };

  const renderSvg = (maxWidthClass: string) => (
    <div
      className="w-full overflow-auto flex items-center justify-center rounded-xl bg-parchment/70 border border-sandstone/70 p-3 cursor-grab active:cursor-grabbing"
      onWheel={handleWheel}
      title="Scroll to zoom in or out"
    >
      <svg
        viewBox="0 0 260 260"
        className={`w-full ${maxWidthClass} h-auto transition-transform duration-150 origin-center`}
        style={{ transform: `scale(${zoom})` }}
        role="img"
        aria-label={`Wagon wheel showing ${scoringShots.length} scoring shots, ${fours} fours, and ${sixes} sixes`}
      >
        {/* Outer turf oval (Pitch Green) */}
        <circle cx="130" cy="130" r="118" fill="#2E6F40" fillOpacity="0.14" stroke="#2E6F40" strokeWidth="2.2" />
        {/* 30-yard inner circle */}
        <circle cx="130" cy="130" r="62" fill="#2E6F40" fillOpacity="0.12" stroke="#2E6F40" strokeWidth="1.2" strokeDasharray="4 4" />
        {/* Subtle cardinal guide lines */}
        <line x1="130" y1="12" x2="130" y2="248" stroke="#2E6F40" strokeOpacity="0.14" strokeWidth="0.8" />
        <line x1="12" y1="130" x2="248" y2="130" stroke="#2E6F40" strokeOpacity="0.14" strokeWidth="0.8" />
        {/* Center pitch strip */}
        <rect x="123" y="106" width="14" height="48" rx="2.5" fill="#EBE3D5" stroke="#2E6F40" strokeWidth="1.1" />

        {/* Fielding position labels */}
        {FIELD_LABELS.map((f) => {
          const rad = ((f.angle - 90) * Math.PI) / 180;
          const x = 130 + Math.cos(rad) * f.r;
          const y = 130 + Math.sin(rad) * f.r;
          return (
            <text
              key={f.label}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="7"
              fontWeight="600"
              fill="#6B635B"
              opacity="0.85"
            >
              {f.label}
            </text>
          );
        })}

        {/* Shot rays */}
        {scoringShots.map((b, idx) => {
          const baseAngle = ZONE_ANGLES[b.shotZone ?? 'cover'] ?? (idx * 37) % 360;
          const jitter = ((b.seq * 13) % 18) - 9;
          const rad = ((baseAngle + jitter - 90) * Math.PI) / 180;
          const radius = b.runs >= 6 ? 114 : b.runs === 4 ? 108 : b.runs >= 2 ? 78 : 54;
          const x2 = 130 + Math.cos(rad) * radius;
          const y2 = 130 + Math.sin(rad) * radius;
          const isBoundary = b.runs >= 4;

          return (
            <g key={b.seq}>
              <line
                x1="130"
                y1="130"
                x2={x2}
                y2={y2}
                stroke={isBoundary ? '#E05A2B' : '#2E6F40'}
                strokeWidth={b.runs >= 6 ? 2.6 : b.runs === 4 ? 2 : 1.25}
                strokeOpacity={isBoundary ? 0.95 : 0.65}
              />
              {isBoundary && (
                <circle
                  cx={x2}
                  cy={y2}
                  r={b.runs >= 6 ? 4.2 : 3.2}
                  fill="#E05A2B"
                  stroke="#F7F3EB"
                  strokeWidth="1"
                />
              )}
              <title>{`${b.batter}: ${b.runs} run${b.runs === 1 ? '' : 's'} (${b.shotZone}) off ${b.bowler}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );

  const controls = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={zoomOut}
        disabled={zoom <= MIN_ZOOM}
        aria-label="Zoom out wagon wheel"
        title="Zoom out"
        className="p-1.5 rounded-lg bg-parchment border border-sandstone text-charcoal hover:border-terracotta disabled:opacity-40 transition-colors"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <span className="font-mono text-[11px] font-semibold text-taupe tabular-nums min-w-[38px] text-center">
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        onClick={zoomIn}
        disabled={zoom >= MAX_ZOOM}
        aria-label="Zoom in wagon wheel"
        title="Zoom in"
        className="p-1.5 rounded-lg bg-parchment border border-sandstone text-charcoal hover:border-terracotta disabled:opacity-40 transition-colors"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      {zoom !== 1 && (
        <button
          type="button"
          onClick={resetZoom}
          aria-label="Reset wagon wheel zoom"
          title="Reset zoom"
          className="p-1.5 rounded-lg bg-parchment border border-sandstone text-taupe hover:text-charcoal hover:border-terracotta transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <>
      <div className="rounded-xl bg-sand border border-sandstone p-4 sm:p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="font-display text-base font-bold text-charcoal">Wagon Wheel</h2>
            <div className="flex items-center gap-2 text-[11px] font-mono mt-0.5">
              <span className="text-terracotta font-bold">{fours}×4</span>
              <span className="text-charcoal font-bold">{sixes}×6</span>
              <span className="text-taupe">· {scoringShots.length} shots</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {controls}
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              aria-label="Expand wagon wheel"
              title="Open full-size pop-up"
              className="p-1.5 rounded-lg bg-terracotta text-white hover:bg-burnt-orange transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="min-h-[300px] sm:min-h-[340px] flex items-center justify-center">
          {renderSvg('max-w-[340px]')}
        </div>

        <div className="flex items-center justify-center gap-4 mt-3 text-[11px] text-taupe">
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

      {/* Pop-up Expanded Wagon Wheel Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-charcoal/50 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Wagon Wheel"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-sand border border-sandstone shadow-elevated p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sandstone pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-charcoal">Wagon Wheel View</h2>
                <p className="text-xs text-taupe mt-0.5">
                  {scoringShots.length} scoring shots ·{' '}
                  <strong className="text-terracotta font-mono">{fours}×4</strong> ·{' '}
                  <strong className="text-charcoal font-mono">{sixes}×6</strong> — use controls or scroll wheel to zoom
                </p>
              </div>
              <div className="flex items-center gap-2">
                {controls}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close wagon wheel popup"
                  className="p-1.5 rounded-lg bg-parchment border border-sandstone text-taupe hover:text-charcoal hover:border-terracotta transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-auto flex items-center justify-center">
              {renderSvg('max-w-[520px]')}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-taupe pt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-terracotta inline-block" />
                Boundaries (4s & 6s)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-pitch inline-block" />
                1s / 2s / 3s
              </span>
              <span className="text-[11px] font-mono">ESC to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
