import type { Landscape } from './landscape';

type Shelter = 'snow' | 'space' | 'deep';
const tau = 2 * Math.PI;

// A damped cavity excited with air, water, or a short mechanical impulse.
// Compensate the drive for resonance so that narrow bands stay in the mix.
function cavity(hz: number, center: number, width: number) {
  const w = tau * center / hz, r = Math.exp(-Math.PI * width / hz);
  const a = 2 * r * Math.cos(w), b = r * r, drive = Math.sin(w) * Math.sqrt(1 - b);
  let prev = 0, y = 0;
  return (x: number) => {
    const next = drive * x + a * y - b * prev;
    prev = y;
    return y = next;
  };
}

// Both ears hear the structure, with different currents passing on either side.
// Move the balance between nearby resonances slowly to keep the motor and
// radiator diffuse even on a single small speaker.
function* interior({ l, r, hz, random }: Landscape, scene: Shelter) {
  const snow = scene === 'snow', orbit = scene === 'space';
  const body = cavity(hz, snow ? 149 : orbit ? 116 : 102, orbit ? 9 : 47);
  const left = cavity(hz, snow ? 228 : orbit ? 238 : 176, orbit ? 29 : 95);
  const right = cavity(hz, snow ? 252 : orbit ? 249 : 189, orbit ? 32 : 91);
  const a = cavity(hz, snow ? 381 : orbit ? 355 : 288, snow ? 45 : orbit ? 17 : 87);
  const b = cavity(hz, snow ? 506 : orbit ? 477 : 455, snow ? 52 : orbit ? 46 : 132);
  const airL = cavity(hz, snow ? 1000 : orbit ? 810 : 620, 610);
  const airR = cavity(hz, snow ? 1100 : orbit ? 875 : 680, 640);
  let gust = 0, target = 0, drift = 0, pan = 0, pressure = 0;
  for (let i = 0; i < l.length; i++) {
    if (!(i % 768)) yield;
    if (!(i % 4096)) target = random();
    if (!(i % 64)) {
      const t = i / hz;
      drift = 0.5 + 0.3 * Math.sin(1.48 * t) + 0.19 * Math.sin(3.57 * t);
      pan = 0.33 * Math.sin(1.07 * t + 1.3);
      pressure = orbit ? 0.92 + 0.17 * Math.sin(6.08 * t) : 0.82 + 0.3 * Math.sin(2.14 * t);
    }
    gust += (target - gust) * (snow ? 0.0002 : 0.00065);
    const x = random() * 2 - 1, y = random() * 2 - 1;
    const z = 0.71 * (x + y);
    const shared = body(z) * (snow ? 0.47 : orbit ? 0.71 : 0.57);
    const swell = snow ? 0.15 + 1.3 * gust * gust : orbit ? 0.33 : 0.33 + 0.66 * gust;
    const breath = (a(z) * (1 - drift) + b(z) * drift) * swell;
    const air = snow ? 0.17 + gust * 0.38 : orbit ? 0.10 : 0.065;
    l[i] = shared + breath * (1 + pan) + 0.47 * left(x) * pressure + airL(x) * air;
    r[i] = shared + breath * (1 - pan) + 0.47 * right(y) * pressure + airR(y) * air;
  }
}

// Short reflections cross the head. The longer two paths are only present
// under water, where each cluster trails off into the next one.
function* reflections({ l, r, hz }: Landscape, deep: boolean) {
  const a = Math.round(hz * (deep ? 0.079 : 0.019)), b = Math.round(hz * (deep ? 0.137 : 0.034));
  const gain = deep ? 0.41 : 0.22;
  let x = 0, y = 0;
  for (let i = b; i < l.length; i++) {
    if (!(i % 1024)) yield;
    x += 0.35 * (r[i - a] + 0.68 * l[i - b] - x);
    y += 0.35 * (l[i - a - 33] + 0.68 * r[i - b] - y);
    l[i] += gain * x;
    r[i] += gain * y;
  }
}

// A few groups of cooling cracks in the wood or soft end stops on a hatch.
function* settle({ l, r, hz, random }: Landscape, time: number, pan: number, hatch: boolean) {
  const base = (hatch ? 135 : 371) * (0.85 + 0.28 * random());
  const wood = cavity(hz, base, hatch ? 26 : 86), grain = cavity(hz, base * 2.58, 122);
  const start = Math.floor(hz * time), n = Math.min(l.length - start, hz * 0.22);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    if (!(i % 768)) yield;
    const t = i / hz;
    if (!i || i === 443 || (!hatch && t < 0.11 && random() < 0.0018)) energy = 0.42 + 0.58 * random();
    const x = energy * (random() * 2 - 1);
    energy *= hatch ? 0.997 : 0.988;
    const strike = (wood(x) + grain(x) * (hatch ? 0.27 : 0.65)) * (hatch ? 0.26 : 0.48);
    l[start + i] += strike * (1 - pan);
    r[start + i] += strike * (1 + pan);
  }
}

// Wind rubbing against a window seal, or a sliding pressure door with
// a rubber seal, a motor winding down and a short, widening rush of air.
function* vents(s: Landscape, hatch: boolean) {
  const { l, r, hz, random } = s;
  const air = cavity(hz, hatch ? 1140 : 760, hatch ? 915 : 455);
  const seal = cavity(hz, hatch ? 652 : 405, hatch ? 360 : 46);
  const tail = cavity(hz, hatch ? 273 : 1010, hatch ? 25 : 110);
  for (let t = hatch ? 1.1 : 0.18; t < l.length / hz - 1.5; t += (hatch ? 5.1 : 2.3) + 1.9 * random()) {
    const pan = (random() - 0.5) * 0.95;
    const n = Math.floor(hz * ((hatch ? 3.4 : 2.5) + random()));
    const start = Math.floor(t * hz);
    if (hatch) yield* settle(s, t, pan, true);
    let phase = 0;
    for (let i = 0; i < n && i + start < l.length; i++) {
      if (!(i % 768)) yield;
      const u = i / n;
      const x = random() * 2 - 1;
      const rush = air(x), low = seal(x), high = tail(x);
      let v: number;
      if (hatch) {
        const valve = Math.min(1, 11 * u) * (1 - u) ** 3;
        phase += tau * (174 - 47 * u) / hz;
        v = valve * (0.127 * rush + 0.105 * low) +
          u * (1 - u) * (0.37 * high + 0.074 * Math.sin(phase));
      } else {
        const wind = 4 * u * (1 - u);
        v = wind * wind * (0.113 * rush + 0.093 * low + u * 0.06 * high);
      }
      const side = pan + (hatch ? 0.25 : 0.53) * (u - 0.5);
      l[start + i] += v * (1 - side);
      r[start + i] += v * (1 + side);
    }
    if (hatch || random() < 0.77) yield* settle(s, t + n / hz - 0.38, -pan, hatch);
  }
}

function* bubbles({ l, r, hz, random }: Landscape) {
  // As a pocket of air separates its ringing frequency rises. A slower
  // envelope on the lower bubbles leaves room for the tiny, scattered ones.
  for (let t = 0.1; t < l.length / hz; t += 0.68 + 1.67 * random()) {
    const pan = (random() - 0.5) * 1.13;
    const count = 10 + Math.floor(13 * random());
    let delay = 0;
    for (let j = 0; j < count; j++) {
      const start = Math.floor((t + delay) * hz);
      const pitch = 175 + random() ** 2 * 946 + (j / count) * 175;
      const drift = 0.085 + random() * 0.28;
      const side = pan + (random() - 0.5) * 0.27;
      const decay = 1 - 1 / (hz * (0.006 + 3.1 / pitch));
      let phase = 0, env = 1, attack = 0;
      const gain = (0.33 + 0.67 * random()) * (0.28 + 164 / pitch);
      for (let i = start; i < l.length && env > 0.002; i++) {
        if (!((i - start) % 768)) yield;
        phase += tau * pitch * (1 + drift * (1 - env)) / hz;
        attack += (1 - attack) * 0.064;
        const y = gain * attack * env * Math.sin(phase);
        l[i] += (1 - side) * y;
        r[i] += (1 + side) * y;
        env *= decay;
      }
      delay += 0.007 + random() ** 2 * 0.113;
    }
  }
}

export function* shelters(s: Landscape, scene: Shelter, detail: boolean) {
  if (!detail) return yield* interior(s, scene);
  if (scene === 'deep') yield* bubbles(s);
  else yield* vents(s, scene === 'space');
  yield* reflections(s, scene === 'deep');
}
