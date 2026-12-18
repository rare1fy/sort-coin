import { describe, expect, it, vi } from 'vitest';
import { EnamelTable } from '../src/present/enamel/scene';
import {
  BARREL_HALF_DEPTH,
  COIN_TILT,
  COIN_PROFILE,
  DEPTH,
  DIAMETER,
  LENGTH,
  WELL,
  layoutFor,
  project,
  unproject,
  renderScale,
  MiniResolution,
  seatPoint,
  seat,
  slotAt,
  hitsCoin,
  slotY,
  frontContact,
  grooveStep,
  liningLength,
  liningZ,
} from '../src/present/enamel/layout';
import { COINS_PER_SLOT_CAPACITY } from '../src/core/types';

describe('Enamel table projection', () => {
  it('keeps the display available for 2D if a WebGL probe is blocked or lacks instancing', () => {
    const canvas = { getContext: vi.fn() } as unknown as HTMLCanvasElement;
    const loseContext = vi.fn();
    const probe = vi.fn()
      .mockImplementationOnce(() => { throw new Error('WebGL unavailable'); })
      .mockReturnValueOnce({ getExtension: (name: string) => name === 'WEBGL_lose_context' ? { loseContext } : null });
    vi.stubGlobal('OffscreenCanvas', class { getContext = probe; });
    try {
      expect(EnamelTable.create(canvas, 'sans-serif')).toBeNull();
      expect(EnamelTable.create(canvas, 'sans-serif')).toBeNull();
      expect(loseContext).toHaveBeenCalledTimes(1);
      expect(canvas.getContext).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('supersamples desktop and uses the phone density within the pixel budget', () => {
    expect(renderScale(427, 880, 1, true)).toBe(2);
    expect(renderScale(375, 667, 3)).toBe(2);
    expect(renderScale(390, 844, 3)).toBe(2);
    expect(renderScale(412, 915, 3) ** 2 * 412 * 915).toBeCloseTo(1_400_000);
    expect(renderScale(768, 1366, 3) ** 2 * 768 * 1366).toBeCloseTo(1_400_000);
  });

  it('retains high resolution in a zoomed browser without raising the mini-game budget', () => {
    expect(renderScale(412, 740, 4, true)).toBe(4);
    expect(renderScale(412, 740, 4)).toBe(2);
  });

  it('caps the in-app browser even on a 3x or zoomed touch screen', () => {
    for (const [w, h] of [[320, 568], [390, 844], [412, 915], [768, 1024]]) {
      const scale = renderScale(w, h, 3, true, true);
      expect(scale).toBeLessThanOrEqual(2);
      expect(w * h * scale ** 2).toBeLessThanOrEqual(1_400_001);
    }
    expect(renderScale(390, 844, 3, true, false)).toBe(3);
  });

  it('only downsizes after sustained slow motion, on a settled frame', () => {
    const budget = new MiniResolution();
    for (let i = 0; i < 100; i++) expect(budget.observe(false, 0.05)).toBe(false);
    for (let i = 0; i < 80; i++) expect(budget.observe(true, 1 / 60)).toBe(false);
    expect(budget.observe(false, 0.05)).toBe(false);
    for (let i = 0; i < 72; i++) expect(budget.observe(true, 1 / 30)).toBe(false);
    expect(budget.limit(2, 390, 844)).toBe(2);
    expect(budget.observe(false, 1 / 60)).toBe(true);
    expect(budget.limit(2, 390, 844)).toBe(1.5);
    expect(budget.limit(1.25, 768, 1366) ** 2 * 768 * 1366).toBeCloseTo(850000);
    expect(budget.observe(false, 0.05)).toBe(false);
  });

  it('rests on the suede without overlapping neighbouring coins or cutting through the rim', () => {
    const c = Math.cos(COIN_TILT),
      s = Math.sin(COIN_TILT),
      radius = DIAMETER / 2;
    const width = DIAMETER * Math.max(...COIN_PROFILE.map(([, rise]) => rise + BARREL_HALF_DEPTH));
    expect(DIAMETER).toBeLessThan(WELL);
    expect(liningZ(liningLength / 2)).toBeGreaterThan(-DEPTH);
    for (let j = 0; j < COINS_PER_SLOT_CAPACITY; j++) {
      const p = seatPoint(7, j),
        along = p.y - slotY(7);
      let gap = Infinity;
      for (const [r, h] of COIN_PROFILE) {
        const extentY = radius * (r * c + (BARREL_HALF_DEPTH + h) * s);
        expect(Math.abs(along) + extentY).toBeLessThan(LENGTH * 0.5);
        const z = p.z - radius * (r * s + (BARREL_HALF_DEPTH + h) * c);
        const y = along - radius * (r * c - (BARREL_HALF_DEPTH + h) * s);
        gap = Math.min(gap, z - liningZ(y));
      }
      expect(gap).toBeCloseTo(0, 6);
      const groove = frontContact + (COINS_PER_SLOT_CAPACITY - 1 - j) * grooveStep;
      expect(groove).toBeCloseTo(along - radius * (c - BARREL_HALF_DEPTH * s), 6);
      expect(liningZ(groove)).toBeCloseTo(p.z - radius * (s + BARREL_HALF_DEPTH * c), 6);
      if (j) {
        const prev = seatPoint(7, j - 1);
        expect((prev.y - p.y) * s + (p.z - prev.z) * c).toBeGreaterThan(width);
      }
    }
  });

  it.each([
    [320, 568, 0, 0],
    [412, 740, 0, 0],
    [412, 915, 0, 0],
    [390, 844, 48, 34],
    [448, 920, 0, 0],
  ])('fits all 15 pockets at %d × %d', (width, height, top, bottom) => {
    const L = layoutFor(width, height, { top, bottom, left: 0, right: 0 });
    expect(L.trayY).toBeGreaterThan(top);
    expect(L.trayY + L.trayH).toBeLessThan(L.dealCy - L.dealH / 2);
    expect(L.dealCy + L.dealH / 2).toBeLessThan(L.dockY);
    expect(L.dockY + L.dockCardSize).toBeLessThan(height - bottom);
    expect(L.slotRects).toHaveLength(15);
    for (const [slot, r] of L.slotRects.entries()) {
      if (slot >= 5) expect(r.y + r.h).toBeLessThan(L.slotRects[slot - 5].y);
      const first = seat(L, slot, 0),
        last = seat(L, slot, COINS_PER_SLOT_CAPACITY - 1);
      expect(first.y).toBeLessThan(r.y + r.h * 0.33);
      expect(last.y).toBeGreaterThan(r.y + r.h * 0.65);
      expect(last.size).toBeGreaterThan(first.size);
      if (slot < 5) expect(first.size).toBeGreaterThan(seat(L, slot + 10, 0).size * 1.1);
      let lastY = r.y;
      for (let j = 0; j < COINS_PER_SLOT_CAPACITY; j++) {
        const world = seatPoint(slot, j);
        const p = seat(L, slot, j);
        expect(p.y).toBeGreaterThan(lastY);
        expect(slotAt(L, p.x, p.y)).toBe(slot);
        expect(hitsCoin(L, p.x, p.y, slot, j)).toBe(true);
        expect(hitsCoin(L, p.x + p.size, p.y, slot, j)).toBe(false);
        const back = unproject(L, p.x, p.y, world.z);
        expect(back.x).toBeCloseTo(world.x, 6);
        expect(back.y).toBeCloseTo(world.y, 6);
        const edge = (sign: number) =>
          project(L, {
            x: world.x,
            y: world.y + sign * DIAMETER * 0.5 * (Math.cos(COIN_TILT) + BARREL_HALF_DEPTH * Math.sin(COIN_TILT)),
            z: world.z + sign * DIAMETER * 0.5 * (Math.sin(COIN_TILT) - BARREL_HALF_DEPTH * Math.cos(COIN_TILT)),
          });
        expect(edge(1).y).toBeGreaterThan(r.y);
        expect(edge(-1).y).toBeLessThan(r.y + r.h);
        expect(p.x - p.size * 0.5).toBeGreaterThan(0);
        expect(p.x + p.size * 0.5).toBeLessThan(width);
        lastY = p.y;
      }
    }
  });
});
