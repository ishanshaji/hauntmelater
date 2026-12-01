// Pure helpers for the Overdue overlay "Hide for 5 minutes" action (Requirement 19).
// No DOM, no storage, no clock access: callers pass `now` in milliseconds.

import { MINUTE, timeStage } from './logic.js';

export const HIDE_MS = 5 * MINUTE;

/**
 * Returns a new hide map with `id` hidden until `now + 5 min`.
 * Never touches the reminder and never mutates `hiddenUntil`.
 */
export function hideOverlay(hiddenUntil, id, now) {
  return { ...(hiddenUntil ?? {}), [id]: now + HIDE_MS };
}

/**
 * Active reminders that are Overdue (time stage 3) and are not currently hidden.
 * A reminder is shown when it has no hide entry or its hide time has passed.
 */
export function overlayTargets(activeList, hiddenUntil, now) {
  const hidden = hiddenUntil ?? {};
  return activeList.filter((r) => {
    if (r.status !== undefined && r.status !== 'active') return false;
    if (timeStage(r.dueAt, now) !== 3) return false;
    const until = hidden[r.id];
    return until === undefined || until <= now;
  });
}
