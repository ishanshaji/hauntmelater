// Pure backup helpers. No DOM, no storage, no clock: `now` is passed in.
// The controller handles file download/FileReader and the Merge/Replace prompt (Req 1.4).
import { TYPES } from './logic.js';
import { RECURRENCE } from './recurrence.js';
import { BLOCK_KINDS } from './pages.js';

export const BACKUP_VERSION = 2;
export const SUPPORTED_VERSIONS = [1, 2];

/** Build a Backup_File object (Req 1.1). The controller handles download and file naming. */
export function buildBackup(reminders, pages, settings, now) {
  return {
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    reminders,
    pages,
    settings,
  };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isString = (v) => typeof v === 'string';
const isNonEmptyString = (v) => typeof v === 'string' && v.length > 0;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const isDateString = (v) => typeof v === 'string' && ISO_DATE_RE.test(v) && Number.isFinite(Date.parse(v));
const isCount = (v) => Number.isInteger(v) && v >= 0;
// Backup data is plain JSON, so a JSON round-trip gives a deep copy that never aliases the input.
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Returns the name of the first invalid Reminder field, or null when the Reminder is valid. */
function reminderProblem(r) {
  if (!isObject(r)) return 'is not an object';
  if (!isNonEmptyString(r.id)) return 'has a missing or invalid id';
  if (!isString(r.title)) return 'has a missing or invalid title';
  if (!isString(r.note)) return 'has a missing or invalid note';
  if (!(isString(r.type) && Object.hasOwn(TYPES, r.type))) return 'has an unknown type';
  if (!isDateString(r.dueAt)) return 'has a missing or invalid dueAt';
  if (!isDateString(r.createdAt)) return 'has a missing or invalid createdAt';
  if (!isCount(r.snoozeCount)) return 'has a missing or invalid snoozeCount';
  if (r.status !== 'active' && r.status !== 'done') return 'has an invalid status';
  if (!(r.completedAt === null || isDateString(r.completedAt))) return 'has an invalid completedAt';
  if (!(Array.isArray(r.notifiedStages) && r.notifiedStages.every(Number.isInteger))) {
    return 'has missing or invalid notifiedStages';
  }
  if ('recurrence' in r && !RECURRENCE.includes(r.recurrence)) return 'has an invalid recurrence';
  if ('progress' in r && r.progress !== 'todo' && r.progress !== 'doing') return 'has an invalid progress';
  if ('bargained' in r && typeof r.bargained !== 'boolean') return 'has an invalid bargained';
  return null;
}

/** Returns the name of the first invalid Block field, or null when the Block is valid. */
function blockProblem(b) {
  if (!isObject(b)) return 'is not an object';
  if (!isNonEmptyString(b.id)) return 'has a missing or invalid id';
  if (!BLOCK_KINDS.includes(b.kind)) return 'has an unknown kind';
  if (!isString(b.text)) return 'has a missing or invalid text';
  if ('checked' in b && typeof b.checked !== 'boolean') return 'has an invalid checked';
  if ('reminderId' in b && !(b.reminderId === null || isString(b.reminderId))) {
    return 'has an invalid reminderId';
  }
  return null;
}

/** Returns the name of the first invalid Page field, or null when the Page is valid. */
function pageProblem(p) {
  if (!isObject(p)) return 'is not an object';
  if (!isNonEmptyString(p.id)) return 'has a missing or invalid id';
  if (!isString(p.title)) return 'has a missing or invalid title';
  if (!isString(p.icon)) return 'has a missing or invalid icon';
  if (!(p.parentId === null || isNonEmptyString(p.parentId))) return 'has an invalid parentId';
  if (!isDateString(p.createdAt)) return 'has a missing or invalid createdAt';
  if (!isDateString(p.updatedAt)) return 'has a missing or invalid updatedAt';
  if (!Array.isArray(p.blocks)) return 'has missing or invalid blocks';
  for (let i = 0; i < p.blocks.length; i++) {
    const problem = blockProblem(p.blocks[i]);
    if (problem) return `has block ${i + 1} that ${problem}`;
  }
  return null;
}

const label = (kind, index, item) =>
  isObject(item) && isNonEmptyString(item.id) ? `${kind} ${index + 1} ("${item.id}")` : `${kind} ${index + 1}`;

/** Checks every item and id uniqueness. Returns an error message or null. */
function listProblem(list, kind, check) {
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const problem = check(list[i]);
    if (problem) return `${label(kind, i, list[i])} ${problem}.`;
    if (seen.has(list[i].id)) return `${label(kind, i, list[i])} repeats an id used earlier in the file.`;
    seen.add(list[i].id);
  }
  return null;
}

const fail = (error) => ({ ok: false, error, value: null });

const normalizeReminder = (r) => ({
  ...clone(r),
  dueAt: new Date(r.dueAt).toISOString(),
  createdAt: new Date(r.createdAt).toISOString(),
  completedAt: r.completedAt === null ? null : new Date(r.completedAt).toISOString(),
});

const normalizePage = (p) => ({
  ...clone(p),
  createdAt: new Date(p.createdAt).toISOString(),
  updatedAt: new Date(p.updatedAt).toISOString(),
});

/**
 * Validate a parsed Backup_File (or its raw JSON text) before anything is stored (Req 1.2, 1.3).
 * Returns { ok, error, value }. On success `value` is a deep copy shaped like
 * { version, exportedAt, reminders, pages, settings }; version 1 files get zero pages (1.9).
 */
export function validateBackup(parsed) {
  let data = parsed;
  if (typeof parsed === 'string') {
    try {
      data = JSON.parse(parsed);
    } catch {
      return fail('This file is not valid JSON.');
    }
  }
  if (!isObject(data)) return fail('This file is not a Haunt Me Later backup.');
  if (!SUPPORTED_VERSIONS.includes(data.version)) {
    return fail(`Unsupported backup version: ${JSON.stringify(data.version) ?? 'missing'}. Expected 1 or 2.`);
  }
  if (!Array.isArray(data.reminders)) return fail('The backup has no reminders list.');
  const pages = data.version === 1 ? [] : data.pages;
  if (!Array.isArray(pages)) return fail('The backup has no pages list.');
  if ('settings' in data && data.settings !== undefined && !isObject(data.settings)) {
    return fail('The backup settings are not an object.');
  }

  const error = listProblem(data.reminders, 'Reminder', reminderProblem) ?? listProblem(pages, 'Page', pageProblem);
  if (error) return fail(error);

  return {
    ok: true,
    error: null,
    value: {
      version: data.version,
      exportedAt: isString(data.exportedAt) ? data.exportedAt : null,
      reminders: data.reminders.map(normalizeReminder),
      pages: pages.map(normalizePage),
      settings: isObject(data.settings) ? clone(data.settings) : {},
    },
  };
}

/** Stored items plus every incoming item whose id is not already present (stored copy wins). */
function mergeById(stored, incoming) {
  const seen = new Set(stored.map((x) => x.id));
  const out = clone(stored);
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(clone(item));
  }
  return out;
}

/**
 * Merge (Req 1.5, 1.8): add only unseen reminder and page ids; keep stored copies on collision.
 * `stored` and `incoming` are { reminders, pages }. Settings are left to the caller (stored settings stay).
 */
export function importMerge(stored, incoming) {
  return {
    reminders: mergeById(stored.reminders ?? [], incoming.reminders ?? []),
    pages: mergeById(stored.pages ?? [], incoming.pages ?? []),
  };
}

/** Replace (Req 1.6, 1.7): the imported reminders, pages and settings, as fresh copies. */
export function importReplace(incoming) {
  return {
    reminders: clone(incoming.reminders ?? []),
    pages: clone(incoming.pages ?? []),
    settings: clone(incoming.settings ?? {}),
  };
}
