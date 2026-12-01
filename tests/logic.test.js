import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  timeStage, hauntLevel, snooze, exorcise, validateReminder, createReminder,
  epitaph, graveyardStats, HOUR, pendingNotifications, SNOOZE_OPTIONS,
} from '../src/logic.js';

const NOW = new Date('2026-12-01T10:00:00').getTime();
const arbTime = fc.integer({ min: NOW - 400 * HOUR, max: NOW + 400 * HOUR });
const arbReminder = fc.record({
  id: fc.uuid(),
  title: fc.constant('t'),
  type: fc.constantFrom('study', 'health', 'money', 'other'),
  dueAt: arbTime.map((t) => new Date(t).toISOString()),
  snoozeCount: fc.integer({ min: 0, max: 50 }),
  status: fc.constant('active'),
  completedAt: fc.constant(null),
  notifiedStages: fc.constant([]),
});

describe('timeStage', () => {
  it('maps boundaries correctly', () => {
    expect(timeStage(NOW + 25 * HOUR, NOW)).toBe(0);
    expect(timeStage(NOW + 24 * HOUR, NOW)).toBe(1);
    expect(timeStage(NOW + HOUR, NOW)).toBe(2);
    expect(timeStage(NOW - 1, NOW)).toBe(3);
  });
});

describe('properties', () => {
  it('1. time stage never decreases as time moves forward', () => {
    fc.assert(fc.property(arbTime, arbTime, arbTime, (due, a, b) => {
      const [t1, t2] = a <= b ? [a, b] : [b, a];
      expect(timeStage(due, t2)).toBeGreaterThanOrEqual(timeStage(due, t1));
    }));
  });

  it('2. snoozing increases snoozeCount by exactly 1', () => {
    fc.assert(fc.property(arbReminder, fc.constantFrom(...SNOOZE_OPTIONS), (r, opt) => {
      expect(snooze(r, opt, NOW).snoozeCount).toBe(r.snoozeCount + 1);
    }));
  });

  it('3. haunt level is always within 0..3', () => {
    fc.assert(fc.property(arbReminder, arbTime, (r, now) => {
      const lvl = hauntLevel(r, now);
      expect(lvl).toBeGreaterThanOrEqual(0);
      expect(lvl).toBeLessThanOrEqual(3);
    }));
  });

  it('4. after any snooze the new due time is later than now', () => {
    fc.assert(fc.property(arbReminder, fc.constantFrom(...SNOOZE_OPTIONS), arbTime, (r, opt, now) => {
      expect(new Date(snooze(r, opt, now).dueAt).getTime()).toBeGreaterThan(now);
    }));
  });

  it('5. exorcising moves a reminder to done with nothing lost', () => {
    fc.assert(fc.property(arbReminder, (r) => {
      const done = exorcise(r, NOW);
      expect(done.status).toBe('done');
      expect(done.completedAt).not.toBeNull();
      expect({ ...done, status: r.status, completedAt: r.completedAt }).toEqual(r);
    }));
  });

  it('snoozing never lowers haunt level below the anger it added', () => {
    fc.assert(fc.property(arbReminder, fc.constantFrom(...SNOOZE_OPTIONS), (r, opt) => {
      const s = snooze(r, opt, NOW);
      expect(hauntLevel(s, NOW)).toBeGreaterThanOrEqual(Math.min(3, s.snoozeCount));
    }));
  });
});

describe('validation', () => {
  const good = { title: 'DBMS', type: 'study', dueAt: new Date(NOW + HOUR).toISOString() };
  it('accepts valid input', () => expect(validateReminder(good, NOW).ok).toBe(true));
  it('rejects empty / long titles', () => {
    expect(validateReminder({ ...good, title: '  ' }, NOW).errors.title).toBeTruthy();
    expect(validateReminder({ ...good, title: 'x'.repeat(81) }, NOW).errors.title).toBeTruthy();
  });
  it('rejects past or missing due dates', () => {
    expect(validateReminder({ ...good, dueAt: new Date(NOW - 1).toISOString() }, NOW).errors.dueAt).toBeTruthy();
    expect(validateReminder({ ...good, dueAt: '' }, NOW).errors.dueAt).toBeTruthy();
  });
});

describe('graveyard + notifications', () => {
  it('epitaphs', () => {
    expect(epitaph(0)).toMatch(/on time/);
    expect(epitaph(2)).toMatch(/lingered/);
    expect(epitaph(5)).toMatch(/×5/);
  });
  it('stats', () => {
    const mk = (n) => ({ status: 'done', snoozeCount: n });
    expect(graveyardStats([mk(0), mk(3), { status: 'active', snoozeCount: 9 }]))
      .toEqual({ banished: 2, onTime: 1, longestSnooze: 3 });
  });
  it('notifies each stage once, and again after a snooze resets', () => {
    const r = createReminder({ title: 't', note: '', type: 'money', dueAt: new Date(NOW - 5).toISOString() }, NOW - HOUR, 'x');
    expect(pendingNotifications(r, NOW)).toEqual([2, 3]);
    expect(pendingNotifications({ ...r, notifiedStages: [2, 3] }, NOW)).toEqual([]);
    expect(snooze({ ...r, notifiedStages: [2, 3] }, '10m', NOW).notifiedStages).toEqual([]);
  });
});
