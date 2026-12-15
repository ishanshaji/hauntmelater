// Pure helpers for organizing the active list (Requirement 5) and, later,
// quick-due presets (Requirement 6). No DOM, storage, clock or randomness:
// callers pass `now` in ms. Functions never mutate their inputs.

// ---------------------------------------------------------------------------
// Due groups (Requirements 5.1, 5.6)
// ---------------------------------------------------------------------------

export const DUE_GROUPS = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Later'];

/** Parse a Reminder's `dueAt` to ms, or NaN when missing/invalid. */
function dueMs(reminder) {
  const value = reminder?.dueAt;
  if (value === null || value === undefined || value === '') return NaN;
  return new Date(value).getTime();
}

/**
 * Precompute the three local calendar boundaries used by `dueGroupOf(ms, now, bounds)`.
 * Computes `new Date(now)` once so callers scanning many reminders avoid repeated Date allocations.
 *
 * @param {number} now current time in ms
 * @returns {{tomorrowStart: number, dayAfterStart: number, nextWeekStart: number}}
 */
let cachedDayStart = NaN;
let cachedTomorrowStart = NaN;
let cachedBounds = null;

export function dayBoundaries(now) {
  if (cachedBounds !== null && now >= cachedDayStart && now < cachedTomorrowStart) {
    return cachedBounds;
  }
  const d = new Date(now);
  const year = d.getFullYear();
  const month = d.getMonth();
  const date = d.getDate();
  // getDay(): 0 = Sunday … 6 = Saturday. Days left until next Monday.
  const weekday = d.getDay();
  const daysToNextMonday = weekday === 0 ? 1 : 8 - weekday;
  const dayStart = new Date(year, month, date).getTime();
  const tomorrowStart = new Date(year, month, date + 1).getTime();
  const bounds = {
    tomorrowStart,
    dayAfterStart: new Date(year, month, date + 2).getTime(),
    nextWeekStart: new Date(year, month, date + daysToNextMonday).getTime(),
  };
  if (Number.isFinite(dayStart) && Number.isFinite(tomorrowStart)) {
    cachedDayStart = dayStart;
    cachedTomorrowStart = tomorrowStart;
    cachedBounds = bounds;
  }
  return bounds;
}

/**
 * Which Due_Group a due time falls into, by local calendar date.
 *
 * - Overdue:   dueAt < now (same rule as `timeStage` returning 3 in logic.js).
 * - Today:     now <= dueAt < start of tomorrow (local).
 * - Tomorrow:  dueAt on the next local date.
 * - This week: after tomorrow, up to the end of the current local week.
 *              Weeks run Monday–Sunday (as in the calendar), so when tomorrow
 *              is already Sunday or later (today is Saturday or Sunday) this
 *              group is empty.
 * - Later:     everything else, including an invalid or missing dueAt.
 *
 * @param {number} ms  due time in ms (may be NaN)
 * @param {number} now current time in ms
 * @param {{tomorrowStart: number, dayAfterStart: number, nextWeekStart: number}} [bounds]
 *   optional precomputed boundaries from `dayBoundaries(now)`
 * @returns {string} one of DUE_GROUPS
 */
export function dueGroupOf(ms, now, bounds) {
  if (!Number.isFinite(ms)) return 'Later';
  if (ms < now) return 'Overdue';
  const { tomorrowStart, dayAfterStart, nextWeekStart } = bounds ?? dayBoundaries(now);
  if (ms < tomorrowStart) return 'Today';
  if (ms < dayAfterStart) return 'Tomorrow';
  if (ms < nextWeekStart) return 'This week';
  return 'Later';
}

/**
 * Bucket Active_Reminders into Due_Groups. Every reminder lands in exactly
 * one group. Within each group reminders are sorted by `dueAt` ascending;
 * ties keep input order and invalid dates go last.
 *
 * @param {Array<object>} activeList Active_Reminders
 * @param {number} now current time in ms
 * @returns {{Overdue: object[], Today: object[], Tomorrow: object[], 'This week': object[], Later: object[]}}
 *   all five keys are always present
 */
export function groupByDue(activeList, now) {
  const groups = Object.fromEntries(DUE_GROUPS.map((g) => [g, []]));
  const bounds = dayBoundaries(now);
  (activeList ?? []).forEach((reminder, index) => {
    const ms = dueMs(reminder);
    groups[dueGroupOf(ms, now, bounds)].push({ reminder, ms, index });
  });
  const result = {};
  for (const name of DUE_GROUPS) {
    result[name] = groups[name]
      .sort((a, b) => {
        const aOk = Number.isFinite(a.ms);
        const bOk = Number.isFinite(b.ms);
        if (aOk && bOk && a.ms !== b.ms) return a.ms - b.ms;
        if (aOk !== bOk) return aOk ? -1 : 1;
        return a.index - b.index;
      })
      .map((entry) => entry.reminder);
  }
  return result;
}

/**
 * Bucket pre-sorted `activeIndex.entries` (`{ r, dueMs }`) into Due_Groups in a single O(N) pass
 * without re-parsing `dueAt` or re-sorting. Preserves `entries` order within each group and places
 * any non-finite `dueMs` entries at the end of `Later`, matching `groupByDue()`.
 *
 * @param {Array<{r: object, dueMs: number}>} entries pre-sorted active index entries
 * @param {number} now current time in ms
 * @returns {{Overdue: object[], Today: object[], Tomorrow: object[], 'This week': object[], Later: object[]}}
 */
export function groupByDueEntries(entries, now) {
  const groups = Object.fromEntries(DUE_GROUPS.map((g) => [g, []]));
  const bounds = dayBoundaries(now);
  let invalidLater = null;
  for (let i = 0; i < (entries?.length ?? 0); i += 1) {
    const entry = entries[i];
    const ms = entry?.dueMs;
    if (!Number.isFinite(ms)) {
      if (!invalidLater) invalidLater = [];
      invalidLater.push(entry.r);
    } else {
      groups[dueGroupOf(ms, now, bounds)].push(entry.r);
    }
  }
  if (invalidLater) {
    for (let i = 0; i < invalidLater.length; i += 1) groups.Later.push(invalidLater[i]);
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Search and type filter (Requirements 5.3, 5.4, 5.7)
// ---------------------------------------------------------------------------

/**
 * Filter reminders by search text and type. Returns a new array that is a
 * subset of `list` in its original order; applying it twice equals once.
 *
 * - text: trimmed, matched case-insensitively against title or note.
 *   Empty or whitespace-only text applies no text filter.
 * - type: null, undefined, '' or 'all' applies no type filter; otherwise
 *   only reminders with `reminder.type === type` are kept.
 *
 * @param {Array<object>} list
 * @param {{text?: string, type?: string|null}} [filter]
 * @returns {Array<object>}
 */
export function filterReminders(list, { text = '', type = null } = {}) {
  const needle = String(text ?? '').trim().toLowerCase();
  const anyType = type === null || type === undefined || type === '' || type === 'all';
  return (list ?? []).filter((reminder) => {
    if (!anyType && reminder?.type !== type) return false;
    if (!needle) return true;
    const title = String(reminder?.title ?? '').toLowerCase();
    const note = String(reminder?.note ?? '').toLowerCase();
    return title.includes(needle) || note.includes(needle);
  });
}

/**
 * Filter pre-sorted `activeIndex.entries` (`{ r, dueMs }`) using the exact same rules as
 * `filterReminders`, preserving both entry order and pre-parsed `dueMs`.
 *
 * @param {Array<{r: object, dueMs: number}>} entries
 * @param {{text?: string, type?: string|null}} [filter]
 * @returns {Array<{r: object, dueMs: number}>}
 */
export function filterActiveEntries(entries, { text = '', type = null } = {}) {
  const needle = String(text ?? '').trim().toLowerCase();
  const anyType = type === null || type === undefined || type === '' || type === 'all';
  if (!needle && anyType) return entries ?? [];
  const out = [];
  for (let i = 0; i < (entries?.length ?? 0); i += 1) {
    const entry = entries[i];
    const reminder = entry?.r;
    if (!anyType && reminder?.type !== type) continue;
    if (needle) {
      const title = String(reminder?.title ?? '').toLowerCase();
      const note = String(reminder?.note ?? '').toLowerCase();
      if (!title.includes(needle) && !note.includes(needle)) continue;
    }
    out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Quick presets and custom snooze (Requirements 6.2, 6.3, 6.6, 6.7)
// ---------------------------------------------------------------------------

export const QUICK_PRESETS = ['in1h', 'tonight8', 'tomorrow9', 'nextMon9'];

export const QUICK_PRESET_LABELS = {
  in1h: 'In 1 hour',
  tonight8: 'Tonight 8 pm',
  tomorrow9: 'Tomorrow 9 am',
  nextMon9: 'Next Monday 9 am',
};

const HOUR_MS = 60 * 60 * 1000;
const FUTURE_ERROR = 'Pick a time in the future.';

/** Local time `hour`:00 on the day containing `now`, offset by `days`. */
function localAt(now, days, hour) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour, 0, 0, 0).getTime();
}

/**
 * First local `hour`:00 starting `days` days after the day of `now`, moving
 * forward `step` days at a time until it is strictly after `now`. The loop
 * also covers DST quirks where a local wall time maps to an earlier instant.
 */
function rollForward(now, days, hour, step) {
  let offset = days;
  let ms = localAt(now, offset, hour);
  // Bounded: each step adds at least ~23 hours, so a few iterations suffice.
  for (let i = 0; i < 16 && !(ms > now); i += 1) {
    offset += step;
    ms = localAt(now, offset, hour);
  }
  return ms > now ? ms : null;
}

/**
 * Due time for a Quick_Due_Preset, always strictly after `now` (Property 8).
 *
 * - in1h:      now + 1 hour.
 * - tonight8:  20:00 today (local), or 20:00 tomorrow when that has passed.
 * - tomorrow9: 09:00 on the next local date.
 * - nextMon9:  09:00 on the next Monday after today (on a Monday, the
 *              following Monday).
 *
 * @param {string} preset one of QUICK_PRESETS
 * @param {number} now current time in ms
 * @returns {number|null} ms, or null for an unknown preset or invalid `now`
 */
export function presetTime(preset, now) {
  if (!Number.isFinite(now)) return null;
  switch (preset) {
    case 'in1h':
      return now + HOUR_MS;
    case 'tonight8':
      return rollForward(now, 0, 20, 1);
    case 'tomorrow9':
      return rollForward(now, 1, 9, 1);
    case 'nextMon9': {
      // getDay(): 0 = Sunday … 6 = Saturday; Monday (1) maps to 7 days.
      const weekday = new Date(now).getDay();
      const days = (8 - weekday) % 7 || 7;
      return rollForward(now, days, 9, 7);
    }
    default:
      return null;
  }
}

const LOCAL_DATETIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

/**
 * Parse a `datetime-local` value ("YYYY-MM-DDTHH:mm[:ss[.sss]]") as local
 * time, or any other string with an explicit zone via Date. NaN if invalid.
 */
function parseDueInput(value) {
  if (typeof value !== 'string' || value.trim() === '') return NaN;
  const text = value.trim();
  const m = LOCAL_DATETIME.exec(text);
  if (m) {
    const [y, mo, d, h, mi, s = '0', ms = '0'] = m.slice(1);
    const date = new Date(+y, +mo - 1, +d, +h, +mi, +s, +ms.padEnd(3, '0'));
    // Reject overflow such as 2025-02-31 or 25:00.
    if (
      date.getFullYear() !== +y ||
      date.getMonth() !== +mo - 1 ||
      date.getDate() !== +d ||
      +h > 23 ||
      +mi > 59 ||
      +s > 59
    ) {
      return NaN;
    }
    return date.getTime();
  }
  // Only accept full date-times; a bare date would parse as UTC midnight.
  if (!/\d{2}:\d{2}/.test(text)) return NaN;
  return new Date(text).getTime();
}

/**
 * Validate a custom snooze time (Pick a time). Times at or before `now`
 * and unparsable input are rejected so the controller can show the error
 * and leave the Reminder unchanged.
 *
 * @param {string} iso datetime-local value or ISO string
 * @param {number} now current time in ms
 * @returns {{ok: true, dueAt: string} | {ok: false, error: string}}
 */
export function customSnoozeDueAt(iso, now) {
  const ms = parseDueInput(iso);
  if (!Number.isFinite(ms) || !Number.isFinite(now) || ms <= now) {
    return { ok: false, error: FUTURE_ERROR };
  }
  return { ok: true, dueAt: new Date(ms).toISOString() };
}

/**
 * Pick a time (Requirements 6.5, 6.6): snooze to a custom future time with the
 * same semantics as `snooze` in logic.js (snoozeCount + 1, notifiedStages
 * cleared), but with the chosen dueAt. An invalid or past time returns the
 * error and no Reminder, so the caller keeps the original unchanged.
 *
 * @param {object} reminder
 * @param {string} iso datetime-local value or ISO string
 * @param {number} now current time in ms
 * @returns {{ok: true, reminder: object} | {ok: false, error: string}}
 */
export function customSnooze(reminder, iso, now) {
  const res = customSnoozeDueAt(iso, now);
  if (!res.ok) return res;
  return {
    ok: true,
    reminder: {
      ...reminder,
      dueAt: res.dueAt,
      snoozeCount: (reminder.snoozeCount ?? 0) + 1,
      notifiedStages: [],
    },
  };
}
