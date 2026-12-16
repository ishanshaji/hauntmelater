import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  BLOCK_KINDS,
  DEFAULT_PAGE_TITLE,
  insertBlockAfter,
  deleteBlock,
  moveBlock,
  newPage,
  convertPrefix,
  topLevelPages,
  descendants,
  canMovePage,
  movePage,
  breadcrumb,
  toGhostBlock,
  ghostBlockState,
  GHOST_GONE_TEXT,
} from '../src/pages.js';
import { createReminder, exorcise, HOUR } from '../src/logic.js';
import { validateBackup } from '../src/backup.js';
import { pagesView, pageTreeSublist } from '../src/views/pages.js';

// Builds a valid Block with the given id.
const blockWithId = (id) =>
  fc
    .record({
      kind: fc.constantFrom(...BLOCK_KINDS),
      text: fc.string({ maxLength: 40 }),
      checked: fc.boolean(),
    })
    .map(({ kind, text, checked }) =>
      kind === 'todo' ? { id, kind, text, checked } : kind === 'divider' ? { id, kind, text: '' } : { id, kind, text },
    );

// A block list with unique ids, plus a new block whose id is not in the list.
// One extra unique id is generated and reserved for the new block, so no filtering is needed.
const listAndNewBlock = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 1, maxLength: 20 })
  .chain((ids) => {
    const listIds = ids.slice(0, -1);
    const newId = ids[ids.length - 1];
    return fc.record({
      blocks: fc.tuple(...listIds.map(blockWithId)),
      block: blockWithId(newId),
      // Valid positions: -1 (start) through blocks.length - 1 (after the last block).
      index: fc.integer({ min: -1, max: listIds.length - 1 }),
    });
  });

describe('insertBlockAfter / deleteBlock', () => {
  const a = { id: 'a', kind: 'text', text: 'A' };
  const b = { id: 'b', kind: 'text', text: 'B' };
  const n = { id: 'n', kind: 'todo', text: 'N', checked: false };

  it('inserts after the given index', () => {
    expect(insertBlockAfter([a, b], 0, n).map((x) => x.id)).toEqual(['a', 'n', 'b']);
  });

  it('index -1 inserts at the start', () => {
    expect(insertBlockAfter([a, b], -1, n).map((x) => x.id)).toEqual(['n', 'a', 'b']);
  });

  it('clamps out-of-range indexes', () => {
    expect(insertBlockAfter([a, b], 99, n).map((x) => x.id)).toEqual(['a', 'b', 'n']);
    expect(insertBlockAfter([a, b], -5, n).map((x) => x.id)).toEqual(['n', 'a', 'b']);
  });

  it('inserts into an empty list', () => {
    expect(insertBlockAfter([], -1, n)).toEqual([n]);
  });

  it('deleteBlock with an unknown id returns an equal copy', () => {
    const list = [a, b];
    const out = deleteBlock(list, 'zzz');
    expect(out).toEqual(list);
    expect(out).not.toBe(list);
  });
});

// Feature: haunt-me-later-refinement, Property 9: Block insert/delete round-trip
describe('Property 9: Block insert/delete round-trip', () => {
  /** **Validates: Requirements 13.9** */
  it('inserting a block then deleting it returns the original list, without mutating inputs', () => {
    fc.assert(
      fc.property(listAndNewBlock, ({ blocks, block, index }) => {
        const blocksBefore = structuredClone(blocks);
        const blockBefore = structuredClone(block);

        const inserted = insertBlockAfter(blocks, index, block);
        expect(inserted).toHaveLength(blocks.length + 1);
        expect(inserted[index + 1]).toEqual(block);

        const insertedBefore = structuredClone(inserted);
        const roundTrip = deleteBlock(inserted, block.id);

        expect(roundTrip).toEqual(blocks);
        // Inputs are not mutated.
        expect(blocks).toEqual(blocksBefore);
        expect(block).toEqual(blockBefore);
        expect(inserted).toEqual(insertedBefore);
      }),
      { numRuns: 200 },
    );
  });
});

// A block list with unique ids, plus a sequence of moves. Each move targets an id in the
// list or an id reserved to be absent from it (the extra unique id), so no filtering is needed.
const listAndMoves = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 1, maxLength: 20 })
  .chain((ids) => {
    const listIds = ids.slice(0, -1);
    return fc.record({
      blocks: fc.tuple(...listIds.map(blockWithId)),
      moves: fc.array(
        fc.record({ id: fc.constantFrom(...ids), dir: fc.constantFrom('up', 'down') }),
        { maxLength: 30 },
      ),
    });
  });

describe('moveBlock', () => {
  const a = { id: 'a', kind: 'text', text: 'A' };
  const b = { id: 'b', kind: 'text', text: 'B' };
  const c = { id: 'c', kind: 'text', text: 'C' };

  it('swaps with the neighbour', () => {
    expect(moveBlock([a, b, c], 'b', 'up').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(moveBlock([a, b, c], 'b', 'down').map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });

  it('returns an equal copy at the edges and for unknown ids', () => {
    const list = [a, b, c];
    for (const [id, dir] of [['a', 'up'], ['c', 'down'], ['zzz', 'up']]) {
      const out = moveBlock(list, id, dir);
      expect(out).toEqual(list);
      expect(out).not.toBe(list);
    }
  });
});

// Feature: haunt-me-later-refinement, Property 10: Block move preserves ids, count and uniqueness
describe('Property 10: Block move preserves ids, count and uniqueness', () => {
  /** **Validates: Requirements 13.10** */
  it('any sequence of moves keeps the same ids, length and no duplicates, without mutating inputs', () => {
    fc.assert(
      fc.property(listAndMoves, ({ blocks, moves }) => {
        const originalIds = blocks.map((b) => b.id).sort();
        let current = blocks;
        for (const { id, dir } of moves) {
          const before = structuredClone(current);
          const next = moveBlock(current, id, dir);
          // Input of this step is not mutated.
          expect(current).toEqual(before);

          const ids = next.map((b) => b.id);
          expect(next).toHaveLength(blocks.length);
          expect(new Set(ids).size).toBe(ids.length);
          expect([...ids].sort()).toEqual(originalIds);
          current = next;
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('newPage', () => {
  it('creates an untitled page with one empty text block', () => {
    const now = Date.UTC(2026, 9, 31, 12, 0, 0);
    const page = newPage(now, 'p1');
    expect(page).toEqual({
      id: 'p1',
      title: DEFAULT_PAGE_TITLE,
      icon: '👻',
      parentId: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      blocks: [{ id: 'p1-b0', kind: 'text', text: '' }],
    });
    expect(DEFAULT_PAGE_TITLE).toBe('Untitled grimoire');
  });

  it('keeps the given parentId', () => {
    expect(newPage(0, 'child', 'root').parentId).toBe('root');
  });
});

describe('convertPrefix', () => {
  const text = (t, extra = {}) => ({ id: 'b1', kind: 'text', text: t, ...extra });

  it('"# " becomes heading1 and strips the prefix', () => {
    expect(convertPrefix(text('# Title'))).toEqual({ id: 'b1', kind: 'heading1', text: 'Title' });
  });

  it('"## " becomes heading2 and strips the prefix', () => {
    expect(convertPrefix(text('## Sub'))).toEqual({ id: 'b1', kind: 'heading2', text: 'Sub' });
  });

  it('"[] " becomes an unchecked todo and strips the prefix', () => {
    expect(convertPrefix(text('[] Buy candles'))).toEqual({
      id: 'b1',
      kind: 'todo',
      text: 'Buy candles',
      checked: false,
    });
  });

  it('"---" becomes a divider with empty text', () => {
    expect(convertPrefix(text('---'))).toEqual({ id: 'b1', kind: 'divider', text: '' });
  });

  it('keeps other fields such as reminderId', () => {
    expect(convertPrefix(text('# Hi', { reminderId: 'r1' }))).toEqual({
      id: 'b1',
      kind: 'heading1',
      text: 'Hi',
      reminderId: 'r1',
    });
  });

  it('text without a prefix is returned as an equal copy', () => {
    for (const t of ['plain', '#nospace', '[]nospace', '--', '', ' # leading space']) {
      const block = text(t);
      const out = convertPrefix(block);
      expect(out).toEqual(block);
      expect(out).not.toBe(block);
    }
  });

  it('non-text blocks pass through unchanged, even with prefix-like text', () => {
    const block = { id: 'b2', kind: 'todo', text: '# not a heading', checked: true };
    const out = convertPrefix(block);
    expect(out).toEqual(block);
    expect(out).not.toBe(block);
  });

  it('does not mutate the input', () => {
    const block = text('## Sub');
    convertPrefix(block);
    expect(block).toEqual({ id: 'b1', kind: 'text', text: '## Sub' });
  });
});

describe('topLevelPages', () => {
  const page = (id, parentId, updatedAt) => ({ id, parentId, updatedAt, title: id, blocks: [] });

  it('keeps only pages without a parent, newest updatedAt first', () => {
    const pages = [
      page('old', null, '2026-10-01T00:00:00.000Z'),
      page('child', 'old', '2026-10-30T00:00:00.000Z'),
      page('new', null, '2026-10-29T00:00:00.000Z'),
      page('mid', undefined, '2026-10-15T00:00:00.000Z'),
    ];
    expect(topLevelPages(pages).map((p) => p.id)).toEqual(['new', 'mid', 'old']);
  });

  it('does not reorder the input array', () => {
    const pages = [page('a', null, '2026-01-01T00:00:00.000Z'), page('b', null, '2026-02-01T00:00:00.000Z')];
    topLevelPages(pages);
    expect(pages.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('returns an empty list when there are no pages', () => {
    expect(topLevelPages([])).toEqual([]);
  });
});

describe('descendants', () => {
  const page = (id, parentId = null) => ({ id, parentId });

  it('returns all transitive children, excluding the page itself', () => {
    const pages = [page('root'), page('a', 'root'), page('b', 'root'), page('a1', 'a'), page('a1x', 'a1'), page('other')];
    expect(descendants(pages, 'root').sort()).toEqual(['a', 'a1', 'a1x', 'b']);
    expect(descendants(pages, 'a').sort()).toEqual(['a1', 'a1x']);
  });

  it('returns an empty list for a leaf or unknown id', () => {
    const pages = [page('root'), page('a', 'root')];
    expect(descendants(pages, 'a')).toEqual([]);
    expect(descendants(pages, 'zzz')).toEqual([]);
  });

  it('terminates on cycles and never includes the starting id', () => {
    const pages = [page('x', 'z'), page('y', 'x'), page('z', 'y')];
    expect(descendants(pages, 'x').sort()).toEqual(['y', 'z']);
  });
});

describe('page tree operations (14.3, 14.4)', () => {
  const pg = (id, parentId = null) => ({ ...newPage(0, id, parentId) });
  // a -> b -> c, d top-level
  const tree = () => [pg('a'), pg('b', 'a'), pg('c', 'b'), pg('d')];

  it('canMovePage rejects self, descendants, unknown parent and unknown page', () => {
    const t = tree();
    expect(canMovePage(t, 'a', 'a')).toBe(false);
    expect(canMovePage(t, 'a', 'b')).toBe(false);
    expect(canMovePage(t, 'a', 'c')).toBe(false);
    expect(canMovePage(t, 'a', 'zzz')).toBe(false);
    expect(canMovePage(t, 'zzz', 'a')).toBe(false);
  });

  it('canMovePage allows null parent and unrelated pages', () => {
    const t = tree();
    expect(canMovePage(t, 'c', null)).toBe(true);
    expect(canMovePage(t, 'a', 'd')).toBe(true);
    expect(canMovePage(t, 'c', 'a')).toBe(true);
  });

  it('movePage re-parents without mutating input and stamps updatedAt when now is given', () => {
    const t = tree();
    const snapshot = JSON.parse(JSON.stringify(t));
    const out = movePage(t, 'c', 'd', 86_400_000);
    expect(out.find((p) => p.id === 'c').parentId).toBe('d');
    expect(out.find((p) => p.id === 'c').updatedAt).toBe(new Date(86_400_000).toISOString());
    expect(t).toEqual(snapshot);
    expect(movePage(t, 'c', null).find((p) => p.id === 'c').parentId).toBeNull();
  });

  it('movePage returns the tree unchanged when rejected', () => {
    const t = tree();
    const out = movePage(t, 'a', 'c', 123);
    expect(out).toEqual(t);
    expect(out).not.toBe(t);
  });

  it('breadcrumb runs from the top-level ancestor to the page', () => {
    expect(breadcrumb(tree(), 'c').map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(breadcrumb(tree(), 'd').map((p) => p.id)).toEqual(['d']);
    expect(breadcrumb(tree(), 'nope')).toEqual([]);
  });

  it('breadcrumb and canMovePage terminate on cyclic data', () => {
    const cyclic = [pg('x', 'y'), pg('y', 'x'), pg('z')];
    expect(breadcrumb(cyclic, 'x').map((p) => p.id)).toEqual(['y', 'x']);
    expect(canMovePage(cyclic, 'x', 'y')).toBe(false);
    expect(canMovePage(cyclic, 'x', 'z')).toBe(true);
  });
});

// A valid acyclic page tree built directly: page i picks a parent among pages 0..i-1 or null.
// Moves are (index, parentIndex-or-null) pairs; parentIndex may point at the page itself or a
// descendant, so movePage sees both valid and invalid moves.
const treeAndMoves = fc.integer({ min: 1, max: 12 }).chain((n) =>
  fc.record({
    parents: fc.tuple(
      ...Array.from({ length: n }, (_, i) =>
        i === 0 ? fc.constant(null) : fc.option(fc.integer({ min: 0, max: i - 1 }), { nil: null }),
      ),
    ),
    moves: fc.array(
      fc.record({
        index: fc.integer({ min: 0, max: n - 1 }),
        parentIndex: fc.option(fc.integer({ min: 0, max: n - 1 }), { nil: null }),
      }),
      { maxLength: 30 },
    ),
  }),
);

const pageId = (i) => `page-${i}`;

// Every parentId is null or an existing id, and following parents from any page reaches
// the top level within pages.length steps (no cycle).
function assertValidTree(pages) {
  const byId = new Map(pages.map((p) => [p.id, p]));
  for (const p of pages) {
    expect(p.parentId === null || byId.has(p.parentId)).toBe(true);
    let cur = p;
    let steps = 0;
    while (cur.parentId !== null) {
      cur = byId.get(cur.parentId);
      steps += 1;
      expect(steps).toBeLessThanOrEqual(pages.length);
    }
  }
}

// Feature: haunt-me-later-refinement, Property 11: Page tree stays acyclic and referentially valid
describe('Property 11: Page tree stays acyclic and referentially valid', () => {
  /** **Validates: Requirements 14.5** */
  it('any sequence of attempted moves keeps the tree acyclic, parents valid, and ids unchanged', () => {
    fc.assert(
      fc.property(treeAndMoves, ({ parents, moves }) => {
        const pages = parents.map((p, i) => newPage(0, pageId(i), p === null ? null : pageId(p)));
        const originalIds = pages.map((p) => p.id);
        assertValidTree(pages);

        let current = pages;
        for (const [step, { index, parentIndex }] of moves.entries()) {
          const before = structuredClone(current);
          const newParentId = parentIndex === null ? null : pageId(parentIndex);
          const next = movePage(current, pageId(index), newParentId, step + 1);
          // Input of this step is not mutated.
          expect(current).toEqual(before);

          expect(next.map((p) => p.id)).toEqual(originalIds);
          assertValidTree(next);
          current = next;
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('Ghost_Blocks (Requirement 23.2–23.5)', () => {
  const NOW = Date.UTC(2026, 9, 31, 12, 0, 0);
  const reminder = (id, dueAt, extra = {}) => ({
    ...createReminder({ title: 'Pay rent', note: '', type: 'money', dueAt: new Date(dueAt).toISOString(), recurrence: 'none' }, NOW - HOUR, id),
    ...extra,
  });
  const blocks = [
    { id: 'a', kind: 'text', text: 'Intro' },
    { id: 'b', kind: 'todo', text: 'Pay rent', checked: false },
    { id: 'c', kind: 'todo', text: 'Call mum', checked: true },
  ];

  describe('toGhostBlock', () => {
    it('converts the todo block to a ghost block linked to the reminder, keeping its text', () => {
      const out = toGhostBlock(blocks, 'b', 'r1');
      expect(out[1]).toEqual({ id: 'b', kind: 'ghost', text: 'Pay rent', reminderId: 'r1' });
      expect(out[0]).toBe(blocks[0]);
      expect(out[2]).toBe(blocks[2]);
    });

    it('does not mutate the input', () => {
      const copy = JSON.parse(JSON.stringify(blocks));
      const out = toGhostBlock(blocks, 'c', 'r1');
      expect(blocks).toEqual(copy);
      expect(out).not.toBe(blocks);
      expect(out[2]).not.toHaveProperty('checked');
    });

    it('leaves non-todo blocks, unknown ids and empty reminder ids unchanged', () => {
      expect(toGhostBlock(blocks, 'a', 'r1')).toEqual(blocks);
      expect(toGhostBlock(blocks, 'zz', 'r1')).toEqual(blocks);
      expect(toGhostBlock(blocks, 'b', '')).toEqual(blocks);
      expect(toGhostBlock(blocks, 'b', null)).toEqual(blocks);
    });

    it('produces blocks that backup validation accepts', () => {
      const page = { ...newPage(NOW, 'p1'), blocks: toGhostBlock(blocks, 'b', 'r1') };
      const res = validateBackup({ version: 2, exportedAt: new Date(NOW).toISOString(), reminders: [reminder('r1', NOW + HOUR)], pages: [page], settings: {} });
      expect(res.ok).toBe(true);
      expect(res.value.pages[0].blocks[1]).toEqual({ id: 'b', kind: 'ghost', text: 'Pay rent', reminderId: 'r1' });
    });
  });

  describe('ghostBlockState', () => {
    const ghost = { id: 'b', kind: 'ghost', text: 'Pay rent', reminderId: 'r1' };

    it('is active with the countdown and Haunt_Level of the linked reminder', () => {
      const s = ghostBlockState(ghost, [reminder('r1', NOW - 5 * 60 * 1000)], NOW);
      expect(s.kind).toBe('active');
      expect(s.reminder.id).toBe('r1');
      expect(s.level).toBe(3);
      expect(s.stage).toBe(3);
      expect(s.label).toBe('Overdue');
      expect(s.countdown).toMatch(/overdue/i);
    });

    it('is calm far from the deadline, and Max haunt when snoozing has maxed it out early', () => {
      const far = NOW + 30 * 24 * HOUR;
      expect(ghostBlockState(ghost, [reminder('r1', far)], NOW)).toMatchObject({ kind: 'active', level: 0, label: 'Calm' });
      expect(ghostBlockState(ghost, [reminder('r1', far, { snoozeCount: 3 })], NOW))
        .toMatchObject({ kind: 'active', level: 3, stage: 0, label: 'Max haunt' });
    });

    it('is banished once the linked reminder is exorcised', () => {
      const done = exorcise(reminder('r1', NOW + HOUR), NOW);
      const s = ghostBlockState(ghost, [done], NOW);
      expect(s).toEqual({ kind: 'banished', reminder: done });
    });

    it('is gone with "This ghost has moved on." when the reminder no longer exists', () => {
      expect(GHOST_GONE_TEXT).toBe('This ghost has moved on.');
      expect(ghostBlockState(ghost, [reminder('other', NOW + HOUR)], NOW)).toEqual({ kind: 'gone', text: GHOST_GONE_TEXT });
      expect(ghostBlockState(ghost, [], NOW).kind).toBe('gone');
      expect(ghostBlockState({ ...ghost, reminderId: null }, [reminder('r1', NOW + HOUR)], NOW).kind).toBe('gone');
    });

    it('matches array behavior when given a Map of reminders and handles numeric dueAt', () => {
      const overdue = reminder('r1', NOW - 5 * 60 * 1000);
      const numericDue = reminder('r2', NOW + 30 * 24 * HOUR, { dueAt: NOW + 30 * 24 * HOUR, snoozeCount: 3 });
      const done = exorcise(reminder('r3', NOW + HOUR), NOW);
      const list = [overdue, numericDue, done];
      const byId = new Map(list.map((r) => [r.id, r]));

      expect(ghostBlockState(ghost, byId, NOW)).toEqual(ghostBlockState(ghost, list, NOW));
      expect(ghostBlockState({ ...ghost, reminderId: 'r2' }, byId, NOW))
        .toEqual(ghostBlockState({ ...ghost, reminderId: 'r2' }, list, NOW));
      expect(ghostBlockState({ ...ghost, reminderId: 'r3' }, byId, NOW))
        .toEqual(ghostBlockState({ ...ghost, reminderId: 'r3' }, list, NOW));
      expect(ghostBlockState({ ...ghost, reminderId: 'missing' }, byId, NOW))
        .toEqual({ kind: 'gone', text: GHOST_GONE_TEXT });
      expect(ghostBlockState({ ...ghost, reminderId: null }, byId, NOW))
        .toEqual({ kind: 'gone', text: GHOST_GONE_TEXT });
    });
  });
});

describe('pagesView tree rendering and indexing', () => {
  const BASE = Date.UTC(2026, 9, 31, 12, 0, 0);
  const mk = (id, parentId, title, offsetMin) => ({
    ...newPage(BASE + offsetMin * 60_000, id, parentId),
    title,
  });

  const extractOptions = (html) =>
    [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => ({
      value: m[1],
      label: m[2],
    }));

  const extractSubPageIds = (html) =>
    [...html.matchAll(/class="pg-sub-link" data-action="pg-open" data-page="([^"]+)"/g)].map((m) => m[1]);

  it('renders root editor with move options excluding self/descendants and sub-pages newest first', () => {
    const pages = [
      mk('r1', null, 'Root One', 1),
      mk('c-old', 'r1', 'Child Old', 2),
      mk('c-new', 'r1', 'Child New', 5),
      mk('g1', 'c-old', 'Grandchild', 3),
      mk('r2', null, 'Alpha Root', 4),
    ];
    const snapshot = structuredClone(pages);
    const html = pagesView({ pages, openPageId: 'r1' });

    expect(pages).toEqual(snapshot);
    expect(extractOptions(html)).toEqual([
      { value: '', label: 'Top level' },
      { value: 'r2', label: 'Alpha Root' },
    ]);
    expect(extractSubPageIds(html)).toEqual(['c-new', 'c-old']);
    expect(html).toContain('<span aria-current="page">👻 Root One</span>');
  });

  it('renders leaf editor with full localeCompare-sorted breadcrumb move options, including empty titles', () => {
    const pages = [
      mk('r1', null, 'Root One', 1),
      mk('c1', 'r1', 'Child One', 2),
      mk('g1', 'c1', 'Grandchild', 3),
      mk('empty', null, '', 4),
      mk('under-empty', 'empty', 'Under Empty', 5),
    ];
    const html = pagesView({ pages, openPageId: 'g1' });

    const expected = [
      { value: 'empty', label: '' },
      { value: 'under-empty', label: ' / Under Empty' },
      { value: 'r1', label: 'Root One' },
      { value: 'c1', label: 'Root One / Child One' },
    ].sort((a, b) => a.label.localeCompare(b.label));

    expect(extractOptions(html)).toEqual([{ value: '', label: 'Top level' }, ...expected]);
    expect(html).toContain('data-page="r1">👻 Root One</button>');
    expect(html).toContain('data-page="c1">👻 Child One</button>');
    expect(html).toContain('<span aria-current="page">👻 Grandchild</span>');
  });

  it('renders expanded trees with newest-first siblings and surfaces orphan roots at the top level', () => {
    const pages = [
      mk('r1', null, 'Older Root', 1),
      mk('c-old', 'r1', 'Old Child', 2),
      mk('c-new', 'r1', 'New Child', 6),
      mk('g1', 'c-new', 'Deep Leaf', 7),
      mk('orphan', 'does-not-exist', 'Orphan Page', 10),
    ];
    const html = pagesView({ pages, openPageId: null, expanded: new Set(['r1', 'c-new']) });

    const openOrder = [...html.matchAll(/class="pg-item" data-action="pg-open" data-page="([^"]+)"/g)].map((m) => m[1]);
    expect(openOrder).toEqual(['orphan', 'r1', 'c-new', 'g1', 'c-old']);
    expect(html).toContain('id="pg-sub-r1"');
    expect(html).toContain('id="pg-sub-c-new"');
    expect(html).toContain('aria-expanded="true"');
  });

  it('handles cyclic stored data without infinite loops and preserves per-node cycle breadcrumb trails', () => {
    const cyclic = [
      mk('x', 'y', 'Cycle X', 1),
      mk('y', 'x', 'Cycle Y', 2),
      mk('t', 'x', 'Tail T', 3),
      mk('z', null, 'Free Z', 4),
    ];

    // Editing z: x, y, and t are all valid move targets; each cyclic node must start its own trail.
    const htmlZ = pagesView({ pages: cyclic, openPageId: 'z' });
    const expectedZ = [
      { value: 'y', label: 'Cycle X / Cycle Y' },
      { value: 'x', label: 'Cycle Y / Cycle X' },
      { value: 't', label: 'Cycle Y / Cycle X / Tail T' },
    ].sort((a, b) => a.label.localeCompare(b.label));
    expect(extractOptions(htmlZ)).toEqual([{ value: '', label: 'Top level' }, ...expectedZ]);

    // Editing x: y and t are descendants of x so only z is allowed.
    const htmlX = pagesView({ pages: cyclic, openPageId: 'x' });
    expect(extractOptions(htmlX)).toEqual([
      { value: '', label: 'Top level' },
      { value: 'z', label: 'Free Z' },
    ]);
    expect(htmlX).toContain('data-page="y">👻 Cycle Y</button>');
    expect(htmlX).toContain('<span aria-current="page">👻 Cycle X</span>');

    // Tree view terminates cleanly when expanded.
    const htmlTree = pagesView({ pages: cyclic, openPageId: null, expanded: new Set(['z', 'x', 'y']) });
    expect(htmlTree).toContain('data-page="z"');
  });

  it('renders a 500-page nested tree well below the baseline cubic stall', () => {
    const pages = [];
    for (let i = 0; i < 500; i++) {
      const parentId = i === 0 ? null : `p${Math.floor((i - 1) / 3)}`;
      pages.push(mk(`p${i}`, parentId, `Page ${String(i).padStart(4, '0')}`, i));
    }
    const expanded = new Set(pages.map((p) => p.id));

    const start = performance.now();
    const rootHtml = pagesView({ pages, openPageId: 'p0' });
    const leafHtml = pagesView({ pages, openPageId: 'p499' });
    const treeHtml = pagesView({ pages, openPageId: null, expanded });
    const elapsed = performance.now() - start;

    expect(rootHtml).toContain('data-page="p0"');
    expect(leafHtml).toContain('data-page="p499"');
    expect(treeHtml).toContain('id="pg-sub-p0"');
    // Baseline root editor alone took ~1,530 ms at 500 pages; indexed rendering takes <20 ms total.
    expect(elapsed).toBeLessThan(250);
  });

  it('preserves first-match reminder semantics in pageEditor when duplicate reminder IDs exist', () => {
    const first = createReminder(
      { title: 'First Match', note: '', type: 'study', dueAt: new Date(BASE + HOUR).toISOString(), recurrence: 'none' },
      BASE - HOUR,
      'dup',
    );
    const second = createReminder(
      { title: 'Second Match', note: '', type: 'money', dueAt: new Date(BASE + 2 * HOUR).toISOString(), recurrence: 'none' },
      BASE - HOUR,
      'dup',
    );
    const page = {
      ...mk('p-dup', null, 'Dup Ghosts', 1),
      blocks: [{ id: 'g1', kind: 'ghost', text: 'Dup', reminderId: 'dup' }],
    };

    const html = pagesView({ pages: [page], openPageId: 'p-dup', reminders: [first, second], now: BASE });
    expect(html).toContain('First Match');
    expect(html).not.toContain('Second Match');
  });

  it('computes collapsed tree counts accurately with cyclic stored data in pagesView and pageTreeSublist', () => {
    const cyclic = [
      mk('a', 'b', 'Node A', 1),
      mk('b', 'a', 'Node B', 2),
      mk('c', 'a', 'Child C', 3),
      mk('r', null, 'Root R', 4),
      mk('r-child', 'r', 'Child of R', 5),
      mk('r-loop', 'r-child', 'Leaf Under Child', 6),
    ];
    // For `a`, `b` is already in `seen` (its ancestor) so only `c` counts as an unseen sub-page.
    const collapsedA = pageTreeSublist(cyclic, 'a', new Set());
    expect(collapsedA).toEqual({
      count: 1,
      open: false,
      ariaLabel: 'Show 1 sub-page of Node A',
      html: '',
    });

    const expandedA = pageTreeSublist(cyclic, 'a', new Set(['a']));
    expect(expandedA.count).toBe(1);
    expect(expandedA.open).toBe(true);
    expect(expandedA.ariaLabel).toBe('Hide 1 sub-page of Node A');
    expect(expandedA.html).toContain('data-page="c"');
    expect(expandedA.html).not.toContain('data-page="b"');

    // In pagesView, an expanded root whose collapsed child points back to a seen ancestor excludes the cycle edge.
    const cycleUnderRoot = [
      mk('root', 'missing-parent', 'Orphan Root', 1),
      mk('child', 'root', 'Collapsed Child', 2),
      mk('leaf', 'child', 'Real Leaf', 3),
      { ...mk('root', 'child', 'Back Edge', 4) },
    ];
    const htmlWithExpandedRoot = pagesView({ pages: cycleUnderRoot, openPageId: null, expanded: new Set(['root']) });
    expect(htmlWithExpandedRoot).toContain('Show 1 sub-page of Collapsed Child');
    expect(htmlWithExpandedRoot).not.toContain('id="pg-sub-child"');

    // Collapsed root tree view shows accurate child count without rendering sublist.
    const collapsedTree = pagesView({ pages: cyclic, openPageId: null, expanded: new Set() });
    expect(collapsedTree).toContain('Show 1 sub-page of Root R');
    expect(collapsedTree).not.toContain('id="pg-sub-r"');
  });

  it('handles 200 ghost blocks x 2,000 reminders and 1,000 collapsed pages without scaling stalls', () => {
    const reminders = [];
    for (let i = 0; i < 2000; i++) {
      reminders.push(
        createReminder(
          {
            title: `Reminder ${i}`,
            note: '',
            type: 'study',
            dueAt: new Date(BASE + (i - 100) * HOUR).toISOString(),
            recurrence: 'none',
          },
          BASE - HOUR,
          `r-${i}`,
        ),
      );
    }
    const ghostBlocks = [];
    for (let i = 0; i < 200; i++) {
      ghostBlocks.push({ id: `gb-${i}`, kind: 'ghost', text: `Ghost ${i}`, reminderId: `r-${1999 - i}` });
    }
    const editorPage = { ...mk('p-ghosts', null, 'Haunted', 1), blocks: ghostBlocks };

    const collapsedPages = [];
    for (let r = 0; r < 5; r++) {
      collapsedPages.push(mk(`root-${r}`, null, `Root ${r}`, r));
    }
    for (let i = 0; i < 995; i++) {
      collapsedPages.push(mk(`child-${i}`, `root-${i % 5}`, `Child ${i}`, i + 10));
    }

    const start = performance.now();
    const editorHtml = pagesView({ pages: [editorPage], openPageId: 'p-ghosts', reminders, now: BASE });
    const treeHtml = pagesView({ pages: collapsedPages, openPageId: null, expanded: new Set() });
    const sublist = pageTreeSublist(collapsedPages, 'root-0', new Set());
    const elapsed = performance.now() - start;

    expect(editorHtml).toContain('Reminder 1999');
    expect(editorHtml).toContain('Reminder 1800');
    expect(treeHtml).toContain('Show 199 sub-pages of Root 0');
    expect(treeHtml).not.toContain('id="pg-sub-');
    expect(sublist).toEqual({
      count: 199,
      open: false,
      ariaLabel: 'Show 199 sub-pages of Root 0',
      html: '',
    });
    expect(elapsed).toBeLessThan(250);
  });
});
