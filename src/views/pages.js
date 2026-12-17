// Workspace ("Grimoire") view (Requirement 13). Returns HTML strings; main.js owns state and events.
// Block and page logic comes from the pure module src/pages.js.
//
// Block markup contract used by main.js:
//   .pg-block[data-block-id]          one row per Block
//   .pg-text[data-block][contenteditable]  editable text (heading1, heading2, text, todo)
//   .pg-solid[data-block][tabindex=0] focusable non-text block (divider, ghost)
//   input.pg-check[data-block]        todo checkbox
//   [data-action=pg-move|pg-del-block|pg-summon] block controls (pg-summon on todo blocks only)

import '../styles/pages.css';
import {
  PAGE_ICONS, indexPages, descendantsFromIndex, breadcrumbFromMap, ghostBlockState, sortNewestFirst,
  newPage, insertBlockAfter, deleteBlock, moveBlock, convertPrefix, descendants, DEFAULT_PAGE_TITLE,
  breadcrumb, canMovePage, movePage, toGhostBlock,
} from '../pages.js';
export {
  PAGE_ICONS, newPage, insertBlockAfter, deleteBlock, moveBlock, convertPrefix, descendants, DEFAULT_PAGE_TITLE,
  breadcrumb, canMovePage, movePage, toGhostBlock,
};
import { TYPES } from '../logic.js';
import { ghostPortrait } from '../ghosts.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const TITLE_MAX = 120;

const ICON_NAMES = {
  '👻': 'Ghost', '🎃': 'Pumpkin', '🕸️': 'Cobweb', '🦇': 'Bat',
  '💀': 'Skull', '🕯️': 'Candle', '⚰️': 'Coffin', '🔮': 'Crystal ball',
};
const iconName = (icon) => ICON_NAMES[icon] ?? 'Icon';

const KIND_LABELS = {
  heading1: 'Heading 1', heading2: 'Heading 2', text: 'Text', todo: 'To-do', divider: 'Divider', ghost: 'Ghost',
};

const edited = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Children of `id` from the index, newest first. */
const sortedChildren = (childrenByParent, id) => {
  const kids = childrenByParent.get(id);
  return kids ? sortNewestFirst(kids) : [];
};

/** Count children of `id` not yet in `seen` without cloning or sorting. */
function countUnseenChildren(childrenByParent, id, seen) {
  const kids = childrenByParent.get(id);
  if (!kids) return 0;
  let n = 0;
  for (const c of kids) {
    if (!seen.has(c.id)) n++;
  }
  return n;
}

/**
 * Pages shown at the top of the tree (14.2): no parent, newest first. A page whose parent is
 * missing from stored data also shows here, so it never becomes unreachable.
 */
function rootPages(pages, byId) {
  return sortNewestFirst(pages.filter((p) => p.parentId == null || !byId.has(p.parentId)));
}

/** One tree row plus, when expanded, its children. `seen` stops a cycle in stored data from looping. */
function treeItem(childrenByParent, p, expanded, seen) {
  seen.add(p.id);
  const isExpanded = expanded.has(p.id);
  const kids = isExpanded ? sortedChildren(childrenByParent, p.id).filter((c) => !seen.has(c.id)) : null;
  const childCount = isExpanded ? kids.length : countUnseenChildren(childrenByParent, p.id, seen);
  const count = p.blocks?.length ?? 0;
  const when = new Date(p.updatedAt);
  const id = esc(p.id);
  const open = isExpanded && childCount > 0;
  const toggle = childCount
    ? `<button type="button" class="pg-toggle" data-action="pg-toggle" data-page="${id}" aria-expanded="${open}"
        aria-controls="pg-sub-${id}" aria-label="${open ? 'Hide' : 'Show'} ${plural(childCount, 'sub-page', 'sub-pages')} of ${esc(p.title)}"><span aria-hidden="true">▸</span></button>`
    : '<span class="pg-toggle-space" aria-hidden="true"></span>';
  const sub = open
    ? `<ul class="pg-list pg-sublist" id="pg-sub-${id}">${kids.map((c) => treeItem(childrenByParent, c, expanded, seen)).join('')}</ul>`
    : '';
  return `<li><div class="pg-row">${toggle}<button type="button" class="pg-item" data-action="pg-open" data-page="${id}">
      <span class="pg-item-icon" aria-hidden="true">${esc(p.icon)}</span>
      <span class="pg-item-copy"><strong>${esc(p.title)}</strong>
        <span class="meta">${Number.isFinite(when.getTime()) ? `Edited ${esc(edited.format(when))} · ` : ''}${plural(count, 'block', 'blocks')}${childCount ? ` · ${plural(childCount, 'sub-page', 'sub-pages')}` : ''}</span></span>
      <span class="gallery-arrow" aria-hidden="true">→</span></button></div>${sub}</li>`;
}

/**
 * Render the `#pg-sub-<id>` sublist HTML and toggle button accessible label for one Page_Tree row,
 * allowing in-place expand/collapse without rebuilding the full Grimoire view.
 */
export function pageTreeSublist(pages, id, expanded = new Set()) {
  const { byId, childrenByParent } = indexPages(pages);
  const page = byId.get(id);
  if (!page) return null;
  const seen = new Set();
  let cur = page;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
  }
  const isExpanded = expanded.has(page.id);
  const kids = isExpanded ? sortedChildren(childrenByParent, page.id).filter((c) => !seen.has(c.id)) : null;
  const childCount = isExpanded ? kids.length : countUnseenChildren(childrenByParent, page.id, seen);
  const open = isExpanded && childCount > 0;
  const escapedId = esc(page.id);
  return {
    count: childCount,
    open,
    ariaLabel: `${open ? 'Hide' : 'Show'} ${plural(childCount, 'sub-page', 'sub-pages')} of ${page.title}`,
    html: open
      ? `<ul class="pg-list pg-sublist" id="pg-sub-${escapedId}">${kids.map((c) => treeItem(childrenByParent, c, expanded, seen)).join('')}</ul>`
      : '',
  };
}

function pagesList(pages, expanded) {
  const { byId, childrenByParent } = indexPages(pages);
  const list = rootPages(pages, byId);
  const seen = new Set();
  const items = list.map((p) => treeItem(childrenByParent, p, expanded, seen)).join('');
  return `<div class="pages">
    <div class="pg-header">
      <div><h1 id="view-title" tabindex="-1">Grimoire</h1>
        <p class="dim">Notes and checklists that live beside your ghosts.</p></div>
      <button type="button" class="btn primary" data-action="pg-new"><span class="plus" aria-hidden="true">+</span> New page</button>
    </div>
    ${list.length
      ? `<ul class="pg-list pg-tree" aria-label="Pages, most recently edited first">${items}</ul>`
      : '<p class="empty">The grimoire is blank. Start a page and the ghosts will keep it.</p>'}
  </div>`;
}

/** Breadcrumb from the top-level page down to the open page (14.3). */
function crumbs(byId, page) {
  const trail = breadcrumbFromMap(byId, page.id);
  const items = trail.map((p, i) => (i === trail.length - 1
    ? `<li><span aria-current="page">${esc(p.icon)} ${esc(p.title)}</span></li>`
    : `<li><button type="button" class="pg-crumb" data-action="pg-open" data-page="${esc(p.id)}">${esc(p.icon)} ${esc(p.title)}</button></li>`)).join('');
  return `<nav class="pg-crumbs" aria-label="Breadcrumb"><ol>
    <li><button type="button" class="pg-crumb" data-action="pg-back">Grimoire</button></li>${items}</ol></nav>`;
}

/** Move under select (14.4): only parents accepted by canMovePage, plus Top level. */
function moveControl(pages, page, byId, childrenByParent) {
  const blocked = new Set([page.id, ...descendantsFromIndex(childrenByParent, page.id)]);
  const pathCache = new Map();
  const pathOf = (id) => {
    const cached = pathCache.get(id);
    if (cached !== undefined) return cached;
    const chain = [];
    const seen = new Set();
    let cur = byId.get(id);
    let label;
    let cyclic = false;
    while (cur) {
      const hit = pathCache.get(cur.id);
      if (hit !== undefined) {
        label = hit;
        break;
      }
      if (seen.has(cur.id)) {
        cyclic = true;
        break;
      }
      seen.add(cur.id);
      chain.push(cur);
      cur = cur.parentId == null ? undefined : byId.get(cur.parentId);
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      const node = chain[i];
      const title = node.title ?? '';
      label = label === undefined ? `${title}` : `${label} / ${title}`;
      if (!cyclic) pathCache.set(node.id, label);
    }
    return label ?? '';
  };
  const options = pages
    .filter((p) => !blocked.has(p.id))
    .map((p) => ({ id: p.id, label: pathOf(p.id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const current = page.parentId ?? '';
  return `<label class="pg-parent-label"><span class="meta">Move under</span>
    <select id="pg-parent" class="pg-parent" data-page="${esc(page.id)}">
      <option value="" ${current === '' ? 'selected' : ''}>Top level</option>
      ${options.map((o) => `<option value="${esc(o.id)}" ${o.id === current ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
    </select></label>`;
}

/** Links to child pages and the Add sub-page button (14.1). */
function subPages(childrenByParent, page) {
  const kids = sortedChildren(childrenByParent, page.id);
  return `<section class="pg-subpages" aria-labelledby="pg-sub-title">
    <h2 id="pg-sub-title" class="pg-sub-title">Sub-pages</h2>
    ${kids.length
      ? `<ul class="pg-sub-links">${kids.map((c) => `<li><button type="button" class="pg-sub-link" data-action="pg-open" data-page="${esc(c.id)}">
          <span aria-hidden="true">${esc(c.icon)}</span> ${esc(c.title)}</button></li>`).join('')}</ul>`
      : '<p class="meta">No pages hide in here yet.</p>'}
    <button type="button" class="btn small ghosty" data-action="pg-new-sub"><span class="plus" aria-hidden="true">+</span> Add sub-page</button>
  </section>`;
}

function blockControls(b) {
  const label = KIND_LABELS[b.kind] ?? 'Block';
  const id = esc(b.id);
  // Summon as ghost (23.2) is offered on to-do blocks only.
  const summon = b.kind === 'todo'
    ? `<button type="button" class="pg-tool pg-summon" data-action="pg-summon" data-block="${id}" aria-label="Summon as ghost${b.text ? `: ${esc(b.text)}` : ''}" title="Summon as ghost"><span aria-hidden="true">👻</span></button>`
    : '';
  return `<div class="pg-tools">${summon}
    <button type="button" class="pg-tool" data-action="pg-move" data-dir="up" data-block="${id}" aria-label="Move ${label} block up" title="Move up (Alt+↑)">↑</button>
    <button type="button" class="pg-tool" data-action="pg-move" data-dir="down" data-block="${id}" aria-label="Move ${label} block down" title="Move down (Alt+↓)">↓</button>
    <button type="button" class="pg-tool" data-action="pg-del-block" data-block="${id}" aria-label="Delete ${label} block" title="Delete block">×</button>
  </div>`;
}

/**
 * A Ghost_Block (23.3–23.5): the linked reminder's ghost, countdown and Haunt_Level; a checked
 * "Banished" row once it is Exorcised; plain text when the reminder no longer exists.
 * The countdown carries data-due so the app tick keeps it current without a re-render.
 */
function ghostBlock(b, remindersById, now) {
  const id = esc(b.id);
  const s = ghostBlockState(b, remindersById, now);
  if (s.kind === 'gone') {
    return `<div class="pg-solid pg-ghost is-gone" tabindex="0" data-block="${id}" role="group" aria-label="Ghost block">
      ${b.text ? `<span class="pg-ghost-old">${esc(b.text)}</span> ` : ''}<span class="pg-ghost-gone">${esc(s.text)}</span></div>`;
  }
  const r = s.reminder;
  const title = esc(r.title);
  if (s.kind === 'banished') {
    return `<div class="pg-solid pg-ghost is-banished" tabindex="0" data-block="${id}" role="group" aria-label="Ghost block: ${title}, Banished">
      <span class="pg-ghost-tick" aria-hidden="true">✓</span>
      <span class="pg-ghost-copy"><strong class="pg-ghost-title">${title}</strong>
        <span class="pg-ghost-status">Banished</span></span></div>`;
  }
  const ghost = TYPES[r.type]?.ghost ?? 'Ghost';
  const art = Object.hasOwn(TYPES, r.type) ? ghostPortrait(r.type) : '';
  return `<div class="pg-solid pg-ghost level-${s.level}" tabindex="0" data-block="${id}" role="group"
      aria-label="Ghost block: ${title}, ${esc(s.label)}">
    <span class="portrait-frame pg-ghost-art">${art}</span>
    <span class="pg-ghost-copy"><strong class="pg-ghost-title">${title}</strong>
      <span class="meta">${esc(ghost)}</span>
      <span class="pg-ghost-due"><span class="countdown" data-due="${esc(r.dueAt)}">${esc(s.countdown)}</span>
        <span class="stage stage-${s.level}">${esc(s.label)}</span></span></span></div>`;
}

export function renderEditableBlock(b, kind, only) {
  const id = esc(b.id);
  const placeholder = kind === 'text' ? 'Write, or start with # ## [] ---' : KIND_LABELS[kind];
  const editable = `<span class="pg-text" id="pg-text-${id}" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="false"
    aria-label="${KIND_LABELS[kind]} block" data-block="${id}" data-placeholder="${esc(placeholder)}"
    ${only ? 'data-only="1"' : ''}>${esc(b.text ?? '')}</span>`;
  if (kind === 'heading1') return `<h2 class="pg-heading">${editable}</h2>`;
  if (kind === 'heading2') return `<h3 class="pg-heading">${editable}</h3>`;
  return editable;
}

function blockBody(b, only, remindersById, now) {
  const id = esc(b.id);
  if (b.kind === 'divider') {
    return `<div class="pg-solid pg-divider" tabindex="0" data-block="${id}" role="group" aria-label="Divider block"><hr></div>`;
  }
  if (b.kind === 'ghost') return ghostBlock(b, remindersById, now);
  const kind = KIND_LABELS[b.kind] ? b.kind : 'text';
  const check = kind === 'todo'
    ? `<label class="pg-check-target"><span id="pg-check-label-${id}" class="sr-only">Mark task done:</span><input type="checkbox" class="pg-check" data-block="${id}" ${b.checked ? 'checked' : ''} aria-labelledby="pg-check-label-${id} pg-text-${id}"></label>`
    : '';
  return `${check}${renderEditableBlock(b, kind, only)}`;
}

export function blockRow(block, { only = false, remindersById = null, now = 0 } = {}) {
  return `<div class="pg-block kind-${esc(block.kind)}${block.checked ? ' is-checked' : ''}" data-block-id="${esc(block.id)}">
        <div class="pg-body">${blockBody(block, only, remindersById ?? [], now)}</div>${blockControls(block)}</div>`;
}

function pageEditor(pages, page, reminders, now) {
  const { byId, childrenByParent } = indexPages(pages);
  const blocks = page.blocks ?? [];
  const only = blocks.length === 1;
  let remindersById = null;
  if (blocks.some((b) => b.kind === 'ghost')) {
    if (reminders instanceof Map) {
      remindersById = reminders;
    } else {
      remindersById = new Map();
      for (const r of reminders) {
        if (!remindersById.has(r.id)) remindersById.set(r.id, r);
      }
    }
  }
  return `<div class="pages pg-editor" data-page="${esc(page.id)}">
    <div class="pg-bar">
      <button type="button" class="btn small ghosty" data-action="pg-back"><span aria-hidden="true">←</span> All pages</button>
      <span class="pg-status meta" id="pg-status"></span>
      <button type="button" class="btn small danger" data-action="pg-delete">Delete page</button>
    </div>
    ${crumbs(byId, page)}
    <div class="pg-move">${moveControl(pages, page, byId, childrenByParent)}<span class="err" id="pg-move-error" hidden></span></div>
    <h1 id="view-title" tabindex="-1" class="sr-only">${esc(page.title?.trim() || 'Grimoire page')}</h1>
    <div class="pg-head">
      <span class="pg-icon-current" aria-hidden="true">${esc(page.icon)}</span>
      <label class="pg-title-label"><span class="sr-only">Page title</span>
        <input class="pg-title" id="pg-title" maxlength="${TITLE_MAX}" required autocomplete="off"
          value="${esc(page.title)}" aria-describedby="pg-title-error">
      </label>
    </div>
    <p class="err" id="pg-title-error" hidden>Give this page a name (1–${TITLE_MAX} characters).</p>
    <fieldset class="pg-icons"><legend class="sr-only">Page icon</legend>
      ${PAGE_ICONS.map((icon) => `<label class="pg-icon"><input type="radio" name="pg-icon" value="${esc(icon)}"
        ${page.icon === icon ? 'checked' : ''}><span aria-hidden="true">${esc(icon)}</span><span class="sr-only">${iconName(icon)}</span></label>`).join('')}
    </fieldset>
    <div class="pg-blocks" aria-label="Page blocks" role="group">
      ${blocks.map((b) => blockRow(b, { only, remindersById, now })).join('')}
    </div>
    <button type="button" class="btn small ghosty pg-add" data-action="pg-add-block"><span class="plus" aria-hidden="true">+</span> Add block</button>
    <p class="pg-hint meta">Enter adds a block, Backspace on an empty block removes it, Alt+↑/↓ moves it.</p>
    ${subPages(childrenByParent, page)}
  </div>`;
}

/**
 * @param {object} o
 * @param {object[]} o.pages all pages
 * @param {string|null} o.openPageId page being edited, or null for the page tree
 * @param {Set<string>} [o.expanded] ids of tree pages whose sub-pages are shown
 * @param {object[]} [o.reminders] all reminders, for Ghost_Blocks (23.3)
 * @param {number} [o.now] current app time in ms, for Ghost_Block countdowns
 */
export function pagesView({ pages, openPageId, expanded = new Set(), reminders = [], now = 0 }) {
  const page = openPageId ? pages.find((p) => p.id === openPageId) : null;
  return page ? pageEditor(pages, page, reminders, now) : pagesList(pages, expanded);
}
