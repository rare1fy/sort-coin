import * as T from 'three';
import { BARREL_HALF_DEPTH, DIAMETER, grooveStep, seatPoint, slotX, slotY, type EnamelLayout, type Point3 } from './layout';
import { caseSurface } from './caseTouch';
import { Roll, ct, st, radius, palette, type TouchSound } from './roll';

const v = new T.Vector3();
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const panAt = (L: EnamelLayout, x: number) => 2 * clamp(x / L.W) - 1;
type Mark = { x: number; y: number; age: number; strength: number };
type Stroke = {
  id: number; slot: number; mode: 'face' | 'turn' | 'pull' | 'comb' | 'sweep' | 'latch';
  x: number; y: number; startX: number; startY: number; distance: number;
  axisX: number; axisY: number; scale: number; size: number;
  first: number; tooth: number; grip: number; braked: boolean;
  speed: number; time: number; angle: number;
};

export class TrayTouch {
  rolls = Array.from({ length: 15 }, (_, i) => new Roll(i));
  readonly marks: Mark[] = [];
  sound?: TouchSound;
  private press?: Stroke;
  private clock = 0;
  private latchAge = 1;
  private latchRelease = 1;

  constructor(private readonly camera: T.PerspectiveCamera, private readonly reduced: boolean) {}

  get interacting() { return !!this.press; }
  get awake() {
    return !!this.marks.length || this.rolls.some(k => k.awake) ||
      this.latchAge < 0.042 || (this.press?.mode !== 'latch' && this.latchRelease < 0.095);
  }
  get latchPress() {
    const push = clamp(this.latchAge / 0.042);
    const up = this.press?.mode === 'latch' ? 0 : clamp(this.latchRelease / 0.095);
    return (this.reduced ? 0.28 : 1) * (2 - push) * push * (1 - up) ** 2;
  }
  reset() {
    this.press = undefined;
    this.marks.length = 0;
    this.latchAge = this.latchRelease = 1;
    for (let i = 0; i < this.rolls.length; i++) this.rolls[i] = new Roll(i);
  }
  cancel() {
    const h = this.press;
    if (!h) return;
    const roll = this.rolls[h.slot];
    if (roll?.held) {
      roll.held = false;
      roll.travel = 0;
    }
    this.press = undefined;
  }
  advance(dt: number, entering: boolean) {
    this.clock += dt * 1000;
    this.latchAge += dt;
    if (this.press?.mode !== 'latch' && this.latchAge > 0.042) this.latchRelease += Math.min(dt, this.latchAge - 0.042);
    for (const k of this.rolls) if (k.awake) k.advance(dt, entering, this.reduced, this.sound);
    for (let i = this.marks.length - 1; i >= 0; i--) if ((this.marks[i].age += dt) > 0.15) this.marks.splice(i, 1);
  }

  screen(L: EnamelLayout, p: Point3) {
    v.set(p.x, p.y, p.z).applyMatrix4(this.camera.matrixWorldInverse);
    const size = -DIAMETER * L.W * this.camera.projectionMatrix.elements[0] / (2 * v.z);
    v.applyMatrix4(this.camera.projectionMatrix);
    return { x: (1 + v.x) * L.W / 2, y: (1 - v.y) * L.H / 2, size };
  }

  private ray(L: EnamelLayout, x: number, y: number) {
    v.set(x * 2 / L.W - 1, 1 - y * 2 / L.H, 0).unproject(this.camera).sub(this.camera.position);
  }
  // Express this ray in units of the actual tilted face, including the bevel.
  private local(p: Point3) {
    const eye = this.camera.position;
    const d = (ct * (p.z - eye.z) - st * (p.y - eye.y) + radius * BARREL_HALF_DEPTH) / (ct * v.z - st * v.y);
    const x = eye.x + d * v.x - p.x;
    const y = ct * (eye.y + d * v.y - p.y) + st * (eye.z + d * v.z - p.z);
    return { x: x / radius, y: y / radius };
  }

  // First intersect the visible face. Behind that face each narrow strip
  // belongs to the foremost coin the ray meets, never to the nearest centre.
  private hit(L: EnamelLayout, x: number, y: number) {
    this.ray(L, x, y);
    for (const roll of this.rolls) {
      if (!roll.count) continue;
      const head = roll.count - 1;
      for (let i = head; i >= 0; i--) {
        const q = this.local(i === head ? roll.face : seatPoint(roll.slot, i));
        if (q.x * q.x + q.y * q.y <= 1.13) return { slot: roll.slot, index: i };
        if (q.y < -1.15 || q.y > 4 || Math.abs(q.x) > 2.5) break;
      }
    }
    for (const k of this.rolls) if (!k.count) {
      const p = this.screen(L, { x: slotX(k.slot), y: slotY(k.slot), z: 0.1 });
      if (((x - p.x) / (p.size * 0.59)) ** 2 + ((y - p.y) / (p.size * 1.02)) ** 2 < 1)
        return { slot: k.slot, index: -1 };
    }
    return { slot: -1, index: -1 };
  }

  private strike(L: EnamelLayout, h: Stroke, slot: number, x: number, y: number, down: boolean) {
    const k = this.rolls[slot];
    const pan = panAt(L, x);
    const power = down ? 1 : k ? 0.84 : 0.43;
    if (k) {
      k.age = 0;
      k.pan = pan;
    }
    if (k?.count) {
      if (!down) k.tap(power, Math.sign(x - h.x) || 1, this.reduced);
      this.sound?.(down ? 'coin' : 'rim', palette[slot], power, pan);
    } else {
      const kind = k ? 'lid' : caseSurface(this.camera, L, x, y);
      if (kind === 'latch') {
        this.latchAge = this.latchRelease = 0;
        if (down) h.mode = 'latch';
      }
      this.sound?.(kind, palette[slot] ?? 2, power, pan);
      if (this.marks.length >= 4) this.marks.shift();
      this.marks.push({ x, y, age: 0, strength: power });
    }
    h.slot = slot;
    h.distance = 0;
  }

  private down(L: EnamelLayout, id: number, x: number, y: number, time: number) {
    const { slot, index } = this.hit(L, x, y);
    const k = this.rolls[slot];
    const h: Stroke = { id, slot, mode: 'sweep', x, y, startX: x, startY: y, distance: 0,
      first: index, tooth: index, scale: 1, size: 0, axisX: 0, axisY: 0, grip: 0,
      speed: 0, time, angle: 0, braked: false };
    this.press = h;
    if (k?.count) {
      const a = this.screen(L, k.face);
      const b = this.screen(L, seatPoint(slot, k.count - 1 + (k.travel + 1) / grooveStep));
      h.size = a.size;
      h.scale = Math.hypot(b.x - a.x, b.y - a.y);
      h.axisX = (b.x - a.x) / h.scale;
      h.axisY = (b.y - a.y) / h.scale;
      h.grip = k.travel;
      if (index < k.count - 1) {
        h.mode = 'comb';
        k.pan = panAt(L, x);
        this.pluck(k, index, 0.65, 0);
        return;
      }
      h.mode = 'face';
      h.braked = !!(k.travel || k.speed);
      if (k.speed) this.sound?.('rub', palette[slot], 0.35 + Math.abs(k.speed) * 0.017, k.pan);
      k.catch();
    }
    this.strike(L, h, slot, x, y, true);
  }

  private pluck(k: Roll, index: number, force: number, delay: number) {
    if (!this.reduced) k.pluck(index, force, delay);
    const tone = index < k.count - 3 ? 1 + (k.slot + 1) % 6 : palette[k.slot];
    this.sound?.('tooth', tone, Math.abs(force), k.pan);
  }

  // A whole native motion event can span several grooves. Only sweeps
  // need spatial subdivision. Angular velocity uses the event interval once.
  private sweep(L: EnamelLayout, h: Stroke, x: number, y: number) {
    const x0 = h.x, y0 = h.y;
    const n = Math.min(40, Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / (L.scale * 0.31))));
    for (let i = 1; i <= n; i++) {
      const px = x0 + (x - x0) * i / n, py = y0 + (y - y0) * i / n;
      h.distance += Math.hypot(px - h.x, py - h.y);
      const { slot } = this.hit(L, px, py);
      if ((slot >= 0 && slot !== h.slot) || (slot < 0 && h.distance > L.scale * (h.slot < 0 ? 0.32 : 0.8)))
        this.strike(L, h, slot, px, py, false);
      h.x = px;
      h.y = py;
    }
  }

  private coast(k: Roll, h: Stroke, time: number) {
    // A tangential flick can leave the disc before the finger lifts. Use
    // the last speed measured on metal, never the trip to the next well.
    const speed = h.speed * clamp((95 - (time - h.time)) / 66);
    if (Math.abs(speed) > 0.7 && !this.reduced) k.speed = speed;
  }

  private drag(L: EnamelLayout, h: Stroke, x: number, y: number, time: number) {
    if (h.mode === 'latch') return;
    if (h.mode === 'sweep') { this.sweep(L, h, x, y); return; }
    const dx = x - h.startX, dy = y - h.startY;
    const along = dx * h.axisX + dy * h.axisY;
    const across = dy * h.axisX - dx * h.axisY;
    const k = this.rolls[h.slot];
    const dt = Math.max(6, time - h.time);
    if (h.mode === 'face') {
      if (Math.hypot(dx, dy) < h.size * 0.065) return;
      const a = this.screen(L, k.face);
      const central = Math.hypot(h.startX - a.x, h.startY - a.y) < h.size * 0.31;
      if (central && Math.abs(along) > Math.abs(across) * 1.12) {
        h.mode = along > 0 || h.grip ? 'pull' : 'comb';
      } else h.mode = 'turn';
    }
    let leaves = Math.abs(across) > h.size * 0.76;
    if (h.mode === 'turn') {
      this.ray(L, x, y);
      const q = this.local(k.face);
      leaves = q.x * q.x + q.y * q.y > 2.16;
    }
    if (leaves) {
      if (k.held) {
        k.held = false;
        if (h.mode === 'turn') {
          if (h.angle > 0.12) this.coast(k, h, time);
          else if (!h.braked) k.tap(0.94, Math.sign(dx) || 1, this.reduced);
        }
      }
      h.mode = 'sweep';
      h.distance = 0;
    }
    if (h.mode === 'sweep') {
      this.sweep(L, h, x, y);
      return;
    }

    if (h.mode === 'pull') {
      k.pull(h.grip + along / h.scale, this.sound);
    } else if (h.mode === 'comb') {
      // A little hysteresis prevents chatter at a ridge. Visit all skipped
      // edges on a fast stroke, and give each a short, ordered impulse.
      const target = Math.min(k.count - 1, Math.max(0, h.first + along / (h.scale * grooveStep)));
      const dir = Math.sign(target - h.tooth);
      const force = dir * (0.42 + 0.37 * clamp(Math.abs(target - h.tooth) * 12 / dt));
      let offset = 0;
      while (Math.abs(target - h.tooth) > 0.61) {
        h.tooth += dir;
        this.pluck(k, h.tooth, force, offset);
        offset += 0.009;
      }
    } else {
      const face = k.face;
      this.ray(L, h.x, h.y);
      const a = this.local(face);
      this.ray(L, x, y);
      const b = this.local(face);
      // Only tangential movement imparts spin. Sliding through the centre
      // should not flip the digit by 180 degrees.
      const r = Math.min(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
      const angle = Math.atan2(a.x * b.y - a.y * b.x, Math.max(0.065, a.x * b.x + a.y * b.y)) * clamp(r * 3);
      const rate = Math.max(-23, Math.min(23, angle * 1000 / dt));
      const mix = dt > 85 ? 1 : 1 - Math.exp(-dt / 32);
      h.speed += (rate - h.speed) * mix;
      k.turn(angle);
      h.angle += Math.abs(angle);
      h.distance += Math.abs(angle);
      if (h.distance >= 0.36) {
        this.sound?.('rub', palette[h.slot], 0.23 + Math.abs(h.speed) * 0.018, k.pan);
        h.distance %= 0.36;
      }
    }
    h.x = x;
    h.y = y;
    h.time = time;
  }

  pointer(L: EnamelLayout, type: string, id: number, x: number, y: number, time = this.clock) {
    if (type === 'down') {
      if (!this.press) this.down(L, id, x, y, time);
      return;
    }
    const h = this.press;
    if (!h || h.id !== id) return;
    if (type === 'cancel') { this.cancel(); return; }
    if (x !== h.x || y !== h.y) this.drag(L, h, x, y, time);
    if (type !== 'up') return;
    const k = this.rolls[h.slot];
    if (k?.held) {
      k.held = false;
      if (h.mode === 'face' && !h.braked) {
        const dir = Math.sign(x - this.screen(L, k.face).x) || 1;
        k.tap(1, dir, this.reduced);
      } else if (h.mode === 'turn') this.coast(k, h, time);
    }
    this.press = undefined;
  }
}
