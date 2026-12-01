import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { dayKey, monthGrid, bucketByDay, newReminderTimeFor } from '../src/calendar.js';

// Expected local date one calendar day after `d`, compared by y/m/d (DST-safe).
function nextDayKey(d) {
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
}

describe('monthGrid', () => {
  // Feature: haunt-me-later-refinement, Property 13: Month grid shape invariant
  // **Validates: Requirements 16.8**
  it('has 42 consecutive local dates starting on a Monday and covers the whole month', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1970, max: 2100 }), fc.integer({ min: 0, max: 11 }), (year, month) => {
        const grid = monthGrid(year, month);

        expect(grid).toHaveLength(42);
        expect(grid[0].getDay()).toBe(1);

        for (let i = 1; i < grid.length; i++) {
          expect(dayKey(grid[i])).toBe(nextDayKey(grid[i - 1]));
        }

        const keys = new Set(grid.map(dayKey));
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        for (let day = 1; day <= daysInMonth; day++) {
          expect(keys.has(dayKey(new Date(year, month, day)))).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('starts on the 1st when the month begins on a Monday (June 2026)', () => {
    const grid = monthGrid(2026, 5);
    expect(dayKey(grid[0])).toBe('2026-06-01');
    expect(dayKey(grid[41])).toBe('2026-07-12');
  });
});

describe('bucketByDay', () => {
  const DAY = 24 * 60 * 60 * 1000;

  // Feature: haunt-me-later-refinement, Property 14: Calendar bucketing places each reminder once
  // **Validates: Requirements 16.9**
  it('places every in-grid reminder in exactly one day cell and out-of-grid reminders nowhere', () => {
    const specArb = fc.record({
      // Offset from the grid start, ranging from 10 days before to 10 days after the 42-day grid.
      offsetMs: fc.integer({ min: -10 * DAY, max: 52 * DAY }),
      done: fc.boolean(),
    });

    fc.assert(
      fc.property(
        fc.integer({ min: 1970, max: 2100 }),
        fc.integer({ min: 0, max: 11 }),
        fc.array(specArb, { maxLength: 40 }),
        (year, month, specs) => {
          const grid = monthGrid(year, month);
          const start = grid[0].getTime();
          const reminders = specs.map((s, i) => {
            const iso = new Date(start + s.offsetMs).toISOString();
            return s.done
              ? { id: `r${i}`, status: 'done', dueAt: new Date(start - 100 * DAY).toISOString(), completedAt: iso }
              : { id: `r${i}`, status: 'active', dueAt: iso };
          });

          const buckets = bucketByDay(reminders, grid);
          const gridKeys = grid.map(dayKey);

          // One array per grid day, and nothing else.
          expect(Object.keys(buckets).sort()).toEqual([...gridKeys].sort());

          const placed = new Map();
          for (const [key, list] of Object.entries(buckets)) {
            for (const r of list) {
              placed.set(r.id, [...(placed.get(r.id) ?? []), key]);
            }
            // Each day's list is sorted by time, ties by id.
            const timeOf = (r) => new Date(r.status === 'done' ? r.completedAt : r.dueAt).getTime();
            for (let i = 1; i < list.length; i++) {
              const a = list[i - 1];
              const b = list[i];
              expect(timeOf(a) < timeOf(b) || (timeOf(a) === timeOf(b) && a.id <= b.id)).toBe(true);
            }
          }

          const keySet = new Set(gridKeys);
          for (const r of reminders) {
            const expectedKey = dayKey(r.status === 'done' ? r.completedAt : r.dueAt);
            if (keySet.has(expectedKey)) {
              expect(placed.get(r.id)).toEqual([expectedKey]);
            } else {
              expect(placed.has(r.id)).toBe(false);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('newReminderTimeFor', () => {
  // **Validates: Requirements 16.4**
  const at = (y, m, d, h = 0, min = 0) => new Date(y, m, d, h, min).getTime();

  it('uses 09:00 local on a future day', () => {
    const now = at(2026, 5, 10, 15, 30);
    expect(newReminderTimeFor(new Date(2026, 5, 12), now)).toBe(at(2026, 5, 12, 9));
  });

  it('uses 09:00 today when it is still before 09:00', () => {
    const now = at(2026, 5, 10, 7, 45);
    expect(newReminderTimeFor(new Date(2026, 5, 10), now)).toBe(at(2026, 5, 10, 9));
  });

  it('uses 09:00 today when now is exactly 09:00', () => {
    const now = at(2026, 5, 10, 9);
    expect(newReminderTimeFor(new Date(2026, 5, 10), now)).toBe(at(2026, 5, 10, 9));
  });

  it('uses the next whole hour today when 09:00 has passed', () => {
    const now = at(2026, 5, 10, 14, 20);
    expect(newReminderTimeFor(new Date(2026, 5, 10), now)).toBe(at(2026, 5, 10, 15));
  });

  it('moves strictly past now when now is exactly on the hour', () => {
    const now = at(2026, 5, 10, 10);
    expect(newReminderTimeFor(new Date(2026, 5, 10), now)).toBe(at(2026, 5, 10, 11));
  });

  it('rolls over to 00:00 the next day when now is in the 23:00 hour', () => {
    const now = at(2026, 5, 10, 23, 15);
    expect(newReminderTimeFor(new Date(2026, 5, 10), now)).toBe(at(2026, 5, 11, 0));
  });
});
