import { describe, expect, it } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { difficultyLabel } from '../src/core/pressure';
import { resolveStageData } from '../src/core/progress';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType, CoinType, SlotState } from '../src/core/types';

function campaign(stage: number, seed = 71) {
  const g = new PocketSortEngine(new SeededDealRandom(seed));
  g.startMainCampaign('full', stage);
  return g;
}

const open = (g: PocketSortEngine) => g.slots.filter(s => s.state === SlotState.Opened);
const mystery = (g: PocketSortEngine) => open(g).filter(s => s.coins.some(c => c.type === CoinType.Hidden));

describe('Main campaign pressure', () => {
  it('leaves room to learn the mixed deal, then adds the seventh pocket at level five', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(difficultyLabel))
      .toEqual(['入门', '入门', '进阶', '进阶', '困难', '高难', '进阶', '高难']);
    for (let seed = 1; seed <= 12; seed++) {
      const g = campaign(2, seed);
      expect(g.playerLevel).toBe(3);
      expect(open(g).some(s => !s.coins.length)).toBe(true);
    }
    const g = campaign(4);
    expect(g.playerLevel).toBe(4);
    expect(g.openedSlotsCount).toBe(6);
    expect(g.slots[6].openAtPlayerLevel).toBe(5);
    expect(campaign(6).openedSlotsCount).toBe(7);
    // An existing seventh pocket must not get taken away on migration.
    const save = g.exportProgress();
    save.openedSlotsCount = 7;
    save.slots[6].state = save.checkpointSlots[6].state = SlotState.Opened;
    g.importProgress(save);
    expect(g.slots[6].state).toBe(SlotState.Opened);
  });

  it('pairs a wide deal with one covered mystery stack and eases the retry', () => {
    const g = campaign(8);
    expect(g.playerLevel).toBe(6);
    expect(g.getSnapshot().goals[0]).toMatchObject({ coinTier: 6, targetCount: 9 });
    expect(open(g).every(s => s.coins.length > 0)).toBe(true);
    expect(mystery(g)).toHaveLength(1);
    expect(mystery(g)[0].coins.slice(-1)[0].type).toBe(CoinType.Default);
    expect(resolveStageData('full', 10).targetCoinCount).toBe(10);
    g.restartFromCheckpoint(true);
    for (const slot of open(g)) slot.coins = [];
    expect(g.deal()).toBe(true);
    expect(g.lastDealDifficulty).toBe('标准');
    expect(mystery(g)).toHaveLength(0);
    expect(open(g).filter(s => !s.coins.length)).toHaveLength(1);
  });

  it('tapers the wide deal once the player uses a lease', () => {
    const g = campaign(8);
    for (const slot of open(g)) slot.coins = [];
    expect(g.activateBooster(BoosterType.RentSlot)).toBe(true);
    const extra = g.slots.find(s => s.state === SlotState.RentOpened)!;
    expect(g.deal()).toBe(true);
    expect(extra.coins).toHaveLength(0);
    expect(open(g).filter(s => !s.coins.length)).toHaveLength(1);
  });
});
