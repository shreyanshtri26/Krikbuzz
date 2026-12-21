import React, { useState, useEffect, Suspense } from 'react';
import { Maximize2, X, ZoomIn, ZoomOut, RotateCcw, Play, Box, Compass } from 'lucide-react';
import type { BallEvent } from '../types';
import { buildDeliveryTrajectory } from '../utils/trajectory';
import type { CameraPreset } from './WagonWheel3D';

const LazyWagonWheel3D = React.lazy(() => import('./WagonWheel3D'));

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

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'side', label: 'Side' },
  { id: 'bowler', label: 'Bowler' },
  { id: 'overhead', label: 'Overhead' },
];

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;
const STEP_ZOOM = 0.25;

function chipLabel(b: BallEvent): string {
  if (b.wicket) return 'W';
  if (b.extraType === 'wd') return 'Wd';
  if (b.extraType === 'nb') return b.runs > 0 ? `${b.runs}Nb` : 'Nb';
  return String(b.runs);
}

/**
 * Interactive Wagon Wheel combining a crisp 2D SVG turf map (zoom + pop-up)
 * with a lazy-loaded 3D broadcast delivery replay powered by Three.js.
 */
export const WagonWheel: React.FC<WagonWheelProps> = ({ balls }) => {
  const [zoom, setZoom] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('side');
  const [autoFollow, setAutoFollow] = useState(true);
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);

  const scoringShots = balls.filter((b) => b.runs > 0 && b.shotZone && b.shotZone !== 'wide');
  const fours = scoringShots.filter((b) => b.runs === 4).length;
  const sixes = scoringShots.filter((b) => b.runs === 6).length;
  const lastSix = balls.slice(-6);

  const activeBall =
    !autoFollow && selectedSeq !== null
      ? balls.find((b) => b.seq === selectedSeq) ?? balls[balls.length - 1] ?? null
      : balls[balls.length - 1] ?? null;

  const activeTrajectory = activeBall ? buildDeliveryTrajectory(activeBall) : null;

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

  // Trigger keyboard shortcut `W` toggle handled via custom event or direct button
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) zoomIn();
    else zoomOut();
  };

  const handleSelectBall = (seq: number) => {
    setAutoFollow(false);
    setSelectedSeq(seq);
    setReplayNonce((n) => n + 1);
  };

  const handleToggleAuto = () => {
    setAutoFollow(true);
    setSelectedSeq(null);
    setReplayNonce((n) => n + 1);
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
        <circle cx="130" cy="130" r="118" fill="#2E6F40" fillOpacity="0.14" stroke="#2E6F40" strokeWidth="2.2" />
        <circle cx="130" cy="130" r="62" fill="#2E6F40" fillOpacity="0.12" stroke="#2E6F40" strokeWidth="1.2" strokeDasharray="4 4" />
        <line x1="130" y1="12" x2="130" y2="248" stroke="#2E6F40" strokeOpacity="0.14" strokeWidth="0.8" />
        <line x1="12" y1="130" x2="248" y2="130" stroke="#2E6F40" strokeOpacity="0.14" strokeWidth="0.8" />
        <rect x="123" y="106" width="14" height="48" rx="2.5" fill="#EBE3D5" stroke="#2E6F40" strokeWidth="1.1" />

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

        {scoringShots.map((b, idx) => {
          const baseAngle = ZONE_ANGLES[b.shotZone ?? 'cover'] ?? (idx * 37) % 360;
          const jitter = ((b.seq * 13) % 18) - 9;
          const rad = ((baseAngle + jitter - 90) * Math.PI) / 180;
          const radius = b.runs >= 6 ? 114 : b.runs === 4 ? 108 : b.runs >= 2 ? 78 : 54;
          const x2 = 130 + Math.cos(rad) * radius;
          const y2 = 130 + Math.sin(rad) * radius;
          const isBoundary = b.runs >= 4;
          const isHighlighted = activeBall?.seq === b.seq;

          return (
            <g key={b.seq}>
              <line
                x1="130"
                y1="130"
                x2={x2}
                y2={y2}
                stroke={isBoundary ? '#E05A2B' : '#2E6F40'}
                strokeWidth={isHighlighted ? 3.2 : b.runs >= 6 ? 2.6 : b.runs === 4 ? 2 : 1.25}
                strokeOpacity={isHighlighted ? 1 : isBoundary ? 0.92 : 0.62}
              />
              {(isBoundary || isHighlighted) && (
                <circle
                  cx={x2}
                  cy={y2}
                  r={isHighlighted ? 4.8 : b.runs >= 6 ? 4.2 : 3.2}
                  fill={isBoundary ? '#E05A2B' : '#2E6F40'}
                  stroke="#F7F3EB"
                  strokeWidth="1.1"
                />
              )}
              <title>{`${b.batter}: ${b.runs} run${b.runs === 1 ? '' : 's'} (${b.shotZone}) off ${b.bowler}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );

  const render3DViewport = (heightClass: string) => (
    <div className="relative w-full">
      <Suspense
        fallback={
          <div className={`w-full ${heightClass} rounded-xl bg-parchment border border-sandstone flex items-center justify-center text-xs text-taupe animate-pulse`}>
            Loading 3D stadium replay…
          </div>
        }
      >
        <LazyWagonWheel3D
          activeBall={activeBall}
          allBalls={balls}
          cameraPreset={cameraPreset}
          replayNonce={replayNonce}
          className={heightClass}
        />
      </Suspense>

      {/* Top-right honest disclosure badge */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-sand/90 backdrop-blur border border-sandstone text-[9px] font-bold uppercase tracking-wider text-taupe">
        Illustrative Path
      </div>

      {/* Lower-left broadcast chyron */}
      {activeBall && activeTrajectory && (
        <div className="pointer-events-none absolute left-2.5 bottom-2.5 max-w-[78%] rounded-lg bg-sand/95 backdrop-blur border border-sandstone border-l-4 border-l-terracotta px-3 py-2 shadow-card">
          <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-taupe">
            OVER {activeBall.over}.{activeBall.ball} · INNINGS {activeBall.innings}
          </div>
          <div className="text-sm font-display font-bold text-charcoal leading-tight mt-0.5">
            <span className={activeBall.wicket || activeBall.runs >= 4 ? 'text-terracotta' : 'text-pitch'}>
              {activeTrajectory.outcomeLabel}
            </span>
          </div>
          <div className="text-[11px] text-taupe truncate">
            {activeBall.bowler} to {activeBall.batter}
            {activeBall.shotZone && activeBall.shotZone !== 'wide' ? ` · ${activeBall.shotZone}` : ''}
          </div>
        </div>
      )}
    </div>
  );

  const zoomControls = (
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

  const modeToggle = (
    <div className="inline-flex rounded-lg bg-parchment border border-sandstone p-0.5 text-[11px] font-bold" role="tablist" aria-label="Wagon wheel view mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === '2d'}
        onClick={() => setMode('2d')}
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${
          mode === '2d' ? 'bg-terracotta text-white' : 'text-taupe hover:text-charcoal'
        }`}
      >
        <Compass className="w-3 h-3" />
        2D Map
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === '3d'}
        onClick={() => {
          setMode('3d');
          setReplayNonce((n) => n + 1);
        }}
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${
          mode === '3d' ? 'bg-terracotta text-white' : 'text-taupe hover:text-charcoal'
        }`}
      >
        <Box className="w-3 h-3" />
        3D Replay
      </button>
    </div>
  );

  const ballStrip = lastSix.length > 0 && (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-3 border-t border-sandstone/70">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="text-[10px] font-bold uppercase tracking-wider text-taupe mr-0.5">
          Last 6:
        </span>
        {lastSix.map((b) => {
          const isSelected = activeBall?.seq === b.seq;
          const isHigh = b.wicket || b.runs >= 4;
          return (
            <button
              key={b.seq}
              type="button"
              onClick={() => handleSelectBall(b.seq)}
              title={`Over ${b.over}.${b.ball} · ${b.bowler} to ${b.batter}`}
              className={`min-w-[26px] h-6 px-1.5 rounded-full text-[11px] font-mono font-bold border transition-all ${
                isSelected
                  ? 'ring-2 ring-terracotta ring-offset-1 ring-offset-sand '
                  : ''
              }${
                isHigh
                  ? 'bg-terracotta text-white border-terracotta'
                  : 'bg-parchment text-charcoal border-sandstone hover:border-terracotta/60'
              }`}
            >
              {chipLabel(b)}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        {mode === '3d' && (
          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            aria-label="Replay delivery"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-parchment border border-sandstone hover:border-terracotta text-[10px] font-bold text-charcoal transition-colors"
          >
            <Play className="w-2.5 h-2.5 text-terracotta" />
            Replay
          </button>
        )}
        <button
          type="button"
          onClick={handleToggleAuto}
          className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
            autoFollow
              ? 'bg-pitch/10 border-pitch/30 text-pitch'
              : 'bg-parchment border-sandstone text-taupe hover:text-charcoal'
          }`}
        >
          {autoFollow ? 'Auto · Live' : 'Follow Latest'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <section
        id="wagon-wheel"
        data-testid="wagon-wheel-card"
        className="scroll-mt-20 rounded-xl bg-sand border border-sandstone p-4 sm:p-5 shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="font-display text-base font-bold text-charcoal">Wagon Wheel</h2>
            <div className="flex items-center gap-2 text-[11px] font-mono mt-0.5">
              <span className="text-terracotta font-bold">{fours}×4</span>
              <span className="text-charcoal font-bold">{sixes}×6</span>
              <span className="text-taupe">· {scoringShots.length} shots</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {modeToggle}
            {mode === '2d' && zoomControls}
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

        {mode === '3d' && (
          <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
            <div className="flex items-center gap-1">
              {CAMERA_OPTIONS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => setCameraPreset(cam.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                    cameraPreset === cam.id
                      ? 'bg-charcoal text-parchment border-charcoal'
                      : 'bg-parchment text-taupe border-sandstone hover:text-charcoal'
                  }`}
                >
                  {cam.label} view
                </button>
              ))}
            </div>
            <span className="text-[10px] text-taupe">Drag to orbit · scroll to zoom</span>
          </div>
        )}

        <div className="min-h-[300px] sm:min-h-[340px] flex items-center justify-center">
          {mode === '3d' ? render3DViewport('h-[320px] sm:h-[340px]') : renderSvg('max-w-[340px]')}
        </div>

        {ballStrip}

        <div className="flex items-center justify-center gap-4 mt-2.5 text-[11px] text-taupe">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-terracotta inline-block" />
            Boundaries (4s, 6s) & Wickets
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-pitch inline-block" />
            1s / 2s / 3s
          </span>
        </div>
      </section>

      {/* Expanded Pop-up Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-charcoal/50 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Wagon Wheel"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl bg-sand border border-sandstone shadow-elevated p-5 sm:p-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sandstone pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-charcoal">
                  Wagon Wheel · {mode === '3d' ? '3D Broadcast Replay' : '2D Turf Map'}
                </h2>
                <p className="text-xs text-taupe mt-0.5">
                  {scoringShots.length} scoring shots ·{' '}
                  <strong className="text-terracotta font-mono">{fours}×4</strong> ·{' '}
                  <strong className="text-charcoal font-mono">{sixes}×6</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {modeToggle}
                {mode === '2d' && zoomControls}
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

            {mode === '3d' && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {CAMERA_OPTIONS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => setCameraPreset(cam.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold border transition-colors ${
                      cameraPreset === cam.id
                        ? 'bg-charcoal text-parchment border-charcoal'
                        : 'bg-parchment text-taupe border-sandstone hover:text-charcoal'
                    }`}
                  >
                    {cam.label} view
                  </button>
                ))}
              </div>
            )}

            <div className="max-h-[68vh] overflow-auto flex items-center justify-center">
              {mode === '3d' ? render3DViewport('h-[420px] sm:h-[460px]') : renderSvg('max-w-[520px]')}
            </div>

            {ballStrip}
          </div>
        </div>
      )}
    </>
  );
};
