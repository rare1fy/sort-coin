import { describe, expect, it } from 'vitest';
import { CALENDAR_LEVELS } from '../src/core/data/calendarLevels';
import { PocketSortEngine } from '../src/core/engine';
import { hasCalendarMove } from '../src/core/hintAndStuck';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType, CoinType, SlotState, type CoinEntity } from '../src/core/types';

function arrange(game: PocketSortEngine, stacks: number[][]) {
  let uid = 1;
  game.slots.forEach((slot, i) => {
    slot.state = stacks[i] ? SlotState.Opened : SlotState.Locked;
    slot.coins = (stacks[i] ?? []).map((tier): CoinEntity => ({
      type: CoinType.Default, tier, uid: uid++, groupId: 0, stage: 0, maxStage: 0,
    }));
  });
}

describe('Calendar guidance', () => {
  it('can finish every initial puzzle using legal hints and no boosters, allowing two seconds per move', () => {
    for (const level of CALENDAR_LEVELS) {
      const g = new PocketSortEngine(new SeededDealRandom(level.index));
      g.startCalendarLevel(level.index);
      const label = 'day ' + level.index;
      const seen = new Set<string>();
      for (let i = 0; i < 120 && g.calendarStatus === 'playing'; i++) {
        const state = g.slots.map(s => s.coins.map(c => c.uid).join(',')).join('|');
        expect(seen.has(state), label).toBe(false);
        seen.add(state);
        const hint = g.getHint();
        expect(hint.kind, label).toBe('move');
        expect(g.tapSlot(hint.sourceSlot), label).toBe(true);
        g.tick(2);
        expect(g.tapSlot(hint.targetSlot), label).toBe(true);
        g.drainEvents();
      }
      expect(g.calendarStatus, label).toBe('won');
      expect(g.getHint().kind).toBe('none');
    }
  });

  it('keeps hidden faces secret, rechecks changed piles, and does not start the clock on inspection', () => {
    const g = new PocketSortEngine();
    g.startCalendarLevel(13);
    const slots = JSON.stringify(g.slots);
    const first = g.getHint();
    expect(first).toEqual({ kind: 'move', sourceSlot: expect.any(Number), targetSlot: expect.any(Number) });
    expect(g.getHint()).toEqual(first);
    expect(JSON.stringify(g.slots)).toBe(slots);
    expect(g.calendarTimerStarted).toBe(false);
    expect(g.drainEvents()).toEqual([]);
    expect(g.activateBooster(BoosterType.Hammer)).toBe(true);
    expect(g.getHint().kind).toBe('none');
    expect(g.tapSlot(first.sourceSlot)).toBe(true);
    const next = g.getHint();
    expect(next.kind).toBe('move');
    expect(next.sourceSlot).not.toBe(first.sourceSlot);
    expect(g.tapSlot(next.sourceSlot)).toBe(true);
    expect(g.tapSlot(next.targetSlot)).toBe(true);
  });

  it('rejects a deadlock where every move only shuttles two visible piles back and forth', () => {
    const g = new PocketSortEngine();
    g.startCalendarLevel(1);
    arrange(g, [
      [2, 2, 2, 2, 1, 1, 1, 1, 1],
      [2, 2, 2, 2, 1, 1, 1, 1, 1],
      [2, 2],
    ]);
    expect(hasCalendarMove(g.slots)).toBe(false);
    expect(g.getHint().kind).toBe('none');
    g.slots[3].state = SlotState.Opened;
    expect(hasCalendarMove(g.slots)).toBe(true);
    expect(g.getHint().targetSlot).toBe(3);
  });

  it('can distribute a single run across two small gaps even when there are too few moves to win', () => {
    const g = new PocketSortEngine();
    g.startCalendarLevel(3);
    g.movesLeft = 2;
    arrange(g, [
      [2, 2, 2, 2, 2, 2, 1, 1, 1, 1],
      [3, 3, 3, 3, 3, 1, 1, 1],
      [2, 2, 2, 2, 3, 1, 1, 1],
      [3, 3, 3, 3],
    ]);
    expect(hasCalendarMove(g.slots)).toBe(true);
    for (let i = 0; i < 2; i++) {
      const h = g.getHint();
      expect(h.sourceSlot).toBe(0);
      expect(g.tapSlot(0)).toBe(true);
      expect(g.tapSlot(h.targetSlot)).toBe(true);
    }
    expect(g.slots[0].coins).toHaveLength(6);
  });
});

describe('Campaign guidance', () => {
  it('uses a visible edge over a hidden pile and honors the slot tag', () => {
    const g = new PocketSortEngine();
    arrange(g, [[3, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1], []]);
    g.slots[0].coins[0].type = CoinType.Hidden;
    g.slots[1].slotTag = { slotIndex: 1, coinTier: 1 };
    expect(g.getHint()).toEqual({ kind: 'move', sourceSlot: 0, targetSlot: 1 });
    g.slots[1].slotTag.coinTier = 2;
    expect(g.getHint()).toEqual({ kind: 'move', sourceSlot: 0, targetSlot: 2 });
  });

  it('does not shuttle a tied bundle over matching normal coins or split it to force a merge', () => {
    const g = new PocketSortEngine();
    arrange(g, [[1, 1, 1], [1, 1, 1, 1, 1, 1, 1, 1], []]);
    for (const c of g.slots[0].coins) { c.type = CoinType.Tied; c.groupId = 1; }
    expect(g.getHint()).toEqual({ kind: 'move', sourceSlot: 1, targetSlot: 0 });
    arrange(g, [[1, 1, 1], [1, 1], []]);
    g.slots[0].coins[2].type = CoinType.Tied;
    expect(g.getHint().sourceSlot).toBe(1);
    expect(g.tapSlot(1)).toBe(true);
    expect(g.tapSlot(0)).toBe(true);
    expect(g.getHint().kind).not.toBe('move');
  });

  it('never suggests a rejected transfer or a loop on seeded early and late boards', () => {
    for (const stage of [0, 13, 43, 68, 102, 151, 215, 320]) {
      const g = new PocketSortEngine(new SeededDealRandom(stage + 1));
      g.startMainCampaign('full', stage);
      const seen = new Set<string>();
      for (let i = 0; i < 100 && !g.isNoMoreMoves; i++) {
        const state = g.slots.map(s => s.coins.map(c => c.type + '-' + c.tier).join(',')).join('|');
        expect(seen.has(state), 'stage ' + stage).toBe(false);
        seen.add(state);
        const h = g.getHint();
        if (h.kind === 'move') {
          expect(g.tapSlot(h.sourceSlot)).toBe(true);
          expect(g.tapSlot(h.targetSlot)).toBe(true);
        } else {
          if (h.kind === 'none' && !g.canDeal()) break;
          expect(g.deal()).toBe(true);
          seen.clear();
        }
        g.drainEvents();
      }
    }
  });
});
