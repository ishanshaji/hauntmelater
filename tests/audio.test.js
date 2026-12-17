import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

function createAudioMock({ playRejects = false } = {}) {
  const instances = [];
  const AudioMock = vi.fn(function MockAudio(src) {
    const instance = {
      src,
      loop: false,
      volume: 1,
      paused: true,
      currentTime: 0,
      play: vi.fn(() => {
        if (playRejects) {
          return Promise.reject(new Error('Autoplay blocked'));
        }
        instance.paused = false;
        return Promise.resolve();
      }),
      pause: vi.fn(() => {
        instance.paused = true;
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    instances.push(instance);
    return instance;
  });
  return { AudioMock, instances };
}

function createWindowMock() {
  const listeners = new Map();
  const win = {
    addEventListener: vi.fn((type, fn) => listeners.set(type, fn)),
    removeEventListener: vi.fn((type) => listeners.delete(type)),
  };
  return {
    win,
    trigger(type) {
      listeners.get(type)?.();
    },
  };
}

describe('sounds.music lazy ambience instantiation', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not construct Audio when sounds.music(false) is called', async () => {
    const { AudioMock } = createAudioMock();
    vi.stubGlobal('Audio', AudioMock);

    const { sounds } = await import('../src/audio.js');
    expect(() => sounds.music(false)).not.toThrow();
    expect(AudioMock).not.toHaveBeenCalled();
  });

  it('does not construct Audio when soundOn is false', async () => {
    const { AudioMock } = createAudioMock();
    vi.stubGlobal('Audio', AudioMock);

    const { sounds, configure } = await import('../src/audio.js');
    configure({ soundOn: false, gentle: false });
    sounds.music(true);

    expect(AudioMock).not.toHaveBeenCalled();
  });

  it('does not construct Audio when gentle mode is true', async () => {
    const { AudioMock } = createAudioMock();
    vi.stubGlobal('Audio', AudioMock);

    const { sounds, configure } = await import('../src/audio.js');
    configure({ soundOn: true, gentle: true });
    sounds.music(true);

    expect(AudioMock).not.toHaveBeenCalled();
  });

  it('defers Audio instantiation until pointerdown unlock and starts at ambienceTarget', async () => {
    const { AudioMock, instances } = createAudioMock();
    const { win, trigger } = createWindowMock();
    vi.stubGlobal('Audio', AudioMock);
    vi.stubGlobal('window', win);

    const { sounds, setAmbienceVolume, ambienceTargetVolume } = await import('../src/audio.js');

    // Boot with music wanted and update ambience target before unlock.
    setAmbienceVolume(0.26, { fadeMs: 2000 });
    sounds.music(true);
    expect(ambienceTargetVolume()).toBeCloseTo(0.26, 10);
    expect(AudioMock).not.toHaveBeenCalled();

    // First pointerdown unlocks autoplay and instantiates ambience once at ambienceTarget.
    trigger('pointerdown');
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(AudioMock).toHaveBeenCalledWith('/audio/ambience.ogg');
    expect(instances[0].loop).toBe(true);
    expect(instances[0].volume).toBeCloseTo(0.26, 10);
    expect(instances[0].play).toHaveBeenCalledTimes(1);
    expect(instances[0].paused).toBe(false);

    // Calling sounds.music(true) again reuses the existing instance.
    sounds.music(true);
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(instances[0].play).toHaveBeenCalledTimes(2);
  });

  it('defers Audio instantiation until keydown unlock when musicWanted is true', async () => {
    const { AudioMock, instances } = createAudioMock();
    const { win, trigger } = createWindowMock();
    vi.stubGlobal('Audio', AudioMock);
    vi.stubGlobal('window', win);

    const { sounds } = await import('../src/audio.js');

    sounds.music(true);
    expect(AudioMock).not.toHaveBeenCalled();

    trigger('keydown');
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(AudioMock).toHaveBeenCalledWith('/audio/ambience.ogg');
    expect(instances[0].play).toHaveBeenCalledTimes(1);
    expect(instances[0].paused).toBe(false);
  });

  it('creates one Audio instance at ambienceTarget when enabled after unlock', async () => {
    const { AudioMock, instances } = createAudioMock();
    const { win, trigger } = createWindowMock();
    vi.stubGlobal('Audio', AudioMock);
    vi.stubGlobal('window', win);

    const { sounds, setAmbienceVolume, ambienceTargetVolume } = await import('../src/audio.js');

    // Boot with music off, unlock on first gesture, then update target and enable music later.
    sounds.music(false);
    trigger('pointerdown');
    setAmbienceVolume(0.26, { fadeMs: 2000 });
    expect(ambienceTargetVolume()).toBeCloseTo(0.26, 10);
    expect(AudioMock).not.toHaveBeenCalled();

    sounds.music(true);
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(AudioMock).toHaveBeenCalledWith('/audio/ambience.ogg');
    expect(instances[0].loop).toBe(true);
    expect(instances[0].volume).toBeCloseTo(0.26, 10);
    expect(instances[0].play).toHaveBeenCalledTimes(1);
  });

  it('does not construct Audio on unlock if musicOn, soundOn, or gentleMode is disabled before first gesture', async () => {
    // Case 1: musicOn disabled before unlock
    {
      const { AudioMock } = createAudioMock();
      const { win, trigger } = createWindowMock();
      vi.stubGlobal('Audio', AudioMock);
      vi.stubGlobal('window', win);

      const { sounds } = await import('../src/audio.js');
      sounds.music(true);
      sounds.music(false);
      trigger('pointerdown');
      expect(AudioMock).not.toHaveBeenCalled();
    }

    // Case 2: soundOn disabled before unlock
    vi.resetModules();
    {
      const { AudioMock } = createAudioMock();
      const { win, trigger } = createWindowMock();
      vi.stubGlobal('Audio', AudioMock);
      vi.stubGlobal('window', win);

      const { sounds, configure } = await import('../src/audio.js');
      sounds.music(true);
      configure({ soundOn: false });
      trigger('pointerdown');
      expect(AudioMock).not.toHaveBeenCalled();
    }

    // Case 3: gentleMode enabled before unlock
    vi.resetModules();
    {
      const { AudioMock } = createAudioMock();
      const { win, trigger } = createWindowMock();
      vi.stubGlobal('Audio', AudioMock);
      vi.stubGlobal('window', win);

      const { sounds, configure } = await import('../src/audio.js');
      sounds.music(true);
      configure({ gentle: true });
      trigger('keydown');
      expect(AudioMock).not.toHaveBeenCalled();
    }
  });

  it('cancels active fades and pauses the created instance when music is disabled after unlock', async () => {
    const { AudioMock, instances } = createAudioMock();
    const { win, trigger } = createWindowMock();
    vi.stubGlobal('Audio', AudioMock);
    vi.stubGlobal('window', win);

    const { sounds, setAmbienceVolume } = await import('../src/audio.js');
    setAmbienceVolume(0.1, { fadeMs: 0 });
    sounds.music(true);
    trigger('pointerdown');

    const inst = instances[0];
    expect(inst.paused).toBe(false);

    // Start a 2-second fade from 0.1 to 0.34.
    setAmbienceVolume(0.34, { fadeMs: 2000 });
    vi.advanceTimersByTime(500);
    const midVolume = inst.volume;
    expect(midVolume).toBeGreaterThan(0.1);
    expect(midVolume).toBeLessThan(0.34);

    // Disabling music cancels the fade and pauses playback.
    sounds.music(false);
    expect(inst.pause).toHaveBeenCalledTimes(1);
    expect(inst.paused).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(inst.volume).toBeCloseTo(midVolume, 10);
  });

  it('cancels active fades and pauses the created instance when Gentle Mode or soundOn is toggled after unlock', async () => {
    const { AudioMock, instances } = createAudioMock();
    const { win, trigger } = createWindowMock();
    vi.stubGlobal('Audio', AudioMock);
    vi.stubGlobal('window', win);

    const { sounds, configure, setAmbienceVolume } = await import('../src/audio.js');
    setAmbienceVolume(0.1, { fadeMs: 0 });
    sounds.music(true);
    trigger('pointerdown');

    const inst = instances[0];
    setAmbienceVolume(0.34, { fadeMs: 2000 });
    vi.advanceTimersByTime(500);
    const midVolume = inst.volume;
    expect(midVolume).toBeGreaterThan(0.1);
    expect(midVolume).toBeLessThan(0.34);

    configure({ gentle: true });
    expect(inst.pause).toHaveBeenCalledTimes(1);
    expect(inst.paused).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(inst.volume).toBeCloseTo(midVolume, 10);

    // Re-enable gentle off and resume, then mute soundOn
    configure({ gentle: false });
    sounds.music(true);
    expect(inst.paused).toBe(false);

    configure({ soundOn: false });
    expect(inst.pause).toHaveBeenCalledTimes(2);
    expect(inst.paused).toBe(true);
  });
});

describe('public/audio/ asset size budget and mono encoding', () => {
  const AUDIO_DIR = resolve(import.meta.dirname, '..', 'public', 'audio');
  const MAX_TOTAL_BYTES = 350_000;
  const MAX_STAGE3_BYTES = 160_000;
  const FILE_BUDGETS = {
    'ambience.ogg': 190_000,
    'ghost-moan.mp3': 125_000,
    'hit-bassy.mp3': 35_000,
    'hit-high.mp3': 35_000,
  };

  it('keeps every audio asset and total public/audio/ size within byte budgets', () => {
    const files = readdirSync(AUDIO_DIR).sort();
    expect(files).toEqual(Object.keys(FILE_BUDGETS).sort());

    const sizes = Object.fromEntries(
      files.map((name) => [name, statSync(resolve(AUDIO_DIR, name)).size]),
    );

    for (const [name, maxBytes] of Object.entries(FILE_BUDGETS)) {
      expect(sizes[name], `${name} exceeds ${maxBytes} B budget`).toBeGreaterThan(0);
      expect(sizes[name], `${name} exceeds ${maxBytes} B budget`).toBeLessThanOrEqual(maxBytes);
    }

    const stage3Bytes = sizes['hit-bassy.mp3'] + sizes['ghost-moan.mp3'];
    expect(stage3Bytes).toBeLessThanOrEqual(MAX_STAGE3_BYTES);

    const totalBytes = Object.values(sizes).reduce((sum, n) => sum + n, 0);
    expect(totalBytes).toBeLessThanOrEqual(MAX_TOTAL_BYTES);
  });

  it('encodes all MP3 cues as mono without ID3v2 metadata tags', () => {
    for (const name of ['ghost-moan.mp3', 'hit-bassy.mp3', 'hit-high.mp3']) {
      const buf = readFileSync(resolve(AUDIO_DIR, name));
      // No ID3v2 header at start of file.
      expect(buf.subarray(0, 3).toString('ascii'), `${name} should not contain ID3v2 tag`).not.toBe('ID3');
      // Valid MPEG-1 Layer III frame sync (0xFF 0xFB or 0xFF 0xFA).
      expect(buf[0], `${name} missing MPEG frame sync`).toBe(0xff);
      expect(buf[1] & 0xe0, `${name} missing MPEG frame sync`).toBe(0xe0);
      // Channel mode bits (bits 7..6 of byte 3): 0b11 === single channel (mono).
      const channelMode = (buf[3] >> 6) & 0x03;
      expect(channelMode, `${name} should be mono (channelMode=3)`).toBe(3);
    }
  });

  it('encodes ambience.ogg as single-channel (mono) Ogg Vorbis', () => {
    const buf = readFileSync(resolve(AUDIO_DIR, 'ambience.ogg'));
    expect(buf.subarray(0, 4).toString('ascii')).toBe('OggS');
    const vorbisMarker = Buffer.from('\x01vorbis', 'latin1');
    const idx = buf.indexOf(vorbisMarker);
    expect(idx).toBeGreaterThan(0);
    // Vorbis identification header: 7 bytes ("\x01vorbis") + 4 bytes version + 1 byte audio_channels.
    const channels = buf[idx + 11];
    expect(channels).toBe(1);
  });
});
