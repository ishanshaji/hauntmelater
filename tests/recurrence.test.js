import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { nextOccurrence, spawnNext, isRecurring, RECURRENCE, RECURRENCE_LABELS } from '../src/recurrence.js';

const DAY = 24 * 3600 * 1000;
const YEAR = 365.25 * DAY;
const STEP_DAYS = { daily: 1, weekly: 7 };

const lastDayOfMonth = (y, m) => new Date(y, m + 1, 0).getDate();

/** Whole local calendar days from date a to date b (DST-independent). */
const calendarDays = (a, b) =>
  Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
      DAY,
  );

/** Reference: the k-th local occurrence after base (independent of src). */
function referenceOccurrence(base, recurrence, k) {
  if (recurrence === 'monthly') {
    const t = new Date(base.getFullYear(), base.getMonth() + k, 1);
    const day = Math.min(base.getDate(), lastDayOfMonth(t.getFullYear(), t.getMonth()));
    return new Date(t.getFullYear(), t.getMonth(), day, base.getHours(), base.getMinutes());
  }
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + k * STEP_DAYS[recurrence],
    base.getHours(),
    base.getMinutes(),
  );
}

// Original dueAt built from local fields with local hour 4–22. DST spring-forward
// gaps (and fall-back repeats) sit around midnight–3am in practically every time
// zone, so keeping hours in 4–22 means every occurrence's local hour:minute
// exists exactly once and the "same local hour and minute" invariant is well
// defined whatever TZ the tests run in.
const baseArb = fc
  .record({
    y: fc.integer({ min: 2000, max: 2035 }),
    m: fc.integer({ min: 0, max: 11 }),
    d: fc.integer({ min: 1, max: 31 }),
    h: fc.integer({ min: 4, max: 22 }),
    min: fc.integer({ min: 0, max: 59 }),
  })
  .map(({ y, m, d, h, min }) => new Date(y, m, Math.min(d, lastDayOfMonth(y, m)), h, min));

const recurrenceArb = fc.constantFrom('daily', 'weekly', 'monthly');

// Feature: haunt-me-later-refinement, Property 4: Recurrence next-occurrence invariant
describe('Property 4: Recurrence next-occurrence invariant', () => {
  /** **Validates: Requirements 2.6** */
  it('next dueAt is after now, keeps local hour:minute, is a whole number of periods and is the first one', () => {
    fc.assert(
      fc.property(
        baseArb,
        recurrenceArb,
        fc.integer({ min: -Math.floor(5 * YEAR), max: Math.floor(5 * YEAR) }),
        (base, recurrence, offset) => {
          const now = base.getTime() + offset;
          const iso = nextOccurrence(base.toISOString(), recurrence, now);
          expect(iso).not.toBeNull();
          const next = new Date(iso);

          // Strictly later than now (and than the original, since ≥ 1 period is added).
          expect(next.getTime()).toBeGreaterThan(now);
          expect(next.getTime()).toBeGreaterThan(base.getTime());

          // Same local hour and minute.
          expect(next.getHours()).toBe(base.getHours());
          expect(next.getMinutes()).toBe(base.getMinutes());

          // Whole number of periods after the original.
          let k;
          if (recurrence === 'monthly') {
            k =
              (next.getFullYear() - base.getFullYear()) * 12 +
              (next.getMonth() - base.getMonth());
            expect(next.getDate()).toBe(
              Math.min(base.getDate(), lastDayOfMonth(next.getFullYear(), next.getMonth())),
            );
          } else {
            const days = calendarDays(base, next);
            expect(days % STEP_DAYS[recurrence]).toBe(0);
            k = days / STEP_DAYS[recurrence];
          }
          expect(k).toBeGreaterThanOrEqual(1);
          expect(referenceOccurrence(base, recurrence, k).getTime()).toBe(next.getTime());

          // Minimality: one period earlier is the original itself or not after now.
          if (k > 1) {
            expect(referenceOccurrence(base, recurrence, k - 1).getTime()).toBeLessThanOrEqual(now);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

// Unit tests: recurrence edge cases (Requirements 2.3, 2.4).
// Dates are built with local constructors so they pass in any time zone.
const local = (y, m, d, h = 9, min = 30) => new Date(y, m, d, h, min);
const next = (date, recurrence, now = date.getTime()) =>
  nextOccurrence(date.toISOString(), recurrence, now);

describe('nextOccurrence edge cases', () => {
  it('monthly from Jan 31 clamps to Feb 28 in a common year', () => {
    expect(next(local(2026, 0, 31), 'monthly')).toBe(local(2026, 1, 28).toISOString());
  });

  it('monthly from Jan 31 clamps to Feb 29 in a leap year', () => {
    expect(next(local(2028, 0, 31), 'monthly')).toBe(local(2028, 1, 29).toISOString());
  });

  it('monthly clamps from the original day without drift: Jan 31 → Feb 28 → Mar 31', () => {
    const base = local(2026, 0, 31);
    const now = local(2026, 2, 1).getTime(); // after Feb 28
    expect(next(base, 'monthly', now)).toBe(local(2026, 2, 31).toISOString());
  });

  it('monthly Mar 31 → Apr 30 → May 31', () => {
    const base = local(2026, 2, 31);
    expect(next(base, 'monthly')).toBe(local(2026, 3, 30).toISOString());
    expect(next(base, 'monthly', local(2026, 4, 1).getTime())).toBe(
      local(2026, 4, 31).toISOString(),
    );
  });

  it('monthly Dec 31 rolls into January of the next year', () => {
    expect(next(local(2026, 11, 31), 'monthly')).toBe(local(2027, 0, 31).toISOString());
  });

  it('daily across the US spring DST change (2026-03-08) keeps 09:30 local', () => {
    const result = new Date(next(local(2026, 2, 7), 'daily'));
    expect(result.toISOString()).toBe(local(2026, 2, 8).toISOString());
    expect(result.getHours()).toBe(9);
    expect(result.getMinutes()).toBe(30);
  });

  it('weekly across the EU autumn DST change (2026-10-25) keeps 09:30 local', () => {
    const result = new Date(next(local(2026, 9, 22), 'weekly'));
    expect(result.toISOString()).toBe(local(2026, 9, 29).toISOString());
    expect(result.getHours()).toBe(9);
  });

  it('monthly across the US autumn DST change (2026-11-01) keeps 09:30 local', () => {
    const result = new Date(next(local(2026, 9, 15), 'monthly'));
    expect(result.toISOString()).toBe(local(2026, 10, 15).toISOString());
    expect(result.getHours()).toBe(9);
  });

  it('weekly adds 7 calendar days', () => {
    expect(next(local(2026, 4, 1), 'weekly')).toBe(local(2026, 4, 8).toISOString());
  });

  it('adds at least one period even when completed before dueAt', () => {
    const base = local(2026, 4, 10);
    const earlyNow = local(2026, 4, 1).getTime();
    expect(next(base, 'daily', earlyNow)).toBe(local(2026, 4, 11).toISOString());
  });

  it('skips missed periods to the first occurrence after now', () => {
    const base = local(2026, 4, 1);
    const now = local(2026, 4, 5, 12, 0).getTime();
    expect(next(base, 'daily', now)).toBe(local(2026, 4, 6).toISOString());
  });

  it("'none' has no next occurrence", () => {
    expect(next(local(2026, 4, 1), 'none')).toBeNull();
  });

  it('unknown recurrence returns null', () => {
    expect(next(local(2026, 4, 1), 'yearly')).toBeNull();
    expect(next(local(2026, 4, 1), undefined)).toBeNull();
  });

  it('invalid dueAt returns null', () => {
    expect(nextOccurrence('not a date', 'daily', 0)).toBeNull();
    expect(nextOccurrence(undefined, 'weekly', 0)).toBeNull();
  });

  it('non-finite now returns null', () => {
    expect(nextOccurrence(local(2026, 4, 1).toISOString(), 'daily', NaN)).toBeNull();
  });
});

describe('spawnNext', () => {
  const original = {
    id: 'old-id',
    title: 'Pay rent',
    note: 'Landlord portal',
    type: 'money',
    recurrence: 'monthly',
    dueAt: local(2026, 0, 31).toISOString(),
    createdAt: local(2026, 0, 1).toISOString(),
    snoozeCount: 4,
    status: 'done',
    completedAt: local(2026, 0, 30).toISOString(),
    notifiedStages: [1, 2, 3],
    progress: 'banished',
    bargained: true,
  };

  it('creates a fresh active reminder for the next occurrence', () => {
    const now = local(2026, 0, 30).getTime();
    const snapshot = structuredClone(original);
    const spawned = spawnNext(original, now, 'new-id');

    expect(spawned).toEqual({
      id: 'new-id',
      title: 'Pay rent',
      note: 'Landlord portal',
      type: 'money',
      recurrence: 'monthly',
      dueAt: local(2026, 1, 28).toISOString(),
      createdAt: new Date(now).toISOString(),
      snoozeCount: 0,
      status: 'active',
      completedAt: null,
      notifiedStages: [],
      progress: 'todo',
      bargained: false,
    });
    expect(spawned.id).not.toBe(original.id);
    expect(original).toEqual(snapshot);
  });

  it("returns null for recurrence 'none' or missing recurrence", () => {
    const now = local(2026, 0, 30).getTime();
    expect(spawnNext({ ...original, recurrence: 'none' }, now, 'x')).toBeNull();
    const { recurrence, ...noRecurrence } = original;
    expect(spawnNext(noRecurrence, now, 'x')).toBeNull();
  });

  it('defaults a missing note to an empty string', () => {
    const { note, ...noNote } = original;
    const spawned = spawnNext(noNote, local(2026, 0, 30).getTime(), 'new-id');
    expect(spawned.note).toBe('');
  });
});

describe('isRecurring and RECURRENCE_LABELS', () => {
  it('labels every Recurrence option', () => {
    expect(RECURRENCE.map((k) => RECURRENCE_LABELS[k])).toEqual(['None', 'Daily', 'Weekly', 'Monthly']);
  });

  it('treats none, missing and unknown values as not recurring', () => {
    expect(isRecurring({ recurrence: 'none' })).toBe(false);
    expect(isRecurring({})).toBe(false);
    expect(isRecurring({ recurrence: 'yearly' })).toBe(false);
    expect(isRecurring(null)).toBe(false);
    expect(['daily', 'weekly', 'monthly'].every((recurrence) => isRecurring({ recurrence }))).toBe(true);
  });
});
