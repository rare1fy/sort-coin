// 《码了个币》 TypeScript game engine.
// - Main Campaign (6 official progression tables + infinite loop + multi-board TierWindow + WinStreak + Goals)
// - Calendar Single-Level Mode (all 38 official Calendar levels + Slot Completion + Time/Moves fail + Revive)
// - Full Deal Pipeline + Dynamic Difficulty (5 modifiers) + HardDealMark + CheckpointSimplifier
// - All 10 Special Mechanics (Rainbow, Hidden, Tied, Frozen, Boxed, Curtain, Cage+Key, Puzzle, Trunk, SlotTag)
// - All 6 Boosters (Shuffle, Hammer, FreeMove, Reverse, Undo, RentSlot) + MoveHint + NoMoreMoves!

import { CALENDAR_LEVELS, type RawCalendarLevel } from './data/calendarLevels';
import { GAME_CONFIG } from './data/configData';
import { CALENDAR_GOLD } from './journal';
import {
  boosterBlock,
  boosterPackSize,
  boosterPrice,
  contiguousBlock,
  freeMoveRange,
  moveSpaceIssue,
  movesAsGroup,
  rentTarget,
  reverseStart,
  validBoosterTarget,
  validMoveSpace,
} from './boosters';
import {
  cloneSlots,
  createCheckpointSimplifierState,
  removeSlotCoins,
  trySimplifyCheckpointBoard,
  type CheckpointSimplifierState,
} from './checkpointSimplifier';
import {
  createHardDealState,
  DealDifficultyMode,
  getCleanWinsInRowAfterLevelUp,
  nextDealDifficulty,
  recordLandedDealForHardMark,
  rollNextHardDealMark,
  type HardDealState,
} from './dealDifficulty';
import { executePocketSortDeal } from './dealPipeline';
import {
  findBestMoveHint,
  getBoardFullness,
} from './hintAndStuck';
import { isCoinAllowedInSlot, isCoinCovered, isSlotActive, isTargetSlotSuitable } from './slotRules';
import {
  advanceWinStreakRewardIndex,
  boardSlotLayout,
  buildInitialBoardSlots,
  computeCurrentGoals,
  createInitialWinStreak,
  escalateWinStreakOnLevelUp,
  getCurrentWinStreakReward,
  isNextStageTargetReached,
  resetWinStreak,
  resolveStageData,
  type ResolvedStageData,
} from './progress';
import { fisherYatesShuffle, LiveDealRandom, type IDealRandom } from './rng';
import {
  integer, knownCampaign, packDay, readBoard, unpackDay, validHardDeal,
  validSimplifier, validStreak, validWindow, type CalendarRun,
} from './save';
import {
  getBoardLastTier,
  getBoardStartTier,
  getNextBoardWindow,
  getWindowAfterTierOpens,
} from './tierWindow';
import {
  BOARD_SLOTS_COUNT,
  BoosterType,
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  CoverType,
  GameMode,
  SingleLevelFailType,
  SlotState,
  WinStreakRewardType,
  type CoinEntity,
  type CoinRange,
  type CoverData,
  type EngineSnapshot,
  type GameEvent,
  type MoveHintResult,
  type SlotModel,
  type WinStreakState,
} from './types';

const NON_SELECTABLE_EDGE_TYPES = new Set<CoinType>([
  CoinType.Frozen,
  CoinType.CageKey,
  CoinType.TrunkPart,
]);

const NON_MERGEABLE_TYPES = new Set<CoinType>([
  CoinType.Rainbow,
  CoinType.Hidden,
  CoinType.Frozen,
  CoinType.Boxed,
  CoinType.CageKey,
  CoinType.Puzzle,
  CoinType.TrunkPart,
]);

const RAINBOW_BLOCKING_TYPES = new Set<CoinType>([
  CoinType.Hidden,
  CoinType.Frozen,
  CoinType.Boxed,
  CoinType.CageKey,
  CoinType.Puzzle,
  CoinType.TrunkPart,
]);

// A move and all its automatic reveals/completions are a single undo step.
type UndoEntry = { slots: SlotModel[]; movesLeft: number; mergesTotal: number };

// Merge and streak earnings share a budget across all attempts at this checkpoint.
const PLAY_GOLD_PER_LEVEL = 30;
type CheckpointProgress = { stageIndex: number; firstOpenedTier: number; lastOpenedTier: number };

export interface SerializedProgress {
  version: 2;
  slots: SlotModel[];
  checkpointSlots: SlotModel[];
  checkpoint?: CheckpointProgress;
  hardDeal: HardDealState;
  simplifier: CheckpointSimplifierState;
  lastDealDifficulty: string;
  campaignId: string;
  stageIndex: number;
  playerLevel: number;
  boardIndex: number;
  firstOpenedTier: number;
  lastOpenedTier: number;
  openedSlotsCount: number;
  gold: number;
  playGold?: number;
  rescued?: boolean;
  refilled?: boolean;
  boosterCounts: Record<BoosterType, number>;
  lossCount: number;
  cleanWinsInRow: number;
  dealCountOnLevel: number;
  mergesTotal: number;
  winStreak: WinStreakState;
  completedCalendars: number[];
  calendarRuns?: CalendarRun[];
}

export class PocketSortEngine {
  // Calendar uses a separate board, but shares currency, tools and achievements.
  private suspendedSlots: SlotModel[] | null = null;
  private uidCounter = 1;
  private groupCounter = 1;
  private coverCounter = 1;
  readonly random: IDealRandom;

  mode: GameMode = GameMode.MainCampaign;
  campaignId = 'full'; // Default to full-featured BoxCoins&Curtain&Cage campaign (all campaigns switchable!)
  stageIndex = 0;
  playerLevel = 1;
  boardIndex = 0;
  firstOpenedTier = 1;
  lastOpenedTier = 2;
  openedSlotsCount = 5;
  gold = 120;
  private playGold = 0;
  private rescued = false;
  private refilled = false;

  slots: SlotModel[] = [];
  checkpointSlots: SlotModel[] = [];
  private checkpoint!: CheckpointProgress;
  selectedSlot: number | null = null;
  selectedRange: CoinRange | null = null;
  activeBooster: BoosterType = BoosterType.None;
  boosterCounts: Record<BoosterType, number> = {
    [BoosterType.None]: 0,
    [BoosterType.Shuffle]: 1,
    [BoosterType.Hammer]: 1,
    [BoosterType.Undo]: 2,
    [BoosterType.FreeMove]: 1,
    [BoosterType.Reverse]: 1,
    [BoosterType.RentSlot]: 1,
  };

  winStreak: WinStreakState = createInitialWinStreak();
  hardDeal: HardDealState = createHardDealState();
  simplifier: CheckpointSimplifierState = createCheckpointSimplifierState();

  dealCountOnLevel = 0;
  lossCount = 0;
  cleanWinsInRow = 0;
  mergesTotal = 0;
  lastDealDifficulty = '标准';
  isNoMoreMoves = false;

  // Calendar Single-Level fields
  calendarIndex = 1;
  calendarFailType: SingleLevelFailType = SingleLevelFailType.None;
  movesLeft = 0;
  timeLeft = 0;
  calendarTimerStarted = false;
  calendarRevived = false;
  calendarStatus: 'playing' | 'won' | 'lost_time' | 'lost_moves' = 'playing';
  completedCalendars = new Set<number>();
  private readonly days = new Map<number, CalendarRun>();
  private dayStarted = false;
  get pausedDays(): ReadonlyMap<number, CalendarRun> { return this.days; }

  private storeDay(): void {
    if (this.mode !== GameMode.CalendarSingle) return;
    this.days.delete(this.calendarIndex);
    if (this.calendarStatus === 'playing' && (this.dayStarted || this.calendarTimerStarted)) {
      const day = packDay(this.calendarIndex, this.movesLeft, this.timeLeft, this.slots, this.calendarRevived);
      this.days.set(day.day, day);
    }
  }

  private undoStack: UndoEntry[] = [];
  private eventsQueue: GameEvent[] = [];

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  constructor(random: IDealRandom = new LiveDealRandom()) {
    this.random = random;
    this.startMainCampaign('full', 0);
  }

  private nextUid = (): number => this.uidCounter++;
  private nextGroupId = (): number => this.groupCounter++;
  private nextCoverId = (): number => this.coverCounter++;

  private emit(ev: GameEvent): void {
    this.eventsQueue.push(ev);
  }

  drainEvents(): GameEvent[] {
    if (this.eventsQueue.length === 0) return [];
    const out = this.eventsQueue;
    this.eventsQueue = [];
    return out;
  }

  getCurrentStage(): ResolvedStageData {
    return resolveStageData(this.campaignId, this.stageIndex);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODE INITIALIZATION: MAIN CAMPAIGN & CALENDAR SINGLE-LEVEL
  // ═══════════════════════════════════════════════════════════════════════════

  startMainCampaign(campaignId = this.campaignId, startStageIndex = 0): void {
    this.suspendedSlots = null;
    this.mode = GameMode.MainCampaign;
    this.campaignId = knownCampaign(campaignId) ? campaignId : 'full';
    this.stageIndex = integer(startStageIndex, 0, 1_000_000) ? startStageIndex : 0;
    this.eventsQueue = [];
    this.winStreak = createInitialWinStreak();
    this.cleanWinsInRow = 0;
    this.calendarTimerStarted = this.calendarRevived = false;
    this.calendarStatus = 'playing';
    this.calendarFailType = SingleLevelFailType.None;
    this.movesLeft = this.timeLeft = 0;
    const stage = this.getCurrentStage();
    this.playerLevel = stage.playerLevel;
    this.undoStack = [];
    this.selectedSlot = null;
    this.selectedRange = null;
    this.activeBooster = BoosterType.None;
    this.isNoMoreMoves = false;
    this.dealCountOnLevel = 0;
    this.lastDealDifficulty = '标准';
    this.lossCount = 0;
    this.playGold = 0;
    this.rescued = false;
    this.refilled = false;
    this.hardDeal = createHardDealState();
    this.simplifier = createCheckpointSimplifierState();

    // Determine initial boardIndex & TierWindow from stage target tier
    const targetTier = Math.max(2, stage.targetCoinTier || 2);
    const p = GAME_CONFIG.deal.tierWindow.tiersPerBoard;
    const s = GAME_CONFIG.deal.tierWindow.boardStartTierShift;
    this.boardIndex = targetTier <= p ? 0 : Math.ceil((targetTier - p) / s);
    this.firstOpenedTier = getBoardStartTier(this.boardIndex);

    if (this.stageIndex === 0) {
      // Exact Board 0 start from NewInitialBoardSnapshots!
      const built = buildInitialBoardSlots(0, this.playerLevel, this.nextUid);
      this.slots = built.slots;
      this.openedSlotsCount = built.openedCount;
      this.lastOpenedTier = 2;
    } else {
      // Jumping directly to a later stage: build matching board & populate playable coins for that stage
      const built = buildInitialBoardSlots(this.boardIndex, this.playerLevel, this.nextUid);
      this.slots = built.slots;
      this.openedSlotsCount = built.openedCount;
      this.lastOpenedTier = Math.max(this.firstOpenedTier + 2, targetTier - 1);
      // Adjust slot opened count to match stage layout
      const stageOpened = stage.slotsLayout.filter((sl) => sl.state === SlotState.Opened).length;
      this.openedSlotsCount = Math.max(this.openedSlotsCount, stageOpened, 6);
      this.syncSlotStatesWithStage(stage);
      // Clear & seed initial deals cleanly so player immediately has coins in the stage's tier window
      for (const sl of this.slots) {
        sl.coins = [];
        sl.covers = [];
        sl.slotTag = null;
      }
      this.dealInternal(true);
    }

    this.syncSlotStatesWithStage(stage);
    this.saveCheckpoint();
    rollNextHardDealMark(this.hardDeal, this.dealCountOnLevel, stage.hardDeal, this.random);
    this.refreshStuckState();
  }

  /** Restore the exact board without replaying merges or paying rewards again. */
  resumeMainCampaign(): void {
    this.storeDay();
    if (this.suspendedSlots) this.slots = this.suspendedSlots;
    this.suspendedSlots = null;
    if (this.mode !== GameMode.MainCampaign) this.undoStack = [];
    this.mode = GameMode.MainCampaign;
    this.calendarFailType = SingleLevelFailType.None;
    this.calendarStatus = 'playing';
    this.calendarTimerStarted = false;
    this.calendarRevived = false;
    this.movesLeft = this.timeLeft = 0;
    this.selectedSlot = this.selectedRange = null;
    this.activeBooster = BoosterType.None;
    this.eventsQueue = [];
    this.cleanupExpiredEmptyRentSlots();
    this.refreshStuckState();
  }

  leaveCalendar() {
    if (this.mode !== GameMode.CalendarSingle) return;
    const day = this.calendarIndex;
    this.resumeMainCampaign();
    this.days.delete(day);
  }

  /** Starts one of the 38 official Calendar Single-Level puzzles (`index = 1..38`). */
  startCalendarLevel(calendarIndex: number, resume = false): RawCalendarLevel {
    this.storeDay();
    const lv =
      CALENDAR_LEVELS.find((c) => c.index === calendarIndex) ??
      CALENDAR_LEVELS[Math.max(0, Math.min(CALENDAR_LEVELS.length - 1, calendarIndex - 1))];

    if (this.mode === GameMode.MainCampaign) this.suspendedSlots = this.slots;
    this.mode = GameMode.CalendarSingle;
    this.calendarIndex = lv.index;
    const saved = resume && this.days.get(lv.index);
    this.days.delete(lv.index);
    this.dayStarted = false;
    this.calendarFailType = lv.failType as SingleLevelFailType;
    this.movesLeft = lv.movesLeft;
    this.timeLeft = lv.timeLeft;
    this.calendarTimerStarted = false;
    this.calendarRevived = false;
    this.calendarStatus = 'playing';
    this.selectedSlot = null;
    this.selectedRange = null;
    this.activeBooster = BoosterType.None;
    this.undoStack = [];
    this.isNoMoreMoves = false;

    // A previously played day is already stable. Don't replay any reveals,
    // charges, rewards, or interactions on switching back to it.
    this.eventsQueue = [];
    const recovered = saved && unpackDay(saved);
    if (saved && recovered) {
      this.slots = recovered;
      this.movesLeft = saved.moves;
      this.timeLeft = saved.seconds;
      this.calendarRevived = saved.revived === true;
      this.dayStarted = true;
      this.calendarTimerStarted = this.calendarFailType === SingleLevelFailType.Time;
      return lv;
    }

    const slots: SlotModel[] = [];
    for (let i = 0; i < BOARD_SLOTS_COUNT; i++) {
      const [st, price, openAt] = lv.slots[i] ?? [SlotState.Locked, 0, 0];
      const coins: CoinEntity[] = [];
      const rawPacks = lv.board.slots[i] ?? [];
      for (const [cType, cTier, gid, count] of rawPacks) {
        const effGid = cType === CoinType.Hidden ? this.nextGroupId() : gid;
        for (let k = 0; k < count; k++) {
          coins.push({
            uid: this.nextUid(),
            type: cType as CoinType,
            tier: cTier,
            groupId: effGid,
            stage: 0,
            maxStage: 0,
          });
        }
      }
      slots.push({
        index: i,
        state: st as SlotState,
        price,
        openAtPlayerLevel: openAt,
        coins,
        covers: [],
        slotTag: null,
        rentTimeLeft: 0,
      });
    }
    this.slots = slots;
    // Resolve any accidentally exposed top hidden coins at start
    for (let i = 0; i < this.slots.length; i++) {
      this.resolveHiddenCoinsInSlot(i);
    }
    return lv;
  }

  /** Synchronizes sequential slot frontier (`0..openedSlotsCount-1` Opened, `openedSlotsCount` Free/Purchaseable, rest Locked). */
  private syncSlotStatesWithStage(stage: ResolvedStageData): void {
    const layout = boardSlotLayout(this.campaignId, stage, this.boardIndex);
    // First auto-open any Free slots or OpenAtPlayerLevel <= playerLevel at frontier when playerLevel >= 2
    while (this.openedSlotsCount < BOARD_SLOTS_COUNT) {
      const def = layout[this.openedSlotsCount];
      if (!def) break;
      const shouldAutoFree =
        def.state === SlotState.Opened ||
        (this.playerLevel >= 2 &&
          (def.state === SlotState.Free ||
            (def.openAtPlayerLevel > 0 && def.openAtPlayerLevel <= this.playerLevel)));
      if (shouldAutoFree) {
        this.openedSlotsCount++;
      } else {
        break;
      }
    }

    for (let i = 0; i < BOARD_SLOTS_COUNT; i++) {
      const sl = this.slots[i];
      if (sl.state === SlotState.RentOpened) {
        if (i >= this.openedSlotsCount) continue;
        // Progression permanently unlocked this slot during the lease.
        sl.rentTimeLeft = 0;
      }
      const def = layout[i] ?? { state: SlotState.Locked, price: 600, openAtPlayerLevel: -1 };
      if (i < this.openedSlotsCount) {
        sl.state = SlotState.Opened;
        sl.price = 0;
        sl.openAtPlayerLevel = -1;
      } else if (i === this.openedSlotsCount) {
        if (def.state === SlotState.Free) {
          sl.state = SlotState.Free;
          sl.price = 0;
          sl.openAtPlayerLevel = -1;
        } else {
          sl.state = SlotState.Purchaseable;
          sl.price = def.openAtPlayerLevel > 0 ? 600 : 2000;
          sl.openAtPlayerLevel = def.openAtPlayerLevel;
        }
      } else {
        sl.state = SlotState.Locked;
        sl.price = def.price;
        sl.openAtPlayerLevel = def.openAtPlayerLevel;
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SELECTION & MOVEMENT (`CoinsLogic` VERIFIED VERBATIM)
  // ═══════════════════════════════════════════════════════════════════════════

  private isEdgeCoinCovered(slot: SlotModel): boolean {
    if (slot.coins.length === 0) return false;
    return isCoinCovered(slot, slot.coins.length - 1);
  }

  isTargetSlotSuitable(dstSlot: SlotModel, src: CoinEntity): boolean {
    return isTargetSlotSuitable(dstSlot, src);
  }

  /** Unified slot tap handler (routes to active phased booster, unlock, select, or move!). */
  tapSlot(slotIndex: number, specificCoinIdx?: number): boolean {
    if (slotIndex < 0 || slotIndex >= this.slots.length) return false;
    if (this.mode === GameMode.CalendarSingle ? this.calendarStatus !== 'playing' : this.isNoMoreMoves) return false;

    const slot = this.slots[slotIndex];

    // 1. Phased boosters intercept taps!
    if (this.activeBooster === BoosterType.Hammer) {
      return this.applyHammerToSlot(slotIndex);
    }
    if (this.activeBooster === BoosterType.Reverse) {
      return this.applyReverseToSlot(slotIndex);
    }
    if (this.activeBooster === BoosterType.FreeMove) {
      return this.handleFreeMoveTap(slotIndex, specificCoinIdx);
    }

    // 2. Non-active slots: Free or Purchaseable slot unlock in Main mode!
    if (slot.state === SlotState.Free) {
      return this.openFreeSlot(slotIndex);
    }
    if (slot.state === SlotState.Purchaseable) {
      return this.buyPurchaseableSlot(slotIndex);
    }
    if (!isSlotActive(slot)) {
      this.emit({ type: 'mistake', slotIndex, reason: 'locked' });
      return false;
    }

    // 3. Start Calendar timer on first interaction
    if (this.mode === GameMode.CalendarSingle && this.calendarFailType === SingleLevelFailType.Time) {
      this.calendarTimerStarted = true;
    }

    // 4. If nothing selected -> select source slot
    if (this.selectedSlot === null) {
      return this.trySelectSourceSlot(slotIndex);
    }

    // 5. Tapping same slot -> deselect
    if (this.selectedSlot === slotIndex) {
      const prev = this.selectedSlot;
      this.selectedSlot = null;
      this.selectedRange = null;
      this.emit({ type: 'deselect', slotIndex: prev });
      return true;
    }

    // 6. Move selected block to destination slot
    const srcIdx = this.selectedSlot;
    const range = this.selectedRange!;
    return this.tryMoveBlock(srcIdx, range, slotIndex, true);
  }

  private canLift(slot: SlotModel): boolean {
    const edge = slot.coins[slot.coins.length - 1];
    return isSlotActive(slot) && !!edge && !this.isSlotMergeReady(slot) &&
      !NON_SELECTABLE_EDGE_TYPES.has(edge.type) && !this.isEdgeCoinCovered(slot);
  }

  trySelectSourceSlot(slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!this.canLift(slot)) {
      const blocked = isSlotActive(slot) && slot.coins.length && !this.isSlotMergeReady(slot);
      this.emit({ type: 'mistake', slotIndex, reason: blocked ? 'blocked_edge' : 'empty_or_busy' });
      return false;
    }

    const range = contiguousBlock(slot, slot.coins.length - 1);
    this.selectedSlot = slotIndex;
    this.selectedRange = range;
    this.emit({ type: 'select', slotIndex, range });
    return true;
  }

  private tryMoveBlock(
    srcIdx: number,
    range: CoinRange,
    dstIdx: number,
    isSuitableCheck: boolean,
  ): boolean {
    const srcSlot = this.slots[srcIdx];
    const dstSlot = this.slots[dstIdx];
    if (!isSlotActive(srcSlot) || !isSlotActive(dstSlot) || srcIdx === dstIdx) {
      this.clearSelection();
      return false;
    }
    if (range.start < 0 || range.end >= srcSlot.coins.length || range.start > range.end) {
      this.clearSelection();
      return false;
    }

    const srcCoin = srcSlot.coins[range.end];
    if (isSuitableCheck) {
      if (!isCoinAllowedInSlot(dstSlot, srcCoin.type, srcCoin.tier)) {
        this.clearSelection();
        this.emit({ type: 'mistake', slotIndex: dstIdx, reason: 'slot_tag_mismatch' });
        return false;
      }
      if (!this.isTargetSlotSuitable(dstSlot, srcCoin)) {
        this.clearSelection();
        this.emit({ type: 'mistake', slotIndex: dstIdx, reason: 'unsuitable' });
        return false;
      }
    }

    const issue = moveSpaceIssue(srcSlot, range, dstSlot, !isSuitableCheck);
    if (issue) {
      this.clearSelection();
      this.emit({ type: 'mistake', slotIndex: dstIdx, reason: issue });
      return false;
    }

    const freeSpace = COINS_PER_SLOT_CAPACITY - dstSlot.coins.length;
    const blockLen = range.end - range.start + 1;
    const isGroup = movesAsGroup(srcSlot, range);

    this.rememberTurn();

    const moveCount = Math.min(blockLen, freeSpace);
    const startIdx = range.end - moveCount + 1;
    const prevDstCount = dstSlot.coins.length;

    // Transfer any Covers strictly within [startIdx .. range.end] (FreeMove moving a CoveredGroup!)
    const movedCovers: CoverData[] = [];
    for (let ci = srcSlot.covers.length - 1; ci >= 0; ci--) {
      const cv = srcSlot.covers[ci];
      if (cv.startIndex >= startIdx && cv.startIndex + cv.coinsCount - 1 <= range.end) {
        srcSlot.covers.splice(ci, 1);
        cv.slotIndex = dstIdx;
        cv.startIndex = prevDstCount + (cv.startIndex - startIdx);
        movedCovers.push(cv);
      } else if (cv.startIndex > range.end) {
        cv.startIndex -= moveCount;
      }
    }

    const moved = srcSlot.coins.splice(startIdx, moveCount);
    dstSlot.coins.push(...moved);
    for (const cv of movedCovers) dstSlot.covers.push(cv);

    // Sync any CageKey position records if a CageKey was FreeMoved
    this.resyncCageKeyPositions();

    this.selectedSlot = null;
    this.selectedRange = null;

    this.emit({
      type: 'move',
      srcSlot: srcIdx,
      dstSlot: dstIdx,
      movedUids: moved.map((c) => c.uid),
      isGroup,
      srcStartIdx: startIdx,
      dstStartIdx: prevDstCount,
    });

    // Post-move hooks (exact order verified from `CoinsLogic`):
    // 1. Reveal Hidden coins newly exposed on source slot
    this.resolveHiddenCoinsInSlot(srcIdx);
    // 2. Resolve Rainbow coins bi-directionally on target slot
    this.resolveRainbowCoinsInSlot(dstIdx);
    // 3. Calendar Moves decrement (1 move per move event)
    if (this.mode === GameMode.CalendarSingle && this.calendarFailType === SingleLevelFailType.Moves) {
      this.movesLeft = Math.max(0, this.movesLeft - 1);
    }
    // 4. Process CageKeys, Puzzles, Merges / Slot Completions, Stage Progress, Board Change, Win/Lose!
    this.processBoardReactions();
    return true;
  }

  private clearSelection(): void {
    if (this.selectedSlot !== null) {
      const prev = this.selectedSlot;
      this.selectedSlot = null;
      this.selectedRange = null;
      this.emit({ type: 'deselect', slotIndex: prev });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SPECIAL MECHANIC RUNTIME HOOKS (ALL 10 VERIFIED)
  // ═══════════════════════════════════════════════════════════════════════════

  /** Exact `HiddenCoinsLogic.ResolveHiddenCoins(slot)` */
  private resolveHiddenCoinsInSlot(slotIdx: number): void {
    const slot = this.slots[slotIdx];
    if (slot.coins.length === 0 || this.isEdgeCoinCovered(slot)) return;
    const top = slot.coins[slot.coins.length - 1];
    if (top.type !== CoinType.Hidden) return;

    const revealTier = top.tier;
    const revealedUids: number[] = [];
    for (let i = slot.coins.length - 1; i >= 0; i--) {
      if (isCoinCovered(slot, i)) break;
      const c = slot.coins[i];
      if (c.type === CoinType.Hidden && c.tier === revealTier) {
        c.type = CoinType.Default;
        c.groupId = 0;
        revealedUids.push(c.uid);
      } else {
        break;
      }
    }
    if (revealedUids.length > 0) {
      this.emit({ type: 'reveal_hidden', slotIndex: slotIdx, uids: revealedUids });
    }
  }

  /** Exact bi-directional `RainbowCoinsLogic.ResolveRainbowCoinsAfterMove(dstSlot)` */
  private resolveRainbowCoinsInSlot(slotIdx: number): void {
    const slot = this.slots[slotIdx];
    if (slot.coins.length === 0) return;

    // 1. FindRainbowTargetCoinInfo: top-down skip Rainbow, stop at Cover or first non-Rainbow
    let targetType = CoinType.None;
    let targetTier = 0;
    for (let i = slot.coins.length - 1; i >= 0; i--) {
      if (isCoinCovered(slot, i)) return;
      const c = slot.coins[i];
      if (c.type === CoinType.Rainbow) continue;
      if (RAINBOW_BLOCKING_TYPES.has(c.type)) return;
      targetType = c.type; // Default(1) or Tied(4)
      targetTier = c.tier;
      break;
    }
    if (targetType === CoinType.None) return;

    // 2. Top-down transform contiguous Rainbow coins matching targetInfo
    const resolvedUids: number[] = [];
    for (let i = slot.coins.length - 1; i >= 0; i--) {
      if (isCoinCovered(slot, i)) break;
      const c = slot.coins[i];
      if (c.type === CoinType.Rainbow) {
        c.type = CoinType.Default;
        c.tier = targetTier;
        c.groupId = 0;
        resolvedUids.push(c.uid);
      } else if (c.type !== targetType || c.tier !== targetTier) {
        break;
      }
    }
    if (resolvedUids.length > 0) {
      this.emit({ type: 'rainbow_resolve', slotIndex: slotIdx, uids: resolvedUids, resolvedTier: targetTier });
    }
  }

  /** Exact `CageLogic.ProcessCageAndKeys` (orphan cleanup + auto-release exposed edge CageKeys). */
  private processCagesAndKeys(): boolean {
    let changed = false;

    // Orphan cleanup
    const allCageIds = new Set<number>();
    const allKeyIds = new Set<number>();
    for (const s of this.slots) {
      for (const cv of s.covers) if (cv.type === CoverType.Cage) allCageIds.add(cv.id);
      for (const c of s.coins) if (c.type === CoinType.CageKey) allKeyIds.add(c.groupId);
    }
    for (const s of this.slots) {
      const beforeCov = s.covers.length;
      s.covers = s.covers.filter((cv) => cv.type !== CoverType.Cage || allKeyIds.has(cv.id));
      if (s.covers.length !== beforeCov) {
        this.emit({ type: 'mechanic_hit', kind: 'cage', slotIndex: s.index, broken: true });
        changed = true;
      }
      if (allKeyIds.size && removeSlotCoins(s, c => c.type === CoinType.CageKey && !allCageIds.has(c.groupId))) {
        changed = true;
      }
      if (changed) this.resolveHiddenCoinsInSlot(s.index);
    }

    // Release any uncovered edge CageKey
    for (const s of this.slots) {
      if (!isSlotActive(s) || s.coins.length === 0 || this.isEdgeCoinCovered(s)) continue;
      const top = s.coins[s.coins.length - 1];
      if (top.type === CoinType.CageKey) {
        const cageId = top.groupId;
        s.coins.pop();
        this.releaseCageById(cageId);
        this.resolveHiddenCoinsInSlot(s.index);
        changed = true;
      }
    }

    if (changed) this.resyncCageKeyPositions();
    return changed;
  }

  private releaseCageById(cageId: number): void {
    for (const s of this.slots) {
      const idx = s.covers.findIndex((cv) => cv.type === CoverType.Cage && cv.id === cageId);
      if (idx >= 0) {
        s.covers.splice(idx, 1);
        this.emit({ type: 'mechanic_hit', kind: 'cage', slotIndex: s.index, broken: true });
        this.resolveHiddenCoinsInSlot(s.index);
      }
    }
  }

  private resyncCageKeyPositions(): void {
    for (const s of this.slots) {
      for (const cv of s.covers) {
        if (cv.type !== CoverType.Cage) continue;
        for (const other of this.slots) {
          const kIdx = other.coins.findIndex((c) => c.type === CoinType.CageKey && c.groupId === cv.id);
          if (kIdx >= 0) {
            cv.keySlotIndex = other.index;
            cv.keyCoinIndex = kIdx;
            break;
          }
        }
      }
    }
  }

  /** Exact `PuzzleSystem`: assembles & clears a PuzzleGroup once all pieces are contiguous & uncovered in one slot! */
  private processCompletedPuzzles(): boolean {
    const countsByGroup = new Map<number, number>();
    for (const s of this.slots) {
      for (const c of s.coins) {
        if (c.type === CoinType.Puzzle) {
          countsByGroup.set(c.groupId, (countsByGroup.get(c.groupId) ?? 0) + 1);
        }
      }
    }
    let cleared = false;
    for (const [gid, totalPieces] of countsByGroup.entries()) {
      for (const s of this.slots) {
        const firstIdx = s.coins.findIndex((c) => c.type === CoinType.Puzzle && c.groupId === gid);
        if (firstIdx < 0 || isCoinCovered(s, firstIdx)) continue;
        const block = contiguousBlock(s, firstIdx);
        if (block.end - block.start + 1 === totalPieces) {
          s.coins.splice(block.start, totalPieces);
          // Shift any covers above removed puzzle block
          for (const cv of s.covers) {
            if (cv.startIndex > block.end) cv.startIndex -= totalPieces;
          }
          this.emit({ type: 'mechanic_hit', kind: 'puzzle', slotIndex: s.index, broken: true });
          this.resolveHiddenCoinsInSlot(s.index);
          cleared = true;
          break;
        }
      }
    }
    return cleared;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MERGE / SINGLE-LEVEL COMPLETION / BOARD REACTIONS
  // ═══════════════════════════════════════════════════════════════════════════

  /** Exact `CoinsLogic.IsSlotFullAndContentMergeable(..., CoveredNotAllowed)` */
  isSlotMergeReady(slot: SlotModel): boolean {
    if (!isSlotActive(slot)) return false;
    if (slot.covers.length > 0) return false;
    if (slot.coins.length !== COINS_PER_SLOT_CAPACITY) return false;
    const edge = slot.coins[slot.coins.length - 1];
    if (NON_MERGEABLE_TYPES.has(edge.type)) return false;
    for (let i = 0; i < slot.coins.length; i++) {
      const c = slot.coins[i];
      if (NON_MERGEABLE_TYPES.has(c.type)) return false;
      if (c.tier !== edge.tier) return false;
    }
    return true;
  }

  private processBoardReactions(): void {
    // Repeat until stable (e.g., Cage unlock or Frozen melt could expose a ready slot!)
    let safety = 0;
    while (safety++ < 12) {
      let progress = false;
      if (this.processCagesAndKeys()) progress = true;
      if (this.processCompletedPuzzles()) progress = true;

      if (this.mode === GameMode.CalendarSingle) {
        if (this.completeCalendarReadySlots()) {
          progress = true;
        }
      } else {
        if (this.tryMergeAllReadySlotsMain()) {
          progress = true;
        }
      }

      if (!progress) break;
    }

    if (this.mode === GameMode.CalendarSingle) {
      // A last-move clear wins before the move/time limit is checked.
      if (this.slots.every(s => !s.coins.length)) {
        const firstClear = !this.completedCalendars.has(this.calendarIndex);
        const rewardGold = firstClear ? CALENDAR_GOLD : 0;
        this.calendarStatus = 'won';
        this.gold += rewardGold;
        this.completedCalendars.add(this.calendarIndex);
        this.emit({ type: 'calendar_win', levelIndex: this.calendarIndex, firstClear, rewardGold });
      } else if (this.calendarFailType === SingleLevelFailType.Moves && this.movesLeft < 1) {
        this.calendarStatus = 'lost_moves';
        this.emit({ type: 'calendar_fail', reason: 'moves' });
      } else if (this.calendarFailType === SingleLevelFailType.Time && this.timeLeft <= 0) {
        this.calendarStatus = 'lost_time';
        this.emit({ type: 'calendar_fail', reason: 'time' });
      }
      return;
    }

    // Main Mode: check expired rent slots that are now empty, stage progression, board change, & NoMoreMoves!
    this.cleanupExpiredEmptyRentSlots();
    this.checkMainStageProgression();
    this.refreshStuckState();
  }

  private completeCalendarReadySlots(): boolean {
    let any = false;
    for (const s of this.slots) {
      if (!this.isSlotMergeReady(s)) continue;
      const tier = s.coins[0].tier;
      const removedUids = s.coins.map((c) => c.uid);
      s.coins = [];
      s.state = SlotState.Completed;
      this.mergesTotal++;
      this.emit({ type: 'slot_complete', slotIndex: s.index, tier, removedUids });
      any = true;
    }
    return any;
  }

  /** Exact `CoinsLogic.TryMergeCoinsInAllSlots` for Main Campaign mode! */
  private tryMergeAllReadySlotsMain(): boolean {
    const readySlots = this.slots.filter((s) => this.isSlotMergeReady(s));
    if (readySlots.length === 0) return false;

    // Opening a tier can retire low coins. Finish exchanging every simultaneous
    // set first so a low stack can't disappear while it is waiting to merge.
    let highest = this.lastOpenedTier;
    for (const s of readySlots) {
      const fromTier = s.coins[0].tier;
      const nextTier = fromTier + 1;
      const isNewTier = nextTier > highest;
      highest = Math.max(highest, nextTier);
      const spawnCount = isNewTier
        ? GAME_CONFIG.coins.newTierMergeCoinsCount // 1
        : GAME_CONFIG.coins.defaultMergeCoinsCount; // 2

      // Detach SlotTag if matched
      if (s.slotTag && s.slotTag.coinTier === fromTier) {
        s.slotTag = null;
        this.emit({ type: 'mechanic_hit', kind: 'tag', slotIndex: s.index, broken: true });
      }
      // Tied groups in slot are destroyed with the merge
      if (s.coins.some((c) => c.type === CoinType.Tied)) {
        this.emit({ type: 'mechanic_hit', kind: 'rope', slotIndex: s.index, broken: true });
      }

      const removedUids = s.coins.map((c) => c.uid);
      s.coins = [];
      const spawnedUids: number[] = [];
      for (let k = 0; k < spawnCount; k++) {
        const uid = this.nextUid();
        s.coins.push({
          uid,
          type: CoinType.Default,
          tier: nextTier,
          groupId: 0,
          stage: 0,
          maxStage: 0,
        });
        spawnedUids.push(uid);
      }

      this.mergesTotal++;
      this.awardPlayGold(2);

      this.emit({
        type: 'merge',
        slotIndex: s.index,
        fromTier,
        toTier: nextTier,
        spawnedCount: spawnCount,
        isNewTier,
        removedUids,
        spawnedUids,
      });

      // CurtainLogic.UpdateAfterMerge(fromTier, 1) -> matches curtain.targetTier === fromTier + 1
      this.updateCurtainsAfterMerge(fromTier, 1);
    }

    this.openTierIfNew(highest);
    const mergeCount = readySlots.length;
    // Board-wide Frozen, Box, and Trunk updates!
    this.updateFrozenAfterMerge(mergeCount);
    this.updateBoxAfterMerge(mergeCount);
    this.updateTrunksAfterMerge(mergeCount);

    // WinStreak counter & reward trigger!
    this.updateWinStreakAfterMerge(mergeCount);
    return true;
  }

  private openTierIfNew(tier: number): void {
    if (tier <= this.lastOpenedTier) return;
    const { window: nextWin, closedTiers } = getWindowAfterTierOpens(
      {
        boardIndex: this.boardIndex,
        firstOpenedTier: this.firstOpenedTier,
        lastOpenedTier: this.lastOpenedTier,
      },
      tier,
    );
    this.boardIndex = nextWin.boardIndex;
    this.firstOpenedTier = nextWin.firstOpenedTier;
    this.lastOpenedTier = nextWin.lastOpenedTier;

    // Removing a low coin cannot split a protected group or leave a lock
    // asking for a retired colour. Protected pieces adopt the new minimum.
    if (closedTiers.length > 0) {
      const closedSet = new Set(closedTiers);
      for (const s of this.slots) {
        if (removeSlotCoins(s, (c, i) =>
          c.type === CoinType.Default && closedSet.has(c.tier) && !isCoinCovered(s, i))) {
          this.resolveHiddenCoinsInSlot(s.index);
        }
        for (const coin of s.coins) if (closedSet.has(coin.tier)) coin.tier = this.firstOpenedTier;
        if (s.slotTag && closedSet.has(s.slotTag.coinTier)) s.slotTag.coinTier = this.firstOpenedTier;
        for (const cv of s.covers) {
          if (cv.type === CoverType.Curtain && cv.targetTier <= this.firstOpenedTier) {
            cv.targetTier = this.firstOpenedTier + 1;
          }
        }
      }
      this.resyncCageKeyPositions();
    }
  }

  private updateCurtainsAfterMerge(mergedTier: number, count: number): void {
    const resultTier = mergedTier + 1;
    for (const s of this.slots) {
      for (let i = s.covers.length - 1; i >= 0; i--) {
        const cv = s.covers[i];
        if (cv.type !== CoverType.Curtain) continue;
        if (cv.targetTier !== resultTier) continue;
        cv.stage = Math.max(0, cv.stage - count);
        const broken = cv.stage <= 0;
        if (broken) {
          s.covers.splice(i, 1);
          this.resolveHiddenCoinsInSlot(s.index);
        }
        this.emit({ type: 'mechanic_hit', kind: 'curtain', slotIndex: s.index, broken });
      }
    }
  }

  private updateFrozenAfterMerge(mergeCount: number): void {
    const processedGroups = new Set<number>();
    for (const s of this.slots) {
      for (let i = 0; i < s.coins.length; i++) {
        const c = s.coins[i];
        if (c.type !== CoinType.Frozen || processedGroups.has(c.groupId)) continue;
        processedGroups.add(c.groupId);
        // Skip if ANY coin in this Frozen group is covered by Curtain/Cage!
        const covered = s.coins.some((x, idx) => x.type === CoinType.Frozen && x.groupId === c.groupId && isCoinCovered(s, idx));
        if (covered) continue;

        const nextStage = c.stage - mergeCount;
        const broken = nextStage <= 0;
        for (const x of s.coins) {
          if (x.type === CoinType.Frozen && x.groupId === c.groupId) {
            if (broken) {
              x.type = CoinType.Default;
              x.groupId = 0;
              x.stage = 0;
            } else {
              x.stage = nextStage;
            }
          }
        }
        this.emit({ type: 'mechanic_hit', kind: 'ice', slotIndex: s.index, broken });
      }
    }
  }

  private updateBoxAfterMerge(mergeCount: number): void {
    const processedGroups = new Set<number>();
    for (const s of this.slots) {
      for (let i = 0; i < s.coins.length; i++) {
        const c = s.coins[i];
        if (c.type !== CoinType.Boxed || processedGroups.has(c.groupId)) continue;
        processedGroups.add(c.groupId);
        const covered = s.coins.some((x, idx) => x.type === CoinType.Boxed && x.groupId === c.groupId && isCoinCovered(s, idx));
        if (covered) continue;

        const nextStage = c.stage - mergeCount;
        const broken = nextStage <= 0;
        for (const x of s.coins) {
          if (x.type === CoinType.Boxed && x.groupId === c.groupId) {
            if (broken) {
              x.type = CoinType.Default;
              x.groupId = 0;
              x.stage = 0;
            } else {
              x.stage = nextStage;
            }
          }
        }
        this.emit({ type: 'mechanic_hit', kind: 'box', slotIndex: s.index, broken });
      }
    }
  }

  /** Exact `TrunkLogic.UpdateAfterMerge`: cuts 1 segment per merge (`N` TrunkParts clear in `N - 1` merges!). */
  private updateTrunksAfterMerge(mergeCount: number): void {
    for (const s of this.slots) {
      const trunkIndices: number[] = [];
      for (let i = 0; i < s.coins.length; i++) {
        if (s.coins[i].type === CoinType.TrunkPart) trunkIndices.push(i);
      }
      if (trunkIndices.length === 0) continue;

      let remainingCuts = mergeCount;
      let broken = false;
      while (remainingCuts > 0) {
        const idxs: number[] = [];
        for (let i = 0; i < s.coins.length; i++) {
          if (s.coins[i].type === CoinType.TrunkPart) idxs.push(i);
        }
        if (idxs.length < 2) {
          if (idxs.length === 1) {
            removeSlotCoins(s, (_, i) => i === idxs[0]);
            broken = true;
          }
          break;
        }
        const isLastPiece = idxs.length === 2;
        // Remove segment adjacent to Drill (`idxs[1]`), and if last, also remove Drill (`idxs[0]`)!
        removeSlotCoins(s, (_, i) => i === idxs[1] || (isLastPiece && i === idxs[0]));
        if (isLastPiece) {
          broken = true;
        }
        remainingCuts--;
      }
      this.resolveHiddenCoinsInSlot(s.index);
      this.emit({ type: 'mechanic_hit', kind: 'trunk', slotIndex: s.index, broken });
    }
  }

  private awardPlayGold(amount: number): number {
    const earned = Math.min(amount, PLAY_GOLD_PER_LEVEL - this.playGold);
    this.playGold += earned;
    this.gold += earned;
    return earned;
  }

  private updateWinStreakAfterMerge(mergeCount: number): void {
    for (let i = 0; i < mergeCount; i++) {
      const reward = getCurrentWinStreakReward(this.winStreak);
      if (++this.winStreak.mergesCount < reward.merges) continue;
      // The last merge on this board clears it. Convert coin prizes to
      // currency rather than dropping them on a board about to disappear.
      const final = this.lastOpenedTier >= getBoardLastTier(this.boardIndex);
      if (final) {
        const amount = reward.type === WinStreakRewardType.SoftCurrency ? reward.amount * 5 : 10;
        this.gold += amount;
        this.emit({ type: 'win_streak_reward', rewardType: WinStreakRewardType.SoftCurrency, amount });
      } else if (reward.type === WinStreakRewardType.SoftCurrency) {
        const amount = this.awardPlayGold(reward.amount * 5);
        this.winStreak.vaultGold += amount;
        if (amount) this.emit({ type: 'win_streak_reward', rewardType: reward.type, amount });
        else if (this.spawnForcedCoin(CoinType.Rainbow, 0)) {
          // The checkpoint's gold budget may already have been earned.
          this.emit({ type: 'win_streak_reward', rewardType: WinStreakRewardType.RainbowCoin, amount: 1 });
        }
      } else if (reward.type === WinStreakRewardType.HighTierCoin) {
        const tier = Math.max(
          this.firstOpenedTier,
          this.lastOpenedTier - this.random.rangeInt(0, 3),
        );
        if (this.spawnForcedCoin(CoinType.Default, tier)) {
          this.emit({ type: 'win_streak_reward', rewardType: reward.type, amount: reward.amount, tier });
        }
      } else if (reward.type === WinStreakRewardType.RainbowCoin) {
        if (this.spawnForcedCoin(CoinType.Rainbow, 0)) {
          this.emit({ type: 'win_streak_reward', rewardType: reward.type, amount: reward.amount });
        }
      }
      advanceWinStreakRewardIndex(this.winStreak);
    }
  }

  private spawnForcedCoin(type: CoinType, tier: number): boolean {
    const candidates = this.slots.filter(s => isSlotActive(s) && s.coins.length < COINS_PER_SLOT_CAPACITY &&
      isCoinAllowedInSlot(s, type, tier));
    const cand = candidates.find(s => s.state === SlotState.Opened && s.coins.length &&
      !s.covers.length && s.coins.every(c => c.type === type && c.tier === tier)) ??
      candidates.find(s => s.state === SlotState.Opened && !s.coins.length) ??
      candidates.find(s => s.state === SlotState.Opened) ?? candidates[0];
    if (!cand) return false;
    cand.coins.push({
      uid: this.nextUid(),
      type,
      tier,
      groupId: 0,
      stage: 0,
      maxStage: 0,
    });
    return true;
  }

  /** Exact `ProgressSystem.Run` discrete checkpoint progression + Board completion switch! */
  private checkMainStageProgression(): void {
    let levelsGained = 0;
    while (isNextStageTargetReached(this.campaignId, this.stageIndex, this.lastOpenedTier, this.slots)) {
      this.stageIndex++;
      const st = this.getCurrentStage();
      this.playerLevel = st.playerLevel;
      if (st.isRealCheckPoint) {
        levelsGained++;
      }
    }

    if (levelsGained >= 1) {
      this.cleanWinsInRow = getCleanWinsInRowAfterLevelUp(this.cleanWinsInRow, this.lossCount, levelsGained);
      this.undoStack = [];
      this.playGold = 0;
      this.rescued = false;
      this.refilled = false;
      const rewardGold = 35 * levelsGained;
      this.gold += rewardGold;
      this.lossCount = 0;
      this.dealCountOnLevel = 0;
      this.hardDeal = createHardDealState();
      this.simplifier = createCheckpointSimplifierState();
      escalateWinStreakOnLevelUp(this.winStreak);

      const st = this.getCurrentStage();
      const prevOpened = this.openedSlotsCount;
      this.syncSlotStatesWithStage(st);
      for (let i = prevOpened; i < this.openedSlotsCount; i++) {
        this.emit({ type: 'slot_unlocked', slotIndex: i, auto: true });
      }

      this.saveCheckpoint();
      rollNextHardDealMark(this.hardDeal, this.dealCountOnLevel, st.hardDeal, this.random);
      this.emit({ type: 'level_up', newLevel: this.playerLevel, levelsGained, rewardGold });
    }

    // Check Board Completion (`lastOpenedTier === getBoardLastTier(boardIndex)`: 15, 24, 33, ...)
    if (this.lastOpenedTier >= getBoardLastTier(this.boardIndex)) {
      this.advanceToNextBoard();
    }
  }

  private advanceToNextBoard(): void {
    this.undoStack = [];
    const nextWin = getNextBoardWindow({
      boardIndex: this.boardIndex,
      firstOpenedTier: this.firstOpenedTier,
      lastOpenedTier: this.lastOpenedTier,
    });
    this.boardIndex = nextWin.boardIndex;
    this.firstOpenedTier = nextWin.firstOpenedTier;
    this.lastOpenedTier = nextWin.lastOpenedTier;

    const built = buildInitialBoardSlots(this.boardIndex, this.playerLevel, this.nextUid);
    this.slots = built.slots;
    this.openedSlotsCount = built.openedCount;
    this.syncSlotStatesWithStage(this.getCurrentStage());
    this.simplifier = createCheckpointSimplifierState();
    this.hardDeal = createHardDealState();
    this.dealCountOnLevel = this.lossCount = 0;
    this.rescued = false;
    this.winStreak.mergesCount = 0;
    this.saveCheckpoint();
    this.gold += 350;
    this.emit({
      type: 'board_change',
      newBoardIndex: this.boardIndex,
      firstTier: this.firstOpenedTier,
      lastTier: this.lastOpenedTier,
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // DEAL ACTION
  // ═══════════════════════════════════════════════════════════════════════════

  canDeal(): boolean {
    if (this.mode !== GameMode.MainCampaign) return false;
    return this.slots.some((s) => s.state === SlotState.Opened && s.coins.length < COINS_PER_SLOT_CAPACITY);
  }

  deal(): boolean {
    if (!this.canDeal()) {
      this.emit({ type: 'mistake', slotIndex: -1, reason: 'no_space_to_deal' });
      return false;
    }
    this.activeBooster = BoosterType.None;
    this.clearSelection();
    return this.dealInternal(false);
  }

  private dealInternal(silent: boolean): boolean {
    const stage = this.getCurrentStage();
    const res = executePocketSortDeal({
      slots: this.slots,
      stage,
      firstOpenedTier: this.firstOpenedTier,
      lastOpenedTier: this.lastOpenedTier,
      playerLevel: this.playerLevel,
      lossCount: this.lossCount,
      cleanWinsInRow: this.cleanWinsInRow,
      openedSlotsCount: this.openedSlotsCount,
      isWinStreakEnabled: true,
      nextUid: this.nextUid,
      nextGroupId: this.nextGroupId,
      nextCoverId: this.nextCoverId,
      random: this.random,
    });

    if (!res.success) return false;

    const wasHard = this.hardDeal.isNextDealHard;
    if (!silent) {
      this.undoStack = [];
      this.dealCountOnLevel++;
      recordLandedDealForHardMark(this.hardDeal, this.dealCountOnLevel, stage.hardDeal, this.random);
      if (GAME_CONFIG.winStreak.resetOnDeal) {
        this.winStreak.mergesCount = 0;
      }
      this.lastDealDifficulty =
        res.difficultyMode === DealDifficultyMode.Harder
          ? `高压 I${res.difficultyIterator}`
          : res.difficultyMode === DealDifficultyMode.Easier
            ? `减压 I${res.difficultyIterator}`
            : '标准';
      this.emit({ type: 'deal', dealtSlots: res.dealtSlots, isHardDeal: wasHard });
      this.processBoardReactions();
    }
    return true;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SLOT UNLOCKING (FREE & PURCHASEABLE) + CHECKPOINT RESTART
  // ═══════════════════════════════════════════════════════════════════════════

  openFreeSlot(slotIndex: number): boolean {
    const sl = this.slots[slotIndex];
    if (!sl || sl.state !== SlotState.Free || slotIndex !== this.openedSlotsCount) return false;
    sl.state = SlotState.Opened;
    this.openedSlotsCount = Math.max(this.openedSlotsCount, slotIndex + 1);
    this.syncSlotStatesWithStage(this.getCurrentStage());
    this.emit({ type: 'slot_unlocked', slotIndex, auto: false });
    this.refreshStuckState();
    return true;
  }

  buyPurchaseableSlot(slotIndex: number): boolean {
    const sl = this.slots[slotIndex];
    if (!sl || sl.state !== SlotState.Purchaseable || slotIndex !== this.openedSlotsCount) return false;
    if (this.gold < sl.price) {
      this.emit({ type: 'mistake', slotIndex, reason: 'not_enough_gold' });
      return false;
    }
    this.gold -= sl.price;
    sl.state = SlotState.Opened;
    this.openedSlotsCount = Math.max(this.openedSlotsCount, slotIndex + 1);
    this.syncSlotStatesWithStage(this.getCurrentStage());
    this.emit({ type: 'slot_unlocked', slotIndex, auto: false });
    this.refreshStuckState();
    return true;
  }

  /** Restoring coins must not rewind a lease or undo a permanent unlock. */
  private restoreMainSlots(slots: SlotModel[]): void {
    for (const saved of slots) {
      const live = this.slots[saved.index];
      if (live.state !== SlotState.RentOpened && saved.state !== SlotState.RentOpened) continue;
      saved.rentTimeLeft = live.rentTimeLeft;
      saved.state = saved.rentTimeLeft > 0 || saved.coins.length ? SlotState.RentOpened : SlotState.Locked;
    }
    this.slots = slots;
    this.syncSlotStatesWithStage(this.getCurrentStage());
  }

  private saveCheckpoint(): void {
    this.checkpointSlots = cloneSlots(this.slots);
    this.checkpoint = {
      stageIndex: this.stageIndex,
      firstOpenedTier: this.firstOpenedTier,
      lastOpenedTier: this.lastOpenedTier,
    };
  }

  /** Restarts current Main Campaign level from checkpoint (running `CheckpointSimplifierLogic` when losses >= 4!). */
  restartFromCheckpoint(abandoned = false): void {
    if (this.mode === GameMode.CalendarSingle) {
      this.startCalendarLevel(this.calendarIndex);
      return;
    }
    this.undoStack = [];
    // Resetting a fresh challenge from the menu must not skip its pressure.
    if (abandoned || this.isNoMoreMoves || !this.getCurrentStage().opening) this.lossCount++;
    this.rescued = false;
    this.cleanWinsInRow = 0;
    this.dealCountOnLevel = 0;
    this.hardDeal = createHardDealState();
    resetWinStreak(this.winStreak);
    this.selectedSlot = null;
    this.selectedRange = null;
    this.activeBooster = BoosterType.None;
    this.isNoMoreMoves = false;

    this.stageIndex = this.checkpoint.stageIndex;
    this.firstOpenedTier = this.checkpoint.firstOpenedTier;
    this.lastOpenedTier = this.checkpoint.lastOpenedTier;
    const simp = trySimplifyCheckpointBoard(
      this.checkpointSlots,
      this.lossCount,
      this.firstOpenedTier,
      this.simplifier,
    );
    this.restoreMainSlots(simp.slots);
    if (simp.modified) {
      this.checkpointSlots = cloneSlots(simp.slots);
      this.emit({ type: 'checkpoint_simplified', simplifiedSlots: simp.simplifiedSlots });
    }
    rollNextHardDealMark(this.hardDeal, this.dealCountOnLevel, this.getCurrentStage().hardDeal, this.random);
    this.refreshStuckState();
  }

  /** Calendar Revive (+5 moves or +30s time per `GameplayData.SingleLevelParameters`). */
  reviveCalendarLevel(): boolean {
    if (this.mode !== GameMode.CalendarSingle || this.calendarRevived ||
        (this.calendarStatus !== 'lost_time' && this.calendarStatus !== 'lost_moves')) return false;
    if (this.calendarStatus === 'lost_moves') {
      this.movesLeft += GAME_CONFIG.singleLevel.additionalMovesCount;
    } else if (this.calendarStatus === 'lost_time') {
      this.timeLeft += GAME_CONFIG.singleLevel.additionalTime;
    }
    this.calendarStatus = 'playing';
    this.calendarRevived = true;
    // Undo cannot cross a revive and discard the added moves.
    this.undoStack = [];
    return true;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ALL 6 BOOSTERS (SHUFFLE, HAMMER, FREEMOVE, REVERSE, UNDO, RENTSLOT)
  // ═══════════════════════════════════════════════════════════════════════════

  get canRefill(): boolean {
    return this.mode === GameMode.MainCampaign && this.playerLevel >= 3 && !this.isNoMoreMoves && !this.refilled;
  }

  /** A completed video restocks one charge. It never fires the tool on the player's behalf. */
  refillBooster(type: BoosterType): boolean {
    if (!this.canRefill || type === BoosterType.None || type === BoosterType.Undo ||
        this.boosterCounts[type] !== 0 || boosterBlock(this, type)) return false;
    this.refilled = true;
    this.boosterCounts[type] = 1;
    return true;
  }

  activateBooster(type: BoosterType): boolean {
    if (this.activeBooster === type || type === BoosterType.None) {
      this.activeBooster = BoosterType.None;
      this.clearSelection();
      return true;
    }

    const blocked = boosterBlock(this, type);
    if (blocked) {
      this.emit({ type: 'mistake', slotIndex: -1, reason: blocked });
      return false;
    }
    if (this.boosterCounts[type] <= 0 && this.gold < boosterPrice(type)) {
      this.emit({ type: 'mistake', slotIndex: -1, reason: 'no_booster_charge' });
      return false;
    }

    this.activeBooster = BoosterType.None;
    this.clearSelection();
    if (this.mode === GameMode.CalendarSingle && this.calendarFailType === SingleLevelFailType.Time) {
      this.calendarTimerStarted = true;
    }

    // Non-phased boosters execute immediately
    if (type === BoosterType.Shuffle) {
      return this.executeShuffleBooster();
    }
    if (type === BoosterType.Undo) {
      return this.executeUndoBooster();
    }
    if (type === BoosterType.RentSlot) {
      return this.executeRentSlotBooster();
    }

    // Phased boosters (Hammer, FreeMove, Reverse) wait for target tap
    this.activeBooster = type;
    return true;
  }

  /** Buy only when a valid action commits. Aiming, retargeting and cancelling are free. */
  private consumeBooster(type: BoosterType, slotIndex?: number): void {
    if (this.boosterCounts[type] <= 0) {
      this.gold -= boosterPrice(type);
      this.boosterCounts[type] = boosterPackSize(type);
    }
    this.boosterCounts[type]--;
    this.activeBooster = BoosterType.None;
    this.emit({ type: 'booster_used', booster: type, slotIndex });
  }

  // A calendar has no dispenser. Each remaining tier must keep its original
  // ten coins, including hidden ones. Never move a future anchored mechanic
  // without its cover, key or tag if the calendar data format changes.
  private calendarSets(): Map<number, CoinEntity[]> | null {
    const sets = new Map<number, CoinEntity[]>();
    for (const s of this.slots) {
      if (s.covers.length || s.slotTag || (s.coins.length && !isSlotActive(s))) return null;
      for (const c of s.coins) {
        if (c.type !== CoinType.Default && c.type !== CoinType.Hidden) return null;
        const set = sets.get(c.tier);
        if (set) set.push(c);
        else sets.set(c.tier, [c]);
      }
    }
    for (const set of sets.values()) {
      if (set.length !== COINS_PER_SLOT_CAPACITY) return null;
    }
    return sets;
  }

  // Split sets over neighboring slots so each exposed pair leads to the
  // next. Even an all-visible board leaves the final moves to the player.
  private shuffleCalendar(slots: SlotModel[], sets: CoinEntity[][]): void {
    fisherYatesShuffle(slots, this.random);
    for (const s of slots) s.coins = [];
    fisherYatesShuffle(sets, this.random);
    // Compress the chain to the remaining move budget on a last-chance shuffle.
    if (this.calendarFailType === SingleLevelFailType.Moves) {
      while (sets.length > Math.max(1, this.movesLeft)) {
        const s = slots.pop()!;
        s.coins = sets.pop()!;
        for (const coin of s.coins) {
          coin.type = CoinType.Default;
          coin.groupId = 0;
        }
      }
    }
    const split = this.random.rangeInt(3, 8);
    sets.forEach((set, i) => {
      set.sort((a, b) => a.type - b.type);
      slots[i].coins.unshift(...set.slice(0, split));
      slots[i + 1].coins.push(...set.slice(split));
    });
    for (const s of slots) this.resolveHiddenCoinsInSlot(s.index);
  }

  private executeShuffleBooster(): boolean {
    const activeSlots = this.slots.filter((s) => s.state === SlotState.Opened); // excludes RentOpened!
    if (activeSlots.length === 0) return false;
    if (this.mode === GameMode.CalendarSingle) {
      const sets = this.calendarSets();
      if (!sets || !sets.size || sets.size >= activeSlots.length) return false;
      this.rememberTurn();
      this.shuffleCalendar(activeSlots, [...sets.values()]);
      this.consumeBooster(BoosterType.Shuffle);
      this.processBoardReactions();
      return true;
    }

    // Keep every special piece, key and covered section in place. Only pool
    // movable ordinary suffixes. That leaves exactly enough seats to return
    // every coin, even when there are more partial colours than empty slots.
    const byTier = new Map<number, CoinEntity[]>();
    for (const s of activeSlots) {
      let first = s.coins.length;
      while (first && s.coins[first - 1].type === CoinType.Default && !isCoinCovered(s, first - 1)) first--;
      for (const coin of s.coins.splice(first)) {
        const group = byTier.get(coin.tier) ?? [];
        group.push(coin);
        byTier.set(coin.tier, group);
      }
    }
    const tiers = [...byTier.keys()].sort((a, b) => b - a);
    const fill = (s: SlotModel, tier: number) => {
      const group = byTier.get(tier);
      if (group?.length) s.coins.push(...group.splice(0, COINS_PER_SLOT_CAPACITY - s.coins.length));
    };
    fisherYatesShuffle(activeSlots, this.random);
    for (const s of activeSlots) {
      if (s.slotTag) fill(s, s.slotTag.coinTier);
      else if (s.coins.length && !s.covers.length && s.coins.every(c =>
        (c.type === CoinType.Tied || c.type === CoinType.Default) && c.tier === s.coins[0].tier)) {
        fill(s, s.coins[0].tier);
      }
    }
    const empty = activeSlots.filter(s => !s.coins.length && !s.slotTag);
    // Secure complete sets first. Keep larger partial sets intact, then
    // consolidate the smallest remainders in the fewest other pockets.
    for (const tier of tiers) {
      while (empty.length && byTier.get(tier)!.length >= COINS_PER_SLOT_CAPACITY) fill(empty.pop()!, tier);
    }
    tiers.sort((a, b) => byTier.get(b)!.length - byTier.get(a)!.length);
    for (const tier of tiers) {
      if (empty.length && byTier.get(tier)!.length) fill(empty.pop()!, tier);
    }
    activeSlots.sort((a, b) => Number(!!a.slotTag) - Number(!!b.slotTag) || a.coins.length - b.coins.length);
    for (const s of activeSlots) {
      for (const tier of tiers) {
        if (s.coins.length === COINS_PER_SLOT_CAPACITY) break;
        fill(s, tier);
      }
      this.resolveHiddenCoinsInSlot(s.index);
    }
    this.undoStack = [];

    this.resyncCageKeyPositions();
    this.consumeBooster(BoosterType.Shuffle);
    this.processBoardReactions();
    return true;
  }

  /** Exchange the target's other tiers into the exact seats vacated by the collected set. */
  private collectCalendarTier(target: SlotModel): boolean {
    const edge = target.coins[target.coins.length - 1];
    const set = edge && this.calendarSets()?.get(edge.tier);
    if (!set || target.coins.length > COINS_PER_SLOT_CAPACITY) return false;
    this.rememberTurn();
    const displaced = target.coins.filter((c) => c.tier !== edge.tier);
    for (const s of this.slots) {
      if (s === target || !s.coins.some((c) => c.tier === edge.tier)) continue;
      const rest: CoinEntity[] = [];
      for (const c of s.coins) {
        if (c.tier !== edge.tier) rest.push(c);
        else if (displaced.length) rest.push(displaced.pop()!);
      }
      s.coins = rest;
      this.resolveHiddenCoinsInSlot(s.index);
    }
    target.coins = set;
    for (const c of set) {
      c.type = CoinType.Default;
      c.groupId = 0;
    }
    return true;
  }

  private applyHammerToSlot(slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!validBoosterTarget(BoosterType.Hammer, slot)) {
      this.emit({ type: 'mistake', slotIndex, reason: 'hammer_empty' });
      return false;
    }

    if (this.mode === GameMode.CalendarSingle) {
      if (!this.collectCalendarTier(slot)) {
        this.emit({ type: 'mistake', slotIndex, reason: 'hammer_incomplete' });
        return false;
      }
    } else {
      // Main campaign clears the whole slot, including linked keys.
      const keysToRelease = slot.coins.filter((c) => c.type === CoinType.CageKey).map((c) => c.groupId);
      slot.coins = [];
      slot.covers = [];
      if (slot.slotTag) slot.slotTag = null;
      for (const cid of keysToRelease) this.releaseCageById(cid);
    }

    this.consumeBooster(BoosterType.Hammer, slotIndex);
    this.processBoardReactions();
    return true;
  }

  /** Exact `FreeMoveBoosterSystem` */
  private handleFreeMoveTap(slotIndex: number, specificCoinIdx?: number): boolean {
    const slot = this.slots[slotIndex];
    if (!isSlotActive(slot)) {
      this.emit({ type: 'mistake', slotIndex, reason: 'locked' });
      return false;
    }

    if (this.selectedSlot === null) {
      if (slot.coins.length === 0) {
        this.emit({ type: 'mistake', slotIndex, reason: 'empty' });
        return false;
      }
      const cIdx =
        specificCoinIdx !== undefined && specificCoinIdx >= 0 && specificCoinIdx < slot.coins.length
          ? specificCoinIdx
          : slot.coins.length - 1;
      const range = freeMoveRange(slot, cIdx);
      if (!range) {
        this.emit({ type: 'mistake', slotIndex, reason: 'hidden_uncovered' });
        return false;
      }
      this.selectedSlot = slotIndex;
      this.selectedRange = range;
      this.emit({ type: 'select', slotIndex, range });
      return true;
    }

    if (this.selectedSlot === slotIndex) {
      this.clearSelection();
      return true;
    }

    const ok = this.tryMoveBlock(this.selectedSlot, this.selectedRange!, slotIndex, false);
    if (ok) this.consumeBooster(BoosterType.FreeMove, slotIndex);
    return ok;
  }

  /** Exact `ReverseBoosterSystem` (reverses slice above highest Hidden coin; requires >= 2 distinct visible tiers!) */
  private applyReverseToSlot(slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!isSlotActive(slot) || slot.coins.length < 2) {
      this.emit({ type: 'mistake', slotIndex, reason: 'reverse_invalid' });
      return false;
    }

    const startIdx = reverseStart(slot);
    if (startIdx < 0) {
      this.emit({ type: 'mistake', slotIndex, reason: 'reverse_uniform' });
      return false;
    }

    this.rememberTurn();

    const tail = slot.coins.slice(startIdx).reverse();
    slot.coins.splice(startIdx, tail.length, ...tail);
    for (const cover of slot.covers) {
      if (cover.startIndex >= startIdx) {
        cover.startIndex = startIdx + slot.coins.length - cover.startIndex - cover.coinsCount;
      }
    }
    this.resyncCageKeyPositions();

    this.consumeBooster(BoosterType.Reverse, slotIndex);
    this.processBoardReactions();
    return true;
  }

  private rememberTurn(): void {
    if (this.mode === GameMode.CalendarSingle) this.dayStarted = true;
    // Bound snapshot memory even if a player moves the same pile indefinitely.
    if (this.undoStack.length >= 64) this.undoStack.shift();
    this.undoStack.push({ slots: cloneSlots(this.slots), movesLeft: this.movesLeft, mergesTotal: this.mergesTotal });
  }

  private executeUndoBooster(): boolean {
    const restored = this.undoStack.pop();
    if (!restored) return false;
    if (this.mode === GameMode.MainCampaign) this.restoreMainSlots(restored.slots);
    else {
      this.slots = restored.slots;
      this.mergesTotal = restored.mergesTotal;
    }
    this.movesLeft = restored.movesLeft;
    this.consumeBooster(BoosterType.Undo);
    this.refreshStuckState();
    return true;
  }

  /** A rescue must add a legal destination. Extending an occupied lease won't help. */
  get canRentToContinue(): boolean {
    if (this.mode !== GameMode.MainCampaign || !this.isNoMoreMoves || this.rescued) return false;
    const target = rentTarget(this.slots);
    return !!target && target.state !== SlotState.RentOpened && this.slots.some(s => this.canLift(s));
  }

  rentToContinue(source: 'tool' | 'gold' | 'video'): boolean {
    if (!this.canRentToContinue) return false;
    const stocked = this.boosterCounts[BoosterType.RentSlot] > 0;
    if (source === 'tool' && !stocked) return false;
    if (source === 'gold' && (stocked || this.gold < boosterPrice(BoosterType.RentSlot))) return false;
    this.rescued = true;
    this.clearSelection();
    this.activeBooster = BoosterType.None;
    return this.executeRentSlotBooster(source === 'video');
  }

  private executeRentSlotBooster(rewarded = false): boolean {
    const cand = rentTarget(this.slots);
    if (!cand) return false;
    const remaining = cand.state === SlotState.RentOpened ? cand.rentTimeLeft : 0;
    cand.state = SlotState.RentOpened;
    cand.rentTimeLeft = remaining + GAME_CONFIG.mechanics.rentSlot.rentDuration;
    if (rewarded) this.emit({ type: 'booster_used', booster: BoosterType.RentSlot, slotIndex: cand.index });
    else this.consumeBooster(BoosterType.RentSlot, cand.index);
    this.refreshStuckState();
    return true;
  }

  private cleanupExpiredEmptyRentSlots(): void {
    let changed = false;
    for (const s of this.slots) {
      if (s.state === SlotState.RentOpened && s.rentTimeLeft <= 0 && s.coins.length === 0) {
        s.state = SlotState.Locked;
        changed = true;
      }
    }
    if (changed) this.syncSlotStatesWithStage(this.getCurrentStage());
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // FRAME TICK (TIMERS) + HINTS + NO-MORE-MOVES + SNAPSHOT
  // ═══════════════════════════════════════════════════════════════════════════

  tick(dt: number): void {
    if (dt <= 0) return;
    if (this.mode === GameMode.CalendarSingle) {
      if (
        this.calendarStatus === 'playing' &&
        this.calendarFailType === SingleLevelFailType.Time &&
        this.calendarTimerStarted
      ) {
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.timeLeft <= 0) {
          this.activeBooster = BoosterType.None;
          this.clearSelection();
          this.calendarStatus = 'lost_time';
          this.emit({ type: 'calendar_fail', reason: 'time' });
        }
      }
    } else {
      let expired = false;
      for (const s of this.slots) {
        if (s.state === SlotState.RentOpened && s.rentTimeLeft > 0) {
          s.rentTimeLeft = Math.max(0, s.rentTimeLeft - dt);
          if (s.rentTimeLeft <= 0 && s.coins.length === 0) expired = true;
        }
      }
      if (expired) {
        this.cleanupExpiredEmptyRentSlots();
        this.refreshStuckState();
      }
    }
  }

  getHint(): MoveHintResult {
    const calendar = this.mode === GameMode.CalendarSingle;
    if (this.activeBooster !== BoosterType.None || (calendar ? this.calendarStatus !== 'playing' : this.isNoMoreMoves)) {
      return { kind: 'none', sourceSlot: -1, targetSlot: -1 };
    }
    return findBestMoveHint(this.slots, !calendar && this.canDeal(), calendar, this.movesLeft);
  }

  private refreshStuckState(): void {
    if (this.mode !== GameMode.MainCampaign) {
      this.isNoMoreMoves = false;
      return;
    }
    // Even one remaining seat accepts a deal. When the dispenser is full,
    // a rented slot can still accept regular moves, including split stacks.
    const hasAction = this.canDeal() || this.slots[this.openedSlotsCount]?.state === SlotState.Free || this.slots.some(src => {
      if (!this.canLift(src)) return false;
      const range = contiguousBlock(src, src.coins.length - 1);
      const edge = src.coins[range.end];
      return this.slots.some(dst => validMoveSpace(src, range, dst, false) &&
        isCoinAllowedInSlot(dst, edge.type, edge.tier) && this.isTargetSlotSuitable(dst, edge));
    });
    const wasStuck = this.isNoMoreMoves;
    this.isNoMoreMoves = !hasAction;
    if (this.isNoMoreMoves && !wasStuck) {
      this.emit({ type: 'no_more_moves' });
    }
  }

  getSnapshot(): EngineSnapshot {
    const boardFullness = getBoardFullness(this.slots);
    const difficulty = nextDealDifficulty({
      playerLevel: this.playerLevel,
      cleanWinsInRow: this.cleanWinsInRow,
      lossCount: this.lossCount,
      boardFullness,
    }, this.mode === GameMode.MainCampaign ? this.getCurrentStage().opening?.pressure : 0);
    return {
      mode: this.mode,
      campaignId: this.campaignId,
      stageIndex: this.stageIndex,
      playerLevel: this.playerLevel,
      boardIndex: this.boardIndex,
      firstOpenedTier: this.firstOpenedTier,
      lastOpenedTier: this.lastOpenedTier,
      gold: this.gold,
      slots: this.slots,
      selectedSlot: this.selectedSlot,
      selectedRange: this.selectedRange,
      activeBooster: this.activeBooster,
      boosterCounts: { ...this.boosterCounts },
      goals:
        this.mode === GameMode.MainCampaign
          ? computeCurrentGoals(this.campaignId, this.stageIndex, this.slots, this.boardIndex)
          : [],
      winStreak: { ...this.winStreak },
      isNextDealHard: this.hardDeal.isNextDealHard,
      mixedDeals: difficulty.mode === DealDifficultyMode.Harder && difficulty.iterator === 2,
      dealCountOnLevel: this.dealCountOnLevel,
      lossCount: this.lossCount,
      cleanWinsInRow: this.cleanWinsInRow,
      boardFullness,
      canDeal: this.canDeal(),
      canUndo: this.canUndo,
      isNoMoreMoves: this.isNoMoreMoves,
      canRentToContinue: this.canRentToContinue,
      canRefill: this.canRefill,
      calendarIndex: this.calendarIndex,
      calendarFailType: this.calendarFailType,
      movesLeft: this.movesLeft,
      timeLeft: this.timeLeft,
      calendarStatus: this.calendarStatus,
      calendarRevived: this.calendarRevived,
      mergesTotal: this.mergesTotal,
      lastDealDifficulty: this.lastDealDifficulty,
    };
  }

  exportProgress(): SerializedProgress {
    this.storeDay();
    return {
      version: 2,
      slots: cloneSlots(this.suspendedSlots ?? this.slots),
      checkpointSlots: cloneSlots(this.checkpointSlots),
      checkpoint: { ...this.checkpoint },
      playGold: this.playGold,
      rescued: this.rescued,
      refilled: this.refilled,
      hardDeal: { ...this.hardDeal },
      simplifier: { ...this.simplifier },
      lastDealDifficulty: this.lastDealDifficulty,
      campaignId: this.campaignId,
      stageIndex: this.stageIndex,
      playerLevel: this.playerLevel,
      boardIndex: this.boardIndex,
      firstOpenedTier: this.firstOpenedTier,
      lastOpenedTier: this.lastOpenedTier,
      openedSlotsCount: this.openedSlotsCount,
      gold: this.gold,
      boosterCounts: { ...this.boosterCounts },
      lossCount: this.lossCount,
      cleanWinsInRow: this.cleanWinsInRow,
      dealCountOnLevel: this.dealCountOnLevel,
      mergesTotal: this.mergesTotal,
      winStreak: { ...this.winStreak },
      completedCalendars: [...this.completedCalendars],
      calendarRuns: Array.from(this.days.values(), day => ({
        ...day, stacks: day.stacks.map(stack => stack && stack.map(([id, tier, gid]) => [id, tier, gid])),
      })),
    };
  }

  // A retired coin or key can still exist in the retry snapshot.
  private reserveBoardIds(board: SlotModel[]): void {
    for (const s of board) {
      for (const c of s.coins) {
        this.uidCounter = Math.max(this.uidCounter, c.uid + 1);
        this.groupCounter = Math.max(this.groupCounter, c.groupId + 1);
        if (c.type === CoinType.CageKey) this.coverCounter = Math.max(this.coverCounter, c.groupId + 1);
      }
      for (const c of s.covers) this.coverCounter = Math.max(this.coverCounter, c.id + 1);
    }
  }

  importProgress(p: Partial<SerializedProgress>): void {
    if (!p || typeof p !== 'object') return;
    if (Array.isArray(p.completedCalendars)) {
      this.completedCalendars = new Set(p.completedCalendars.filter(i => integer(i, 1, CALENDAR_LEVELS.length)));
    }
    if (integer(p.gold)) this.gold = p.gold;
    for (const key of Object.keys(this.boosterCounts)) {
      const type = Number(key) as BoosterType;
      const saved = p.boosterCounts?.[type];
      if (integer(saved)) this.boosterCounts[type] = saved;
    }
    if (!knownCampaign(p.campaignId) || !integer(p.stageIndex, 0, 1_000_000)) return;

    const stage = resolveStageData(p.campaignId, p.stageIndex);
    const { boardIndex, firstOpenedTier, lastOpenedTier, openedSlotsCount } = p;
    let restored = false;
    if (p.version === 2 && integer(boardIndex) && integer(firstOpenedTier) && integer(lastOpenedTier) &&
        integer(openedSlotsCount, 1, BOARD_SLOTS_COUNT) &&
        validWindow(boardIndex, firstOpenedTier, lastOpenedTier, stage.targetCoinTier)) {
      const maxTier = getBoardLastTier(boardIndex);
      const slots = readBoard(p.slots, maxTier, openedSlotsCount);
      const checkpoint = readBoard(p.checkpointSlots, maxTier);
      const board = slots ?? checkpoint;
      if (board) {
        this.campaignId = p.campaignId;
        this.stageIndex = p.stageIndex;
        this.playerLevel = stage.playerLevel;
        this.boardIndex = boardIndex;
        this.firstOpenedTier = firstOpenedTier;
        this.lastOpenedTier = lastOpenedTier;
        this.openedSlotsCount = openedSlotsCount;
        this.suspendedSlots = null;
        this.slots = board;
        this.checkpointSlots = slots && checkpoint ? checkpoint : cloneSlots(board);
        const cp = p.checkpoint;
        this.checkpoint = checkpoint && cp && integer(cp.stageIndex, 0, this.stageIndex) &&
          resolveStageData(this.campaignId, cp.stageIndex).playerLevel === this.playerLevel &&
          integer(cp.lastOpenedTier, 1, this.lastOpenedTier) &&
          validWindow(boardIndex, cp.firstOpenedTier, cp.lastOpenedTier, stage.targetCoinTier)
          ? { ...cp } : { stageIndex: this.stageIndex, firstOpenedTier, lastOpenedTier };
        if (!slots) {
          // Recover from a damaged live board without renewing an old lease.
          for (const s of board) s.rentTimeLeft = 0;
          this.stageIndex = this.checkpoint.stageIndex;
          this.firstOpenedTier = this.checkpoint.firstOpenedTier;
          this.lastOpenedTier = this.checkpoint.lastOpenedTier;
        }
        this.syncSlotStatesWithStage(this.getCurrentStage());
        this.reserveBoardIds(this.slots);
        this.reserveBoardIds(this.checkpointSlots);
        this.hardDeal = validHardDeal(p.hardDeal) ? { ...p.hardDeal } : createHardDealState();
        this.simplifier = validSimplifier(p.simplifier) ? { ...p.simplifier } : createCheckpointSimplifierState();
        this.lastDealDifficulty = typeof p.lastDealDifficulty === 'string' && p.lastDealDifficulty.length < 16
          ? p.lastDealDifficulty : '标准';
        restored = true;
      }
    }
    // Unversioned saves carried no board. Preserve purchased openings when
    // rebuilding the stage, without replaying the purchase or any reactions.
    if (!restored) {
      this.startMainCampaign(p.campaignId, p.stageIndex);
      if (integer(openedSlotsCount, this.openedSlotsCount, BOARD_SLOTS_COUNT)) {
        this.openedSlotsCount = openedSlotsCount;
        this.syncSlotStatesWithStage(stage);
        this.saveCheckpoint();
      }
    }
    if (validStreak(p.winStreak)) this.winStreak = { ...p.winStreak };
    this.playGold = integer(p.playGold, 0, PLAY_GOLD_PER_LEVEL) ? p.playGold : 0;
    this.rescued = p.rescued === true;
    this.refilled = p.refilled === true;
    if (integer(p.lossCount)) this.lossCount = p.lossCount;
    if (integer(p.cleanWinsInRow)) this.cleanWinsInRow = p.cleanWinsInRow;
    if (integer(p.dealCountOnLevel)) this.dealCountOnLevel = p.dealCountOnLevel;
    if (integer(p.mergesTotal)) this.mergesTotal = p.mergesTotal;
    this.undoStack = [];
    this.mode = GameMode.MainCampaign;
    this.days.clear();
    if (p.version === 2 && Array.isArray(p.calendarRuns)) {
      for (const day of p.calendarRuns.slice(0, CALENDAR_LEVELS.length)) {
        const slots = unpackDay(day);
        if (!slots) continue;
        this.reserveBoardIds(slots);
        this.days.set(day.day, packDay(day.day, day.moves, day.seconds, slots, day.revived === true));
      }
    }
    this.resumeMainCampaign();
  }
}
