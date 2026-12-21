import React, { useMemo, useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';
import type { BallEvent, MatchSummary } from '../types';
import { buildMatchChartData, type OverBucketPoint } from '../utils/chartData';
import { TeamFlag } from './TeamFlag';

interface MatchChartsProps {
  match: MatchSummary | null;
  balls: BallEvent[];
}

const CHART_W = 640;
const CHART_H = 260;
const PAD = { top: 22, right: 44, bottom: 32, left: 42 };
const INNER_W = CHART_W - PAD.left - PAD.right;
const INNER_H = CHART_H - PAD.top - PAD.bottom;

export const MatchCharts: React.FC<MatchChartsProps> = ({ match, balls }) => {
  const isTest = match?.format === 'TEST';
  const [limitedMode, setLimitedMode] = useState<'worm' | 'manhattan'>('worm');
  const [hoveredOver, setHoveredOver] = useState<number | null>(null);

  const data = useMemo(
    () => buildMatchChartData(balls, match?.sessionNote),
    [balls, match?.sessionNote],
  );

  const xForOver = (over: number) => {
    if (data.maxOver <= 1) return PAD.left + INNER_W / 2;
    return PAD.left + ((over - 1) / (data.maxOver - 1)) * INNER_W;
  };

  const xBarCenter = (over: number) => {
    const slotW = INNER_W / Math.max(1, data.maxOver);
    return PAD.left + (over - 0.5) * slotW;
  };

  const yForCumRuns = (runs: number) =>
    PAD.top + INNER_H - (runs / Math.max(1, data.maxCumulativeRuns)) * INNER_H;

  const yForOverRuns = (runs: number) =>
    PAD.top + INNER_H - (runs / Math.max(1, data.maxOverRuns)) * INNER_H;

  const yForRunRate = (rr: number) =>
    PAD.top + INNER_H - (rr / Math.max(1, data.maxRunRate * 1.15)) * INNER_H;

  const buildPolyline = (pts: OverBucketPoint[], yFn: (p: OverBucketPoint) => number, xFn: (over: number) => number) =>
    pts.map((p) => `${xFn(p.over).toFixed(1)},${yFn(p).toFixed(1)}`).join(' ');

  const teamAShort = match?.teams.aShort ?? 'INN 1';
  const teamBShort = match?.teams.bShort ?? 'INN 2';

  const hoveredInn1 = hoveredOver !== null ? data.innings1.find((p) => p.over === hoveredOver) : undefined;
  const hoveredInn2 = hoveredOver !== null ? data.innings2.find((p) => p.over === hoveredOver) : undefined;

  const renderEmpty = (
    <div className="h-[210px] flex items-center justify-center text-xs text-taupe bg-parchment rounded-lg border border-sandstone/70">
      Waiting for over data to plot match momentum…
    </div>
  );

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const overLabelStep = data.maxOver > 24 ? 5 : data.maxOver > 12 ? 2 : 1;
  const oversAxis = Array.from({ length: data.maxOver }, (_, i) => i + 1).filter(
    (ov) => ov === 1 || ov === data.maxOver || ov % overLabelStep === 0,
  );

  const slotW = INNER_W / Math.max(1, data.maxOver);
  const singleBarW = Math.min(26, Math.max(6, slotW * 0.62));
  const dualBarW = Math.min(18, Math.max(5, slotW * 0.36));

  return (
    <section
      id="graphs"
      data-testid="match-charts"
      className="scroll-mt-20 rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isTest ? (
            <BarChart3 className="w-4 h-4 text-terracotta flex-shrink-0" />
          ) : (
            <TrendingUp className="w-4 h-4 text-terracotta flex-shrink-0" />
          )}
          <h2 className="font-display text-base font-bold text-charcoal truncate">
            {isTest
              ? 'Test Session Tempo (Runs & RR)'
              : limitedMode === 'worm'
                ? 'Innings Worm Comparison'
                : 'Manhattan Runs per Over'}
          </h2>
          {match?.format && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-parchment border border-sandstone text-taupe">
              {match.format}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Legend with flags */}
          <div className="flex items-center gap-3 text-[11px] font-semibold text-charcoal">
            <span className="inline-flex items-center gap-1.5">
              <TeamFlag code={teamAShort} size="xs" />
              <span
                className="w-2.5 h-0.5 rounded-full inline-block"
                style={{ backgroundColor: isTest ? '#D6CBB9' : '#1C1E21', height: isTest ? 8 : 3 }}
              />
              {teamAShort}
            </span>
            {!isTest && (
              <span className="inline-flex items-center gap-1.5">
                <TeamFlag code={teamBShort} size="xs" />
                <span className="w-2.5 h-0.5 rounded-full bg-terracotta inline-block" style={{ height: 3 }} />
                {teamBShort}
              </span>
            )}
            {isTest && (
              <span className="inline-flex items-center gap-1 text-pitch">
                <span className="w-3 h-0.5 rounded-full bg-pitch inline-block" />
                Run Rate
              </span>
            )}
          </div>

          {!isTest && (
            <div className="inline-flex rounded-lg bg-parchment border border-sandstone p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setLimitedMode('worm')}
                className={`px-2 py-0.5 rounded-md transition-colors ${
                  limitedMode === 'worm'
                    ? 'bg-terracotta text-white'
                    : 'text-taupe hover:text-charcoal'
                }`}
              >
                Worm
              </button>
              <button
                type="button"
                onClick={() => setLimitedMode('manhattan')}
                className={`px-2 py-0.5 rounded-md transition-colors ${
                  limitedMode === 'manhattan'
                    ? 'bg-terracotta text-white'
                    : 'text-taupe hover:text-charcoal'
                }`}
              >
                Manhattan
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-5 bg-parchment">
        {data.innings1.length === 0 && data.innings2.length === 0 ? (
          renderEmpty
        ) : (
          <div className="relative">
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label={
                isTest
                  ? 'Test match combo bar and run rate line chart'
                  : 'Dual innings cumulative runs worm comparison chart'
              }
              onMouseLeave={() => setHoveredOver(null)}
            >
              {/* Horizontal gridlines & left Y axis labels */}
              {gridTicks.map((t) => {
                const y = PAD.top + INNER_H - t * INNER_H;
                const val = isTest
                  ? Math.round(t * data.maxOverRuns)
                  : limitedMode === 'worm'
                    ? Math.round(t * data.maxCumulativeRuns)
                    : Math.round(t * data.maxOverRuns);
                return (
                  <g key={t}>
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

              {/* TEST: right Y axis labels for cumulative Run Rate */}
              {isTest &&
                [0, 0.5, 1].map((t) => {
                  const y = PAD.top + INNER_H - t * INNER_H;
                  const rrVal = (t * data.maxRunRate * 1.15).toFixed(1);
                  return (
                    <text
                      key={t}
                      x={PAD.left + INNER_W + 8}
                      y={y + 3.5}
                      textAnchor="start"
                      fontSize="10"
                      fill="#2E6F40"
                      fontFamily="ui-monospace, monospace"
                    >
                      {rrVal}
                    </text>
                  );
                })}

              {/* X axis over labels */}
              {oversAxis.map((ov) => (
                <text
                  key={ov}
                  x={isTest || limitedMode === 'manhattan' ? xBarCenter(ov) : xForOver(ov)}
                  y={CHART_H - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#6B635B"
                  fontFamily="ui-monospace, monospace"
                >
                  {ov}
                </text>
              ))}

              {/* TEST COMBO: Bars (per-over runs) + Run Rate line + TEA BREAK band */}
              {isTest ? (
                <>
                  {data.sessionBreakOver !== null && (
                    <g>
                      <rect
                        x={xBarCenter(data.sessionBreakOver) + slotW * 0.25}
                        y={PAD.top}
                        width={Math.max(18, slotW * 0.65)}
                        height={INNER_H}
                        fill="#E05A2B"
                        opacity="0.12"
                      />
                      <text
                        x={xBarCenter(data.sessionBreakOver) + slotW * 0.57}
                        y={PAD.top + 12}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fill="#C2481D"
                        fontFamily="ui-sans-serif, system-ui, sans-serif"
                      >
                        {match?.sessionNote ?? 'BREAK'}
                      </text>
                    </g>
                  )}

                  {data.innings1.map((p) => {
                    const cx = xBarCenter(p.over);
                    const y = yForOverRuns(p.runs);
                    const h = PAD.top + INNER_H - y;
                    return (
                      <g key={`test-bar-${p.over}`}>
                        <rect
                          x={cx - singleBarW / 2}
                          y={y}
                          width={singleBarW}
                          height={Math.max(2, h)}
                          rx="2"
                          fill={p.wickets > 0 ? '#E05A2B' : '#D6CBB9'}
                          opacity={hoveredOver === p.over ? 1 : 0.9}
                          className="transition-opacity"
                        />
                        {p.wickets > 0 && (
                          <circle cx={cx} cy={Math.max(PAD.top + 4, y - 5)} r="3.5" fill="#E05A2B" />
                        )}
                        <rect
                          x={cx - slotW / 2}
                          y={PAD.top}
                          width={slotW}
                          height={INNER_H}
                          fill="transparent"
                          onMouseEnter={() => setHoveredOver(p.over)}
                        />
                      </g>
                    );
                  })}

                  {/* Cumulative Run Rate line in Pitch Green */}
                  {data.innings1.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#2E6F40"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={buildPolyline(data.innings1, (p) => yForRunRate(p.runRate), xBarCenter)}
                    />
                  )}
                  {data.innings1.map((p) => (
                    <circle
                      key={`rr-${p.over}`}
                      cx={xBarCenter(p.over)}
                      cy={yForRunRate(p.runRate)}
                      r={hoveredOver === p.over ? 4.2 : 2.6}
                      fill="#2E6F40"
                      stroke="#F7F3EB"
                      strokeWidth="1.2"
                    />
                  ))}
                </>
              ) : limitedMode === 'worm' ? (
                /* LIMITED OVERS (T20 / ODI): Dual-innings Worm line graph */
                <>
                  {/* Hover guide line */}
                  {hoveredOver !== null && (
                    <line
                      x1={xForOver(hoveredOver)}
                      x2={xForOver(hoveredOver)}
                      y1={PAD.top}
                      y2={PAD.top + INNER_H}
                      stroke="#6B635B"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Innings 1 cumulative curve */}
                  {data.innings1.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#1C1E21"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={buildPolyline(data.innings1, (p) => yForCumRuns(p.cumulativeRuns), xForOver)}
                    />
                  )}
                  {data.innings1.map((p) => (
                    <g key={`w1-${p.over}`}>
                      <circle
                        cx={xForOver(p.over)}
                        cy={yForCumRuns(p.cumulativeRuns)}
                        r={p.wickets > 0 ? 4.8 : hoveredOver === p.over ? 4.2 : 2.4}
                        fill={p.wickets > 0 ? '#E05A2B' : '#1C1E21'}
                        stroke="#F7F3EB"
                        strokeWidth={p.wickets > 0 ? 1.8 : 1}
                      />
                    </g>
                  ))}

                  {/* Innings 2 cumulative curve */}
                  {data.innings2.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#E05A2B"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={buildPolyline(data.innings2, (p) => yForCumRuns(p.cumulativeRuns), xForOver)}
                    />
                  )}
                  {data.innings2.map((p) => (
                    <circle
                      key={`w2-${p.over}`}
                      cx={xForOver(p.over)}
                      cy={yForCumRuns(p.cumulativeRuns)}
                      r={p.wickets > 0 ? 5 : hoveredOver === p.over ? 4.2 : 2.6}
                      fill="#E05A2B"
                      stroke={p.wickets > 0 ? '#1C1E21' : '#F7F3EB'}
                      strokeWidth={p.wickets > 0 ? 1.6 : 1}
                    />
                  ))}

                  {/* Invisible hover columns */}
                  {Array.from({ length: data.maxOver }, (_, i) => i + 1).map((ov) => (
                    <rect
                      key={`hit-${ov}`}
                      x={xForOver(ov) - slotW / 2}
                      y={PAD.top}
                      width={slotW}
                      height={INNER_H}
                      fill="transparent"
                      onMouseEnter={() => setHoveredOver(ov)}
                    />
                  ))}
                </>
              ) : (
                /* LIMITED OVERS: Dual-innings Manhattan per-over bars */
                <>
                  {Array.from({ length: data.maxOver }, (_, i) => i + 1).map((ov) => {
                    const p1 = data.innings1.find((p) => p.over === ov);
                    const p2 = data.innings2.find((p) => p.over === ov);
                    const cx = xBarCenter(ov);
                    return (
                      <g key={`man-${ov}`}>
                        {p1 && (
                          <rect
                            x={p2 ? cx - dualBarW - 1 : cx - dualBarW / 2}
                            y={yForOverRuns(p1.runs)}
                            width={dualBarW}
                            height={Math.max(2, PAD.top + INNER_H - yForOverRuns(p1.runs))}
                            rx="2"
                            fill="#1C1E21"
                            opacity={hoveredOver === ov ? 1 : 0.85}
                          />
                        )}
                        {p2 && (
                          <rect
                            x={p1 ? cx + 1 : cx - dualBarW / 2}
                            y={yForOverRuns(p2.runs)}
                            width={dualBarW}
                            height={Math.max(2, PAD.top + INNER_H - yForOverRuns(p2.runs))}
                            rx="2"
                            fill="#E05A2B"
                            opacity={hoveredOver === ov ? 1 : 0.92}
                          />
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
                </>
              )}

              {/* Axis captions */}
              <text
                x={PAD.left + INNER_W / 2}
                y={CHART_H - 0}
                textAnchor="middle"
                fontSize="9.5"
                fill="#6B635B"
                fontWeight="600"
              >
                Overs
              </text>
            </svg>

            {/* Footer / hover readout bar */}
            <div className="mt-2 pt-2 border-t border-sandstone/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-taupe min-h-[22px]">
              {hoveredOver !== null ? (
                <>
                  <span className="font-bold text-charcoal">Over {hoveredOver}</span>
                  <div className="flex flex-wrap items-center gap-3">
                    {hoveredInn1 && (
                      <span className="text-charcoal">
                        {teamAShort}: <strong>{hoveredInn1.runs}r</strong> (cum {hoveredInn1.cumulativeRuns}/{hoveredInn1.cumulativeWickets}, RR {hoveredInn1.runRate.toFixed(2)})
                      </span>
                    )}
                    {hoveredInn2 && (
                      <span className="text-terracotta font-semibold">
                        {teamBShort}: <strong>{hoveredInn2.runs}r</strong> (cum {hoveredInn2.cumulativeRuns}/{hoveredInn2.cumulativeWickets}, RR {hoveredInn2.runRate.toFixed(2)})
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <span>
                    {isTest
                      ? 'Bars: runs/over (orange = wicket over) · Line: cumulative run rate'
                      : 'Hover any over to compare scoring tempo · Orange ring marks wicket over'}
                  </span>
                  <span>
                    {data.innings2.length > 0
                      ? `${data.innings1.length} + ${data.innings2.length} overs tracked`
                      : `${data.innings1.length} overs tracked`}
                  </span>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
