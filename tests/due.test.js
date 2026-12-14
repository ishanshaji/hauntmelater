import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  DUE_GROUPS,
  dayBoundaries,
  dueGroupOf,
  groupByDue,
  filterReminders,
  QUICK_PRESETS,
  QUICK_PRESET_LABELS,
  presetTime,
  customSnoozeDueAt,
  customSnooze,
} from '../src/due.js';
import { TYPES } from '../src/logic.js';

const DAY = 24 * 60 * 60 * 1000;

// Local-time helper so boundary tests hold in any timezone.
const local = (y, m, d, h = 0, min = 0, s = 0, ms = 0) =>
  new Date(y, m - 1, d, h, min, s, ms).getTime();

const dueMs = (r) =>
  r.dueAt === null || r.dueAt === undefined || r.dueAt === '' ? NaN : new Date(r.dueAt).getTime();

// ---------------------------------------------------------------------------
// Generators: valid Active_Reminders with unique ids
// ---------------------------------------------------------------------------

// 2020-01-01 .. 2035-01-01 keeps now ± 30 days well inside the Date range.
const nowArb = fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) });

const dueAtArb = (now) =>
  fc.oneof(
    { weight: 10, arbitrary: fc.integer({ min: now - 30 * DAY, max: now + 30 * DAY }).map((ms) => new Date(ms).toISOString()) },
    { weight: 1, arbitrary: fc.constantFrom(null, '', 'not-a-date') },
  );

const scenarioArb = nowArb.chain((now) =>
  fc
    .array(
      fc.record({
        title: fc.string({ maxLength: 20 }),
        type: fc.constantFrom('study', 'health', 'money', 'other'),
        dueAt: dueAtArb(now),
      }),
      { maxLength: 40 },
    )
    .map((items) => ({
      now,
      list: items.map((item, i) => ({ id: `r${i}`, done: false, snoozeCount: 0, ...item })),
    })),
);

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('dueGroupOf boundaries', () => {
  const now = local(2026, 6, 3, 10, 0); // Wednesday 3 June 2026, 10:00 local

  it('due exactly now is Today; one ms earlier is Overdue', () => {
    expect(dueGroupOf(now, now)).toBe('Today');
    expect(dueGroupOf(now - 1, now)).toBe('Overdue');
  });

  it('splits Today / Tomorrow / This week at local midnight', () => {
    expect(dueGroupOf(local(2026, 6, 3, 23, 59, 59, 999), now)).toBe('Today');
    expect(dueGroupOf(local(2026, 6, 4), now)).toBe('Tomorrow');
    expect(dueGroupOf(local(2026, 6, 4, 23, 59, 59, 999), now)).toBe('Tomorrow');
    expect(dueGroupOf(local(2026, 6, 5), now)).toBe('This week');
  });

  it('Sunday ends This week and Monday starts Later', () => {
    expect(dueGroupOf(local(2026, 6, 7, 23, 59, 59, 999), now)).toBe('This week');
    expect(dueGroupOf(local(2026, 6, 8), now)).toBe('Later');
  });

  it('on Saturday and Sunday the This week group is empty', () => {
    const saturday = local(2026, 6, 6, 12);
    expect(dueGroupOf(local(2026, 6, 7, 9), saturday)).toBe('Tomorrow');
    expect(dueGroupOf(local(2026, 6, 8, 9), saturday)).toBe('Later');
    const sunday = local(2026, 6, 7, 12);
    expect(dueGroupOf(local(2026, 6, 8, 9), sunday)).toBe('Tomorrow');
    expect(dueGroupOf(local(2026, 6, 9, 9), sunday)).toBe('Later');
  });

  it('invalid or missing due times are Later', () => {
    expect(dueGroupOf(NaN, now)).toBe('Later');
  });

  it('dueGroupOf(ms, now, dayBoundaries(now)) matches dueGroupOf(ms, now) across midnight, weekend, and DST', () => {
    const timestamps = [
      local(2026, 3, 7, 23, 59, 59, 999),  // night before US spring-forward DST
      local(2026, 3, 8, 1, 30),            // spring-forward DST morning (Sunday)
      local(2026, 3, 8, 23, 59, 59, 999),  // spring-forward midnight boundary
      local(2026, 10, 31, 23, 59, 59, 999), // Saturday before fall-back DST
      local(2026, 11, 1, 1, 30),           // fall-back DST morning (Sunday)
      local(2026, 6, 3, 0, 0, 0, 0),       // Wednesday local midnight
      local(2026, 6, 6, 12, 0),            // Saturday
      local(2026, 6, 7, 23, 59, 59, 999),  // Sunday end of week
      local(2026, 12, 31, 23, 59, 59, 999), // year boundary
    ];
    for (const t of timestamps) {
      const bounds = dayBoundaries(t);
      const offsets = [-1, 0, 1, 3600_000, DAY - 1, DAY, DAY + 1, 2 * DAY, 4 * DAY, 7 * DAY, 10 * DAY, NaN];
      for (const offset of offsets) {
        const ms = Number.isFinite(offset) ? t + offset : NaN;
        expect(dueGroupOf(ms, t, bounds)).toBe(dueGroupOf(ms, t));
      }
    }
  });

  it('dueGroupOf with dayBoundaries matches default for arbitrary timestamps', () => {
    fc.assert(
      fc.property(
        nowArb,
        fc.oneof(fc.integer({ min: -10 * DAY, max: 14 * DAY }), fc.constant(NaN)),
        (t, offset) => {
          const ms = Number.isFinite(offset) ? t + offset : NaN;
          expect(dueGroupOf(ms, t, dayBoundaries(t))).toBe(dueGroupOf(ms, t));
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('groupByDue examples', () => {
  const now = local(2026, 6, 3, 10, 0);

  it('returns all five keys for an empty list', () => {
    const groups = groupByDue([], now);
    expect(Object.keys(groups)).toEqual(DUE_GROUPS);
    for (const g of DUE_GROUPS) expect(groups[g]).toEqual([]);
  });

  it('sorts by dueAt, keeps ties in input order and puts invalid last', () => {
    const at = new Date(local(2026, 6, 20)).toISOString();
    const list = [
      { id: 'bad', dueAt: 'nope' },
      { id: 'b', dueAt: at },
      { id: 'a', dueAt: new Date(local(2026, 6, 15)).toISOString() },
      { id: 'c', dueAt: at },
      { id: 'none', dueAt: null },
    ];
    const groups = groupByDue(list, now);
    expect(groups.Later.map((r) => r.id)).toEqual(['a', 'b', 'c', 'bad', 'none']);
  });

  it('does not mutate the input list', () => {
    const list = [
      { id: 'x', dueAt: new Date(now + DAY * 3).toISOString() },
      { id: 'y', dueAt: new Date(now - DAY).toISOString() },
    ];
    const copy = structuredClone(list);
    groupByDue(list, now);
    expect(list).toEqual(copy);
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

// Feature: haunt-me-later-refinement, Property 6: Due groups partition the active list
describe('Property 6: Due groups partition the active list', () => {
  /** **Validates: Requirements 5.6** */
  it('every active reminder appears in exactly one sorted group matching dueGroupOf', () => {
    fc.assert(
      fc.property(scenarioArb, ({ now, list }) => {
        const groups = groupByDue(list, now);

        expect(Object.keys(groups)).toEqual(DUE_GROUPS);

        const all = DUE_GROUPS.flatMap((g) => groups[g]);
        expect(all.length).toBe(list.length);

        const counts = new Map();
        for (const r of all) counts.set(r.id, (counts.get(r.id) ?? 0) + 1);
        for (const r of list) expect(counts.get(r.id)).toBe(1);

        for (const g of DUE_GROUPS) {
          const ms = groups[g].map(dueMs);
          for (let i = 1; i < ms.length; i++) {
            const prevOk = Number.isFinite(ms[i - 1]);
            const curOk = Number.isFinite(ms[i]);
            // Invalid dates go last; valid ones ascend.
            expect(prevOk || !curOk).toBe(true);
            if (prevOk && curOk) expect(ms[i - 1]).toBeLessThanOrEqual(ms[i]);
          }
          for (const r of groups[g]) expect(dueGroupOf(dueMs(r), now)).toBe(g);
        }
      }),
      { numRuns: 200 },
    );
  });
});

// Generators for Property 7: active reminders with optional notes, plus a
// filter whose text is sometimes a substring of a title/note (so matches
// happen), sometimes random, sometimes blank.
const TYPE_KEYS = Object.keys(TYPES);
const wordArb = fc.stringOf(fc.constantFrom(...'abcXYZ ghost-1'.split('')), { maxLength: 12 });

const filterScenarioArb = nowArb.chain((now) =>
  fc
    .array(
      fc.record(
        {
          title: wordArb,
          note: wordArb,
          type: fc.constantFrom(...TYPE_KEYS),
          dueAt: dueAtArb(now),
        },
        { requiredKeys: ['title', 'type', 'dueAt'] },
      ),
      { maxLength: 30 },
    )
    .map((items) => items.map((item, i) => ({ id: `r${i}`, done: false, snoozeCount: 0, ...item })))
    .chain((list) => {
      const sources = list.flatMap((r) => [r.title, r.note ?? '']).filter((s) => s.length > 0);
      const substringArb =
        sources.length === 0
          ? wordArb
          : fc
              .tuple(fc.constantFrom(...sources), fc.nat(), fc.nat(), fc.boolean())
              .map(([s, a, b, upper]) => {
                const start = a % s.length;
                const end = start + 1 + (b % (s.length - start));
                const sub = s.slice(start, end);
                return upper ? sub.toUpperCase() : sub;
              });
      const textArb = fc.oneof(
        { weight: 3, arbitrary: substringArb },
        { weight: 1, arbitrary: substringArb.map((t) => `  ${t} `) },
        { weight: 2, arbitrary: wordArb },
        { weight: 1, arbitrary: fc.constantFrom('', '   ', undefined) },
      );
      const typeArb = fc.constantFrom(...TYPE_KEYS, null, undefined, '', 'all');
      return fc.record({ list: fc.constant(list), text: textArb, type: typeArb });
    }),
);

const matchesFilter = (r, text, type) => {
  const anyType = type === null || type === undefined || type === '' || type === 'all';
  if (!anyType && r.type !== type) return false;
  const needle = String(text ?? '').trim().toLowerCase();
  if (!needle) return true;
  return (
    String(r.title ?? '').toLowerCase().includes(needle) ||
    String(r.note ?? '').toLowerCase().includes(needle)
  );
};

// Feature: haunt-me-later-refinement, Property 7: Filtering is a subset and idempotent
describe('Property 7: Filtering is a subset and idempotent', () => {
  /** **Validates: Requirements 5.7** */
  it('filtered list is an order-preserving subset, filtering twice equals once, and matches the filter', () => {
    fc.assert(
      fc.property(filterScenarioArb, ({ list, text, type }) => {
        const before = structuredClone(list);
        const filter = { text, type };
        const once = filterReminders(list, filter);
        const twice = filterReminders(once, filter);

        // Subset by identity, in original order.
        let cursor = -1;
        for (const r of once) {
          const idx = list.indexOf(r, cursor + 1);
          expect(idx).toBeGreaterThan(cursor);
          cursor = idx;
        }

        // Idempotent.
        expect(twice).toEqual(once);

        // Correct: kept items match, dropped items don't.
        const kept = new Set(once);
        for (const r of list) expect(kept.has(r)).toBe(matchesFilter(r, text, type));

        // Input not mutated.
        expect(list).toEqual(before);
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// Quick presets and custom snooze (Requirements 6.2, 6.3, 6.6, 6.7)
// ---------------------------------------------------------------------------

describe('presetTime examples', () => {
  const HOUR = 60 * 60 * 1000;
  // 1 June 2026 is a Monday; 7 June 2026 is a Sunday.
  const wed10 = local(2026, 6, 3, 10, 0);

  it('every preset has a label', () => {
    for (const p of QUICK_PRESETS) expect(typeof QUICK_PRESET_LABELS[p]).toBe('string');
  });

  it('in1h is exactly one hour later', () => {
    expect(presetTime('in1h', wed10)).toBe(wed10 + HOUR);
  });

  it('tonight8 is today before 20:00 and tomorrow at or after 20:00', () => {
    expect(presetTime('tonight8', wed10)).toBe(local(2026, 6, 3, 20));
    expect(presetTime('tonight8', local(2026, 6, 3, 19, 59, 59, 999))).toBe(local(2026, 6, 3, 20));
    expect(presetTime('tonight8', local(2026, 6, 3, 20))).toBe(local(2026, 6, 4, 20));
    expect(presetTime('tonight8', local(2026, 6, 3, 23, 30))).toBe(local(2026, 6, 4, 20));
  });

  it('tomorrow9 is 09:00 on the next local date', () => {
    expect(presetTime('tomorrow9', wed10)).toBe(local(2026, 6, 4, 9));
    expect(presetTime('tomorrow9', local(2026, 6, 3, 0, 5))).toBe(local(2026, 6, 4, 9));
    expect(presetTime('tomorrow9', local(2026, 12, 31, 22))).toBe(local(2027, 1, 1, 9));
  });

  it('nextMon9 on a Monday is the following Monday; on a Sunday it is the next day', () => {
    expect(presetTime('nextMon9', local(2026, 6, 1, 8))).toBe(local(2026, 6, 8, 9));
    expect(presetTime('nextMon9', local(2026, 6, 1, 10))).toBe(local(2026, 6, 8, 9));
    expect(presetTime('nextMon9', local(2026, 6, 7, 22))).toBe(local(2026, 6, 8, 9));
    expect(presetTime('nextMon9', wed10)).toBe(local(2026, 6, 8, 9));
  });

  it('unknown preset or invalid now returns null', () => {
    expect(presetTime('someday', wed10)).toBeNull();
    expect(presetTime(undefined, wed10)).toBeNull();
    expect(presetTime('in1h', NaN)).toBeNull();
  });
});

describe('customSnoozeDueAt examples', () => {
  const now = local(2026, 6, 3, 10, 0);
  const error = { ok: false, error: 'Pick a time in the future.' };

  it('rejects past and equal times', () => {
    expect(customSnoozeDueAt('2026-06-03T09:59', now)).toEqual(error);
    expect(customSnoozeDueAt('2026-06-03T10:00', now)).toEqual(error);
  });

  it('accepts a future datetime-local value as local time', () => {
    expect(customSnoozeDueAt('2026-06-03T10:01', now)).toEqual({
      ok: true,
      dueAt: new Date(local(2026, 6, 3, 10, 1)).toISOString(),
    });
  });

  it('accepts a future ISO string with a zone', () => {
    const iso = new Date(now + 60_000).toISOString();
    expect(customSnoozeDueAt(iso, now)).toEqual({ ok: true, dueAt: iso });
  });

  it('rejects invalid, empty and date-only input', () => {
    expect(customSnoozeDueAt('not-a-date', now)).toEqual(error);
    expect(customSnoozeDueAt('', now)).toEqual(error);
    expect(customSnoozeDueAt(undefined, now)).toEqual(error);
    expect(customSnoozeDueAt('2026-02-31T10:00', now)).toEqual(error);
    expect(customSnoozeDueAt('2026-06-10', now)).toEqual(error);
  });
});

// Feature: haunt-me-later-refinement, Property 8: Quick presets are always in the future
describe('Property 8: Quick presets are always in the future', () => {
  /** **Validates: Requirements 6.7** */
  it('presetTime is strictly later than now for every preset', () => {
    const wideNowArb = fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) });
    fc.assert(
      fc.property(fc.constantFrom(...QUICK_PRESETS), wideNowArb, (preset, now) => {
        const ms = presetTime(preset, now);
        expect(Number.isFinite(ms)).toBe(true);
        expect(ms).toBeGreaterThan(now);
      }),
      { numRuns: 500 },
    );
  });
});

describe('customSnooze examples', () => {
  const now = local(2026, 6, 3, 10, 0);
  const reminder = {
    id: 'r1', title: 'Pay rent', type: 'money', note: '', status: 'active',
    dueAt: new Date(now - 60_000).toISOString(), snoozeCount: 2, notifiedStages: [1, 2, 3],
  };

  it('moves dueAt, adds 1 to snoozeCount and clears notifiedStages', () => {
    const res = customSnooze(reminder, '2026-06-04T08:30', now);
    expect(res).toEqual({
      ok: true,
      reminder: {
        ...reminder,
        dueAt: new Date(local(2026, 6, 4, 8, 30)).toISOString(),
        snoozeCount: 3,
        notifiedStages: [],
      },
    });
    expect(reminder.snoozeCount).toBe(2); // input untouched
  });

  it('returns the error and no reminder for a past or equal time', () => {
    expect(customSnooze(reminder, '2026-06-03T10:00', now)).toEqual({
      ok: false, error: 'Pick a time in the future.',
    });
  });
});
