import { BoosterType, type EngineSnapshot } from '../core/types';
import type { LayoutMetrics } from './view2d';

export interface GripPose {
  x: number;
  y: number;
  z: number;
  turn: number;
  spin: number;
  scale: number;
}

// The same pose is sampled for rendering, docking and rejected drops. The
// pointer stays on the hit plane. Only the fan is raised above the finger.
export function gripPose(
  l: LayoutMetrics,
  x: number,
  y: number,
  bank: number,
  back: number,
  spread: number,
): GripPose {
  const size = l.slotRects[2].w;
  const edge = size * 0.72;
  const offset = Math.min(l.H * 0.094, size * 1.16);
  const tx = Math.max(edge, Math.min(l.W - edge, x));
  const ty = Math.max(l.trayY - size * 0.54, Math.min(l.trayY + l.trayH, y - offset));
  return {
    x: Math.min(l.W - edge, Math.max(edge, tx - back * size * (0.023 + 0.049 * bank))),
    y: ty - back * size * spread,
    z: 1.83 - back * 0.094,
    turn: bank * 0.23,
    spin: 0.068 + bank * 0.15,
    scale: 1.055,
  };
}

export class Grip {
  bank = 0;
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
      this.bank = Math.max(-1, Math.min(1, (x - this.x) * 0.054 + this.bank * 0.43));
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
    this.bank *= Math.exp(-dt * 12);
    if (Math.abs(this.bank) < 0.012) this.bank = 0;
  }
  pose(L: LayoutMetrics, index: number) {
    return gripPose(
      L,
      this.x,
      this.y,
      this.bank,
      Math.max(0, this.uids.length - 1 - index),
      Math.min(0.123, 0.88 / Math.max(1, this.uids.length - 1)),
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
