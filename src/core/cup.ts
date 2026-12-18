import { PocketSortEngine } from './engine';
import { SeededDealRandom } from './rng';
import { hasCalendarMove } from './hintAndStuck';

export const ROUNDS = 10;
export const PAGE = 5;
// Measured lengths of complete, legal solutions (see cup.test). A player can
// save moves by planning ahead; the final rounds leave just two spare moves.
const puzzles = [[6,65],[12,67],[15,66],[17,43],[18,64],[20,43],[21,66],[24,43],
  [26,66],[27,56],[29,42],[30,45],[31,41],[32,40],[33,42],[34,68],[35,91],[36,68],[37,90],[38,93]];
export function cupDay(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export function cupCourse(day: string) {
  const random = new SeededDealRandom(Number(day.replace(/-/g, '')) ^ 0x7fe3a841);
  const bag = [...puzzles];
  const pick = (pool: number[][], count: number) => Array.from({ length: count },
    () => pool.splice(random.rangeInt(0, pool.length), 1)[0]);
  const rounds = [...pick(bag.filter(x => x[1] < 60), 3), ...pick(bag.filter(x => x[1] >= 60 && x[1] < 80), 5),
    ...pick(bag.filter(x => x[1] >= 80), 2)];
  return rounds.map(([id, solution], i) => ({ id, limit: solution + (i < 3 ? 6 : i < 8 ? 4 : 2) }));
}

export type Rescue = 'revive' | 'restart';
export type Entry = {
  day: string; cleared: number; moves: number; used: boolean;
  path: number[]; revived: boolean; failed: boolean;
};
export type Row = { rank: number; name: string; avatarSeed?: string; avatarUrl?: string; cleared: number; moves: number; mine: boolean };
export interface Standings {
  day: string; count: number; pages: number; page: number;
  rows: Row[]; me?: Row; entry?: Entry;
}
export function newEntry(day: string): Entry {
  return { day, cleared: 0, moves: 0, path: [], revived: false, used: false, failed: false };
}

export function prepareRound(game: PocketSortEngine, run: Entry) {
  const spec = cupCourse(run.day)[run.cleared];
  if (!spec) throw Error('finished');
  game.startCalendarLevel(spec.id);
  game.movesLeft = spec.limit;
  game.drainEvents();
}

export function replayRound(game: PocketSortEngine, run: Entry) {
  prepareRound(game, run);
  for (const code of run.path) {
    if (code === -1) {
      if (!game.reviveCalendarLevel()) throw Error('revive');
    } else if (!Number.isInteger(code) || code < 0 || code > 239 ||
        !game.tapSlot(code >> 4) || !game.tapSlot(code & 15) || !game.drainEvents().some(e => e.type === 'move')) {
      throw Error('move');
    }
  }
  game.drainEvents();
  return game.calendarStatus;
}

// Validate every submitted move using the same board rules as the client.
// The server owns the score, revives and the already accepted path prefix.
export function advance(run: Entry, path: number[]) {
  if (run.cleared >= ROUNDS || !Array.isArray(path) || path.length > 160 ||
      path.length < run.path.length || run.path.some((v, i) => path[i] !== v) ||
      path.slice(run.path.length).some(v => !Number.isInteger(v) || v < 0)) throw Error('stale');
  const g = new PocketSortEngine();
  const state = replayRound(g, { ...run, path });
  const next = { ...run, path: path.slice() };
  if (state === 'won') {
    next.cleared++;
    next.moves += path.length - Number(run.revived);
    next.path = [];
    next.failed = next.revived = false;
  } else next.failed = state !== 'playing' || !hasCalendarMove(g.slots);
  return next;
}
export function rescue(run: Entry, action: Rescue) {
  if (run.used || run.cleared >= ROUNDS || (action !== 'revive' && action !== 'restart')) throw Error('spent');
  const next = { ...run, used: true, failed: false };
  if (action === 'restart') return { ...next, path: [] };
  if (!run.failed) throw Error('still playing');
  const game = new PocketSortEngine();
  replayRound(game, run);
  if (!game.reviveCalendarLevel() || !hasCalendarMove(game.slots)) throw Error('restart required');
  next.path = [...run.path, -1];
  next.revived = true;
  return next;
}
