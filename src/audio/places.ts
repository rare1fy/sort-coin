import type { Landscape } from './landscape';

type Place = 'train' | 'shop' | 'cafe';
const tau = 2 * Math.PI;

// A constant-peak bandpass. Reuse the same pair of poles throughout a
// gesture, whether excited by moving air, voices, or a short impact.
function band(rate: number, pitch: number, q: number) {
  const w = tau * pitch / rate;
  const a = Math.sin(w) / (2 * q);
  const k = a / (1 + a), b = 2 * Math.cos(w) / (1 + a), c = 2 * k - 1;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x: number) => {
    const y = k * (x - x2) + b * y1 + c * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function* interior({ l, r, hz, random }: Landscape, scene: Place) {
  const train = scene === 'train', fan = scene === 'shop';
  const motor = band(hz, train ? 93 : fan ? 162 : 242, train ? 2.4 : 1.6);
  const mid = band(hz, train ? 341 : fan ? 465 : 712, 1.2);
  let left = 0, right = 0, airL = 0, airR = 0, phase = 0;
  for (let i = 0; i < l.length; i++) {
    if (i % 1024 === 0) yield;
    const x = 2 * random() - 1, y = 2 * random() - 1;
    left += .054 * (x - left); right += .054 * (y - right);
    airL += .31 * (x - airL); airR += .31 * (y - airR);
    const t = i / hz;
    const sway = Math.sin(tau * (train ? .73 : .21) * t);
    const body = motor(x + y), air = mid(x - y);
    let common: number, wash: number;
    if (train) {
      // The body of the coach resonates over a short steel span. Axles
      // run on the other loop so the bridge rarely lines up with a joint.
      const bridge = Math.max(0, 1 - ((t - 6.9) / 1.48) ** 2);
      common = body * (1.2 + .18 * sway + .87 * bridge) + air * (.16 + .56 * bridge);
      wash = .067 + bridge * .058;
    } else if (fan) {
      // Old fan motor and blade passage, with traffic swelling outside.
      const passing = Math.max(0, 1 - ((t - 3.1) / 2.6) ** 2);
      phase += tau * (74 + .54 * sway) / hz;
      common = body * (.26 + passing * .68) + .056 * Math.sin(phase) + .037 * Math.sin(2 * phase);
      wash = .119 + .026 * sway + .041 * Math.sin(phase * .25);
    } else {
      common = .168 * body + .09 * air;
      wash = .07 + .016 * sway;
    }
    const floor = train ? .8 : fan ? .43 : .28;
    l[i] = common + left * floor + airL * wash * (1 - .21 * sway);
    r[i] = common + right * floor + airR * wash * (1 + .21 * sway);
  }
}

// Distant unintelligible conversations. The walls cut the top octave,
// so render the two moving vowel bands at a quarter of the sample rate.
function* murmur({ l, r, hz, random }: Landscape, street: boolean) {
  const rate = hz / 4;
  let frames = 0;
  for (let voice = 0; voice < (street ? 3 : 7); voice++) {
    const pan = .75 * (2 * random() - 1);
    const base = 99 + random() * 112;
    const gain = (street ? .28 : .46) * (.6 + .6 * random());
    let start = Math.floor(random() * rate * (street ? 2.5 : .5));
    while (start < l.length / 4) {
      const syllables = 3 + Math.floor(random() * 7);
      for (let j = 0; j < syllables; j++) {
        const n = Math.floor(rate * (.1 + .19 * random()));
        const low = band(rate, 290 + 395 * random(), 3);
        const high = band(rate, 850 + 580 * random(), 2);
        const pitch = base * (.9 + .25 * random()) / rate;
        let phase = 0, prev = 0;
        for (let i = 0; i < n && 4 * (start + i) + 3 < l.length; i++) {
          if ((frames++ % 384) === 0) yield;
          const u = i / n;
          phase += pitch * (1.08 - .14 * u);
          if (phase >= 1) phase--;
          const pulse = phase < .21 ? 1 - phase / .21 : 0;
          const breath = .47 * (random() - .5) + 1.05 * (pulse - .105);
          const sample = (low(breath) + .38 * high(breath)) * gain * 4 * u * (1 - u);
          for (let k = 0; k < 4; k++) {
            const v = prev + .25 * (k + 1) * (sample - prev);
            l[4 * (start + i) + k] += v * (1 - pan);
            r[4 * (start + i) + k] += v * (1 + pan);
          }
          prev = sample;
        }
        start += n;
      }
      start += Math.floor(rate * (.21 + random() * (street ? 2.3 : .86)));
    }
  }
}

function* strike({ l, r, hz, random }: Landscape, at: number, pan: number, gain: number, scene: Place) {
  const porcelain = scene === 'cafe', wheel = scene === 'train';
  const pitch = 1 + (random() - .5) * (wheel ? .1 : .34);
  const body = band(hz, pitch * (porcelain ? 760 : wheel ? 176 : 217), porcelain ? 24 : 4);
  const ring = band(hz, pitch * (porcelain ? 2050 : wheel ? 882 : 473), porcelain ? 108 : 8);
  const decay = Math.exp(-1 / (hz * (wheel ? .032 : porcelain ? .016 : .028)));
  const start = Math.floor(at * hz);
  const delay = Math.floor(hz * (.023 + random() * .036));
  let force = gain;
  for (let i = start; i < l.length && force > .001; i++) {
    if ((i - start) % 1024 === 0) yield;
    const drive = force * (random() * 2 - 1 + (porcelain && i === start ? 6 : 0));
    const v = body(drive) + ring(drive * force) * (porcelain ? 1.5 : wheel ? .46 : .51);
    l[i] += v * (1 - pan); r[i] += v * (1 + pan);
    if (i + delay < l.length) {
      l[i + delay] += v * .24 * (1 + pan);
      r[i + delay] += v * .24 * (1 - pan);
    }
    force *= decay;
  }
}

function* friction({ l, r, hz, random }: Landscape, at: number, duration: number, pan: number, steam: boolean) {
  const start = Math.floor(at * hz), n = Math.floor(duration * hz);
  const hiss = band(hz, steam ? 1830 : 1360 + random() * 840, steam ? 1.1 : .8);
  const hollow = band(hz, steam ? 495 : 759, 2);
  let level = 0, target = 0;
  for (let i = 0; i < n && start + i < l.length; i++) {
    if (i % 1024 === 0) yield;
    if (!(i % (steam ? 400 : 67))) target = steam ? .75 + .25 * random() : .24 + .54 * random() ** 3;
    level += (target - level) * (steam ? .008 : .083);
    const u = i / n, x = random() * 2 - 1;
    const shape = steam ? Math.min(1, 8 * u, 4 * (1 - u)) : 4 * u * (1 - u);
    const v = (hiss(x) * (.85 - .56 * u) + hollow(x) * .44) * level * shape * (steam ? .115 : .39);
    const p = pan + (u - .5) * (steam ? .11 : .55);
    l[start + i] += v * (1 - p); r[start + i] += v * (1 + p);
  }
}

export function* places(s: Landscape, scene: Place, detail: boolean) {
  const { random } = s;
  if (!detail) {
    yield* interior(s, scene);
    if (scene !== 'train') yield* murmur(s, scene === 'shop');
  } else if (scene === 'train') {
    // Two wheels per bogie, followed by the softer bogie of the next car.
    for (let i = 0; i < 14; i++) {
      const t = .12 + i * .938 + .023 * random();
      const pan = (random() - .5) * .76;
      const weight = .77 + .31 * random();
      yield* strike(s, t, pan, weight, scene);
      yield* strike(s, t + .129, pan, weight * .92, scene);
      yield* strike(s, t + .376, -pan, weight * .54, scene);
      yield* strike(s, t + .505, -pan, weight * .52, scene);
    }
  } else if (scene === 'shop') {
    // Lift a corner, turn the sheet, lay it flat on the counter.
    for (const t of [.38, 3.17, 4.34, 8.09, 11.32]) {
      const p = (random() - .5) * .61;
      yield* friction(s, t, .074, p + .17, false);
      yield* friction(s, t + .13, .36 + .13 * random(), p, false);
      yield* strike(s, t + .55, p - .12, .94 + .19 * random(), scene);
    }
  } else {
    yield* friction(s, .7, 1.76, -.33, true);
    yield* friction(s, 7.72, .83, .26, true);
    for (const t of [.24, 3.68, 5.38, 9.15, 11.86]) {
      const p = random() - .5;
      yield* strike(s, t, p, .92, scene);
      yield* strike(s, t + .06 + random() * .18, p, .52, scene);
    }
  }
}
