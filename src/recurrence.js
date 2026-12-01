// Pure recurrence logic. No DOM, no storage, no clock access.
// The current time is always passed in as `now` (ms since epoch).

export const RECURRENCE = ['none', 'daily', 'weekly', 'monthly'];

/** Display names for the Summon form select and the repeat indicator on cards (2.1, 2.7). */
export const RECURRENCE_LABELS = { none: 'None', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

/** True when `reminder` repeats with a known Recurrence. */
export const isRecurring = (reminder) =>
  reminder?.recurrence !== 'none' && RECURRENCE.includes(reminder?.recurrence);

const DAY = 24 * 3600 * 1000;
const STEP_DAYS = { daily: 1, weekly: 7 };

function lastDayOfMonth(year, month) {
  // Day 0 of the following month is the last day of `month`.
  return new Date(year, month + 1, 0).getDate();
}

/** Local date `k` periods after `base`, keeping local hour, minute, second and ms. */
function occurrenceAt(base, recurrence, k) {
  const y = base.getFullYear();
  const m = base.getMonth();
  const d = base.getDate();
  const h = base.getHours();
  const min = base.getMinutes();
  const s = base.getSeconds();
  const ms = base.getMilliseconds();
  if (recurrence === 'monthly') {
    // Always clamp from the ORIGINAL day so Jan 31 → Feb 28 → Mar 31 (no drift).
    const target = new Date(y, m + k, 1);
    const ty = target.getFullYear();
    const tm = target.getMonth();
    const day = Math.min(d, lastDayOfMonth(ty, tm));
    return new Date(ty, tm, day, h, min, s, ms);
  }
  return new Date(y, m, d + k * STEP_DAYS[recurrence], h, min, s, ms);
}

/**
 * Next occurrence of a recurring dueAt strictly later than `now`.
 * Adds at least one whole local period (1 day, 7 days or 1 calendar month)
 * to the original dueAt, so completing a reminder early still moves it forward.
 * Returns an ISO string, or null for 'none', unknown recurrence or invalid input.
 */
export function nextOccurrence(dueAtISO, recurrence, now) {
  if (recurrence === 'none' || !RECURRENCE.includes(recurrence)) return null;
  const base = new Date(dueAtISO);
  const baseMs = base.getTime();
  if (!Number.isFinite(baseMs) || !Number.isFinite(now)) return null;

  // Jump close to `now` first so far-away times need only a few steps.
  // The estimate is reduced by one to stay safely below the answer across DST shifts.
  let k;
  if (recurrence === 'monthly') {
    const n = new Date(now);
    const diff = (n.getFullYear() - base.getFullYear()) * 12 + (n.getMonth() - base.getMonth());
    k = Math.max(1, diff - 1);
  } else {
    const period = STEP_DAYS[recurrence] * DAY;
    k = Math.max(1, Math.floor((now - baseMs) / period) - 1);
  }

  let next = occurrenceAt(base, recurrence, k);
  while (next.getTime() <= now) {
    k += 1;
    next = occurrenceAt(base, recurrence, k);
  }
  return next.toISOString();
}

/**
 * New Active_Reminder for the next occurrence of a recurring reminder.
 * Returns null when the reminder does not recur.
 */
export function spawnNext(reminder, now, id) {
  const recurrence = reminder.recurrence ?? 'none';
  const dueAt = nextOccurrence(reminder.dueAt, recurrence, now);
  if (dueAt === null) return null;
  return {
    id,
    title: reminder.title,
    note: reminder.note ?? '',
    type: reminder.type,
    recurrence,
    dueAt,
    createdAt: new Date(now).toISOString(),
    snoozeCount: 0,
    status: 'active',
    completedAt: null,
    notifiedStages: [],
    progress: 'todo',
    bargained: false,
  };
}
