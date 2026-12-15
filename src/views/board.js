// Haunted kanban Board (Requirement 15). Returns an HTML string; main.js owns state, drag and drop
// and the Move to menu. Column membership and sort order come from the pure module src/board.js.

import '../styles/board.css';
import { COLUMNS, boardModel, columnOf, setProgress } from '../board.js';
export { COLUMNS, columnOf, setProgress };
import { TYPES, STAGE_NAMES, hauntLevel, timeStage, formatCountdown } from '../logic.js';
import { ghostPortrait } from '../ghosts.js';
import { RECURRENCE_LABELS, isRecurring } from '../recurrence.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

const EMPTY = {
  Summoned: 'No ghosts waiting.',
  Haunting: 'Nothing in progress.',
  Banished: 'No ghosts banished this week.',
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const colId = (col) => `board-col-${col.toLowerCase()}`;

/** The Move to menu: every column except the card's own (15.5). Banished runs the Exorcise flow (15.4). */
function moveMenu(r, col, open) {
  const id = esc(r.id);
  const menuId = `bm-${id}`;
  const targets = COLUMNS.filter((c) => c !== col);
  return `<button type="button" class="btn small board-move-btn" data-action="board-menu" data-id="${id}"
      aria-expanded="${open}" aria-controls="${menuId}">Move to<span class="sr-only">, ${esc(r.title)}</span></button>
    <div class="board-menu" id="${menuId}" role="group" aria-label="Move ${esc(r.title)} to" ${open ? '' : 'hidden'}>
      ${targets.map((to) => `<button type="button" class="btn small${to === 'Banished' ? ' complete' : ''}"
        data-action="board-move" data-id="${id}" data-to="${to}">${to === 'Banished' ? 'Banished (Exorcise)' : to}</button>`).join('')}
    </div>`;
}

function activeCard(r, col, currentTime, openMenu) {
  const level = hauntLevel(r, currentTime);
  const stageLabel = level === 3 && timeStage(r.dueAt, currentTime) < 3 ? 'Max haunt' : STAGE_NAMES[level];
  const ghost = TYPES[r.type]?.ghost ?? 'Ghost';
  // The card itself is the drag handle; the artwork must not start its own image drag.
  const art = ghostPortrait(r.type).replace('<img ', '<img draggable="false" ');
  return `<li class="board-card level-${level}" draggable="true" data-id="${esc(r.id)}" data-col="${col}">
    <div class="portrait-frame">${art}</div>
    <div class="board-card-body">
      <h3>${esc(r.title)}</h3>
      <p class="meta">${esc(ghost)}${isRecurring(r) ? ` <span class="repeats">· <span aria-hidden="true">↻</span><span class="sr-only">Repeats</span> ${RECURRENCE_LABELS[r.recurrence]}</span>` : ''}${r.snoozeCount ? ` <span class="snoozed">· Snoozed ${r.snoozeCount}×</span>` : ''}</p>
      <p class="board-due"><span class="countdown" data-due="${esc(r.dueAt)}">${formatCountdown(r.dueAt, currentTime)}</span>
        <span class="stage stage-${level}">${stageLabel}</span></p>
    </div>
    <div class="board-card-actions">${moveMenu(r, col, openMenu === r.id)}
      <button type="button" class="btn small ghosty board-cal-btn" data-action="add-calendar" data-id="${esc(r.id)}">Add to calendar<span class="sr-only">: ${esc(r.title)}</span></button></div>
  </li>`;
}

/** Banished cards are display-only: no drag, no Move to (Resurrect lives in the Graveyard). */
function banishedCard(r) {
  return `<li class="board-card is-banished" data-id="${esc(r.id)}" data-col="Banished">
    <span class="board-tomb" aria-hidden="true">†</span>
    <div class="board-card-body">
      <h3>${esc(r.title)}</h3>
      <p class="meta">Banished ${esc(dayShort.format(new Date(r.completedAt)))}</p>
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
  const model = boardModel(reminders, now);
  const columns = COLUMNS.map((col) => {
    const cards = model[col];
    const body = cards.length
      ? `<ul class="board-list">${cards.map((r) =>
        col === 'Banished' ? banishedCard(r) : activeCard(r, col, now, openMenu)).join('')}</ul>`
      : `<p class="board-empty">${EMPTY[col]}</p>`;
    return `<section class="board-col board-col-${col.toLowerCase()}" data-drop="${col}" aria-labelledby="${colId(col)}">
      <h2 id="${colId(col)}">${col} <span class="board-count" aria-hidden="true">${cards.length}</span>
        <span class="sr-only">, ${plural(cards.length, 'card', 'cards')}</span></h2>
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
