import React, { useState, useEffect, useMemo } from 'react';
import { Lock, CheckCircle2, Target, Trophy, Zap, XCircle, Clock } from 'lucide-react';
import type { OverResult, PredictionBucket, UserPrediction } from '../types';
import { ApiError } from '../hooks/useApi';

interface PredictionPanelProps {
  matchId: string;
  innings: number;
  overNumber: number;
  overStatus: 'open' | 'locked' | 'completed';
  userPredictions: UserPrediction[];
  recentResults: OverResult[];
  isAuthenticated: boolean;
  onRequestAuth: () => void;
  onSubmitPrediction: (innings: number, over: number, bucket: PredictionBucket) => Promise<void>;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 runs', hint: 'Steady flow' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

type VerdictKind = 'won' | 'close' | 'lost' | 'pending';

function verdictOf(points: number | null): VerdictKind {
  if (points === null) return 'pending';
  if (points >= 10) return 'won';
  if (points >= 3) return 'close';
  return 'lost';
}

export const PredictionPanel: React.FC<PredictionPanelProps> = ({
  innings,
  overNumber,
  overStatus,
  userPredictions,
  recentResults,
  isAuthenticated,
  onRequestAuth,
  onSubmitPrediction,
}) => {
  const [selected, setSelected] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [dismissedResultKey, setDismissedResultKey] = useState<string | null>(null);

  const existingForOver = userPredictions.find(
    (p) => p.innings === innings && p.over === overNumber,
  );

  // Map actual over results by innings:over for rich pick-vs-actual display
  const resultMap = useMemo(() => {
    const map = new Map<string, OverResult>();
    for (const r of recentResults) {
      map.set(`${r.innings}:${r.over}`, r);
    }
    return map;
  }, [recentResults]);

  // Compute personal score, win/close/miss breakdown, and current hit streak
  const stats = useMemo(() => {
    const scored = userPredictions
      .filter((p) => p.points !== null)
      .sort((a, b) => a.innings - b.innings || a.over - b.over);
    const totalPoints = scored.reduce((sum, p) => sum + (p.points ?? 0), 0);
    const exact = scored.filter((p) => (p.points ?? 0) >= 10).length;
    const close = scored.filter((p) => p.points === 3).length;
    const missed = scored.filter((p) => p.points === 0).length;

    let streak = 0;
    for (let i = scored.length - 1; i >= 0; i -= 1) {
      if ((scored[i].points ?? 0) > 0) streak += 1;
      else break;
    }

    const latestScored = scored.length > 0 ? scored[scored.length - 1] : null;
    return { scored, totalPoints, exact, close, missed, streak, latestScored };
  }, [userPredictions]);

  const latestScoredKey = stats.latestScored
    ? `${stats.latestScored.innings}:${stats.latestScored.over}:${stats.latestScored.points}`
    : null;
  const latestActual = stats.latestScored
    ? resultMap.get(`${stats.latestScored.innings}:${stats.latestScored.over}`)
    : undefined;
  const latestVerdict = stats.latestScored ? verdictOf(stats.latestScored.points) : null;

  // Reset dismissal when a brand-new over finishes scoring
  useEffect(() => {
    if (latestScoredKey && dismissedResultKey && dismissedResultKey !== latestScoredKey) {
      setDismissedResultKey(null);
    }
  }, [latestScoredKey, dismissedResultKey]);

  const recentPicks = useMemo(
    () => [...userPredictions].sort((a, b) => b.innings - a.innings || b.over - a.over).slice(0, 5),
    [userPredictions],
  );

  const handleSubmit = async () => {
    if (!isAuthenticated) {
      onRequestAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onSubmitPrediction(innings, overNumber, selected);
      setFeedback({
        kind: 'ok',
        text: `Locked in ${selected} runs for Over ${overNumber}. We'll tell you if you won as soon as the over finishes!`,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setFeedback({ kind: 'err', text: err.message });
      } else {
        setFeedback({ kind: 'err', text: 'Could not save prediction.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="predictions"
      data-testid="prediction-panel"
      className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone p-4 sm:p-5 shadow-card space-y-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-terracotta text-[11px] font-bold uppercase tracking-wider">
            <Target className="w-3.5 h-3.5" />
            Over Prediction
          </div>
          <h2 className="font-display text-base font-bold text-charcoal mt-0.5">
            Predict Over {overNumber}{' '}
            <span className="text-taupe font-normal text-xs">(Inn {innings})</span>
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
            overStatus === 'open'
              ? 'bg-pitch/10 text-pitch border-pitch/30'
              : 'bg-parchment text-taupe border-sandstone'
          }`}
        >
          {overStatus !== 'open' && <Lock className="w-3 h-3" />}
          {overStatus}
        </span>
      </div>

      {/* Personal Stats Strip (shown when signed in with scored picks) */}
      {isAuthenticated && userPredictions.length > 0 && (
        <div
          data-testid="prediction-stats"
          className="grid grid-cols-4 gap-1.5 rounded-xl bg-parchment/90 border border-sandstone p-2 text-center"
        >
          <div>
            <div className="font-mono text-sm font-bold text-charcoal tabular-nums">
              {stats.totalPoints}
            </div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-taupe">Pts</div>
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-pitch tabular-nums">
              {stats.exact}
            </div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-taupe">Won</div>
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-terracotta tabular-nums">
              {stats.close}
            </div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-taupe">Close</div>
          </div>
          <div>
            <div className="font-mono text-sm font-bold text-charcoal tabular-nums">
              {stats.streak > 0 ? `${stats.streak}×` : stats.missed}
            </div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-taupe">
              {stats.streak > 0 ? 'Streak' : 'Missed'}
            </div>
          </div>
        </div>
      )}

      {/* Celebratory / Clear Verdict Banner for Latest Scored Over */}
      {isAuthenticated &&
        stats.latestScored &&
        latestScoredKey !== dismissedResultKey &&
        latestVerdict && (
          <div
            role="status"
            data-testid="prediction-verdict-banner"
            className={`rounded-xl p-3 border flex items-start gap-2.5 shadow-sm ${
              latestVerdict === 'won'
                ? 'bg-grad-pitch text-white border-pitch'
                : latestVerdict === 'close'
                  ? 'bg-grad-terracotta text-white border-terracotta'
                  : 'bg-parchment text-charcoal border-sandstone'
            }`}
          >
            {latestVerdict === 'won' ? (
              <Trophy className="w-5 h-5 flex-shrink-0 mt-0.5 text-parchment" />
            ) : latestVerdict === 'close' ? (
              <Zap className="w-5 h-5 flex-shrink-0 mt-0.5 text-parchment" />
            ) : (
              <XCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-taupe" />
            )}

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider">
                  {latestVerdict === 'won'
                    ? `YOU WON! +${stats.latestScored.points} pts`
                    : latestVerdict === 'close'
                      ? `SO CLOSE! +${stats.latestScored.points} pts`
                      : 'MISSED — 0 pts'}
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedResultKey(latestScoredKey)}
                  aria-label="Dismiss result banner"
                  className="text-[10px] font-bold opacity-80 hover:opacity-100"
                >
                  ✕
                </button>
              </div>
              <p
                className={`text-[11px] mt-0.5 leading-snug ${
                  latestVerdict === 'lost' ? 'text-taupe' : 'text-white/90'
                }`}
              >
                Over {stats.latestScored.over}: you picked{' '}
                <strong>{stats.latestScored.bucket}</strong>
                {latestActual
                  ? ` · actual ${latestActual.runs} runs (${latestActual.bucket}).`
                  : '.'}{' '}
                {latestVerdict === 'won'
                  ? 'Exact hit!'
                  : latestVerdict === 'close'
                    ? 'Adjacent bucket — nice read!'
                    : 'Next over is open for your comeback.'}
              </p>
            </div>
          </div>
        )}

      <p className="text-xs text-taupe">
        One pick per over. Locks when the first legal ball is bowled.{' '}
        <strong className="text-charcoal">10 pts</strong> exact ·{' '}
        <strong className="text-charcoal">3 pts</strong> adjacent.
      </p>

      {existingForOver ? (
        <div className="rounded-lg bg-parchment border border-terracotta/40 p-3 flex items-center gap-2.5 text-sm">
          <CheckCircle2 className="w-4 h-4 text-terracotta flex-shrink-0" />
          <div className="min-w-0">
            <span>
              Your pick for Over {overNumber}:{' '}
              <strong className="font-mono text-terracotta">{existingForOver.bucket}</strong>
            </span>
            {existingForOver.points === null ? (
              <div className="text-[11px] text-taupe flex items-center gap-1 mt-0.5">
                <Clock className="w-3 h-3" />
                Waiting for Over {overNumber} to finish…
              </div>
            ) : (
              <div
                className={`text-[11px] font-bold mt-0.5 ${
                  existingForOver.points >= 10
                    ? 'text-pitch'
                    : existingForOver.points >= 3
                      ? 'text-terracotta'
                      : 'text-taupe'
                }`}
              >
                {existingForOver.points >= 10
                  ? `WON — Exact hit (+${existingForOver.points} pts)`
                  : existingForOver.points >= 3
                    ? `CLOSE — Adjacent (+${existingForOver.points} pts)`
                    : 'MISSED — 0 pts'}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => {
              const active = selected === b.value;
              return (
                <button
                  key={b.value}
                  type="button"
                  disabled={overStatus !== 'open' || submitting}
                  onClick={() => setSelected(b.value)}
                  className={`rounded-lg p-2.5 border text-center transition-all focus:outline-none focus:ring-2 focus:ring-terracotta disabled:opacity-50 ${
                    active
                      ? 'bg-grad-terracotta text-white border-terracotta shadow-sm'
                      : 'bg-parchment text-charcoal border-sandstone hover:border-terracotta/60'
                  }`}
                >
                  <div className="font-mono text-xs font-bold">{b.label}</div>
                  <div className={`text-[10px] mt-0.5 ${active ? 'text-white/85' : 'text-taupe'}`}>
                    {b.hint}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={overStatus !== 'open' || submitting}
            onClick={() => void handleSubmit()}
            className="w-full py-2.5 rounded-lg bg-grad-terracotta bg-grad-terracotta-hover disabled:bg-none disabled:bg-sandstone disabled:text-taupe text-white text-sm font-bold shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-burnt-orange"
          >
            {!isAuthenticated
              ? 'Sign in to Predict'
              : submitting
                ? 'Locking in…'
                : overStatus !== 'open'
                  ? `Over ${overNumber} ${overStatus}`
                  : `Submit ${selected} Pick`}
          </button>
        </>
      )}

      {feedback && (
        <div
          role="status"
          className={`text-xs rounded-lg px-3 py-2 border ${
            feedback.kind === 'ok'
              ? 'bg-parchment border-pitch/40 text-pitch'
              : 'bg-parchment border-terracotta/50 text-terracotta'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Personal Prediction History (Won / Close / Missed / Pending) */}
      {isAuthenticated && recentPicks.length > 0 && (
        <div className="pt-3 border-t border-sandstone space-y-2" data-testid="my-predictions-list">
          <div className="text-[10px] font-bold uppercase tracking-wider text-taupe">
            Your Picks &amp; Verdicts
          </div>
          <ul className="space-y-1.5">
            {recentPicks.map((p) => {
              const actual = resultMap.get(`${p.innings}:${p.over}`);
              const v = verdictOf(p.points);
              return (
                <li
                  key={`${p.innings}-${p.over}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-parchment/90 border border-sandstone/80 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 truncate font-mono text-charcoal">
                    <strong>Ov {p.over}</strong>
                    <span className="text-taupe"> · Pick </span>
                    <span className="font-bold">{p.bucket}</span>
                    {actual && (
                      <span className="text-taupe">
                        {' '}→ <strong>{actual.runs}</strong> ({actual.bucket})
                      </span>
                    )}
                  </div>
                  <span
                    className={`flex-shrink-0 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider ${
                      v === 'won'
                        ? 'bg-pitch text-white'
                        : v === 'close'
                          ? 'bg-terracotta text-white'
                          : v === 'lost'
                            ? 'bg-sandstone text-charcoal'
                            : 'bg-sand border border-sandstone text-taupe'
                    }`}
                  >
                    {v === 'won'
                      ? `WON +${p.points}`
                      : v === 'close'
                        ? `CLOSE +${p.points}`
                        : v === 'lost'
                          ? 'MISS 0'
                          : 'PENDING'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {recentResults.length > 0 && (
        <div className="pt-3 border-t border-sandstone">
          <div className="text-[10px] font-bold uppercase tracking-wider text-taupe mb-2">
            Recent Over Results
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recentResults.slice(0, 6).map((r) => (
              <span
                key={`${r.innings}-${r.over}`}
                className="text-[11px] font-mono px-2 py-1 rounded bg-parchment border border-sandstone text-charcoal tabular-nums"
              >
                Ov {r.over}: <strong className="text-terracotta">{r.runs}</strong> ({r.bucket})
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
