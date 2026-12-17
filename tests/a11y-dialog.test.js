import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FOCUSABLE_SELECTOR,
  getFocusableElements,
  trapFocusKeydown,
  toggleDisclosure,
  closeActiveDisclosureOnEscape,
} from '../src/a11y-dialog.js';

/**
 * Minimal DOM tree builder for running a11y-dialog tests in Vitest's Node environment.
 */
function createMockDom() {
  const byId = new Map();
  const doc = {
    activeElement: null,
    defaultView: {
      getComputedStyle: (el) => el._style,
    },
    getElementById: (id) => byId.get(id) ?? null,
  };

  function matchesSimple(el, selector) {
    const sel = selector.trim();
    if (!sel) return false;
    if (sel.includes(',')) {
      return sel.split(',').some((part) => matchesSimple(el, part));
    }
    if (sel === ':disabled') return Boolean(el.disabled);
    if (sel === '[hidden]') return Boolean(el.hidden);
    if (sel === '[inert]') return Boolean(el.inert);
    if (sel === 'fieldset[disabled]') return el.tagName === 'FIELDSET' && Boolean(el.disabled);
    if (sel.startsWith('#')) return el.id === sel.slice(1);

    // Parse tag + [attr] / [attr="val"] / :not(...)
    let rest = sel;
    const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }

    // Handle :not(...) clauses
    const notRegex = /:not\(([^)]+)\)/g;
    let m;
    while ((m = notRegex.exec(rest)) !== null) {
      if (matchesSimple(el, m[1])) return false;
    }
    rest = rest.replace(notRegex, '');

    // Handle [attr] and [attr="value"]
    const attrRegex = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
    while ((m = attrRegex.exec(rest)) !== null) {
      const [, name, expected] = m;
      const val = el.getAttribute(name);
      if (expected === undefined) {
        if (val === null) return false;
      } else if (val !== expected) {
        return false;
      }
    }
    return true;
  }

  function makeEl(tag, attrs = {}, children = []) {
    const attrMap = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      parentNode: null,
      children: [],
      ownerDocument: doc,
      dataset: {},
      disabled: false,
      hidden: false,
      inert: false,
      checked: false,
      name: '',
      type: '',
      id: '',
      form: null,
      _rects: [{ width: 100, height: 30 }],
      _style: { display: 'block', visibility: 'visible' },
      getAttribute(name) {
        if (name === 'disabled') return el.disabled ? '' : null;
        if (name === 'hidden') return el.hidden ? '' : null;
        if (name === 'inert') return el.inert ? '' : null;
        if (name === 'type') return el.type || attrMap.get('type') || null;
        if (name === 'id') return el.id || null;
        return attrMap.has(name) ? attrMap.get(name) : null;
      },
      setAttribute(name, value) {
        const str = String(value);
        attrMap.set(name, str);
        if (name === 'id') {
          el.id = str;
          byId.set(str, el);
        } else if (name === 'disabled') {
          el.disabled = true;
        } else if (name === 'hidden') {
          el.hidden = true;
        } else if (name === 'inert') {
          el.inert = true;
        } else if (name === 'type') {
          el.type = str;
        } else if (name === 'name') {
          el.name = str;
        } else if (name.startsWith('data-')) {
          const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          el.dataset[camel] = str;
        }
      },
      matches(selector) {
        return matchesSimple(el, selector);
      },
      closest(selector) {
        let cur = el;
        while (cur) {
          if (matchesSimple(cur, selector)) return cur;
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
            if (matchesSimple(child, selector)) out.push(child);
            walk(child);
          }
        };
        walk(el);
        return out;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] ?? null;
      },
      getClientRects() {
        return el._rects;
      },
      focus: vi.fn(() => {
        doc.activeElement = el;
      }),
      append(...nodes) {
        for (const child of nodes) {
          child.parentNode = el;
          el.children.push(child);
          if (el.tagName === 'FORM') {
            assignForm(child, el);
          }
        }
      },
    };

    function assignForm(node, form) {
      if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(node.tagName)) {
        node.form = form;
      }
      for (const c of node.children) assignForm(c, form);
    }

    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'disabled') el.disabled = Boolean(v);
      else if (k === 'hidden') el.hidden = Boolean(v);
      else if (k === 'inert') el.inert = Boolean(v);
      else if (k === 'checked') el.checked = Boolean(v);
      else if (k === 'rects') el._rects = v;
      else if (k === 'style') el._style = { ...el._style, ...v };
      else el.setAttribute(k, v);
    }

    el.append(...children);
    return el;
  }

  return { doc, makeEl };
}

function makeKeyEvent(key, { shiftKey = false } = {}) {
  return {
    key,
    shiftKey,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

describe('getFocusableElements', () => {
  it('returns all enabled visible controls including select, textarea, link, and tabindex=0 in DOM order', () => {
    const { makeEl } = createMockDom();
    const title = makeEl('input', { name: 'title' });
    const preset = makeEl('button', { type: 'button' });
    const radio1 = makeEl('input', { type: 'radio', name: 'type', checked: false });
    const radio2 = makeEl('input', { type: 'radio', name: 'type', checked: true });
    const select = makeEl('select', { name: 'recurrence' });
    const note = makeEl('textarea', { name: 'note' });
    const link = makeEl('a', { href: '#help' });
    const custom = makeEl('div', { tabindex: '0' });
    const submit = makeEl('button', { type: 'submit' });

    const form = makeEl('form', { id: 'summon-form' }, [
      title, preset, radio1, radio2, select, note, link, custom, submit,
    ]);
    const dialog = makeEl('div', { role: 'dialog', 'aria-modal': 'true' }, [form]);

    expect(FOCUSABLE_SELECTOR).toContain('select:not([disabled])');
    expect(getFocusableElements(dialog)).toEqual([
      title, preset, radio2, select, note, link, custom, submit,
    ]);
  });

  it('excludes disabled, hidden, inert, zero-rect, negative tabindex, and hidden-input elements', () => {
    const { makeEl } = createMockDom();
    const visibleBtn = makeEl('button');
    const disabledBtn = makeEl('button', { disabled: true });
    const negTabBtn = makeEl('button', { tabindex: '-1' });
    const hiddenInput = makeEl('input', { type: 'hidden' });
    const hiddenWrap = makeEl('div', { hidden: true }, [makeEl('button')]);
    const inertWrap = makeEl('div', { inert: true }, [makeEl('input')]);
    const disabledFieldset = makeEl('fieldset', { disabled: true }, [makeEl('select')]);
    const zeroRectBtn = makeEl('button', { rects: [] });
    const hiddenVisBtn = makeEl('button', { style: { visibility: 'hidden' } });
    const displayNoneBtn = makeEl('button', { style: { display: 'none' } });

    const root = makeEl('div', {}, [
      visibleBtn,
      disabledBtn,
      negTabBtn,
      hiddenInput,
      hiddenWrap,
      inertWrap,
      disabledFieldset,
      zeroRectBtn,
      hiddenVisBtn,
      displayNoneBtn,
    ]);

    expect(getFocusableElements(root)).toEqual([visibleBtn]);
  });

  it('keeps the active or first radio in an unchecked radio group', () => {
    const { doc, makeEl } = createMockDom();
    const r1 = makeEl('input', { type: 'radio', name: 'choice' });
    const r2 = makeEl('input', { type: 'radio', name: 'choice' });
    const root = makeEl('form', {}, [r1, r2]);

    expect(getFocusableElements(root)).toEqual([r1]);

    doc.activeElement = r2;
    expect(getFocusableElements(root)).toEqual([r2]);
  });
});

describe('trapFocusKeydown', () => {
  it('wraps Tab from last to first and Shift+Tab from first to last', () => {
    const { doc, makeEl } = createMockDom();
    const first = makeEl('input', { name: 'title' });
    const middle = makeEl('select', { name: 'recurrence' });
    const last = makeEl('button', { type: 'submit' });
    const dialog = makeEl('div', { role: 'dialog' }, [first, middle, last]);

    // Forward Tab on last wraps to first
    doc.activeElement = last;
    const e1 = makeKeyEvent('Tab');
    expect(trapFocusKeydown(e1, dialog)).toBe(true);
    expect(e1.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(first);

    // Shift+Tab on first wraps to last
    const e2 = makeKeyEvent('Tab', { shiftKey: true });
    expect(trapFocusKeydown(e2, dialog)).toBe(true);
    expect(e2.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(last);

    // Tab on middle lets browser move focus naturally
    doc.activeElement = middle;
    const e3 = makeKeyEvent('Tab');
    expect(trapFocusKeydown(e3, dialog)).toBe(false);
    expect(e3.defaultPrevented).toBe(false);
  });

  it('pulls focus back inside when activeElement is outside or on the dialog root', () => {
    const { doc, makeEl } = createMockDom();
    const outside = makeEl('button');
    const first = makeEl('button');
    const last = makeEl('button');
    const dialog = makeEl('div', { role: 'dialog', tabindex: '-1' }, [first, last]);

    doc.activeElement = outside;
    const e1 = makeKeyEvent('Tab');
    expect(trapFocusKeydown(e1, dialog)).toBe(true);
    expect(e1.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(first);

    doc.activeElement = dialog;
    const e2 = makeKeyEvent('Tab', { shiftKey: true });
    expect(trapFocusKeydown(e2, dialog)).toBe(true);
    expect(e2.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(last);
  });

  it('prevents Tab from escaping an empty dialog and ignores non-Tab keys', () => {
    const { makeEl } = createMockDom();
    const empty = makeEl('div', { role: 'dialog' });

    const tabEvt = makeKeyEvent('Tab');
    expect(trapFocusKeydown(tabEvt, empty)).toBe(true);
    expect(tabEvt.defaultPrevented).toBe(true);

    const enterEvt = makeKeyEvent('Enter');
    expect(trapFocusKeydown(enterEvt, empty)).toBe(false);
    expect(enterEvt.defaultPrevented).toBe(false);
  });
});

describe('toggleDisclosure and closeActiveDisclosureOnEscape', () => {
  it('closes nested snooze-pick first on Escape, then snooze-menu, restoring focus at each step', () => {
    const { doc, makeEl } = createMockDom();
    const snoozeInput = makeEl('input', { name: 'snoozeAt', type: 'datetime-local' });
    const pickForm = makeEl('form', { id: 'sm-1-pick', hidden: true }, [snoozeInput]);
    const pickBtn = makeEl('button', {
      'data-action': 'snooze-pick',
      'aria-controls': 'sm-1-pick',
      'aria-expanded': 'false',
    });
    const snoozeMenu = makeEl('div', { id: 'sm-1', hidden: true }, [pickBtn, pickForm]);
    const hauntLaterBtn = makeEl('button', {
      'data-action': 'snooze-menu',
      'aria-controls': 'sm-1',
      'aria-expanded': 'false',
    });
    const app = makeEl('div', { id: 'app' }, [hauntLaterBtn, snoozeMenu]);

    // Open snooze-menu, then snooze-pick
    expect(toggleDisclosure(hauntLaterBtn, { root: app })?.open).toBe(true);
    expect(snoozeMenu.hidden).toBe(false);
    expect(hauntLaterBtn.getAttribute('aria-expanded')).toBe('true');

    expect(toggleDisclosure(pickBtn, { root: app })?.open).toBe(true);
    expect(pickForm.hidden).toBe(false);
    expect(pickBtn.getAttribute('aria-expanded')).toBe('true');

    // Focus is inside snooze-pick; first Escape closes snooze-pick and focuses Pick a time
    doc.activeElement = snoozeInput;
    const esc1 = makeKeyEvent('Escape');
    expect(closeActiveDisclosureOnEscape(esc1, app)).toBe(true);
    expect(esc1.defaultPrevented).toBe(true);
    expect(pickForm.hidden).toBe(true);
    expect(pickBtn.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(pickBtn);
    expect(snoozeMenu.hidden).toBe(false);

    // Second Escape closes snooze-menu and focuses Haunt me later
    const esc2 = makeKeyEvent('Escape');
    expect(closeActiveDisclosureOnEscape(esc2, app)).toBe(true);
    expect(esc2.defaultPrevented).toBe(true);
    expect(snoozeMenu.hidden).toBe(true);
    expect(hauntLaterBtn.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(hauntLaterBtn);

    // Third Escape finds no open disclosure
    const esc3 = makeKeyEvent('Escape');
    expect(closeActiveDisclosureOnEscape(esc3, app)).toBe(false);
    expect(esc3.defaultPrevented).toBe(false);
  });

  it('closes board-menu on Escape, restores focus, and invokes onClose', () => {
    const { doc, makeEl } = createMockDom();
    const moveTarget = makeEl('button', { 'data-action': 'board-move' });
    const boardMenu = makeEl('div', { id: 'bm-42', hidden: true }, [moveTarget]);
    const boardBtn = makeEl('button', {
      'data-action': 'board-menu',
      'aria-controls': 'bm-42',
      'aria-expanded': 'false',
    });
    const app = makeEl('div', { id: 'app' }, [boardBtn, boardMenu]);

    toggleDisclosure(boardBtn, { open: true, root: app });
    doc.activeElement = moveTarget;

    const onClose = vi.fn();
    const esc = makeKeyEvent('Escape');
    expect(closeActiveDisclosureOnEscape(esc, app, { onClose })).toBe(true);
    expect(boardMenu.hidden).toBe(true);
    expect(boardBtn.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(boardBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith({ trigger: boardBtn, panel: boardMenu });
  });

  it('ignores disclosures inside inert subtrees and collapses nested disclosures when closing parent', () => {
    const { doc, makeEl } = createMockDom();
    const nestedPanel = makeEl('form', { id: 'nested-pick', hidden: false });
    const nestedBtn = makeEl('button', {
      'aria-controls': 'nested-pick',
      'aria-expanded': 'true',
    });
    const parentPanel = makeEl('div', { id: 'parent-menu', hidden: false }, [nestedBtn, nestedPanel]);
    const parentBtn = makeEl('button', {
      'aria-controls': 'parent-menu',
      'aria-expanded': 'true',
    });

    const inertPanel = makeEl('div', { id: 'inert-menu', hidden: false });
    const inertBtn = makeEl('button', {
      'aria-controls': 'inert-menu',
      'aria-expanded': 'true',
    });
    const inertFrame = makeEl('div', { inert: true }, [inertBtn, inertPanel]);
    const app = makeEl('div', {}, [inertFrame, parentBtn, parentPanel]);

    // Closing parent collapses nested disclosure too
    toggleDisclosure(parentBtn, { open: false, root: app });
    expect(parentPanel.hidden).toBe(true);
    expect(nestedPanel.hidden).toBe(true);
    expect(nestedBtn.getAttribute('aria-expanded')).toBe('false');

    // Escape ignores the open disclosure inside the inert frame
    doc.activeElement = inertBtn;
    const esc = makeKeyEvent('Escape');
    expect(closeActiveDisclosureOnEscape(esc, app)).toBe(false);
    expect(inertPanel.hidden).toBe(false);
  });

  it('lazily mounts an adjacent panel via ensurePanel, defers aria-controls, preserves focus order, and reuses panel on repeat clicks', () => {
    const { doc, makeEl } = createMockDom();
    const exorciseBtn = makeEl('button', { 'data-action': 'exorcise' });
    const hauntLaterBtn = makeEl('button', {
      'data-action': 'snooze-menu',
      'data-menu-id': 'sm-lazy',
      'aria-expanded': 'false',
    });
    const editBtn = makeEl('button', { 'data-action': 'edit' });
    const calendarBtn = makeEl('button', { 'data-action': 'add-calendar' });
    const actions = makeEl('div', {}, [exorciseBtn, hauntLaterBtn, editBtn, calendarBtn]);
    const app = makeEl('div', { id: 'app' }, [actions]);

    // Before first click: no aria-controls and no mounted panel
    expect(hauntLaterBtn.getAttribute('aria-controls')).toBeNull();
    expect(doc.getElementById('sm-lazy')).toBeNull();

    // Closing an unmounted disclosure does not invoke ensurePanel
    const ensurePanel = vi.fn((trigger) => {
      const plus10 = makeEl('button', { 'data-action': 'snooze', 'data-opt': '10m' });
      const pickInput = makeEl('input', { name: 'snoozeAt', type: 'datetime-local' });
      const pickForm = makeEl('form', { id: 'sm-lazy-pick', hidden: true }, [pickInput]);
      const pickBtn = makeEl('button', {
        'data-action': 'snooze-pick',
        'aria-controls': 'sm-lazy-pick',
        'aria-expanded': 'false',
      });
      const menu = makeEl('div', { id: trigger.dataset.menuId, hidden: true }, [plus10, pickBtn, pickForm]);
      // Insert adjacent to trigger inside actions
      const idx = actions.children.indexOf(trigger);
      menu.parentNode = actions;
      actions.children.splice(idx + 1, 0, menu);
      return menu;
    });

    expect(toggleDisclosure(hauntLaterBtn, { open: false, root: app, ensurePanel })).toBeNull();
    expect(ensurePanel).not.toHaveBeenCalled();

    // First open mounts adjacent panel and sets aria-controls
    const openState = toggleDisclosure(hauntLaterBtn, { root: app, ensurePanel });
    expect(ensurePanel).toHaveBeenCalledTimes(1);
    expect(openState?.open).toBe(true);
    expect(hauntLaterBtn.getAttribute('aria-controls')).toBe('sm-lazy');
    expect(hauntLaterBtn.getAttribute('aria-expanded')).toBe('true');
    expect(openState.panel.hidden).toBe(false);

    // Focus order places snooze options right after Haunt me later and before Edit / Add to calendar
    const plus10Btn = openState.panel.children[0];
    const pickBtn = openState.panel.children[1];
    expect(getFocusableElements(actions)).toEqual([
      exorciseBtn,
      hauntLaterBtn,
      plus10Btn,
      pickBtn,
      editBtn,
      calendarBtn,
    ]);

    // Open nested snooze-pick, then close parent via click; nested form collapses and ensurePanel is not called again
    expect(toggleDisclosure(pickBtn, { root: app })?.open).toBe(true);
    expect(toggleDisclosure(hauntLaterBtn, { root: app, ensurePanel })?.open).toBe(false);
    expect(ensurePanel).toHaveBeenCalledTimes(1);
    expect(openState.panel.hidden).toBe(true);
    expect(openState.panel.children[2].hidden).toBe(true);
    expect(pickBtn.getAttribute('aria-expanded')).toBe('false');

    // Reopen reuses the already mounted panel and Escape restores focus to Haunt me later
    expect(toggleDisclosure(hauntLaterBtn, { root: app, ensurePanel })?.open).toBe(true);
    expect(ensurePanel).toHaveBeenCalledTimes(1);
    doc.activeElement = plus10Btn;
    const esc = makeKeyEvent('Escape');
    expect(closeActiveDisclosureOnEscape(esc, app)).toBe(true);
    expect(esc.defaultPrevented).toBe(true);
    expect(openState.panel.hidden).toBe(true);
    expect(hauntLaterBtn.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(hauntLaterBtn);
  });
});

describe('Overdue Overlay Gentle mode switch (WCAG 2.2 SC 2.2.2)', () => {
  const mainSource = readFileSync(resolve(process.cwd(), 'src/main.js'), 'utf8');
  const styleSource = readFileSync(resolve(process.cwd(), 'src/style.css'), 'utf8');

  it('renders the shared gentleMode switch in overlay() while keeping .app-frame inert and initial focus on Exorcise', () => {
    const overlayStart = mainSource.indexOf('function overlay(');
    const overlayEnd = mainSource.indexOf('function cueStillValid(');
    const overlayBlock = mainSource.slice(overlayStart, overlayEnd);

    expect(overlayBlock).toContain('role="alertdialog"');
    expect(overlayBlock).toContain('aria-modal="true"');
    expect(overlayBlock).toContain('<div class="overlay-head">');
    expect(overlayBlock).toContain('<label class="quick-gentle overlay-gentle"><span>Gentle mode</span>${settingSwitch(\'gentleMode\')}</label>');

    const settingSwitchStart = mainSource.indexOf('function settingSwitch(');
    const settingSwitchEnd = mainSource.indexOf('function musicToggleControl(');
    const settingSwitchBlock = mainSource.slice(settingSwitchStart, settingSwitchEnd);
    expect(settingSwitchBlock).toContain('role="switch"');
    expect(settingSwitchBlock).toContain('data-setting="${key}"');
    expect(settingSwitchBlock).toContain('isGentle && reduceMotionMQ?.matches');
    expect(settingSwitchBlock).toContain("${disabled ? 'disabled' : ''}");

    // Keeps .app-frame inert when #overlay-root has content and initial focus on Exorcise
    expect(mainSource).toContain('appFrameEl.inert = Boolean(editingId || hasImportChoice() || overlayRootEl?.firstElementChild);');
    expect(mainSource).toContain("overlayRootEl.querySelector('.overlay [data-action=exorcise]')?.focus()");

    // Ensures overlay header styles and gentle-mode motion stop rule remain present
    expect(styleSource).toContain('.overlay-head');
    expect(styleSource).toContain('.overlay-gentle');
    expect(styleSource).toContain(':root[data-gentle="1"] :is(.ghost-portrait, .portrait-frame, .exorcising) { animation: none !important; }');
  });

  it('includes the Gentle mode switch in modal focus trapping when OS reduced motion is off while .app-frame is inert', () => {
    const { doc, makeEl } = createMockDom();
    const topbarSwitch = makeEl('input', {
      type: 'checkbox',
      role: 'switch',
      'data-setting': 'gentleMode',
    });
    const appFrame = makeEl('div', { class: 'app-frame', inert: true }, [topbarSwitch]);

    const overlaySwitch = makeEl('input', {
      type: 'checkbox',
      role: 'switch',
      'data-setting': 'gentleMode',
      checked: false,
      disabled: false,
    });
    const exorciseBtn = makeEl('button', { 'data-action': 'exorcise' });
    const snoozeBtn = makeEl('button', { 'data-action': 'snooze-menu' });
    const bargainBtn = makeEl('button', { 'data-action': 'bargain' });
    const hideBtn = makeEl('button', { 'data-action': 'hide-overlay' });

    const overlayDialog = makeEl(
      'div',
      { class: 'overlay', role: 'alertdialog', 'aria-modal': 'true' },
      [
        makeEl('div', { class: 'overlay-head' }, [
          makeEl('label', { class: 'quick-gentle overlay-gentle' }, [overlaySwitch]),
        ]),
        makeEl('div', { class: 'overlay-actions' }, [exorciseBtn, snoozeBtn, bargainBtn, hideBtn]),
      ],
    );
    const app = makeEl('div', { id: 'app' }, [appFrame, overlayDialog]);

    // .app-frame stays inert so its topbar switch is excluded from focusable elements
    expect(appFrame.inert).toBe(true);
    expect(getFocusableElements(app)).toEqual([
      overlaySwitch,
      exorciseBtn,
      snoozeBtn,
      bargainBtn,
      hideBtn,
    ]);
    expect(getFocusableElements(overlayDialog)).toEqual([
      overlaySwitch,
      exorciseBtn,
      snoozeBtn,
      bargainBtn,
      hideBtn,
    ]);

    // Tab from last overlay action wraps to the Gentle mode switch
    doc.activeElement = hideBtn;
    const tabFromLast = makeKeyEvent('Tab');
    expect(trapFocusKeydown(tabFromLast, overlayDialog)).toBe(true);
    expect(tabFromLast.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(overlaySwitch);

    // Shift+Tab from the Gentle mode switch wraps to Hide for 5 minutes
    const shiftTabFromFirst = makeKeyEvent('Tab', { shiftKey: true });
    expect(trapFocusKeydown(shiftTabFromFirst, overlayDialog)).toBe(true);
    expect(shiftTabFromFirst.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(hideBtn);

    // Shift+Tab from initial focus (Exorcise) lets the browser move to the Gentle mode switch
    doc.activeElement = exorciseBtn;
    const shiftTabFromExorcise = makeKeyEvent('Tab', { shiftKey: true });
    expect(trapFocusKeydown(shiftTabFromExorcise, overlayDialog)).toBe(false);
    expect(shiftTabFromExorcise.defaultPrevented).toBe(false);
  });

  it('skips the disabled Gentle mode switch when prefers-reduced-motion: reduce matches', () => {
    const { doc, makeEl } = createMockDom();
    const overlaySwitch = makeEl('input', {
      type: 'checkbox',
      role: 'switch',
      'data-setting': 'gentleMode',
      checked: true,
      disabled: true,
    });
    const exorciseBtn = makeEl('button', { 'data-action': 'exorcise' });
    const hideBtn = makeEl('button', { 'data-action': 'hide-overlay' });

    const overlayDialog = makeEl(
      'div',
      { class: 'overlay', role: 'alertdialog', 'aria-modal': 'true' },
      [
        makeEl('label', { class: 'quick-gentle overlay-gentle' }, [overlaySwitch]),
        exorciseBtn,
        hideBtn,
      ],
    );

    expect(overlaySwitch.checked).toBe(true);
    expect(overlaySwitch.disabled).toBe(true);
    expect(getFocusableElements(overlayDialog)).toEqual([exorciseBtn, hideBtn]);

    // Shift+Tab from Exorcise wraps directly to Hide for 5 minutes
    doc.activeElement = exorciseBtn;
    const shiftTab = makeKeyEvent('Tab', { shiftKey: true });
    expect(trapFocusKeydown(shiftTab, overlayDialog)).toBe(true);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(doc.activeElement).toBe(hideBtn);
  });
});
