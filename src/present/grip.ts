import { BoosterType, type EngineSnapshot } from '../core/types';
import type { LayoutMetrics } from './view2d';

export interface GripPose {
  x: number;
  y: number;
  z: number;
  turn: number;
  spin: number;
  tilt?: number;
  scale: number;
}

// Underdamped follower. The lead coin tracks the pointer directly, while
// the displacement of the follower drives the tilt and the trailing coins.
const OMEGA = 28;
const DECAY = 17;
const FREQUENCY = Math.sqrt(OMEGA * OMEGA - DECAY * DECAY);

// A short stack starts near the far lip. Lift less on horizontal strokes,
// then clear the finger as it travels between rows. Grow the lift more
// slowly on downward strokes so the face keeps moving with the pointer.
export function gripLift(l: LayoutMetrics, travelY = Infinity) {
  const lift = l.slotRects[2].w * 0.35 + Math.max(-travelY * 0.8, travelY * 0.4);
  return Math.min(lift, l.slotRects[7].h * 0.45);
}

export function gripPose(
  l: LayoutMetrics,
  x: number,
  y: number,
  bank: number,
  back: number,
  spread: number,
  sway = 0,
  lift = gripLift(l),
): GripPose {
  const size = l.slotRects[2].w;
  const edge = size * 0.72;
  const tx = Math.max(edge, Math.min(l.W - edge, x));
  // Keep the numbered face on the pick point while the trailing coins sway.
  const ty = Math.max(l.trayY - size * 0.54, Math.min(l.trayY + l.trayH, y - lift));
  const tail = back * spread;
  const trail = back * 0.023 + tail * bank * (0.55 + 0.1 * tail);
  return {
    x: Math.min(l.W - edge, Math.max(edge, tx - size * trail)),
    y: ty - size * tail * (1 + 0.22 * sway - 0.07 * bank * bank),
    z: 1.83 - back * 0.094,
    turn: bank * 0.265,
    spin: 0.068 + bank * (0.2 + tail * 0.12),
    scale: 1.055,
  };
}

export class Grip {
  bank = 0;
  private sway = 0;
  private dx = 0;
  private dy = 0;
  private lagX = 0;
  private lagY = 0;
  private vx = 0;
  private vy = 0;

  get moving() {
    return !!(this.dx || this.dy || this.lagX || this.lagY || this.vx || this.vy);
  }

  hover = -1;
  capacity = 0;
  changed = true;
  readonly uids: number[] = [];
  covered = false;
  constructor(
    public x: number,
    public y: number,
    public tool: BoosterType,
    public source = -1,
  ) {}
  static pick(s: EngineSnapshot, x: number, y: number) {
    if (s.selectedSlot === null || !s.selectedRange) return;
    const g = new Grip(x, y, BoosterType.None, s.selectedSlot);
    g.covered = s.slots[g.source].covers.some((cover) => cover.startIndex === s.selectedRange?.start);
    for (let i = s.selectedRange.start; i <= s.selectedRange.end; i++) {
      g.uids.push(s.slots[g.source].coins[i].uid);
    }
    return g;
  }
  move(x: number, y: number, hover: number, capacity: number) {
    if (x !== this.x || y !== this.y) {
      // Coalesce pointer events. Sampling the release pose must not advance the spring.
      this.dx += x - this.x;
      this.dy += y - this.y;
      this.changed = true;
    }
    const next = hover !== this.hover || capacity !== this.capacity;
    this.x = x;
    this.y = y;
    this.hover = hover;
    this.capacity = capacity;
    return next;
  }
  update(dt: number) {
    if (!this.moving || dt <= 0) return;
    // Exact spring solution for a linearly moving handle over one frame.
    // Limit only the driving speed of the follower, never the pointer itself.
    const interval = Math.max(dt, Math.hypot(this.dx, this.dy) / 2400);
    const ux = this.dx / interval, uy = this.dy / interval;
    this.dx = this.dy = 0;
    const fade = Math.exp(-DECAY * dt);
    const s = fade * Math.sin(FREQUENCY * dt) / FREQUENCY;
    const c = fade * Math.cos(FREQUENCY * dt);
    const keep = c + DECAY * s;
    const carry = c - DECAY * s;
    const drive = s + (1 - keep) * (2 * DECAY / (OMEGA * OMEGA));
    const x = this.lagX, y = this.lagY;
    this.lagX = keep * x - s * this.vx + drive * ux;
    this.lagY = keep * y - s * this.vy + drive * uy;
    this.vx = OMEGA * OMEGA * s * x + carry * this.vx + (1 - keep) * ux;
    this.vy = OMEGA * OMEGA * s * y + carry * this.vy + (1 - keep) * uy;

    // Include velocity so that crossing neutral during a reversal can't freeze the fan.
    if (Math.abs(this.lagX) + Math.abs(this.lagY) + (Math.abs(this.vx) + Math.abs(this.vy)) / OMEGA < 0.1) {
      this.lagX = this.lagY = this.vx = this.vy = 0;
    }
    const weight = 1 / Math.hypot(36, this.lagX, this.lagY);
    this.bank = this.lagX * weight;
    this.sway = this.lagY * weight;
  }
  pose(L: LayoutMetrics, index: number, lift?: number) {
    return gripPose(
      L,
      this.x,
      this.y,
      this.bank,
      Math.max(0, this.uids.length - 1 - index),
      Math.min(0.123, 0.88 / Math.max(1, this.uids.length - 1)),
      this.sway,
      lift,
    );
  }
}

export function drawDropTarget(c: CanvasRenderingContext2D, L: LayoutMetrics, g: Grip, font: string) {
  const r = L.slotRects[g.hover];
  const valid = g.capacity > 0;
  const home = g.source === g.hover;
  if (!r) return;
  const color = home ? '#ffdf72' : valid ? '#76ffe0' : '#ff977f';
  const ink = home ? '#6c3b16' : valid ? '#075344' : '#872e24';
  const label = home
    ? '×' + g.uids.length
    : !valid
      ? '×'
      : g.tool
        ? '✓'
        : g.capacity < g.uids.length
          ? g.capacity + '/' + g.uids.length
          : '+' + g.capacity;
  const cx = r.x + r.w / 2,
    cy = r.y + r.h - 8;
  const h = Math.max(19, Math.min(25, r.w * 0.37));
  const w = Math.max(h * 1.32, Math.min(r.w - 2, h * 0.39 * label.length + h * 0.92));
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const side of [-1, 1]) {
    const x = cx + side * (r.w * 0.5 - 1);
    c.beginPath();
    const y = r.y + r.h - 2;
    c.moveTo(x, y - Math.min(38, r.h * 0.33));
    c.quadraticCurveTo(x, y, x - side * 10, y);
    c.lineTo(x - side * 15, y);
    c.lineWidth = 5;
    c.strokeStyle = ink;
    c.stroke();
    c.lineWidth = 2.8;
    c.strokeStyle = color;
    c.stroke();
  }
  c.beginPath();
  c.arc(cx + (w - h) / 2, cy, h / 2, -Math.PI / 2, Math.PI / 2);
  c.arc(cx - (w - h) / 2, cy, h / 2, Math.PI / 2, Math.PI * 1.5);
  c.closePath();
  c.fillStyle = ink;
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = color;
  c.stroke();
  c.font = '900 ' + Math.floor(h * 0.67) + 'px ' + font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#fff9de';
  if (g.tool && valid) {
    c.beginPath();
    c.moveTo(cx - h * 0.25, cy);
    c.lineTo(cx - h * 0.06, cy + h * 0.18);
    c.lineTo(cx + h * 0.24, cy - h * 0.19);
    c.strokeStyle = '#f4ffdc';
    c.lineWidth = 2.7;
    c.stroke();
  } else c.fillText(label, cx, cy + 0.5, w - 4);
  c.restore();
}
