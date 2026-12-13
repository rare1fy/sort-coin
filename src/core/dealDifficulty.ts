// Exact Dynamic Deal Difficulty (`DealDifficultyLogic`, `DealPlanModificationLogic`, `EntropyShuffleModifier`)
// and `HardDealMarkLogic` verified verbatim from Pocket Sort `libil2cpp.so`.

import { GAME_CONFIG } from './data/configData';
import { fisherYatesShuffle, isChanceSuccessful, type IDealRandom } from './rng';

export const enum DealDifficultyMode {
  None = 0,
  Harder = 1,
  Easier = 2,
}

export const enum DealDifficultyModifier {
  None = 0,
  IncreasePressure = 1,
  EntropyShuffle = 2,
  ReduceTiers = 3,
  ReducePressure = 4,
  DisableMechanics = 5,
}

export interface DealDifficultyState {
  mode: DealDifficultyMode;
  iterator: number;
}

export interface DealDifficultyInputs {
  playerLevel: number;
  lossCount: number;
  cleanWinsInRow: number;
  boardFullness: number;
}

export interface PlannedDealPack {
  slotIndex: number;
  tier: number;
  count: number;
  isLocked: boolean;
}

export interface DealModBoardSlotSnapshot {
  slotIndex: number;
  /** Free space excluding planned regular coins */
  freeSpace: number;
  hasEdgeMechanic: boolean;
}

export interface DealModBoardSnapshot {
  firstOpenedTier: number;
  maxDealableTier: number;
  slots: DealModBoardSlotSnapshot[];
}

const EPS = 1e-4;
const CFG = GAME_CONFIG.dealDifficulty;

export function openingPressure(pressure: number, losses: number, fullness: number): number {
  // Once the board is crowded, or on a retry, stop adding extra layers.
  return losses || fullness >= 0.55 ? 0 : pressure;
}

/** The dispenser label and the actual deal must share the same pressure rules. */
export function nextDealDifficulty(inputs: DealDifficultyInputs, scriptedPressure?: number): DealDifficultyState {
  const state = evaluateDealDifficulty(inputs);
  if (state.mode === DealDifficultyMode.Easier) return state;
  const pressure = scriptedPressure ?? (state.mode === DealDifficultyMode.Harder ? state.iterator : 0);
  const iterator = openingPressure(pressure, inputs.lossCount, inputs.boardFullness);
  return { mode: iterator ? DealDifficultyMode.Harder : DealDifficultyMode.None, iterator };
}

function selectTriggerForLevel<T extends { fromLevel: number; toLevel: number }>(
  triggers: readonly T[],
  playerLevel: number,
): T | null {
  let best: T | null = null;
  for (const t of triggers) {
    if (playerLevel >= t.fromLevel && (t.toLevel === 0 || playerLevel <= t.toLevel)) {
      if (!best || t.fromLevel > best.fromLevel) best = t;
    }
  }
  return best;
}

function getValueForIterator(values: readonly number[], fromIter: number, iterator: number): number {
  if (!values || values.length === 0) return 0;
  const idx = Math.max(0, Math.min(iterator - fromIter, values.length - 1));
  return values[idx];
}

export function getCleanWinsInRowAfterLevelUp(
  cleanWinsInRow: number,
  lossCount: number,
  levelsGained = 1,
): number {
  if (CFG.enabled && CFG.harder.enabled && lossCount < 1) {
    return cleanWinsInRow + levelsGained;
  }
  return 0;
}

/** Exact `DealDifficultyLogic.EvaluateDeal`: Easier checked FIRST, then Harder with FromLevel cap. */
export function evaluateDealDifficulty(inputs: DealDifficultyInputs): DealDifficultyState {
  if (!CFG.enabled) return { mode: DealDifficultyMode.None, iterator: 0 };

  // 1. Easier triggers first
  if (CFG.easier.enabled) {
    const trig = selectTriggerForLevel(CFG.easier.triggers, inputs.playerLevel);
    if (trig) {
      const threshold = Math.max(1, trig.lossesOnLevel);
      if (inputs.lossCount >= threshold) {
        const fullnessBlocked =
          trig.checkBoardFullness && inputs.boardFullness < trig.minBoardFullness - EPS;
        if (!fullnessBlocked) {
          const maxIter = 3; // ReduceTiers(1..3), ReducePressure(2..3), DisableMechanics(3)
          const iter = Math.min(maxIter, inputs.lossCount - threshold + 1);
          return { mode: DealDifficultyMode.Easier, iterator: iter };
        }
      }
    }
  }

  // 2. Any loss blocks Harder
  if (inputs.lossCount >= 1) return { mode: DealDifficultyMode.None, iterator: 0 };

  // 3. Harder triggers
  if (CFG.harder.enabled) {
    const trig = selectTriggerForLevel(CFG.harder.triggers, inputs.playerLevel);
    if (trig) {
      const threshold = Math.max(1, trig.cleanWinsInRow);
      if (inputs.cleanWinsInRow >= threshold) {
        const maxIter = 2; // IncreasePressure(1..2), EntropyShuffle(2)
        const rawIter = Math.min(maxIter, inputs.cleanWinsInRow - threshold + 1);
        const maxReachable = Math.min(maxIter, inputs.playerLevel - trig.fromLevel + 1);
        const iter = Math.min(rawIter, maxReachable);
        if (iter >= 1) {
          return { mode: DealDifficultyMode.Harder, iterator: iter };
        }
      }
    }
  }

  return { mode: DealDifficultyMode.None, iterator: 0 };
}

/** Exact `DealDifficultyLogic.SelectDealModifiers` sorted by (FromIterator, ApplyOrderInSameIterator). */
export function selectDealModifiers(state: DealDifficultyState): DealDifficultyModifier[] {
  const mods: DealDifficultyModifier[] = [];
  if (state.mode === DealDifficultyMode.Harder && state.iterator >= 1) {
    if (CFG.harder.increasePressure.enabled && CFG.harder.increasePressure.fromIterator <= state.iterator) {
      mods.push(DealDifficultyModifier.IncreasePressure);
    }
    if (CFG.harder.entropyShuffle.enabled && CFG.harder.entropyShuffle.fromIterator <= state.iterator) {
      mods.push(DealDifficultyModifier.EntropyShuffle);
    }
  } else if (state.mode === DealDifficultyMode.Easier && state.iterator >= 1) {
    if (CFG.easier.reduceTiers.enabled && CFG.easier.reduceTiers.fromIterator <= state.iterator) {
      mods.push(DealDifficultyModifier.ReduceTiers);
    }
    if (CFG.easier.reducePressure.enabled && CFG.easier.reducePressure.fromIterator <= state.iterator) {
      mods.push(DealDifficultyModifier.ReducePressure);
    }
    if (CFG.easier.disableMechanics.enabled && CFG.easier.disableMechanics.fromIterator <= state.iterator) {
      mods.push(DealDifficultyModifier.DisableMechanics);
    }
  }
  return mods;
}

/** Exact `DealPlanModificationLogic.Apply` for all pack-mutating modifiers. */
export function applyDealModifiers(
  packs: PlannedDealPack[],
  modifiers: readonly DealDifficultyModifier[],
  iterator: number,
  board: DealModBoardSnapshot,
  random: IDealRandom,
): void {
  const slotMap = new Map<number, DealModBoardSlotSnapshot>();
  for (const s of board.slots) slotMap.set(s.slotIndex, s);

  for (const mod of modifiers) {
    if (mod === DealDifficultyModifier.IncreasePressure) {
      const m = CFG.harder.increasePressure;
      const maxExtra = getValueForIterator(m.maxExtraCoins, m.fromIterator, iterator);
      const maxStacks = getValueForIterator(m.maxAffectedStacks, m.fromIterator, iterator);
      if (maxExtra < 1 || maxStacks < 1) continue;

      const candidates: Array<{ packIndex: number; remFree: number }> = [];
      for (const slot of board.slots) {
        if (slot.hasEdgeMechanic) continue;
        let lastIdx = -1;
        let totalPlanned = 0;
        let locked = false;
        for (let i = 0; i < packs.length; i++) {
          if (packs[i].slotIndex !== slot.slotIndex) continue;
          if (packs[i].isLocked) {
            locked = true;
            break;
          }
          lastIdx = i;
          totalPlanned += packs[i].count;
        }
        if (locked || lastIdx < 0) continue;
        const rem = slot.freeSpace - totalPlanned;
        if (rem >= 1) candidates.push({ packIndex: lastIdx, remFree: rem });
      }
      if (candidates.length > maxStacks) fisherYatesShuffle(candidates, random);
      const n = Math.min(maxStacks, candidates.length);
      for (let i = 0; i < n; i++) {
        packs[candidates[i].packIndex].count += Math.min(maxExtra, candidates[i].remFree);
      }
    } else if (mod === DealDifficultyModifier.EntropyShuffle) {
      const m = CFG.harder.entropyShuffle;
      const maxShuffled = getValueForIterator(m.maxShuffledStacks, m.fromIterator, iterator);
      if (maxShuffled < 2) continue;

      const list: number[] = [];
      for (let i = 0; i < packs.length; i++) {
        const p = packs[i];
        const snap = slotMap.get(p.slotIndex);
        if (!p.isLocked && p.count >= 2 && !(snap && snap.hasEdgeMechanic)) {
          list.push(i);
        }
      }
      fisherYatesShuffle(list, random);

      let i = 0;
      let shuffled = 0;
      while (i + 1 < list.length && shuffled + 2 <= maxShuffled) {
        const packA = packs[list[i]];
        const halfA = Math.trunc(packA.count / 2);
        let partnerPos = -1;
        for (let j = i + 1; j < list.length; j++) {
          const packB = packs[list[j]];
          if (Math.trunc(packB.count / 2) === halfA && packB.tier !== packA.tier) {
            partnerPos = j;
            break;
          }
        }
        if (partnerPos < 0) {
          i++;
          continue;
        }
        const tmp = list[i + 1];
        list[i + 1] = list[partnerPos];
        list[partnerPos] = tmp;

        const a = packs[list[i]];
        const b = packs[list[i + 1]];
        a.count -= halfA;
        a.isLocked = true;
        b.count -= halfA;
        b.isLocked = true;
        packs.push({ slotIndex: a.slotIndex, tier: b.tier, count: halfA, isLocked: true });
        packs.push({ slotIndex: b.slotIndex, tier: a.tier, count: halfA, isLocked: true });

        shuffled += 2;
        i += 2;
      }
    } else if (mod === DealDifficultyModifier.ReduceTiers) {
      const m = CFG.easier.reduceTiers;
      const excluded = getValueForIterator(m.excludedHighTiersCount, m.fromIterator, iterator);
      const maxAllowedTier = board.maxDealableTier - excluded;
      if (maxAllowedTier < board.firstOpenedTier) continue;

      for (const p of packs) {
        if (p.isLocked || p.tier <= maxAllowedTier) continue;
        if (m.replacementPolicy === 0) {
          p.tier = maxAllowedTier;
        } else if (m.replacementPolicy === 1) {
          p.tier = random.rangeInt(board.firstOpenedTier, maxAllowedTier + 1);
        } else {
          p.tier = Math.max(
            random.rangeInt(board.firstOpenedTier, maxAllowedTier + 1),
            random.rangeInt(board.firstOpenedTier, maxAllowedTier + 1),
          );
        }
      }
    } else if (mod === DealDifficultyModifier.ReducePressure) {
      const m = CFG.easier.reducePressure;
      const reduction = getValueForIterator(m.coinsReduction, m.fromIterator, iterator);
      const maxStacks = getValueForIterator(m.maxAffectedStacks, m.fromIterator, iterator);
      if (reduction < 1 || maxStacks < 1) continue;

      const candidates: number[] = [];
      for (let i = 0; i < packs.length; i++) {
        if (!packs[i].isLocked && packs[i].count >= 2) candidates.push(i);
      }
      if (candidates.length > maxStacks) fisherYatesShuffle(candidates, random);
      const n = Math.min(maxStacks, candidates.length);
      for (let i = 0; i < n; i++) {
        const p = packs[candidates[i]];
        p.count = Math.max(1, p.count - reduction);
      }
    }
  }
}

/** Exact `HardDealMarkLogic` (visual Deal-button badge roll state). */
export interface HardDealState {
  lastHardDealNumber: number;
  rolledDealNumber: number;
  isRolledHard: boolean;
  hardDealCount: number;
  isNextDealHard: boolean;
}

export function createHardDealState(): HardDealState {
  return {
    lastHardDealNumber: 0,
    rolledDealNumber: 0,
    isRolledHard: false,
    hardDealCount: 0,
    isNextDealHard: false,
  };
}

export function rollNextHardDealMark(
  state: HardDealState,
  dealCountOnLevel: number,
  hardDealCfg: readonly [number, number] | undefined,
  random: IDealRandom,
): void {
  const nextDeal = dealCountOnLevel + 1;
  if (hardDealCfg) {
    const [interval, chance] = hardDealCfg;
    const isCandidate = interval >= 1 && chance > 0 && nextDeal - state.lastHardDealNumber > interval;
    if (state.rolledDealNumber !== nextDeal && isCandidate) {
      state.rolledDealNumber = nextDeal;
      state.isRolledHard = isChanceSuccessful(random, chance);
    }
  }
  state.isNextDealHard = state.isRolledHard && state.rolledDealNumber === nextDeal;
}

export function recordLandedDealForHardMark(
  state: HardDealState,
  newDealCountOnLevel: number,
  hardDealCfg: readonly [number, number] | undefined,
  random: IDealRandom,
): void {
  if (state.isRolledHard && state.rolledDealNumber === newDealCountOnLevel) {
    state.lastHardDealNumber = newDealCountOnLevel;
    state.hardDealCount++;
  }
  rollNextHardDealMark(state, newDealCountOnLevel, hardDealCfg, random);
}
