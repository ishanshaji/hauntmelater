// Pure Board logic (Requirement 15). No DOM, no storage, no clock.
// `now` is a millisecond timestamp; `dueAt` / `completedAt` are ISO strings.

export const COLUMNS = ['Summoned', 'Haunting', 'Banished'];

export const BANISHED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const PROGRESS_VALUES = ['todo', 'doing'];

function toMs(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : NaN;
}

/**
 * Board_Column for one reminder, or null when it is not shown.
 * Active: `doing` -> Haunting, anything else (todo / missing) -> Summoned.
 * Done: Banished when completed within the last 7 days. A completedAt later
 * than `now` (possible under demo time travel) counts as within the window.
 */
export function columnOf(reminder, now) {
  if (!reminder) return null;
  if (reminder.status === 'active') {
    return reminder.progress === 'doing' ? 'Haunting' : 'Summoned';
  }
  if (reminder.status === 'done') {
    const done = toMs(reminder.completedAt);
    if (Number.isNaN(done)) return null;
    return now - done <= BANISHED_WINDOW_MS ? 'Banished' : null;
  }
  return null;
}

function byDueAt(a, b) {
  const da = toMs(a.dueAt);
  const db = toMs(b.dueAt);
  const ka = Number.isNaN(da) ? Infinity : da;
  const kb = Number.isNaN(db) ? Infinity : db;
  if (ka !== kb) return ka < kb ? -1 : 1;
  return 0; // Array.prototype.sort is stable, so ties keep input order
}

/** { Summoned:[...], Haunting:[...], Banished:[...] }, each sorted by dueAt, earliest first. */
export function boardModel(reminders, now) {
  const model = { Summoned: [], Haunting: [], Banished: [] };
  for (const r of reminders || []) {
    const col = columnOf(r, now);
    if (col) model[col].push(r);
  }
  for (const col of COLUMNS) model[col].sort(byDueAt);
  return model;
}

/**
 * New list where only the matching active reminder's `progress` changes.
 * Invalid progress values, unknown ids and non-active reminders yield an
 * unchanged copy. Other reminders keep their identity.
 */
export function setProgress(reminders, id, progress) {
  const list = reminders || [];
  if (!PROGRESS_VALUES.includes(progress)) return list.slice();
  return list.map((r) =>
    r && r.id === id && r.status === 'active' ? { ...r, progress } : r,
  );
}
