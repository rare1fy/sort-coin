// Core data structures & exact enum IDs verified from Pocket Sort: Coin Puzzle (`libil2cpp.so` + StaticData).

export const enum CoinType {
  None = 0,
  Default = 1,
  Rainbow = 2,
  Hidden = 3,
  Tied = 4,
  Frozen = 5,
  Boxed = 6,
  CageKey = 7,
  Puzzle = 8,
  TrunkPart = 9,
}

export const enum SlotState {
  None = 0,
  Locked = 10,
  Opened = 20,
  Free = 30,
  Purchaseable = 40,
  RentLocked = 50,
  RentOpened = 60,
  Completed = 100,
}

export const enum CoverType {
  None = 0,
  Curtain = 1,
  Cage = 2,
}

export const enum FeatureType {
  None = 0,
  RainbowCoins = 10,
  HiddenCoins = 20,
  TiedCoins = 30,
  FrozenCoins = 40,
  BoxCoins = 50,
  Curtain = 60,
  Cage = 70,
  Puzzle = 80,
  Trunk = 90,
  SlotTag = 95,
  BoosterShuffle = 100,
  BoosterHammer = 110,
  BoosterUndo = 115,
  BoosterFreeMove = 120,
  BoosterReverse = 125,
  RentSlot = 130,
  BoosterFreeCash = 140,
  WinStreak = 500,
}

export const enum BoosterType {
  None = 0,
  Shuffle = 10,
  Hammer = 20,
  Undo = 25,
  FreeMove = 30,
  Reverse = 35,
  RentSlot = 40,
}

export const enum GameMode {
  MainCampaign = 10,
  CalendarSingle = 20,
}

export const enum SingleLevelFailType {
  None = 0,
  Time = 10,
  Moves = 20,
}

export const enum WinStreakRewardType {
  None = 0,
  SoftCurrency = 10,
  HighTierCoin = 20,
  RainbowCoin = 30,
}

export const BOARD_SLOTS_COUNT = 15;
export const SLOTS_PER_LINE = 5;
export const COINS_PER_SLOT_CAPACITY = 10;

export interface CoinEntity {
  uid: number;
  type: CoinType;
  tier: number;
  groupId: number;
  /** Remaining hit stages for Frozen(5) or Boxed(6) coins (mirrors StagedGroup) */
  stage: number;
  /** Max stages when spawned */
  maxStage: number;
}

export interface CoverData {
  id: number;
  type: CoverType;
  slotIndex: number;
  startIndex: number;
  coinsCount: number;
  /** For Curtain: tier required to decrement curtain stage */
  targetTier: number;
  /** For Curtain: remaining merges required */
  stage: number;
  maxStage: number;
  /** For Cage: slot index holding the matching CageKey */
  keySlotIndex: number;
  /** For Cage: coin index inside keySlotIndex */
  keyCoinIndex: number;
}

export interface SlotTagData {
  slotIndex: number;
  coinTier: number;
}

export interface SlotModel {
  index: number;
  state: SlotState;
  price: number;
  openAtPlayerLevel: number;
  coins: CoinEntity[];
  /** Active Curtain or Cage covers inside this slot */
  covers: CoverData[];
  /** Exclusive tier collar tag if present */
  slotTag: SlotTagData | null;
  /** Rent timer left (seconds) if state === RentOpened */
  rentTimeLeft: number;
}

export interface CoinRange {
  start: number;
  end: number; // inclusive
}

export interface LevelGoalView {
  coinTier: number;
  targetCount: number;
  currentCount: number;
  remaining: number;
  isRealCheckPoint: boolean;
  achieved: boolean;
}

export interface MoveHintResult {
  kind: 'move' | 'deal' | 'none';
  sourceSlot: number;
  targetSlot: number;
}

export interface UndoRecord {
  slots: SlotModel[];
  movesLeft: number;
  selectedSlot: number | null;
  selectedRange: CoinRange | null;
}

export type GameEvent =
  | { type: 'select'; slotIndex: number; range: CoinRange }
  | { type: 'deselect'; slotIndex: number }
  | { type: 'mistake'; slotIndex: number; reason: string }
  | {
      type: 'move';
      srcSlot: number;
      dstSlot: number;
      movedUids: number[];
      isGroup: boolean;
      srcStartIdx: number;
      dstStartIdx: number;
    }
  | { type: 'reveal_hidden'; slotIndex: number; uids: number[] }
  | { type: 'rainbow_resolve'; slotIndex: number; uids: number[]; resolvedTier: number }
  | {
      type: 'merge';
      slotIndex: number;
      fromTier: number;
      toTier: number;
      spawnedCount: number;
      isNewTier: boolean;
      removedUids: number[];
      spawnedUids: number[];
    }
  | { type: 'slot_complete'; slotIndex: number; tier: number; removedUids: number[] }
  | {
      type: 'deal';
      dealtSlots: Array<{ slotIndex: number; addedUids: number[]; mechanic?: FeatureType }>;
      isHardDeal: boolean;
    }
  | { type: 'mechanic_hit'; kind: 'ice' | 'box' | 'rope' | 'cage' | 'curtain' | 'trunk' | 'puzzle' | 'tag'; slotIndex: number; broken: boolean }
  | { type: 'slot_unlocked'; slotIndex: number; auto: boolean }
  | { type: 'level_up'; newLevel: number; levelsGained: number; rewardGold: number }
  | { type: 'board_change'; newBoardIndex: number; firstTier: number; lastTier: number }
  | { type: 'win_streak_reward'; rewardType: WinStreakRewardType; amount: number; tier?: number }
  | { type: 'booster_used'; booster: BoosterType; slotIndex?: number }
  | { type: 'calendar_win'; levelIndex: number; firstClear: boolean; rewardGold: number }
  | { type: 'calendar_fail'; reason: 'time' | 'moves' }
  | { type: 'no_more_moves' }
  | { type: 'checkpoint_simplified'; simplifiedSlots: number[] };

export interface WinStreakState {
  level: number; // 0..3
  presetIndex: number;
  rewardIndex: number;
  mergesCount: number;
  firstRewardTaken: boolean;
  vaultGold: number;
}

export interface EngineSnapshot {
  mode: GameMode;
  campaignId: string;
  stageIndex: number;
  playerLevel: number;
  boardIndex: number;
  firstOpenedTier: number;
  lastOpenedTier: number;
  gold: number;
  slots: SlotModel[];
  selectedSlot: number | null;
  selectedRange: CoinRange | null;
  activeBooster: BoosterType;
  boosterCounts: Record<BoosterType, number>;
  goals: LevelGoalView[];
  winStreak: WinStreakState;
  isNextDealHard: boolean;
  mixedDeals: boolean;
  dealCountOnLevel: number;
  lossCount: number;
  cleanWinsInRow: number;
  boardFullness: number;
  canDeal: boolean;
  canUndo: boolean;
  isNoMoreMoves: boolean;
  canRentToContinue: boolean;
  canRefill: boolean;
  // Calendar single-level fields
  calendarIndex: number;
  calendarRevived: boolean;
  calendarFailType: SingleLevelFailType;
  movesLeft: number;
  timeLeft: number;
  calendarStatus: 'playing' | 'won' | 'lost_time' | 'lost_moves';
  // Progress & stats
  mergesTotal: number;
  lastDealDifficulty: string;
}
