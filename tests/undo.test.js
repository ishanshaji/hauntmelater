import { describe, it, expect } from 'vitest';
import { snapshot, restore, resurrectDraft, undoTimeoutMs, DEFAULT_UNDO_MS } from '../src/undo.js';

const HOUR = 3600 * 1000;

const sampleReminders = () => [
  {
    id: 'r1',
    title: 'Pay rent',
    note: 'before the 1st',
    type: 'money',
    status: 'active',
    dueAt: '2025-10-31T09:00:00.000Z',
    recurrence: 'monthly',
    snoozeCount: 2,
  },
  {
    id: 'r2',
    title: 'Call mum',
    note: '',
    type: 'other',
    status: 'exorcised',
    dueAt: '2025-10-30T18:00:00.000Z',
    recurrence: 'none',
    snoozeCount: 0,
  },
];

const samplePages = () => [
  {
    id: 'p1',
    parentId: null,
    title: 'Notes',
    blocks: [{ id: 'b1', type: 'todo', text: 'buy candles', checked: false }],
    updatedAt: '2025-10-29T12:00:00.000Z',
  },
];

describe('snapshot / restore', () => {
  it('restore(snapshot(x)) deep-equals x', () => {
    const reminders = sampleReminders();
    const pages = samplePages();
    const result = restore(snapshot(reminders, pages));
    expect(result.reminders).toEqual(reminders);
    expect(result.pages).toEqual(pages);
  });

  it('is not affected by later mutation of the inputs', () => {
    const reminders = sampleReminders();
    const pages = samplePages();
    const snap = snapshot(reminders, pages);

    // Simulate a destructive action: exorcise, spawn next occurrence, delete page, edit block.
    reminders[0].status = 'exorcised';
    reminders.push({ id: 'r3', title: 'Pay rent', type: 'money', status: 'active', recurrence: 'monthly' });
    pages[0].blocks[0].checked = true;
    pages.length = 0;

    const result = restore(snap);
    expect(result.reminders).toEqual(sampleReminders());
    expect(result.reminders.map((r) => r.id)).not.toContain('r3');
    expect(result.pages).toEqual(samplePages());
  });

  it('returns fresh copies so mutating a restored result does not change the snapshot', () => {
    const snap = snapshot(sampleReminders(), samplePages());
    const first = restore(snap);
    first.reminders[0].title = 'changed';
    first.pages[0].blocks.pop();

    const second = restore(snap);
    expect(second.reminders).toEqual(sampleReminders());
    expect(second.pages).toEqual(samplePages());
  });

  it('handles empty and missing inputs', () => {
    expect(restore(snapshot())).toEqual({ reminders: [], pages: [] });
    expect(restore(undefined)).toEqual({ reminders: [], pages: [] });
  });
});

describe('resurrectDraft', () => {
  const now = Date.UTC(2025, 9, 31, 20, 0, 0);

  it('copies title, note, type and recurrence and is due 24 hours after now', () => {
    const tomb = { ...sampleReminders()[0], status: 'exorcised' };
    const draft = resurrectDraft(tomb, now);
    expect(draft).toEqual({
      title: 'Pay rent',
      note: 'before the 1st',
      type: 'money',
      recurrence: 'monthly',
      dueAt: new Date(now + 24 * HOUR).toISOString(),
    });
    expect(Date.parse(draft.dueAt) - now).toBe(24 * HOUR);
  });

  it('accepts a Date for now', () => {
    const draft = resurrectDraft({ title: 'x', note: '', type: 'study' }, new Date(now));
    expect(draft.dueAt).toBe('2025-11-01T20:00:00.000Z');
  });

  it('defaults recurrence to none and missing note/title to empty strings', () => {
    const draft = resurrectDraft({ type: 'health' }, now);
    expect(draft.recurrence).toBe('none');
    expect(draft.note).toBe('');
    expect(draft.title).toBe('');
    expect(draft.type).toBe('health');
  });

  it('does not carry over id, status or due time from the tombstone', () => {
    const draft = resurrectDraft(sampleReminders()[1], now);
    expect(draft).not.toHaveProperty('id');
    expect(draft).not.toHaveProperty('status');
    expect(draft.dueAt).not.toBe(sampleReminders()[1].dueAt);
  });
});

describe('undoTimeoutMs', () => {
  it('returns null when keepUndoOpen is enabled', () => {
    expect(undoTimeoutMs({ keepUndoOpen: true })).toBeNull();
  });

  it('returns 8000 when keepUndoOpen is disabled', () => {
    expect(undoTimeoutMs({ keepUndoOpen: false })).toBe(DEFAULT_UNDO_MS);
    expect(DEFAULT_UNDO_MS).toBe(8000);
  });

  it('defaults to 8000 when keepUndoOpen or settings are missing', () => {
    expect(undoTimeoutMs({})).toBe(8000);
    expect(undoTimeoutMs(undefined)).toBe(8000);
    expect(undoTimeoutMs(null)).toBe(8000);
  });
});
