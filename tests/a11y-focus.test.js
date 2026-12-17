import { describe, it, expect, vi } from 'vitest';
import {
  captureFocusSnapshot,
  restoreFocusSnapshot,
  hasOpenModal,
} from '../src/a11y-focus.js';

/**
 * Minimal DOM tree builder for running a11y-focus tests in Vitest's Node environment.
 * Supports tag, #id, .class, [attr], [attr="val"], [attr^="val"], comma lists,
 * and whitespace descendant combinators.
 */
function createMockDom() {
  let selection = null;

  const doc = {
    activeElement: null,
    defaultView: {
      getSelection: () => selection,
    },
    createRange() {
      let startNode = null;
      let startOffset = 0;
      let endNode = null;
      let endOffset = 0;
      return {
        get startContainer() { return startNode; },
        get startOffset() { return startOffset; },
        get endContainer() { return endNode; },
        get endOffset() { return endOffset; },
        selectNodeContents(node) {
          startNode = node;
          startOffset = 0;
          endNode = node;
          endOffset = node.textContent?.length ?? 0;
        },
        setStart(node, offset) {
          startNode = node;
          startOffset = offset;
        },
        setEnd(node, offset) {
          endNode = node;
          endOffset = offset;
        },
        collapse(toStart) {
          if (toStart) {
            endNode = startNode;
            endOffset = startOffset;
          } else {
            startNode = endNode;
            startOffset = endOffset;
          }
        },
        toString() {
          if (endNode?.nodeType === 3) {
            return String(endNode.textContent ?? '').slice(0, endOffset);
          }
          return String(startNode?.textContent ?? '').slice(0, endOffset);
        },
      };
    },
  };

  function matchesCompound(el, compound) {
    let rest = compound.trim();
    if (!rest) return false;

    const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }

    // Parse #id, .class, [attr], [attr="val"], [attr^="val"]
    const tokenRegex = /#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_-]+)|\[([^=\]^]+)(?:(\^?=)"((?:\\.|[^"\\])*)")?\]/g;
    let consumed = '';
    let m;
    while ((m = tokenRegex.exec(rest)) !== null) {
      consumed += m[0];
      if (m[1]) {
        if (el.id !== m[1]) return false;
      } else if (m[2]) {
        if (!el.classList.contains(m[2])) return false;
      } else if (m[3]) {
        const attrName = m[3];
        const op = m[4];
        const expected = m[5] !== undefined ? m[5].replace(/\\(.)/g, '$1') : undefined;
        const actual = el.getAttribute(attrName);
        if (op === undefined) {
          if (actual === null) return false;
        } else if (op === '=') {
          if (actual !== expected) return false;
        } else if (op === '^=') {
          if (actual === null || !actual.startsWith(expected)) return false;
        }
      }
    }
    return consumed === rest;
  }

  function matchesSelector(el, selector) {
    const sel = selector.trim();
    if (!sel) return false;
    if (sel.includes(',')) {
      return sel.split(',').some((part) => matchesSelector(el, part));
    }
    // Split on whitespace outside brackets/quotes for descendant combinators
    const parts = [];
    let cur = '';
    let inBracket = false;
    let inQuote = false;
    for (let i = 0; i < sel.length; i++) {
      const ch = sel[i];
      if (ch === '"' && sel[i - 1] !== '\\') inQuote = !inQuote;
      else if (!inQuote && ch === '[') inBracket = true;
      else if (!inQuote && ch === ']') inBracket = false;
      if (!inBracket && !inQuote && /\s/.test(ch)) {
        if (cur) {
          parts.push(cur);
          cur = '';
        }
      } else {
        cur += ch;
      }
    }
    if (cur) parts.push(cur);

    if (!matchesCompound(el, parts[parts.length - 1])) return false;
    let ancestor = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      let matched = false;
      while (ancestor) {
        if (matchesCompound(ancestor, parts[i])) {
          matched = true;
          ancestor = ancestor.parentNode;
          break;
        }
        ancestor = ancestor.parentNode;
      }
      if (!matched) return false;
    }
    return true;
  }

  function makeTextNode(text) {
    return {
      nodeType: 3,
      textContent: text,
      length: text.length,
      parentNode: null,
    };
  }

  function makeEl(tag, attrs = {}, children = []) {
    const attrMap = new Map();
    const classes = new Set();

    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      parentNode: null,
      children: [],
      childNodes: [],
      ownerDocument: doc,
      dataset: {},
      id: '',
      name: '',
      type: '',
      value: '',
      selectionStart: 0,
      selectionEnd: 0,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        contains: (name) => classes.has(name),
      },
      get firstChild() {
        return el.childNodes[0] ?? null;
      },
      get textContent() {
        return el.childNodes.map((n) => n.textContent ?? '').join('');
      },
      getAttribute(name) {
        if (name === 'id') return el.id || null;
        if (name === 'name') return el.name || attrMap.get('name') || null;
        if (name === 'type') return el.type || attrMap.get('type') || null;
        if (name === 'value') return attrMap.has('value') ? attrMap.get('value') : (el.value || null);
        if (name === 'class') return classes.size ? [...classes].join(' ') : null;
        return attrMap.has(name) ? attrMap.get(name) : null;
      },
      setAttribute(name, value) {
        const str = String(value);
        attrMap.set(name, str);
        if (name === 'id') el.id = str;
        else if (name === 'name') el.name = str;
        else if (name === 'type') el.type = str;
        else if (name === 'value') el.value = str;
        else if (name === 'class') {
          classes.clear();
          str.split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        } else if (name.startsWith('data-')) {
          const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          el.dataset[camel] = str;
        }
      },
      matches(selector) {
        return matchesSelector(el, selector);
      },
      closest(selector) {
        let cur = el;
        while (cur) {
          if (cur.nodeType === 1 && matchesSelector(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (node) => {
          for (const child of node.children) {
            if (matchesSelector(child, selector)) out.push(child);
            walk(child);
          }
        };
        walk(el);
        return out;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] ?? null;
      },
      focus: vi.fn(() => {
        doc.activeElement = el;
      }),
      setSelectionRange: vi.fn((start, end) => {
        el.selectionStart = start;
        el.selectionEnd = end;
      }),
      scrollIntoView: vi.fn(),
      append(...nodes) {
        for (const child of nodes) {
          const node = typeof child === 'string' ? makeTextNode(child) : child;
          node.parentNode = el;
          el.childNodes.push(node);
          if (node.nodeType === 1) el.children.push(node);
        }
      },
    };

    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'selectionStart') el.selectionStart = v;
      else if (k === 'selectionEnd') el.selectionEnd = v;
      else el.setAttribute(k, v);
    }

    el.append(...children);
    return el;
  }

  function setSelection(node, offset) {
    const ranges = [];
    const r = doc.createRange();
    r.setStart(node, offset);
    r.setEnd(node, offset);
    ranges.push(r);
    selection = {
      get rangeCount() { return ranges.length; },
      anchorNode: node,
      getRangeAt: (i) => ranges[i],
      removeAllRanges: vi.fn(() => { ranges.length = 0; }),
      addRange: vi.fn((range) => { ranges.push(range); }),
      _ranges: ranges,
    };
    return selection;
  }

  return { doc, makeEl, setSelection };
}

describe('Home focus snapshot and restoration', () => {
  it('captures and restores #home-search with selection range', () => {
    const { doc, makeEl } = createMockDom();
    const search1 = makeEl('input', { id: 'home-search', value: 'exam', selectionStart: 1, selectionEnd: 3 });
    const root1 = makeEl('div', { id: 'app' }, [search1]);

    doc.activeElement = search1;
    const snap = captureFocusSnapshot(root1, 'home');
    expect(snap).toMatchObject({ view: 'home', kind: 'input', selector: '#home-search', start: 1, end: 3 });

    // Re-rendered DOM
    const search2 = makeEl('input', { id: 'home-search', value: 'exam' });
    const root2 = makeEl('div', { id: 'app' }, [search2]);
    doc.activeElement = null;

    const restored = restoreFocusSnapshot(root2, snap);
    expect(restored).toBe(search2);
    expect(doc.activeElement).toBe(search2);
    expect(search2.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(search2.setSelectionRange).toHaveBeenCalledWith(1, 3);
  });

  it('restores [data-action="filter-type"] chips and tolerates setSelectionRange errors', () => {
    const { doc, makeEl } = createMockDom();
    const chip1 = makeEl('button', { 'data-action': 'filter-type', 'data-type': 'study' });
    const root1 = makeEl('div', { id: 'app' }, [chip1]);

    doc.activeElement = chip1;
    const snap = captureFocusSnapshot(root1, 'home');

    const chip2 = makeEl('button', { 'data-action': 'filter-type', 'data-type': 'study' });
    const root2 = makeEl('div', { id: 'app' }, [chip2]);
    doc.activeElement = null;

    expect(restoreFocusSnapshot(root2, snap)).toBe(chip2);
    expect(doc.activeElement).toBe(chip2);

    // Ensure throwing setSelectionRange does not crash restoration
    const search = makeEl('input', { id: 'home-search', selectionStart: 0, selectionEnd: 2 });
    search.setSelectionRange = vi.fn(() => { throw new Error('InvalidStateError'); });
    const root3 = makeEl('div', { id: 'app' }, [search]);
    doc.activeElement = search;
    const searchSnap = captureFocusSnapshot(root3, 'home');
    expect(() => restoreFocusSnapshot(root3, searchSnap)).not.toThrow();
    expect(doc.activeElement).toBe(search);
  });
});

describe('Board focus snapshot and restoration', () => {
  it('captures and restores board-menu, board-move, and falls back to board-menu when move option disappears', () => {
    const { doc, makeEl } = createMockDom();
    const moveBtn1 = makeEl('button', { 'data-action': 'board-move', 'data-id': 'r1', 'data-to': 'Haunting' });
    const root1 = makeEl('div', { id: 'app' }, [moveBtn1]);

    doc.activeElement = moveBtn1;
    const snap = captureFocusSnapshot(root1, 'board');
    expect(snap.selector).toBe('[data-action="board-move"][data-id="r1"][data-to="Haunting"]');

    // When target still exists
    const moveBtn2 = makeEl('button', { 'data-action': 'board-move', 'data-id': 'r1', 'data-to': 'Haunting' });
    const root2 = makeEl('div', { id: 'app' }, [moveBtn2]);
    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, snap)).toBe(moveBtn2);
    expect(doc.activeElement).toBe(moveBtn2);

    // When board-move option is gone, falls back to board-menu for the same card
    const menuBtn = makeEl('button', { 'data-action': 'board-menu', 'data-id': 'r1' });
    const root3 = makeEl('div', { id: 'app' }, [menuBtn]);
    doc.activeElement = null;
    expect(restoreFocusSnapshot(root3, snap)).toBe(menuBtn);
    expect(doc.activeElement).toBe(menuBtn);
  });
});

describe('Calendar focus snapshot and restoration', () => {
  it('captures and restores navigation buttons, showBanished switch, and active day cells', () => {
    const { doc, makeEl } = createMockDom();
    const prev = makeEl('button', { 'data-action': 'cal-prev' });
    const today = makeEl('button', { 'data-action': 'cal-today' });
    const next = makeEl('button', { 'data-action': 'cal-next' });
    const toggle = makeEl('input', { type: 'checkbox', 'data-setting': 'showBanished' });
    const futureDate = makeEl('button', { class: 'cal-date', 'data-day': '2026-12-20', tabindex: '0' });
    const pastSpan = makeEl('span', { class: 'cal-date', tabindex: '0' });
    const pastCell = makeEl('div', { class: 'cal-day', 'data-day': '2026-12-01' }, [pastSpan]);
    const root = makeEl('div', { id: 'app' }, [prev, today, next, toggle, futureDate, pastCell]);

    for (const el of [prev, today, next, toggle, futureDate, pastSpan]) {
      doc.activeElement = el;
      const snap = captureFocusSnapshot(root, 'calendar');
      expect(snap).not.toBeNull();
      doc.activeElement = null;
      const restored = restoreFocusSnapshot(root, snap);
      expect(restored).toBe(el);
      expect(doc.activeElement).toBe(el);
    }
  });

  it('restores button.cal-item and button.cal-more, falling back to the day cell when missing', () => {
    const { doc, makeEl } = createMockDom();
    const dateBtn1 = makeEl('button', { class: 'cal-date', 'data-day': '2026-12-20', tabindex: '0' });
    const itemBtn1 = makeEl('button', { class: 'cal-item', 'data-action': 'edit', 'data-id': 'ghost-1', tabindex: '0' });
    const moreBtn1 = makeEl('button', { class: 'cal-more', 'data-action': 'cal-more', 'data-day': '2026-12-20', tabindex: '0' });
    const cell1 = makeEl('div', { class: 'cal-day', 'data-day': '2026-12-20' }, [dateBtn1, itemBtn1, moreBtn1]);
    const root1 = makeEl('div', { id: 'app' }, [cell1]);

    // Capture cal-item and cal-more
    doc.activeElement = itemBtn1;
    const itemSnap = captureFocusSnapshot(root1, 'calendar');
    doc.activeElement = moreBtn1;
    const moreSnap = captureFocusSnapshot(root1, 'calendar');

    // Exact match after re-render
    const dateBtn2 = makeEl('button', { class: 'cal-date', 'data-day': '2026-12-20', tabindex: '0' });
    const itemBtn2 = makeEl('button', { class: 'cal-item', 'data-action': 'edit', 'data-id': 'ghost-1', tabindex: '0' });
    const moreBtn2 = makeEl('button', { class: 'cal-more', 'data-action': 'cal-more', 'data-day': '2026-12-20', tabindex: '0' });
    const cell2 = makeEl('div', { class: 'cal-day', 'data-day': '2026-12-20' }, [dateBtn2, itemBtn2, moreBtn2]);
    const root2 = makeEl('div', { id: 'app' }, [cell2]);

    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, itemSnap)).toBe(itemBtn2);
    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, moreSnap)).toBe(moreBtn2);

    // When both cal-item and cal-more are gone, both fall back to the day's cal-date button
    const dateBtn3 = makeEl('button', { class: 'cal-date', 'data-day': '2026-12-20', tabindex: '0' });
    const cell3 = makeEl('div', { class: 'cal-day', 'data-day': '2026-12-20' }, [dateBtn3]);
    const root3 = makeEl('div', { id: 'app' }, [cell3]);

    doc.activeElement = null;
    expect(restoreFocusSnapshot(root3, itemSnap)).toBe(dateBtn3);
    expect(doc.activeElement).toBe(dateBtn3);

    doc.activeElement = null;
    expect(restoreFocusSnapshot(root3, moreSnap)).toBe(dateBtn3);
    expect(doc.activeElement).toBe(dateBtn3);
  });
});

describe('Grimoire (Pages) focus snapshot and restoration', () => {
  it('captures and restores #pg-title value + selection, .pg-text caret, and .pg-solid blocks', () => {
    const { doc, makeEl, setSelection } = createMockDom();
    const title1 = makeEl('input', { id: 'pg-title', value: 'Draft Title', selectionStart: 2, selectionEnd: 5 });
    const text1 = makeEl('span', { class: 'pg-text', 'data-block': 'b1', contenteditable: 'true' }, ['Hello world']);
    const solid1 = makeEl('div', { class: 'pg-solid', 'data-block': 'b2', tabindex: '0' });
    const blocks1 = makeEl('div', { class: 'pg-blocks' }, [text1, solid1]);
    const root1 = makeEl('div', { id: 'app' }, [title1, blocks1]);

    // #pg-title
    doc.activeElement = title1;
    const titleSnap = captureFocusSnapshot(root1, 'pages');
    const title2 = makeEl('input', { id: 'pg-title', value: 'Saved Title' });
    const text2 = makeEl('span', { class: 'pg-text', 'data-block': 'b1', contenteditable: 'true' }, ['Hello world']);
    const solid2 = makeEl('div', { class: 'pg-solid', 'data-block': 'b2', tabindex: '0' });
    const blocks2 = makeEl('div', { class: 'pg-blocks' }, [text2, solid2]);
    const root2 = makeEl('div', { id: 'app' }, [title2, blocks2]);

    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, titleSnap)).toBe(title2);
    expect(title2.value).toBe('Draft Title');
    expect(title2.setSelectionRange).toHaveBeenCalledWith(2, 5);

    // .pg-text caret offset
    doc.activeElement = text1;
    const sel = setSelection(text1.firstChild, 5);
    const textSnap = captureFocusSnapshot(root1, 'pages');
    expect(textSnap).toEqual({ view: 'pages', kind: 'contenteditable', block: 'b1', offset: 5 });

    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, textSnap)).toBe(text2);
    expect(doc.activeElement).toBe(text2);
    expect(sel.removeAllRanges).toHaveBeenCalled();
    expect(sel.addRange).toHaveBeenCalled();
    expect(sel._ranges[0].startOffset).toBe(5);

    // .pg-solid
    doc.activeElement = solid1;
    const solidSnap = captureFocusSnapshot(root1, 'pages');
    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, solidSnap)).toBe(solid2);
    expect(doc.activeElement).toBe(solid2);
  });

  it('captures and restores input.pg-check[data-block], input[name="pg-icon"][value], #pg-parent, and button[data-action^="pg-"]', () => {
    const { doc, makeEl } = createMockDom();
    const check = makeEl('input', { type: 'checkbox', class: 'pg-check', 'data-block': 'todo-1' });
    const iconGhost = makeEl('input', { type: 'radio', name: 'pg-icon', value: '👻' });
    const iconWeb = makeEl('input', { type: 'radio', name: 'pg-icon', value: '🕸️' });
    const parentSelect = makeEl('select', { id: 'pg-parent' });
    const moveUp = makeEl('button', { 'data-action': 'pg-move', 'data-block': 'todo-1', 'data-dir': 'up' });
    const openPage = makeEl('button', { 'data-action': 'pg-open', 'data-page': 'p-42' });
    const root = makeEl('div', { id: 'app' }, [check, iconGhost, iconWeb, parentSelect, moveUp, openPage]);

    for (const el of [check, iconGhost, iconWeb, parentSelect, moveUp, openPage]) {
      doc.activeElement = el;
      const snap = captureFocusSnapshot(root, 'pages');
      expect(snap).not.toBeNull();
      doc.activeElement = null;
      const restored = restoreFocusSnapshot(root, snap);
      expect(restored).toBe(el);
      expect(doc.activeElement).toBe(el);
    }
  });
});

describe('Settings focus snapshot, fallbacks, and modal precedence', () => {
  it('captures and restores tt buttons and ask-notify (falling back to #view-title when removed)', () => {
    const { doc, makeEl } = createMockDom();
    const viewTitle1 = makeEl('h1', { id: 'view-title', tabindex: '-1' });
    const ttBtn1 = makeEl('button', { 'data-action': 'tt', 'data-ms': '600000' });
    const resetBtn1 = makeEl('button', { 'data-action': 'tt', 'data-ms': '0' });
    const allowBtn1 = makeEl('button', { 'data-action': 'ask-notify' });
    const root1 = makeEl('div', { id: 'app' }, [viewTitle1, ttBtn1, resetBtn1, allowBtn1]);

    // tt +10 min and Reset
    for (const btn of [ttBtn1, resetBtn1]) {
      doc.activeElement = btn;
      const snap = captureFocusSnapshot(root1, 'settings');
      doc.activeElement = null;
      expect(restoreFocusSnapshot(root1, snap, '#view-title')).toBe(btn);
      expect(doc.activeElement).toBe(btn);
    }

    // ask-notify when permission remains default (button still present)
    doc.activeElement = allowBtn1;
    const askSnap = captureFocusSnapshot(root1, 'settings');
    doc.activeElement = null;
    expect(restoreFocusSnapshot(root1, askSnap, '#view-title')).toBe(allowBtn1);

    // ask-notify when permission becomes granted/denied (button removed -> #view-title fallback)
    const viewTitle2 = makeEl('h1', { id: 'view-title', tabindex: '-1' });
    const root2 = makeEl('div', { id: 'app' }, [viewTitle2]);
    doc.activeElement = null;
    expect(restoreFocusSnapshot(root2, askSnap, '#view-title')).toBe(viewTitle2);
    expect(doc.activeElement).toBe(viewTitle2);
  });

  it('supports null snapshot with explicit fallbackSelector (e.g. #ob-title after clear)', () => {
    const { doc, makeEl } = createMockDom();
    const obTitle = makeEl('h1', { id: 'ob-title', tabindex: '-1' });
    const root = makeEl('div', { id: 'app' }, [obTitle]);

    expect(restoreFocusSnapshot(root, null, '#ob-title')).toBe(obTitle);
    expect(doc.activeElement).toBe(obTitle);
  });

  it('skips focus restoration whenever .overlay, #summon-form, or .import-dialog is open', () => {
    const { doc, makeEl } = createMockDom();
    const ttBtn = makeEl('button', { 'data-action': 'tt', 'data-ms': '3600000' });
    const root0 = makeEl('div', { id: 'app' }, [ttBtn]);
    doc.activeElement = ttBtn;
    const snap = captureFocusSnapshot(root0, 'settings');

    const modalSpecs = [
      ['div', { class: 'overlay' }],
      ['form', { id: 'summon-form' }],
      ['div', { class: 'sheet import-dialog' }],
    ];

    for (const [tag, attrs] of modalSpecs) {
      const modal = makeEl(tag, attrs);
      const modalBtn = makeEl('button', { 'data-action': 'exorcise' });
      const targetBtn = makeEl('button', { 'data-action': 'tt', 'data-ms': '3600000' });
      const root = makeEl('div', { id: 'app' }, [targetBtn, modal, modalBtn]);

      doc.activeElement = modalBtn;
      expect(hasOpenModal(root)).toBe(true);
      expect(restoreFocusSnapshot(root, snap, '#view-title')).toBeNull();
      expect(doc.activeElement).toBe(modalBtn);
    }
  });

  it('returns null when activeElement is outside root', () => {
    const { doc, makeEl } = createMockDom();
    const outside = makeEl('button', { 'data-action': 'cal-prev' });
    const root = makeEl('div', { id: 'app' }, []);
    doc.activeElement = outside;

    expect(captureFocusSnapshot(root, 'calendar')).toBeNull();
  });
});
