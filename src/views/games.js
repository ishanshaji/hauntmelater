// Mini_Game screens (Requirements 20, 21, 22). DOM only: spawn order, scoring, matching, the
// deal and the win rules come from the pure modules in src/games/ (banish, typing, memory).

import '../styles/games.css';
import {
  GRID_CELLS, spawnSequence, banishScore, banishWin, banishGridMove, banishKeyCell, banishHelpText,
} from '../games/banish.js';
import {
  typingMatches, typingSeconds, correctPrefixLength, typingErrorMessage, typingScore,
} from '../games/typing.js';
import { dealDeck, isMatch, isSolved } from '../games/memory.js';
import { TYPES, hauntLevel } from '../logic.js';
import { trapFocusKeydown } from '../a11y-dialog.js';

export const SPAWN_MS = 800;
export const BANISH_MS = 15000;
const PRACTICE_INCANTATION = 'Begone, restless spirit';

const GHOST_SVG = `<svg viewBox="0 0 40 44" aria-hidden="true" focusable="false">
  <path d="M20 2C10 2 4 9.5 4 19v21l5-4 5 4 6-4 6 4 5-4 5 4V19C36 9.5 30 2 20 2z" fill="currentColor"/>
  <circle cx="14" cy="18" r="3" fill="#111512"/><circle cx="26" cy="18" r="3" fill="#111512"/>
  <ellipse cx="20" cy="28" rx="3.5" ry="4.5" fill="#111512"/></svg>`;

/**
 * Shared Mini_Game dialog scaffolding: mounts a body-level `.game-layer` (Gentle_Mode via
 * data-gentle), traps Tab inside it, closes on Escape, and returns focus to the opener.
 *
 * @param {object} opts
 * @param {string} opts.html dialog markup
 * @param {boolean} opts.gentle
 * @param {(result: {result: string, score: number}) => void} opts.resolve promise resolver
 * @param {() => {result: string, score: number}} opts.escapeResult result for Escape
 * @param {() => void} [opts.cleanup] stops the game's timers on close
 * @param {(event: KeyboardEvent) => void} [opts.onKey] other keys (capture phase, document level)
 */
function mountGameDialog({ html, gentle, resolve, escapeResult, cleanup, onKey }) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const root = document.createElement('div');
  root.className = 'game-layer';
  if (gentle) root.dataset.gentle = '1';
  root.innerHTML = html;
  document.body.append(root);
  let closed = false;

  function close(result) {
    if (closed) return;
    closed = true;
    cleanup?.();
    document.removeEventListener('keydown', keyHandler, true);
    root.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    resolve(result);
  }

  function keyHandler(event) {
    if (!root.isConnected) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close(escapeResult());
      return;
    }
    if (event.key === 'Tab') {
      trapFocusKeydown(event, root);
      return;
    }
    onKey?.(event);
  }

  document.addEventListener('keydown', keyHandler, true);
  return { root, $: (ref) => root.querySelector(`[data-ref="${ref}"]`), close };
}

function cueFor(gentle, sound) {
  return (name) => {
    if (gentle || typeof sound !== 'function') return; // 20.8: no sound in Gentle_Mode
    try { sound(name); } catch { /* sound is best effort */ }
  };
}

/**
 * Shared semantic game stats bar for Haunted Arcade dialogs.
 * Exposed to assistive tech for on-demand inspection without live-region spam.
 */
export function renderGameStats(items) {
  return `<dl class="game-stats" aria-label="Game status">${items.map(({ label, ref, value, suffix = '' }) => `
    <div class="game-stat">
      <dt>${escapeHtml(label)}</dt>
      <dd><strong data-ref="${escapeHtml(ref)}">${escapeHtml(value)}</strong>${escapeHtml(suffix)}</dd>
    </div>`).join('')}
  </dl>`;
}

/**
 * Opens the Banish_Game dialog (20.1–20.3, 20.8).
 * Resolves to { result: 'win' | 'loss' | 'skip', score } once the dialog closes.
 *
 * @param {object} opts
 * @param {number} [opts.hauntLevel=0] Haunt_Level of the linked Reminder (win threshold, 20.4)
 * @param {boolean} [opts.practice=false] practice game: win at 5 hits
 * @param {boolean} [opts.gentle=false] Gentle_Mode: no flicker, no sound, starts untimed by default
 * @param {number} [opts.seed] Seeded_RNG seed for the spawn order (caller passes Date.now())
 * @param {(cue: 'hit'|'miss'|'win'|'loss') => void} [opts.sound] optional sound callback
 * @param {string} [opts.title] heading text
 * @param {boolean} [opts.shortcutsOn=true] whether bare digits 1 to 9 strike cells
 */
export function playBanish({
  hauntLevel = 0, practice = false, gentle = false, seed = Date.now(), sound, title, shortcutsOn = true,
} = {}) {
  return new Promise((resolve) => {
    const duration = gentle ? BANISH_MS * 2 : BANISH_MS;
    const spawns = spawnSequence(seed, Math.floor(duration / SPAWN_MS));
    const target = practice ? 5 : 5 + 2 * (Number(hauntLevel) || 0);
    const cue = cueFor(gentle, sound);

    let hits = 0;
    let misses = 0;
    let spawnIndex = -1;
    let ghostCell = -1;
    let activeCell = 0;
    let untimed = Boolean(gentle);
    let remainingMs = duration;
    let timerStartedAt = 0;
    let finished = false;
    let outcome = null;
    let lastAnnouncedSecond = Math.ceil(remainingMs / 1000);
    let spawnTimer = 0;
    let clockTimer = 0;
    let endTimer = 0;

    function stopTimers() {
      clearInterval(spawnTimer);
      clearInterval(clockTimer);
      clearTimeout(endTimer);
      spawnTimer = 0;
      clockTimer = 0;
      endTimer = 0;
    }

    const { root, $, close } = mountGameDialog({
      gentle,
      resolve,
      escapeResult: () => outcome ?? { result: 'skip', score: 0 },
      cleanup: () => { stopTimers(); finished = true; },
      onKey(event) {
        if (!finished && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const activeEl = document.activeElement;
          const focusedCell = (event.target && typeof event.target.closest === 'function'
            ? event.target.closest('.banish-cell')
            : null) ?? (activeEl && typeof activeEl.closest === 'function'
            ? activeEl.closest('.banish-cell')
            : null);
          if (focusedCell && root.contains(focusedCell)) {
            const next = banishGridMove(Number(focusedCell.dataset.cell), event.key);
            if (next >= 0) {
              event.preventDefault();
              event.stopPropagation();
              setActiveCell(next, { focus: true });
              return;
            }
          }
        }
        const cell = banishKeyCell(event, { shortcutsOn, finished });
        if (cell >= 0) {
          event.preventDefault();
          event.stopPropagation();
          strike(cell);
        }
      },
      html: `
      <div class="game-dialog" role="dialog" aria-modal="true" aria-labelledby="banish-title" aria-describedby="banish-help">
        <header class="game-head">
          <h2 id="banish-title" tabindex="-1">${escapeHtml(title ?? 'Banish the ghosts')}</h2>
          <p id="banish-help" class="dim">${banishHelpText(target, shortcutsOn)}</p>
        </header>
        ${renderGameStats([
          { label: 'Hits', ref: 'hits', value: 0, suffix: ` / ${target}` },
          { label: 'Misses', ref: 'misses', value: 0 },
          { label: 'Time', ref: 'time', value: untimed ? 'Off' : `${Math.ceil(remainingMs / 1000)}s` },
        ])}
        <p class="sr-only" role="status" aria-live="polite" data-ref="live"></p>
        <div class="banish-grid" role="group" aria-label="Haunted grid">
          ${Array.from({ length: GRID_CELLS }, (_, i) => `
            <button type="button" class="banish-cell" data-cell="${i}" tabindex="${i === 0 ? '0' : '-1'}" aria-label="Cell ${i + 1}, empty">
              <span class="cell-num" aria-hidden="true">${i + 1}</span>
            </button>`).join('')}
        </div>
        <div class="game-result" data-ref="result" hidden></div>
        <div class="game-actions">
          <button type="button" class="btn ghosty" data-ref="untimed" aria-pressed="${untimed ? 'true' : 'false'}">Turn off timer</button>
          <button type="button" class="btn ghosty" data-ref="skip">Skip</button>
          <button type="button" class="btn primary" data-ref="done" hidden>Continue</button>
        </div>
      </div>`,
    });

    const cells = [...root.querySelectorAll('.banish-cell')];
    const live = $('live');

    const announce = (text) => { live.textContent = text; };

    const renderTime = (seconds = Math.ceil(remainingMs / 1000)) => {
      $('time').textContent = untimed ? 'Off' : `${seconds}s`;
    };

    const setActiveCell = (index, { focus = false } = {}) => {
      if (index < 0 || index >= cells.length) return;
      activeCell = index;
      cells.forEach((el, i) => {
        el.setAttribute('tabindex', i === activeCell ? '0' : '-1');
      });
      if (focus) cells[activeCell].focus({ preventScroll: true });
    };

    const setGhost = (cell) => {
      if (ghostCell >= 0) {
        cells[ghostCell].classList.remove('has-ghost');
        cells[ghostCell].querySelector('.ghost')?.remove();
        cells[ghostCell].setAttribute('aria-label', `Cell ${ghostCell + 1}, empty`);
      }
      ghostCell = cell;
      if (cell >= 0) {
        const el = cells[cell];
        el.classList.add('has-ghost');
        el.insertAdjacentHTML('beforeend', `<span class="ghost">${GHOST_SVG}</span>`);
        el.setAttribute('aria-label', `Cell ${cell + 1}, ghost`);
        announce(`Ghost in cell ${cell + 1}.`);
      }
    };

    const spawnNext = () => {
      spawnIndex += 1;
      if (spawnIndex >= spawns.length) {
        if (!untimed) { setGhost(-1); return; }
        const prev = spawns.length ? spawns[spawns.length - 1] : -1;
        const extra = spawnSequence(seed + spawns.length + 1, Math.max(target, 16));
        if (extra.length && extra[0] === prev) {
          extra[0] = (extra[0] + 1) % GRID_CELLS;
          if (extra.length > 1 && extra[0] === extra[1]) {
            extra[0] = (extra[0] + 1) % GRID_CELLS;
          }
        }
        spawns.push(...extra);
      }
      setGhost(spawns[spawnIndex]);
    };

    const updateStats = () => {
      $('hits').textContent = String(hits);
      $('misses').textContent = String(misses);
    };

    const tick = () => {
      const left = Math.max(0, Math.ceil((remainingMs - (performance.now() - timerStartedAt)) / 1000));
      renderTime(left);
      if (left !== lastAnnouncedSecond && left > 0 && left % 5 === 0) announce(`${left} seconds left.`);
      lastAnnouncedSecond = left;
    };

    function startTimers() {
      stopTimers();
      timerStartedAt = performance.now();
      lastAnnouncedSecond = Math.ceil(remainingMs / 1000);
      renderTime(lastAnnouncedSecond);
      spawnTimer = setInterval(spawnNext, SPAWN_MS);
      clockTimer = setInterval(tick, 250);
      endTimer = setTimeout(() => finish(), remainingMs);
    }

    function toggleUntimed() {
      if (finished) return;
      if (!untimed) {
        remainingMs = Math.max(0, remainingMs - (performance.now() - timerStartedAt));
        untimed = true;
        stopTimers();
        $('untimed').setAttribute('aria-pressed', 'true');
        renderTime();
        if (hits >= target) {
          finish();
          return;
        }
        announce('Timer off.');
        if (ghostCell < 0) spawnNext();
      } else {
        untimed = false;
        $('untimed').setAttribute('aria-pressed', 'false');
        if (remainingMs <= 0) {
          finish();
          return;
        }
        startTimers();
        announce(`Timer on. ${Math.ceil(remainingMs / 1000)} seconds left.`);
      }
    }

    function strike(cell) {
      if (finished || cell < 0 || cell >= GRID_CELLS) return;
      if (cell === ghostCell) {
        hits += 1;
        setGhost(-1);
        cue('hit');
        updateStats();
        if (untimed) {
          if (hits >= target) {
            finish();
            return;
          }
          spawnNext();
          return;
        }
        announce(`Hit. ${hits} of ${target}.`);
      } else {
        misses += 1;
        cue('miss');
        updateStats();
        announce(`Miss. ${misses} ${misses === 1 ? 'miss' : 'misses'}.`);
      }
    }

    function finish() {
      if (finished) return;
      finished = true;
      stopTimers();
      setGhost(-1);
      renderTime(0);
      cells.forEach((c) => { c.disabled = true; });
      const score = banishScore(hits, misses);
      const won = banishWin(hits, hauntLevel, practice);
      outcome = { result: won ? 'win' : 'loss', score };
      cue(won ? 'win' : 'loss');
      const resultEl = $('result');
      resultEl.hidden = false;
      resultEl.innerHTML = `<p class="game-verdict">${won ? 'The ghosts are banished.' : 'The ghosts linger.'}</p>
        <p class="dim">${hits} ${hits === 1 ? 'hit' : 'hits'}, ${misses} ${misses === 1 ? 'miss' : 'misses'}. Score ${score}.</p>`;
      announce(`${won ? 'You win' : 'You lose'}. Score ${score}.`);
      $('untimed').hidden = true;
      $('skip').hidden = true;
      $('done').hidden = false;
      $('done').focus();
    }

    root.addEventListener('click', (event) => {
      const cellEl = event.target.closest('.banish-cell');
      if (cellEl) {
        const index = Number(cellEl.dataset.cell);
        setActiveCell(index);
        strike(index);
        return;
      }
      if (event.target.closest('[data-ref="untimed"]')) { toggleUntimed(); return; }
      if (event.target.closest('[data-ref="skip"]')) { close({ result: 'skip', score: 0 }); return; }
      if (event.target.closest('[data-ref="done"]') && outcome) close(outcome);
    });

    if (!untimed) startTimers();
    spawnNext();
    root.querySelector('#banish-title').focus({ preventScroll: true });
  });
}

/**
 * Opens the Typing_Exorcism dialog (21.1, 21.3, 21.4, 21.6, 20.8).
 * The countdown is typingSeconds(title) (doubled in Gentle_Mode when enabled, while Gentle_Mode
 * starts untimed by default). Players can turn the timer off or back on at any time. Typing a
 * match before it ends (or at any pace while untimed) wins; a timeout is a loss with Retry
 * (restarts the countdown) and Skip.
 * Resolves to { result: 'win' | 'loss' | 'skip', score } once the dialog closes. The score is
 * typingScore (characters per minute) for a win and 0 otherwise.
 *
 * Only Escape and Tab are handled at document level, so every other key reaches the input.
 *
 * @param {object} opts
 * @param {string} [opts.title] the incantation, shown exactly as stored (the Reminder title)
 * @param {string} [opts.heading] dialog heading
 * @param {boolean} [opts.practice=false] practice game: a stock incantation when no title is given
 * @param {boolean} [opts.gentle=false] Gentle_Mode: no sound, starts untimed by default
 * @param {(cue: 'win'|'loss') => void} [opts.sound] optional sound callback
 */
export function playTyping({ title, heading, practice = false, gentle = false, sound } = {}) {
  return new Promise((resolve) => {
    const incantation = typeof title === 'string' && title.trim() ? title
      : practice ? PRACTICE_INCANTATION : 'Begone';
    const duration = typingSeconds(incantation) * 1000 * (gentle ? 2 : 1);
    const cue = cueFor(gentle, sound);

    let untimed = Boolean(gentle);
    let remainingMs = duration;
    let startedAt = 0;
    let timerStartedAt = 0;
    let finished = false;
    let outcome = null;
    let clockTimer = 0;
    let endTimer = 0;
    let progressTimer = 0;
    let lastAnnouncedSecond = Math.ceil(remainingMs / 1000);
    let lastProgress = '';
    let wasWrong = false;

    function stopTimers() {
      clearInterval(clockTimer);
      clearTimeout(endTimer);
      clearTimeout(progressTimer);
      clockTimer = 0;
      endTimer = 0;
      progressTimer = 0;
    }

    const { root, $, close } = mountGameDialog({
      gentle,
      resolve,
      escapeResult: () => outcome ?? { result: 'skip', score: 0 },
      cleanup: () => { stopTimers(); finished = true; },
      html: `
      <div class="game-dialog" role="dialog" aria-modal="true" aria-labelledby="typing-title" aria-describedby="typing-help">
        <header class="game-head">
          <h2 id="typing-title" tabindex="-1">${escapeHtml(heading ?? 'Speak the incantation')}</h2>
          <p id="typing-help" class="dim">Type the incantation to exorcise the ghost. Case and extra spaces don't matter.</p>
        </header>
        ${renderGameStats([
          { label: 'Correct', ref: 'count', value: 0, suffix: ` / ${incantation.length}` },
          { label: 'Time', ref: 'time', value: untimed ? 'Off' : `${Math.ceil(remainingMs / 1000)}s` },
        ])}
        <p class="incantation" id="typing-incantation"><span class="sr-only">Completed: </span><span class="incant-done" data-ref="done-text"></span><span class="sr-only"> Remaining: </span><span class="incant-rest" data-ref="rest-text">${escapeHtml(incantation)}</span></p>
        <label class="typing-field">
          <span class="sr-only">Type the incantation: ${escapeHtml(incantation)}</span>
          <input type="text" data-ref="input" aria-describedby="typing-error typing-help typing-incantation" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        </label>
        <p class="err typing-error" id="typing-error" data-ref="error" hidden></p>
        <p class="sr-only" role="status" aria-live="polite" data-ref="live"></p>
        <div class="game-result" data-ref="result" hidden></div>
        <div class="game-actions">
          <button type="button" class="btn ghosty" data-ref="untimed" aria-pressed="${untimed ? 'true' : 'false'}">Turn off timer</button>
          <button type="button" class="btn ghosty" data-ref="linger" hidden>Let it linger</button>
          <button type="button" class="btn ghosty" data-ref="skip">Skip</button>
          <button type="button" class="btn primary" data-ref="retry" hidden>Retry</button>
          <button type="button" class="btn primary" data-ref="continue" hidden>Continue</button>
        </div>
      </div>`,
    });

    const input = $('input');
    const errorEl = $('error');
    const live = $('live');
    const announce = (text) => { live.textContent = text; };

    const renderTime = (seconds = Math.ceil(remainingMs / 1000)) => {
      $('time').textContent = untimed ? 'Off' : `${seconds}s`;
    };

    function clearError() {
      input.setAttribute('aria-invalid', 'false');
      input.removeAttribute('aria-errormessage');
      errorEl.textContent = '';
      errorEl.hidden = true;
    }

    // 21.6: the correctly typed part of the displayed title, green and underlined (not color alone).
    function paint() {
      const n = correctPrefixLength(input.value, incantation);
      $('done-text').textContent = incantation.slice(0, n);
      $('rest-text').textContent = incantation.slice(n);
      $('count').textContent = String(n);
      // A typo: the typed text has left the incantation. Shown as dashed border, inline text, and ARIA state.
      const errorText = typingErrorMessage(input.value, incantation);
      const wrong = Boolean(errorText);
      if (wrong) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-errormessage', 'typing-error');
        errorEl.textContent = errorText;
        errorEl.hidden = false;
      } else {
        clearError();
      }
      return { n, wrong, errorText };
    }

    // Progress announcements, at most one every 1.5 seconds (screen readers, 21.6).
    function scheduleProgress() {
      clearTimeout(progressTimer);
      progressTimer = setTimeout(() => {
        if (finished) return;
        const text = `${$('count').textContent} of ${incantation.length} characters correct.`;
        if (text !== lastProgress) { lastProgress = text; announce(text); }
      }, 1500);
    }

    const tick = () => {
      const left = Math.max(0, Math.ceil((remainingMs - (performance.now() - timerStartedAt)) / 1000));
      renderTime(left);
      if (left !== lastAnnouncedSecond && left > 0 && (left === 10 || left === 5)) announce(`${left} seconds left.`);
      lastAnnouncedSecond = left;
    };

    function startTimers() {
      stopTimers();
      timerStartedAt = performance.now();
      lastAnnouncedSecond = Math.ceil(remainingMs / 1000);
      renderTime(lastAnnouncedSecond);
      clockTimer = setInterval(tick, 250);
      endTimer = setTimeout(() => finish(false), remainingMs);
    }

    function toggleUntimed() {
      if (finished) return;
      if (!untimed) {
        remainingMs = Math.max(0, remainingMs - (performance.now() - timerStartedAt));
        untimed = true;
        stopTimers();
        $('untimed').setAttribute('aria-pressed', 'true');
        renderTime();
        announce('Timer off.');
      } else {
        untimed = false;
        $('untimed').setAttribute('aria-pressed', 'false');
        if (remainingMs <= 0) {
          finish(false);
          return;
        }
        startTimers();
        announce(`Timer on. ${Math.ceil(remainingMs / 1000)} seconds left.`);
      }
    }

    function start() {
      stopTimers();
      finished = false;
      outcome = null;
      remainingMs = duration;
      lastAnnouncedSecond = Math.ceil(remainingMs / 1000);
      lastProgress = '';
      wasWrong = false;
      input.value = '';
      input.disabled = false;
      paint();
      renderTime();
      $('result').hidden = true;
      $('untimed').hidden = false;
      $('untimed').setAttribute('aria-pressed', untimed ? 'true' : 'false');
      $('skip').hidden = false;
      $('retry').hidden = true;
      $('linger').hidden = true;
      $('continue').hidden = true;
      startedAt = performance.now();
      if (!untimed) startTimers();
    }

    function finish(won) {
      if (finished) return;
      finished = true;
      const elapsed = performance.now() - startedAt;
      stopTimers();
      wasWrong = false;
      clearError();
      input.disabled = true;
      const score = won ? typingScore(incantation, elapsed) : 0;
      outcome = { result: won ? 'win' : 'loss', score };
      cue(won ? 'win' : 'loss');
      if (!won) renderTime(0);
      const resultEl = $('result');
      resultEl.hidden = false;
      resultEl.innerHTML = won
        ? `<p class="game-verdict">The ghost is exorcised.</p><p class="dim">${score} characters a minute.</p>`
        : '<p class="game-verdict">The words fade. The ghost lingers.</p><p class="dim">Try again, or skip the ritual.</p>';
      announce(won ? `You win. ${score} characters a minute.` : 'Time is up. The ghost lingers. Retry or skip.');
      $('untimed').hidden = true;
      if (won) {
        $('skip').hidden = true;
        $('continue').hidden = false;
        $('continue').focus();
      } else {
        $('retry').hidden = false;
        $('linger').hidden = false;
        $('retry').focus();
      }
    }

    input.addEventListener('input', () => {
      if (finished) return;
      const { wrong, errorText } = paint();
      if (typingMatches(input.value, incantation)) { finish(true); return; }
      if (wrong && !wasWrong) {
        clearTimeout(progressTimer);
        announce(errorText);
      } else if (!wrong && wasWrong && input.value.trim()) {
        announce('Typo cleared.');
      }
      wasWrong = wrong;
      if (!wrong) scheduleProgress();
    });

    root.addEventListener('click', (event) => {
      if (event.target.closest('[data-ref="untimed"]')) { toggleUntimed(); return; }
      if (event.target.closest('[data-ref="skip"]')) { close({ result: 'skip', score: 0 }); return; }
      if (event.target.closest('[data-ref="retry"]')) { start(); input.focus(); return; }
      if (event.target.closest('[data-ref="linger"]') && outcome) { close(outcome); return; }
      if (event.target.closest('[data-ref="continue"]') && outcome) close(outcome);
    });

    start();
    input.focus({ preventScroll: true });
  });
}

export const MEMORY_FLIP_MS = 1000;

/**
 * Opens the Memory_Game dialog (22.1–22.5, 20.8). Eight face-down cards, two per ghost type,
 * dealt by dealDeck(seed). A matching pair stays face up; a mismatch turns face down after
 * 1 second, and cards ignore input until then. There is no time limit, so the game ends in a
 * win (all pairs found) or a Skip; it never loses.
 * Resolves to { result: 'win' | 'skip', score } once the dialog closes. The score is the
 * number of turns (pairs of cards turned over) for a win and 0 for a Skip.
 *
 * @param {object} opts
 * @param {number} [opts.seed] Seeded_RNG seed for the deal (caller passes Date.now())
 * @param {boolean} [opts.gentle=false] Gentle_Mode: no reveal animation, no sound
 * @param {(cue: 'hit'|'miss'|'win') => void} [opts.sound] optional sound callback
 * @param {string} [opts.title] heading text
 */
export function playMemory({ seed = Date.now(), gentle = false, sound, title } = {}) {
  return new Promise((resolve) => {
    const deck = dealDeck(seed);
    const pairs = deck.length / 2;
    const cue = cueFor(gentle, sound);
    const ghostName = (type) => TYPES[type]?.ghost ?? 'Ghost';

    const matched = new Set(); // card ids kept face up (22.2)
    let open = []; // indexes of the face-up, unmatched cards in this turn (0–2)
    let turns = 0;
    let locked = false; // true during the 1-second flip-back (22.3)
    let finished = false;
    let outcome = null;
    let flipTimer = 0;

    const { root, $, close } = mountGameDialog({
      gentle,
      resolve,
      escapeResult: () => outcome ?? { result: 'skip', score: 0 },
      cleanup: () => { clearTimeout(flipTimer); finished = true; },
      html: `
      <div class="game-dialog" role="dialog" aria-modal="true" aria-labelledby="memory-title" aria-describedby="memory-help">
        <header class="game-head">
          <h2 id="memory-title" tabindex="-1">${escapeHtml(title ?? 'Match the ghosts')}</h2>
          <p id="memory-help" class="dim">Turn over two cards at a time. Find all ${pairs} pairs of ghosts.</p>
        </header>
        ${renderGameStats([
          { label: 'Pairs', ref: 'pairs', value: 0, suffix: ` / ${pairs}` },
          { label: 'Turns', ref: 'turns', value: 0 },
        ])}
        <p class="sr-only" role="status" aria-live="polite" data-ref="live"></p>
        <div class="memory-grid" role="group" aria-label="Face-down cards">
          ${deck.map((card, i) => `
            <button type="button" class="memory-card" data-card="${i}" aria-pressed="false" aria-label="Card ${i + 1}, face down">
              <span class="memory-back" aria-hidden="true">?</span>
            </button>`).join('')}
        </div>
        <div class="game-result" data-ref="result" hidden></div>
        <div class="game-actions">
          <button type="button" class="btn ghosty" data-ref="skip">Skip</button>
          <button type="button" class="btn primary" data-ref="done" hidden>Continue</button>
        </div>
      </div>`,
    });

    const cards = [...root.querySelectorAll('.memory-card')];
    const live = $('live');
    const announce = (text) => { live.textContent = text; };

    function showFace(i) {
      const el = cards[i];
      const name = ghostName(deck[i].type);
      el.classList.add('is-up');
      el.setAttribute('aria-pressed', 'true');
      el.setAttribute('aria-label', `Card ${i + 1}, ${name}`);
      el.innerHTML = `<span class="ghost">${GHOST_SVG}</span><span class="memory-name">${escapeHtml(name)}</span>`;
    }

    function hideFace(i) {
      const el = cards[i];
      el.classList.remove('is-up');
      el.setAttribute('aria-pressed', 'false');
      el.setAttribute('aria-label', `Card ${i + 1}, face down`);
      el.innerHTML = '<span class="memory-back" aria-hidden="true">?</span>';
    }

    function markMatched(i) {
      const el = cards[i];
      el.classList.add('is-matched');
      el.setAttribute('aria-disabled', 'true');
      el.setAttribute('aria-label', `Card ${i + 1}, ${ghostName(deck[i].type)}, matched`);
    }

    const updateStats = () => {
      $('pairs').textContent = String(matched.size / 2);
      $('turns').textContent = String(turns);
    };

    function turnOver(i) {
      if (finished || locked || i < 0 || i >= deck.length) return;
      if (matched.has(deck[i].id) || open.includes(i)) return;
      showFace(i);
      open.push(i);
      if (open.length === 1) {
        announce(`${ghostName(deck[i].type)}.`);
        return;
      }
      turns += 1;
      const [a, b] = open;
      if (isMatch(deck[a], deck[b])) {
        matched.add(deck[a].id);
        matched.add(deck[b].id);
        markMatched(a);
        markMatched(b);
        open = [];
        updateStats();
        if (isSolved(matched, deck)) { finish(); return; }
        cue('hit');
        announce(`Match, ${ghostName(deck[a].type)}. ${matched.size / 2} of ${pairs} pairs. ${turns} ${turns === 1 ? 'turn' : 'turns'}.`);
        return;
      }
      updateStats();
      cue('miss');
      announce(`${ghostName(deck[b].type)}. No match. ${turns} ${turns === 1 ? 'turn' : 'turns'}. The cards turn back.`);
      locked = true;
      root.querySelector('.memory-grid').setAttribute('aria-busy', 'true');
      flipTimer = setTimeout(() => {
        hideFace(a);
        hideFace(b);
        open = [];
        locked = false;
        root.querySelector('.memory-grid').removeAttribute('aria-busy');
      }, MEMORY_FLIP_MS);
    }

    function finish() {
      finished = true;
      outcome = { result: 'win', score: turns };
      cue('win');
      const resultEl = $('result');
      resultEl.hidden = false;
      resultEl.innerHTML = `<p class="game-verdict">Every ghost has found its twin.</p>
        <p class="dim">All ${pairs} pairs in ${turns} ${turns === 1 ? 'turn' : 'turns'}.</p>`;
      announce(`You win. All pairs found in ${turns} ${turns === 1 ? 'turn' : 'turns'}.`);
      $('skip').hidden = true;
      $('done').hidden = false;
      $('done').focus();
    }

    root.addEventListener('click', (event) => {
      const cardEl = event.target.closest('.memory-card');
      if (cardEl) { turnOver(Number(cardEl.dataset.card)); return; }
      if (event.target.closest('[data-ref="skip"]')) { close({ result: 'skip', score: 0 }); return; }
      if (event.target.closest('[data-ref="done"]') && outcome) close(outcome);
    });

    root.querySelector('#memory-title').focus({ preventScroll: true });
  });
}

export function playRitualGame({ reminder, title, choice = 'banish', now, gentle = false, sound, shortcutsOn = true }) {
  const ghost = TYPES[reminder.type]?.ghost ?? 'the ghost';
  return choice === 'typing'
    ? playTyping({
      title: reminder.title,
      heading: title ?? `Exorcise ${ghost}`,
      gentle,
      sound,
    })
    : playBanish({
      hauntLevel: hauntLevel(reminder, now),
      gentle,
      seed: Date.now(),
      sound,
      title: title ?? `Banish ${ghost}`,
      shortcutsOn,
    });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
