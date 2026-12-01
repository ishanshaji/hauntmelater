// Pure undo / resurrection helpers for Haunt Me Later. No DOM, no storage, no clock access.

import { HOUR } from './logic.js';

const clone = (value) =>
  typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));

/**
 * Capture the reminders and pages before a destructive action.
 * The snapshot is a deep copy, so later mutation of the inputs cannot change it.
 */
export function snapshot(reminders = [], pages = []) {
  return { reminders: clone(reminders), pages: clone(pages) };
}

/**
 * Return the exact state captured by `snapshot`, as fresh deep copies.
 * Replacing the current state with this result also drops any next occurrence
 * spawned after the snapshot was taken, since it is absent from the snapshot.
 */
export function restore(snap) {
  return {
    reminders: clone(snap?.reminders ?? []),
    pages: clone(snap?.pages ?? []),
  };
}

/** Summon-form draft for resurrecting a tombstone, due 24 hours after `now` (ms or Date). */
export function resurrectDraft(tombstone, now) {
  return {
    title: tombstone.title ?? '',
    note: tombstone.note ?? '',
    type: tombstone.type,
    recurrence: tombstone.recurrence ?? 'none',
    dueAt: new Date(new Date(now).getTime() + 24 * HOUR).toISOString(),
  };
}
