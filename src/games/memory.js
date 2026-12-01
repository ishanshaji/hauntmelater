// Memory_Game pure logic (Requirement 22).
import { makeRng } from './rng.js';
import { TYPES } from '../logic.js';

// The four ghost types, in the stable key order of TYPES.
export const MEMORY_TYPES = Object.keys(TYPES).slice(0, 4);

// 8 cards, two per ghost type, shuffled by the Seeded_RNG (22.1, 22.6).
// Each card keeps `id` = its position in the unshuffled deck, so ids are
// unique and stable for a given seed.
export function dealDeck(seed) {
  const rng = makeRng(seed);
  const deck = [];
  MEMORY_TYPES.forEach((type) => {
    deck.push({ id: deck.length, type });
    deck.push({ id: deck.length, type });
  });
  // Fisher–Yates
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Two different cards of the same ghost type (22.2).
export function isMatch(a, b) {
  return Boolean(a && b) && a.id !== b.id && a.type === b.type;
}

// True when every card id in the deck is in `matched` (array or Set of ids).
export function isSolved(matched, deck) {
  const set = matched instanceof Set ? matched : new Set(matched || []);
  return deck.length > 0 && deck.every((card) => set.has(card.id));
}
