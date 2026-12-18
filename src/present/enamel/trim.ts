// Die-cast controls painted into the existing HUD texture at device resolution.
type Context = CanvasRenderingContext2D;
type Tone = 'jade' | 'ivory' | 'red';
type Press = { x: number; y: number; w: number; h: number };
const pressed = new WeakMap<Context, Press>();

export function pressTrim(c: Context, p?: Press) {
  if (p) pressed.set(c, p);
  else pressed.delete(c);
}

// Hit boxes are registered in viewport coordinates. Undo the panel
// transform before testing the controls drawn in its local coordinates.
export function localPress(c: Context, cx: number, cy: number, scale: number) {
  const p = pressed.get(c);
  if (p && scale > 0 && scale !== 1) {
    pressTrim(c, {
      x: cx + (p.x - cx) / scale, y: cy + (p.y - cy) / scale,
      w: p.w / scale, h: p.h / scale,
    });
  }
  return p;
}

function trimHeld(c: Context, x: number, y: number, w: number, h: number) {
  const p = pressed.get(c);
  return !!p && Math.abs(p.x + p.w / 2 - x - w / 2) < w / 2 && Math.abs(p.y + p.h / 2 - y - h / 2) < h / 2;
}

const enamel = {
  jade: ['#74dcca', '#209482', '#106254', '#06453e', '#092e29'],
  ivory: ['#fffef7', '#fff9e5', '#ffe8b9', '#f6d092', '#cf853f'],
  red: ['#ff9160', '#fc4227', '#cf1b10', '#a1120e', '#640f0b'],
};
const brass = ['#ac5e1d', '#fff1a9', '#ec9d34', '#ffeb91', '#b36519', '#fff6c8', '#d38020'];
const tau = 2 * Math.PI;

function ramp(c: Context, x: number, y: number, dx: number, dy: number, colors: string[]) {
  const g = c.createLinearGradient(x, y, x + dx, y + dy);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

function fill(c: Context, paint: string | CanvasGradient) {
  c.fillStyle = paint;
  c.fill();
}

function edge(c: Context, paint: string | CanvasGradient, width: number) {
  c.lineWidth = width;
  c.strokeStyle = paint;
  c.stroke();
}

// Short, rounded facets on the corners of a struck key.
function outline(c: Context, w: number, h: number, b: number, round: boolean) {
  c.beginPath();
  if (round) {
    c.arc(0, 0, h / 2 - b, 0, tau);
  } else {
    const x = w / 2 - b, y = h / 2 - b;
    const r = Math.min(x * 0.41, y * 0.63);
    for (let i = 0; i < 4; i++) {
      const a = i === 0 || i === 3 ? -1 : 1, d = i < 2 ? -1 : 1;
      const t = a === d ? 0 : 1;
      c.lineTo(a * (x - t * r), d * (y - (1 - t) * r));
      c.bezierCurveTo(a * (x - t * r * 0.45), d * (y - (1 - t) * r * 0.45),
        a * (x - (1 - t) * r * 0.45), d * (y - t * r * 0.45), a * (x - (1 - t) * r), d * (y - t * r));
    }
  }
  c.closePath();
}

export function button(c: Context, x: number, y: number, w: number, h: number, tone: Tone, round = false) {
  const cx = x + w / 2, cy = y + h / 2;
  const held = trimHeld(c, x, y, w, h);
  const s = Math.min(1.15, h / 40);
  const travel = held ? 2.4 * s : 0;
  c.save();
  c.translate(cx, cy + 3.1 * s);
  outline(c, w, h, 0, round);
  edge(c, '#341607b0', 2 * s);
  fill(c, ramp(c, -w / 2, 0, w, 0, ['#773115', '#d18226', '#793818', '#bc7424', '#572211']));
  c.translate(0, travel - 3.1 * s);
  outline(c, w, h, 0, round);
  fill(c, ramp(c, -w * 0.49, -h * 0.4, w * 0.98, h * 0.8, brass));
  edge(c, '#fff0ae', 0.78 * s);
  const lip = s * (round ? 2.45 : 2.8);
  outline(c, w, h, lip, round);
  edge(c, '#7c380f', 1.42 * s);
  fill(c, ramp(c, 0, -h / 2 + lip, 0, h - lip * 2, enamel[tone]));
  if (held) fill(c, '#42180030');
  edge(c, tone === 'ivory' ? '#fffcdf' : '#ffefad8c', s * 0.76);
  if (h >= 28) {
    c.clip();
    // Reflect the same overhead light as the plunger. As the face sinks,
    // the reflection shifts down and the rim occludes part of the light.
    const top = -h / 2 + lip + travel;
    const gloss = ramp(c, 0, top, 0, h * 0.41, ['#fffdec78', '#ffffff0e']);
    if (held) c.globalAlpha *= 0.47;
    c.beginPath();
    c.moveTo(-w / 2, top);
    c.lineTo(w / 2, top);
    c.lineTo(w / 2, top + h * 0.26);
    c.quadraticCurveTo(0, top + h * 0.5, -w / 2, top + h * 0.28);
    c.closePath();
    fill(c, gloss);
    outline(c, w, h, lip + s * 1.75, round);
    edge(c, ramp(c, 0, top, 0, h - 2 * lip, ['#ffffefc4', '#ffffef00', '#ffc87650']), s);
    // One reflected window, broken where the mullion falls across the bevel.
    c.translate(-w / 2 + lip, top);
    c.transform(1, 0, -0.41, 1, 0, 0);
    c.fillStyle = ramp(c, 0, 0, 0, h * 0.36, ['#ffffff8f', '#ffffff00']);
    c.fillRect(0, 0, h * 0.29, h * 0.36);
    c.fillRect(h * 0.33, 0, h * 0.074, h * 0.36);
  }
  c.restore();
  return travel;
}

export function stud(c: Context, cx: number, cy: number, r: number, tone: Tone) {
  return button(c, cx - r, cy - r, r * 2, r * 2, tone, true);
}

// The ribbon spans w including its folded tails. Its flat centre holds the title.
export function crest(c: Context, cx: number, cy: number, w: number, h: number) {
  c.save();
  c.translate(cx, cy);
  c.lineJoin = 'round';
  const gold = ramp(c, -w / 2, -h / 2, w, h, brass);
  const s = Math.min(1.4, h / 34);
  for (const sign of [-1, 1]) {
    c.save();
    c.scale(sign, 1);
    c.beginPath();
    c.moveTo(w * 0.34, -h * 0.23);
    c.lineTo(w * 0.5, -h * 0.28);
    c.lineTo(w * 0.468, h * 0.16);
    c.lineTo(w * 0.495, h * 0.52);
    c.lineTo(w * 0.366, h * 0.57);
    c.closePath();
    edge(c, '#401a0c', 3.6 * s);
    edge(c, gold, 2.15 * s);
    fill(c, ramp(c, w * 0.38, 0, w * 0.13, 0, ['#73110c', '#ef3921', '#ad170d']));
    c.beginPath();
    c.moveTo(w * 0.366, h * 0.57);
    c.lineTo(w * 0.415, h * 0.36);
    c.lineTo(w * 0.35, h * 0.22);
    fill(c, '#661612');
    c.restore();
  }
  const path = (offset: number) => {
    const x = w * 0.408 - offset;
    const y = h * 0.38 - offset;
    const d = h * 0.13;
    c.beginPath();
    c.moveTo(-x + d, -y);
    c.quadraticCurveTo(0, -y - d * 1.65, x - d, -y);
    c.quadraticCurveTo(x + 1, -y, x, -y + d);
    c.lineTo(x - 1, y - d);
    c.quadraticCurveTo(x - 1, y, x - d, y);
    c.quadraticCurveTo(0, y - d * 0.9, -x + d, y);
    c.quadraticCurveTo(-x + 1, y, -x + 1, y - d);
    c.lineTo(-x, -y + d);
    c.quadraticCurveTo(-x, -y, -x + d, -y);
    c.closePath();
  };
  c.translate(0, s * 2);
  path(0);
  edge(c, '#5a2107', 3.5 * s);
  fill(c, '#99301b');
  c.translate(0, -2 * s);
  path(0);
  edge(c, gold, 3.65 * s);
  fill(c, ramp(c, 0, -h * 0.5, 0, h * 0.9, ['#ff8755', '#f24425', '#c11811', '#a9180d']));
  c.clip();
  for (const side of [-1, 1]) {
    const end = side * w * 0.41;
    c.fillStyle = ramp(c, end, 0, -end * 0.24, 0, ['#78130791', '#ffb55052', '#ffe98b00']);
    c.fillRect(end, -h / 2, -end * 0.24, h);
  }
  c.beginPath();
  c.moveTo(-w * 0.39, -h * 0.23);
  c.quadraticCurveTo(0, -h * 0.456, w * 0.39, -h * 0.23);
  edge(c, ramp(c, -w * 0.39, 0, w * 0.78, 0, ['#ffde8700', '#fffcd481', '#ffdf8f00']), 1.25 * s);
  path(2.2 * s);
  edge(c, '#ffdb7b9c', 0.8 * s);
  c.restore();
}

function rim(c: Context, w: number, h: number, inset: number) {
  const r = 25 - inset, x = w - inset, y = h - inset;
  c.beginPath();
  c.moveTo(25, inset);
  c.arcTo(x, inset, x, y, r);
  c.arcTo(x, y, inset, y, r);
  c.arcTo(inset, y, inset, inset, r);
  c.arcTo(inset, inset, x, inset, r);
  c.closePath();
}

// Maple case around an inlaid enamel field. Draw once per HUD invalidation.
export function cabinet(c: Context, x: number, y: number, w: number, h: number, dark: boolean) {
  c.save();
  c.translate(x, y);
  c.translate(0, 5);
  rim(c, w, h, 0);
  edge(c, '#180e08aa', 3);
  fill(c, ramp(c, 0, 0, w, 0, ['#5e2911', '#cf823b', '#88421e', '#ca7232', '#572815']));
  c.translate(0, -5);
  const gold = ramp(c, 0, 0, w, h * 0.6, brass);
  rim(c, w, h, 0);
  edge(c, '#5e2c0f', 2.4);
  fill(c, ramp(c, 0, 0, w, h, ['#ffe7a8', '#f5b867', '#cc7737', '#ffd588', '#b66328']));
  edge(c, gold, 1.9);
  c.save();
  c.clip();
  c.beginPath();
  for (let i = 1; i < 9; i++) {
    const t = 2 + i * 0.91, k = Math.sin(i * i) * 1.9;
    c.moveTo(0, t);
    c.bezierCurveTo(w * 0.29, t + k, w * 0.48, t - k, w, t);
    c.moveTo(0, h - t);
    c.quadraticCurveTo(w * 0.63, h - t + k, w, h - t);
    for (const a of [t, w - t]) {
      c.moveTo(a, 0);
      c.bezierCurveTo(a + k, h * 0.3, a - k, h * 0.7, a, h);
    }
  }
  edge(c, '#7e360e44', 0.65);
  c.restore();
  rim(c, w, h, 10);
  edge(c, '#804315', 5);
  edge(c, gold, 3.5);
  fill(c, ramp(c, 0, 10, 0, h - 20, dark
    ? ['#082f2d', '#105b50', '#0c4a41', '#07312e']
    : ['#f4ce87', '#fff5d7', '#ffedbf', '#edc082']));
  rim(c, w, h, 11.7);
  edge(c, dark ? '#061b199c' : '#9d5e1d77', 2.1);
  for (const ax of [11.5, w - 11.5]) {
    for (const ay of [11.5, h - 11.5]) {
      c.beginPath();
      c.arc(ax, ay, 3.75, 0, tau);
      edge(c, '#6e330e', 1.7);
      fill(c, ramp(c, ax - 1, ay - 3, 3, 7, ['#fffbe1', '#fdbd43', '#9d4d13']));
      c.beginPath();
      c.moveTo(ax - 1.8, ay + 1.2);
      c.lineTo(ax + 1.8, ay - 1.2);
      edge(c, '#894716', 1.1);
    }
  }
  c.restore();
}
