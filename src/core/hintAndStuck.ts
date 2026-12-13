// Slot restrictions and ranked move hints.

import { contiguousBlock, validMoveSpace } from './boosters';
import { calendarHint } from './calendarHints';
import { GAME_CONFIG } from './data/configData';
import { isCoinAllowedInSlot, isCoinCovered, isSlotActive, isTargetSlotSuitable } from './slotRules';
import {
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  SLOTS_PER_LINE,
  SlotState,
  type MoveHintResult,
  type SlotModel,
} from './types';

export { hasCalendarMove } from './calendarHints';
export { isCoinAllowedInSlot, isCoinCovered, isSlotActive, isTargetSlotSuitable } from './slotRules';

export interface CoinBundleInfo {
  coinType: CoinType;
  coinTier: number;
  count: number;
  isLocked: boolean; // strictly whether coin is inside a CoverData range
}

export function isSlotRented(slot: SlotModel): boolean {
  return slot.state === SlotState.RentOpened || slot.state === SlotState.RentLocked;
}

/** Exact `CoinsLogic.GetBoardFullness`: active non-rented slots only. */
export function getBoardFullness(slots: readonly SlotModel[]): number {
  let activeCount = 0;
  let totalCoins = 0;
  for (const s of slots) {
    if (s.state === SlotState.Opened) {
      activeCount++;
      totalCoins += s.coins.length;
    }
  }
  const cap = activeCount * COINS_PER_SLOT_CAPACITY;
  return cap < 1 ? 0 : totalCoins / cap;
}

/** Exact `CoinsLogic.GetAllCoinBundleInfos`: bottom-to-top run-length encoding by (type, tier, isCovered). */
export function getAllCoinBundleInfos(slot: SlotModel): CoinBundleInfo[] {
  const out: CoinBundleInfo[] = [];
  for (let i = 0; i < slot.coins.length; i++) {
    const c = slot.coins[i];
    const locked = isCoinCovered(slot, i);
    const prev = out[out.length - 1];
    if (prev && prev.coinType === c.type && prev.coinTier === c.tier && prev.isLocked === locked) {
      prev.count++;
    } else {
      out.push({ coinType: c.type, coinTier: c.tier, count: 1, isLocked: locked });
    }
  }
  return out;
}

const regular = (type: CoinType) => type === CoinType.Default || type === CoinType.Tied;

function pureStack(slot: SlotModel, tier: number): boolean {
  return !slot.covers.length && slot.coins.every(c => regular(c.type) && c.tier === tier);
}

function distance(a: number, b: number) {
  return Math.abs((a % SLOTS_PER_LINE) - (b % SLOTS_PER_LINE)) +
    Math.abs(Math.floor(a / SLOTS_PER_LINE) - Math.floor(b / SLOTS_PER_LINE));
}

export function findBestMoveHint(
  slots: readonly SlotModel[],
  canDealMode: boolean,
  calendar = false,
  movesLeft = 0,
): MoveHintResult {
  if (calendar) return calendarHint(slots, movesLeft);

  const active = slots.filter(isSlotActive);
  let best: MoveHintResult | undefined;
  let bestScore = -Infinity;
  for (const src of active) {
    const top = src.coins.length - 1;
    const edge = src.coins[top];
    if (!edge || isCoinCovered(src, top) ||
        edge.type === CoinType.Frozen || edge.type === CoinType.CageKey ||
        edge.type === CoinType.TrunkPart || edge.type === CoinType.Hidden ||
        (src.coins.length === COINS_PER_SLOT_CAPACITY && pureStack(src, edge.tier))) continue;

    const range = contiguousBlock(src, top);
    const count = top - range.start + 1;
    const below = src.coins[range.start - 1];
    const exposed = below && !isCoinCovered(src, range.start - 1);
    const unlocks = exposed && (below.type === CoinType.Hidden || below.type === CoinType.CageKey);
    const separates = below && !(exposed && regular(below.type) && regular(edge.type) && below.tier === edge.tier);

    for (const dst of active) {
      if (!validMoveSpace(src, range, dst, false) || !isCoinAllowedInSlot(dst, edge.type, edge.tier) ||
          !isTargetSlotSuitable(dst, edge)) continue;
      const size = dst.coins.length;
      const target = dst.coins[size - 1];
      if (target && isCoinCovered(dst, size - 1)) continue;
      const rainbow = edge.type === CoinType.Rainbow || target?.type === CoinType.Rainbow;
      const tier = edge.type === CoinType.Rainbow ? target?.tier : edge.tier;
      if (edge.type === CoinType.Rainbow && target?.type === CoinType.Rainbow) continue;
      const pure = !!target && (regular(edge.type) || edge.type === CoinType.Rainbow) &&
        (rainbow ? !dst.covers.length && dst.coins.every(c =>
          c.type === CoinType.Rainbow || regular(c.type) && c.tier === tier) : pureStack(dst, tier));
      const merge = pure && tier > 0 && size + count >= COINS_PER_SLOT_CAPACITY;
      const joins = target && edge.type === target.type && edge.tier === target.tier && edge.groupId === target.groupId;
      const resolves = rainbow && (regular(edge.type) || target && regular(target.type));

      // Demand irreversible progress: merge, reveal, join two runs, or remove
      // a boundary. Do not shuttle a pure pile via an empty slot or bury a box.
      if (!merge) {
        if (size + count > COINS_PER_SLOT_CAPACITY) continue;
        if (!target ? !separates : !joins && !resolves && !(pure && (!below || separates))) continue;
      }
      const linked = exposed && !unlocks && regular(below.type) && active.some(s => {
        if (s === src || s === dst) return false;
        const last = s.coins.length - 1;
        const c = s.coins[last];
        return c && regular(c.type) && c.tier === below.tier && !isCoinCovered(s, last);
      });
      const fullMove = size + count <= COINS_PER_SLOT_CAPACITY;
      const score = (merge ? 200 : 0) + (pure ? 40 : 0) + (target ? 15 : 0) +
        (fullMove ? unlocks ? 35 : !below ? 20 : linked ? 18 : 0 : 0) +
        (resolves ? 8 : 0) + size - distance(src.index, dst.index) * 0.1;
      if (score > bestScore) {
        bestScore = score;
        best = { kind: 'move', sourceSlot: src.index, targetSlot: dst.index };
      }
    }
  }
  if (best) return best;

  const mixed = active.filter(s => {
    const first = s.coins[0];
    return first && s.coins.some(c => !regular(c.type) || c.tier !== first.tier);
  });
  const cfg = GAME_CONFIG.moveHint;
  const deal = canDealMode && getBoardFullness(slots) < cfg.dealHintMaxBoardFullness &&
    mixed.length <= cfg.dealHintMaxMixedTierSlots;
  return { kind: deal ? 'deal' : 'none', sourceSlot: -1, targetSlot: -1 };
}
