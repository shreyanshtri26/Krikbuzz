import { describe, expect, it } from 'vitest';
import { getMetricsSnapshot } from '../../src/infra/metrics.js';
import {
  buildAskCacheKey,
  buildModerationCacheKey,
  normalizeAskQuestion,
} from '../../src/infra/llm/index.js';
import { getLineupsForMatch } from '../../src/workers/simulator.js';

describe('100k scale helpers & metrics', () => {
  it('returns structured runtime metrics snapshot', () => {
    const snap = getMetricsSnapshot();
    expect(typeof snap.wsActiveClients).toBe('number');
    expect(typeof snap.wsReplayCoalesced).toBe('number');
    expect(typeof snap.askCacheHits).toBe('number');
    expect(typeof snap.moderationCacheHits).toBe('number');
    expect(snap.eventLoopLagMs).toHaveProperty('p99');
    expect(snap.memoryMb).toHaveProperty('rss');
    expect(typeof snap.uptimeSec).toBe('number');
  });

  it('normalizes Ask questions consistently for seq-keyed cache', () => {
    expect(normalizeAskQuestion('  Who is the   TOP scorer?? ')).toBe('who is the top scorer');
    expect(buildAskCacheKey('demo', 42, 'Who is top scorer?')).toBe(
      buildAskCacheKey('demo', 42, '  who is top scorer  '),
    );
    expect(buildAskCacheKey('demo', 42, 'top scorer')).not.toBe(
      buildAskCacheKey('demo', 43, 'top scorer'),
    );
  });

  it('hashes normalized moderation text deterministically', () => {
    expect(buildModerationCacheKey('What a   SIX!!')).toBe(
      buildModerationCacheKey('what a six!!'),
    );
    expect(buildModerationCacheKey('What a SIX!')).not.toBe(
      buildModerationCacheKey('Great bowling!'),
    );
  });

  it('provides distinct team-specific lineups for non-India matches', () => {
    const wiSl = getLineupsForMatch('wi-sl-t20');
    expect(wiSl.teamA).toContain('N. Pooran');
    expect(wiSl.teamB).toContain('W. Hasaranga');
    expect(wiSl.teamB).not.toContain('T. Head');

    const engSa = getLineupsForMatch('eng-sa-odi');
    expect(engSa.teamA).toContain('J. Root');
    expect(engSa.teamB).toContain('K. Rabada');

    const fallback = getLineupsForMatch('demo');
    expect(fallback.teamA).toContain('R. Sharma');
    expect(fallback.teamB).toContain('T. Head');
  });
});
