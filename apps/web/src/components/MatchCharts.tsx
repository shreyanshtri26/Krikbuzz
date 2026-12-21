import React, { useMemo, useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';
import type { BallEvent, MatchSummary } from '../types';
import { buildMatchChartData, formatCricketOverBall, type OverBucketPoint } from '../utils/chartData';
import { TeamFlag } from './TeamFlag';

interface MatchChartsProps {
  match: MatchSummary | null;
  balls: BallEvent[];
}

const CHART_W = 660;
const CHART_H = 276;
const PAD = { top: 26, right: 24, bottom: 40, left: 56 };
const INNER_W = CHART_W - PAD.left - PAD.right;
const INNER_H = CHART_H - PAD.top - PAD.bottom;

// High-contrast broadcast palette on crisp white/parchment (clearly distinct on mobile & desktop)
const INN1_COLOR = '#1D4ED8'; // Royal Broadcast Blue
const INN2_COLOR = '#E05A2B'; // Terracotta Boundary Orange
const WICKET_COLOR = '#DC2626'; // Crimson Cricket Ball Red

/**
 * Renders a crisp cricket-ball wicket marker (Terracotta sphere, curved seam, and tiny 'W')
 * scaled up smoothly when its over is hovered.
 */
const WicketBallMarker: React.FC<{
  cx: number;
  cy: number;
  count: number;
  hovered: boolean;
  strokeColor?: string;
}> = ({ cx, cy, count, hovered, strokeColor = '#F7F3EB' }) => {
  const r = hovered ? 8.2 : 6.4;
  return (
    <g
      className="transition-transform duration-150 cursor-pointer"
      style={{
        transform: hovered ? 'scale(1.12)' : 'scale(1)',
        transformOrigin: `${cx}px ${cy}px`,
      }}
    >
      <circle cx={cx} cy={cy} r={r} fill={WICKET_COLOR} stroke={strokeColor} strokeWidth="1.7" />
      <path
        d={`M ${(cx - r * 0.62).toFixed(1)} ${(cy - r * 0.45).toFixed(1)} Q ${cx.toFixed(1)} ${(cy - r * 0.1).toFixed(1)} ${(cx + r * 0.62).toFixed(1)} ${(cy - r * 0.45).toFixed(1)}`}
        fill="none"
        stroke="#F7F3EB"
        strokeWidth="0.7"
        strokeOpacity="0.65"
        strokeDasharray="1.5 1"
      />
      <text
        x={cx}
        y={cy + 2.8}
        textAnchor="middle"
        fontSize={hovered ? '7.2' : '6.2'}
        fontWeight="900"
        fill="#FFFFFF"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {count > 1 ? `${count}W` : 'W'}
      </text>
    </g>
  );
};

interface HoverTooltipProps {
  hoveredOver: number | null;
  tooltipLeftPct: number;
  hoveredInn1?: OverBucketPoint;
  hoveredInn2?: OverBucketPoint;
  teamAShort: string;
  teamBShort: string;
}

const ChartHoverTooltip: React.FC<HoverTooltipProps> = ({
  hoveredOver,
  tooltipLeftPct,
  hoveredInn1,
  hoveredInn2,
  teamAShort,
  teamBShort,
}) => {
  if (hoveredOver === null || (!hoveredInn1 && !hoveredInn2)) return null;
  return (
    <div
      data-testid="chart-hover-tooltip"
      style={{ left: `${tooltipLeftPct}%` }}
      className="pointer-events-none absolute top-1 z-20 -translate-x-1/2 min-w-[180px] max-w-[260px] rounded-lg bg-sand/95 backdrop-blur border border-sandstone shadow-elevated px-3 py-2 text-[11px] space-y-1"
    >
      <div className="flex items-center justify-between gap-2 border-b border-sandstone/70 pb-1">
        <span className="font-mono font-bold text-charcoal">Over {hoveredOver}</span>
        {(hoveredInn1?.wickets || 0) + (hoveredInn2?.wickets || 0) > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-terracotta text-white text-[9px] font-bold uppercase">
            Wicket
          </span>
        )}
      </div>

      {hoveredInn1 && (
        <div className="space-y-0.5">
          <div className="font-mono" style={{ color: INN1_COLOR }}>
            <strong>{teamAShort}:</strong> {hoveredInn1.runs}r · cum {hoveredInn1.cumulativeRuns}/{hoveredInn1.cumulativeWickets} (RR {hoveredInn1.runRate.toFixed(2)})
            {!hoveredInn1.isComplete && (
              <span className="ml-1 text-[9px] font-bold text-pitch uppercase">
                · {hoveredInn1.overLabel} ov live
              </span>
            )}
          </div>
          {hoveredInn1.wicketDetails.map((w, idx) => (
            <div key={`tt1-${idx}`} className="text-[10px] text-red-600 font-semibold leading-tight">
              ● W {formatCricketOverBall(w.over, w.ball)}: {w.batter} ({w.dismissal})
            </div>
          ))}
        </div>
      )}

      {hoveredInn2 && (
        <div className="space-y-0.5 pt-0.5 border-t border-sandstone/50">
          <div className="font-mono" style={{ color: INN2_COLOR }}>
            <strong>{teamBShort}:</strong> {hoveredInn2.runs}r · cum {hoveredInn2.cumulativeRuns}/{hoveredInn2.cumulativeWickets} (RR {hoveredInn2.runRate.toFixed(2)})
            {!hoveredInn2.isComplete && (
              <span className="ml-1 text-[9px] font-bold text-pitch uppercase">
                · {hoveredInn2.overLabel} ov live
              </span>
            )}
          </div>
          {hoveredInn2.wicketDetails.map((w, idx) => (
            <div key={`tt2-${idx}`} className="text-[10px] text-red-600 font-semibold leading-tight">
              ● W {formatCricketOverBall(w.over, w.ball)}: {w.batter} ({w.dismissal})
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const MatchCharts: React.FC<MatchChartsProps> = ({ match, balls }) => {
  const isTest = match?.format === 'TEST';
  const [chartTab, setChartTab] = useState<'line' | 'bar'>('line');
  const [hoveredOver, setHoveredOver] = useState<number | null>(null);

  const data = useMemo(
    () => buildMatchChartData(balls, match?.sessionNote),
    [balls, match?.sessionNote],
  );

  const xForOver = (overVal: number) =>
    PAD.left + (Math.max(0, overVal) / Math.max(1, data.maxOver)) * INNER_W;

  const xBarCenter = (over: number) => {
    const slotW = INNER_W / Math.max(1, data.maxOver);
    return PAD.left + (over - 0.5) * slotW;
  };

  const yForCumRuns = (runs: number) =>
    PAD.top + INNER_H - (runs / Math.max(1, data.maxCumulativeRuns)) * INNER_H;

  const yForOverRuns = (runs: number) =>
    PAD.top + INNER_H - (runs / Math.max(1, data.maxOverRuns)) * INNER_H;

  const buildWormPolyline = (pts: OverBucketPoint[]) => {
    const origin = `${xForOver(0).toFixed(1)},${yForCumRuns(0).toFixed(1)}`;
    const body = pts.map(
      (p) => `${xForOver(p.overProgress).toFixed(1)},${yForCumRuns(p.cumulativeRuns).toFixed(1)}`,
    );
    return [origin, ...body].join(' ');
  };

  const teamAShort = match?.teams.aShort ?? 'INN 1';
  const teamBShort = match?.teams.bShort ?? 'INN 2';

  const lastInn1 = data.innings1.length > 0 ? data.innings1[data.innings1.length - 1] : undefined;
  const lastInn2 = data.innings2.length > 0 ? data.innings2[data.innings2.length - 1] : undefined;
  const isInningsInProgress = Boolean(
    (lastInn1 && !lastInn1.isComplete) || (lastInn2 && !lastInn2.isComplete),
  );

  const hoveredInn1 = hoveredOver !== null ? data.innings1.find((p) => p.over === hoveredOver) : undefined;
  const hoveredInn2 = hoveredOver !== null ? data.innings2.find((p) => p.over === hoveredOver) : undefined;

  const tooltipLeftPct =
    hoveredOver !== null
      ? Math.min(
          72,
          Math.max(
            12,
            ((chartTab === 'line'
              ? xForOver(Math.max(0.5, hoveredOver - 0.5))
              : xBarCenter(hoveredOver)) /
              CHART_W) *
              100,
          ),
        )
      : 50;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const overLabelStep = data.maxOver > 24 ? 5 : data.maxOver > 12 ? 2 : 1;
  const wormOversAxis = Array.from({ length: data.maxOver + 1 }, (_, i) => i).filter(
    (ov) => ov === 0 || ov === data.maxOver || ov % overLabelStep === 0,
  );
  const barOversAxis = Array.from({ length: data.maxOver }, (_, i) => i + 1).filter(
    (ov) => ov === 1 || ov === data.maxOver || ov % overLabelStep === 0,
  );

  const slotW = INNER_W / Math.max(1, data.maxOver);
  const singleBarW = Math.min(28, Math.max(6, slotW * 0.62));
  const dualBarW = Math.min(18, Math.max(5, slotW * 0.36));

  const progressText = lastInn2
    ? `${lastInn1?.overLabel ?? '0.0'} + ${lastInn2.overLabel} ov${isInningsInProgress ? ' live' : ''}`
    : `${lastInn1?.overLabel ?? '0.0'} ov${isInningsInProgress ? ' live' : ''}`;

  const hasData = data.innings1.length > 0 || data.innings2.length > 0;

  return (
    <section
      id="graphs"
      data-testid="match-charts"
      className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone overflow-hidden shadow-card"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone bg-grad-card-header flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {chartTab === 'line' ? (
            <TrendingUp className="w-4 h-4 text-terracotta flex-shrink-0" />
          ) : (
            <BarChart3 className="w-4 h-4 text-terracotta flex-shrink-0" />
          )}
          <h2 className="font-display text-base font-bold text-charcoal truncate">
            {chartTab === 'line'
              ? isTest
                ? 'Cumulative Runs (Worm)'
                : 'Innings Worm Comparison'
              : isTest
                ? 'Runs per Over'
                : 'Manhattan Runs per Over'}
          </h2>
          {match?.format && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-parchment border border-sandstone text-taupe">
              {match.format}
            </span>
          )}
          {match?.status === 'live' && isInningsInProgress && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-pitch/10 border border-pitch/30 text-pitch">
              <span className="w-1.5 h-1.5 rounded-full bg-pitch animate-pulse" />
              Live
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Legend with flags + wicket ball icon */}
          <div className="flex items-center gap-3 text-[11px] font-semibold text-charcoal flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <TeamFlag code={teamAShort} size="xs" />
              <span
                className="w-3 rounded-full inline-block"
                style={{
                  backgroundColor: INN1_COLOR,
                  height: chartTab === 'bar' ? 8 : 3.5,
                }}
              />
              {teamAShort}
            </span>
            {data.innings2.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <TeamFlag code={teamBShort} size="xs" />
                <span
                  className="w-3 rounded-full inline-block"
                  style={{
                    backgroundColor: INN2_COLOR,
                    height: chartTab === 'bar' ? 8 : 3.5,
                  }}
                />
                {teamBShort}
              </span>
            )}
            <span className="inline-flex items-center gap-1" style={{ color: WICKET_COLOR }}>
              <span
                className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full text-white text-[8px] font-black"
                style={{ backgroundColor: WICKET_COLOR }}
              >
                W
              </span>
              Wicket
            </span>
          </div>

          {/* Clean Line | Bar tab switcher (default: Line) */}
          <div
            role="tablist"
            aria-label="Graph type"
            className="inline-flex rounded-lg bg-parchment border border-sandstone p-0.5 text-[11px] font-bold"
          >
            <button
              type="button"
              role="tab"
              data-testid="graph-tab-line"
              aria-selected={chartTab === 'line'}
              onClick={() => {
                setChartTab('line');
                setHoveredOver(null);
              }}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 transition-all ${
                chartTab === 'line'
                  ? 'bg-grad-terracotta text-white shadow-sm'
                  : 'text-taupe hover:text-charcoal'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              Line
            </button>
            <button
              type="button"
              role="tab"
              data-testid="graph-tab-bar"
              aria-selected={chartTab === 'bar'}
              onClick={() => {
                setChartTab('bar');
                setHoveredOver(null);
              }}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 transition-all ${
                chartTab === 'bar'
                  ? 'bg-grad-terracotta text-white shadow-sm'
                  : 'text-taupe hover:text-charcoal'
              }`}
            >
              <BarChart3 className="w-3 h-3" />
              Bar
            </button>
          </div>
        </div>
      </div>

      <div className="p-3 sm:p-5 bg-[#FFFDF9] overflow-x-auto">
        {!hasData ? (
          <div className="h-[210px] flex items-center justify-center text-xs text-taupe bg-parchment rounded-lg border border-sandstone/70">
            Waiting for the first delivery to plot live runs vs overs…
          </div>
        ) : chartTab === 'line' ? (
          /* TAB 1 (DEFAULT): PURE LINE GRAPH — Cumulative Runs (Y) vs Overs (X) */
          <div className="relative min-w-[520px]" data-testid="match-line-chart">
            <ChartHoverTooltip
              hoveredOver={hoveredOver}
              tooltipLeftPct={tooltipLeftPct}
              hoveredInn1={hoveredInn1}
              hoveredInn2={hoveredInn2}
              teamAShort={teamAShort}
              teamBShort={teamBShort}
            />

            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label="Line graph showing cumulative runs on the Y axis versus overs on the X axis"
              onMouseLeave={() => setHoveredOver(null)}
            >
              {gridTicks.map((t) => {
                const y = PAD.top + INNER_H - t * INNER_H;
                const val = Math.round(t * data.maxCumulativeRuns);
                return (
                  <g key={`line-y-${t}`}>
                    <line
                      x1={PAD.left}
                      x2={PAD.left + INNER_W}
                      y1={y}
                      y2={y}
                      stroke="#D6CBB9"
                      strokeWidth="1"
                      strokeDasharray={t === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={PAD.left - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fill="#6B635B"
                      fontFamily="ui-monospace, monospace"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              <text
                x={15}
                y={PAD.top + INNER_H / 2}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="700"
                fill="#6B635B"
                transform={`rotate(-90 15 ${PAD.top + INNER_H / 2})`}
              >
                Runs
              </text>

              {wormOversAxis.map((ov) => (
                <text
                  key={`line-x-${ov}`}
                  x={xForOver(ov)}
                  y={CHART_H - 16}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#6B635B"
                  fontFamily="ui-monospace, monospace"
                >
                  {ov}
                </text>
              ))}

              {isTest && data.sessionBreakOver !== null && (
                <g>
                  <rect
                    x={xForOver(Math.max(0, data.sessionBreakOver - 0.35))}
                    y={PAD.top}
                    width={Math.max(22, slotW * 0.55)}
                    height={INNER_H}
                    fill="#E05A2B"
                    opacity="0.11"
                  />
                  <text
                    x={xForOver(data.sessionBreakOver)}
                    y={PAD.top + 12}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fill="#C2481D"
                  >
                    {match?.sessionNote ?? 'BREAK'}
                  </text>
                </g>
              )}

              {hoveredOver !== null && (
                <line
                  x1={xForOver(Math.max(0.5, hoveredOver - 0.5))}
                  x2={xForOver(Math.max(0.5, hoveredOver - 0.5))}
                  y1={PAD.top}
                  y2={PAD.top + INNER_H}
                  stroke="#6B635B"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              )}

              {data.innings1.length >= 1 && (
                <polyline
                  fill="none"
                  stroke={INN1_COLOR}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildWormPolyline(data.innings1)}
                />
              )}
              {data.innings1.map((p) =>
                p.wickets > 0 ? (
                  <WicketBallMarker
                    key={`l1-w-${p.over}`}
                    cx={xForOver(p.overProgress)}
                    cy={yForCumRuns(p.cumulativeRuns)}
                    count={p.wickets}
                    hovered={hoveredOver === p.over}
                    strokeColor="#FFFFFF"
                  />
                ) : (
                  <g key={`l1-d-${p.over}`}>
                    {!p.isComplete && (
                      <circle
                        cx={xForOver(p.overProgress)}
                        cy={yForCumRuns(p.cumulativeRuns)}
                        r="7.5"
                        fill={INN1_COLOR}
                        opacity="0.2"
                        className="animate-pulse"
                      />
                    )}
                    <circle
                      cx={xForOver(p.overProgress)}
                      cy={yForCumRuns(p.cumulativeRuns)}
                      r={hoveredOver === p.over || !p.isComplete ? 4.3 : 2.5}
                      fill={INN1_COLOR}
                      stroke="#FFFFFF"
                      strokeWidth="1.3"
                    />
                  </g>
                ),
              )}

              {data.innings2.length >= 1 && (
                <polyline
                  fill="none"
                  stroke={INN2_COLOR}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildWormPolyline(data.innings2)}
                />
              )}
              {data.innings2.map((p) =>
                p.wickets > 0 ? (
                  <WicketBallMarker
                    key={`l2-w-${p.over}`}
                    cx={xForOver(p.overProgress)}
                    cy={yForCumRuns(p.cumulativeRuns)}
                    count={p.wickets}
                    hovered={hoveredOver === p.over}
                    strokeColor="#0F172A"
                  />
                ) : (
                  <g key={`l2-d-${p.over}`}>
                    {!p.isComplete && (
                      <circle
                        cx={xForOver(p.overProgress)}
                        cy={yForCumRuns(p.cumulativeRuns)}
                        r="7.5"
                        fill={INN2_COLOR}
                        opacity="0.24"
                        className="animate-pulse"
                      />
                    )}
                    <circle
                      cx={xForOver(p.overProgress)}
                      cy={yForCumRuns(p.cumulativeRuns)}
                      r={hoveredOver === p.over || !p.isComplete ? 4.4 : 2.5}
                      fill={INN2_COLOR}
                      stroke="#FFFFFF"
                      strokeWidth="1.3"
                    />
                  </g>
                ),
              )}

              {Array.from({ length: data.maxOver }, (_, i) => i + 1).map((ov) => (
                <rect
                  key={`line-hit-${ov}`}
                  x={xForOver(ov - 1)}
                  y={PAD.top}
                  width={slotW}
                  height={INNER_H}
                  fill="transparent"
                  onMouseEnter={() => setHoveredOver(ov)}
                />
              ))}

              <text
                x={PAD.left + INNER_W / 2}
                y={CHART_H - 2}
                textAnchor="middle"
                fontSize="10.5"
                fill="#6B635B"
                fontWeight="700"
              >
                Overs
              </text>
            </svg>

            <div className="mt-2 pt-2 border-t border-sandstone/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-taupe min-h-[22px]">
              <span>Y: Cumulative Runs · X: Overs · Updates live ball-by-ball</span>
              <span>{progressText}</span>
            </div>
          </div>
        ) : (
          /* TAB 2: PURE BAR GRAPH — Runs per Over (Y) vs Overs (X) */
          <div className="relative min-w-[520px]" data-testid="match-bar-chart">
            <ChartHoverTooltip
              hoveredOver={hoveredOver}
              tooltipLeftPct={tooltipLeftPct}
              hoveredInn1={hoveredInn1}
              hoveredInn2={hoveredInn2}
              teamAShort={teamAShort}
              teamBShort={teamBShort}
            />

            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label="Bar graph showing runs per over on the Y axis versus overs on the X axis"
              onMouseLeave={() => setHoveredOver(null)}
            >
              {gridTicks.map((t) => {
                const y = PAD.top + INNER_H - t * INNER_H;
                const val = Math.round(t * data.maxOverRuns);
                return (
                  <g key={`bar-y-${t}`}>
                    <line
                      x1={PAD.left}
                      x2={PAD.left + INNER_W}
                      y1={y}
                      y2={y}
                      stroke="#D6CBB9"
                      strokeWidth="1"
                      strokeDasharray={t === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={PAD.left - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fill="#6B635B"
                      fontFamily="ui-monospace, monospace"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              <text
                x={15}
                y={PAD.top + INNER_H / 2}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="700"
                fill="#6B635B"
                transform={`rotate(-90 15 ${PAD.top + INNER_H / 2})`}
              >
                Runs
              </text>

              {barOversAxis.map((ov) => (
                <text
                  key={`bar-x-${ov}`}
                  x={xBarCenter(ov)}
                  y={CHART_H - 16}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#6B635B"
                  fontFamily="ui-monospace, monospace"
                >
                  {ov}
                </text>
              ))}

              {isTest && data.sessionBreakOver !== null && (
                <g>
                  <rect
                    x={xBarCenter(data.sessionBreakOver) + slotW * 0.22}
                    y={PAD.top}
                    width={Math.max(20, slotW * 0.65)}
                    height={INNER_H}
                    fill="#E05A2B"
                    opacity="0.12"
                  />
                  <text
                    x={xBarCenter(data.sessionBreakOver) + slotW * 0.54}
                    y={PAD.top + 12}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fill="#C2481D"
                  >
                    {match?.sessionNote ?? 'BREAK'}
                  </text>
                </g>
              )}

              {Array.from({ length: data.maxOver }, (_, i) => i + 1).map((ov) => {
                const p1 = data.innings1.find((p) => p.over === ov);
                const p2 = data.innings2.find((p) => p.over === ov);
                const cx = xBarCenter(ov);
                const isHov = hoveredOver === ov;
                const useDual = data.innings2.length > 0 && Boolean(p1 && p2);
                const barWidth = data.innings2.length > 0 ? dualBarW : singleBarW;

                return (
                  <g key={`bar-slot-${ov}`}>
                    {p1 && (
                      <>
                        <rect
                          x={useDual ? cx - barWidth - 1 : cx - barWidth / 2}
                          y={yForOverRuns(p1.runs)}
                          width={barWidth}
                          height={Math.max(2, PAD.top + INNER_H - yForOverRuns(p1.runs))}
                          rx="2"
                          fill={INN1_COLOR}
                          stroke={!p1.isComplete ? '#2E6F40' : undefined}
                          strokeWidth={!p1.isComplete ? '1.4' : undefined}
                          strokeDasharray={!p1.isComplete ? '3 2' : undefined}
                          opacity={hoveredOver === null || isHov ? 0.94 : 0.45}
                          className="transition-opacity"
                        />
                        {p1.wickets > 0 && (
                          <WicketBallMarker
                            cx={useDual ? cx - barWidth / 2 - 1 : cx}
                            cy={Math.max(PAD.top + 8, yForOverRuns(p1.runs) - 9)}
                            count={p1.wickets}
                            hovered={isHov}
                            strokeColor="#FFFFFF"
                          />
                        )}
                      </>
                    )}

                    {p2 && (
                      <>
                        <rect
                          x={useDual ? cx + 1 : cx - barWidth / 2}
                          y={yForOverRuns(p2.runs)}
                          width={barWidth}
                          height={Math.max(2, PAD.top + INNER_H - yForOverRuns(p2.runs))}
                          rx="2"
                          fill={INN2_COLOR}
                          stroke={!p2.isComplete ? '#2E6F40' : undefined}
                          strokeWidth={!p2.isComplete ? '1.4' : undefined}
                          strokeDasharray={!p2.isComplete ? '3 2' : undefined}
                          opacity={hoveredOver === null || isHov ? 0.95 : 0.45}
                          className="transition-opacity"
                        />
                        {p2.wickets > 0 && (
                          <WicketBallMarker
                            cx={useDual ? cx + barWidth / 2 + 1 : cx}
                            cy={Math.max(PAD.top + 8, yForOverRuns(p2.runs) - 9)}
                            count={p2.wickets}
                            hovered={isHov}
                            strokeColor="#0F172A"
                          />
                        )}
                      </>
                    )}

                    <rect
                      x={cx - slotW / 2}
                      y={PAD.top}
                      width={slotW}
                      height={INNER_H}
                      fill="transparent"
                      onMouseEnter={() => setHoveredOver(ov)}
                    />
                  </g>
                );
              })}

              <text
                x={PAD.left + INNER_W / 2}
                y={CHART_H - 2}
                textAnchor="middle"
                fontSize="10.5"
                fill="#6B635B"
                fontWeight="700"
              >
                Overs
              </text>
            </svg>

            <div className="mt-2 pt-2 border-t border-sandstone/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-taupe min-h-[22px]">
              <span>Y: Runs per over · X: Overs · Hover any bar or W marker</span>
              <span>{progressText}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
