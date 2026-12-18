import { describe, expect, it } from 'vitest';
import {
  advance, cupCourse, cupDay, newEntry, prepareRound, replayRound, rescue, ROUNDS, type Entry,
} from '../src/core/cup';
import { PocketSortEngine } from '../src/core/engine';
import { SingleLevelFailType } from '../src/core/types';

const day = '2026-12-13';

// Play legal transfers on the actual board. No direct changes to the coins,
// move budget or score, so the same path can be replayed for ranking.
function solve(entry: Entry) {
  const game = new PocketSortEngine();
  prepareRound(game, entry);
  expect(game.calendarFailType).toBe(SingleLevelFailType.Moves);
  const path: number[] = [];
  const limit = game.movesLeft;
  while (game.calendarStatus === 'playing' && path.length < limit) {
    const hint = game.getHint();
    if (hint.kind !== 'move' || !game.tapSlot(hint.sourceSlot) || !game.tapSlot(hint.targetSlot)) {
      throw Error('No legal hint on puzzle ' + game.calendarIndex);
    }
    path.push((hint.sourceSlot << 4) | hint.targetSlot);
    game.drainEvents();
  }
  expect(game.calendarStatus, 'puzzle ' + game.calendarIndex).toBe('won');
  return path;
}

describe('Daily cup', () => {
  it('uses the same ten distinct rounds until midnight in China, then draws another course', () => {
    const before = Date.parse('2026-12-13T15:59:59.999Z');
    expect(cupDay(before)).toBe(day);
    expect(cupDay(before + 1)).toBe('2026-12-14');
    const course = cupCourse(day);
    expect(course).toHaveLength(10);
    expect(new Set(course.map(round => round.id)).size).toBe(10);
    expect(cupCourse(cupDay(before - 3600000))).toEqual(course);
    expect(cupCourse(cupDay(before + 1))).not.toEqual(course);
    expect(newEntry(cupDay(before + 1))).toMatchObject({ cleared: 0, moves: 0, used: false, path: [] });
  });

  it('has a solution within the move budget for every puzzle in the rotating pool', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 45; i++) {
      const date = cupDay(Date.UTC(2026, 11, 13 + i));
      const course = cupCourse(date);
      expect(new Set(course.map(r => r.id)).size).toBe(ROUNDS);
      course.forEach(({ id, limit }, cleared) => {
        if (seen.has(id)) return;
        seen.add(id);
        const path = solve({ ...newEntry(date), cleared });
        expect(limit - path.length).toBeGreaterThanOrEqual(cleared < 3 ? 6 : cleared < 8 ? 4 : 2);
      });
    }
    expect(seen.size).toBe(20);
  });

  it('replays partial saves, counts only completed rounds, and closes the result after ten wins', () => {
    let run = newEntry(day);
    let score = 0;
    for (let i = 0; i < ROUNDS; i++) {
      const path = solve(run);
      const partial = advance(run, path.slice(0, 5));
      expect(partial).toMatchObject({ moves: score, cleared: i, failed: false });
      const game = new PocketSortEngine();
      expect(replayRound(game, partial)).toBe('playing');
      expect(game.movesLeft).toBe(cupCourse(day)[i].limit - 5);
      run = advance(partial, path);
      score += path.length;
      expect(run).toMatchObject({ moves: score, cleared: i + 1, path: [], failed: false });
    }
    expect(() => advance(run, [])).toThrow();
    expect(() => prepareRound(new PocketSortEngine(), run)).toThrow();
    expect(() => rescue(run, 'restart')).toThrow();
  });

  it('rejects invalid transfers, rewrites, fake revives and moves after victory', () => {
    const run = newEntry(day);
    const path = solve(run);
    const partial = advance(run, path.slice(0, 3));
    for (const bad of [[-1], [0], [1.5], [240], Array(161).fill(path[0]), [...path, path[0]]]) {
      expect(() => advance(run, bad)).toThrow();
    }
    expect(() => advance(partial, path.slice(0, 2))).toThrow('stale');
    expect(() => advance(partial, [path[1], ...path.slice(1)])).toThrow('stale');
    expect(() => advance(partial, [...partial.path, -1])).toThrow('stale');
    expect(() => rescue(partial, 'revive')).toThrow();
    expect(partial.path).toEqual(path.slice(0, 3));
  });

  it('charges restart and revive to one shared opportunity for the entire course', () => {
    // Puzzle 6 has five empty pockets. Shuttle a pure pile between two of
    // them three times to run out of moves exactly two moves before victory.
    const run = { ...newEntry(day), cleared: cupCourse(day).findIndex(r => r.id === 6), moves: 300 };
    const solution = solve(run);
    const first = solution.findIndex(code => (code & 15) >= 10);
    expect(first).toBeGreaterThanOrEqual(0);
    const a = solution[first] & 15;
    const b = a === 10 ? 11 : 10;
    const delay = [(a << 4) | b, (b << 4) | a];
    const path = [...solution.slice(0, first + 1), ...delay, ...delay, ...delay, ...solution.slice(first + 1)];
    const failed = advance(run, path.slice(0, -2));
    expect(failed.failed).toBe(true);
    expect(() => advance(failed, path)).toThrow();

    const revived = rescue(failed, 'revive');
    expect(revived).toMatchObject({ used: true, failed: false, revived: true, path: [...failed.path, -1] });
    expect(() => rescue(revived, 'restart')).toThrow('spent');
    const won = advance(revived, [...revived.path, ...path.slice(-2)]);
    expect(won).toMatchObject({ cleared: run.cleared + 1, moves: run.moves + path.length, used: true, revived: false });
    expect(() => rescue(won, 'restart')).toThrow('spent');

    const restarted = rescue(failed, 'restart');
    expect(restarted).toEqual({ ...run, used: true });
    expect(() => rescue(restarted, 'revive')).toThrow('spent');
    expect(() => rescue(restarted, 'restart')).toThrow('spent');
    expect(advance(restarted, solution)).toMatchObject({ moves: run.moves + solution.length, used: true });
  });
});
