import { describe, expect, it } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { BoosterType as Tool, CoinType as C, CoverType, SlotState } from '../src/core/types';
import { starCoach, starLayout } from '../src/present/starCoach';
import { layoutFor } from '../src/present/enamel/layout';
import { openingLesson } from '../src/present/guide';

function opening() {
  const g = new PocketSortEngine();
  for (const i of [1, 0, 0, 2, 3, 2, 4, 2]) expect(g.tapSlot(i)).toBe(true);
  g.drainEvents();
  return g;
}

function position(...stacks: number[][]) {
  const g = new PocketSortEngine();
  let uid = 1000;
  for (const s of g.slots) {
    s.state = stacks[s.index] ? SlotState.Opened : SlotState.Locked;
    s.coins = (stacks[s.index] ?? []).map(tier => ({
      uid: uid++, tier, type: tier ? C.Default : C.Rainbow, stage: 0, maxStage: 0, groupId: 0,
    }));
  }
  g.drainEvents();
  return g;
}

function expectResolution(g: PocketSortEngine) {
  const cue = starCoach(g.getSnapshot())!;
  expect(cue.reveal).toBe(false);
  if (g.selectedSlot === null) expect(g.tapSlot(cue.sourceSlot)).toBe(true);
  expect(g.tapSlot(cue.targetSlot)).toBe(true);
  const events = g.drainEvents();
  expect(events).toContainEqual({
    type: 'rainbow_resolve', slotIndex: cue.targetSlot, uids: expect.arrayContaining([cue.starUid]), resolvedTier: cue.tier,
  });
  if (cue.merges) expect(events).toContainEqual(expect.objectContaining({ type: 'merge', slotIndex: cue.targetSlot }));
}

describe('Star coin coaching', () => {
  it('points to the newly awarded star, follows a tap and hands the tutorial back to the deal button', () => {
    const g = opening();
    const before = JSON.stringify(g.exportProgress());
    const cue = starCoach(g.getSnapshot())!;
    expect(cue.sourceSlot).toBe(cue.starSlot);
    expect(cue.tier).toBe(3);
    expect(cue.title).toContain('星星币');
    expect(JSON.stringify(g.exportProgress())).toBe(before);
    g.tapSlot(cue.sourceSlot);
    expect(starCoach(g.getSnapshot())?.targetSlot).toBe(cue.targetSlot);
    expectResolution(g);
    expect(starCoach(g.getSnapshot())).toBeNull();
    expect(openingLesson(g.getSnapshot())?.join('')).toContain('发币');
  });

  it('reverses the direction to use a selected stack, respecting a partial pour', () => {
    const g = position([3, 3, 3], [3, 3, 3, 3, 3, 3, 3, 3, 0]);
    g.tapSlot(0);
    expect(starCoach(g.getSnapshot())).toMatchObject({ sourceSlot: 0, targetSlot: 1, count: 1, merges: true });
    expectResolution(g);
  });

  it('can convert a star under a matching number, or first clear a covering number', () => {
    const match = position([0, 2], [2, 2]);
    expectResolution(match);
    const lift = position([0, 2], [], [1]);
    const first = starCoach(lift.getSnapshot())!;
    expect(first).toMatchObject({ reveal: true, sourceSlot: 0, targetSlot: 1 });
    lift.tapSlot(first.sourceSlot);
    lift.tapSlot(first.targetSlot);
    expectResolution(lift);
  });

  it('does not disclose a hidden face or suggest a blocked, frozen, tagged or locked target', () => {
    const g = position([0], [1], [2], [3], [3]);
    g.slots[1].coins[0].type = C.Hidden;
    g.slots[2].coins[0].type = C.Frozen;
    g.slots[3].covers.push({
      type: CoverType.Curtain, id: 8, slotIndex: 3, startIndex: 0, coinsCount: 1,
      stage: 1, maxStage: 1, targetTier: 4, keySlotIndex: -1, keyCoinIndex: -1,
    });
    g.slots[4].state = SlotState.Locked;
    expect(starCoach(g.getSnapshot())).toBeNull();
    g.slots[4].state = SlotState.Opened;
    g.slots[0].slotTag = { slotIndex: 0, coinTier: 1 };
    g.tapSlot(4);
    expect(starCoach(g.getSnapshot())).toBeNull();
    g.tapSlot(4);
    g.slots[4].coins[0].type = C.Tied;
    expectResolution(g);
  });

  it('prioritises a fresh star, a real merge, or the player selection, without interrupting a tool', () => {
    const g = position([0], [1], [0], [2, 2, 2, 2, 2, 2, 2, 2, 2]);
    const uid = g.slots[0].coins[0].uid;
    expect(starCoach(g.getSnapshot(), uid)).toMatchObject({ starUid: uid, targetSlot: 3, merges: true });
    g.tapSlot(1);
    expect(starCoach(g.getSnapshot())?.sourceSlot).toBe(1);
    g.activateBooster(Tool.Hammer);
    expect(starCoach(g.getSnapshot())).toBeNull();
    g.startCalendarLevel(1);
    expect(starCoach(g.getSnapshot())).toBeNull();
  });

  it.each([[320, 568], [390, 844], [412, 720], [768, 1024]])(
    'keeps the first instruction clear of the table header and both faces at %d × %d', (w, h) => {
      const l = layoutFor(w, h, { top: 32, bottom: 17, left: 0, right: 0 });
      const g = opening();
      for (let n = 0; n < 2; n++) {
        const s = g.getSnapshot(), cue = starCoach(s)!;
        const { a, b, badge } = starLayout(l, s, cue);
        expect(badge?.short).toBe(false);
        const { x, y, w: width, h: height } = badge!;
        expect(y - height / 2).toBeGreaterThan(l.trayY);
        expect(y + height / 2).toBeLessThan(l.trayY + l.trayH);
        expect(x - width / 2).toBeGreaterThan(0);
        expect(x + width / 2).toBeLessThan(w);
        for (const p of [a, b]) {
          const dx = Math.max(0, Math.abs(x - p.x) - width / 2);
          const dy = Math.max(0, Math.abs(y - p.y) - height / 2);
          expect(Math.hypot(dx, dy)).toBeGreaterThan(p.size * 0.5);
        }
        g.tapSlot(cue.sourceSlot);
      }
    },
  );
});
