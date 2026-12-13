// Campaign progression, goals, streaks and initial board snapshots.

import { GAME_CONFIG } from './data/configData';
import { CAMPAIGNS, SLOT_LAYOUT_PALETTE, type RawCampaignData, type RawStageEntry } from './data/stagesData';
import { getBoardLastTier, getFirstOpenedTier } from './tierWindow';
import {
  BOARD_SLOTS_COUNT,
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  SlotState,
  WinStreakRewardType,
  type CoinEntity,
  type LevelGoalView,
  type SlotModel,
  type WinStreakState,
} from './types';

export interface ResolvedStageData {
  stageIndex: number;
  playerLevel: number;
  isRealCheckPoint: boolean;
  targetCoinTier: number;
  targetCoinCount: number;
  maxGroupCountByDeal: number;
  slotsLayout: Array<{ state: SlotState; price: number; openAtPlayerLevel: number }>;
  rainbow?: readonly [number, number, number];
  hidden?: readonly [number, number, number];
  tied?: readonly [number, number, number];
  frozen?: readonly [number, number, number, number];
  box?: readonly [number, number, number, number, number];
  curtain?: readonly [number, number, number, number, readonly number[], number];
  cage?: readonly [number, number, number, number, readonly number[]];
  puzzle?: readonly [number, number, number];
  trunk?: readonly [number, number, number, number, number, number, number, number];
  slotTag?: readonly [number, number, number];
  hardDeal?: readonly [number, number];
  opening?: Opening;
}

// Shorter goals for the first board. Keep the same stage/level indices for
// existing saves, including the intermediate targets between checkpoints.
type Opening = { tier: number; count: number; pressure: 0 | 1 | 2 };
const opening: Opening[] = [
  { tier: 4, count: 1, pressure: 0 },
  { tier: 5, count: 1, pressure: 0 },
  { tier: 5, count: 7, pressure: 2 },
  { tier: 6, count: 1, pressure: 0 },
  { tier: 6, count: 5, pressure: 2 },
  { tier: 6, count: 7, pressure: 0 },
  { tier: 7, count: 1, pressure: 1 },
  { tier: 7, count: 5, pressure: 0 },
  { tier: 7, count: 7, pressure: 0 },
  { tier: 8, count: 1, pressure: 2 },
  { tier: 8, count: 5, pressure: 0 },
  { tier: 9, count: 1, pressure: 1 },
  { tier: 9, count: 5, pressure: 0 },
  { tier: 10, count: 1, pressure: 1 },
  { tier: 10, count: 7, pressure: 0 },
];

// A new empty slot at selected milestones. Buying one early still
// works and never takes an already opened slot away from a returning player.
const freeAt = [1, 4, 8, 11, 13, 14, 17, 20, 26];

const LOOP_CYCLE_TIER_STEP = GAME_CONFIG.deal.tierWindow.boardStartTierShift; // 9

export function getCampaignData(campaignId: string): RawCampaignData {
  return CAMPAIGNS[campaignId] ?? CAMPAIGNS.full ?? CAMPAIGNS.default;
}

/** Exact `StagesProgressData.GetStageData(stageIndex)` including infinite `LoopProgressData` tier & level shifts. */
export function resolveStageData(campaignId: string, stageIndex: number): ResolvedStageData {
  const camp = getCampaignData(campaignId);
  const mainStages = camp.stages;
  const loopStages = camp.loop;

  const safeIdx = Math.max(0, stageIndex);
  let raw: RawStageEntry;
  let tierShift = 0;
  let levelShift = 0;

  if (safeIdx < mainStages.length) {
    raw = mainStages[safeIdx];
  } else {
    const lastMain = mainStages[mainStages.length - 1];
    const loopOffset = safeIdx - mainStages.length;
    const loopLen = Math.max(1, loopStages.length);
    const loopCycle = Math.floor(loopOffset / loopLen);
    raw = loopStages[loopOffset % loopLen];

    const loopLevelsCount = loopStages.reduce((mx, s) => Math.max(mx, s.lvl), 1);
    tierShift = lastMain.tgt[1] + loopCycle * LOOP_CYCLE_TIER_STEP;
    levelShift = lastMain.lvl + loopLevelsCount * loopCycle;
  }

  const baseLayout = SLOT_LAYOUT_PALETTE[raw.sl] ?? SLOT_LAYOUT_PALETTE[0];
  const slotsLayout = baseLayout.map(([st, price, openAt]) => ({
    state: st as SlotState,
    price,
    openAtPlayerLevel: openAt >= 0 ? openAt + levelShift : -1,
  }));

  const playerLevel = raw.lvl + levelShift;
  const plan = campaignId === 'full' ? opening[playerLevel - 1] : undefined;
  // The table records the threshold just passed, while the player sees the
  // goal ahead. A non-checkpoint entry tracks the next pair of merged coins.
  const previous = campaignId === 'full' ? opening[playerLevel - 2] : undefined;
  if (campaignId === 'full' && playerLevel <= 28) {
    for (let i = 0; i < freeAt.length; i++) {
      const free = playerLevel >= freeAt[i];
      slotsLayout[5 + i] = {
        state: free ? SlotState.Free : SlotState.Purchaseable,
        price: free ? 0 : 600,
        openAtPlayerLevel: free ? -1 : freeAt[i],
      };
    }
  } else if (campaignId === 'full') {
    // Keep one sorting pocket beyond the current palette. At 9+ colours
    // matching stacks used to occupy every free pocket for several levels.
    const tier = raw.tgt[1] + tierShift;
    const board = Math.ceil((tier - getBoardLastTier(0)) / LOOP_CYCLE_TIER_STEP);
    const count = tier - getFirstOpenedTier(board, tier) + 2;
    for (let i = 7; i < Math.min(count, BOARD_SLOTS_COUNT - 1); i++) {
      slotsLayout[i] = { state: SlotState.Free, price: 0, openAtPlayerLevel: -1 };
    }
  }

  return {
    stageIndex: safeIdx,
    playerLevel,
    isRealCheckPoint: raw.cp === 1,
    targetCoinTier: previous?.tier ?? raw.tgt[1] + tierShift,
    targetCoinCount: previous ? previous.count + (raw.cp ? 0 : 2) : raw.tgt[2],
    opening: plan,
    maxGroupCountByDeal: raw.maxGrp,
    slotsLayout,
    rainbow: raw.rainbow,
    hidden: raw.hidden,
    tied: raw.tied,
    frozen: raw.frozen,
    box: raw.box,
    curtain: raw.curtain,
    cage: raw.cage,
    puzzle: raw.puzzle,
    trunk: raw.trunk,
    slotTag: raw.slotTag,
    hardDeal: raw.hardDeal,
  };
}

// The first new-board checkpoint is one level after the board change. In
// between, use the new board's purchase schedule, never the outgoing layout.
// Look ahead to the actual free unlock so early purchases have an honest date
// even when the current raw layout still marks the next slot as locked.
export function boardSlotLayout(campaignId: string, stage: ResolvedStageData, boardIndex: number) {
  const end = getBoardLastTier(boardIndex);
  const prevEnd = boardIndex ? getBoardLastTier(boardIndex - 1) : 0;
  const layout = stage.slotsLayout.map(def => ({ ...def }));
  if (boardIndex && stage.targetCoinTier < prevEnd) {
    for (let i = 7; i < layout.length; i++) {
      layout[i] = { state: SlotState.Locked, price: 0, openAtPlayerLevel: -1 };
    }
  }
  for (let i = stage.stageIndex + 1; ; i++) {
    const future = resolveStageData(campaignId, i);
    if (future.targetCoinTier > end) break;
    if (future.targetCoinTier < prevEnd) continue;
    for (let k = 0; k < layout.length; k++) {
      const current = layout[k];
      const next = future.slotsLayout[k];
      if (current.state === SlotState.Opened || current.state === SlotState.Free ||
          (current.openAtPlayerLevel > 0 && current.openAtPlayerLevel <= future.playerLevel)) continue;
      if (next.state === SlotState.Free || next.state === SlotState.Opened) current.openAtPlayerLevel = future.playerLevel;
      else if (next.openAtPlayerLevel > 0 && (current.openAtPlayerLevel < 1 || current.openAtPlayerLevel > next.openAtPlayerLevel)) {
        current.openAtPlayerLevel = next.openAtPlayerLevel;
      }
    }
  }
  return layout;
}

/** Count `CoinType.Default` coins of exact `tier` across all slots. */
export function countDefaultCoinsOfTier(slots: readonly SlotModel[], tier: number): number {
  let count = 0;
  for (const s of slots) {
    for (const c of s.coins) {
      if (c.type === CoinType.Default && c.tier === tier) count++;
    }
  }
  return count;
}

/** Exact `ProgressLogic.IsNextTargetReached(stageIndex)` */
export function isNextStageTargetReached(
  campaignId: string,
  stageIndex: number,
  lastOpenedTier: number,
  slots: readonly SlotModel[],
): boolean {
  const nextStage = resolveStageData(campaignId, stageIndex + 1);
  if (nextStage.targetCoinTier <= 0) return false;
  return (
    lastOpenedTier > nextStage.targetCoinTier ||
    countDefaultCoinsOfTier(slots, nextStage.targetCoinTier) >= nextStage.targetCoinCount
  );
}

/** Exact `GoalsLogic.GetCurrentGoals()` (checkpoint goal + up to 2 helper sub-goals). */
export function computeCurrentGoals(
  campaignId: string,
  stageIndex: number,
  slots: readonly SlotModel[],
  boardIndex?: number,
): LevelGoalView[] {
  const MAX_LOOKAHEAD = 5;
  let cpStage: ResolvedStageData | null = null;
  for (let i = 1; i <= MAX_LOOKAHEAD; i++) {
    const cand = resolveStageData(campaignId, stageIndex + i);
    if (cand.isRealCheckPoint) {
      cpStage = cand;
      break;
    }
  }
  if (!cpStage) {
    cpStage = resolveStageData(campaignId, stageIndex + 1);
  }

  // Show the board-finale coin until the table is exchanged. The following
  // checkpoint is on a new board and cannot be collected on this one.
  const lastCheckpointTier = boardIndex === undefined
    ? cpStage.targetCoinTier : Math.min(cpStage.targetCoinTier, getBoardLastTier(boardIndex));
  const curStage = resolveStageData(campaignId, stageIndex);
  const currentStageTier = curStage.targetCoinTier;

  const isHigherTierPresent = (tier: number): boolean => {
    for (let t = tier + 1; t <= lastCheckpointTier; t++) {
      if (countDefaultCoinsOfTier(slots, t) > 0) return true;
    }
    return false;
  };

  const goals: LevelGoalView[] = [];
  const cpCur = countDefaultCoinsOfTier(slots, lastCheckpointTier);
  goals.push({
    coinTier: lastCheckpointTier,
    targetCount: Math.max(1, cpStage.targetCoinCount),
    currentCount: cpCur,
    remaining: Math.max(0, Math.max(1, cpStage.targetCoinCount) - cpCur),
    isRealCheckPoint: true,
    achieved: cpCur >= Math.max(1, cpStage.targetCoinCount),
  });

  if (lastCheckpointTier > currentStageTier && lastCheckpointTier > 1) {
    const subTiers: number[] = [lastCheckpointTier - 1];
    if (currentStageTier >= 1 && lastCheckpointTier - 1 > currentStageTier) {
      subTiers.push(currentStageTier);
    }
    for (const st of subTiers) {
      const achieved = isHigherTierPresent(st);
      const cur = countDefaultCoinsOfTier(slots, st);
      goals.push({
        coinTier: st,
        targetCount: COINS_PER_SLOT_CAPACITY,
        currentCount: cur,
        remaining: achieved ? 0 : Math.max(0, COINS_PER_SLOT_CAPACITY - cur),
        isRealCheckPoint: false,
        achieved,
      });
    }
  }
  return goals;
}

/** Exact `WinStreakLogic` reward lookup & progression */
export interface WinStreakRewardDef {
  merges: number;
  type: WinStreakRewardType;
  amount: number;
}

export function createInitialWinStreak(): WinStreakState {
  return {
    level: 1,
    presetIndex: 0,
    rewardIndex: 0,
    mergesCount: 0,
    firstRewardTaken: false,
    vaultGold: 0,
  };
}

export function getCurrentWinStreakReward(ws: WinStreakState): WinStreakRewardDef {
  if (!ws.firstRewardTaken) {
    const fr = GAME_CONFIG.winStreak.firstReward;
    return { merges: fr.merges, type: fr.type as WinStreakRewardType, amount: fr.amount };
  }
  const pools = GAME_CONFIG.winStreak.pools;
  const lvlIdx = Math.max(0, Math.min(pools.length - 1, Math.max(1, ws.level) - 1));
  const presets = pools[lvlIdx];
  const preset = presets[Math.max(0, ws.presetIndex) % presets.length];
  const r = preset[Math.max(0, ws.rewardIndex) % preset.length];
  return { merges: r.merges, type: r.type as WinStreakRewardType, amount: r.amount };
}

export function advanceWinStreakRewardIndex(ws: WinStreakState): void {
  ws.mergesCount = 0;
  if (!ws.firstRewardTaken) {
    // The tutorial rainbow isn't part of the regular reward rotation.
    ws.firstRewardTaken = true;
    ws.rewardIndex = 0;
    return;
  }
  const pools = GAME_CONFIG.winStreak.pools;
  const lvlIdx = Math.max(0, Math.min(pools.length - 1, Math.max(1, ws.level) - 1));
  const presets = pools[lvlIdx];
  const preset = presets[Math.max(0, ws.presetIndex) % presets.length];
  ws.rewardIndex = (ws.rewardIndex + 1) % preset.length;
}

export function escalateWinStreakOnLevelUp(ws: WinStreakState): void {
  const pools = GAME_CONFIG.winStreak.pools;
  if (ws.level <= 2) {
    ws.level = Math.min(3, ws.level + 1);
    ws.presetIndex = 0;
  } else {
    const presets = pools[pools.length - 1];
    ws.presetIndex = (ws.presetIndex + 1) % presets.length;
  }
  ws.rewardIndex = 0;
  // A level transition is still the same deal. Keep progress towards the
  // next reward, allowing for a shorter threshold in the new pool.
  ws.mergesCount = Math.min(ws.mergesCount, getCurrentWinStreakReward(ws).merges - 1);
}

export function resetWinStreak(ws: WinStreakState): void {
  ws.level = 0;
  ws.presetIndex = 0;
  ws.rewardIndex = 0;
  ws.mergesCount = 0;
  ws.vaultGold = 0;
}

/** Exact `BoardData.GetInitialSlotsSnapshot` + `GetInitialCoinsPack` for board transitions (board 0, 1, 2...). */
export function buildInitialBoardSlots(
  boardIndex: number,
  playerLevel: number,
  nextUid: () => number,
): { slots: SlotModel[]; openedCount: number } {
  const ib = GAME_CONFIG.initialBoards;
  const rawSlotStates =
    boardIndex < ib.slotsSnapshots.length
      ? ib.slotsSnapshots[boardIndex].map(([st, p, lvl]) => [st, p, lvl] as [number, number, number])
      : ib.loopSlotsSnapshot.map(
          ([st, p, lvl]) => [st, p, lvl > 0 ? lvl + playerLevel : 0] as [number, number, number],
        );

  const slots: SlotModel[] = [];
  let openedCount = 0;
  let seenNotOpened = false;
  for (let i = 0; i < BOARD_SLOTS_COUNT; i++) {
    const [st, price, openAt] = rawSlotStates[i] ?? [SlotState.Locked, 0, -1];
    let effState = st as SlotState;
    if (effState === SlotState.Opened && !seenNotOpened) {
      openedCount++;
    } else if (!seenNotOpened) {
      seenNotOpened = true;
    } else {
      effState = SlotState.Locked;
    }
    slots.push({
      index: i,
      state: effState,
      price,
      openAtPlayerLevel: openAt,
      coins: [],
      covers: [],
      slotTag: null,
      rentTimeLeft: 0,
    });
  }

  // Populate initial coins snapshot
  const snaps = ib.coinsSnapshots;
  const loopStart = ib.coinPacksRepeatOnIndex;
  let snapIdx = boardIndex;
  if (boardIndex >= snaps.length) {
    const k = Math.floor((boardIndex - snaps.length) / Math.max(1, snaps.length - loopStart)) + 1;
    snapIdx = (boardIndex + k * loopStart) % snaps.length;
  }
  const snap = snaps[snapIdx];
  const tierOffset = boardIndex === 0 ? 0 : boardIndex * LOOP_CYCLE_TIER_STEP + 7; // nextWindow.lastOpenedTier + 1: b=1 -> 16, b=2 -> 25

  for (let sIdx = 0; sIdx < Math.min(slots.length, snap.slots.length); sIdx++) {
    const packs = snap.slots[sIdx];
    for (const [cType, cTier, groupId, count] of packs) {
      const resolvedTier = Math.max(1, cTier < 0 ? cTier + tierOffset : cTier);
      for (let k = 0; k < count; k++) {
        const coin: CoinEntity = {
          uid: nextUid(),
          type: cType as CoinType,
          tier: resolvedTier,
          groupId,
          stage: 0,
          maxStage: 0,
        };
        slots[sIdx].coins.push(coin);
      }
    }
  }

  return { slots, openedCount };
}
