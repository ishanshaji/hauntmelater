import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { HIDE_MS, hideOverlay } from '../src/overlay.js';

const T0 = Date.UTC(2026, 0, 1);
const timeArb = fc.integer({ min: T0 - 365 * 86400000, max: T0 + 365 * 86400000 });

const reminderArb = fc.record({
  id: fc.uuid(),
  title: fc.string({ maxLength: 40 }),
  notes: fc.string({ maxLength: 80 }),
  category: fc.constantFrom('study', 'health', 'money', 'other'),
  dueAt: timeArb,
  createdAt: timeArb,
  status: fc.constantFrom('active', 'done', 'archived'),
  recurrence: fc.constantFrom('none', 'daily', 'weekly', 'monthly'),
  snoozeCount: fc.nat({ max: 20 }),
  pinned: fc.boolean(),
  tags: fc.array(fc.string({ maxLength: 10 }), { maxLength: 4 }),
});

const hideMapArb = fc.dictionary(fc.uuid(), timeArb, { maxKeys: 5 });

describe('overlay hide', () => {
  // Feature: haunt-me-later-refinement, Property 17: Hiding the overlay is a no-op on the reminder
  // **Validates: Requirements 19.5**
  it('Property 17: hiding leaves the reminder and input hide map unchanged', () => {
    fc.assert(
      fc.property(reminderArb, hideMapArb, timeArb, (reminder, hiddenUntil, now) => {
        const reminderBefore = structuredClone(reminder);
        const mapBefore = structuredClone(hiddenUntil);

        const next = hideOverlay(hiddenUntil, reminder.id, now);

        expect(reminder).toEqual(reminderBefore);
        expect(hiddenUntil).toEqual(mapBefore);
        expect(next[reminder.id]).toBe(now + HIDE_MS);
      }),
      { numRuns: 200 },
    );
  });
});
