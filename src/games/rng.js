// Seeded_RNG (Requirements 20, 22). Pure and deterministic: the same seed
// always yields the same sequence. Uses mulberry32.

export function makeRng(seed) {
  let state = (Number(seed) >>> 0) || 0;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Integer in [0, maxExclusive). Returns 0 when maxExclusive < 1.
  function int(maxExclusive) {
    const max = Math.floor(maxExclusive);
    if (!(max >= 1)) return 0;
    return Math.floor(next() * max);
  }

  return { next, int };
}
