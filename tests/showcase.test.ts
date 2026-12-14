import { describe, expect, it } from 'vitest';
import { Euler, Vector3 } from 'three';
import { Showcase, flight, origins } from '../src/present/enamel/showcase';
import { BARREL_HALF_DEPTH, COIN_TILT, DIAMETER, FOOT, HEIGHT, LENGTH, WELL, WIDTH,
  layoutFor, project, seatPoint, seatZ, slotX, slotY } from '../src/present/enamel/layout';
import { PocketSortEngine } from '../src/core/engine';
import type { CoinBatch } from '../src/present/enamel/coins';
import type { Sparks } from '../src/present/enamel/sparks';

const layout = layoutFor(390, 844, { top: 0, bottom: 0, left: 0, right: 0 });

function lobby() {
  const snap = new PocketSortEngine().getSnapshot();
  const d = new Showcase();
  d.home();
  d.frame(layout);
  const draw = () => {
    const coins: Parameters<CoinBatch['put']>[] = [];
    d.draw(layout, snap, {
      put(...args: Parameters<CoinBatch['put']>) { coins.push(args); },
    } as unknown as CoinBatch, { glow() {}, put() {} } as unknown as Sparks,
    () => {}, () => null, () => {});
    return coins;
  };
  draw();
  return { d, snap, draw };
}

function pose(coin: Parameters<CoinBatch['put']>) {
  const rotation = new Euler(coin[8], coin[7], coin[9], 'ZXY');
  return {
    axis: new Vector3(0, 0, 1).applyEuler(rotation),
    spin: Math.atan2(new Vector3(0, 1, 0).applyEuler(rotation).x * -1,
      new Vector3(1, 0, 0).applyEuler(rotation).x),
  };
}

describe('Showcase to table', () => {
  it('uses only two painted HUD poses while the lens, title and tool rack move continuously', () => {
    for (const dt of [1 / 120, 1 / 60, 1 / 30]) {
      const d = new Showcase();
      d.home();
      d.start();
      const stamps = new Set<string>();
      let dim = 0, hidden = 0, slide = 0;
      while (d.moving) {
        stamps.add(d.layerKey);
        if (d.titleAlpha > 0 && d.titleAlpha < 1) dim++;
        if (d.titleAlpha === 0 && d.gameAlpha === 0) hidden++;
        if (d.gameAlpha > 0 && d.gameAlpha < 1) slide++;
        d.advance(dt);
      }
      expect(stamps.size).toBe(2);
      expect(Math.min(dim, hidden, slide)).toBeGreaterThan(7);
    }
  });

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

  it('turns only the leading coin about its own face, then coasts to a friction stop', () => {
    const { d, draw } = lobby();
    const face = d.screen(layout, seatPoint(origins[0], 3));
    const rest = draw();
    const normal = pose(rest[3]).axis;
    d.pointer(layout, 'down', 1, face.x + face.size * 0.34, face.y);
    d.pointer(layout, 'move', 1, face.x, face.y - face.size * 0.34);
    let spin = pose(draw()[3]).spin;
    expect(spin).toBeGreaterThan(0.5);
    d.pointer(layout, 'up', 1, face.x, face.y);
    for (let i = 0; i < 25; i++) {
      d.advance(1 / 60);
      const coins = draw();
      const current = pose(coins[3]);
      expect(current.axis.distanceTo(normal)).toBeLessThan(1e-6);
      expect(current.spin).toBeGreaterThanOrEqual(spin - 1e-12);
      expect(coins.slice(0, 3)).toEqual(rest.slice(0, 3));
      spin = current.spin;
    }
    expect(spin).toBeGreaterThan(1);
    d.advance(1);
    expect(pose(draw()[3]).spin).toBe(spin);
    expect(d.awake).toBeFalsy();
  });

  it('keeps the lens locked and a full roll clear of both rails until one hard contact', () => {
    const { d, snap, draw } = lobby();
    const stack = snap.slots[0].coins;
    while (stack.length < 10) stack.push({ ...stack[0], uid: 1000 + stack.length });
    const rest = draw();
    const camera = d.camera.matrixWorld.clone();
    const slot = origins[0], initial = seatPoint(slot, 9);
    const face = d.screen(layout, initial);
    const cues: string[] = [];
    d.sound = kind => cues.push(kind);
    d.pointer(layout, 'down', 1, face.x, face.y);
    d.pointer(layout, 'up', 1, face.x, face.y);
    let max = 0;
    for (let i = 0; i < 32; i++) {
      d.advance(1 / 120);
      d.frame(layout);
      const coins = draw();
      const p = coins[9][3];
      const y = p.y - slotY(slot);
      expect(coins.slice(0, 9)).toEqual(rest.slice(0, 9));
      expect(d.camera.matrixWorld.equals(camera)).toBe(true);
      expect(p.z).toBeCloseTo(seatZ(y), 9);
      expect(coins[9].slice(4, 6)).toEqual([DIAMETER, DIAMETER]);
      expect(Math.abs(p.x - slotX(slot)) + DIAMETER / 2).toBeLessThan(WELL / 2);
      const rim = DIAMETER / 2 * (Math.cos(COIN_TILT) + Math.sin(COIN_TILT) * (BARREL_HALF_DEPTH + 0.02));
      expect(Math.abs(y) + rim).toBeLessThan(LENGTH / 2);
      expect(p.y).toBeLessThanOrEqual(initial.y);
      if (cues.includes('settle')) expect(p).toEqual(initial);
      max = Math.max(max, initial.y - p.y);
    }
    expect(max).toBeGreaterThan(0.09);
    expect(cues).toEqual(['coin', 'settle']);
    expect(d.awake).toBe(false);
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
    expect(notes[0]).toBe('coin5');
    expect(notes).toContain('rim4');
    expect(d.interacting).toBe(false);
    for (let i = 0; i < 120; i++) d.advance(1 / 60);
    expect(d.awake).toBeFalsy();
    expect(engine.exportProgress()).toEqual(saved);
  });

  it('finds every intermediate rim in one coalesced swipe, with positional audio', () => {
    const { d } = lobby();
    const a = d.screen(layout, seatPoint(0, 3));
    const b = d.screen(layout, seatPoint(4, 6));
    const sounds: number[] = [];
    d.sound = (kind, _, force, pan) => {
      if (kind === 'coin' || kind === 'rim') sounds.push(pan!);
      expect(force).toBeGreaterThan(0);
    };
    d.pointer(layout, 'down', 1, a.x, a.y);
    d.pointer(layout, 'move', 1, b.x, b.y);
    expect(sounds).toHaveLength(5);
    expect(sounds[0]).toBeLessThan(-0.4);
    expect(sounds[4]).toBeGreaterThan(0.35);
    expect(sounds).toEqual([...sounds].sort((a, b) => a - b));
  });

  it('sounds each launch and landing once even when a frame is repainted', () => {
    const { d, snap, draw } = lobby();
    const cues: string[] = [];
    d.sound = (kind, _, force, pan) => {
      cues.push(kind);
      expect(Math.abs(pan!)).toBeLessThanOrEqual(1);
      expect(force).toBeGreaterThan(0);
      expect(force).toBeLessThanOrEqual(1);
    };
    d.start();
    for (let i = 0; i < 180; i++) {
      d.advance(1 / 120);
      draw();
      const n = cues.length;
      draw();
      expect(cues.length).toBe(n);
    }
    const count = (kind: string) => cues.filter(x => x === kind).length;
    expect(count('rub')).toBe(8);
    expect(count('rim')).toBe(snap.slots.filter(s => s.coins.length > 0).length);
    expect(count('coin')).toBe(snap.slots.reduce((total, s) => total + s.coins.length, 0));
    const n = cues.length;
    d.home();
    draw();
    expect(cues.length).toBe(n);
  });
});
