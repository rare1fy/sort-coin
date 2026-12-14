import { describe, expect, it } from 'vitest';
import { Showcase, flight, origins } from '../src/present/enamel/showcase';
import { FOOT, HEIGHT, WIDTH, layoutFor, project, seatPoint } from '../src/present/enamel/layout';
import { PocketSortEngine } from '../src/core/engine';
import type { CoinBatch } from '../src/present/enamel/coins';
import type { Sparks } from '../src/present/enamel/sparks';

const layout = layoutFor(390, 844, { top: 0, bottom: 0, left: 0, right: 0 });

describe('Showcase to table', () => {
  it('assigns each well once and seats every coin before restoring controls', () => {
    expect(new Set(origins).size).toBe(15);
    for (let i = 0; i < 15; i++) for (let j = 0; j < 10; j++) {
      expect(flight(i, j, 10, 0).p).toEqual(seatPoint(origins[i], j));
      const end = flight(i, j, 10, 1.45);
      const target = seatPoint(i, j);
      expect(end.u).toBe(1);
      expect(end.p.x).toBeCloseTo(target.x, 7);
      expect(end.p.y).toBeCloseTo(target.y, 7);
      expect(end.p.z).toBeCloseTo(target.z, 7);
    }
  });

  it('frames the complete case and ends on the exact gameplay projection', () => {
    for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [650, 370]]) {
      const l = layoutFor(width, height, { top: 0, bottom: 0, left: 0, right: 0 });
      const d = new Showcase();
      d.home();
      d.start();
      for (let i = 0; i < 88; i++) {
        d.frame(l);
        for (const x of [-WIDTH / 2, WIDTH / 2]) for (const y of [-HEIGHT / 2, HEIGHT / 2])
          for (const z of [-FOOT, 0]) {
            const p = d.screen(l, { x, y, z });
            expect(p.x).toBeGreaterThan(0);
            expect(p.x).toBeLessThan(width);
            expect(p.y).toBeGreaterThan(l.topY);
            expect(p.y).toBeLessThan(l.dealCy);
          }
        d.advance(1 / 60);
      }
      expect(d.shown).toBe(false);
      const far = seatPoint(14, 4), play = project(l, far);
      const final = d.screen(l, far);
      expect(final.x).toBeCloseTo(play.x, 6);
      expect(final.y).toBeCloseTo(play.y, 6);
      expect(final.size).toBeCloseTo(play.size, 6);
    }
  });

  it('keeps the HUD off the moving perspective, then brings it in before unlocking input', () => {
    const display = new Showcase();
    display.home();
    display.start();
    for (let i = 0; i < 26; i++) display.advance(0.04);
    expect(display.gameAlpha).toBe(0);
    for (let i = 0; i < 5; i++) display.advance(0.04);
    expect(display.gameAlpha).toBeGreaterThan(0);
    expect(display.gameAlpha).toBeLessThan(1);
    expect(display.moving).toBe(true);
    for (let i = 0; i < 6; i++) display.advance(0.04);
    expect(display.gameAlpha).toBe(1);
    expect(display.moving).toBe(false);
  });

  it('winds the front coin in the direction of a rub and lets it settle upright', () => {
    const snap = new PocketSortEngine().getSnapshot();
    const d = new Showcase();
    d.home();
    d.frame(layout);
    const face = d.screen(layout, seatPoint(origins[0], 3));
    let spin = 0;
    const frame = () => {
      let j = 0;
      d.draw(layout, snap, {
        put(...args: Parameters<CoinBatch['put']>) { if (j++ === 3) spin = args[9] ?? 0; },
      } as unknown as CoinBatch, { ring() {}, glow() {}, put() {} } as unknown as Sparks,
      () => {}, () => null, () => {});
      return spin;
    };
    expect(frame()).toBe(0);
    d.pointer(layout, 'down', 1, face.x + face.size * 0.34, face.y);
    d.pointer(layout, 'move', 1, face.x, face.y - face.size * 0.34);
    expect(frame()).toBeGreaterThan(0.1);
    d.pointer(layout, 'up', 1, face.x, face.y);
    for (let i = 0; i < 120; i++) d.advance(1 / 60);
    expect(frame()).toBe(0);
    expect(d.awake).toBeFalsy();
  });

  it('plucks successive projected coins under a single pointer without changing the save', () => {
    const engine = new PocketSortEngine();
    const saved = engine.exportProgress();
    const d = new Showcase();
    const notes: string[] = [];
    d.sound = (kind, n) => notes.push(kind + n);
    d.home();
    d.frame(layout);
    d.draw(layout, engine.getSnapshot(), { put() {} } as unknown as CoinBatch, {} as Sparks,
      () => {}, () => null, () => {});
    const a = d.screen(layout, seatPoint(origins[0], 3));
    const b = d.screen(layout, seatPoint(origins[1], 5));
    d.pointer(layout, 'down', 6, a.x, a.y);
    d.pointer(layout, 'move', 7, b.x, b.y);
    expect(notes).toHaveLength(1);
    d.pointer(layout, 'move', 6, b.x, b.y);
    d.pointer(layout, 'up', 6, b.x, b.y);
    expect(notes).toHaveLength(2);
    expect(notes.every(n => n.startsWith('coin'))).toBe(true);
    expect(d.interacting).toBe(false);
    for (let i = 0; i < 120; i++) d.advance(1 / 60);
    expect(d.awake).toBeFalsy();
    expect(engine.exportProgress()).toEqual(saved);
  });
});
