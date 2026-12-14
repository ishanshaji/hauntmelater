// Pure Sound_Cue planning for Haunt Me Later. No DOM, no storage, no audio, no clock access.
import { timeStage, hauntLevel } from './logic.js';

/** Clip names (files in public/audio/<name>.mp3) played per Time_Stage, in order. */
export const STAGE_CLIPS = {
  1: ['hit-high'],
  2: ['ghost-moan'],
  3: ['hit-bassy', 'ghost-moan'],
};

const STAGE_BASE = { 1: 0.4, 2: 0.7, 3: 1.0 };

const GENTLE_CHIME = 'chime';
const GENTLE_FACTOR = 0.3;

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  return Math.min(1, Math.max(0, x));
}

function clampMaster(mv) {
  const n = Number(mv);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

function clampLevel(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return 0;
  return Math.min(3, Math.max(0, n));
}

/** base × (0.5 + 0.5 × level/3) × mv/100, clamped to 0..1. Returns 0 for stages without a cue. */
export function cueVolume(stage, level, masterVolume) {
  const base = STAGE_BASE[stage];
  if (base === undefined) return 0;
  return clamp01(base * (0.5 + (0.5 * clampLevel(level)) / 3) * (clampMaster(masterVolume) / 100));
}

/**
 * Plans the Sound_Cue for a reminder at `now`.
 * Returns { clips, volume } or null when the reminder is not active or is Calm (stage 0).
 * Gentle mode swaps any cue for one synthesized chime at 30% of Master_Volume.
 */
export function planCue(reminder, now, { gentle = false, masterVolume = 100 } = {}) {
  if (!reminder || reminder.status !== 'active') return null;
  const stage = timeStage(reminder.dueAt, now);
  if (!STAGE_CLIPS[stage]) return null;
  if (gentle) {
    return { clips: [GENTLE_CHIME], volume: clamp01(GENTLE_FACTOR * (clampMaster(masterVolume) / 100)) };
  }
  return {
    clips: [...STAGE_CLIPS[stage]],
    volume: cueVolume(stage, hauntLevel(reminder, now), masterVolume),
  };
}

/** Time_Stages 1–3 reached at `now` that are not yet in `notifiedStages`; each stage appears at most once. */
export function pendingSoundStages(reminder, now) {
  if (!reminder || reminder.status !== 'active') return [];
  const stage = timeStage(reminder.dueAt, now);
  const notified = reminder.notifiedStages ?? [];
  return [1, 2, 3].filter((s) => stage >= s && !notified.includes(s));
}

/** Highest Haunt_Level (0–3) among active reminders at `now`; 0 when none are active. */
export function maxHauntLevel(activeList, now) {
  if (!Array.isArray(activeList)) return 0;
  let max = 0;
  for (const r of activeList) {
    if (!r || r.status !== 'active') continue;
    const level = clampLevel(hauntLevel(r, now));
    if (level > max) max = level;
  }
  return max;
}

/** Ambience loop volume for a known Haunt_Level (0–3): (0.10 + 0.08 × level) × mv/100, clamped to 0..1. */
export function ambienceVolumeForLevel(level, masterVolume) {
  return clamp01((0.1 + 0.08 * clampLevel(level)) * (clampMaster(masterVolume) / 100));
}

/** Ambience loop volume: (0.10 + 0.08 × max Haunt_Level) × mv/100, clamped to 0..1 (Requirement 18.1, 18.2). */
export function ambienceVolume(activeList, now, masterVolume) {
  return ambienceVolumeForLevel(maxHauntLevel(activeList, now), masterVolume);
}
