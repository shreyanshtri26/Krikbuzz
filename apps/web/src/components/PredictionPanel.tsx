import React, { useState } from 'react';
import { Lock, CheckCircle2, Target } from 'lucide-react';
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

  const existingForOver = userPredictions.find(
    (p) => p.innings === innings && p.over === overNumber,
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
        text: `Locked in ${selected} runs for Over ${overNumber}. 10 pts exact, 3 pts adjacent!`,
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
    <section id="predictions" className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone p-4 sm:p-5 shadow-card space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-terracotta text-[11px] font-bold uppercase tracking-wider">
            <Target className="w-3.5 h-3.5" />
            Over Prediction
          </div>
          <h2 className="font-display text-base font-bold text-charcoal mt-0.5">
            Predict Over {overNumber} <span className="text-taupe font-normal text-xs">(Inn {innings})</span>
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

      <p className="text-xs text-taupe">
        One pick per over. Locks when the first legal ball is bowled.{' '}
        <strong className="text-charcoal">10 pts</strong> exact ·{' '}
        <strong className="text-charcoal">3 pts</strong> adjacent.
      </p>

      {existingForOver ? (
        <div className="rounded-lg bg-parchment border border-terracotta/40 p-3 flex items-center gap-2.5 text-sm">
          <CheckCircle2 className="w-4 h-4 text-terracotta flex-shrink-0" />
          <span>
            Your pick for Over {overNumber}:{' '}
            <strong className="font-mono text-terracotta">{existingForOver.bucket}</strong>
            {existingForOver.points !== null && (
              <span className="ml-2 text-xs font-semibold text-charcoal">
                (+{existingForOver.points} pts)
              </span>
            )}
          </span>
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
                      ? 'bg-terracotta text-white border-terracotta shadow-sm'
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
            className="w-full py-2.5 rounded-lg bg-terracotta hover:bg-burnt-orange disabled:bg-sandstone disabled:text-taupe text-white text-sm font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-burnt-orange"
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
