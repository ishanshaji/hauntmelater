// Pure helpers for the single-pass tick loop, cached active index, countdown DOM updates,
// and visibility-aware scheduling. No global DOM, storage, or clock access.
import { HOUR, timeStage, formatCountdown } from './logic.js';
import { dayBoundaries, dueGroupOf } from './due.js';

/** Maximum safe delay for setTimeout (32-bit signed integer max, ~24.85 days). */
export const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Build the cached active reminder index sorted by ascending numeric `dueMs`.
 * Preserves the exact ordering of `reminders.filter(active).sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))`.
 *
 * @param {Array<object>} reminders
 * @returns {{entries: Array<{r: object, dueMs: number, index: number}>, list: Array<object>}}
 */
export function buildActiveIndex(reminders) {
  const entries = [];
  for (let i = 0; i < reminders.length; i += 1) {
    const r = reminders[i];
    if (r && r.status === 'active') {
      entries.push({ r, dueMs: new Date(r.dueAt).getTime(), index: i });
    }
  }
  entries.sort((a, b) => a.dueMs - b.dueMs);
  const list = new Array(entries.length);
  for (let i = 0; i < entries.length; i += 1) {
    list[i] = entries[i].r;
  }
  return { entries, list };
}

/**
 * Single pass over the cached active index computing:
 * - `maxLevel`: highest clamped Haunt_Level (0..3) among active reminders
 * - `stageUpdates`: null when no active reminder has pending sound stages, else array of updates
 * - `loudest`: `{ r, stage }` for the highest newly reached stage, or null
 * - `overlayIds`: overdue non-hidden reminder ids with `openedId` promoted to index 0
 * - `signature`: string matching the original `signature()` format (when `includeSignature` is true)
 */
export function runTickPass({
  activeIndex,
  now,
  hiddenUntil = null,
  openedId = null,
  checkStages = true,
  includeSignature = true,
}) {
  const { entries } = activeIndex;
  const bounds = includeSignature ? dayBoundaries(now) : null;
  const hidden = hiddenUntil ?? {};
  let maxLevel = 0;
  let loudest = null;
  let stageUpdates = null;
  const sigParts = includeSignature ? new Array(entries.length) : null;
  const overlayIds = includeSignature ? [] : null;
  const overlayReminders = includeSignature ? [] : null;
  let openedPos = -1;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const { r, dueMs } = entry;
    const stage = timeStage(dueMs, now);
    const level = Math.min(3, stage + r.snoozeCount);

    if (Number.isFinite(level)) {
      const clamped = level < 0 ? 0 : level > 3 ? 3 : level;
      if (clamped > maxLevel) maxLevel = clamped;
    }

    if (checkStages && stage >= 1) {
      const notified = r.notifiedStages ?? [];
      let pending = null;
      for (let s = 1; s <= stage; s += 1) {
        if (!notified.includes(s)) {
          if (!pending) pending = [];
          pending.push(s);
        }
      }
      if (pending) {
        if (!stageUpdates) stageUpdates = [];
        stageUpdates.push({ entryIndex: i, reminderIndex: entry.index, r, pending, stage });
        if (!loudest || stage > loudest.stage) loudest = { r, stage };
      }
    }

    if (includeSignature) {
      if (stage === 3) {
        const until = hidden[r.id];
        if (until === undefined || until <= now) {
          if (r.id === openedId) openedPos = overlayIds.length;
          overlayIds.push(r.id);
          overlayReminders.push(r);
        }
      }
      sigParts[i] = `${r.id}:${level}:${stage}:${dueGroupOf(dueMs, now, bounds)}`;
    }
  }

  let signature = null;
  let stateSignature = null;
  let overlaySignature = null;
  if (includeSignature) {
    if (openedPos > 0) {
      const [opened] = overlayIds.splice(openedPos, 1);
      overlayIds.unshift(opened);
      const [openedReminder] = overlayReminders.splice(openedPos, 1);
      overlayReminders.unshift(openedReminder);
    }
    stateSignature = sigParts.join(',');
    overlaySignature = overlayIds.join(',');
    signature = `${stateSignature}|${overlaySignature}`;
  }

  return { maxLevel, stageUpdates, loudest, overlayIds, overlayReminders, stateSignature, overlaySignature, signature };
}

/**
 * Whether a background tick's reminder-state signature change affects `#main-content`
 * on the active view. Views that never display live active-reminder state (Settings,
 * Graveyard, and Grimoire without an open page containing an active Ghost_Block) skip
 * rebuilding `#main-content`.
 *
 * @param {object} o
 * @param {string} o.view current view name
 * @param {object|null} [o.openPage] currently open Grimoire page, or null
 * @param {{entries: Array<{r: object}>}|null} [o.activeIndex] cached active reminder index
 * @returns {boolean}
 */
export function viewNeedsReminderTick({ view, openPage = null, activeIndex = null }) {
  if (view === 'settings' || view === 'graveyard') return false;
  if (view === 'pages') {
    if (!openPage || !Array.isArray(openPage.blocks) || !openPage.blocks.length) return false;
    const entries = activeIndex?.entries;
    if (!entries || !entries.length) return false;
    let activeIds = null;
    for (let i = 0; i < openPage.blocks.length; i += 1) {
      const b = openPage.blocks[i];
      if (b?.kind !== 'ghost' || !b.reminderId) continue;
      if (!activeIds) {
        activeIds = new Set();
        for (let j = 0; j < entries.length; j += 1) activeIds.add(entries[j].r.id);
      }
      if (activeIds.has(b.reminderId)) return true;
    }
    return false;
  }
  return true;
}

/**
 * Apply pending stage updates immutably. Returns the exact same `reminders` array reference
 * when `stageUpdates` is null/empty (zero allocation on idle ticks).
 * Also updates the cached `activeIndex` entry references in place since `dueAt`/`status` do not change.
 */
export function applyStageUpdates(reminders, activeIndex, stageUpdates) {
  if (!stageUpdates || stageUpdates.length === 0) return reminders;
  const next = reminders.slice();
  const { entries, list } = activeIndex;
  for (let i = 0; i < stageUpdates.length; i += 1) {
    const u = stageUpdates[i];
    const updated = {
      ...u.r,
      notifiedStages: [...(u.r.notifiedStages ?? []), ...u.pending],
    };
    next[u.reminderIndex] = updated;
    entries[u.entryIndex].r = updated;
    list[u.entryIndex] = updated;
  }
  return next;
}

/** Highest Haunt_Level (0..3) computed in one pass over the cached active index. */
export function maxHauntLevelFromIndex(activeIndex, now) {
  const { entries } = activeIndex;
  let max = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const { r, dueMs } = entries[i];
    const level = Math.min(3, timeStage(dueMs, now) + r.snoozeCount);
    if (Number.isFinite(level)) {
      const clamped = level < 0 ? 0 : level > 3 ? 3 : level;
      if (clamped > max) max = clamped;
    }
  }
  return max;
}

/** Compute the UI signature in one pass over the cached active index using precomputed dayBoundaries. */
export function computeSignature(activeIndex, now, hiddenUntil = null, openedId = null) {
  return runTickPass({
    activeIndex,
    now,
    hiddenUntil,
    openedId,
    checkStages: false,
    includeSignature: true,
  }).signature;
}

/**
 * Update cached `[data-due]` DOM nodes, writing `el.textContent` only when the formatted
 * countdown string actually changed. Returns the number of DOM writes performed.
 */
export function updateCountdownNodes(dueNodes, now) {
  let writes = 0;
  for (let i = 0; i < dueNodes.length; i += 1) {
    const item = dueNodes[i];
    const nextText = formatCountdown(item.dueMs, now);
    if (nextText !== item.el.textContent) {
      item.el.textContent = nextText;
      writes += 1;
    }
  }
  return writes;
}

/**
 * Earliest timestamp (in ms) at which any active reminder enters a not-yet-notified Time_Stage (1, 2, or 3).
 * - Stage 1 (Restless): dueMs - 24 * HOUR
 * - Stage 2 (Furious):  dueMs - HOUR
 * - Stage 3 (Overdue):  dueMs + 1  (`timeStage` returns 3 when `dueMs - now < 0`)
 * Returns null if no active reminder has any unnotified stage remaining.
 */
export function nextStageBoundary(activeIndex, now) {
  const { entries } = activeIndex;
  let earliest = Infinity;
  for (let i = 0; i < entries.length; i += 1) {
    const { r, dueMs } = entries[i];
    if (!Number.isFinite(dueMs)) continue;
    const notified = r.notifiedStages ?? [];
    let boundary = Infinity;
    if (!notified.includes(1)) boundary = dueMs - 24 * HOUR;
    else if (!notified.includes(2)) boundary = dueMs - HOUR;
    else if (!notified.includes(3)) boundary = dueMs + 1;
    if (boundary < earliest) {
      earliest = boundary;
      if (earliest <= now) return earliest;
    }
  }
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * Visibility-aware tick scheduler:
 * - When visible: runs `onTick()` every `intervalMs` (1000 ms).
 * - When hidden: suspends the 1-second interval and schedules a single `setTimeout`
 *   for the earliest upcoming stage boundary so background notifications/cues still fire on time.
 * - On returning to visible: cancels the hidden timeout, runs `onTick()` immediately, and resumes the interval.
 */
export function createTickScheduler({
  isHidden,
  getNow,
  onTick,
  onHiddenBoundary,
  getNextBoundary,
  intervalMs = 1000,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  let intervalId = null;
  let hiddenTimerId = null;

  function clearForeground() {
    if (intervalId !== null) {
      clearIntervalFn(intervalId);
      intervalId = null;
    }
  }

  function clearHidden() {
    if (hiddenTimerId !== null) {
      clearTimeoutFn(hiddenTimerId);
      hiddenTimerId = null;
    }
  }

  function scheduleHidden() {
    clearHidden();
    if (!isHidden()) return;
    const boundary = getNextBoundary();
    if (boundary === null) return;
    const rawDelay = boundary - getNow();
    const delay = rawDelay <= 0 ? 0 : Math.min(rawDelay, MAX_TIMEOUT_MS);
    hiddenTimerId = setTimeoutFn(() => {
      hiddenTimerId = null;
      if (!isHidden()) return;
      onHiddenBoundary();
      if (isHidden()) scheduleHidden();
    }, delay);
  }

  function startForeground() {
    clearHidden();
    if (intervalId === null) {
      intervalId = setIntervalFn(onTick, intervalMs);
    }
  }

  function start() {
    if (isHidden()) {
      clearForeground();
      scheduleHidden();
    } else {
      startForeground();
    }
  }

  function onVisibilityChange() {
    if (isHidden()) {
      clearForeground();
      scheduleHidden();
    } else {
      clearHidden();
      onTick();
      startForeground();
    }
  }

  function rescheduleHidden() {
    if (isHidden()) {
      scheduleHidden();
    }
  }

  function stop() {
    clearForeground();
    clearHidden();
  }

  return { start, onVisibilityChange, rescheduleHidden, stop };
}
