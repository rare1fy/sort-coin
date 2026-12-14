import * as T from 'three';
import { CoinType, type EngineSnapshot } from '../../core/types';
import { BARREL_HALF_DEPTH, COIN_TILT, DIAMETER, DISTANCE, FOOT, HEIGHT, LENGTH, PITCH, WIDTH,
  seatPoint, seatZ, slotX, slotY,
  type EnamelLayout, type Point3 } from './layout';
import type { CoinBatch } from './coins';
import type { Sparks } from './sparks';
import { Lid } from './ornaments';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
export const ease = (n: number) => { const t = clamp(n); return t * t * t * (10 + t * (6 * t - 15)); };
const duration = 1.46;
// Each playable stack has its own display well, even when the board is full.
// Keep two brass catches on the back row and fill spare grooves with samples.
export const origins = [1, 5, 3, 9, 2, 8, 0, 11, 4, 7, 6, 10, 13, 14, 12];
const palette = [3, 5, 6, 4, 3, 4, 1, 5, 2, 1, 2, 1, 3, 5, 4];
export type TouchSound = (kind: 'coin' | 'lid' | 'wood' | 'felt' | 'rim' | 'rub' | 'settle',
  tone: number, force: number, pan?: number) => void;

// Arc a complete roll out of its groove, then fan it back in from the rear.
// Leave the actual coin arrays and their IDs untouched.
export function flight(well: number, index: number, count: number, time: number) {
  const source = origins[well];
  const a = seatPoint(source, index), b = seatPoint(well, index);
  const start = 0.23 + (well % 5) * 0.058 + Math.floor(well / 5) * 0.075;
  const launch = start + (count - 1 - index) * 0.008;
  const land = launch + 0.66 + index * 0.018;
  const u = clamp((time - launch) / (land - launch));
  const along = ease((u - 0.1) / 0.76);
  const height = ease(u / 0.37) * (1 - ease((u - 0.59) / 0.41));
  const turn = Math.PI * 2 * ease((u - 0.13) / 0.79);
  const dir = (well % 2) ? 1 : -1;
  const spread = Math.sin(u * Math.PI);
  const p = {
    x: a.x + (b.x - a.x) * along + dir * 0.21 * spread,
    y: a.y + (b.y - a.y) * along + 0.19 * spread,
    z: a.z + (b.z - a.z) * along + height * (1.05 + 0.24 * (well % 3) + 0.036 * index),
  };
  return { p, angle: dir * turn, flipped: turn > Math.PI / 2, spread, u, launch, land };
}

const v = new T.Vector3();
const rotation = new T.Euler();
const radius = DIAMETER * 0.5;
const ct = Math.cos(COIN_TILT), st = Math.sin(COIN_TILT);
const lip = radius * (ct + st * (BARREL_HALF_DEPTH + 0.02)) + 0.02;
const gravity = 84, friction = 28;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const contact = () => ({ age: 1, travel: 0, velocity: 0, side: 0, spin: 0, speed: 0, power: 0, pan: 0 });
type Stroke = { id: number; slot: number; x: number; y: number; distance: number };
type Mark = { x: number; y: number; age: number; strength: number };

// Only the free end of the roll can slip forward. Every other coin stays
// planted against its neighbour. The well floor fixes both height and angle.
function slip(p: Point3, k: ReturnType<typeof contact>) {
  p.x += k.side * k.travel;
  p.y -= k.travel;
  p.z += seatZ(-k.travel) - seatZ(0);
  return p;
}

export class Showcase {
  readonly camera = new T.PerspectiveCamera(45, 1, 3, 36);
  private phase: 'table' | 'home' | 'turn' = 'table';
  private seconds = 0;
  private heardThrough = 0;
  private press?: Stroke;
  private contacts = Array.from({ length: 15 }, contact);
  private sizes = new Uint8Array(15);
  private marks: Mark[] = [];
  readonly reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  sound?: TouchSound;

  get moving() { return this.phase === 'turn'; }
  get shown() { return this.phase !== 'table'; }
  get interacting() { return this.press !== undefined; }
  get awake() {
    return this.shown && (this.moving || !!this.marks.length ||
      this.contacts.some(k => k.age < 0.17 || k.travel || k.speed));
  }
  get titleAlpha() { return this.moving ? 1 - ease(this.seconds / 0.33) : Number(this.shown); }
  // Hardware and its coin emblems share the fixed game projection from this point.
  get gameAlpha() { return this.moving ? ease((this.seconds - 1.055) / 0.405) : Number(!this.shown); }
  // Only the source and destination artwork change. Opacity and travel
  // are uniforms, so the same two canvas stamps can run at any frame rate.
  get layerKey() { return this.gameAlpha > 0.01 ? 'arrival' : 'departure'; }
  get changingLabel() { return this.moving && this.seconds < 0.28; }
  get plunger() { return this.moving ? 0.78 * Math.sin(Math.PI * clamp(this.seconds / 0.54)) : 0; }
  home() {
    this.cancel();
    this.phase = 'home';
    this.seconds = 0;
    this.marks.length = 0;
    for (const k of this.contacts) Object.assign(k, contact());
  }
  start() {
    this.cancel();
    this.phase = this.reduced ? 'table' : 'turn';
    this.heardThrough = 0;
    this.seconds = 0;
  }
  finish() {
    this.cancel();
    this.phase = 'table';
    this.marks.length = 0;
  }
  cancel() { this.press = undefined; }
  advance(dt: number) {
    if (!this.shown) return;
    if (this.moving) {
      this.seconds += dt;
      if (this.seconds >= duration) { this.finish(); return; }
    }
    for (let i = 0; i < this.contacts.length; i++) {
      const k = this.contacts[i];
      k.age += dt;
      if (k.velocity || k.travel) {
        // Integrate constant acceleration exactly and absorb the impulse once.
        k.travel += dt * (k.velocity - gravity * dt * 0.5);
        k.velocity -= gravity * dt;
        if (k.travel <= 0) {
          k.velocity = k.travel = 0;
          if (!this.moving) this.sound?.('settle', palette[i], 0.54 * k.power, k.pan);
        }
      }
      if (k.speed) {
        if (this.press?.slot === i) {
          // A resting fingertip brakes the disc. A flick coasts on release.
          k.speed *= Math.exp(-21 * dt);
          if (Math.abs(k.speed) < 0.01) k.speed = 0;
        } else {
          const stop = Math.abs(k.speed) / friction;
          const t = Math.min(dt, stop);
          const next = t === stop ? 0 : k.speed - Math.sign(k.speed) * friction * t;
          k.spin = wrap(k.spin + (next + k.speed) * 0.5 * t);
          k.speed = next;
        }
      }
    }
    for (let i = this.marks.length - 1; i >= 0; i--) if ((this.marks[i].age += dt) > 0.15) this.marks.splice(i, 1);
  }

  // Pivot around the case centre. Reframe the projected corners so the case
  // stays inside the side rails on compact devices, then match the game lens.
  frame(L: EnamelLayout) {
    const c = this.camera;
    const t = this.moving ? ease((this.seconds - 0.035) / 1.02) : Number(!this.shown);
    const s = 1 - t;
    const yaw = -0.246 * s + 0.046 * Math.sin(t * Math.PI);
    const pitch = PITCH + 0.267 * s + 0.075 * Math.sin(t * Math.PI);
    const radius = DISTANCE - s * 2.1 + 0.54 * Math.sin(t * Math.PI);
    c.rotation.set(pitch, 0, yaw, 'ZXY');
    c.position.set(0, 0, radius).applyQuaternion(c.quaternion);
    c.updateMatrixWorld();
    let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
    for (const x of [-WIDTH / 2, WIDTH / 2]) for (const y of [-HEIGHT / 2, HEIGHT / 2])
      for (const z of [0, -FOOT]) {
        v.set(x, y, z).applyMatrix4(c.matrixWorldInverse);
        const px = -v.x / v.z, py = -v.y / v.z;
        left = Math.min(left, px); right = Math.max(right, px);
        bottom = Math.min(bottom, py); top = Math.max(top, py);
      }
    const focus = DISTANCE * L.scale;
    const fit = Math.min(L.W * 0.954 / (right - left), L.trayH * 1.01 / (top - bottom));
    const dolly = (focus + s * (fit - focus)) * (1 - 0.038 * Math.sin(Math.PI * t));
    const focal = Math.min(dolly, L.W * 0.978 / (right - left));
    const cx = L.W / 2 - (right + left) * focal / 2;
    const cy = L.centerY + s * (L.trayY + L.trayH * 0.51 + (bottom + top) * focal / 2 - L.centerY);
    c.aspect = L.W / L.H;
    c.fov = 2 * Math.atan(L.H / (2 * focal)) * 180 / Math.PI;
    c.updateProjectionMatrix();
    c.projectionMatrix.elements[8] = 1 - 2 * cx / L.W;
    c.projectionMatrix.elements[9] = 2 * cy / L.H - 1;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }

  screen(L: EnamelLayout, p: Point3) {
    v.set(p.x, p.y, p.z).applyMatrix4(this.camera.matrixWorldInverse);
    const size = -DIAMETER * L.W * this.camera.projectionMatrix.elements[0] / (2 * v.z);
    v.applyMatrix4(this.camera.projectionMatrix);
    return { x: (1 + v.x) * L.W / 2, y: (1 - v.y) * L.H / 2, size };
  }

  private face(slot: number) {
    return slip(seatPoint(slot, this.sizes[slot] - 1), this.contacts[slot]);
  }

  // Resolve the drag against the tilted face, not the screen plane.
  private local(L: EnamelLayout, p: Point3, x: number, y: number) {
    const eye = this.camera.position;
    v.set(x * 2 / L.W - 1, 1 - y * 2 / L.H, 0).unproject(this.camera).sub(eye);
    const d = (ct * (p.z - eye.z) - st * (p.y - eye.y) + radius * BARREL_HALF_DEPTH) / (ct * v.z - st * v.y);
    const u = eye.x + d * v.x - p.x;
    const w = ct * (eye.y + d * v.y - p.y) + st * (eye.z + d * v.z - p.z);
    return { x: u / radius, y: w / radius };
  }

  pick(L: EnamelLayout, x: number, y: number) {
    let best = 1, target = -1;
    for (let slot = 0; slot < 15; slot++) {
      const n = this.sizes[slot];
      for (let i = n - 1; i >= Math.min(0, n - 1); i--) {
        const p = this.screen(L, i < 0 ? { x: slotX(slot), y: slotY(slot), z: 0.1 }
          : i === n - 1 ? this.face(slot) : seatPoint(slot, i));
        const dx = (x - p.x) / (p.size * 0.59);
        const dy = (y - p.y) / (p.size * (i < 0 ? 1.02 : 0.6));
        if (dx * dx + dy * dy < best) { target = slot; best = dx * dx + dy * dy; }
      }
    }
    return target;
  }
  pointer(L: EnamelLayout, type: string, id: number, x: number, y: number) {
    if (this.phase !== 'home') return;
    if (type === 'down' && !this.press) this.press = { id, slot: -2, x, y, distance: 0 };
    const h = this.press;
    if (!h || h.id !== id) return;
    if (type === 'cancel' || type === 'up') { this.cancel(); return; }
    // Coalesced mobile moves can cross several wells between two events.
    const x0 = h.x, y0 = h.y;
    const n = Math.max(1, Math.min(32, Math.ceil(Math.hypot(x - x0, y - y0) / (L.scale * 0.45))));
    for (let i = 1; i <= n; i++) {
      this.stroke(L, h, x0 + (x - x0) * i / n, y0 + (y - y0) * i / n);
    }
  }

  private stroke(L: EnamelLayout, h: Stroke, x: number, y: number) {
    const dx = x - h.x, dy = y - h.y;
    const distance = Math.hypot(dx, dy);
    h.distance += distance;
    const slot = this.pick(L, x, y);
    const down = h.slot === -2;
    const changed = slot !== h.slot;
    const metal = slot >= 0 && this.sizes[slot] > 0;
    const pan = clamp(x / L.W) * 2 - 1;
    if (!changed && metal && distance > 0) {
      const k = this.contacts[slot];
      const face = this.face(slot);
      const a = this.local(L, face, h.x, h.y), b = this.local(L, face, x, y);
      // Reduce leverage near the axis and on the far side of the roll.
      const r = Math.max(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
      const leverage = clamp((1.5 - r) * 2) * clamp(r * 2.8);
      const angle = Math.atan2(a.x * b.y - a.y * b.x, Math.max(0.08, a.x * b.x + a.y * b.y)) * leverage;
      if (!this.reduced) {
        k.spin = wrap(k.spin + angle);
        k.speed = Math.max(-6, Math.min(6, k.speed + angle * 12));
      }
      if (h.distance > L.scale * 0.14) {
        this.sound?.('rub', palette[slot], 0.29 + 0.43 * Math.min(1, Math.abs(angle) * 3), pan);
        h.distance %= L.scale * 0.14;
      }
    } else if (down || (changed && slot >= 0 && h.distance > L.scale * 0.08) ||
               (slot < 0 && h.distance > L.scale * 0.8)) {
      const power = down ? 1 : changed ? 0.84 : 0.43;
      if (slot >= 0) {
        const k = this.contacts[slot];
        k.age = k.speed = 0;
        k.pan = pan;
        k.power = power;
        if (metal) {
          const p = seatPoint(slot, this.sizes[slot] - 1);
          const room = LENGTH / 2 + p.y - slotY(slot) - lip;
          const travel = Math.min(room, (this.reduced ? 0.035 : 0.22) * power);
          if (!k.travel) k.side = 0.145 * (Math.sign(dx || x - this.screen(L, p).x) || 1);
          k.velocity = k.travel > travel * 0.6 ? -2.3 : Math.sqrt(2 * gravity * (travel - k.travel));
        }
      }
      const eye = this.camera.position;
      v.set(x * 2 / L.W - 1, 1 - y * 2 / L.H, 0).unproject(this.camera).sub(eye);
      v.multiplyScalar(-eye.z / v.z).add(eye);
      const board = Math.abs(v.x) <= WIDTH / 2 && Math.abs(v.y) <= HEIGHT / 2;
      this.sound?.(metal ? down ? 'coin' : 'rim' : slot >= 0 ? 'lid' : board ? 'wood' : 'felt',
        palette[slot] ?? 2, power, pan);
      if (!metal) {
        if (this.marks.length >= 4) this.marks.shift();
        this.marks.push({ x, y, age: 0, strength: power });
      }
      h.slot = slot;
      h.distance = 0;
    }
    h.x = x; h.y = y;
  }

  draw(L: EnamelLayout, snap: EngineSnapshot, batch: CoinBatch, sparks: Sparks,
      cover: (slot: number, kind: Lid, u: number) => void, kindAt: (i: number) => Lid | null,
      shadow: (x: number, y: number, size: number, lift: number) => void) {
    const time = this.seconds;
    const crossed = (at: number) => this.moving && this.heardThrough < at && time >= at;
    for (let i = 0; i < 15; i++) {
      const dest = snap.slots[i];
      const source = origins[i];
      const n = dest.coins.length;
      const sample = !n && source !== 10 && source !== 14;
      const count = n || (sample ? 4 + (source * 7 % 5) : 0);
      this.sizes[source] = count;
      const k = this.contacts[source];
      const sampleStart = 0.13 + 0.047 * (source % 5);
      let hits = 0;
      if (!count && time < 0.54) {
        const u = clamp(k.age / 0.115);
        cover(source, Lid.Lock, ease(time / 0.54) + 4 * u * (1 - u) * (this.reduced ? 0.06 : 0.145));
      }
      for (let j = 0; j < count; j++) {
        const last = j === count - 1;
        const live = dest.coins[j];
        const route = time && !sample ? flight(i, j, count, time) : undefined;
        const p = route?.p ?? seatPoint(source, j);
        const at = route?.u ?? 0;
        const fall = sample ? ease((time - sampleStart - j * 0.009) / 0.47) : 0;
        if (last && crossed(sample ? sampleStart : route?.launch ?? Infinity)) {
          const x = this.screen(L, seatPoint(source, j)).x;
          this.sound?.(sample ? 'rub' : 'rim', palette[source], (sample ? 0.22 : 0.38) + count * 0.028,
            clamp(x / L.W) * 2 - 1);
        }
        if (route && crossed(route.land)) hits++;
        if (sample) {
          if (fall >= 1) continue;
          const start = seatPoint(source, j);
          p.x = start.x + (source % 5 < 2 ? -1 : 1) * 8.5 * fall;
          p.y = start.y + 1.4 * fall;
          p.z = start.z + 1.38 * Math.sin(Math.PI * Math.sqrt(fall));
        }
        if (last && k.travel) slip(p, k);
        const twist = last ? (k.spin - k.travel * k.side / radius) * (1 - ease(at / 0.44)) : 0;
        const actual = live && route?.flipped;
        const tier = actual ? live.tier : j < count - 3 ? 1 + (source + 1) % 6 : palette[source];
        // CoinBatch expects ZXY. Apply the turn about the disc's own normal
        // first, so the face stays parallel to its neighbours at every angle.
        rotation.set(COIN_TILT + (route?.spread ?? 0) * 0.19, sample ? fall * 4 : route?.angle ?? 0, twist, 'XYZ');
        if (twist) rotation.reorder('ZXY');
        const gloss = last && k.age < 0.145 ? 0.71 * k.age / 0.145 : 0;
        batch.put(actual ? live.type : CoinType.Default, tier, actual ? live.stage : 0, p,
          DIAMETER, DIAMETER, last, rotation.y, rotation.x, rotation.z, gloss);
        if (last) {
          const contact = this.screen(L, p);
          shadow(contact.x, contact.y, contact.size, Math.min(1, 2 * (route?.spread ?? 0)));
          // Group only coins that land in the same groove on this frame.
          if (hits) {
            const force = Math.min(1, 0.34 + 0.11 * hits + (at === 1 ? 0.22 : 0));
            this.sound?.('coin', tier, force, clamp(contact.x / L.W) * 2 - 1);
            sparks.glow(contact.x, contact.y, contact.size * 0.55, '#ffd770', force * 0.37);
          }
        }
      }
    }
    if (time > 0.57) for (let i = 0; i < 15; i++) {
      const kind = kindAt(i);
      if (kind !== null) cover(i, kind, 1 - clamp((time - 0.57 - 0.032 * (i % 5)) / 0.58));
    }
    this.heardThrough = time;
    for (const m of this.marks) {
      const a = m.strength * (1 - m.age / 0.15);
      sparks.glow(m.x, m.y, L.scale * 0.32, '#fff1a7', a * 0.58);
      sparks.put(m.x, m.y, L.scale * 0.12, 0.24, '#fff8dc', a);
    }
  }
}
