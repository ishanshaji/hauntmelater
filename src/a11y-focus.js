// Shared focus snapshot and restoration helper across views (WCAG 2.2 SC 2.4.3, G59).

const MODAL_SELECTOR = '.overlay, #summon-form, .import-dialog';

function cssEscape(value) {
  const str = String(value);
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(str);
  }
  return str.replace(/["\\]/g, '\\$&');
}

function getDoc(root) {
  return root?.ownerDocument || (typeof document !== 'undefined' ? document : null);
}

function getAttr(el, name) {
  if (!el) return null;
  if (typeof el.getAttribute === 'function') return el.getAttribute(name);
  return null;
}

function dataAttr(el, camel, attrName) {
  const val = el?.dataset?.[camel];
  if (val !== undefined && val !== '') return String(val);
  const raw = getAttr(el, `data-${attrName}`);
  return raw !== null && raw !== '' ? raw : '';
}

function matchesSelector(el, selector) {
  if (!el || typeof el.matches !== 'function') return false;
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

/**
 * Returns true when a modal dialog (`.overlay`, `#summon-form`, or `.import-dialog`)
 * is currently rendered in `root` or its document.
 *
 * @param {ParentNode | null} root
 * @returns {boolean}
 */
export function hasOpenModal(root) {
  if (!root) return false;
  if (typeof root.querySelector === 'function' && root.querySelector(MODAL_SELECTOR)) return true;
  const doc = getDoc(root);
  if (doc && doc !== root && typeof doc.querySelector === 'function' && doc.querySelector(MODAL_SELECTOR)) {
    return true;
  }
  return false;
}

/** Safely measures the caret end offset inside a contenteditable element. */
function measureCaretOffset(el) {
  try {
    const doc = getDoc(el);
    const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const sel = win?.getSelection?.();
    if (!sel?.rangeCount) return Infinity;
    if (typeof el.contains === 'function' && !el.contains(sel.anchorNode)) return Infinity;
    const range = sel.getRangeAt(0);
    if (!range || typeof doc?.createRange !== 'function') return Infinity;
    const pre = doc.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.endContainer, range.endOffset);
    return pre.toString().length;
  } catch {
    return Infinity;
  }
}

/** Focuses a contenteditable element and safely restores a collapsed caret offset. */
function restoreCaret(el, offset) {
  el.focus?.({ preventScroll: true });
  try {
    const doc = getDoc(el);
    const win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const sel = win?.getSelection?.();
    if (!sel || typeof doc?.createRange !== 'function') return;
    const range = doc.createRange();
    const text = el.firstChild;
    if (text?.nodeType === 3) {
      const len = typeof text.length === 'number' ? text.length : String(text.textContent ?? '').length;
      const clamped = Number.isFinite(offset) ? Math.max(0, Math.min(len, offset)) : len;
      range.setStart(text, clamped);
    } else {
      range.setStart(el, 0);
    }
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    el.scrollIntoView?.({ block: 'nearest' });
  } catch {
    /* ignore selection errors in edge cases or minimal DOM stubs */
  }
}

function captureHome(el) {
  if (el.id === 'home-search') {
    return {
      view: 'home',
      kind: 'input',
      selector: '#home-search',
      start: el.selectionStart,
      end: el.selectionEnd,
    };
  }
  const action = dataAttr(el, 'action', 'action');
  if (action === 'filter-type') {
    const type = dataAttr(el, 'type', 'type');
    if (type) {
      return {
        view: 'home',
        kind: 'element',
        selector: `[data-action="filter-type"][data-type="${cssEscape(type)}"]`,
      };
    }
  }
  if (el.id === 'main-summon') {
    return { view: 'home', kind: 'element', selector: '#main-summon' };
  }
  if (action) {
    const id = dataAttr(el, 'id', 'id');
    const type = dataAttr(el, 'type', 'type');
    const opt = dataAttr(el, 'opt', 'opt');
    let selector = `[data-action="${cssEscape(action)}"]`;
    if (id) selector += `[data-id="${cssEscape(id)}"]`;
    if (type) selector += `[data-type="${cssEscape(type)}"]`;
    if (opt) selector += `[data-opt="${cssEscape(opt)}"]`;
    const fallbacks = [];
    if (action === 'snooze' && id) {
      fallbacks.push(`[data-action="snooze-menu"][data-id="${cssEscape(id)}"]`);
    }
    return { view: 'home', kind: 'element', selector, fallbacks };
  }
  return null;
}

function captureBoard(el) {
  const action = dataAttr(el, 'action', 'action');
  if (!action) return null;
  const id = dataAttr(el, 'id', 'id');
  const to = dataAttr(el, 'to', 'to');
  let selector = `[data-action="${cssEscape(action)}"]`;
  if (id) selector += `[data-id="${cssEscape(id)}"]`;
  if (to) selector += `[data-to="${cssEscape(to)}"]`;
  const fallbacks = [];
  if (to && id) {
    fallbacks.push(`[data-action="board-menu"][data-id="${cssEscape(id)}"]`);
  }
  return { view: 'board', kind: 'element', selector, fallbacks };
}

function calendarDayFallbacks(day) {
  const fallbacks = [];
  if (day) {
    const escaped = cssEscape(day);
    fallbacks.push(
      `.cal-day[data-day="${escaped}"] button.cal-date`,
      `.cal-day[data-day="${escaped}"] span.cal-date[tabindex="0"]`,
    );
  }
  fallbacks.push(
    '.cal-day button.cal-date[tabindex="0"]',
    '.cal-day span.cal-date[tabindex="0"]',
  );
  return fallbacks;
}

function captureCalendar(el) {
  const action = dataAttr(el, 'action', 'action');
  if (action === 'cal-prev' || action === 'cal-next' || action === 'cal-today') {
    return {
      view: 'calendar',
      kind: 'element',
      selector: `button[data-action="${cssEscape(action)}"]`,
    };
  }
  const setting = dataAttr(el, 'setting', 'setting');
  if (setting === 'showBanished' || matchesSelector(el, 'input[data-setting="showBanished"]')) {
    return {
      view: 'calendar',
      kind: 'element',
      selector: 'input[data-setting="showBanished"]',
    };
  }
  if (matchesSelector(el, 'button.cal-date[data-day]')) {
    const day = dataAttr(el, 'day', 'day');
    if (day) {
      return {
        view: 'calendar',
        kind: 'element',
        selector: `button.cal-date[data-day="${cssEscape(day)}"]`,
        fallbacks: calendarDayFallbacks(day),
      };
    }
  }
  if (matchesSelector(el, 'span.cal-date[tabindex="0"]')) {
    const cell = el.closest?.('.cal-day[data-day]');
    const day = dataAttr(cell, 'day', 'day');
    if (day) {
      return {
        view: 'calendar',
        kind: 'element',
        selector: `.cal-day[data-day="${cssEscape(day)}"] span.cal-date[tabindex="0"]`,
        fallbacks: calendarDayFallbacks(day),
      };
    }
  }
  if (matchesSelector(el, 'button.cal-item[data-id]')) {
    const id = dataAttr(el, 'id', 'id');
    const cell = el.closest?.('.cal-day[data-day]');
    const day = dataAttr(cell, 'day', 'day');
    if (id) {
      return {
        view: 'calendar',
        kind: 'element',
        selector: `button.cal-item[data-id="${cssEscape(id)}"]`,
        fallbacks: calendarDayFallbacks(day),
      };
    }
  }
  if (matchesSelector(el, 'button.cal-more[data-day]')) {
    const day = dataAttr(el, 'day', 'day');
    if (day) {
      return {
        view: 'calendar',
        kind: 'element',
        selector: `button.cal-more[data-day="${cssEscape(day)}"]`,
        fallbacks: calendarDayFallbacks(day),
      };
    }
  }
  return null;
}

function capturePages(el) {
  if (el.id === 'pg-title') {
    return {
      view: 'pages',
      kind: 'title',
      selector: '#pg-title',
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd,
    };
  }
  if (matchesSelector(el, '.pg-text')) {
    const block = dataAttr(el, 'block', 'block');
    if (block) {
      return {
        view: 'pages',
        kind: 'contenteditable',
        block,
        offset: measureCaretOffset(el),
      };
    }
  }
  if (matchesSelector(el, '.pg-solid')) {
    const block = dataAttr(el, 'block', 'block');
    if (block) {
      const escaped = cssEscape(block);
      return {
        view: 'pages',
        kind: 'element',
        selector: `.pg-blocks .pg-solid[data-block="${escaped}"]`,
        fallbacks: [`.pg-solid[data-block="${escaped}"]`],
      };
    }
  }
  if (matchesSelector(el, 'input.pg-check[data-block]')) {
    const block = dataAttr(el, 'block', 'block');
    if (block) {
      const escaped = cssEscape(block);
      return {
        view: 'pages',
        kind: 'element',
        selector: `input.pg-check[data-block="${escaped}"]`,
        fallbacks: [
          `.pg-solid[data-block="${escaped}"]`,
          `.pg-text[data-block="${escaped}"]`,
        ],
      };
    }
  }
  if (matchesSelector(el, 'input[name="pg-icon"][value]') || (el.tagName?.toUpperCase() === 'INPUT' && (el.name === 'pg-icon' || getAttr(el, 'name') === 'pg-icon'))) {
    const val = el.value ?? getAttr(el, 'value') ?? '';
    if (val !== '') {
      return {
        view: 'pages',
        kind: 'element',
        selector: `input[name="pg-icon"][value="${cssEscape(val)}"]`,
      };
    }
  }
  if (el.id === 'pg-parent') {
    return { view: 'pages', kind: 'element', selector: '#pg-parent' };
  }
  if (matchesSelector(el, 'button[data-action^="pg-"]')) {
    const action = dataAttr(el, 'action', 'action');
    const attr = (camel, name) => {
      const v = dataAttr(el, camel, name);
      return v ? `[data-${name}="${cssEscape(v)}"]` : '';
    };
    return {
      view: 'pages',
      kind: 'element',
      selector: `button[data-action="${cssEscape(action)}"]${attr('page', 'page')}${attr('block', 'block')}${attr('dir', 'dir')}`,
    };
  }
  return null;
}

function captureSettings(el) {
  const action = dataAttr(el, 'action', 'action');
  if (action === 'tt') {
    const ms = el.dataset?.ms ?? getAttr(el, 'data-ms') ?? '';
    return {
      view: 'settings',
      kind: 'element',
      selector: `button[data-action="tt"][data-ms="${cssEscape(ms)}"]`,
    };
  }
  if (action === 'ask-notify') {
    return {
      view: 'settings',
      kind: 'element',
      selector: 'button[data-action="ask-notify"]',
    };
  }
  if (action) {
    const game = dataAttr(el, 'game', 'game');
    let selector = `button[data-action="${cssEscape(action)}"]`;
    if (game) selector += `[data-game="${cssEscape(game)}"]`;
    return { view: 'settings', kind: 'element', selector };
  }
  const setting = dataAttr(el, 'setting', 'setting');
  if (setting) {
    return {
      view: 'settings',
      kind: 'element',
      selector: `input[data-setting="${cssEscape(setting)}"]`,
    };
  }
  if (el.tagName?.toUpperCase() === 'INPUT' && (el.type === 'radio' || getAttr(el, 'type') === 'radio')) {
    const name = el.name || getAttr(el, 'name') || '';
    const val = el.value ?? getAttr(el, 'value') ?? '';
    if (name && val !== '') {
      return {
        view: 'settings',
        kind: 'element',
        selector: `input[name="${cssEscape(name)}"][value="${cssEscape(val)}"]`,
      };
    }
  }
  if (el.id) {
    return { view: 'settings', kind: 'element', selector: `#${cssEscape(el.id)}` };
  }
  return null;
}

/**
 * Captures a serializable focus snapshot for the currently focused element inside `root`
 * for the active `view`, or `null` when focus is outside `root` or untracked.
 *
 * @param {ParentNode | null} root
 * @param {string} view
 * @returns {object | null}
 */
export function captureFocusSnapshot(root, view) {
  if (!root) return null;
  const doc = getDoc(root);
  const el = doc?.activeElement ?? null;
  if (!el) return null;
  if (typeof root.contains === 'function' && !root.contains(el)) return null;

  switch (view) {
    case 'home': return captureHome(el);
    case 'board': return captureBoard(el);
    case 'calendar': return captureCalendar(el);
    case 'pages': return capturePages(el);
    case 'settings': return captureSettings(el);
    default: return null;
  }
}

function queryFirst(root, selectors) {
  if (!root || typeof root.querySelector !== 'function') return null;
  for (const sel of selectors) {
    if (!sel) continue;
    try {
      const found = root.querySelector(sel);
      if (found) return found;
    } catch {
      /* ignore invalid selector */
    }
  }
  return null;
}

/**
 * Restores focus from `snapshot` inside `root`, falling back to snapshot fallbacks
 * and finally `fallbackSelector` when the original element is no longer rendered.
 * Skips restoration when any modal dialog (`.overlay`, `#summon-form`, `.import-dialog`) is open.
 *
 * @param {ParentNode | null} root
 * @param {object | null} snapshot
 * @param {string | null} [fallbackSelector]
 * @returns {HTMLElement | null} the focused element, or null if restoration was skipped/unmatched
 */
export function restoreFocusSnapshot(root, snapshot, fallbackSelector = null) {
  if (!root || typeof root.querySelector !== 'function') return null;
  if (hasOpenModal(root)) return null;

  if (snapshot) {
    if (snapshot.kind === 'title') {
      const input = queryFirst(root, [snapshot.selector]);
      if (input) {
        if (snapshot.value !== undefined) input.value = snapshot.value;
        input.focus?.({ preventScroll: true });
        if (typeof snapshot.start === 'number' && typeof snapshot.end === 'number') {
          try { input.setSelectionRange?.(snapshot.start, snapshot.end); } catch { /* ignore */ }
        }
        return input;
      }
    } else if (snapshot.kind === 'input') {
      const input = queryFirst(root, [snapshot.selector]);
      if (input) {
        input.focus?.({ preventScroll: true });
        if (typeof snapshot.start === 'number' && typeof snapshot.end === 'number') {
          try { input.setSelectionRange?.(snapshot.start, snapshot.end); } catch { /* ignore */ }
        }
        return input;
      }
    } else if (snapshot.kind === 'contenteditable') {
      const escaped = cssEscape(snapshot.block);
      const editable = queryFirst(root, [
        `.pg-blocks .pg-text[data-block="${escaped}"]`,
        `.pg-text[data-block="${escaped}"]`,
      ]);
      if (editable) {
        restoreCaret(editable, snapshot.offset);
        return editable;
      }
      const solid = queryFirst(root, [
        `.pg-blocks .pg-solid[data-block="${escaped}"]`,
        `.pg-solid[data-block="${escaped}"]`,
      ]);
      if (solid) {
        solid.focus?.({ preventScroll: true });
        return solid;
      }
    } else if (snapshot.selector) {
      const target = queryFirst(root, [snapshot.selector]);
      if (target) {
        target.focus?.({ preventScroll: true });
        return target;
      }
    }

    if (Array.isArray(snapshot.fallbacks) && snapshot.fallbacks.length) {
      const fallback = queryFirst(root, snapshot.fallbacks);
      if (fallback) {
        fallback.focus?.({ preventScroll: true });
        return fallback;
      }
    }
  }

  if (fallbackSelector) {
    const fallback = queryFirst(root, [fallbackSelector]);
    if (fallback) {
      fallback.focus?.({ preventScroll: true });
      return fallback;
    }
  }

  return null;
}
