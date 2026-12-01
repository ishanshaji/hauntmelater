import { describe, it, expect } from 'vitest';
import {
  ARCADE_GAMES, DEFAULT_BEST_SCORES, normalizeBestScores, isNewBest, recordBest, bestLabel,
} from '../src/arcade.js';

describe('normalizeBestScores', () => {
  it('returns defaults for missing or malformed values', () => {
    expect(normalizeBestScores(undefined)).toEqual(DEFAULT_BEST_SCORES);
    expect(normalizeBestScores(null)).toEqual(DEFAULT_BEST_SCORES);
    expect(normalizeBestScores([1, 2])).toEqual(DEFAULT_BEST_SCORES);
    expect(normalizeBestScores('700')).toEqual(DEFAULT_BEST_SCORES);
  });

  it('merges partial scores with defaults', () => {
    expect(normalizeBestScores({ banish: 500 })).toEqual({ banish: 500, typing: 0, memory: null });
  });

  it('replaces non-numbers and out-of-range values', () => {
    expect(normalizeBestScores({ banish: '9000', typing: -5, memory: 0 }))
      .toEqual({ banish: 0, typing: 0, memory: null });
    expect(normalizeBestScores({ banish: NaN, typing: Infinity, memory: 'six' }))
      .toEqual({ banish: 0, typing: 0, memory: null });
  });

  it('keeps valid values exactly and does not mutate the input', () => {
    const raw = { banish: 700, typing: 212, memory: 6 };
    const out = normalizeBestScores(raw);
    expect(out).toEqual(raw);
    expect(out).not.toBe(raw);
  });
});

describe('isNewBest / recordBest', () => {
  it('higher scores win for banish and typing', () => {
    const best = { banish: 500, typing: 200, memory: null };
    expect(isNewBest('banish', 600, best)).toBe(true);
    expect(isNewBest('banish', 500, best)).toBe(false);
    expect(isNewBest('typing', 199, best)).toBe(false);
  });

  it('a first banish score of 0 is not a new best', () => {
    expect(isNewBest('banish', 0, DEFAULT_BEST_SCORES)).toBe(false);
  });

  it('fewer turns win for memory, and any first result counts', () => {
    expect(isNewBest('memory', 9, DEFAULT_BEST_SCORES)).toBe(true);
    expect(isNewBest('memory', 5, { memory: 6 })).toBe(true);
    expect(isNewBest('memory', 6, { memory: 6 })).toBe(false);
    expect(isNewBest('memory', 0, DEFAULT_BEST_SCORES)).toBe(false);
  });

  it('unknown games never record', () => {
    expect(recordBest(DEFAULT_BEST_SCORES, 'chess', 100)).toEqual({ bestScores: DEFAULT_BEST_SCORES, isNew: false });
  });

  it('returns a new object with only the improved game changed', () => {
    const before = { banish: 500, typing: 200, memory: 8 };
    const { bestScores, isNew } = recordBest(before, 'memory', 6);
    expect(isNew).toBe(true);
    expect(bestScores).toEqual({ banish: 500, typing: 200, memory: 6 });
    expect(before.memory).toBe(8);
  });
});

describe('bestLabel', () => {
  it('describes each stored best', () => {
    expect(bestLabel('banish', DEFAULT_BEST_SCORES)).toBe('No best yet');
    expect(bestLabel('banish', { banish: 700 })).toBe('Best 700 points');
    expect(bestLabel('typing', { typing: 180 })).toBe('Best 180 characters a minute');
    expect(bestLabel('memory', DEFAULT_BEST_SCORES)).toBe('No best yet');
    expect(bestLabel('memory', { memory: 6 })).toBe('Fewest 6 turns');
  });

  it('lists every implemented Mini_Game', () => {
    expect(ARCADE_GAMES.map((g) => g.id)).toEqual(['banish', 'typing', 'memory']);
  });
});
