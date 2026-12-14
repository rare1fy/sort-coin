import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { badge, lid, Finish } from '../src/present/enamel/model';
import { glassShell, timerInsert, Lid, badgeMotion } from '../src/present/enamel/ornaments';
import { lidPose, PANEL_DEPTH, PANEL_END, PIN_Z } from '../src/present/enamel/hinge';
import { LENGTH, WELL, liningZ } from '../src/present/enamel/layout';

describe('Pivoting wooden shutters', () => {
  it('retains a fixed spindle and dimensions through the turn, then lowers into the well', () => {
    for (const slot of [0, 2, 4]) {
      const pin = new T.Vector3(0, PANEL_END, PIN_Z);
      let sink = 0;
      for (let n = 0; n <= 100; n++) {
        const pose = lidPose(slot, n / 100);
        const m = new T.Matrix4().makeRotationY(pose.angle).setPosition(pose.x, 0, pose.z);
        expect(m.determinant()).toBeCloseTo(1, 10);
        expect(pose.sink).toBeGreaterThanOrEqual(sink);
        sink = pose.sink;
        const pos = pin.clone().applyMatrix4(m);
        expect(pos.x).toBeCloseTo(0, 10);
        if (n <= 64) expect(pos.distanceTo(pin)).toBeLessThan(1e-10);
        else expect(pos.z).toBeLessThan(PIN_Z);
      }
      expect(lidPose(slot, 0).angle).toBeCloseTo(0);
      expect(lidPose(slot, 0.64).cos).toBeLessThan(0);
    }
  });

  it('keeps all castings inside one well and fully below the lining at the end of travel', () => {
    const parts = [
      lid(Lid.Lock), lid(Lid.Crown), badge(Lid.Crown), badge(Lid.Hourglass), badge(Lid.Star),
      timerInsert(glassShell()),
    ];
    for (const geo of parts) {
      const p = geo.getAttribute('position');
      let radius = 0, length = 0, depth = -Infinity;
      const a = lidPose(2, 1);
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i), p.getZ(i) - PIN_Z);
        radius = Math.max(radius, r);
        length = Math.max(length, Math.abs(p.getY(i)));
        depth = Math.max(depth, a.z + PIN_Z * a.cos + r - liningZ(p.getY(i)));
      }
      expect(radius).toBeLessThan(WELL / 2);
      expect(length).toBeLessThan(LENGTH / 2);
      expect(depth).toBeLessThan(0);
      geo.dispose();
    }
  });

  it('has a solid reverse face and damps idle badge motion before the plate turns edge-on', () => {
    const geo = lid(Lid.Hourglass);
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal'), info = geo.getAttribute('info');
    let back = 0;
    for (let i = 0; i < p.count; i++) {
      if (info.getX(i) === Finish.Cover && n.getZ(i) < -0.99) {
        expect(p.getZ(i)).toBeCloseTo(PIN_Z - PANEL_DEPTH);
        expect(info.getY(i)).toBe(0);
        back++;
      }
    }
    expect(back).toBeGreaterThan(20);
    const emblem = new T.Group();
    badgeMotion(emblem, Lid.Hourglass, 0, 0);
    const early = emblem.position.clone();
    badgeMotion(emblem, Lid.Hourglass, 0.91, 0);
    expect(emblem.position.distanceTo(early)).toBeGreaterThan(0.001);
    badgeMotion(emblem, Lid.Hourglass, 0.91, 0.4);
    expect(emblem.position.length()).toBeCloseTo(0);
    expect(emblem.rotation.y).toBeCloseTo(0);
    geo.dispose();
  });
});
