import crypto from 'node:crypto';
import { config } from '../../config.js';
import {
  REFUSAL_MESSAGE,
  isQuestionInScope,
  validateNumbers,
} from '../../domain/ask-validator.js';
import { matchTools, selectToolsForQuestion, type MatchToolName } from './tools.js';
import { scaleMetrics } from '../metrics.js';

const ASK_CACHE_TTL_MS = 30_000;
const ASK_CACHE_MAX_SIZE = 500;
const askAnswerCache = new Map<string, { value: AskResult; expiresAt: number }>();

export function normalizeAskQuestion(question: string): string {
  return question.trim().toLowerCase().replace(/[?.!,;:]+$/g, '').replace(/\s+/g, ' ');
}

export function buildAskCacheKey(matchId: string, currentSeq: number, question: string): string {
  return `${matchId}:${currentSeq}:${normalizeAskQuestion(question)}`;
}

export function clearAskAnswerCache(): void {
  askAnswerCache.clear();
}

function pruneAskCache(now: number): void {
  if (askAnswerCache.size < ASK_CACHE_MAX_SIZE) return;
  for (const [k, v] of askAnswerCache) {
    if (v.expiresAt <= now) askAnswerCache.delete(k);
  }
  if (askAnswerCache.size >= ASK_CACHE_MAX_SIZE) {
    const oldestKey = askAnswerCache.keys().next().value;
    if (oldestKey !== undefined) askAnswerCache.delete(oldestKey);
  }
}

const LOCAL_BLOCKLIST = [
  /\b(kill yourself|slur|fuck|shit|bastard|idiot|stupid moron|die bitch|hate speech|racial slur|spam scam)\b/i,
  /https?:\/\/\S*scam\S*/i,
  /(free crypto|click here for money|guaranteed betting fix)/i,
];

// Simple circuit breaker: opens for 30s after 5 consecutive failures
class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  canRequest(): boolean {
    if (Date.now() < this.openUntil) return false;
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= 5) {
      this.openUntil = Date.now() + 30_000;
      console.warn('[llm] circuit breaker opened for 30s');
    }
  }

  isOpen(): boolean {
    return Date.now() < this.openUntil;
  }
}

export const llmBreaker = new CircuitBreaker();

export function hasBlocklistHit(text: string): boolean {
  return LOCAL_BLOCKLIST.some((re) => re.test(text));
}

async function callSingleProvider(
  provider: 'groq' | 'gemini' | 'openrouter',
  apiKey: string,
  model: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number },
): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    opts.timeoutMs ?? config.llmTimeoutMs,
  );

  try {
    let url = '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    let body: unknown = null;

    if (provider === 'gemini') {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const systemText = messages.find((m) => m.role === 'system')?.content ?? '';
      const userText = messages.find((m) => m.role === 'user')?.content ?? '';
      body = {
        contents: [{ parts: [{ text: `${systemText}\n\n${userText}` }] }],
        generationConfig: {
          temperature: opts.temperature ?? 0,
          maxOutputTokens: opts.maxTokens ?? 120,
        },
      };
    } else {
      url =
        provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.groq.com/openai/v1/chat/completions';
      headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model,
        messages,
        temperature: opts.temperature ?? 0,
        max_tokens: opts.maxTokens ?? 120,
      };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      llmBreaker.recordFailure();
      return null;
    }

    const json = (await res.json()) as Record<string, unknown>;
    llmBreaker.recordSuccess();

    if (provider === 'gemini') {
      const candidates = json.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
      return candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
    }

    const choices = json.choices as Array<{ message?: { content?: string } }> | undefined;
    return choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    llmBreaker.recordFailure();
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function callProviderChat(
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<string | null> {
  if (config.llmProvider === 'bedrock') {
    console.warn('[llm] bedrock provider is not implemented; falling back to grounded deterministic output');
    return null;
  }

  if (!llmBreaker.canRequest()) {
    return null;
  }

  // Build ordered candidate chain: primary configured provider, then Groq/Gemini fallback
  const candidates: Array<{ provider: 'groq' | 'gemini' | 'openrouter'; key: string; model: string }> = [];
  if (config.llmApiKey) {
    candidates.push({ provider: config.llmProvider, key: config.llmApiKey, model: config.llmModel });
  }
  if (config.llmProvider === 'gemini') {
    if (config.geminiApiKey) candidates.push({ provider: 'gemini', key: config.geminiApiKey, model: config.geminiModel });
    if (config.groqApiKey) candidates.push({ provider: 'groq', key: config.groqApiKey, model: config.llmModel });
  } else {
    if (config.groqApiKey) candidates.push({ provider: 'groq', key: config.groqApiKey, model: config.llmModel });
    if (config.geminiApiKey) candidates.push({ provider: 'gemini', key: config.geminiApiKey, model: config.geminiModel });
  }

  for (const c of candidates) {
    const out = await callSingleProvider(c.provider, c.key, c.model, messages, opts);
    if (out) return out;
  }
  return null;
}

export async function generateCommentaryLine(
  ballJson: Record<string, unknown>,
  scoreJson: Record<string, unknown>,
): Promise<string | null> {
  const raw = await callProviderChat(
    [
      {
        role: 'system',
        content:
          'You are a crisp cricket commentator. Write ONE exciting sentence (max 22 words). Use ONLY facts and numbers present in the JSON below. Do not invent names, venues, or stats.',
      },
      {
        role: 'user',
        content: `Ball: ${JSON.stringify(ballJson)}\nScore: ${JSON.stringify(scoreJson)}`,
      },
    ],
    { temperature: 0.2, maxTokens: 200 },
  );

  if (!raw) return null;
  const check = validateNumbers(raw, { ballJson, scoreJson });
  return check.valid ? raw : null;
}

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  flaggedForReview: boolean;
}

const MODERATION_CACHE_TTL_MS = 5 * 60_000;
const MODERATION_CACHE_MAX_SIZE = 2000;
const moderationCache = new Map<string, { value: ModerationResult; expiresAt: number }>();

export function buildModerationCacheKey(text: string): string {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function clearModerationCache(): void {
  moderationCache.clear();
}

function setModerationCache(key: string, value: ModerationResult): void {
  const now = Date.now();
  if (moderationCache.size >= MODERATION_CACHE_MAX_SIZE) {
    for (const [k, v] of moderationCache) {
      if (v.expiresAt <= now) moderationCache.delete(k);
    }
    if (moderationCache.size >= MODERATION_CACHE_MAX_SIZE) {
      const oldestKey = moderationCache.keys().next().value;
      if (oldestKey !== undefined) moderationCache.delete(oldestKey);
    }
  }
  moderationCache.set(key, { value, expiresAt: now + MODERATION_CACHE_TTL_MS });
}

export async function moderateMessage(text: string): Promise<ModerationResult> {
  // Fast local pre-filter (always fails closed on hits)
  if (hasBlocklistHit(text)) {
    return {
      allowed: false,
      reason: 'Message violates community guidelines (blocked language).',
      flaggedForReview: true,
    };
  }

  // 5-min decision cache keyed on SHA-256 of normalized text
  const cacheKey = buildModerationCacheKey(text);
  const cached = moderationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    scaleMetrics.moderationCacheHits += 1;
    return cached.value;
  }

  // LLM moderation with strict timeout
  scaleMetrics.moderationLlmCalls += 1;
  const verdict = await callProviderChat(
    [
      {
        role: 'system',
        content:
          'Classify the cricket fan chat message. Reply strictly JSON: {"allow":true|false,"reason":"..."}. Block harassment, slurs, threats, or spam.',
      },
      { role: 'user', content: text },
    ],
    { temperature: 0, maxTokens: 160, timeoutMs: 2500 },
  );

  if (!verdict) {
    // Fail open + flag for review when LLM is down (ARCHITECTURE.md §4.4)
    return { allowed: true, flaggedForReview: true };
  }

  try {
    const match = verdict.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : verdict) as { allow?: boolean; reason?: string };
    const result: ModerationResult =
      parsed.allow === false
        ? {
            allowed: false,
            reason: parsed.reason ?? 'Flagged by moderation.',
            flaggedForReview: true,
          }
        : { allowed: true, flaggedForReview: false };
    setModerationCache(cacheKey, result);
    return result;
  } catch {
    return { allowed: true, flaggedForReview: true };
  }
}

export interface AskResult {
  answer: string;
  sources: MatchToolName[];
  refused: boolean;
}

function parseRequestedLimit(q: string): number {
  const m = q.match(/\b(?:top|best|worst|highest|lowest|first|last)\s*(\d+)\b|\b(\d+)\s*(?:highest|lowest|best|worst|top|most|recent)/);
  const raw = m ? Number(m[1] ?? m[2]) : 0;
  if (raw >= 2 && raw <= 6) return raw;
  if (/\bthree\b/.test(q)) return 3;
  if (/\btwo\b/.test(q)) return 2;
  return 1;
}

function buildDeterministicToolAnswer(
  toolResults: Record<string, unknown>,
  question: string,
): string {
  const q = question.toLowerCase();
  const limit = parseRequestedLimit(q);

  // 1) Bowling economy / expensive / best figures / most wickets
  if ('get_bowling_stats' in toolResults) {
    const stats = (
      toolResults.get_bowling_stats as {
        stats: Array<{ bowler: string; overs: string; runs: number; wickets: number; economy: number; legalBalls: number }>;
      }
    ).stats;
    if (stats.length > 0 && /econo?m|ecno?m|\becon\b|expensive|conced|most\s*wickets?|best\s*bowl|top\s*bowl|bowler|bowling/.test(q)) {
      if (/highest\s*(?:econo?m|ecno?m|econ)|most\s*expensive|worst\s*(?:econo?m|ecno?m|econ)|expensive/.test(q)) {
        const sorted = [...stats].sort((a, b) => b.economy - a.economy);
        const picks = sorted.slice(0, limit);
        if (picks.length === 1) {
          const b = picks[0];
          return `${b.bowler} has the highest economy at ${b.economy} (${b.runs} runs in ${b.overs} overs, ${b.wickets} wkt).`;
        }
        return `Highest economy: ${picks.map((b) => `${b.bowler} (${b.economy}, ${b.runs}r/${b.overs} ov)`).join(', ')}.`;
      }
      if (/best\s*econom|lowest\s*econom|most\s*econom|tightest/.test(q)) {
        const sorted = [...stats].filter((b) => b.legalBalls > 0).sort((a, b) => a.economy - b.economy);
        const picks = sorted.slice(0, limit);
        if (picks.length === 1) {
          const b = picks[0];
          return `${b.bowler} has the best economy at ${b.economy} (${b.runs} runs in ${b.overs} overs, ${b.wickets} wkt).`;
        }
        return `Best economy: ${picks.map((b) => `${b.bowler} (${b.economy}, ${b.runs}r/${b.overs} ov)`).join(', ')}.`;
      }
      const picks = [...stats].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy).slice(0, limit);
      if (picks.length === 1) {
        const b = picks[0];
        return `${b.bowler} leads the bowling with ${b.wickets} wickets in ${b.overs} overs, conceding ${b.runs} runs (econ ${b.economy}).`;
      }
      return `Top bowlers: ${picks.map((b) => `${b.bowler} (${b.wickets}/${b.runs} in ${b.overs}, econ ${b.economy})`).join(', ')}.`;
    }
  }

  // 2) Batting strike rate / sixes / fours / boundaries / top N scorers
  if ('get_batting_stats' in toolResults) {
    const stats = (
      toolResults.get_batting_stats as {
        stats: Array<{ batter: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number }>;
      }
    ).stats;
    if (stats.length > 0) {
      if (/strike\s*rate|\bsr\b/.test(q)) {
        const qualified = stats.filter((s) => s.balls >= 3);
        const pool = qualified.length > 0 ? qualified : stats;
        const picks = [...pool].sort((a, b) => b.strikeRate - a.strikeRate).slice(0, limit);
        if (picks.length === 1) {
          const b = picks[0];
          return `${b.batter} has the best strike rate at ${b.strikeRate} (${b.runs} runs off ${b.balls} balls).`;
        }
        return `Best strike rates: ${picks.map((b) => `${b.batter} (${b.strikeRate}, ${b.runs} off ${b.balls})`).join(', ')}.`;
      }
      if (/six|6s/.test(q)) {
        const picks = [...stats].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs).slice(0, limit);
        if (picks.length === 1) {
          const b = picks[0];
          return `${b.batter} leads with ${b.sixes} six${b.sixes === 1 ? '' : 'es'} (${b.runs} runs off ${b.balls} balls).`;
        }
        return `Most sixes: ${picks.map((b) => `${b.batter} (${b.sixes})`).join(', ')}.`;
      }
      if (/four|4s/.test(q)) {
        const picks = [...stats].sort((a, b) => b.fours - a.fours || b.runs - a.runs).slice(0, limit);
        if (picks.length === 1) {
          const b = picks[0];
          return `${b.batter} leads with ${b.fours} four${b.fours === 1 ? '' : 's'} (${b.runs} runs off ${b.balls} balls).`;
        }
        return `Most fours: ${picks.map((b) => `${b.batter} (${b.fours})`).join(', ')}.`;
      }
      if (/boundar/.test(q)) {
        const picks = [...stats]
          .sort((a, b) => b.fours + b.sixes - (a.fours + a.sixes) || b.runs - a.runs)
          .slice(0, limit);
        return `Top boundary hitters: ${picks.map((b) => `${b.batter} (${b.fours}x4, ${b.sixes}x6)`).join(', ')}.`;
      }
      if (limit > 1 && /top|scorer|batter|batting|runs/.test(q)) {
        const picks = stats.slice(0, limit);
        return `Top scorers: ${picks.map((b) => `${b.batter} (${b.runs} off ${b.balls}, SR ${b.strikeRate})`).join(', ')}.`;
      }
    }
  }

  // 3) Single top scorer
  if ('get_top_scorer' in toolResults && toolResults.get_top_scorer) {
    const top = toolResults.get_top_scorer as { batter: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number };
    return `${top.batter} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }

  // 4) Wickets fallen
  if ('get_wickets' in toolResults) {
    const w = toolResults.get_wickets as {
      count: number;
      innings1Count?: number;
      innings2Count?: number;
      wickets: Array<{ innings: number; batter: string; bowler: string; over: number; ball: number; dismissal: string }>;
    };
    if (w.count === 0) return 'No wickets have fallen yet (0 wickets).';
    const last = w.wickets[w.wickets.length - 1];
    const split =
      typeof w.innings2Count === 'number' && w.innings2Count > 0
        ? ` (${w.innings1Count ?? 0} in innings 1, ${w.innings2Count} in innings 2)`
        : '';
    return `${w.count} wicket${w.count > 1 ? 's' : ''} fallen${split}. Latest: ${last.batter} (${last.dismissal}) at ${last.over}.${last.ball}.`;
  }

  // 5) Specific over summary
  if ('get_over_summary' in toolResults) {
    const ov = toolResults.get_over_summary as { innings: number; over: number; runs: number; wickets: number };
    return `Over ${ov.over} (innings ${ov.innings}) yielded ${ov.runs} runs and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'}.`;
  }

  // 6) Recent balls summary
  if ('get_recent_balls' in toolResults) {
    const balls = (
      toolResults.get_recent_balls as {
        balls: Array<{ runs: number; extras: number; extraType: string | null; wicket: boolean }>;
      }
    ).balls;
    if (!balls.length) return REFUSAL_MESSAGE;
    const runs = balls.reduce((s, b) => s + b.runs + b.extras, 0);
    const wkts = balls.filter((b) => b.wicket).length;
    const seq = balls.map((b) => (b.wicket ? 'W' : b.extraType === 'wd' ? 'Wd' : b.extraType === 'nb' ? 'Nb' : String(b.runs))).join(' ');
    return `Last ${balls.length} balls: ${seq} (${runs} runs, ${wkts} wicket${wkts === 1 ? '' : 's'}).`;
  }

  // 7) Scoreboard / run rate
  if ('get_scoreboard' in toolResults) {
    const sb = toolResults.get_scoreboard as {
      teams: { a: string; b: string };
      current: { runs: number; wickets: number; overs: string; runRate: number };
    };
    return `${sb.teams.a} vs ${sb.teams.b}: ${sb.current.runs}/${sb.current.wickets} in ${sb.current.overs} overs (RR ${sb.current.runRate}).`;
  }

  return REFUSAL_MESSAGE;
}

export async function answerMatchQuestion(
  matchId: string,
  question: string,
  currentSeq?: number,
): Promise<AskResult> {
  if (!isQuestionInScope(question)) {
    return { answer: REFUSAL_MESSAGE, sources: [], refused: true };
  }

  const cacheKey =
    typeof currentSeq === 'number' ? buildAskCacheKey(matchId, currentSeq, question) : null;
  if (cacheKey) {
    const now = Date.now();
    const cached = askAnswerCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      scaleMetrics.askCacheHits += 1;
      return cached.value;
    }
    scaleMetrics.askCacheMisses += 1;
  }

  const plannedCalls = selectToolsForQuestion(question);
  const toolResults: Record<string, unknown> = {};
  const sources: MatchToolName[] = [];

  for (const call of plannedCalls) {
    sources.push(call.name);
    if (call.name === 'get_over_summary') {
      toolResults[call.name] = await matchTools.get_over_summary(
        matchId,
        Number(call.args.innings ?? 1),
        Number(call.args.over ?? 1),
      );
    } else if (call.name === 'get_recent_balls') {
      toolResults[call.name] = await matchTools.get_recent_balls(
        matchId,
        Number(call.args.n ?? 6),
      );
    } else {
      toolResults[call.name] = await matchTools[call.name](matchId);
    }
  }

  // Try LLM synthesis if configured; otherwise deterministic grounded answer
  const llmAnswer = await callProviderChat(
    [
      {
        role: 'system',
        content: `Answer the user's cricket question strictly from the tool output JSON. Keep it under 40 words. NEVER invent any number. If the data cannot answer it, reply exactly: "${REFUSAL_MESSAGE}"`,
      },
      {
        role: 'user',
        content: `Question: ${question}\nTool output: ${JSON.stringify(toolResults)}`,
      },
    ],
    { temperature: 0, maxTokens: 300 },
  );

  if (llmAnswer && llmAnswer !== REFUSAL_MESSAGE) {
    const check = validateNumbers(llmAnswer, toolResults);
    if (check.valid) {
      const out: AskResult = {
        answer: llmAnswer,
        sources,
        refused: false,
      };
      if (cacheKey) {
        const now = Date.now();
        pruneAskCache(now);
        askAnswerCache.set(cacheKey, { value: out, expiresAt: now + ASK_CACHE_TTL_MS });
      }
      return out;
    }
    console.warn('[ask] LLM output rejected by numeric validator, falling back to grounded SQL template:', check.offending);
  }

  // Always prefer our strictly grounded SQL tool answer when LLM slips or unnecessarily refuses
  const fallback = buildDeterministicToolAnswer(toolResults, question);
  const check = validateNumbers(fallback, toolResults);
  if (!check.valid) {
    return { answer: REFUSAL_MESSAGE, sources, refused: true };
  }
  const out: AskResult = {
    answer: fallback,
    sources,
    refused: fallback === REFUSAL_MESSAGE,
  };
  if (cacheKey && !out.refused) {
    const now = Date.now();
    pruneAskCache(now);
    askAnswerCache.set(cacheKey, { value: out, expiresAt: now + ASK_CACHE_TTL_MS });
  }
  return out;
}

export async function generateInningsHighlights(matchId: string, innings: number): Promise<string[]> {
  const scoreboard = await matchTools.get_scoreboard(matchId);
  const batting = await matchTools.get_batting_stats(matchId, innings);
  const bowling = await matchTools.get_bowling_stats(matchId, innings);
  const wickets = await matchTools.get_wickets(matchId);
  const payload = { scoreboard, batting, bowling, wickets };

  const llmJson = await callProviderChat(
    [
      {
        role: 'system',
        content:
          'Write exactly 3 concise cricket innings highlights as a JSON string array ["...","...","..."]. Use ONLY numbers present in the JSON.',
      },
      { role: 'user', content: JSON.stringify(payload) },
    ],
    { temperature: 0, maxTokens: 180 },
  );

  if (llmJson) {
    try {
      const m = llmJson.match(/\[[\s\S]*\]/);
      const arr = JSON.parse(m ? m[0] : llmJson) as unknown;
      if (Array.isArray(arr) && arr.length === 3 && arr.every((x) => typeof x === 'string')) {
        const joined = arr.join(' ');
        if (validateNumbers(joined, payload).valid) {
          return arr as string[];
        }
      }
    } catch {
      // fall through to deterministic highlights
    }
  }

  const sb =
    scoreboard && 'current' in scoreboard && scoreboard.current
      ? scoreboard.current
      : { runs: 0, wickets: 0, overs: '0.0', runRate: 0 };
  const topBat = batting.stats[0];
  const topBowl = bowling.stats[0];
  return [
    `Innings ${innings} closed at ${sb.runs}/${sb.wickets} in ${sb.overs} overs (RR ${sb.runRate}).`,
    topBat
      ? `${topBat.batter} led the batting with ${topBat.runs} off ${topBat.balls} balls (${topBat.fours}x4, ${topBat.sixes}x6).`
      : `No batting contributions recorded in innings ${innings}.`,
    topBowl
      ? `${topBowl.bowler} topped the bowling figures with ${topBowl.wickets} wickets for ${topBowl.runs} runs (${topBowl.overs} ov).`
      : `No bowling figures recorded in innings ${innings}.`,
  ];
}
