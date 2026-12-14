import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildBackup, validateBackup, importMerge, importReplace } from '../src/backup.js';
import { TYPES } from '../src/logic.js';
import { RECURRENCE } from '../src/recurrence.js';
import { BLOCK_KINDS } from '../src/pages.js';

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

const reminder = (id, extra = {}) => ({
  id,
  title: `Task ${id}`,
  note: '',
  type: 'study',
  dueAt: '2026-12-01T09:00:00.000Z',
  createdAt: '2026-11-30T12:00:00.000Z',
  snoozeCount: 0,
  status: 'active',
  completedAt: null,
  notifiedStages: [],
  recurrence: 'none',
  progress: 'todo',
  bargained: false,
  ...extra,
});

const page = (id, extra = {}) => ({
  id,
  title: 'Untitled grimoire',
  icon: '👻',
  parentId: null,
  createdAt: '2026-11-30T12:00:00.000Z',
  updatedAt: '2026-11-30T12:00:00.000Z',
  blocks: [{ id: `${id}-b0`, kind: 'text', text: '' }],
  ...extra,
});

describe('validateBackup', () => {
  it('accepts a version 2 backup built by buildBackup', () => {
    const file = buildBackup([reminder('r1')], [page('p1')], { soundOn: true }, NOW);
    const res = validateBackup(file);
    expect(res.ok).toBe(true);
    expect(res.error).toBeNull();
    expect(res.value.reminders).toEqual(file.reminders);
    expect(res.value.pages).toEqual(file.pages);
    expect(res.value.settings).toEqual({ soundOn: true });
    expect(res.value.reminders).not.toBe(file.reminders);
  });

  it('accepts raw JSON text', () => {
    const text = JSON.stringify(buildBackup([reminder('r1')], [], {}, NOW));
    expect(validateBackup(text).ok).toBe(true);
  });

  it('rejects text that is not JSON', () => {
    const res = validateBackup('{not json');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/not valid JSON/);
  });

  it('rejects unsupported versions', () => {
    for (const version of [0, 3, '2', undefined]) {
      const res = validateBackup({ version, reminders: [], pages: [] });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/version/);
    }
  });

  it('treats a version 1 file as zero pages (1.9)', () => {
    const res = validateBackup({ version: 1, reminders: [reminder('r1')], pages: [{ junk: true }] });
    expect(res.ok).toBe(true);
    expect(res.value.pages).toEqual([]);
  });

  it('names the reminder and the field that fail', () => {
    const res = validateBackup({ version: 2, reminders: [reminder('r1'), reminder('r2', { dueAt: 'soon' })], pages: [] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Reminder 2 ("r2") has a missing or invalid dueAt.');
  });

  it('names the page and block that fail', () => {
    const bad = page('p1', { blocks: [{ id: 'b1', kind: 'poem', text: '' }] });
    const res = validateBackup({ version: 2, reminders: [], pages: [bad] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Page 1 ("p1") has block 1 that has an unknown kind.');
  });

  it('rejects missing fields and duplicate ids', () => {
    const { title, ...noTitle } = reminder('r1');
    expect(validateBackup({ version: 2, reminders: [noTitle], pages: [] }).error).toMatch(/Reminder 1 .*title/);
    expect(validateBackup({ version: 2, reminders: [reminder('a'), reminder('a')], pages: [] }).error).toMatch(
      /Reminder 2 .*repeats an id/,
    );
  });

  it('rejects RFC 2822 dates with parenthesized comments and quotes', () => {
    const crafted = 'Mon, 01 Jan 2020 00:00:00 GMT (" data-canary="injected)';
    for (const field of ['dueAt', 'createdAt', 'completedAt']) {
      const res = validateBackup({ version: 2, reminders: [reminder('r1', { [field]: crafted })], pages: [] });
      expect(res.ok).toBe(false);
      expect(res.error).toContain(field);
    }
    for (const field of ['createdAt', 'updatedAt']) {
      const res = validateBackup({ version: 2, reminders: [], pages: [page('p1', { [field]: crafted })] });
      expect(res.ok).toBe(false);
      expect(res.error).toContain(field);
    }
  });

  it('accepts valid ISO 8601 timestamps and normalizes them to canonical UTC ISO strings', () => {
    const input = {
      version: 2,
      reminders: [
        reminder('r1', {
          dueAt: '2026-12-01T11:00:00+02:00',
          createdAt: '2026-11-30T12:00:00Z',
          completedAt: null,
        }),
        reminder('r2', {
          status: 'done',
          dueAt: '2026-12-01T09:00:00.5Z',
          createdAt: '2026-11-30T07:00:00-05:00',
          completedAt: '2026-12-01T08:30:00.12-01:00',
        }),
      ],
      pages: [
        page('p1', {
          createdAt: '2026-11-30T14:00:00+02:00',
          updatedAt: '2026-11-30T12:00:00Z',
        }),
      ],
    };
    const res = validateBackup(input);
    expect(res.ok).toBe(true);
    expect(res.value.reminders[0].dueAt).toBe('2026-12-01T09:00:00.000Z');
    expect(res.value.reminders[0].createdAt).toBe('2026-11-30T12:00:00.000Z');
    expect(res.value.reminders[0].completedAt).toBeNull();
    expect(res.value.reminders[1].dueAt).toBe('2026-12-01T09:00:00.500Z');
    expect(res.value.reminders[1].createdAt).toBe('2026-11-30T12:00:00.000Z');
    expect(res.value.reminders[1].completedAt).toBe('2026-12-01T09:30:00.120Z');
    expect(res.value.pages[0].createdAt).toBe('2026-11-30T12:00:00.000Z');
    expect(res.value.pages[0].updatedAt).toBe('2026-11-30T12:00:00.000Z');
  });
});

describe('validateBackup (1.3, 1.9)', () => {
  const without = (obj, key) => {
    const { [key]: _drop, ...rest } = obj;
    return rest;
  };

  it('rejects a file that is not an object', () => {
    for (const data of [null, [], 42, '"text"']) {
      const res = validateBackup(data);
      expect(res).toEqual({ ok: false, error: 'This file is not a Haunt Me Later backup.', value: null });
    }
  });

  it('says the version is missing when there is none', () => {
    const res = validateBackup({ reminders: [], pages: [] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Unsupported backup version: missing. Expected 1 or 2.');
  });

  it('names the wrong version value', () => {
    expect(validateBackup({ version: 3, reminders: [], pages: [] }).error).toBe(
      'Unsupported backup version: 3. Expected 1 or 2.',
    );
  });

  it('rejects a missing reminders list', () => {
    const res = validateBackup({ version: 2, pages: [] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('The backup has no reminders list.');
  });

  it('rejects a version 2 file without a pages list', () => {
    const res = validateBackup({ version: 2, reminders: [] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('The backup has no pages list.');
  });

  it('rejects settings that are not an object', () => {
    const res = validateBackup({ version: 2, reminders: [], pages: [], settings: 'loud' });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/settings/);
  });

  it('names each missing reminder field', () => {
    for (const field of ['id', 'title', 'note', 'type', 'dueAt', 'createdAt', 'snoozeCount', 'status', 'notifiedStages']) {
      const res = validateBackup({ version: 2, reminders: [without(reminder('r1'), field)], pages: [] });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/^Reminder 1/);
      expect(res.error).toContain(field === 'type' ? 'unknown type' : field === 'status' ? 'invalid status' : field);
    }
  });

  it('names a page with a missing title', () => {
    const res = validateBackup({ version: 2, reminders: [], pages: [page('p1'), without(page('p2'), 'title')] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Page 2 ("p2") has a missing or invalid title.');
  });

  it('names each missing page field', () => {
    for (const field of ['id', 'icon', 'createdAt', 'updatedAt', 'blocks']) {
      const res = validateBackup({ version: 2, reminders: [], pages: [without(page('p1'), field)] });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/^Page 1/);
      expect(res.error).toContain(field);
    }
  });

  it('names a bad block field inside a page', () => {
    const blocks = [{ id: 'b1', kind: 'text', text: '' }, { id: 'b2', kind: 'todo', text: 'x', checked: 'yes' }];
    const res = validateBackup({ version: 2, reminders: [], pages: [page('p1', { blocks })] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Page 1 ("p1") has block 2 that has an invalid checked.');
  });

  it('rejects a page that is not an object', () => {
    const res = validateBackup({ version: 2, reminders: [], pages: ['nope'] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Page 1 is not an object.');
  });

  it('accepts a version 1 file with no pages field as zero pages', () => {
    const res = validateBackup({ version: 1, reminders: [reminder('r1')] });
    expect(res.ok).toBe(true);
    expect(res.value.version).toBe(1);
    expect(res.value.pages).toEqual([]);
    expect(res.value.reminders).toEqual([reminder('r1')]);
    expect(res.value.settings).toEqual({});
  });

  it('still validates reminders in a version 1 file', () => {
    const res = validateBackup({ version: 1, reminders: [reminder('r1', { snoozeCount: -1 })] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Reminder 1 ("r1") has a missing or invalid snoozeCount.');
  });
});

describe('importMerge', () => {
  it('adds only unseen ids and keeps stored copies on collision', () => {
    const stored = { reminders: [reminder('r1', { title: 'Mine' })], pages: [page('p1', { title: 'Mine' })] };
    const incoming = {
      reminders: [reminder('r1', { title: 'Theirs' }), reminder('r2')],
      pages: [page('p1', { title: 'Theirs' }), page('p2')],
    };
    const out = importMerge(stored, incoming);
    expect(out.reminders.map((r) => [r.id, r.title])).toEqual([['r1', 'Mine'], ['r2', 'Task r2']]);
    expect(out.pages.map((p) => [p.id, p.title])).toEqual([['p1', 'Mine'], ['p2', 'Untitled grimoire']]);
    expect(stored.reminders).toHaveLength(1);
    expect(importMerge(out, incoming)).toEqual(out);
  });
});

describe('importReplace', () => {
  it('returns the imported reminders, pages and settings', () => {
    const file = buildBackup([reminder('r1')], [page('p1')], { gentleMode: true }, NOW);
    const out = importReplace(validateBackup(file).value);
    expect(out).toEqual({ reminders: file.reminders, pages: file.pages, settings: file.settings });
  });
});

// ---------- Property-based tests ----------

// ISO timestamps between 2000 and 2100, as the app stores them.
const isoArb = fc
  .integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) })
  .map((ms) => new Date(ms).toISOString());
const idArb = fc.string({ minLength: 1, maxLength: 12 });

// Valid Reminders: required fields always present, optional refinement fields sometimes absent.
const reminderArb = fc.record(
  {
    id: idArb,
    title: fc.string({ maxLength: 40 }),
    note: fc.string({ maxLength: 80 }),
    type: fc.constantFrom(...Object.keys(TYPES)),
    dueAt: isoArb,
    createdAt: isoArb,
    snoozeCount: fc.nat({ max: 50 }),
    status: fc.constantFrom('active', 'done'),
    completedAt: fc.option(isoArb, { nil: null }),
    notifiedStages: fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 4 }),
    recurrence: fc.constantFrom(...RECURRENCE),
    progress: fc.constantFrom('todo', 'doing'),
    bargained: fc.boolean(),
  },
  {
    requiredKeys: ['id', 'title', 'note', 'type', 'dueAt', 'createdAt', 'snoozeCount', 'status', 'completedAt', 'notifiedStages'],
  },
);

const blockArb = fc.record(
  {
    id: idArb,
    kind: fc.constantFrom(...BLOCK_KINDS),
    text: fc.string({ maxLength: 40 }),
    checked: fc.boolean(),
    reminderId: fc.option(idArb, { nil: null }),
  },
  { requiredKeys: ['id', 'kind', 'text'] },
);

const pageArb = fc.record({
  id: idArb,
  title: fc.string({ maxLength: 40 }),
  icon: fc.string({ maxLength: 4 }),
  parentId: fc.option(idArb, { nil: null }),
  createdAt: isoArb,
  updatedAt: isoArb,
  blocks: fc.uniqueArray(blockArb, { selector: (b) => b.id, maxLength: 5 }),
});

const settingsArb = fc.record(
  {
    gentleMode: fc.boolean(),
    soundOn: fc.boolean(),
    musicOn: fc.boolean(),
    onboarded: fc.boolean(),
    masterVolume: fc.integer({ min: 0, max: 10 }).map((n) => n * 10),
    ritualMode: fc.boolean(),
    ritualGame: fc.constantFrom('banish', 'typing', 'memory'),
    showBanished: fc.boolean(),
    bestScores: fc.record({
      banish: fc.nat({ max: 1000 }),
      typing: fc.nat({ max: 1000 }),
      memory: fc.option(fc.nat({ max: 1000 }), { nil: null }),
    }),
  },
  { requiredKeys: [] },
);

// Feature: haunt-me-later-refinement, Property 2: Backup Replace round-trip
describe('Property 2: Backup Replace round-trip', () => {
  /** **Validates: Requirements 1.7** */
  it('export then Replace import returns equal reminders, pages and settings', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(reminderArb, { selector: (r) => r.id, maxLength: 8 }),
        fc.uniqueArray(pageArb, { selector: (p) => p.id, maxLength: 5 }),
        settingsArb,
        fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) }),
        (reminders, pages, settings, now) => {
          const text = JSON.stringify(buildBackup(reminders, pages, settings, now));
          const res = validateBackup(JSON.parse(text));
          expect(res.ok).toBe(true);
          const out = importReplace(res.value);
          expect(out.reminders).toEqual(reminders);
          expect(out.pages).toEqual(pages);
          expect(out.settings).toEqual(settings);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Assign the given ids to freshly generated valid items, one item per id.
const itemsWithIds = (arb, ids) =>
  fc
    .array(arb, { minLength: ids.length, maxLength: ids.length })
    .map((items) => items.map((item, i) => ({ ...item, id: ids[i] })));

// Stored and incoming sets drawn from one shared id pool, so they often collide.
const mergeCaseArb = fc
  .record({
    reminderIds: fc.uniqueArray(idArb, { maxLength: 10 }),
    pageIds: fc.uniqueArray(idArb, { maxLength: 8 }),
  })
  .chain(({ reminderIds, pageIds }) =>
    fc.record({
      storedReminderIds: fc.subarray(reminderIds),
      incomingReminderIds: fc.subarray(reminderIds),
      storedPageIds: fc.subarray(pageIds),
      incomingPageIds: fc.subarray(pageIds),
    }),
  )
  .chain((ids) =>
    fc.record({
      stored: fc.record({
        reminders: itemsWithIds(reminderArb, ids.storedReminderIds),
        pages: itemsWithIds(pageArb, ids.storedPageIds),
      }),
      incoming: fc.record({
        reminders: itemsWithIds(reminderArb, ids.incomingReminderIds),
        pages: itemsWithIds(pageArb, ids.incomingPageIds),
      }),
    }),
  );

const uniqueIds = (list) => new Set(list.map((x) => x.id)).size === list.length;

// Feature: haunt-me-later-refinement, Property 3: Backup Merge idempotence
describe('Property 3: Backup Merge idempotence', () => {
  /** **Validates: Requirements 1.8** */
  it('merging the same backup twice equals merging it once', () => {
    fc.assert(
      fc.property(mergeCaseArb, ({ stored, incoming }) => {
        const storedCopy = JSON.parse(JSON.stringify(stored));
        const once = importMerge(stored, incoming);
        const twice = importMerge(once, incoming);
        expect(twice).toEqual(once);

        // Every stored item survives unchanged, in its original position.
        expect(once.reminders.slice(0, stored.reminders.length)).toEqual(storedCopy.reminders);
        expect(once.pages.slice(0, stored.pages.length)).toEqual(storedCopy.pages);
        // Inputs are not mutated.
        expect(stored).toEqual(storedCopy);

        // No duplicate ids, and every incoming id is present.
        expect(uniqueIds(once.reminders)).toBe(true);
        expect(uniqueIds(once.pages)).toBe(true);
        const reminderIds = new Set(once.reminders.map((r) => r.id));
        const pageIds = new Set(once.pages.map((p) => p.id));
        expect(incoming.reminders.every((r) => reminderIds.has(r.id))).toBe(true);
        expect(incoming.pages.every((p) => pageIds.has(p.id))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
