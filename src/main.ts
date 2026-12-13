// Enamel coin table: shared campaign, audio, controls and persistence.
import { MintAudio } from './audio/sfx';
import { CALENDAR_LEVELS } from './core/data/calendarLevels';
import { GAME_CONFIG } from './core/data/configData';
import { PocketSortEngine, type SerializedProgress } from './core/engine';
import { boosterBlock, boosterPrice } from './core/boosters';
import { TableControls, validTargets } from './controls';
import {
  BoosterType,
  SlotState,
  type EngineSnapshot,
  GameMode,
  WinStreakRewardType,
  type GameEvent,
  type MoveHintResult,
} from './core/types';
import { G, HAS_DOM, initPlatform, VIBE } from './platform/index';
import { createRewardedVideo } from './platform/rewarded';
import { toolNames } from './present/enamel/rack';
import { calendarsPerPage, GM, type DrawerTab } from './present/menu';
import { TableView, type HitRegion2D, type ToastBanner, type VideoStatus } from './present/view2d';

const SAVE_KEY = 'pocket_sort_mint_v1';

interface StoredSave {
  muted: boolean;
  vibration: boolean;
  progress: SerializedProgress;
}

function bootstrap(): void {
  const plat = initPlatform();
  const audio = new MintAudio();
  const engine = new PocketSortEngine();
  const playVideo = createRewardedVideo(plat.name);
  let videoStatus: VideoStatus = playVideo ? 'ready' : 'off';

  let showTitle = true;
  let drawerOpen = false;
  let drawerTab: DrawerTab = 'settings';
  let calendarPage = 0;
  let preview = GM;

  // Load saved progress
  try {
    const raw = plat.readStore(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSave>;
      if (typeof parsed.muted === 'boolean') audio.muted = parsed.muted;
      if (typeof parsed.vibration === 'boolean') VIBE.on = parsed.vibration;
      if (parsed.progress) engine.importProgress(parsed.progress);
    }
  } catch {
    /* ignore corrupt save */
  }

  // URL parameter overrides (?play=1, ?mode=calendar&cal=10, ?campaign=full&stage=44)
  if (HAS_DOM && typeof location !== 'undefined') {
    const qs = new URLSearchParams(location.search);
    if (qs.get('play') === '1') showTitle = false;
    const modeParam = qs.get('mode');
    const calParam = qs.get('cal');
    const campParam = qs.get('campaign');
    const stageParam = qs.get('stage');

    if (modeParam === 'calendar' || calParam !== null) {
      preview = true;
      const idx = Math.max(1, Math.min(CALENDAR_LEVELS.length, parseInt(calParam || '1', 10) || 1));
      engine.startCalendarLevel(idx);
      showTitle = false;
    } else if (campParam || stageParam !== null) {
      preview = true;
      const cid = campParam || engine.campaignId;
      const stg = Math.max(0, parseInt(stageParam || '0', 10) || 0);
      engine.startMainCampaign(cid, stg);
      showTitle = false;
    }
  }

  const persist = () => {
    // Preview links, QA board jumps and GM sessions never replace the player's save.
    if (preview) return;
    try {
      const data: StoredSave = {
        muted: audio.muted,
        vibration: VIBE.on,
        progress: engine.exportProgress(),
      };
      plat.writeStore(SAVE_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  };

  const view = new TableView(plat.canvas);

  // Wake real rounded Chinese webfont immediately for crisp Canvas2D & stamped coin numerals
  if (HAS_DOM && typeof document !== 'undefined' && document.fonts) {
    Promise.allSettled([
      document.fonts.load('500 16px MintRounded'),
      document.fonts.load('700 18px MintRounded'),
      document.fonts.load('800 22px MintRounded'),
      document.fonts.load('900 28px MintRounded'),
      document.fonts.ready,
    ]);
  }

  let cssW = plat.width();
  let cssH = plat.height();
  view.resize(cssW, cssH, plat.dpr(), plat.safeArea());

  // Live toast, idle hint, and tactile plunger press state
  let toast: (ToastBanner & { timer: number; dur: number }) | null = null;
  let activeHint: MoveHintResult | null = null;
  let idleTime = 0;
  let dealKeyDown = false;
  let purchase: BoosterType = BoosterType.None;
  let current: EngineSnapshot;
  let lease: EngineSnapshot['slots'][number] | undefined;
  let lastTool = BoosterType.None,
    lastUse = -Infinity;

  const showToast = (text: string, subText?: string, color = '#ffe878', dur = 2.0) => {
    toast = { text, subText, color, alpha: 1, yOff: 0, age: 0, timer: 0, dur };
  };

  let lastMerge = -Infinity;
  view.onImpact = (kind: 'land' | 'merge', value: number) => {
    if (showTitle) return;
    if (kind === 'land') {
      audio.playMove(value);
      plat.vibrate('light');
    } else {
      // A shuffle can produce many simultaneous waves. One sound covers the chord.
      const now = plat.now();
      if (now - lastMerge < 100) return;
      lastMerge = now;
      audio.playMerge(value, current.mode === GameMode.CalendarSingle || value === current.lastOpenedTier);
      plat.vibrate('medium');
    }
  };

  let promotion = '';
  let rewardGold = 0;
  view.onFinale = (kind) => {
    if (showTitle) return;
    if (kind === 'fail') audio.playError();
    else audio.playVictory();
    plat.vibrate('heavy');
    if (kind === 'level') {
      showToast(
        promotion || '进入第 ' + current.playerLevel + ' 关',
        current.mixedDeals ? '发币会混色，先留空槽' : rewardGold ? '已保存进度   +' + rewardGold + ' 金币' : undefined,
        '#ffe278',
        1.85,
      );
    } else toast = null;
    rewardGold = 0;
    promotion = '';
  };

  const handleEngineEvents = (events: GameEvent[]) => {
    for (const ev of events) {
      if (ev.type === 'select') {
        audio.playSelect(ev.range.end - ev.range.start + 1);
        plat.vibrate('light');
      } else if (ev.type === 'deselect') {
        audio.playDeselect();
      } else if (ev.type === 'merge') {
        if (ev.isNewTier) {
          showToast('合成了 ' + ev.toTier + ' 号新币', undefined, '#ffe578', 1.45);
        }
      } else if (ev.type === 'deal') {
        audio.playDeal(ev.dealtSlots.length);
        plat.vibrate('light');
        if (ev.isHardDeal) {
          showToast('这次多发了几枚，先凑齐同色币', undefined, '#ffcd8e', 1.65);
        }
      } else if (ev.type === 'mechanic_hit') {
        audio.playMechanicBreak(ev.kind);
        if (ev.broken) plat.vibrate('medium');
      } else if (ev.type === 'slot_unlocked') {
        audio.playSlotUnlock();
        plat.vibrate('medium');
        if (!ev.auto) showToast('新币槽已开启', undefined, '#a2ffc9', 1.25);
      } else if (ev.type === 'level_up') {
        promotion = '进入第 ' + ev.newLevel + ' 关';
        rewardGold += ev.rewardGold;
      } else if (ev.type === 'board_change') {
        promotion = '解锁第 ' + (ev.newBoardIndex + 1) + ' 个币盘';
        rewardGold += 350;
      } else if (ev.type === 'win_streak_reward') {
        audio.playSlotUnlock();
        const desc =
          ev.rewardType === WinStreakRewardType.RainbowCoin
            ? '获得 1 枚彩虹币'
            : ev.rewardType === WinStreakRewardType.HighTierCoin
              ? `获得 1 枚 ${ev.tier ?? ''} 号币`
              : `获得 ${ev.amount} 金币`;
        showToast('连胜奖励', desc, '#ffe478', 2.2);
      } else if (ev.type === 'booster_used') {
        const map: Partial<Record<BoosterType, 'shuffle' | 'hammer' | 'freemove' | 'reverse' | 'undo' | 'rent'>> = {
          [BoosterType.Shuffle]: 'shuffle',
          [BoosterType.Hammer]: 'hammer',
          [BoosterType.FreeMove]: 'freemove',
          [BoosterType.Reverse]: 'reverse',
          [BoosterType.Undo]: 'undo',
          [BoosterType.RentSlot]: 'rent',
        };
        audio.playBooster(map[ev.booster] ?? 'shuffle');
        lastTool = ev.booster;
        lastUse = plat.now();
        plat.vibrate('medium');
      } else if (ev.type === 'calendar_win' || ev.type === 'calendar_fail' || ev.type === 'no_more_moves') {
        toast = null;
        videoStatus = playVideo ? 'ready' : 'off';
      } else if (ev.type === 'mistake') {
        audio.playError();
        if (ev.reason === 'no_space_to_deal') showToast('币槽已满，先挪出空位', undefined, '#ffd085', 1.3);
        else if (ev.reason === 'not_enough_gold')
          showToast('金币不足，合成硬币可以赚取金币', undefined, '#ffd085', 1.4);
        else if (ev.reason === 'blocked_edge') showToast('先解开最前面的障碍', undefined, '#ffd085', 1.25);
        else if (engine.activeBooster !== BoosterType.None) {
          const reasons: Record<string, string> = {
            hammer_incomplete: '剩余同色币不足 10 枚',
            hidden_uncovered: '隐藏币还不能移动',
            group_no_space: '目标槽放不下整组硬币',
            cage_deadlock: '牢笼和钥匙不能放在同一槽',
            full: '这个槽已满',
            reverse_uniform: '只能反转不同币值的组合',
          };
          showToast(reasons[ev.reason] ?? '请点选亮起的币槽', undefined, '#ffd085', 1.2);
        }
        plat.vibrate('light');
      } else if (ev.type === 'checkpoint_simplified') {
        showToast('已帮你腾出一些空间', '这次从更轻松的盘面开始', '#a2ffc9', 1.75);
      }
    }
  };

  const syncAll = (events = engine.drainEvents()) => {
    if (!current || current.slots !== engine.slots || current.mode !== engine.mode || showTitle) {
      lastTool = BoosterType.None;
      toast = null;
      idleTime = 0;
      promotion = '';
      rewardGold = 0;
    }
    current = engine.getSnapshot();
    lease = current.slots.find((s) => s.state === SlotState.RentOpened);
    handleEngineEvents(events);
    view.setValidTargetSlots(validTargets(engine, current));
    view.sync(current, events);
    if (events.length > 0 || current.activeBooster !== BoosterType.None || activeHint) {
      idleTime = 0;
      activeHint = null;
      view.setHintSlots(null);
      if (events.some((e) => e.type !== 'select' && e.type !== 'deselect' && e.type !== 'mistake')) persist();
    }
  };

  const toolReady = (type: BoosterType) => type !== lastTool || plat.now() - lastUse >= 280;
  const useTool = (type: BoosterType, confirmed = false) => {
    if (type !== BoosterType.None && type !== engine.activeBooster) {
      // Ignore overlapping taps on an immediate action while it rebounds.
      if (!toolReady(type)) return;
      view.pushTool(type);
      const reason = boosterBlock(current, type);
      const empty = (current.boosterCounts[type] ?? 0) <= 0;
      if ((reason || empty) && engine.activeBooster !== BoosterType.None) {
        engine.activateBooster(BoosterType.None);
        syncAll();
      }
      if (reason) {
        showToast(reason, undefined, '#ffd085', 1.45);
        return;
      }
      if (empty) {
        const cost = boosterPrice(type);
        if (current.gold < cost && (confirmed || !playVideo || !current.canRefill)) {
          showToast('金币不足，需要 ' + cost + ' 金币', undefined, '#ffd085', 1.45);
          return;
        }
        if (!confirmed) {
          videoStatus = playVideo ? 'ready' : 'off';
          purchase = type;
          return;
        }
      }
    }
    toast = null;
    engine.activateBooster(type);
    syncAll();
  };

  // Initial sync
  syncAll();

  const playable = () =>
    !showTitle &&
    !drawerOpen &&
    !purchase &&
    (engine.mode === GameMode.MainCampaign ? !engine.isNoMoreMoves : engine.calendarStatus === 'playing');

  const openCalendar = () => {
    const next = CALENDAR_LEVELS.find((level) => !engine.completedCalendars.has(level.index));
    const latest = Array.from(engine.pausedDays.keys()).pop();
    const index = engine.mode === GameMode.CalendarSingle ? engine.calendarIndex : (latest ?? next?.index ?? 1);
    calendarPage = Math.floor((index - 1) / calendarsPerPage);
    drawerTab = 'calendar';
    drawerOpen = true;
  };

  const enterDay = (index: number) => {
    drawerOpen = showTitle = false;
    engine.startCalendarLevel(index, true);
    syncAll();
    persist();
  };

  const requestHint = () => {
    // A suggested source may differ from the current selection. Return the
    // selected stack to its groove before placing a guide on another pair.
    if (engine.selectedSlot !== null) {
      engine.activateBooster(BoosterType.None);
      syncAll();
    }
    const hint = engine.getHint();
    activeHint = hint.kind === 'none' ? null : hint;
    view.setHintSlots(hint.kind === 'move' ? [hint.sourceSlot, hint.targetSlot] : null);
    if (hint.kind === 'deal') view.hintDeal();
    return hint;
  };

  const watchVideo = async (tool?: BoosterType) => {
    if (!playVideo || videoStatus === 'playing' || !(tool ? engine.canRefill : engine.canRentToContinue)) return;
    const board = engine.slots;
    videoStatus = 'playing';
    const result = await playVideo();
    videoStatus = result === 'completed' ? 'ready' : result;
    if (result !== 'completed' || board !== engine.slots) return;
    if (tool) {
      if (purchase !== tool || !engine.refillBooster(tool)) return;
      purchase = BoosterType.None;
      syncAll();
      persist();
      showToast('获得 1 次' + toolNames[tool], undefined, '#a2ffc9', 1.4);
    } else if (engine.rentToContinue('video')) syncAll();
  };

  const runButton = (hit: HitRegion2D) => {
    if (videoStatus === 'playing') return;
    if (purchase) {
      const buy = purchase;
      if (hit.id === 'buy_tool' && hit.payload === buy) {
        purchase = BoosterType.None;
        useTool(buy, true);
      } else if (hit.id === 'refill_video' && hit.payload === buy) {
        void watchVideo(buy);
      } else if (hit.id === 'cancel_tool') purchase = BoosterType.None;
      return;
    }
    if (hit.id === 'buy_tool' || hit.id === 'cancel_tool') return;
    if ((hit.id === 'booster' || hit.id === 'btn_hint') && !playable()) return;
    if (hit.id !== 'drawer_noop') audio.playButton();
    switch (hit.id) {
      case 'title_start_main':
        showTitle = false;
        engine.resumeMainCampaign();
        syncAll();
        return;
      case 'title_start_calendar':
        enterDay(engine.calendarIndex || 1);
        return;
      case 'title_demo_lategame':
        if (!GM) return;
        showTitle = false;
        drawerOpen = false;
        engine.startMainCampaign('full', 151);
        engine.deal();
        syncAll();
        showToast('高阶机关体验!', 'Stage 152 · 帘幕 / 隐藏币 / 冰封已开启', '#ffe278', 2.2);
        return;
      case 'go_lobby':
        drawerOpen = false;
        showTitle = true;
        engine.resumeMainCampaign();
        toast = null;
        syncAll();
        persist();
        return;
      case 'open_drawer':
        drawerOpen = true;
        drawerTab = 'settings';
        persist();
        return;
      case 'open_drawer_camp':
        if (!GM) return;
        drawerOpen = true;
        drawerTab = 'campaign';
        return;
      case 'open_drawer_cal':
        if (engine.mode === GameMode.CalendarSingle) persist();
        openCalendar();
        return;
      case 'close_drawer':
        drawerOpen = false;
        return;
      case 'drawer_tab':
        if (hit.payload === 'campaign' && !GM) return;
        if (hit.payload === 'calendar') openCalendar();
        else drawerTab = hit.payload;
        return;
      case 'cal_page':
        calendarPage = hit.payload;
        return;
      case 'pick_campaign':
        if (!GM) return;
        drawerOpen = false;
        showTitle = false;
        engine.startMainCampaign(hit.payload, 0);
        syncAll();
        showToast('已切换进度表', '当前开始第 1 关', '#ffe278', 1.6);
        return;
      case 'jump_stage':
        if (!GM) return;
        drawerOpen = false;
        showTitle = false;
        engine.startMainCampaign(engine.campaignId, hit.payload);
        syncAll();
        showToast(
          `Stage ${hit.payload + 1}`,
          `第 ${engine.playerLevel} 关 · T${engine.firstOpenedTier}~T${engine.lastOpenedTier}`,
          '#ffe278',
          1.8,
        );
        return;
      case 'pick_calendar':
        enterDay(hit.payload);
        return;
      case 'switch_main':
        showTitle = drawerOpen = false;
        engine.resumeMainCampaign();
        syncAll();
        persist();
        return;
      case 'booster':
        useTool(hit.payload as BoosterType);
        return;
      case 'btn_hint': {
        if (engine.activeBooster !== BoosterType.None) {
          showToast('请点选亮起的币槽，或再次点道具取消');
          return;
        }
        const h = requestHint();
        if (h.kind === 'deal') {
          showToast('按下发币，补充新硬币', undefined, '#ffe578', 1.4);
        } else if (h.kind === 'none') {
          showToast(
            '暂时没有合适的移动',
            current.mode === GameMode.CalendarSingle ? '试试撤销或使用其他道具' : '可以发币或使用道具',
            '#ffe578',
            1.5,
          );
        }
        return;
      }
      case 'rescue_tool':
      case 'rescue_gold':
        if (engine.rentToContinue(hit.id === 'rescue_tool' ? 'tool' : 'gold')) syncAll();
        return;
      case 'rescue_video':
        void watchVideo();
        return;
      case 'btn_restart':
      case 'btn_checkpoint_retry':
        drawerOpen = false;
        engine.restartFromCheckpoint();
        syncAll();
        persist();
        return;
      case 'cal_revive':
        if (engine.reviveCalendarLevel()) {
          syncAll();
          persist();
        }
        return;
      case 'cal_next':
        if (engine.calendarIndex < CALENDAR_LEVELS.length) {
          enterDay(engine.calendarIndex + 1);
        } else openCalendar();
        return;
      case 'btn_vibe':
        VIBE.on = !VIBE.on;
        if (VIBE.on) plat.vibrate('light');
        persist();
        return;
      case 'btn_mute':
        audio.muted = !audio.muted;
        persist();
        return;
      default:
        return;
    }
  };

  const controls = new TableControls(engine, view, {
    snapshot: () => current,
    playing: playable,
    sync: syncAll,
    button: runButton,
    toolReady,
    useTool,
    pressDeal: () => {
      audio.playDealPress();
      plat.vibrate('light');
    },
    deal: () => {
      if (current.canDeal) view.pressDealButton();
      engine.deal();
      syncAll();
    },
  });

  const cancelInput = () => {
    controls.cancel();
    dealKeyDown = false;
    view.setDealHeld(false, true);
  };

  plat.onResize((w, h, nextDpr) => {
    cancelInput();
    cssW = w;
    cssH = h;
    view.resize(cssW, cssH, nextDpr, plat.safeArea());
  });

  plat.onPointer((type, pt) => {
    if (type === 'down') {
      if (controls.busy || dealKeyDown || (pt.raw?.button != null && pt.raw.button !== 0)) return;
      audio.unlock();
      idleTime = 0;
    } else if (!controls.busy) return;
    if (type === 'down' && pt.raw?.pointerId != null) {
      try {
        plat.canvas.setPointerCapture?.(pt.raw.pointerId);
      } catch {
        /* Native mini game surfaces handle capture themselves. */
      }
    }
    if (type === 'move' && pt.raw?.pointerType === 'mouse' && pt.raw.buttons === 0) type = 'cancel';
    controls.pointer(type, pt);
  });

  // Keyboard shortcuts on desktop (Space holds plunger down, releases to deal!)
  plat.onKey((type, code) => {
    if (videoStatus === 'playing') return;
    if (controls.busy || (dealKeyDown && code !== 'Space')) {
      if (type === 'down' && code === 'Escape') cancelInput();
      return;
    }
    if (drawerOpen && code === 'Escape' && type === 'down') {
      drawerOpen = false;
      return;
    }
    if (showTitle) return;
    if (purchase) {
      if (type === 'down' && code === 'Escape') purchase = BoosterType.None;
      return;
    }
    if (code === 'Space') {
      if (
        type === 'down' &&
        !dealKeyDown &&
        !drawerOpen &&
        engine.mode === GameMode.MainCampaign &&
        !engine.isNoMoreMoves &&
        engine.activeBooster === BoosterType.None
      ) {
        audio.unlock();
        dealKeyDown = true;
        view.setDealHeld(true);
        audio.playDealPress();
      } else if (type === 'up' && dealKeyDown) {
        dealKeyDown = false;
        view.setDealHeld(false);
        if (!drawerOpen && engine.mode === GameMode.MainCampaign && !engine.isNoMoreMoves) {
          if (current.canDeal) view.pressDealButton();
          engine.deal();
          syncAll();
        }
      }
      return;
    }
    if (type !== 'down' || !playable()) return;
    audio.unlock();
    if (code === 'KeyH' && engine.activeBooster === BoosterType.None) {
      requestHint();
    } else if (code === 'KeyZ' && engine.mode === GameMode.CalendarSingle) {
      useTool(BoosterType.Undo);
    } else if (code === 'KeyR') {
      drawerOpen = true;
      drawerTab = 'retry';
    } else if (code === 'Escape') {
      if (engine.activeBooster !== BoosterType.None || engine.selectedSlot !== null) {
        engine.activateBooster(BoosterType.None);
        syncAll();
      }
    }
  });

  // QA verification handle (compatible with tools/verify-screens.mjs)
  const resetQa = () => {
    preview = true;
    cancelInput();
    purchase = BoosterType.None;
    activeHint = null;
    view.setHintSlots(null);
    toast = null;
    idleTime = 0;
  };
  G.__POCKET_SORT_QA__ = {
    isReady: () => view.isReady(),
    renderer: view.rendererKind,
    getState: () => ({
      showTitle,
      drawerOpen,
      drawerTab,
      calendarPage,
      muted: audio.muted,
      vibration: VIBE.on,
      pressing: controls.busy,
      purchase,
      snap: engine.getSnapshot(),
      activeHint,
    }),
    goLobby: () => {
      resetQa();
      drawerOpen = false;
      showTitle = true;
      engine.resumeMainCampaign();
      syncAll();
    },
    startMain: () => {
      resetQa();
      drawerOpen = false;
      showTitle = false;
      engine.resumeMainCampaign();
      syncAll();
    },
    tapSlot: (slotIndex: number, coinIdx?: number) => {
      cancelInput();
      const ok = engine.tapSlot(slotIndex, coinIdx);
      syncAll();
      return ok;
    },
    deal: () => {
      cancelInput();
      audio.playDealPress();
      view.pressDealButton();
      const ok = engine.deal();
      syncAll();
      return ok;
    },
    setDealHeld: (held: boolean, instant = false) => {
      view.setDealHeld(held, instant);
    },
    booster: (b: BoosterType) => {
      cancelInput();
      const ok = engine.activateBooster(b);
      syncAll();
      return ok;
    },
    openCalendar: (idx: number) => {
      resetQa();
      showTitle = false;
      drawerOpen = false;
      engine.startCalendarLevel(idx);
      syncAll();
    },
    openCampaign: (cid: string, stage: number) => {
      resetQa();
      showTitle = false;
      drawerOpen = false;
      engine.startMainCampaign(cid, stage);
      syncAll();
    },
    openDrawer: (tab: DrawerTab = 'settings') => {
      resetQa();
      showTitle = false;
      drawerOpen = true;
      drawerTab = tab === 'campaign' && !GM ? 'settings' : tab;
    },
    showToast: (text: string, subText?: string) => {
      showToast(text, subText);
    },
    setQaGoalsOverride: (goals: Array<{ coinTier: number; remaining: number }> | null) => {
      view.setQaGoalsOverride(goals);
    },
  };

  // Main render loop
  let prevTime = plat.now();
  let clock = 0;
  let suspended = false;
  const pause = () => {
    if (suspended) return;
    suspended = true;
    audio.setVisible(false);
    cancelInput();
    persist();
  };
  const resume = () => {
    cancelInput();
    suspended = false;
    audio.setVisible(true);
    prevTime = plat.now();
  };
  const mini = typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : null;
  if (mini) {
    mini.onHide?.(pause);
    mini.onShow?.(resume);
  } else if (HAS_DOM) {
    window.addEventListener('blur', cancelInput);
    plat.canvas.addEventListener?.('lostpointercapture', (event) =>
      controls.pointer('cancel', { id: event.pointerId, x: 0, y: 0 }),
    );
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()));
  }

  const frame = (now: number) => {
    plat.raf(frame);
    if (suspended) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;
    clock += dt;

    if (!showTitle && !drawerOpen && !purchase) {
      const leaseBucket = lease ? Math.ceil(lease.rentTimeLeft / 10) : 0;
      const dayClock = engine.calendarTimerStarted ? Math.ceil(engine.timeLeft / 10) : 0;
      engine.tick(dt);
      const tickEvs = engine.drainEvents();
      // Slots are shared with the engine. Refresh derived goals, target
      // masks and inventory only on mutations, including a silent expiry.
      if (!tickEvs.length && ((lease && Math.ceil(lease.rentTimeLeft / 10) !== leaseBucket) ||
          (dayClock && Math.ceil(engine.timeLeft / 10) !== dayClock))) persist();
      if (tickEvs.length || (lease && lease.state !== SlotState.RentOpened)) {
        if (!playable()) controls.cancel();
        syncAll(tickEvs);
      } else current.timeLeft = engine.timeLeft;

      // Fade out automatic coaching after onboarding. Manual hints stay free.
      const hintCfg = GAME_CONFIG.moveHint;
      if (
        !current.isNoMoreMoves &&
        (current.mode !== GameMode.CalendarSingle || current.calendarStatus === 'playing') &&
        hintCfg.enabled &&
        !controls.busy &&
        !activeHint &&
        engine.selectedSlot === null &&
        engine.activeBooster === BoosterType.None
      ) {
        const idx = Math.max(0, Math.min(hintCfg.idleDelaySecondsByLevel.length - 1, engine.playerLevel - 1));
        const delay = hintCfg.idleDelaySecondsByLevel[idx] ?? 6;
        idleTime += dt;
        const lastAutoLevel = current.mode === GameMode.MainCampaign ? 2 : hintCfg.idleDelaySecondsByLevel.length;
        if (idleTime >= delay && engine.playerLevel <= lastAutoLevel) {
          const h = engine.getHint();
          idleTime = 0;
          if (h.kind !== 'none') {
            activeHint = h;
            if (h.kind === 'deal') view.hintDeal();
            view.setHintSlots(h.kind === 'move' ? [h.sourceSlot, h.targetSlot] : null);
          }
        }
      }
    }

    if (toast) {
      toast.timer += dt;
      toast.age = toast.timer;
      const u = toast.timer / toast.dur;
      if (u >= 1) {
        toast = null;
      } else {
        toast.alpha = Math.min(1, toast.timer / 0.115, (toast.dur - toast.timer) / 0.155);
        toast.yOff = -Math.min(1, toast.timer / 0.14) * 10;
      }
    }

    const snap = current;
    const modalOpen =
      (snap.mode === GameMode.CalendarSingle && snap.calendarStatus !== 'playing') ||
      (snap.mode === GameMode.MainCampaign && snap.isNoMoreMoves);

    view.update(dt, { showTitle, drawerOpen, modalOpen, snap });
    view.render({
      snap,
      muted: audio.muted,
      vibration: VIBE.on,
      showTitle,
      drawerOpen,
      drawerTab,
      calendarPage,
      completedCalendars: engine.completedCalendars,
      pausedDays: engine.pausedDays,
      activeHint,
      purchase,
      toast,
      videoStatus,
      clock,
    });
  };

  plat.raf(frame);
}

bootstrap();
