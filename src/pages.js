// Pure helpers for Grimoire pages and blocks (Requirement 13).
// Every function returns new arrays/objects and never mutates its inputs.
//
// Page  = { id, title, icon, parentId, createdAt, updatedAt, blocks: [Block] }
// Block = { id, kind, text, checked?, reminderId? }

import { STAGE_NAMES, timeStage, formatCountdown } from './logic.js';

export const BLOCK_KINDS = ['heading1', 'heading2', 'text', 'todo', 'divider', 'ghost'];
export const PAGE_ICONS = ['👻', '🎃', '🕸️', '🦇', '💀', '🕯️', '⚰️', '🔮'];

export const DEFAULT_PAGE_TITLE = 'Untitled grimoire';

// Creates a page with one empty text block (13.1).
// Timestamps are ISO strings, matching createReminder in logic.js.
// The first block id is derived deterministically as `${id}-b0` so the function stays pure.
export function newPage(now, id, parentId = null) {
  const ts = new Date(now).toISOString();
  return {
    id,
    title: DEFAULT_PAGE_TITLE,
    icon: PAGE_ICONS[0],
    parentId,
    createdAt: ts,
    updatedAt: ts,
    blocks: [{ id: `${id}-b0`, kind: 'text', text: '' }],
  };
}

// Inserts `block` directly after position `index`; index -1 inserts at the start (13.4).
// Out-of-range indexes are clamped to the list bounds.
export function insertBlockAfter(blocks, index, block) {
  const at = Math.max(0, Math.min(blocks.length, index + 1));
  return [...blocks.slice(0, at), block, ...blocks.slice(at)];
}

// Removes the block with the given id (13.5). Unknown ids return an equal copy.
export function deleteBlock(blocks, id) {
  return blocks.filter((b) => b.id !== id);
}

// Swaps a block with its neighbour in direction 'up' or 'down' (13.7).
// At the edges, or for unknown ids, returns an equal copy.
export function moveBlock(blocks, id, dir) {
  const out = [...blocks];
  const i = out.findIndex((b) => b.id === id);
  if (i === -1) return out;
  const j = dir === 'up' ? i - 1 : dir === 'down' ? i + 1 : i;
  if (j < 0 || j >= out.length || j === i) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

const PREFIXES = [
  ['## ', 'heading2'],
  ['# ', 'heading1'],
  ['[] ', 'todo'],
  ['---', 'divider'],
];

// Converts a text block whose text starts with a markdown prefix (13.6).
// Non-text blocks and blocks without a prefix are returned unchanged (as a copy).
export function convertPrefix(block) {
  if (block.kind !== 'text') return { ...block };
  const text = block.text || '';
  for (const [prefix, kind] of PREFIXES) {
    if (!text.startsWith(prefix)) continue;
    const { checked, ...rest } = block;
    if (kind === 'divider') return { ...rest, kind, text: '' };
    if (kind === 'todo') return { ...rest, kind, text: text.slice(prefix.length), checked: false };
    return { ...rest, kind, text: text.slice(prefix.length) };
  }
  return { ...block };
}

// Returns a new array of pages sorted newest `updatedAt` first, parsing each timestamp once.
export function sortNewestFirst(pages) {
  if (pages.length <= 1) return [...pages];
  return pages
    .map((page) => ({ page, ts: new Date(page.updatedAt).getTime() }))
    .sort((a, b) => b.ts - a.ts)
    .map((entry) => entry.page);
}

// Pages without a parent, newest updatedAt first (13.11).
export function topLevelPages(pages) {
  return sortNewestFirst(pages.filter((p) => p.parentId == null));
}

// Indexes pages into `byId` and `childrenByParent` maps in a single O(N) pass.
export function indexPages(pages) {
  const byId = new Map();
  const childrenByParent = new Map();
  for (const p of pages) {
    byId.set(p.id, p);
    let kids = childrenByParent.get(p.parentId);
    if (!kids) {
      kids = [];
      childrenByParent.set(p.parentId, kids);
    }
    kids.push(p);
  }
  return { byId, childrenByParent };
}

// All transitive child ids of page `id` using a prebuilt `childrenByParent` map (13.12). Cycle-safe.
export function descendantsFromIndex(childrenByParent, id) {
  const seen = new Set([id]);
  const out = [];
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const kids = childrenByParent.get(queue[i]);
    if (!kids) continue;
    for (const p of kids) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        out.push(p.id);
        queue.push(p.id);
      }
    }
  }
  return out;
}

// All transitive child ids of page `id`, excluding `id` itself (13.12). Cycle-safe.
export function descendants(pages, id) {
  return descendantsFromIndex(indexPages(pages).childrenByParent, id);
}

// True when page `id` may be placed under `newParentId` (14.4).
// `null` moves the page to the top level. Rejects unknown pages, unknown parents,
// the page itself and any of its descendants, so an accepted move never creates a cycle.
export function canMovePage(pages, id, newParentId) {
  const byId = new Map();
  for (const p of pages) byId.set(p.id, p);
  if (!byId.has(id)) return false;
  if (newParentId == null) return true;
  if (newParentId === id) return false;
  let cur = byId.get(newParentId);
  if (!cur) return false;
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    if (cur.id === id) return false;
    seen.add(cur.id);
    cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
  }
  return true;
}

// Re-parents page `id` under `newParentId` (14.4). Rejected moves return the tree
// unchanged (as a new array with the same pages). When `now` (ms) is given, the
// moved page's updatedAt is set to it.
export function movePage(pages, id, newParentId, now) {
  if (!canMovePage(pages, id, newParentId)) return [...pages];
  const parentId = newParentId == null ? null : newParentId;
  return pages.map((p) => {
    if (p.id !== id) return p;
    const moved = { ...p, parentId };
    if (now != null) moved.updatedAt = new Date(now).toISOString();
    return moved;
  });
}

// Pages from the top-level ancestor down to page `id` using a prebuilt `byId` map (14.3).
export function breadcrumbFromMap(byId, id) {
  const trail = [];
  const seen = new Set();
  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    trail.push(cur);
    cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
  }
  return trail.reverse();
}

// Pages from the top-level ancestor down to page `id` (14.3).
// Unknown ids return []. Missing parents end the trail; a cycle in stored data
// stops the walk at the first repeated page instead of looping forever.
export function breadcrumb(pages, id) {
  const byId = new Map();
  for (const p of pages) byId.set(p.id, p);
  return breadcrumbFromMap(byId, id);
}

// Converts the `todo` block `blockId` into a Ghost_Block linked to `reminderId` (23.2).
// The text is kept; `checked` is dropped. Unknown ids, non-todo blocks and an empty
// reminderId leave the list unchanged (as a new array with the same blocks).
export function toGhostBlock(blocks, blockId, reminderId) {
  if (typeof reminderId !== 'string' || reminderId === '') return [...blocks];
  return blocks.map((b) => {
    if (b.id !== blockId || b.kind !== 'todo') return b;
    const { checked, ...rest } = b;
    return { ...rest, kind: 'ghost', text: rest.text ?? '', reminderId };
  });
}

export const GHOST_GONE_TEXT = 'This ghost has moved on.';

// What a Ghost_Block shows at time `now` (ms) (23.3–23.5):
//   { kind: 'active', reminder, level, stage, label, countdown } for a linked active reminder,
//   { kind: 'banished', reminder } once that reminder is Exorcised (status 'done'),
//   { kind: 'gone', text } when no reminder has the block's reminderId.
export function ghostBlockState(block, reminders, now) {
  const id = block?.reminderId;
  const reminder = id == null
    ? undefined
    : reminders instanceof Map
      ? reminders.get(id)
      : reminders.find((r) => r.id === id);
  if (!reminder) return { kind: 'gone', text: GHOST_GONE_TEXT };
  if (reminder.status === 'done') return { kind: 'banished', reminder };
  const dueMs = typeof reminder.dueAt === 'number' ? reminder.dueAt : new Date(reminder.dueAt).getTime();
  const stage = timeStage(dueMs, now);
  const level = Math.min(3, stage + reminder.snoozeCount);
  return {
    kind: 'active',
    reminder,
    level,
    stage,
    label: level === 3 && stage < 3 ? 'Max haunt' : STAGE_NAMES[level],
    countdown: formatCountdown(dueMs, now),
  };
}
