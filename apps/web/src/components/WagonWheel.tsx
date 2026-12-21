import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import {
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Play,
  Pause,
  Box,
  Compass,
  Layers,
  Share2,
  Gauge,
  PieChart,
} from 'lucide-react';
import type { BallEvent } from '../types';
import { buildDeliveryTrajectory, colorForRunOutcome, RUN_TYPE_COLORS } from '../utils/trajectory';
import { getStyledCommentary, type CommentaryLang } from '../utils/commentaryStyles';
import {
  computeEightZoneStats,
  extractUniquePlayers,
  pitchLengthOfBall,
  type PitchLengthBucket,
  type WagonLens,
} from '../utils/wagonAnalytics';
import { downloadShotCardPng } from '../utils/shareShotCard';
import { formatCricketOverBall } from '../utils/chartData';
import type { CameraPreset, RunFilter } from './WagonWheel3D';

const LazyWagonWheel3D = React.lazy(() => import('./WagonWheel3D'));

interface WagonWheelProps {
  balls: BallEvent[];
  matchLabel?: string;
  scoreLine?: string;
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

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'side', label: 'Side' },
  { id: 'bowler', label: 'Bowler' },
  { id: 'overhead', label: 'Overhead' },
];

const LENS_OPTIONS: Array<{ id: WagonLens; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'players', label: 'Players' },
  { id: 'pitch', label: 'Pitch Map' },
  { id: 'compare', label: 'Compare' },
];

const LENGTH_OPTIONS: Array<{ id: PitchLengthBucket; label: string }> = [
  { id: 'all', label: 'All Lengths' },
  { id: 'yorker', label: 'Yorker' },
  { id: 'full', label: 'Full' },
  { id: 'good', label: 'Good' },
  { id: 'short', label: 'Short' },
];

const PLAYBACK_SPEEDS = [0.5, 1, 1.25, 1.5, 1.75, 2] as const;
const BASE_INNINGS_STEP_MS = 650; // comfortable 0.65s per ball at 1x speed

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;
const STEP_ZOOM = 0.25;

function chipLabel(b: BallEvent): string {
  if (b.wicket) return 'W';
  if (b.extraType === 'wd') return 'Wd';
  if (b.extraType === 'nb') return b.runs > 0 ? `${b.runs}Nb` : 'Nb';
  return String(b.runs);
}

export const WagonWheel: React.FC<WagonWheelProps> = ({
  balls,
  matchLabel = 'Live Match',
  scoreLine = '',
}) => {
  const [zoom, setZoom] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'2d' | '3d'>('3d');
  const [lens, setLens] = useState<WagonLens>('live');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('side');
  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const [pitchFilter, setPitchFilter] = useState<PitchLengthBucket>('all');
  const [showCumulative, setShowCumulative] = useState(true);
  const [showZoneRing, setShowZoneRing] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);

  // Players & Compare lens selections
  const { batters, bowlers, innings } = useMemo(() => extractUniquePlayers(balls), [balls]);
  const [selectedBatter, setSelectedBatter] = useState<string>('ALL');
  const [selectedBowler, setSelectedBowler] = useState<string>('ALL');
  const [compareMode, setCompareMode] = useState<'players' | 'innings'>('players');
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');

  // Auto-default compare picks cleanly once batters populate
  useEffect(() => {
    if (innings.length > 1 && !compareA && !compareB) {
      setCompareMode('innings');
    } else if (batters.length >= 2 && (!compareA || !compareB)) {
      if (!compareA) setCompareA(batters[0]);
      if (!compareB) setCompareB(batters[1]);
    }
  }, [batters, innings, compareA, compareB]);

  // Reset player filters cleanly if match switches
  useEffect(() => {
    if (selectedBatter !== 'ALL' && !batters.includes(selectedBatter)) setSelectedBatter('ALL');
    if (selectedBowler !== 'ALL' && !bowlers.includes(selectedBowler)) setSelectedBowler('ALL');
  }, [batters, bowlers, selectedBatter, selectedBowler]);

  // Play Innings time-lapse scrubber
  const [playingInnings, setPlayingInnings] = useState(false);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

  const [autoFollow, setAutoFollow] = useState(true);
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);
  const [showChyron, setShowChyron] = useState(true);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleCanvasReady = useCallback((c: HTMLCanvasElement | null) => {
    canvasRef.current = c;
  }, []);

  // Auto-advance time-lapse scrubber at a comfortable pace scaled by playbackSpeed
  useEffect(() => {
    if (!playingInnings || balls.length === 0) return;
    const stepMs = Math.round(BASE_INNINGS_STEP_MS / playbackSpeed);
    const timer = setInterval(() => {
      setScrubIndex((prev) => {
        const next = (prev ?? 0) + 1;
        if (next >= balls.length) {
          setPlayingInnings(false);
          return balls.length;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(timer);
  }, [playingInnings, balls.length, playbackSpeed]);

  // Slice balls up to scrub cursor if user is playing/scrubbing innings
  const timeSlicedBalls = useMemo(
    () => (scrubIndex !== null ? balls.slice(0, scrubIndex) : balls),
    [balls, scrubIndex],
  );

  // Apply Players lens filtering
  const filteredBalls = useMemo(() => {
    if (lens !== 'players') return timeSlicedBalls;
    return timeSlicedBalls.filter((b) => {
      if (selectedBatter !== 'ALL' && b.batter !== selectedBatter) return false;
      if (selectedBowler !== 'ALL' && b.bowler !== selectedBowler) return false;
      return true;
    });
  }, [timeSlicedBalls, lens, selectedBatter, selectedBowler]);

  const compareSets = useMemo(() => {
    if (compareMode === 'innings' && innings.length > 1) {
      return {
        labelA: `Innings ${innings[0]}`,
        labelB: `Innings ${innings[1]}`,
        a: timeSlicedBalls.filter((b) => b.innings === innings[0]),
        b: timeSlicedBalls.filter((b) => b.innings === innings[1]),
      };
    }
    const pickA = compareA || batters[0] || '';
    const pickB = compareB || batters[1] || batters[0] || '';
    return {
      labelA: pickA || 'Batter A',
      labelB: pickB || 'Batter B',
      a: timeSlicedBalls.filter((b) => b.batter === pickA),
      b: timeSlicedBalls.filter((b) => b.batter === pickB),
    };
  }, [compareMode, innings, batters, compareA, compareB, timeSlicedBalls]);

  const scoringShots = useMemo(
    () => filteredBalls.filter((b) => b.runs > 0 && b.shotZone && b.shotZone !== 'wide'),
    [filteredBalls],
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

  const zoneAnalytics = useMemo(() => {
    const src =
      lens === 'pitch' && pitchFilter !== 'all'
        ? filteredBalls.filter((b) => pitchLengthOfBall(b) === pitchFilter)
        : filteredBalls;
    return computeEightZoneStats(src);
  }, [filteredBalls, lens, pitchFilter]);

  const hotspotZone = useMemo(
    () => zoneAnalytics.zones.find((z) => z.id === zoneAnalytics.hotspotId) ?? null,
    [zoneAnalytics],
  );

  const visible2DShots = useMemo(() => {
    if (lens === 'compare') return [];
    return scoringShots.filter((b) => {
      if (runFilter !== 'all' && b.runs !== runFilter) return false;
      if (lens === 'pitch' && pitchFilter !== 'all' && pitchLengthOfBall(b) !== pitchFilter) return false;
      return true;
    });
  }, [scoringShots, lens, runFilter, pitchFilter]);

  const lastSix = filteredBalls.slice(-6);

  const activeBall =
    scrubIndex !== null && timeSlicedBalls.length > 0
      ? timeSlicedBalls[timeSlicedBalls.length - 1]
      : !autoFollow && selectedSeq !== null
        ? balls.find((b) => b.seq === selectedSeq) ?? filteredBalls[filteredBalls.length - 1] ?? null
        : filteredBalls[filteredBalls.length - 1] ?? null;

  const activeTrajectory = activeBall ? buildDeliveryTrajectory(activeBall) : null;

  // Always start on English; sync live whenever user toggles English <-> हिंदी in BallFeed
  const [commLang, setCommLang] = useState<CommentaryLang>('en');
  useEffect(() => {
    const onLang = (ev: Event) => {
      const next = (ev as CustomEvent<CommentaryLang>).detail;
      setCommLang(next === 'hi' ? 'hi' : 'en');
    };
    window.addEventListener('krikbuzz-lang-change', onLang);
    return () => window.removeEventListener('krikbuzz-lang-change', onLang);
  }, []);

  const activeCall = activeBall ? getStyledCommentary(activeBall, commLang, 'mix', 'mix') : null;

  const switchLens = (next: WagonLens) => {
    setLens(next);
    if (next === 'pitch') {
      setCameraPreset('bowler');
    } else if (next === 'compare') {
      setCameraPreset('overhead');
    } else if (cameraPreset === 'bowler' && next === 'live') {
      setCameraPreset('side');
    }
    setReplayNonce((n) => n + 1);
  };

  const handleTogglePlayInnings = () => {
    if (playingInnings) {
      setPlayingInnings(false);
      return;
    }
    setAutoFollow(false);
    setScrubIndex((prev) => (prev === null || prev >= balls.length ? 1 : prev));
    setPlayingInnings(true);
  };

  const handleShare = () => {
    const ok = downloadShotCardPng({
      matchLabel,
      scoreLine,
      lensLabel:
        lens === 'players' && selectedBatter !== 'ALL'
          ? `${selectedBatter} Shot Map`
          : lens === 'pitch'
            ? 'Pitch Map Heatmap'
            : lens === 'compare'
              ? `${compareSets.labelA} vs ${compareSets.labelB}`
              : 'Live Wagon Wheel',
      counts,
      hotspot: hotspotZone,
      sourceCanvas: mode === '3d' ? canvasRef.current : null,
    });
    if (ok) {
      setShareToast('Shot Card PNG saved!');
      setTimeout(() => setShareToast(null), 2600);
    }
  };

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

  const handleSelectBall = (seq: number) => {
    setPlayingInnings(false);
    setScrubIndex(null);
    setAutoFollow(false);
    setSelectedSeq(seq);
    setReplayNonce((n) => n + 1);
  };

  const handleResumeLive = () => {
    setPlayingInnings(false);
    setScrubIndex(null);
    setAutoFollow(true);
    setSelectedSeq(null);
    setReplayNonce((n) => n + 1);
  };

  const lensBar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div
        className="inline-flex items-center gap-1 rounded-lg bg-parchment border border-sandstone p-0.5 overflow-x-auto no-scrollbar"
        role="tablist"
        aria-label="Wagon wheel analytical lenses"
      >
        {LENS_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="tab"
            data-testid={`wagon-lens-${opt.id}`}
            aria-selected={lens === opt.id}
            onClick={() => switchLens(opt.id)}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors flex-shrink-0 ${
              lens === opt.id ? 'bg-charcoal text-parchment' : 'text-taupe hover:text-charcoal'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => setShowZoneRing((v) => !v)}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
            showZoneRing
              ? 'bg-terracotta/12 text-terracotta border-terracotta/40'
              : 'bg-parchment text-taupe border-sandstone hover:text-charcoal'
          }`}
        >
          <PieChart className="w-3 h-3" />
          Zones
        </button>
        <label
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-parchment border-sandstone text-[10px] font-bold text-charcoal"
          title="Replay & Play Innings speed"
        >
          <Gauge className="w-3 h-3 text-terracotta" />
          <select
            data-testid="wagon-slowmo"
            aria-label="Playback speed"
            value={playbackSpeed}
            onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
            className="bg-transparent font-mono font-bold text-[10px] text-charcoal focus:outline-none cursor-pointer"
          >
            {PLAYBACK_SPEEDS.map((sp) => (
              <option key={sp} value={sp}>
                {sp}×
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={handleShare}
          data-testid="wagon-share"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold border bg-parchment border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta transition-colors"
        >
          <Share2 className="w-3 h-3" />
          Share PNG
        </button>
      </div>
    </div>
  );

  // Single-line dynamic sub-bar for the active lens (progressive disclosure!)
  const lensSubBar = (
    <div className="flex flex-wrap items-center justify-between gap-2 min-h-[30px]">
      {lens === 'live' && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5" role="group" aria-label="Filter shot lines by runs">
          {(
            [
              { id: 'all', label: 'All', count: counts.all, swatch: undefined },
              { id: 6, label: '6s', count: counts[6], swatch: RUN_TYPE_COLORS[6] },
              { id: 4, label: '4s', count: counts[4], swatch: RUN_TYPE_COLORS[4] },
              { id: 3, label: '3s', count: counts[3], swatch: RUN_TYPE_COLORS[3] },
              { id: 2, label: '2s', count: counts[2], swatch: RUN_TYPE_COLORS[2] },
              { id: 1, label: '1s', count: counts[1], swatch: RUN_TYPE_COLORS[1] },
            ] as Array<{ id: RunFilter; label: string; count: number; swatch?: string }>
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
                style={
                  active && pill.swatch
                    ? {
                        backgroundColor: pill.id === 4 ? '#1C1E21' : pill.swatch,
                        borderColor: pill.id === 4 ? '#1C1E21' : pill.swatch,
                        color: '#FFFFFF',
                      }
                    : undefined
                }
                className={`flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                  active
                    ? 'bg-charcoal text-parchment border-charcoal'
                    : 'bg-parchment text-charcoal border-sandstone hover:border-terracotta/60'
                }`}
              >
                {pill.swatch && (
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0 border border-charcoal/25"
                    style={{ backgroundColor: pill.swatch }}
                  />
                )}
                <span>{pill.label}</span>
                <span className={`font-mono text-[10px] tabular-nums ${active ? 'opacity-90' : 'text-taupe'}`}>
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {lens === 'players' && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <label className="inline-flex items-center gap-1.5 font-semibold text-taupe">
            Batter
            <select
              value={selectedBatter}
              onChange={(e) => {
                setSelectedBatter(e.target.value);
                setReplayNonce((n) => n + 1);
              }}
              className="rounded-lg bg-parchment border border-sandstone px-2 py-1 text-xs font-bold text-charcoal focus:outline-none focus:ring-2 focus:ring-terracotta"
            >
              <option value="ALL">All batters</option>
              {batters.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 font-semibold text-taupe">
            Bowler
            <select
              value={selectedBowler}
              onChange={(e) => {
                setSelectedBowler(e.target.value);
                setReplayNonce((n) => n + 1);
              }}
              className="rounded-lg bg-parchment border border-sandstone px-2 py-1 text-xs font-bold text-charcoal focus:outline-none focus:ring-2 focus:ring-terracotta"
            >
              <option value="ALL">All bowlers</option>
              {bowlers.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {hotspotZone && (
            <span className="px-2 py-0.5 rounded-full bg-terracotta/15 border border-terracotta/30 text-terracotta font-bold">
              Hotspot: {hotspotZone.label} ({hotspotZone.pct}% · {hotspotZone.runs}r)
            </span>
          )}
        </div>
      )}

      {lens === 'pitch' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {LENGTH_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setPitchFilter(opt.id);
                setReplayNonce((n) => n + 1);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                pitchFilter === opt.id
                  ? 'bg-terracotta text-white border-terracotta'
                  : 'bg-parchment text-charcoal border-sandstone hover:border-terracotta/60'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <span className="inline-flex items-center gap-2 text-[10px] text-taupe ml-1 font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <span>Low</span>
              <span
                className="w-20 h-2.5 rounded-full border border-sandstone/80 inline-block"
                style={{ background: 'linear-gradient(90deg, #2E6F40 0%, #F59E0B 40%, #E05A2B 75%, #B91C1C 100%)' }}
              />
              <span>High</span>
            </span>
            <span className="inline-flex items-center gap-1 ml-1">
              <span className="w-2.5 h-2.5 rounded-full bg-charcoal border border-parchment inline-block" />
              Wicket
            </span>
          </span>
        </div>
      )}

      {lens === 'compare' && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {innings.length > 1 && (
            <div className="inline-flex rounded-lg bg-parchment border border-sandstone p-0.5 font-bold">
              <button
                type="button"
                onClick={() => setCompareMode('innings')}
                className={`px-2 py-0.5 rounded ${
                  compareMode === 'innings' ? 'bg-charcoal text-parchment' : 'text-taupe'
                }`}
              >
                Innings
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('players')}
                className={`px-2 py-0.5 rounded ${
                  compareMode === 'players' ? 'bg-charcoal text-parchment' : 'text-taupe'
                }`}
              >
                Batters
              </button>
            </div>
          )}

          {compareMode === 'players' || innings.length <= 1 ? (
            <>
              <select
                value={compareA || batters[0] || ''}
                onChange={(e) => setCompareA(e.target.value)}
                className="rounded-lg bg-parchment border-2 border-charcoal px-2 py-1 text-xs font-bold text-charcoal"
              >
                {batters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <span className="font-bold text-taupe">vs</span>
              <select
                value={compareB || batters[1] || batters[0] || ''}
                onChange={(e) => setCompareB(e.target.value)}
                className="rounded-lg bg-parchment border-2 border-terracotta px-2 py-1 text-xs font-bold text-terracotta"
              >
                {batters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <div className="flex items-center gap-3 font-bold">
              <span className="inline-flex items-center gap-1.5 text-charcoal">
                <span className="w-2.5 h-2.5 rounded-full bg-charcoal inline-block" />
                {compareSets.labelA} ({compareSets.a.reduce((s, b) => s + b.runs, 0)}r)
              </span>
              <span className="text-taupe">vs</span>
              <span className="inline-flex items-center gap-1.5 text-terracotta">
                <span className="w-2.5 h-2.5 rounded-full bg-terracotta inline-block" />
                {compareSets.labelB} ({compareSets.b.reduce((s, b) => s + b.runs, 0)}r)
              </span>
            </div>
          )}
        </div>
      )}

      {mode === '3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {CAMERA_OPTIONS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => setCameraPreset(cam.id)}
              className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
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
    </div>
  );

  const renderSvg = (maxWidthClass: string) => (
    <div
      className="w-full h-full overflow-auto flex items-center justify-center rounded-xl bg-parchment/70 border border-sandstone/70 p-3 cursor-grab active:cursor-grabbing"
      onWheel={(e) => {
        e.preventDefault();
        if (e.deltaY < 0) zoomIn();
        else zoomOut();
      }}
      title="Scroll to zoom in or out"
    >
      <svg
        viewBox="-24 -24 308 308"
        className={`w-full ${maxWidthClass} h-auto transition-transform duration-150 origin-center`}
        style={{ transform: `scale(${zoom})` }}
        role="img"
        aria-label={`Wagon wheel showing ${counts.all} scoring shots`}
      >
        <circle cx="130" cy="130" r="118" fill="#2E6F40" fillOpacity="0.14" stroke="#2E6F40" strokeWidth="2.2" />
        <circle cx="130" cy="130" r="62" fill="#2E6F40" fillOpacity="0.12" stroke="#2E6F40" strokeWidth="1.2" strokeDasharray="4 4" />
        <rect x="123" y="106" width="14" height="48" rx="2.5" fill="#EBE3D5" stroke="#2E6F40" strokeWidth="1.1" />

        {/* 8-wedge zone percentage labels */}
        {showZoneRing &&
          lens !== 'compare' &&
          zoneAnalytics.zones.map((z) => {
            if (z.runs === 0) return null;
            const rad = ((z.midDeg - 90) * Math.PI) / 180;
            const x = 130 + Math.cos(rad) * 136;
            const y = 130 + Math.sin(rad) * 136;
            const isHot = z.id === zoneAnalytics.hotspotId;
            return (
              <g key={z.id}>
                <rect
                  x={x - 24}
                  y={y - 10}
                  width="48"
                  height="20"
                  rx="6"
                  fill={isHot ? '#E05A2B' : '#EBE3D5'}
                  stroke={isHot ? '#C2481D' : '#D6CBB9'}
                  strokeWidth="1"
                />
                <text
                  x={x}
                  y={y - 1.5}
                  textAnchor="middle"
                  fontSize="6"
                  fontWeight="700"
                  fill={isHot ? '#FFFFFF' : '#1C1E21'}
                >
                  {z.label}
                </text>
                <text
                  x={x}
                  y={y + 6.5}
                  textAnchor="middle"
                  fontSize="5.8"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                  fill={isHot ? '#F7F3EB' : '#6B635B'}
                >
                  {z.pct}%
                </text>
              </g>
            );
          })}

        {lens === 'compare' ? (
          <>
            {compareSets.a
              .filter((b) => b.runs > 0 && b.extraType !== 'wd')
              .map((b, idx) => {
                const rad = (((ZONE_ANGLES[b.shotZone ?? 'cover'] ?? idx * 37) - 90) * Math.PI) / 180;
                const r = b.runs >= 6 ? 114 : b.runs === 4 ? 106 : 68;
                return (
                  <line
                    key={`ca-${b.seq}`}
                    x1="130"
                    y1="130"
                    x2={130 + Math.cos(rad) * r}
                    y2={130 + Math.sin(rad) * r}
                    stroke="#1C1E21"
                    strokeWidth={b.runs >= 4 ? 2.2 : 1.3}
                    strokeOpacity="0.8"
                  />
                );
              })}
            {compareSets.b
              .filter((b) => b.runs > 0 && b.extraType !== 'wd')
              .map((b, idx) => {
                const rad = (((ZONE_ANGLES[b.shotZone ?? 'cover'] ?? idx * 37) - 90) * Math.PI) / 180;
                const r = b.runs >= 6 ? 114 : b.runs === 4 ? 106 : 68;
                return (
                  <line
                    key={`cb-${b.seq}`}
                    x1="130"
                    y1="130"
                    x2={130 + Math.cos(rad) * r}
                    y2={130 + Math.sin(rad) * r}
                    stroke="#E05A2B"
                    strokeWidth={b.runs >= 4 ? 2.4 : 1.4}
                    strokeOpacity="0.88"
                  />
                );
              })}
          </>
        ) : (
          visible2DShots.map((b, idx) => {
            const baseAngle = ZONE_ANGLES[b.shotZone ?? 'cover'] ?? (idx * 37) % 360;
            const jitter = ((b.seq * 13) % 18) - 9;
            const rad = ((baseAngle + jitter - 90) * Math.PI) / 180;
            const radius = b.runs >= 6 ? 114 : b.runs === 4 ? 108 : b.runs === 3 ? 90 : b.runs === 2 ? 72 : 52;
            const x2 = 130 + Math.cos(rad) * radius;
            const y2 = 130 + Math.sin(rad) * radius;
            const isBoundary = b.runs >= 4;
            const strokeColor = colorForRunOutcome(b.runs, b.wicket);
            return (
              <g key={b.seq}>
                {b.runs === 4 && (
                  <line
                    x1="130"
                    y1="130"
                    x2={x2}
                    y2={y2}
                    stroke="#1C1E21"
                    strokeOpacity="0.45"
                    strokeWidth={3.6}
                  />
                )}
                <line
                  x1="130"
                  y1="130"
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={b.runs >= 6 ? 2.8 : b.runs === 4 ? 2.2 : b.runs === 3 ? 1.8 : 1.5}
                  strokeOpacity={isBoundary ? 0.96 : 0.85}
                />
                <circle
                  cx={x2}
                  cy={y2}
                  r={b.runs >= 6 ? 4.4 : b.runs === 4 ? 3.5 : 2.3}
                  fill={strokeColor}
                  stroke={b.runs === 4 ? '#1C1E21' : '#F7F3EB'}
                  strokeWidth="1"
                />
              </g>
            );
          })
        )}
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
          allBalls={filteredBalls}
          compareBallsA={compareSets.a}
          compareBallsB={compareSets.b}
          lens={lens}
          cameraPreset={cameraPreset}
          runFilter={runFilter}
          pitchFilter={pitchFilter}
          showCumulative={showCumulative}
          showZoneRing={showZoneRing}
          playbackSpeed={playbackSpeed}
          replayNonce={replayNonce}
          onCanvasReady={handleCanvasReady}
          className={`h-full ${rounded ? 'rounded-xl border border-sandstone/80' : 'rounded-none border-0'}`}
        />
      </Suspense>

      <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-1.5">
        {shareToast && (
          <span className="px-2.5 py-0.5 rounded bg-pitch text-white text-[10px] font-bold shadow-sm">
            {shareToast}
          </span>
        )}
        <span className="px-2.5 py-0.5 rounded bg-sand/90 backdrop-blur border border-sandstone text-[9px] font-bold uppercase tracking-wider text-taupe shadow-sm">
          Illustrative Path
        </span>
      </div>

      {/* Lower-left broadcast chyron with live Shastri / Bhogle / Razdan / Sidhu callout + dismiss X */}
      {activeBall && activeTrajectory && lens !== 'compare' && (
        showChyron ? (
          <div
            data-testid="wagon-chyron"
            className="pointer-events-auto absolute left-3 bottom-3 max-w-[84%] sm:max-w-[440px] rounded-xl bg-sand/95 backdrop-blur border border-sandstone border-l-4 border-l-terracotta px-3.5 py-2.5 shadow-elevated"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-[10px] font-mono font-bold uppercase tracking-wider text-taupe">
                <span>
                  OVER {formatCricketOverBall(activeBall.over, activeBall.ball)} · INN {activeBall.innings}
                </span>
                {activeCall && (
                  <span className="px-1.5 py-0.5 rounded bg-parchment border border-sandstone text-[9px] text-terracotta">
                    {activeCall.speaker}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="wagon-chyron-close"
                aria-label="Hide ball callout"
                title="Hide callout"
                onClick={() => setShowChyron(false)}
                className="p-0.5 rounded text-taupe hover:text-charcoal hover:bg-parchment transition-colors flex-shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-base font-display font-bold leading-tight mt-0.5 flex items-baseline gap-2 flex-wrap">
              <span className={activeBall.wicket || activeBall.runs >= 4 ? 'text-terracotta' : 'text-pitch'}>
                {activeTrajectory.outcomeLabel}
              </span>
              <span className="text-xs font-sans font-semibold text-charcoal">
                {activeBall.bowler} to {activeBall.batter}
              </span>
            </div>
            {activeCall && (
              <p className="text-[11px] text-taupe mt-0.5 line-clamp-2 leading-snug">
                {activeCall.text}
              </p>
            )}
          </div>
        ) : (
          <button
            type="button"
            data-testid="wagon-chyron-restore"
            onClick={() => setShowChyron(true)}
            className="pointer-events-auto absolute left-3 bottom-3 px-2.5 py-1 rounded-full bg-sand/95 backdrop-blur border border-sandstone text-[10px] font-bold text-charcoal hover:border-terracotta hover:text-terracotta shadow-card transition-colors"
          >
            Show call ({formatCricketOverBall(activeBall.over, activeBall.ball)})
          </button>
        )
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
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-all ${
          mode === '3d' ? 'bg-grad-terracotta text-white shadow-sm' : 'text-taupe hover:text-charcoal'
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

  const zoomControls = (
    <div className="flex items-center gap-1">
      <button type="button" onClick={zoomOut} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out wagon wheel" className="p-1.5 rounded-lg bg-parchment border border-sandstone text-charcoal hover:border-terracotta disabled:opacity-40">
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <span className="font-mono text-[11px] font-semibold text-taupe tabular-nums min-w-[38px] text-center">
        {Math.round(zoom * 100)}%
      </span>
      <button type="button" onClick={zoomIn} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in wagon wheel" className="p-1.5 rounded-lg bg-parchment border border-sandstone text-charcoal hover:border-terracotta disabled:opacity-40">
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      {zoom !== 1 && (
        <button type="button" onClick={resetZoom} aria-label="Reset wagon wheel zoom" className="p-1.5 rounded-lg bg-parchment border border-sandstone text-taupe hover:text-charcoal">
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  const bottomHud = (
    <div className="space-y-2.5 pt-3 border-t border-sandstone/70">
      {/* Play Innings Time-Lapse Scrubber */}
      {balls.length > 0 && (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleTogglePlayInnings}
            data-testid="wagon-play-innings"
            className="flex-shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-grad-terracotta bg-grad-terracotta-hover text-white text-[11px] font-bold shadow-sm transition-all"
          >
            {playingInnings ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {playingInnings ? 'Pause' : 'Play Innings'}
          </button>
          <input
            type="range"
            min={1}
            max={Math.max(1, balls.length)}
            value={scrubIndex ?? balls.length}
            onChange={(e) => {
              setPlayingInnings(false);
              setAutoFollow(false);
              setScrubIndex(Number(e.target.value));
            }}
            aria-label="Innings replay scrubber"
            className="flex-1 accent-[#E05A2B] h-1.5 cursor-pointer"
          />
          <span className="flex-shrink-0 font-mono text-[10px] font-bold text-taupe tabular-nums min-w-[66px] text-right">
            Ball {scrubIndex ?? balls.length}/{balls.length}
          </span>
        </div>
      )}

      {/* Last 6 + Auto Live + Map density controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-taupe flex-shrink-0">
            Last 6:
          </span>
          {lastSix.map((b, idx) => {
            const prev = idx > 0 ? lastSix[idx - 1] : null;
            const isNewOver = prev !== null && (prev.over !== b.over || prev.innings !== b.innings);
            const isSelected = activeBall?.seq === b.seq;
            const isHigh = b.wicket || b.runs >= 4;
            return (
              <React.Fragment key={b.seq}>
                {isNewOver && (
                  <span
                    aria-hidden="true"
                    className="text-taupe font-mono font-bold text-sm leading-none px-0.5 select-none flex-shrink-0"
                  >
                    |
                  </span>
                )}
                <button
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
              </React.Fragment>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {mode === '3d' && lens !== 'compare' && (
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
          )}
          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            aria-label="Replay delivery"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-parchment border border-sandstone hover:border-terracotta text-[10px] font-bold text-charcoal transition-colors"
          >
            <Play className="w-2.5 h-2.5 text-terracotta" />
            Replay
          </button>
          <button
            type="button"
            onClick={handleResumeLive}
            className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors ${
              autoFollow && scrubIndex === null
                ? 'bg-pitch/10 border-pitch/30 text-pitch'
                : 'bg-parchment border-sandstone text-taupe hover:text-charcoal'
            }`}
          >
            {autoFollow && scrubIndex === null ? 'Auto · Live' : 'Follow Latest'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <section
        id="wagon-wheel"
        data-testid="wagon-wheel-card"
        className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone p-4 sm:p-5 shadow-card space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="font-display text-lg font-bold text-charcoal">
              Wagon Wheel · {mode === '3d' ? '3D Live Replay' : '2D Turf Map'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono mt-0.5">
              <span className="inline-flex items-center gap-1 font-bold" style={{ color: RUN_TYPE_COLORS[6] }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: RUN_TYPE_COLORS[6] }} />
                6s: {counts[6]}
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-charcoal">
                <span className="w-2.5 h-2.5 rounded-full border border-charcoal/50" style={{ backgroundColor: RUN_TYPE_COLORS[4] }} />
                4s: {counts[4]}
              </span>
              <span className="inline-flex items-center gap-1 font-bold" style={{ color: RUN_TYPE_COLORS[3] }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: RUN_TYPE_COLORS[3] }} />
                3s: {counts[3]}
              </span>
              <span className="inline-flex items-center gap-1 font-bold" style={{ color: RUN_TYPE_COLORS[2] }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: RUN_TYPE_COLORS[2] }} />
                2s: {counts[2]}
              </span>
              <span className="inline-flex items-center gap-1 font-bold" style={{ color: RUN_TYPE_COLORS[1] }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: RUN_TYPE_COLORS[1] }} />
                1s: {counts[1]}
              </span>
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-grad-terracotta bg-grad-terracotta-hover text-white text-xs font-bold shadow-sm transition-all"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Full Screen</span>
            </button>
          </div>
        </div>

        {lensBar}
        {lensSubBar}

        {mode === '3d'
          ? render3DViewport('h-[420px] sm:h-[490px] lg:h-[530px]', true)
          : <div className="h-[420px] sm:h-[480px]">{renderSvg('max-w-[460px]')}</div>}

        {bottomHud}
      </section>

      {/* True Full-Screen Edge-to-Edge Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 w-screen h-screen bg-parchment flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Wagon Wheel"
        >
          <div className="px-4 sm:px-6 py-2.5 bg-sand/95 backdrop-blur border-b border-sandstone space-y-2 flex-shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="font-display text-base sm:text-lg font-bold text-charcoal">
                  Wagon Wheel · {mode === '3d' ? '3D Full Screen' : '2D Full Screen'}
                </h2>
                {lensBar}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {modeToggle}
                {mode === '2d' && zoomControls}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close wagon wheel popup"
                  className="p-1.5 rounded-lg bg-parchment border border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {lensSubBar}
          </div>

          <div className="flex-1 min-h-0 w-full">
            {mode === '3d'
              ? render3DViewport('h-full', false)
              : <div className="w-full h-full p-4">{renderSvg('max-w-[700px]')}</div>}
          </div>

          <div className="px-4 sm:px-6 pb-3 bg-sand/95 backdrop-blur border-t border-sandstone flex-shrink-0">
            {bottomHud}
          </div>
        </div>
      )}
    </>
  );
};
