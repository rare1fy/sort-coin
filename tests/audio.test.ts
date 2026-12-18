import { afterEach, describe, expect, it, vi } from 'vitest';
import { sceneIds } from '../src/audio/scenes';
import { MintAudio } from '../src/audio/sfx';
import { SFX_BASE64 } from '../src/assets/sfxData';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Ambience on launch', () => {
  it('gives every scene an equal slot except the last one heard', () => {
    const audio = new MintAudio();
    for (const previous of [undefined, ...sceneIds]) {
      const choices = sceneIds.filter(id => id !== previous);
      const draws = choices.map((_, i) => {
        audio.startSession(previous && { muted: false, scene: previous }, () => (i + 0.5) / choices.length);
        return audio.scene;
      });
      expect(draws).toEqual(choices);
    }
  });

  it('never restores retired summer ambience, including on unmute or volume restore', () => {
    const audio = new MintAudio();
    const saved = JSON.parse('{"muted":true,"scene":"summer","lastScene":"summer","roomVolume":1}');
    expect(sceneIds).not.toContain('summer');
    audio.startSession(saved);
    expect(audio.scene).toBe('off');
    audio.muted = false;
    expect(sceneIds).toContain(audio.scene);
    expect(audio.roomVolume).toBe(1);
    audio.restore({ ...saved, scene: 'off', muted: false });
    audio.chooseVolume(2);
    expect(sceneIds).toContain(audio.scene);
    audio.startSession({ ...saved, muted: false });
    expect(sceneIds).toContain(audio.scene);
  });

  it('keeps manual choices through pauses and profile restores, then rerolls only the scene', () => {
    const audio = new MintAudio();
    const random = vi.fn(() => 0);
    audio.startSession({ muted: false, effects: false, roomVolume: 1 }, random);
    audio.chooseScene('train');
    const saved = audio.preferences;
    audio.setVisible(false);
    audio.setVisible(true);
    expect(audio.scene).toBe('train');
    audio.chooseScene('fire');
    audio.restore(saved);
    expect(audio.preferences).toEqual(saved);
    expect(random).toHaveBeenCalledTimes(1);
    audio.startSession(saved, random);
    expect(audio.preferences).toEqual({ muted: false, effects: false, roomVolume: 1, scene: 'rain', lastScene: 'rain' });
    expect(saved.scene).toBe('train');
  });

  it('leaves a muted mix or a disabled ambience off and remembers its previous scene', () => {
    const audio = new MintAudio();
    const random = vi.fn(() => 0);
    audio.startSession({ muted: true, scene: 'train', roomVolume: 3 }, random);
    expect(audio.scene).toBe('off');
    audio.muted = false;
    expect([audio.scene, audio.roomVolume]).toEqual(['train', 3]);
    audio.chooseScene('off');
    audio.startSession(audio.preferences, random);
    expect([audio.scene, audio.effects]).toEqual(['off', true]);
    audio.chooseVolume(2);
    expect(audio.scene).toBe('train');
    expect(random).not.toHaveBeenCalled();
  });
});

describe('Sound feedback on mini-game hosts', () => {
  it.each([true, false])('reserves headroom and softens only overlapping attacks (compressor: %s)', compressed => {
    vi.useFakeTimers();
    const hits: { time: number; level: number }[] = [];
    const destination = {};
    const direct: { value: number }[] = [];
    const compressor = {
      threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
      attack: { value: 0 }, release: { value: 0 }, connect: vi.fn(),
    };
    const ctx = {
      currentTime: 1, destination,
      createDynamicsCompressor: compressed ? () => compressor : undefined,
      createGain: () => ({
        gain: { value: 1 },
        connect(target: object) { if (target === destination) direct.push(this.gain); },
      }),
      createBuffer: (_n: number, size: number) => ({ getChannelData: () => new Float32Array(size) }),
      createBufferSource: () => ({
        level: 0,
        connect(node: GainNode) { this.level = node.gain.value; },
        start(time: number) { hits.push({ time, level: this.level }); },
        stop() {},
      }),
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.chooseScene('off');
    audio.unlock();
    expect(direct).toHaveLength(1);
    expect(direct[0].value).toBeGreaterThan(compressed ? 0.8 : 0.5);
    expect(direct[0].value).toBeLessThanOrEqual(compressed ? 0.85 : 0.55);
    if (compressed) expect(compressor.connect).toHaveBeenCalledWith(expect.objectContaining({ gain: direct[0] }));

    // Three identical landings queued in one frame, out of time order.
    for (const delay of [0, 0.08, 0.004]) audio.playMove(1, 2, 0, 'move', delay);
    expect(hits.map(h => h.time)).toEqual([1, 1.08, 1.004]);
    expect(hits[1].level).toBeGreaterThan(hits[0].level * 0.95);
    expect(hits[2].level).toBeLessThan(hits[0].level * 0.45);
    expect(hits[2].level).toBeGreaterThan(hits[0].level * 0.3);
    audio.muted = true;
    audio.muted = false;

    // Even identical in-phase attacks have a bounded sum. No coins are
    // skipped and the next isolated hit recovers the original strength.
    hits.length = 0;
    for (let i = 0; i < 8; i++) audio.playMove(1);
    expect(hits).toHaveLength(8);
    expect(hits.every(h => h.time === 1 && h.level > 0)).toBe(true);
    expect(hits.reduce((sum, h) => sum + h.level, 0)).toBeLessThan(1.8 * hits[0].level);
    ctx.currentTime += 0.1;
    audio.playMove(1);
    expect(hits[8].level / hits[0].level).toBeCloseTo(1, 1);
  });

  it('plays one cached, bounded voice per floating cue and obeys effects, mute and visibility', () => {
    vi.useFakeTimers();
    const start = vi.fn();
    const pcm: Float32Array[] = [];
    const ctx = {
      currentTime: 1, destination: {},
      createGain: () => ({ gain: { value: 1 }, connect() {} }),
      createBuffer: (_n: number, size: number) => {
        const data = new Float32Array(size);
        pcm.push(data);
        return { getChannelData: () => data };
      },
      createBufferSource: () => ({ start, connect() {}, stop() {} }),
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.restore({ muted: false, effects: false, scene: 'train' });
    audio.playPraise(0);
    expect(start).not.toHaveBeenCalled();
    audio.restore({ muted: false, effects: true, scene: 'off' });
    audio.playPraise(0);
    ctx.currentTime += 3;
    audio.playPraise(14);
    expect(start).toHaveBeenCalledTimes(2);
    expect(pcm).toHaveLength(1);
    expect(pcm[0][0]).toBe(0);
    expect(Math.abs(pcm[0][pcm[0].length - 1])).toBe(0);
    const peak = Math.max(...pcm[0].map(Math.abs));
    expect(peak).toBeGreaterThan(0.25);
    expect(peak).toBeLessThan(0.65);
    audio.muted = true;
    audio.playPraise(2);
    audio.muted = false;
    audio.setVisible(false);
    audio.playPraise(3);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('does not substitute a notification tone on hosts without sample buffers', () => {
    vi.useFakeTimers();
    const createOscillator = vi.fn();
    const ctx = { currentTime: 1, destination: {}, createOscillator, createGain: () => ({ gain: { value: 1 }, connect() {} }) };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.playPraise(2);
    expect(createOscillator).not.toHaveBeenCalled();
  });

  it('saves the smash for a broken box and plays one unlock for simultaneous rewards', () => {
    vi.useFakeTimers();
    const levels: number[] = [];
    const ctx = {
      currentTime: 1, destination: {},
      createGain: () => ({ gain: { value: 1 }, connect() {} }),
      createBuffer: (_n: number, size: number) => ({ getChannelData: () => new Float32Array(size) }),
      decodeAudioData: (_data: ArrayBuffer, done: (buf: object) => void) => done({}),
      createBufferSource: () => ({
        connect(node: GainNode) { levels.push(node.gain.value); }, start() {}, stop() {},
      }),
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx, base64ToArrayBuffer: () => new ArrayBuffer(1) });
    const audio = new MintAudio();
    audio.chooseScene('off');
    audio.unlock();
    vi.runAllTimers();
    audio.playMechanicHit('box', false);
    ctx.currentTime += 0.2;
    audio.playMechanicHit('box', true);
    expect(levels[0]).toBeLessThan(levels[1] * 0.6);
    ctx.currentTime += 0.2;
    audio.playSlotUnlock(1);
    audio.playSlotUnlock();
    expect(levels).toHaveLength(3);
    ctx.currentTime += 0.2;
    audio.playSlotUnlock();
    expect(levels).toHaveLength(4);
  });

  it('keeps cold sounds audible without synthesizing complete takes on a touch or during the camera move', () => {
    vi.useFakeTimers();
    const takes: number[] = [];
    const voices: { start: ReturnType<typeof vi.fn>; onended?: () => void; loop?: boolean }[] = [];
    const ctx = {
      sampleRate: 48000, currentTime: 0, destination: {},
      createGain: vi.fn(() => ({ gain: { value: 0 }, connect() {} })),
      createStereoPanner: vi.fn(() => ({ pan: { value: 0 }, connect() {} })),
      createBuffer: (channels: number, count: number, sampleRate: number) => {
        takes.push(count);
        const data = Array.from({ length: channels }, () => new Float32Array(count));
        return { sampleRate, length: count, getChannelData: (i: number) => data[i] };
      },
      createBufferSource: () => {
        const src = { start: vi.fn(), stop() {}, connect() {}, disconnect() {} };
        voices.push(src);
        return src;
      },
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.unlock();
    audio.playSelect(10, 0);
    expect(voices.length).toBeGreaterThanOrEqual(10);
    expect(voices.every(s => s.start.mock.calls.length === 1)).toBe(true);
    expect(takes.filter(n => n > 1200)).toEqual([]);
    audio.setTransitioning(true);
    vi.runAllTimers();
    const budget = takes.length;
    for (let i = 0; i < 15; i++) {
      ctx.currentTime += 0.03;
      audio.playFidget('rim', 3, 0.5, -0.4);
      audio.playFidget('drop', 2, 0.5, 0.7);
    }
    expect(takes.length).toBe(budget);
    expect(voices.length).toBeGreaterThan(30);
    audio.setTransitioning(false);
    vi.runAllTimers();
    expect(takes.some(n => n > 1200 && n < 10000)).toBe(true);
    expect(voices.filter(s => s.loop)).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
    const warm = takes.length;
    const finish = () => voices.splice(0).forEach(src => { if (!src.loop) src.onended?.(); });
    finish();
    const routes = ctx.createGain.mock.calls.length + ctx.createStereoPanner.mock.calls.length;
    for (let i = 0; i < 40; i++) {
      ctx.currentTime += 0.16;
      audio.playFidget('rub', 4, 0.52, i % 2 ? -0.4 : 0.3);
      finish();
    }
    expect(ctx.createGain.mock.calls.length + ctx.createStereoPanner.mock.calls.length - routes).toBeLessThanOrEqual(4);
    expect(takes).toHaveLength(warm);
  });

  it('keeps the master, effects and environment independent across saves and legacy mute flags', () => {
    const a = new MintAudio();
    a.restore({ muted: true });
    expect([a.muted, a.effects, a.scene]).toEqual([true, false, 'off']);
    a.muted = false;
    expect([a.effects, a.scene]).toEqual([true, 'rain']);
    a.chooseScene('fire');
    a.toggleEffects();
    a.muted = true;
    const b = new MintAudio();
    b.restore(a.preferences);
    expect([b.muted, b.effects, b.scene]).toEqual([true, false, 'off']);
    b.muted = false;
    expect([b.effects, b.scene]).toEqual([false, 'fire']);
    b.chooseScene('off');
    expect(b.muted).toBe(true);
    b.toggleEffects();
    expect([b.muted, b.effects, b.scene]).toEqual([false, true, 'off']);
    b.toggleEffects();
    b.chooseScene('rain');
    expect([b.muted, b.effects, b.scene]).toEqual([false, false, 'rain']);
  });

  it('persists soundscape and independent volume across muted and legacy saves', () => {
    for (const scene of sceneIds) {
      const a = new MintAudio();
      a.chooseScene(scene);
      a.chooseVolume(3);
      a.toggleEffects();
      a.muted = true;
      const b = new MintAudio();
      b.restore(a.preferences);
      expect(b.scene).toBe('off');
      b.muted = false;
      expect([b.scene, b.roomVolume, b.effects]).toEqual([scene, 3, false]);
      b.toggleEffects();
      b.chooseScene('off');
      a.restore(b.preferences);
      a.chooseVolume(1);
      expect([a.scene, a.roomVolume, a.effects]).toEqual([scene, 1, true]);
      a.restore({ muted: false, scene: 'unknown' as never, roomVolume: 7 as never });
      expect([a.scene, a.roomVolume]).toEqual(['rain', 2]);
    }
  });

  it('starts only on interaction, loops independently of effects, and handles hide during an interruption', () => {
    vi.useFakeTimers();
    const callbacks: Record<string, () => void> = {};
    const playing = new Set<{ loop: boolean }>();
    const loops = () => [...playing].filter(s => s.loop).length;
    const context = {
      currentTime: 1, sampleRate: 24000, destination: {},
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      createBuffer: (n: number, length: number) => {
        const samples = Array.from({length: n}, () => new Float32Array(length));
        return { getChannelData: (c: number) => samples[c] };
      },
      createBufferSource: () => ({
        loop: false, connect() {}, start() { playing.add(this); }, stop() { playing.delete(this); },
      }),
    };
    const factory = vi.fn(() => context);
    vi.stubGlobal('wx', {
      createWebAudioContext: factory,
      base64ToArrayBuffer: () => new ArrayBuffer(1),
      onAudioInterruptionBegin: (cb: () => void) => { callbacks.interrupt = cb; },
      onAudioInterruptionEnd: (cb: () => void) => { callbacks.back = cb; },
    });
    const audio = new MintAudio();
    audio.restore({ muted: false, scene: 'fire' });
    audio.setVisible(true);
    expect(factory).not.toHaveBeenCalled();
    audio.unlock();
    audio.unlock();
    vi.runAllTimers();
    expect(loops()).toBe(2);
    audio.playSelect(5);
    expect(playing.size).toBeGreaterThan(2);
    audio.toggleEffects();
    audio.playFidget('coin', 2, 1);
    expect(playing.size).toBe(2);
    callbacks.interrupt();
    audio.setVisible(false);
    callbacks.back();
    expect(playing.size).toBe(0);
    audio.setVisible(true);
    expect(loops()).toBe(2);
    audio.chooseScene('rain');
    vi.runAllTimers();
    expect(loops()).toBe(2);
    audio.muted = true;
    expect(playing.size).toBe(0);
    expect(factory).toHaveBeenCalledOnce();
  });

  it('keeps the current room audible until the last preview is ready and drops stale builds', () => {
    vi.useFakeTimers();
    let builds = 0;
    const sources: Array<{ stop: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> }> = [];
    const ctx = {
      state: 'running', currentTime: 1, destination: {},
      createGain: () => ({ gain: { value: 1 }, connect() {} }),
      createBuffer: (n: number, size: number) => {
        builds++;
        const data = Array.from({ length: n }, () => new Float32Array(size));
        return { getChannelData: (c: number) => data[c] };
      },
      createBufferSource: () => {
        const s = { start: vi.fn(), stop: vi.fn(), connect() {} };
        sources.push(s);
        return s;
      },
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const a = new MintAudio();
    a.restore({ effects: false, muted: false, scene: 'rain' });
    a.unlock();
    vi.runAllTimers();
    expect(sources).toHaveLength(2);
    ctx.currentTime = 2;
    a.chooseScene('sea');
    vi.advanceTimersByTime(9);
    a.chooseScene('night');
    a.chooseScene('shop');
    a.setTransitioning(true);
    vi.runAllTimers();
    expect(a.roomStatus).toBe('loading');
    expect(sources[0].stop).not.toHaveBeenCalled();
    expect(sources).toHaveLength(2);
    a.setTransitioning(false);
    vi.runAllTimers();
    expect(a.roomStatus).toBe('ready');
    expect(sources).toHaveLength(4);
    expect(sources[0].stop.mock.calls[0][0]).toBeGreaterThan(sources[2].start.mock.calls[0][0]);
    const n = builds;
    ctx.currentTime = 3;
    a.chooseScene('rain');
    expect(a.roomStatus).toBe('ready');
    expect(builds).toBe(n);
    a.chooseScene('train');
    vi.runAllTimers();
    a.chooseScene('shop'); // Evicted once rain and train took the two slots.
    expect(a.roomStatus).toBe('loading');
    a.chooseScene('off');
    vi.runAllTimers();
    expect(sources).toHaveLength(8);
    expect(sources.every(s => s.stop.mock.calls.length === 1)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('decodes incrementally, supports callbacks and caps pending merge sounds', () => {
    vi.useFakeTimers();
    const callbacks: Record<string, () => void> = {};
    let active = 0, peak = 0;
    const decode = vi.fn((_data: ArrayBuffer, done: (buf: object) => void) => done({}));
    const context = {
      currentTime: 0,
      state: 'suspended',
      destination: {},
      resume() { this.state = 'running'; },
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      decodeAudioData: decode,
      createBufferSource: () => ({
        start() { peak = Math.max(peak, ++active); },
        stop() { active--; },
        connect() {},
      }),
    };
    vi.stubGlobal('wx', {
      createWebAudioContext: () => context,
      base64ToArrayBuffer: () => new ArrayBuffer(1),
      onAudioInterruptionBegin: (f: () => void) => { callbacks.pause = f; },
      onAudioInterruptionEnd: (f: () => void) => { callbacks.resume = f; },
    });
    const audio = new MintAudio();
    audio.unlock();
    audio.playButton();
    expect(decode).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(decode).toHaveBeenCalledTimes(3);
    vi.runAllTimers();
    expect(decode).toHaveBeenCalledTimes(Object.keys(SFX_BASE64).length);
    for (let i = 0; i < 8; i++) audio.playMerge(i + 1, true);
    expect(peak).toBe(24);
    callbacks.pause();
    audio.playButton();
    expect(active).toBe(0);
    callbacks.resume();
    audio.playButton();
    expect(active).toBe(1);
    audio.setVisible(false);
    audio.playVictory();
    expect(active).toBe(0);
    audio.setVisible(true);
    audio.playSelect(2);
    expect(active).toBe(2);
    audio.muted = true;
    audio.playDeal(8);
    expect(active).toBe(0);
  });

  it('does not throw on unavailable audio or decode while muted', () => {
    const create = vi.fn(() => { throw new Error('unavailable'); });
    vi.stubGlobal('wx', { createWebAudioContext: create });
    const audio = new MintAudio();
    audio.muted = true;
    audio.unlock();
    expect(create).not.toHaveBeenCalled();
    audio.muted = false;
    expect(() => audio.playMove(4)).not.toThrow();
  });
});
