// Successive relief passes for players retrying a crowded checkpoint.

import { GAME_CONFIG } from './data/configData';
import {
  CoinType,
  CoverType,
  FeatureType,
  type CoinEntity,
  type SlotModel,
} from './types';
import { getBoardFullness } from './hintAndStuck';
import { isCoinCovered } from './slotRules';

const CFG = GAME_CONFIG.checkpointSimplifier;

export interface CheckpointSimplifierState {
  initialFullness: number;
  simplifiedPasses: number;
  hasRemovedMechanic: boolean;
}

export function createCheckpointSimplifierState(): CheckpointSimplifierState {
  return { initialFullness: 0, simplifiedPasses: 0, hasRemovedMechanic: false };
}

export function cloneSlots(slots: readonly SlotModel[]): SlotModel[] {
  return slots.map((s) => ({
    ...s,
    coins: s.coins.map((c) => ({ ...c })),
    covers: s.covers.map((cv) => ({ ...cv })),
    slotTag: s.slotTag ? { ...s.slotTag } : null,
  }));
}

// Removing a coin below a cover moves the whole cover one seat. Keep its
// original membership even when more than one removal pass runs in a turn.
export function removeSlotCoins(slot: SlotModel, remove: (coin: CoinEntity, index: number) => boolean): number {
  const removedBefore = [0];
  const kept = slot.coins.filter((coin, index) => {
    const drop = remove(coin, index);
    removedBefore.push(removedBefore[index] + Number(drop));
    return !drop;
  });
  const removed = slot.coins.length - kept.length;
  if (removed) {
    slot.coins = kept;
    slot.covers = slot.covers.filter(cover => {
      const start = cover.startIndex;
      const end = start + cover.coinsCount;
      cover.startIndex -= removedBefore[start];
      cover.coinsCount -= removedBefore[end] - removedBefore[start];
      return cover.coinsCount > 0;
    });
  }
  return removed;
}

/** Deterministic PRNG matching .NET `new System.Random(0)` for mechanic removal selection */
function deterministicSelectIndex(len: number): number {
  if (len <= 1) return 0;
  // System.Random(0).Next(0, len) first value is constant for seed=0 (~0.726243 * len)
  return Math.floor(0.7262432699679598 * len) % len;
}

/**
 * Exact 9-step `CheckpointSimplifierLogic.Simplify(snapshot, lowestTier)` when player has >= 4 losses.
 * Mutates and returns `{ modified, slots, simplifiedSlots }`.
 */
export function trySimplifyCheckpointBoard(
  checkpointSlots: readonly SlotModel[],
  lossCount: number,
  lowestTier: number,
  state: CheckpointSimplifierState,
): { modified: boolean; slots: SlotModel[]; simplifiedSlots: number[] } {
  const copy = cloneSlots(checkpointSlots);
  if (lossCount < CFG.minLossesToActivate) {
    return { modified: false, slots: copy, simplifiedSlots: [] };
  }
  if (state.initialFullness <= 0) {
    state.initialFullness = getBoardFullness(copy);
  }
  if (state.initialFullness < CFG.boardFullnessThreshold) {
    return { modified: false, slots: copy, simplifiedSlots: [] };
  }

  const changedSlots = new Set<number>();
  const highestTier = lowestTier + CFG.lowTierOffset;

  // Step 3: Remove exposed cages (top coin in keySlotIndex is CageKey matching cage.id)
  let exposedCagesRemoved = 0;
  for (const s of copy) {
    for (let ci = s.covers.length - 1; ci >= 0; ci--) {
      const cv = s.covers[ci];
      if (cv.type !== CoverType.Cage) continue;
      const keySlot = copy[cv.keySlotIndex];
      const top = keySlot?.coins[keySlot.coins.length - 1];
      if (top && top.type === CoinType.CageKey && top.groupId === cv.id) {
        s.covers.splice(ci, 1);
        removeSlotCoins(keySlot, c => c.type === CoinType.CageKey && c.groupId === cv.id);
        changedSlots.add(s.index);
        changedSlots.add(keySlot.index);
        exposedCagesRemoved++;
      }
    }
  }

  // Step 4 & 5: Build protected ranges and execute 1 coin-removal pass across [lowestTier .. highestTier]
  const countRemovableInTier = (tier: number): number => {
    let n = 0;
    for (const s of copy) {
      for (let i = 0; i < s.coins.length; i++) {
        if (s.coins[i].type === CoinType.Default && s.coins[i].tier === tier && !isCoinCovered(s, i)) {
          n++;
        }
      }
    }
    return n;
  };

  const removeTierCoins = (tier: number, maxToRemove: number): number => {
    let removed = 0;
    for (const s of copy) {
      if (removed >= maxToRemove) break;
      removeSlotCoins(s, (c, i) => {
        if (removed < maxToRemove && c.type === CoinType.Default && c.tier === tier && !isCoinCovered(s, i)) {
          removed++;
          changedSlots.add(s.index);
          return true;
        }
        return false;
      });
    }
    return removed;
  };

  let coinsRemoved = 0;
  for (let tier = lowestTier; tier <= highestTier; tier++) {
    const avail = countRemovableInTier(tier);
    if (avail < 1) continue;
    // Special case verified in binary: if nothing removed yet and tier has >= MinCoinsPerPass(5), remove ALL of that tier!
    if (coinsRemoved === 0 && avail >= CFG.minCoinsPerPass) {
      coinsRemoved = removeTierCoins(tier, avail);
      break;
    }
    const toRemove = Math.min(avail, CFG.minCoinsPerPass - coinsRemoved);
    coinsRemoved += removeTierCoins(tier, toRemove);
    if (coinsRemoved >= CFG.minCoinsPerPass) break;
  }

  // Step 7: Optional mechanic removal (at most once per checkpoint)
  let hasRemovableLeft = false;
  for (let tier = lowestTier; tier <= highestTier && !hasRemovableLeft; tier++) {
    for (const s of copy) {
      for (let i = 0; i < s.coins.length; i++) {
        if (s.coins[i].type === CoinType.Default && s.coins[i].tier === tier && !isCoinCovered(s, i)) {
          hasRemovableLeft = true;
          break;
        }
      }
    }
  }

  let mechanicsRemoved = 0;
  const hasNoCoinsToRemove = coinsRemoved === 0 || !hasRemovableLeft;
  if (
    !state.hasRemovedMechanic &&
    (coinsRemoved === 0 || (hasNoCoinsToRemove && coinsRemoved < CFG.minCoinsForSeparateMechanicPass))
  ) {
    type MechEntry = { category: FeatureType; slotIdx: number; id: number };
    const allMechs: MechEntry[] = [];
    const seenGroups = new Set<string>();
    for (const s of copy) {
      if (s.slotTag) allMechs.push({ category: FeatureType.SlotTag, slotIdx: s.index, id: 0 });
      for (const cv of s.covers) {
        allMechs.push({
          category: cv.type === CoverType.Cage ? FeatureType.Cage : FeatureType.Curtain,
          slotIdx: s.index,
          id: cv.id,
        });
      }
      for (const c of s.coins) {
        if (c.type === CoinType.Hidden) {
          allMechs.push({ category: FeatureType.HiddenCoins, slotIdx: s.index, id: c.uid });
        } else if (
          c.type === CoinType.Tied ||
          c.type === CoinType.Frozen ||
          c.type === CoinType.Boxed ||
          c.type === CoinType.Puzzle ||
          c.type === CoinType.TrunkPart
        ) {
          const gk = `${c.type}:${c.groupId}`;
          if (!seenGroups.has(gk)) {
            seenGroups.add(gk);
            const cat =
              c.type === CoinType.Tied
                ? FeatureType.TiedCoins
                : c.type === CoinType.Frozen
                  ? FeatureType.FrozenCoins
                  : c.type === CoinType.Boxed
                    ? FeatureType.BoxCoins
                    : c.type === CoinType.Puzzle
                      ? FeatureType.Puzzle
                      : FeatureType.Trunk;
            allMechs.push({ category: cat, slotIdx: s.index, id: c.groupId });
          }
        }
      }
    }

    if (allMechs.length > 0) {
      const pick = allMechs[deterministicSelectIndex(allMechs.length)];
      const sl = copy[pick.slotIdx];
      if (pick.category === FeatureType.SlotTag) {
        sl.slotTag = null;
        changedSlots.add(sl.index);
      } else if (pick.category === FeatureType.Curtain || pick.category === FeatureType.Cage) {
        const cvIdx = sl.covers.findIndex((cv) => cv.id === pick.id);
        if (cvIdx >= 0) {
          const cv = sl.covers[cvIdx];
          sl.covers.splice(cvIdx, 1);
          removeSlotCoins(sl, (c, idx) =>
            c.type === CoinType.Default && idx >= cv.startIndex && idx < cv.startIndex + cv.coinsCount);
          changedSlots.add(sl.index);
          if (pick.category === FeatureType.Cage) {
            for (const other of copy) {
              if (removeSlotCoins(other, c => c.type === CoinType.CageKey && c.groupId === cv.id)) {
                changedSlots.add(other.index);
              }
            }
          }
        }
      } else if (pick.category === FeatureType.HiddenCoins) {
        removeSlotCoins(sl, c => c.uid === pick.id);
        changedSlots.add(sl.index);
      } else {
        const targetType =
          pick.category === FeatureType.TiedCoins
            ? CoinType.Tied
            : pick.category === FeatureType.FrozenCoins
              ? CoinType.Frozen
              : pick.category === FeatureType.BoxCoins
                ? CoinType.Boxed
                : pick.category === FeatureType.Puzzle
                  ? CoinType.Puzzle
                  : CoinType.TrunkPart;
        for (const other of copy) {
          if (removeSlotCoins(other, c => c.type === targetType && c.groupId === pick.id)) {
            changedSlots.add(other.index);
          }
        }
      }
      mechanicsRemoved = 1;
      state.hasRemovedMechanic = true;
    }
  }

  // Step 8: Remove completed puzzles (all remaining pieces of a Puzzle group in same slot)
  let puzzlesRemoved = 0;
  const puzzleSlotsByGroup = new Map<number, Set<number>>();
  for (const s of copy) {
    for (const c of s.coins) {
      if (c.type === CoinType.Puzzle) {
        if (!puzzleSlotsByGroup.has(c.groupId)) puzzleSlotsByGroup.set(c.groupId, new Set());
        puzzleSlotsByGroup.get(c.groupId)!.add(s.index);
      }
    }
  }
  for (const [gid, slotSet] of puzzleSlotsByGroup.entries()) {
    if (slotSet.size === 1) {
      const onlySlot = copy[[...slotSet][0]];
      removeSlotCoins(onlySlot, c => c.type === CoinType.Puzzle && c.groupId === gid);
      changedSlots.add(onlySlot.index);
      puzzlesRemoved++;
    }
  }

  // Reveal just the newly exposed front run, after all removal passes.
  for (const s of copy) {
    const top = s.coins[s.coins.length - 1];
    if (top?.type === CoinType.Hidden) {
      for (let i = s.coins.length - 1; i >= 0; i--) {
        const coin = s.coins[i];
        if (coin.type !== CoinType.Hidden || coin.tier !== top.tier || isCoinCovered(s, i)) break;
        coin.type = CoinType.Default;
        coin.groupId = 0;
        changedSlots.add(s.index);
      }
    }
    for (const cv of s.covers) {
      if (cv.type !== CoverType.Cage) continue;
      for (const other of copy) {
        const idx = other.coins.findIndex((c) => c.type === CoinType.CageKey && c.groupId === cv.id);
        if (idx >= 0) {
          cv.keySlotIndex = other.index;
          cv.keyCoinIndex = idx;
          break;
        }
      }
    }
  }

  const modified = exposedCagesRemoved > 0 || coinsRemoved > 0 || mechanicsRemoved > 0 || puzzlesRemoved > 0;
  if (modified) state.simplifiedPasses++;
  return { modified, slots: copy, simplifiedSlots: [...changedSlots] };
}
