import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  dayKey, monthGrid, bucketByDay, newReminderTimeFor,
  stepCalendarDay, rowBoundaryDay, shiftMonthDay, defaultActiveDay,
} from '../src/calendar.js';
import { calendarView } from '../src/views/calendar.js';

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

describe('grid navigation helpers', () => {
  it('stepCalendarDay steps forward and backward across month, year, and DST boundaries', () => {
    expect(stepCalendarDay('2026-12-14', 1)).toBe('2026-12-15');
    expect(stepCalendarDay('2026-12-14', -1)).toBe('2026-12-13');
    expect(stepCalendarDay('2026-12-14', 7)).toBe('2026-12-21');
    expect(stepCalendarDay('2026-12-14', -7)).toBe('2026-12-07');
    expect(stepCalendarDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(stepCalendarDay('2026-01-01', -1)).toBe('2025-12-31');
    // US spring-forward and fall-back DST dates
    expect(stepCalendarDay('2026-03-08', 1)).toBe('2026-03-09');
    expect(stepCalendarDay('2026-11-01', 1)).toBe('2026-11-02');
  });

  it('rowBoundaryDay returns Monday for start and Sunday for end', () => {
    // 2026-12-14 is Monday; 2026-12-20 is Sunday.
    expect(rowBoundaryDay('2026-12-14', 'start')).toBe('2026-12-14');
    expect(rowBoundaryDay('2026-12-14', 'end')).toBe('2026-12-20');
    expect(rowBoundaryDay('2026-12-17', 'start')).toBe('2026-12-14');
    expect(rowBoundaryDay('2026-12-17', 'end')).toBe('2026-12-20');
    expect(rowBoundaryDay('2026-12-20', 'start')).toBe('2026-12-14');
    expect(rowBoundaryDay('2026-12-20', 'end')).toBe('2026-12-20');
  });

  it('shiftMonthDay clamps to the last day of shorter months and rolls over years', () => {
    expect(shiftMonthDay('2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftMonthDay('2024-01-31', 1)).toBe('2024-02-29');
    expect(shiftMonthDay('2026-03-31', -1)).toBe('2026-02-28');
    expect(shiftMonthDay('2026-05-31', -1)).toBe('2026-04-30');
    expect(shiftMonthDay('2026-12-14', 1)).toBe('2027-01-14');
    expect(shiftMonthDay('2026-01-14', -1)).toBe('2025-12-14');
  });

  it('defaultActiveDay picks today when visible in grid, otherwise the 1st of the month', () => {
    const decGrid = monthGrid(2026, 11);
    expect(defaultActiveDay(decGrid, 2026, 11, '2026-12-14')).toBe('2026-12-14');
    expect(defaultActiveDay(decGrid, 2026, 11, '2026-06-10')).toBe('2026-12-01');
  });
});

describe('calendarView roving tabindex and accessible markup', () => {
  const nowMs = new Date(2026, 11, 14, 13, 0).getTime();
  const makeReminder = (id, y, m, d, h) => ({
    id,
    title: `Task ${id}`,
    status: 'active',
    dueAt: new Date(y, m, d, h, 0).toISOString(),
    createdAt: new Date(2026, 11, 1, 9, 0).toISOString(),
    snoozeCount: 0,
  });

  const sampleReminders = [
    // Overdue reminder on a past day (Dec 10)
    makeReminder('past1', 2026, 11, 10, 10),
    // 5 reminders on today (Dec 14) -> 3 shown + "+2 more"
    makeReminder('t1', 2026, 11, 14, 13),
    makeReminder('t2', 2026, 11, 14, 14),
    makeReminder('t3', 2026, 11, 14, 15),
    makeReminder('t4', 2026, 11, 14, 16),
    makeReminder('t5', 2026, 11, 14, 17),
    // 1 reminder on a future day (Dec 16)
    makeReminder('f1', 2026, 11, 16, 13),
  ];

  function extractCells(html) {
    // Split on each gridcell opening tag; first chunk is header before gridcells.
    return html.split('<div class="cal-day').slice(1).map((chunk) => `<div class="cal-day${chunk.split('</div>')[0]}</div>`);
  }

  it('exposes only the active day controls in the Tab order and nests zero buttons inside focusable cells', () => {
    const html = calendarView({
      reminders: sampleReminders,
      now: nowMs,
      year: 2026,
      month: 11,
      showBanished: false,
      expandedDay: null,
      activeDay: '2026-12-14',
    });

    const cells = extractCells(html);
    expect(cells).toHaveLength(42);

    const cellsWithTab0 = [];
    for (const cell of cells) {
      const openTag = cell.slice(0, cell.indexOf('>') + 1);
      const dayMatch = openTag.match(/data-day="([^"]+)"/);
      expect(dayMatch).not.toBeNull();
      const key = dayMatch[1];
      const cellHasTabindex = /\btabindex="/.test(openTag);
      const hasButton = /<button\b/.test(cell);

      // Never nest buttons inside a focusable gridcell container.
      if (cellHasTabindex) {
        expect(hasButton).toBe(false);
      }

      if (key === '2026-12-14') {
        expect(cellHasTabindex).toBe(false);
        expect(cell).toMatch(/<button\b[^>]*class="cal-date"[^>]*tabindex="0"/);
        expect(cell).toMatch(/class="cal-more"[^>]*tabindex="0"/);
        // Active day's reminder buttons have tabindex="0"
        const itemTabs = [...cell.matchAll(/class="cal-item [^"]*"[^>]*tabindex="([^"]+)"/g)].map((m) => m[1]);
        expect(itemTabs).toEqual(['0', '0', '0']);
        cellsWithTab0.push(key);
      } else {
        // Inactive cells have zero tabindex="0" elements
        expect(cell).not.toContain('tabindex="0"');
      }
    }

    expect(cellsWithTab0).toEqual(['2026-12-14']);
    expect(html).toContain('Use arrow keys to move between days.');
  });

  it('makes an active past empty day focusable via its date label with aria-readonly="true" on the cell', () => {
    const html = calendarView({
      reminders: sampleReminders,
      now: nowMs,
      year: 2026,
      month: 11,
      showBanished: false,
      expandedDay: null,
      activeDay: '2026-12-08',
    });

    const cells = extractCells(html);
    const dec8 = cells.find((c) => c.includes('data-day="2026-12-08"'));
    const dec9 = cells.find((c) => c.includes('data-day="2026-12-09"'));
    expect(dec8).toContain('aria-readonly="true"');
    expect(dec8).toContain('<span class="cal-date" tabindex="0">');
    expect(dec8).not.toContain('<button');
    expect(dec9).toContain('aria-readonly="true"');
    expect(dec9).not.toContain('tabindex="0"');
    expect(dec9).not.toContain('<button');
  });
});
