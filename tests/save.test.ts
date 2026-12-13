import { describe, expect, it } from 'vitest';
import { CALENDAR_LEVELS } from '../src/core/data/calendarLevels';
import { PocketSortEngine } from '../src/core/engine';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType, CoinType, CoverType, GameMode, SlotState } from '../src/core/types';

const game = (seed = 47) => new PocketSortEngine(new SeededDealRandom(seed));

describe('Calendar continuity', () => {
  it('resumes all 38 independent puzzles without duplicate collections or spending', () => {
    const g = game();
    const main = g.exportProgress().slots;
    g.boosterCounts[BoosterType.Hammer] = CALENDAR_LEVELS.length;
    const played = new Map<number, ReturnType<typeof g.getSnapshot>>();
    for (const { index } of CALENDAR_LEVELS) {
      g.startCalendarLevel(index);
      expect(g.activateBooster(BoosterType.Hammer)).toBe(true);
      expect(g.tapSlot(g.slots.findIndex(s => s.coins.length > 0))).toBe(true);
      g.tick(1.125);
      played.set(index, g.getSnapshot());
    }
    const data = JSON.stringify(g.exportProgress());
    expect(data.length).toBeLessThan(80000);
    const restored = game(88);
    restored.importProgress(JSON.parse(data));
    expect(restored.pausedDays.size).toBe(38);
    for (const [day, snap] of played) {
      restored.startCalendarLevel(day, true);
      expect(restored.slots, 'day ' + day).toEqual(snap.slots);
      expect(restored.timeLeft).toBe(snap.timeLeft);
      expect(restored.movesLeft).toBe(snap.movesLeft);
      expect(restored.boosterCounts[BoosterType.Hammer]).toBe(0);
      expect(restored.drainEvents()).toEqual([]);
      expect(restored.canUndo).toBe(false);
    }
    restored.resumeMainCampaign();
    expect(restored.slots).toEqual(main);
  });

  it('preserves the timer across a mode change, retires lost days, and handles revive and restart', () => {
    const g = game();
    g.startCalendarLevel(1, true);
    expect(g.exportProgress().calendarRuns).toHaveLength(0);
    g.tapSlot(0);
    g.tick(12.75);
    const seconds = g.timeLeft;
    g.resumeMainCampaign();
    g.tick(80);
    g.startCalendarLevel(1, true);
    expect(g.timeLeft).toBe(seconds);
    expect(g.selectedSlot).toBeNull();
    g.tick(seconds);
    expect(g.calendarStatus).toBe('lost_time');
    expect(g.exportProgress().calendarRuns).toHaveLength(0);
    expect(g.reviveCalendarLevel()).toBe(true);
    g.tick(1);
    const restored = game();
    restored.importProgress(g.exportProgress());
    restored.startCalendarLevel(1, true);
    expect(restored.timeLeft).toBe(29);
    restored.restartFromCheckpoint();
    expect(restored.exportProgress().calendarRuns).toHaveLength(0);
    expect(restored.timeLeft).toBe(CALENDAR_LEVELS[0].timeLeft);
  });

  it('isolates a damaged day and preserves a partial transfer with its exact move cost', () => {
    const g = game();
    g.startCalendarLevel(1);
    g.tapSlot(0);
    g.startCalendarLevel(24);
    const steps = g.movesLeft;
    g.tapSlot(3);
    g.tapSlot(4);
    expect(g.movesLeft).toBe(steps - 1);
    const data = g.exportProgress();
    data.calendarRuns![0].stacks[0]![0][0] = -1;
    const restored = game();
    restored.importProgress(data);
    expect([...restored.pausedDays.keys()]).toEqual([24]);
    restored.startCalendarLevel(24, true);
    expect(restored.movesLeft).toBe(steps - 1);
    expect(restored.slots).toEqual(g.slots);
    expect(restored.activateBooster(BoosterType.Shuffle)).toBe(true);
    expect(restored.calendarStatus).toBe('playing');
    expect(restored.movesLeft).toBe(steps - 1);
    for (let i = 0; i < steps - 1 && restored.calendarStatus === 'playing'; i++) {
      const hint = restored.getHint();
      expect(hint.kind).toBe('move');
      expect(restored.tapSlot(hint.sourceSlot) && restored.tapSlot(hint.targetSlot)).toBe(true);
      expect(restored.movesLeft).toBe(steps - 2 - i);
    }
    expect(restored.calendarStatus).toBe('won');
    expect(restored.reviveCalendarLevel()).toBe(false);
    expect(restored.exportProgress().calendarRuns).toHaveLength(0);
    expect(restored.completedCalendars.has(24)).toBe(true);
  });
});

describe('Campaign continuity', () => {
  it('returns to the same board after changing calendar puzzles, with shared inventory', () => {
    const g = game();
    g.gold = 600;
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
    expect(g.gold).toBe(120);
    expect(g.boosterCounts[BoosterType.Hammer]).toBe(1);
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
