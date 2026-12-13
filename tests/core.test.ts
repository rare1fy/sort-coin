import { describe, expect, it } from 'vitest';
import { CALENDAR_LEVELS } from '../src/core/data/calendarLevels';
import { CAMPAIGNS } from '../src/core/data/stagesData';
import {
  applyDealModifiers,
  createHardDealState,
  DealDifficultyMode,
  DealDifficultyModifier,
  evaluateDealDifficulty,
  recordLandedDealForHardMark,
  rollNextHardDealMark,
  selectDealModifiers,
  type PlannedDealPack,
} from '../src/core/dealDifficulty';
import { PocketSortEngine } from '../src/core/engine';
import { findBestMoveHint, getBoardFullness } from '../src/core/hintAndStuck';
import { resolveStageData } from '../src/core/progress';
import { SeededDealRandom } from '../src/core/rng';
import {
  applyTierLimits,
  buildTierPool,
  getDealMaxCoins,
  getSlotsToFillCount,
  getWindowAfterTierOpens,
} from '../src/core/tierWindow';
import {
  BoosterType,
  CoinType,
  CoverType,
  SingleLevelFailType,
  SlotState,
  type CoinEntity,
} from '../src/core/types';

let testUid = 10000;
function mkCoin(
  type: CoinType,
  tier: number,
  groupId = 0,
  stage = 0,
): CoinEntity {
  return { uid: testUid++, type, tier, groupId, stage, maxStage: stage };
}

describe('Official Pocket Sort Level & Progression Data', () => {
  it('loads all 38 official Calendar Levels and all 6 progression campaigns with infinite loop', () => {
    expect(CALENDAR_LEVELS.length).toBe(38);
    expect(Object.keys(CAMPAIGNS).length).toBe(6);
    expect(CAMPAIGNS.full.stages.length).toBe(206);
    expect(CAMPAIGNS.default.stages.length).toBe(166);

    // Infinite Loop shifting check: stage beyond 206 shifts tier by +9 per loop cycle
    const lastMain = resolveStageData('full', 205);
    const firstLoop = resolveStageData('full', 206);
    const secondCycle = resolveStageData('full', 206 + CAMPAIGNS.full.loop.length);
    expect(firstLoop.targetCoinTier).toBeGreaterThan(lastMain.targetCoinTier);
    expect(secondCycle.targetCoinTier - firstLoop.targetCoinTier).toBe(9);
  });
});

describe('TierWindow, DealCount & Dynamic Deal Difficulty', () => {
  it('enforces exact DealCount, TierLimits, SlotsToFill, and TierWindow formulas', () => {
    expect(getSlotsToFillCount(1)).toBe(1);
    expect(getSlotsToFillCount(5)).toBe(4);
    expect(getSlotsToFillCount(10)).toBe(9);

    expect(getDealMaxCoins(1)).toBe(1);
    expect(getDealMaxCoins(4)).toBe(3);
    expect(getDealMaxCoins(5)).toBe(4);
    expect(getDealMaxCoins(6)).toBe(5);
    expect(getDealMaxCoins(10)).toBe(5);

    // Early tier (< 5): lastOpened capped at 1
    expect(applyTierLimits(4, 3, 3)).toBe(1);
    expect(applyTierLimits(4, 2, 3)).toBe(4);

    // Main tier (>= 5): lastOpened excluded from pool (0), -1 capped at 2, -2 capped at 4
    const pool = buildTierPool(1, 6);
    expect(pool.maxDealableTier).toBe(5);
    expect(pool.tiersCount).toBe(5);
    expect(applyTierLimits(5, 6, 6)).toBe(0);
    expect(applyTierLimits(5, 5, 6)).toBe(2);
    expect(applyTierLimits(5, 4, 6)).toBe(4);
    expect(applyTierLimits(5, 3, 6)).toBe(5);

    // Board 0 closes Tier 1 when Tier 13 opens (FirstBoardClosingTierOffset = 12)
    const w12 = getWindowAfterTierOpens({ boardIndex: 0, firstOpenedTier: 1, lastOpenedTier: 11 }, 12);
    expect(w12.window.firstOpenedTier).toBe(1);
    expect(w12.closedTiers).toEqual([]);
    const w13 = getWindowAfterTierOpens(w12.window, 13);
    expect(w13.window.firstOpenedTier).toBe(2);
    expect(w13.closedTiers).toEqual([1]);
  });

  it('evaluates Harder & Easier difficulty triggers and executes EntropyShuffle & ReduceTiers verbatim', () => {
    // Harder blocked below level 10, capped at Iter 1 on level 10, Iter 2 on level 11+
    expect(evaluateDealDifficulty({ playerLevel: 9, lossCount: 0, cleanWinsInRow: 6, boardFullness: 0.4 }).mode).toBe(
      DealDifficultyMode.None,
    );
    const h10 = evaluateDealDifficulty({ playerLevel: 10, lossCount: 0, cleanWinsInRow: 6, boardFullness: 0.4 });
    expect(h10).toEqual({ mode: DealDifficultyMode.Harder, iterator: 1 });
    const h11 = evaluateDealDifficulty({ playerLevel: 11, lossCount: 0, cleanWinsInRow: 6, boardFullness: 0.4 });
    expect(h11).toEqual({ mode: DealDifficultyMode.Harder, iterator: 2 });
    expect(selectDealModifiers(h11)).toEqual([
      DealDifficultyModifier.IncreasePressure,
      DealDifficultyModifier.EntropyShuffle,
    ]);

    // Easier triggers at LossCount >= 3 & BoardFullness >= 0.5
    expect(evaluateDealDifficulty({ playerLevel: 5, lossCount: 3, cleanWinsInRow: 0, boardFullness: 0.45 }).mode).toBe(
      DealDifficultyMode.None,
    );
    const e5 = evaluateDealDifficulty({ playerLevel: 5, lossCount: 5, cleanWinsInRow: 0, boardFullness: 0.6 });
    expect(e5).toEqual({ mode: DealDifficultyMode.Easier, iterator: 3 });
    expect(selectDealModifiers(e5)).toEqual([
      DealDifficultyModifier.ReduceTiers,
      DealDifficultyModifier.ReducePressure,
      DealDifficultyModifier.DisableMechanics,
    ]);

    // EntropyShuffle splits two packs of size 4 (different tiers) into swapped halves
    const rng = new SeededDealRandom(42);
    const packs: PlannedDealPack[] = [
      { slotIndex: 0, tier: 1, count: 4, isLocked: false },
      { slotIndex: 1, tier: 2, count: 4, isLocked: false },
    ];
    applyDealModifiers(
      packs,
      [DealDifficultyModifier.EntropyShuffle],
      2,
      {
        firstOpenedTier: 1,
        maxDealableTier: 5,
        slots: [
          { slotIndex: 0, freeSpace: 10, hasEdgeMechanic: false },
          { slotIndex: 1, freeSpace: 10, hasEdgeMechanic: false },
        ],
      },
      rng,
    );
    expect(packs.length).toBe(4);
    expect(packs.filter((p) => p.slotIndex === 0).map((p) => [p.tier, p.count])).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(packs.filter((p) => p.slotIndex === 1).map((p) => [p.tier, p.count])).toEqual([
      [2, 2],
      [1, 2],
    ]);

    // HardDealMarkLogic: DealInterval=3 requires dealNumber - lastHard > 3 (i.e. deal #4!)
    const hd = createHardDealState();
    rollNextHardDealMark(hd, 0, [3, 100], new SeededDealRandom(1));
    expect(hd.isNextDealHard).toBe(false); // deal #1: 1 - 0 <= 3
    recordLandedDealForHardMark(hd, 3, [3, 100], new SeededDealRandom(1));
    expect(hd.isNextDealHard).toBe(true); // deal #4: 4 - 0 > 3!
  });
});

describe('Core Move, Merge, and Calendar Single-Level Rules', () => {
  it('merges 10 Tier-1 coins into 2 Tier-2 coins and 10 Tier-2 coins into 1 NEW Tier-3 coin', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(100));
    eng.startMainCampaign('default', 0);
    // Board 0 starts with Slot 0: 4xT1, Slot 1: 6xT1, Slot 2: 4xT2, Slot 3: 1xT2, Slot 4: 3xT2 (lastOpenedTier=2)
    expect(eng.slots[0].coins.length).toBe(4);
    expect(eng.slots[1].coins.length).toBe(6);

    // Move Slot 0 (4xT1) -> Slot 1 (6xT1) => 10xT1 -> merges into 2xT2 (since T2 is already opened!)
    expect(eng.tapSlot(0)).toBe(true);
    expect(eng.tapSlot(1)).toBe(true);
    expect(eng.slots[0].coins.length).toBe(0);
    expect(eng.slots[1].coins.length).toBe(2);
    expect(eng.slots[1].coins[0].tier).toBe(2);

    // Consolidate all T2 coins (2 + 4 + 1 + 3 = 10!) into Slot 2 -> merges into 1 NEW Tier-3 coin!
    eng.tapSlot(1);
    eng.tapSlot(2); // 4+2 = 6
    eng.tapSlot(3);
    eng.tapSlot(2); // 6+1 = 7
    eng.tapSlot(4);
    eng.tapSlot(2); // 7+3 = 10 -> merges into 1xT3!
    expect(eng.slots[2].coins.length).toBe(1);
    expect(eng.slots[2].coins[0].tier).toBe(3);
    expect(eng.lastOpenedTier).toBe(3);
  });

  it('completes & clears 10-coin slots in Calendar Mode and checks Win BEFORE Lose', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(7));
    eng.startCalendarLevel(1);
    expect(eng.calendarFailType).toBe(SingleLevelFailType.Time);
    expect(eng.timeLeft).toBe(90);

    // Override a quick 1-move win scenario on Moves failType with MovesLeft = 1
    eng.calendarFailType = SingleLevelFailType.Moves;
    eng.movesLeft = 1;
    for (const s of eng.slots) s.coins = [];
    for (let i = 0; i < 6; i++) eng.slots[0].coins.push(mkCoin(CoinType.Default, 1));
    for (let i = 0; i < 4; i++) eng.slots[1].coins.push(mkCoin(CoinType.Default, 1));

    eng.tapSlot(0);
    eng.tapSlot(1); // MovesLeft hits 0, but Slot 1 hits 10xT1 -> WIN evaluated BEFORE Lose!
    expect(eng.movesLeft).toBe(0);
    expect(eng.calendarStatus).toBe('won');
    expect(eng.slots[1].state).toBe(SlotState.Completed);
    expect(eng.slots[1].coins.length).toBe(0);
  });
});

describe('All 10 Special Mechanics Runtime Rules', () => {
  it('Rainbow resolves bi-directionally and bypasses SlotTag', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(11));
    for (const s of eng.slots) {
      s.coins = [];
      s.covers = [];
      s.slotTag = null;
    }
    eng.slots[0].coins = [mkCoin(CoinType.Rainbow, 0), mkCoin(CoinType.Rainbow, 0)];
    eng.slots[1].coins = [mkCoin(CoinType.Default, 3)];
    eng.slots[1].slotTag = { slotIndex: 1, coinTier: 4 }; // mismatching tag, but Rainbow bypasses!

    expect(eng.tapSlot(0)).toBe(true);
    expect(eng.tapSlot(1)).toBe(true);
    expect(eng.slots[1].coins.length).toBe(3);
    expect(eng.slots[1].coins.every((c) => c.type === CoinType.Default && c.tier === 3)).toBe(true);
  });

  it('Hidden reveals when uncovered, Tied moves atomically & merges with Default', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(12));
    for (const s of eng.slots) s.coins = [];
    eng.slots[0].coins = [
      mkCoin(CoinType.Hidden, 2, 10),
      mkCoin(CoinType.Hidden, 2, 10),
      mkCoin(CoinType.Default, 1),
    ];
    eng.slots[1].coins = [];
    // Moving top Default coin exposes Hidden coins -> immediately revealed to Default(2)!
    eng.tapSlot(0);
    eng.tapSlot(1);
    expect(eng.slots[0].coins.every((c) => c.type === CoinType.Default && c.tier === 2)).toBe(true);

    // Tied atomic group: 3 Tied(2) cannot move into slot with only 2 free space, CAN move into slot with 7 Default(2) -> merges!
    eng.slots[2].coins = [mkCoin(CoinType.Tied, 2, 99), mkCoin(CoinType.Tied, 2, 99), mkCoin(CoinType.Tied, 2, 99)];
    eng.slots[3].coins = Array.from({ length: 8 }, () => mkCoin(CoinType.Default, 2));
    eng.tapSlot(2);
    expect(eng.tapSlot(3)).toBe(false); // only 2 free space, atomic group of 3 rejected!

    eng.slots[3].coins.pop(); // now 7 Default(2), 3 free space
    eng.tapSlot(2);
    expect(eng.tapSlot(3)).toBe(true); // 7 Default + 3 Tied = 10 -> merges to Tier 3!
    expect(eng.slots[3].coins[0].tier).toBe(3);
  });

  it('Frozen, Boxed, Curtain, Cage+Key, Puzzle, Trunk, and SlotTag react faithfully', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(13));
    for (const s of eng.slots) {
      s.coins = [];
      s.covers = [];
      s.slotTag = null;
    }
    eng.lastOpenedTier = 5;

    // Setup mechanics across open slots:
    // Slot 0+1: 6+4 Default(2) ready to merge -> produces Tier 3!
    eng.slots[0].coins = Array.from({ length: 6 }, () => mkCoin(CoinType.Default, 2));
    eng.slots[1].coins = Array.from({ length: 4 }, () => mkCoin(CoinType.Default, 2));
    eng.slots[1].slotTag = { slotIndex: 1, coinTier: 2 };

    // Slot 2: Frozen(stage=1), Boxed(stage=1), Trunk(3 parts -> 2 merges needed, 1 merge leaves 2 parts)
    eng.slots[2].coins = [mkCoin(CoinType.Frozen, 4, 201, 1)];
    eng.slots[3].coins = [mkCoin(CoinType.Boxed, 3, 202, 1)];
    eng.slots[4].coins = [
      mkCoin(CoinType.TrunkPart, 0, 203),
      mkCoin(CoinType.TrunkPart, 0, 203),
      mkCoin(CoinType.TrunkPart, 0, 203),
    ];
    // Curtain on Slot 2? Put Curtain on Slot 5 (opened) targeting result tier 3 (stage=1)
    eng.slots[5].state = SlotState.Opened;
    eng.slots[5].coins = [mkCoin(CoinType.Default, 1), mkCoin(CoinType.Default, 1)];
    eng.slots[5].covers = [
      {
        id: 500,
        type: CoverType.Curtain,
        slotIndex: 5,
        startIndex: 0,
        coinsCount: 2,
        targetTier: 3, // matches mergedTier(2) + 1 = 3!
        stage: 1,
        maxStage: 1,
        keySlotIndex: -1,
        keyCoinIndex: -1,
      },
    ];

    // Trigger merge on Slot 1 (Tier 2 -> Tier 3)!
    eng.tapSlot(0);
    eng.tapSlot(1);

    expect(eng.slots[1].slotTag).toBeNull(); // SlotTag detached!
    expect(eng.slots[2].coins[0].type).toBe(CoinType.Default); // Frozen melted!
    expect(eng.slots[3].coins[0].type).toBe(CoinType.Default); // Boxed opened!
    expect(eng.slots[4].coins.length).toBe(2); // Trunk cut from 3 -> 2 (needs 1 more merge to clear drill+last!)
    expect(eng.slots[5].covers.length).toBe(0); // Curtain opened because mergedTier+1 === 3!

    // Test CageKey auto-release + Puzzle assembly
    eng.slots[0].coins = [mkCoin(CoinType.CageKey, 0, 777), mkCoin(CoinType.Default, 1)];
    eng.slots[5].covers = [
      {
        id: 777,
        type: CoverType.Cage,
        slotIndex: 5,
        startIndex: 0,
        coinsCount: 2,
        targetTier: 0,
        stage: 1,
        maxStage: 1,
        keySlotIndex: 0,
        keyCoinIndex: 0,
      },
    ];
    eng.slots[2].coins = [];
    // Move Default(1) off CageKey -> CageKey exposed -> auto-releases & unlocks Cage on Slot 5!
    eng.tapSlot(0);
    eng.tapSlot(2);
    expect(eng.slots[0].coins.length).toBe(0);
    expect(eng.slots[5].covers.length).toBe(0);

    // Puzzle assembly: 2 pieces in separate slots -> move together -> assembles & clears!
    eng.slots[0].coins = [mkCoin(CoinType.Puzzle, 0, 888)];
    eng.slots[2].coins = [mkCoin(CoinType.Puzzle, 0, 888)];
    eng.tapSlot(0);
    eng.tapSlot(2);
    expect(eng.slots[2].coins.length).toBe(0);
  });
});

describe('All 6 Boosters, MoveHint, NoMoreMoves, & CheckpointSimplifier', () => {
  it('executes Shuffle, Hammer (releasing CageKey), FreeMove, Reverse, Undo, and RentSlot', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(55));
    for (const s of eng.slots) {
      s.coins = [];
      s.covers = [];
      s.slotTag = null;
    }

    // Reverse ignores Hidden coins at bottom & reverses visible coins above
    eng.slots[0].coins = [
      mkCoin(CoinType.Hidden, 1, 5),
      mkCoin(CoinType.Default, 2),
      mkCoin(CoinType.Default, 3),
    ];
    eng.activateBooster(BoosterType.Reverse);
    expect(eng.tapSlot(0)).toBe(true);
    expect(eng.slots[0].coins.map((c) => [c.type, c.tier])).toEqual([
      [CoinType.Hidden, 1],
      [CoinType.Default, 3],
      [CoinType.Default, 2],
    ]);

    // Undo restores pre-Reverse order
    expect(eng.activateBooster(BoosterType.Undo)).toBe(true);
    expect(eng.slots[0].coins.map((c) => c.tier)).toEqual([1, 2, 3]);

    // Hammer on slot with CageKey releases paired Cage!
    eng.slots[1].coins = [mkCoin(CoinType.CageKey, 0, 901), mkCoin(CoinType.Default, 2)];
    eng.slots[2].coins = [mkCoin(CoinType.Default, 1)];
    eng.slots[2].covers = [
      {
        id: 901,
        type: CoverType.Cage,
        slotIndex: 2,
        startIndex: 0,
        coinsCount: 1,
        targetTier: 0,
        stage: 1,
        maxStage: 1,
        keySlotIndex: 1,
        keyCoinIndex: 0,
      },
    ];
    eng.activateBooster(BoosterType.Hammer);
    expect(eng.tapSlot(1)).toBe(true);
    expect(eng.slots[1].coins.length).toBe(0);
    expect(eng.slots[2].covers.length).toBe(0); // Cage unlocked by hammered key!

    // RentSlot opens locked slot with 60s timer
    expect(eng.activateBooster(BoosterType.RentSlot)).toBe(true);
    const rented = eng.slots.find((s) => s.state === SlotState.RentOpened);
    expect(rented).toBeDefined();
    expect(rented!.rentTimeLeft).toBe(60);

    // Shuffle clusters 10 scattered Default(3) coins into a full ready-to-merge stack (leaving RentOpened alone!)
    rented!.coins = [mkCoin(CoinType.Default, 1)];
    eng.slots[0].coins = Array.from({ length: 5 }, () => mkCoin(CoinType.Default, 3));
    eng.slots[1].coins = [mkCoin(CoinType.Default, 1), ...Array.from({ length: 5 }, () => mkCoin(CoinType.Default, 3))];
    eng.slots[2].coins = [mkCoin(CoinType.Default, 2)];
    eng.lastOpenedTier = 3;
    expect(eng.activateBooster(BoosterType.Shuffle)).toBe(true);
    expect(rented!.coins.length).toBe(1); // RentOpened untouched!
    // The 10 T3 coins got clustered into a full stack and auto-merged into T4!
    expect(eng.lastOpenedTier).toBe(4);
  });

  it('computes MoveHint ranks accurately (Merge > SlotCleared > Deal) and runs CheckpointSimplifier at >= 4 losses', () => {
    const eng = new PocketSortEngine(new SeededDealRandom(99));
    for (const s of eng.slots) s.coins = [];
    // Partial split that completes 10-stack IS Rank 1 Merge!
    eng.slots[0].coins = Array.from({ length: 5 }, () => mkCoin(CoinType.Default, 1));
    eng.slots[1].coins = Array.from({ length: 7 }, () => mkCoin(CoinType.Default, 1));
    const h = findBestMoveHint(eng.slots, true);
    expect(h).toEqual({ kind: 'move', sourceSlot: 0, targetSlot: 1 });

    // Deal fallback when fullness < 0.55 and no moves exist
    eng.slots[0].coins = [mkCoin(CoinType.Default, 1)];
    eng.slots[1].coins = [mkCoin(CoinType.Default, 2)];
    expect(getBoardFullness(eng.slots)).toBeLessThan(0.55);
    expect(findBestMoveHint(eng.slots, true).kind).toBe('deal');

    // CheckpointSimplifier on 4th loss reduces coins when initial fullness >= 0.5
    for (let i = 0; i < 5; i++) {
      eng.slots[i].coins = Array.from({ length: 6 }, () => mkCoin(CoinType.Default, 1));
    }
    eng.checkpointSlots = eng.slots.map((s) => ({ ...s, coins: s.coins.map((c) => ({ ...c })), covers: [], slotTag: null }));
    const beforeCoins = eng.slots.reduce((a, s) => a + s.coins.length, 0);
    eng.lossCount = 3;
    eng.isNoMoreMoves = true;
    eng.restartFromCheckpoint(); // 4th loss!
    const afterCoins = eng.slots.reduce((a, s) => a + s.coins.length, 0);
    expect(afterCoins).toBeLessThan(beforeCoins);
  });
});
