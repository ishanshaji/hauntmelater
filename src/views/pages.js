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
      ${blocks.map((b) => `<div class="pg-block kind-${esc(b.kind)}${b.checked ? ' is-checked' : ''}" data-block-id="${esc(b.id)}">
        <div class="pg-body">${blockBody(b, only, remindersById, now)}</div>${blockControls(b)}</div>`).join('')}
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

// Typing never re-renders the editor: input events write straight into `pages` and a debounced
// save follows. Only structural edits (insert, delete, move, prefix conversion) re-render, and they
// put the caret back explicitly. 13.8 asks for a save within 1 s of the last keystroke.
const PAGE_SAVE_MS = 500;

export function createPagesController(ctx) {
  const { app } = ctx;
  let openPageId = null; // Grimoire page open in the editor; null shows the page list (13.1)
  const pageTreeOpen = new Set(); // Page_Tree rows whose sub-pages are shown (14.2), kept across re-renders
  let pageSaveTimer = 0;
  let composing = false; // an IME composition is in progress; no re-render or conversion until it ends

  function setPageStatus(text) {
    const status = app.querySelector('#pg-status');
    if (status) status.textContent = text;
  }

  function flushPageSave() {
    if (!pageSaveTimer) return;
    clearTimeout(pageSaveTimer);
    pageSaveTimer = 0;
    setPageStatus(ctx.persistPages() ? 'Saved' : 'Not saved');
  }

  function schedulePageSave() {
    clearTimeout(pageSaveTimer);
    pageSaveTimer = setTimeout(flushPageSave, PAGE_SAVE_MS);
    setPageStatus('Saving…');
  }

  function cancelPageSave() {
    clearTimeout(pageSaveTimer);
    pageSaveTimer = 0;
  }

  const openPage = () => ctx.getPages().find((p) => p.id === openPageId) ?? null;

  /**
   * Replaces the open page with `change(page)` and schedules a save. updatedAt uses the app clock
   * now(), which follows demo time travel, so it stays consistent with createdAt from newPage(now()).
   */
  function updateOpenPage(change) {
    const page = openPage();
    if (!page) return null;
    const next = { ...change(page), updatedAt: new Date(ctx.now()).toISOString() };
    ctx.setPages(ctx.getPages().map((p) => (p.id === page.id ? next : p)));
    schedulePageSave();
    return next;
  }

  const newTextBlock = (text = '') => ({ id: ctx.newId(), kind: 'text', text });
  const blockText = (el) => el.textContent.replace(/\u00a0/g, ' ').replace(/[\r\n]+/g, ' ');
  const blockEl = (id) => app.querySelector(`.pg-blocks [data-block="${CSS.escape(id)}"]:is(.pg-text, .pg-solid)`);

  /** Selection start/end as text offsets inside `el`, or null when the selection is elsewhere. */
  function caretRange(el) {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !el.contains(sel.anchorNode)) return null;
    const range = sel.getRangeAt(0);
    const measure = (node, offset) => {
      const pre = document.createRange();
      pre.selectNodeContents(el);
      pre.setEnd(node, offset);
      return pre.toString().length;
    };
    return { start: measure(range.startContainer, range.startOffset), end: measure(range.endContainer, range.endOffset) };
  }

  /** Focus `el` (a .pg-text) with a collapsed caret at text offset `offset` (Infinity = end). */
  function setCaret(el, offset) {
    el.focus({ preventScroll: true });
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    const text = el.firstChild; // views and normalizeBlock leave at most one text node
    if (text?.nodeType === Node.TEXT_NODE) range.setStart(text, Math.max(0, Math.min(text.length, offset)));
    else range.setStart(el, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    el.scrollIntoView({ block: 'nearest' });
  }

  function focusBlock(id, offset = Infinity) {
    const el = id && blockEl(id);
    if (!el) return;
    if (el.matches('.pg-text')) setCaret(el, offset);
    else el.focus();
  }

  /** Re-render after a structural edit, then run `focus` unless a dialog or the overlay took focus. */
  function renderPage(focus) {
    ctx.render();
    if (ctx.getEditingId() || app.querySelector('.overlay')) return;
    focus();
  }

  /** Keeps a contenteditable plain text: anything other than a text node is flattened (pasted or dropped HTML). */
  function normalizeBlock(el) {
    if (!el.children.length && el.childNodes.length <= 1) return;
    const caret = caretRange(el);
    el.textContent = blockText(el);
    if (caret) setCaret(el, caret.end);
  }

  /** Typing in a block: store the text, then apply a `# `, `## `, `[] ` or `---` prefix (13.6). */
  function onBlockInput(el) {
    normalizeBlock(el);
    const id = el.dataset.block;
    const text = blockText(el);
    let converted = null;
    const page = updateOpenPage((p) => ({
      ...p,
      blocks: p.blocks.map((b) => {
        if (b.id !== id) return b;
        const typed = { ...b, text };
        if (composing) return typed;
        const next = convertPrefix(typed);
        if (next.kind !== typed.kind) converted = next;
        return next;
      }),
    }));
    if (!page || !converted) return;
    const caret = caretRange(el);
    if (converted.kind !== 'divider') {
      const removed = text.length - converted.text.length;
      renderPage(() => focusBlock(id, Math.max(0, (caret?.end ?? removed) - removed)));
      return;
    }
    // A divider holds no text, so the caret moves on: to the next block, or a new one at the end.
    const index = page.blocks.findIndex((b) => b.id === id);
    let nextId = page.blocks[index + 1]?.id;
    if (!nextId) {
      const fresh = newTextBlock();
      nextId = fresh.id;
      updateOpenPage((p) => ({ ...p, blocks: insertBlockAfter(p.blocks, index, fresh) }));
    }
    renderPage(() => focusBlock(nextId, 0));
  }

  /** Removes a block (not the last one left) and focuses the end of the previous block (13.5). */
  function removeBlock(id) {
    const page = openPage();
    if (!page) return;
    const index = page.blocks.findIndex((b) => b.id === id);
    if (index === -1) return;
    if (page.blocks.length === 1) {
      // The page keeps one block: clearing it is the closest thing to deleting it.
      updateOpenPage((p) => ({ ...p, blocks: [{ id, kind: 'text', text: '' }] }));
      renderPage(() => focusBlock(id, 0));
      return;
    }
    const target = index > 0 ? page.blocks[index - 1].id : page.blocks[1].id;
    updateOpenPage((p) => ({ ...p, blocks: deleteBlock(p.blocks, id) }));
    renderPage(() => focusBlock(target, index > 0 ? Infinity : 0));
  }

  /** Move up/down (13.7). `refocus` puts focus back on the moved block or the pressed control. */
  function shiftBlock(id, dir, refocus) {
    if (dir !== 'up' && dir !== 'down') return;
    const page = openPage();
    if (!page) return;
    const before = page.blocks.map((b) => b.id).join();
    const blocks = moveBlock(page.blocks, id, dir);
    if (blocks.map((b) => b.id).join() === before) return; // already at the edge
    updateOpenPage((p) => ({ ...p, blocks }));
    renderPage(refocus);
    ctx.announce(`Block moved ${dir}.`);
  }

  /** Enter in a text block: split at the caret; at the end this inserts an empty text block (13.4). */
  function splitBlock(el) {
    const id = el.dataset.block;
    const text = blockText(el);
    const caret = caretRange(el) ?? { start: text.length, end: text.length };
    const fresh = newTextBlock(text.slice(caret.end));
    const page = updateOpenPage((p) => {
      const index = p.blocks.findIndex((b) => b.id === id);
      const blocks = p.blocks.map((b) => (b.id === id ? { ...b, text: text.slice(0, caret.start) } : b));
      return { ...p, blocks: insertBlockAfter(blocks, index, fresh) };
    });
    if (page) renderPage(() => focusBlock(fresh.id, 0));
  }

  function insertTextBlockAfter(id) {
    const fresh = newTextBlock();
    const page = updateOpenPage((p) => ({
      ...p, blocks: insertBlockAfter(p.blocks, p.blocks.findIndex((b) => b.id === id), fresh),
    }));
    if (page) renderPage(() => focusBlock(fresh.id, 0));
  }

  /** Title must be 1–120 characters (13.2). Returns the trimmed value, or null while invalid. */
  function checkTitle(input) {
    const value = input.value.trim();
    const ok = value.length >= 1 && value.length <= TITLE_MAX;
    if (ok) input.removeAttribute('aria-invalid');
    else input.setAttribute('aria-invalid', 'true');
    const error = app.querySelector('#pg-title-error');
    if (error) error.hidden = ok;
    return ok ? value : null;
  }

  /**
   * Summon as ghost saved (23.2): the to-do block becomes a Ghost_Block linked to the new reminder.
   * A block that was deleted or changed kind while the form was open is left alone.
   */
  function linkGhostBlock({ pageId, blockId }, reminderId) {
    const pages = ctx.getPages();
    const page = pages.find((p) => p.id === pageId);
    if (!page?.blocks.some((b) => b.id === blockId && b.kind === 'todo')) return;
    cancelPageSave(); // persistPages below writes every pending edit too
    const next = { ...page, blocks: toGhostBlock(page.blocks, blockId, reminderId), updatedAt: new Date(ctx.now()).toISOString() };
    ctx.setPages(pages.map((p) => (p.id === pageId ? next : p)));
    ctx.persistPages();
    ctx.announce('The to-do rose as a ghost.');
  }

  /** Summon as ghost (23.2): opens the Summon form titled with the to-do text. Cancel changes nothing. */
  function summonFromBlock(blockId) {
    const page = openPage();
    const block = page?.blocks.find((b) => b.id === blockId && b.kind === 'todo');
    if (!block) return;
    flushPageSave();
    ctx.openSummonSheet({
      summonBlock: { pageId: page.id, blockId, title: (block.text ?? '').trim().slice(0, 80) },
    });
  }

  /** Where the caret is in the editor, so a timed re-render can put it back. */
  function editorFocus() {
    const el = document.activeElement;
    if (ctx.getView() !== 'pages' || !el || !app.contains(el)) return null;
    if (el.id === 'pg-title') return { title: el.value, start: el.selectionStart, end: el.selectionEnd };
    if (el.matches('.pg-text')) return { block: el.dataset.block, offset: caretRange(el)?.end ?? Infinity };
    if (el.matches('.pg-solid')) return { block: el.dataset.block, offset: 0 };
    if (el.id === 'pg-parent') return { selector: '#pg-parent' };
    // Tree, breadcrumb and sub-page buttons (14.1–14.3) are found again by action and page id.
    if (el.matches('button[data-action^="pg-"]')) {
      // Block controls (move, delete, Summon as ghost) are found again by block id and direction.
      const attr = (name) => (el.dataset[name] ? `[data-${name}="${CSS.escape(el.dataset[name])}"]` : '');
      return { selector: `button[data-action="${CSS.escape(el.dataset.action)}"]${attr('page')}${attr('block')}${attr('dir')}` };
    }
    return null;
  }

  function restoreEditorFocus(f) {
    if (f.block) {
      focusBlock(f.block, f.offset);
      return;
    }
    if (f.selector) {
      app.querySelector(f.selector)?.focus({ preventScroll: true });
      return;
    }
    const input = app.querySelector('#pg-title');
    if (!input) return;
    input.value = f.title;
    checkTitle(input);
    input.focus({ preventScroll: true });
    input.setSelectionRange(f.start, f.end);
  }

  function newGrimoirePage() {
    const page = newPage(ctx.now(), ctx.newId());
    ctx.setPages([...ctx.getPages(), page]);
    ctx.persistPages();
    openPageId = page.id;
    ctx.render();
    if (ctx.getEditingId() || app.querySelector('.overlay')) return;
    const title = app.querySelector('#pg-title');
    title?.focus({ preventScroll: true });
    title?.select();
  }

  function openGrimoirePage(id) {
    if (!ctx.getPages().some((p) => p.id === id)) return;
    flushPageSave();
    openPageId = id;
    ctx.render();
    if (ctx.getEditingId() || app.querySelector('.overlay')) return;
    window.scrollTo(0, 0);
    app.querySelector('#view-title')?.focus({ preventScroll: true });
  }

  /** Add sub-page (14.1): a child of the open page, which then lists it under Sub-pages. */
  function newGrimoireSubPage() {
    const parent = openPage();
    if (!parent) return;
    flushPageSave();
    const page = newPage(ctx.now(), ctx.newId(), parent.id);
    ctx.setPages([...ctx.getPages(), page]);
    ctx.persistPages();
    pageTreeOpen.add(parent.id);
    openPageId = page.id;
    ctx.render();
    if (ctx.getEditingId() || app.querySelector('.overlay')) return;
    window.scrollTo(0, 0);
    const title = app.querySelector('#pg-title');
    title?.focus({ preventScroll: true });
    title?.select();
    ctx.announce(`Sub-page added under “${parent.title}”.`);
  }

  /** Shows or hides the sub-pages of one Page_Tree row (14.2) in place without rebuilding the tree. */
  function togglePageTree(id) {
    const pages = ctx.getPages();
    if (!pages.some((p) => p.id === id)) return;
    if (pageTreeOpen.has(id)) pageTreeOpen.delete(id);
    else pageTreeOpen.add(id);
    const btn = app.querySelector(`[data-action="pg-toggle"][data-page="${CSS.escape(id)}"]`);
    const sub = pageTreeSublist(pages, id, pageTreeOpen);
    if (!btn || !sub) {
      ctx.render();
      app.querySelector(`[data-action="pg-toggle"][data-page="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const li = btn.closest('li');
    const existingSub = li?.querySelector(`:scope > #pg-sub-${CSS.escape(id)}`) ?? app.querySelector(`#pg-sub-${CSS.escape(id)}`);
    btn.setAttribute('aria-expanded', String(sub.open));
    btn.setAttribute('aria-label', sub.ariaLabel);
    if (sub.open) {
      if (existingSub) existingSub.outerHTML = sub.html;
      else li?.insertAdjacentHTML('beforeend', sub.html);
    } else {
      existingSub?.remove();
    }
    btn.focus({ preventScroll: true });
  }

  /** Move under (14.4). A rejected move changes nothing and says why. */
  function moveGrimoirePage(select) {
    const page = openPage();
    if (!page) return;
    const target = select.value === '' ? null : select.value;
    if ((page.parentId ?? null) === target) return;
    const pages = ctx.getPages();
    const error = app.querySelector('#pg-move-error');
    if (!canMovePage(pages, page.id, target)) {
      select.value = page.parentId ?? '';
      const msg = 'A page cannot hide inside itself.';
      if (error) { error.textContent = msg; error.hidden = false; }
      ctx.announce(msg);
      return;
    }
    cancelPageSave(); // persistPages below writes every pending edit too
    const nextPages = movePage(pages, page.id, target, ctx.now());
    ctx.setPages(nextPages);
    ctx.persistPages();
    if (target) pageTreeOpen.add(target);
    ctx.render();
    if (ctx.getEditingId() || app.querySelector('.overlay')) return;
    app.querySelector('#pg-parent')?.focus({ preventScroll: true });
    const parent = target && nextPages.find((p) => p.id === target);
    ctx.announce(parent ? `Moved under “${parent.title}”.` : 'Moved to the top level.');
  }

  function closeGrimoirePage() {
    const id = openPageId;
    flushPageSave();
    // Expand the ancestors so focus can return to this page's row in the tree.
    if (id) breadcrumb(ctx.getPages(), id).slice(0, -1).forEach((p) => pageTreeOpen.add(p.id));
    openPageId = null;
    ctx.render();
    if (ctx.getEditingId() || app.querySelector('.overlay')) return;
    (app.querySelector(`.pg-item[data-page="${CSS.escape(id ?? '')}"]`) ?? app.querySelector('#view-title'))
      ?.focus({ preventScroll: true });
  }

  /** Delete page: the page and every descendant go, with an Undo_Toast (13.12, 4.1, 4.2). */
  function deleteGrimoirePage() {
    const page = openPage();
    if (!page) return;
    cancelPageSave(); // the save inside the action writes every pending edit too
    const pages = ctx.getPages();
    const doomed = new Set([page.id, ...descendants(pages, page.id)]);
    ctx.withUndo(`Deleted “${page.title}”.`, () => {
      ctx.setPages(ctx.getPages().filter((p) => !doomed.has(p.id)));
      ctx.persistPages();
    });
    openPageId = null;
    ctx.render();
    if (!ctx.getEditingId() && !app.querySelector('.overlay')) app.querySelector('#view-title')?.focus({ preventScroll: true });
  }

  app.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.closest?.('.pg-editor')) return;
    if (el.matches('.pg-text')) onBlockInput(el);
    else if (el.id === 'pg-title') {
      const title = checkTitle(el);
      if (title !== null) {
        updateOpenPage((p) => ({ ...p, title }));
        ctx.syncTitle();
        const heading = app.querySelector('#view-title');
        if (heading) heading.textContent = title;
      }
    }
  });

  app.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.closest?.('.pg-editor')) return;
    if (el.id === 'pg-parent') {
      moveGrimoirePage(el);
      return;
    }
    if (el.matches('.pg-check')) {
      const id = el.dataset.block;
      updateOpenPage((p) => ({ ...p, blocks: p.blocks.map((b) => (b.id === id ? { ...b, checked: el.checked } : b)) }));
      el.closest('.pg-block')?.classList.toggle('is-checked', el.checked);
    } else if (el.name === 'pg-icon' && PAGE_ICONS.includes(el.value)) {
      updateOpenPage((p) => ({ ...p, icon: el.value }));
      const current = app.querySelector('.pg-icon-current');
      if (current) current.textContent = el.value;
    }
  });

  app.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el.closest?.('.pg-editor') || e.isComposing || e.keyCode === 229) return;
    if (el.id === 'pg-title') {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = openPage()?.blocks[0];
        if (first) focusBlock(first.id, 0);
      }
      return;
    }
    const isText = el.matches('.pg-text');
    if (!isText && !el.matches('.pg-solid')) return;
    const id = el.dataset.block;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const offset = isText ? (caretRange(el)?.end ?? 0) : 0;
      shiftBlock(id, e.key === 'ArrowUp' ? 'up' : 'down', () => focusBlock(id, offset));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault(); // blocks are single paragraphs
      if (e.shiftKey) return;
      if (isText) splitBlock(el);
      else insertTextBlockAfter(id);
      return;
    }
    if (e.key === 'Backspace' || (!isText && e.key === 'Delete')) {
      if (isText && blockText(el) !== '') return;
      if ((openPage()?.blocks.length ?? 0) < 2 && isText) return;
      e.preventDefault();
      removeBlock(id);
    }
  });

  // Paste as plain text on one line; HTML never reaches the stored block.
  app.addEventListener('paste', (e) => {
    const el = e.target.closest?.('.pg-text');
    if (!el) return;
    e.preventDefault();
    const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/[\r\n]+/g, ' ');
    if (!text) return;
    if (!document.execCommand?.('insertText', false, text)) {
      const sel = window.getSelection();
      if (!sel?.rangeCount) return;
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      range.collapse(false);
      onBlockInput(el);
    }
  });
  app.addEventListener('drop', (e) => {
    if (e.target.closest?.('.pg-text')) e.preventDefault();
  });

  app.addEventListener('compositionstart', () => { composing = true; });
  app.addEventListener('compositionend', (e) => {
    composing = false;
    const el = e.target.closest?.('.pg-text');
    if (el) onBlockInput(el);
  });

  app.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!el.closest?.('.pg-editor')) return;
    if (el.id === 'pg-title' && checkTitle(el) === null) {
      const restored = openPage()?.title ?? DEFAULT_PAGE_TITLE ?? 'Untitled grimoire';
      el.value = restored; // an empty title reverts to the last valid one
      checkTitle(el);
      ctx.syncTitle();
      const heading = app.querySelector('#view-title');
      if (heading) heading.textContent = restored;
    }
    flushPageSave();
  });

  // Never lose the last keystrokes when the tab closes or goes to the background.
  window.addEventListener('pagehide', flushPageSave);
  window.addEventListener('beforeunload', flushPageSave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushPageSave(); });

  function handleAction(action, el) {
    switch (action) {
      case 'pg-new':
        newGrimoirePage();
        return true;
      case 'pg-open':
        openGrimoirePage(el.dataset.page);
        return true;
      case 'pg-back':
        closeGrimoirePage();
        return true;
      case 'pg-new-sub':
        newGrimoireSubPage();
        return true;
      case 'pg-toggle':
        togglePageTree(el.dataset.page);
        return true;
      case 'pg-delete':
        deleteGrimoirePage();
        return true;
      case 'pg-move': {
        const { block, dir } = el.dataset;
        shiftBlock(block, dir, () => app.querySelector(
          `[data-action="pg-move"][data-dir="${dir}"][data-block="${CSS.escape(block)}"]`)?.focus({ preventScroll: true }));
        return true;
      }
      case 'pg-del-block':
        removeBlock(el.dataset.block);
        return true;
      case 'pg-summon':
        summonFromBlock(el.dataset.block);
        return true;
      case 'pg-add-block':
        // An unknown id makes insertTextBlockAfter start the list, so an empty page still gets a block.
        insertTextBlockAfter(openPage()?.blocks.at(-1)?.id ?? null);
        return true;
      default:
        return false;
    }
  }

  function reset() {
    cancelPageSave();
    openPageId = null;
    pageTreeOpen.clear();
    composing = false;
  }

  return {
    render: (currentTime) => pagesView({
      pages: ctx.getPages(),
      openPageId,
      expanded: pageTreeOpen,
      reminders: ctx.getReminders(),
      now: currentTime,
    }),
    handleAction,
    flushSave: flushPageSave,
    cancelSave: cancelPageSave,
    isComposing: () => composing,
    getOpenPage: openPage,
    closeOpenPage: () => { openPageId = null; },
    syncOpenPage: () => {
      if (openPageId && !ctx.getPages().some((p) => p.id === openPageId)) openPageId = null;
    },
    linkGhostBlock,
    captureFocus: editorFocus,
    restoreFocus: restoreEditorFocus,
    reset,
  };
}
