import { describe, it, expect } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { BoosterType } from '../src/core/types';
import { Grip } from '../src/present/grip';
import { layoutFor, project, unproject } from '../src/present/enamel/layout';

const layout = layoutFor(390, 844, { left: 0, top: 64, right: 0, bottom: 26 });

function swipe(fps: number, eventsPerFrame: number) {
  const g = new Grip(78, 420, BoosterType.None, 0);
  g.uids.push(1, 2, 3, 4, 5, 6);
  for (let frame = 0; frame < fps / 5; frame++) {
    for (let i = 1; i <= eventsPerFrame; i++) {
      g.move(78 + (720 * (frame + i / eventsPerFrame)) / fps, 420, 2, 6);
    }
    g.update(1 / fps);
  }
  return g;
}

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
    group.update(1 / 60);
    expect(group.bank).toBeGreaterThan(0);
    expect(group.move(126, 460, 1, 0)).toBe(true);
    group.update(0.75);
    expect(group.bank).toBe(0);
  });
  it('keeps the same swing across frame rates and coalesced touch events', () => {
    const expected = swipe(60, 1);
    for (const fps of [30, 60, 120]) {
      const g = swipe(fps, 4);
      expect(g.bank).toBeCloseTo(expected.bank, 6);
      expect(g.pose(layout, 0).x).toBeCloseTo(expected.pose(layout, 0).x, 6);
      expect(g.pose(layout, 5).x).toBe(g.x);
    }
  });
  it('trails behind a fast swipe, rebounds once and settles without idle frames', () => {
    const g = swipe(60, 1);
    const rest = new Grip(g.x, g.y, BoosterType.None, 0);
    rest.uids.push(...g.uids);
    const rear = g.pose(layout, 0);
    expect(rear.x).toBeLessThan(rest.pose(layout, 0).x - 8);
    // A matching release before the next draw consumes the same pose.
    g.move(g.x, g.y, 2, 6);
    expect(g.pose(layout, 0)).toEqual(rear);
    for (let i = 0; i < 6; i++) g.update(1 / 60);
    expect(g.bank).toBeLessThan(0);
    expect(g.bank).toBeGreaterThan(-0.25);
    for (let i = 0; i < 21; i++) g.update(1 / 60);
    expect(g.moving).toBe(false);
    expect(g.pose(layout, 0)).toEqual(rest.pose(layout, 0));
  });
  it('opens the fan on a downward swipe and contracts it when reversing vertically', () => {
    const g = new Grip(195, 400, BoosterType.None, 0);
    g.uids.push(1, 2, 3, 4);
    const span = () => g.pose(layout, 3).y - g.pose(layout, 0).y;
    const resting = span();
    for (let i = 0; i < 6; i++) {
      g.move(g.x, g.y + 14, 2, 4);
      g.update(1 / 60);
    }
    expect(g.bank).toBe(0);
    expect(g.moving).toBe(true);
    expect(span()).toBeGreaterThan(resting);
    for (let i = 0; i < 6; i++) {
      g.move(g.x, g.y - 14, 2, 4);
      g.update(1 / 60);
    }
    expect(span()).toBeLessThan(resting);
    g.update(0.75);
    expect(g.moving).toBe(false);
    expect(span()).toBe(resting);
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
      group.update(1 / 30);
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
