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

  it('creates one Audio instance at ambienceTarget and calls play() when enabled later', async () => {
    const { AudioMock, instances } = createAudioMock();
    vi.stubGlobal('Audio', AudioMock);

    const { sounds, setAmbienceVolume, ambienceTargetVolume } = await import('../src/audio.js');

    // Boot with music off and update ambience target before Audio exists.
    sounds.music(false);
    setAmbienceVolume(0.26, { fadeMs: 2000 });
    expect(ambienceTargetVolume()).toBeCloseTo(0.26, 10);
    expect(AudioMock).not.toHaveBeenCalled();

    // Enabling music later instantiates once with loop: true and current ambienceTarget.
    sounds.music(true);
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(AudioMock).toHaveBeenCalledWith('/audio/ambience.ogg');
    expect(instances[0].loop).toBe(true);
    expect(instances[0].volume).toBeCloseTo(0.26, 10);
    expect(instances[0].play).toHaveBeenCalledTimes(1);

    // Calling sounds.music(true) again reuses the existing instance.
    sounds.music(true);
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(instances[0].play).toHaveBeenCalledTimes(2);
  });

  it('cancels active fades and pauses the created instance when music is disabled', async () => {
    const { AudioMock, instances } = createAudioMock();
    vi.stubGlobal('Audio', AudioMock);

    const { sounds, setAmbienceVolume } = await import('../src/audio.js');
    setAmbienceVolume(0.1, { fadeMs: 0 });
    sounds.music(true);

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

  it('cancels active fades and pauses the created instance when Gentle Mode is enabled', async () => {
    const { AudioMock, instances } = createAudioMock();
    vi.stubGlobal('Audio', AudioMock);

    const { sounds, configure, setAmbienceVolume } = await import('../src/audio.js');
    setAmbienceVolume(0.1, { fadeMs: 0 });
    sounds.music(true);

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
  });

  it('retries music playback on autoplay unlock when musicWanted is true', async () => {
    let blocked = true;
    const instances = [];
    const AudioMock = vi.fn(function MockAudio(src) {
      const instance = {
        src,
        loop: false,
        volume: 1,
        paused: true,
        play: vi.fn(() => {
          if (blocked) return Promise.reject(new Error('Autoplay blocked'));
          instance.paused = false;
          return Promise.resolve();
        }),
        pause: vi.fn(() => {
          instance.paused = true;
        }),
      };
      instances.push(instance);
      return instance;
    });

    const listeners = new Map();
    vi.stubGlobal('Audio', AudioMock);
    vi.stubGlobal('window', {
      addEventListener: vi.fn((type, fn) => listeners.set(type, fn)),
      removeEventListener: vi.fn((type) => listeners.delete(type)),
    });

    const { sounds } = await import('../src/audio.js');
    sounds.music(true);
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(instances[0].paused).toBe(true);

    // User gesture unlocks autoplay and retries sounds.music(true).
    blocked = false;
    listeners.get('pointerdown')?.();
    expect(AudioMock).toHaveBeenCalledTimes(1);
    expect(instances[0].play).toHaveBeenCalledTimes(2);
    expect(instances[0].paused).toBe(false);
  });
});
