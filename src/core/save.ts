import { CALENDAR_LEVELS } from './data/calendarLevels';
import { CAMPAIGNS } from './data/stagesData';
import { cloneSlots, type CheckpointSimplifierState } from './checkpointSimplifier';
import type { HardDealState } from './dealDifficulty';
import { getBoardLastTier, getBoardStartTier } from './tierWindow';
import {
  BOARD_SLOTS_COUNT,
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  CoverType,
  SingleLevelFailType,
  SlotState,
  type SlotModel,
  type WinStreakState,
} from './types';

export function integer(n: unknown, min = 0, max = 0x7fffffff): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
}

export function knownCampaign(id: unknown): id is string {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CAMPAIGNS, id);
}

export function validWindow(board: number, first: number, last: number, target: number) {
  const start = getBoardStartTier(board),
    end = getBoardLastTier(board);
  return integer(first, start, start + 1) && integer(last, first, end - 1) && target >= start - 1 && target <= end;
}

export function validStreak(s: WinStreakState | undefined): s is WinStreakState {
  return (
    !!s &&
    integer(s.level, 0, 3) &&
    integer(s.presetIndex) &&
    integer(s.rewardIndex) &&
    integer(s.mergesCount) &&
    integer(s.vaultGold) &&
    typeof s.firstRewardTaken === 'boolean'
  );
}

export function validHardDeal(h: HardDealState | undefined): h is HardDealState {
  return (
    !!h &&
    integer(h.lastHardDealNumber) &&
    integer(h.rolledDealNumber) &&
    integer(h.hardDealCount) &&
    typeof h.isRolledHard === 'boolean' &&
    typeof h.isNextDealHard === 'boolean'
  );
}

export function validSimplifier(s: CheckpointSimplifierState | undefined): s is CheckpointSimplifierState {
  return (
    !!s &&
    Number.isFinite(s.initialFullness) &&
    s.initialFullness >= 0 &&
    s.initialFullness <= 1 &&
    integer(s.simplifiedPasses) &&
    typeof s.hasRemovedMechanic === 'boolean'
  );
}

// Validate the whole board before installing any part of it. A checkpoint
// can predate purchases, so it has its own continuous open frontier.
export function readBoard(slots: SlotModel[] | undefined, maxTier: number, opened?: number): SlotModel[] | null {
  if (!Array.isArray(slots) || slots.length !== BOARD_SLOTS_COUNT) return null;
  const coins = new Set<number>(),
    covers = new Set<number>();
  let frontier = 0,
    rentals = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (
      !s ||
      s.index !== i ||
      !integer(s.price) ||
      !integer(s.openAtPlayerLevel, -1) ||
      !Array.isArray(s.coins) ||
      s.coins.length > COINS_PER_SLOT_CAPACITY ||
      !Array.isArray(s.covers) ||
      s.covers.length > s.coins.length ||
      !Number.isFinite(s.rentTimeLeft) ||
      s.rentTimeLeft < 0
    )
      return null;
    if (s.state === SlotState.Opened) {
      if (i !== frontier) return null;
      frontier++;
    } else if (s.state === SlotState.RentOpened) {
      if (++rentals > 1) return null;
    } else {
      if (
        s.state !== SlotState.Locked &&
        s.state !== SlotState.RentLocked &&
        s.state !== SlotState.Free &&
        s.state !== SlotState.Purchaseable
      )
        return null;
      if ((s.state === SlotState.Free || s.state === SlotState.Purchaseable) && i !== frontier) return null;
      if (s.coins.length || s.slotTag !== null) return null;
    }
    if (s.state !== SlotState.RentOpened && s.rentTimeLeft !== 0) return null;
    if (s.slotTag !== null && (!s.slotTag || s.slotTag.slotIndex !== i || !integer(s.slotTag.coinTier, 1, maxTier)))
      return null;
    for (const c of s.coins) {
      if (
        !c ||
        !integer(c.uid, 1) ||
        coins.has(c.uid) ||
        !integer(c.type, CoinType.Default, CoinType.TrunkPart) ||
        !integer(c.groupId) ||
        !integer(c.maxStage) ||
        !integer(c.stage, 0, c.maxStage) ||
        !integer(c.tier, 0, maxTier) ||
        (c.type === CoinType.Default && !c.tier)
      )
        return null;
      coins.add(c.uid);
    }
    for (const c of s.covers) {
      if (
        !c ||
        !integer(c.id, 1) ||
        covers.has(c.id) ||
        c.slotIndex !== i ||
        (c.type !== CoverType.Cage && c.type !== CoverType.Curtain) ||
        !integer(c.startIndex) ||
        !integer(c.coinsCount, 1, s.coins.length - c.startIndex) ||
        !integer(c.targetTier, 0, maxTier) ||
        !integer(c.maxStage) ||
        !integer(c.stage, 1, c.maxStage) ||
        !integer(c.keySlotIndex, -1, BOARD_SLOTS_COUNT - 1) ||
        !integer(c.keyCoinIndex, -1, COINS_PER_SLOT_CAPACITY - 1)
      )
        return null;
      covers.add(c.id);
    }
  }
  return frontier > 0 && (opened === undefined || opened === frontier) ? cloneSlots(slots) : null;
}

// Each day has immutable slot definitions. Only write what actually changes,
// keeping all 38 possible suspended puzzles small enough for synchronous saves.
type Piece = [uid: number, tier: number, hiddenGroup: number];
export interface CalendarRun {
  day: number;
  moves: number;
  seconds: number;
  revived?: boolean;
  stacks: (Piece[] | null)[]; // completed sockets are null
}

export function packDay(day: number, moves: number, seconds: number, slots: SlotModel[], revived = false): CalendarRun {
  return {
    day, moves, seconds, revived,
    stacks: slots.map(s => s.state === SlotState.Completed ? null :
      s.coins.map((c): Piece => [c.uid, c.tier, c.type === CoinType.Hidden ? c.groupId : 0])),
  };
}

export function unpackDay(run: CalendarRun): SlotModel[] | null {
  if (!run || !integer(run.day, 1, CALENDAR_LEVELS.length) ||
      !Array.isArray(run.stacks) || run.stacks.length !== BOARD_SLOTS_COUNT) return null;
  const level = CALENDAR_LEVELS[run.day - 1];
  if (!integer(run.moves, 0, level.movesLeft) || !Number.isFinite(run.seconds) ||
      run.seconds < 0 || run.seconds > level.timeLeft ||
      (level.failType === SingleLevelFailType.Time ? !run.seconds : !run.moves)) return null;

  const ids = new Set<number>();
  const tiers = new Set<number>();
  for (const stack of level.board.slots) for (const pack of stack) tiers.add(pack[1]);
  const remaining = new Map<number, number>();
  const slots: SlotModel[] = [];
  let completed = 0;
  for (let i = 0; i < BOARD_SLOTS_COUNT; i++) {
    const [state, price, openAtPlayerLevel] = level.slots[i];
    const stack = run.stacks[i];
    if (stack !== null && (!Array.isArray(stack) || stack.length > COINS_PER_SLOT_CAPACITY)) return null;
    if (state !== SlotState.Opened && stack?.length !== 0) return null;
    const slot: SlotModel = {
      index: i, state: stack === null ? SlotState.Completed : state, price, openAtPlayerLevel,
      coins: [], covers: [], slotTag: null, rentTimeLeft: 0,
    };
    if (stack === null) completed++;
    for (const piece of stack ?? []) {
      if (!Array.isArray(piece) || piece.length !== 3) return null;
      const [uid, tier, groupId] = piece;
      if (!integer(uid, 1) || ids.has(uid) || !tiers.has(tier) || !integer(groupId)) return null;
      ids.add(uid);
      remaining.set(tier, (remaining.get(tier) ?? 0) + 1);
      slot.coins.push({ uid, tier, type: groupId ? CoinType.Hidden : CoinType.Default, groupId, stage: 0, maxStage: 0 });
    }
    if (slot.coins[slot.coins.length - 1]?.type === CoinType.Hidden) return null;
    slots.push(slot);
  }
  if (!remaining.size || remaining.size + completed !== tiers.size) return null;
  for (const n of remaining.values()) if (n !== COINS_PER_SLOT_CAPACITY) return null;
  return slots;
}
