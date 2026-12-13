import { boosterBlock, validBoosterTarget, validMoveSpace } from './core/boosters';
import type { PocketSortEngine } from './core/engine';
import { isCoinAllowedInSlot, isSlotActive } from './core/slotRules';
import {
  BoosterType,
  COINS_PER_SLOT_CAPACITY,
  type CoinRange,
  type EngineSnapshot,
  SlotState,
} from './core/types';
import type { HitRegion2D, TableView } from './present/view2d';

// Logical canvas pixels, independent of the render buffer's device scale.
const DRAG_SLOP = 8;

export function dropCapacity(engine: PocketSortEngine, snap: EngineSnapshot, index: number): number {
  const range = snap.selectedRange;
  const dst = snap.slots[index];
  if (snap.selectedSlot === null || !range || !dst) return 0;
  const src = snap.slots[snap.selectedSlot];
  const free = snap.activeBooster === BoosterType.FreeMove;
  if (!src || !validMoveSpace(src, range, dst, free)) return 0;
  const edge = src.coins[range.end];
  if (!free && (!isCoinAllowedInSlot(dst, edge.type, edge.tier) || !engine.isTargetSlotSuitable(dst, edge)))
    return 0;
  return Math.min(range.end - range.start + 1, COINS_PER_SLOT_CAPACITY - dst.coins.length);
}

export function validTargets(engine: PocketSortEngine, snap: EngineSnapshot): Set<number> {
  const out = new Set<number>();
  for (const s of snap.slots) {
    if (
      snap.selectedRange
        ? dropCapacity(engine, snap, s.index) > 0
        : validBoosterTarget(snap.activeBooster, s, snap.slots)
    ) {
      out.add(s.index);
    }
  }
  return out;
}

type InputView = Pick<
  TableView,
  'hitTest' | 'pickBoard' | 'dragCoins' | 'dragTool' | 'releaseDrag' | 'pressAt' | 'clearPress' | 'setDealHeld'
>;
type Point = { id: number; x: number; y: number };
type Press =
  | { kind: 'button'; hit: HitRegion2D; tool?: BoosterType }
  | { kind: 'deal' }
  | { kind: 'blank' }
  | { kind: 'slot'; index: number; state: SlotState; coin?: number; quick?: boolean }
  | { kind: 'coins'; index: number; range: CoinRange; fresh: boolean };

interface InputActions {
  snapshot(): EngineSnapshot;
  playing(): boolean;
  sync(): void;
  button(hit: HitRegion2D): void;
  offerSlot(index: number): void;
  toolReady(type: BoosterType): boolean;
  useTool(type: BoosterType): void;
  pressDeal(): void;
  deal(): void;
}

/** Only the owning pointer can finish a press. No board mutations during move events. */
export class TableControls {
  private owner: Point | null = null;
  private press: Press | null = null;
  private dragging = false;

  constructor(
    private engine: PocketSortEngine,
    private view: InputView,
    private actions: InputActions,
  ) {}

  get busy() {
    return this.owner !== null;
  }

  pointer(type: 'down' | 'move' | 'up' | 'cancel', p: Point): void {
    if (type === 'down') {
      if (this.owner || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      this.owner = { x: p.x, y: p.y, id: p.id };
      this.press = this.begin(p);
      return;
    }
    if (!this.owner || this.owner.id !== p.id) return;
    if (type === 'cancel' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      this.cancel();
      return;
    }
    const press = this.press;
    if (!press) {
      if (type === 'up') this.reset();
      return;
    }

    const snap = this.actions.snapshot();
    if (
      (press.kind !== 'button' && !this.actions.playing()) ||
      (press.kind === 'coins' && (snap.selectedRange !== press.range || snap.selectedSlot !== press.index))
    ) {
      this.cancel();
      return;
    }

    const moved = this.dragging || Math.hypot(p.x - this.owner.x, p.y - this.owner.y) >= DRAG_SLOP;
    const tool = press.kind === 'button' ? press.tool : undefined;
    if (moved && (press.kind === 'coins' || tool)) {
      if (!this.actions.playing()) {
        this.cancel();
        return;
      }
      if (!this.dragging) this.view.clearPress();
      this.dragging = true;
      // Both the tool head and the leading coin are lifted above the finger.
      // Aim from the visible object, including when crossing into another row.
      const over = this.view.hitTest(p.x, p.y) ? null : this.view.pickBoard(p.x, p.y, snap, 'drop');
      const hover = over?.kind === 'slot' ? over.slotIndex : -1;
      let valid: boolean;
      if (tool) {
        valid = hover >= 0 && snap.boosterCounts[tool] > 0 && validBoosterTarget(tool, snap.slots[hover]);
        this.view.dragTool(tool, p.x, p.y, hover, valid);
      } else {
        const n = dropCapacity(this.engine, snap, hover);
        valid = n > 0;
        this.view.dragCoins(snap, p.x, p.y, hover, n);
      }
      if (type === 'up') {
        if (!valid) {
          this.cancel();
          return;
        }
        // The view captures the release pose before tapSlot can merge or remove the moving UIDs.
        this.view.releaseDrag(true);
        this.reset();
        if (!tool || this.engine.activeBooster === tool || this.engine.activateBooster(tool)) {
          this.engine.tapSlot(hover);
        }
        this.actions.sync();
      }
      return;
    }

    if (press.kind === 'coins') {
      if (type === 'up') {
        this.reset();
        // A tap selects once. Pressing the selected stack again only toggles it on release.
        if (!press.fresh) this.tap(press.index);
      }
      return;
    }

    const hit = this.view.hitTest(p.x, p.y);
    if (press.kind === 'button') {
      if (hit?.id !== press.hit.id || hit.payload !== press.hit.payload) {
        this.cancel();
      } else if (type === 'up') {
        this.reset();
        this.actions.button(hit);
      }
      return;
    }

    const picked = hit ? null : this.view.pickBoard(p.x, p.y, snap);
    const inside =
      !hit &&
      (press.kind === 'deal'
        ? picked?.kind === 'deal_button'
        : press.kind === 'blank'
          ? !picked
          : picked?.kind === 'slot' &&
            picked.slotIndex === press.index &&
            picked.isQuickRent === press.quick &&
            snap.slots[press.index].state === press.state);
    if (!inside) {
      this.cancel();
      return;
    }
    if (type !== 'up') return;
    this.reset();
    if (press.kind === 'deal') {
      if (snap.activeBooster !== BoosterType.None) this.actions.useTool(BoosterType.None);
      else this.actions.deal();
    } else if (press.kind === 'blank' || (snap.selectedSlot !== null && !isSlotActive(snap.slots[press.index]))) {
      if (snap.selectedSlot !== null) this.tap(snap.selectedSlot);
    } else if (press.quick) this.actions.useTool(BoosterType.RentSlot);
    else if (press.state === SlotState.Purchaseable && snap.activeBooster === BoosterType.None) {
      this.actions.offerSlot(press.index);
    } else this.tap(press.index, press.coin);
  }

  private begin(p: Point): Press | null {
    const hit = this.view.hitTest(p.x, p.y);
    this.view.pressAt(p.x, p.y);
    const snap = this.actions.snapshot();
    if (hit) {
      const tool = hit.id === 'booster' ? (hit.payload as BoosterType) : BoosterType.None;
      if (
        (tool === BoosterType.Hammer || tool === BoosterType.Reverse) &&
        this.actions.playing() &&
        snap.boosterCounts[tool] > 0 &&
        this.actions.toolReady(tool) &&
        !boosterBlock(snap, tool)
      ) {
        return { kind: 'button', hit, tool };
      }
      return { kind: 'button', hit };
    }
    if (!this.actions.playing()) return null;
    const pick = this.view.pickBoard(p.x, p.y, snap, snap.activeBooster === BoosterType.FreeMove ? 'coin' : 'slot');
    if (!pick) return { kind: 'blank' };
    if (pick.kind === 'deal_button') {
      if (snap.activeBooster === BoosterType.None) {
        this.view.setDealHeld(true);
        this.actions.pressDeal();
      }
      return { kind: 'deal' };
    }
    const index = pick.slotIndex;
    const slot = snap.slots[index];
    const selected = snap.selectedSlot;
    const free = snap.activeBooster === BoosterType.FreeMove;
    if ((snap.activeBooster === BoosterType.None || free) && isSlotActive(slot) && slot.coins.length) {
      // An incompatible colour can't be a destination. Pick it up immediately
      // so a new drag can start without an error, extra tap, or spent turn.
      // With Free Move, only retarget a different group in the same well.
      const change = free
        ? selected === index && pick.coinIdx !== undefined && snap.selectedRange !== null &&
          (pick.coinIdx < snap.selectedRange.start || pick.coinIdx > snap.selectedRange.end)
        : selected !== null && selected !== index && !dropCapacity(this.engine, snap, index);
      if (selected === null || selected === index || change) {
        const fresh = selected === null || change;
        if (change && selected !== null) this.engine.tapSlot(selected);
        if (fresh) this.tap(index, pick.coinIdx);
        const range = this.actions.snapshot().selectedRange;
        return range ? { kind: 'coins', index, range, fresh } : null;
      }
    }
    return { kind: 'slot', index, state: slot.state, coin: pick.coinIdx, quick: pick.isQuickRent };
  }

  private tap(index: number, coin?: number): void {
    this.engine.tapSlot(index, coin);
    this.actions.sync();
  }

  private reset(): void {
    if (this.press?.kind === 'deal') this.view.setDealHeld(false);
    this.view.clearPress();
    this.owner = this.press = null;
    this.dragging = false;
  }

  cancel(): void {
    if (!this.owner) return;
    const press = this.press;
    const deselect =
      press?.kind === 'coins' &&
      (this.dragging || press.fresh) &&
      this.engine.selectedRange === press.range &&
      this.engine.selectedSlot === press.index;
    if (this.dragging) this.view.releaseDrag(false);
    this.reset();
    if (deselect) this.tap(press.index);
  }
}
