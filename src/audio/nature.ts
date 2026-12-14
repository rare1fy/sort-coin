import type { Landscape } from './landscape';

type Place = 'summer' | 'sea' | 'night' | 'stream';
const tau = 2 * Math.PI;

// Rising breakers have a longer, quieter tail as they draw back down the beach.
function surf(t: number) {
  const crest = 0.5 + 0.5 * Math.sin(1.24 * t + 0.53 * Math.sin(1.8 * t) + 0.23 * Math.sin(3.1 * t));
  return crest * crest;
}

// Shared stereo air and water. Shape the body and the spray separately so
// the bass surge reaches the listener just before the foam breaks.
function* bed({ l, r, hz, random }: Landscape, scene: Place) {
  const fan = scene === 'summer', sea = scene === 'sea', brook = scene === 'stream';
  const cutoff = brook ? 0.51 : sea ? 0.49 : fan ? 0.26 : 0.18;
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, dcL = 0, dcR = 0, rotor = 0;
  for (let i = 0; i < l.length; i += 128) {
    if (!(i % 1024)) yield;
    const t = i / hz;
    const wind = 0.54 + 0.22 * Math.sin(2.4 * t) + 0.14 * Math.sin(4.12 * t + 2) + 0.1 * Math.sin(8.5 * t);
    const pan = fan ? 0.36 * Math.sin(t * 0.87) : 0.1 * Math.sin(t * 1.72);
    const near = fan ? 1 - Math.abs(pan) : 1;
    const low = sea ? 0.98 + 1.6 * surf(t + 0.44) : brook ? 0.78 : near * (1.18 + 0.62 * wind);
    const high = sea ? 0.036 + 0.33 * surf(t) : brook ? 0.19 + 0.11 * wind : 0.13 * wind * wind;
    const mid = sea ? 0.22 + 0.55 * surf(t - 0.3) : brook ? 0.82 : fan ? 0.46 * near : 0.41 * wind;
    const speed = tau * (114 + 0.52 * Math.sin(t * 1.8) + 0.31 * wind) / hz;
    let motor = 0;
    for (let j = i, end = Math.min(l.length, i + 128); j < end; j++) {
      a += cutoff * (2 * random() - 1 - a);
      b += 0.137 * (a - b);
      c += 0.038 * (b - c);
      d += cutoff * (2 * random() - 1 - d);
      e += 0.137 * (d - e);
      f += 0.038 * (e - f);
      dcL += 0.019 * (c - dcL);
      dcR += 0.019 * (f - dcR);
      if (fan) {
        rotor += speed;
        motor = (0.104 * Math.sin(rotor) + 0.057 * Math.sin(2.01 * rotor)) * near;
      }
      const x = low * (c - dcL) + mid * (b - c) + high * (a - b);
      const y = low * (f - dcR) + mid * (e - f) + high * (d - e);
      l[j] = (x + 0.32 * y + motor) * (1 - pan);
      r[j] = (y + 0.32 * x + motor) * (1 + pan);
    }
  }
}

// One curved partial with a soft attack, a tunable noisy component and a
// short diffuse reflection across the stereo field. All times in seconds.
function* sound(s: Landscape, at: number, span: number, from: number, to: number,
  gain: number, pan: number, air = 0, decay = 0, tremolo = 0) {
  const { hz, l, r, random } = s;
  const start = Math.round(at * hz), count = Math.round(span * hz);
  const lag = Math.round((0.036 + random() * 0.049) * hz);
  const step = tau / hz, phaseStep = step * from, bend = step * (to - from);
  const beat = tremolo * step;
  let phase = random() * tau, hiss = 0;
  let j = start % l.length, early = (j + lag) % l.length, late = (early + 31) % l.length;
  for (let i = 0; i < count; i++) {
    if (i && !(i % 1024)) yield;
    const t = i / count;
    const env = decay ? Math.min(1, t * 36) * Math.exp(-decay * t) * (1 - t) : 4 * t * (1 - t);
    phase += phaseStep + bend * t + 0.53 * air * hiss;
    hiss += 0.52 * (random() * 2 - 1 - hiss);
    const w = tremolo ? 0.59 + 0.41 * Math.cos(beat * i) : 1;
    const sample = gain * env * w * (Math.sin(phase) * (1 - air) + 1.95 * air * hiss);
    l[j] += sample * (1 - pan);
    r[j] += sample * (1 + pan);
    l[early] += sample * 0.23 * (1 + pan);
    r[late] += sample * 0.23 * (1 - pan);
    if (++j === l.length) j = 0;
    if (++early === l.length) early = 0;
    if (++late === l.length) late = 0;
  }
}

// Air excited in two narrow, slightly detuned bands. At dusk only the
// distant colony remains, under a handful of much closer, shorter calls.
function* insects({ l, r, hz, random }: Landscape, day: boolean) {
  const damp = day ? 0.935 : 0.957;
  const k = damp * damp;
  const a = 2 * damp * Math.cos(tau * (day ? 2380 : 3300) / hz);
  const b = 2 * damp * Math.cos(tau * (day ? 2740 : 3110) / hz);
  let u = 0, v = 0, w = 0, y = 0, low = 0;
  for (let i = 0; i < l.length; i += 32) {
    if (!(i % 1024)) yield;
    const t = i / hz;
    const swell = day ? 0.046 + 0.036 * Math.sin(1.7 * t) : 0.009 + 0.004 * Math.sin(4.7 * t);
    const left = swell * (0.66 + 0.34 * Math.cos(282 * t + 3 * Math.cos(t * 3)));
    const right = swell * (0.68 + 0.32 * Math.cos(310 * t));
    for (let j = i, end = Math.min(l.length, i + 32); j < end; j++) {
      const x = 2 * random() - 1, z = 2 * random() - 1;
      const p = x + a * u - k * v, q = z + b * w - k * y;
      v = u; u = p; y = w; w = q;
      low += 0.24 * (x + z - low);
      l[j] = left * p + right * q * 0.45 + 0.08 * low;
      r[j] = right * q + left * p * 0.45 + 0.08 * low;
    }
  }
}

function* afternoon(s: Landscape) {
  yield* insects(s, true);
  // Two distant chimes with inharmonic partials, well below a coin strike.
  for (const [at, pitch, gain] of [[6.35, 689, 0.13], [6.87, 917, 0.09]]) {
    yield* sound(s, at, 1.4, pitch, pitch, gain, 0.46, 0.008, 5);
    yield* sound(s, at, 0.52, pitch * 2.63, pitch * 2.63, 0.034, 0.4, 0.03, 6);
  }
}

function* evening(s: Landscape) {
  yield* insects(s, false);
  const rand = s.random;
  // Two crickets answering at different rates across the pond.
  for (const side of [-0.47, 0.38]) {
    const pitch = side < 0 ? 3570 : 2980;
    for (let at = side < 0 ? 0.04 : 0.37; at < s.l.length / s.hz; at += 0.42 + rand() * 0.77) {
      const n = 4 + Math.floor(rand() * 4);
      const gain = (side < 0 ? 0.15 : 0.11) * (0.55 + 0.45 * rand());
      const spacing = 0.026 + 0.014 * rand();
      for (let i = 0; i < n; i++) {
        if (!(i % 4)) yield;
        yield* sound(s, at + i * spacing, 0.015, pitch - 130, pitch + rand() * 150,
          gain * (0.75 + 0.23 * Math.sin(i * Math.PI / n)), side, 0.2);
      }
    }
  }
  for (const at of [1.09, 1.62, 5.78, 9.67, 10.15]) {
    const f = 315 + 65 * s.random();
    yield* sound(s, at, 0.34, f, f * 0.71, 0.23, 0.15, 0.31, 0, 31);
    yield* sound(s, at, 0.27, 2 * f, 1.32 * f, 0.12, 0.09, 0.26, 0, 31);
  }
}

function* beach(s: Landscape) {
  let a = 0, b = 0, c = 0, d = 0, shingle = 0;
  for (let i = 0; i < s.l.length; i += 128) {
    if (!(i % 1024)) yield;
    const wash = 0.28 + 0.68 * surf(i / s.hz - 1.1);
    const sand = s.random() * 0.28;
    for (let j = i, end = Math.min(i + 128, s.l.length); j < end; j++) {
      a += 0.47 * (s.random() * 2 - 1 - a);
      b += 0.13 * (a - b);
      c += 0.47 * (s.random() * 2 - 1 - c);
      d += 0.13 * (c - d);
      shingle += 0.012 * (sand - shingle);
      s.l[j] = (a - 0.54 * b + 0.41 * c) * wash * (0.44 + shingle);
      s.r[j] = (c - 0.54 * d + 0.41 * a) * wash * (0.72 - shingle);
    }
  }
  for (const at of [3.12, 4.04]) {
    yield* sound(s, at, 0.14, 689, 944, 0.1, -0.38, 0.19);
    yield* sound(s, at + 0.08, 0.59, 920, 610, 0.2, -0.3, 0.23, 0, 21);
    yield* sound(s, at + 0.08, 0.51, 1850, 1215, 0.09, -0.35, 0.22, 0, 21);
  }
}

function* creek(s: Landscape) {
  const rand = s.random;
  // Short damped bubbles rise in pitch as they shrink.
  let pan = 0;
  for (let t = 0; t < s.l.length / s.hz; t += 0.012 + rand() * 0.043) {
    if (rand() < 0.25) pan = rand() * 1.1 - 0.55;
    const size = rand() ** 2;
    const f = 245 + 1220 * size;
    yield;
    yield* sound(s, t, 0.059 - 0.024 * size, f, f * 1.47, 0.48 + 0.43 * rand(), pan, 0.22, 5.6);
  }
  for (const [at, side, f] of [[2.38, 0.45, 1630], [8.56, -0.42, 1820]]) {
    yield* sound(s, at, 0.19, f, f * 1.38, 0.151, side, 0.08);
    yield* sound(s, at + 0.25, 0.12, f * 1.46, f * 0.86, 0.119, side, 0.08);
    if (side > 0) yield* sound(s, at + 0.43, 0.15, 1450, 1920, 0.1, side, 0.08);
  }
}

export function* nature(s: Landscape, scene: Place, detail: boolean) {
  if (!detail) yield* bed(s, scene);
  else if (scene === 'summer') yield* afternoon(s);
  else if (scene === 'night') yield* evening(s);
  else if (scene === 'sea') yield* beach(s);
  else yield* creek(s);
}
