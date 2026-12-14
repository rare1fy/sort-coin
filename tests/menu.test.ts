import { describe, expect, it } from 'vitest';
import { sceneIds } from '../src/audio/scenes';
import { CALENDAR_LEVELS } from '../src/core/data/calendarLevels';
import { PocketSortEngine } from '../src/core/engine';
import { readJournal } from '../src/core/journal';
import { layoutFor } from '../src/present/enamel/layout';
import { Preview } from '../src/preview';
import { drawMenu, menuTab, MenuMotion, type DrawerTab } from '../src/present/menu';

function targets(tab: DrawerTab, lobby = false, page = 0, blend = 1, open = true, gold = 120, gm?: Preview) {
  const layout = layoutFor(320, 568, { left: 0, top: 82, right: 0, bottom: 28 });
  const hits: Array<{ id: string; payload: unknown; x: number; y: number; w: number; h: number }> = [];
  // Capture actual hit registration, including the scale around the panel centre.
  const noop = () => {};
  const c = new Proxy(
    { createLinearGradient: () => ({ addColorStop: noop }) },
    {
      get: (target, key) => Reflect.get(target, key) ?? noop,
    },
  ) as unknown as CanvasRenderingContext2D;
  drawMenu(
    {
      c,
      font: '',
      key: noop,
      text: noop,
      choice: noop,
      sparkle: noop,
      hit: (id, x, y, w, h, payload) => hits.push({ id, x, y, w, h, payload }),
    },
    layout,
    {
      snap: { ...new PocketSortEngine().getSnapshot(), gold },
      journal: readJournal(undefined, 3, new Set()),
      slotOffer: { index: 6, price: 600 },
      journalPage: 0,
      journalReceipt: '',
      day: 1,
      pausedDays: new Map(),
      saveNotice: '',
      gm,
      vibration: true,
      muted: false,
      drawerOpen: open,
      showTitle: lobby,
      calendarPage: page,
      completedCalendars: new Set([1]),
    },
    blend,
    tab,
  );
  return hits;
}

describe('Player menu', () => {
  it('can reverse a switch in flight and stops repainting after a page turn', () => {
    const motion = new MenuMotion();
    const st = { drawerOpen: true, drawerTab: 'settings' as DrawerTab, muted: true, vibration: true, calendarPage: 0 };
    expect(motion.update(st, 0.05)).toBe(true);
    const mid = motion.sound;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    st.muted = false;
    motion.update(st, 0.02);
    expect(motion.sound).toBeGreaterThan(mid);
    expect(motion.update(st, 0.05)).toBe(false);
    st.drawerTab = 'calendar';
    expect(motion.update(st, 0.05)).toBe(true);
    expect(motion.update(st, 0.3)).toBe(false);
    st.calendarPage = 1;
    expect(motion.update(st, 0.05)).toBe(true);
    st.drawerOpen = false;
    expect(motion.update(st, 0.01)).toBe(false);
  });

  it('keeps developer resets behind GM and asks before restarting a live board', () => {
    expect(menuTab('campaign', true, true)).toBe('campaign');
    const home = targets('campaign', true).map((t) => t.id);
    expect(home).toContain('btn_vibe');
    expect(home).toContain('btn_effects');
    expect(home).not.toContain('jump_stage');
    expect(home).not.toContain('pick_campaign');
    expect(targets('retry', true).some((t) => t.id === 'btn_restart')).toBe(false);
    const pause = targets('settings');
    expect(pause.some((t) => t.id === 'go_lobby')).toBe(true);
    expect(pause.some((t) => t.payload === 'retry')).toBe(true);
    expect(pause.some((t) => t.id === 'btn_restart')).toBe(false);
    expect(targets('retry').some((t) => t.id === 'btn_restart')).toBe(true);
  });

  it('keeps all 12 rooms and volume controls reachable through settings on a compact phone', () => {
    for (const lobby of [true, false]) {
      const settings = targets('settings', lobby, 0, 1, true, 120, new Preview());
      expect(settings.some(b => b.id === 'drawer_tab' && b.payload === 'ambience')).toBe(true);
      const entries = targets('ambience', lobby, 0, 1, true, 120, new Preview());
      const scenes = entries.filter(h => h.id === 'btn_scene');
      expect(sceneIds).toHaveLength(12);
      expect(scenes.map(b => b.payload)).toEqual([...sceneIds, 'off']);
      const volumes = entries.filter(h => h.id === 'btn_room_volume');
      expect(volumes.map(b => b.payload)).toEqual([1, 2, 3]);
      expect(entries.find(b => b.id === 'drawer_tab')?.payload).toBe('settings');
      for (const b of [...scenes, ...volumes]) {
        expect(b.y).toBeGreaterThan(82);
        expect(b.y + b.h).toBeLessThan(540);
        expect(b.x).toBeGreaterThan(0);
        expect(b.x + b.w).toBeLessThan(320);
        expect(b.w).toBeGreaterThan(44);
        expect(b.h).toBeGreaterThan(40);
        for (const h of entries.filter(v => v !== b && v.id !== 'drawer_noop' && v.id !== 'close_drawer')) {
          expect(b.y + b.h <= h.y || h.y + h.h <= b.y ||
            b.x + b.w <= h.x + 0.001 || h.x + h.w <= b.x + 0.001).toBe(true);
        }
      }
    }
  });

  it('only registers trial controls in enabled builds, and resource actions only inside a trial', () => {
    const gm = new Preview();
    const visible = (tab: DrawerTab, lobby: boolean) => targets(tab, lobby, 0, 1, true, 120, gm);
    for (const home of [true, false]) {
      expect(visible('settings', home).some(h => h.id === 'gm_open')).toBe(__GM_ENABLED__);
      const first = visible('gm', home);
      expect(first.some(h => h.id === 'gm_gold')).toBe(false);
      expect(first.some(h => h.id === 'gm_copy')).toBe(__GM_ENABLED__);
    }
    const engine = new PocketSortEngine();
    gm.start({ engine, journal: readJournal(undefined, 2, new Set()), dayResult: '', muted: false,
      vibration: true, showTitle: false }, 'fresh');
    const buttons = visible('gm', false).filter(h => h.id.startsWith('gm_'));
    if (!__GM_ENABLED__) return expect(buttons).toHaveLength(0);
    for (const id of ['gm_gold', 'gm_tools', 'gm_no_gold', 'gm_no_tools', 'gm_return', 'gm_fresh', 'gm_jump'])
      expect(buttons.find(h => h.id === id)).toBeDefined();
    buttons.forEach((hit, i) => {
      expect(hit.y).toBeGreaterThan(81);
      expect(hit.y + hit.h).toBeLessThan(541);
      for (const other of buttons.slice(i + 1)) {
        expect(hit.x + hit.w <= other.x || other.x + other.w <= hit.x ||
          hit.y + hit.h <= other.y || other.y + other.h <= hit.y).toBe(true);
      }
    });
  });

  it('opens instructions from settings and returns without restarting a board', () => {
    expect(targets('settings').some((t) => t.payload === 'help')).toBe(true);
    const help = targets('help');
    expect(help.find((t) => t.id === 'drawer_tab')?.payload).toBe('settings');
    expect(help.some((t) => t.id === 'btn_restart')).toBe(false);
  });

  it('does not register controls early or while closing', () => {
    expect(targets('settings', false, 0, 0.4)).toHaveLength(0);
    expect(targets('calendar', true, 0, 0.9, false)).toHaveLength(0);
  });

  it('shows the selected puzzle, reward threshold and affordable purchases as separate actions', () => {
    expect(targets('day', true).find(hit => hit.id === 'enter_day')?.payload).toBe(1);
    expect(targets('journal', true).find(hit => hit.id === 'collect_stamp')?.payload).toBe(3);
    expect(targets('slot').some(hit => hit.id === 'buy_slot')).toBe(false);
    const paid = targets('slot', false, 0, 1, true, 600);
    expect(paid.find(hit => hit.id === 'buy_slot')?.payload).toBe(6);
    for (const tab of ['help', 'tools', 'obstacles'] as const) {
      expect(targets(tab).filter(hit => hit.id === 'help_topic').map(hit => hit.payload))
        .toEqual(['help', 'tools', 'obstacles']);
    }
  });

  it('keeps all calendar targets reachable between the capsule and home indicator', () => {
    const first = targets('calendar', true, 0, 0.75);
    const second = targets('calendar', true, 1);
    const days = [...first, ...second].filter((t) => t.id === 'pick_calendar');
    expect(days.map((t) => t.payload)).toEqual(CALENDAR_LEVELS.map((day) => day.index));
    for (const hit of [...first, ...second]) {
      if (hit.w === 320) continue; // outside tap backdrop
      expect(hit.x).toBeGreaterThan(0);
      expect(hit.x + hit.w).toBeLessThan(320);
      expect(hit.y).toBeGreaterThan(82);
      expect(hit.y + hit.h).toBeLessThan(540);
    }
  });
});
