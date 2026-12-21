import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { Maximize2, X, ZoomIn, ZoomOut, RotateCcw, Play, Box, Compass, Layers } from 'lucide-react';
import type { BallEvent } from '../types';
import { buildDeliveryTrajectory } from '../utils/trajectory';
import type { CameraPreset, RunFilter } from './WagonWheel3D';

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
 * Full-width Interactive Wagon Wheel:
 * - Defaults to live-updating 3D Broadcast Replay powered by Three.js
 * - Shows cumulative 6, 4, 3, 2, 1 lines with clickable filter pills & counts
 * - Switches instantaneously to 2D Turf Map preserving active ball & filter
 * - True full-screen modal (edge-to-edge viewport) with floating broadcast HUD
 */
export const WagonWheel: React.FC<WagonWheelProps> = ({ balls }) => {
  const [zoom, setZoom] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'2d' | '3d'>('3d');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('side');
  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const [showCumulative, setShowCumulative] = useState(true);
  const [autoFollow, setAutoFollow] = useState(true);
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);

  const scoringShots = useMemo(
    () => balls.filter((b) => b.runs > 0 && b.shotZone && b.shotZone !== 'wide'),
    [balls],
  );

  const counts = useMemo(
    () => ({
      all: scoringShots.length,
      6: scoringShots.filter((b) => b.runs === 6).length,
      4: scoringShots.filter((b) => b.runs === 4).length,
      3: scoringShots.filter((b) => b.runs === 3).length,
      2: scoringShots.filter((b) => b.runs === 2).length,
      1: scoringShots.filter((b) => b.runs === 1).length,
    }),
    [scoringShots],
  );

  const visible2DShots = useMemo(
    () => (runFilter === 'all' ? scoringShots : scoringShots.filter((b) => b.runs === runFilter)),
    [scoringShots, runFilter],
  );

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
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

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

  const runFilterPills = (
    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5" role="group" aria-label="Filter shot lines by runs">
      {(
        [
          { id: 'all', label: 'All', count: counts.all, accent: false },
          { id: 6, label: '6s', count: counts[6], accent: true },
          { id: 4, label: '4s', count: counts[4], accent: true },
          { id: 3, label: '3s', count: counts[3], accent: false },
          { id: 2, label: '2s', count: counts[2], accent: false },
          { id: 1, label: '1s', count: counts[1], accent: false },
        ] as Array<{ id: RunFilter; label: string; count: number; accent: boolean }>
      ).map((pill) => {
        const active = runFilter === pill.id;
        return (
          <button
            key={String(pill.id)}
            type="button"
            onClick={() => {
              setRunFilter(pill.id);
              setReplayNonce((n) => n + 1);
            }}
            className={`flex-shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
              active
                ? pill.accent
                  ? 'bg-terracotta text-white border-terracotta'
                  : 'bg-charcoal text-parchment border-charcoal'
                : pill.accent
                  ? 'bg-parchment text-terracotta border-terracotta/40 hover:border-terracotta'
                  : 'bg-parchment text-charcoal border-sandstone hover:border-terracotta/60'
            }`}
          >
            <span>{pill.label}</span>
            <span className={`font-mono text-[10px] tabular-nums ${active ? 'opacity-90' : 'text-taupe'}`}>
              {pill.count}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderSvg = (maxWidthClass: string) => (
    <div
      className="w-full h-full overflow-auto flex items-center justify-center rounded-xl bg-parchment/70 border border-sandstone/70 p-3 cursor-grab active:cursor-grabbing"
      onWheel={handleWheel}
      title="Scroll to zoom in or out"
    >
      <svg
        viewBox="0 0 260 260"
        className={`w-full ${maxWidthClass} h-auto transition-transform duration-150 origin-center`}
        style={{ transform: `scale(${zoom})` }}
        role="img"
        aria-label={`Wagon wheel showing ${visible2DShots.length} scoring shots, ${counts[4]} fours, and ${counts[6]} sixes`}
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

        {visible2DShots.map((b, idx) => {
          const baseAngle = ZONE_ANGLES[b.shotZone ?? 'cover'] ?? (idx * 37) % 360;
          const jitter = ((b.seq * 13) % 18) - 9;
          const rad = ((baseAngle + jitter - 90) * Math.PI) / 180;
          const radius = b.runs >= 6 ? 114 : b.runs === 4 ? 108 : b.runs === 3 ? 90 : b.runs === 2 ? 72 : 52;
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
                strokeWidth={isHighlighted ? 3.2 : b.runs >= 6 ? 2.6 : b.runs === 4 ? 2 : 1.3}
                strokeOpacity={isHighlighted ? 1 : isBoundary ? 0.92 : 0.65}
              />
              {(isBoundary || isHighlighted || runFilter !== 'all') && (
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

  const render3DViewport = (heightClass: string, rounded = true) => (
    <div className={`relative w-full ${heightClass}`}>
      <Suspense
        fallback={
          <div className={`w-full h-full ${rounded ? 'rounded-xl' : ''} bg-parchment border border-sandstone flex items-center justify-center text-xs text-taupe animate-pulse`}>
            Loading 3D stadium replay…
          </div>
        }
      >
        <LazyWagonWheel3D
          activeBall={activeBall}
          allBalls={balls}
          cameraPreset={cameraPreset}
          runFilter={runFilter}
          showCumulative={showCumulative}
          replayNonce={replayNonce}
          className={`h-full ${rounded ? 'rounded-xl border border-sandstone/80' : 'rounded-none border-0'}`}
        />
      </Suspense>

      {/* Top-right honest disclosure badge */}
      <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-0.5 rounded bg-sand/90 backdrop-blur border border-sandstone text-[9px] font-bold uppercase tracking-wider text-taupe shadow-sm">
        Illustrative Path
      </div>

      {/* Lower-left broadcast chyron */}
      {activeBall && activeTrajectory && (
        <div className="pointer-events-none absolute left-3 bottom-3 max-w-[82%] rounded-xl bg-sand/95 backdrop-blur border border-sandstone border-l-4 border-l-terracotta px-3.5 py-2.5 shadow-elevated">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-taupe">
            OVER {activeBall.over}.{activeBall.ball} · INNINGS {activeBall.innings}
          </div>
          <div className="text-base font-display font-bold leading-tight mt-0.5">
            <span className={activeBall.wicket || activeBall.runs >= 4 ? 'text-terracotta' : 'text-pitch'}>
              {activeTrajectory.outcomeLabel}
            </span>
          </div>
          <div className="text-xs text-taupe truncate">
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
        aria-selected={mode === '3d'}
        onClick={() => {
          setMode('3d');
          setReplayNonce((n) => n + 1);
        }}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
          mode === '3d' ? 'bg-terracotta text-white' : 'text-taupe hover:text-charcoal'
        }`}
      >
        <Box className="w-3 h-3" />
        3D Replay
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === '2d'}
        onClick={() => setMode('2d')}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
          mode === '2d' ? 'bg-terracotta text-white' : 'text-taupe hover:text-charcoal'
        }`}
      >
        <Compass className="w-3 h-3" />
        2D Map
      </button>
    </div>
  );

  const ballStrip = lastSix.length > 0 && (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-sandstone/70">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-1">
        <span className="text-[10px] font-bold uppercase tracking-wider text-taupe flex-shrink-0">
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
              className={`flex-shrink-0 min-w-[28px] h-7 px-2 rounded-full text-[11px] font-mono font-bold border transition-all ${
                isSelected ? 'ring-2 ring-terracotta ring-offset-2 ring-offset-sand ' : ''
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

      <div className="flex items-center gap-1.5 flex-wrap">
        {mode === '3d' && (
          <>
            <button
              type="button"
              onClick={() => {
                setShowCumulative((prev) => !prev);
                setReplayNonce((n) => n + 1);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                showCumulative
                  ? 'bg-charcoal text-parchment border-charcoal'
                  : 'bg-parchment border-sandstone text-taupe hover:text-charcoal'
              }`}
            >
              <Layers className="w-3 h-3" />
              {showCumulative ? 'Map + Live Ball' : 'Live Ball Only'}
            </button>
            <button
              type="button"
              onClick={() => setReplayNonce((n) => n + 1)}
              aria-label="Replay delivery"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-parchment border border-sandstone hover:border-terracotta text-[10px] font-bold text-charcoal transition-colors"
            >
              <Play className="w-2.5 h-2.5 text-terracotta" />
              Replay
            </button>
          </>
        )}
        <button
          type="button"
          onClick={handleToggleAuto}
          className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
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
        className="scroll-mt-20 rounded-xl bg-sand border border-sandstone p-4 sm:p-5 shadow-card space-y-3"
      >
        {/* Top Row: Title, totals, mode toggle & full-screen trigger */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="font-display text-lg font-bold text-charcoal">
              Wagon Wheel · {mode === '3d' ? '3D Live Replay' : '2D Turf Map'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono mt-0.5">
              <span className="text-terracotta font-bold">6s: {counts[6]}</span>
              <span className="text-terracotta font-bold">4s: {counts[4]}</span>
              <span className="text-pitch font-semibold">3s: {counts[3]}</span>
              <span className="text-pitch font-semibold">2s: {counts[2]}</span>
              <span className="text-pitch font-semibold">1s: {counts[1]}</span>
              <span className="text-taupe">· {counts.all} shots</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {modeToggle}
            {mode === '2d' && zoomControls}
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              aria-label="Expand wagon wheel"
              title="Open full-screen stadium view"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-terracotta text-white hover:bg-burnt-orange text-xs font-bold transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Full Screen</span>
            </button>
          </div>
        </div>

        {/* Filter & Camera Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {runFilterPills}
          {mode === '3d' && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {CAMERA_OPTIONS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => setCameraPreset(cam.id)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                    cameraPreset === cam.id
                      ? 'bg-charcoal text-parchment border-charcoal'
                      : 'bg-parchment text-taupe border-sandstone hover:text-charcoal'
                  }`}
                >
                  {cam.label} view
                </button>
              ))}
              <span className="hidden xl:inline text-[10px] text-taupe ml-1">
                Drag to orbit · scroll to zoom
              </span>
            </div>
          )}
        </div>

        {/* Full-Width Panoramic Stadium Viewport */}
        {mode === '3d'
          ? render3DViewport('h-[400px] sm:h-[480px] lg:h-[520px]', true)
          : (
            <div className="h-[400px] sm:h-[480px]">
              {renderSvg('max-w-[440px]')}
            </div>
          )}

        {ballStrip}
      </section>

      {/* TRUE FULL-SCREEN Stadium Modal (100vw × 100vh) */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 w-screen h-screen bg-parchment flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Wagon Wheel"
        >
          {/* Compact Top HUD Bar */}
          <div className="px-4 sm:px-6 py-2.5 bg-sand/95 backdrop-blur border-b border-sandstone flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
            <div className="flex items-center gap-3 flex-wrap min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-charcoal">
                Wagon Wheel · {mode === '3d' ? '3D Full Screen' : '2D Full Screen'}
              </h2>
              {runFilterPills}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {mode === '3d' &&
                CAMERA_OPTIONS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => setCameraPreset(cam.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors ${
                      cameraPreset === cam.id
                        ? 'bg-charcoal text-parchment border-charcoal'
                        : 'bg-parchment text-taupe border-sandstone hover:text-charcoal'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              {modeToggle}
              {mode === '2d' && zoomControls}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close wagon wheel popup"
                className="p-1.5 rounded-lg bg-parchment border border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Edge-to-Edge Full Viewport Canvas */}
          <div className="flex-1 min-h-0 w-full">
            {mode === '3d'
              ? render3DViewport('h-full', false)
              : (
                <div className="w-full h-full p-4">
                  {renderSvg('max-w-[680px]')}
                </div>
              )}
          </div>

          {/* Compact Bottom HUD Strip */}
          <div className="px-4 sm:px-6 pb-3 bg-sand/95 backdrop-blur border-t border-sandstone flex-shrink-0">
            {ballStrip}
          </div>
        </div>
      )}
    </>
  );
};
