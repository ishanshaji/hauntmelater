// Banish_Game pure logic (Requirement 20).
import { makeRng } from './rng.js';

export const GRID_CELLS = 9;
export const GRID_COLS = 3;

// Cell indices 0..8 chosen by the Seeded_RNG (20.1). Consecutive spawns never
// repeat the same cell, so each new ghost visibly moves.
export function spawnSequence(seed, count) {
  const rng = makeRng(seed);
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const out = [];
  let prev = -1;
  for (let i = 0; i < n; i++) {
    let cell;
    if (prev < 0) {
      cell = rng.int(GRID_CELLS);
    } else {
      cell = rng.int(GRID_CELLS - 1);
      if (cell >= prev) cell += 1;
    }
    out.push(cell);
    prev = cell;
  }
  return out;
}

// max(0, hits*100 - misses*25) (20.4).
export function banishScore(hits, misses) {
  return Math.max(0, hits * 100 - misses * 25);
}

// Win when hits >= 5 + 2*hauntLevel, or hits >= 5 for a practice game (20.4).
export function banishWin(hits, hauntLevel, practice = false) {
  const level = Number(hauntLevel) || 0;
  const threshold = practice ? 5 : 5 + 2 * level;
  return hits >= threshold;
}

// Move focus across the 3x3 Banish grid for Arrow keys, Home, and End.
// Returns the next cell index 0..8, or -1 if the key is not a grid navigation key.
export function banishGridMove(currentCell, key) {
  const cell = Number(currentCell);
  if (!Number.isInteger(cell) || cell < 0 || cell >= GRID_CELLS) return -1;
  const row = Math.floor(cell / GRID_COLS);
  const col = cell % GRID_COLS;
  switch (key) {
    case 'ArrowUp': return Math.max(0, row - 1) * GRID_COLS + col;
    case 'ArrowDown': return Math.min(GRID_COLS - 1, row + 1) * GRID_COLS + col;
    case 'ArrowLeft': return row * GRID_COLS + Math.max(0, col - 1);
    case 'ArrowRight': return row * GRID_COLS + Math.min(GRID_COLS - 1, col + 1);
    case 'Home': return 0;
    case 'End': return GRID_CELLS - 1;
    default: return -1;
  }
}

// Map bare digit keys 1..9 to cell index 0..8 when single-key shortcuts are enabled.
export function banishKeyCell(event, { shortcutsOn = true, finished = false } = {}) {
  if (!shortcutsOn || finished || event.ctrlKey || event.metaKey || event.altKey) return -1;
  return /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
}

// Banish dialog help copy; describes arrow keys and Enter/Space when single-key shortcuts are off.
export function banishHelpText(target, shortcutsOn = true) {
  const how = shortcutsOn
    ? 'Tap each ghost or press its number, 1 to 9.'
    : 'Tap each ghost, or move with arrow keys and press Enter or Space.';
  return `${how} Banish ${target} to win.`;
}
