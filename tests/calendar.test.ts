import { describe, expect, it } from 'vitest';
import { CALENDAR_LEVELS } from '../src/core/data/calendarLevels';
import { PocketSortEngine } from '../src/core/engine';
import { CALENDAR_GOLD } from '../src/core/journal';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType as Tool, CoinType, SlotState, type SlotModel } from '../src/core/types';

const game = (day: number) => {
  const engine = new PocketSortEngine(new SeededDealRandom(day));
  engine.startCalendarLevel(day);
  engine.drainEvents();
  return engine;
};

const identities = (slots: SlotModel[]) =>
  slots.flatMap((s) => s.coins.map((c) => [c.uid, c.tier])).sort((a, b) => a[0] - b[0]);

describe('Calendar rewards and continues', () => {
  it('pays only the first clear, including when a completed puzzle is replayed after loading', () => {
    const finish = (engine: PocketSortEngine) => {
      expect(engine.activateBooster(Tool.Shuffle)).toBe(true);
      expect(engine.calendarStatus).toBe('playing');
      for (let i = 0; i < 15 && engine.calendarStatus === 'playing'; i++) {
        const hint = engine.getHint();
        expect(hint.kind).toBe('move');
        expect(engine.tapSlot(hint.sourceSlot) && engine.tapSlot(hint.targetSlot)).toBe(true);
      }
    };
    const g = game(24);
    const balance = g.gold;
    g.boosterCounts[Tool.Shuffle] = 2;
    finish(g);
    expect(g.drainEvents().filter(e => e.type === 'calendar_win')).toEqual([
      { type: 'calendar_win', levelIndex: 24, firstClear: true, rewardGold: CALENDAR_GOLD },
    ]);
    const restored = game(1);
    restored.importProgress(g.exportProgress());
    restored.startCalendarLevel(24);
    finish(restored);
    expect(restored.drainEvents().filter(e => e.type === 'calendar_win')).toEqual([
      { type: 'calendar_win', levelIndex: 24, firstClear: false, rewardGold: 0 },
    ]);
    expect(restored.gold).toBe(balance + CALENDAR_GOLD);
  });

  it('allows a single time extension per attempt, even after closing and resuming a puzzle', () => {
    const g = game(1);
    g.tapSlot(0);
    g.tick(120);
    expect(g.reviveCalendarLevel()).toBe(true);
    const restored = game(2);
    restored.importProgress(g.exportProgress());
    restored.startCalendarLevel(1, true);
    expect(restored.getSnapshot().calendarRevived).toBe(true);
    expect(restored.timeLeft).toBe(30);
    restored.tick(30);
    expect(restored.reviveCalendarLevel()).toBe(false);
    restored.restartFromCheckpoint();
    expect(restored.getSnapshot().calendarRevived).toBe(false);
    expect(restored.timeLeft).toBe(90);
  });

  it('keeps the five extra moves when restoring a move-limited game', () => {
    const g = game(24);
    g.movesLeft = 1;
    g.tapSlot(3);
    g.tapSlot(4);
    expect(g.calendarStatus).toBe('lost_moves');
    expect(g.reviveCalendarLevel()).toBe(true);
    expect(g.canUndo).toBe(false);
    g.resumeMainCampaign();
    g.startCalendarLevel(24, true);
    expect(g.movesLeft).toBe(5);
    expect(g.getSnapshot().calendarRevived).toBe(true);
  });
});

describe('Calendar coin conservation', () => {
  it('can finish each of the 38 actual boards by collecting intact tiers, including hidden coins', () => {
    for (const level of CALENDAR_LEVELS) {
      const g = game(level.index);
      g.boosterCounts[Tool.Hammer] = 15;
      const steps = g.movesLeft;
      for (let turn = 0; turn < 15 && g.calendarStatus === 'playing'; turn++) {
        const target = g.slots.find((s) => s.coins.length)!;
        const tier = target.coins[target.coins.length - 1].tier;
        const before = identities(g.slots);
        expect(g.activateBooster(Tool.Hammer)).toBe(true);
        expect(g.tapSlot(target.index)).toBe(true);
        const events = g.drainEvents();
        const completed = events.filter((e) => e.type === 'slot_complete');
        expect(completed.some((e) => e.slotIndex === target.index && e.tier === tier)).toBe(true);
        const removed = new Set<number>();
        for (const e of completed) {
          const expected = before.filter(([, t]) => e.tier === t).map(([id]) => id);
          expect(expected).toHaveLength(10);
          expect(e.removedUids.sort((a, b) => a - b)).toEqual(expected);
          for (const id of expected) removed.add(id);
        }
        expect(identities(g.slots)).toEqual(before.filter(([id]) => !removed.has(id)));
        expect(
          g.slots.every((s) => s.coins.length <= 10 && s.coins[s.coins.length - 1]?.type !== CoinType.Hidden),
        ).toBe(true);
        expect(g.boosterCounts[Tool.Hammer]).toBe(14 - turn);
        expect(g.movesLeft).toBe(steps);
      }
      expect(g.calendarStatus, 'day ' + level.index).toBe('won');
    }
  });

  it('restores a mixed hidden board on undo without refunding charges or rewinding the timer', () => {
    const g = game(3);
    const before = JSON.stringify(g.slots);
    const hammer = g.boosterCounts[Tool.Hammer];
    const undo = g.boosterCounts[Tool.Undo];
    const time = g.timeLeft;
    expect(g.activateBooster(Tool.Hammer)).toBe(true);
    g.tick(3);
    expect(g.tapSlot(0)).toBe(true);
    expect(g.slots[0].state).toBe(SlotState.Completed);
    expect(g.activateBooster(Tool.Undo)).toBe(true);
    expect(JSON.stringify(g.slots)).toBe(before);
    expect(g.timeLeft).toBe(time - 3);
    expect(g.boosterCounts[Tool.Hammer]).toBe(hammer - 1);
    expect(g.boosterCounts[Tool.Undo]).toBe(undo - 1);
    expect(g.mergesTotal).toBe(0);
    expect(g.canUndo).toBe(false);
  });

  it('rejects empty, locked or incomplete sets before charging a hammer or recording a turn', () => {
    const g = game(24);
    g.boosterCounts[Tool.Hammer] = 0;
    g.gold = 180;
    const gold = g.gold;
    expect(g.activateBooster(Tool.Hammer)).toBe(true);
    expect(g.tapSlot(9)).toBe(false);
    expect(g.tapSlot(10)).toBe(false);
    g.slots[0].coins.splice(1, 1); // remove a buried coin of the same tier as the edge
    const before = identities(g.slots);
    expect(g.tapSlot(0)).toBe(false);
    expect(identities(g.slots)).toEqual(before);
    expect(g.gold).toBe(gold);
    expect(g.canUndo).toBe(false);
  });

  it('leaves a playable final pair even when a shuffle is used with one move left', () => {
    const g = game(24);
    g.movesLeft = 1;
    expect(g.activateBooster(Tool.Shuffle)).toBe(true);
    expect(g.calendarStatus).toBe('playing');
    const hint = g.getHint();
    expect(g.tapSlot(hint.sourceSlot) && g.tapSlot(hint.targetSlot)).toBe(true);
    expect(g.calendarStatus).toBe('won');
    expect(g.movesLeft).toBe(0);
  });

  it('keeps every remaining UID through a shuffle and exposes a playable chain on all 38 boards', () => {
    for (const level of CALENDAR_LEVELS) {
      const g = game(level.index);
      const before = identities(g.slots);
      expect(g.activateBooster(Tool.Shuffle)).toBe(true);
      expect(identities(g.slots)).toEqual(before);
      for (let i = 0; i < 15 && g.calendarStatus === 'playing'; i++) {
        const dest = g.slots.find(
          (s) =>
            s.coins.length &&
            s.coins.length < 10 &&
            s.coins.every((c) => c.type === CoinType.Default && c.tier === s.coins[0].tier) &&
            g.slots.some((other) => other !== s && other.coins[other.coins.length - 1]?.tier === s.coins[0].tier),
        );
        expect(dest).toBeDefined();
        const src = g.slots.find((s) => s !== dest && s.coins[s.coins.length - 1]?.tier === dest!.coins[0].tier);
        expect(src).toBeDefined();
        expect(g.tapSlot(src!.index)).toBe(true);
        expect(g.tapSlot(dest!.index)).toBe(true);
      }
      expect(g.calendarStatus, 'day ' + level.index).toBe('won');
    }
  });
});
