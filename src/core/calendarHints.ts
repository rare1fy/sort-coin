import { COINS_PER_SLOT_CAPACITY as CAP, CoinType, type MoveHintResult, type SlotModel } from './types';
import { isSlotActive } from './slotRules';

/**
 * A partial pour between two crowded stacks can be undone forever. For a
 * given colour, the total spare room stays constant until an entire visible
 * run can leave its stack. Check that condition before suggesting a rescue.
 */
export function hasCalendarMove(slots: readonly SlotModel[]): boolean {
  const space = new Map<number, number>();
  let empty = false;
  for (const slot of slots) {
    if (!isSlotActive(slot)) continue;
    const coins = slot.coins;
    if (!coins.length) { empty = true; continue; }
    const tier = coins[coins.length - 1].tier;
    space.set(tier, (space.get(tier) ?? 0) + CAP - coins.length);
  }
  for (const slot of slots) {
    const coins = slot.coins;
    if (!isSlotActive(slot) || !coins.length) continue;
    const tier = coins[coins.length - 1].tier;
    let start = coins.length;
    while (start && coins[start - 1].type === CoinType.Default && coins[start - 1].tier === tier) start--;
    if ((empty && start > 0) || (space.get(tier) ?? 0) >= CAP - start) return true;
  }
  return false;
}

// A pile holds one code unit per coin. The low bit marks a face-down coin.
// Keep closed sockets distinct from empty ones, including when caching paths.
const CLOSED = '\0', SEP = '\u0001';
const MAX_STATES = 420;
const MAX_DEPTH = 120;
type Step = { sourceSlot: number; targetSlot: number; count: number; finish: boolean; priority: number };
type Route = Map<string, { step: Step; movesNeeded: number }>;
const routes = new WeakMap<readonly SlotModel[], Route>();

function runStart(pile: string): number {
  let i = pile.length;
  while (i && pile[i - 1] === pile[pile.length - 1]) i--;
  return i;
}

function afterMove(board: string[], step: Step): string[] {
  const { sourceSlot: a, targetSlot: b, count, finish } = step;
  const next = board.slice();
  const rest = board[a].slice(0, -count);
  const edge = rest.charCodeAt(rest.length - 1);
  if (edge & 1) {
    const start = runStart(rest);
    next[a] = rest.slice(0, start) + String.fromCharCode(edge - 1).repeat(rest.length - start);
  } else next[a] = rest;
  next[b] = finish ? CLOSED : board[b] + board[a].slice(-count);
  return next;
}

function candidates(board: string[], previousTarget: number): Step[] {
  const starts = board.map(runStart);
  const result: Step[] = [];
  for (let i = 0; i < board.length; i++) {
    const src = board[i];
    if (!src || src === CLOSED || i === previousTarget) continue;
    const size = src.length - starts[i];
    let triedEmpty = false;
    for (let j = 0; j < board.length; j++) {
      const dst = board[j];
      if (i === j || dst.length >= CAP) continue;
      if (dst) {
        if (dst[dst.length - 1] !== src[src.length - 1]) continue;
      } else {
        if (triedEmpty || !starts[i]) continue;
        triedEmpty = true;
      }
      const count = Math.min(CAP - dst.length, size);
      const split = count < size;
      if (split && !starts[i]) continue;
      const finish = !starts[j] && dst.length + count === CAP;
      // Prefer a collection, a pure destination, then revealing a new face.
      // Favour fuller mixed piles over spending the last empty socket.
      let priority = finish ? 100 : !dst ? 3.5 : !starts[j] ? 50 + dst.length : dst.length;
      if (src.charCodeAt(starts[i] - 1) & 1) priority += 20;
      if (split) priority -= 40;
      result.push({ sourceSlot: i, targetSlot: j, count, finish, priority });
    }
  }
  return result.sort((a, b) => b.priority - a.priority);
}

function plan(initial: string[], moves: number): Route {
  const route: Route = new Map();
  const visited = new Map<string, number>();
  let budget = MAX_STATES;
  function solve(board: string[], left: number, previousTarget: number): boolean {
    if (--budget < 0) return false;
    let coins = 0, runs = 0;
    for (const pile of board) {
      if (pile === CLOSED) continue;
      coins += pile.length;
      for (let i = 0; i < pile.length; i++) {
        if (!i || (pile.charCodeAt(i) >> 1) !== (pile.charCodeAt(i - 1) >> 1)) runs++;
      }
    }
    if (!coins) return true;
    // A pour can join at most two runs. Allow the last run of each colour
    // to disappear for free when a complete set is collected.
    if (!left || runs - coins / CAP > left) return false;
    const key = board.slice().sort().join(SEP);
    if ((visited.get(key) ?? -1) >= left) return false;
    visited.set(key, left);
    for (const step of candidates(board, previousTarget)) {
      if (solve(afterMove(board, step), left - 1, step.targetSlot)) {
        route.set(board.join(SEP), { step, movesNeeded: route.size + 1 });
        return true;
      }
      if (budget <= 0 || step.finish) break;
    }
    return false;
  }
  solve(initial, Math.min(MAX_DEPTH, moves || MAX_DEPTH), -1);
  return route;
}

function fallback(board: string[]): Step | undefined {
  const options = candidates(board, -1);
  const size = board.map(p => p.length - runStart(p));
  const whole = options.find(s => s.count === size[s.sourceSlot]);
  if (whole) return whole;

  // A run may fit only across several destinations. Drain the shortest
  // such run first. After a split it remains the shortest and can finish
  // draining, so the following hint cannot simply pour the coins back.
  const room = board.map(() => 0);
  for (const s of options) room[s.sourceSlot] += s.count;
  let best: Step | undefined;
  for (const option of options) {
    const i = option.sourceSlot;
    if (room[i] >= size[i] && (!best || size[i] < size[best.sourceSlot])) best = option;
  }
  return best;
}

/** Only the next visible move leaves the planner. Never mutate live slots or use game RNG. */
export function calendarHint(slots: readonly SlotModel[], moves: number): MoveHintResult {
  const none: MoveHintResult = { kind: 'none', sourceSlot: -1, targetSlot: -1 };
  if (!hasCalendarMove(slots)) return none;
  const board = slots.map(s => !isSlotActive(s) ? CLOSED :
    s.coins.map(c => String.fromCharCode(c.tier * 2 + Number(c.type === CoinType.Hidden))).join(''));
  const key = board.join(SEP);
  let saved = routes.get(slots)?.get(key);
  if (!saved || (moves > 0 && saved.movesNeeded > moves)) {
    const route = plan(board, moves);
    routes.set(slots, route);
    saved = route.get(key);
  }
  // Off-route boards can exceed the search budget. Offer a productive move
  // without recommending a paid tool or wasting moves on a reversible split.
  const step = saved?.step ?? fallback(board);
  return step ? { kind: 'move', sourceSlot: step.sourceSlot, targetSlot: step.targetSlot } : none;
}
