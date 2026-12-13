import { GAME_CONFIG } from './data/configData';
import { isCoinCovered, isSlotActive } from './slotRules';
import {
  BoosterType,
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  CoverType,
  GameMode,
  SlotState,
  type CoinRange,
  type EngineSnapshot,
  type SlotModel,
} from './types';

const packs: Readonly<Partial<Record<BoosterType, { price: number; count: number }>>> =
  GAME_CONFIG.economics.boosters;

export const boosterPrice = (type: BoosterType): number => packs[type]?.price ?? 0;
export const boosterPackSize = (type: BoosterType): number => packs[type]?.count ?? 0;

/** One lease at a time. Keep the permanent purchase button accessible when possible. */
export function rentTarget(slots: SlotModel[]): SlotModel | undefined {
  return (
    slots.find((s) => s.state === SlotState.RentOpened) ??
    slots.find((s) => s.state === SlotState.RentLocked) ??
    slots.find((s) => s.state === SlotState.Locked) ??
    slots.find((s) => s.state === SlotState.Purchaseable)
  );
}

/** Reverse the visible suffix without cutting a curtain or cage in half. */
export function reverseStart(slot: SlotModel): number {
  const coins = slot.coins;
  let start = coins.length;
  while (start > 0 && coins[start - 1].type !== CoinType.Hidden) start--;
  while (slot.covers.some(c => c.startIndex < start && start < c.startIndex + c.coinsCount)) start++;
  for (let i = start + 1; i < coins.length; i++) {
    if (coins[i].tier !== coins[start].tier) return start;
  }
  return -1;
}

export function contiguousBlock(slot: SlotModel, index: number): CoinRange {
  const target = slot.coins[index];
  const matches = (i: number) => {
    const c = slot.coins[i];
    return (
      c.type === target.type && c.tier === target.tier && c.groupId === target.groupId && !isCoinCovered(slot, i)
    );
  };
  let start = index;
  let end = index;
  while (start > 0 && matches(start - 1)) start--;
  while (end + 1 < slot.coins.length && matches(end + 1)) end++;
  return { start, end };
}

export function freeMoveRange(slot: SlotModel, index: number): CoinRange | null {
  for (const c of slot.covers) {
    const end = c.startIndex + c.coinsCount - 1;
    if (c.startIndex <= index && index <= end) return { start: c.startIndex, end };
  }
  return slot.coins[index].type === CoinType.Hidden ? null : contiguousBlock(slot, index);
}

export function validBoosterTarget(type: BoosterType, slot: SlotModel, board?: SlotModel[]): boolean {
  if (!isSlotActive(slot)) return false;
  switch (type) {
    case BoosterType.Hammer:
      return slot.coins.length > 0 || slot.slotTag !== null;
    case BoosterType.Reverse:
      return reverseStart(slot) >= 0;
    case BoosterType.FreeMove:
      for (let i = 0; i < slot.coins.length; i++) {
        const range = freeMoveRange(slot, i);
        if (!range) continue;
        if (!board || board.some((dst) => validMoveSpace(slot, range, dst, true))) return true;
        i = range.end;
      }
      return false;
    default:
      return false;
  }
}

const groupTypes = new Set([
  CoinType.Tied,
  CoinType.Frozen,
  CoinType.Boxed,
  CoinType.CageKey,
  CoinType.Puzzle,
  CoinType.TrunkPart,
]);

export function movesAsGroup(src: SlotModel, range: CoinRange): boolean {
  return (
    groupTypes.has(src.coins[range.end].type) ||
    src.covers.some((c) => c.startIndex <= range.end && c.startIndex + c.coinsCount > range.start)
  );
}

/** Share destination checks with the aiming highlights. Ordinary stacks can split. */
export function moveSpaceIssue(src: SlotModel, range: CoinRange, dst: SlotModel, freeMove: boolean) {
  if (freeMove) {
    const movingCage = src.covers.some(
      (c) => c.type === CoverType.Cage && c.startIndex <= range.end && c.startIndex + c.coinsCount > range.start,
    );
    const movingKey = src.coins.some((c, i) => i >= range.start && i <= range.end && c.type === CoinType.CageKey);
    if ((movingCage && dst.coins.some(c => c.type === CoinType.CageKey)) ||
        ((movingCage || movingKey) && dst.covers.some(c => c.type === CoverType.Cage))) return 'cage_deadlock';
  }
  const space = COINS_PER_SLOT_CAPACITY - dst.coins.length;
  if (space <= 0) return 'full';
  if (space < range.end - range.start + 1 && movesAsGroup(src, range)) return 'group_no_space';
  return null;
}

export function validMoveSpace(src: SlotModel, range: CoinRange, dst: SlotModel, freeMove: boolean): boolean {
  return (
    src.index !== dst.index &&
    isSlotActive(src) &&
    isSlotActive(dst) &&
    range.start >= 0 &&
    range.start <= range.end &&
    range.end < src.coins.length &&
    moveSpaceIssue(src, range, dst, freeMove) === null
  );
}

type BoosterState = Pick<EngineSnapshot, 'slots' | 'mode' | 'canUndo' | 'calendarStatus' | 'isNoMoreMoves'>;

/** Availability is independent of inventory. A sold-out tool may still be purchased. */
export function boosterBlock(s: BoosterState, type: BoosterType): string | null {
  if (type === BoosterType.None) return null;
  const calendar = s.mode === GameMode.CalendarSingle;
  if (calendar ? s.calendarStatus !== 'playing' : s.isNoMoreMoves) return '本局已结束';
  switch (type) {
    case BoosterType.Undo:
      return s.canUndo ? null : '暂无可撤销的操作';
    case BoosterType.RentSlot:
      if (calendar) return '日历挑战无法租槽';
      return rentTarget(s.slots) ? null : '没有可租用的槽位';
    case BoosterType.Shuffle:
      return s.slots.some((slot) => {
        const top = slot.coins.length - 1;
        if (slot.state !== SlotState.Opened || top < 0) return false;
        return calendar || (slot.coins[top].type === CoinType.Default && !isCoinCovered(slot, top));
      }) ? null : '没有可洗牌的硬币';
    case BoosterType.Hammer:
      return s.slots.some((slot) => validBoosterTarget(type, slot)) ? null : '没有可敲碎的币槽';
    case BoosterType.Reverse:
      return s.slots.some((slot) => validBoosterTarget(type, slot)) ? null : '需同槽有两种可见币值';
    case BoosterType.FreeMove:
      return s.slots.some((src) => validBoosterTarget(type, src, s.slots)) ? null : '没有可自由移动的硬币';
    default:
      return '道具暂不可用';
  }
}
