import { describe, it, expect } from 'vitest';
import { PocketSortEngine } from '../src/core/engine';
import { readJournal } from '../src/core/journal';
import { resolveStageData } from '../src/core/progress';
import { BoosterType } from '../src/core/types';
import { firstStage, Preview, supplies } from '../src/preview';

function player() {
  const engine = new PocketSortEngine();
  engine.tapSlot(0);
  engine.tapSlot(1);
  engine.completedCalendars.add(1);
  engine.gold = 742;
  return { engine, journal: readJournal({ highest: 6, claimed: 1, best: { 1: 20 } }, 2, engine.completedCalendars),
    muted: true, vibration: false, dayResult: '', showTitle: false };
}

describe('GM trial profiles', () => {
  it('opens the real tutorial and restores the original after multiple jumps and fresh starts', () => {
    const gm = new Preview(), original = player();
    const before = original.engine.exportProgress();
    const start = gm.start(original, 'fresh');
    expect(start.showTitle).toBe(false);
    expect(start.engine.exportProgress()).toEqual(new PocketSortEngine().exportProgress());
    expect(start.journal).toEqual({ highest: 2, claimed: 0, best: {} });
    gm.adjust(start.engine, 'gm_gold');
    gm.step(123);
    const late = gm.start(start, 'jump');
    expect(late.engine.playerLevel).toBe(124);
    expect(late.engine.gold).toBe(1120);
    gm.calendar = true;
    gm.step(100);
    const day = gm.start(late, 'jump');
    expect(day.engine.calendarIndex).toBe(38);
    gm.step(-100);
    expect(gm.level).toBe(1);
    gm.start(day, 'fresh');
    expect(gm.restore()).toBe(original);
    expect(original.engine.exportProgress()).toEqual(before);
    expect(gm.active).toBe(false);
    expect(gm.restore()).toBeUndefined();
  });

  it('does not share inventory, journal, or board state, and never changes original resources', () => {
    const gm = new Preview(), original = player();
    gm.adjust(original.engine, 'gm_no_gold');
    const copy = gm.start(original, 'copy');
    gm.adjust(original.engine, 'gm_no_tools');
    expect(copy.engine.slots).toEqual(original.engine.slots);
    expect(copy.engine.slots[0]).not.toBe(original.engine.slots[0]);
    copy.journal.best[1] = 55;
    copy.engine.completedCalendars.clear();
    gm.adjust(copy.engine, 'gm_no_gold');
    expect(copy.engine.boosterCounts[BoosterType.Undo]).toBe(2);
    expect(copy.engine.activateBooster(BoosterType.Hammer)).toBe(true);
    gm.adjust(copy.engine, 'gm_no_tools');
    expect(copy.engine.activeBooster).toBe(BoosterType.None);
    gm.adjust(copy.engine, 'gm_tools');
    expect(copy.engine.gold).toBe(0);
    for (const id of supplies) expect(copy.engine.boosterCounts[id]).toBe(5);
    expect(original.engine.gold).toBe(742);
    expect(original.engine.boosterCounts[BoosterType.Undo]).toBe(2);
    expect(original.journal.best[1]).toBe(20);
    expect(original.engine.completedCalendars.has(1)).toBe(true);
  });

  it('copies the current calendar puzzle and restores its undo history and exact clock', () => {
    const gm = new Preview(), original = player();
    original.engine.startCalendarLevel(1);
    const hint = original.engine.getHint();
    original.engine.tapSlot(hint.sourceSlot);
    original.engine.tapSlot(hint.targetSlot);
    original.engine.tick(7.25);
    const trial = gm.start(original, 'copy');
    expect(trial.engine.slots).toEqual(original.engine.slots);
    expect(trial.engine.timeLeft).toBe(original.engine.timeLeft);
    trial.engine.tick(10);
    const back = gm.restore()!;
    expect(back.engine.timeLeft).toBe(trial.engine.timeLeft + 10);
    expect(back.engine.canUndo).toBe(true);
  });

  it('selects the first goal of each visible level even across the repeating table', () => {
    for (const level of [...Array.from({ length: 260 }, (_, i) => i + 1), 10000]) {
      const stage = firstStage('full', level);
      expect(resolveStageData('full', stage).playerLevel).toBe(level);
      if (stage) expect(resolveStageData('full', stage - 1).playerLevel).toBe(level - 1);
    }
  });
});
