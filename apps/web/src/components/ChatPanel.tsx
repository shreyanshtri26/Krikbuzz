import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, Send, ShieldAlert, Lock, Sparkles } from 'lucide-react';
import type { ChatMessage } from '../types';
import { ApiError } from '../hooks/useApi';

interface ChatPanelProps {
  messages: ChatMessage[];
  matchLabel?: string;
  isAuthenticated: boolean;
  onRequestAuth: () => void;
  onSendMessage: (text: string) => Promise<void>;
}

const QUICK_REACTIONS = ['What a shot!', 'Huge wicket!', 'Calling 11+!'];

const AVATAR_TONES = [
  'bg-terracotta text-white',
  'bg-charcoal text-parchment',
  'bg-burnt-orange text-white',
  'bg-sand border border-terracotta/50 text-terracotta',
  'bg-sand border border-sandstone text-charcoal',
];

function getInitials(name: string): string {
  const parts = (name || 'Fan').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getAvatarTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  matchLabel,
  isAuthenticated,
  onRequestAuth,
  onSendMessage,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const sendText = async (raw: string) => {
    if (!isAuthenticated) {
      onRequestAuth();
      return;
    }
    const trimmed = raw.trim();
    if (!trimmed) return;
    setSending(true);
    setError(null);
    try {
      await onSendMessage(trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Message failed to send.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendText(text);
  };

  return (
    <section
      id="fan-zone"
      data-testid="fan-zone"
      className="scroll-mt-20 rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card flex flex-col"
      aria-label="Fan Zone lounge"
    >
      {/* Distinctive stadium lounge header with subtle Terracotta accent bar */}
      <div className="h-1 w-full bg-gradient-to-r from-terracotta via-burnt-orange to-charcoal/80" />
      <div className="px-4 sm:px-5 py-3 border-b border-sandstone bg-gradient-to-r from-sand to-parchment/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-terracotta text-white flex items-center justify-center flex-shrink-0 shadow-sm">
            <MessageSquare className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-base font-bold text-charcoal leading-tight truncate">
                Fan Zone
              </h2>
              <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-pitch/10 text-pitch border border-pitch/25">
                <span className="w-1.5 h-1.5 rounded-full bg-pitch animate-live-pulse" />
                Live
              </span>
            </div>
            <div className="text-[10px] text-taupe font-medium truncate">
              {matchLabel ? `${matchLabel} · Stadium Lounge` : 'AI-moderated supporter lounge'}
            </div>
          </div>
        </div>
        <span className="flex-shrink-0 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-parchment border border-sandstone text-charcoal tabular-nums">
          {messages.length} msgs
        </span>
      </div>

      {/* Scrollable Fan Zone message feed with unique avatar bubbles */}
      <div className="h-64 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-parchment">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <Sparkles className="w-5 h-5 text-terracotta/70 mb-1.5" />
            <div className="text-xs font-semibold text-charcoal">Quiet in the stands!</div>
            <p className="text-[11px] text-taupe mt-0.5">
              Drop the first cheer once you sign in.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="flex items-start gap-2.5 group"
            >
              <div
                aria-hidden="true"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-extrabold flex-shrink-0 mt-0.5 shadow-sm ${getAvatarTone(m.user)}`}
              >
                {getInitials(m.user)}
              </div>
              <div className="flex-1 min-w-0 rounded-2xl rounded-tl-sm bg-sand-alt border border-sandstone/80 px-3 py-2 text-sm shadow-[0_1px_2px_rgba(28,30,33,0.04)] group-hover:border-terracotta/40 transition-colors">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[11px] text-charcoal truncate">{m.user}</span>
                  <span className="text-[9px] text-taupe font-mono flex-shrink-0">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-charcoal/90 text-[13px] mt-0.5 leading-snug break-words">{m.text}</p>
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div className="px-4 py-2 bg-sand border-t border-terracotta/40 flex items-center gap-2 text-xs text-terracotta">
          <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Composer area: BLURRED & LOCKED with crisp Sign-in pill overlay until authenticated */}
      <div className="relative border-t border-sandstone bg-sand">
        <div
          className={
            !isAuthenticated
              ? 'blur-[2.5px] opacity-60 pointer-events-none select-none transition-all'
              : 'transition-all'
          }
          aria-hidden={!isAuthenticated}
        >
          {/* Quick reaction chips */}
          <div className="px-3 pt-2 pb-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {QUICK_REACTIONS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sending || !isAuthenticated}
                onClick={() => void sendText(chip)}
                className="flex-shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full bg-parchment hover:bg-terracotta/10 hover:text-terracotta hover:border-terracotta/50 border border-sandstone text-charcoal transition-colors disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="p-3 pt-2 flex gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={280}
              disabled={!isAuthenticated}
              placeholder="Drop a take in Fan Zone…"
              aria-label="Fan Zone message"
              className="flex-1 min-w-0 rounded-xl bg-parchment border border-sandstone px-3 py-2 text-sm text-charcoal placeholder:text-taupe/70 focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
            <button
              type="submit"
              disabled={sending || !isAuthenticated}
              aria-label="Send Fan Zone message"
              data-testid="fan-zone-send"
              className="px-3.5 py-2 rounded-xl bg-terracotta hover:bg-burnt-orange disabled:bg-sandstone text-white transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-burnt-orange"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Locked overlay CTA for guests */}
        {!isAuthenticated && (
          <div
            data-testid="fan-zone-locked-overlay"
            className="absolute inset-0 flex items-center justify-center bg-sand/35 backdrop-blur-[1px] px-4"
          >
            <button
              type="button"
              onClick={onRequestAuth}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-charcoal hover:bg-terracotta text-parchment text-xs font-bold shadow-elevated transition-colors focus:outline-none focus:ring-2 focus:ring-terracotta"
            >
              <Lock className="w-3.5 h-3.5" />
              Sign in to unlock Fan Zone & Send
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
