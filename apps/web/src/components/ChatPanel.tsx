import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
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
      className="scroll-mt-20 rounded-xl bg-sand border border-sandstone overflow-hidden shadow-card flex flex-col"
      aria-label="Fan Zone chat"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-sandstone flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-terracotta flex-shrink-0" />
          <h2 className="font-display text-base font-bold text-charcoal truncate">Fan Zone</h2>
          {matchLabel && (
            <span className="hidden sm:inline-flex text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-parchment border border-sandstone text-taupe truncate">
              {matchLabel}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1.5 flex-shrink-0 text-[10px] font-semibold uppercase tracking-wider text-taupe">
          <span className="font-mono px-1.5 py-0.5 rounded bg-parchment border border-sandstone text-charcoal tabular-nums">
            {messages.length}
          </span>
          <span className="hidden sm:inline">AI mod</span>
        </span>
      </div>

      <div className="h-64 overflow-y-auto px-4 py-3 space-y-2.5 bg-parchment">
        {messages.length === 0 ? (
          <div className="text-xs text-taupe text-center py-8">
            No messages yet. Be the first fan in the zone!
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-lg bg-sand-alt border border-sandstone/70 px-3 py-2 text-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-xs text-charcoal">{m.user}</span>
                <span className="text-[10px] text-taupe font-mono">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="text-charcoal/90 mt-0.5 break-words">{m.text}</p>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Quick fan reaction chips */}
      <div className="px-3 py-2 bg-sand/70 border-t border-sandstone/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {QUICK_REACTIONS.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={sending}
            onClick={() => void sendText(chip)}
            className="flex-shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-parchment hover:bg-terracotta/10 hover:text-terracotta hover:border-terracotta/50 border border-sandstone text-charcoal transition-colors disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>

      {error && (
        <div className="px-4 py-2 bg-sand border-t border-terracotta/40 flex items-center gap-2 text-xs text-terracotta">
          <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="p-3 bg-sand border-t border-sandstone flex gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
          placeholder={isAuthenticated ? 'Drop a take in Fan Zone…' : 'Sign in to join Fan Zone…'}
          aria-label="Fan Zone message"
          className="flex-1 min-w-0 rounded-lg bg-parchment border border-sandstone px-3 py-2 text-sm text-charcoal placeholder:text-taupe/70 focus:outline-none focus:ring-2 focus:ring-terracotta"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send Fan Zone message"
          className="px-3.5 py-2 rounded-lg bg-terracotta hover:bg-burnt-orange disabled:bg-sandstone text-white transition-colors focus:outline-none focus:ring-2 focus:ring-burnt-orange"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
};
