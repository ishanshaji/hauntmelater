import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HOUR, MINUTE } from '../src/logic.js';
import { buildActiveIndex } from '../src/tick.js';
import { DUE_GROUPS, groupByDue, groupByDueEntries, filterReminders, filterActiveEntries } from '../src/due.js';
import { calendarView, calendarDayCell } from '../src/views/calendar.js';
import { boardView, moveMenuPanel } from '../src/views/board.js';
import { pagesView, pageTreeSublist, blockRow } from '../src/views/pages.js';
import { convertPrefix, insertBlockAfter, deleteBlock, moveBlock } from '../src/pages.js';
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

describe('In-place Grimoire block patching (src/views/pages.js)', () => {
  const reminders = [
    makeReminder('r-active', new Date(NOW + 2 * HOUR).toISOString(), { title: 'Active <ghost>', type: 'study' }),
    makeReminder('r-done', new Date(NOW - HOUR).toISOString(), { title: 'Banished ghost', status: 'done', completedAt: new Date(NOW - 10 * MINUTE).toISOString() }),
  ];
  const remindersById = new Map(reminders.map((r) => [r.id, r]));

  const extractBlocksInner = (html) => {
    const startTag = '<div class="pg-blocks" aria-label="Page blocks" role="group">';
    const start = html.indexOf(startTag);
    const end = html.indexOf('</div>\n    <button type="button" class="btn small ghosty pg-add"', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return html.slice(start + startTag.length, end).trim();
  };

  it('blockRow() produces byte-identical .pg-block markup to pagesView() across all 6 block kinds and only states', () => {
    const sampleBlocks = [
      { id: 'b-h1', kind: 'heading1', text: 'Chapter 1 & "Notes"' },
      { id: 'b-h2', kind: 'heading2', text: 'Section <2>' },
      { id: 'b-text', kind: 'text', text: 'Plain paragraph' },
      { id: 'b-todo', kind: 'todo', text: 'Buy candles', checked: false },
      { id: 'b-todo-done', kind: 'todo', text: 'Light candles', checked: true },
      { id: 'b-div', kind: 'divider', text: '' },
      { id: 'b-ghost-active', kind: 'ghost', text: 'Active', reminderId: 'r-active' },
      { id: 'b-ghost-done', kind: 'ghost', text: 'Banished', reminderId: 'r-done' },
      { id: 'b-ghost-gone', kind: 'ghost', text: 'Vanished', reminderId: 'r-missing' },
    ];

    // only: false (multi-block page)
    const multiPage = {
      id: 'p-multi',
      title: 'All blocks',
      icon: '👻',
      parentId: null,
      updatedAt: '2026-06-15T10:00:00Z',
      blocks: sampleBlocks,
    };
    const multiHtml = pagesView({ pages: [multiPage], openPageId: 'p-multi', reminders, now: NOW });
    const expectedMulti = sampleBlocks.map((b) => blockRow(b, { only: false, remindersById, now: NOW })).join('');
    expect(extractBlocksInner(multiHtml)).toBe(expectedMulti);

    // only: true (single-block page for every block kind)
    for (const block of sampleBlocks) {
      const singlePage = {
        id: `p-${block.id}`,
        title: 'Single block',
        icon: '👻',
        parentId: null,
        updatedAt: '2026-06-15T10:00:00Z',
        blocks: [block],
      };
      const singleHtml = pagesView({ pages: [singlePage], openPageId: singlePage.id, reminders, now: NOW });
      const rowHtml = blockRow(block, { only: true, remindersById, now: NOW });
      expect(extractBlocksInner(singleHtml)).toBe(rowHtml);
    }
  });

  it('verifies surgical patching parity for prefix conversion, divider at page end, split, insert, delete, single-block clear, move, and data-only transitions', () => {
    const syncOnly = (rows) => {
      if (rows.length === 1) {
        return [rows[0].replace(/class="pg-text"([^>]*?)>/, (m, attrs) =>
          (attrs.includes('data-only="1"') ? m : `class="pg-text"${attrs}\n    data-only="1">`)),
        ];
      }
      return rows.map((r) => r.replace(/\s*data-only="1"/g, ''));
    };

    const pageOf = (blocks) => ({
      id: 'p1',
      title: 'Test page',
      icon: '👻',
      parentId: null,
      updatedAt: '2026-06-15T10:00:00Z',
      blocks,
    });

    const fullInner = (blocks) => extractBlocksInner(pagesView({ pages: [pageOf(blocks)], openPageId: 'p1', reminders, now: NOW }));

    // 1. Prefix conversion on sole block (text -> heading1, heading2, todo) keeps data-only="1"
    for (const [typed, expectedKind] of [['# Spell', 'heading1'], ['## Sub', 'heading2'], ['[] Brew potion', 'todo']]) {
      const converted = convertPrefix({ id: 'b0', kind: 'text', text: typed });
      expect(converted.kind).toBe(expectedKind);
      const patched = blockRow(converted, { only: true });
      expect(patched).toBe(fullInner([converted]));
      expect(patched).toContain('data-only="1"');
    }

    // 2. Prefix conversion to divider at end of a 1-block page appends trailing text block and removes data-only
    const divBlock = convertPrefix({ id: 'b0', kind: 'text', text: '---' });
    const trailing = { id: 'b1', kind: 'text', text: '' };
    const afterDivBlocks = insertBlockAfter([divBlock], 0, trailing);
    const patchedAfterDiv = [
      blockRow(divBlock, { only: false }),
      blockRow(trailing, { only: false }),
    ].join('');
    expect(patchedAfterDiv).toBe(fullInner(afterDivBlocks));
    expect(patchedAfterDiv).not.toContain('data-only="1"');

    // 3. Split of a sole todo block updates head text, updates pg-summon aria-label, inserts tail, removes data-only
    const origTodo = { id: 't1', kind: 'todo', text: 'Buy milk and eggs', checked: false };
    const headTodo = { ...origTodo, text: 'Buy milk' };
    const tailText = { id: 't2', kind: 'text', text: ' and eggs' };
    const splitBlocks = insertBlockAfter([headTodo], 0, tailText);
    let patchedTodoRow = blockRow(origTodo, { only: true })
      .replace('>Buy milk and eggs</span>', '>Buy milk</span>')
      .replace('aria-label="Summon as ghost: Buy milk and eggs"', 'aria-label="Summon as ghost: Buy milk"')
      .replace('data-only="1"', '');
    const patchedSplit = `${patchedTodoRow}${blockRow(tailText, { only: false })}`;
    // Compare normalized whitespace for the removed data-only attribute
    expect(patchedSplit.replace(/\s+>/g, '>')).toBe(fullInner(splitBlocks).replace(/\s+>/g, '>'));

    // 4. Insert into empty page (index -1 / afterbegin) sets data-only="1", then inserting a 2nd removes it
    const ins1 = { id: 'i1', kind: 'text', text: '' };
    const afterIns1 = insertBlockAfter([], -1, ins1);
    const rowsAfterIns1 = [blockRow(ins1, { only: afterIns1.length === 1 })];
    expect(rowsAfterIns1.join('')).toBe(fullInner(afterIns1));
    expect(rowsAfterIns1[0]).toContain('data-only="1"');

    const ins2 = { id: 'i2', kind: 'text', text: '' };
    const afterIns2 = insertBlockAfter(afterIns1, 0, ins2);
    const rowsAfterIns2 = syncOnly([rowsAfterIns1[0], blockRow(ins2, { only: false })]);
    expect(rowsAfterIns2.join('').replace(/\s+>/g, '>')).toBe(fullInner(afterIns2).replace(/\s+>/g, '>'));
    expect(rowsAfterIns2.join('')).not.toContain('data-only="1"');

    // 5. Adjacent move (up and down) swaps the two .pg-block rows identically to pagesView()
    const bA = { id: 'a', kind: 'heading1', text: 'First' };
    const bB = { id: 'b', kind: 'text', text: 'Second' };
    const bC = { id: 'c', kind: 'todo', text: 'Third', checked: false };
    const rows = [bA, bB, bC].map((b) => blockRow(b, { only: false }));
    const swappedDown = [rows[1], rows[0], rows[2]];
    expect(swappedDown.join('')).toBe(fullInner(moveBlock([bA, bB, bC], 'a', 'down')));
    const swappedUp = [rows[0], rows[2], rows[1]];
    expect(swappedUp.join('')).toBe(fullInner(moveBlock([bA, bB, bC], 'c', 'up')));

    // 6. Delete block (2 -> 1) removes row and restores data-only="1"; single-block clear replaces with empty text (only: true)
    const twoBlocks = [bA, bB];
    const afterDelete = deleteBlock(twoBlocks, 'a');
    const remainingRow = blockRow(bB, { only: false });
    const restoredOnly = remainingRow.replace('data-placeholder="Write, or start with # ## [] ---"\n    >', 'data-placeholder="Write, or start with # ## [] ---"\n    data-only="1">');
    expect(restoredOnly).toBe(fullInner(afterDelete));
    expect(restoredOnly).toContain('data-only="1"');

    const cleared = { id: 'b', kind: 'text', text: '' };
    expect(blockRow(cleared, { only: true })).toBe(fullInner([cleared]));
    expect(blockRow(cleared, { only: true })).toContain('data-only="1"');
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
    const boardMoveBlock = mainSource.slice(
      mainSource.indexOf('function moveBoardCard('),
      mainSource.indexOf('function boardFocus('),
    );
    expect(boardMoveBlock).toContain("if (to === 'Banished')");
    const banishedBranch = boardMoveBlock.slice(
      boardMoveBlock.indexOf("if (to === 'Banished')"),
      boardMoveBlock.indexOf('doExorcise(id);'),
    );
    expect(banishedBranch).toContain('toggleDisclosure(');
    expect(banishedBranch).not.toContain('render()');

    // case 'board-menu' lazily mounts moveMenuPanel and wires aria-controls before toggleDisclosure
    const boardMenuCase = mainSource.slice(
      mainSource.indexOf("case 'board-menu':"),
      mainSource.indexOf("case 'board-move':"),
    );
    expect(boardMenuCase).toContain('board.moveMenuPanel(');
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

    // Grimoire structural block edits use surgical patchPageBlocks rather than full render()/renderPage()
    const grimoireHandlers = [
      ['onBlockInput', 'function onBlockInput(', 'function removeBlock('],
      ['removeBlock', 'function removeBlock(', 'function shiftBlock('],
      ['shiftBlock', 'function shiftBlock(', 'function splitBlock('],
      ['splitBlock', 'function splitBlock(', 'function insertTextBlockAfter('],
      ['insertTextBlockAfter', 'function insertTextBlockAfter(', 'function checkTitle('],
    ];
    for (const [name, startMarker, endMarker] of grimoireHandlers) {
      const start = mainSource.indexOf(startMarker);
      const end = mainSource.indexOf(endMarker);
      expect(start, `Missing ${name}`).toBeGreaterThan(-1);
      expect(end, `Missing end marker for ${name}`).toBeGreaterThan(start);
      const body = mainSource.slice(start, end);
      expect(body, `${name} should use patchPageBlocks`).toContain('patchPageBlocks(');
      expect(body, `${name} should not call renderPage()`).not.toContain('renderPage(');
      expect(body, `${name} should not call render()`).not.toContain('render(');
    }

    // shiftBlock uses index bounds checks instead of serializing all block IDs with .join()
    const shiftBlockBody = mainSource.slice(
      mainSource.indexOf('function shiftBlock('),
      mainSource.indexOf('function splitBlock('),
    );
    expect(shiftBlockBody).not.toContain('.join(');

    // openPage/updateOpenPage use cached index and direct block updates avoid O(P + B) array cloning
    const updateOpenPageBody = mainSource.slice(
      mainSource.indexOf('function updateOpenPage('),
      mainSource.indexOf('function updateOpenBlockDirect('),
    );
    expect(updateOpenPageBody).toContain('findOpenPageIndex()');
    expect(updateOpenPageBody).not.toContain('pages.map(');

    const onBlockInputBody = mainSource.slice(
      mainSource.indexOf('function onBlockInput('),
      mainSource.indexOf('function removeBlock('),
    );
    expect(onBlockInputBody).toContain('updateOpenBlockDirect(');
    expect(onBlockInputBody).not.toContain('p.blocks.map(');
  });
});
