export type FoleyKind = 'tap' | 'edge' | 'riffle' | 'rub' | 'seat' | 'catch' | 'felt';

// Length in milliseconds and dry peak. Keep the two friction sounds quieter
// than the strikes even before the player's finger speed is applied.
const clips: Record<FoleyKind, [number, number]> = {
  tap: [150, 0.78], edge: [40, 0.62], riffle: [124, 0.68], rub: [106, 0.43],
  seat: [112, 0.75], catch: [155, 0.79], felt: [153, 0.30],
};

// Frequency (Hz), signed coupling and decay time (ms). The close pairs give
// a short beating brass tail. The case and its lining damp the low modes.
type Mode = [number, number, number];
const brass: Mode[] = [
  [883, 0.31, 5], [1628, -0.29, 9], [2442, 0.23, 22], [2495, 0.17, 18],
  [3347, 0.13, 15], [3622, -0.26, 8], [4277, 0.15, 14], [5620, 0.13, 6], [6868, -0.09, 5],
];
const maple: Mode[] = [
  [221, 0.48, 12], [376, -0.37, 8], [673, 0.36, 7], [952, 0.28, 5],
  [1326, -0.16, 4], [2063, 0.17, 3],
];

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
      knock(0, maple, 0.88);
      grain(0, 5, 1.1, 580, 4900);
      knock(0.6, brass, 1);
      knock(3 + 3 * random(), brass, 0.54, 1.08, 0.66);
      const returnAt = 23 + 10 * random();
      knock(returnAt, brass, 0.32, 0.95, 0.62);
      grain(returnAt, 5, 0.44, 540, 3600);
      break;
    }
    case 'edge': {
      // One dry reed of the struck rim. A row of these can be heard
      // individually even with only a few milliseconds between attacks.
      knock(0, brass, 0.89, 0.93, 0.28);
      knock(0.35, maple, 0.52, 1.48, 0.47);
      grain(0, 3.9, 0.91, 650, 4500);
      knock(4 + 3 * random(), brass, 0.28, 1.02, 0.22);
      break;
    }
    case 'riffle': {
      let t = 0;
      grain(0, 74, 0.36, 370, 2400);
      for (const weight of [0.84, 1, 0.83, 0.57]) {
        knock(t, maple, weight * 0.66, 1.15, 0.58);
        knock(t, brass, weight, 0.93 + random() * 0.14, 0.46);
        grain(t, 6, weight, 1200, 5800);
        t += 15 + 8 * random();
      }
      break;
    }
    case 'rub':
      grain(0, 98, 0.63, 270, 1370);
      for (let t = 1; t < 91; t += 6 + 4 * random()) {
        const force = (0.51 + random() * 0.49) * Math.sin(Math.PI * t / 93);
        grain(t, 4.5, force, 730, 2600);
        knock(t, brass, force * 0.39, 0.78, 0.17);
      }
      break;
    case 'seat': {
      const rest = 13 + 8 * random();
      knock(0, maple, 1.1, 0.94, 1.24);
      grain(0, 14, 1.22, 160, 2400);
      knock(1.1, brass, 0.46, 0.94, 0.46);
      knock(rest, maple, 0.46);
      knock(rest, brass, 0.39, 1.03, 0.6);
      grain(rest, 6, 0.64, 640, 4200);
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
