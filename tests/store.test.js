import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import {
  migrate, loadReminders, loadPages, saveReminders, savePages,
  defaultSettings, loadSettings, saveSettings,
} from '../src/store.js';

const DAY = 24 * 3600 * 1000;
const isoDate = fc
  .integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) })
  .map((t) => new Date(t).toISOString());

// A reminder valid under the MVP schema (see createReminder / snooze / exorcise in src/logic.js).
const mvpReminder = fc
  .record({
    id: fc.uuid(),
    title: fc.string({ minLength: 1, maxLength: 80 }),
    note: fc.string({ maxLength: 200 }),
    type: fc.constantFrom('study', 'health', 'money', 'other'),
    dueAt: isoDate,
    createdAt: isoDate,
    snoozeCount: fc.nat({ max: 20 }),
    status: fc.constantFrom('active', 'done'),
    notifiedStages: fc.uniqueArray(fc.integer({ min: 0, max: 3 }), { maxLength: 4 }),
    completedOffset: fc.integer({ min: 0, max: 30 * DAY }),
  })
  .map(({ completedOffset, ...r }) => ({
    ...r,
    completedAt:
      r.status === 'done' ? new Date(Date.parse(r.createdAt) + completedOffset).toISOString() : null,
  }));

const mvpList = fc.array(mvpReminder, { maxLength: 15 });

function expectPreserved(original, migrated) {
  expect(migrated).toHaveLength(original.length);
  original.forEach((orig, i) => {
    const out = migrated[i];
    // Every original field is unchanged.
    for (const [key, value] of Object.entries(orig)) expect(out[key]).toEqual(value);
    // Only the new fields are added, each with its default.
    const expectedAdded = { recurrence: 'none', bargained: false };
    if (orig.status === 'active') expectedAdded.progress = 'todo';
    const added = Object.fromEntries(Object.entries(out).filter(([k]) => !(k in orig)));
    expect(added).toEqual(expectedAdded);
  });
}

describe('store migrate', () => {
  // Feature: haunt-me-later-refinement, Property 1: Migration preserves existing fields
  // **Validates: Requirements 7.7**
  it('Property 1: keeps every MVP field unchanged and only adds defaults', () => {
    fc.assert(
      fc.property(mvpList, fc.boolean(), (list, asString) => {
        const snapshot = structuredClone(list);
        const result = migrate(asString ? JSON.stringify(list) : list);
        expect(result.corrupt).toBeNull();
        expectPreserved(snapshot, result.list);
        // Input is not mutated when passed as an already-parsed value.
        expect(list).toEqual(snapshot);
      }),
      { numRuns: 200 },
    );
  });
});

describe('store migrate: corrupt data (Req 7.1–7.5)', () => {
  it('returns an empty list and parks raw non-JSON as corrupt', () => {
    const raw = '{not json';
    expect(migrate(raw)).toEqual({ list: [], corrupt: raw });
  });

  it('returns an empty list and parks a JSON object as corrupt', () => {
    const raw = JSON.stringify({ id: 'a', title: 'x' });
    expect(migrate(raw)).toEqual({ list: [], corrupt: raw });
  });

  it('returns an empty list and parks an array with non-objects as corrupt', () => {
    const raw = JSON.stringify([{ id: 'a' }, 42, null, 'str']);
    expect(migrate(raw)).toEqual({ list: [], corrupt: raw });
  });

  it('treats missing or empty storage as an empty, non-corrupt list', () => {
    expect(migrate(null)).toEqual({ list: [], corrupt: null });
    expect(migrate('')).toEqual({ list: [], corrupt: null });
  });

  it('adds recurrence and bargained to done reminders but progress only to active ones', () => {
    const raw = JSON.stringify([
      { id: 'a', status: 'active' },
      { id: 'd', status: 'done' },
    ]);
    const { list, corrupt } = migrate(raw);
    expect(corrupt).toBeNull();
    expect(list[0]).toEqual({ id: 'a', status: 'active', recurrence: 'none', bargained: false, progress: 'todo' });
    expect(list[1]).toEqual({ id: 'd', status: 'done', recurrence: 'none', bargained: false });
    expect('progress' in list[1]).toBe(false);
  });

  it('keeps existing recurrence, bargained and progress values', () => {
    const r = { id: 'a', status: 'active', recurrence: 'weekly', bargained: true, progress: 'doing' };
    expect(migrate([r]).list[0]).toEqual(r);
  });
});

describe('store load/save with localStorage', () => {
  let original;
  let data;
  let failWrites;

  beforeEach(() => {
    original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    data = new Map();
    failWrites = false;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => {
          if (failWrites) throw new Error('QuotaExceededError');
          data.set(k, String(v));
        },
        removeItem: (k) => data.delete(k),
      },
    });
  });

  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });

  it('loadReminders parks corrupt data under hml.reminders.corrupt and returns []', () => {
    data.set('hml.reminders.v1', 'garbage');
    expect(loadReminders()).toEqual([]);
    expect(data.get('hml.reminders.corrupt')).toBe('garbage');
  });

  it('loadPages parks corrupt data under hml.pages.corrupt and returns []', () => {
    data.set('hml.pages.v1', '[1,2,3]');
    expect(loadPages()).toEqual([]);
    expect(data.get('hml.pages.corrupt')).toBe('[1,2,3]');
  });

  it('does not park anything when stored data is valid', () => {
    data.set('hml.reminders.v1', JSON.stringify([{ id: 'a', status: 'done' }]));
    expect(loadReminders()).toHaveLength(1);
    expect(data.has('hml.reminders.corrupt')).toBe(false);
  });

  it('save functions return true on success and false when setItem throws', () => {
    expect(saveReminders([])).toBe(true);
    expect(savePages([])).toBe(true);
    failWrites = true;
    expect(saveReminders([{ id: 'a' }])).toBe(false);
    expect(savePages([{ id: 'p' }])).toBe(false);
  });

  it('loadSettings defaults shortcutsOn to true when storage is empty or legacy', () => {
    expect(defaultSettings.shortcutsOn).toBe(true);
    expect(loadSettings().shortcutsOn).toBe(true);
    data.set('hml.settings.v1', JSON.stringify({ soundOn: false, musicOn: false }));
    const legacy = loadSettings();
    expect(legacy.soundOn).toBe(false);
    expect(legacy.shortcutsOn).toBe(true);
  });

  it('saveSettings and loadSettings persist shortcutsOn in both states', () => {
    expect(saveSettings({ ...defaultSettings, shortcutsOn: false })).toBe(true);
    expect(loadSettings().shortcutsOn).toBe(false);

    expect(saveSettings({ ...defaultSettings, shortcutsOn: true })).toBe(true);
    expect(loadSettings().shortcutsOn).toBe(true);
  });

  it('loadSettings normalizes non-false shortcutsOn values to true', () => {
    data.set('hml.settings.v1', JSON.stringify({ shortcutsOn: null }));
    expect(loadSettings().shortcutsOn).toBe(true);
    data.set('hml.settings.v1', JSON.stringify({ shortcutsOn: 'no' }));
    expect(loadSettings().shortcutsOn).toBe(true);
  });

  it('loadSettings defaults keepUndoOpen to false when empty or missing from legacy storage', () => {
    expect(loadSettings().keepUndoOpen).toBe(false);
    data.set('hml.settings.v1', JSON.stringify({ gentleMode: true, soundOn: false }));
    const loaded = loadSettings();
    expect(loaded.keepUndoOpen).toBe(false);
    expect(loaded.gentleMode).toBe(true);
    expect(loaded.soundOn).toBe(false);
  });

  it('loadSettings preserves keepUndoOpen when saved as true', () => {
    expect(saveSettings({ ...loadSettings(), keepUndoOpen: true })).toBe(true);
    expect(loadSettings().keepUndoOpen).toBe(true);
  });

  it('defaults musicOn to false (opt-in) while preserving saved musicOn: true', () => {
    expect(defaultSettings.musicOn).toBe(false);
    expect(loadSettings().musicOn).toBe(false);

    expect(saveSettings({ ...loadSettings(), musicOn: true })).toBe(true);
    expect(loadSettings().musicOn).toBe(true);
  });
});
