import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  COLUMNS,
  BANISHED_WINDOW_MS,
  columnOf,
  boardModel,
  setProgress,
} from '../src/board.js';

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
