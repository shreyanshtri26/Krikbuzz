import React, { useState } from 'react';
import { Sparkles, Mic, MicOff, Send, Info, CheckCircle2 } from 'lucide-react';
import { ApiError } from '../hooks/useApi';

interface AskMatchProps {
  isAuthenticated: boolean;
  onRequestAuth: () => void;
  onAsk: (question: string) => Promise<{ answer: string; sources: string[]; refused: boolean }>;
}

const SAMPLE_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'How many wickets have fallen?',
  'Summarize over 2',
  'Top 3 highest economy bowlers?',
  'Who has the best strike rate?',
  'Who hit the most sixes?',
  'What happened in the last 6 balls?',
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export const AskMatch: React.FC<AskMatchProps> = ({
  isAuthenticated,
  onRequestAuth,
  onAsk,
}) => {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [result, setResult] = useState<{ answer: string; sources: string[]; refused: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runAsk = async (q: string) => {
    if (!isAuthenticated) {
      onRequestAuth();
      return;
    }
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setShowSources(false);
    try {
      const resp = await onAsk(trimmed);
      setResult(resp);
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError('Could not query match intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Voice input is not supported in this browser — type your question instead.');
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }

    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    setError(null);

    recognition.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setQuestion(transcript);
        void runAsk(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  return (
    <div
      id="ask-match"
      className="scroll-mt-20 rounded-xl bg-grad-surface border border-sandstone p-4 sm:p-5 shadow-card space-y-3.5 transition-shadow duration-300"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-terracotta" />
          <h2 className="font-display text-base font-bold text-charcoal">Ask the Match</h2>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-parchment border border-sandstone text-terracotta">
          KrikStat AI
        </span>
      </div>

      <p className="text-xs text-taupe">
        Answered strictly from live match data — no guesswork.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {SAMPLE_QUESTIONS.map((sq) => (
          <button
            key={sq}
            type="button"
            onClick={() => {
              setQuestion(sq);
              void runAsk(sq);
            }}
            className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-parchment border border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta transition-colors"
          >
            {sq}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAsk(question);
        }}
        className="flex gap-2"
      >
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about batters, overs, wickets…"
          aria-label="Ask the match a question"
          className="flex-1 min-w-0 rounded-lg bg-parchment border border-sandstone px-3 py-2 text-sm text-charcoal placeholder:text-taupe/70 focus:outline-none focus:ring-2 focus:ring-terracotta"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label="Voice input"
          title="Ask with voice"
          className={`px-3 py-2 rounded-lg border transition-colors ${
            listening
              ? 'bg-terracotta text-white border-terracotta animate-pulse'
              : 'bg-parchment text-charcoal border-sandstone hover:border-terracotta'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <button
          type="submit"
          disabled={loading}
          aria-label="Submit question"
          className="px-3.5 py-2 rounded-lg bg-terracotta hover:bg-burnt-orange disabled:bg-sandstone text-white text-sm font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-burnt-orange"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>

      {loading && (
        <div className="rounded-lg bg-parchment border border-sandstone p-3 text-xs text-taupe animate-pulse">
          Checking live match stats…
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-parchment border border-terracotta/50 p-3 text-xs text-terracotta">
          {error}
        </div>
      )}

      {result && !loading && (
        <div className="rounded-lg bg-parchment border border-sandstone p-3.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-medium text-charcoal leading-relaxed">{result.answer}</p>
            {result.sources.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSources((v) => !v)}
                aria-expanded={showSources}
                aria-label="Show how this answer was verified"
                title="How this was verified"
                className={`flex-shrink-0 p-1 rounded-full border transition-colors ${
                  showSources
                    ? 'bg-terracotta text-white border-terracotta'
                    : 'bg-sand text-taupe border-sandstone hover:text-charcoal hover:border-terracotta/60'
                }`}
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!result.refused && (
            <div className="flex items-center gap-1 text-[10px] font-semibold text-taupe">
              <CheckCircle2 className="w-3 h-3 text-pitch" />
              <span>Verified against live match data</span>
            </div>
          )}

          {showSources && result.sources.length > 0 && (
            <div className="pt-2 border-t border-sandstone/70 space-y-1.5">
              <p className="text-[10px] text-taupe">
                Every number in this reply was checked against these live data tools:
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {result.sources.map((src, i) => (
                  <code
                    key={`${src}-${i}`}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sand border border-sandstone text-taupe"
                  >
                    {src}
                  </code>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
