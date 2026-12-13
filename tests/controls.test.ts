import { describe, expect, it, vi } from 'vitest';
import { TableControls, validTargets } from '../src/controls';
import { PocketSortEngine } from '../src/core/engine';
import { SeededDealRandom } from '../src/core/rng';
import { BoosterType as Tool, CoinType, GameMode, SlotState, type GameEvent } from '../src/core/types';
import { layoutFor, seat, slotAt } from '../src/present/enamel/layout';
import { quickRentIndex } from '../src/present/enamel/rack';
import { gripLift, gripPose } from '../src/present/grip';
import { TableView } from '../src/present/view2d';

// Keep the real projection and board picking without creating a WebGL context.
vi.mock('../src/present/enamel/scene', () => ({
  EnamelTable: { create: () => ({ ctx: {}, resize() {} }) },
}));

// Hit rectangles are deliberately simple here. The projection has separate tests.
// x = 40 * slot index; y = 0 board, y = 50 deal, y = 100 toolbar.
function setup() {
  const engine = new PocketSortEngine(new SeededDealRandom(4));
  let snap = engine.getSnapshot();
  let paused = false;
  const events: GameEvent[] = [];
  const sync = () => {
    events.push(...engine.drainEvents());
    snap = engine.getSnapshot();
  };
  const pickBoard: TableView['pickBoard'] = (x, y, s, mode) => {
    if (y === 50) return { kind: 'deal_button' };
    const slotIndex = Math.round(x / 40);
    if (y >= 40 || slotIndex < 0 || slotIndex >= engine.slots.length) return null;
    return {
      kind: 'slot',
      slotIndex,
      coinIdx: mode === 'coin' ? y : undefined,
      isQuickRent: slotIndex === quickRentIndex(s),
    };
  };
  const view = {
    pickBoard,
    hitTest: (x: number, y: number) => (y === 100 ? { id: 'booster', payload: x, x, y, w: 1, h: 1 } : null),
    pressAt: vi.fn(),
    clearPress: vi.fn(),
    dragCoins: vi.fn(),
    dragTool: vi.fn(),
    releaseDrag: vi.fn(),
    setDealHeld: vi.fn(),
  };
  const useTool = vi.fn((type: Tool) => {
    engine.activateBooster(type);
    sync();
  });
  const actions = {
    snapshot: () => snap,
    playing: () =>
      !paused &&
      (engine.mode === GameMode.MainCampaign ? !engine.isNoMoreMoves : engine.calendarStatus === 'playing'),
    sync,
    button: vi.fn(),
    offerSlot: vi.fn(),
    toolReady: () => true,
    useTool,
    pressDeal: vi.fn(),
    deal: vi.fn(),
  };
  const controls = new TableControls(engine, view, actions);
  const send = (type: 'down' | 'move' | 'up' | 'cancel', x: number, y = 0, id = 0) =>
    controls.pointer(type, { x, y, id });
  const tap = (index: number) => {
    send('down', index * 40);
    send('up', index * 40);
  };
  return {
    engine,
    actions,
    controls,
    sync,
    events,
    send,
    tap,
    view,
    pause: () => {
      paused = true;
    },
  };
}

function phoneBoard(width = 427, height = 832) {
  const game = setup();
  const safe = { left: 0, top: 0, right: 0, bottom: 0 };
  const layout = layoutFor(width, height, safe);
  const table = new TableView({} as HTMLCanvasElement);
  table.resize(layout.W, layout.H, 1, safe);
  game.view.pressAt.mockImplementation(table.pressAt.bind(table));
  game.view.pickBoard = table.pickBoard.bind(table);
  return { ...game, layout };
}

describe('Table gestures', () => {
  it('keeps a horizontal drag of a single coin on its row even with an open pocket above', () => {
    const { send, engine, layout, sync, view } = phoneBoard();
    engine.tapSlot(5);
    engine.tapSlot(0);
    engine.tapSlot(1);
    sync();
    const start = seat(layout, 3, 0);
    const end = seat(layout, 0, 0);
    send('down', start.x, start.y);
    send('move', end.x, end.y);
    expect(view.dragCoins).toHaveBeenLastCalledWith(expect.anything(), end.x, end.y, 0, 1);
    send('up', end.x, end.y);
    expect(engine.slots[0].coins).toHaveLength(1);
    expect(engine.slots[5].coins).toHaveLength(0);
  });

  it.each([
    // Calendar 21 also allows a move into the pocket under the finger.
    [14, 3, 6, 1, 144, 460],
    [14, 3, 12, 7, 214, 330],
    [21, 4, 14, 9, 342, 330],
  ])('aims with the lead coin on day %i from %i to %i, not the finger over %i', (day, src, dst, below, x, y) => {
    const { send, engine, sync, view, layout, events } = phoneBoard();
    engine.startCalendarLevel(day);
    sync();
    const origin = layout.slotRects[src];
    const before = engine.slots[below].coins.map((c) => c.uid);
    send('down', origin.x + origin.w / 2, 502);
    const lead = gripPose(layout, x, y, 0, 0, 0);
    expect(slotAt(layout, lead.x, lead.y)).toBe(dst);
    expect(slotAt(layout, x, y)).toBe(below);
    send('move', x, y);
    expect(view.dragCoins).toHaveBeenLastCalledWith(expect.anything(), x, y, dst, 2);
    send('up', x, y);
    expect(events.filter((e) => e.type === 'move')).toMatchObject([{ srcSlot: src, dstSlot: dst }]);
    expect(engine.slots[below].coins.map((c) => c.uid)).toEqual(before);
  });

  it.each([[320, 568], [390, 844], [427, 832], [768, 1024]])(
    'accepts both direct center aiming and the lifted coin across all rows at %i x %i',
    (width, height) => {
      const { engine, view, layout } = phoneBoard(width, height);
      const snap = engine.getSnapshot();
      for (const [index, r] of layout.slotRects.entries()) {
        const x = r.x + r.w / 2;
        for (const y of [r.y + r.h / 2, ...[0.1, 0.5, 0.9].map((t) => r.y + r.h * t + gripLift(layout))]) {
          expect(view.pickBoard(x, y, snap, 'drop')).toMatchObject({ slotIndex: index });
        }
      }
    },
  );

  it('previews and merges the three blue coins when the finger reaches Deal below the middle pocket', () => {
    const { send, engine, sync, actions, view, layout } = phoneBoard();
    for (const index of [5, 0, 1, 1, 2, 3, 2]) engine.tapSlot(index);
    sync();
    expect(engine.slots[2].coins).toHaveLength(7);
    const lead = gripPose(layout, 219, 623, 0, 0, 0);
    expect(slotAt(layout, lead.x, lead.y)).toBe(2);
    expect(view.pickBoard(219, 623, engine.getSnapshot())?.kind).toBe('deal_button');

    send('down', 363, 468);
    send('move', 219, 623);
    expect(view.dragCoins).toHaveBeenLastCalledWith(expect.anything(), 219, 623, 2, 3);
    send('up', 219, 623);
    expect(engine.slots[4].coins).toHaveLength(0);
    expect(engine.slots[2].coins.map((coin) => coin.tier)).toEqual([3]);
    expect(actions.deal).not.toHaveBeenCalled();
  });

  it('returns the coins when released beyond the pocket, even after hovering over it', () => {
    const { send, engine, actions, view, layout } = phoneBoard();
    send('down', 363, 468);
    send('move', 219, 545);
    send('up', layout.dealCx, layout.dealCy);
    expect(view.releaseDrag).toHaveBeenCalledWith(false);
    expect(engine.slots[4].coins).toHaveLength(3);
    expect(actions.deal).not.toHaveBeenCalled();
  });

  it('keeps tap-to-select and tap-to-move, allowing small touch jitter', () => {
    const { send, tap, engine, view } = setup();
    send('down', 0);
    send('move', 4, 3);
    send('up', 5, 2);
    expect(engine.selectedSlot).toBe(0);
    expect(view.dragCoins).not.toHaveBeenCalled();
    tap(0);
    expect(engine.selectedSlot).toBeNull();
    tap(0);
    tap(1);
    expect(engine.mergesTotal).toBe(1);
  });

  it('switches straight to a different colour and lets the second touch initiate a drag', () => {
    const { send, tap, engine, events } = setup();
    tap(0);
    tap(2);
    expect(engine.selectedSlot).toBe(2);
    send('down', 40);
    expect(engine.selectedSlot).toBe(1);
    expect(events.some(e => e.type === 'move' || e.type === 'mistake')).toBe(false);
    send('up', 0);
    expect(engine.mergesTotal).toBe(1);
    expect(engine.slots[2].coins).toHaveLength(4);
    expect(events.filter(e => e.type === 'move')).toMatchObject([{ srcSlot: 1, dstSlot: 0 }]);
  });

  it('allows a free-move selection to change groups in a well before committing a single charge', () => {
    const { send, engine, actions, sync } = setup();
    engine.slots[0].coins[1].tier = 2;
    sync();
    actions.useTool(Tool.FreeMove);
    const count = engine.boosterCounts[Tool.FreeMove];
    send('down', 0, 2);
    send('up', 0, 2);
    expect(engine.selectedRange).toEqual({ start: 2, end: 3 });
    send('down', 0, 1);
    expect(engine.selectedRange).toEqual({ start: 1, end: 1 });
    expect(engine.boosterCounts[Tool.FreeMove]).toBe(count);
    send('up', 40);
    expect(engine.slots[1].coins[6].tier).toBe(2);
    expect(engine.boosterCounts[Tool.FreeMove]).toBe(count - 1);
  });

  it('requires a fresh tap to even offer a purchase and never pays from a board gesture', () => {
    const { tap, send, engine, sync, actions } = setup();
    engine.gold = 1000;
    sync();
    tap(5);
    expect(engine.slots[6].state).toBe(SlotState.Purchaseable);
    tap(0);
    tap(6);
    send('down', 0);
    send('up', 240);
    send('down', 240);
    send('up', 200);
    expect(actions.offerSlot).not.toHaveBeenCalled();
    tap(6);
    expect(actions.offerSlot).toHaveBeenCalledTimes(1);
    expect(actions.offerSlot).toHaveBeenCalledWith(6);
    expect(engine.gold).toBe(1000);
    expect(engine.slots[6].state).toBe(SlotState.Purchaseable);
  });

  it('moves only on matching release, with exactly one merge even when another finger taps', () => {
    const { send, engine, events, view } = setup();
    send('down', 0);
    send('move', 40);
    send('down', 80, 0, 2);
    send('up', 40, 0, 2);
    expect(engine.slots[0].coins).toHaveLength(4);
    expect(engine.canUndo).toBe(false);
    expect(view.dragCoins).toHaveBeenLastCalledWith(expect.anything(), 40, 0, 1, 4);
    send('up', 40);
    send('up', 40);
    expect(view.releaseDrag).toHaveBeenCalledTimes(1);
    expect(view.releaseDrag).toHaveBeenCalledWith(true);
    expect(events.filter((e) => e.type === 'move')).toHaveLength(1);
    expect(engine.mergesTotal).toBe(1);
  });

  it('uses the release position for fast swipes and lets already selected coins be dragged', () => {
    const { tap, send, engine, sync, view, events } = setup();
    engine.slots[1].coins.push(...engine.slots[0].coins.splice(0, 1));
    engine.slots[0].coins.push({ ...engine.slots[0].coins[0], uid: 999 });
    const ids = engine.slots[0].coins.map((c) => c.uid);
    sync();
    tap(0);
    send('down', 0);
    send('up', 40);
    expect(view.dragCoins).toHaveBeenLastCalledWith(expect.anything(), 40, 0, 1, 3);
    expect(events.find((e) => e.type === 'move')).toMatchObject({ movedUids: ids.slice(1) });
    expect(engine.slots[0].coins.map((c) => c.uid)).toEqual(ids.slice(0, 1));
  });

  it.each([0, 2, 5, 6, 7, -1])('returns coins safely on an invalid drop at slot %i', (index) => {
    const { send, engine, view, actions } = setup();
    const gold = engine.gold;
    send('down', 0);
    send('move', 40);
    send('up', index * 40);
    expect(view.releaseDrag).toHaveBeenCalledWith(false);
    expect(engine.selectedSlot).toBeNull();
    expect(engine.slots[0].coins).toHaveLength(4);
    expect(engine.canUndo).toBe(false);
    expect(engine.gold).toBe(gold);
    expect(engine.slots[5].state).toBe(SlotState.Free);
    expect(actions.useTool).not.toHaveBeenCalled();
  });

  it('reserves the hourglass for a fresh tap after a rejected drop or a deselection', () => {
    const { send, engine, tap, actions } = setup();
    const remaining = engine.boosterCounts[Tool.RentSlot];
    send('down', 0);
    send('move', 6 * 40);
    send('up', 6 * 40);
    tap(0);
    tap(6);
    expect(engine.selectedSlot).toBeNull();
    expect(actions.useTool).not.toHaveBeenCalled();
    expect(engine.boosterCounts[Tool.RentSlot]).toBe(remaining);
    tap(6);
    expect(actions.useTool).toHaveBeenCalledTimes(1);
    expect(actions.useTool).toHaveBeenCalledWith(Tool.RentSlot);
    expect(engine.boosterCounts[Tool.RentSlot]).toBe(remaining - 1);
  });

  it('keeps the free move armed on cancel, then takes the picked middle group once', () => {
    const { send, engine, actions, sync } = setup();
    engine.slots[0].coins[1].tier = 2;
    sync();
    actions.useTool(Tool.FreeMove);
    const count = engine.boosterCounts[Tool.FreeMove];
    send('down', 0, 1);
    expect(engine.selectedRange).toEqual({ start: 1, end: 1 });
    send('move', 40);
    send('cancel', 40);
    send('up', 40);
    expect(engine.activeBooster).toBe(Tool.FreeMove);
    expect(engine.boosterCounts[Tool.FreeMove]).toBe(count);
    send('down', 0, 1);
    send('up', 40);
    expect(engine.slots[0].coins.map((c) => c.tier)).toEqual([1, 1, 1]);
    expect(engine.slots[1].coins[6].tier).toBe(2);
    expect(engine.boosterCounts[Tool.FreeMove]).toBe(count - 1);
  });

  it('advertises zero capacity for tied groups that cannot fit', () => {
    const { send, engine, sync, view } = setup();
    for (const c of engine.slots[0].coins) c.type = CoinType.Tied;
    engine.slots[1].coins.push({ ...engine.slots[1].coins[0], uid: 999 });
    sync();
    send('down', 0);
    expect(validTargets(engine, engine.getSnapshot()).has(1)).toBe(false);
    send('move', 40);
    expect(view.dragCoins).toHaveBeenLastCalledWith(expect.anything(), 40, 0, 1, 0);
    send('up', 40);
    expect(engine.canUndo).toBe(false);
  });

  it('prevents a drop after timeout, an interrupted press, or a pause', () => {
    const { send, engine, sync, events, pause } = setup();
    engine.startCalendarLevel(1);
    sync();
    send('down', 0);
    send('move', 40);
    engine.tick(90);
    sync();
    send('up', 40);
    expect(engine.calendarStatus).toBe('lost_time');
    engine.startMainCampaign();
    sync();
    send('down', 0);
    send('move', 40);
    pause();
    send('up', 40);
    expect(events.some((e) => e.type === 'move')).toBe(false);
  });

  it('rechecks the lease on drop, without opening a paid or locked slot', () => {
    const { send, engine, sync, actions } = setup();
    actions.useTool(Tool.RentSlot);
    send('down', 0);
    send('move', 240);
    engine.tick(61);
    sync();
    send('up', 240);
    expect(actions.useTool).toHaveBeenCalledTimes(1);
    expect(engine.slots[6].state).toBe(SlotState.Locked);
    expect(engine.canUndo).toBe(false);
  });
});

describe('Tray buttons', () => {
  it('targets the lifted hammer, not a different stack under the finger', () => {
    const { send, engine, sync, view, layout, events } = phoneBoard();
    engine.startCalendarLevel(14);
    sync();
    const r = layout.slotRects[6];
    const x = r.x + r.w / 2;
    const y = r.y + r.h * 0.8 + gripLift(layout);
    expect(slotAt(layout, x, y)).toBe(1);
    send('down', Tool.Hammer, 100);
    send('move', x, y);
    expect(view.dragTool).toHaveBeenLastCalledWith(Tool.Hammer, x, y, 6, true);
    send('up', x, y);
    expect(events.find(e => e.type === 'booster_used')).toMatchObject({ booster: Tool.Hammer, slotIndex: 6 });
  });

  it.each([Tool.Hammer, Tool.Reverse])('drags stocked tool %i directly onto a valid stack', (tool) => {
    const { send, engine, sync, view, actions } = setup();
    engine.slots[0].coins[0].tier = 2;
    sync();
    const count = engine.boosterCounts[tool];
    send('down', tool, 100);
    send('move', 0);
    expect(view.dragTool).toHaveBeenLastCalledWith(tool, 0, 0, 0, true);
    expect(engine.boosterCounts[tool]).toBe(count);
    send('up', 0);
    expect(view.releaseDrag).toHaveBeenCalledWith(true);
    expect(engine.boosterCounts[tool]).toBe(count - 1);
    expect(engine.activeBooster).toBe(Tool.None);
    expect(actions.button).not.toHaveBeenCalled();
  });

  it('does not arm or purchase a tool dragged away from its button', () => {
    const { send, engine, sync, actions, view } = setup();
    const gold = engine.gold;
    send('down', Tool.Hammer, 100);
    send('up', 280);
    expect(view.releaseDrag).toHaveBeenCalledWith(false);
    engine.boosterCounts[Tool.Hammer] = 0;
    sync();
    send('down', Tool.Hammer, 100);
    send('up', 0);
    expect(actions.button).not.toHaveBeenCalled();
    expect(engine.gold).toBe(gold);
    expect(engine.activeBooster).toBe(Tool.None);
  });

  it('cancels immediate actions that leave the button or lose pointer ownership', () => {
    const { send, actions, view, controls } = setup();
    send('down', Tool.Shuffle, 100);
    send('move', Tool.RentSlot, 100);
    send('up', Tool.Shuffle, 100);
    send('down', 40, 50);
    send('move', 40);
    send('up', 40, 50);
    send('down', 40, 50);
    controls.cancel();
    send('up', 40, 50);
    expect(actions.button).not.toHaveBeenCalled();
    expect(actions.deal).not.toHaveBeenCalled();
    expect(view.setDealHeld).toHaveBeenLastCalledWith(false);
    send('down', Tool.Shuffle, 100);
    send('up', Tool.Shuffle, 100);
    expect(actions.button).toHaveBeenCalledTimes(1);
  });
});
