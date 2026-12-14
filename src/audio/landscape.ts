import type { AmbienceScene } from './scenes';
import { nature } from './nature';
import { places } from './places';
import { shelters } from './shelters';

export interface Landscape {
  l: Float32Array;
  r: Float32Array;
  hz: number;
  random: () => number;
}

type Setting = Exclude<AmbienceScene, 'rain' | 'fire'>;

function* render(s: Landscape, scene: Setting, detail: boolean) {
  switch (scene) {
    case 'summer': case 'sea': case 'night': case 'stream':
      return yield* nature(s, scene, detail);
    case 'train': case 'shop': case 'cafe':
      return yield* places(s, scene, detail);
    case 'space': case 'snow': case 'deep':
      return yield* shelters(s, scene, detail);
  }
}

// Sparse, pitched details read more prominently than diffuse water or air.
const detailLevel: Partial<Record<Setting, number>> = {
  night: 0.005, stream: 0.008, summer: 0.007, sea: 0.0065, deep: 0.006, space: 0.007, shop: 0.0068,
};

// The two layers run on independent clocks. Only the current layer needs a
// scratch buffer. Overlap the tail with the head before measuring loudness.
export function* landscape(ctx: AudioContext, scene: Setting, detail: boolean, hz: number,
    frames: number, random: () => number) {
  const overlap = Math.round(hz * 0.16);
  const l = new Float32Array(frames + overlap), r = new Float32Array(l.length);
  yield* render({ l, r, hz, random }, scene, detail);
  let dcL = 0, dcR = 0;
  for (let i = 0; i < l.length; i++) {
    if (!(i % 2048)) yield;
    dcL += 0.013 * (l[i] - dcL);
    dcR += 0.013 * (r[i] - dcR);
    l[i] -= dcL;
    r[i] -= dcR;
  }
  let sum = 0;
  for (let i = 0; i < frames; i++) {
    if (!(i % 2048)) yield;
    if (i < overlap) {
      const t = i * Math.PI * 0.5 / (overlap - 1);
      const a = Math.cos(t), b = Math.sin(t);
      l[i] = a * l[i + frames] + b * l[i];
      r[i] = a * r[i + frames] + b * r[i];
    }
    sum += l[i] * l[i] + r[i] * r[i];
  }
  // Use the same gain for both ears to retain the scene's placement.
  const scale = (detail ? detailLevel[scene] ?? 0.009 : 0.020) / Math.max(1e-8, Math.sqrt(sum / (2 * frames)));
  const out = ctx.createBuffer(2, frames, hz);
  for (let side = 0; side < 2; side++) {
    const src = side ? r : l;
    const dst = out.getChannelData(side);
    for (let i = 0; i < frames; i++) {
      if (!(i % 2048)) yield;
      const x = src[i] * scale;
      const over = Math.abs(x) - 0.065;
      dst[i] = over <= 0 ? x : Math.sign(x) * (0.065 + over / (1 + over / 0.034));
    }
    // Keep even a bright hiss quiet at the loop point. Taper just the
    // instantaneous slope over one millisecond, never the whole ambience.
    const delta = dst[frames - 1] - dst[0];
    for (let i = 0; i < 16; i++) dst[i] += delta * (1 - i / 16) ** 2;
  }
  return out;
}
