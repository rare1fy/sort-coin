import { describe, expect, it } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { computeCurrentGoals, resolveStageData } from '../src/core/progress';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType as Tool, CoinType, SlotState } from '../src/core/types';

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
