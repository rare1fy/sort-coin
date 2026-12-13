import { CoinType, SlotState, type CoinEntity, type SlotModel } from './types';

export function isSlotActive(slot: SlotModel): boolean {
  return slot.state === SlotState.Opened || slot.state === SlotState.RentOpened;
}

export function isCoinCovered(slot: SlotModel, coinIdx: number): boolean {
  return slot.covers.some(c => coinIdx >= c.startIndex && coinIdx < c.startIndex + c.coinsCount);
}

export function isCoinAllowedInSlot(slot: SlotModel, coinType: CoinType, coinTier: number): boolean {
  if (coinType === CoinType.Rainbow || !slot.slotTag) return true;
  if (coinType === CoinType.Boxed || coinType === CoinType.CageKey ||
      coinType === CoinType.Puzzle || coinType === CoinType.TrunkPart) return false;
  return slot.slotTag.coinTier === coinTier;
}

/** The same destination rules govern the engine, highlights and hint search. */
export function isTargetSlotSuitable(dstSlot: SlotModel, src: CoinEntity): boolean {
  const dst = dstSlot.coins[dstSlot.coins.length - 1];
  if (src.type === CoinType.CageKey || dst?.type === CoinType.CageKey) return false;
  if (!dst || dst.type === CoinType.TrunkPart || dst.type === CoinType.Rainbow || dst.type === CoinType.Boxed) return true;
  if (src.type === CoinType.Rainbow || src.type === CoinType.Boxed) return true;
  if (src.type === CoinType.Tied || dst.type === CoinType.Tied || dst.type === CoinType.Frozen) {
    return dst.tier === src.tier;
  }
  if (src.type === CoinType.Puzzle && dst.type === CoinType.Puzzle) return dst.groupId === src.groupId;
  return dst.type === src.type && dst.tier === src.tier;
}
