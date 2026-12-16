import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HOUR, MINUTE } from '../src/logic.js';
import { buildActiveIndex } from '../src/tick.js';
import { DUE_GROUPS, groupByDue, groupByDueEntries, filterReminders, filterActiveEntries } from '../src/due.js';
import { calendarView, calendarDayCell } from '../src/views/calendar.js';
import { boardView, moveMenuPanel } from '../src/views/board.js';
import { pagesView, pageTreeSublist } from '../src/views/pages.js';
import { toggleDisclosure, closeActiveDisclosureOnEscape } from '../src/a11y-dialog.js';

const NOW = new Date(2026, 5, 15, 10, 0).getTime(); // Mon Jun 15, 2026 10:00

function makeReminder(id, dueAt, extra = {}) {
  return {
    id,
    title: `Ghost ${id}`,
    type: 'study',
    note: '',
    dueAt,
    snoozeCount: 0,
    status: 'active',
    completedAt: null,
    notifiedStages: [],
    ...extra,
  };
}

describe('Pre-sorted active index filtering and grouping parity (src/due.js)', () => {
  it('matches filterReminders + groupByDue across all Due_Groups and invalid dates', () => {
    const reminders = [
      makeReminder('later', new Date(NOW + 10 * 24 * HOUR).toISOString(), { title: 'Spell later', type: 'money' }),
      makeReminder('overdue-2', new Date(NOW - 5 * MINUTE).toISOString(), { title: 'Spell overdue 2', type: 'study' }),
      makeReminder('overdue-1', new Date(NOW - 2 * HOUR).toISOString(), { title: 'Task overdue 1', note: 'spell note', type: 'study' }),
      makeReminder('today', new Date(NOW + 3 * HOUR).toISOString(), { title: 'Spell today', type: 'health' }),
      makeReminder('tomorrow', new Date(NOW + 26 * HOUR).toISOString(), { title: 'Spell tomorrow', type: 'study' }),
      makeReminder('week', new Date(NOW + 3 * 24 * HOUR).toISOString(), { title: 'Other week', type: 'other' }),
      makeReminder('invalid', 'not-a-date', { title: 'Spell invalid', type: 'study' }),
      makeReminder('done', new Date(NOW - HOUR).toISOString(), { status: 'done', title: 'Spell done' }),
    ];

    const idx = buildActiveIndex(reminders);
    const filters = [
      { text: '', type: 'all' },
      { text: 'spell', type: 'all' },
      { text: 'spell', type: 'study' },
      { text: '  NOTE ', type: null },
      { text: 'no-match', type: 'all' },
    ];

    for (const filter of filters) {
      const expectedList = filterReminders(idx.list, filter);
      const expectedGroups = groupByDue(expectedList, NOW);

      const actualEntries = filterActiveEntries(idx.entries, filter);
      const actualGroups = groupByDueEntries(actualEntries, NOW);

      expect(actualEntries.map((e) => e.r.id)).toEqual(expectedList.map((r) => r.id));
      for (const group of DUE_GROUPS) {
        expect(actualGroups[group].map((r) => r.id)).toEqual(expectedGroups[group].map((r) => r.id));
      }
    }

    // Fast path returns exact entries reference when no filter is active
    expect(filterActiveEntries(idx.entries, { text: '', type: 'all' })).toBe(idx.entries);
  });
});

describe('In-place Calendar single-cell patching (src/views/calendar.js)', () => {
  it('calendarDayCell matches calendarView markup for collapsed and expanded days', () => {
    const day = '2026-06-15';
    const reminders = Array.from({ length: 5 }, (_, i) =>
      makeReminder(`r${i}`, new Date(2026, 5, 15, 11 + i, 0).toISOString()));

    for (const expandedDay of [null, day]) {
      const full = calendarView({
        reminders,
        now: NOW,
        year: 2026,
        month: 5,
        showBanished: false,
        expandedDay,
        activeDay: day,
      });
      const cell = calendarDayCell({
        reminders,
        now: NOW,
        year: 2026,
        month: 5,
        showBanished: false,
        expandedDay,
        activeDay: day,
        day,
      });

      expect(cell).not.toBeNull();
      expect(full).toContain(cell);
      if (expandedDay === day) {
        expect(cell).toContain('aria-expanded="true"');
        expect(cell).toContain('Show less');
      } else {
        expect(cell).toContain('aria-expanded="false"');
        expect(cell).toContain('+2 more');
      }
    }

    // Returns null for a day outside the 42-cell month grid
    expect(calendarDayCell({
      reminders,
      now: NOW,
      year: 2026,
      month: 5,
      showBanished: false,
      expandedDay: null,
      activeDay: day,
      day: '2026-09-01',
    })).toBeNull();
  });
});

describe('In-place Grimoire tree sublist patching (src/views/pages.js)', () => {
  const pages = [
    { id: 'p1', title: 'Rituals', icon: '🕯️', parentId: null, updatedAt: '2026-06-15T10:00:00Z', blocks: [] },
    { id: 'p2', title: 'Candles', icon: '👻', parentId: 'p1', updatedAt: '2026-06-15T09:00:00Z', blocks: [] },
    { id: 'p3', title: 'Chants', icon: '🦇', parentId: 'p1', updatedAt: '2026-06-15T08:00:00Z', blocks: [] },
  ];

  it('produces matching #pg-sub-<id> markup and accessible labels for open and closed states', () => {
    const closed = pageTreeSublist(pages, 'p1', new Set());
    expect(closed.open).toBe(false);
    expect(closed.count).toBe(2);
    expect(closed.ariaLabel).toBe('Show 2 sub-pages of Rituals');
    expect(closed.html).toBe('');

    const expanded = new Set(['p1']);
    const opened = pageTreeSublist(pages, 'p1', expanded);
    expect(opened.open).toBe(true);
    expect(opened.ariaLabel).toBe('Hide 2 sub-pages of Rituals');
    expect(opened.html).toContain('id="pg-sub-p1"');

    const fullHtml = pagesView({ pages, openPageId: null, expanded });
    expect(fullHtml).toContain(opened.html);
  });
});

describe('Lazy snooze menu disclosure & Escape dismissal compatibility', () => {
  it('mounts panel on first click, toggles aria-expanded, and closes on Escape restoring focus', () => {
    const nodes = new Map();
    const doc = {
      activeElement: null,
      getElementById: (id) => nodes.get(id) ?? null,
    };

    function makeEl(attrs = {}) {
      const map = new Map(Object.entries(attrs));
      const el = {
        hidden: false,
        ownerDocument: doc,
        parentNode: null,
        children: [],
        dataset: {},
        focused: false,
        getAttribute: (k) => (map.has(k) ? map.get(k) : null),
        setAttribute: (k, v) => map.set(k, String(v)),
        closest: () => null,
        contains: (other) => other === el || el.children.includes(other),
        querySelectorAll: () => [],
        focus() {
          this.focused = true;
          doc.activeElement = this;
        },
      };
      return el;
    }

    const trigger = makeEl({ 'data-menu-id': 'sm-r1', 'aria-expanded': 'false' });
    trigger.dataset.action = 'snooze-menu';
    trigger.dataset.menuId = 'sm-r1';
    const root = {
      ownerDocument: doc,
      contains: () => true,
      querySelectorAll: () => (trigger.getAttribute('aria-expanded') === 'true' ? [trigger] : []),
    };

    // Before first click, panel is not mounted and trigger has no dangling aria-controls
    expect(doc.getElementById('sm-r1')).toBeNull();
    expect(trigger.getAttribute('aria-controls')).toBeNull();

    // First click lazily mounts the hidden panel via ensurePanel, sets aria-controls, and opens it
    let mountCount = 0;
    const ensurePanel = (el) => {
      mountCount += 1;
      const mounted = makeEl({ id: el.dataset.menuId });
      mounted.id = el.dataset.menuId;
      mounted.hidden = true;
      nodes.set(el.dataset.menuId, mounted);
      return mounted;
    };

    const openState = toggleDisclosure(trigger, { root, ensurePanel });
    const panel = doc.getElementById('sm-r1');
    expect(mountCount).toBe(1);
    expect(openState.open).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-controls')).toBe('sm-r1');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Escape closes the mounted disclosure and restores focus to the trigger
    const escEvent = { key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    const closed = closeActiveDisclosureOnEscape(escEvent, root, {
      selector: '[data-action="snooze-menu"][aria-expanded="true"]',
    });
    expect(closed).toBe(true);
    expect(escEvent.defaultPrevented).toBe(true);
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.focused).toBe(true);

    // Reopening reuses the mounted panel without mounting a duplicate
    const reopenState = toggleDisclosure(trigger, { root, ensurePanel });
    expect(reopenState.open).toBe(true);
    expect(mountCount).toBe(1);
  });
});

describe('Lazy board move menu disclosure & Escape dismissal compatibility', () => {
  it('mounts board-menu panel on first click, wires aria-controls, and closes on Escape restoring focus', () => {
    const reminder = makeReminder('b&"1', new Date(NOW + 2 * HOUR).toISOString(), {
      title: 'Move <ghost>',
      progress: 'todo',
    });

    // Initial closed render omits .board-menu and aria-controls
    const initialHtml = boardView({ reminders: [reminder], now: NOW, openMenu: null });
    expect(initialHtml).not.toContain('class="board-menu"');
    expect(initialHtml).not.toContain('aria-controls=');

    const nodes = new Map();
    const doc = {
      activeElement: null,
      getElementById: (id) => nodes.get(id) ?? null,
    };

    function makeEl(attrs = {}) {
      const map = new Map(Object.entries(attrs));
      const el = {
        hidden: false,
        ownerDocument: doc,
        parentNode: null,
        children: [],
        dataset: {},
        focused: false,
        getAttribute: (k) => (map.has(k) ? map.get(k) : null),
        setAttribute: (k, v) => map.set(k, String(v)),
        closest: () => null,
        contains: (other) => other === el || el.children.includes(other),
        querySelectorAll: () => [],
        focus() {
          this.focused = true;
          doc.activeElement = this;
        },
      };
      return el;
    }

    const trigger = makeEl({ 'aria-expanded': 'false' });
    trigger.dataset.action = 'board-menu';
    trigger.dataset.id = reminder.id;
    const root = {
      ownerDocument: doc,
      contains: () => true,
      querySelectorAll: () => (trigger.getAttribute('aria-expanded') === 'true' ? [trigger] : []),
    };

    const menuId = `bm-${reminder.id}`;
    expect(doc.getElementById(menuId)).toBeNull();
    expect(trigger.getAttribute('aria-controls')).toBeNull();

    // First click lazily generates panel markup via moveMenuPanel, mounts it hidden, wires aria-controls, and opens it
    const panelHtml = moveMenuPanel(reminder, 'Summoned', false);
    expect(panelHtml).toContain('id="bm-b&amp;&quot;1"');
    expect(panelHtml).toContain('hidden>');

    const panel = makeEl({ id: menuId });
    panel.hidden = true;
    nodes.set(menuId, panel);
    trigger.setAttribute('aria-controls', menuId);

    let boardMenuId = reminder.id;
    const openState = toggleDisclosure(trigger, { open: true, root });
    expect(openState.open).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(menuId);

    // Escape closes the mounted disclosure, restores focus to trigger, and clears boardMenuId via onClose
    const escEvent = { key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    const closed = closeActiveDisclosureOnEscape(escEvent, root, {
      selector: '[data-action="board-menu"][aria-expanded="true"]',
      onClose: ({ trigger: t }) => {
        if (t.dataset.action === 'board-menu') boardMenuId = null;
      },
    });
    expect(closed).toBe(true);
    expect(escEvent.defaultPrevented).toBe(true);
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBe(menuId);
    expect(trigger.focused).toBe(true);
    expect(boardMenuId).toBeNull();

    // Subsequent open reuses the already-mounted hidden panel
    const reopenState = toggleDisclosure(trigger, { open: true, root });
    expect(reopenState.open).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('Regression guardrails against full-app rebuilds in src/main.js', () => {
  const mainSource = readFileSync(resolve(process.cwd(), 'src/main.js'), 'utf8');

  it('keeps persistent shell mounting, lazy snooze menus, debounced search, and targeted patching', () => {
    // Persistent shell helper exists and render() does not wipe #app.innerHTML for onboarded views
    expect(mainSource).toContain('function ensureShell(');
    expect(mainSource).toContain('function renderSheet(');
    expect(mainSource).toContain('function renderOverlay(');

    // card() does not eagerly render snoozeMenu(), and snoozeButton() defers aria-controls
    const snoozeButtonBlock = mainSource.slice(
      mainSource.indexOf('function snoozeButton('),
      mainSource.indexOf('function card('),
    );
    expect(snoozeButtonBlock).toContain('data-menu-id=');
    expect(snoozeButtonBlock).not.toContain('aria-controls=');

    const cardBlock = mainSource.slice(
      mainSource.indexOf('function card('),
      mainSource.indexOf('function renderHomeResults('),
    );
    expect(cardBlock).not.toContain('snoozeMenu(');

    const snoozeCaseBlock = mainSource.slice(
      mainSource.indexOf("case 'snooze-menu':"),
      mainSource.indexOf("case 'snooze':"),
    );
    expect(snoozeCaseBlock).toContain('ensurePanel');
    expect(snoozeCaseBlock).toContain("insertAdjacentHTML('afterend'");

    // #home-search input is debounced by 150 ms
    expect(mainSource).toContain('const SEARCH_DEBOUNCE_MS = 150;');

    // moveBoardCard closes open menus via toggleDisclosure instead of render()
    const boardViewSource = readFileSync(resolve(process.cwd(), 'src/views/board.js'), 'utf8');
    const boardMoveBlock = boardViewSource.slice(
      boardViewSource.indexOf('function moveBoardCard('),
      boardViewSource.indexOf('function boardFocus('),
    );
    expect(boardMoveBlock).toContain("if (to === 'Banished')");
    const banishedBranch = boardMoveBlock.slice(
      boardMoveBlock.indexOf("if (to === 'Banished')"),
      boardMoveBlock.indexOf('doExorcise(id);'),
    );
    expect(banishedBranch).toContain('toggleDisclosure(');
    expect(banishedBranch).not.toContain('render()');

    // case 'board-menu' lazily mounts moveMenuPanel and wires aria-controls before toggleDisclosure
    const boardMenuCase = boardViewSource.slice(
      boardViewSource.indexOf("case 'board-menu':"),
      boardViewSource.indexOf("case 'board-move':"),
    );
    expect(boardMenuCase).toContain('moveMenuPanel(');
    expect(boardMenuCase).toContain("el.setAttribute('aria-controls', menuId)");
    expect(boardMenuCase).toContain('toggleDisclosure(el, { open: true, root: app })');
    expect(boardMenuCase).not.toContain('render()');

    // tick() gates #main-content rebuilds via viewNeedsReminderTick()
    const tickBlock = mainSource.slice(
      mainSource.indexOf('function tick('),
      mainSource.indexOf('function submitForm('),
    );
    expect(tickBlock).toContain('viewNeedsReminderTick(');
    expect(tickBlock).toContain('renderOverlay(pass)');
  });
});
