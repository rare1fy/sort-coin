// Deal pipeline and mechanic dealers.
// Priority order 0..9: Cage -> Curtain -> Trunk -> Box -> Frozen -> Tied -> Puzzle -> Hidden -> Rainbow -> SlotTag.

import { GAME_CONFIG } from './data/configData';
import {
  applyDealModifiers,
  DealDifficultyMode,
  DealDifficultyModifier,
  nextDealDifficulty,
  selectDealModifiers,
  type DealModBoardSlotSnapshot,
  type PlannedDealPack,
} from './dealDifficulty';
import { getBoardFullness, isCoinCovered, isSlotActive } from './hintAndStuck';
import type { ResolvedStageData } from './progress';
import {
  fisherYatesShuffle,
  isChanceSuccessful,
  LOWEST_DEAL_RANDOM,
  shuffleDealSlots,
  type IDealRandom,
} from './rng';
import {
  applyTierLimits,
  buildTierPool,
  getSlotsToFillCount,
  getTierFromPool,
  rollDealCoinsCount,
  type TierPoolSnapshot,
} from './tierWindow';
import {
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  CoverType,
  FeatureType,
  SlotState,
  type CoinEntity,
  type CoverData,
  type SlotModel,
} from './types';

export interface DealExecutionContext {
  slots: SlotModel[];
  stage: ResolvedStageData;
  firstOpenedTier: number;
  lastOpenedTier: number;
  playerLevel: number;
  lossCount: number;
  cleanWinsInRow: number;
  openedSlotsCount: number;
  isWinStreakEnabled: boolean;
  nextUid: () => number;
  nextGroupId: () => number;
  nextCoverId: () => number;
  random: IDealRandom;
}

export interface DealResult {
  success: boolean;
  dealtSlots: Array<{ slotIndex: number; addedUids: number[]; mechanic?: FeatureType }>;
  difficultyMode: DealDifficultyMode;
  difficultyIterator: number;
  activeModifiers: DealDifficultyModifier[];
}

const MC = GAME_CONFIG.mechanics;
const EPS = 1e-4;

const DEALER_ORDER: readonly FeatureType[] = [
  FeatureType.Cage,
  FeatureType.Curtain,
  FeatureType.Trunk,
  FeatureType.BoxCoins,
  FeatureType.FrozenCoins,
  FeatureType.TiedCoins,
  FeatureType.Puzzle,
  FeatureType.HiddenCoins,
  FeatureType.RainbowCoins,
  FeatureType.SlotTag,
];

const ALLOWED_IN_TAGGED = new Set<FeatureType>([
  FeatureType.BoxCoins,
  FeatureType.TiedCoins,
  FeatureType.RainbowCoins,
]);

const NON_COVERABLE_TYPES = new Set<CoinType>([CoinType.Puzzle, CoinType.TrunkPart]);
const GROUPED_TYPES = new Set<CoinType>([
  CoinType.Hidden,
  CoinType.Tied,
  CoinType.Frozen,
  CoinType.Boxed,
  CoinType.Puzzle,
  CoinType.TrunkPart,
]);

function getActiveFeaturesOnBoard(slots: readonly SlotModel[]): Set<FeatureType> {
  const active = new Set<FeatureType>();
  for (const s of slots) {
    if (s.slotTag) active.add(FeatureType.SlotTag);
    for (const cv of s.covers) {
      active.add(cv.type === CoverType.Cage ? FeatureType.Cage : FeatureType.Curtain);
    }
    for (const c of s.coins) {
      if (c.type === CoinType.Rainbow) active.add(FeatureType.RainbowCoins);
      else if (c.type === CoinType.Hidden) active.add(FeatureType.HiddenCoins);
      else if (c.type === CoinType.Tied) active.add(FeatureType.TiedCoins);
      else if (c.type === CoinType.Frozen) active.add(FeatureType.FrozenCoins);
      else if (c.type === CoinType.Boxed) active.add(FeatureType.BoxCoins);
      else if (c.type === CoinType.Puzzle) active.add(FeatureType.Puzzle);
      else if (c.type === CoinType.TrunkPart) active.add(FeatureType.Trunk);
    }
  }
  return active;
}

/** Exact `DealMechanicsLimitLogic.GetActiveMechanicsCount` */
export function countActiveMechanics(slots: readonly SlotModel[], isWinStreakEnabled: boolean): number {
  const minCoinType = isWinStreakEnabled ? CoinType.Hidden : CoinType.Rainbow;
  let count = 0;
  for (const s of slots) {
    if (!isSlotActive(s)) continue;
    count += s.covers.length;
    if (s.slotTag) count++;
    let prevType = CoinType.None;
    let prevGroup = -999;
    for (const c of s.coins) {
      if (c.type >= minCoinType) {
        if (c.type !== prevType || c.groupId !== prevGroup) {
          count++;
        }
      }
      prevType = c.type;
      prevGroup = c.groupId;
    }
  }
  return count;
}

function hasAnyBlocking(active: Set<FeatureType>, blocking: readonly FeatureType[]): boolean {
  for (const b of blocking) if (active.has(b)) return true;
  return false;
}

function fullnessInRange(fullness: number, min: number, max: number): boolean {
  return fullness >= min - EPS && fullness <= max + EPS;
}

function hasTrunkInSlot(s: SlotModel): boolean {
  return s.coins.some((c) => c.type === CoinType.TrunkPart);
}
function hasCageKeyInSlot(s: SlotModel): boolean {
  return s.coins.some((c) => c.type === CoinType.CageKey);
}
function hasPuzzleInSlot(s: SlotModel): boolean {
  return s.coins.some((c) => c.type === CoinType.Puzzle);
}
function hasAnyMechanicInSlot(s: SlotModel): boolean {
  return s.covers.length > 0 || s.slotTag !== null || s.coins.some((c) => c.type !== CoinType.Default);
}

/** Exact `DealBoardLogic.IsValidCoverRange` */
function isValidCoverRange(
  coins: readonly CoinEntity[],
  startIdx: number,
  endIdx: number,
  isDefaultCoinsOnly: boolean,
): boolean {
  if (startIdx < 0 || endIdx >= coins.length || startIdx > endIdx) return false;
  for (let i = startIdx; i <= endIdx; i++) {
    if (NON_COVERABLE_TYPES.has(coins[i].type)) return false;
    if (isDefaultCoinsOnly && coins[i].type !== CoinType.Default) return false;
  }
  if (!isDefaultCoinsOnly) {
    // Curtain rules: entire group must lie inside range, and Hidden runs cannot be split or end on top
    for (let i = startIdx; i <= endIdx; i++) {
      const c = coins[i];
      if (GROUPED_TYPES.has(c.type) && c.groupId !== 0) {
        for (let k = 0; k < coins.length; k++) {
          if (coins[k].type === c.type && coins[k].groupId === c.groupId && (k < startIdx || k > endIdx)) {
            return false;
          }
        }
      }
    }
    const hasHidden = coins.slice(startIdx, endIdx + 1).some((c) => c.type === CoinType.Hidden);
    if (hasHidden) {
      if (coins[startIdx].type === CoinType.Hidden && startIdx > 0 && coins[startIdx - 1].type === CoinType.Hidden) {
        return false;
      }
      if (coins[endIdx].type === CoinType.Hidden && endIdx + 1 < coins.length && coins[endIdx + 1].type === CoinType.Hidden) {
        return false;
      }
      if (coins[endIdx].type === CoinType.Hidden) return false;
    }
  }
  return true;
}

interface CoverOption {
  slotIndex: number;
  startIndex: number;
  coinsCount: number;
}

function findCoverOption(
  slots: readonly SlotModel[],
  availableIndices: readonly number[],
  startMin: number,
  startMax: number,
  coinsCounts: readonly number[],
  isDefaultCoinsOnly: boolean,
  tierRangeFilter: [number, number] | null,
  random: IDealRandom,
): CoverOption | null {
  const candidates = availableIndices.filter((idx) => {
    const s = slots[idx];
    if (s.covers.length > 0 || hasTrunkInSlot(s) || hasCageKeyInSlot(s) || s.slotTag !== null) return false;
    if (tierRangeFilter) {
      const [lo, hi] = tierRangeFilter;
      if (!s.coins.some((c) => c.tier >= lo && c.tier <= hi)) return false;
    }
    return true;
  });
  fisherYatesShuffle(candidates, random);

  const options: CoverOption[] = [];
  for (const idx of candidates) {
    const s = slots[idx];
    for (const cnt of coinsCounts) {
      if (cnt <= 0 || cnt > s.coins.length) continue;
      for (let st = Math.max(0, startMin); st <= Math.min(startMax, s.coins.length - cnt); st++) {
        if (isValidCoverRange(s.coins, st, st + cnt - 1, isDefaultCoinsOnly)) {
          options.push({ slotIndex: idx, startIndex: st, coinsCount: cnt });
        }
      }
    }
    if (options.length > 0) break;
  }
  if (options.length === 0) return null;
  return options[random.rangeInt(0, options.length)];
}

interface KeyOption {
  slotIndex: number;
  algorithm: 0 | 1; // 0 = Insert at bottom (index 0), 1 = Append + cover coins above
  totalCoinsCount: number;
}

function findCageKeyOption(
  slots: readonly SlotModel[],
  availableIndices: readonly number[],
  coverSlotIndex: number,
  firstOpenedTier: number,
  lastOpenedTier: number,
  random: IDealRandom,
): KeyOption | null {
  const filtered = availableIndices.filter((idx) => {
    if (idx === coverSlotIndex) return false;
    const s = slots[idx];
    return !hasCageKeyInSlot(s) && !hasTrunkInSlot(s) && s.covers.length === 0 && s.slotTag === null;
  });
  if (filtered.length === 0) return null;

  // 30% attempt Mode 0: insert at bottom of slot with 7..9 coins and >= 2 distinct tiers
  if (random.rangeFloat(0, 1) <= 0.3) {
    const insertCands = filtered.filter((idx) => {
      const s = slots[idx];
      if (s.coins.length < 7 || s.coins.length > 9) return false;
      const tiers = new Set(s.coins.map((c) => c.tier));
      return tiers.size >= 2;
    });
    if (insertCands.length > 0) {
      const pick = insertCands[random.rangeInt(0, insertCands.length)];
      return { slotIndex: pick, algorithm: 0, totalCoinsCount: 1 };
    }
  }

  // Mode 1: cover key with 7..8 coins above in max free-space slot (>= 5)
  if (firstOpenedTier >= lastOpenedTier) return null;
  let bestSlot = -1;
  let bestFree = 4;
  for (const idx of filtered) {
    const free = COINS_PER_SLOT_CAPACITY - slots[idx].coins.length;
    if (free > bestFree) {
      bestFree = free;
      bestSlot = idx;
    }
  }
  if (bestSlot < 0) return null;
  const coinsAbove = random.rangeInt(7, 9); // 7 or 8
  const total = Math.min(bestFree, coinsAbove + 1);
  return { slotIndex: bestSlot, algorithm: 1, totalCoinsCount: total };
}

interface SlotTagOption {
  slotIndex: number;
  tier: number;
}

function findSlotTagOption(
  slots: readonly SlotModel[],
  availableIndices: readonly number[],
  firstOpenedTier: number,
  lastOpenedTier: number,
  random: IDealRandom,
): SlotTagOption | null {
  let loBoard = Infinity;
  let hiBoard = -Infinity;
  for (const s of slots) {
    if (!isSlotActive(s)) continue;
    for (const c of s.coins) {
      if (c.type === CoinType.Default) {
        if (c.tier < loBoard) loBoard = c.tier;
        if (c.tier > hiBoard) hiBoard = c.tier;
      }
    }
  }
  if (!Number.isFinite(loBoard)) return null;

  const candTiers: number[] = [];
  for (let t = firstOpenedTier; t <= lastOpenedTier; t++) {
    if (t > loBoard && t < hiBoard) candTiers.push(t);
  }
  if (candTiers.length === 0) return null;

  const allowedTypes = new Set<CoinType>([CoinType.Default, CoinType.Rainbow, CoinType.Tied, CoinType.Boxed]);
  let maxFree = 0;
  const passing: Array<{ idx: number; free: number }> = [];
  for (const idx of availableIndices) {
    const s = slots[idx];
    if (s.slotTag !== null || s.covers.length > 0) continue;
    if (s.coins.some((c) => !allowedTypes.has(c.type))) continue;
    if (s.coins.some((c) => c.type === CoinType.Default && c.tier === hiBoard)) continue;
    const free = COINS_PER_SLOT_CAPACITY - s.coins.length;
    if (free < 1) continue;
    if (free > maxFree) maxFree = free;
    passing.push({ idx, free });
  }
  const bestSlots = passing.filter((p) => p.free === maxFree);
  if (bestSlots.length === 0) return null;

  return {
    slotIndex: bestSlots[random.rangeInt(0, bestSlots.length)].idx,
    tier: candTiers[random.rangeInt(0, candTiers.length)],
  };
}

interface DealerPrep {
  feature: FeatureType;
  chanceSucceeded: boolean;
  maxCoins: number;
  maxTries: number;
  triedCount: number;
  coverOption?: CoverOption | null;
  keyOption?: KeyOption | null;
  slotTagOption?: SlotTagOption | null;
}

function getStageMechanicParams(
  stage: ResolvedStageData,
  feat: FeatureType,
  random: IDealRandom,
): { percent: number; maxGroups: number; maxCoins: number } {
  switch (feat) {
    case FeatureType.RainbowCoins:
      return stage.rainbow
        ? { percent: stage.rainbow[0], maxGroups: stage.rainbow[1], maxCoins: stage.rainbow[2] }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.HiddenCoins:
      return stage.hidden
        ? { percent: stage.hidden[0], maxGroups: stage.hidden[1], maxCoins: stage.hidden[2] }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.TiedCoins:
      return stage.tied
        ? { percent: stage.tied[0], maxGroups: stage.tied[1], maxCoins: stage.tied[2] }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.FrozenCoins:
      return stage.frozen
        ? { percent: stage.frozen[0], maxGroups: stage.frozen[1], maxCoins: stage.frozen[2] }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.BoxCoins:
      return stage.box
        ? {
            percent: stage.box[0],
            maxGroups: stage.box[1],
            maxCoins: random.rangeInt(stage.box[2], stage.box[3] + 1),
          }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.Curtain:
      return stage.curtain
        ? { percent: stage.curtain[0], maxGroups: stage.curtain[1], maxCoins: 0 }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.Cage:
      return stage.cage
        ? { percent: stage.cage[0], maxGroups: stage.cage[1], maxCoins: 1 }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.Puzzle:
      return stage.puzzle
        ? { percent: stage.puzzle[0], maxGroups: stage.puzzle[1], maxCoins: stage.puzzle[2] }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.Trunk:
      return stage.trunk
        ? { percent: stage.trunk[0], maxGroups: stage.trunk[1], maxCoins: stage.trunk[3] }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    case FeatureType.SlotTag:
      return stage.slotTag
        ? { percent: stage.slotTag[0], maxGroups: stage.slotTag[1], maxCoins: 0 }
        : { percent: 0, maxGroups: 0, maxCoins: 0 };
    default:
      return { percent: 0, maxGroups: 0, maxCoins: 0 };
  }
}

function getBoxMaxStage(count: number, stageDefault: number, random: IDealRandom): number {
  if (count === 2) return random.rangeInt(3, 9);
  if (count === 3) return random.rangeInt(3, 7);
  if (count === 4) return random.rangeInt(2, 5);
  return Math.max(1, stageDefault);
}

function getRandomHiddenTier(pool: TierPoolSnapshot, random: IDealRandom): number {
  const hi = Math.max(1, pool.lastOpenedTier - 3);
  const idx = hi > 1 ? Math.max(0, random.rangeInt(1, hi)) : 0;
  return getTierFromPool(pool, idx);
}

function getRandomBoxTier(pool: TierPoolSnapshot, random: IDealRandom): number {
  const upper = Math.max(1, pool.lastOpenedTier - pool.firstOpenedTier - 2);
  const idx = Math.max(0, random.rangeInt(0, upper));
  return getTierFromPool(pool, idx);
}

function getRandomCurtainTier(firstOpened: number, lastOpened: number, random: IDealRandom): number {
  const cands: number[] = [];
  for (let k = 1; k <= MC.curtain.coinTierRange; k++) {
    const t = lastOpened - k;
    if (t >= firstOpened + 1) cands.push(t);
  }
  if (cands.length === 0) return Math.max(firstOpened + 1, lastOpened - 1);
  fisherYatesShuffle(cands, random);
  return cands[0];
}

/**
 * Executes ONE complete Deal using Pocket Sort's exact planning, mechanic-dealer,
 * dynamic-difficulty, and execution pipeline!
 */
export function executePocketSortDeal(ctx: DealExecutionContext): DealResult {
  const { slots, stage, firstOpenedTier, lastOpenedTier, random } = ctx;

  // 1. Collect eligible slots: Active (Opened) AND NOT RentSlot AND coins < 10
  const availableSlots: number[] = [];
  for (const s of slots) {
    if (s.state === SlotState.Opened && s.coins.length < COINS_PER_SLOT_CAPACITY) {
      availableSlots.push(s.index);
    }
  }
  if (availableSlots.length === 0) {
    return {
      success: false,
      dealtSlots: [],
      difficultyMode: 0,
      difficultyIterator: 0,
      activeModifiers: [],
    };
  }

  // 2. Dynamic Difficulty evaluation
  const boardFullness = getBoardFullness(slots);
  const diffState = nextDealDifficulty({
    playerLevel: ctx.playerLevel,
    lossCount: ctx.lossCount,
    cleanWinsInRow: ctx.cleanWinsInRow,
    boardFullness,
  }, stage.dealPressure);
  const activeModifiers = selectDealModifiers(diffState);
  const areMechanicsAllowed = !activeModifiers.includes(DealDifficultyModifier.DisableMechanics);

  // 3. Build TierPool
  const tierPool = buildTierPool(firstOpenedTier, lastOpenedTier);

  // 4. Prepare all 10 Mechanic Dealers in exact order 0..9
  const preps = new Map<FeatureType, DealerPrep>();
  const activeSlotTags = slots.filter((s) => s.slotTag !== null).length;

  for (const feat of DEALER_ORDER) {
    const p = getStageMechanicParams(stage, feat, random);
    if (feat === FeatureType.HiddenCoins && stage.opening?.hiddenChance && ctx.lossCount) p.percent = 0;
    const prep: DealerPrep = {
      feature: feat,
      chanceSucceeded: isChanceSuccessful(random, p.percent),
      maxCoins: p.maxCoins,
      maxTries: p.maxGroups,
      triedCount: 0,
    };

    if (feat === FeatureType.Curtain && stage.curtain && p.percent > 0) {
      const [, , sMin, sMax, counts] = stage.curtain;
      prep.coverOption = findCoverOption(
        slots,
        availableSlots,
        sMin,
        sMax,
        counts.length > 0 ? counts : [MC.curtain.defaultCoinsCount],
        false,
        [lastOpenedTier - MC.curtain.maxTierOffset + 1, lastOpenedTier],
        random,
      );
    } else if (feat === FeatureType.Cage && stage.cage && p.percent > 0) {
      const [, , sMin, sMax, counts] = stage.cage;
      prep.coverOption = findCoverOption(
        slots,
        availableSlots,
        sMin,
        sMax,
        counts.length > 0 ? counts : [MC.cage.defaultCoinsCount],
        true,
        null,
        random,
      );
      if (prep.coverOption) {
        prep.keyOption = findCageKeyOption(
          slots,
          availableSlots,
          prep.coverOption.slotIndex,
          firstOpenedTier,
          lastOpenedTier,
          random,
        );
      }
    } else if (feat === FeatureType.SlotTag && stage.slotTag && p.percent > 0) {
      if (activeSlotTags < stage.slotTag[2]) {
        prep.slotTagOption = findSlotTagOption(slots, availableSlots, firstOpenedTier, lastOpenedTier, random);
      }
    }
    preps.set(feat, prep);
  }

  // 5. Deal wider only on the spacious part of a first attempt.
  const shuffledOrder = [...availableSlots];
  shuffleDealSlots(shuffledOrder, random, 2);
  const wide = boardFullness < (stage.opening?.wideBelow ?? 0) && !ctx.lossCount &&
    !slots.some(s => s.state === SlotState.RentOpened);
  const slotsToFill = wide ? shuffledOrder.length : getSlotsToFillCount(shuffledOrder.length);
  // Reward clearing a sorting pocket during the first mixed-colour lesson
  // and after a failed attempt. Never consume the lease with a deal.
  const keepBuffer = !stage.opening || ctx.playerLevel === 3 || ctx.lossCount > 0;
  if (keepBuffer && slotsToFill < shuffledOrder.length) {
    const empty = shuffledOrder.findIndex(i => !slots[i].coins.length && !slots[i].slotTag);
    if (empty >= 0) {
      [shuffledOrder[empty], shuffledOrder[slotsToFill]] = [shuffledOrder[slotsToFill], shuffledOrder[empty]];
    }
  }
  const slotsInDealOrder = shuffledOrder.slice(0, slotsToFill);
  // Short deals used to start at tier one every time, starving higher tiers
  // when only a few stacks had space. Rotate the start of the pool instead.
  const offset = slotsToFill < tierPool.tiersCount ? random.rangeInt(0, tierPool.tiersCount) : 0;

  // Virtual free space & planned regular packs
  const virtualCount = new Map<number, number>();
  const reservedUnderStack = new Map<number, number>();
  const hasEdgeMechBeforeDeal = new Map<number, boolean>();
  for (const idx of availableSlots) {
    const s = slots[idx];
    virtualCount.set(idx, s.coins.length);
    reservedUnderStack.set(idx, 0);
    const topIdx = s.coins.length - 1;
    const edgeMech =
      topIdx >= 0 && (s.coins[topIdx].type !== CoinType.Default || isCoinCovered(s, topIdx));
    hasEdgeMechBeforeDeal.set(idx, edgeMech);
  }

  const activeFeatures = getActiveFeaturesOnBoard(slots);
  let activeMechanicsCount = countActiveMechanics(slots, ctx.isWinStreakEnabled);
  let mechanicsSkipped = 0;
  const maxActiveMechanics = stage.maxGroupCountByDeal;

  interface ScheduledMechanic {
    orderIdx: number;
    slotIndex: number;
    feature: FeatureType;
    coinsCount: number;
    prep: DealerPrep;
  }
  const scheduledMechanics: ScheduledMechanic[] = [];
  const plannedPacks: PlannedDealPack[] = [];

  const checkDealerCanDeal = (
    feat: FeatureType,
    slotIndex: number,
    rolledCount: number,
    prep: DealerPrep,
    rng: IDealRandom,
  ): { ok: boolean; count: number } => {
    if (prep.triedCount >= prep.maxTries) return { ok: false, count: 0 };
    const slot = slots[slotIndex];
    const freeSpace = COINS_PER_SLOT_CAPACITY - (virtualCount.get(slotIndex) ?? slot.coins.length);
    if (freeSpace <= 0) return { ok: false, count: 0 };

    if (feat === FeatureType.Cage) {
      if (!prep.coverOption || !prep.keyOption) return { ok: false, count: 0 };
      if (slots[prep.coverOption.slotIndex].slotTag !== null) return { ok: false, count: 0 };
      if (slotIndex !== prep.keyOption.slotIndex) return { ok: false, count: 0 };
      if (prep.keyOption.totalCoinsCount < 1 || prep.keyOption.totalCoinsCount > freeSpace) {
        return { ok: false, count: 0 };
      }
      if (!fullnessInRange(boardFullness, 0, MC.cage.maxBoardFullness)) return { ok: false, count: 0 };
      if (
        hasAnyBlocking(activeFeatures, [
          FeatureType.Puzzle,
          FeatureType.Trunk,
          FeatureType.Curtain,
          FeatureType.Cage,
        ])
      ) {
        return { ok: false, count: 0 };
      }
      prep.triedCount++;
      return { ok: prep.chanceSucceeded, count: prep.keyOption.totalCoinsCount };
    }

    if (feat === FeatureType.Curtain) {
      if (!prep.coverOption || prep.coverOption.slotIndex !== slotIndex) return { ok: false, count: 0 };
      if (!fullnessInRange(boardFullness, 0, MC.curtain.maxBoardFullness)) return { ok: false, count: 0 };
      if (
        hasAnyBlocking(activeFeatures, [
          FeatureType.Puzzle,
          FeatureType.Trunk,
          FeatureType.Curtain,
          FeatureType.Cage,
        ])
      ) {
        return { ok: false, count: 0 };
      }
      prep.triedCount++;
      return { ok: prep.chanceSucceeded, count: 0 };
    }

    if (feat === FeatureType.Trunk) {
      if (!stage.trunk) return { ok: false, count: 0 };
      const [, , minCoins, maxCoins, emptyMin, emptyMax, nonEmptyMin, nonEmptyMax] = stage.trunk;
      if (activeFeatures.has(FeatureType.Trunk)) return { ok: false, count: 0 };
      if (!fullnessInRange(boardFullness, 0, MC.trunk.maxBoardFullness)) return { ok: false, count: 0 };
      if (
        hasAnyBlocking(activeFeatures, [
          FeatureType.FrozenCoins,
          FeatureType.Puzzle,
          FeatureType.Curtain,
          FeatureType.Cage,
        ])
      ) {
        return { ok: false, count: 0 };
      }
      if (hasAnyMechanicInSlot(slot)) return { ok: false, count: 0 };
      if (freeSpace !== COINS_PER_SLOT_CAPACITY && freeSpace < minCoins + nonEmptyMin) {
        return { ok: false, count: 0 };
      }
      const leave =
        freeSpace === COINS_PER_SLOT_CAPACITY
          ? rng.rangeInt(emptyMin, emptyMax + 1)
          : rng.rangeInt(nonEmptyMin, nonEmptyMax + 1);
      const trunkSize = Math.max(minCoins, Math.min(maxCoins, freeSpace - leave));
      if (trunkSize < 4 || trunkSize > freeSpace) return { ok: false, count: 0 };
      prep.triedCount++;
      return { ok: prep.chanceSucceeded, count: trunkSize };
    }

    if (feat === FeatureType.Puzzle) {
      if (prep.maxCoins <= 0 || activeFeatures.has(FeatureType.Puzzle)) return { ok: false, count: 0 };
      if (!fullnessInRange(boardFullness, MC.puzzle.minBoardFullness, MC.puzzle.maxBoardFullness)) {
        return { ok: false, count: 0 };
      }
      if (
        hasAnyBlocking(activeFeatures, [
          FeatureType.HiddenCoins,
          FeatureType.FrozenCoins,
          FeatureType.Trunk,
          FeatureType.Curtain,
          FeatureType.Cage,
        ])
      ) {
        return { ok: false, count: 0 };
      }
      const eligiblePuzzleSlots = availableSlots.filter((idx) => {
        const sl = slots[idx];
        return (
          COINS_PER_SLOT_CAPACITY - (virtualCount.get(idx) ?? sl.coins.length) >= 1 &&
          !hasPuzzleInSlot(sl) &&
          sl.slotTag === null
        );
      });
      if (eligiblePuzzleSlots.length < prep.maxCoins) return { ok: false, count: 0 };
      prep.triedCount++;
      return { ok: prep.chanceSucceeded, count: prep.maxCoins };
    }

    if (feat === FeatureType.SlotTag) {
      if (!prep.slotTagOption || prep.slotTagOption.slotIndex !== slotIndex) return { ok: false, count: 0 };
      if (!fullnessInRange(boardFullness, MC.slotTag.minBoardFullness, MC.slotTag.maxBoardFullness)) {
        return { ok: false, count: 0 };
      }
      prep.triedCount++;
      return { ok: prep.chanceSucceeded, count: 0 };
    }

    // Coin-spawning mechanics: Box, Frozen, Tied, Hidden, Rainbow
    let minCoins = 1;
    let emptyFactor = 1.0;
    if (feat === FeatureType.BoxCoins) {
      minCoins = 2;
      emptyFactor = 1.0;
    } else if (feat === FeatureType.FrozenCoins) {
      if (hasAnyBlocking(activeFeatures, [FeatureType.Puzzle, FeatureType.Trunk])) {
        return { ok: false, count: 0 };
      }
      minCoins = 2;
      emptyFactor = 1.5;
    } else if (feat === FeatureType.TiedCoins) {
      minCoins = 2;
      emptyFactor = 1.0;
    } else if (feat === FeatureType.HiddenCoins) {
      if (activeFeatures.has(FeatureType.Puzzle)) return { ok: false, count: 0 };
      if (ctx.openedSlotsCount < MC.hidden.canDealAfterOpenedSlotsCount) return { ok: false, count: 0 };
      minCoins = 1;
      emptyFactor = 1.5;
    } else if (feat === FeatureType.RainbowCoins) {
      minCoins = 1;
      emptyFactor = 1.0;
    }

    const clamped = Math.max(minCoins, Math.min(rolledCount, prep.maxCoins));
    if (clamped <= 0 || clamped * emptyFactor > freeSpace) return { ok: false, count: 0 };
    prep.triedCount++;
    return { ok: prep.chanceSucceeded, count: clamped };
  };

  // 6. Per-slot loop (`PrepareMechanicsAndPacks`)
  for (let orderIdx = 0; orderIdx < slotsInDealOrder.length; orderIdx++) {
    const slotIndex = slotsInDealOrder[orderIdx];
    const slot = slots[slotIndex];
    const freeSpace = COINS_PER_SLOT_CAPACITY - (virtualCount.get(slotIndex) ?? slot.coins.length);
    if (freeSpace <= 0) continue;

    const rolledCount = rollDealCoinsCount(freeSpace, random);
    let handledByMechanic = false;

    if (activeMechanicsCount + mechanicsSkipped < maxActiveMechanics) {
      for (const feat of DEALER_ORDER) {
        const isBonus = feat === FeatureType.RainbowCoins;
        if (!areMechanicsAllowed && !isBonus) continue;
        if (slot.slotTag !== null && !ALLOWED_IN_TAGGED.has(feat)) continue;

        const prep = preps.get(feat)!;
        const chk = checkDealerCanDeal(feat, slotIndex, rolledCount, prep, random);
        if (chk.ok) {
          scheduledMechanics.push({ orderIdx, slotIndex, feature: feat, coinsCount: chk.count, prep });
          activeFeatures.add(feat);
          activeMechanicsCount++;
          handledByMechanic = true;
          // Reserve virtual space
          if (feat === FeatureType.HiddenCoins) {
            const topCover = Math.min(random.rangeInt(1, 3), Math.max(0, freeSpace - chk.count));
            virtualCount.set(slotIndex, (virtualCount.get(slotIndex) ?? 0) + chk.count + topCover);
          } else if (feat === FeatureType.Puzzle) {
            // Puzzle distributes 1 piece across `chk.count` distinct slots (executed below)
            virtualCount.set(slotIndex, (virtualCount.get(slotIndex) ?? 0) + 1);
          } else {
            virtualCount.set(slotIndex, (virtualCount.get(slotIndex) ?? 0) + chk.count);
          }
          break;
        }
      }

      if (!handledByMechanic && !areMechanicsAllowed) {
        // Probe turned-off non-bonus dealers using LOWEST_DEAL_RANDOM for MechanicsSkipped accounting
        for (const feat of DEALER_ORDER) {
          if (feat === FeatureType.RainbowCoins) continue;
          if (slot.slotTag !== null && !ALLOWED_IN_TAGGED.has(feat)) continue;
          const prep = preps.get(feat)!;
          const chk = checkDealerCanDeal(feat, slotIndex, rolledCount, prep, LOWEST_DEAL_RANDOM);
          if (chk.ok) {
            mechanicsSkipped++;
            break;
          }
        }
      }
    }

    if (!handledByMechanic && (reservedUnderStack.get(slotIndex) ?? 0) <= 0) {
      const tier = getTierFromPool(tierPool, orderIdx + offset);
      // Keep the goal within reach without dispensing a new tier directly.
      const count = stage.opening
        ? Math.min(rolledCount, tier === lastOpenedTier ? 2 : tier === lastOpenedTier - 1 ? 4 : 5)
        : tier === lastOpenedTier - 1
          ? Math.min(3, rolledCount)
          : applyTierLimits(rolledCount, tier, tierPool.lastOpenedTier);
      if (count >= 1) {
        plannedPacks.push({ slotIndex, tier, count, isLocked: false });
        virtualCount.set(slotIndex, (virtualCount.get(slotIndex) ?? 0) + count);
      }
    }
  }

  // 7. Apply Dynamic Difficulty Modifiers to planned regular packs
  if (activeModifiers.length > 0 && plannedPacks.length > 0) {
    const modSlots: DealModBoardSlotSnapshot[] = availableSlots.map((idx) => {
      // Free space excluding planned regular coins (include only pre-existing + scheduled mechanic coins)
      let regPlanned = 0;
      for (const pk of plannedPacks) {
        if (pk.slotIndex === idx) regPlanned += pk.count;
      }
      const vUsed = (virtualCount.get(idx) ?? slots[idx].coins.length) - regPlanned;
      return {
        slotIndex: idx,
        freeSpace: Math.max(0, COINS_PER_SLOT_CAPACITY - vUsed),
        hasEdgeMechanic: hasEdgeMechBeforeDeal.get(idx) ?? false,
      };
    });
    applyDealModifiers(
      plannedPacks,
      activeModifiers,
      diffState.iterator,
      {
        firstOpenedTier: tierPool.firstOpenedTier,
        maxDealableTier: tierPool.maxDealableTier,
        slots: modSlots,
      },
      random,
    );
  }

  // 8. Execute all mechanics & regular packs in deal order
  const dealtSlots: Array<{ slotIndex: number; addedUids: number[]; mechanic?: FeatureType }> = [];
  const mechByOrder = new Map<number, ScheduledMechanic>();
  for (const m of scheduledMechanics) mechByOrder.set(m.orderIdx, m);

  for (let orderIdx = 0; orderIdx < slotsInDealOrder.length; orderIdx++) {
    const slotIndex = slotsInDealOrder[orderIdx];
    const slot = slots[slotIndex];
    const mech = mechByOrder.get(orderIdx);

    if (mech) {
      const addedUids: number[] = [];
      const f = mech.feature;

      if (f === FeatureType.RainbowCoins) {
        const n = Math.min(mech.coinsCount, COINS_PER_SLOT_CAPACITY - slot.coins.length);
        for (let k = 0; k < n; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.Rainbow, tier: 0, groupId: 0, stage: 0, maxStage: 0 });
          addedUids.push(uid);
        }
      } else if (f === FeatureType.HiddenCoins) {
        const gid = ctx.nextGroupId();
        const hiddenTier = getRandomHiddenTier(tierPool, random);
        const topTier = getRandomHiddenTier(tierPool, random);
        const n = Math.min(mech.coinsCount, COINS_PER_SLOT_CAPACITY - slot.coins.length);
        for (let k = 0; k < n; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.Hidden, tier: hiddenTier, groupId: gid, stage: 0, maxStage: 0 });
          addedUids.push(uid);
        }
        const coverN = Math.min(random.rangeInt(1, 3), COINS_PER_SLOT_CAPACITY - slot.coins.length);
        for (let k = 0; k < coverN; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.Default, tier: topTier, groupId: 0, stage: 0, maxStage: 0 });
          addedUids.push(uid);
        }
      } else if (f === FeatureType.TiedCoins) {
        const gid = ctx.nextGroupId();
        const tier = getTierFromPool(tierPool, orderIdx);
        const n = Math.min(mech.coinsCount, COINS_PER_SLOT_CAPACITY - slot.coins.length);
        for (let k = 0; k < n; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.Tied, tier, groupId: gid, stage: 0, maxStage: 0 });
          addedUids.push(uid);
        }
      } else if (f === FeatureType.FrozenCoins) {
        const gid = ctx.nextGroupId();
        const tier = getTierFromPool(tierPool, orderIdx);
        const maxStage = Math.max(1, stage.frozen?.[3] ?? 3);
        const n = Math.min(mech.coinsCount, COINS_PER_SLOT_CAPACITY - slot.coins.length);
        for (let k = 0; k < n; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.Frozen, tier, groupId: gid, stage: maxStage, maxStage });
          addedUids.push(uid);
        }
      } else if (f === FeatureType.BoxCoins) {
        const gid = ctx.nextGroupId();
        const tier = getRandomBoxTier(tierPool, random);
        const n = Math.min(mech.coinsCount, COINS_PER_SLOT_CAPACITY - slot.coins.length);
        const maxStage = getBoxMaxStage(n, stage.box?.[4] ?? 4, random);
        for (let k = 0; k < n; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.Boxed, tier, groupId: gid, stage: maxStage, maxStage });
          addedUids.push(uid);
        }
      } else if (f === FeatureType.Curtain && mech.prep.coverOption) {
        const opt = mech.prep.coverOption;
        const targetTier = getRandomCurtainTier(firstOpenedTier, lastOpenedTier, random);
        const maxStage = Math.max(1, stage.curtain?.[5] ?? 2);
        const cv: CoverData = {
          id: ctx.nextCoverId(),
          type: CoverType.Curtain,
          slotIndex: opt.slotIndex,
          startIndex: opt.startIndex,
          coinsCount: opt.coinsCount,
          targetTier,
          stage: maxStage,
          maxStage,
          keySlotIndex: -1,
          keyCoinIndex: -1,
        };
        slots[opt.slotIndex].covers.push(cv);
      } else if (f === FeatureType.Cage && mech.prep.coverOption && mech.prep.keyOption) {
        const cov = mech.prep.coverOption;
        const keyOpt = mech.prep.keyOption;
        const cageId = ctx.nextCoverId();
        const keySlot = slots[keyOpt.slotIndex];
        const keyUid = ctx.nextUid();
        const keyCoin: CoinEntity = {
          uid: keyUid,
          type: CoinType.CageKey,
          tier: 0,
          groupId: cageId,
          stage: 0,
          maxStage: 0,
        };
        let keyCoinIdx = 0;
        if (keyOpt.algorithm === 0 && keySlot.coins.length < COINS_PER_SLOT_CAPACITY) {
          keySlot.coins.unshift(keyCoin);
          // Shift any covers in keySlot (none expected, safe anyway)
          for (const cv of keySlot.covers) cv.startIndex++;
          keyCoinIdx = 0;
          addedUids.push(keyUid);
        } else if (keySlot.coins.length < COINS_PER_SLOT_CAPACITY) {
          keyCoinIdx = keySlot.coins.length;
          keySlot.coins.push(keyCoin);
          addedUids.push(keyUid);
          // Fill coinsAbove with 70% preference for non-edge tiers
          let rem = Math.min(keyOpt.totalCoinsCount - 1, COINS_PER_SLOT_CAPACITY - keySlot.coins.length);
          const edgeTiers = new Set<number>();
          for (const sl of slots) {
            if (isSlotActive(sl) && sl.coins.length > 0) {
              edgeTiers.add(sl.coins[sl.coins.length - 1].tier);
            }
          }
          const nonEdgeTiers: number[] = [];
          for (let t = tierPool.firstOpenedTier; t <= tierPool.maxDealableTier; t++) {
            if (!edgeTiers.has(t)) nonEdgeTiers.push(t);
          }
          while (rem > 0) {
            const sub = Math.min(rem, random.rangeInt(2, 4));
            const useNonEdge = nonEdgeTiers.length > 0 && random.rangeFloat(0, 1) <= 0.7;
            const tier = useNonEdge
              ? nonEdgeTiers[random.rangeInt(0, nonEdgeTiers.length)]
              : getTierFromPool(tierPool, random.rangeInt(0, Math.max(1, tierPool.tiersCount)));
            for (let k = 0; k < sub; k++) {
              const uid = ctx.nextUid();
              keySlot.coins.push({ uid, type: CoinType.Default, tier, groupId: 0, stage: 0, maxStage: 0 });
              addedUids.push(uid);
            }
            rem -= sub;
          }
        }
        const cv: CoverData = {
          id: cageId,
          type: CoverType.Cage,
          slotIndex: cov.slotIndex,
          startIndex: cov.startIndex,
          coinsCount: cov.coinsCount,
          targetTier: 0,
          stage: 1,
          maxStage: 1,
          keySlotIndex: keyOpt.slotIndex,
          keyCoinIndex: keyCoinIdx,
        };
        slots[cov.slotIndex].covers.push(cv);
      } else if (f === FeatureType.Puzzle) {
        const gid = ctx.nextGroupId();
        const eligible = availableSlots.filter(
          (idx) => slots[idx].coins.length < COINS_PER_SLOT_CAPACITY && !hasPuzzleInSlot(slots[idx]) && slots[idx].slotTag === null,
        );
        fisherYatesShuffle(eligible, random);
        const picks = eligible.slice(0, mech.coinsCount);
        for (const pSlotIdx of picks) {
          const ps = slots[pSlotIdx];
          const uid = ctx.nextUid();
          const piece: CoinEntity = { uid, type: CoinType.Puzzle, tier: 0, groupId: gid, stage: 0, maxStage: 0 };
          if (ps.coins.length >= MC.puzzle.insertMinCoins) {
            ps.coins.unshift(piece);
            for (const cv of ps.covers) cv.startIndex++;
          } else {
            ps.coins.push(piece);
          }
          dealtSlots.push({ slotIndex: pSlotIdx, addedUids: [uid], mechanic: FeatureType.Puzzle });
        }
        continue;
      } else if (f === FeatureType.Trunk) {
        const gid = ctx.nextGroupId();
        const n = Math.min(mech.coinsCount, COINS_PER_SLOT_CAPACITY - slot.coins.length);
        for (let k = 0; k < n; k++) {
          const uid = ctx.nextUid();
          slot.coins.push({ uid, type: CoinType.TrunkPart, tier: 0, groupId: gid, stage: 0, maxStage: 0 });
          addedUids.push(uid);
        }
      } else if (f === FeatureType.SlotTag && mech.prep.slotTagOption) {
        const opt = mech.prep.slotTagOption;
        slots[opt.slotIndex].slotTag = { slotIndex: opt.slotIndex, coinTier: opt.tier };
      }

      dealtSlots.push({ slotIndex, addedUids, mechanic: f });
      continue;
    }

    // Regular planned packs for this slot (may have 2 packs if EntropyShuffle split it!)
    const addedUids: number[] = [];
    for (const pk of plannedPacks) {
      if (pk.slotIndex !== slotIndex) continue;
      const n = Math.min(pk.count, COINS_PER_SLOT_CAPACITY - slot.coins.length);
      for (let k = 0; k < n; k++) {
        const uid = ctx.nextUid();
        slot.coins.push({
          uid,
          type: CoinType.Default,
          tier: pk.tier,
          groupId: 0,
          stage: 0,
          maxStage: 0,
        });
        addedUids.push(uid);
      }
    }
    if (addedUids.length > 0) {
      dealtSlots.push({ slotIndex, addedUids });
    }
  }

  return {
    success: dealtSlots.length > 0,
    dealtSlots,
    difficultyMode: diffState.mode,
    difficultyIterator: diffState.iterator,
    activeModifiers,
  };
}
