// Exact `MoveHintLogic`, `MoveHintSystem` fallback, and `NoMoreMovesSystem` verified verbatim from `libil2cpp.so`.

import { GAME_CONFIG } from './data/configData';
import {
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  SLOTS_PER_LINE,
  SlotState,
  type MoveHintResult,
  type SlotModel,
} from './types';

export const enum HintRank {
  None = 0,
  Merge = 1,
  SlotCleared = 2,
  LinkedTierOpened = 3,
  Consolidation = 4,
  Deal = 5,
}

export interface CoinBundleInfo {
  coinType: CoinType;
  coinTier: number;
  count: number;
  isLocked: boolean; // strictly whether coin is inside a CoverData range
}

const ITEMS_COIN_TYPES = new Set<CoinType>([
  CoinType.CageKey,
  CoinType.Puzzle,
  CoinType.TrunkPart,
]);

export function isSlotActive(slot: SlotModel): boolean {
  return slot.state === SlotState.Opened || slot.state === SlotState.RentOpened;
}

export function isSlotRented(slot: SlotModel): boolean {
  return slot.state === SlotState.RentOpened || slot.state === SlotState.RentLocked;
}

export function isCoinCovered(slot: SlotModel, coinIdx: number): boolean {
  for (const c of slot.covers) {
    if (coinIdx >= c.startIndex && coinIdx < c.startIndex + c.coinsCount) return true;
  }
  return false;
}

/** Exact `SlotTagLogic.IsCoinAllowedInSlot` */
export function isCoinAllowedInSlot(slot: SlotModel, coinType: CoinType, coinTier: number): boolean {
  if (coinType === CoinType.Rainbow) return true;
  if (!slot.slotTag) return true;
  if (coinType === CoinType.Boxed || ITEMS_COIN_TYPES.has(coinType)) return false;
  return slot.slotTag.coinTier === coinTier;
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

function hasAnyMechanicInSlot(slot: SlotModel): boolean {
  if (slot.covers.length > 0) return true;
  for (const c of slot.coins) {
    if (c.type !== CoinType.Default) return true;
  }
  return false;
}

/**
 * Exact `MoveHintLogic.FindBestMove` + `MoveHintSystem.CanSuggestDeal`.
 */
export function findBestMoveHint(
  slots: readonly SlotModel[],
  canDealMode: boolean,
): MoveHintResult {
  const n = slots.length;
  const available: boolean[] = new Array(n).fill(false);
  const packs: CoinBundleInfo[][] = new Array(n);

  for (let i = 0; i < n; i++) {
    const s = slots[i];
    const avail = isSlotActive(s) && !hasAnyMechanicInSlot(s) && s.slotTag === null;
    available[i] = avail;
    packs[i] = avail ? getAllCoinBundleInfos(s) : [];
  }

  const isMovablePack = (p: CoinBundleInfo) => !p.isLocked && p.coinType === CoinType.Default;
  const isSameTierEdge = (p: CoinBundleInfo, tier: number) =>
    !p.isLocked && p.coinType === CoinType.Default && p.coinTier === tier;

  interface Candidate {
    rank: HintRank;
    sourceSlot: number;
    targetSlot: number;
    targetPackCount: number;
  }

  let best: Candidate | null = null;

  const isBetter = (cand: Candidate, cur: Candidate): boolean => {
    if (cand.rank !== cur.rank) return cand.rank < cur.rank;
    if (cand.targetPackCount !== cur.targetPackCount) {
      return cand.targetPackCount > cur.targetPackCount;
    }
    const dist = (a: number, b: number) =>
      Math.abs((a % SLOTS_PER_LINE) - (b % SLOTS_PER_LINE)) +
      Math.abs(Math.floor(a / SLOTS_PER_LINE) - Math.floor(b / SLOTS_PER_LINE));
    const cd = dist(cand.sourceSlot, cand.targetSlot);
    const bd = dist(cur.sourceSlot, cur.targetSlot);
    if (cd !== bd) return cd < bd;
    return cand.sourceSlot % SLOTS_PER_LINE < cur.sourceSlot % SLOTS_PER_LINE;
  };

  for (let src = 0; src < n; src++) {
    if (!available[src] || packs[src].length === 0) continue;
    const srcPacks = packs[src];
    const srcTop = srcPacks[srcPacks.length - 1];
    if (!isMovablePack(srcTop)) continue;

    for (let tgt = 0; tgt < n; tgt++) {
      if (tgt === src || !available[tgt]) continue;
      const tgtPacks = packs[tgt];
      const tgtCount = slots[tgt].coins.length;
      if (tgtPacks.length > 0) {
        const tgtTop = tgtPacks[tgtPacks.length - 1];
        if (!isSameTierEdge(tgtTop, srcTop.coinTier)) continue;
      }

      const freeSpace = COINS_PER_SLOT_CAPACITY - tgtCount;
      const movedCount = Math.min(srcTop.count, freeSpace);
      if (movedCount <= 0) continue;
      const isSplit = movedCount < srcTop.count;

      let rank = HintRank.None;
      // Rank 1: Merge (checked BEFORE isSplit — partial split completing a 10-stack IS Rank 1!)
      if (tgtCount + movedCount === COINS_PER_SLOT_CAPACITY && tgtPacks.length < 2) {
        rank = HintRank.Merge;
      } else if (!isSplit) {
        if (tgtPacks.length !== 0 && srcPacks.length === 1) {
          rank = HintRank.SlotCleared;
        } else {
          // Rank 3: LinkedTierOpened
          let linked = false;
          if (srcPacks.length >= 2) {
            const opened = srcPacks[srcPacks.length - 2];
            if (isMovablePack(opened)) {
              for (let k = 0; k < n; k++) {
                if (k === src || k === tgt || !available[k] || packs[k].length === 0) continue;
                const topK = packs[k][packs[k].length - 1];
                if (isSameTierEdge(topK, opened.coinTier)) {
                  linked = true;
                  break;
                }
              }
            }
          }
          if (linked) {
            rank = HintRank.LinkedTierOpened;
          } else if (tgtPacks.length !== 0) {
            rank = HintRank.Consolidation;
          }
        }
      }

      if (rank === HintRank.None) continue;
      const targetPackCount = tgtPacks.length > 0 ? tgtPacks[tgtPacks.length - 1].count : 0;
      const cand: Candidate = { rank, sourceSlot: src, targetSlot: tgt, targetPackCount };
      if (!best || isBetter(cand, best)) {
        best = cand;
      }
    }
  }

  if (best) {
    return { kind: 'move', sourceSlot: best.sourceSlot, targetSlot: best.targetSlot };
  }

  if (canDealMode) {
    const fullness = getBoardFullness(slots);
    let mixedTierSlots = 0;
    for (let i = 0; i < n; i++) {
      const sp = packs[i];
      if (sp.length <= 1) continue;
      const firstTier = sp[0].coinTier;
      if (sp.some((p) => p.coinTier !== firstTier)) mixedTierSlots++;
    }
    if (
      fullness < GAME_CONFIG.moveHint.dealHintMaxBoardFullness &&
      mixedTierSlots <= GAME_CONFIG.moveHint.dealHintMaxMixedTierSlots
    ) {
      return { kind: 'deal', sourceSlot: -1, targetSlot: -1 };
    }
  }

  return { kind: 'none', sourceSlot: -1, targetSlot: -1 };
}

function canAnyEdgeCoinEnterSlot(slots: readonly SlotModel[], targetIdx: number): boolean {
  const target = slots[targetIdx];
  for (let i = 0; i < slots.length; i++) {
    if (i === targetIdx) continue;
    const s = slots[i];
    if (!isSlotActive(s) || s.coins.length === 0) continue;
    const top = s.coins[s.coins.length - 1];
    if (isCoinAllowedInSlot(target, top.type, top.tier)) return true;
  }
  return false;
}

/**
 * Exact `NoMoreMovesSystem.CheckConditions` (returns `true` if player is NOT stuck).
 */
export function hasAnyAvailableAction(
  slots: readonly SlotModel[],
  isMergeReadyFn: (slot: SlotModel) => boolean,
  allowDealThreshold = true,
): boolean {
  // 1. Any MergeReadySlot
  for (const s of slots) {
    if (isSlotActive(s) && isMergeReadyFn(s)) return true;
  }

  // 2. Board fullness < 0.95 (room to deal in Main mode)
  if (allowDealThreshold && getBoardFullness(slots) < 0.95) {
    return true;
  }

  // 3. Any empty active slot (including RentOpened) that can receive at least one edge coin
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (isSlotActive(s) && s.coins.length === 0) {
      if (!s.slotTag || canAnyEdgeCoinEnterSlot(slots, i)) return true;
    }
  }

  // 4. Pairwise top-bundle move check across all active slots (including RentOpened)
  const activeIndices: number[] = [];
  const packsMap = new Map<number, CoinBundleInfo[]>();
  for (let i = 0; i < slots.length; i++) {
    if (isSlotActive(slots[i]) && slots[i].coins.length > 0) {
      activeIndices.push(i);
      packsMap.set(i, getAllCoinBundleInfos(slots[i]));
    }
  }

  for (const i of activeIndices) {
    const packsI = packsMap.get(i)!;
    const topI = packsI[packsI.length - 1];
    const freeSpaceI = COINS_PER_SLOT_CAPACITY - slots[i].coins.length;

    for (const j of activeIndices) {
      if (i === j) continue;
      const packsJ = packsMap.get(j)!;
      const topJ = packsJ[packsJ.length - 1];

      if (!isCoinAllowedInSlot(slots[i], topJ.coinType, topJ.coinTier)) continue;

      const matches =
        (topI.coinTier === topJ.coinTier &&
          topI.coinType === topJ.coinType &&
          !topI.isLocked &&
          !topJ.isLocked) ||
        topI.coinType === CoinType.Rainbow ||
        topJ.coinType === CoinType.Rainbow;
      if (!matches) continue;

      if (freeSpaceI > 0 && (topJ.count <= freeSpaceI || packsJ.length < 2)) {
        return true;
      }
    }
  }

  return false;
}
