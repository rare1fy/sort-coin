import { describe, expect, it } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { BoosterType as Tool, CoinType, SlotState } from '../src/core/types';
import { faceAnchor, guideCurve, openingLesson, stackLabel } from '../src/present/guide';
import { hitsCoin, layoutFor, slotAt } from '../src/present/enamel/layout';
import { quickRentIndex, rentLidIndex } from '../src/present/enamel/rack';

describe('Board hourglass', () => {
  it('keeps the lid in place while picking up coins and aiming other tools', () => {
    const engine = new PocketSortEngine();
    engine.boosterCounts[Tool.RentSlot] = 2;
    const indices = () => [rentLidIndex(engine.getSnapshot()), quickRentIndex(engine.getSnapshot())];
    expect(indices()).toEqual([6, 6]);
    engine.tapSlot(0);
    expect(indices()).toEqual([6, -1]);
    engine.tapSlot(0);
    expect(indices()).toEqual([6, 6]);
    for (const tool of [Tool.Hammer, Tool.FreeMove]) {
      expect(engine.activateBooster(tool)).toBe(true);
      expect(indices()).toEqual([6, -1]);
      engine.activateBooster(Tool.None);
    }
    engine.tapSlot(5);
    expect(engine.slots[6].state).toBe(SlotState.Purchaseable);
    expect(indices()).toEqual([7, 7]);
    engine.activateBooster(Tool.RentSlot);
    expect(indices()).toEqual([-1, -1]);
    engine.tick(61);
    expect(indices()).toEqual([7, 7]);
    engine.boosterCounts[Tool.RentSlot] = 0;
    expect(indices()).toEqual([-1, -1]);
    engine.startCalendarLevel(1);
    engine.boosterCounts[Tool.RentSlot] = 3;
    expect(indices()).toEqual([-1, -1]);
  });
});

describe('Enamel guide', () => {
  it('teaches merging, matching the next colour and dealing without assuming a drag direction', () => {
    const game = new PocketSortEngine();
    const lesson = () => openingLesson(game.getSnapshot());
    expect(lesson()?.join('')).toContain('10 枚');
    game.tapSlot(1);
    const selected = game.getSnapshot();
    expect(stackLabel(selected, game.slots[1], false)).toEqual({ text: '6 枚', source: true });
    expect(stackLabel(selected, game.slots[0], true)?.text).toBe('合成');
    expect(stackLabel(selected, game.slots[2], false)).toBeNull();
    game.tapSlot(0);
    expect(lesson()?.join('')).toContain('2 号币');
    for (const slot of [0, 2, 3, 2, 4, 2]) game.tapSlot(slot);
    expect(lesson()?.join('')).toContain('星星币');
    const wild = game.slots.find(s => s.coins.some(c => c.type === CoinType.Rainbow))!;
    game.tapSlot(wild.index);
    game.tapSlot(2);
    expect(lesson()?.join('')).toContain('发币');
    game.deal();
    expect(lesson()).toBeNull();
  });

  it('distinguishes a split from an immediate merge and does not give away covered colours', () => {
    const game = new PocketSortEngine();
    game.tapSlot(0);
    const snap = game.getSnapshot();
    const target = game.slots[1];
    target.coins.push({ ...target.coins[0], tier: 2 });
    expect(stackLabel(snap, target, true)?.text).toBe('+3');
    target.coins[6].tier = 1;
    expect(stackLabel(snap, target, true)?.text).toBe('合成');
    expect(stackLabel(snap, target, false)).toBeNull();
    target.coins[0].type = CoinType.Hidden;
    expect(stackLabel(snap, target, true)?.text).toBe('+3');
    game.startCalendarLevel(1);
    expect(openingLesson(game.getSnapshot())).toBeNull();
  });

  it.each([[320, 568], [390, 844], [412, 740], [768, 1024]])(
    'anchors the arc to both raised faces without hiding the numbers at %d × %d', (width, height) => {
      const l = layoutFor(width, height, { top: 36, bottom: 17, left: 0, right: 0 });
      for (let src = 0; src < 15; src++) {
        for (const count of [1, 4, 6, 10]) {
          const a = faceAnchor(l, src, count);
          expect(hitsCoin(l, a.x, a.y, src, count - 1)).toBe(true);
          expect(slotAt(l, a.x, a.y)).toBe(src);
          for (const dst of [0, 2, 4, 7, 10, 14]) {
            if (dst === src) continue;
            const b = faceAnchor(l, dst, 11 - count);
            const p = guideCurve(a, b, width);
            expect(Math.hypot(p.x0 - a.x, p.y0 - a.y) / a.size).toBeCloseTo(0.45);
            expect(Math.hypot(p.x1 - b.x, p.y1 - b.y) / b.size).toBeCloseTo(0.415);
            expect(p.x1 + Math.cos(p.angle) * b.size * 0.415).toBeCloseTo(b.x);
            expect(p.y1 + Math.sin(p.angle) * b.size * 0.415).toBeCloseTo(b.y);
          }
        }
      }
    },
  );

  it('points into an empty pocket rather than stopping short at an imaginary coin rim', () => {
    const p = guideCurve({ x: 55, y: 400, size: 52 }, { x: 180, y: 242, size: 49 }, 390, true);
    expect([p.x1, p.y1]).toEqual([180, 242]);
  });
});
