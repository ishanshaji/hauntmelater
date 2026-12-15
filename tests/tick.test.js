import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HOUR, MINUTE, timeStage, hauntLevel, formatCountdown } from '../src/logic.js';
import { dueGroupOf } from '../src/due.js';
import { maxHauntLevel, pendingSoundStages } from '../src/sound.js';
import { overlayTargets } from '../src/overlay.js';
import {
  MAX_TIMEOUT_MS,
  buildActiveIndex,
  runTickPass,
  applyStageUpdates,
  maxHauntLevelFromIndex,
  computeSignature,
  updateCountdownNodes,
  nextStageBoundary,
  createTickScheduler,
  viewNeedsReminderTick,
} from '../src/tick.js';

const NOW = new Date('2026-06-03T10:00:00').getTime();

function makeReminder(id, offsetMs, extra = {}) {
  return {
    id,
    title: `Ghost ${id}`,
    type: 'study',
    note: '',
    dueAt: new Date(NOW + offsetMs).toISOString(),
    snoozeCount: 0,
    status: 'active',
    completedAt: null,
    notifiedStages: [],
    ...extra,
  };
}

/** Reference baseline signature matching the pre-optimization implementation in src/main.js. */
function baselineSignature(reminders, now, hiddenUntil, openedId) {
  const active = reminders
    .filter((r) => r.status === 'active')
    .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
  const overdue = overlayTargets(active, hiddenUntil, now);
  const opened = overdue.findIndex((r) => r.id === openedId);
  if (opened > 0) overdue.unshift(...overdue.splice(opened, 1));
  return (
    active
      .map((r) => `${r.id}:${hauntLevel(r, now)}:${timeStage(r.dueAt, now)}:${dueGroupOf(new Date(r.dueAt).getTime(), now)}`)
      .join(',')
    + `|${overdue.map((r) => r.id).join(',')}`
  );
}

describe('buildActiveIndex & runTickPass parity', () => {
  it('matches baseline signature, maxHauntLevel, overlayTargets, and pendingSoundStages', () => {
    const reminders = [
      makeReminder('later', 5 * 24 * HOUR, { snoozeCount: 1 }),
      makeReminder('done-1', -2 * HOUR, { status: 'done', snoozeCount: 3 }),
      makeReminder('overdue-2', -30 * MINUTE, { notifiedStages: [1, 2] }),
      makeReminder('overdue-1', -2 * HOUR, { notifiedStages: [1, 2, 3] }),
      makeReminder('furious', 30 * MINUTE, { notifiedStages: [1] }),
      makeReminder('restless', 5 * HOUR, { notifiedStages: [] }),
      makeReminder('overdue-hidden', -10 * MINUTE, { notifiedStages: [1, 2, 3] }),
    ];
    const hiddenUntil = { 'overdue-hidden': NOW + 5 * MINUTE };
    const openedId = 'overdue-2';

    const idx = buildActiveIndex(reminders);
    expect(idx.list.map((r) => r.id)).toEqual([
      'overdue-1',
      'overdue-2',
      'overdue-hidden',
      'furious',
      'restless',
      'later',
    ]);

    const pass = runTickPass({
      activeIndex: idx,
      now: NOW,
      hiddenUntil,
      openedId,
      checkStages: true,
    });

    expect(pass.signature).toBe(baselineSignature(reminders, NOW, hiddenUntil, openedId));
    expect(pass.signature).toBe(`${pass.stateSignature}|${pass.overlaySignature}`);
    expect(pass.overlaySignature).toBe('overdue-2,overdue-1');
    expect(pass.overlayReminders.map((r) => r.id)).toEqual(['overdue-2', 'overdue-1']);
    expect(computeSignature(idx, NOW, hiddenUntil, openedId)).toBe(pass.signature);
    expect(pass.maxLevel).toBe(maxHauntLevel(reminders, NOW));
    expect(maxHauntLevelFromIndex(idx, NOW)).toBe(maxHauntLevel(reminders, NOW));
    expect(pass.overlayIds).toEqual(['overdue-2', 'overdue-1']);

    // Verify pending stages match pendingSoundStages()
    const expectedPending = idx.list
      .map((r) => ({ id: r.id, pending: pendingSoundStages(r, NOW) }))
      .filter((x) => x.pending.length > 0);
    expect(pass.stageUpdates.map((u) => ({ id: u.r.id, pending: u.pending }))).toEqual(expectedPending);
    expect(pass.loudest.r.id).toBe('overdue-2');
    expect(pass.loudest.stage).toBe(3);
  });
});

describe('idle tick regression (zero reallocations, zero duplicate scans, zero unchanged DOM writes)', () => {
  it('produces zero reminders array reallocations and zero clones on an idle tick', () => {
    const reminders = [
      makeReminder('r1', -HOUR, { notifiedStages: [1, 2, 3] }),
      makeReminder('r2', 30 * MINUTE, { notifiedStages: [1, 2] }),
      makeReminder('r3', 5 * HOUR, { notifiedStages: [1] }),
      makeReminder('r4', 48 * HOUR, { notifiedStages: [] }),
      makeReminder('d1', -HOUR, { status: 'done' }),
    ];
    const idx = buildActiveIndex(reminders);

    const pass = runTickPass({ activeIndex: idx, now: NOW, checkStages: true });
    expect(pass.stageUpdates).toBeNull();
    expect(pass.loudest).toBeNull();

    const next = applyStageUpdates(reminders, idx, pass.stageUpdates);
    expect(next).toBe(reminders); // exact same array reference, zero reallocation
    for (let i = 0; i < reminders.length; i += 1) {
      expect(next[i]).toBe(reminders[i]); // exact same object references
    }
  });

  it('immutably clones only updated reminders when a stage boundary is crossed', () => {
    const r1 = makeReminder('r1', 30 * MINUTE, { notifiedStages: [1] });
    const r2 = makeReminder('r2', 48 * HOUR, { notifiedStages: [] });
    const reminders = [r1, r2];
    const snap = structuredClone(reminders);
    const idx = buildActiveIndex(reminders);

    const pass = runTickPass({ activeIndex: idx, now: NOW, checkStages: true });
    expect(pass.stageUpdates).toHaveLength(1);
    const next = applyStageUpdates(reminders, idx, pass.stageUpdates);

    expect(next).not.toBe(reminders);
    expect(next[0]).not.toBe(r1);
    expect(next[0].notifiedStages).toEqual([1, 2]);
    expect(next[1]).toBe(r2); // unchanged reminder is not cloned
    expect(reminders).toEqual(snap); // original array & objects untouched (undo safe)
    expect(idx.entries[0].r).toBe(next[0]); // cached index updated in sync
    expect(idx.list[0]).toBe(next[0]);
  });

  it('performs zero textContent writes on [data-due] nodes whose countdown text did not change', () => {
    function makeMockEl(initialText) {
      let text = initialText;
      let writes = 0;
      return {
        get textContent() { return text; },
        set textContent(v) { text = v; writes += 1; },
        get writes() { return writes; },
      };
    }

    const dueInHours = NOW + 3 * HOUR + 15 * MINUTE; // formatted as "3h 15m left" (no seconds)
    const dueInMinutes = NOW + 5 * MINUTE + 30_000;  // formatted as "5m 30s left" (changes every second)

    const elHours = makeMockEl(formatCountdown(dueInHours, NOW));
    const elMinutes = makeMockEl(formatCountdown(dueInMinutes, NOW));
    const dueNodes = [
      { el: elHours, dueMs: dueInHours },
      { el: elMinutes, dueMs: dueInMinutes },
    ];

    // Same timestamp: zero writes on both nodes
    expect(updateCountdownNodes(dueNodes, NOW)).toBe(0);
    expect(elHours.writes).toBe(0);
    expect(elMinutes.writes).toBe(0);

    // 1 second later: elHours is unchanged ("3h 14m left" only after 1m? actually 3h 14m 59s -> "3h 14m left")
    // Let's test +500ms first where neither changes, then +1000ms where minute node changes.
    const dueInHoursMidMinute = NOW + 3 * HOUR + 15 * MINUTE + 30_000;
    const elHoursMid = makeMockEl(formatCountdown(dueInHoursMidMinute, NOW));
    const nodes2 = [
      { el: elHoursMid, dueMs: dueInHoursMidMinute },
      { el: elMinutes, dueMs: dueInMinutes },
    ];

    // +1 second: elHoursMid stays "3h 15m left" (0 writes), elMinutes becomes "5m 29s left" (1 write)
    expect(updateCountdownNodes(nodes2, NOW + 1000)).toBe(1);
    expect(elHoursMid.writes).toBe(0);
    expect(elMinutes.writes).toBe(1);
    expect(elMinutes.textContent).toBe('5m 29s left');
  });
});

describe('hidden-tab visibility scheduler & stage boundaries', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('suspends 1-second UI ticks when hidden, fires stage 2 and stage 3 on time, and wakes on visibilitychange', () => {
    let hidden = false;
    let timeOffset = 0;
    const getNow = () => Date.now() + timeOffset;

    // Reminder due in 61 minutes: stage 1 already notified; stage 2 in 1 minute, stage 3 in 61 min + 1 ms
    let reminders = [
      makeReminder('r1', 61 * MINUTE, { notifiedStages: [1] }),
    ];
    let idx = buildActiveIndex(reminders);

    const ticks = [];
    const notifications = [];

    const onTick = () => {
      ticks.push(getNow());
    };

    const onHiddenBoundary = () => {
      const currentTime = getNow();
      const pass = runTickPass({
        activeIndex: idx,
        now: currentTime,
        checkStages: true,
        includeSignature: false,
      });
      if (pass.stageUpdates) {
        for (const u of pass.stageUpdates) {
          if (u.stage >= 2) notifications.push({ id: u.r.id, stage: u.stage, at: currentTime });
        }
        reminders = applyStageUpdates(reminders, idx, pass.stageUpdates);
      }
    };

    const scheduler = createTickScheduler({
      isHidden: () => hidden,
      getNow,
      onTick,
      onHiddenBoundary,
      getNextBoundary: () => nextStageBoundary(idx, getNow()),
    });

    scheduler.start();
    vi.advanceTimersByTime(3000);
    expect(ticks).toHaveLength(3);

    // Hide the tab (3s have already elapsed, so Stage 2 at NOW + 60s is 57s away)
    hidden = true;
    scheduler.onVisibilityChange();

    // Advance 56,999ms: zero UI ticks and no notification yet
    vi.advanceTimersByTime(56_999);
    expect(ticks).toHaveLength(3);
    expect(notifications).toHaveLength(0);

    // Advance 1ms (total 60s from NOW = exact Stage 2 Furious boundary)
    vi.advanceTimersByTime(1);
    expect(ticks).toHaveLength(3); // still zero UI ticks while hidden
    expect(notifications).toEqual([{ id: 'r1', stage: 2, at: NOW + MINUTE }]);

    // Advance 60 minutes + 1 ms -> exact Stage 3 Overdue boundary
    vi.advanceTimersByTime(60 * MINUTE + 1);
    expect(ticks).toHaveLength(3); // still zero UI ticks while hidden
    expect(notifications).toEqual([
      { id: 'r1', stage: 2, at: NOW + MINUTE },
      { id: 'r1', stage: 3, at: NOW + 61 * MINUTE + 1 },
    ]);

    // No further timers should fire while hidden once all stages are notified
    vi.advanceTimersByTime(10 * MINUTE);
    expect(ticks).toHaveLength(3);
    expect(notifications).toHaveLength(2);

    // Restore visibility -> immediate tick + resumes 1s interval
    hidden = false;
    scheduler.onVisibilityChange();
    expect(ticks).toHaveLength(4);

    vi.advanceTimersByTime(2000);
    expect(ticks).toHaveLength(6);

    scheduler.stop();
  });

  it('reschedules hidden boundary when timeOffset jumps forward or resets to zero', () => {
    let hidden = true;
    let timeOffset = 0;
    const getNow = () => Date.now() + timeOffset;

    let reminders = [makeReminder('r1', 2 * HOUR, { notifiedStages: [1] })]; // stage 2 in 1 hour
    let idx = buildActiveIndex(reminders);
    const fired = [];

    const scheduler = createTickScheduler({
      isHidden: () => hidden,
      getNow,
      onTick: () => {},
      onHiddenBoundary: () => {
        const currentTime = getNow();
        const pass = runTickPass({ activeIndex: idx, now: currentTime, checkStages: true, includeSignature: false });
        if (pass.stageUpdates) {
          fired.push(...pass.stageUpdates.map((u) => u.stage));
          reminders = applyStageUpdates(reminders, idx, pass.stageUpdates);
        }
      },
      getNextBoundary: () => nextStageBoundary(idx, getNow()),
    });

    scheduler.start();

    // Jump timeOffset forward by 59 minutes -> stage 2 is now 1 minute away
    timeOffset = 59 * MINUTE;
    scheduler.rescheduleHidden();

    vi.advanceTimersByTime(30_000);
    expect(fired).toEqual([]);

    // Reset timeOffset back to 0 -> stage 2 is back to ~59.5 minutes away
    timeOffset = 0;
    scheduler.rescheduleHidden();

    // Advancing 1 minute should NOT fire stage 2 now that timeOffset was reset
    vi.advanceTimersByTime(MINUTE);
    expect(fired).toEqual([]);

    // Advancing the remaining 58.5 minutes fires stage 2 right on time
    vi.advanceTimersByTime(58 * MINUTE + 30_000);
    expect(fired).toEqual([2]);

    scheduler.stop();
  });

  it('clamps hidden delays exceeding MAX_TIMEOUT_MS without 32-bit timer overflow', () => {
    let hidden = true;
    const farDueMs = 40 * 24 * HOUR; // 40 days out (> 24.85 days MAX_TIMEOUT_MS)
    const reminders = [makeReminder('far', farDueMs, { notifiedStages: [] })];
    const idx = buildActiveIndex(reminders);
    const delays = [];

    const scheduler = createTickScheduler({
      isHidden: () => hidden,
      getNow: () => Date.now(),
      onTick: () => {},
      onHiddenBoundary: () => {},
      getNextBoundary: () => nextStageBoundary(idx, Date.now()),
      setTimeoutFn: (fn, delay) => {
        delays.push(delay);
        return setTimeout(fn, delay);
      },
    });

    scheduler.start();
    expect(delays[0]).toBe(MAX_TIMEOUT_MS);
    scheduler.stop();
  });
});

describe('viewNeedsReminderTick (view-aware tick gating)', () => {
  const reminders = [
    makeReminder('active-1', 2 * HOUR),
    makeReminder('done-1', -HOUR, { status: 'done' }),
  ];
  const activeIndex = buildActiveIndex(reminders);

  it('returns true for views that display active reminder state (home, calendar, board)', () => {
    expect(viewNeedsReminderTick({ view: 'home', openPage: null, activeIndex })).toBe(true);
    expect(viewNeedsReminderTick({ view: 'calendar', openPage: null, activeIndex })).toBe(true);
    expect(viewNeedsReminderTick({ view: 'board', openPage: null, activeIndex })).toBe(true);
  });

  it('returns false for settings and graveyard views', () => {
    expect(viewNeedsReminderTick({ view: 'settings', openPage: null, activeIndex })).toBe(false);
    expect(viewNeedsReminderTick({ view: 'graveyard', openPage: null, activeIndex })).toBe(false);
  });

  it('returns false for Grimoire page tree and open pages without active Ghost_Block links', () => {
    expect(viewNeedsReminderTick({ view: 'pages', openPage: null, activeIndex })).toBe(false);
    expect(viewNeedsReminderTick({
      view: 'pages',
      openPage: { id: 'p1', blocks: [{ id: 'b1', kind: 'text', text: 'Notes' }, { id: 'b2', kind: 'todo', text: 'Check' }] },
      activeIndex,
    })).toBe(false);
    // Ghost_Block linked to a banished or deleted reminder does not change on ticks
    expect(viewNeedsReminderTick({
      view: 'pages',
      openPage: { id: 'p2', blocks: [{ id: 'b3', kind: 'ghost', reminderId: 'done-1' }, { id: 'b4', kind: 'ghost', reminderId: 'missing' }] },
      activeIndex,
    })).toBe(false);
  });

  it('returns true for an open Grimoire page containing an active Ghost_Block link', () => {
    expect(viewNeedsReminderTick({
      view: 'pages',
      openPage: { id: 'p3', blocks: [{ id: 'b1', kind: 'text', text: 'Hi' }, { id: 'b2', kind: 'ghost', reminderId: 'active-1' }] },
      activeIndex,
    })).toBe(true);
  });
});
