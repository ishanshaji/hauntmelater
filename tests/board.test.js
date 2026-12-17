import { describe, it, expect, vi } from 'vitest';
import fc from 'fast-check';
import {
  COLUMNS,
  BANISHED_WINDOW_MS,
  columnOf,
  boardModel,
  boardModelEntries,
  setProgress,
} from '../src/board.js';
import { boardView, moveMenuPanel } from '../src/views/board.js';
import { formatCountdown } from '../src/logic.js';

const NOW = Date.parse('2026-10-31T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

function rem(over = {}) {
  return {
    id: 'r1',
    title: 'Task',
    type: 'other',
    dueAt: iso(NOW + DAY),
    status: 'active',
    snoozeCount: 0,
    progress: 'todo',
    createdAt: iso(NOW - DAY),
    ...over,
  };
}

describe('columnOf', () => {
  it('maps active progress to Summoned / Haunting', () => {
    expect(columnOf(rem({ progress: 'todo' }), NOW)).toBe('Summoned');
    expect(columnOf(rem({ progress: 'doing' }), NOW)).toBe('Haunting');
    expect(columnOf(rem({ progress: undefined }), NOW)).toBe('Summoned');
  });

  it('shows done reminders as Banished only within 7 days', () => {
    const at = (ms) => rem({ status: 'done', completedAt: iso(ms) });
    expect(columnOf(at(NOW - DAY), NOW)).toBe('Banished');
    expect(columnOf(at(NOW - BANISHED_WINDOW_MS), NOW)).toBe('Banished');
    expect(columnOf(at(NOW - BANISHED_WINDOW_MS - 1), NOW)).toBeNull();
    expect(columnOf(rem({ status: 'done', completedAt: undefined }), NOW)).toBeNull();
  });
});

describe('boardModel', () => {
  it('has the three columns, each sorted by dueAt', () => {
    const list = [
      rem({ id: 'a', dueAt: iso(NOW + 3 * DAY) }),
      rem({ id: 'b', dueAt: iso(NOW + DAY) }),
      rem({ id: 'c', progress: 'doing', dueAt: iso(NOW + 5 * DAY) }),
      rem({ id: 'd', progress: 'doing', dueAt: iso(NOW - DAY) }),
      rem({ id: 'e', status: 'done', completedAt: iso(NOW - DAY), dueAt: iso(NOW) }),
      rem({ id: 'f', status: 'done', completedAt: iso(NOW - 2 * DAY), dueAt: iso(NOW - 2 * DAY) }),
      rem({ id: 'g', status: 'done', completedAt: iso(NOW - 8 * DAY) }),
    ];
    const m = boardModel(list, NOW);
    expect(Object.keys(m)).toEqual(COLUMNS);
    expect(m.Summoned.map((r) => r.id)).toEqual(['b', 'a']);
    expect(m.Haunting.map((r) => r.id)).toEqual(['d', 'c']);
    expect(m.Banished.map((r) => r.id)).toEqual(['f', 'e']);
  });

  it('sorts missing or invalid dueAt last and preserves input order on ties', () => {
    const tieTime = iso(NOW + 2 * DAY);
    const list = [
      rem({ id: 'inv-1', dueAt: 'not-a-date' }),
      rem({ id: 'tie-1', dueAt: tieTime }),
      rem({ id: 'miss-1', dueAt: undefined }),
      rem({ id: 'early', dueAt: iso(NOW + DAY) }),
      rem({ id: 'tie-2', dueAt: tieTime }),
      rem({ id: 'inv-2', dueAt: '' }),
    ];
    const m = boardModel(list, NOW);
    expect(m.Summoned.map((r) => r.id)).toEqual(['early', 'tie-1', 'tie-2', 'inv-1', 'miss-1', 'inv-2']);

    const entries = boardModelEntries(list, NOW);
    expect(entries.Summoned.slice(3).every((e) => Number.isNaN(e.dueMs) && e.sortKey === Infinity)).toBe(true);
  });

  it('handles completedAt window boundaries and future timestamps under demo time travel', () => {
    const list = [
      rem({ id: 'exact-edge', status: 'done', completedAt: iso(NOW - BANISHED_WINDOW_MS), dueAt: iso(NOW + 2 * DAY) }),
      rem({ id: 'past-edge', status: 'done', completedAt: iso(NOW - BANISHED_WINDOW_MS - 1), dueAt: iso(NOW) }),
      rem({ id: 'future-done', status: 'done', completedAt: iso(NOW + DAY), dueAt: iso(NOW + DAY) }),
      rem({ id: 'invalid-done', status: 'done', completedAt: 'invalid', dueAt: iso(NOW) }),
      rem({ id: 'missing-done', status: 'done', completedAt: undefined, dueAt: iso(NOW) }),
    ];
    const m = boardModel(list, NOW);
    expect(m.Banished.map((r) => r.id)).toEqual(['future-done', 'exact-edge']);
  });

  it('parses timestamps linearly per card rather than O(N log N) during sort', () => {
    const count = 200;
    const activeOnly = Array.from({ length: count }, (_, i) =>
      rem({ id: `a${i}`, dueAt: iso(NOW + ((count - i) * 60 * 1000)) }),
    );
    const spy = vi.spyOn(Date, 'parse');
    try {
      const m = boardModel(activeOnly, NOW);
      expect(m.Summoned).toHaveLength(count);
      // Exactly 1 Date.parse per active reminder (dueAt), never during Array.prototype.sort
      expect(spy).toHaveBeenCalledTimes(count);

      spy.mockClear();
      const mixed = [
        ...activeOnly.slice(0, 50),
        ...Array.from({ length: 30 }, (_, i) =>
          rem({
            id: `d-in-${i}`,
            status: 'done',
            completedAt: iso(NOW - i * 1000),
            dueAt: iso(NOW - (30 - i) * 1000),
          }),
        ),
        ...Array.from({ length: 20 }, (_, i) =>
          rem({
            id: `d-out-${i}`,
            status: 'done',
            completedAt: iso(NOW - BANISHED_WINDOW_MS - 1000 - i),
            dueAt: iso(NOW),
          }),
        ),
      ];
      const m2 = boardModel(mixed, NOW);
      expect(m2.Summoned).toHaveLength(50);
      expect(m2.Banished).toHaveLength(30);
      // 50 active (1 each) + 30 visible done (2 each: completedAt + dueAt) + 20 hidden done (1 each: completedAt) = 130
      expect(spy).toHaveBeenCalledTimes(130);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('boardView', () => {
  it('renders exact expected HTML for active, banished, open menu, escaping, and unknown ghost types', () => {
    const dueCalmMaxHaunt = iso(NOW + 48 * 3600 * 1000);
    const dueUnknown = 'bad-date';
    const completedAt = iso(NOW - DAY);
    const reminders = [
      rem({
        id: 'a&"1',
        title: 'Read <Ch.1> & "notes" \'now\'',
        type: 'study',
        dueAt: dueCalmMaxHaunt,
        snoozeCount: 3,
        progress: 'todo',
        recurrence: 'weekly',
      }),
      rem({
        id: 'u1',
        title: 'Mystery',
        type: 'unknown-spirit',
        dueAt: dueUnknown,
        snoozeCount: 0,
        progress: 'doing',
      }),
      rem({
        id: 'b1',
        title: 'Done <task>',
        type: 'other',
        status: 'done',
        completedAt,
        dueAt: iso(NOW - DAY),
      }),
    ];

    const html = boardView({ reminders, now: NOW, openMenu: 'a&"1' });
    const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const expectedBanishedDate = dayShort.format(Date.parse(completedAt));
    const expectedCountdown1 = formatCountdown(Date.parse(dueCalmMaxHaunt), NOW);
    const expectedCountdownUnknown = formatCountdown(NaN, NOW);

    const expected = `<section class="board" aria-labelledby="view-title">
    <div class="board-header">
      <h1 id="view-title" tabindex="-1">Board</h1>
      <p class="dim board-hint">Drag a ghost to another column, or use Move to. Dropping on Banished exorcises it.</p>
    </div>
    <div class="board-cols"><section class="board-col board-col-summoned" data-drop="Summoned" aria-labelledby="board-col-summoned">
      <h2 id="board-col-summoned">Summoned <span class="board-count" aria-hidden="true">1</span>
        <span class="sr-only">, 1 card</span></h2>
      <ul class="board-list"><li class="board-card level-3" draggable="true" data-id="a&amp;&quot;1" data-col="Summoned">
    <div class="portrait-frame"><picture><source type="image/webp" srcset="/art/study-128.webp 128w, /art/study-256.webp 256w, /art/study-520.webp 520w" sizes="48px"><img class="ghost-portrait" src="/art/study.jpg" srcset="/art/study-128.jpg 128w, /art/study-256.jpg 256w, /art/study.jpg 520w" sizes="48px" width="520" height="520" alt="" loading="lazy" decoding="async" draggable="false"></picture></div>
    <div class="board-card-body">
      <h3>Read &lt;Ch.1&gt; &amp; &quot;notes&quot; &#39;now&#39;</h3>
      <p class="meta">Phantom Scholar <span class="repeats">· <span aria-hidden="true">↻</span><span class="sr-only">Repeats</span> Weekly</span> <span class="snoozed">· Snoozed 3×</span></p>
      <p class="board-due"><span class="countdown" data-due="${dueCalmMaxHaunt}">${expectedCountdown1}</span>
        <span class="stage stage-3">Max haunt</span></p>
    </div>
    <div class="board-card-actions"><button type="button" class="btn small board-move-btn" data-action="board-menu" data-id="a&amp;&quot;1"
      aria-expanded="true" aria-controls="bm-a&amp;&quot;1">Move to<span class="sr-only">, Read &lt;Ch.1&gt; &amp; &quot;notes&quot; &#39;now&#39;</span></button>
    <div class="board-menu" id="bm-a&amp;&quot;1" role="group" aria-label="Move Read &lt;Ch.1&gt; &amp; &quot;notes&quot; &#39;now&#39; to" >
      <button type="button" class="btn small"
        data-action="board-move" data-id="a&amp;&quot;1" data-to="Haunting">Haunting</button><button type="button" class="btn small complete"
        data-action="board-move" data-id="a&amp;&quot;1" data-to="Banished">Banished (Exorcise)</button>
    </div>
      <button type="button" class="btn small ghosty board-cal-btn" data-action="add-calendar" data-id="a&amp;&quot;1">Add to calendar<span class="sr-only">: Read &lt;Ch.1&gt; &amp; &quot;notes&quot; &#39;now&#39;</span></button></div>
  </li></ul>
    </section><section class="board-col board-col-haunting" data-drop="Haunting" aria-labelledby="board-col-haunting">
      <h2 id="board-col-haunting">Haunting <span class="board-count" aria-hidden="true">1</span>
        <span class="sr-only">, 1 card</span></h2>
      <ul class="board-list"><li class="board-card level-0" draggable="true" data-id="u1" data-col="Haunting">
    <div class="portrait-frame"><img class="ghost-portrait" src="/art/unknown-spirit.jpg" width="520" height="520" alt="" loading="lazy" decoding="async" draggable="false"></div>
    <div class="board-card-body">
      <h3>Mystery</h3>
      <p class="meta">Ghost</p>
      <p class="board-due"><span class="countdown" data-due="bad-date">${expectedCountdownUnknown}</span>
        <span class="stage stage-0">Calm</span></p>
    </div>
    <div class="board-card-actions"><button type="button" class="btn small board-move-btn" data-action="board-menu" data-id="u1"
      aria-expanded="false">Move to<span class="sr-only">, Mystery</span></button>
      <button type="button" class="btn small ghosty board-cal-btn" data-action="add-calendar" data-id="u1">Add to calendar<span class="sr-only">: Mystery</span></button></div>
  </li></ul>
    </section><section class="board-col board-col-banished" data-drop="Banished" aria-labelledby="board-col-banished">
      <h2 id="board-col-banished">Banished <span class="board-count" aria-hidden="true">1</span>
        <span class="sr-only">, 1 card</span></h2>
      <ul class="board-list"><li class="board-card is-banished" data-id="b1" data-col="Banished">
    <span class="board-tomb" aria-hidden="true">†</span>
    <div class="board-card-body">
      <h3>Done &lt;task&gt;</h3>
      <p class="meta">Banished ${expectedBanishedDate}</p>
    </div>
  </li></ul>
    </section></div>
  </section>`;

    expect(html).toBe(expected);
  });

  it('renders empty state copy when all columns are empty', () => {
    const html = boardView({ reminders: [], now: NOW });
    expect(html).toContain('<p class="board-empty">No ghosts waiting.</p>');
    expect(html).toContain('<p class="board-empty">Nothing in progress.</p>');
    expect(html).toContain('<p class="board-empty">No ghosts banished this week.</p>');
  });

  it('omits .board-menu and board-move buttons when openMenu is null and matches moveMenuPanel when open', () => {
    const r1 = rem({
      id: 'a&"1',
      title: 'Read <Ch.1> & "notes"',
      progress: 'todo',
    });
    const r2 = rem({
      id: 'h1',
      title: 'In progress',
      progress: 'doing',
    });

    const closedHtml = boardView({ reminders: [r1, r2], now: NOW, openMenu: null });
    expect(closedHtml).not.toContain('class="board-menu"');
    expect(closedHtml).not.toContain('data-action="board-move"');
    expect(closedHtml).not.toContain('aria-controls=');
    expect(closedHtml).toContain('aria-expanded="false"');

    const openHtml = boardView({ reminders: [r1, r2], now: NOW, openMenu: r1.id });
    const openPanel = moveMenuPanel(r1, 'Summoned', true);
    expect(openHtml).toContain(openPanel);
    expect(openHtml).toContain('aria-expanded="true" aria-controls="bm-a&amp;&quot;1"');
    expect(openHtml.match(/class="board-menu"/g)).toHaveLength(1);

    const hiddenPanel = moveMenuPanel(r1, 'Summoned');
    expect(hiddenPanel).toContain('id="bm-a&amp;&quot;1"');
    expect(hiddenPanel).toContain('aria-label="Move Read &lt;Ch.1&gt; &amp; &quot;notes&quot; to" hidden>');
    expect(hiddenPanel).toContain('data-action="board-move" data-id="a&amp;&quot;1" data-to="Haunting"');
    expect(hiddenPanel).toContain('data-action="board-move" data-id="a&amp;&quot;1" data-to="Banished"');

    expect(moveMenuPanel(r1, 'Banished', false)).toBe('');
    expect(moveMenuPanel(r1, null, false)).toBe('');
    expect(moveMenuPanel(null, 'Summoned', false)).toBe('');
  });
});

describe('setProgress', () => {
  it('ignores invalid progress, unknown ids and done reminders', () => {
    const list = [rem({ id: 'a' }), rem({ id: 'b', status: 'done', completedAt: iso(NOW) })];
    expect(setProgress(list, 'a', 'done')).toEqual(list);
    expect(setProgress(list, 'zzz', 'doing')).toEqual(list);
    expect(setProgress(list, 'b', 'doing')).toEqual(list);
  });
});

// ---- generators -----------------------------------------------------------

const MIN = Date.parse('2026-01-01T00:00:00.000Z');
const MAX = Date.parse('2027-12-31T00:00:00.000Z');
const timeArb = fc.integer({ min: MIN, max: MAX }).map(iso);
const progressArb = fc.constantFrom('todo', 'doing');

const activeArb = fc.record({
  title: fc.string({ minLength: 1, maxLength: 20 }),
  type: fc.constantFrom('study', 'health', 'money', 'other'),
  dueAt: timeArb,
  status: fc.constant('active'),
  snoozeCount: fc.integer({ min: 0, max: 10 }),
  progress: progressArb,
  createdAt: timeArb,
});

const doneArb = fc.record({
  title: fc.string({ minLength: 1, maxLength: 20 }),
  type: fc.constantFrom('study', 'health', 'money', 'other'),
  dueAt: timeArb,
  status: fc.constant('done'),
  snoozeCount: fc.integer({ min: 0, max: 10 }),
  progress: progressArb,
  createdAt: timeArb,
  completedAt: timeArb,
});

// A list with unique ids that always contains at least one active reminder,
// plus the index of an active reminder to move.
const scenarioArb = fc
  .tuple(
    fc.array(fc.oneof(activeArb, doneArb), { maxLength: 15 }),
    activeArb,
    fc.nat(),
  )
  .map(([others, target, pos]) => {
    const at = pos % (others.length + 1);
    const raw = [...others.slice(0, at), target, ...others.slice(at)];
    const list = raw.map((r, i) => ({ ...r, id: `r${i}` }));
    return { list, moveId: `r${at}` };
  });

const countActive = (list) => list.filter((r) => r.status === 'active').length;

// Feature: haunt-me-later-refinement, Property 12: Board move preserves count and changes only one progress
describe('Property 12: Board move preserves count and changes only one progress', () => {
  /** **Validates: Requirements 15.7** */
  it('moving between Summoned and Haunting changes only the moved progress', () => {
    fc.assert(
      fc.property(
        scenarioArb,
        progressArb,
        fc.integer({ min: MIN, max: MAX }),
        ({ list, moveId }, target, now) => {
          const snapshot = structuredClone(list);
          const next = setProgress(list, moveId, target);

          expect(list).toEqual(snapshot); // input not mutated
          expect(next).not.toBe(list);
          expect(next.length).toBe(list.length);
          expect(countActive(next)).toBe(countActive(list));

          for (let i = 0; i < list.length; i++) {
            if (list[i].id === moveId) {
              expect(next[i]).toEqual({ ...list[i], progress: target });
            } else {
              expect(next[i]).toEqual(list[i]);
            }
          }

          const col = target === 'doing' ? 'Haunting' : 'Summoned';
          const model = boardModel(next, now);
          expect(model[col].some((r) => r.id === moveId)).toBe(true);
          const other = col === 'Haunting' ? 'Summoned' : 'Haunting';
          expect(model[other].some((r) => r.id === moveId)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
