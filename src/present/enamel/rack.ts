import { rentTarget } from '../../core/boosters';
import { BoosterType, COINS_PER_SLOT_CAPACITY, GameMode, SingleLevelFailType, SlotState, type EngineSnapshot } from '../../core/types';
import type { LayoutMetrics } from '../view2d';

const Hammer = BoosterType.Hammer;
const Shuffle = BoosterType.Shuffle;
const FreeMove = BoosterType.FreeMove;
const RentSlot = BoosterType.RentSlot;
const Reverse = BoosterType.Reverse;
const Undo = BoosterType.Undo;
const main = [Hammer, Shuffle, FreeMove, RentSlot, Reverse] as const;
const calendar = [Undo, Reverse, FreeMove, Hammer, Shuffle] as const;
export const toolsFor = (mode: GameMode) => (mode === GameMode.CalendarSingle ? calendar : main);

// The lid belongs to the slot. Picking up coins or aiming a tool only
// disables the shortcut, without swapping the model or its inscription.
export function rentLidIndex(snap: Pick<EngineSnapshot, 'mode' | 'boosterCounts' | 'slots'>) {
  if (snap.mode !== GameMode.MainCampaign || !(snap.boosterCounts[RentSlot] > 0)) return -1;
  const slot = rentTarget(snap.slots);
  return slot && (slot.state === SlotState.Locked || slot.state === SlotState.RentLocked) ? slot.index : -1;
}

export function quickRentIndex(snap: EngineSnapshot) {
  return snap.selectedSlot === null && snap.activeBooster === BoosterType.None ? rentLidIndex(snap) : -1;
}

export const toolNames: Partial<Record<BoosterType, string>> = {
  [Hammer]: '锤碎',
  [Shuffle]: '洗牌',
  [FreeMove]: '自由移',
  [RentSlot]: '租槽',
  [Reverse]: '反转',
  [Undo]: '撤销',
};

// Centres are in logical screen pixels. The hit region includes both ends
// of the short key travel, so a second tap can always disarm the tool.
export function toolSeat(L: LayoutMetrics, index: number, lift: number, press: number) {
  const s = L.dockCardSize;
  const gap = Math.min(13, Math.max(4, (L.W - 24 - 5 * s) / 4));
  const x = L.W / 2 + (index - 2) * (s + gap);
  const rise = Math.min(s * 0.105, Math.max(0, L.dockY - L.dealCy - 0.56 * L.dealH));
  const y = L.dockY + s / 2 - lift * rise + press * s * 0.045;
  const w = Math.min(s + gap, Math.max(s, 44));
  return { x, y, s, hit: { x: x - w / 2, y: L.dockY - rise, w, h: s + rise + 3 } };
}

// The whole brass key, including its orbit, stays above the phone's safe edge.
export function cupSeat(L: LayoutMetrics, debug: boolean) {
  const h = Math.min(56, L.dockCardSize * 0.86);
  const w = Math.min(L.W * (debug ? 0.53 : 0.77), h * (debug ? 4.25 : 5.65));
  const other = debug ? Math.min(L.W * 0.33, h * 2.8) : 0;
  return {
    x: (L.W - w - (debug ? other + 14 : 0)) / 2, y: L.dockY + (L.dockCardSize - h) / 2,
    w, h, other,
  };
}

export type Goal = { coinTier: number; remaining: number };
export type Dial = 'time' | 'moves' | 'coins' | 'empty';

/** Count sets. Spare wells never need filling. */
export function calendarSets(slots: EngineSnapshot['slots']) {
  let done = 0, left = 0;
  for (const s of slots) {
    if (s.state === SlotState.Completed) done++;
    left += s.coins.length;
  }
  return { done, total: done + left / COINS_PER_SLOT_CAPACITY };
}

export function goalSeat(
  L: LayoutMetrics,
  snap: Pick<EngineSnapshot, 'mode' | 'calendarFailType' | 'goals'>,
  override: Goal[] | null,
  cup = false,
) {
  const after = L.topY + Math.min(L.W * 0.091, (L.trayY - L.topY) * 0.354);
  const y = (after + L.trayY) / 2;
  // Helper tiers are ingredients, not additional win conditions. Only the
  // checkpoint belongs in the campaign socket. QA can still test the full rack.
  const target = snap.goals.find(goal => goal.isRealCheckPoint) ?? snap.goals[0];
  const goals = snap.mode === GameMode.CalendarSingle ? [] : (override ?? (target ? [target] : []));
  const checkpoint = !override && goals.length ? target : undefined;
  const dial: Dial =
    snap.mode === GameMode.CalendarSingle
      ? snap.calendarFailType === SingleLevelFailType.Moves
        ? 'moves'
        : 'time'
      : goals.length
        ? 'coins'
        : 'empty';
  const step = 2.04;
  const width = checkpoint ? 6.28 : goals.length ? Math.max(2.88, goals.length * step + 0.62) : dial === 'empty' ? 3.8 : 5.42;
  const size = Math.min(L.W * 0.134, (L.trayY - after) * 0.765, (L.W * 0.91) / width);
  const items = goals.map((g, i) => {
    const center = (i - (goals.length - 1) / 2) * step;
    return {
      tier: g.coinTier,
      count: Math.max(0, g.remaining),
      center,
      coinX: checkpoint ? -1.39 : center - 0.505,
      textX: checkpoint ? -0.19 : center + 0.443,
    };
  });
  return { dial, width, size, y, items, step, checkpoint, cup };
}
export type GoalSeat = ReturnType<typeof goalSeat>;
