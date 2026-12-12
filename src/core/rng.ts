// Exact RNG & Shuffling primitives verified from Pocket Sort: Coin Puzzle (`DealRandomExtensions`, `DealSlotsOrderLogic`).

export interface IDealRandom {
  /** Uniform integer in [minInclusive, maxExclusive) — matches UnityEngine.Random.Range(int, int) */
  rangeInt(minInclusive: number, maxExclusive: number): number;
  /** Uniform float in [minInclusive, maxInclusive] — matches UnityEngine.Random.Range(float, float) */
  rangeFloat(minInclusive: number, maxInclusive: number): number;
}

/** Fast deterministic Mulberry32 PRNG implementing IDealRandom (for reproducible tests & seeded runs). */
export class SeededDealRandom implements IDealRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x9e3779b9;
  }

  private next01(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  rangeInt(minInclusive: number, maxExclusive: number): number {
    if (maxExclusive <= minInclusive) return minInclusive;
    return minInclusive + Math.floor(this.next01() * (maxExclusive - minInclusive));
  }

  rangeFloat(minInclusive: number, maxInclusive: number): number {
    return minInclusive + this.next01() * (maxInclusive - minInclusive);
  }
}

/** Production Math.random()-backed IDealRandom. */
export class LiveDealRandom implements IDealRandom {
  rangeInt(minInclusive: number, maxExclusive: number): number {
    if (maxExclusive <= minInclusive) return minInclusive;
    return minInclusive + Math.floor(Math.random() * (maxExclusive - minInclusive));
  }

  rangeFloat(minInclusive: number, maxInclusive: number): number {
    return minInclusive + Math.random() * (maxInclusive - minInclusive);
  }
}

/** Always returns minimum bound (matches Pocket Sort's `LowestDealRandom` used in DisableMechanics probe). */
export const LOWEST_DEAL_RANDOM: IDealRandom = {
  rangeInt(minInclusive: number): number {
    return minInclusive;
  },
  rangeFloat(minInclusive: number): number {
    return minInclusive;
  },
};

/** Exact `DealRandomExtensions.IsChanceSuccessful`: RangeFloat(0.0001, 100.0) < chancePercent */
export function isChanceSuccessful(random: IDealRandom, chancePercent: number): boolean {
  if (chancePercent <= 0) return false;
  if (chancePercent >= 100) return true;
  return random.rangeFloat(0.0001, 100.0) < chancePercent;
}

/** Exact forward Fisher-Yates used by `DealRandomExtensions.Shuffle<T>` in difficulty modifiers. */
export function fisherYatesShuffle<T>(list: T[], random: IDealRandom): void {
  for (let i = 0; i < list.length; i++) {
    const j = i + random.rangeInt(0, list.length - i);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
}

/**
 * Exact `DealSlotsOrderLogic.ShuffleSlots`:
 * Swaps index 0 with a random index in [1, list.length - 1], repeated `list.length * multiplier` times (default multiplier = 2).
 */
export function shuffleDealSlots<T>(list: T[], random: IDealRandom, multiplier = 2): void {
  if (list.length < 2) return;
  const iterations = list.length * multiplier;
  for (let i = 0; i < iterations; i++) {
    const idx = random.rangeInt(1, list.length);
    const tmp = list[0];
    list[0] = list[idx];
    list[idx] = tmp;
  }
}
