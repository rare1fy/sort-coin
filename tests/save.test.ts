import { describe, expect, it } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType, CoinType, CoverType, GameMode, SlotState } from '../src/core/types';

const game = (seed = 47) => new PocketSortEngine(new SeededDealRandom(seed));

describe('Campaign continuity', () => {
  it('returns to the same board after changing calendar puzzles, with shared inventory', () => {
    const g = game();
    g.tapSlot(0);
    g.tapSlot(1);
    g.tapSlot(5);
    g.tapSlot(6);
    g.activateBooster(BoosterType.RentSlot);
    g.tick(13.25);
    const paid = g.exportProgress();
    g.startCalendarLevel(6);
    g.startCalendarLevel(10);
    g.activateBooster(BoosterType.Hammer);
    g.tapSlot(g.slots.findIndex((s) => s.coins.length > 0));
    g.tick(50);
    const inCalendar = g.exportProgress();
    expect(inCalendar.slots).toEqual(paid.slots);
    expect(inCalendar.boosterCounts[BoosterType.Hammer]).toBe(paid.boosterCounts[BoosterType.Hammer] - 1);
    g.resumeMainCampaign();
    expect(g.exportProgress()).toEqual(inCalendar);
    expect(g.slots[8].rentTimeLeft).toBe(46.75);
    const restored = game(101);
    restored.importProgress(JSON.parse(JSON.stringify(inCalendar)));
    expect(restored.mode).toBe(GameMode.MainCampaign);
    expect(restored.exportProgress()).toEqual(inCalendar);
    restored.tick(16);
    restored.restartFromCheckpoint();
    expect(restored.slots[8].rentTimeLeft).toBe(30.75);
    expect(restored.slots[6].state).toBe(SlotState.Opened);
    expect(restored.gold).toBe(paid.gold);
  });

  it('does not replay a paid merge or share mutable arrays with a save', () => {
    const g = game();
    const before = g.exportProgress();
    g.tapSlot(0);
    g.tapSlot(1);
    expect(before.slots[0].coins).toHaveLength(4);
    const after = g.exportProgress();
    expect(after.gold).toBeGreaterThan(before.gold);
    const restored = game();
    restored.importProgress(after);
    restored.importProgress(after);
    expect(restored.drainEvents()).toEqual([]);
    expect(restored.exportProgress()).toEqual(after);
    expect(restored.canUndo).toBe(false);
    restored.deal();
    expect(after.slots[0].coins).toHaveLength(0);
    expect(after.checkpointSlots[0].coins).toHaveLength(4);
  });

  it('keeps occupied expired rentals accessible only until the last coin leaves', () => {
    const g = game();
    g.activateBooster(BoosterType.RentSlot);
    g.tapSlot(0);
    g.tapSlot(6);
    g.tick(90);
    const restored = game();
    restored.importProgress(g.exportProgress());
    expect(restored.slots[6].state).toBe(SlotState.RentOpened);
    expect(restored.slots[6].rentTimeLeft).toBe(0);
    restored.tapSlot(6);
    restored.tapSlot(0);
    expect(restored.slots[6].state).toBe(SlotState.Locked);
  });

  it('reserves IDs even if their last instance is only in the checkpoint', () => {
    const save = game().exportProgress();
    const slot = save.checkpointSlots[0];
    Object.assign(slot.coins[0], { uid: 901, type: CoinType.Tied, groupId: 421 });
    slot.covers.push({
      id: 86,
      slotIndex: 0,
      type: CoverType.Curtain,
      startIndex: 0,
      coinsCount: 1,
      stage: 1,
      maxStage: 2,
      keySlotIndex: -1,
      keyCoinIndex: -1,
      targetTier: 3,
    });
    const g = game();
    g.importProgress(save);
    g.deal();
    const added = g
      .drainEvents()
      .flatMap((ev) => (ev.type === 'deal' ? ev.dealtSlots.flatMap((s) => s.addedUids) : []));
    expect(Math.min(...added)).toBe(902);
    expect(g['nextGroupId']()).toBeGreaterThan(421);
    expect(g['nextCoverId']()).toBeGreaterThan(86);
  });

  it('recovers a damaged board from an independent checkpoint and validates old saves', () => {
    const g = game();
    const save = g.exportProgress();
    save.slots[0].coins[0].uid = save.slots[1].coins[0].uid;
    save.checkpointSlots[0].coins[0].tier = 2;
    save.boosterCounts[BoosterType.Hammer] = -100;
    save.gold = Infinity;
    g.importProgress(save);
    expect(g.slots[0].coins[0].tier).toBe(2);
    expect(g.slots).not.toBe(g.checkpointSlots);
    expect(g.gold).toBe(1200);
    expect(g.boosterCounts[BoosterType.Hammer]).toBe(5);
    g.importProgress({
      campaignId: 'full',
      stageIndex: 0,
      gold: 400,
      openedSlotsCount: 7,
      completedCalendars: [1, 2, 0, 99],
    });
    expect(g.slots[6].state).toBe(SlotState.Opened);
    expect(g.gold).toBe(400);
    expect([...g.completedCalendars]).toEqual([1, 2]);
    g.importProgress({ campaignId: 'constructor', stageIndex: NaN });
    expect(g.campaignId).toBe('full');
  });

  it.each(['default', 'full', 'puzzle', 'trunk', 'slottag', 'harddeal'])(
    'resumes later %s boards without redealing',
    (id) => {
      const g = game();
      g.startMainCampaign(id, 151);
      g.deal();
      g.deal();
      const saved = g.exportProgress();
      const restored = game(105);
      restored.importProgress(JSON.parse(JSON.stringify(saved)));
      expect(restored.exportProgress()).toEqual(saved);
      expect(restored.drainEvents()).toEqual([]);
    },
  );
});
