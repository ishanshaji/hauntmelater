// Calendar_View (Requirement 16). Returns an HTML string; main.js owns state and events.
// Grid math and bucketing come from the pure module src/calendar.js.

import '../styles/calendar.css';
import {
  dayKey, monthGrid, bucketByDay, defaultActiveDay, newReminderTimeFor, stepCalendarDay, rowBoundaryDay, shiftMonthDay,
} from '../calendar.js';
export { dayKey, monthGrid, defaultActiveDay, newReminderTimeFor, stepCalendarDay, rowBoundaryDay, shiftMonthDay };
import { hauntLevel, STAGE_NAMES } from '../logic.js';
import { esc, srOnly } from './a11y.js';

export const VISIBLE_PER_DAY = 3;

const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const dayLong = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const timeShort = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function reminderItem(r, currentTime, tabIndex) {
  const level = hauntLevel(r, currentTime);
  const time = timeShort.format(new Date(r.dueAt));
  return `<li><button type="button" class="cal-item haunt-${level}" data-action="edit" data-id="${esc(r.id)}" tabindex="${tabIndex}"><span class="cal-time">${esc(time)}</span> <span class="cal-title">${esc(r.title)}</span>${srOnly(`, ${STAGE_NAMES[level]}, edit reminder`)}</button></li>`;
}

function tombItem(r) {
  const time = timeShort.format(new Date(r.completedAt));
  // data-action with no handler: selecting a Tombstone is not an empty-area selection.
  return `<li class="cal-item cal-tomb" data-action="cal-tomb"><span class="cal-time"><span aria-hidden="true">†</span> ${esc(time)}</span>
    <span class="cal-title"><span class="sr-only">Banished: </span>${esc(r.title)}</span></li>`;
}

function renderDayCell({ d, items, tombs, todayKey, month, expandedDay, resolvedActiveDay, now }) {
  const key = dayKey(d);
  const isToday = key === todayKey;
  const canSummon = key >= todayKey; // YYYY-MM-DD compares in date order
  const outside = d.getMonth() !== month;
  const expanded = expandedDay === key;
  const shown = expanded ? items : items.slice(0, VISIBLE_PER_DAY);
  const hidden = items.length - shown.length;
  const listId = `cal-list-${key}`;
  const isActive = key === resolvedActiveDay;
  const tabIndex = isActive ? '0' : '-1';
  const focusableCell = !canSummon && shown.length === 0;

  const dateDetails = [
    dayLong.format(d),
    isToday ? 'today' : '',
    plural(items.length, 'reminder', 'reminders'),
    tombs.length ? plural(tombs.length, 'banished ghost', 'banished ghosts') : '',
    canSummon ? 'summon ghost' : '',
  ].filter(Boolean).join(', ');

  const shortDate = `<span class="cal-date-full" aria-hidden="true">${esc(dayShort.format(d))}</span>`;
  const dateControl = canSummon
    ? `<button type="button" class="cal-date" data-action="cal-day" data-day="${key}" tabindex="${tabIndex}">${d.getDate()}${srOnly(`, ${dateDetails}`)}${shortDate}</button>`
    : `<span class="cal-date"${focusableCell && isActive ? ' tabindex="0"' : ''}>${d.getDate()}${srOnly(`, ${dateDetails}`)}${shortDate}</span>`;

  const more = hidden > 0
    ? `<button type="button" class="cal-more" data-action="cal-more" data-day="${key}" tabindex="${tabIndex}" aria-expanded="false"
        aria-controls="${listId}">+${hidden} more</button>`
    : expanded && items.length > VISIBLE_PER_DAY
      ? `<button type="button" class="cal-more" data-action="cal-more" data-day="${key}" tabindex="${tabIndex}" aria-expanded="true"
          aria-controls="${listId}">Show less</button>`
      : '';

  return `<div class="cal-day${isToday ? ' is-today' : ''}${outside ? ' is-outside' : ''}${canSummon ? ' can-summon' : ''}"
    role="gridcell"${!canSummon ? ' aria-readonly="true"' : ''} data-day="${key}"
    ${isToday ? 'aria-current="date"' : ''} ${canSummon ? 'data-action="cal-day"' : ''}>
    ${dateControl}
    ${shown.length || tombs.length ? `<ul class="cal-items" id="${listId}">
      ${shown.map((r) => reminderItem(r, now, tabIndex)).join('')}
      ${tombs.map(tombItem).join('')}
    </ul>` : ''}
    ${more}
  </div>`;
}

/**
 * Render a single `.cal-day` cell HTML string for in-place patching (e.g. `cal-more` expansion/collapse).
 * Returns null if `day` is not present in the month grid.
 */
export function calendarDayCell({ reminders, now, year, month, showBanished, expandedDay, activeDay = null, day }) {
  const grid = monthGrid(year, month);
  const d = grid.find((date) => dayKey(date) === day);
  if (!d) return null;
  const activeBuckets = bucketByDay(reminders.filter((r) => r.status === 'active'), [d]);
  const tombBuckets = showBanished ? bucketByDay(reminders.filter((r) => r.status === 'done'), [d]) : null;
  const todayKey = dayKey(now);
  const gridKeys = new Set(grid.map(dayKey));
  const resolvedActiveDay = activeDay && gridKeys.has(activeDay)
    ? activeDay
    : defaultActiveDay(grid, year, month, todayKey);
  return renderDayCell({
    d,
    items: activeBuckets[day] ?? [],
    tombs: tombBuckets?.[day] ?? [],
    todayKey,
    month,
    expandedDay,
    resolvedActiveDay,
    now,
  });
}

/**
 * @param {object} o
 * @param {object[]} o.reminders all reminders
 * @param {number} o.now current time in ms (respects demo time travel)
 * @param {number} o.year selected year
 * @param {number} o.month selected month, 0-based
 * @param {boolean} o.showBanished also show Tombstones on their completedAt date (16.6)
 * @param {string|null} o.expandedDay `YYYY-MM-DD` of the Day_Cell whose "+N more" list is open (16.3)
 * @param {string|null} [o.activeDay] `YYYY-MM-DD` of the active Day_Cell in the roving grid
 * @param {Date[]} [o.grid] optional prebuilt month grid (defaults to monthGrid(year, month))
 */
export function calendarView({ reminders, now, year, month, showBanished, expandedDay, activeDay = null, grid = monthGrid(year, month) }) {
  const activeReminders = [];
  const doneReminders = showBanished ? [] : null;
  for (const r of reminders) {
    if (r.status === 'active') activeReminders.push(r);
    else if (doneReminders && r.status === 'done') doneReminders.push(r);
  }
  const activeBuckets = bucketByDay(activeReminders, grid);
  const tombBuckets = doneReminders ? bucketByDay(doneReminders, grid) : null;
  const todayKey = dayKey(now);
  const gridKeys = grid.map(dayKey);
  const gridKeySet = new Set(gridKeys);
  const resolvedActiveDay = activeDay && gridKeySet.has(activeDay)
    ? activeDay
    : gridKeySet.has(todayKey)
      ? todayKey
      : dayKey(new Date(year, month, 1));

  const head = grid.slice(0, 7).map((d) =>
    `<div class="cal-weekday" role="columnheader">${esc(weekdayShort.format(d))}</div>`).join('');

  const cells = grid.map((d) => {
    const key = dayKey(d);
    return renderDayCell({
      d,
      items: activeBuckets[key],
      tombs: tombBuckets?.[key] ?? [],
      todayKey,
      month,
      expandedDay,
      resolvedActiveDay,
      now,
    });
  });

  const rows = [];
  for (let i = 0; i < 42; i += 7) rows.push(`<div class="cal-row" role="row">${cells.slice(i, i + 7).join('')}</div>`);

  return `<section class="calendar" aria-labelledby="view-title">
    <div class="cal-header">
      <div>
        <h1 id="view-title" tabindex="-1">Calendar</h1>
        <h2 id="cal-month" aria-live="polite">${esc(monthLabel.format(new Date(year, month, 1)))}</h2>
      </div>
      <div class="cal-controls">
        <button type="button" class="btn small" data-action="cal-prev" aria-label="Previous month">‹ Previous</button>
        <button type="button" class="btn small" data-action="cal-today">Today</button>
        <button type="button" class="btn small" data-action="cal-next" aria-label="Next month">Next ›</button>
      </div>
    </div>
    <div class="cal-options">
      <label class="row"><span>Show banished</span>
        <input class="switch" type="checkbox" role="switch" data-setting="showBanished" ${showBanished ? 'checked' : ''}></label>
      <p class="dim cal-hint">Use arrow keys to move between days. Select a day to summon a ghost, or Tab to its ghosts to edit.</p>
    </div>
    <div class="cal-grid" role="grid" aria-labelledby="cal-month">
      <div class="cal-row cal-head" role="row">${head}</div>
      ${rows.join('')}
    </div>
  </section>`;
}

export function createCalendarController(ctx) {
  const { app } = ctx;
  let calMonth = null; // { year, month } shown in the Calendar_View; null means the current month
  let calExpanded = null; // YYYY-MM-DD of the Day_Cell whose "+N more" list is open (16.3)
  let calActiveDay = null; // YYYY-MM-DD of the active Day_Cell for roving tabindex

  function render() {
    const currentTime = ctx.now();
    const today = new Date(currentTime);
    const { year, month } = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
    const grid = monthGrid(year, month);
    const gridKeys = new Set(grid.map(dayKey));
    const todayKey = dayKey(today);
    const activeDay = calActiveDay && gridKeys.has(calActiveDay)
      ? calActiveDay
      : gridKeys.has(todayKey)
        ? todayKey
        : dayKey(new Date(year, month, 1));
    calActiveDay = activeDay;
    return calendarView({
      reminders: ctx.getReminders(),
      now: currentTime,
      year,
      month,
      showBanished: !!ctx.getSettings().showBanished,
      expandedDay: calExpanded,
      activeDay,
      grid,
    });
  }

  function setCalendarCellActive(cell, isActive) {
    if (!cell) return;
    const tab = isActive ? '0' : '-1';
    cell.querySelectorAll('button.cal-date, button.cal-item, button.cal-more').forEach((btn) => {
      btn.setAttribute('tabindex', tab);
    });
    const spanDate = cell.querySelector('span.cal-date');
    if (spanDate) {
      const hasItems = cell.querySelector('button.cal-item') !== null;
      if (!hasItems && isActive) spanDate.setAttribute('tabindex', '0');
      else spanDate.removeAttribute('tabindex');
    }
  }

  function updateCalendarActiveDayInPlace(nextKey) {
    const nextCell = app.querySelector(`.cal-day[data-day="${CSS.escape(nextKey)}"]`);
    if (!nextCell) return false;
    if (calActiveDay && calActiveDay !== nextKey) {
      setCalendarCellActive(app.querySelector(`.cal-day[data-day="${CSS.escape(calActiveDay)}"]`), false);
    }
    setCalendarCellActive(nextCell, true);
    calActiveDay = nextKey;
    return true;
  }

  function patchCalendarDayCell(day) {
    const existing = app.querySelector(`.cal-day[data-day="${CSS.escape(day)}"]`);
    if (!existing) return false;
    const currentTime = ctx.now();
    const today = new Date(currentTime);
    const { year, month } = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
    const html = calendarDayCell({
      reminders: ctx.getReminders(),
      now: currentTime,
      year,
      month,
      showBanished: !!ctx.getSettings().showBanished,
      expandedDay: calExpanded,
      activeDay: calActiveDay,
      day,
    });
    if (!html) return false;
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    const nextEl = tpl.content.firstElementChild;
    if (!nextEl) return false;
    existing.replaceWith(nextEl);
    return true;
  }

  function focusCalendarDay(key) {
    const cell = app.querySelector(`.cal-day[data-day="${CSS.escape(key)}"]`);
    if (!cell) return;
    const target = cell.querySelector('button.cal-date, button.cal-item, .cal-date[tabindex]');
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  function moveCalendarActiveDay(nextKey) {
    const [y, m] = nextKey.split('-').map(Number);
    const today = new Date(ctx.now());
    const cur = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
    if (y === cur.year && (m - 1) === cur.month && updateCalendarActiveDayInPlace(nextKey)) {
      focusCalendarDay(nextKey);
      return;
    }
    if (y !== cur.year || (m - 1) !== cur.month) {
      calMonth = { year: y, month: m - 1 };
      calExpanded = null;
    }
    calActiveDay = nextKey;
    ctx.render();
    focusCalendarDay(nextKey);
  }

  /** Previous/Next step the shown month by `delta`; Today (delta null) returns to the current month (16.1). */
  function moveCalendar(delta, focusSelector) {
    const today = new Date(ctx.now());
    const base = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
    const d = delta === null ? today : new Date(base.year, base.month + delta, 1);
    calMonth = { year: d.getFullYear(), month: d.getMonth() };
    calExpanded = null;
    calActiveDay = delta === null ? dayKey(today) : null;
    ctx.render();
    app.querySelector(focusSelector)?.focus({ preventScroll: true });
  }

  /** Empty-area selection of a Day_Cell dated today or later opens Summon for that day (16.4). */
  function summonOnDay(key) {
    const [y, m, d] = key.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    const currentTime = ctx.now();
    if (!Number.isFinite(day.getTime()) || key < dayKey(currentTime)) return;
    updateCalendarActiveDayInPlace(key);
    calActiveDay = key;
    ctx.openSummonSheet({
      summonAt: { day: key, dueAt: newReminderTimeFor(day, currentTime) },
    });
  }

  // Keyboard: ARIA grid navigation across Calendar days with roving tabindex.
  app.addEventListener('keydown', (e) => {
    const cell = e.target.closest?.('.cal-day[data-day]');
    if (!cell || !cell.closest('.cal-grid')) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const key = cell.dataset.day;
    let next = null;
    switch (e.key) {
      case 'ArrowLeft': next = stepCalendarDay(key, -1); break;
      case 'ArrowRight': next = stepCalendarDay(key, 1); break;
      case 'ArrowUp': next = stepCalendarDay(key, -7); break;
      case 'ArrowDown': next = stepCalendarDay(key, 7); break;
      case 'Home': next = rowBoundaryDay(key, 'start'); break;
      case 'End': next = rowBoundaryDay(key, 'end'); break;
      case 'PageUp': next = shiftMonthDay(key, -1); break;
      case 'PageDown': next = shiftMonthDay(key, 1); break;
      default: return;
    }
    e.preventDefault();
    moveCalendarActiveDay(next);
  });

  function handleAction(action, el) {
    switch (action) {
      case 'cal-day':
        summonOnDay(el.dataset.day);
        return true;
      case 'cal-prev':
        moveCalendar(-1, '[data-action="cal-prev"]');
        return true;
      case 'cal-next':
        moveCalendar(1, '[data-action="cal-next"]');
        return true;
      case 'cal-today':
        moveCalendar(null, '[data-action="cal-today"]');
        return true;
      case 'cal-more': {
        const day = el.dataset.day;
        const prevActive = calActiveDay;
        const prevExpanded = calExpanded;
        calActiveDay = day;
        calExpanded = calExpanded === day ? null : day;
        if (prevActive && prevActive !== day && prevActive !== prevExpanded) {
          setCalendarCellActive(app.querySelector(`.cal-day[data-day="${CSS.escape(prevActive)}"]`), false);
        }
        if (prevExpanded && prevExpanded !== day) {
          patchCalendarDayCell(prevExpanded);
        }
        if (!patchCalendarDayCell(day)) ctx.render();
        app.querySelector(`.cal-more[data-day="${CSS.escape(day)}"]`)?.focus({ preventScroll: true });
        return true;
      }
      default:
        return false;
    }
  }

  function onEditFromCell(el) {
    const calCell = el.closest?.('.cal-day[data-day]');
    if (!calCell) return;
    updateCalendarActiveDayInPlace(calCell.dataset.day);
    calActiveDay = calCell.dataset.day;
  }

  function reset() {
    calMonth = null;
    calExpanded = null;
    calActiveDay = null;
  }

  return {
    render,
    handleAction,
    onEditFromCell,
    reset,
  };
}
