import { afterEach, describe, expect, it, vi } from 'vitest';
import { sceneIds } from '../src/audio/scenes';
import { Ambience, type AmbienceScene } from '../src/audio/ambience';

afterEach(() => { vi.useRealTimers(); });

function setup(scene: AmbienceScene = 'rain') {
  vi.useFakeTimers();
  const sources: { buffer?: AudioBuffer; loop: boolean; start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn> }[] = [];
  const ramps: number[] = [];
  const ctx = {
    currentTime: 0,
    state: 'running',
    createBuffer: vi.fn((count: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: count }, () => new Float32Array(length));
      return { numberOfChannels: count, length, sampleRate, getChannelData: (channel: number) => data[channel] };
    }),
    createBufferSource() {
      const s = { start: vi.fn(), stop: vi.fn(), loop: false, connect() {} };
      sources.push(s);
      return s;
    },
    createGain: () => ({ connect() {}, gain: {
      cancelScheduledValues() {}, setValueAtTime() {},
      linearRampToValueAtTime: (v: number) => ramps.push(v),
    } }),
  };
  const sound = new Ambience(ctx as unknown as AudioContext, {} as AudioNode, scene);
  return { sound, ctx, sources, ramps };
}

describe('Ambient loops', () => {
  it.each(sceneIds)('keeps %s stereo, seamless, quiet and below 3 MiB', scene => {
    const { sound, sources } = setup(scene);
    sound.setActive(true);
    vi.runAllTimers();
    expect(sources).toHaveLength(2);
    const buffers = sources.map(s => s.buffer!);
    expect(buffers[0].length).not.toBe(buffers[1].length);
    expect(buffers.reduce((sum, b) => sum + 4 * b.length * b.numberOfChannels, 0)).toBeLessThan(3 * 1024 ** 2);
    for (const s of sources) {
      expect(s.loop).toBe(true);
      expect(s.buffer!.numberOfChannels).toBe(2);
      const right = s.buffer!.getChannelData(1);
      expect(s.buffer!.getChannelData(0).some((x, i) => Math.abs(x - right[i]) > 0.01)).toBe(true);
    }
    for (const channel of [0, 1]) {
      const [room, detail] = buffers.map(b => b.getChannelData(channel));
      for (const x of [room, detail]) expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThan(0.012);
      const frames = 60 * buffers[0].sampleRate;
      let sum = 0, peak = 0;
      for (let i = 0; i < frames; i++) {
        const value = room[i % room.length] + detail[i % detail.length];
        sum += value * value;
        peak = Math.max(peak, Math.abs(value));
      }
      const rms = Math.sqrt(sum / frames);
      expect(rms).toBeGreaterThan(0.019);
      expect(rms).toBeLessThan(0.026);
      expect(peak).toBeLessThan(0.2);
    }
  });

  it('does no synthesis on the input callback and pauses unfinished work in the background', () => {
    const { sound, ctx, sources } = setup();
    sound.setActive(true);
    expect(ctx.createBuffer).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    sound.setActive(false);
    vi.runAllTimers();
    expect(sources).toHaveLength(0);
    expect(ctx.createBuffer).toHaveBeenCalledTimes(1);
    sound.setActive(true);
    vi.runAllTimers();
    expect(sources).toHaveLength(2);
    expect(ctx.createBuffer).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fades out once, reuses buffers without overlap and stops immediately on suspension', () => {
    const { sound, ctx, sources, ramps } = setup('fire');
    sound.setActive(true);
    vi.runAllTimers();
    sound.setActive(true);
    expect(sources).toHaveLength(2);
    ctx.currentTime = 0.3;
    sound.setActive(false);
    sound.setActive(false);
    const stoppedAt = sources[0].stop.mock.calls[0][0];
    expect(stoppedAt).toBeGreaterThan(ctx.currentTime);
    sound.setActive(true);
    expect(sources).toHaveLength(4);
    for (let i = 0; i < 2; i++) {
      expect(sources[i].stop).toHaveBeenCalledOnce();
      expect(sources[i + 2].start).toHaveBeenCalledWith(stoppedAt);
      expect(sources[i + 2].buffer).toBe(sources[i].buffer);
    }
    ctx.state = 'suspended';
    ctx.currentTime = 0.8;
    sound.setActive(false);
    expect(sources[3].stop).toHaveBeenCalledWith(ctx.currentTime);
    expect(ramps).toEqual([1, 0, 1, 0]);
  });
});
