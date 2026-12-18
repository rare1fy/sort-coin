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

  it('orbits only during quiet time and freezes the exact rendered pose under a finger', () => {
    const { d, draw } = lobby();
    const original = d.camera.matrixWorld.clone();
    const ticks = new Set<number>();
    const notes: string[] = [];
    d.sound = kind => notes.push(kind);
    for (let i = 0; i < 300; i++) {
      d.advance(1 / 60);
      d.frame(layout);
      if (i >= 240) ticks.add(d.idleTick);
    }
    expect(ticks.size).toBeGreaterThanOrEqual(30);
    expect(ticks.size).toBeLessThanOrEqual(31);
    const still = d.camera.matrixWorld.clone();
    const lens = d.camera.projectionMatrix.clone();
    expect(still.equals(original)).toBe(false);
    draw();
    expect(notes).toEqual([]);
    const a = d.screen(layout, seatPoint(origins[0], 3));
    d.pointer(layout, 'down', 2, a.x, a.y);
    expect(notes).toEqual(['coin']);
    for (let i = 0; i < 150; i++) {
      d.advance(1 / 60);
      d.frame(layout);
    }
    d.pointer(layout, 'up', 2, a.x, a.y);
    for (let i = 0; i < 48; i++) d.advance(1 / 60);
    d.frame(layout);
    expect(still.equals(d.camera.matrixWorld)).toBe(true);
    expect(lens.equals(d.camera.projectionMatrix)).toBe(true);
    for (let i = 0; i < 120; i++) d.advance(1 / 60, true);
    d.frame(layout);
    expect(still.equals(d.camera.matrixWorld)).toBe(true);
    for (let i = 0; i < 120; i++) d.advance(1 / 60);
    d.frame(layout);
    expect(still.equals(d.camera.matrixWorld)).toBe(false);
    const from = d.camera.matrixWorld.clone(), zoom = d.camera.projectionMatrix.clone();
    d.start();
    d.frame(layout);
    expect(from.equals(d.camera.matrixWorld)).toBe(true);
    expect(zoom.equals(d.camera.projectionMatrix)).toBe(true);
    for (let i = 0; i < 90; i++) d.advance(1 / 60);
    d.frame(layout);
    const point = seatPoint(3, 6);
    expect(d.screen(layout, point).x).toBeCloseTo(project(layout, point).x, 7);
    expect(d.screen(layout, point).y).toBeCloseTo(project(layout, point).y, 7);
  });

  it('retains the entire case at both ends of the idle arc across aspect ratios', () => {
    for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [650, 370]]) {
      const l = layoutFor(width, height, { top: 0, bottom: 0, left: 0, right: 0 });
      const d = new Showcase();
      d.home();
      let margin = Infinity;
      for (let i = 0; i < 240; i++) {
        d.advance(0.25);
        d.frame(l);
        for (const x of [-WIDTH / 2, WIDTH / 2]) for (const y of [-HEIGHT / 2, HEIGHT / 2])
          for (const z of [-FOOT, 0]) {
            const p = d.screen(l, { x, y, z });
            margin = Math.min(margin, p.x, width - p.x, p.y - l.topY, l.dealCy - p.y);
          }
      }
      expect(margin).toBeGreaterThan(0);
    }
  });

  it('keeps the exposed coin edges inside the rounded well openings throughout the idle orbit', () => {
    const { d } = lobby();
    const rim: Vector3[] = [];
    const axis = new Vector3(1, 0, 0);
    for (const side of [-1, 1]) for (let i = 0; i < 64; i++) {
      const angle = i * Math.PI / 32;
      rim.push(new Vector3(Math.cos(angle), Math.sin(angle), side * BARREL_HALF_DEPTH)
        .multiplyScalar(DIAMETER / 2).applyAxisAngle(axis, COIN_TILT));
    }
    let clearance = Infinity;
    for (let frame = 0; frame < 60; frame++) {
      d.frame(layout);
      const eye = d.camera.position;
      // Intersect the ray through each visible edge with the maple surface.
      // Testing the disc in tray space alone misses parallax across the rails.
      for (const slot of [0, 4, 10, 14]) for (const j of [0, 9]) {
        const p = seatPoint(slot, j);
        for (const edge of rim) {
          const z = p.z + edge.z;
          if (z <= 0) continue;
          const t = eye.z / (eye.z - z);
          const x = Math.abs(eye.x + (p.x + edge.x - eye.x) * t - slotX(slot));
          const y = Math.abs(eye.y + (p.y + edge.y - eye.y) * t - slotY(slot));
          const r = 0.215;
          const outside = Math.hypot(Math.max(0, x - WELL / 2 + r), Math.max(0, y - LENGTH / 2 + r));
          clearance = Math.min(clearance, r - outside);
        }
      }
      d.advance(1);
    }
    expect(clearance).toBeGreaterThan(0.005);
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

  it('traces all the teeth on a single fast stroke, in reverse too, without stretching the discs', () => {
    const { d, draw } = lobby();
    const rest = draw();
    const a = d.screen(layout, seatPoint(origins[0], 3));
    const b = d.screen(layout, seatPoint(origins[0], -1));
    const hits: number[] = [];
    d.sound = (kind, tone) => { if (kind === 'tooth') hits.push(tone); };
    d.pointer(layout, 'down', 1, a.x, a.y);
    d.pointer(layout, 'move', 1, b.x, b.y);
    expect(hits).toEqual([5, 5, 3]);
    d.advance(0.016);
    const first = draw();
    expect(first[2][3].z).toBeGreaterThan(rest[2][3].z);
    expect(first[0][3]).toEqual(rest[0][3]);
    d.advance(0.052);
    const all = draw();
    for (let i = 0; i < 3; i++) {
      expect(all[i][3].z).toBeGreaterThan(rest[i][3].z);
      expect(all[i].slice(4, 6)).toEqual([DIAMETER, DIAMETER]);
      expect(pose(all[i]).axis.distanceTo(pose(rest[i]).axis)).toBeLessThan(1e-6);
    }
    d.pointer(layout, 'move', 1, a.x, a.y);
    d.pointer(layout, 'up', 1, a.x, a.y);
    expect(hits).toEqual([5, 5, 3, 5, 5, 5]);
    d.advance(0.3);
    expect(draw()).toEqual(rest);
    expect(d.awake).toBe(false);
  });

  it('lets a quick circular flick coast for one to two turns and stop under a finger', () => {
    const { d, draw } = lobby();
    const a = d.screen(layout, seatPoint(origins[0], 3));
    const finger = (type: string, angle: number, ms: number) => d.pointer(layout, type, 1,
      a.x + a.size * 0.37 * Math.cos(angle), a.y - a.size * 0.37 * Math.sin(angle), ms);
    const grains: number[] = [];
    d.sound = (kind, _, power) => { if (kind === 'whirr') grains.push(power); };
    const flick = (start: number, sign: number, pause = 0) => {
      finger('down', 0, start);
      for (let i = 1; i <= 9; i++) finger('move', i * 0.45 * sign, start + i * 16);
      finger('up', 9 * 0.45 * sign, start + 144 + pause);
    };
    const advance = (frames: number) => {
      let last = pose(draw()[3]).spin, total = 0;
      for (let i = 0; i < frames; i++) {
        d.advance(1 / 60);
        const next = pose(draw()[3]).spin;
        total += Math.atan2(Math.sin(next - last), Math.cos(next - last));
        last = next;
      }
      return total;
    };
    flick(0, 1);
    const angle = advance(84);
    expect(angle).toBeGreaterThan(Math.PI * 2);
    expect(angle).toBeLessThan(Math.PI * 4.5);
    expect(grains.length).toBeGreaterThan(10);
    expect(grains[grains.length - 1]).toBeLessThan(grains[0]);
    expect(d.awake).toBe(false);
    flick(1700, -1);
    expect(advance(9)).toBeLessThan(-1);
    finger('down', 0, 2100);
    expect(advance(18)).toBeCloseTo(0, 9);
    finger('up', 0, 2400);
    expect(advance(20)).toBeCloseTo(0, 9);
    flick(2800, 1, 160);
    expect(advance(20)).toBeCloseTo(0, 9);
  });

  it('carries the rim speed when a flick exits the disc before lift-off', () => {
    const { d, draw } = lobby();
    const a = d.screen(layout, seatPoint(origins[0], 3));
    const events: string[] = [];
    d.sound = kind => events.push(kind);
    d.pointer(layout, 'down', 1, a.x + 0.39 * a.size, a.y, 0);
    d.pointer(layout, 'move', 1, a.x + 0.35 * a.size, a.y - 0.3 * a.size, 18);
    d.pointer(layout, 'move', 1, a.x + 0.24 * a.size, a.y - 0.82 * a.size, 32);
    d.pointer(layout, 'up', 1, a.x + 0.24 * a.size, a.y - 0.82 * a.size, 44);
    const angle = pose(draw()[3]).spin;
    for (let i = 0; i < 9; i++) d.advance(1 / 60);
    expect(pose(draw()[3]).spin).toBeGreaterThan(angle + 0.5);
    expect(events).toContain('whirr');
  });

  it('holds a pulled head at the lip and transfers one impact back through the stack', () => {
    const { d, draw } = lobby();
    const rest = draw();
    const a = d.screen(layout, seatPoint(origins[0], 3));
    const b = d.screen(layout, seatPoint(origins[0], 14));
    const hits: string[] = [];
    d.sound = kind => hits.push(kind);
    d.pointer(layout, 'down', 4, a.x, a.y);
    d.pointer(layout, 'move', 4, b.x, b.y);
    d.advance(0.3);
    const extended = draw();
    const p = extended[3][3];
    expect(rest[3][3].y - p.y).toBeGreaterThan(0.9);
    expect(p.y - slotY(origins[0]) - DIAMETER * 0.34).toBeGreaterThan(-LENGTH / 2);
    expect(p.z).toBeCloseTo(seatZ(p.y - slotY(origins[0])), 8);
    expect(extended[2][6]).toBe(true);
    expect(hits.filter(k => k === 'groove').length).toBeGreaterThanOrEqual(6);
    d.pointer(layout, 'cancel', 9, 0, 0);
    d.advance(1);
    expect(draw()).toEqual(extended);
    expect(d.interacting).toBe(true);
    expect(d.awake).toBe(false);
    d.pointer(layout, 'up', 4, b.x, b.y);
    for (let i = 0; i < 60 && !hits.includes('impact'); i++) d.advance(1 / 120);
    d.advance(0.013);
    const after = draw();
    expect(after[3][3]).toEqual(rest[3][3]);
    expect(after[2][3].z).toBeGreaterThan(rest[2][3].z);
    expect(after[1][3]).toEqual(rest[1][3]);
    d.advance(0.04);
    expect(draw()[0][3].z).toBeGreaterThan(rest[0][3].z);
    d.advance(0.3);
    expect(hits.filter(k => k === 'impact')).toHaveLength(1);
    expect(draw()).toEqual(rest);
    expect(d.awake).toBe(false);
  });

  it('cancels a grab silently and hands a returning coin to the camera without a second impact', () => {
    const { d, draw } = lobby();
    const rest = draw();
    const a = d.screen(layout, seatPoint(origins[0], 3));
    const b = d.screen(layout, seatPoint(origins[0], 9));
    const hits: string[] = [];
    d.sound = kind => hits.push(kind);
    for (const type of ['cancel', 'up']) {
      d.pointer(layout, 'down', 1, a.x, a.y);
      d.pointer(layout, 'move', 1, b.x, b.y);
      d.pointer(layout, type, 1, b.x, b.y);
      expect(d.interacting).toBe(false);
      if (type === 'cancel') {
        d.advance(0.3);
        expect(draw()).toEqual(rest);
      }
    }
    const released = draw();
    d.start();
    expect(draw()).toEqual(released);
    for (let i = 0; i < 96; i++) { d.advance(1 / 60); if (d.shown) draw(); }
    expect(d.shown).toBe(false);
    expect(hits).not.toContain('impact');
    expect(hits).not.toContain('settle');
  });

  it('presses the case latch, holds it at the stop, and lets it return on release', () => {
    const { d } = lobby();
    const p = d.screen(layout, { x: 0, y: -HEIGHT / 2 - 0.137, z: -0.31 });
    const hits: string[] = [];
    d.sound = kind => hits.push(kind);
    d.pointer(layout, 'down', 1, p.x, p.y);
    d.advance(0.02);
    expect(d.latchPress).toBeGreaterThan(0);
    expect(d.latchPress).toBeLessThan(1);
    d.advance(0.3);
    expect(d.latchPress).toBe(1);
    expect(d.awake).toBe(false);
    d.pointer(layout, 'up', 1, p.x, p.y);
    d.advance(0.03);
    expect(d.latchPress).toBeLessThan(1);
    expect(d.latchPress).toBeGreaterThan(0);
    d.advance(0.1);
    expect(d.latchPress).toBe(0);
    expect(d.awake).toBe(false);
    expect(hits).toEqual(['latch']);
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
