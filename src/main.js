import './style.css';
import {
  TYPES, STAGE_NAMES, SNOOZE_OPTIONS, timeStage, hauntLevel, snooze, exorcise,
  validateReminder, createReminder, epitaph, graveyardStats, formatBanishedDate, formatCountdown, SPOOKY_LINES, HOUR, MINUTE, canTriggerSummonKey,
} from './logic.js';
import {
  loadReminders, saveReminders, loadPages, savePages, loadSettings, saveSettings, clearAll, newId,
  defaultSettings, migrate,
} from './store.js';
import { ghostPortrait, tombstoneSvg } from './ghosts.js';
import { sounds } from './audio.js';
import { planCue, cueVolume, STAGE_CLIPS, ambienceVolumeForLevel } from './sound.js';
import { showReminderNotification, onNotificationOpen } from './notify.js';
import { hideOverlay } from './overlay.js';
import {
  buildActiveIndex, runTickPass, applyStageUpdates, maxHauntLevelFromIndex,
  updateCountdownNodes, nextStageBoundary, nextForegroundBoundary, createTickScheduler, viewNeedsReminderTick,
} from './tick.js';
import { snapshot, restore, resurrectDraft, undoTimeoutMs } from './undo.js';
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

const calendarLoader = createLazyLoader(() => import('./views/calendar.js'));
const boardLoader = createLazyLoader(() => import('./views/board.js'));
const pagesLoader = createLazyLoader(() => import('./views/pages.js'));
const gamesLoader = createLazyLoader(async () => {
  const [gamesView, arcade] = await Promise.all([import('./views/games.js'), import('./arcade.js')]);
  return { ...gamesView, ...arcade };
});
const settingsLoader = createLazyLoader(async () => {
  const [arcade] = await Promise.all([import('./arcade.js'), import('./styles/settings.css')]);
  return arcade;
});
const graveyardLoader = createLazyLoader(async () => {
  await import('./styles/graveyard.css');
  return { ready: true };
});
const backupLoader = createLazyLoader(() => import('./backup.js'));
const icsLoader = createLazyLoader(() => import('./ics.js'));

const VIEW_LABELS = {
  home: 'Home',
  calendar: 'Calendar',
  board: 'Board',
  pages: 'Pages',
  graveyard: 'Graveyard',
  settings: 'Settings',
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
let calMonth = null; // { year, month } shown in the Calendar_View; null means the current month
let calExpanded = null; // YYYY-MM-DD of the Day_Cell whose "+N more" list is open (16.3)
let calActiveDay = null; // YYYY-MM-DD of the active Day_Cell for roving tabindex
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
let openPageId = null; // Grimoire page open in the editor; null shows the page list (13.1)
const pageTreeOpen = new Set(); // Page_Tree rows whose sub-pages are shown (14.2), kept across re-renders
let boardMenuId = null; // Board card whose Move to menu is open, kept across re-renders (15.5)
let boardDragging = null; // id of the Board card being dragged; the tick does not re-render meanwhile
let homeFilter = { text: '', type: 'all' }; // home search text and type chip (5.3, 5.4), in memory only
let importChoice = null; // { value, fileName } while the Merge / Replace dialog is open (1.4)
let backupStatus = { text: '', error: false }; // last Export / Import message in Settings (1.3)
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
    setBackupStatus(msg, true);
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

/* ---------------------------- backup import ---------------------------- */

const MAX_BACKUP_BYTES = 10 * 1024 * 1024; // far above anything localStorage can hold

/** Show an Export / Import message in the Settings live region without re-rendering (1.3). */
function setBackupStatus(text, error = false) {
  backupStatus = { text, error };
  const el = app.querySelector('#backup-status');
  if (!el) return;
  el.classList.toggle('err', error);
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 50); // clear first so a repeated message is read again
}

/** Read the chosen file, validate it, and open the Merge / Replace dialog. Nothing is stored here (1.2, 1.3). */
async function readBackupFile(input) {
  const file = input.files?.[0];
  input.value = ''; // picking the same file again still fires change
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) {
    setBackupStatus('This file is too large to be a Haunt Me Later backup. Nothing changed.', true);
    return;
  }
  let backupMod;
  try {
    backupMod = await backupLoader.load();
  } catch {
    setBackupStatus("Couldn't load backup tools while offline. Reconnect and try again.", true);
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => setBackupStatus("Couldn't read that file. Nothing changed.", true);
  reader.onload = () => {
    const result = backupMod.validateBackup(String(reader.result ?? ''));
    if (!result.ok) {
      setBackupStatus(`Import failed: ${result.error} Nothing changed.`, true);
      return;
    }
    backupStatus = { text: '', error: false };
    importChoice = { value: result.value, fileName: file.name };
    renderSheet();
  };
  reader.readAsText(file);
}

/** Imported settings over the defaults, with values the app depends on kept in range (1.6). */
function importedSettings(s, normalizeBestScores) {
  const volume = Math.round(Number(s.masterVolume) / 10) * 10;
  return {
    ...defaultSettings,
    ...s,
    masterVolume: Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : defaultSettings.masterVolume,
    ritualGame: s.ritualGame === 'typing' ? 'typing' : 'banish',
    bestScores: normalizeBestScores(s.bestScores),
    shortcutsOn: s.shortcutsOn !== false,
    onboarded: true, // the user is already inside the house
  };
}

function focusImport() {
  if (!app.querySelector('.overlay')) app.querySelector('#backup-file')?.focus({ preventScroll: true });
}

function cancelImport() {
  importChoice = null;
  renderSheet();
  focusImport();
  setBackupStatus('Import cancelled. Nothing changed.');
}

/** Write the chosen import: Merge keeps stored copies and settings (1.5); Replace swaps everything (1.6). */
async function applyImport(mode) {
  if (!importChoice) return;
  let backupMod;
  let arcadeMod;
  try {
    [backupMod, arcadeMod] = await Promise.all([backupLoader.load(), settingsLoader.load()]);
  } catch {
    setBackupStatus("Couldn't load backup tools while offline. Reconnect and try again.", true);
    return;
  }
  if (!importChoice) return;
  const incoming = importChoice.value;
  const before = { reminders: reminders.length, pages: pages.length };
  importChoice = null;
  cancelPageSave(); // the writes below cover pages
  dismissUndo(); // an older Undo would silently revert the import
  let message;
  if (mode === 'replace') {
    const next = backupMod.importReplace(incoming);
    reminders = migrate(next.reminders).list;
    pages = next.pages;
    settings = importedSettings(next.settings, arcadeMod.normalizeBestScores);
    hiddenUntil = {};
    refusedId = null;
    message = `The backup rises. ${reminders.length} ${reminders.length === 1 ? 'ghost' : 'ghosts'} restored.`;
  } else {
    const next = backupMod.importMerge({ reminders, pages }, { reminders: migrate(incoming.reminders).list, pages: incoming.pages });
    reminders = next.reminders;
    pages = next.pages;
    const added = reminders.length - before.reminders + pages.length - before.pages;
    message = added ? `${added} new ${added === 1 ? 'spirit creeps' : 'spirits creep'} in. Yours stay put.`
      : 'Every ghost in that file already haunts you.';
  }
  // Save all three, then show the banner once if any write failed (7.6).
  invalidateActiveIndex();
  const saved = [saveReminders(reminders), savePages(pages), mode === 'replace' ? saveSettings(settings) : true];
  checked(saved.every(Boolean));
  if (openPageId && !pages.some((p) => p.id === openPageId)) openPageId = null;
  render(); // re-applies Gentle_Mode, sound and volume from the imported settings
  focusImport();
  showToast(message);
}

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
  cancelPageSave(); // persistPages below writes the restored pages
  persist();
  persistPages();
  if (openPageId && !pages.some((p) => p.id === openPageId)) openPageId = null;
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
const done = () => reminders.filter((r) => r.status === 'done').sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));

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

function graveyardView() {
  const list = done();
  const s = graveyardStats(reminders);
  return `<section class="scene graveyard-scene" aria-labelledby="view-title">
    <img class="scene-art" src="/art/graveyard.jpg" alt="">
    <div class="scene-copy"><h1 id="view-title" tabindex="-1">Graveyard</h1>
      <p>Where finished reminders rest.</p></div>
  </section>
  <section class="content-section" aria-labelledby="banished-title">
    <div class="section-heading"><h2 id="banished-title">Banished ghosts</h2></div>
    <dl class="stats">
      <div><dt>Banished</dt><dd>${s.banished}</dd></div>
      <div><dt>On time</dt><dd>${s.onTime}</dd></div>
      <div><dt>Longest snooze streak</dt><dd>${s.longestSnooze}</dd></div>
    </dl>
    ${list.length
      ? `<div class="tombs">${list.map((r) => `<article class="tomb">
          ${tombstoneSvg()}<h3>${esc(r.title)}</h3>
          <p class="dim">Banished on ${formatBanishedDate(r.completedAt)}</p>
          <p class="epitaph">${esc(epitaph(r.snoozeCount))}</p>
          <div class="tomb-actions">
            <button class="btn small" data-action="resurrect" data-id="${esc(r.id)}" aria-label="Resurrect ${esc(r.title)}">Resurrect</button>
            <button class="btn small danger" data-action="delete-tomb" data-id="${esc(r.id)}" aria-label="Delete ${esc(r.title)}">Delete</button>
          </div></article>`).join('')}</div>`
      : `<p class="empty">No tombstones yet. Exorcise a ghost and it will rest here.</p>`}
  </section>`;
}

function renderCalendar() {
  const cal = calendarLoader.get();
  if (!cal) return routeFallbackView('calendar');
  const currentTime = now();
  const today = new Date(currentTime);
  const { year, month } = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
  const grid = cal.monthGrid(year, month);
  const gridKeys = new Set(grid.map(cal.dayKey));
  const todayKey = cal.dayKey(today);
  const activeDay = calActiveDay && gridKeys.has(calActiveDay)
    ? calActiveDay
    : gridKeys.has(todayKey)
      ? todayKey
      : cal.dayKey(new Date(year, month, 1));
  calActiveDay = activeDay;
  return cal.calendarView({
    reminders, now: currentTime, year, month, showBanished: !!settings.showBanished, expandedDay: calExpanded, activeDay, grid,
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
  const cal = calendarLoader.get();
  if (!cal) return false;
  const existing = app.querySelector(`.cal-day[data-day="${CSS.escape(day)}"]`);
  if (!existing) return false;
  const currentTime = now();
  const today = new Date(currentTime);
  const { year, month } = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
  const html = cal.calendarDayCell({
    reminders,
    now: currentTime,
    year,
    month,
    showBanished: !!settings.showBanished,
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
  const today = new Date(now());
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
  render();
  focusCalendarDay(nextKey);
}

/** Previous/Next step the shown month by `delta`; Today (delta null) returns to the current month (16.1). */
function moveCalendar(delta, focusSelector) {
  const cal = calendarLoader.get();
  if (!cal) return;
  const today = new Date(now());
  const base = calMonth ?? { year: today.getFullYear(), month: today.getMonth() };
  const d = delta === null ? today : new Date(base.year, base.month + delta, 1);
  calMonth = { year: d.getFullYear(), month: d.getMonth() };
  calExpanded = null;
  calActiveDay = delta === null ? cal.dayKey(today) : null;
  render();
  app.querySelector(focusSelector)?.focus({ preventScroll: true });
}

/** Empty-area selection of a Day_Cell dated today or later opens Summon for that day (16.4). */
function summonOnDay(key) {
  const cal = calendarLoader.get();
  if (!cal) return;
  const [y, m, d] = key.split('-').map(Number);
  const day = new Date(y, m - 1, d);
  if (!Number.isFinite(day.getTime()) || key < localDateStamp(now())) return;
  updateCalendarActiveDayInPlace(key);
  calActiveDay = key;
  editingId = 'new';
  summonType = null;
  summonDraft = null;
  summonAt = { day: key, dueAt: cal.newReminderTimeFor(day, now()) };
  summonBlock = null;
  formErrors = {};
  renderSheet();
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

function settingsView() {
  const arcade = settingsLoader.get();
  if (!arcade) return routeFallbackView('settings');
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  return `<div class="settings">
    <h1 id="view-title" tabindex="-1">Settings</h1>
    <section class="setting-group" aria-labelledby="preferences-title">
      <h2 id="preferences-title">Appearance &amp; alerts</h2>
      <div class="setting-panel">
        <label class="row"><span><strong>Gentle mode</strong><br><span class="dim">No flicker or jump scares. Sounds become a soft chime. ${reduceMotionMQ?.matches ? 'Your device asks for reduced motion, so it is on.' : ''}</span></span>
          ${settingSwitch('gentleMode')}</label>
        <label class="row"><span><strong>Sound effects</strong></span>
          ${settingSwitch('soundOn')}</label>
        <div class="row volume-row">
          <label for="master-volume"><strong>Master volume</strong>
            <output id="master-volume-value" for="master-volume">${settings.masterVolume}%</output></label>
          <input id="master-volume" type="range" min="0" max="100" step="10" value="${settings.masterVolume}" data-volume>
          <button class="btn small" data-action="test-sound">Test sound</button>
        </div>
        <label class="row"><span><strong>Ritual mode</strong><br><span class="dim">Play a quick game before a ghost is exorcised. Win or skip to finish it.</span></span>
          ${settingSwitch('ritualMode')}</label>
        <div class="row" role="radiogroup" aria-labelledby="ritual-game-label" aria-describedby="ritual-game-hint">
          <span><strong id="ritual-game-label">Ritual game</strong><br><span id="ritual-game-hint" class="dim">Played when Ritual mode is on. Bargains always use Banish.</span></span>
          <span class="choice-group">
            ${[['banish', 'Banish'], ['typing', 'Typing exorcism']].map(([value, label]) => `
              <label class="choice"><input type="radio" name="ritual-game" value="${value}" data-ritual-game
                ${(settings.ritualGame === 'typing' ? 'typing' : 'banish') === value ? 'checked' : ''}> ${label}</label>`).join('')}
          </span>
        </div>
        <label class="row"><span><strong>Haunted music</strong><br><span class="dim">Looping ambience. Off in Gentle mode.</span></span>
          ${settingSwitch('musicOn')}</label>
        <label class="row"><span><strong>Single-key shortcuts</strong><br><span class="dim">Press n to summon a ghost, or 1 to 9 in Banish.</span></span>
          ${settingSwitch('shortcutsOn')}</label>
        <div class="row"><span><strong>Notifications</strong><br><span class="dim">Status: ${perm}. They fire while the app is open.</span><br><span class="dim">Closed the app? Add a ghost to your calendar and it still finds you.</span></span>
          ${perm === 'default' ? '<button class="btn small" data-action="ask-notify">Allow</button>' : ''}</div>
        <label class="row"><span><strong>Keep undo notices open</strong><br><span class="dim">Undo notices stay on screen until you choose Undo, Dismiss, or press Escape.</span></span>
          ${settingSwitch('keepUndoOpen')}</label>
      </div>
    </section>
    <section class="setting-group" aria-labelledby="arcade-title">
      <h2 id="arcade-title">Haunted Arcade</h2>
      <div class="setting-panel">
        <p class="row arcade-intro dim">Practice games. No ghost is harmed, and no reminder changes.</p>
        ${arcade.ARCADE_GAMES.map((g) => `
        <div class="row arcade-row"><span><strong>${esc(g.name)}</strong><br><span class="dim">${esc(g.blurb)}</span><br>
          <span class="arcade-best" id="arcade-best-${g.id}">${esc(arcade.bestLabel(g.id, settings.bestScores))}</span></span>
          <button type="button" class="btn small" id="arcade-play-${g.id}" data-action="arcade-play" data-game="${g.id}"
            aria-label="Play ${esc(g.name)}" aria-describedby="arcade-best-${g.id}">Play</button></div>`).join('')}
      </div>
    </section>
    <section class="setting-group" aria-labelledby="data-title">
      <h2 id="data-title">Local data</h2>
      <div class="setting-panel">
        <div class="row"><span><strong>Demo time travel</strong><br><span class="dim">Skip the clock forward to watch ghosts escalate. Offset: ${Math.round(timeOffset / 60000)} min.</span></span></div>
        <div class="tt">
          <button class="btn small" data-action="tt" data-ms="${10 * 60000}">+10 min</button>
          <button class="btn small" data-action="tt" data-ms="${HOUR}">+1 hour</button>
          <button class="btn small" data-action="tt" data-ms="${12 * HOUR}">+12 hours</button>
          <button class="btn small" data-action="tt" data-ms="${24 * HOUR}">+1 day</button>
          <button class="btn small ghosty" data-action="tt" data-ms="0">Reset</button>
        </div>
        <div class="row backup-row"><span><strong>Backup</strong><br><span class="dim" id="backup-hint">Save every ghost, page and setting to a file, or bring a backup back.</span></span>
          <span class="backup-actions">
            <button class="btn small" data-action="export-backup">Export</button>
            <label class="btn small file-btn">Import<input id="backup-file" class="file-input" type="file"
              accept=".json,application/json" aria-describedby="backup-hint backup-status" data-backup-file></label>
          </span></div>
        <p id="backup-status" class="backup-status${backupStatus.error ? ' err' : ''}" role="status" aria-live="polite">${esc(backupStatus.text)}</p>
        <div class="row"><span><strong>Clear all data</strong><br><span class="dim">Deletes every ghost, tombstone and setting.</span></span>
          <button class="btn small danger" data-action="clear">Clear</button></div>
      </div>
    </section>
  </div>`;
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

/** Merge or Replace choice for a validated Backup_File, asked before anything is written (1.4). */
function importDialog() {
  if (!importChoice) return '';
  const { value, fileName } = importChoice;
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return `<div class="scrim" data-action="import-cancel"></div>
  <div class="sheet import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title" aria-describedby="import-desc">
    <h2 id="import-title">Let these ghosts in?</h2>
    <div id="import-desc">
      <p><strong class="import-file">${esc(fileName)}</strong> holds ${count(value.reminders.length, 'reminder', 'reminders')}
        and ${count(value.pages.length, 'page', 'pages')}.</p>
      <p class="dim"><strong>Merge</strong> adds the ones you don't have and keeps your copies and settings.
        <strong>Replace</strong> swaps all your reminders, pages and settings for the file's.</p>
    </div>
    <div class="form-actions">
      <button type="button" class="btn danger" data-action="import-apply" data-mode="replace">Replace</button>
      <button type="button" class="btn ghosty" data-action="import-cancel">Cancel</button>
      <button type="button" class="btn primary" data-action="import-apply" data-mode="merge">Merge</button>
    </div>
  </div>`;
}

/** The reminder the overlay is showing right now, or null (used for the 17.12 replays). */
function overlayReminder() {
  if (!app.querySelector('.overlay')) return null;
  const id = app.querySelector('.overlay [data-action=exorcise]')?.dataset.id;
  return reminders.find((r) => r.id === id && r.status === 'active') ?? null;
}

function overlay(overdue, currentTime = now()) {
  if (!overdue?.length || editingId || importChoice) return '';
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

function onboarding() {
  return `<main class="onboard">
    <img class="onboard-art" src="/art/threshold.jpg" alt="" fetchpriority="high">
    <div class="onboard-content">
      ${brand()}
      <h1 id="ob-title">You said you’d do it later…</h1>
      <p>Every reminder becomes a ghost. As the deadline gets closer, the haunting gets stronger.</p>
      <div class="ob-actions">
        <button class="btn primary" data-action="ob-start">Enter the house <span aria-hidden="true">→</span></button>
        ${'Notification' in window ? '<button class="btn ghosty" data-action="ob-notify">Allow notifications &amp; enter</button>' : ''}
        <label class="row"><span>Gentle mode <span class="dim">(no flicker or sound)</span></span>
          <input class="switch" type="checkbox" role="switch" id="ob-gentle"
            ${gentle() ? 'checked' : ''} ${reduceMotionMQ?.matches ? 'disabled' : ''}></label>
      </div>
    </div>
  </main>`;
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
  const page = view === 'pages' ? openPage() : null;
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
  if (view === 'calendar') return renderCalendar();
  if (view === 'board') {
    const board = boardLoader.get();
    return board ? board.boardView({ reminders, now: currentTime, openMenu: boardMenuId }) : routeFallbackView('board');
  }
  if (view === 'pages') {
    const pg = pagesLoader.get();
    return pg ? pg.pagesView({ pages, openPageId, expanded: pageTreeOpen, reminders, now: currentTime }) : routeFallbackView('pages');
  }
  if (view === 'graveyard') {
    return graveyardLoader.get() ? graveyardView() : routeFallbackView('graveyard');
  }
  return settingsView();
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
  appFrameEl.inert = Boolean(editingId || importChoice || overlayRootEl?.firstElementChild);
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
  sheetRootEl.innerHTML = `${sheet()}${importDialog()}`;
  if (editingId || importChoice) {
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
  else if (importChoice) sheetRootEl.querySelector('.import-dialog [data-mode="merge"]')?.focus();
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

function render(tickPass = null) {
  const currentTime = now();
  const pass = tickPass ?? computeRenderPass(currentTime);
  applyPreferences(pass.maxLevel);
  syncTitle();
  if (!settings.onboarded) {
    cardVisibility.disconnect();
    disconnectMobileNavObserver();
    app.innerHTML = onboarding();
    appFrameEl = null;
    mainContentEl = null;
    sheetRootEl = null;
    overlayRootEl = null;
    dueNodes = [];
    todayEl = null;
    hasOverlay = false;
    lastDateBounds = null;
    tickScheduler?.reschedule();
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
  sheetRootEl.innerHTML = `${sheet()}${importDialog()}`;
  overlayRootEl.innerHTML = haunting;
  syncAppFrameInert();
  refreshDueNodes();
  if (editingId) sheetRootEl.querySelector('#summon-form input[name=title]')?.focus();
  if (importChoice) sheetRootEl.querySelector('.import-dialog [data-mode="merge"]')?.focus();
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
  flushPageSave();
  const token = ++navToken;
  cancelSearchDebounce();
  view = next;
  openPageId = null; // the Pages tab always opens on the page list
  boardMenuId = null;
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

/** Settings "Test sound": the Time_Stage 3 cue at full haunt and the current Master_Volume (17.7). */
function testSound() {
  // The engine swaps this for the soft chime while Gentle_Mode is on (17.6).
  sounds.playCue({ clips: [...STAGE_CLIPS[3]], volume: cueVolume(3, 3, settings.masterVolume) });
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
  if (settings.onboarded && !editingId && !importChoice && !exorcising && !gaming && !composing && !boardDragging
    && (stateChanged || overlayChanged)) {
    const needsMain = stateChanged && viewNeedsReminderTick({
      view,
      openPage: view === 'pages' ? openPage() : null,
      activeIndex: idx,
    });
    if (needsMain) {
      // A haunt change must still reach the screen while a page is being edited, so keep the caret (13.8).
      const focus = editorFocus();
      const onBoard = boardFocus();
      const onHome = homeFocus();
      render(pass);
      if (!app.querySelector('.overlay')) {
        if (focus) restoreEditorFocus(focus);
        else if (onBoard) restoreBoardFocus(onBoard);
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
  if (created && summonBlock) linkGhostBlock(summonBlock, created.id);
  closeSheet({ rerenderMain: true });
}

/**
 * Summon as ghost saved (23.2): the to-do block becomes a Ghost_Block linked to the new reminder.
 * A block that was deleted or changed kind while the form was open is left alone.
 */
function linkGhostBlock({ pageId, blockId }, reminderId) {
  const pg = pagesLoader.get();
  if (!pg) return;
  const page = pages.find((p) => p.id === pageId);
  if (!page?.blocks.some((b) => b.id === blockId && b.kind === 'todo')) return;
  cancelPageSave(); // persistPages below writes every pending edit too
  const next = { ...page, blocks: pg.toGhostBlock(page.blocks, blockId, reminderId), updatedAt: new Date(now()).toISOString() };
  pages = pages.map((p) => (p.id === pageId ? next : p));
  persistPages();
  announce('The to-do rose as a ghost.');
}

/** Summon as ghost (23.2): opens the Summon form titled with the to-do text. Cancel changes nothing. */
function summonFromBlock(blockId) {
  const page = openPage();
  const block = page?.blocks.find((b) => b.id === blockId && b.kind === 'todo');
  if (!block) return;
  flushPageSave();
  editingId = 'new';
  summonType = null;
  summonDraft = null;
  summonAt = null;
  summonBlock = { pageId: page.id, blockId, title: (block.text ?? '').trim().slice(0, 80) };
  formErrors = {};
  renderSheet();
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
    const ghost = TYPES[reminder.type]?.ghost ?? 'the ghost';
    const game = choice === 'typing'
      ? gamesMod.playTyping({
        title: reminder.title,
        heading: title ?? `Exorcise ${ghost}`,
        gentle: gentle(),
        sound: gameSound,
      })
      : gamesMod.playBanish({
        hauntLevel: hauntLevel(reminder, now()),
        gentle: gentle(),
        seed: Date.now(),
        sound: gameSound,
        title: title ?? `Banish ${ghost}`,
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

/**
 * Haunted_Arcade practice game (23.1). Uses practice thresholds and never touches a reminder.
 * A practice win that beats the stored best is saved to settings.bestScores and announced.
 */
async function runArcadeGame(game) {
  if (gaming || exorcising) return;
  gaming = true;
  let outcome = { result: 'skip', score: 0 };
  let gamesMod;
  try {
    try {
      gamesMod = await gamesLoader.load();
    } catch {
      showToast("Couldn't load the mini-game while offline. Reconnect and try again.");
      return;
    }
    if (!gamesMod.ARCADE_GAMES.some((g) => g.id === game)) return;
    const opts = { gentle: gentle(), sound: gameSound };
    const play = game === 'typing'
      ? gamesMod.playTyping({ ...opts, practice: true, heading: 'Practice the incantation' })
      : game === 'memory'
        ? gamesMod.playMemory({ ...opts, seed: Date.now(), title: 'Match the ghosts' })
        : gamesMod.playBanish({ ...opts, practice: true, seed: Date.now(), title: 'Banish practice', shortcutsOn: settings.shortcutsOn });
    app.inert = true; // after the dialog took focus, so the Play button is remembered as opener
    outcome = await play;
  } finally {
    app.inert = false;
    gaming = false;
  }
  let isNew = false;
  if (outcome.result === 'win') {
    const next = gamesMod.recordBest(settings.bestScores, game, outcome.score);
    isNew = next.isNew;
    if (isNew) {
      settings = { ...settings, bestScores: next.bestScores };
      persistSettings();
    }
  }
  settleAfterGame(`#arcade-play-${game}`);
  if (isNew) {
    const unit = gamesMod.ARCADE_GAMES.find((g) => g.id === game).unit;
    announce(`New best! ${outcome.score} ${game === 'memory' && outcome.score === 1 ? 'turn' : unit}.`);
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

/* -------------------------------- board -------------------------------- */

/**
 * One Board move, shared by drag and drop and the Move to menu (15.3–15.5).
 * Banished runs the Exorcise flow, so Ritual_Mode and the Undo_Toast apply (15.4).
 * Summoned <-> Haunting only changes progress through setProgress (15.3, 15.7). It shows no
 * Undo_Toast: the move is not destructive, moving back undoes it, and a toast here would replace
 * a pending Exorcise Undo. Snooze state is untouched, so a move never adds anger.
 */
function moveBoardCard(id, to) {
  const board = boardLoader.get();
  if (!board) return;
  const r = reminders.find((x) => x.id === id && x.status === 'active');
  if (!r || !board.COLUMNS.includes(to)) return;
  const from = board.columnOf(r, now());
  boardMenuId = null;
  if (to === from) return;
  if (to === 'Banished') {
    app.querySelectorAll('[data-action="board-menu"][aria-expanded="true"]').forEach((button) => {
      toggleDisclosure(button, { open: false, root: app });
    });
    doExorcise(id);
    return;
  }
  reminders = board.setProgress(reminders, id, to === 'Haunting' ? 'doing' : 'todo');
  invalidateActiveIndex();
  persist();
  render();
  if (!editingId && !app.querySelector('.overlay')) {
    app.querySelector(`.board-card[data-id="${CSS.escape(id)}"] [data-action=board-menu]`)?.focus({ preventScroll: true });
  }
  announce(`Moved “${r.title}” to ${to}.`);
}

/** Which Board control has focus, so a timed re-render can put it back. */
function boardFocus() {
  const el = document.activeElement;
  if (view !== 'board' || !el || !app.contains(el) || !el.dataset?.action) return null;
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

/* ------------------------------ grimoire ------------------------------ */

// Typing never re-renders the editor: input events write straight into `pages` and a debounced
// save follows. Only structural edits (insert, delete, move, prefix conversion) re-render, and they
// put the caret back explicitly. 13.8 asks for a save within 1 s of the last keystroke.
const PAGE_SAVE_MS = 500;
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
  setPageStatus(persistPages() ? 'Saved' : 'Not saved');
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

let openPageIndex = -1;
let openPageCachePages = null;
let openPageCacheId = null;

function findOpenPageIndex() {
  if (!openPageId) {
    openPageIndex = -1;
    openPageCachePages = pages;
    openPageCacheId = null;
    return -1;
  }
  if (
    openPageCachePages === pages
    && openPageCacheId === openPageId
    && openPageIndex >= 0
    && openPageIndex < pages.length
    && pages[openPageIndex]?.id === openPageId
  ) {
    return openPageIndex;
  }
  openPageIndex = pages.findIndex((p) => p.id === openPageId);
  openPageCachePages = pages;
  openPageCacheId = openPageId;
  return openPageIndex;
}

const openPage = () => {
  const idx = findOpenPageIndex();
  return idx === -1 ? null : pages[idx];
};

let openBlockPage = null;
let openBlockId = null;
let openBlockIndex = -1;

function findOpenBlockIndex(page, id) {
  if (
    openBlockPage === page
    && openBlockId === id
    && openBlockIndex >= 0
    && openBlockIndex < page.blocks.length
    && page.blocks[openBlockIndex]?.id === id
  ) {
    return openBlockIndex;
  }
  openBlockIndex = page.blocks.findIndex((b) => b.id === id);
  openBlockPage = page;
  openBlockId = id;
  return openBlockIndex;
}

/**
 * Replaces the open page with `change(page)` in O(1) and schedules a save. updatedAt uses the app clock
 * now(), which follows demo time travel, so it stays consistent with createdAt from newPage(now()).
 */
function updateOpenPage(change) {
  const idx = findOpenPageIndex();
  if (idx === -1) return null;
  const page = pages[idx];
  const next = { ...change(page), updatedAt: new Date(now()).toISOString() };
  pages[idx] = next;
  schedulePageSave();
  return next;
}

/** Updates a single block on the open page directly in O(1) without cloning `pages` or `blocks`. */
function updateOpenBlockDirect(id, mutate) {
  const page = openPage();
  if (!page) return null;
  const bIdx = findOpenBlockIndex(page, id);
  if (bIdx === -1) return null;
  const block = page.blocks[bIdx];
  mutate(block, page, bIdx);
  page.updatedAt = new Date(now()).toISOString();
  schedulePageSave();
  return { page, block, index: bIdx };
}

const newTextBlock = (text = '') => ({ id: newId(), kind: 'text', text });
const blockText = (el) => el.textContent.replace(/\u00a0/g, ' ').replace(/[\r\n]+/g, ' ');
const blockEl = (id) => app.querySelector(`.pg-blocks [data-block="${CSS.escape(id)}"]:is(.pg-text, .pg-solid)`);
const blockRowEl = (blocksEl, id) =>
  blocksEl.querySelector(`:scope > .pg-block[data-block-id="${CSS.escape(id)}"]`);

function getMountedBlocksEl() {
  if (!openPageId) return null;
  const editor = app.querySelector('.pg-editor');
  if (!editor || editor.dataset.page !== openPageId) return null;
  return editor.querySelector('.pg-blocks');
}

function syncBlockOnlyAttr(blocksEl, count) {
  if (count === 1) {
    const sole = blocksEl.querySelector('.pg-text');
    if (sole) sole.setAttribute('data-only', '1');
    return;
  }
  for (const el of blocksEl.querySelectorAll('.pg-text[data-only]')) {
    el.removeAttribute('data-only');
  }
}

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
  render();
  if (editingId || app.querySelector('.overlay')) return;
  focus();
}

/**
 * Apply a surgical DOM patch inside `.pg-blocks` for the open page, falling back to full `render()`
 * if the editor or target row is not mounted. Skips `focus` when a dialog or overlay is active.
 */
function patchPageBlocks(patch, focus) {
  const blocksEl = getMountedBlocksEl();
  if (!blocksEl || patch(blocksEl) === false) {
    renderPage(focus);
    return;
  }
  if (editingId || app.querySelector('.overlay')) return;
  focus?.();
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
  const pg = pagesLoader.get();
  if (!pg) return;
  const text = blockText(el);
  let converted = null;
  const updated = updateOpenBlockDirect(id, (block, page, bIdx) => {
    block.text = text;
    if (composing || block.kind !== 'text') return;
    const next = pg.convertPrefix(block);
    if (next.kind !== block.kind) {
      converted = next;
      page.blocks[bIdx] = next;
    }
  });
  if (!updated || !converted) return;
  const { page, index } = updated;
  const caret = caretRange(el);
  if (converted.kind !== 'divider') {
    const removed = text.length - converted.text.length;
    patchPageBlocks((blocksEl) => {
      const row = blockRowEl(blocksEl, id);
      if (!row) return false;
      row.outerHTML = pg.blockRow(converted, { only: page.blocks.length === 1 });
    }, () => focusBlock(id, Math.max(0, (caret?.end ?? removed) - removed)));
    return;
  }
  // A divider holds no text, so the caret moves on: to the next block, or a new one at the end.
  let nextId = page.blocks[index + 1]?.id;
  let fresh = null;
  if (!nextId) {
    fresh = newTextBlock();
    nextId = fresh.id;
    page.blocks = pg.insertBlockAfter(page.blocks, index, fresh);
  }
  patchPageBlocks((blocksEl) => {
    const row = blockRowEl(blocksEl, id);
    if (!row) return false;
    row.outerHTML = pg.blockRow(converted, { only: false });
    if (fresh) {
      const dividerRow = blockRowEl(blocksEl, id);
      if (!dividerRow) return false;
      dividerRow.insertAdjacentHTML('afterend', pg.blockRow(fresh, { only: false }));
      syncBlockOnlyAttr(blocksEl, page.blocks.length);
    }
  }, () => focusBlock(nextId, 0));
}

/** Removes a block (not the last one left) and focuses the end of the previous block (13.5). */
function removeBlock(id) {
  const pg = pagesLoader.get();
  if (!pg) return;
  const page = openPage();
  if (!page) return;
  const index = findOpenBlockIndex(page, id);
  if (index === -1) return;
  const removedBlock = page.blocks[index];
  if (page.blocks.length === 1) {
    // The page keeps one block: clearing it is the closest thing to deleting it.
    const cleared = { id, kind: 'text', text: '' };
    updateOpenPage((p) => ({ ...p, blocks: [cleared] }));
    patchPageBlocks((blocksEl) => {
      const row = blockRowEl(blocksEl, id);
      if (!row) return false;
      row.outerHTML = pg.blockRow(cleared, { only: true });
      if (removedBlock.kind === 'ghost') refreshDueNodes();
    }, () => focusBlock(id, 0));
    return;
  }
  const target = index > 0 ? page.blocks[index - 1].id : page.blocks[1].id;
  const nextPage = updateOpenPage((p) => ({ ...p, blocks: pg.deleteBlock(p.blocks, id) }));
  patchPageBlocks((blocksEl) => {
    const row = blockRowEl(blocksEl, id);
    if (!row) return false;
    row.remove();
    if (nextPage && nextPage.blocks.length === 1) syncBlockOnlyAttr(blocksEl, 1);
    if (removedBlock.kind === 'ghost') refreshDueNodes();
  }, () => focusBlock(target, index > 0 ? Infinity : 0));
}

/** Move up/down (13.7). `refocus` puts focus back on the moved block or the pressed control. */
function shiftBlock(id, dir, refocus) {
  const pg = pagesLoader.get();
  if (!pg) return;
  if (dir !== 'up' && dir !== 'down') return;
  const page = openPage();
  if (!page) return;
  const i = findOpenBlockIndex(page, id);
  if (i === -1) return;
  const j = dir === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= page.blocks.length) return; // already at the edge
  const neighborId = page.blocks[j].id;
  const blocks = pg.moveBlock(page.blocks, id, dir);
  updateOpenPage((p) => ({ ...p, blocks }));
  patchPageBlocks((blocksEl) => {
    const row = blockRowEl(blocksEl, id);
    const neighbor = blockRowEl(blocksEl, neighborId);
    if (!row || !neighbor) return false;
    if (dir === 'up') blocksEl.insertBefore(row, neighbor);
    else neighbor.after(row);
  }, refocus);
  announce(`Block moved ${dir}.`);
}

/** Enter in a text block: split at the caret; at the end this inserts an empty text block (13.4). */
function splitBlock(el) {
  const pg = pagesLoader.get();
  if (!pg) return;
  const id = el.dataset.block;
  const text = blockText(el);
  const caret = caretRange(el) ?? { start: text.length, end: text.length };
  const headText = text.slice(0, caret.start);
  const fresh = newTextBlock(text.slice(caret.end));
  let headBlock = null;
  const page = updateOpenPage((p) => {
    const index = findOpenBlockIndex(p, id);
    if (index === -1) return { ...p, blocks: pg.insertBlockAfter(p.blocks, -1, fresh) };
    headBlock = { ...p.blocks[index], text: headText };
    const nextBlocks = pg.insertBlockAfter(p.blocks, index, fresh);
    nextBlocks[index] = headBlock;
    return { ...p, blocks: nextBlocks };
  });
  if (!page) return;
  patchPageBlocks((blocksEl) => {
    const row = blockRowEl(blocksEl, id);
    if (!row) return false;
    const textEl = row.querySelector('.pg-text');
    if (textEl) textEl.textContent = headText;
    if (headBlock?.kind === 'todo') {
      const summonBtn = row.querySelector('.pg-summon');
      if (summonBtn) {
        summonBtn.setAttribute('aria-label', `Summon as ghost${headText ? `: ${headText}` : ''}`);
      }
    }
    row.insertAdjacentHTML('afterend', pg.blockRow(fresh, { only: false }));
    syncBlockOnlyAttr(blocksEl, page.blocks.length);
  }, () => focusBlock(fresh.id, 0));
}

function insertTextBlockAfter(id) {
  const pg = pagesLoader.get();
  if (!pg) return;
  const fresh = newTextBlock();
  let insertIndex = -1;
  const page = updateOpenPage((p) => {
    insertIndex = id == null ? -1 : p.blocks.findIndex((b) => b.id === id);
    return { ...p, blocks: pg.insertBlockAfter(p.blocks, insertIndex, fresh) };
  });
  if (!page) return;
  patchPageBlocks((blocksEl) => {
    const html = pg.blockRow(fresh, { only: page.blocks.length === 1 });
    if (insertIndex === -1) {
      blocksEl.insertAdjacentHTML('afterbegin', html);
    } else {
      const row = blockRowEl(blocksEl, id);
      if (!row) return false;
      row.insertAdjacentHTML('afterend', html);
    }
    syncBlockOnlyAttr(blocksEl, page.blocks.length);
  }, () => focusBlock(fresh.id, 0));
}

/** Title must be 1–120 characters (13.2). Returns the trimmed value, or null while invalid. */
function checkTitle(input) {
  const maxLen = pagesLoader.get()?.TITLE_MAX ?? 120;
  const value = input.value.trim();
  const ok = value.length >= 1 && value.length <= maxLen;
  if (ok) input.removeAttribute('aria-invalid');
  else input.setAttribute('aria-invalid', 'true');
  const error = app.querySelector('#pg-title-error');
  if (error) error.hidden = ok;
  return ok ? value : null;
}

/** Where the caret is in the editor, so a timed re-render can put it back. */
function editorFocus() {
  const el = document.activeElement;
  if (view !== 'pages' || !el || !app.contains(el)) return null;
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
  const pg = pagesLoader.get();
  if (!pg) return;
  const page = pg.newPage(now(), newId());
  pages = [...pages, page];
  persistPages();
  openPageId = page.id;
  render();
  if (editingId || app.querySelector('.overlay')) return;
  const title = app.querySelector('#pg-title');
  title?.focus({ preventScroll: true });
  title?.select();
}

function openGrimoirePage(id) {
  if (!pages.some((p) => p.id === id)) return;
  flushPageSave();
  openPageId = id;
  render();
  if (editingId || app.querySelector('.overlay')) return;
  window.scrollTo(0, 0);
  app.querySelector('#view-title')?.focus({ preventScroll: true });
}

/** Add sub-page (14.1): a child of the open page, which then lists it under Sub-pages. */
function newGrimoireSubPage() {
  const pg = pagesLoader.get();
  if (!pg) return;
  const parent = openPage();
  if (!parent) return;
  flushPageSave();
  const page = pg.newPage(now(), newId(), parent.id);
  pages = [...pages, page];
  persistPages();
  pageTreeOpen.add(parent.id);
  openPageId = page.id;
  render();
  if (editingId || app.querySelector('.overlay')) return;
  window.scrollTo(0, 0);
  const title = app.querySelector('#pg-title');
  title?.focus({ preventScroll: true });
  title?.select();
  announce(`Sub-page added under “${parent.title}”.`);
}

/** Shows or hides the sub-pages of one Page_Tree row (14.2) in place without rebuilding the tree. */
function togglePageTree(id) {
  const pg = pagesLoader.get();
  if (!pg || !pages.some((p) => p.id === id)) return;
  if (pageTreeOpen.has(id)) pageTreeOpen.delete(id);
  else pageTreeOpen.add(id);
  const btn = app.querySelector(`[data-action="pg-toggle"][data-page="${CSS.escape(id)}"]`);
  const sub = pg.pageTreeSublist(pages, id, pageTreeOpen);
  if (!btn || !sub) {
    render();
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
  const pg = pagesLoader.get();
  if (!pg) return;
  const page = openPage();
  if (!page) return;
  const target = select.value === '' ? null : select.value;
  if ((page.parentId ?? null) === target) return;
  const error = app.querySelector('#pg-move-error');
  if (!pg.canMovePage(pages, page.id, target)) {
    select.value = page.parentId ?? '';
    const msg = 'A page cannot hide inside itself.';
    if (error) { error.textContent = msg; error.hidden = false; }
    announce(msg);
    return;
  }
  cancelPageSave(); // persistPages below writes every pending edit too
  pages = pg.movePage(pages, page.id, target, now());
  persistPages();
  if (target) pageTreeOpen.add(target);
  render();
  if (editingId || app.querySelector('.overlay')) return;
  app.querySelector('#pg-parent')?.focus({ preventScroll: true });
  const parent = target && pages.find((p) => p.id === target);
  announce(parent ? `Moved under “${parent.title}”.` : 'Moved to the top level.');
}

function closeGrimoirePage() {
  const pg = pagesLoader.get();
  const id = openPageId;
  flushPageSave();
  // Expand the ancestors so focus can return to this page's row in the tree.
  if (id && pg) pg.breadcrumb(pages, id).slice(0, -1).forEach((p) => pageTreeOpen.add(p.id));
  openPageId = null;
  render();
  if (editingId || app.querySelector('.overlay')) return;
  (app.querySelector(`.pg-item[data-page="${CSS.escape(id ?? '')}"]`) ?? app.querySelector('#view-title'))
    ?.focus({ preventScroll: true });
}

/** Delete page: the page and every descendant go, with an Undo_Toast (13.12, 4.1, 4.2). */
function deleteGrimoirePage() {
  const pg = pagesLoader.get();
  if (!pg) return;
  const page = openPage();
  if (!page) return;
  cancelPageSave(); // the save inside the action writes every pending edit too
  const doomed = new Set([page.id, ...pg.descendants(pages, page.id)]);
  withUndo(`Deleted “${page.title}”.`, () => {
    pages = pages.filter((p) => !doomed.has(p.id));
    persistPages();
  });
  openPageId = null;
  render();
  if (!editingId && !app.querySelector('.overlay')) app.querySelector('#view-title')?.focus({ preventScroll: true });
}

app.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.closest?.('.pg-editor')) return;
  if (el.matches('.pg-text')) onBlockInput(el);
  else if (el.id === 'pg-title') {
    const title = checkTitle(el);
    if (title !== null) {
      updateOpenPage((p) => ({ ...p, title }));
      syncTitle();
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
    updateOpenBlockDirect(id, (b) => { b.checked = el.checked; });
    el.closest('.pg-block')?.classList.toggle('is-checked', el.checked);
  } else if (el.name === 'pg-icon' && pagesLoader.get()?.PAGE_ICONS.includes(el.value)) {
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
    const restored = openPage()?.title ?? pagesLoader.get()?.DEFAULT_PAGE_TITLE ?? 'Untitled grimoire';
    el.value = restored; // an empty title reverts to the last valid one
    checkTitle(el);
    syncTitle();
    const heading = app.querySelector('#view-title');
    if (heading) heading.textContent = restored;
  }
  flushPageSave();
});

// Never lose the last keystrokes when the tab closes or goes to the background.
window.addEventListener('pagehide', flushPageSave);
window.addEventListener('beforeunload', flushPageSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushPageSave(); });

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
      showView(view);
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
      editingId = 'new';
      summonType = Object.hasOwn(TYPES, el.dataset.type) ? el.dataset.type : null;
      summonDraft = null;
      summonAt = null;
      summonBlock = null;
      formErrors = {};
      renderSheet();
      break;
    case 'resurrect': {
      // Opens the Summon form for a NEW reminder pre-filled from the tombstone (4.3).
      const tomb = reminders.find((r) => r.id === id && r.status === 'done');
      if (!tomb) break;
      editingId = 'new';
      summonType = null;
      summonDraft = { ...resurrectDraft(tomb, now()), fromId: tomb.id };
      summonAt = null;
      summonBlock = null;
      formErrors = {};
      renderSheet();
      break;
    }
    case 'delete-tomb': {
      const tomb = reminders.find((r) => r.id === id && r.status === 'done');
      if (!tomb || !confirm(`Delete the tombstone “${tomb.title}” for good?`)) break;
      withUndo(`Deleted “${tomb.title}”.`, () => {
        reminders = reminders.filter((r) => r.id !== id);
        invalidateActiveIndex();
        persist();
      });
      render();
      app.querySelector('#view-title')?.focus({ preventScroll: true });
      break;
    }
    // From the Calendar_View this is an edit, not a snooze: snoozeCount never changes (16.5).
    case 'edit': {
      if (!reminders.some((r) => r.id === id)) break;
      const calCell = el.closest?.('.cal-day[data-day]');
      if (calCell) {
        updateCalendarActiveDayInPlace(calCell.dataset.day);
        calActiveDay = calCell.dataset.day;
      }
      editingId = id; summonDraft = null; summonAt = null; summonBlock = null; formErrors = {}; renderSheet(); break;
    }
    case 'add-calendar': exportToCalendar(id); break;
    case 'cal-day': summonOnDay(el.dataset.day); break;
    case 'cal-prev': moveCalendar(-1, '[data-action="cal-prev"]'); break;
    case 'cal-next': moveCalendar(1, '[data-action="cal-next"]'); break;
    case 'cal-today': moveCalendar(null, '[data-action="cal-today"]'); break;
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
      if (!patchCalendarDayCell(day)) render();
      app.querySelector(`.cal-more[data-day="${CSS.escape(day)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'close-sheet': closeSheet(); break;
    case 'pg-new': newGrimoirePage(); break;
    case 'pg-open': openGrimoirePage(el.dataset.page); break;
    case 'pg-back': closeGrimoirePage(); break;
    case 'pg-new-sub': newGrimoireSubPage(); break;
    case 'pg-toggle': togglePageTree(el.dataset.page); break;
    case 'pg-delete': deleteGrimoirePage(); break;
    case 'pg-move': {
      const { block, dir } = el.dataset;
      shiftBlock(block, dir, () => app.querySelector(
        `[data-action="pg-move"][data-dir="${dir}"][data-block="${CSS.escape(block)}"]`)?.focus({ preventScroll: true }));
      break;
    }
    case 'pg-del-block': removeBlock(el.dataset.block); break;
    case 'pg-summon': summonFromBlock(el.dataset.block); break;
    case 'pg-add-block': {
      // An unknown id makes insertTextBlockAfter start the list, so an empty page still gets a block.
      insertTextBlockAfter(openPage()?.blocks.at(-1)?.id ?? null);
      break;
    }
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
    case 'board-menu': {
      // Toggle in place (no render) so focus stays on the button; one menu open at a time.
      const opening = boardMenuId !== id;
      app.querySelectorAll('[data-action="board-menu"][aria-expanded="true"]').forEach((button) => {
        toggleDisclosure(button, { open: false, root: app });
      });
      if (!opening) {
        boardMenuId = null;
        break;
      }
      const menuId = `bm-${id}`;
      let panel = document.getElementById(menuId);
      if (!panel) {
        const board = boardLoader.get();
        const r = board ? reminders.find((x) => x.id === id && x.status === 'active') : null;
        const col = r ? board.columnOf(r, now()) : null;
        if (!r || !col || col === 'Banished') {
          boardMenuId = null;
          break;
        }
        el.insertAdjacentHTML('afterend', board.moveMenuPanel(r, col, false));
        panel = document.getElementById(menuId);
      }
      if (!panel) {
        boardMenuId = null;
        break;
      }
      el.setAttribute('aria-controls', menuId);
      boardMenuId = id;
      toggleDisclosure(el, { open: true, root: app });
      break;
    }
    case 'board-move': moveBoardCard(id, el.dataset.to); break;
    case 'hide-overlay': doHideOverlay(id); break;
    case 'bargain': doBargain(id); break;
    case 'ask-notify': askNotify().then(render); break;
    case 'test-sound': testSound(); break;
    case 'arcade-play': runArcadeGame(el.dataset.game); break;
    case 'export-backup':
      exportBackup().then((ok) => {
        if (ok) setBackupStatus('Backup downloaded. Keep it somewhere the ghosts can find it.');
      });
      break;
    case 'import-apply': applyImport(el.dataset.mode === 'replace' ? 'replace' : 'merge'); break;
    case 'import-cancel': cancelImport(); break;
    case 'tt':
      timeOffset = el.dataset.ms === '0' ? 0 : timeOffset + Number(el.dataset.ms);
      invalidateActiveIndex();
      render();
      tick();
      tickScheduler?.reschedule();
      break;
    case 'clear':
      if (confirm('Clear all ghosts, tombstones and settings?')) {
        clearAll();
        dismissUndo();
        reminders = [];
        pages = [];
        settings = loadSettings();
        timeOffset = 0;
        invalidateActiveIndex();
        hiddenUntil = {};
        refusedId = null;
        importChoice = null;
        backupStatus = { text: '', error: false };
        calMonth = null;
        calExpanded = null;
        calActiveDay = null;
        cancelPageSave();
        cancelSearchDebounce();
        openPageId = null;
        boardMenuId = null;
        view = 'home';
        syncHash(true);
        render();
      }
      break;
    case 'ob-start':
    case 'ob-notify': {
      const gentleChoice = document.getElementById('ob-gentle');
      if (!gentleChoice.disabled) settings.gentleMode = gentleChoice.checked;
      settings.onboarded = true;
      persistSettings();
      tickScheduler?.reschedule();
      const go = () => {
        if (loaderForView(view) && !loaderForView(view).get()) {
          showView(view);
          return;
        }
        render();
        window.scrollTo(0, 0);
        if (!app.querySelector('.overlay')) app.querySelector('#view-title')?.focus({ preventScroll: true });
      };
      if (action === 'ob-notify') askNotify().then(go); else go();
      break;
    }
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

// Master_Volume slider: apply while dragging, save when released (17.7).
app.addEventListener('input', (e) => {
  if (!e.target.matches?.('[data-volume]')) return;
  const value = Math.min(100, Math.max(0, Math.round(Number(e.target.value) / 10) * 10));
  if (!Number.isFinite(value)) return;
  settings.masterVolume = value;
  configureSound();
  updateAmbience(); // ambience follows the slider immediately (18.1)
  const out = app.querySelector('#master-volume-value');
  if (out) out.textContent = `${value}%`;
});

app.addEventListener('change', (e) => {
  if (e.target.matches?.('[data-backup-file]')) {
    readBackupFile(e.target);
    return;
  }
  if (e.target.matches?.('[data-volume]')) {
    persistSettings();
    return;
  }
  if (e.target.matches?.('[data-ritual-game]')) { // 21.5: Ritual_Mode game choice
    if (!e.target.checked) return;
    settings.ritualGame = e.target.value === 'typing' ? 'typing' : 'banish';
    persistSettings();
    return;
  }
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

// Keyboard: ARIA grid navigation across Calendar days with roving tabindex.
app.addEventListener('keydown', (e) => {
  const cell = e.target.closest?.('.cal-day[data-day]');
  if (!cell || !cell.closest('.cal-grid')) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const cal = calendarLoader.get();
  if (!cal) return;
  const key = cell.dataset.day;
  let next = null;
  switch (e.key) {
    case 'ArrowLeft': next = cal.stepCalendarDay(key, -1); break;
    case 'ArrowRight': next = cal.stepCalendarDay(key, 1); break;
    case 'ArrowUp': next = cal.stepCalendarDay(key, -7); break;
    case 'ArrowDown': next = cal.stepCalendarDay(key, 7); break;
    case 'Home': next = cal.rowBoundaryDay(key, 'start'); break;
    case 'End': next = cal.rowBoundaryDay(key, 'end'); break;
    case 'PageUp': next = cal.shiftMonthDay(key, -1); break;
    case 'PageDown': next = cal.shiftMonthDay(key, 1); break;
    default: return;
  }
  e.preventDefault();
  moveCalendarActiveDay(next);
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
  if (e.key === 'Escape' && importChoice) {
    cancelImport();
    return;
  }
  if (e.key === 'Escape' && closeActiveDisclosureOnEscape(e, app, {
    selector: DISCLOSURE_TRIGGER_SELECTOR,
    onClose: ({ trigger }) => {
      if (trigger.dataset.action === 'board-menu') boardMenuId = null;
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
