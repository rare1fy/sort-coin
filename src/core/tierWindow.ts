// Exact TierWindowLogic, TierPoolLogic, and DealCountLogic verified from Pocket Sort `libil2cpp.so`.

import { GAME_CONFIG } from './data/configData';
import type { IDealRandom } from './rng';

export interface TierWindowState {
  boardIndex: number;
  firstOpenedTier: number;
  lastOpenedTier: number;
}

export interface TierPoolSnapshot {
  firstOpenedTier: number;
  lastOpenedTier: number;
  maxDealableTier: number;
  tiersCount: number;
}

const TW = GAME_CONFIG.deal.tierWindow;
const TL = GAME_CONFIG.deal.tierLimits;

export function getBoardStartTier(boardIndex: number): number {
  return boardIndex * TW.boardStartTierShift + 1; // b=0:1, b=1:10, b=2:19
}

export function getBoardLastTier(boardIndex: number): number {
  return boardIndex * TW.boardStartTierShift + TW.tiersPerBoard; // b=0:15, b=1:24, b=2:33
}

export function getBoardClosingOffset(boardIndex: number): number {
  return boardIndex === 0 ? TW.firstBoardClosingTierOffset : TW.nextBoardsClosingTierOffset; // 12 or 13
}

export function getBoardClosingTier(boardIndex: number): number {
  return boardIndex * TW.boardStartTierShift + getBoardClosingOffset(boardIndex) + 1; // b=0:13, b=1:23, b=2:32
}

/** Exact ARM64 clamp: at most 1 tier is closed per board before switching boards. */
export function getFirstOpenedTier(boardIndex: number, lastOpenedTier: number): number {
  const shift = boardIndex * TW.boardStartTierShift;
  const candidate = lastOpenedTier - getBoardClosingOffset(boardIndex) + 1;
  return Math.max(shift + 1, Math.min(candidate, shift + 2));
}

export function getWindowAfterTierOpens(
  w: TierWindowState,
  openedTier: number,
): { window: TierWindowState; closedTiers: number[] } {
  if (openedTier <= w.lastOpenedTier) {
    return { window: w, closedTiers: [] };
  }
  const nextFirst = Math.max(w.firstOpenedTier, Math.min(getFirstOpenedTier(w.boardIndex, openedTier), openedTier));
  const closedTiers: number[] = [];
  for (let t = w.firstOpenedTier; t < nextFirst; t++) {
    closedTiers.push(t);
  }
  return {
    window: {
      boardIndex: w.boardIndex,
      firstOpenedTier: nextFirst,
      lastOpenedTier: openedTier,
    },
    closedTiers,
  };
}

export function getNextBoardWindow(w: TierWindowState): TierWindowState {
  const nextBoard = w.boardIndex + 1;
  return {
    boardIndex: nextBoard,
    firstOpenedTier: getBoardStartTier(nextBoard),
    lastOpenedTier: Math.max(w.lastOpenedTier, getBoardStartTier(nextBoard) + 1),
  };
}

/** Exact `TierPoolLogic.GetTierPool` */
export function buildTierPool(firstOpenedTier: number, lastOpenedTier: number): TierPoolSnapshot {
  const isLastExcluded =
    lastOpenedTier >= TL.mainLimitsFromTier && TL.mainMaxCoinsOfLastOpenedTier === 0;
  const maxDealableTier = isLastExcluded ? lastOpenedTier - 1 : lastOpenedTier;
  const tiersCount =
    firstOpenedTier < 1 || maxDealableTier < firstOpenedTier
      ? 0
      : maxDealableTier - firstOpenedTier + 1;
  return { firstOpenedTier, lastOpenedTier, maxDealableTier, tiersCount };
}

export function getTierFromPool(pool: TierPoolSnapshot, orderIndex: number): number {
  if (pool.tiersCount <= 0) return Math.max(1, pool.firstOpenedTier);
  return pool.firstOpenedTier + (orderIndex % pool.tiersCount);
}

/** Exact `DealCountLogic.GetMinCoins` / `GetMaxCoins` / `RollCoinsCount` */
export function getDealMinCoins(freeSpace: number): number {
  return freeSpace < 1 ? 1 : Math.min(GAME_CONFIG.deal.coinsPerSlotMin, freeSpace);
}

export function getDealMaxCoins(freeSpace: number): number {
  return Math.min(GAME_CONFIG.deal.coinsPerSlotMax, Math.ceil(freeSpace * 0.75));
}

export function rollDealCoinsCount(freeSpace: number, random: IDealRandom): number {
  const min = getDealMinCoins(freeSpace);
  const max = Math.max(min, getDealMaxCoins(freeSpace));
  return random.rangeInt(min, max + 1);
}

/** Exact `DealCountLogic.ApplyTierLimits` */
export function applyTierLimits(count: number, tier: number, lastOpenedTier: number): number {
  if (lastOpenedTier < TL.mainLimitsFromTier) {
    if (tier === lastOpenedTier) {
      return Math.min(count, TL.earlyMaxCoinsOfLastOpenedTier);
    }
    return count;
  }
  let res = count;
  if (tier === lastOpenedTier) res = Math.min(res, TL.mainMaxCoinsOfLastOpenedTier);
  if (tier === lastOpenedTier - 1) res = Math.min(res, TL.mainMaxCoinsOfLastOpenedTierMinus1);
  if (tier === lastOpenedTier - 2) res = Math.min(res, TL.mainMaxCoinsOfLastOpenedTierMinus2);
  return res;
}

/** Exact `DealSlotsOrderLogic.GetSlotsToFillCount` (always leaves 1 available slot untouched when >= 2 exist). */
export function getSlotsToFillCount(availableCount: number): number {
  return availableCount - 1 < 1 ? availableCount : availableCount - 1;
}
