import type { LayoutMetrics } from '../view2d';
import type { SafeArea } from '../../platform';
import { COINS_PER_SLOT_CAPACITY } from '../../core/types';

// Board coordinates are in slot widths. Z=0 is the top of the maple frame.
export const WIDTH = 5.55,
  WELL = 0.956,
  LENGTH = 2.286,
  ROW = LENGTH + 0.114,
  HEIGHT = ROW * 3 + 0.18,
  DEPTH = 0.79,
  FOOT = DEPTH + 0.163;
export const DISTANCE = 16,
  PITCH = 0.56;
export const sin = Math.sin(PITCH),
  cos = Math.cos(PITCH);
const COLUMN = 1.056;
export const slotX = (n: number) => ((n % 5) - 2) * COLUMN;
export const slotY = (n: number) => (Math.floor(n / 5) - 1) * ROW;
export const perspective = (y: number, z = 0) => DISTANCE / (DISTANCE + sin * y - cos * z);

export interface EnamelLayout extends LayoutMetrics {
  scale: number;
  centerY: number;
}

// The panel and all of its touch targets live between the mini-game capsule
// and the home indicator, including on compact phones in landscape previews.
export function menuBounds(L: LayoutMetrics, height: number) {
  const bottom = Math.min(L.H - 6, L.dockY + L.dockCardSize);
  const w = Math.min(L.W - 26, 346);
  const h = Math.min(height, bottom - L.topY - 4);
  return { x: (L.W - w) / 2, y: (L.topY + bottom - h) / 2, w, h };
}

// Keep the browser's zoom headroom. Bound both tile memory and resolve
// bandwidth on the multisampled mini-game canvas, including tablets.
export function renderScale(w: number, h: number, deviceScale: number, web = false, touch = false) {
  const desktop = web && !touch;
  const budget = desktop ? 6_400_000 : 1_400_000;
  return Math.min(desktop ? 4 : 2, Math.max(web ? 2 : 1.5, deviceScale), Math.sqrt(budget / (w * h)));
}

// Observe consecutive animation frames only. Move to the lighter buffer
// once between actions, never during a flight or an idle timer tick.
export class MiniResolution {
  private frames = 0;
  private slow = 0;
  private pending = false;
  private previous = false;
  reduced = false;

  observe(active: boolean, seconds: number) {
    if (this.reduced) return false;
    if (!active && this.pending) {
      this.reduced = true;
      return true;
    }
    if (active && this.previous && !this.pending) {
      if (seconds > 0.029) this.slow++;
      if (++this.frames >= 36) {
        this.pending = this.slow >= 24;
        this.frames = this.slow = 0;
      }
    }
    this.previous = active;
    return false;
  }

  limit(dpr: number, w: number, h: number) {
    return this.reduced ? Math.min(dpr, 1.5, Math.sqrt(850000 / (w * h))) : dpr;
  }
}

export function layoutFor(W: number, H: number, safe: SafeArea): EnamelLayout {
  const topY = Math.max(safe.top + 7, H * 0.022);
  const bottom = H - Math.max(safe.bottom + 8, H * 0.024);
  const room = bottom - topY;
  const scale = Math.min((W * 0.975) / (WIDTH * perspective(-HEIGHT / 2)), room / 10.35);
  const trayW = WIDTH * scale;
  const half = HEIGHT / 2;
  const trayH =
    (half * cos * perspective(half) + (half * cos + FOOT * sin) * perspective(-half, -FOOT)) * scale;
  const dockCardSize = Math.min(W * 0.16, room * 0.091);
  const dockY = bottom - dockCardSize;
  const head = Math.min(W * 0.253, room * 0.142);
  const dealH = Math.min(W * 0.205, room * 0.116);
  const free = dockY - topY - trayH - dealH - head;
  const trayY = topY + head + free * 0.36;
  const centerY = trayY + (HEIGHT / 2) * cos * perspective(HEIGHT / 2) * scale;
  const slotRects = Array.from({ length: 15 }, (_, i) => {
    const sy = slotY(i);
    const tilt = (y: number) => centerY - y * cos * perspective(y) * scale;
    const y = tilt(sy + LENGTH / 2);
    const h = tilt(sy - LENGTH / 2) - y;
    const w = WELL * scale * perspective(sy);
    return { x: W / 2 + slotX(i) * scale * perspective(sy) - w / 2, y, w, h };
  });
  return {
    W,
    H,
    topY,
    centerY,
    scale,
    trayW,
    trayH,
    trayX: (W - trayW) / 2,
    trayY,
    dockY,
    dockCardSize,
    dealCx: W / 2,
    dealCy: (trayY + trayH + dockY) / 2,
    dealH,
    dealW: dealH * 2.94,
    slotRects,
  };
}

// Lower both ends of the insert. The lead disc in a full roll sits almost
// flush with the maple, including at the most oblique point of the orbit.
// Keep enough pitch along the normal for two raised rims to clear.
export const COIN_TILT = 1.12;
export const BARREL_HALF_DEPTH = 0.149;
export const DIAMETER = 0.848;
const back = 0.663,
  front = -0.657;
const low = -0.235,
  high = 0.028;
const slope = (high - low) / (back - front);
export const lastGroove = COINS_PER_SLOT_CAPACITY - 1;
export const grooveStep = (back - front) / lastGroove;
export const seatZ = (along: number) => low + slope * (back - along);

// The turned cross-section is shared by mesh generation, layout and hit testing.
// Each row gives radius, rise from the barrel, normal angle and finish.
export const COIN_PROFILE = [
  [0, 0.02, 0, 0],
  [0.62, 0.019, 0.06, 0],
  [0.803, 0.018, 0.18, 0],
  [0.881, 0.012, 0.45, 0],
  [0.914, 0.005, 0.79, 0],
  [0.926, 0.003, 1.12, 0],
  [0.926, 0.003, 0, 1],
  [0.97, 0.019, 0.32, 1],
  [0.995, 0.009, 1.01, 1],
  [1, 0, 1.57, 2],
] as const;
// Tangent plane of the inclined suede insert against the milled edge.
const ct = Math.cos(COIN_TILT),
  st = Math.sin(COIN_TILT);
const clearance =
  DIAMETER *
  0.5 *
  Math.max(
    ...COIN_PROFILE.map(
      ([r, rise]) => r * (st + slope * ct) + (BARREL_HALF_DEPTH + rise) * Math.abs(ct - slope * st),
    ),
  );
export const liningZ = (along: number) => seatZ(along) - clearance;
// The lowest point of the reeded barrel is forward of the disc centre.
// Start each suede recess at that contact, with the same pitch as the roll.
export const frontContact = front - 0.5 * DIAMETER * (ct - BARREL_HALF_DEPTH * st);
export const liningLength = LENGTH + 0.002;

export type Point3 = { x: number; y: number; z: number };

export function seatPoint(slot: number, index: number): Point3 {
  const along = back - index * grooveStep;
  return { x: slotX(slot), y: slotY(slot) + along, z: seatZ(along) };
}

export function project(L: EnamelLayout, p: Point3) {
  const scale = L.scale * perspective(p.y, p.z);
  return { x: L.W / 2 + p.x * scale, y: L.centerY - (p.y * cos + p.z * sin) * scale, size: DIAMETER * scale };
}

// Intersect the camera ray with a board-parallel plane at height z.
export function unproject(L: EnamelLayout, x: number, y: number, z = 0): Point3 {
  const dy = (L.centerY - y) / L.scale;
  const along = (dy * (1 - (z * cos) / DISTANCE) - z * sin) / (cos - (dy * sin) / DISTANCE);
  return { x: (x - L.W / 2) / (L.scale * perspective(along, z)), y: along, z };
}

export function seat(L: EnamelLayout, slot: number, index: number) {
  return project(L, seatPoint(slot, index));
}

export function slotAt(L: EnamelLayout, x: number, y: number) {
  const p = unproject(L, x, y);
  const col = Math.round(p.x / COLUMN) + 2,
    row = Math.round(p.y / ROW) + 1;
  if (col < 0 || col >= 5 || row < 0 || row >= 3) return -1;
  return row * 5 + col;
}

// Test the whole visible barrel. A ray clipping the back lip can miss the
// front disc, particularly along the outer columns of the tray.
export function hitsCoin(L: EnamelLayout, x: number, y: number, slot: number, index: number) {
  const p = seatPoint(slot, index);
  const ray = unproject(L, x, y);
  const dx = ray.x,
    dy = ray.y + DISTANCE * sin,
    dz = -DISTANCE * cos;
  const normal = -dy * st + dz * ct;
  const t = ((ray.y - p.y) * st + p.z * ct) / normal;
  const u = ray.x + dx * t - p.x,
    v = (ray.y + dy * t - p.y) * ct + (dz * t - p.z) * st;
  const dv = dy * ct + dz * st;
  const span = (DIAMETER * 0.5 * BARREL_HALF_DEPTH) / Math.abs(normal);
  const step = Math.min(span, Math.max(-span, -(u * dx + v * dv) / Math.max(1e-8, dx * dx + dv * dv)));
  return Math.hypot(u + dx * step, v + dv * step) <= DIAMETER * 0.5;
}
