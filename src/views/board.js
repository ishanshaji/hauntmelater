// Haunted kanban Board (Requirement 15). Returns an HTML string; main.js owns state, drag and drop
// and the Move to menu. Column membership and sort order come from the pure module src/board.js.

import '../styles/board.css';
import { COLUMNS, boardModelEntries, columnOf, setProgress } from '../board.js';
export { COLUMNS, columnOf, setProgress };
import { TYPES, STAGE_NAMES, timeStage, formatCountdown } from '../logic.js';
import { ghostPortrait } from '../ghosts.js';
import { RECURRENCE_LABELS, isRecurring } from '../recurrence.js';
import { toggleDisclosure } from '../a11y-dialog.js';

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escChar = (c) => ESC_MAP[c];
const esc = (s) => String(s).replace(/[&<>"']/g, escChar);

const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

const EMPTY = {
  Summoned: 'No ghosts waiting.',
  Haunting: 'Nothing in progress.',
  Banished: 'No ghosts banished this week.',
};

const TARGET_COLUMNS = Object.fromEntries(
  COLUMNS.map((col) => [
    col,
    COLUMNS.filter((c) => c !== col).map((to) => ({
      to,
      cls: to === 'Banished' ? ' complete' : '',
      label: to === 'Banished' ? 'Banished (Exorcise)' : to,
    })),
  ]),
);

const PORTRAITS = Object.assign(
  Object.create(null),
  Object.fromEntries(
    Object.keys(TYPES).map((type) => [
      type,
      ghostPortrait(type).replace('<img ', '<img draggable="false" '),
    ]),
  ),
);

const GHOST_NAMES = Object.assign(
  Object.create(null),
  Object.fromEntries(Object.entries(TYPES).map(([type, info]) => [type, esc(info.ghost)])),
);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const colId = (col) => `board-col-${col.toLowerCase()}`;

/** Renders the `.board-menu` panel markup for a single active card (15.5). */
function moveMenuPanelHtml(id, title, col, open) {
  const targets = TARGET_COLUMNS[col];
  if (!targets || col === 'Banished') return '';
  const menuId = `bm-${id}`;
  let buttons = '';
  for (let i = 0; i < targets.length; i++) {
    const { to, cls, label } = targets[i];
    buttons += `<button type="button" class="btn small${cls}"
        data-action="board-move" data-id="${id}" data-to="${to}">${label}</button>`;
  }
  return `<div class="board-menu" id="${menuId}" role="group" aria-label="Move ${title} to" ${open ? '' : 'hidden'}>
      ${buttons}
    </div>`;
}

/** Exported helper for lazily mounting a card's `.board-menu` panel on demand. */
export function moveMenuPanel(reminder, col, open = false) {
  if (!reminder) return '';
  return moveMenuPanelHtml(esc(reminder.id), esc(reminder.title), col, open);
}

/** The Move to menu: every column except the card's own (15.5). Banished runs the Exorcise flow (15.4). */
function moveMenu(id, title, col, open) {
  if (!open) {
    return `<button type="button" class="btn small board-move-btn" data-action="board-menu" data-id="${id}"
      aria-expanded="false">Move to<span class="sr-only">, ${title}</span></button>`;
  }
  const menuId = `bm-${id}`;
  return `<button type="button" class="btn small board-move-btn" data-action="board-menu" data-id="${id}"
      aria-expanded="true" aria-controls="${menuId}">Move to<span class="sr-only">, ${title}</span></button>
    ${moveMenuPanelHtml(id, title, col, true)}`;
}

function activeCard(r, dueMs, col, currentTime, openMenu) {
  const stage = timeStage(dueMs, currentTime);
  const level = Math.min(3, stage + r.snoozeCount);
  const stageLabel = level === 3 && stage < 3 ? 'Max haunt' : STAGE_NAMES[level];
  const ghost = GHOST_NAMES[r.type] ?? 'Ghost';
  // The card itself is the drag handle; the artwork must not start its own image drag.
  const art = PORTRAITS[r.type] ?? ghostPortrait(r.type).replace('<img ', '<img draggable="false" ');
  const id = esc(r.id);
  const title = esc(r.title);
  return `<li class="board-card level-${level}" draggable="true" data-id="${id}" data-col="${col}">
    <div class="portrait-frame">${art}</div>
    <div class="board-card-body">
      <h3>${title}</h3>
      <p class="meta">${ghost}${isRecurring(r) ? ` <span class="repeats">· <span aria-hidden="true">↻</span><span class="sr-only">Repeats</span> ${RECURRENCE_LABELS[r.recurrence]}</span>` : ''}${r.snoozeCount ? ` <span class="snoozed">· Snoozed ${r.snoozeCount}×</span>` : ''}</p>
      <p class="board-due"><span class="countdown" data-due="${esc(r.dueAt)}">${formatCountdown(dueMs, currentTime)}</span>
        <span class="stage stage-${level}">${stageLabel}</span></p>
    </div>
    <div class="board-card-actions">${moveMenu(id, title, col, openMenu === r.id)}
      <button type="button" class="btn small ghosty board-cal-btn" data-action="add-calendar" data-id="${id}">Add to calendar<span class="sr-only">: ${title}</span></button></div>
  </li>`;
}

/** Banished cards are display-only: no drag, no Move to (Resurrect lives in the Graveyard). */
function banishedCard(r, completedMs) {
  return `<li class="board-card is-banished" data-id="${esc(r.id)}" data-col="Banished">
    <span class="board-tomb" aria-hidden="true">†</span>
    <div class="board-card-body">
      <h3>${esc(r.title)}</h3>
      <p class="meta">Banished ${esc(dayShort.format(completedMs))}</p>
    </div>
  </li>`;
}

/**
 * @param {object} o
 * @param {object[]} o.reminders all reminders
 * @param {number} o.now current time in ms (respects demo time travel)
 * @param {string|null} o.openMenu id of the card whose Move to menu is open
 */
export function boardView({ reminders, now, openMenu = null }) {
  const model = boardModelEntries(reminders, now);
  const columns = COLUMNS.map((col) => {
    const entries = model[col];
    const body = entries.length
      ? `<ul class="board-list">${entries.map(({ reminder, dueMs, completedMs }) =>
        col === 'Banished' ? banishedCard(reminder, completedMs) : activeCard(reminder, dueMs, col, now, openMenu)).join('')}</ul>`
      : `<p class="board-empty">${EMPTY[col]}</p>`;
    return `<section class="board-col board-col-${col.toLowerCase()}" data-drop="${col}" aria-labelledby="${colId(col)}">
      <h2 id="${colId(col)}">${col} <span class="board-count" aria-hidden="true">${entries.length}</span>
        <span class="sr-only">, ${plural(entries.length, 'card', 'cards')}</span></h2>
      ${body}
    </section>`;
  }).join('');

  return `<section class="board" aria-labelledby="view-title">
    <div class="board-header">
      <h1 id="view-title" tabindex="-1">Board</h1>
      <p class="dim board-hint">Drag a ghost to another column, or use Move to. Dropping on Banished exorcises it.</p>
    </div>
    <div class="board-cols">${columns}</div>
  </section>`;
}

export function createBoardController(ctx) {
  const { app } = ctx;
  let boardMenuId = null; // Board card whose Move to menu is open, kept across re-renders (15.5)
  let boardDragging = null; // id of the Board card being dragged; the tick does not re-render meanwhile

  /**
   * One Board move, shared by drag and drop and the Move to menu (15.3–15.5).
   * Banished runs the Exorcise flow, so Ritual_Mode and the Undo_Toast apply (15.4).
   * Summoned <-> Haunting only changes progress through setProgress (15.3, 15.7). It shows no
   * Undo_Toast: the move is not destructive, moving back undoes it, and a toast here would replace
   * a pending Exorcise Undo. Snooze state is untouched, so a move never adds anger.
   */
  function moveBoardCard(id, to) {
    const reminders = ctx.getReminders();
    const r = reminders.find((x) => x.id === id && x.status === 'active');
    if (!r || !COLUMNS.includes(to)) return;
    const from = columnOf(r, ctx.now());
    boardMenuId = null;
    if (to === from) return;
    if (to === 'Banished') {
      app.querySelectorAll('[data-action="board-menu"][aria-expanded="true"]').forEach((button) => {
        toggleDisclosure(button, { open: false, root: app });
      });
      ctx.doExorcise(id);
      return;
    }
    ctx.setReminders(setProgress(reminders, id, to === 'Haunting' ? 'doing' : 'todo'));
    ctx.persist();
    ctx.render();
    if (!ctx.getEditingId() && !app.querySelector('.overlay')) {
      app.querySelector(`.board-card[data-id="${CSS.escape(id)}"] [data-action=board-menu]`)?.focus({ preventScroll: true });
    }
    ctx.announce(`Moved “${r.title}” to ${to}.`);
  }

  /** Which Board control has focus, so a timed re-render can put it back. */
  function boardFocus() {
    const el = document.activeElement;
    if (ctx.getView() !== 'board' || !el || !app.contains(el) || !el.dataset?.action) return null;
    return { action: el.dataset.action, id: el.dataset.id ?? '', to: el.dataset.to ?? '' };
  }

  function restoreBoardFocus(f) {
    let sel = `[data-action="${CSS.escape(f.action)}"]`;
    if (f.id) sel += `[data-id="${CSS.escape(f.id)}"]`;
    if (f.to) sel += `[data-to="${CSS.escape(f.to)}"]`;
    app.querySelector(sel)?.focus({ preventScroll: true });
  }

  function clearDropTargets() {
    app.querySelectorAll('.board-col.is-over').forEach((col) => col.classList.remove('is-over'));
  }

  // HTML5 drag and drop. Columns are drop zones; dropping on the card's own column does nothing.
  app.addEventListener('dragstart', (e) => {
    const cardEl = e.target.closest?.('.board-card[draggable="true"]');
    if (!cardEl) return;
    boardDragging = cardEl.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', boardDragging);
    cardEl.classList.add('is-dragging');
  });

  app.addEventListener('dragover', (e) => {
    const col = e.target.closest?.('.board-col[data-drop]');
    if (!col || !boardDragging) return;
    const from = app.querySelector(`.board-card[data-id="${CSS.escape(boardDragging)}"]`)?.dataset.col;
    if (col.dataset.drop === from) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!col.classList.contains('is-over')) {
      clearDropTargets();
      col.classList.add('is-over');
    }
  });

  app.addEventListener('dragleave', (e) => {
    const col = e.target.closest?.('.board-col[data-drop]');
    if (col && !col.contains(e.relatedTarget)) col.classList.remove('is-over');
  });

  app.addEventListener('drop', (e) => {
    const col = e.target.closest?.('.board-col[data-drop]');
    if (!col || !boardDragging) return;
    e.preventDefault();
    const id = boardDragging;
    boardDragging = null;
    clearDropTargets();
    moveBoardCard(id, col.dataset.drop);
  });

  app.addEventListener('dragend', () => {
    if (!boardDragging) return;
    const id = boardDragging;
    boardDragging = null;
    clearDropTargets();
    app.querySelector(`.board-card[data-id="${CSS.escape(id)}"]`)?.classList.remove('is-dragging');
  });

  function handleAction(action, el, id) {
    switch (action) {
      case 'board-menu': {
        // Toggle in place (no render) so focus stays on the button; one menu open at a time.
        const opening = boardMenuId !== id;
        app.querySelectorAll('[data-action="board-menu"][aria-expanded="true"]').forEach((button) => {
          toggleDisclosure(button, { open: false, root: app });
        });
        if (!opening) {
          boardMenuId = null;
          return true;
        }
        const menuId = `bm-${id}`;
        let panel = document.getElementById(menuId);
        if (!panel) {
          const r = ctx.getReminders().find((x) => x.id === id && x.status === 'active');
          const col = r ? columnOf(r, ctx.now()) : null;
          if (!r || !col || col === 'Banished') {
            boardMenuId = null;
            return true;
          }
          el.insertAdjacentHTML('afterend', moveMenuPanel(r, col, false));
          panel = document.getElementById(menuId);
        }
        if (!panel) {
          boardMenuId = null;
          return true;
        }
        el.setAttribute('aria-controls', menuId);
        boardMenuId = id;
        toggleDisclosure(el, { open: true, root: app });
        return true;
      }
      case 'board-move':
        moveBoardCard(id, el.dataset.to);
        return true;
      default:
        return false;
    }
  }

  function reset() {
    boardMenuId = null;
    boardDragging = null;
  }

  return {
    render: (currentTime) => boardView({ reminders: ctx.getReminders(), now: currentTime, openMenu: boardMenuId }),
    handleAction,
    isDragging: () => Boolean(boardDragging),
    captureFocus: boardFocus,
    restoreFocus: restoreBoardFocus,
    closeMenu: () => { boardMenuId = null; },
    reset,
  };
}
