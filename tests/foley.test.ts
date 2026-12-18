import { describe, expect, it } from 'vitest';
import { makeFoley, type FoleyKind } from '../src/audio/foley';

const kinds: FoleyKind[] = ['tap', 'edge', 'riffle', 'rub', 'seat', 'catch', 'felt',
  'spin', 'groove', 'frame', 'corner', 'praise'];

function render(kind: FoleyKind, take: number, sampleRate = 48000) {
  const ctx = {
    sampleRate,
    createBuffer(channels: number, n: number, rate: number) {
      const data = new Float32Array(n * channels);
      return { numberOfChannels: channels, sampleRate: rate, getChannelData: () => data };
    },
  } as unknown as AudioContext;
  const clip = makeFoley(ctx, kind, take);
  expect(clip.numberOfChannels).toBe(1);
  expect(clip.sampleRate).toBe(Math.min(sampleRate, 48000));
  return clip.getChannelData(0);
}

const rms = (d: Float32Array) => Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
const brightness = (d: Float32Array) => rms(d.map((x, i) => x - (d[i - 1] ?? 0))) / rms(d);

describe('Close-miked case and coin sounds', () => {
  it('keeps the rim crisp at phone rates without replacing the coin body with hiss', () => {
    // First-difference RMS / signal RMS for the original 48 kHz pickup,
    // landing and wave recordings averaged 0.71, 0.99 and 1.14 respectively.
    // A relative check against the wood alone allowed every sound to go dull.
    for (const rate of [44100, 48000]) for (let take = 0; take < 3; take++) {
      for (const kind of ['tap', 'edge', 'riffle'] as const) {
        const b = brightness(render(kind, take, rate));
        expect(b).toBeGreaterThan(0.67);
        expect(b).toBeLessThan(1.14);
      }
      const seat = brightness(render('seat', take, rate));
      expect(seat).toBeGreaterThan(0.38);
      expect(seat).toBeLessThan(0.66);
    }
  });

  it('renders short, clean takes with headroom and no DC offset on mobile or desktop', () => {
    for (const rate of [22050, 44100, 48000, 96000]) {
      for (const kind of kinds) for (let take = 0; take < 3; take++) {
        const d = render(kind, take, rate);
        expect(d.length).toBeLessThan(Math.min(rate, 48000) * 0.17);
        expect(Math.abs(d[0]) + Math.abs(d[d.length - 1])).toBe(0);
        expect(d.every(x => Math.abs(x) < 0.81)).toBe(true);
        expect(Math.abs(d.reduce((s, x) => s + x, 0) / d.length)).toBeLessThan(0.001);
        expect(rms(d)).toBeGreaterThan(0.035);
        expect(rms(d)).toBeLessThan(0.15);
      }
    }
  });

  it('repeats a cached take exactly and varies the other two', () => {
    for (const kind of kinds) {
      const a = render(kind, 0);
      const again = render(kind, 0);
      expect(a.every((x, i) => x === again[i])).toBe(true);
      for (const take of [1, 2]) {
        const b = render(kind, take);
        expect(rms(b.map((x, i) => x - a[i]))).toBeGreaterThan(0.03);
      }
    }
  });

  it('softens the fingertip skim into felt and leaves no ringing tail on praise', () => {
    for (const rate of [22050, 44100, 48000]) for (let take = 0; take < 3; take++) {
      const clip = render('praise', take, rate);
      const edge = clip.subarray(0, Math.floor(rate * 0.045));
      const felt = clip.subarray(Math.floor(rate * 0.07), Math.floor(rate * 0.12));
      expect(brightness(edge)).toBeGreaterThan(1.7 * brightness(felt));
      expect(brightness(clip)).toBeLessThan(0.8 * brightness(render('seat', take, rate)));
      expect(rms(felt)).toBeGreaterThan(0.025);
      expect(rms(clip.subarray(Math.floor(rate * 0.135)))).toBeLessThan(0.01);
    }
  });

  it('distinguishes the four contact surfaces and leaves no long tail when the player brakes', () => {
    for (const rate of [44100, 48000]) for (let take = 0; take < 3; take++) {
      const frame = render('frame', take, rate), groove = render('groove', take, rate);
      const corner = render('corner', take, rate), spin = render('spin', take, rate);
      expect(brightness(groove)).toBeGreaterThan(1.3 * brightness(frame));
      expect(brightness(corner)).toBeGreaterThan(1.6 * brightness(groove));
      expect(brightness(spin)).toBeGreaterThan(0.79);
      const tail = (d: Float32Array) => rms(d.subarray(Math.floor(rate * 0.025)));
      expect(tail(spin)).toBeLessThan(0.008);
      expect(tail(corner)).toBeGreaterThan(tail(spin) * 1.8);
    }
  });

  it('separates brass from lining and gives each action a different contact pattern', () => {
    for (let take = 0; take < 3; take++) {
      const tap = render('tap', take), seat = render('seat', take);
      const sweep = render('riffle', take), latch = render('catch', take);
      const rub = render('rub', take), felt = render('felt', take);
      for (const strike of [tap, render('edge', take), seat, sweep, latch]) {
        expect(strike.subarray(0, 48).some(x => Math.abs(x) > 0.05)).toBe(true);
      }
      expect(brightness(tap)).toBeGreaterThan(1.3 * brightness(seat));
      expect(brightness(rub)).toBeGreaterThan(1.3 * brightness(felt));
      // The rail keeps clicking, the latch shuts later, the first tap has faded.
      const late = (d: Float32Array) => rms(d.subarray(48 * 43, 48 * 82));
      expect(late(sweep)).toBeGreaterThan(late(tap) * 2);
      expect(late(latch)).toBeGreaterThan(late(tap) * 3);
      expect(late(felt)).toBeGreaterThan(rms(felt.subarray(0, 48 * 5)));
    }
  });
});
