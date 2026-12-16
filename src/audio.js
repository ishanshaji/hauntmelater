// Sound_Engine: plays planned Sound_Cues (see src/sound.js planCue) using the CC0 recordings in
// public/audio/ (see CREDITS.md) plus synthesized tones. Handles the Sound setting, Gentle_Mode,
// Master_Volume and Audio_Unlock (Requirement 17).

let ctx;
function ac() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume()?.catch?.(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function tone({ freq, to, dur, type = 'sine', gain = 0.06, delay = 0 }) {
  const a = ac();
  if (!a || !(gain > 0)) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + dur * 0.2);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

// ---------------------------------------------------------------------------
// Engine state

const CHIME = 'chime';
const CLIP_FILES = {
  'hit-high': '/audio/hit-high.mp3',
  'ghost-moan': '/audio/ghost-moan.mp3',
  'hit-bassy': '/audio/hit-bassy.mp3',
};

const state = {
  soundOn: true,
  gentle: false,
  masterVolume: 70,
  unlocked: false,
  /** Most recent cue requested before Audio_Unlock (17.8). */
  pending: null,
  /** Controller hook: (cue) => boolean, true when the cue's reminder is still active and in the same Time_Stage. */
  isStillValid: null,
};
const lockedListeners = new Set();
const unlockListeners = new Set();

function clamp01(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** Resolves a clip name (e.g. 'ghost-moan') to its file in public/audio/, or null for unknown names. */
export function clipUrl(name) {
  return CLIP_FILES[name] ?? null;
}

const clipCache = {};
function element(src) {
  try {
    clipCache[src] ??= Object.assign(new Audio(src), { preload: 'auto' });
    return clipCache[src];
  } catch {
    return null;
  }
}

/** Plays one cached clip at `volume`; resolves when it ends, fails or is blocked. */
function playElement(src, volume) {
  return new Promise((resolve) => {
    const a = element(src);
    if (!a) return resolve();
    const done = () => {
      a.removeEventListener('ended', done);
      a.removeEventListener('error', done);
      resolve();
    };
    try {
      a.pause();
      a.currentTime = 0;
      a.volume = clamp01(volume);
      a.addEventListener('ended', done);
      a.addEventListener('error', done);
      const p = a.play();
      if (p?.catch) p.catch(done);
    } catch {
      done();
    }
  });
}

/** Soft synthesized chime used for every cue in Gentle_Mode (17.6). `volume` is 0..1. */
function chime(volume) {
  const v = clamp01(volume);
  if (v <= 0) return;
  [523, 784].forEach((f, i) => tone({ freq: f, dur: 1.2, gain: 0.08 * v, delay: i * 0.18 }));
}

let sequenceToken = 0;
async function playNow(cue) {
  const token = ++sequenceToken;
  let { clips, volume } = cue;
  if (state.gentle) {
    clips = [CHIME];
    volume = 0.3 * (state.masterVolume / 100);
  }
  for (const name of clips) {
    if (token !== sequenceToken || !state.soundOn) return; // superseded or muted mid-sequence
    if (name === CHIME) {
      chime(volume);
      continue;
    }
    const src = clipUrl(name);
    if (src) await playElement(src, volume);
  }
}

function emit(set, arg) {
  for (const fn of set) {
    try { fn(arg); } catch { /* listener errors must not break audio */ }
  }
}

function unlock() {
  if (state.unlocked) return;
  state.unlocked = true;
  ac(); // create / resume the AudioContext inside the gesture
  if (typeof window !== 'undefined') {
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  }
  const cue = state.pending;
  state.pending = null;
  if (cue && state.soundOn) {
    let valid = true;
    if (state.isStillValid) {
      try { valid = !!state.isStillValid(cue); } catch { valid = false; }
    }
    if (valid) playNow(cue);
  }
  emit(unlockListeners);
  if (musicWanted && (!music || music.paused)) sounds.music(true);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

/**
 * Updates engine settings. Any omitted field keeps its value.
 * `isStillValid(cue)` is consulted on Audio_Unlock before playing the queued cue.
 */
export function configure({ soundOn, gentle, masterVolume, isStillValid } = {}) {
  if (soundOn !== undefined) state.soundOn = !!soundOn;
  if (gentle !== undefined) state.gentle = !!gentle;
  if (masterVolume !== undefined) {
    const n = Number(masterVolume);
    if (Number.isFinite(n)) state.masterVolume = Math.min(100, Math.max(0, n));
  }
  if (isStillValid !== undefined) state.isStillValid = isStillValid;
  if (!state.soundOn) {
    state.pending = null;
    sequenceToken++;
  }
  if (state.gentle || !state.soundOn) {
    cancelFade();
    music?.pause();
  }
}

/** True once the first pointerdown/keydown has happened. */
export function isUnlocked() {
  return state.unlocked;
}

/** Registers a listener called with the cue whenever a cue is queued before Audio_Unlock. Returns an unsubscribe function. */
export function onLocked(fn) {
  lockedListeners.add(fn);
  return () => lockedListeners.delete(fn);
}

/** Registers a listener called once Audio_Unlock happens (e.g. to hide the banner). Returns an unsubscribe function. */
export function onUnlock(fn) {
  unlockListeners.add(fn);
  return () => unlockListeners.delete(fn);
}

/**
 * Plays a planned Sound_Cue `{ clips, volume }` (optionally carrying `reminderId` and `stage` for the
 * unlock validity check). Plays nothing while the Sound setting is off. Before Audio_Unlock the cue is
 * queued (replacing any earlier one) and `onLocked` listeners fire.
 * Returns 'played', 'queued' or 'muted'.
 */
export function playCue(cue) {
  if (!cue || !Array.isArray(cue.clips) || !cue.clips.length) return 'muted';
  if (!state.soundOn) return 'muted';
  if (!state.unlocked) {
    state.pending = cue;
    emit(lockedListeners, cue);
    return 'queued';
  }
  playNow(cue);
  return 'played';
}

/** The cue waiting for Audio_Unlock, or null. */
export function pendingCue() {
  return state.pending;
}

// ---------------------------------------------------------------------------
// Legacy helpers used by src/main.js (kept working; they respect the Sound setting).

function legacy(src, volume) {
  if (!state.soundOn) return;
  playElement(src, volume);
}

let music;
let musicWanted = false;
/** Volume the ambience loop should reach (Requirement 18.1, 18.2); 0.10 × 70% until the controller sets it. */
let ambienceTarget = 0.07;
let fadeTimer = null;
const FADE_STEP_MS = 50;

function cancelFade() {
  if (fadeTimer !== null) clearInterval(fadeTimer);
  fadeTimer = null;
}

/**
 * Sets the ambience loop volume (0..1). With `fadeMs > 0` and the loop playing, the volume ramps
 * linearly to `target` over `fadeMs` (Requirement 18.3); any earlier fade is cancelled. A paused loop
 * (Sound off, Gentle_Mode, music off, before Audio_Unlock) just stores the target so it starts there.
 * Calling again with the target of the fade in progress leaves that fade running.
 */
export function setAmbienceVolume(target, { fadeMs = 2000 } = {}) {
  const to = clamp01(target);
  if (to === ambienceTarget && (fadeTimer !== null || !music || music.volume === to)) return;
  ambienceTarget = to;
  cancelFade();
  if (!music) return;
  if (music.paused || !(fadeMs > 0)) {
    music.volume = to;
    return;
  }
  const from = clamp01(music.volume);
  const start = Date.now();
  fadeTimer = setInterval(() => {
    const t = Math.min(1, (Date.now() - start) / fadeMs);
    try {
      music.volume = clamp01(from + (to - from) * t);
    } catch {
      return cancelFade();
    }
    if (t >= 1) cancelFade();
  }, FADE_STEP_MS);
}

/** The ambience volume the engine is heading to (useful for tests and debugging). */
export function ambienceTargetVolume() {
  return ambienceTarget;
}

export const sounds = {
  /** Start or stop the looping haunted ambience. Stays stopped while the Sound setting is off, Gentle_Mode is on, or before Audio_Unlock. */
  music(on) {
    musicWanted = !!on;
    try {
      if (on && state.soundOn && !state.gentle) {
        if (!state.unlocked) return;
        music ??= Object.assign(new Audio('/audio/ambience.ogg'), { loop: true, volume: ambienceTarget });
        if (music.paused) {
          cancelFade();
          music.volume = ambienceTarget; // start at the computed volume, no fade
        }
        music.play()?.catch(() => {});
      } else {
        cancelFade();
        music?.pause();
      }
    } catch { /* ignore */ }
  },
  setAmbienceVolume,
  whisper() { legacy('/audio/ghost-moan.mp3', 0.45); },
  overdue() { legacy('/audio/hit-bassy.mp3', 0.6); },
  snooze() { legacy('/audio/hit-high.mp3', 0.35); },
  exorcise() {
    if (!state.soundOn) return;
    [392, 523, 659, 784, 1047].forEach((f, i) =>
      tone({ freq: f, to: f * 1.5, dur: 0.5, gain: 0.05, delay: i * 0.12 })
    );
  },
  configure,
  playCue,
  onLocked,
  onUnlock,
  isUnlocked,
  pendingCue,
};
