import { describe, expect, it } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { computeCurrentGoals, resolveStageData } from '../src/core/progress';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType as Tool, CoinType, CoverType, SlotState } from '../src/core/types';
import { getBoardLastTier } from '../src/core/tierWindow';
import { readBoard } from '../src/core/save';

const game = () => new PocketSortEngine(new SeededDealRandom(19));

function crowded() {
  const g = game();
  g.openFreeSlot(5);
  let uid = 100;
  for (const s of g.slots.slice(0, 6)) {
    s.coins = Array.from({ length: 10 }, (_, i) => ({
      uid: uid++, tier: 1 + (i % 2), type: CoinType.Default, stage: 0, maxStage: 0, groupId: 0,
    }));
  }
  g.resumeMainCampaign();
  return g;
}

describe('Opening checkpoints', () => {
  it('keeps targets ordered and makes each displayed goal the next actual checkpoint', () => {
    const g = game();
    let previous = 0;
    for (let i = 0; i <= 25; i++) {
      const stage = resolveStageData('full', i);
      const order = stage.targetCoinTier * 10 + stage.targetCoinCount;
      if (i) expect(order).toBeGreaterThan(previous);
      previous = order;
      if (stage.opening) {
        const [goal] = computeCurrentGoals('full', i, g.slots);
        expect([goal.coinTier, goal.targetCount]).toEqual([stage.opening.tier, stage.opening.count]);
      }
    }
    expect(g.getSnapshot().goals[0].coinTier).toBe(4);
    expect(resolveStageData('default', 1).targetCoinTier).toBe(5);
  });

  it('adds mixed stacks on challenge deals and removes the extra pressure on retry', () => {
    const g = game();
    g.startMainCampaign('full', 2);
    expect(g.openedSlotsCount).toBe(6);
    expect(g.getSnapshot().mixedDeals).toBe(true);
    expect(g.slots.some(s => new Set(s.coins.map(c => c.tier)).size > 1)).toBe(true);
    g.restartFromCheckpoint();
    expect(g.getSnapshot().mixedDeals).toBe(true);
    while (g.canDeal() && g.dealCountOnLevel < 20) g.deal();
    expect(g.isNoMoreMoves).toBe(true);
    g.restartFromCheckpoint();
    expect(g.getSnapshot().mixedDeals).toBe(false);
    g.deal();
    expect(g.lastDealDifficulty).toBe('标准');
    expect(g.slots.every(s => s.coins.length <= 10)).toBe(true);
  });

  it('only restocks an empty tool once per level, including across a reload and retry', () => {
    const g = game();
    expect(g.canRefill).toBe(false);
    g.startMainCampaign('full', 2);
    expect(g.refillBooster(Tool.Hammer)).toBe(false);
    g.boosterCounts[Tool.Hammer] = 0;
    g.boosterCounts[Tool.Shuffle] = 0;
    const board = JSON.stringify(g.slots);
    expect(g.refillBooster(Tool.Hammer)).toBe(true);
    expect(g.boosterCounts[Tool.Hammer]).toBe(1);
    expect(JSON.stringify(g.slots)).toBe(board);
    const restored = game();
    restored.importProgress(g.exportProgress());
    restored.restartFromCheckpoint();
    expect(restored.refillBooster(Tool.Shuffle)).toBe(false);
    expect(restored.gold).toBe(g.gold);
  });

  it('bounds replay income across restarts and reloads without reducing existing savings', () => {
    const g = game();
    const saved = g.exportProgress();
    delete saved.playGold;
    delete saved.rescued;
    saved.gold = 1200;
    saved.boosterCounts[Tool.Hammer] = 5;
    g.importProgress(saved);
    for (let i = 0; i < 20; i++) {
      g.tapSlot(0);
      g.tapSlot(1);
      g.restartFromCheckpoint();
      g.importProgress(g.exportProgress());
    }
    expect(g.gold).toBe(1230);
    expect(g.boosterCounts[Tool.Hammer]).toBe(5);
    g.tapSlot(0);
    g.tapSlot(1);
    expect(g.canUndo).toBe(true);
    g.deal();
    expect(g.canUndo).toBe(false);
  });
});

describe('Full-board recovery', () => {
  it('allows the last deal, then offers one usable empty slot without changing any coin', () => {
    const g = crowded();
    g.slots[1].coins.pop();
    g.resumeMainCampaign();
    expect(g.canDeal()).toBe(true);
    expect(g.isNoMoreMoves).toBe(false);
    expect(g.rentToContinue('tool')).toBe(false);
    expect(g.deal()).toBe(true);
    expect(g.isNoMoreMoves).toBe(true);
    const before = JSON.stringify(g.slots.map(s => s.coins));
    expect(g.rentToContinue('tool')).toBe(true);
    expect(g.isNoMoreMoves).toBe(false);
    expect(JSON.stringify(g.slots.map(s => s.coins))).toBe(before);
    expect(g.boosterCounts[Tool.RentSlot]).toBe(0);
    expect(g.slots[7].rentTimeLeft).toBe(60);
    const restored = game();
    restored.importProgress(g.exportProgress());
    restored.tick(61);
    expect(restored.isNoMoreMoves).toBe(true);
    expect(restored.rentToContinue('video')).toBe(false);
    restored.restartFromCheckpoint();
    expect(restored.isNoMoreMoves).toBe(false);
    expect(restored.exportProgress().rescued).toBe(false);
  });

  it('checks a purchased rescue before charging and never charges a completed video', () => {
    for (const source of ['gold', 'video'] as const) {
      const g = crowded();
      g.boosterCounts[Tool.RentSlot] = 0;
      expect(g.rentToContinue('tool')).toBe(false);
      expect(g.rentToContinue('gold')).toBe(false);
      g.gold = 240;
      expect(g.rentToContinue(source)).toBe(true);
      expect(g.rentToContinue(source)).toBe(false);
      expect(g.gold).toBe(source === 'video' ? 240 : 0);
      expect(g.tapSlot(0)).toBe(true);
      expect(g.tapSlot(7)).toBe(true);
      expect(g.canDeal()).toBe(true);
    }
  });

  it('checks the actual moves into a leased slot and never sells a useless extension', () => {
    const g = crowded();
    const lease = g.slots[7];
    lease.state = SlotState.RentOpened;
    lease.rentTimeLeft = 50;
    lease.coins = [{ ...g.slots[0].coins[0], uid: 500, tier: 3 }];
    g.resumeMainCampaign();
    expect(g.isNoMoreMoves).toBe(true);
    expect(g.canRentToContinue).toBe(false);
    lease.coins[0].tier = 2;
    g.resumeMainCampaign();
    expect(g.isNoMoreMoves).toBe(false);
    g.startCalendarLevel(1);
    expect(g.rentToContinue('video')).toBe(false);
  });
});

describe('Campaign continuity beyond the opening', () => {
  function mergeAt(g: PocketSortEngine, tier: number) {
    let uid = 50000;
    g.lastOpenedTier = tier;
    for (const s of g.slots) {
      s.coins = [];
      s.covers = [];
      s.slotTag = null;
    }
    for (const s of g.slots.slice(0, 2)) {
      s.coins = Array.from({length: 5}, () => ({
        uid: uid++, type: CoinType.Default, tier, stage: 0, maxStage: 0, groupId: 0,
      }));
    }
    expect(g.tapSlot(0) && g.tapSlot(1)).toBe(true);
  }

  it.each([44, 84, 125, 165, 205, 245, 285, 405])(
    'shows an attainable finale, then keeps the new layout on reload and retry at stage %d', index => {
      const g = game();
      g.startMainCampaign('full', index);
      const last = getBoardLastTier(g.boardIndex);
      const level = g.playerLevel;
      expect(g.getSnapshot().goals[0].coinTier).toBe(last);
      mergeAt(g, last - 1);
      expect(g.getSnapshot().goals[0].coinTier).toBe(last + 1);
      expect(g.openedSlotsCount).toBe(7);
      expect(g.slots[7].openAtPlayerLevel).toBe(level + 1);
      expect(g.drainEvents().filter(e => e.type === 'board_change')).toHaveLength(1);
      const saved = g.exportProgress();
      const restored = game();
      restored.importProgress(saved);
      expect(restored.exportProgress()).toEqual(saved);
      restored.restartFromCheckpoint();
      expect(restored.slots).toEqual(saved.slots);
      expect(restored.gold).toBe(saved.gold);
      mergeAt(restored, last);
      expect(restored.playerLevel).toBe(level + 1);
      expect(restored.openedSlotsCount).toBe(8);
    });

  it('restores the checkpoint tier window while preserving purchased slots and earnings', () => {
    const g = game();
    g.gold = 600;
    expect(g.openFreeSlot(5)).toBe(true);
    expect(g.buyPurchaseableSlot(6)).toBe(true);
    mergeAt(g, 2);
    expect(g.lastOpenedTier).toBe(3);
    const restored = game();
    restored.importProgress(g.exportProgress());
    restored.restartFromCheckpoint();
    expect(restored.lastOpenedTier).toBe(2);
    expect(restored.openedSlotsCount).toBe(7);
    expect(restored.gold).toBe(g.gold);
    expect(restored.slots[7].openAtPlayerLevel).toBe(8);
  });

  it('announces a mixed late deal only while the board has room for it', () => {
    const g = game();
    g.startMainCampaign('full', 31);
    g.cleanWinsInRow = 6;
    expect(g.getSnapshot().mixedDeals).toBe(true);
    for (const s of g.slots.slice(0, g.openedSlotsCount)) {
      s.coins = Array.from({ length: 6 }, (_, i) => ({
        uid: 500 + 10 * s.index + i, type: CoinType.Default, tier: i + 1, stage: 0, maxStage: 0, groupId: 0,
      }));
    }
    expect(g.getSnapshot().mixedDeals).toBe(false);
    expect(g.deal()).toBe(true);
    expect(g.lastDealDifficulty).toBe('标准');
  });

  it('resolves simultaneous merges before retiring a tier and preserves covered groups', () => {
    const g = game();
    g.startMainCampaign('full', 34);
    g.lastOpenedTier = 12;
    let uid = 20000;
    const pack = (tier: number, n: number) => Array.from({ length: n }, () => ({
      uid: uid++, type: CoinType.Default, tier, stage: 0, maxStage: 0, groupId: 0,
    }));
    for (const s of g.slots) s.coins = [];
    g.slots[0].coins = pack(12, 10);
    g.slots[1].coins = pack(1, 10);
    const covered = g.slots[2];
    covered.coins = [...pack(1, 2), ...pack(1, 3)];
    covered.covers.push({
      id: 1, type: CoverType.Curtain, targetTier: 6, stage: 2, maxStage: 2,
      slotIndex: 2, startIndex: 2, coinsCount: 3, keySlotIndex: -1, keyCoinIndex: -1,
    });
    g.slots[3].coins = pack(2, 1);
    expect(g.tapSlot(3) && g.tapSlot(4)).toBe(true);
    expect(g.mergesTotal).toBe(2);
    expect(g.firstOpenedTier).toBe(2);
    expect(covered.covers[0].startIndex).toBe(0);
    expect(covered.coins.map(c => c.tier)).toEqual([2, 2, 2]);
    expect(readBoard(g.slots, 15)).not.toBeNull();
  });

  it('preserves crowded stacks and covered pieces when sorting with too few empty slots', () => {
    const g = crowded();
    for (const s of g.slots) {
      s.coins.forEach((c, i) => { c.tier = 1 + (s.index * 10 + i) % 9; });
    }
    g.slots[0].covers.push({
      id: 11, type: CoverType.Curtain, targetTier: 5, stage: 2, maxStage: 2,
      slotIndex: 0, startIndex: 2, coinsCount: 3, keySlotIndex: -1, keyCoinIndex: -1,
    });
    const protectedUids = g.slots[0].coins.slice(2, 5).map(c => c.uid);
    const ids = () => g.slots.flatMap(s => s.coins.map(c => c.uid)).sort((a, b) => a - b);
    const before = ids();
    g.slots[5].coins.pop();
    g.resumeMainCampaign();
    expect(g.activateBooster(Tool.Shuffle)).toBe(true);
    expect(ids()).toEqual(before.slice(0, -1));
    expect(g.slots[0].coins.slice(2, 5).map(c => c.uid)).toEqual(protectedUids);
    expect(g.slots.every(s => s.coins.length <= 10)).toBe(true);
  });

  it('anchors the cover to the same coins when a retry removes an earlier stack', () => {
    const g = crowded();
    g.checkpointSlots = g.exportProgress().slots;
    const s = g.checkpointSlots[0];
    s.covers.push({
      id: 1, type: CoverType.Curtain, targetTier: 2, stage: 2, maxStage: 2,
      slotIndex: 0, startIndex: 7, coinsCount: 3, keySlotIndex: -1, keyCoinIndex: -1,
    });
    const ids = s.coins.slice(7).map(c => c.uid);
    g.lossCount = 3;
    g.restartFromCheckpoint();
    const live = g.slots[0];
    expect(live.coins.slice(live.covers[0].startIndex).map(c => c.uid)).toEqual(ids);
    expect(readBoard(g.slots, 15)).not.toBeNull();
  });

  it('counts every merge in a single shuffle even when it earns two consecutive prizes', () => {
    const g = game();
    g.openFreeSlot(5);
    let uid = 200;
    for (const s of g.slots.slice(0, 6)) {
      s.coins = Array.from({length: 9}, () => ({
        uid: uid++, type: CoinType.Default, tier: 1, stage: 0, maxStage: 0, groupId: 0,
      }));
    }
    expect(g.activateBooster(Tool.Shuffle)).toBe(true);
    expect(g.mergesTotal).toBe(5);
    expect(g.drainEvents().filter(e => e.type === 'win_streak_reward')).toHaveLength(2);
    expect(g.winStreak.mergesCount).toBe(0);
  });
});
