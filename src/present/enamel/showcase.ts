import * as T from 'three';
import { CoinType, type EngineSnapshot } from '../../core/types';
import { COIN_TILT, DIAMETER, DISTANCE, FOOT, HEIGHT, PITCH, WIDTH, seatPoint, slotX, slotY,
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
export type TouchSound = (kind: 'coin' | 'lid' | 'wood' | 'felt', tone: number, force: number) => void;

// Arc a complete roll out of its groove, then fan it back in from the rear.
// Leave the actual coin arrays and their IDs untouched.
export function flight(well: number, index: number, count: number, time: number) {
  const source = origins[well];
  const a = seatPoint(source, index), b = seatPoint(well, index);
  const start = 0.23 + (well % 5) * 0.058 + Math.floor(well / 5) * 0.075;
  const u = clamp((time - start - (count - 1 - index) * 0.008) / (0.66 + index * 0.018));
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
  return { p, angle: dir * turn, flipped: turn > Math.PI / 2, spread, u };
}

const v = new T.Vector3();
const clockForce = (age: number) => age < 0 || age > 0.72 ? 0 : Math.sin(age * 25) * Math.exp(-6.8 * age);
type Mark = { x: number; y: number; age: number; strength: number; metal: boolean };

export class Showcase {
  readonly camera = new T.PerspectiveCamera(45, 1, 3, 36);
  private phase: 'table' | 'home' | 'turn' = 'table';
  private seconds = 0;
  private sounds = 0;
  private press?: { id: number; slot: number; x: number; y: number; distance: number };
  private kicks = Array.from({ length: 15 }, () => ({ age: 1, dir: 1, power: 0, twist: 0, speed: 0 }));
  private sizes = new Uint8Array(15);
  private marks: Mark[] = [];
  private roll = 0;
  private nod = 0;
  private rollV = 0;
  private nodV = 0;
  private reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  sound?: TouchSound;

  get moving() { return this.phase === 'turn'; }
  get shown() { return this.phase !== 'table'; }
  get interacting() { return this.press !== undefined; }
  get awake() {
    return this.shown && (this.moving || this.marks.length || this.kicks.some(k => k.age < 0.9 || k.twist || k.speed) ||
      Math.abs(this.rollV) + Math.abs(this.nodV) + Math.abs(this.roll) + Math.abs(this.nod) > 0.0005);
  }
  get titleAlpha() { return this.moving ? 1 - ease(this.seconds / 0.33) : Number(this.shown); }
  // Hardware and its coin emblems share the fixed game projection from this point.
  get gameAlpha() { return this.moving ? ease((this.seconds - 1.055) / 0.405) : Number(!this.shown); }
  get changingLabel() { return this.moving && this.seconds < 0.28; }
  get plunger() { return this.moving ? 0.78 * Math.sin(Math.PI * clamp(this.seconds / 0.54)) : 0; }
  home() {
    this.cancel();
    this.phase = 'home';
    this.seconds = 0;
    this.marks.length = 0;
    this.roll = this.rollV = this.nod = this.nodV = 0;
    for (const k of this.kicks) { k.age = 1; k.speed = k.twist = 0; }
  }
  start() {
    this.cancel();
    this.phase = this.reduced ? 'table' : 'turn';
    this.sounds = 0;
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
      if (this.seconds > 0.31 && !this.sounds) { this.sound?.('coin', 4, 0.58); this.sounds++; }
      if (this.seconds >= 0.88 + this.sounds * 0.084 && this.sounds < 6) {
        this.sound?.('coin', 1 + this.sounds, 0.44 + this.sounds * 0.07);
        this.sounds++;
      }
    }
    for (const k of this.kicks) {
      k.age += dt;
      if (k.twist || k.speed) {
        // Return the stamped face to upright with a small, damped overshoot.
        k.speed = (k.speed - k.twist * 154 * dt) * Math.exp(-dt * 11);
        k.twist += dt * k.speed;
        if (Math.abs(k.twist) + Math.abs(k.speed) < 0.002) k.twist = k.speed = 0;
      }
    }
    for (let i = this.marks.length - 1; i >= 0; i--) if ((this.marks[i].age += dt) > 0.48) this.marks.splice(i, 1);
    const damp = Math.exp(-dt * 10);
    this.rollV = (this.rollV - 102 * this.roll * dt) * damp;
    this.nodV = (this.nodV - 102 * this.nod * dt) * damp;
    this.roll += dt * this.rollV;
    this.nod += dt * this.nodV;
  }

  // Pivot around the case centre. Reframe the projected corners so the case
  // stays inside the side rails on compact devices, then match the game lens.
  frame(L: EnamelLayout) {
    const c = this.camera;
    const t = this.moving ? ease((this.seconds - 0.035) / 1.02) : Number(!this.shown);
    const s = 1 - t;
    const yaw = (-0.246 + this.roll) * s + 0.046 * Math.sin(t * Math.PI);
    const pitch = PITCH + (0.267 + this.nod) * s + 0.075 * Math.sin(t * Math.PI);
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

  pick(L: EnamelLayout, x: number, y: number) {
    let best = 1, target = -1;
    for (let slot = 0; slot < 15; slot++) {
      const n = this.sizes[slot];
      for (let i = n - 1; i >= Math.min(0, n - 1); i--) {
        const p = this.screen(L, i < 0 ? { x: slotX(slot), y: slotY(slot), z: 0.1 } : seatPoint(slot, i));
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
    const distance = Math.hypot(x - h.x, y - h.y);
    h.distance += distance;
    const slot = this.pick(L, x, y);
    const changed = slot !== h.slot;
    if (!changed && slot >= 0 && this.sizes[slot] && distance > 0 && !this.reduced) {
      // A tangential stroke rolls the coin. A radial stroke only rocks it.
      const face = this.screen(L, seatPoint(slot, this.sizes[slot] - 1));
      const r = face.size * 0.5;
      const torque = ((h.y - face.y) * (x - h.x) - (h.x - face.x) * (y - h.y)) / (r * r);
      const k = this.kicks[slot];
      k.twist = Math.max(-0.54, Math.min(0.54, k.twist + torque * 0.37));
      k.speed = Math.max(-4, Math.min(4, k.speed + torque * 2.4));
    }
    const dir = Math.sign(x - h.x || x - L.W / 2) || 1;
    if (type === 'down' || (changed && h.distance > 6) || h.distance > L.scale * 0.62) {
      const power = (this.reduced ? 0.3 : 1) * (type === 'down' ? 1 : changed ? 0.84 : 0.45);
      const metal = slot >= 0 && this.sizes[slot] > 0;
      const board = y > L.trayY && y < L.trayY + L.trayH;
      if (slot >= 0) {
        const k = this.kicks[slot];
        if (k.age > 0.09 || changed) { k.age = 0; k.dir = dir; k.power = power; }
      }
      this.sound?.(metal ? 'coin' : slot >= 0 ? 'lid' : board ? 'wood' : 'felt', palette[slot] ?? 2, power);
      this.rollV = Math.max(-0.58, Math.min(0.58, this.rollV + 0.25 * dir * power));
      this.nodV = Math.max(-0.46, Math.min(0.46, this.nodV + (y < L.centerY ? -1 : 1) * 0.21 * power));
      if (this.marks.length >= 7) this.marks.shift();
      this.marks.push({ x, y, age: 0, strength: power, metal });
      h.slot = slot;
      h.distance = 0;
    }
    h.x = x; h.y = y;
  }

  draw(L: EnamelLayout, snap: EngineSnapshot, batch: CoinBatch, sparks: Sparks,
      cover: (slot: number, kind: Lid, u: number) => void, kindAt: (i: number) => Lid | null,
      shadow: (x: number, y: number, size: number, lift: number) => void) {
    const time = this.seconds;
    const t = ease((time - 0.23) / 0.92);
    for (let i = 0; i < 15; i++) {
      const dest = snap.slots[i];
      const source = origins[i];
      const n = dest.coins.length;
      const sample = !n && source !== 10 && source !== 14;
      const count = n || (sample ? 4 + (source * 7 % 5) : 0);
      this.sizes[source] = count;
      const kick = this.kicks[source];
      if (!count && time < 0.54) cover(source, Lid.Lock, ease(time / 0.54) + Math.abs(clockForce(kick.age)) * 0.17);
      for (let j = 0; j < count; j++) {
        const last = j === count - 1;
        const live = dest.coins[j];
        const route = time ? flight(i, j, count, time) : undefined;
        const p = route?.p ?? seatPoint(source, j);
        const at = route?.u ?? 0;
        const wave = clockForce(kick.age - (count - 1 - j) * 0.019) * kick.power * (1 - t);
        const fall = sample ? ease((time - 0.13 - 0.047 * (source % 5) - j * 0.009) / 0.47) : 0;
        if (sample) {
          if (fall >= 1) continue;
          const start = seatPoint(source, j);
          p.x = start.x + (source % 5 < 2 ? -1 : 1) * 8.5 * fall;
          p.y = start.y + 1.4 * fall;
          p.z = start.z + 1.38 * Math.sin(Math.PI * Math.sqrt(fall));
        }
        p.z += Math.abs(wave) * (last ? 0.54 : 0.34);
        p.y -= wave * 0.067;
        const twist = kick.twist * (1 - t) / (count - j);
        const actual = live && route?.flipped;
        const tier = actual ? live.tier : j < count - 3 ? 1 + (source + 1) % 6 : palette[source];
        const tilt = COIN_TILT + wave * 0.31 + (route?.spread ?? 0) * 0.19;
        const turn = wave * kick.dir * 0.42 + (sample ? fall * 4 : route?.angle ?? 0);
        batch.put(actual ? live.type : CoinType.Default, tier, actual ? live.stage : 0, p,
          DIAMETER, DIAMETER, last, turn, tilt, wave * kick.dir * 0.46 + twist, Math.abs(wave) * 0.75 + Math.abs(twist) * 0.48);
        if (last) {
          const contact = this.screen(L, p);
          shadow(contact.x, contact.y, contact.size, Math.min(1, Math.abs(wave) + 2 * (route?.spread ?? 0)));
          if (at > 0.98 && at < 1) sparks.glow(contact.x, contact.y, contact.size * 0.55, '#ffd770', 0.31);
        }
      }
    }
    if (time > 0.57) for (let i = 0; i < 15; i++) {
      const kind = kindAt(i);
      if (kind !== null) cover(i, kind, 1 - clamp((time - 0.57 - 0.032 * (i % 5)) / 0.58));
    }
    for (const m of this.marks) {
      const u = m.age / 0.48, a = m.strength * (1 - u) ** 2;
      const radius = L.scale * (0.15 + 0.49 * (1 - (1 - u) ** 3));
      sparks.ring(m.x, m.y, radius, 1.6, '#ffdf86', a * 0.82);
      sparks.glow(m.x, m.y, radius * 0.87, '#fff1a7', a * 0.55);
      for (let i = 0; i < (m.metal ? 5 : 3); i++) {
        const angle = i * 2.4 + m.x;
        sparks.put(m.x + Math.cos(angle) * radius, m.y + Math.sin(angle) * radius + u * u * 12,
          L.scale * 0.10, angle + u, '#fff6cb', a);
      }
    }
  }
}
