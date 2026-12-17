import { describe, it, expect, vi, afterEach } from 'vitest';
import fc from 'fast-check';
import {
  GRID_CELLS, spawnSequence, banishScore, banishGridMove, banishKeyCell, banishHelpText,
} from '../src/games/banish.js';
import { playBanish, playTyping, SPAWN_MS, BANISH_MS } from '../src/views/games.js';
import { getFocusableElements } from '../src/a11y-dialog.js';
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

  it('banishGridMove navigates the 3x3 grid with edge clamping and Home/End', () => {
    // Interior cell 4 (row 1, col 1)
    expect(banishGridMove(4, 'ArrowUp')).toBe(1);
    expect(banishGridMove(4, 'ArrowDown')).toBe(7);
    expect(banishGridMove(4, 'ArrowLeft')).toBe(3);
    expect(banishGridMove(4, 'ArrowRight')).toBe(5);
    expect(banishGridMove(4, 'Home')).toBe(0);
    expect(banishGridMove(4, 'End')).toBe(8);

    // Top-left corner (0) clamps up and left
    expect(banishGridMove(0, 'ArrowUp')).toBe(0);
    expect(banishGridMove(0, 'ArrowLeft')).toBe(0);
    expect(banishGridMove(0, 'ArrowRight')).toBe(1);
    expect(banishGridMove(0, 'ArrowDown')).toBe(3);

    // Bottom-right corner (8) clamps down and right
    expect(banishGridMove(8, 'ArrowDown')).toBe(8);
    expect(banishGridMove(8, 'ArrowRight')).toBe(8);
    expect(banishGridMove(8, 'ArrowUp')).toBe(5);
    expect(banishGridMove(8, 'ArrowLeft')).toBe(7);

    // Unrecognized keys or out-of-range cells return -1
    expect(banishGridMove(4, 'Enter')).toBe(-1);
    expect(banishGridMove(4, ' ')).toBe(-1);
    expect(banishGridMove(4, 'Tab')).toBe(-1);
    expect(banishGridMove(-1, 'ArrowRight')).toBe(-1);
    expect(banishGridMove(9, 'ArrowLeft')).toBe(-1);
    expect(banishGridMove(NaN, 'Home')).toBe(-1);
  });

  it('banishHelpText describes arrow keys and Enter or Space when shortcutsOn is false', () => {
    expect(banishHelpText(5, true)).toBe('Tap each ghost or press its number, 1 to 9. Banish 5 to win.');
    expect(banishHelpText(5, false)).toBe('Tap each ghost, or move with arrow keys and press Enter or Space. Banish 5 to win.');
    expect(banishHelpText(7, false)).not.toContain('1 to 9');
  });
});

// Minimal DOM environment for testing playBanish in Vitest's Node runtime.
function installBanishDom() {
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;
  const docListeners = [];

  class FakeElement {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.parentNode = null;
      this.children = [];
      this.dataset = {};
      this._attrs = new Map();
      this._classes = new Set();
      this._listeners = new Map();
      this.disabled = false;
      this.hidden = false;
      this.inert = false;
      this.id = '';
      this.value = '';
      this.textContent = '';
      this._innerHTML = '';
      this.isConnected = false;
      this.ownerDocument = fakeDoc;
      this._rects = [{ width: 48, height: 48 }];
      this._style = { display: 'block', visibility: 'visible' };
      this.classList = {
        add: (...names) => names.forEach((n) => this._classes.add(n)),
        remove: (...names) => names.forEach((n) => this._classes.delete(n)),
        contains: (n) => this._classes.has(n),
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
    }

    get className() { return [...this._classes].join(' '); }
    set className(v) {
      this._classes = new Set(String(v).split(/\s+/).filter(Boolean));
    }

    get innerHTML() { return this._innerHTML; }
    set innerHTML(html) {
      this._innerHTML = String(html);
      this.children = [];
      parseInto(this, this._innerHTML);
    }

    setAttribute(name, value) {
      const str = String(value);
      this._attrs.set(name, str);
      if (name === 'id') this.id = str;
      else if (name === 'class') this.className = str;
      else if (name === 'hidden') this.hidden = true;
      else if (name === 'disabled') this.disabled = true;
      else if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[key] = str;
      }
    }

    getAttribute(name) {
      if (name === 'hidden') return this.hidden ? '' : null;
      if (name === 'disabled') return this.disabled ? '' : null;
      if (name === 'id') return this.id || null;
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    }

    removeAttribute(name) {
      this._attrs.delete(name);
      if (name === 'hidden') this.hidden = false;
      else if (name === 'disabled') this.disabled = false;
      else if (name === 'id') this.id = '';
    }

    append(...nodes) {
      for (const node of nodes) {
        node.parentNode = this;
        this.children.push(node);
        setConnected(node, this.isConnected);
      }
    }

    insertAdjacentHTML(_pos, html) {
      parseInto(this, String(html));
    }

    remove() {
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      }
      setConnected(this, false);
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    matches(selector) {
      return selector.split(',').some((raw) => {
        const sel = raw.trim();
        if (!sel) return false;
        if (sel === ':disabled') return Boolean(this.disabled);
        if (sel === '[hidden]') return Boolean(this.hidden);
        if (sel === '[inert]') return Boolean(this.inert);
        if (sel.startsWith('#')) return this.id === sel.slice(1);
        if (sel.startsWith('.')) return this._classes.has(sel.slice(1));
        let rest = sel;
        const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
        if (tagMatch) {
          if (this.tagName !== tagMatch[0].toUpperCase()) return false;
          rest = rest.slice(tagMatch[0].length);
        }
        const notRe = /:not\(([^)]+)\)/g;
        let m;
        while ((m = notRe.exec(rest)) !== null) {
          if (this.matches(m[1])) return false;
        }
        rest = rest.replace(notRe, '');
        const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
        while ((m = attrRe.exec(rest)) !== null) {
          const [, name, expected] = m;
          const val = this.getAttribute(name);
          if (expected === undefined) {
            if (val === null) return false;
          } else if (val !== expected) {
            return false;
          }
        }
        return true;
      });
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }

    click() {
      if (this.disabled) return;
      const event = { target: this, preventDefault() {}, stopPropagation() {} };
      let cur = this;
      while (cur) {
        for (const fn of cur._listeners.get('click') ?? []) fn(event);
        cur = cur.parentNode;
      }
    }

    input(value) {
      if (this.disabled) return;
      this.value = value;
      const event = { target: this, preventDefault() {}, stopPropagation() {} };
      for (const fn of this._listeners.get('input') ?? []) fn(event);
    }

    focus() {
      fakeDoc.activeElement = this;
    }

    getClientRects() {
      return this.hidden ? [] : this._rects;
    }
  }

  function setConnected(node, val) {
    node.isConnected = val;
    for (const child of node.children) setConnected(child, val);
  }

  function parseInto(parent, html) {
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'path', 'circle', 'ellipse']);
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
      const [, closing, tag, attrStr, text] = m;
      const top = stack[stack.length - 1];
      if (text !== undefined) {
        const trimmed = text.trim();
        if (trimmed) top.textContent = top.textContent ? `${top.textContent} ${trimmed}` : trimmed;
      } else if (closing) {
        if (stack.length > 1) stack.pop();
      } else {
        const attrs = {};
        const attrRe = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
        let a;
        while ((a = attrRe.exec(attrStr)) !== null) {
          if (a[1] === '/') continue;
          attrs[a[1]] = a[2] ?? '';
        }
        const el = new FakeElement(tag, attrs);
        top.append(el);
        const selfClose = attrStr.trim().endsWith('/') || voidTags.has(tag.toLowerCase());
        if (!selfClose) stack.push(el);
      }
    }
  }

  const fakeDoc = {
    activeElement: null,
    defaultView: { getComputedStyle: (el) => el._style },
    body: null,
    createElement: (tag) => new FakeElement(tag),
    addEventListener(type, fn, capture = false) {
      docListeners.push({ type, fn, capture });
    },
    removeEventListener(type, fn, capture = false) {
      const idx = docListeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (idx >= 0) docListeners.splice(idx, 1);
    },
    dispatchKey(key, extra = {}) {
      let prevented = false;
      const event = {
        key,
        target: fakeDoc.activeElement,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault() { prevented = true; },
        stopPropagation() {},
        ...extra,
      };
      for (const l of [...docListeners]) {
        if (l.type === 'keydown') l.fn(event);
      }
      return prevented;
    },
  };
  fakeDoc.body = new FakeElement('body');
  fakeDoc.body.isConnected = true;

  globalThis.document = fakeDoc;
  globalThis.HTMLElement = FakeElement;

  return {
    doc: fakeDoc,
    restore() {
      globalThis.document = prevDocument;
      globalThis.HTMLElement = prevHTMLElement;
    },
  };
}

describe('playBanish DOM accessibility and untimed mode', () => {
  let dom;

  afterEach(() => {
    vi.useRealTimers();
    dom?.restore();
    dom = null;
  });

  it('uses roving tabindex and arrow/Home/End navigation across the 3x3 grid', async () => {
    vi.useFakeTimers();
    dom = installBanishDom();

    const promise = playBanish({ practice: true, seed: 42, shortcutsOn: false });
    const root = dom.doc.body.querySelector('.game-layer');
    const cells = root.querySelectorAll('.banish-cell');

    expect(cells).toHaveLength(9);
    expect(cells[0].getAttribute('tabindex')).toBe('0');
    for (let i = 1; i < 9; i++) {
      expect(cells[i].getAttribute('tabindex')).toBe('-1');
    }

    // Grid counts as one Tab stop in trapFocusKeydown's focusable list.
    const focusable = getFocusableElements(root);
    expect(focusable.filter((el) => el.classList.contains('banish-cell'))).toEqual([cells[0]]);

    // Focus cell 0 and navigate with arrows, End, and Home.
    cells[0].focus();
    expect(dom.doc.dispatchKey('ArrowRight')).toBe(true);
    expect(dom.doc.activeElement).toBe(cells[1]);
    expect(cells[1].getAttribute('tabindex')).toBe('0');
    expect(cells[0].getAttribute('tabindex')).toBe('-1');

    expect(dom.doc.dispatchKey('ArrowDown')).toBe(true);
    expect(dom.doc.activeElement).toBe(cells[4]);
    expect(cells[4].getAttribute('tabindex')).toBe('0');

    expect(dom.doc.dispatchKey('End')).toBe(true);
    expect(dom.doc.activeElement).toBe(cells[8]);
    expect(cells[8].getAttribute('tabindex')).toBe('0');

    expect(dom.doc.dispatchKey('Home')).toBe(true);
    expect(dom.doc.activeElement).toBe(cells[0]);
    expect(cells[0].getAttribute('tabindex')).toBe('0');

    // Clean up dialog via Skip.
    root.querySelector('[data-ref="skip"]').click();
    await expect(promise).resolves.toEqual({ result: 'skip', score: 0 });
  });

  it('announces each ghost spawn in the polite status region', async () => {
    vi.useFakeTimers();
    dom = installBanishDom();

    const expected = spawnSequence(77, Math.floor(BANISH_MS / SPAWN_MS));
    const promise = playBanish({ practice: true, seed: 77 });
    const root = dom.doc.body.querySelector('.game-layer');
    const live = root.querySelector('[data-ref="live"]');

    expect(live.getAttribute('role')).toBe('status');
    expect(live.textContent).toBe(`Ghost in cell ${expected[0] + 1}.`);

    vi.advanceTimersByTime(SPAWN_MS);
    expect(live.textContent).toBe(`Ghost in cell ${expected[1] + 1}.`);

    root.querySelector('[data-ref="skip"]').click();
    await promise;
  });

  it('supports untimed mode toggle, completes immediately on final hit, and restarts timers when toggled back on', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    dom = installBanishDom();

    const expected = spawnSequence(19, Math.floor(BANISH_MS / SPAWN_MS));
    const promise = playBanish({ practice: true, seed: 19 });
    const root = dom.doc.body.querySelector('.game-layer');
    const untimedBtn = root.querySelector('[data-ref="untimed"]');
    const timeEl = root.querySelector('[data-ref="time"]');
    const cells = root.querySelectorAll('.banish-cell');

    expect(untimedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(timeEl.textContent).toBe('15s');

    // Advance 3s in timed mode, then turn off timer.
    vi.advanceTimersByTime(3000);
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');

    // Active ghost stays put even after long idle time.
    const activeBefore = cells.findIndex((c) => c.classList.contains('has-ghost'));
    expect(activeBefore).toBeGreaterThanOrEqual(0);
    vi.advanceTimersByTime(60000);
    expect(cells[activeBefore].classList.contains('has-ghost')).toBe(true);
    expect(root.querySelector('[data-ref="done"]').hidden).toBe(true);

    // Toggle timer back on: restarts with ~12s remaining.
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(timeEl.textContent).toBe('12s');

    // Toggle back off and finish all 5 hits in untimed mode.
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');

    for (let hit = 0; hit < 5; hit++) {
      const ghostIdx = cells.findIndex((c) => c.classList.contains('has-ghost'));
      expect(ghostIdx).toBeGreaterThanOrEqual(0);
      cells[ghostIdx].click();
    }

    // Final hit in untimed mode finishes immediately.
    expect(root.querySelector('[data-ref="done"]').hidden).toBe(false);
    expect(root.querySelector('[data-ref="untimed"]').hidden).toBe(true);
    expect(root.querySelector('[data-ref="result"]').hidden).toBe(false);
    expect(expected.length).toBeGreaterThan(0);

    root.querySelector('[data-ref="done"]').click();
    await expect(promise).resolves.toEqual({ result: 'win', score: 500 });
  });

  it('starts Gentle mode untimed by default', async () => {
    vi.useFakeTimers();
    dom = installBanishDom();

    const expected = spawnSequence(101, Math.floor((BANISH_MS * 2) / SPAWN_MS));
    const promise = playBanish({ practice: true, gentle: true, seed: 101 });
    const root = dom.doc.body.querySelector('.game-layer');
    const untimedBtn = root.querySelector('[data-ref="untimed"]');
    const timeEl = root.querySelector('[data-ref="time"]');
    const cells = root.querySelectorAll('.banish-cell');

    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');
    expect(cells[expected[0]].classList.contains('has-ghost')).toBe(true);

    // Advancing 60s does not expire or move the ghost in Gentle untimed mode.
    vi.advanceTimersByTime(60000);
    expect(cells[expected[0]].classList.contains('has-ghost')).toBe(true);
    expect(root.querySelector('[data-ref="done"]').hidden).toBe(true);

    // Strike 5 ghosts in sequence to win.
    for (let i = 0; i < 5; i++) {
      expect(cells[expected[i]].classList.contains('has-ghost')).toBe(true);
      cells[expected[i]].click();
    }
    expect(root.querySelector('[data-ref="done"]').hidden).toBe(false);

    root.querySelector('[data-ref="done"]').click();
    await expect(promise).resolves.toEqual({ result: 'win', score: 500 });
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

describe('playTyping DOM accessibility and untimed mode', () => {
  let dom;

  afterEach(() => {
    vi.useRealTimers();
    dom?.restore();
    dom = null;
  });

  it('supports untimed mode toggle, preserves remaining time, announces changes, and scores wins', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    dom = installBanishDom();

    const title = 'Pay rent'; // typingSeconds('Pay rent') === 14s
    const promise = playTyping({ title });
    const root = dom.doc.body.querySelector('.game-layer');
    const untimedBtn = root.querySelector('[data-ref="untimed"]');
    const timeEl = root.querySelector('[data-ref="time"]');
    const live = root.querySelector('[data-ref="live"]');
    const input = root.querySelector('[data-ref="input"]');

    expect(untimedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(timeEl.textContent).toBe('14s');
    expect(live.getAttribute('role')).toBe('status');

    // Advance 4s in timed mode, then turn off timer.
    vi.advanceTimersByTime(4000);
    untimedBtn.focus();
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');
    expect(live.textContent).toBe('Timer off.');
    expect(dom.doc.activeElement).toBe(untimedBtn);

    // Long idle time does not expire the round while untimed.
    vi.advanceTimersByTime(60000);
    expect(input.disabled).toBe(false);
    expect(root.querySelector('[data-ref="result"]').hidden).toBe(true);

    // Toggle timer back on: resumes with ~10s remaining and announces it.
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(timeEl.textContent).toBe('10s');
    expect(live.textContent).toBe('Timer on. 10 seconds left.');
    expect(dom.doc.activeElement).toBe(untimedBtn);

    // Toggle back off and finish typing in untimed mode.
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');
    expect(live.textContent).toBe('Timer off.');

    input.input(title);
    expect(input.disabled).toBe(true);
    expect(untimedBtn.hidden).toBe(true);
    expect(root.querySelector('[data-ref="continue"]').hidden).toBe(false);
    expect(timeEl.textContent).toBe('Off');

    root.querySelector('[data-ref="continue"]').click();
    const res = await promise;
    expect(res.result).toBe('win');
    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(res.score)).toBe(true);
  });

  it('starts Gentle mode untimed by default and supports re-enabling the doubled timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    dom = installBanishDom();

    const title = 'Pay rent'; // 14s default, 28s doubled in Gentle mode
    const promise = playTyping({ title, gentle: true });
    const root = dom.doc.body.querySelector('.game-layer');
    const untimedBtn = root.querySelector('[data-ref="untimed"]');
    const timeEl = root.querySelector('[data-ref="time"]');
    const live = root.querySelector('[data-ref="live"]');
    const input = root.querySelector('[data-ref="input"]');

    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');

    // Advancing 60s does not expire the round in Gentle untimed mode.
    vi.advanceTimersByTime(60000);
    expect(input.disabled).toBe(false);
    expect(root.querySelector('[data-ref="result"]').hidden).toBe(true);

    // Users who want a countdown in Gentle mode can turn the timer back on (28s).
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(timeEl.textContent).toBe('28s');
    expect(live.textContent).toBe('Timer on. 28 seconds left.');

    // Turn back off and complete the incantation to win.
    untimedBtn.click();
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(timeEl.textContent).toBe('Off');

    input.input(title);
    expect(untimedBtn.hidden).toBe(true);
    expect(root.querySelector('[data-ref="continue"]').hidden).toBe(false);

    root.querySelector('[data-ref="continue"]').click();
    const res = await promise;
    expect(res.result).toBe('win');
    expect(res.score).toBeGreaterThanOrEqual(0);
  });

  it('hides toggle on timeout loss and resets remaining time and toggle on Retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    dom = installBanishDom();

    const title = 'Pay rent'; // 14s
    const promise = playTyping({ title });
    const root = dom.doc.body.querySelector('.game-layer');
    const untimedBtn = root.querySelector('[data-ref="untimed"]');
    const timeEl = root.querySelector('[data-ref="time"]');
    const input = root.querySelector('[data-ref="input"]');

    // Let the timer expire.
    vi.advanceTimersByTime(14000);
    expect(input.disabled).toBe(true);
    expect(timeEl.textContent).toBe('0s');
    expect(untimedBtn.hidden).toBe(true);
    expect(root.querySelector('[data-ref="retry"]').hidden).toBe(false);

    // Retry resets the clock to full 14s and restores the untimed toggle.
    root.querySelector('[data-ref="retry"]').click();
    expect(input.disabled).toBe(false);
    expect(untimedBtn.hidden).toBe(false);
    expect(untimedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(timeEl.textContent).toBe('14s');

    // Advance 2s, complete the incantation, and verify win score.
    vi.advanceTimersByTime(2000);
    input.input(title);
    expect(untimedBtn.hidden).toBe(true);
    root.querySelector('[data-ref="continue"]').click();
    await expect(promise).resolves.toEqual({ result: 'win', score: typingScore(title, 2000) });
  });
});
