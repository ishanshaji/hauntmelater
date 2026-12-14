import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  STAGE_CLIPS,
  cueVolume,
  planCue,
  pendingSoundStages,
  ambienceVolume,
  ambienceVolumeForLevel,
  maxHauntLevel,
} from '../src/sound.js';
import { HOUR } from '../src/logic.js';

const NOW = new Date('2026-12-01T10:00:00').getTime();
const rem = (msFromNow, extra = {}) => ({
  id: 'r1',
  title: 't',
  type: 'study',
  dueAt: new Date(NOW + msFromNow).toISOString(),
  snoozeCount: 0,
  status: 'active',
  notifiedStages: [],
  ...extra,
});

describe('STAGE_CLIPS', () => {
  it('maps stages to the required clips', () => {
    expect(STAGE_CLIPS[1]).toEqual(['hit-high']);
    expect(STAGE_CLIPS[2]).toEqual(['ghost-moan']);
    expect(STAGE_CLIPS[3]).toEqual(['hit-bassy', 'ghost-moan']);
  });
});

describe('cueVolume', () => {
  it('applies base × (0.5 + 0.5 × level/3) × mv/100', () => {
    expect(cueVolume(1, 0, 100)).toBeCloseTo(0.2);
    expect(cueVolume(2, 3, 100)).toBeCloseTo(0.7);
    expect(cueVolume(3, 3, 100)).toBeCloseTo(1.0);
    expect(cueVolume(3, 0, 50)).toBeCloseTo(0.25);
  });
  it('clamps to 0..1 and returns 0 for stage 0', () => {
    expect(cueVolume(3, 3, 500)).toBe(1);
    expect(cueVolume(3, 3, -10)).toBe(0);
    expect(cueVolume(0, 3, 100)).toBe(0);
  });
});

describe('planCue', () => {
  it('returns null for calm or inactive reminders', () => {
    expect(planCue(rem(48 * HOUR), NOW, { gentle: false, masterVolume: 100 })).toBeNull();
    expect(planCue(rem(-HOUR, { status: 'done' }), NOW, { gentle: false, masterVolume: 100 })).toBeNull();
  });
  it('plans the stage clips with the haunt-level volume', () => {
    const cue = planCue(rem(-HOUR), NOW, { gentle: false, masterVolume: 100 });
    expect(cue.clips).toEqual(['hit-bassy', 'ghost-moan']);
    expect(cue.volume).toBeCloseTo(1.0);
    const restless = planCue(rem(2 * HOUR), NOW, { gentle: false, masterVolume: 100 });
    expect(restless.clips).toEqual(['hit-high']);
    expect(restless.volume).toBeCloseTo(0.4 * (0.5 + 0.5 / 3));
  });
  it('swaps for one chime at 30% master volume in gentle mode', () => {
    const cue = planCue(rem(-HOUR), NOW, { gentle: true, masterVolume: 70 });
    expect(cue.clips).toEqual(['chime']);
    expect(cue.volume).toBeCloseTo(0.21);
  });
});

describe('pendingSoundStages', () => {
  it('returns reached stages not yet notified', () => {
    expect(pendingSoundStages(rem(48 * HOUR), NOW)).toEqual([]);
    expect(pendingSoundStages(rem(2 * HOUR), NOW)).toEqual([1]);
    expect(pendingSoundStages(rem(-HOUR), NOW)).toEqual([1, 2, 3]);
    expect(pendingSoundStages(rem(-HOUR, { notifiedStages: [1, 2] }), NOW)).toEqual([3]);
    expect(pendingSoundStages(rem(-HOUR, { status: 'done' }), NOW)).toEqual([]);
  });
});

// Feature: haunt-me-later-refinement, Property 15: Sound cue volume is bounded and monotonic in haunt level
describe('Property 15: Sound cue volume is bounded and monotonic in haunt level', () => {
  /** **Validates: Requirements 17.10** */
  const stageArb = fc.integer({ min: 0, max: 3 });
  const levelArb = fc.oneof(fc.integer({ min: 0, max: 3 }), fc.double({ min: -2, max: 6, noNaN: true }));
  const masterArb = fc.oneof(
    fc.integer({ min: 0, max: 100 }),
    fc.double({ min: -50, max: 500, noNaN: true }),
    fc.constantFrom(NaN, Infinity, -Infinity),
  );

  it('cueVolume lies in 0..1 and never decreases as the haunt level rises', () => {
    fc.assert(
      fc.property(stageArb, levelArb, levelArb, masterArb, (stage, a, b, mv) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const vLo = cueVolume(stage, lo, mv);
        const vHi = cueVolume(stage, hi, mv);
        expect(vLo).toBeGreaterThanOrEqual(0);
        expect(vLo).toBeLessThanOrEqual(1);
        expect(vHi).toBeGreaterThanOrEqual(0);
        expect(vHi).toBeLessThanOrEqual(1);
        expect(vHi).toBeGreaterThanOrEqual(vLo);
      }),
      { numRuns: 200 },
    );
  });

  it('planCue volume lies in 0..1 and never decreases as snoozes raise the haunt level', () => {
    const offsetArb = fc.integer({ min: -72 * HOUR, max: 72 * HOUR });
    const snoozeArb = fc.integer({ min: 0, max: 10 });
    fc.assert(
      fc.property(offsetArb, snoozeArb, snoozeArb, masterArb, fc.boolean(), (offset, s1, s2, mv, gentle) => {
        const [lo, hi] = s1 <= s2 ? [s1, s2] : [s2, s1];
        const cLo = planCue(rem(offset, { snoozeCount: lo }), NOW, { gentle, masterVolume: mv });
        const cHi = planCue(rem(offset, { snoozeCount: hi }), NOW, { gentle, masterVolume: mv });
        // Same dueAt means same time stage, so both plans are null or both exist.
        expect(cLo === null).toBe(cHi === null);
        if (cLo === null) return;
        for (const c of [cLo, cHi]) {
          expect(c.volume).toBeGreaterThanOrEqual(0);
          expect(c.volume).toBeLessThanOrEqual(1);
        }
        expect(cHi.volume).toBeGreaterThanOrEqual(cLo.volume);
      }),
      { numRuns: 200 },
    );
  });
});

// Feature: haunt-me-later-refinement, Property 16: At most one sound cue per time stage
describe('Property 16: At most one sound cue per time stage', () => {
  /** **Validates: Requirements 17.11** */
  it('never plans the same stage twice across increasing times with a fixed dueAt', () => {
    const startArb = fc.integer({ min: -72 * HOUR, max: 72 * HOUR });
    const stepsArb = fc.array(fc.integer({ min: 0, max: 12 * HOUR }), { minLength: 1, maxLength: 30 });
    const snoozeArb = fc.integer({ min: 0, max: 10 });
    fc.assert(
      fc.property(startArb, stepsArb, snoozeArb, (start, steps, snoozeCount) => {
        // dueAt fixed at NOW; `now` starts at NOW + start and only moves forward.
        const reminder = rem(0, { snoozeCount, notifiedStages: [] });
        const planned = [];
        let now = NOW + start;
        for (const step of steps) {
          now += step;
          const stages = pendingSoundStages(reminder, now);
          expect(new Set(stages).size).toBe(stages.length);
          for (const s of stages) {
            expect([1, 2, 3]).toContain(s);
            expect(planned).not.toContain(s);
            planned.push(s);
          }
          reminder.notifiedStages = [...reminder.notifiedStages, ...stages];
        }
        expect(new Set(planned).size).toBe(planned.length);
        expect(planned.length).toBeLessThanOrEqual(3);
      }),
      { numRuns: 200 },
    );
  });
});

describe('ambienceVolume (Requirements 18.1, 18.2)', () => {
  // Far-future dueAt keeps timeStage at 0, so Haunt_Level equals snoozeCount.
  const ghostAt = (level, status = 'active') => ({
    id: `amb-${level}-${status}`,
    title: 'Ambient ghost',
    type: 'other',
    dueAt: new Date(NOW + 30 * 24 * HOUR).toISOString(),
    snoozeCount: level,
    status,
  });

  it('uses the 0.10 base when there are no active reminders', () => {
    expect(maxHauntLevel([], NOW)).toBe(0);
    expect(ambienceVolume([], NOW, 100)).toBeCloseTo(0.1, 10);
    expect(ambienceVolume([], NOW, 70)).toBeCloseTo(0.07, 10);
  });

  it.each([
    [0, 0.1],
    [1, 0.18],
    [2, 0.26],
    [3, 0.34],
  ])('Haunt_Level %i at Master_Volume 100 gives %f', (level, expected) => {
    const list = [ghostAt(level)];
    expect(maxHauntLevel(list, NOW)).toBe(level);
    expect(ambienceVolume(list, NOW, 100)).toBeCloseTo(expected, 10);
  });

  it('follows the highest Haunt_Level among active reminders', () => {
    const list = [ghostAt(0), ghostAt(2), ghostAt(1)];
    expect(ambienceVolume(list, NOW, 100)).toBeCloseTo(0.26, 10);
  });

  it('reaches Haunt_Level 3 from time alone when overdue', () => {
    const overdue = { ...ghostAt(0), dueAt: new Date(NOW - HOUR).toISOString() };
    expect(ambienceVolume([overdue], NOW, 100)).toBeCloseTo(0.34, 10);
  });

  it('is silent at Master_Volume 0 for every level', () => {
    expect(ambienceVolume([], NOW, 0)).toBe(0);
    for (const level of [0, 1, 2, 3]) {
      expect(ambienceVolume([ghostAt(level)], NOW, 0)).toBe(0);
    }
  });

  it('ignores done reminders', () => {
    const list = [ghostAt(3, 'done'), ghostAt(1)];
    expect(maxHauntLevel(list, NOW)).toBe(1);
    expect(ambienceVolume(list, NOW, 100)).toBeCloseTo(0.18, 10);
    expect(ambienceVolume([ghostAt(3, 'done')], NOW, 100)).toBeCloseTo(0.1, 10);
  });

  it('ambienceVolumeForLevel matches ambienceVolume for every level and masterVolume', () => {
    for (const mv of [0, 10, 50, 70, 100, -10, 200, NaN]) {
      expect(ambienceVolumeForLevel(0, mv)).toBeCloseTo(ambienceVolume([], NOW, mv), 10);
      for (const level of [0, 1, 2, 3]) {
        const list = [ghostAt(level)];
        expect(ambienceVolumeForLevel(level, mv)).toBeCloseTo(ambienceVolume(list, NOW, mv), 10);
      }
    }
    // Clamps out-of-range levels identically to maxHauntLevel
    expect(ambienceVolumeForLevel(-2, 100)).toBeCloseTo(0.1, 10);
    expect(ambienceVolumeForLevel(99, 100)).toBeCloseTo(0.34, 10);
    expect(ambienceVolumeForLevel(NaN, 100)).toBeCloseTo(0.1, 10);
  });
});
