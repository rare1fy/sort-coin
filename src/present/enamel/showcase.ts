import * as T from 'three';
import { CoinType, type EngineSnapshot } from '../../core/types';
import { COIN_TILT, DIAMETER, DISTANCE, FOOT, HEIGHT, PITCH, WIDTH, seatPoint,
  type EnamelLayout, type Point3 } from './layout';
import { TrayTouch } from './trayTouch';
import { palette, type TouchSound } from './roll';
import type { CoinBatch } from './coins';
import type { Sparks } from './sparks';
import { Lid } from './ornaments';
export type { TouchSound } from './roll';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
export const ease = (n: number) => { const t = clamp(n); return t * t * t * (10 + t * (6 * t - 15)); };
const duration = 1.46;
const idleHz = 30;

// Each playable stack has its own display well, even when the board is full.
// Keep two brass catches on the back row and fill spare grooves with samples.
export const origins = [1, 5, 3, 9, 2, 8, 0, 11, 4, 7, 6, 10, 13, 14, 12];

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

export class Showcase {
  readonly camera = new T.PerspectiveCamera(45, 1, 3, 36);
  private phase: 'table' | 'home' | 'turn' = 'table';
  private seconds = 0;
  private heardThrough = 0;
  private orbit = 0;
  private quiet = 0;
  // Cache and lens sample the same pose. A touch freezes exactly the frame
  // under the fingertip, even between two idle draws.
  get idleTick() { return Math.floor(this.orbit * idleHz); }
  readonly reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly touch = new TrayTouch(this.camera, this.reduced);
  get sound() { return this.touch.sound; }
  set sound(value: TouchSound | undefined) { this.touch.sound = value; }
  get moving() { return this.phase === 'turn'; }
  get shown() { return this.phase !== 'table'; }
  get interacting() { return this.touch.interacting; }
  get latchPress() { return this.touch.latchPress; }
  get awake() { return this.shown && (this.moving || this.touch.awake); }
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
    this.orbit = 0;
    this.quiet = 0.7;
    this.touch.reset();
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
    this.touch.marks.length = 0;
  }
  cancel() { this.touch.cancel(); }
  advance(dt: number, uiBusy = false) {
    if (!this.shown) return;
    if (this.moving) {
      this.seconds += dt;
      if (this.seconds >= duration) { this.finish(); return; }
    }
    if (!this.moving && !this.reduced) {
      if (uiBusy || this.interacting || this.touch.awake) this.quiet = 0;
      else {
        this.quiet = Math.min(1.65, this.quiet + dt);
        this.orbit += dt * ease((this.quiet - 0.75) / 0.9);
      }
    }
    this.touch.advance(dt, this.moving);
  }

  // Pivot around the case centre. Reframe the projected corners so the case
  // stays inside the side rails on compact devices, then match the game lens.
  frame(L: EnamelLayout) {
    const c = this.camera;
    const t = this.moving ? ease((this.seconds - 0.035) / 1.02) : Number(!this.shown);
    const s = 1 - t;
    // Slow, shallow orbit about the case. Carry the current orientation
    // through the first part of Start, then settle on the exact game lens.
    const idle = this.idleTick / idleHz;
    const arc = Math.sin(t * Math.PI);
    const yaw = (-0.246 + 0.041 * Math.sin(idle * 0.34)) * s + 0.046 * arc;
    const pitch = PITCH + (0.267 + 0.024 * Math.sin(idle * 0.26)) * s + 0.075 * arc;
    const radius = DISTANCE - s * (2.1 + 0.24 * Math.sin(idle * 0.21)) + 0.54 * arc;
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
    const dolly = (focus + s * (fit - focus)) * (1 - 0.038 * arc + s * 0.008 * Math.sin(idle * 0.29));
    const focal = Math.min(dolly, L.W * 0.978 / (right - left));
    const cx = L.W / 2 - (right + left) * focal / 2 + s * L.trayW * 0.005 * Math.sin(idle * 0.31);
    const cy = L.centerY + s * (L.trayY + L.trayH * 0.51 + (bottom + top) * focal / 2 - L.centerY);
    c.aspect = L.W / L.H;
    c.fov = 2 * Math.atan(L.H / (2 * focal)) * 180 / Math.PI;
    c.updateProjectionMatrix();
    c.projectionMatrix.elements[8] = 1 - 2 * cx / L.W;
    c.projectionMatrix.elements[9] = 2 * cy / L.H - 1;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }

  screen(L: EnamelLayout, p: Point3) { return this.touch.screen(L, p); }

  pointer(L: EnamelLayout, type: string, id: number, x: number, y: number, time?: number) {
    if (this.phase === 'home') this.touch.pointer(L, type, id, x, y, time);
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
      const k = this.touch.rolls[source];
      k.count = count;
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
        const twist = k.pose(j, p) * (1 - ease(at / 0.44));
        const actual = live && route?.flipped;
        const tier = actual ? live.tier : j < count - 3 ? 1 + (source + 1) % 6 : palette[source];
        // CoinBatch expects ZXY. Apply the turn about the disc's own normal
        // first, so the face stays parallel to its neighbours at every angle.
        rotation.set(COIN_TILT + (route?.spread ?? 0) * 0.19, sample ? fall * 4 : route?.angle ?? 0, twist, 'XYZ');
        if (twist) rotation.reorder('ZXY');
        const exposed = last || (j === count - 2 && k.travel > 0.12);
        batch.put(actual ? live.type : CoinType.Default, tier, actual ? live.stage : 0, p,
          DIAMETER, DIAMETER, exposed, rotation.y, rotation.x, rotation.z, k.glint(j));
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
    for (const m of this.touch.marks) {
      const a = m.strength * (1 - m.age / 0.15);
      sparks.glow(m.x, m.y, L.scale * 0.32, '#fff1a7', a * 0.58);
      sparks.put(m.x, m.y, L.scale * 0.12, 0.24, '#fff8dc', a);
    }
  }
}
