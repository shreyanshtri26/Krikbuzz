import { describe, expect, it } from 'vitest';
import { getMetricsSnapshot } from '../../src/infra/metrics.js';
import {
  buildAskCacheKey,
  buildModerationCacheKey,
  normalizeAskQuestion,
} from '../../src/infra/llm/index.js';
import { getLineupsForMatch, MATCH_LINEUPS } from '../../src/workers/simulator.js';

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

  it('provides duplicate-free authentic squads across all 7 Dec-Jan international matches', () => {
    const matchIds = Object.keys(MATCH_LINEUPS);
    expect(matchIds).toHaveLength(7);

    for (const id of matchIds) {
      const lineup = getLineupsForMatch(id);
      const combined = [...lineup.teamA, ...lineup.teamB];
      expect(new Set(combined).size, `Duplicate player inside match ${id}`).toBe(combined.length);
    }

    expect(getLineupsForMatch('ind-sa-t20').teamA).toContain('S. Mandhana');
    expect(getLineupsForMatch('ind-sa-t20').teamB).toContain('L. Wolvaardt');
    expect(getLineupsForMatch('nz-aus-test').teamB).toContain('S. Smith');
    expect(getLineupsForMatch('eng-sa-test').teamA).toContain('J. Root');
    expect(getLineupsForMatch('sl-nz-odi').teamA).toContain('W. Hasaranga');
    expect(getLineupsForMatch('ban-afg-odi').teamB).toContain('R. Khan');
    expect(getLineupsForMatch('ire-zim-odi').teamA).toContain('P. Stirling');
  });
});
