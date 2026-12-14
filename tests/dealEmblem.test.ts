import { Color, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DealEmblem, emblemAwake } from '../src/present/enamel/dealEmblem';

describe('Deal key', () => {
  it('changes only the rear enamel on mixed deals and hides both coins for other labels', () => {
    const e = new DealEmblem();
    const color = (i: number) => {
      const c = new Color();
      e.mesh.getColorAt(i, c);
      return c;
    };
    e.update(true, false, 0, 0, 0, false);
    const gold = color(1);
    expect(color(0)).toEqual(gold);
    e.update(true, true, 0, 0, 0, false);
    expect(color(0).b).toBeGreaterThan(color(0).r);
    expect(color(1)).toEqual(gold);
    e.update(false, false, 0, 0, 0, false);
    expect(e.mesh.visible).toBe(false);
    e.update(true, false, 0, 0, 0, false);
    expect(color(0)).toEqual(gold);
  });

  it('rocks briefly, kicks on release, and respects reduced motion without stretching either coin', () => {
    const e = new DealEmblem();
    const pose = (clock: number, recoil = 0, reduced = false) => {
      e.update(true, false, clock, 0, recoil, reduced);
      return Array.from(e.mesh.instanceMatrix.array);
    };
    const rest = pose(3);
    expect(emblemAwake(3)).toBe(false);
    expect(pose(4)).toEqual(rest);
    expect(pose(0.68)).not.toEqual(rest);
    expect(pose(3, 0.5)).not.toEqual(rest);
    expect(pose(0.68, 0.5, true)).toEqual(rest);
    const rear = new Matrix4(), front = new Matrix4(), v = new Vector3();
    const p = e.mesh.geometry.getAttribute('position');
    let lowest = Infinity, overlap = -Infinity;
    for (let t = 0; t <= 1.7; t += 0.08) for (let j = 0; j <= 12; j++) {
      const recoil = j / 12;
      e.update(true, false, t, Math.max(0, (recoil - 0.5) * 1.6), recoil, false);
      e.mesh.getMatrixAt(0, rear);
      e.mesh.getMatrixAt(1, front);
      expect(rear.determinant()).toBeCloseTo(0.67 ** 3);
      expect(front.determinant()).toBeCloseTo(0.715 ** 3);
      front.invert();
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k).applyMatrix4(rear);
        lowest = Math.min(lowest, v.z);
        v.applyMatrix4(front);
        if (Math.hypot(v.x, v.y) <= 0.283) overlap = Math.max(overlap, v.z);
      }
    }
    expect(lowest).toBeGreaterThan(0.318); // Crown of the red plunger
    expect(overlap).toBeLessThan(0); // Back plane of the front coin
  });
});
