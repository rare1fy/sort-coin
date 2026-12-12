import { describe, it, expect } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { BoosterType } from '../src/core/types';
import { Grip } from '../src/present/grip';
import { layoutFor, project, unproject } from '../src/present/enamel/layout';

describe('Lifted coin fan', () => {
  it('holds the original UIDs through an immediate ten-coin merge', () => {
    const engine = new PocketSortEngine();
    engine.tapSlot(0);
    const snap = engine.getSnapshot();
    const group = Grip.pick(snap, 60, 480)!;
    const before = snap.slots[0].coins.map((c) => c.uid);
    expect(group.uids).toEqual(before);
    group.move(126, 473, 1, 4);
    engine.tapSlot(1);
    expect(engine.mergesTotal).toBe(1);
    expect(group.uids).toEqual(before);
    expect(Grip.pick(engine.getSnapshot(), 0, 0)).toBeUndefined();
  });
  it('invalidates the target only when the highlighted pocket or amount changes', () => {
    const group = new Grip(55, 420, BoosterType.None, 0);
    expect(group.move(120, 460, 1, 2)).toBe(true);
    expect(group.move(126, 460, 1, 2)).toBe(false);
    expect(group.bank).toBeGreaterThan(0);
    expect(group.move(126, 460, 1, 0)).toBe(true);
    group.update(0.75);
    expect(group.bank).toBe(0);
  });
  it.each([
    [320, 568],
    [390, 844],
    [430, 932],
  ])('projects each return from the release pose on %i x %i', (width, height) => {
    const l = layoutFor(width, height, { left: 0, top: 64, right: 0, bottom: 26 });
    const group = new Grip(width / 2, 500, BoosterType.None, 0);
    for (let i = 0; i < 10; i++) group.uids.push(i);
    for (const x of [-200, width / 2, width + 200]) {
      group.move(x, height * 0.67, 2, 4);
      for (let i = 0; i < 10; i++) {
        const a = group.pose(l, i);
        const pt = project(l, unproject(l, a.x, a.y, a.z));
        expect(pt.x).toBeCloseTo(a.x, 5);
        expect(pt.y).toBeCloseTo(a.y, 5);
        expect(pt.y).toBeLessThan(group.y - 30);
        expect(pt.x - pt.size * 0.5).toBeGreaterThan(0);
        expect(pt.x + pt.size * 0.5).toBeLessThan(width);
      }
    }
  });
});
