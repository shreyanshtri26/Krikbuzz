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

  it('provides strictly unique players across all 7 matches (14 distinct teams)', () => {
    const matchIds = Object.keys(MATCH_LINEUPS);
    expect(matchIds).toHaveLength(7);

    const seenPlayers = new Map<string, string>();
    for (const id of matchIds) {
      const lineup = getLineupsForMatch(id);
      const uniqueInMatch = new Set([...lineup.teamA, ...lineup.teamB]);
      for (const player of uniqueInMatch) {
        expect(
          seenPlayers.has(player),
          `Player ${player} duplicated between ${seenPlayers.get(player)} and ${id}`,
        ).toBe(false);
        seenPlayers.set(player, id);
      }
    }

    expect(getLineupsForMatch('nz-pak-test').teamB).toContain('B. Azam');
    expect(getLineupsForMatch('nz-pak-test').teamB).not.toContain('S. Gill');
    expect(getLineupsForMatch('ban-afg-odi').teamB).toContain('R. Khan');
    expect(getLineupsForMatch('ire-zim-odi').teamA).toContain('P. Stirling');
    expect(getLineupsForMatch('sco-ned-odi').teamB).toContain('S. Edwards');
  });
});
