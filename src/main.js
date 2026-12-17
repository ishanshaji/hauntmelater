import './style.css';
import {
  TYPES, STAGE_NAMES, SNOOZE_OPTIONS, timeStage, hauntLevel, snooze, exorcise,
  validateReminder, createReminder, formatCountdown, SPOOKY_LINES, HOUR, MINUTE, canTriggerSummonKey,
} from './logic.js';
import {
  loadReminders, saveReminders, loadPages, savePages, loadSettings, saveSettings, clearAll, newId,
} from './store.js';
import { ghostPortrait } from './ghosts.js';
import { sounds } from './audio.js';
import { planCue, ambienceVolumeForLevel } from './sound.js';
import { showReminderNotification, onNotificationOpen } from './notify.js';
import { hideOverlay } from './overlay.js';
import {
  buildActiveIndex, runTickPass, applyStageUpdates, maxHauntLevelFromIndex,
  updateCountdownNodes, nextStageBoundary, nextForegroundBoundary, createTickScheduler, viewNeedsReminderTick,
} from './tick.js';
import { snapshot, restore, undoTimeoutMs } from './undo.js';
import { viewFromHash, hashFor, titleFor } from './router.js';
import { RECURRENCE, RECURRENCE_LABELS, isRecurring, spawnNext } from './recurrence.js';
import { ghostGallery } from './views/home.js';
import {
  DUE_GROUPS, dayBoundaries, groupByDueEntries, filterActiveEntries, QUICK_PRESETS, QUICK_PRESET_LABELS, presetTime, customSnooze,
} from './due.js';
import { trapFocusKeydown, toggleDisclosure, closeActiveDisclosureOnEscape } from './a11y-dialog.js';
import { createCardVisibilityObserver } from './visibility.js';

const cardVisibility = createCardVisibilityObserver();

/** Cached dynamic import() loader that deduplicates in-flight loads and clears failures for retry. */
function createLazyLoader(load) {
  let cached = null;
  let pending = null;
  return {
    get: () => cached,
    load() {
      if (cached) return Promise.resolve(cached);
      if (!pending) {
        pending = load().then(
          (mod) => {
            cached = mod;
            pending = null;
            return mod;
          },
          (err) => {
            pending = null;
            throw err;
          },
        );
      }
      return pending;
    },
  };
}

const calendarLoader = createLazyLoader(async () => (await import('./views/calendar.js')).createCalendarController(shellCtx));
const boardLoader = createLazyLoader(async () => (await import('./views/board.js')).createBoardController(shellCtx));
const pagesLoader = createLazyLoader(async () => (await import('./views/pages.js')).createPagesController(shellCtx));
const gamesLoader = createLazyLoader(() => import('./views/games.js'));
const settingsLoader = createLazyLoader(async () => (await import('./views/settings.js')).createSettingsController(shellCtx));
const graveyardLoader = createLazyLoader(async () => (await import('./views/graveyard.js')).createGraveyardController(shellCtx));
const onboardingLoader = createLazyLoader(async () => (await import('./views/onboarding.js')).createOnboardingController(shellCtx));
const backupLoader = createLazyLoader(() => import('./backup.js'));
const icsLoader = createLazyLoader(() => import('./ics.js'));

const VIEW_LABELS = {
  home: 'Home',
  calendar: 'Calendar',
  board: 'Board',
  pages: 'Pages',
  graveyard: 'Graveyard',
  settings: 'Settings',
  onboarding: 'Welcome',
};

function loaderForView(name) {
  if (name === 'calendar') return calendarLoader;
  if (name === 'board') return boardLoader;
  if (name === 'pages') return pagesLoader;
  if (name === 'graveyard') return graveyardLoader;
  if (name === 'settings') return settingsLoader;
  return null;
}

const DISCLOSURE_TRIGGER_SELECTOR = [
  '[data-action="snooze-menu"][aria-expanded="true"]',
  '[data-action="snooze-pick"][aria-expanded="true"]',
  '[data-action="board-menu"][aria-expanded="true"]',
].join(', ');

const app = document.getElementById('app');
const reduceMotionMQ = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const mobileNavMQ = window.matchMedia?.('(max-width: 599.98px)');
const shortViewportMQ = window.matchMedia?.('(max-height: 480px)');
const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const dueLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const snoozeLabels = { '10m': '+10 min', '1h': '+1 hour', tomorrow: 'Tomorrow, 9 am' };
// Navigation_Bar entries in Requirement 24.1 order. Only implemented views are shown (24.1).
const IMPLEMENTED_VIEWS = new Set(['home', 'calendar', 'board', 'pages', 'graveyard', 'settings']);
const tabs = [
  ['home', 'Home', '⌂'],
  ['calendar', 'Calendar', '▦'],
  ['board', 'Board', '☰'],
  ['pages', 'Pages', '¶'],
  ['graveyard', 'Graveyard', '†'],
  ['settings', 'Settings', '⊙'],
].filter(([key]) => IMPLEMENTED_VIEWS.has(key));

// Hash -> view, falling back to home for unknown or not-yet-implemented views (24.3).
const viewForHash = (hash) => {
  const name = viewFromHash(hash);
  return IMPLEMENTED_VIEWS.has(name) ? name : 'home';
};

let reminders = loadReminders();
let pages = loadPages();
let settings = loadSettings();
let view = viewForHash(location.hash);
let editingId = null; // id being edited, 'new' for create, null when closed
let summonType = null; // optional type picked from the illustrated gallery
let summonDraft = null; // { ...resurrectDraft, fromId } when the Summon form was opened by Resurrect (4.3)
let summonAt = null; // { day, dueAt } when the Summon form was opened from a Calendar Day_Cell (16.4)
let summonBlock = null; // { pageId, blockId, title } when Summon was opened by Summon as ghost (23.2)
let timeOffset = 0; // demo time travel (ms), in memory only
let lastSig = '';
let lastStateSig = '';
let lastOverlaySig = '';
let formErrors = {};
let exorcising = null; // id currently playing the banish animation
let openedId = null; // reminder opened from a notification; shown first in the overlay
let hiddenUntil = {}; // reminder id -> ms the overdue overlay stays hidden (19), in memory only
let gaming = false; // a Mini_Game dialog is open; #app is inert and does not re-render until it closes
let refusedId = null; // reminder whose Bargain was just lost; the overlay shows the refusal line (20.7)
let homeFilter = { text: '', type: 'all' }; // home search text and type chip (5.3, 5.4), in memory only
let navToken = 0; // monotonic navigation guard so stale async chunks never overwrite a newer route
let routeError = null; // { view } when an off-initial route chunk fails to load offline

const now = () => Date.now() + timeOffset;
const gentle = () => settings.gentleMode || !!reduceMotionMQ?.matches;
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* --------------------------- saving & backup --------------------------- */

/** Download any JSON-serialisable value as a file. Reused by Settings Export. */
function downloadJson(data, filename) {
  downloadText(JSON.stringify(data, null, 2), 'application/json', filename);
}

/** Download a text document with the given MIME type (backup JSON, calendar .ics). */
function downloadText(text, type, filename) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Local calendar date as YYYY-MM-DD. */
function localDateStamp(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Export reminders, pages and settings as haunt-me-later-backup-YYYY-MM-DD.json (Req 1.1). */
async function exportBackup() {
  let backupMod;
  try {
    backupMod = await backupLoader.load();
  } catch {
    const msg = "Couldn't load backup tools while offline. Reconnect and try again.";
    settingsLoader.get()?.setBackupStatus(msg, true);
    showToast(msg);
    return false;
  }
  const stamp = Date.now();
  downloadJson(backupMod.buildBackup(reminders, pages, settings, stamp), `haunt-me-later-backup-${localDateStamp(stamp)}.json`);
  return true;
}

/** Download one Active_Reminder as an .ics file so the OS calendar alerts while the App is closed (3.1). */
async function exportToCalendar(id) {
  const r = reminders.find((x) => x.id === id && x.status === 'active');
  if (!r) return;
  let icsMod;
  try {
    icsMod = await icsLoader.load();
  } catch {
    showToast("Couldn't load calendar export while offline. Reconnect and try again.");
    return;
  }
  downloadText(icsMod.buildCalendar(r, now()), 'text/calendar;charset=utf-8', icsMod.icsFileName(r.title));
  announce(`Calendar file for “${r.title}” downloaded. Open it to add the ghost to your calendar.`);
}

// Lives outside #app so re-renders and inert modals never hide it (Req 7.6).
const saveBanner = document.createElement('div');
saveBanner.className = 'save-banner';
saveBanner.setAttribute('role', 'alert');
saveBanner.hidden = true;
saveBanner.innerHTML = `<p>Couldn't save. Export a backup now.</p>
  <button type="button" class="btn small primary" data-banner="export">Export</button>`;
saveBanner.addEventListener('click', (e) => {
  if (e.target.closest('[data-banner="export"]')) exportBackup();
});
document.body.append(saveBanner);

/** Show the banner after a failed write; hide it again once a write succeeds. */
function checked(ok) {
  saveBanner.hidden = ok;
  return ok;
}

// Shown while a Sound_Cue waits for Audio_Unlock (Req 17.8). Any tap or key press unlocks audio.
const soundBanner = document.createElement('div');
soundBanner.className = 'sound-banner';
soundBanner.setAttribute('role', 'status');
soundBanner.hidden = true;
soundBanner.innerHTML = '<p>Tap anywhere to let the ghosts speak</p>';
document.body.append(soundBanner);
sounds.onLocked(() => { soundBanner.hidden = false; });
sounds.onUnlock(() => { soundBanner.hidden = true; });

// Polite announcements that must survive re-renders (e.g. the Bargain refusal, 20.7).
const announcer = document.createElement('p');
announcer.className = 'sr-only';
announcer.setAttribute('role', 'status');
announcer.setAttribute('aria-live', 'polite');
document.body.append(announcer);
function announce(text) {
  announcer.textContent = '';
  setTimeout(() => { announcer.textContent = text; }, 50); // clear first so a repeat is read again
}

const persist = () => checked(saveReminders(reminders));
const persistPages = () => checked(savePages(pages)); // used by Pages tasks
const persistSettings = () => checked(saveSettings(settings));

const hasImportChoice = () => Boolean(settingsLoader.get()?.hasImportDialog());
const renderImportDialog = () => settingsLoader.get()?.renderDialog() ?? '';

function openSummonSheet({ editingId: nextEditingId = 'new', summonType: type = null, summonDraft: draft = null, summonAt: at = null, summonBlock: block = null } = {}) {
  editingId = nextEditingId;
  summonType = type;
  summonDraft = draft;
  summonAt = at;
  summonBlock = block;
  formErrors = {};
  renderSheet();
}

function enterApp() {
  const loader = loaderForView(view);
  if (loader && !loader.get()) {
    showView(view);
    return;
  }
  render();
  window.scrollTo(0, 0);
  if (!app.querySelector('.overlay')) app.querySelector('#view-title')?.focus({ preventScroll: true });
}

function clearAllData() {
  clearAll();
  dismissUndo();
  reminders = [];
  pages = [];
  settings = loadSettings();
  timeOffset = 0;
  invalidateActiveIndex();
  hiddenUntil = {};
  refusedId = null;
  cancelSearchDebounce();
  calendarLoader.get()?.reset();
  pagesLoader.get()?.reset();
  boardLoader.get()?.reset();
  settingsLoader.get()?.reset();
  view = 'home';
  syncHash(true);
  render();
}

const shellCtx = {
  app,
  now,
  gentle,
  isReducedMotion: () => Boolean(reduceMotionMQ?.matches),
  getReminders: () => reminders,
  setReminders: (next) => {
    reminders = next;
    invalidateActiveIndex();
  },
  getPages: () => pages,
  setPages: (next) => { pages = next; },
  getSettings: () => settings,
  setSettings: (next) => { settings = next; },
  getView: () => view,
  getTimeOffset: () => timeOffset,
  setTimeOffset: (next) => {
    timeOffset = next;
    invalidateActiveIndex();
  },
  getEditingId: () => editingId,
  getExorcising: () => exorcising,
  getGaming: () => gaming,
  setGaming: (next) => { gaming = next; },
  newId,
  persist,
  persistPages,
  persistSettings,
  checked,
  render: () => render(),
  renderSheet: () => renderSheet(),
  syncTitle: () => syncTitle(),
  syncHash: (replace) => syncHash(replace),
  showView: (next) => showView(next),
  enterApp,
  openSummonSheet,
  doExorcise: (id, opts) => doExorcise(id, opts),
  withUndo: (label, action) => withUndo(label, action),
  dismissUndo: () => dismissUndo(),
  announce: (text) => announce(text),
  showToast: (label) => showToast(label),
  askNotify: () => askNotify(),
  exportBackup: () => exportBackup(),
  configureSound: () => configureSound(),
  updateAmbience: (level) => updateAmbience(level),
  gameSound: (name) => gameSound(name),
  settleAfterGame: (selector) => settleAfterGame(selector),
  gamesLoader,
  backupLoader,
  settingSwitch: (key) => settingSwitch(key),
  brand: () => brand(),
  tick: () => tick(),
  rescheduleTick: () => tickScheduler?.reschedule(),
  cancelPageSave: () => pagesLoader.get()?.cancelSave(),
  syncOpenPage: () => pagesLoader.get()?.syncOpenPage(),
  resetTransientState: () => {
    hiddenUntil = {};
    refusedId = null;
  },
  clearAllData,
};

/* ------------------------------ undo toast ------------------------------ */

// Polite live regions outside #app, so re-renders never drop them and modals never make them inert (4.5).
const toastStack = document.createElement('div');
toastStack.className = 'toast-stack';
const statusRegion = document.createElement('div');
statusRegion.className = 'status-region';
statusRegion.setAttribute('role', 'status');
statusRegion.setAttribute('aria-live', 'polite');
const undoRegion = document.createElement('div');
undoRegion.className = 'undo-region';
undoRegion.setAttribute('aria-live', 'polite');
toastStack.append(statusRegion, undoRegion);
document.body.append(toastStack);
let undoSnap = null;
let undoTimer = 0;
let undoRemaining = 0;
let undoDeadline = 0;
let undoHovered = false;
let undoFocused = false;
let statusTimer = 0;

function clearUndoTimer() {
  clearTimeout(undoTimer);
  undoTimer = 0;
  undoDeadline = 0;
}

function startUndoTimer(ms) {
  clearUndoTimer();
  if (!undoSnap || ms == null || ms <= 0) {
    undoRemaining = 0;
    return;
  }
  undoRemaining = ms;
  if (undoHovered || undoFocused) return;
  undoDeadline = Date.now() + undoRemaining;
  undoTimer = setTimeout(dismissUndo, undoRemaining);
}

function pauseUndoTimer() {
  if (!undoTimer) return;
  undoRemaining = Math.max(1, undoDeadline - Date.now());
  clearUndoTimer();
}

function resumeUndoTimer() {
  if (!undoSnap || undoHovered || undoFocused || undoTimer) return;
  if (undoTimeoutMs(settings) === null || undoRemaining <= 0) return;
  undoDeadline = Date.now() + undoRemaining;
  undoTimer = setTimeout(dismissUndo, undoRemaining);
}

function syncUndoTimer() {
  const timeout = undoTimeoutMs(settings);
  if (timeout === null) {
    clearUndoTimer();
    undoRemaining = 0;
  } else if (undoSnap && !undoTimer && undoRemaining === 0) {
    startUndoTimer(timeout);
  }
}

undoRegion.addEventListener('pointerenter', () => {
  undoHovered = true;
  pauseUndoTimer();
});
undoRegion.addEventListener('pointerleave', () => {
  undoHovered = false;
  resumeUndoTimer();
});
undoRegion.addEventListener('focusin', () => {
  undoFocused = true;
  pauseUndoTimer();
});
undoRegion.addEventListener('focusout', (e) => {
  if (e.relatedTarget && undoRegion.contains(e.relatedTarget)) return;
  undoFocused = false;
  resumeUndoTimer();
});

function dismissUndo() {
  clearUndoTimer();
  undoSnap = null;
  undoRemaining = 0;
  undoHovered = false;
  undoFocused = false;
  undoRegion.replaceChildren();
}

function dismissUndoManually() {
  const hadFocus = undoRegion.contains(document.activeElement);
  dismissUndo();
  if (hadFocus && !app.querySelector('.overlay')) {
    app.querySelector('#view-title')?.focus({ preventScroll: true });
  }
}

/**
 * Run a destructive `action` with an Undo_Toast (4.1, 4.2). The snapshot is taken before
 * `action` runs, and Undo puts back both reminders and pages exactly as they were, then saves both.
 * A new call replaces any toast still showing. Reused by page deletes and Board drops on Banished
 * (through the Exorcise flow).
 */
function withUndo(label, action) {
  const snap = snapshot(reminders, pages);
  action();
  dismissUndo();
  undoSnap = snap;
  const toast = document.createElement('div');
  toast.className = 'undo-toast';
  const text = document.createElement('p');
  text.textContent = label;
  const actions = document.createElement('div');
  actions.className = 'undo-actions';
  const undoButton = document.createElement('button');
  undoButton.type = 'button';
  undoButton.className = 'btn small primary';
  undoButton.textContent = 'Undo';
  undoButton.addEventListener('click', undoLast);
  const dismissButton = document.createElement('button');
  dismissButton.type = 'button';
  dismissButton.className = 'btn small ghosty';
  dismissButton.textContent = 'Dismiss';
  dismissButton.addEventListener('click', dismissUndoManually);
  actions.append(undoButton, dismissButton);
  toast.append(text, actions);
  undoRegion.append(toast);
  startUndoTimer(undoTimeoutMs(settings));
}

function dismissStatus() {
  clearTimeout(statusTimer);
  statusTimer = 0;
  statusRegion.replaceChildren();
}

/** A short confirmation in a separate polite status region, without clearing an active Undo_Toast. */
function showToast(label) {
  dismissStatus();
  const toast = document.createElement('div');
  toast.className = 'undo-toast status-toast';
  const text = document.createElement('p');
  text.textContent = label;
  toast.append(text);
  statusRegion.append(toast);
  statusTimer = setTimeout(dismissStatus, 5000);
}

function undoLast() {
  if (!undoSnap) return;
  const restored = restore(undoSnap);
  dismissUndo();
  reminders = restored.reminders;
  pages = restored.pages;
  invalidateActiveIndex();
  pagesLoader.get()?.cancelSave(); // persistPages below writes the restored pages
  persist();
  persistPages();
  pagesLoader.get()?.syncOpenPage();
  if (editingId && editingId !== 'new' && !reminders.some((r) => r.id === editingId)) editingId = null;
  // A running banish animation re-renders when it ends; an open form keeps its typing and the list
  // catches up when the form closes.
  if (exorcising || gaming || editingId) return;
  render();
  if (!app.querySelector('.overlay')) app.querySelector('#view-title')?.focus({ preventScroll: true });
}
let activeIndex = null;
let dueNodes = [];
let todayEl = null;
let appFrameEl = null;
let sidebarEl = null;
let sidebarResizeObserver = null;
let mainContentEl = null;
let sheetRootEl = null;
let overlayRootEl = null;
let hasOverlay = false;
let lastDateBounds = null;
let tickScheduler = null;

function getActiveIndex() {
  if (!activeIndex) activeIndex = buildActiveIndex(reminders);
  return activeIndex;
}

function invalidateActiveIndex() {
  activeIndex = null;
  tickScheduler?.reschedule();
}

function refreshDueNodes() {
  dueNodes = Array.from(app.querySelectorAll('[data-due]'), (el) => ({
    el,
    dueMs: new Date(el.dataset.due).getTime(),
  }));
  todayEl = app.querySelector('.today');
  tickScheduler?.reschedule();
}

const active = () => getActiveIndex().list;

function localInputValue(ms) {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/* ------------------------------ rendering ------------------------------ */

function brand() {
  return `<span class="brand"><img src="/icon.svg" width="32" height="32" alt="">
    <span>Haunt Me Later</span></span>`;
}

function snoozeMenu(id, menuId) {
  return `<div class="snooze-menu" id="${menuId}" hidden>
    ${SNOOZE_OPTIONS.map((option) => `<button class="btn small" data-action="snooze"
      data-opt="${option}" data-id="${id}">${snoozeLabels[option]}</button>`).join('')}
    <button class="btn small" data-action="snooze-pick" aria-controls="${menuId}-pick"
      aria-expanded="false">Pick a time</button>
    <form class="snooze-pick" id="${menuId}-pick" data-id="${id}" hidden novalidate>
      <label>New time
        <input name="snoozeAt" type="datetime-local" required value="${localInputValue(now() + HOUR)}"></label>
      <button type="submit" class="btn small primary">Confirm</button>
      <p class="err" id="${menuId}-pick-err" hidden></p>
    </form>
  </div>`;
}

function snoozeButton(menuId, id) {
  return `<button class="btn" data-action="snooze-menu" data-id="${id}" data-menu-id="${menuId}"
    aria-expanded="false">Haunt me later</button>`;
}

function card(r, currentTime = now()) {
  const t = TYPES[r.type];
  const level = hauntLevel(r, currentTime);
  const stageLabel = level === 3 && timeStage(r.dueAt, currentTime) < 3 ? 'Max haunt' : STAGE_NAMES[level];
  const id = esc(r.id);
  const menuId = `sm-${id}`;
  return `<article class="card level-${level}" data-id="${id}">
    <div class="portrait-frame">${ghostPortrait(r.type)}</div>
    <div class="card-body">
      <h3>${esc(r.title)}</h3>
      <p class="meta">${t.ghost}${isRecurring(r) ? ` <span class="repeats">· <span aria-hidden="true">↻</span><span class="sr-only">Repeats</span> ${RECURRENCE_LABELS[r.recurrence]}</span>` : ''}${r.snoozeCount ? ` <span class="snoozed">· Snoozed ${r.snoozeCount}×</span>` : ''}</p>
      ${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}
    </div>
    <div class="card-due">
      <span class="countdown" data-due="${esc(r.dueAt)}">${formatCountdown(r.dueAt, currentTime)}</span>
      <span class="stage stage-${level}">${stageLabel}</span>
    </div>
    <div class="actions">
      <button class="btn complete" data-action="exorcise" data-id="${id}">Exorcise</button>
      ${snoozeButton(menuId, id)}
      <button class="btn ghosty" data-action="edit" data-id="${id}" aria-label="Edit ${esc(r.title)}">Edit</button>
      <button class="btn ghosty" data-action="add-calendar" data-id="${id}">Add to calendar<span class="sr-only">: ${esc(r.title)}</span></button>
    </div>
  </article>`;
}

/**
 * Active ghosts after the search text and type chip, bucketed into Due_Groups. Empty groups get no
 * heading (5.1, 5.2); zero matches shows "No ghosts match." with Clear filters (5.5).
 * Returns both the rendered HTML and the filtered match count so callers avoid duplicate filtering.
 */
function renderHomeResults() {
  const idx = getActiveIndex();
  if (!idx.entries.length) return { html: `<p class="empty">The house is quiet… too quiet.</p>`, count: 0 };
  const shownEntries = filterActiveEntries(idx.entries, homeFilter);
  if (!shownEntries.length) {
    return {
      html: `<div class="empty no-match"><p>No ghosts match.</p>
        <button class="btn small" data-action="clear-filters">Clear filters</button></div>`,
      count: 0,
    };
  }
  const currentTime = now();
  const groups = groupByDueEntries(shownEntries, currentTime);
  const html = DUE_GROUPS.filter((name) => groups[name].length).map((name) => {
    const slug = `due-${name.toLowerCase().replace(/\s+/g, '-')}`;
    const n = groups[name].length;
    return `<section class="due-group" aria-labelledby="${slug}">
      <div class="section-heading due-heading">
        <h2 id="${slug}">${name}</h2>
        <span class="section-detail">${n} ${n === 1 ? 'ghost' : 'ghosts'}</span>
      </div>
      <div class="cards">${groups[name].map((r) => card(r, currentTime)).join('')}</div>
    </section>`;
  }).join('');
  return { html, count: shownEntries.length };
}

const homeResults = () => renderHomeResults().html;

/** Search field and type chips; hidden while there are no Active_Reminders at all. */
function homeFilters() {
  const chip = (type, label) => `<button type="button" class="chip" data-action="filter-type" data-type="${type}"
    aria-pressed="${homeFilter.type === type}">${label}</button>`;
  return `<div class="home-filters">
    <label class="home-search"><span class="sr-only">Search ghosts by title or note</span>
      <input type="search" id="home-search" value="${esc(homeFilter.text)}" placeholder="Search ghosts"
        autocomplete="off" spellcheck="false" aria-controls="home-results"></label>
    <div class="chips" role="group" aria-label="Filter by type">
      ${chip('all', 'All')}${Object.entries(TYPES).map(([type, t]) => chip(type, esc(t.label))).join('')}
    </div>
  </div>`;
}

const SEARCH_DEBOUNCE_MS = 150;
let searchDebounceTimer = 0;
let filterAnnounceTimer = 0;

function cancelSearchDebounce() {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = 0;
}

/** Re-draw only the results so the search field keeps focus and caret while typing. */
function updateHomeResults() {
  const region = app.querySelector('#home-results');
  if (!region) return;
  const { html, count } = renderHomeResults();
  region.innerHTML = html;
  cardVisibility.observe(region);
  refreshDueNodes();
  app.querySelectorAll('[data-action=filter-type]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.type === homeFilter.type));
  });
  clearTimeout(filterAnnounceTimer);
  filterAnnounceTimer = setTimeout(() => {
    announce(count ? `${count} ${count === 1 ? 'ghost' : 'ghosts'} shown.` : 'No ghosts match.');
  }, 500);
}

/** Which home filter control has focus, so a timed re-render can put it back. */
function homeFocus() {
  const el = document.activeElement;
  if (view !== 'home' || !el || !app.contains(el)) return null;
  if (el.id === 'home-search') return { search: true, start: el.selectionStart, end: el.selectionEnd };
  if (el.dataset?.action === 'filter-type') return { type: el.dataset.type };
  return null;
}

function restoreHomeFocus(f) {
  if (f.search) {
    const input = app.querySelector('#home-search');
    if (!input) return;
    input.focus({ preventScroll: true });
    try { input.setSelectionRange(f.start, f.end); } catch { /* ignore */ }
  } else {
    app.querySelector(`[data-action=filter-type][data-type="${CSS.escape(f.type)}"]`)?.focus({ preventScroll: true });
  }
}

function homeView() {
  const list = active();
  return `<section class="scene manor" aria-labelledby="view-title">
    <img class="scene-art" src="/art/manor.jpg" alt="" fetchpriority="high">
    <div class="scene-copy">
      <h1 id="view-title" tabindex="-1">Haunted House</h1>
      <p>Every reminder is a ghost. The closer the deadline, the stronger the haunting.</p>
      <button class="btn primary" id="main-summon" data-action="new"><span class="plus" aria-hidden="true">+</span> Summon a ghost</button>
    </div>
  </section>
  <section class="content-section" aria-labelledby="active-title">
    <div class="section-heading">
      <h2 id="active-title">Active ghosts</h2>
      <span class="section-detail">${list.length} ${list.length === 1 ? 'reminder' : 'reminders'}</span>
    </div>
    ${list.length ? homeFilters() : ''}
    <div id="home-results">${homeResults()}</div>
  </section>
  <section class="content-section" aria-labelledby="gallery-title">
    <div class="section-heading">
      <h2 id="gallery-title">Ghost types</h2>
      <span class="section-detail">Choose one to start a reminder.</span>
    </div>
    <div class="gallery">
      ${ghostGallery(TYPES)}
    </div>
  </section>`;
}

const musicSuppressed = () => gentle() || !settings.soundOn;

function musicSuppressionReason() {
  if (gentle()) return 'Off in Gentle mode';
  if (!settings.soundOn) return 'Sound effects are off';
  return '';
}
function settingSwitch(key) {
  const isGentle = key === 'gentleMode';
  const isMusic = key === 'musicOn';
  const checked = isGentle ? gentle() : isMusic ? (settings.musicOn && !musicSuppressed()) : settings[key];
  const disabled = (isGentle && reduceMotionMQ?.matches) || (isMusic && musicSuppressed());
  return `<input class="switch" type="checkbox" role="switch" data-setting="${key}"
    ${checked ? 'checked' : ''}
    ${disabled ? 'disabled' : ''}>`;
}

function musicToggleControl(extraClass = '') {
  const reason = musicSuppressionReason();
  const classes = extraClass ? `quick-music ${extraClass}` : 'quick-music';
  return `<label class="${classes}"${reason ? ` data-suppressed="1" title="${reason}"` : ''}>`
    + `<span>Haunted music</span>`
    + `<span class="sr-only music-suppressed-note">${reason ? ` (${reason})` : ''}</span>`
    + `${settingSwitch('musicOn')}</label>`;
}

function sheet() {
  if (!editingId) return '';
  const r = editingId === 'new' ? null : reminders.find((x) => x.id === editingId);
  const v = r ?? summonDraft ?? {
    title: summonBlock?.title ?? '', note: '', type: summonType ?? 'study', recurrence: 'none',
    dueAt: new Date(summonAt?.dueAt ?? now() + 24 * HOUR).toISOString(),
  };
  const recurrence = RECURRENCE.includes(v.recurrence) ? v.recurrence : 'none';
  const e = formErrors;
  return `<div class="scrim" data-action="close-sheet"></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <form id="summon-form" novalidate>
      <h2 id="sheet-title">${r ? 'Reshape the ghost' : 'Summon a ghost'}</h2>
      <label>Title
        <input name="title" maxlength="80" required value="${esc(v.title)}" ${e.title ? 'aria-invalid="true" aria-describedby="title-error"' : ''} autocomplete="off">
        ${e.title ? `<span class="err" id="title-error">${e.title}</span>` : ''}</label>
      <div class="presets" role="group" aria-label="Quick due times">
        ${QUICK_PRESETS.map((p) => `<button type="button" class="chip" data-action="due-preset" data-preset="${p}">${QUICK_PRESET_LABELS[p]}</button>`).join('')}
      </div>
      <label>Due date and time
        <input name="dueAt" type="datetime-local" required value="${localInputValue(new Date(v.dueAt).getTime())}" ${e.dueAt ? 'aria-invalid="true" aria-describedby="due-error"' : ''}>
        ${e.dueAt ? `<span class="err" id="due-error">${e.dueAt}</span>` : ''}</label>
      <fieldset><legend>Type</legend>
        <div class="types">${Object.entries(TYPES).map(([k, t]) => `
          <label class="type"><input type="radio" name="type" value="${k}" ${v.type === k ? 'checked' : ''}>
            <span class="type-option">${ghostPortrait(k)}<span>${t.label}<small>${t.ghost}</small></span></span></label>`).join('')}</div></fieldset>
      <label>Recurrence
        <select name="recurrence">${RECURRENCE.map((k) => `<option value="${k}" ${recurrence === k ? 'selected' : ''}>${RECURRENCE_LABELS[k]}</option>`).join('')}</select></label>
      <label><span>Note <span class="dim">(optional)</span></span>
        <textarea name="note" rows="2" maxlength="300">${esc(v.note)}</textarea></label>
      <div class="form-actions">
        ${r ? '<button type="button" class="btn danger" data-action="delete">Delete</button>' : ''}
        <button type="button" class="btn ghosty" data-action="close-sheet">Cancel</button>
        <button type="submit" class="btn primary">${r ? 'Save' : 'Summon'}</button>
      </div>
    </form>
  </div>`;
}

/** The reminder the overlay is showing right now, or null (used for the 17.12 replays). */
function overlayReminder() {
  if (!app.querySelector('.overlay')) return null;
  const id = app.querySelector('.overlay [data-action=exorcise]')?.dataset.id;
  return reminders.find((r) => r.id === id && r.status === 'active') ?? null;
}

function overlay(overdue, currentTime = now()) {
  if (!overdue?.length || editingId || hasImportChoice()) return '';
  const r = overdue[0];
  const t = TYPES[r.type];
  const id = esc(r.id);
  return `<div class="overlay" role="alertdialog" aria-modal="true" aria-labelledby="ov-title" aria-describedby="ov-quote">
    <div class="haunting level-3">
      <div class="portrait-frame">${ghostPortrait(r.type)}</div>
      <div class="haunting-copy">
        <div class="overlay-head">
          <p class="stage stage-3">Overdue · ${t.ghost}</p>
          <label class="quick-gentle overlay-gentle"><span>Gentle mode</span>${settingSwitch('gentleMode')}</label>
        </div>
        <h2 id="ov-title">${esc(r.title)}</h2>
        <p class="countdown" data-due="${esc(r.dueAt)}">${formatCountdown(r.dueAt, currentTime)}</p>
        <p class="whisper" id="ov-quote">${esc(SPOOKY_LINES[r.type][3])}</p>
        ${overdue.length > 1 ? `<p class="dim">${overdue.length - 1} more ${overdue.length === 2 ? 'ghost is' : 'ghosts are'} waiting…</p>` : ''}
        <div class="overlay-actions">
          <button class="btn primary" data-action="exorcise" data-id="${id}">Exorcise</button>
          ${snoozeButton('sm-ov', id)}
          ${r.bargained ? '' : `<button class="btn" data-action="bargain" data-id="${id}">Bargain</button>`}
          <button class="btn ghosty" data-action="hide-overlay" data-id="${id}">Hide for 5 minutes</button>
        </div>
        ${r.bargained && r.id === refusedId ? '<p class="whisper">The ghost refuses your bargain.</p>' : ''}
        <div class="overlay-audio">${musicToggleControl('overlay-music')}</div>
      </div>
    </div>
  </div>`;
}

const wantMusic = () => settings.onboarded && settings.musicOn && settings.soundOn && !gentle();

/** On Audio_Unlock, a queued cue plays only if its reminder is still active and in the same Time_Stage (17.8). */
function cueStillValid(cue) {
  if (!cue?.reminderId) return true; // e.g. the Settings test sound
  const r = reminders.find((x) => x.id === cue.reminderId);
  return r?.status === 'active' && timeStage(r.dueAt, now()) === cue.stage;
}

function configureSound() {
  sounds.configure({
    soundOn: settings.soundOn,
    gentle: gentle(),
    masterVolume: settings.masterVolume,
    isStillValid: cueStillValid,
  });
}

/**
 * Ambience follows the highest Haunt_Level (18.1–18.3). A level change fades over 2 seconds; a
 * Master_Volume change applies at once so the slider gives immediate feedback. While music is off,
 * Sound is off or Gentle_Mode is on, the loop stays paused and only the target is stored, so the
 * loop starts at the right volume when it resumes.
 */
let ambienceLevel = null;
function updateAmbience(level = null) {
  const resolved = level ?? maxHauntLevelFromIndex(getActiveIndex(), now());
  const levelChanged = ambienceLevel !== null && resolved !== ambienceLevel;
  ambienceLevel = resolved;
  sounds.setAmbienceVolume(ambienceVolumeForLevel(resolved, settings.masterVolume), {
    fadeMs: levelChanged ? 2000 : 0,
  });
}

function applyPreferences(maxLevel = null) {
  document.documentElement.dataset.gentle = gentle() ? '1' : '0';
  configureSound();
  updateAmbience(maxLevel);
  sounds.music(wantMusic());
}

function syncTitle() {
  const page = view === 'pages' ? pagesLoader.get()?.getOpenPage() ?? null : null;
  document.title = titleFor({
    onboarded: settings.onboarded,
    view,
    pageTitle: page?.title ?? null,
  });
}

function routeFallbackView(name) {
  const label = VIEW_LABELS[name] ?? 'View';
  if (routeError?.view === name) {
    return `<section class="route-status" aria-labelledby="view-title">
      <h1 id="view-title" tabindex="-1">${esc(label)}</h1>
      <div class="empty route-error" role="alert">
        <p>Couldn’t load ${esc(label)} while offline. Reconnect and try again.</p>
        <button type="button" class="btn small primary" data-action="retry-view">Retry</button>
      </div>
    </section>`;
  }
  return `<section class="route-status" role="status" aria-live="polite" aria-labelledby="view-title">
    <h1 id="view-title" tabindex="-1">${esc(label)}</h1>
    <p class="empty">Summoning ${esc(label)}…</p>
  </section>`;
}

function renderActiveView(currentTime) {
  if (view === 'home') return homeView();
  if (routeError?.view === view) return routeFallbackView(view);
  const controller = loaderForView(view)?.get();
  return controller ? controller.render(currentTime) : routeFallbackView(view);
}

function computeRenderPass(currentTime) {
  return runTickPass({
    activeIndex: getActiveIndex(),
    now: currentTime,
    hiddenUntil,
    openedId,
    checkStages: false,
    includeSignature: true,
  });
}

function recordPassSignatures(pass) {
  lastSig = pass.signature;
  lastStateSig = pass.stateSignature;
  lastOverlaySig = pass.overlaySignature;
}

function syncAppFrameInert() {
  if (!appFrameEl) return;
  appFrameEl.inert = Boolean(editingId || hasImportChoice() || overlayRootEl?.firstElementChild);
}

function syncMobileNavHeight() {
  if (!sidebarEl || !app.contains(sidebarEl)) {
    document.documentElement.style.removeProperty('--mobile-nav-height');
    return;
  }
  const isFixedMobileBar = Boolean(mobileNavMQ?.matches && !shortViewportMQ?.matches)
    && window.getComputedStyle?.(sidebarEl).position === 'fixed';
  if (!isFixedMobileBar) {
    document.documentElement.style.removeProperty('--mobile-nav-height');
    return;
  }
  const height = Math.ceil(sidebarEl.getBoundingClientRect().height);
  if (height > 0) {
    document.documentElement.style.setProperty('--mobile-nav-height', `${height}px`);
  }
}

function disconnectMobileNavObserver() {
  sidebarResizeObserver?.disconnect();
  sidebarResizeObserver = null;
  sidebarEl = null;
  document.documentElement.style.removeProperty('--mobile-nav-height');
}

function observeMobileNavHeight(el) {
  disconnectMobileNavObserver();
  sidebarEl = el;
  syncMobileNavHeight();
  if (typeof ResizeObserver === 'function' && el) {
    sidebarResizeObserver = new ResizeObserver(() => syncMobileNavHeight());
    sidebarResizeObserver.observe(el);
  }
}

function ensureShell(currentTime) {
  if (appFrameEl && app.contains(appFrameEl)) return;
  app.innerHTML = `
    <div class="app-frame">
      <a class="skip-link" href="#main-content">Skip to main content</a>
      <aside class="sidebar">
        <div class="sidebar-brand">${brand()}</div>
        <nav aria-label="Main">${tabs.map(([key, label, symbol]) =>
          `<button class="tab" data-action="nav" data-view="${key}" ${view === key ? 'aria-current="page"' : ''}>
            <span class="nav-symbol" aria-hidden="true">${symbol}</span><span>${label}</span></button>`).join('')}</nav>
        <p class="sidebar-note">Your reminders stay on this device.</p>
      </aside>
      <header class="topbar">
        <div class="mobile-brand">${brand()}</div>
        <span class="today">${dateLabel.format(currentTime)}</span>
        <div class="topbar-controls">
          ${musicToggleControl()}
          <label class="quick-gentle"><span>Gentle mode</span>${settingSwitch('gentleMode')}</label>
        </div>
      </header>
      <main id="main-content" class="canvas" tabindex="-1" data-view="${view}"></main>
    </div>
    <div id="sheet-root"></div>
    <div id="overlay-root"></div>`;
  appFrameEl = app.querySelector('.app-frame');
  mainContentEl = app.querySelector('#main-content');
  sheetRootEl = app.querySelector('#sheet-root');
  overlayRootEl = app.querySelector('#overlay-root');
  todayEl = app.querySelector('.today');
  observeMobileNavHeight(app.querySelector('.sidebar'));
}

function syncMusicSwitches() {
  const suppressed = musicSuppressed();
  const reason = musicSuppressionReason();
  const effectiveChecked = Boolean(settings.musicOn && !suppressed);
  app.querySelectorAll('[data-setting="musicOn"]').forEach((control) => {
    control.checked = effectiveChecked;
    control.disabled = suppressed;
    const wrapper = control.closest('.quick-music');
    if (wrapper) {
      if (suppressed) {
        wrapper.dataset.suppressed = '1';
        wrapper.title = reason;
      } else {
        delete wrapper.dataset.suppressed;
        wrapper.removeAttribute('title');
      }
      const note = wrapper.querySelector('.music-suppressed-note');
      if (note) note.textContent = reason ? ` (${reason})` : '';
    }
  });
}

function syncShellChrome(currentTime) {
  if (!appFrameEl) return;
  appFrameEl.querySelectorAll('.sidebar [data-action="nav"]').forEach((btn) => {
    if (btn.dataset.view === view) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  const label = dateLabel.format(currentTime);
  if (todayEl && todayEl.textContent !== label) todayEl.textContent = label;
  const quickGentle = appFrameEl.querySelector('.quick-gentle [data-setting="gentleMode"]');
  if (quickGentle) {
    quickGentle.checked = gentle();
    quickGentle.disabled = Boolean(reduceMotionMQ?.matches);
  }
  syncMusicSwitches();
}

/** Update only `#sheet-root` (and `#overlay-root` when sheets open/close) + `.app-frame[inert]`. */
function renderSheet() {
  if (!settings.onboarded || !sheetRootEl || !app.contains(sheetRootEl)) {
    render();
    return;
  }
  sheetRootEl.innerHTML = `${sheet()}${renderImportDialog()}`;
  const importing = hasImportChoice();
  if (editingId || importing) {
    if (overlayRootEl && overlayRootEl.innerHTML !== '') {
      overlayRootEl.innerHTML = '';
      refreshDueNodes();
    }
    hasOverlay = false;
  } else {
    const currentTime = now();
    const pass = computeRenderPass(currentTime);
    const haunting = overlay(pass.overlayReminders, currentTime);
    if (overlayRootEl && overlayRootEl.innerHTML !== haunting) {
      overlayRootEl.innerHTML = haunting;
      refreshDueNodes();
    }
    hasOverlay = Boolean(haunting);
    recordPassSignatures(pass);
  }
  syncAppFrameInert();
  if (editingId) sheetRootEl.querySelector('#summon-form input[name=title]')?.focus();
  else if (importing) sheetRootEl.querySelector('.import-dialog [data-mode="merge"]')?.focus();
  else if (overlayRootEl?.firstElementChild) overlayRootEl.querySelector('.overlay [data-action=exorcise]')?.focus();
}

/** Update only `#overlay-root` and `.app-frame[inert]` without rebuilding `#main-content` or `.sidebar`. */
function renderOverlay(tickPass = null) {
  if (!settings.onboarded || !overlayRootEl || !app.contains(overlayRootEl)) {
    render(tickPass);
    return;
  }
  const currentTime = now();
  const pass = tickPass ?? computeRenderPass(currentTime);
  const haunting = overlay(pass.overlayReminders, currentTime);
  overlayRootEl.innerHTML = haunting;
  hasOverlay = Boolean(haunting);
  syncAppFrameInert();
  refreshDueNodes();
  recordPassSignatures(pass);
  if (haunting) overlayRootEl.querySelector('.overlay [data-action=exorcise]')?.focus();
}

function ensureOnboardingLoaded() {
  if (onboardingLoader.get() || routeError?.view === 'onboarding') return;
  onboardingLoader.load().then(
    () => {
      if (!settings.onboarded) {
        routeError = null;
        render();
      }
    },
    () => {
      if (!settings.onboarded) {
        routeError = { view: 'onboarding' };
        render();
      }
    },
  );
}

function render(tickPass = null) {
  const currentTime = now();
  const pass = tickPass ?? computeRenderPass(currentTime);
  applyPreferences(pass.maxLevel);
  syncTitle();
  if (!settings.onboarded) {
    cardVisibility.disconnect();
    disconnectMobileNavObserver();
    const ob = onboardingLoader.get();
    app.innerHTML = ob ? ob.render() : routeFallbackView('onboarding');
    appFrameEl = null;
    mainContentEl = null;
    sheetRootEl = null;
    overlayRootEl = null;
    dueNodes = [];
    todayEl = null;
    hasOverlay = false;
    lastDateBounds = null;
    tickScheduler?.reschedule();
    if (!ob) ensureOnboardingLoaded();
    return;
  }
  ensureShell(currentTime);
  syncShellChrome(currentTime);
  const main = renderActiveView(currentTime);
  const haunting = overlay(pass.overlayReminders, currentTime);
  hasOverlay = Boolean(haunting);
  lastDateBounds = dayBoundaries(currentTime);
  mainContentEl.dataset.view = view;
  mainContentEl.innerHTML = main;
  cardVisibility.observe(mainContentEl);
  sheetRootEl.innerHTML = `${sheet()}${renderImportDialog()}`;
  overlayRootEl.innerHTML = haunting;
  syncAppFrameInert();
  refreshDueNodes();
  if (editingId) sheetRootEl.querySelector('#summon-form input[name=title]')?.focus();
  if (hasImportChoice()) sheetRootEl.querySelector('.import-dialog [data-mode="merge"]')?.focus();
  if (haunting) overlayRootEl.querySelector('.overlay [data-action=exorcise]')?.focus();
  recordPassSignatures(pass);
}

/* ------------------------------ routing ------------------------------ */

// Keeps location.hash equal to the current view (24.3). `replace` avoids a new history entry.
function syncHash(replace = false) {
  const hash = hashFor(view);
  if (location.hash === hash) return;
  if (replace) history.replaceState(history.state, '', hash);
  else location.hash = hash;
}

// Switches view, loads its chunk on demand, renders once and moves focus to the new view's heading.
async function showView(next) {
  pagesLoader.get()?.flushSave();
  const token = ++navToken;
  cancelSearchDebounce();
  view = next;
  pagesLoader.get()?.closeOpenPage(); // the Pages tab always opens on the page list
  boardLoader.get()?.closeMenu();
  routeError = null;
  const loader = loaderForView(next);
  if (exorcising || gaming) {
    loader?.load().catch(() => {});
    return; // the exorcise animation or Mini_Game renders when it finishes
  }
  if (loader && !loader.get()) {
    render();
    try {
      await loader.load();
    } catch {
      if (token !== navToken || view !== next) return;
      routeError = { view: next };
      render();
      if (!editingId && !app.querySelector('.overlay')) {
        window.scrollTo(0, 0);
        app.querySelector('#view-title')?.focus({ preventScroll: true });
      }
      return;
    }
    if (token !== navToken || view !== next || exorcising || gaming) return;
  }
  render();
  if (editingId || app.querySelector('.overlay')) return; // render() already placed focus
  window.scrollTo(0, 0);
  app.querySelector('#view-title')?.focus({ preventScroll: true });
}

/* ------------------------------ behaviour ------------------------------ */

const soundOptions = () => ({ gentle: gentle(), masterVolume: settings.masterVolume });

/** Plays the cue for the reminder's current Time_Stage through the Sound_Engine. */
function playStageCue(r, currentTime) {
  const cue = planCue(r, currentTime, soundOptions());
  if (cue) sounds.playCue({ ...cue, reminderId: r.id, stage: timeStage(r.dueAt, currentTime) });
}

/**
 * Sound cues and System_Notifications for newly reached Time_Stages (17.1–17.3, 17.9, 17.11).
 * A reminder that jumps several stages at once gets one cue and one notification for its
 * current stage, and every reached stage is recorded in notifiedStages so none repeats.
 */
function processStageUpdates(idx, pass, currentTime) {
  if (!pass.stageUpdates) return;
  for (let i = 0; i < pass.stageUpdates.length; i += 1) {
    const u = pass.stageUpdates[i];
    if (u.stage >= 2) showReminderNotification(u.r, u.stage);
  }
  reminders = applyStageUpdates(reminders, idx, pass.stageUpdates);
  // Several reminders crossing a stage in the same tick share one cue: the most urgent.
  if (pass.loudest) playStageCue(pass.loudest.r, currentTime);
  persist();
}

function runHiddenBoundary() {
  if (!settings.onboarded) return;
  const currentTime = now();
  const idx = getActiveIndex();
  const pass = runTickPass({
    activeIndex: idx,
    now: currentTime,
    hiddenUntil,
    openedId,
    checkStages: true,
    includeSignature: false,
  });
  processStageUpdates(idx, pass, currentTime);
  updateAmbience(pass.maxLevel);
}

/* Overdue replays (17.12): every 5 minutes of overdue + overlay visible + tab visible, up to 3 per dueAt. */
const REPLAY_EVERY = 5 * MINUTE;
const MAX_REPLAYS = 3;
const replays = new Map(); // `${id}:${dueAt}` -> { count, elapsed }
let lastReplayCheck = Date.now();

function checkReplays() {
  const realNow = Date.now();
  const dt = Math.min(realNow - lastReplayCheck, 5000); // throttled or sleeping tabs don't jump ahead
  lastReplayCheck = realNow;
  if (document.hidden || !settings.onboarded || !hasOverlay) return;
  const r = overlayReminder();
  if (!r || timeStage(r.dueAt, now()) !== 3) return;
  const key = `${r.id}:${r.dueAt}`;
  const entry = replays.get(key) ?? { count: 0, elapsed: 0 };
  replays.set(key, entry);
  if (entry.count >= MAX_REPLAYS) return;
  entry.elapsed += Math.max(0, dt);
  if (entry.elapsed < REPLAY_EVERY) return;
  entry.elapsed = 0;
  entry.count += 1;
  playStageCue(r, now());
}

function nextReplayBoundary(currentTime) {
  if (!hasOverlay || !settings.onboarded) return null;
  const r = overlayReminder();
  if (!r || timeStage(r.dueAt, currentTime) !== 3) return null;
  const key = `${r.id}:${r.dueAt}`;
  const entry = replays.get(key);
  if (entry && entry.count >= MAX_REPLAYS) return null;
  const remaining = Math.max(1, REPLAY_EVERY - (entry?.elapsed ?? 0));
  return currentTime + Math.min(remaining, 5000);
}

/** Notification selected: focus the window and open that reminder (17.9). */
function openReminder(id) {
  const r = reminders.find((x) => x.id === id && x.status === 'active');
  if (!r || !settings.onboarded) return;
  try { window.focus(); } catch { /* ignore */ }
  if (exorcising || gaming) return;
  openedId = id;
  editingId = null;
  summonType = null;
  summonDraft = null;
  summonAt = null;
  summonBlock = null;
  formErrors = {};
  homeFilter = { text: '', type: 'all' }; // filters must not hide the opened reminder
  cancelSearchDebounce();
  view = 'home';
  syncHash();
  render();
  if (app.querySelector('.overlay')) return; // render() focused the overlay for an overdue reminder
  const cardEl = app.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  cardEl?.scrollIntoView({ block: 'center', behavior: gentle() ? 'auto' : 'smooth' });
  cardEl?.querySelector('[data-action=exorcise]')?.focus({ preventScroll: true });
}

function tick() {
  const currentTime = now();
  const idx = getActiveIndex();
  const pass = runTickPass({
    activeIndex: idx,
    now: currentTime,
    hiddenUntil,
    openedId,
    checkStages: settings.onboarded,
    includeSignature: true,
  });
  processStageUpdates(idx, pass, currentTime);
  checkReplays();
  updateAmbience(pass.maxLevel);
  updateCountdownNodes(dueNodes, currentTime);
  const stateChanged = pass.stateSignature !== lastStateSig;
  const overlayChanged = pass.overlaySignature !== lastOverlaySig;
  const bounds = dayBoundaries(currentTime);
  if (todayEl && bounds !== lastDateBounds) {
    lastDateBounds = bounds;
    const label = dateLabel.format(currentTime);
    if (todayEl.textContent !== label) todayEl.textContent = label;
  }
  const pagesCtrl = pagesLoader.get();
  const boardCtrl = boardLoader.get();
  if (settings.onboarded && !editingId && !hasImportChoice() && !exorcising && !gaming
    && !pagesCtrl?.isComposing() && !boardCtrl?.isDragging()
    && (stateChanged || overlayChanged)) {
    const needsMain = stateChanged && viewNeedsReminderTick({
      view,
      openPage: view === 'pages' ? pagesCtrl?.getOpenPage() ?? null : null,
      activeIndex: idx,
    });
    if (needsMain) {
      // A haunt change must still reach the screen while a page is being edited, so keep the caret (13.8).
      const focus = pagesCtrl?.captureFocus();
      const onBoard = boardCtrl?.captureFocus();
      const onHome = homeFocus();
      render(pass);
      if (!app.querySelector('.overlay')) {
        if (focus) pagesCtrl?.restoreFocus(focus);
        else if (onBoard) boardCtrl?.restoreFocus(onBoard);
        else if (onHome) restoreHomeFocus(onHome);
      }
    } else if (overlayChanged) {
      renderOverlay(pass);
    } else {
      recordPassSignatures(pass);
    }
  }
}

function submitForm(form) {
  const fd = new FormData(form);
  const input = {
    title: fd.get('title'),
    dueAt: fd.get('dueAt') ?? '',
    type: fd.get('type'),
    note: fd.get('note'),
  };
  // validateReminder (logic.js) predates Recurrence; anything outside the list falls back to none.
  const recurrence = RECURRENCE.includes(fd.get('recurrence')) ? fd.get('recurrence') : 'none';
  const res = validateReminder(input, now());
  if (!res.ok) {
    formErrors = res.errors;
    document.getElementById('sheet-root').innerHTML = sheet();
    // keep what the user typed
    const f = document.getElementById('summon-form');
    f.elements.title.value = input.title;
    f.elements.dueAt.value = input.dueAt;
    f.elements.note.value = input.note;
    f.elements.type.value = input.type;
    f.elements.recurrence.value = recurrence;
    (f.querySelector('[aria-invalid]') ?? f.elements.title).focus();
    return;
  }
  let created = null;
  if (editingId === 'new') {
    // A resurrected ghost is a new reminder; the select starts from the tombstone's Recurrence (4.3).
    created = createReminder({ ...res.value, recurrence }, now(), newId());
    reminders.push(created);
  } else {
    const dueChanged = reminders.find((r) => r.id === editingId)?.dueAt !== res.value.dueAt;
    reminders = reminders.map((r) =>
      r.id === editingId ? { ...r, ...res.value, recurrence, notifiedStages: dueChanged ? [] : r.notifiedStages } : r);
  }
  invalidateActiveIndex();
  persist();
  if (created && summonBlock) pagesLoader.get()?.linkGhostBlock(summonBlock, created.id);
  closeSheet({ rerenderMain: true });
}

function closeSheet({ rerenderMain = false } = {}) {
  const block = summonBlock && CSS.escape(summonBlock.blockId);
  const opener = editingId !== 'new'
    ? `[data-action="edit"][data-id="${CSS.escape(editingId ?? '')}"]`
    : block ? `.pg-blocks .pg-ghost[data-block="${block}"], [data-action="pg-summon"][data-block="${block}"]`
    : summonDraft ? `[data-action="resurrect"][data-id="${CSS.escape(summonDraft.fromId)}"]`
      : summonAt ? `button.cal-date[data-day="${CSS.escape(summonAt.day)}"]`
        : summonType ? `.gallery-card[data-type="${summonType}"]` : '#main-summon';
  editingId = null;
  summonType = null;
  summonDraft = null;
  summonAt = null;
  summonBlock = null;
  formErrors = {};
  if (rerenderMain) render();
  else renderSheet();
  if (!app.querySelector('.overlay')) {
    (app.querySelector(opener) ?? app.querySelector('#view-title'))?.focus({ preventScroll: true });
  }
}

function askNotify() {
  if (!('Notification' in window)) return Promise.resolve();
  return Notification.requestPermission().catch(() => {});
}

/* ------------------------------ mini games ------------------------------ */

// Optional game sound cues through the Sound_Engine. The game views never call this in Gentle_Mode (20.8).
function gameSound(name) {
  if (!settings.soundOn || gentle()) return;
  if (name === 'hit') sounds.snooze();
  else if (name === 'loss') sounds.overdue();
}

/**
 * Plays the Mini_Game for `reminder` and resolves to 'win' | 'loss' | 'skip' (20.5–20.7, 21.5).
 * `game` defaults to settings.ritualGame ('banish' | 'typing'); Bargain passes 'banish' (20.6).
 * While it runs, #app is inert and nothing re-renders; afterwards the caller renders.
 */
async function runRitualGame(reminder, { title, game: choice = settings.ritualGame } = {}) {
  gaming = true;
  try {
    let gamesMod;
    try {
      gamesMod = await gamesLoader.load();
    } catch {
      showToast("Couldn't load the mini-game while offline. Reconnect and try again.");
      return 'skip';
    }
    const game = gamesMod.playRitualGame({
      reminder,
      title,
      choice,
      now: now(),
      gentle: gentle(),
      sound: gameSound,
      shortcutsOn: settings.shortcutsOn,
    });
    app.inert = true; // after the dialog took focus, so the opener is remembered
    const { result } = await game;
    return result;
  } finally {
    app.inert = false;
    gaming = false;
  }
}

/** Re-render after a game that changed nothing, and put focus back near `selector`. */
function settleAfterGame(selector) {
  render();
  if (app.querySelector('.overlay') || editingId) return; // render() already placed focus
  (app.querySelector(selector) ?? app.querySelector('#view-title'))?.focus({ preventScroll: true });
}

/**
 * Exorcise entry point for every caller (overlay, card button, board drop). With Ritual_Mode on,
 * the chosen Ritual game (Banish_Game or Typing_Exorcism) runs first and the Exorcise completes
 * only after a win or Skip (20.5, 21.5).
 * `ritual: false` skips the gate, so it runs at most once per Exorcise.
 */
async function doExorcise(id, { ritual = settings.ritualMode } = {}) {
  if (exorcising || gaming) return;
  const target = reminders.find((r) => r.id === id && r.status === 'active');
  if (!target) return;
  if (ritual) {
    const result = await runRitualGame(target);
    if (result === 'loss') {
      const sel = CSS.escape(id);
      settleAfterGame(`.card[data-id="${sel}"] [data-action=exorcise], .board-card[data-id="${sel}"] [data-action=board-menu]`);
      return;
    }
    render(); // the overlay or card is back in place for the banish animation
  }
  exorciseNow(id);
}

/**
 * Bargain on the Overdue overlay (20.6, 20.7). A win moves dueAt to now + 10 minutes; a loss
 * leaves dueAt alone and shows the refusal line. Either way bargained becomes true and
 * snoozeCount never changes. A won Bargain clears notifiedStages, like a snooze or a due-date
 * edit, so the Furious and Overdue cues and notifications fire again for the new dueAt.
 */
async function doBargain(id) {
  if (exorcising || gaming) return;
  const target = reminders.find((r) => r.id === id && r.status === 'active');
  if (!target || target.bargained) return;
  const result = await runRitualGame(target, { title: 'Bargain with the ghost', game: 'banish' });
  const current = reminders.find((r) => r.id === id && r.status === 'active');
  // Skip backs out of the Bargain: the reminder is untouched and Bargain stays available.
  if (current && !current.bargained && result !== 'skip') {
    const won = result === 'win';
    reminders = reminders.map((r) => (r.id !== id ? r
      : won ? { ...r, dueAt: new Date(now() + 10 * MINUTE).toISOString(), bargained: true, notifiedStages: [] }
        : { ...r, bargained: true }));
    invalidateActiveIndex();
    persist();
    if (won) {
      if (openedId === id) openedId = null;
    } else {
      refusedId = id;
      announce('The ghost refuses your bargain.');
    }
  }
  settleAfterGame(`.card[data-id="${CSS.escape(id)}"] [data-action=snooze-menu]`);
}

function exorciseNow(id) {
  if (exorcising) return;
  const play = () => {
    exorcising = null;
    const target = reminders.find((r) => r.id === id && r.status === 'active');
    if (target) {
      // A recurring ghost leaves a Tombstone and its next occurrence appears inside the same
      // snapshot, so Undo removes the spawned reminder too (2.2, 2.5, 4.2).
      const at = now();
      const next = isRecurring(target) ? spawnNext(target, at, newId()) : null;
      const label = next
        ? `Banished “${target.title}”. It returns ${dueLabel.format(new Date(next.dueAt))}.`
        : `Banished “${target.title}”.`;
      withUndo(label, () => {
        reminders = reminders.map((r) => (r.id === id ? exorcise(r, at) : r));
        if (next) reminders.push(next);
        invalidateActiveIndex();
        persist();
      });
    }
    if (editingId) return;
    render();
    if (!app.querySelector('.overlay')) app.querySelector('#view-title')?.focus({ preventScroll: true });
  };
  if (!gentle() && settings.soundOn) sounds.exorcise();
  exorcising = id;
  const el = app.querySelector('.haunting')
    ?? app.querySelector(`:is(.card, .board-card)[data-id="${CSS.escape(id)}"]`);
  if (el && !gentle()) {
    el.classList.add('exorcising');
    el.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    setTimeout(play, 1400);
  } else play();
}

function doSnooze(id, opt) {
  if (exorcising === id) return;
  if (!SNOOZE_OPTIONS.includes(opt)) return;
  reminders = reminders.map((r) => (r.id === id ? snooze(r, opt, now()) : r));
  invalidateActiveIndex();
  afterSnooze(id);
}

/**
 * Pick a time (6.5, 6.6): snooze to the custom time in the menu's form. A time at or before now
 * shows "Pick a time in the future." next to the field and leaves the reminder unchanged.
 */
function doCustomSnooze(form) {
  const id = form.dataset.id;
  if (exorcising === id) return;
  const r = reminders.find((x) => x.id === id && x.status === 'active');
  if (!r) return;
  const input = form.elements.snoozeAt;
  const res = customSnooze(r, input.value, now());
  if (!res.ok) {
    const err = form.querySelector('.err');
    err.textContent = res.error;
    err.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', err.id);
    input.focus();
    announce(res.error);
    return;
  }
  reminders = reminders.map((x) => (x.id === id ? res.reminder : x));
  invalidateActiveIndex();
  afterSnooze(id);
}

function afterSnooze(id) {
  if (!gentle() && settings.soundOn) sounds.snooze();
  persist();
  render();
  if (!app.querySelector('.overlay')) {
    const cardButton = app.querySelector(`.card[data-id="${CSS.escape(id)}"] [data-action=snooze-menu]`);
    (cardButton ?? app.querySelector('#view-title'))?.focus({ preventScroll: true });
  }
}

/**
 * Hide for 5 minutes (19.2, 19.3): closes the overlay for this reminder only. The reminder is
 * untouched and nothing is saved, so the card stays Overdue and a reopened app shows the overlay again.
 * Replays (17.12) pause on their own because overlayReminder() returns null while hidden.
 */
function doHideOverlay(id) {
  if (exorcising) return;
  if (!reminders.some((r) => r.id === id && r.status === 'active')) return;
  hiddenUntil = hideOverlay(hiddenUntil, id, now());
  tickScheduler?.reschedule();
  if (openedId === id) openedId = null;
  renderOverlay();
  if (!app.querySelector('.overlay')) {
    const cardButton = app.querySelector(`.card[data-id="${CSS.escape(id)}"] [data-action=exorcise]`);
    (cardButton ?? app.querySelector('#view-title'))?.focus({ preventScroll: true });
  }
}

app.addEventListener('click', (e) => {
  if (wantMusic() && !e.target.closest?.('.quick-music, [data-setting="musicOn"]')) {
    sounds.music(true); // first gesture unlocks autoplay
  }
  const skip = e.target.closest('.skip-link');
  if (skip) {
    e.preventDefault();
    const target = app.querySelector('#main-content');
    target?.focus();
    target?.scrollIntoView?.({ block: 'start' });
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id } = el.dataset;
  switch (action) {
    case 'nav':
      if (!IMPLEMENTED_VIEWS.has(el.dataset.view)) break;
      showView(el.dataset.view);
      syncHash(); // the resulting hashchange sees the same view and does not render again
      break;
    case 'retry-view':
      if (!settings.onboarded) {
        routeError = null;
        render();
      } else {
        showView(view);
      }
      break;
    case 'filter-type': {
      const type = el.dataset.type === 'all' || Object.hasOwn(TYPES, el.dataset.type) ? el.dataset.type : 'all';
      homeFilter = { ...homeFilter, type };
      cancelSearchDebounce();
      updateHomeResults();
      break;
    }
    case 'clear-filters': {
      homeFilter = { text: '', type: 'all' };
      const input = app.querySelector('#home-search');
      if (input) input.value = '';
      cancelSearchDebounce();
      updateHomeResults();
      input?.focus();
      break;
    }
    case 'new':
      openSummonSheet({
        summonType: Object.hasOwn(TYPES, el.dataset.type) ? el.dataset.type : null,
      });
      break;
    // From the Calendar_View this is an edit, not a snooze: snoozeCount never changes (16.5).
    case 'edit': {
      if (!reminders.some((r) => r.id === id)) break;
      calendarLoader.get()?.onEditFromCell(el);
      openSummonSheet({ editingId: id });
      break;
    }
    case 'add-calendar': exportToCalendar(id); break;
    case 'close-sheet': closeSheet(); break;
    case 'delete':
      if (confirm('Delete this ghost for good?')) {
        const doomed = reminders.find((r) => r.id === editingId);
        withUndo(`Deleted “${doomed?.title ?? 'ghost'}”.`, () => {
          reminders = reminders.filter((r) => r.id !== editingId);
          invalidateActiveIndex();
          persist();
        });
        closeSheet({ rerenderMain: true });
      }
      break;
    case 'exorcise': doExorcise(id); break;
    case 'snooze-menu': {
      toggleDisclosure(el, {
        root: app,
        ensurePanel: (trigger) => {
          const menuId = trigger.dataset.menuId || trigger.getAttribute('aria-controls');
          if (!menuId) return null;
          const existing = document.getElementById(menuId);
          if (existing) return existing;
          const targetId = trigger.dataset.id ?? trigger.closest('.card, .haunting-copy')?.dataset.id;
          if (!targetId) return null;
          trigger.insertAdjacentHTML('afterend', snoozeMenu(esc(targetId), esc(menuId)));
          return document.getElementById(menuId);
        },
      });
      break;
    }
    case 'snooze': doSnooze(id, el.dataset.opt); break;
    case 'snooze-pick': { // reveal the Pick a time field in place (6.5)
      const state = toggleDisclosure(el, { root: app });
      if (state?.open) state.panel.elements.snoozeAt.focus();
      break;
    }
    case 'due-preset': { // Quick_Due_Preset sets the due field; focus stays on the button (6.1, 6.2)
      const ms = presetTime(el.dataset.preset, now());
      const field = el.closest('form')?.elements.dueAt;
      if (ms === null || !field) break;
      field.value = localInputValue(ms);
      announce(`Due set to ${new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`);
      break;
    }
    case 'hide-overlay': doHideOverlay(id); break;
    case 'bargain': doBargain(id); break;
    default:
      if (!settings.onboarded) onboardingLoader.get()?.handleAction(action, el, id);
      else loaderForView(view)?.get()?.handleAction?.(action, el, id);
      break;
  }
});

// Home search: debounce typing updates so rapid keystrokes coalesce, keeping focus and caret stable (5.3).
app.addEventListener('input', (e) => {
  if (e.target.id !== 'home-search') return;
  homeFilter = { ...homeFilter, text: e.target.value };
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    searchDebounceTimer = 0;
    updateHomeResults();
  }, SEARCH_DEBOUNCE_MS);
});

app.addEventListener('change', (e) => {
  const key = e.target.dataset?.setting;
  if (!key) return;
  settings[key] = e.target.checked;
  persistSettings();
  if (key === 'showBanished') { // Tombstones appear in or leave the Calendar_View (16.6)
    render();
    app.querySelector('[data-setting="showBanished"]')?.focus({ preventScroll: true });
    return;
  }
  if (key === 'keepUndoOpen') syncUndoTimer();
  applyPreferences();
  app.querySelectorAll('[data-setting]').forEach((control) => {
    if (control.dataset.setting === key) control.checked = settings[key];
  });
  if (key === 'musicOn' || key === 'gentleMode' || key === 'soundOn') syncMusicSwitches();
});

app.addEventListener('submit', (e) => {
  if (e.target.matches?.('form.snooze-pick')) {
    e.preventDefault();
    doCustomSnooze(e.target);
    return;
  }
  if (e.target.id !== 'summon-form') return;
  e.preventDefault();
  submitForm(e.target);
});

/** `n` only summons when shortcuts are on, with no modifier, no open dialog or overlay, and focus outside a text field (6.4). */
function canSummonByKey(e) {
  if (!settings.shortcutsOn) return false;
  return canTriggerSummonKey(e, {
    shortcutsOn: settings.shortcutsOn,
    onboarded: settings.onboarded,
    busy: Boolean(editingId || exorcising || gaming),
    hasModal: Boolean(document.querySelector('[aria-modal="true"], .overlay, .game-layer, dialog[open]')),
    inEditable: Boolean(document.activeElement?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')),
  });
}

document.addEventListener('keydown', (e) => {
  if (gaming) return; // the Mini_Game dialog handles Escape and its own focus trap
  if (e.key === 'Escape' && editingId) {
    closeSheet();
    return;
  }
  if (e.key === 'Escape' && hasImportChoice()) {
    settingsLoader.get()?.cancelImport();
    return;
  }
  if (e.key === 'Escape' && closeActiveDisclosureOnEscape(e, app, {
    selector: DISCLOSURE_TRIGGER_SELECTOR,
    onClose: ({ trigger }) => {
      if (trigger.dataset.action === 'board-menu') boardLoader.get()?.closeMenu();
    },
  })) {
    return;
  }
  if (e.key === 'Escape' && undoSnap
    && !document.querySelector('[aria-modal="true"], .overlay, .game-layer, dialog[open], .snooze-menu:not([hidden])')) {
    dismissUndoManually();
    return;
  }
  if (e.key === 'n' && canSummonByKey(e)) { // `n` opens the Summon form (6.4)
    e.preventDefault();
    editingId = 'new';
    summonType = null;
    summonDraft = null;
    summonAt = null;
    summonBlock = null;
    formErrors = {};
    renderSheet();
    return;
  }
  if (e.key !== 'Tab') return;
  const dialog = app.querySelector('[aria-modal="true"]');
  if (!dialog) return;
  trapFocusKeydown(e, dialog);
});
reduceMotionMQ?.addEventListener?.('change', () => {
  if (editingId || exorcising || gaming) {
    applyPreferences();
    syncShellChrome(now());
  } else render();
});
mobileNavMQ?.addEventListener?.('change', syncMobileNavHeight);
shortViewportMQ?.addEventListener?.('change', syncMobileNavHeight);

/* -------------------------------- boot -------------------------------- */

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
// Back/forward and typed hashes open the named view; same-view changes (our own syncHash) are no-ops.
window.addEventListener('hashchange', () => {
  const next = viewForHash(location.hash);
  if (next !== view) showView(next);
  syncHash(true); // canonicalise unknown or unimplemented hashes to the view actually shown
});
tickScheduler = createTickScheduler({
  isHidden: () => document.hidden,
  getNow: now,
  onTick: tick,
  onHiddenBoundary: runHiddenBoundary,
  getNextBoundary: () => (settings.onboarded ? nextStageBoundary(getActiveIndex(), now()) : null),
  getNextForegroundBoundary: () => {
    const currentTime = now();
    return nextForegroundBoundary({
      activeIndex: getActiveIndex(),
      dueNodes,
      hiddenUntil,
      now: currentTime,
      onboarded: settings.onboarded,
      dayEndMs: dayBoundaries(currentTime).tomorrowStart,
      replayDueMs: nextReplayBoundary(currentTime),
    });
  },
});
syncHash(true);
render();
if (!document.hidden) tick();
tickScheduler.start();
onNotificationOpen(openReminder);
document.addEventListener('visibilitychange', () => tickScheduler.onVisibilityChange());
if (settings.onboarded && loaderForView(view) && !loaderForView(view).get()) {
  showView(view);
}
