// Haunted_Arcade best scores (Requirement 23.1). Pure: no DOM, no storage, no clock.
// Banish and Typing keep the highest score; Memory keeps the fewest turns (null = none yet).

export const ARCADE_GAMES = [
  { id: 'banish', name: 'Banish', blurb: 'Tap the ghosts before they slip away.', better: 'higher', unit: 'points' },
  { id: 'typing', name: 'Typing exorcism', blurb: 'Speak the incantation before time runs out.', better: 'higher', unit: 'characters a minute' },
  { id: 'memory', name: 'Memory match', blurb: 'Find each ghost’s twin.', better: 'lower', unit: 'turns' },
];

export const DEFAULT_BEST_SCORES = Object.freeze({ banish: 0, typing: 0, memory: null });

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const score = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const turns = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * Well-formed bestScores from any stored or imported value: defaults merged in, banish and
 * typing as finite numbers ≥ 0, memory as a finite number > 0 or null. Valid values are kept
 * exactly; extra keys are kept untouched.
 */
export function normalizeBestScores(raw) {
  const s = isObject(raw) ? raw : {};
  return { ...s, banish: score(s.banish), typing: score(s.typing), memory: turns(s.memory) };
}

/** True when `value` beats the stored best for `game` (higher score, or fewer turns for memory). */
export function isNewBest(game, value, bestScores) {
  const best = normalizeBestScores(bestScores);
  if (game === 'memory') {
    const t = turns(value);
    return t !== null && (best.memory === null || t < best.memory);
  }
  if (game !== 'banish' && game !== 'typing') return false;
  return typeof value === 'number' && Number.isFinite(value) && value > best[game];
}

/**
 * Records a practice result. Returns { bestScores, isNew }: a new object with the improved best
 * when `value` beats the old one, otherwise the normalized old scores and isNew false.
 */
export function recordBest(bestScores, game, value) {
  const best = normalizeBestScores(bestScores);
  if (!isNewBest(game, value, best)) return { bestScores: best, isNew: false };
  return { bestScores: { ...best, [game]: value }, isNew: true };
}

/** Text for the stored best of `game`, e.g. "Best 700 points", "Fewest 6 turns", "No best yet". */
export function bestLabel(game, bestScores) {
  const best = normalizeBestScores(bestScores);
  const meta = ARCADE_GAMES.find((g) => g.id === game);
  if (!meta) return '';
  if (game === 'memory') return best.memory === null ? 'No best yet' : `Fewest ${best.memory} ${best.memory === 1 ? 'turn' : 'turns'}`;
  return best[game] > 0 ? `Best ${best[game]} ${meta.unit}` : 'No best yet';
}
