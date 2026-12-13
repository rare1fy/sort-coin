import { describe, expect, it } from 'vitest';
import { boosterBlock, boosterPrice, rentTarget, validBoosterTarget, validMoveSpace } from '../src/core/boosters';
import { PocketSortEngine } from '../src/core/engine';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType as Tool, CoinType, CoverType, SlotState } from '../src/core/types';

const game = () => new PocketSortEngine(new SeededDealRandom(51));

describe('Booster activation', () => {
  it('charges a whole pack only after a valid strike, never on cancel or a bad target', () => {
    const g = game();
    g.gold = boosterPrice(Tool.Hammer);
    g.boosterCounts[Tool.Hammer] = 0;
    expect(g.activateBooster(Tool.Hammer)).toBe(true);
    expect(g.tapSlot(5)).toBe(false);
    expect(g.activateBooster(Tool.Hammer)).toBe(true);
    expect(g.activeBooster).toBe(Tool.None);
    expect(g.gold).toBe(180);
    expect(g.boosterCounts[Tool.Hammer]).toBe(0);
    g.activateBooster(Tool.Hammer);
    expect(g.tapSlot(0)).toBe(true);
    expect(g.gold).toBe(0);
    expect(g.boosterCounts[Tool.Hammer]).toBe(1);
    expect(g.activeBooster).toBe(Tool.None);
    expect(g.drainEvents().filter((ev) => ev.type === 'booster_used')).toHaveLength(1);
  });

  it('does not start the timer or buy charges for an unavailable tool', () => {
    const g = game();
    g.startCalendarLevel(1);
    const gold = g.gold;
    for (const type of [Tool.Undo, Tool.RentSlot]) {
      g.boosterCounts[type] = 0;
      expect(boosterBlock(g.getSnapshot(), type)).toBeTruthy();
      expect(g.activateBooster(type)).toBe(false);
      expect(g.boosterCounts[type]).toBe(0);
      expect(g.gold).toBe(gold);
    }
    g.gold = 109;
    g.boosterCounts[Tool.FreeMove] = 0;
    expect(g.activateBooster(Tool.FreeMove)).toBe(false);
    expect(g.calendarTimerStarted).toBe(false);
    expect(g.gold).toBe(109);
  });

  it('clears armed tools and selections on switch, deal and timeout', () => {
    const g = game();
    g.boosterCounts[Tool.FreeMove] = 0;
    const gold = g.gold;
    g.activateBooster(Tool.FreeMove);
    g.tapSlot(0);
    expect(g.selectedSlot).toBe(0);
    g.activateBooster(Tool.RentSlot);
    expect(g.selectedSlot).toBeNull();
    expect(g.activeBooster).toBe(Tool.None);
    expect(g.gold).toBe(gold);
    g.activateBooster(Tool.Hammer);
    g.deal();
    expect(g.activeBooster).toBe(Tool.None);
    g.startCalendarLevel(1);
    g.activateBooster(Tool.Hammer);
    g.tick(90);
    expect(g.activeBooster).toBe(Tool.None);
    expect(g.activateBooster(Tool.Shuffle)).toBe(false);
    expect(g.reviveCalendarLevel()).toBe(true);
    expect(g.activateBooster(Tool.Shuffle)).toBe(true);
  });

  it('agrees on hidden stacks, empty tagged slots, and no-op actions', () => {
    const g = game();
    const s = g.slots[0];
    expect(g.activateBooster(Tool.Reverse)).toBe(false);
    s.coins[0].tier = 2;
    s.coins[1].type = CoinType.Hidden;
    expect(validBoosterTarget(Tool.Reverse, s)).toBe(false);
    s.coins[3].tier = 2;
    expect(validBoosterTarget(Tool.Reverse, s)).toBe(true);
    for (const slot of g.slots) slot.coins = [];
    for (const type of [Tool.Shuffle, Tool.Reverse, Tool.Hammer, Tool.FreeMove]) {
      expect(g.activateBooster(type)).toBe(false);
    }
    s.slotTag = { slotIndex: s.index, coinTier: 2 };
    expect(validBoosterTarget(Tool.Hammer, s)).toBe(true);
    expect(g.activateBooster(Tool.Hammer)).toBe(true);
    expect(g.tapSlot(s.index)).toBe(true);
    expect(s.slotTag).toBeNull();
  });

  it('keeps the shuffle charge when every campaign stack is pinned by a special coin', () => {
    const g = game();
    for (const slot of g.slots) {
      if (slot.coins.length) slot.coins[slot.coins.length - 1].type = CoinType.Frozen;
    }
    const before = g.boosterCounts[Tool.Shuffle];
    expect(boosterBlock(g.getSnapshot(), Tool.Shuffle)).toBeTruthy();
    expect(g.activateBooster(Tool.Shuffle)).toBe(false);
    expect(g.boosterCounts[Tool.Shuffle]).toBe(before);
  });

  it('checks visible tiers again after excluding the part of a curtain that covers a hidden coin', () => {
    const g = game();
    const slot = g.slots[1];
    slot.coins[1].type = CoinType.Hidden;
    slot.coins[2].tier = 2;
    slot.covers.push({
      type: CoverType.Curtain, id: 9, slotIndex: 1, startIndex: 0, coinsCount: 4,
      stage: 1, maxStage: 1, targetTier: 2, keySlotIndex: -1, keyCoinIndex: -1,
    });
    expect(validBoosterTarget(Tool.Reverse, slot)).toBe(false);
    slot.coins[5].tier = 3;
    const ids = slot.coins.map(c => c.uid);
    expect(g.activateBooster(Tool.Reverse)).toBe(true);
    expect(g.tapSlot(1)).toBe(true);
    expect(slot.coins.map(c => c.uid)).toEqual([...ids.slice(0, 4), ids[5], ids[4]]);
    expect(slot.covers[0].startIndex).toBe(0);
  });

  it('keeps aiming and execution consistent for covered stacks and invalid destinations', () => {
    const g = game();
    const [src, dst] = g.slots;
    src.coins.forEach((c) => {
      c.type = CoinType.Hidden;
    });
    expect(validBoosterTarget(Tool.FreeMove, src)).toBe(false);
    src.covers.push({
      type: CoverType.Cage,
      id: 8,
      slotIndex: 0,
      startIndex: 0,
      coinsCount: 4,
      stage: 1,
      maxStage: 1,
      targetTier: 0,
      keySlotIndex: 1,
      keyCoinIndex: 0,
    });
    dst.coins[0].type = CoinType.CageKey;
    dst.coins[0].groupId = 8;
    expect(validBoosterTarget(Tool.FreeMove, src)).toBe(true);
    const gold = g.gold;
    g.boosterCounts[Tool.FreeMove] = 0;
    expect(g.activateBooster(Tool.FreeMove)).toBe(true);
    expect(g.tapSlot(1, 0)).toBe(true);
    expect(validMoveSpace(dst, g.selectedRange!, src, true)).toBe(false);
    expect(g.tapSlot(0)).toBe(false);
    expect(g.gold).toBe(gold);
    expect(src.covers[0].id).toBe(8);
    for (const target of [1, 2]) {
      if (target === 2) g.slots[2].coins.push(...g.slots[4].coins.splice(0));
      expect(g.tapSlot(0, 2)).toBe(true);
      expect(validMoveSpace(src, g.selectedRange!, g.slots[target], true)).toBe(false);
      expect(g.tapSlot(target)).toBe(false);
      expect(g.gold).toBe(gold);
    }
    expect(g.tapSlot(0, 2)).toBe(true);
    expect(validMoveSpace(src, g.selectedRange!, g.slots[3], true)).toBe(true);
    expect(g.tapSlot(3)).toBe(true);
    expect(g.gold).toBe(gold - boosterPrice(Tool.FreeMove));
  });

  it('requires at least one destination with enough space for an indivisible group', () => {
    const g = game();
    for (const slot of g.slots.filter((s) => s.state === SlotState.Opened)) {
      const c = slot.coins[0];
      slot.coins = Array.from({ length: 9 }, () => ({ ...c, type: CoinType.Tied }));
    }
    expect(validBoosterTarget(Tool.FreeMove, g.slots[0], g.slots)).toBe(false);
    expect(g.activateBooster(Tool.FreeMove)).toBe(false);
    g.slots[1].coins = [];
    expect(g.activateBooster(Tool.FreeMove)).toBe(true);
  });

  it('undoes a completed calendar stack and its initiating move together', () => {
    const g = game();
    const initial = g.slots;
    g.startCalendarLevel(6);
    g.slots = initial;
    const moves = g.movesLeft;
    g.tapSlot(0);
    g.tapSlot(1);
    expect(g.slots[1].state).toBe(SlotState.Completed);
    expect(g.activateBooster(Tool.Undo)).toBe(true);
    expect(g.slots[1].state).toBe(SlotState.Opened);
    expect(g.slots[0].coins).toHaveLength(4);
    expect(g.movesLeft).toBe(moves);
    expect(g.canUndo).toBe(false);
  });
});

describe('Temporary slots', () => {
  it('preserves elapsed time across undo and checkpoint retry', () => {
    const g = game();
    g.activateBooster(Tool.RentSlot);
    g.tapSlot(0);
    g.tapSlot(6);
    g.tick(5);
    expect(g.activateBooster(Tool.Undo)).toBe(true);
    expect(g.slots[6].rentTimeLeft).toBe(55);
    g.tick(12);
    g.restartFromCheckpoint();
    expect(g.slots[6].rentTimeLeft).toBe(43);
    g.tick(43);
    expect(g.slots[6].state).toBe(SlotState.Locked);
  });

  it('opens the displayed slot, extends that lease, then restores the new frontier', () => {
    const g = game();
    g.boosterCounts[Tool.RentSlot] = 2;
    const target = rentTarget(g.slots)!;
    expect(target.index).toBe(6);
    expect(g.tapSlot(5)).toBe(true);
    expect(target.state).toBe(SlotState.Purchaseable);
    expect(rentTarget(g.slots)?.index).toBe(7);
    g.startMainCampaign();
    const rented = rentTarget(g.slots)!;
    g.activateBooster(Tool.RentSlot);
    expect(rented.state).toBe(SlotState.RentOpened);
    g.tick(40);
    g.tapSlot(5);
    g.activateBooster(Tool.RentSlot);
    expect(rented.rentTimeLeft).toBe(80);
    expect(g.slots.filter((s) => s.state === SlotState.RentOpened)).toHaveLength(1);
    g.tick(80);
    expect(rented.state).toBe(SlotState.Purchaseable);
    expect(rented.price).toBe(600);
  });

  it('keeps an expired occupied slot accessible until emptied', () => {
    const g = game();
    const s = rentTarget(g.slots)!;
    g.activateBooster(Tool.RentSlot);
    g.tapSlot(0);
    g.tapSlot(s.index);
    g.tick(61);
    expect(s.state).toBe(SlotState.RentOpened);
    expect(s.coins).toHaveLength(4);
    g.tapSlot(s.index);
    g.tapSlot(0);
    expect(s.state).toBe(SlotState.Locked);
    expect(s.coins).toHaveLength(0);
  });

  it('falls back to the last purchaseable slot and refuses a purchase on a fully open board', () => {
    const g = game();
    g.gold = boosterPrice(Tool.RentSlot);
    g.slots.forEach((s) => {
      s.state = SlotState.Opened;
    });
    const gold = g.gold;
    g.boosterCounts[Tool.RentSlot] = 0;
    expect(g.activateBooster(Tool.RentSlot)).toBe(false);
    expect(g.gold).toBe(gold);
    g.openedSlotsCount = 14;
    g.slots[14].state = SlotState.Purchaseable;
    expect(g.activateBooster(Tool.RentSlot)).toBe(true);
    expect(g.slots[14].state).toBe(SlotState.RentOpened);
    expect(g.gold).toBe(0);
    g.tick(60);
    expect(g.slots[14].state).toBe(SlotState.Purchaseable);
  });
});
