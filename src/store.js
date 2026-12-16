// localStorage persistence. Every access is guarded: storage can throw or be empty.

const KEY = 'hml.reminders.v1';
const PAGES = 'hml.pages.v1';
const SETTINGS = 'hml.settings.v1';
const REMINDERS_CORRUPT = 'hml.reminders.corrupt';
const PAGES_CORRUPT = 'hml.pages.corrupt';

export const defaultSettings = {
  gentleMode: false,
  soundOn: true,
  musicOn: false,
  shortcutsOn: true,
  onboarded: false,
  masterVolume: 70,
  ritualMode: false,
  ritualGame: 'banish',
  showBanished: false,
  keepUndoOpen: false,
  bestScores: { banish: 0, typing: 0, memory: null },
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const score = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const turns = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const normalizeBestScores = (raw) => {
  const s = isObject(raw) ? raw : {};
  return { ...s, banish: score(s.banish), typing: score(s.typing), memory: turns(s.memory) };
};

/**
 * Parse a raw localStorage value that should hold an array of objects.
 * Returns { list, corrupt }: corrupt is the raw value to park, or null.
 * Missing/empty values are not corrupt; they just mean "nothing stored yet".
 */
function parseObjectArray(raw) {
  if (raw === null || raw === undefined || raw === '') return { list: [], corrupt: null };
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return { list: [], corrupt: raw };
    }
  }
  if (!Array.isArray(value) || !value.every(isObject)) {
    return { list: [], corrupt: typeof raw === 'string' ? raw : JSON.stringify(raw) };
  }
  return { list: value, corrupt: null };
}

/**
 * Pure: raw localStorage value (string, or an already-parsed value) -> clean reminder list.
 * Only adds missing fields; every existing field value is kept as-is (Req 7.1–7.3, 7.7).
 */
export function migrate(raw) {
  const { list, corrupt } = parseObjectArray(raw);
  if (corrupt !== null) return { list: [], corrupt };
  return {
    list: list.map((r) => {
      const out = { ...r };
      if (!('recurrence' in out)) out.recurrence = 'none';
      if (!('bargained' in out)) out.bargained = false;
      if (out.status === 'active' && !('progress' in out)) out.progress = 'todo';
      return out;
    }),
    corrupt: null,
  };
}

function readRaw(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
/** Returns true when the value was written, false when storage threw. */
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
function park(key, raw) {
  try {
    localStorage.setItem(key, raw);
  } catch { /* ignore: nothing more we can do */ }
}

export function loadReminders() {
  const { list, corrupt } = migrate(readRaw(KEY));
  if (corrupt !== null) park(REMINDERS_CORRUPT, corrupt);
  return list;
}
export const saveReminders = (list) => write(KEY, list);

export function loadPages() {
  const { list, corrupt } = parseObjectArray(readRaw(PAGES));
  if (corrupt !== null) park(PAGES_CORRUPT, corrupt);
  return list;
}
export const savePages = (list) => write(PAGES, list);

export function loadSettings() {
  const stored = read(SETTINGS, {});
  const s = isObject(stored) ? stored : {};
  return {
    ...defaultSettings,
    ...s,
    shortcutsOn: s.shortcutsOn !== false,
    bestScores: normalizeBestScores(s.bestScores),
  };
}
export const saveSettings = (s) => write(SETTINGS, s);
export function clearAll() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(PAGES);
    localStorage.removeItem(SETTINGS);
  } catch { /* ignore */ }
}

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
