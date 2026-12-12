import { describe, expect, it } from 'vitest';
import { goalSeat, toolSeat, toolsFor } from '../src/present/enamel/rack';
import { layoutFor } from '../src/present/enamel/layout';
import { BoosterType, GameMode, SingleLevelFailType } from '../src/core/types';

const campaign = { mode: GameMode.MainCampaign, calendarFailType: SingleLevelFailType.None, goals: [] };

describe('Physical controls and goals', () => {
  it('places five different tools in each mode', () => {
    const one = toolsFor(GameMode.MainCampaign),
      two = toolsFor(GameMode.CalendarSingle);
    expect(new Set(one).size).toBe(5);
    expect(new Set(two).size).toBe(5);
    expect(one).toContain(BoosterType.RentSlot);
    expect(two[0]).toBe(BoosterType.Undo);
    expect(new Set([...one, ...two]).size).toBe(6);
  });

  it.each([
    [320, 568, 20, 0],
    [375, 667, 58, 0],
    [390, 844, 90, 34],
    [412, 740, 0, 0],
    [428, 926, 98, 40],
    [768, 1024, 80, 20],
  ])('keeps key travel, safe areas and goals separate at %d × %d', (w, h, top, bottom) => {
    const L = layoutFor(w, h, { top, bottom, left: 0, right: 0 });
    let right = 0;
    for (let i = 0; i < 5; i++) {
      const { hit } = toolSeat(L, i, 0, 0);
      expect(hit.x).toBeGreaterThanOrEqual(right - 0.001);
      right = hit.x + hit.w;
      expect(right).toBeLessThanOrEqual(w);
      expect(hit.y).toBeGreaterThanOrEqual(L.dealCy + L.dealH * 0.5);
      expect(hit.y + hit.h).toBeLessThanOrEqual(h - bottom);
      for (const [lift, press] of [
        [1, 0],
        [0, 1],
        [0.5, 0.8],
      ]) {
        const seat = toolSeat(L, i, lift, press);
        expect(seat.hit).toEqual(hit);
        expect(seat.y).toBeGreaterThan(hit.y);
        expect(seat.y).toBeLessThan(hit.y + hit.h);
      }
    }
    for (const n of [0, 1, 2, 3, 4]) {
      const goals = Array.from({ length: n }, (_, i) => ({ coinTier: 999 - i, remaining: i * 50 }));
      const g = goalSeat(L, campaign, goals);
      expect(g.items).toHaveLength(n);
      expect(g.width * g.size * 1.05).toBeLessThan(w);
      expect(g.y + g.size * 0.55).toBeLessThan(L.trayY);
      expect(g.y - g.size * 0.55).toBeGreaterThan(top);
      for (const item of g.items) {
        expect(item.coinX - 0.42).toBeGreaterThan(-g.width / 2);
        expect(item.textX + 0.5).toBeLessThan(g.width / 2);
      }
    }
  });

  it('always shows a clock or move limit on a calendar board, even when campaign overrides were set', () => {
    const L = layoutFor(390, 844, { top: 44, bottom: 34, left: 0, right: 0 });
    for (const calendarFailType of [SingleLevelFailType.Time, SingleLevelFailType.Moves]) {
      const g = goalSeat(L, { mode: GameMode.CalendarSingle, calendarFailType, goals: [] }, [
        { coinTier: 999, remaining: 123 },
      ]);
      expect(g.dial).toBe(calendarFailType === SingleLevelFailType.Time ? 'time' : 'moves');
      expect(g.items).toHaveLength(0);
    }
  });
});
