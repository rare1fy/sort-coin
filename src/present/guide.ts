import { BARREL_HALF_DEPTH, COIN_TILT, DIAMETER, project, seatPoint, type EnamelLayout } from './enamel/layout';
import type { Sparks } from './enamel/sparks';
import { BoosterType, COINS_PER_SLOT_CAPACITY, CoinType, GameMode, type EngineSnapshot, type SlotModel } from '../core/types';

/** Follow the board instead of a step counter. The player can merge in either
 * direction, spend a tool, leave for a puzzle or reopen their save mid-lesson. */
export function openingLesson(s: EngineSnapshot): [string, string] | null {
  if (s.mode !== GameMode.MainCampaign || s.playerLevel !== 1 || s.activeBooster ||
      s.dealCountOnLevel || s.isNoMoreMoves || s.goals[0]?.coinTier !== 4) return null;
  let red = 0, blue = 0, wild = false;
  for (const slot of s.slots) {
    for (const coin of slot.coins) {
      if (coin.type === CoinType.Rainbow) wild = true;
      if (coin.type !== CoinType.Default) continue;
      if (coin.tier === 1) red++;
      else if (coin.tier === 2) blue++;
    }
  }
  if (wild && s.slots.some(slot => slot.coins.some(c => c.type === CoinType.Default)))
    return ['星星币能变色', '叠到数字币上'];
  if (red >= COINS_PER_SLOT_CAPACITY) return ['同号满 10 枚', '合成高一级'];
  if (blue >= COINS_PER_SLOT_CAPACITY) return ['凑齐 10 枚', '蓝色 2 号币'];
  return s.canDeal ? ['按下发币', '补充硬币'] : null;
}

/** Show the movable group at the source; at a valid destination preview a
 * guaranteed completion or a split. Never infer a tier under a cover. */
export function stackLabel(s: EngineSnapshot, slot: SlotModel, validTarget: boolean) {
  const range = s.selectedRange;
  if (s.selectedSlot === null || !range) return null;
  const count = range.end - range.start + 1;
  if (slot.index === s.selectedSlot) return { text: count + ' 枚', source: true };
  if (!validTarget) return null;
  const room = COINS_PER_SLOT_CAPACITY - slot.coins.length;
  const coin = s.slots[s.selectedSlot].coins[range.end];
  if (
    slot.coins.length && room <= count && !slot.covers.length &&
    s.activeBooster === BoosterType.None &&
    (coin.type === CoinType.Default || coin.type === CoinType.Tied) &&
    slot.coins.every(c => (c.type === CoinType.Default || c.type === CoinType.Tied) && c.tier === coin.tier)
  ) return { text: s.mode === GameMode.CalendarSingle ? '收齐' : '合成', source: false };
  return room < count ? { text: '+' + room, source: false } : null;
}

export type Anchor = { x: number; y: number; size: number };

// The raised face, rather than the centre of the barrel, is what the player sees.
export function faceAnchor(l: EnamelLayout, slot: number, count: number, lifted = false): Anchor {
  const p = seatPoint(slot, Math.max(0, count - 1));
  const scale = lifted ? 1.055 : 1;
  const tilt = COIN_TILT - (lifted ? 0.15 : 0);
  const relief = (BARREL_HALF_DEPTH + 0.02) * DIAMETER * scale * 0.5;
  p.y -= Math.sin(tilt) * relief;
  p.z += Math.cos(tilt) * relief + (lifted ? 0.32 : 0);
  const anchor = project(l, p);
  anchor.size *= scale;
  return anchor;
}

export function guideCurve(a: Anchor, b: Anchor, width: number, empty = false, flip = false) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const size = Math.min(a.size, b.size);
  // Bow over horizontal moves. Vertical moves curve inward at either edge.
  const side = Math.abs(dx) > Math.abs(dy) * 0.55 ? Math.sign(dx) : Math.sign(dy) * (a.x < width / 2 ? 1 : -1);
  const bend = Math.min(size * 1.84, size * 0.79 + d * 0.22) * side * (flip ? -1 : 1);
  const cx = Math.max(0.24 * size, Math.min(width - 0.24 * size, (a.x + b.x) / 2 + dy * bend / d));
  const cy = (a.y + b.y) / 2 - dx * bend / d;
  const from = Math.atan2(cy - a.y, cx - a.x);
  const angle = Math.atan2(b.y - cy, b.x - cx);
  const tail = a.size * 0.45, tip = empty ? 0 : b.size * 0.415;
  const x0 = a.x + tail * Math.cos(from), y0 = a.y + tail * Math.sin(from);
  const x1 = b.x - tip * Math.cos(angle), y1 = b.y - tip * Math.sin(angle);
  return { x0, y0, cx, cy, x1, y1, angle, size };
}

type Curve = ReturnType<typeof guideCurve>;

// A single stamped, gently tapered gold swoop. The two rims and arrowhead
// stay anchored. Only the reflection moves, in the existing particle batch.
export function paintGuide(c: CanvasRenderingContext2D, p: Curve) {
  const { x0, y0, cx, cy, x1, y1, angle, size } = p;
  const s = Math.min(size * 0.103, 7);
  const ux = Math.cos(angle) * s, uy = Math.sin(angle) * s;
  const bx = x1 - ux * 1.45, by = y1 - uy * 1.45;
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const glaze = c.createLinearGradient(x0, y0, x1, y1);
  glaze.addColorStop(0, '#ffae31');
  glaze.addColorStop(0.33, '#fff4a0');
  glaze.addColorStop(0.65, '#ffd14d');
  glaze.addColorStop(1, '#ffbc16');
  const head = () => {
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x1 - ux * 2.42 - uy * 1.32, y1 - uy * 2.42 + ux * 1.32);
    c.lineTo(x1 - ux * 1.82, y1 - uy * 1.82);
    c.lineTo(x1 - ux * 2.42 + uy * 1.32, y1 - uy * 2.42 - ux * 1.32);
    c.closePath();
  };
  const path = () => {
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(cx, cy, bx, by);
  };
  const layer = (ink: string | CanvasGradient, edge: number, offset: number) => {
    c.save();
    c.translate(0, offset * s);
    c.strokeStyle = c.fillStyle = ink;
    c.lineWidth = s * (0.92 + edge);
    path();
    c.stroke();
    head();
    c.lineWidth = s * (0.3 + edge);
    c.stroke();
    c.fill();
    c.beginPath();
    c.arc(x0, y0, s * (0.82 + edge / 2), 0, 2 * Math.PI);
    c.fill();
    c.restore();
  };
  layer('rgba(36,15,3,0.68)', 0.94, 0.48);
  layer('#6f3409', 0.68, 0.23);
  layer('#ffefab', 0.38, 0);
  layer(glaze, 0, 0.04);
  c.fillStyle = '#fffdeb';
  c.beginPath();
  c.arc(x0, y0 - s * 0.08, s * 0.47, 0, 2 * Math.PI);
  c.fill();
  c.strokeStyle = '#fffdeb';
  c.lineWidth = 0.2 * s;
  c.translate(0, -s * 0.25);
  path();
  c.stroke();
  c.restore();
}

export function shineGuide(sparks: Sparks, p: Curve, remaining: number) {
  const u = Math.min(1, ((2.8 - remaining) % 1.4) / 1.08);
  const t = u * u * (3 - 2 * u), r = 1 - t;
  const x = r * r * p.x0 + 2 * r * t * p.cx + t * t * p.x1;
  const y = r * r * p.y0 + 2 * r * t * p.cy + t * t * p.y1;
  const a = Math.sin(Math.PI * u);
  sparks.glow(x, y, p.size * 0.35, '#ffe06f', a * 0.62);
  sparks.put(x, y, p.size * 0.155, t * 1.5, '#ffffeb', a);
  if (u > 0.68 && u < 1) {
    const v = (u - 0.68) / 0.32;
    sparks.ring(p.x1, p.y1, p.size * (0.05 + 0.22 * v), 1.7, '#ffe78c', Math.sin(v * Math.PI) * 0.88);
  }
}
