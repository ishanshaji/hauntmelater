import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  GRID_CELLS, spawnSequence, banishScore, banishKeyCell, banishHelpText,
} from '../src/games/banish.js';
import { canTriggerSummonKey } from '../src/logic.js';
import {
  normalizeIncantation,
  typingMatches,
  typingSeconds,
  correctPrefixLength,
  typingErrorMessage,
  typingScore,
} from '../src/games/typing.js';
import { MEMORY_TYPES, dealDeck, isMatch, isSolved } from '../src/games/memory.js';

describe('Memory_Game logic (unit)', () => {
  it('deals 8 cards, two per ghost type, with unique ids', () => {
    const deck = dealDeck(42);
    expect(deck).toHaveLength(8);
    expect(new Set(deck.map((c) => c.id)).size).toBe(8);
    for (const t of MEMORY_TYPES) {
      expect(deck.filter((c) => c.type === t)).toHaveLength(2);
    }
  });

  it('is deterministic per seed', () => {
    expect(dealDeck(7)).toEqual(dealDeck(7));
  });

  it('isMatch and isSolved', () => {
    const deck = dealDeck(1);
    const [a] = deck;
    const twin = deck.find((c) => c.type === a.type && c.id !== a.id);
    const other = deck.find((c) => c.type !== a.type);
    expect(isMatch(a, twin)).toBe(true);
    expect(isMatch(a, a)).toBe(false);
    expect(isMatch(a, other)).toBe(false);
    expect(isSolved([], deck)).toBe(false);
    expect(isSolved(deck.map((c) => c.id), deck)).toBe(true);
  });
});

// Feature: haunt-me-later-refinement, Property 20: Memory deck is a valid permutation
describe('Property 20: Memory deck is a valid permutation', () => {
  // Full 32-bit range: signed (fc.integer default) and unsigned seeds.
  const arbSeed = fc.oneof(fc.integer(), fc.integer({ min: 0, max: 0xffffffff }));

  /** **Validates: Requirements 22.6** */
  it('dealt deck has 8 cards, each ghost type twice, ids a permutation of 0..7, deterministic', () => {
    expect(MEMORY_TYPES).toHaveLength(4);
    expect(new Set(MEMORY_TYPES).size).toBe(4);
    fc.assert(
      fc.property(arbSeed, (seed) => {
        const deck = dealDeck(seed);
        expect(deck).toHaveLength(8);
        for (const t of MEMORY_TYPES) {
          expect(deck.filter((c) => c.type === t)).toHaveLength(2);
        }
        expect(deck.every((c) => MEMORY_TYPES.includes(c.type))).toBe(true);
        expect(deck.map((c) => c.id).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(dealDeck(seed)).toEqual(deck);
      }),
      { numRuns: 300 },
    );
  });
});

describe('Banish_Game logic', () => {
  // Feature: haunt-me-later-refinement, Property 18: Banish scoring and spawn determinism
  // **Validates: Requirements 20.9**
  it('Property 18: score is never negative and one more hit adds 100', () => {
    const arbCount = fc.integer({ min: 0, max: 10000 });
    fc.assert(
      fc.property(arbCount, arbCount, (hits, misses) => {
        expect(banishScore(hits, misses)).toBeGreaterThanOrEqual(0);
        // The +100 rule only holds when the score is not clamped at 0, i.e.
        // when hits*100 >= misses*25. Below that, max(0, ...) can absorb the hit.
        fc.pre(hits * 100 >= misses * 25);
        expect(banishScore(hits + 1, misses)).toBe(banishScore(hits, misses) + 100);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: haunt-me-later-refinement, Property 18: Banish scoring and spawn determinism
  // **Validates: Requirements 20.9**
  it('Property 18: same seed gives the same spawn sequence of cells 0..8', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 0, max: 200 }), (seed, count) => {
        const a = spawnSequence(seed, count);
        const b = spawnSequence(seed, count);
        expect(a).toEqual(b);
        expect(a).toHaveLength(count);
        for (const cell of a) {
          expect(Number.isInteger(cell)).toBe(true);
          expect(cell).toBeGreaterThanOrEqual(0);
          expect(cell).toBeLessThan(GRID_CELLS);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('banishScore examples', () => {
    expect(banishScore(0, 0)).toBe(0);
    expect(banishScore(0, 5)).toBe(0);
    expect(banishScore(3, 2)).toBe(250);
  });

  it('banishKeyCell maps digits 1..9 only when shortcutsOn is true', () => {
    for (let d = 1; d <= 9; d++) {
      expect(banishKeyCell({ key: String(d) }, { shortcutsOn: true })).toBe(d - 1);
      expect(banishKeyCell({ key: String(d) }, { shortcutsOn: false })).toBe(-1);
    }
    expect(banishKeyCell({ key: '0' }, { shortcutsOn: true })).toBe(-1);
    expect(banishKeyCell({ key: 'a' }, { shortcutsOn: true })).toBe(-1);
    expect(banishKeyCell({ key: '3', ctrlKey: true }, { shortcutsOn: true })).toBe(-1);
    expect(banishKeyCell({ key: '3', metaKey: true }, { shortcutsOn: true })).toBe(-1);
    expect(banishKeyCell({ key: '3', altKey: true }, { shortcutsOn: true })).toBe(-1);
    expect(banishKeyCell({ key: '3' }, { shortcutsOn: true, finished: true })).toBe(-1);
  });

  it('banishHelpText omits the 1 to 9 instruction when shortcutsOn is false', () => {
    expect(banishHelpText(5, true)).toBe('Tap each ghost or press its number, 1 to 9. Banish 5 to win.');
    expect(banishHelpText(5, false)).toBe('Tap each ghost. Banish 5 to win.');
    expect(banishHelpText(7, false)).not.toContain('1 to 9');
  });
});

describe('Single-key summon shortcut guard (canTriggerSummonKey)', () => {
  const bareN = { key: 'n', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false };
  const ready = { shortcutsOn: true, onboarded: true, busy: false, hasModal: false, inEditable: false };

  it('allows bare n when shortcutsOn is true and no blockers are active', () => {
    expect(canTriggerSummonKey(bareN, ready)).toBe(true);
  });

  it('blocks bare n when shortcutsOn is false', () => {
    expect(canTriggerSummonKey(bareN, { ...ready, shortcutsOn: false })).toBe(false);
  });

  it('blocks when modifiers, repeat, composing, modal, busy, or editable focus are active', () => {
    expect(canTriggerSummonKey({ ...bareN, ctrlKey: true }, ready)).toBe(false);
    expect(canTriggerSummonKey({ ...bareN, metaKey: true }, ready)).toBe(false);
    expect(canTriggerSummonKey({ ...bareN, altKey: true }, ready)).toBe(false);
    expect(canTriggerSummonKey({ ...bareN, shiftKey: true }, ready)).toBe(false);
    expect(canTriggerSummonKey({ ...bareN, repeat: true }, ready)).toBe(false);
    expect(canTriggerSummonKey({ ...bareN, isComposing: true }, ready)).toBe(false);
    expect(canTriggerSummonKey(bareN, { ...ready, onboarded: false })).toBe(false);
    expect(canTriggerSummonKey(bareN, { ...ready, busy: true })).toBe(false);
    expect(canTriggerSummonKey(bareN, { ...ready, hasModal: true })).toBe(false);
    expect(canTriggerSummonKey(bareN, { ...ready, inEditable: true })).toBe(false);
  });
});

// Strings mixing full unicode with lots of whitespace (spaces, tabs, newlines,
// non-breaking and other unicode spaces) and case-changing letters like 'İ'.
const arbWhitespaceHeavy = fc
  .array(
    fc.oneof(
      fc.constantFrom(' ', '  ', '\t', '\n', '\r\n', '\u00a0', '\u2003', '\u3000', '\ufeff'),
      fc.constantFrom('İ', 'ß', 'Σ', 'ς', 'ǅ', 'ﬀ', 'A', 'z', '👻'),
      fc.fullUnicode(),
    ),
    { maxLength: 40 },
  )
  .map((parts) => parts.join(''));
const arbIncantation = fc.oneof(fc.fullUnicodeString({ maxLength: 60 }), arbWhitespaceHeavy);

// Feature: haunt-me-later-refinement, Property 19: Incantation normalization idempotence and self-match
describe('Property 19: Incantation normalization idempotence and self-match', () => {
  /** **Validates: Requirements 21.7** */
  it('normalizing twice equals normalizing once', () => {
    fc.assert(
      fc.property(arbIncantation, (text) => {
        const once = normalizeIncantation(text);
        expect(normalizeIncantation(once)).toBe(once);
      }),
      { numRuns: 300 },
    );
  });

  /** **Validates: Requirements 21.7** */
  it('every title matches itself', () => {
    fc.assert(
      fc.property(arbIncantation, (title) => {
        expect(typingMatches(title, title)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

describe('Typing_Exorcism logic', () => {
  it('normalizeIncantation lower-cases, trims and collapses whitespace', () => {
    expect(normalizeIncantation('  Pay\t\tThe   RENT \n')).toBe('pay the rent');
    expect(normalizeIncantation(undefined)).toBe('');
    expect(typingMatches('pay the rent', '  Pay  The Rent ')).toBe(true);
    expect(typingMatches('pay the ren', 'Pay the rent')).toBe(false);
  });

  it('typingSeconds is 10 + 0.5 × normalized length', () => {
    expect(typingSeconds('')).toBe(10);
    expect(typingSeconds('Pay rent')).toBe(14);
    expect(typingSeconds('  Pay    rent  ')).toBe(14);
  });

  it('correctPrefixLength tracks the matched part of the displayed title', () => {
    const title = 'Pay  the Rent';
    expect(correctPrefixLength(title, title)).toBe(title.length);
    expect(correctPrefixLength('pay the rent', title)).toBe(title.length);
    expect(correctPrefixLength('', title)).toBe(0);
    expect(correctPrefixLength('pay', title)).toBe(3);
    expect(correctPrefixLength('pax the rent', title)).toBe(2);
    expect(correctPrefixLength('pay ', title)).toBe(5);
  });

  it('typingErrorMessage describes typos and returns empty string for valid prefixes', () => {
    const title = 'Begone, restless spirit';
    expect(typingErrorMessage('', title)).toBe('');
    expect(typingErrorMessage('   ', title)).toBe('');
    expect(typingErrorMessage(undefined, title)).toBe('');
    expect(typingErrorMessage('beg', title)).toBe('');
    expect(typingErrorMessage('BEGONE, ', title)).toBe('');
    expect(typingErrorMessage('  begone,   restless  ', title)).toBe('');
    expect(typingErrorMessage('BegZZ', title)).toBe('Typo at character 4. Expected "o" next.');
    expect(typingErrorMessage('Begone,x', title)).toBe('Typo at character 8. Expected space next.');
    expect(typingErrorMessage('Begone, restless spirit!', title)).toBe(
      'Typo: remove extra characters at the end.',
    );
    expect(typingErrorMessage('Payx', 'Pay  the Rent')).toBe(
      'Typo at character 4. Expected space next.',
    );
    expect(typingErrorMessage('pay x', 'Pay  the Rent')).toBe(
      'Typo at character 6. Expected "t" next.',
    );
  });

  it('typingScore is characters per minute over the normalized title', () => {
    expect(typingScore('Pay rent', 4000)).toBe(120); // 8 chars in 4 s
    expect(typingScore('  Pay    rent ', 4000)).toBe(120);
    expect(typingScore('Pay rent', 200)).toBe(480); // clamped to 1 s
    expect(typingScore('', 4000)).toBe(0);
    expect(typingScore('Pay rent', NaN)).toBe(0);
  });
});
