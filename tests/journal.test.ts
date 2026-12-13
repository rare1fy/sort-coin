import { describe, expect, it } from 'vitest';
import { CALENDAR_LEVELS } from '../src/core/data/calendarLevels';
import { PocketSortEngine } from '../src/core/engine';
import { collectStamp, nextChallenge, nextStamp, readJournal, recordClear } from '../src/core/journal';
import { BoosterType as Tool } from '../src/core/types';
import { SaveSlot } from '../src/platform/saveSlot';

describe('Coin collection', () => {
  it('credits existing tiers, issues the correct item once and keeps it through a retry', () => {
    const g = new PocketSortEngine();
    const book = readJournal(undefined, 6, g.completedCalendars);
    const stock = g.boosterCounts[Tool.Hammer];
    expect(nextStamp(book)).toEqual({ ready: true, target: 3, tool: Tool.Hammer });
    expect(collectStamp(book, 6, g.boosterCounts)).toBe(false);
    expect(collectStamp(book, 3, g.boosterCounts)).toBe(true);
    expect(collectStamp(book, 3, g.boosterCounts)).toBe(false);
    g.restartFromCheckpoint();
    const loaded = readJournal(JSON.parse(JSON.stringify(book)), g.lastOpenedTier, g.completedCalendars);
    expect(g.boosterCounts[Tool.Hammer]).toBe(stock + 1);
    expect(collectStamp(loaded, 6, g.boosterCounts)).toBe(true);
    expect(collectStamp(loaded, 9, g.boosterCounts)).toBe(false);
  });

  it('preserves the best normal clear including zero moves, without crediting extensions', () => {
    const g = new PocketSortEngine();
    const book = readJournal(undefined, 2, g.completedCalendars);
    g.startCalendarLevel(6);
    const clear = { ...g.getSnapshot(), movesLeft: 0 };
    expect(recordClear(book, clear, 50)).toContain('首通 +50');
    expect(book.best[6]).toBe(0);
    expect(recordClear(book, { ...clear, movesLeft: 2 }, 0)).toContain('新纪录');
    recordClear(book, { ...clear, calendarRevived: true, movesLeft: 5 }, 0);
    recordClear(book, { ...clear, movesLeft: 1 }, 0);
    expect(book.best[6]).toBe(2);
    g.startCalendarLevel(1);
    recordClear(book, { ...g.getSnapshot(), timeLeft: 7.1 }, 0);
    expect(book.best[1]).toBe(8);
    expect(readJournal(book, 2, new Set([1, 6]))).toEqual(book);
  });

  it('ignores impossible and incomplete records, and routes around completed days', () => {
    const days = new Set(CALENDAR_LEVELS.map(d => d.index));
    expect(nextChallenge(38, days)).toBeUndefined();
    days.delete(2);
    expect(nextChallenge(38, days)).toBe(2);
    expect(nextChallenge(1, days)).toBe(2);
    const book = readJournal({ highest: NaN, claimed: 8, best: { 1: 91, 2: 2, 6: -1 } }, 2, days);
    expect(book).toEqual({ highest: 2, claimed: 0, best: {} });
  });
});

describe('On-device progress', () => {
  const memory = () => {
    const map = new Map<string, string>();
    return {
      readStore: (key: string) => map.get(key) ?? null,
      writeStore: (key: string, value: string) => { map.set(key, value); },
    };
  };

  it('recovers a broken JSON save without paying out a collection prize again', () => {
    const store = memory();
    const data = { progress: { gold: 322 }, journal: { highest: 5, claimed: 1 } };
    new SaveSlot(store, 'game').save(data);
    store.writeStore('game', '{');
    const recovered = new SaveSlot(store, 'game');
    expect(recovered.load()).toEqual(data);
    expect(recovered.notice).toContain('恢复');
    recovered.save(data);
    expect(JSON.parse(store.readStore('game')!)).toEqual(data);
    expect(recovered.notice).toBe('');
  });

  it('warns about unavailable storage and never overwrites another tab on page hide', () => {
    const store = memory();
    const first = new SaveSlot(store, 'game');
    const second = new SaveSlot(store, 'game');
    first.load();
    second.load();
    const data = { progress: { gold: 360 } };
    first.save(data);
    second.save({ progress: { gold: 100 } });
    expect(second.notice).toContain('其他窗口');
    expect(new SaveSlot(store, 'game').load()).toEqual(data);
    const denied = new SaveSlot({ ...store, writeStore: () => {} }, 'other');
    denied.save(data);
    expect(denied.notice).toContain('未能保存');
  });
});
