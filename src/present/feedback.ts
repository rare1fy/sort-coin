import type { Sparks } from './enamel/sparks';

const gold = '#ffcd56',
  pearl = '#fff9d9',
  mint = '#7affee',
  red = '#ff6253';
const paper = [gold, '#fa5445', mint, '#549cff', '#ff91ca', pearl];
const tau = 2 * Math.PI;

// Duration in seconds, priority, maximum quads, default accent.
const cues = {
  trail: [0.145, 0, 2, gold],
  start: [0.36, 1, 2, gold],
  press: [0.15, 2, 2, pearl],
  pick: [0.24, 2, 4, gold],
  snap: [0.22, 2, 5, mint],
  miss: [0.21, 2, 3, red],
  land: [0.19, 1, 4, gold],
  deal: [0.31, 2, 7, gold],
  merge: [0.58, 4, 18, gold],
  open: [0.49, 3, 8, gold],
  hammer: [0.4, 3, 12, '#ffac47'],
  shuffle: [0.38, 3, 8, '#70dfff'],
  reverse: [0.39, 3, 8, mint],
  undo: [0.35, 3, 6, gold],
  rent: [0.46, 3, 9, mint],
  free: [0.48, 3, 8, '#df9dff'],
  goal: [0.49, 4, 10, gold],
  reward: [0.32, 3, 6, gold],
  win: [1.45, 5, 36, gold],
  fail: [0.46, 4, 7, red],
  warn: [0.39, 2, 2, '#ff743e'],
} as const;
type Kind = keyof typeof cues;
export type FeedbackKind = Exclude<Kind, 'trail'>;

interface Cue {
  kind: Kind;
  x: number;
  y: number;
  r: number;
  age: number;
  color: string;
  seed: number;
  dx: number;
  dy: number;
}

// One pooled record per event, irrespective of particle count. Evaluate
// motion from elapsed time so missed frames never cause a catch-up burst.
export class Feedback {
  private queue = Array.from({ length: 48 }, (): Cue => ({
    kind: 'trail',
    x: 0,
    y: 0,
    r: 0,
    age: 0,
    color: '',
    seed: 0,
    dx: 0,
    dy: 0,
  }));
  private count = 0;
  private sequence = 0;

  get active() {
    return this.count !== 0;
  }

  clear() {
    this.count = this.sequence = 0;
  }

  emit(kind: FeedbackKind, x: number, y: number, r: number, delay = 0, color?: string) {
    this.add(kind, x, y, r, delay, color);
  }

  merge(x: number, y: number, r: number, promoted: boolean, face?: { x: number; y: number }) {
    const e = this.add('merge', x, y, r, 0, promoted ? '#ffe887' : gold);
    if (e && face) {
      e.dx = face.x - x;
      e.dy = face.y - y;
    }
  }

  // Sample by distance. Tiny pointer jitters shouldn't generate a stationary
  // cloud, and a quick turn should leave a trail along the actual gesture.
  trail(x: number, y: number, size: number, color = gold) {
    let dx = 0, dy = 0;
    for (let i = 0; i < this.count; i++) {
      const prev = this.queue[i];
      if (prev.kind !== 'trail' || prev.color !== color) continue;
      if (prev.age > 0.07) break;
      const gap = Math.hypot(x - prev.x, y - prev.y);
      if (gap < size * 0.105) return;
      if (gap < size * 0.98) {
        dx = x - prev.x;
        dy = y - prev.y;
      }
      break;
    }
    const e = this.add('trail', x, y, size * 0.5, 0, color);
    if (e) {
      e.dx = dx;
      e.dy = dy;
    }
  }

  private add(kind: Kind, x: number, y: number, r: number, delay: number, color?: string) {
    if (!(r > 0) || !Number.isFinite(x + y + r + delay)) return;
    const q = this.queue,
      priority = cues[kind][1];
    let i = this.count;
    if (i === q.length) {
      if (cues[q[--i].kind][1] > priority) return;
    } else this.count++;
    const e = q[i];
    // Newest first within a priority. Saturated trails replace old trails.
    while (i > 0 && cues[q[i - 1].kind][1] <= priority) {
      q[i] = q[i - 1];
      i--;
    }
    q[i] = e;
    e.kind = kind;
    e.dx = e.dy = 0;
    e.x = x;
    e.y = y;
    e.r = r;
    e.age = -Math.max(0, delay);
    e.color = color ?? cues[kind][3];
    e.seed = (++this.sequence * 0.618034) % 1;
    return e;
  }

  update(dt: number) {
    if (!this.count || !(dt > 0)) return;
    const q = this.queue;
    let keep = 0;
    for (let i = 0; i < this.count; i++) {
      const e = q[i];
      e.age += dt;
      if (e.age >= cues[e.kind][0]) continue;
      q[i] = q[keep];
      q[keep++] = e;
    }
    this.count = keep;
  }

  draw(sparks: Sparks) {
    // Leave at least 32 instances for the board's existing particles.
    // Choose high-priority events first, then composite those on top.
    let left = 96,
      end = 0;
    while (end < this.count) {
      const e = this.queue[end];
      if (e.age >= 0 && (left -= cues[e.kind][2]) < 0) break;
      end++;
    }
    while (end > 0) {
      const e = this.queue[--end];
      if (e.age >= 0) drawCue(sparks, e, e.age / cues[e.kind][0]);
    }
  }
}

function drawCue(s: Sparks, e: Cue, t: number) {
  const { kind, x, y, r, color, seed } = e;
  const f = 1 - t,
    out = 1 - f * f * f,
    pulse = 4 * t * f;
  switch (kind) {
    case 'trail': {
      const { dx, dy } = e;
      const span = Math.hypot(dx, dy);
      if (span) {
        s.streak(x - dx * 0.58, y - dy * 0.58, span * 1.72, r * (0.12 + 0.18 * f),
          Math.atan2(dy, dx), color, 0.79 * f * f);
        if (seed < 0.36) {
          const side = (seed < 0.18 ? -1 : 1) * r * (0.24 + 0.31 * out) / span;
          s.put(x - dy * side, y + dx * side, r * 0.145 * pulse, seed + t, pearl, pulse * f);
        }
      } else s.glow(x, y, r * 0.86, color, f * 0.24);
      break;
    }
    case 'start': {
      const px = x + (t - 0.5) * r * 1.8,
        py = y - (0.24 + t * 0.39) * r;
      s.streak(px, py, 1.08 * r, 0.19 * r, -1.13, color, 0.69 * pulse);
      s.put(px, py, r * 0.24 * pulse, 0.55 * t, pearl, pulse);
      break;
    }
    case 'press':
      s.ring(x, y, r * (0.28 + out * 0.65), 0.8 + f * 1.5, color, 0.81 * f);
      s.glow(x, y, 0.88 * r, color, 0.28 * f * f);
      break;
    case 'pick':
      s.ring(x, y, r * (0.91 + out * 0.32), 0.65 + f * 1.3, color, 0.69 * f);
      rim(s, x, y - r * out * 0.33, r * 1.03, -2.98 + out * 1.49, color, pulse);
      break;
    case 'snap':
      s.ring(x, y, r * (0.94 + 0.47 * f * f), 1.8, color, f);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI * (0.25 + i * 0.5),
          d = r * (0.87 + 0.67 * f * f);
        s.streak(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.56 * r, 0.18 * r, a + Math.PI, color, f);
      }
      break;
    case 'miss':
      s.glow(x, y, r * 1.23, color, 0.41 * f);
      for (let j = -1; j <= 1; j += 2)
        s.streak(x, y - r * 0.16 * out, (1.0 + out * 0.48) * r, r * 0.25, j * 0.79, color, 1 - t * t);
      break;
    case 'land': {
      // The first flash is at the contact patch. Energy then rolls up both
      // sides, with a smaller secondary reflection on just one edge.
      const bottom = y + r * 0.77;
      s.glow(x, bottom, r * (0.57 + 0.38 * out), color, 0.74 * f * f * f);
      const a = out * 1.24, dx = r * Math.sin(a), py = bottom - r * (1 - Math.cos(a));
      const length = r * (0.3 + 0.78 * f);
      s.streak(x - dx, py, length, r * 0.21, Math.PI + a, pearl, 0.94 * f);
      s.streak(x + dx, py, length, r * 0.21, -a, pearl, 0.94 * f);
      if (t > 0.25) {
        const u = (t - 0.25) / 0.75;
        s.put(x + (seed < 0.5 ? -dx : dx), py, 0.2 * r * 4 * u * (1 - u), u, gold, 0.82 * f);
      }
      break;
    }
    case 'deal':
    case 'open': {
      const opening = kind === 'open';
      s.glow(x, y - r * out * 0.48, r * 1.5, color, f * f * 0.56);
      for (let i = 0; i < (opening ? 7 : 6); i++) {
        const u = (t - (i % 3) * 0.064) / 0.872;
        if (u < 0 || u >= 1) continue;
        const b = 1 - u,
          j = i - (opening ? 3 : 2.5);
        const px = x + r * j * (opening ? 0.23 : 0.36 + u * 0.22);
        const py = y - r * (0.33 + (1 - b * b) * (1.22 + (i % 2) * 0.47 - j * j * 0.049));
        if (opening) s.put(px, py, r * (0.16 + 0.09 * (i % 2)) * b, j + u, i % 2 ? color : pearl, 1 - u * u);
        else s.streak(px, py, r * (0.36 + 0.73 * b), 0.17 * r, -1.57 + j * 0.26, color, b);
      }
      break;
    }
    case 'merge':
      mergeBurst(s, e, t);
      break;
    case 'hammer':
    case 'goal':
    case 'reward':
      burst(s, e, t);
      break;
    case 'shuffle':
    case 'reverse':
    case 'undo':
    case 'free':
      ribbons(s, e, t);
      break;
    case 'rent':
      s.ring(x, y, r * (0.89 + out * 0.43), 1 + f, color, 0.74 * f);
      for (let i = 0; i < 8; i++) {
        const u = (t - i * 0.053) / 0.62;
        if (u < 0 || u >= 1) continue;
        const k = 2 * u - 1;
        s.put(x + r * k * Math.sin(3.9 * i) * 0.66, y + r * k * 1.14, 0.15 * r, i + u, gold, 1 - k * k);
      }
      break;
    case 'fail':
      s.glow(x, y, r * 1.46, color, 0.39 * f);
      for (let i = 0; i < 6; i++)
        s.streak(
          x + (i - 2.5) * r * 0.36,
          y + (0.35 + t * t * 1.55 + 0.23 * (i % 2)) * r,
          0.65 * r * f,
          0.17 * r,
          1.57,
          color,
          f,
        );
      break;
    case 'warn': {
      const beat = (t * 2) % 1;
      s.ring(x, y, r * (0.95 + beat * 0.39), 2 - beat, color, (1 - beat) * (1 - 0.4 * t));
      s.glow(x, y, r * 1.42, color, 0.31 * (1 - beat));
      break;
    }
    case 'win':
      celebration(s, e, t);
  }
}

// Three tapered highlights following the tangent read as a single moving
// reflection. They reuse the same instanced material as the other sparks.
function rim(s: Sparks, x: number, y: number, r: number, angle: number, color: string, alpha: number) {
  if (alpha < 0.015) return;
  for (let i = 2; i > 0; i--) {
    const a = angle - i * 0.33 + 0.11;
    s.streak(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.68 * r, r * 0.19,
      a + Math.PI / 2, color, alpha * (i === 1 ? 1 : 0.57));
  }
  s.put(x + Math.cos(angle) * r, y + Math.sin(angle) * r, r * (0.13 + 0.1 * alpha), angle, pearl, alpha);
}

// The collapsing stack has already charged up the centre. Release it quickly,
// clear the face of the new coin, then catch the light on the raised bevel.
function mergeBurst(s: Sparks, e: Cue, t: number) {
  const { x, y, r, color, seed } = e;
  const promoted = color !== gold;
  const reach = promoted ? 2.04 : 1.73;
  if (t < 0.54) {
    const f = 1 - t / 0.54;
    const d = reach - (reach - 0.42) * f * f * f;
    s.ring(x, y, r * d, 0.75 + 2.6 * f, color, 0.92 * f * f);
  }
  if (t < 0.24) {
    const f = 1 - t / 0.24;
    s.glow(x, y, r * 1.75, color, 0.91 * f * f);
    s.streak(x - r * 0.31, y, r * (2.65 - f), r * 0.39, -0.17, pearl, f);
    if (promoted) s.ring(x, y, r * (1.23 - 0.88 * f * f), 0.8 + 1.3 * f, pearl, f);
  }

  const tilt = (seed - 0.5) * 0.51;
  for (let i = 0; i < 4; i++) {
    const u = (t - (i % 2) * 0.038) / 0.37;
    if (u < 0 || u >= 1) continue;
    const f = 1 - u, a = tilt - 0.48 + (i % 2) * 1.19 + (i >= 2 ? Math.PI : 0);
    const d = r * (0.59 + (reach - 0.59) * (1 - f * f));
    s.streak(x + d * Math.cos(a), y + d * Math.sin(a), r * (0.28 + 1.09 * f), r * 0.23,
      a, i % 2 ? gold : pearl, 0.96 * f);
  }

  // Match the new stack's 280 ms rise. Only the orbit follows it; the impulse stays at impact.
  const follow = 1 - Math.pow(1 - Math.min(1, Math.max(0, (e.age - 0.01) / 0.28)), 3);
  for (let i = 0; i < 2; i++) {
    const u = (t - 0.088 - i * 0.084) / 0.82;
    if (u < 0 || u >= 1) continue;
    const f = 1 - u;
    const angle = tilt - 2.91 + i * Math.PI + (1 - f * f) * 2.63;
    rim(s, x + e.dx * follow, y + e.dy * follow, r * (1.19 - f * f * 0.4), angle, gold,
      Math.min(1, u * 7) * (1 - u * u));
  }

  // Tiny tumbling brass flakes separate a promotion from an ordinary merge.
  if (!promoted) return;
  for (let i = 0; i < 4; i++) {
    const u = (t - 0.052 * i) / 0.844;
    if (u < 0 || u >= 1) continue;
    const side = i % 2 ? 1 : -1;
    const spin = seed * tau + u * (7 + i);
    const px = x + side * r * (0.58 + u * (i < 2 ? 1.26 : 0.68));
    const py = y - r * (0.3 + u * ((i < 2 ? 2.62 : 4.12) - u * 3.36));
    s.confetti(px, py, r * (0.04 + 0.11 * Math.abs(Math.cos(spin))), r * 0.23,
      spin, i < 2 ? gold : pearl, Math.min(1, (1 - u) * 2.3));
  }
}

// Fast impact, a travelling pressure wave, then slower rim glints or chips.
function burst(s: Sparks, e: Cue, t: number) {
  const { kind, x, y, r, color, seed } = e;
  const hammer = kind === 'hammer';
  const n = hammer ? 10 : kind === 'goal' ? 8 : 4;
  const f = 1 - t,
    reach = hammer ? 1.81 : 1.46;
  s.glow(x, y, r * reach, color, 0.78 * f * f * f);
  s.ring(x, y, r * (0.52 + (reach - 0.52) * (1 - f * f * f)), 1 + 2.4 * f, color, 0.91 * f * f);
  for (let i = 0; i < n; i++) {
    const ray = i % 2 === 0;
    const u = (t - (ray ? 0 : 0.105)) / (ray ? 0.46 : 0.895);
    if (u < 0 || u >= 1) continue;
    const a = (tau * (i + seed)) / n,
      b = 1 - u;
    const d = r * (0.58 + (1 - b * b) * (reach - 0.58) * (0.85 + 0.13 * (i % 3)));
    const px = x + d * Math.cos(a),
      py = y + d * Math.sin(a);
    if (ray) s.streak(px, py, r * (0.4 + 0.83 * b), 0.18 * r, a, color, b);
    else if (hammer)
      s.confetti(px, py + u * u * r * 1.26, 0.18 * r, 0.29 * r, a + u * 6, i % 3 ? color : pearl, 1 - u * u);
    else s.put(px, py - u * r * 0.34, r * (i % 3 ? 0.26 : 0.38) * b, a + u * 1.25, i % 3 ? pearl : gold, 1 - u * u);
  }
}

// Delayed samples along the same curve make a short, frame-rate independent tail.
function ribbons(s: Sparks, e: Cue, t: number) {
  const { kind, x, y, r, color } = e;
  const undo = kind === 'undo',
    free = kind === 'free',
    shuffle = kind === 'shuffle';
  const n = undo ? 6 : 4;
  for (let j = 0; j < (undo ? 1 : 2); j++) {
    for (let i = n - 1; i >= 0; i--) {
      const u = (t - i * 0.041) / (1 - (n - 1) * 0.041);
      if (u < 0 || u >= 1) continue;
      const a = (undo ? -1 : 1) * (1 - (1 - u) * (1 - u)) * (free ? 5.5 : 3.85) + j * Math.PI;
      const d = r * (free ? 0.3 + u : 0.98);
      const px = x + (shuffle ? r * 2.38 * (u - 0.5) : d * Math.cos(a));
      const py = y + (shuffle ? (j === 0 ? 1 : -1) * 0.68 * r * Math.cos(u * Math.PI) : d * Math.sin(a));
      const alpha = (1 - i / n) * (1 - u * u);
      if (!i || free) s.put(px, py, r * (0.26 - i * 0.046), a, i ? color : pearl, alpha);
      else
        s.streak(
          px,
          py,
          r * 0.8,
          r * 0.21,
          shuffle ? (j === 0 ? -1 : 1) * Math.sin(u * Math.PI) : a + (undo ? -1.57 : 1.57),
          color,
          alpha,
        );
    }
  }
}

// Two staggered fountains. Paper tumbles about its long edge while the
// whole piece follows a parabola and drifts sideways on the way down.
function celebration(s: Sparks, e: Cue, t: number) {
  const { x, y, r, seed, color } = e;
  for (let i = 0; i < 36; i++) {
    const u = (t - (i % 6) * 0.029) / 0.855;
    if (u < 0 || u >= 1) continue;
    const phase = (i * 0.618034 + seed) % 1,
      side = i % 2 ? 1 : -1;
    const spin = phase * tau + u * (9 + 13 * phase);
    const px = x + r * (side * (5.02 - u * (0.45 + 9.6 * phase)) + Math.sin(spin) * u * 0.58);
    const py = y + r * (1.9 - u * (28 + 8 * ((i * 0.361 + seed) % 1)) + 34 * u * u);
    // Leave the centre of the results card clear for the action labels.
    const outside = Math.max(Math.abs(px - x) / r - 4, Math.abs(py - y) / r - 3.7);
    const fade = Math.max(0, Math.min(1, outside * 2.8));
    const w = r * (0.055 + 0.17 * Math.abs(Math.sin(spin)));
    s.confetti(
      px,
      py,
      w,
      r * (0.32 + 0.19 * phase),
      spin * 0.62,
      i % 6 ? paper[i % 6] : color,
      fade * Math.min(1, (1 - u) * 4.5),
    );
  }
}
