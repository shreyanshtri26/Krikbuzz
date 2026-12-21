import { useEffect, useRef, useState, useCallback } from 'react';
import type {
  BallEvent,
  ChatMessage,
  InningsSummaryData,
  LeaderboardEntry,
  ScoreSnapshot,
} from '../types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface MatchSocketCallbacks {
  onScore?: (score: ScoreSnapshot) => void;
  onChat?: (msg: ChatMessage) => void;
  onLeaderboard?: (entries: LeaderboardEntry[], overInfo?: { over: number; actualRuns: number; actualBucket: string }) => void;
  onOverStatus?: (info: { innings: number; over: number; status: 'open' | 'locked' | 'completed' }) => void;
  onSummary?: (summary: InningsSummaryData) => void;
  onReset?: () => void;
}

function getWsUrl(matchId: string, since: number): string {
  const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
  if (envUrl) {
    const base = envUrl.split('?')[0];
    return `${base}?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

/**
 * Reconnect-safe WebSocket hook (ARCHITECTURE.md §3.2):
 *   - Persists `lastSeq` in memory + localStorage per match
 *   - Jittered exponential backoff (0.5s to 10s)
 *   - Deduplicates any ball where seq <= lastSeq
 *   - Detects gaps (seq > lastSeq + 1) and fills via GET /api/matches/:id/balls?since=
 */
export function useMatchSocket(matchId: string, callbacks: MatchSocketCallbacks) {
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [lastSeq, setLastSeq] = useState<number>(0);

  const lastSeqRef = useRef<number>(0);
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;

  const mergeBalls = useCallback((incoming: BallEvent[]) => {
    if (incoming.length === 0) return;
    setBalls((prev) => {
      const bySeq = new Map<number, BallEvent>();
      for (const b of prev) bySeq.set(b.seq, b);
      for (const b of incoming) {
        const existing = bySeq.get(b.seq);
        bySeq.set(b.seq, existing ? { ...existing, ...b, commentary: b.commentary ?? existing.commentary } : b);
      }
      const sorted = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
      // Detect any demo-loop reset where (innings, over) drops backwards and drop all prior-match balls
      let startIdx = 0;
      for (let i = 1; i < sorted.length; i += 1) {
        const prevBall = sorted[i - 1];
        const currBall = sorted[i];
        if (
          currBall.innings < prevBall.innings ||
          (currBall.innings === prevBall.innings && currBall.over < prevBall.over)
        ) {
          startIdx = i;
        }
      }
      const currentMatchBalls = startIdx > 0 ? sorted.slice(startIdx) : sorted;
      // Keep up to 800 deliveries so both innings stay intact for Worm, Manhattan & Compare graphs
      return currentMatchBalls.slice(-800);
    });
  }, []);

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    // Reset view for new matchId and restore cached seq if available
    setBalls([]);
    const storageKey = `krikbuzz_last_seq_${matchId}`;
    let restored = 0;
    try {
      restored = Number(localStorage.getItem(storageKey) ?? 0) || 0;
    } catch {
      restored = 0;
    }
    // Always fetch full recent ball history on fresh mount (since=0) so UI scorecard & feed are full
    lastSeqRef.current = 0;
    setLastSeq(0);

    const fillGap = async (fromSeq: number) => {
      try {
        const apiBase = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
        const res = await fetch(`${apiBase}/api/matches/${encodeURIComponent(matchId)}/balls?since=${fromSeq}`);
        if (!res.ok) return;
        const data = (await res.json()) as { balls: BallEvent[] };
        if (data.balls?.length > 0) {
          const max = data.balls[data.balls.length - 1].seq;
          if (max > lastSeqRef.current) {
            lastSeqRef.current = max;
            setLastSeq(max);
          }
          mergeBalls(data.balls);
        }
      } catch {
        // ignore transient gap fill failure
      }
    };

    const connect = () => {
      if (closed) return;
      setConnection(attempt === 0 ? 'connecting' : 'reconnecting');

      const since = lastSeqRef.current;
      ws = new WebSocket(getWsUrl(matchId, since));

      ws.onopen = () => {
        attempt = 0;
        setConnection('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          const type = msg.type;

          if (type === 'ball') {
            const ball = msg as unknown as BallEvent;
            if (ball.seq <= lastSeqRef.current) return; // dedup

            if (lastSeqRef.current > 0 && ball.seq > lastSeqRef.current + 1) {
              void fillGap(lastSeqRef.current);
            }

            lastSeqRef.current = ball.seq;
            setLastSeq(ball.seq);
            try {
              localStorage.setItem(storageKey, String(ball.seq));
            } catch {
              // ignore storage error
            }
            mergeBalls([ball]);
            if (ball.score) cbRef.current.onScore?.(ball.score);
          } else if (type === 'commentary') {
            const seq = Number(msg.seq);
            const line = String(msg.line ?? '');
            setBalls((prev) =>
              prev.map((b) => (b.seq === seq ? { ...b, commentary: line } : b)),
            );
          } else if (type === 'chat') {
            cbRef.current.onChat?.(msg as unknown as ChatMessage);
          } else if (type === 'leaderboard') {
            const top = (msg.top as LeaderboardEntry[]) ?? [];
            cbRef.current.onLeaderboard?.(top, {
              over: Number(msg.over ?? 0),
              actualRuns: Number(msg.actualRuns ?? 0),
              actualBucket: String(msg.actualBucket ?? ''),
            });
          } else if (type === 'over') {
            cbRef.current.onOverStatus?.({
              innings: Number(msg.innings ?? 1),
              over: Number(msg.over ?? 1),
              status: (msg.status as 'open' | 'locked' | 'completed') ?? 'open',
            });
          } else if (type === 'summary') {
            cbRef.current.onSummary?.({
              innings: Number(msg.innings ?? 1),
              highlights: (msg.highlights as string[]) ?? [],
            });
          } else if (type === 'reset') {
            setBalls([]);
            cbRef.current.onReset?.();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (closed) return;
        attempt += 1;
        const base = Math.min(10_000, 500 * Math.pow(2, attempt - 1));
        const jitter = Math.floor(Math.random() * 400);
        setConnection('reconnecting');
        retryTimer = setTimeout(connect, base + jitter);
      };

      ws.onerror = () => {
        if (!closed && !navigator.onLine) {
          setConnection('offline');
        }
      };
    };

    const handleOnline = () => {
      if (ws?.readyState !== WebSocket.OPEN) connect();
    };
    const handleOffline = () => setConnection('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Hydrate current balls immediately via REST so graphs & Wagon Wheel never wait on WS handshake
    void fillGap(0);
    connect();
    // Silence unused warning for restored if user wonders why fresh load starts at 0
    void restored;

    return () => {
      closed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [matchId, mergeBalls]);

  return { balls, connection, lastSeq };
}
