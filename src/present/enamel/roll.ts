import type { TouchKind } from '../../audio/sfx';
import { COINS_PER_SLOT_CAPACITY } from '../../core/types';
import { BARREL_HALF_DEPTH, COIN_TILT, DIAMETER, LENGTH, grooveStep, seatPoint, seatZ, slotY, type Point3 } from './layout';

export type TouchSound = (kind: Exclude<TouchKind, 'drop'>, tone: number, force: number, pan?: number) => void;
export const palette = [3, 5, 6, 4, 3, 4, 1, 5, 2, 1, 2, 1, 3, 5, 4];
export const radius = DIAMETER * 0.5;
export const ct = Math.cos(COIN_TILT), st = Math.sin(COIN_TILT);
// Leave the rounded front stop clear even when the lead disc is pulled all the way out.
const lip = radius * (ct + st * (BARREL_HALF_DEPTH + 0.02)) + 0.12;
const gravity = 84, friction = 19.5;
const rise = seatZ(-1) - seatZ(0);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const pulseTime = 0.134;

// Separate the motion of the free end along the rail from the tiny plucks
// of the other discs in their own planes. No coin needs a physics body.
export class Roll {
  count = 0;
  age = 1;
  pan = 0;
  travel = 0;
  speed = 0;
  spin = 0;
  held = false;
  private velocity = 0;
  private side = 0;
  private tapPower = 0;
  private teeth = 0;
  private pulse = Array.from({ length: COINS_PER_SLOT_CAPACITY }, () => ({ age: 1, force: 0 }));
  private ringing = 0;

  constructor(readonly slot: number) {}

  get awake() {
    return this.age < 0.17 || this.ringing > 0 || (!this.held && !!(this.travel || this.velocity || this.speed));
  }
  get room() {
    return LENGTH / 2 + seatPoint(this.slot, this.count - 1).y - slotY(this.slot) - lip;
  }
  get face() {
    return this.slide(seatPoint(this.slot, this.count - 1));
  }
  private slide(p: Point3) {
    p.x += this.side * this.travel;
    p.y -= this.travel;
    p.z += rise * this.travel;
    return p;
  }

  catch() {
    this.held = true;
    this.velocity = this.speed = this.teeth = this.tapPower = 0;
  }

  tap(power: number, direction: number, reduced: boolean) {
    this.tapPower = power;
    const target = Math.min(this.room, (reduced ? 0.035 : 0.22) * power);
    if (!this.travel) this.side = 0.145 * direction;
    this.velocity = this.travel > target * 0.6 ? -2.3 : Math.sqrt(2 * gravity * (target - this.travel));
  }

  pull(distance: number, sound?: TouchSound) {
    this.held = true;
    this.side = this.velocity = this.tapPower = 0;
    const d = Math.max(0, Math.min(this.room, distance));
    // Slightly resist climbing out of each notch. The mapping stays monotone.
    const before = Math.round(this.travel / grooveStep);
    this.travel = Math.min(this.room, d - 0.012 * Math.sin(2 * Math.PI * d / grooveStep));
    const after = Math.round(this.travel / grooveStep);
    for (let i = 0; i < Math.abs(after - before); i++)
      sound?.('groove', palette[this.slot], 0.36 + 0.22 * d / this.room, this.pan);
  }

  turn(angle: number) {
    this.spin = wrap(this.spin + angle);
  }

  pluck(index: number, force: number, delay = 0) {
    const p = this.pulse[index];
    p.age = -delay;
    p.force = force;
    this.ringing = Math.max(this.ringing, pulseTime + delay);
  }

  advance(dt: number, entering: boolean, reduced: boolean, sound?: TouchSound) {
    this.age += dt;
    if (this.ringing > 0) {
      this.ringing -= dt;
      for (let i = 0; i < this.count; i++) this.pulse[i].age += dt;
    }
    if (this.held) return;
    if (this.travel || this.velocity) {
      this.travel += dt * (this.velocity - gravity * dt * 0.5);
      this.velocity -= gravity * dt;
      if (this.travel <= 0) {
        // Evaluate speed at the seat, independent of the frame's overshoot.
        const speed = Math.sqrt(Math.max(0, this.velocity ** 2 + 2 * gravity * this.travel));
        this.travel = this.velocity = 0;
        if (!entering) {
          if (this.tapPower) sound?.('settle', palette[this.slot], 0.54 * this.tapPower, this.pan);
          else {
            const force = Math.min(1, 0.28 + speed * 0.052);
            sound?.('impact', palette[this.slot], force, this.pan);
            if (!reduced) for (let n = 1; n < this.count; n++)
              this.pluck(this.count - 1 - n, force * 0.83 ** n, (n - 1) * 0.016);
          }
        }
      }
    }
    if (this.speed) {
      // Brake before the earliest flight so no wrapped angle crosses a blend.
      const drag = entering ? 150 : friction;
      const stop = Math.abs(this.speed) / drag;
      const t = Math.min(dt, stop);
      const next = t === stop ? 0 : this.speed - Math.sign(this.speed) * drag * t;
      const angle = (next + this.speed) * 0.5 * t;
      this.turn(angle);
      this.speed = next;
      this.teeth += Math.abs(angle);
      if (!entering && this.teeth >= 0.48) {
        this.teeth %= 0.48;
        sound?.('whirr', palette[this.slot], 0.1 + Math.abs(next) * 0.019, this.pan);
      }
    }
  }

  // An impulse lifts the actual rigid rim, then seats it once. The axis of
  // the disc never tilts into the neighbouring coin, even on a reversal.
  pose(index: number, p: Point3) {
    let twist = 0;
    if (index === this.count - 1) {
      this.slide(p);
      twist = this.spin - this.travel * this.side / radius;
    }
    if (this.ringing > 0) {
      const hit = this.pulse[index];
      const u = hit.age / pulseTime;
      if (u > 0 && u < 1) {
        const impulse = hit.force * 4 * u * (1 - u);
        const lift = Math.abs(impulse) * 0.13;
        p.x += impulse * 0.012;
        p.y += ct * lift;
        p.z += st * lift;
        twist += impulse * 0.22;
      }
    }
    return twist;
  }

  glint(index: number) {
    const age = Math.min(index === this.count - 1 ? this.age : 1, this.ringing > 0 ? this.pulse[index].age : 1);
    return age > 0 && age < 0.145 ? 0.71 * age / 0.145 : 0;
  }
}
