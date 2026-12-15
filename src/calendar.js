// Pure calendar grid math for the Calendar_View (Requirement 16).
// No DOM, storage or clock access: callers pass `now` (ms) where needed.
// All dates are local-time Date objects built with new Date(y, m, d) so
// day stepping stays correct across DST changes.

const HOUR = 60 * 60 * 1000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Local calendar date key, `YYYY-MM-DD`, for a Date, ISO string or ms timestamp. */
export function dayKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local midnight of the Monday on or before `date`. */
function mondayOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  const offset = (d.getDay() + 6) % 7; // Monday 0 ... Sunday 6
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
}

/** `count` consecutive local midnights starting at `start`. */
function daysFrom(start, count) {
  const y = start.getFullYear();
  const m = start.getMonth();
  const d = start.getDate();
  return Array.from({ length: count }, (_, i) => new Date(y, m, d + i));
}

/**
 * 42 consecutive local dates (6 weeks, Monday first) covering the month.
 * `month` is 0-based like Date#getMonth (16.1, 16.8).
 */
export function monthGrid(year, month) {
  return daysFrom(mondayOf(new Date(year, month, 1)), 42);
}

/** 7 consecutive local dates, Monday first, for the week containing `dateInWeek`. */
export function weekGrid(dateInWeek) {
  return daysFrom(mondayOf(dateInWeek), 7);
}

/** Default timestamp field: `dueAt` for active reminders, `completedAt` for tombstones. */
function defaultField(reminder) {
  return reminder.status === 'done' ? 'completedAt' : 'dueAt';
}

/**
 * Group reminders into the grid's day cells (16.2, 16.6, 16.9).
 * Returns a plain object keyed by local `YYYY-MM-DD` with an array for every
 * grid day (empty when nothing falls on it). Each reminder whose timestamp
 * falls inside the grid lands in exactly one cell; others are dropped.
 * Within a day, reminders are sorted by time (ties by id for stability).
 * `field` overrides the timestamp field; by default `dueAt` is used for
 * active reminders and `completedAt` for done ones.
 */
export function bucketByDay(reminders, grid, field) {
  if (!grid.length) return {};

  const buckets = {};
  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const day of grid) {
    const d = day instanceof Date ? day : new Date(day);
    const y = d.getFullYear();
    const m = d.getMonth();
    const dd = d.getDate();
    const start = new Date(y, m, dd).getTime();
    const end = new Date(y, m, dd + 1).getTime();
    if (start < minMs) minMs = start;
    if (end > maxMs) maxMs = end;
    buckets[`${y}-${pad2(m + 1)}-${pad2(dd)}`] = [];
  }

  for (const r of reminders) {
    const raw = r[field ?? defaultField(r)];
    const t = typeof raw === 'string' ? Date.parse(raw) : new Date(raw).getTime();
    if (!(t >= minMs && t < maxMs)) continue;
    const cell = buckets[dayKey(t)];
    if (cell) cell.push({ r, t });
  }

  for (const key of Object.keys(buckets)) {
    const cell = buckets[key];
    if (cell.length > 1) {
      cell.sort((a, b) => a.t - b.t || String(a.r.id).localeCompare(String(b.r.id)));
    }
    for (let i = 0; i < cell.length; i++) cell[i] = cell[i].r;
  }
  return buckets;
}

/**
 * Default due time (ms) for a reminder created from a day cell (16.4):
 * 09:00 local on that day, or the next whole hour after `now` when 09:00
 * on that day is already earlier than `now`.
 */
export function newReminderTimeFor(dayDate, now) {
  const d = dayDate instanceof Date ? dayDate : new Date(dayDate);
  const nine = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0, 0).getTime();
  if (nine >= now) return nine;
  const n = new Date(now);
  return new Date(n.getFullYear(), n.getMonth(), n.getDate(), n.getHours() + 1, 0, 0, 0).getTime();
}

function parseDayKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Step a `YYYY-MM-DD` key by `deltaDays` using local calendar math (DST-safe). */
export function stepCalendarDay(key, deltaDays) {
  const d = parseDayKey(key);
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays));
}

/** Monday (`'start'`) or Sunday (`'end'`) of the calendar row containing `key`. */
export function rowBoundaryDay(key, edge) {
  const mon = mondayOf(parseDayKey(key));
  const offset = edge === 'end' ? 6 : 0;
  return dayKey(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + offset));
}

/** Shift a `YYYY-MM-DD` key by `deltaMonths`, clamping to the target month's last day. */
export function shiftMonthDay(key, deltaMonths) {
  const [y, m, day] = String(key).split('-').map(Number);
  const first = new Date(y, m - 1 + deltaMonths, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return dayKey(new Date(first.getFullYear(), first.getMonth(), Math.min(day, lastDay)));
}

/** Default active day for a rendered month grid: `todayKey` when visible, else the 1st of the month. */
export function defaultActiveDay(grid, year, month, todayKey) {
  if (todayKey && grid.some((d) => dayKey(d) === todayKey)) return todayKey;
  return dayKey(new Date(year, month, 1));
}
