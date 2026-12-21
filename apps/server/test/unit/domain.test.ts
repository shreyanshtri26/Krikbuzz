import { describe, it, expect } from 'vitest';
import { applyBall, initialScoreState, rebuildScore } from '../../src/domain/scoreboard.js';
import { bucketOf, pointsForPrediction } from '../../src/domain/predictions.js';
import { isLegalDelivery, overOf } from '../../src/domain/overs.js';
import {
  validateNumbers,
  isQuestionInScope,
  templateCommentary,
} from '../../src/domain/ask-validator.js';

describe('domain/scoreboard', () => {
  it('advances overs only on legal deliveries (wides/no-balls excluded)', () => {
    let state = initialScoreState(1);
    state = applyBall(state, { innings: 1, runsBat: 4, extras: 0, isLegal: true, isWicket: false });
    state = applyBall(state, { innings: 1, runsBat: 0, extras: 1, isLegal: false, isWicket: false }); // wide
    state = applyBall(state, { innings: 1, runsBat: 2, extras: 1, isLegal: false, isWicket: false }); // no-ball + 2
    expect(state.runs).toBe(8);
    expect(state.legalBalls).toBe(1);
    expect(state.overs).toBe('0.1');
    expect(state.runRate).toBe(48);
  });

  it('computes overs and run rate accurately across full over', () => {
    const balls = [
      { innings: 1, runsBat: 1, extras: 0, isLegal: true, isWicket: false },
      { innings: 1, runsBat: 0, extras: 0, isLegal: true, isWicket: true },
      { innings: 1, runsBat: 4, extras: 0, isLegal: true, isWicket: false },
      { innings: 1, runsBat: 0, extras: 0, isLegal: true, isWicket: false },
      { innings: 1, runsBat: 6, extras: 0, isLegal: true, isWicket: false },
      { innings: 1, runsBat: 1, extras: 0, isLegal: true, isWicket: false },
    ];
    const state = rebuildScore(balls, 1);
    expect(state).toEqual({
      innings: 1,
      runs: 12,
      wickets: 1,
      legalBalls: 6,
      overs: '1.0',
      runRate: 12,
    });
  });

  it('resets state cleanly when switching to innings 2', () => {
    const innings1 = applyBall(initialScoreState(1), {
      innings: 1,
      runsBat: 6,
      extras: 0,
      isLegal: true,
      isWicket: false,
    });
    const innings2 = applyBall(innings1, {
      innings: 2,
      runsBat: 2,
      extras: 0,
      isLegal: true,
      isWicket: false,
    });
    expect(innings2.innings).toBe(2);
    expect(innings2.runs).toBe(2);
    expect(innings2.legalBalls).toBe(1);
    expect(innings2.overs).toBe('0.1');
  });
});

describe('domain/predictions', () => {
  it('maps runs into buckets correctly', () => {
    expect(bucketOf(0)).toBe('0-5');
    expect(bucketOf(5)).toBe('0-5');
    expect(bucketOf(6)).toBe('6-10');
    expect(bucketOf(10)).toBe('6-10');
    expect(bucketOf(11)).toBe('11+');
    expect(bucketOf(24)).toBe('11+');
  });

  it('awards 10 exact, 3 adjacent, 0 otherwise', () => {
    expect(pointsForPrediction('0-5', '0-5')).toBe(10);
    expect(pointsForPrediction('6-10', '6-10')).toBe(10);
    expect(pointsForPrediction('11+', '11+')).toBe(10);

    expect(pointsForPrediction('0-5', '6-10')).toBe(3);
    expect(pointsForPrediction('6-10', '0-5')).toBe(3);
    expect(pointsForPrediction('6-10', '11+')).toBe(3);
    expect(pointsForPrediction('11+', '6-10')).toBe(3);

    expect(pointsForPrediction('0-5', '11+')).toBe(0);
    expect(pointsForPrediction('11+', '0-5')).toBe(0);
  });
});

describe('domain/overs', () => {
  it('identifies legal deliveries and over boundaries', () => {
    expect(isLegalDelivery(null)).toBe(true);
    expect(isLegalDelivery('b')).toBe(true);
    expect(isLegalDelivery('lb')).toBe(true);
    expect(isLegalDelivery('wd')).toBe(false);
    expect(isLegalDelivery('nb')).toBe(false);

    expect(overOf(0)).toBe(1);
    expect(overOf(5)).toBe(1);
    expect(overOf(6)).toBe(2);
    expect(overOf(12)).toBe(3);
  });
});

describe('domain/ask-validator', () => {
  it('accepts grounded answers whose numbers exist in tool outputs', () => {
    const toolOut = { batter: 'R. Sharma', runs: 42, balls: 24, strikeRate: 175 };
    const res = validateNumbers('R. Sharma has scored 42 runs off 24 balls (SR 175).', toolOut);
    expect(res.valid).toBe(true);
    expect(res.offending).toEqual([]);
  });

  it('rejects hallucinated numbers absent from tool outputs', () => {
    const toolOut = { batter: 'R. Sharma', runs: 42, balls: 24 };
    const res = validateNumbers('R. Sharma scored 99 runs in 24 balls.', toolOut);
    expect(res.valid).toBe(false);
    expect(res.offending).toEqual(['99']);
  });

  it('filters obviously off-topic questions', () => {
    expect(isQuestionInScope('Who is the top scorer?')).toBe(true);
    expect(isQuestionInScope('What is the weather in Tokyo?')).toBe(false);
    expect(isQuestionInScope('Write me a Python script')).toBe(false);
  });

  it('generates crisp fallback commentary templates', () => {
    expect(
      templateCommentary({
        runsBat: 4,
        extras: 0,
        extraType: null,
        isWicket: false,
        batter: 'V. Kohli',
        bowler: 'M. Starc',
        shotZone: 'cover',
      }),
    ).toContain('FOUR!');
    expect(
      templateCommentary({
        runsBat: 0,
        extras: 0,
        extraType: null,
        isWicket: true,
        batter: 'S. Gill',
        bowler: 'P. Cummins',
        dismissal: 'c Inglis b Cummins',
      }),
    ).toContain('WICKET!');
  });
});
