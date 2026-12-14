// Pure logic for Haunt Me Later. No DOM, no storage, no clock access.

export const HOUR = 3600 * 1000;
export const MINUTE = 60 * 1000;

export const TYPES = {
  study: { label: 'Study', icon: '📚', ghost: 'Phantom Scholar' },
  health: { label: 'Health', icon: '💊', ghost: 'Plague Doctor' },
  money: { label: 'Money', icon: '💸', ghost: 'Debt Wraith' },
  other: { label: 'Other', icon: '👻', ghost: 'Wandering Spirit' },
};

export const STAGE_NAMES = ['Calm', 'Restless', 'Furious', 'Overdue'];

export const SNOOZE_OPTIONS = ['10m', '1h', 'tomorrow'];

/** 0 Calm, 1 Restless, 2 Furious, 3 Overdue — based on time left only. */
export function timeStage(dueAt, now) {
  const dueMs = typeof dueAt === 'number' ? dueAt : new Date(dueAt).getTime();
  const msLeft = dueMs - now;
  if (msLeft < 0) return 3;
  if (msLeft <= HOUR) return 2;
  if (msLeft <= 24 * HOUR) return 1;
  return 0;
}

/** Time stage plus accumulated anger, capped at 3. */
export function hauntLevel(reminder, now) {
  return Math.min(3, timeStage(reminder.dueAt, now) + reminder.snoozeCount);
}

/** Next local 09:00 strictly after `now`'s calendar day (i.e. "tomorrow 9am"). */
export function tomorrowNine(now) {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.getTime();
}

export function snoozeDueAt(option, now) {
  if (option === '10m') return now + 10 * MINUTE;
  if (option === '1h') return now + HOUR;
  if (option === 'tomorrow') return tomorrowNine(now);
  throw new Error(`Unknown snooze option: ${option}`);
}

export function snooze(reminder, option, now) {
  return {
    ...reminder,
    dueAt: new Date(snoozeDueAt(option, now)).toISOString(),
    snoozeCount: reminder.snoozeCount + 1,
    notifiedStages: [],
  };
}

export function exorcise(reminder, now) {
  return { ...reminder, status: 'done', completedAt: new Date(now).toISOString() };
}

/** Returns { ok, errors, value } for form input. */
export function validateReminder(input, now) {
  const errors = {};
  const title = (input.title ?? '').trim();
  if (title.length < 1 || title.length > 80) errors.title = 'Title must be 1–80 characters.';
  const due = new Date(input.dueAt).getTime();
  if (!Number.isFinite(due)) errors.dueAt = 'Pick a due date and time.';
  else if (due <= now) errors.dueAt = 'Due time must be in the future.';
  if (!(input.type in TYPES)) errors.type = 'Pick a ghost type.';
  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    value: ok
      ? { title, note: (input.note ?? '').trim(), type: input.type, dueAt: new Date(due).toISOString() }
      : null,
  };
}

export function createReminder(fields, now, id) {
  return {
    id,
    ...fields,
    createdAt: new Date(now).toISOString(),
    snoozeCount: 0,
    status: 'active',
    completedAt: null,
    notifiedStages: [],
  };
}

const banishedDateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function formatBanishedDate(completedAt) {
  const d = new Date(completedAt);
  return Number.isFinite(d.getTime()) ? banishedDateFmt.format(d) : 'Invalid Date';
}

export function epitaph(snoozeCount) {
  if (snoozeCount === 0) return 'Banished on time. Rest easy.';
  if (snoozeCount <= 2) return 'It lingered, but you prevailed.';
  return `Snoozed ×${snoozeCount}. It almost had you.`;
}

export function graveyardStats(reminders) {
  const done = reminders.filter((r) => r.status === 'done');
  return {
    banished: done.length,
    onTime: done.filter((r) => r.snoozeCount === 0).length,
    longestSnooze: done.reduce((m, r) => Math.max(m, r.snoozeCount), 0),
  };
}

export function formatCountdown(dueAt, now) {
  let ms = (typeof dueAt === 'number' ? dueAt : new Date(dueAt).getTime()) - now;
  const overdue = ms < 0;
  ms = Math.abs(ms);
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  let text;
  if (d > 0) text = `${d}d ${h}h`;
  else if (h > 0) text = `${h}h ${m}m`;
  else text = `${m}m ${String(sec).padStart(2, '0')}s`;
  return overdue ? `${text} overdue` : `${text} left`;
}

export const SPOOKY_LINES = {
  study: {
    2: 'The Phantom Scholar is tapping your shoulder…',
    3: 'The Phantom Scholar sits on your unfinished pages.',
  },
  health: {
    2: 'The Plague Doctor is making his rounds…',
    3: 'The Plague Doctor is waiting at your bedside.',
  },
  money: {
    2: "The bill collector doesn't knock twice…",
    3: 'The Debt Wraith has come to collect.',
  },
  other: {
    2: 'Something is restless in the walls…',
    3: 'The Wandering Spirit refuses to leave.',
  },
};

/** Which stages still need a notification right now (2 = Furious, 3 = Overdue). */
export function pendingNotifications(reminder, now) {
  if (reminder.status !== 'active') return [];
  const stage = timeStage(reminder.dueAt, now);
  return [2, 3].filter((s) => stage >= s && !reminder.notifiedStages.includes(s));
}

/** Pure predicate for the global `n` summon shortcut (6.4, WCAG 2.1.4). */
export function canTriggerSummonKey(event, {
  shortcutsOn = true, onboarded = false, busy = false, hasModal = false, inEditable = false,
} = {}) {
  if (!shortcutsOn) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || event.isComposing) return false;
  if (!onboarded || busy || hasModal || inEditable) return false;
  return true;
}
