import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { LogOut, Play, User as UserIcon, Bell, BellRing, Box, TrendingUp, Sparkles } from 'lucide-react';
import type {
  ChatMessage,
  InningsSummaryData,
  LeaderboardEntry,
  MatchFormat,
  MatchSummary,
  OverResult,
  PredictionBucket,
  ScorecardPayload,
  ScoreSnapshot,
  UserPrediction,
} from './types';
import { useAuth } from './hooks/useAuth';
import { useApi } from './hooks/useApi';
import { useMatchSocket } from './hooks/useMatchSocket';
import { LiveTicker } from './components/LiveTicker';
import { HeroSection } from './components/HeroSection';
import { ScoreboardCard } from './components/ScoreboardCard';
import { ScorecardGrid } from './components/ScorecardGrid';
import { BallFeed } from './components/BallFeed';
import { PredictionPanel } from './components/PredictionPanel';
import { Leaderboard } from './components/Leaderboard';
import { ChatPanel } from './components/ChatPanel';
import { AskMatch } from './components/AskMatch';
import { InningsSummary } from './components/InningsSummary';
import { AuthModal } from './components/AuthModal';
import { WagonWheel } from './components/WagonWheel';
import { FixturesGrid } from './components/FixturesGrid';
import { KrikbuzzLogo } from './components/KrikbuzzLogo';
import { MatchCharts } from './components/MatchCharts';
import { BroadcastBanner } from './components/BroadcastBanner';
import { SectionNavTabs } from './components/SectionNavTabs';
import { MilestoneToast } from './components/MilestoneToast';

export default function App() {
  const { token, user, saveSession, logout, isAuthenticated } = useAuth();
  const { request } = useApi(token);

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [formatFilter, setFormatFilter] = useState<MatchFormat>('ALL');
  const [activeMatchId, setActiveMatchId] = useState<string>('demo');

  const [liveScore, setLiveScore] = useState<ScoreSnapshot | null>(null);
  const [scorecard, setScorecard] = useState<ScorecardPayload | null>(null);
  const [scorecardLoading, setScorecardLoading] = useState(true);
  const [scorecardError, setScorecardError] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [userPredictions, setUserPredictions] = useState<UserPrediction[]>([]);
  const [recentResults, setRecentResults] = useState<OverResult[]>([]);
  const [overWindow, setOverWindow] = useState<{
    innings: number;
    over: number;
    status: 'open' | 'locked' | 'completed';
  }>({ innings: 1, over: 4, status: 'open' });

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryData[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [simNotice, setSimNotice] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [activeSection, setActiveSection] = useState('overview');

  const activeMatchIdRef = useRef(activeMatchId);
  activeMatchIdRef.current = activeMatchId;
  const scorecardDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const filteredMatches = useMemo(() => {
    if (formatFilter === 'ALL') return matches;
    return matches.filter((m) => m.format === formatFilter);
  }, [matches, formatFilter]);

  const activeMatch = useMemo(
    () => matches.find((m) => m.id === activeMatchId) ?? matches[0] ?? null,
    [matches, activeMatchId],
  );

  const loadScorecard = useCallback(async (id: string) => {
    try {
      const data = await request<ScorecardPayload>(`/api/matches/${encodeURIComponent(id)}/scorecard`);
      if (activeMatchIdRef.current !== id) return; // drop stale response from previous match
      setScorecard(data);
      setScorecardError(null);
      setSummaries(data.summaries ?? []);
      if (data.predictionWindow) setOverWindow(data.predictionWindow);
      if (data.scoreboard?.current) setLiveScore(data.scoreboard.current);
    } catch (err) {
      if (activeMatchIdRef.current !== id) return;
      setScorecardError(err instanceof Error ? err.message : 'Unable to fetch scorecard');
    } finally {
      if (activeMatchIdRef.current === id) setScorecardLoading(false);
    }
  }, [request]);

  const loadMatches = useCallback(async () => {
    try {
      const list = await request<MatchSummary[]>('/api/matches');
      setMatches(list);
      if (list.length > 0 && !list.some((m) => m.id === activeMatchId)) {
        setActiveMatchId(list[0].id);
      }
    } catch {
      // keep existing UI state if offline
    }
  }, [request, activeMatchId]);

  const loadAuxData = useCallback(async (id: string) => {
    try {
      const [lb, chat] = await Promise.all([
        request<{ entries: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
        request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat`),
      ]);
      if (activeMatchIdRef.current !== id) return;
      setLeaderboard(lb.entries ?? []);
      setChatMessages(chat.messages ?? []);
    } catch {
      // ignore transient error
    }
  }, [request]);

  const loadMyPredictions = useCallback(async (id: string) => {
    if (!token) {
      setUserPredictions([]);
      return;
    }
    try {
      const data = await request<{ predictions: UserPrediction[]; results: OverResult[] }>(
        `/api/matches/${encodeURIComponent(id)}/predictions/me`,
      );
      if (activeMatchIdRef.current !== id) return;
      setUserPredictions(data.predictions ?? []);
      setRecentResults(data.results ?? []);
    } catch {
      // ignore
    }
  }, [request, token]);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  useEffect(() => {
    setScorecard(null);
    setLiveScore(null);
    setScorecardLoading(true);
    void loadScorecard(activeMatchId);
    void loadAuxData(activeMatchId);
    void loadMyPredictions(activeMatchId);
  }, [activeMatchId, loadScorecard, loadAuxData, loadMyPredictions]);

  const { balls, connection } = useMatchSocket(activeMatchId, {
    onScore: (score) => {
      const targetId = activeMatchIdRef.current;
      setLiveScore(score);
      setMatches((prev) =>
        prev.map((m) => {
          if (m.id !== targetId) return m;
          const prevList = m.inningsScores ?? [];
          const hasOldInn2 = prevList.some((s) => s.innings === 2);
          const nextInningsScores =
            score.innings === 1 && hasOldInn2 && score.legalBalls <= 6
              ? [score]
              : [...prevList.filter((s) => s.innings !== score.innings), score].sort(
                  (a, b) => a.innings - b.innings,
                );
          return { ...m, score, inningsScores: nextInningsScores };
        }),
      );
      // Debounce scorecard refresh so WS replay bursts trigger 1 fetch instead of N
      if (scorecardDebounceRef.current) clearTimeout(scorecardDebounceRef.current);
      scorecardDebounceRef.current = setTimeout(() => {
        if (activeMatchIdRef.current === targetId) {
          void loadScorecard(targetId);
        }
      }, 300);
    },
    onChat: (msg) => {
      setChatMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
    },
    onLeaderboard: (entries) => {
      setLeaderboard(entries);
      void loadMyPredictions(activeMatchId);
    },
    onOverStatus: (info) => {
      if (info.status === 'locked' || info.status === 'completed') {
        // Advance immediately to the next open upcoming over so fans can always predict
        setOverWindow({ innings: info.innings, over: info.over + 1, status: 'open' });
      } else {
        setOverWindow({ innings: info.innings, over: info.over, status: 'open' });
      }
    },
    onSummary: (sum) => {
      setSummaries((prev) => [...prev.filter((s) => s.innings !== sum.innings), sum]);
    },
    onReset: () => {
      setSummaries([]);
      void loadScorecard(activeMatchId);
      void loadMatches();
    },
  });

  const handlePredict = async (innings: number, over: number, bucket: PredictionBucket) => {
    await request(`/api/matches/${encodeURIComponent(activeMatchId)}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings, over, bucket }),
    });
    await loadMyPredictions(activeMatchId);
  };

  const handleSendChat = async (text: string) => {
    await request(`/api/matches/${encodeURIComponent(activeMatchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  };

  const handleAsk = async (question: string) => {
    return request<{ answer: string; sources: string[]; refused: boolean }>(
      `/api/matches/${encodeURIComponent(activeMatchId)}/ask`,
      { method: 'POST', body: JSON.stringify({ question }) },
    );
  };

  const handleSimulateBurst = async () => {
    setSimNotice(null);
    try {
      await request(`/api/matches/${encodeURIComponent(activeMatchId)}/simulate`, {
        method: 'POST',
      });
      setSimNotice('Simulating 6 live balls…');
      setTimeout(() => setSimNotice(null), 3500);
    } catch (err) {
      setSimNotice(err instanceof Error ? err.message : 'Admin access required.');
    }
  };

  const handleEnablePush = async () => {
    if (!isAuthenticated) {
      setAuthModalOpen(true);
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setSimNotice('Push notifications are not supported in this browser.');
      setTimeout(() => setSimNotice(null), 3500);
      return;
    }
    setPushBusy(true);
    try {
      const { publicKey } = await request<{ publicKey: string | null }>('/api/push/public-key');
      if (!publicKey) {
        setSimNotice('Push alerts are not configured on this server.');
        setTimeout(() => setSimNotice(null), 3500);
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setSimNotice('Notification permission was declined.');
        setTimeout(() => setSimNotice(null), 3500);
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/');
      const raw = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='));
      const applicationServerKey = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const json = sub.toJSON();
      await request('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          matchId: activeMatchId,
        }),
      });
      setPushSubscribed(true);
      setSimNotice('Wicket push alerts enabled!');
      setTimeout(() => setSimNotice(null), 3500);
    } catch (err) {
      setSimNotice(err instanceof Error ? err.message : 'Could not enable push alerts.');
      setTimeout(() => setSimNotice(null), 3500);
    } finally {
      setPushBusy(false);
    }
  };

  const jumpToSection = useCallback((id: string) => {
    setActiveSection(id);
    if (id === 'overview') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (id === 'ask-match') {
        el.classList.add('ring-2', 'ring-terracotta');
        setTimeout(() => {
          el.classList.remove('ring-2', 'ring-terracotta');
          document.getElementById('ask-match-input')?.focus({ preventScroll: true });
        }, 600);
      }
    }
  }, []);

  // Keyboard shortcuts: Left/Right cycles matches, W jumps to Wagon Wheel, A jumps to KrikStat AI
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || authModalOpen) return;
      const list = filteredMatches.length > 0 ? filteredMatches : matches;
      if (e.key === 'ArrowRight' && list.length > 1) {
        const idx = list.findIndex((m) => m.id === activeMatchId);
        setActiveMatchId(list[(idx + 1) % list.length].id);
      } else if (e.key === 'ArrowLeft' && list.length > 1) {
        const idx = list.findIndex((m) => m.id === activeMatchId);
        setActiveMatchId(list[(idx - 1 + list.length) % list.length].id);
      } else if (e.key.toLowerCase() === 'w') {
        jumpToSection('wagon-wheel');
      } else if (e.key.toLowerCase() === 'a') {
        jumpToSection('ask-match');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredMatches, matches, activeMatchId, authModalOpen, jumpToSection]);

  return (
    <div className="min-h-screen bg-parchment bg-grad-canvas text-charcoal flex flex-col">
      {/* Header Navigation Bar */}
      <header className="sticky top-0 z-40 bg-grad-navbar backdrop-blur border-b border-sandstone shadow-[0_1px_10px_rgba(28,30,33,0.04)]">
        <div className="h-[2.5px] w-full bg-grad-terracotta" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 group">
            <KrikbuzzLogo className="w-8 h-9 drop-shadow-sm" />
            <span className="font-display font-bold text-lg tracking-tight text-charcoal">
              Krikbuzz <span className="text-terracotta">Live</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {isAuthenticated && (
              <button
                type="button"
                disabled={pushBusy || pushSubscribed}
                onClick={() => void handleEnablePush()}
                aria-label={pushSubscribed ? 'Wicket alerts enabled' : 'Enable wicket alerts'}
                title={pushSubscribed ? 'Wicket alerts enabled' : 'Enable wicket push alerts'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                  pushSubscribed
                    ? 'bg-pitch/10 border-pitch/30 text-pitch'
                    : 'bg-parchment border-sandstone text-charcoal hover:border-terracotta hover:text-terracotta'
                }`}
              >
                {pushSubscribed ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{pushSubscribed ? 'Alerts On' : 'Alerts'}</span>
              </button>
            )}

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => void handleSimulateBurst()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-parchment border border-terracotta/50 text-terracotta hover:bg-terracotta hover:text-white text-xs font-bold transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                Simulate Over
              </button>
            )}

            {isAuthenticated && user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-charcoal bg-parchment border border-sandstone px-2.5 py-1.5 rounded-lg">
                  <UserIcon className="w-3.5 h-3.5 text-terracotta" />
                  {user.name}
                  <span className="text-[10px] uppercase text-taupe">({user.role})</span>
                </span>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Sign out"
                  className="p-2 rounded-lg text-taupe hover:text-charcoal hover:bg-parchment border border-transparent hover:border-sandstone transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-grad-terracotta bg-grad-terracotta-hover text-white text-xs font-bold shadow-sm transition-all"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Top Live Match Ticker */}
      <LiveTicker
        allMatches={matches}
        matches={filteredMatches.length > 0 ? filteredMatches : matches}
        activeMatchId={activeMatchId}
        formatFilter={formatFilter}
        onFormatChange={setFormatFilter}
        onSelectMatch={(id) => setActiveMatchId(id)}
      />

      {simNotice && (
        <div className="bg-sand border-b border-terracotta/40 text-center py-1.5 text-xs font-semibold text-terracotta">
          {simNotice}
        </div>
      )}

      {/* Hero Section layered cleanly over custom Beige & Orange stadium illustration */}
      <HeroSection
        match={activeMatch}
        liveScore={liveScore}
        connection={connection}
        onJumpToScorecard={() => jumpToSection('scorecard')}
        onOpenAsk={() => jumpToSection('ask-match')}
      />

      {/* Sticky Section Underline Navigation */}
      <SectionNavTabs activeSection={activeSection} onSelect={jumpToSection} />

      {/* Main Match Centre Dashboard Grid */}
      <main id="overview" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {activeMatch && (
          <BroadcastBanner
            match={activeMatch}
            score={liveScore ?? activeMatch.score}
            batting={scorecard?.batting ?? []}
            bowling={scorecard?.bowling ?? []}
            recentBalls={balls}
            pushSubscribed={pushSubscribed}
            onEnablePush={() => void handleEnablePush()}
          />
        )}

        {/* Compact 3-card quick-jump strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="Quick feature jumps">
          <button
            type="button"
            onClick={() => jumpToSection('wagon-wheel')}
            className="text-left rounded-xl bg-grad-surface border border-sandstone hover:border-terracotta px-4 py-3 flex items-center gap-3 shadow-card transition-all group"
          >
            <span className="w-9 h-9 rounded-lg bg-parchment border border-sandstone flex items-center justify-center text-terracotta group-hover:bg-grad-terracotta group-hover:text-white group-hover:border-terracotta transition-all flex-shrink-0">
              <Box className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-charcoal">3D Delivery Replay</div>
              <div className="text-[11px] text-taupe truncate">Orbit pitch arcs & camera views (W)</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('graphs')}
            className="text-left rounded-xl bg-grad-surface border border-sandstone hover:border-terracotta px-4 py-3 flex items-center gap-3 shadow-card transition-all group"
          >
            <span className="w-9 h-9 rounded-lg bg-parchment border border-sandstone flex items-center justify-center text-terracotta group-hover:bg-grad-terracotta group-hover:text-white group-hover:border-terracotta transition-all flex-shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-charcoal">Match Momentum Graphs</div>
              <div className="text-[11px] text-taupe truncate">Live line & bar graphs (Runs vs Overs)</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => jumpToSection('ask-match')}
            className="text-left rounded-xl bg-grad-surface border border-sandstone hover:border-terracotta px-4 py-3 flex items-center gap-3 shadow-card transition-all group"
          >
            <span className="w-9 h-9 rounded-lg bg-parchment border border-sandstone flex items-center justify-center text-terracotta group-hover:bg-grad-terracotta group-hover:text-white group-hover:border-terracotta transition-all flex-shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-charcoal">KrikStat AI</div>
              <div className="text-[11px] text-taupe truncate">Grounded SQL Q&A & voice input (A)</div>
            </div>
          </button>
        </div>

        {activeMatch && (
          <ScoreboardCard
            teamA={activeMatch.teams.a}
            teamB={activeMatch.teams.b}
            teamAShort={activeMatch.teams.aShort}
            teamBShort={activeMatch.teams.bShort}
            score={liveScore ?? activeMatch.score}
            innings1Score={activeMatch.inningsScores?.find((s) => s.innings === 1)}
            recentBalls={balls}
          />
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Detailed Scorecard, Ball Feed, Wagon Wheel */}
          <div className="lg:col-span-8 space-y-6">
            <ScorecardGrid
              batting={scorecard?.batting ?? []}
              bowling={scorecard?.bowling ?? []}
              wickets={scorecard?.wickets ?? []}
              balls={balls}
              loading={scorecardLoading}
              error={scorecardError}
            />

            <InningsSummary summaries={summaries} />

            <MatchCharts match={activeMatch} balls={balls} />

            <WagonWheel
              balls={balls}
              matchLabel={activeMatch ? `${activeMatch.teams.aShort} vs ${activeMatch.teams.bShort}` : undefined}
              scoreLine={liveScore ? `${liveScore.runs}/${liveScore.wickets} (${liveScore.overs})` : undefined}
            />

            <BallFeed balls={balls} />
          </div>

          {/* Right column: Predictions, Ask the Match, Leaderboard, Chat */}
          <div className="lg:col-span-4 space-y-6">
            <PredictionPanel
              key={`pred-${activeMatchId}`}
              matchId={activeMatchId}
              innings={overWindow.innings}
              overNumber={overWindow.over}
              overStatus={overWindow.status}
              userPredictions={userPredictions}
              recentResults={recentResults}
              isAuthenticated={isAuthenticated}
              onRequestAuth={() => setAuthModalOpen(true)}
              onSubmitPrediction={handlePredict}
            />

            <AskMatch
              key={`ask-${activeMatchId}`}
              isAuthenticated={isAuthenticated}
              onRequestAuth={() => setAuthModalOpen(true)}
              onAsk={handleAsk}
            />

            <Leaderboard entries={leaderboard} loading={scorecardLoading} />

            <ChatPanel
              messages={chatMessages}
              matchLabel={activeMatch ? `${activeMatch.teams.aShort} vs ${activeMatch.teams.bShort}` : undefined}
              isAuthenticated={isAuthenticated}
              onRequestAuth={() => setAuthModalOpen(true)}
              onSendMessage={handleSendChat}
            />
          </div>
        </div>
        <FixturesGrid
          matches={filteredMatches.length > 0 ? filteredMatches : matches}
          activeMatchId={activeMatchId}
          onSelectMatch={(id) => {
            setActiveMatchId(id);
            document.getElementById('scorecard')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      </main>

      <footer className="bg-grad-footer border-t border-sandstone mt-8">
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-terracotta/50 to-transparent" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-taupe">
          <span>Krikbuzz Live · Event-sourced match engine & grounded AI</span>
          <span className="font-mono">Sunlit Parchment & Terracotta Design System</span>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={saveSession}
      />

      <MilestoneToast latestBall={balls.length > 0 ? balls[balls.length - 1] : null} />
    </div>
  );
}
