export type FoleyKind = 'tap' | 'edge' | 'riffle' | 'rub' | 'seat' | 'catch' | 'felt'
  | 'spin' | 'groove' | 'frame' | 'corner';

// Length in milliseconds and dry peak. Keep the two friction sounds quieter
// than the strikes even before the player's finger speed is applied.
const clips: Record<FoleyKind, [number, number]> = {
  tap: [150, 0.78], edge: [40, 0.62], riffle: [124, 0.68], rub: [81, 0.39],
  seat: [112, 0.75], catch: [155, 0.79], felt: [153, 0.30],
  spin: [32, 0.40], groove: [47, 0.55], frame: [91, 0.71], corner: [142, 0.72],
};

// Frequency (Hz), signed coupling and decay time (ms). Preserve the
// pickup and landing recordings' bright attack. The nearby modes around
// 5.6 kHz beat briefly, then die out before the next coin arrives.
type Mode = [number, number, number];
const brass: Mode[] = [
  [1702, 0.09, 5], [2609, -0.15, 6], [3873, 0.14, 10], [4419, 0.19, 12],
  [4932, -0.21, 11], [5573, 0.19, 16], [5641, 0.17, 18], [7226, -0.23, 9], [9195, 0.21, 5],
];
const maple: Mode[] = [
  [221, 0.48, 12], [376, -0.37, 8], [673, 0.36, 7], [952, 0.28, 5],
  [1326, -0.16, 4], [2063, 0.17, 3],
];

// A short rising fifth. Render both notes into one voice so the overlap
// limiter treats the ringing second note as part of the same gesture.
export function makePraise(ctx: AudioContext): AudioBuffer {
  const rate = 24000;
  const buffer = ctx.createBuffer(1, Math.round(rate * 0.24), rate);
  const pcm = buffer.getChannelData(0);
  function note(start: number, hz: number, level: number, decay: number) {
    const onset = Math.round(start * rate);
    const release = Math.exp(-1 / (rate * decay));
    const step = 2 * Math.PI * hz / rate;
    let amp = level, glint = 0.22;
    for (let i = onset; i < pcm.length; i++) {
      const phase = (i - onset) * step;
      const fade = Math.min(1, (i - onset) / 96, (pcm.length - 1 - i) / 288);
      pcm[i] += fade * amp * (Math.sin(phase) + glint * Math.sin(2.64 * phase));
      amp *= release;
      glint *= 0.998;
    }
  }
  note(0, 784, 0.47, 0.033);
  note(0.068, 1175, 0.43, 0.046);
  return buffer;
}

/** Render once per take, then replay the cached mono buffer on contact. */
export function makeFoley(ctx: AudioContext, kind: FoleyKind, variant: number): AudioBuffer {
  const [length, peak] = clips[kind];
  const rate = Math.min(48000, ctx.sampleRate || 44100);
  const ms = rate / 1000;
  const out = ctx.createBuffer(1, Math.ceil(length * ms), rate);
  const pcm = out.getChannelData(0);
  let seed = length * 719 + variant * 23971;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const pitch = 0.955 + random() * 0.09;

  // Solve damped resonators by recurrence. Only the setup for each mode
  // needs trigonometry, including on the first touch before assets decode.
  function knock(at: number, modes: Mode[], gain: number, speed = 1, sustain = 1) {
    for (const [hz, coupling, decay] of modes) {
      const freq = hz * pitch * speed * (0.985 + 0.03 * random());
      if (freq > rate * 0.45) continue;
      const w = 2 * Math.PI * freq / rate;
      const tau = ms * sustain * decay;
      const r = Math.exp(-1 / tau), a = 2 * r * Math.cos(w), b = r * r;
      const start = Math.floor((at + 0.29 * random()) * ms);
      const end = Math.min(pcm.length, start + 6 * tau);
      let prev = 0, y = Math.sin(w) * gain * coupling * (0.8 + 0.4 * random());
      for (let i = start; i < end; i++) {
        pcm[i] += y;
        const next = a * y - b * prev;
        prev = y;
        y = next;
      }
    }
  }

  // Band-limited grains for the fingertip, individual edge ridges and felt.
  function grain(at: number, span: number, gain: number, low: number, high: number) {
    const start = Math.floor(at * ms), n = Math.ceil(span * ms);
    const cut = 1 - Math.exp(-2 * Math.PI * low / rate);
    const smooth = 1 - Math.exp(-2 * Math.PI * high / rate);
    let x = 0, y = 0, base = 0;
    for (let i = 0; i < n && start + i < pcm.length; i++) {
      x += smooth * (2 * random() - 1 - x);
      y += smooth * (x - y);
      base += cut * (y - base);
      const u = i / n;
      pcm[start + i] += gain * (y - base) * 6.75 * u * (1 - u) * (1 - u);
    }
  }

  switch (kind) {
    case 'tap': {
      knock(0, maple, 0.24);
      grain(0, 5, 0.95, 2300, 10600);
      knock(0.18, brass, 1);
      knock(3 + 3 * random(), brass, 0.54, 1.08, 0.66);
      const returnAt = 23 + 10 * random();
      knock(returnAt, brass, 0.32, 0.95, 0.62);
      grain(returnAt, 5, 0.47, 2500, 11400);
      break;
    }
    case 'edge': {
      // One dry reed of the struck rim. A row of these can be heard
      // individually even with only a few milliseconds between attacks.
      knock(0, brass, 0.93, 1.05, 0.32);
      knock(0.35, maple, 0.15, 1.48, 0.47);
      grain(0, 3.9, 0.82, 3900, 13200);
      knock(4 + 3 * random(), brass, 0.28, 1.02, 0.22);
      break;
    }
    case 'spin':
      // A short patch of milled edge. The disc angle controls when the
      // next patch arrives, so braking the coin silences it immediately.
      grain(0, 29, 0.41, 560, 3600);
      for (let tooth = 0; tooth < 4; tooth++) {
        const at = 0.6 + tooth * 5 + random();
        const pressure = 1 - tooth * 0.16;
        grain(at, 3.8, pressure, 1550, 8100);
        knock(at, brass, 0.41 * pressure, 0.88, 0.12);
      }
      break;
    case 'groove':
      // Drag over one padded ridge. The lining gives first, followed by
      // a small hard click as the edge drops into the next notch.
      grain(0, 31, 1.05, 170, 1790);
      knock(2, maple, 0.38, 1.42, 0.54);
      knock(4, brass, 0.48, 0.90, 0.21);
      grain(4, 6, 0.57, 1020, 5140);
      break;
    case 'frame':
      knock(0, maple, 1, 0.91, 1.21);
      grain(0, 8, 1.14, 380, 4100);
      knock(3 + random() * 2, maple, 0.27, 1.3, 0.87);
      break;
    case 'corner':
      // A fixed brass fitting rings longer and lower than a loose coin.
      knock(0, maple, 0.36, 1.16, 0.83);
      grain(0, 6, 1.07, 1900, 10300);
      knock(0.18, brass, 0.94, 0.79, 1.51);
      break;
    case 'riffle': {
      let t = 0;
      grain(0, 74, 0.18, 1600, 6500);
      for (const weight of [0.84, 1, 0.83, 0.57]) {
        knock(t, maple, weight * 0.2, 1.15, 0.58);
        knock(t, brass, weight, 0.93 + random() * 0.14, 0.46);
        grain(t, 6, weight * 0.87, 2300, 11400);
        t += 15 + 8 * random();
      }
      break;
    }
    case 'rub':
      // A finger damps the high modes. Let the contact ring briefly
      // instead of generating a train of little impacts under the drag.
      grain(0, 73, 0.16, 230, 1580);
      knock(0.9, maple, 0.27, 1.33, 1.25);
      knock(2.3, brass, 0.37, 0.56, 1.28);
      knock(15 + random() * 8, brass, 0.2, 0.49, 1.22);
      break;
    case 'seat': {
      const rest = 13 + 8 * random();
      knock(0, maple, 0.63, 0.94, 1.05);
      grain(0, 11, 0.72, 800, 4600);
      knock(0.21, brass, 0.82, 0.88, 0.62);
      knock(rest, maple, 0.34);
      knock(rest, brass, 0.54, 1.03, 0.67);
      grain(rest, 5, 0.78, 2100, 8300);
      break;
    }
    case 'catch': {
      const latch = 52 + 15 * random();
      knock(0, brass, 0.64, 0.84, 0.42);
      knock(1, maple, 0.51, 1.26, 0.55);
      grain(3, latch, 0.82, 290, 1830);
      knock(latch, maple, 1.18);
      grain(latch, 7, 1.24, 520, 5500);
      knock(latch + 0.8, brass, 0.57, 0.76, 0.7);
      knock(latch + 8, maple, 0.42, 1.17, 0.48);
      break;
    }
    case 'felt':
      grain(0, length, 1.18, 135, 850);
      for (let t = 2; t < 112; t += 11 + random() * 8) {
        grain(t, 23 + random() * 13, 0.22 + random() * 0.16, 410, 1340);
      }
      break;
  }

  // Roll off sub-bass and keep the first two muted reflections off the desk.
  const near = Math.round(6.7 * ms), far = Math.round(13.2 * ms);
  const cutoff = 1 - Math.exp(-2 * Math.PI * 68 / rate);
  const damp = 1 - Math.exp(-2 * Math.PI * 2350 / rate);
  let max = 0, bass = 0, room = 0;
  for (let i = 0; i < pcm.length; i++) {
    bass += cutoff * (pcm[i] - bass);
    const reflected = (i < near ? 0 : 0.15 * pcm[i - near]) + (i < far ? 0 : 0.09 * pcm[i - far]);
    room += damp * (reflected - room);
    const taper = Math.min(1, i / (ms * 0.17), (pcm.length - 1 - i) / (ms * 5));
    pcm[i] = (pcm[i] - bass + room) * taper;
    max = Math.max(max, Math.abs(pcm[i]));
  }
  const gain = peak / Math.max(max, 1e-6);
  for (let i = 0; i < pcm.length; i++) pcm[i] *= gain;
  return out;
}
