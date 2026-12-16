// Typing_Exorcism pure logic (Requirement 21).
// Non-string input is treated as '' everywhere.

const WS = /\s/;

function str(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * Normalize an incantation for comparison (21.2): lower-case, trim, and
 * collapse every run of whitespace to one space. Idempotent (21.7).
 * @param {unknown} text
 * @returns {string}
 */
export function normalizeIncantation(text) {
  return str(text).toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * True when the typed text equals the title after both are normalized (21.2, 21.3).
 * @param {unknown} typed
 * @param {unknown} title
 * @returns {boolean}
 */
export function typingMatches(typed, title) {
  return normalizeIncantation(typed) === normalizeIncantation(title);
}

/**
 * Countdown length in seconds: 10 + 0.5 × length (21.1).
 * The length is that of the normalized title, so stray or doubled spaces in
 * the stored title don't add time. Gentle_Mode doubling is applied by the view.
 * @param {unknown} title
 * @returns {number}
 */
export function typingSeconds(title) {
  return 10 + 0.5 * normalizeIncantation(title).length;
}

function sameChar(a, b) {
  return a === b
    || a.toLowerCase() === b.toLowerCase()
    || a.toUpperCase() === b.toUpperCase();
}

/**
 * How much of the displayed title the typed text has matched so far, for the
 * green highlight (21.6).
 *
 * Returns an index into `title` (the string as displayed, not normalized):
 * `title.slice(0, n)` is the correctly typed part. Comparison follows the same
 * rules as `typingMatches`: characters compare case-insensitively, leading
 * whitespace in either string is ignored, and a whitespace run in one matches
 * a whitespace run of any length in the other. Matching stops at the first
 * mismatching character of `typed`. A whitespace run in the title counts as
 * matched once the typed text has whitespace there too.
 *
 * @param {unknown} typed
 * @param {unknown} title
 * @returns {number} 0 … title.length
 */
export function correctPrefixLength(typed, title) {
  const t = str(typed);
  const s = str(title);
  let i = 0;
  let j = 0;
  while (i < t.length && WS.test(t[i])) i++;
  while (j < s.length && WS.test(s[j])) j++;
  let matched = 0;
  while (i < t.length && j < s.length) {
    const tw = WS.test(t[i]);
    const sw = WS.test(s[j]);
    if (tw && sw) {
      while (i < t.length && WS.test(t[i])) i++;
      while (j < s.length && WS.test(s[j])) j++;
    } else if (!tw && !sw && sameChar(t[i], s[j])) {
      i++;
      j++;
    } else {
      break;
    }
    matched = j;
  }
  return matched;
}

/**
 * Plain-text description of a typing mismatch, or '' when `typed` is a valid
 * prefix of `title` under the same normalization rules as `typingMatches`.
 * @param {unknown} typed
 * @param {unknown} title
 * @returns {string}
 */
export function typingErrorMessage(typed, title) {
  const s = str(title);
  if (normalizeIncantation(s).startsWith(normalizeIncantation(typed))) return '';
  let n = correctPrefixLength(typed, s);
  if (n === 0) {
    while (n < s.length && WS.test(s[n])) n++;
  }
  if (n >= s.length || !s.slice(n).trim()) {
    return 'Typo: remove extra characters at the end.';
  }
  const ch = s[n];
  const expected = WS.test(ch) ? 'space' : `"${ch}"`;
  return `Typo at character ${n + 1}. Expected ${expected} next.`;
}

/**
 * Typing_Exorcism score: typing speed in characters per minute over the
 * normalized incantation, so higher is better (stored in bestScores.typing).
 * The elapsed time is clamped to at least 1 second; a non-finite time or an
 * empty incantation scores 0. Always a whole number ≥ 0.
 * @param {unknown} title
 * @param {number} elapsedMs time from the start of the attempt to the win
 * @returns {number}
 */
export function typingScore(title, elapsedMs) {
  const length = normalizeIncantation(title).length;
  const ms = Number(elapsedMs);
  if (!length || !Number.isFinite(ms)) return 0;
  return Math.round((length * 60000) / Math.max(1000, ms));
}
