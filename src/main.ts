// Enamel coin table: shared campaign, audio, controls and persistence.
import { MintAudio } from './audio/sfx';
import { CALENDAR_LEVELS } from './core/data/calendarLevels';
import { GAME_CONFIG } from './core/data/configData';
import { PocketSortEngine, type SerializedProgress } from './core/engine';
import { isCoinAllowedInSlot, isSlotActive } from './core/hintAndStuck';
import {
  BoosterType,
  COINS_PER_SLOT_CAPACITY,
  GameMode,
  WinStreakRewardType,
  type GameEvent,
  type MoveHintResult,
} from './core/types';
import { G, HAS_DOM, initPlatform } from './platform/index';
import { TableView, type ToastBanner } from './present/view2d';

const SAVE_KEY = 'pocket_sort_mint_v1';

interface StoredSave {
  muted: boolean;
  progress: SerializedProgress;
}

function bootstrap(): void {
  const plat = initPlatform();
  const audio = new MintAudio();
  const engine = new PocketSortEngine();

  let showTitle = true;
  let drawerOpen = false;
  let drawerTab: 'campaign' | 'calendar' = 'campaign';
  let calendarPage = 0;

  // Load saved progress
  try {
    const raw = plat.readStore(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSave>;
      if (typeof parsed.muted === 'boolean') audio.muted = parsed.muted;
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
      const idx = Math.max(1, Math.min(CALENDAR_LEVELS.length, parseInt(calParam || '1', 10) || 1));
      engine.startCalendarLevel(idx);
      showTitle = false;
    } else if (campParam || stageParam !== null) {
      const cid = campParam || engine.campaignId;
      const stg = Math.max(0, parseInt(stageParam || '0', 10) || 0);
      engine.startMainCampaign(cid, stg);
      showTitle = false;
    }
  }

  const persist = () => {
    try {
      const data: StoredSave = {
        muted: audio.muted,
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
  let dealPointerDown = false;
  let dealKeyDown = false;

  const showToast = (text: string, subText?: string, color = '#ffe878', dur = 2.0) => {
    toast = { text, subText, color, alpha: 1, yOff: 0, age: 0, timer: 0, dur };
  };

  const computeValidTargets = (): Set<number> => {
    const out = new Set<number>();
    const snap = engine.getSnapshot();
    if (snap.selectedSlot === null || !snap.selectedRange) return out;
    const srcSlot = snap.slots[snap.selectedSlot];
    const srcCoin = srcSlot?.coins[snap.selectedRange.end];
    if (!srcCoin) return out;
    const isFreeMove = snap.activeBooster === BoosterType.FreeMove;

    for (const s of snap.slots) {
      if (s.index === snap.selectedSlot || !isSlotActive(s)) continue;
      if (s.coins.length >= COINS_PER_SLOT_CAPACITY) continue;
      if (isFreeMove) {
        out.add(s.index);
      } else if (isCoinAllowedInSlot(s, srcCoin.type, srcCoin.tier) && engine.isTargetSlotSuitable(s, srcCoin)) {
        out.add(s.index);
      }
    }
    return out;
  };

  const handleEngineEvents = (events: GameEvent[]) => {
    const hasArrival = events.some((e) => e.type === 'move' || e.type === 'deal');
    for (const ev of events) {
      if (ev.type === 'select') {
        audio.playSelect(ev.range.end - ev.range.start + 1);
        plat.vibrate('light');
      } else if (ev.type === 'deselect') {
        audio.playDeselect();
      } else if (ev.type === 'move') {
        audio.playMove(ev.movedUids.length);
        plat.vibrate('light');
      } else if (ev.type === 'merge') {
        audio.playMerge(ev.toTier, ev.isNewTier, hasArrival ? 0.27 : 0);
        plat.vibrate(ev.isNewTier ? 'heavy' : 'medium');
        if (ev.isNewTier) {
          showToast(`铸造新币阶 T${ev.toTier}!`, '更高面值筹码币已入桌', '#ffe578', 2.2);
        }
      } else if (ev.type === 'slot_complete') {
        audio.playMerge(ev.tier, true);
        plat.vibrate('medium');
      } else if (ev.type === 'deal') {
        audio.playDeal(ev.dealtSlots.length);
        plat.vibrate('light');
        if (ev.isHardDeal) {
          showToast('高压发币!', '稳住节奏，优先凑齐 10 枚合成', '#ff9678', 1.8);
        }
      } else if (ev.type === 'mechanic_hit') {
        audio.playMechanicBreak(ev.kind);
        if (ev.broken) plat.vibrate('medium');
      } else if (ev.type === 'slot_unlocked') {
        audio.playSlotUnlock();
        plat.vibrate('medium');
        showToast(`开启第 ${ev.slotIndex + 1} 号槽!`, ev.auto ? '随关卡自动免费开启' : '新槽位已就绪', '#72ff9e', 1.8);
      } else if (ev.type === 'level_up') {
        audio.playVictory();
        plat.vibrate('heavy');
        showToast(`晋升第 ${ev.newLevel} 关!`, `检查点已保存 · +${ev.rewardGold} 金币`, '#ffe278', 2.4);
      } else if (ev.type === 'board_change') {
        audio.playVictory();
        plat.vibrate('heavy');
        showToast(
          `进入第 ${ev.newBoardIndex + 1} 号新盘!`,
          `新币阶窗口 T${ev.firstTier}~T${ev.lastTier} · +350 金币`,
          '#ffe680',
          2.8,
        );
      } else if (ev.type === 'win_streak_reward') {
        audio.playSlotUnlock();
        const desc =
          ev.rewardType === WinStreakRewardType.RainbowCoin
            ? '空投 1 枚全能彩虹币'
            : ev.rewardType === WinStreakRewardType.HighTierCoin
              ? `空投高阶币 T${ev.tier ?? ''}`
              : `连胜奖池 +${ev.amount} 金币`;
        showToast('连胜奖励!', desc, '#ffe478', 2.2);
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
        plat.vibrate('medium');
      } else if (ev.type === 'calendar_win') {
        audio.playVictory();
        plat.vibrate('heavy');
      } else if (ev.type === 'calendar_fail' || ev.type === 'no_more_moves') {
        audio.playError();
        plat.vibrate('heavy');
      } else if (ev.type === 'mistake') {
        audio.playError();
        plat.vibrate('light');
      } else if (ev.type === 'checkpoint_simplified') {
        showToast('检查点自动减压!', `连续失败触发智能清障（${ev.simplifiedSlots.length} 槽减轻）`, '#72ff9e', 2.4);
      }
    }
  };

  const syncAll = () => {
    const events = engine.drainEvents();
    const snap = engine.getSnapshot();
    handleEngineEvents(events);
    view.setValidTargetSlots(computeValidTargets());
    view.sync(snap, events);
    if (events.length > 0) {
      idleTime = 0;
      activeHint = null;
      view.setHintSlots(null);
      persist();
    }
  };

  // Initial sync
  syncAll();

  // Resize handler
  plat.onResize((w, h, nextDpr) => {
    cssW = w;
    cssH = h;
    view.resize(cssW, cssH, nextDpr, plat.safeArea());
  });

  // Pointer routing (supports tactile plunger press-down & spring release!)
  plat.onPointer((type, pt) => {
    if (type === 'up' || type === 'cancel') {
      if (dealPointerDown) {
        dealPointerDown = false;
        view.setDealHeld(false);
        if (type === 'up' && !showTitle && !drawerOpen && engine.mode === GameMode.MainCampaign && !engine.isNoMoreMoves) {
          view.pressDealButton();
          engine.deal();
          syncAll();
        }
      }
      return;
    }
    if (type !== 'down') return;

    audio.unlock();
    idleTime = 0;

    const hit = view.hitTest(pt.x, pt.y);
    if (hit) {
      if (hit.id !== 'drawer_noop') audio.playButton();
      switch (hit.id) {
        case 'title_start_main':
          showTitle = false;
          syncAll();
          return;
        case 'title_start_calendar':
          showTitle = false;
          engine.startCalendarLevel(engine.calendarIndex || 1);
          syncAll();
          return;
        case 'title_demo_lategame':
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
          return;
        case 'open_drawer':
          drawerOpen = true;
          drawerTab = engine.mode === GameMode.CalendarSingle ? 'calendar' : 'campaign';
          return;
        case 'open_drawer_camp':
          drawerOpen = true;
          drawerTab = 'campaign';
          return;
        case 'open_drawer_cal':
          drawerOpen = true;
          drawerTab = 'calendar';
          return;
        case 'close_drawer':
          drawerOpen = false;
          return;
        case 'drawer_tab':
          drawerTab = hit.payload;
          return;
        case 'cal_page':
          calendarPage = hit.payload;
          return;
        case 'pick_campaign':
          drawerOpen = false;
          showTitle = false;
          engine.startMainCampaign(hit.payload, 0);
          syncAll();
          showToast('已切换进度表', '当前开始第 1 关', '#ffe278', 1.6);
          return;
        case 'jump_stage':
          drawerOpen = false;
          showTitle = false;
          engine.startMainCampaign(engine.campaignId, hit.payload);
          syncAll();
          showToast(`Stage ${hit.payload + 1}`, `第 ${engine.playerLevel} 关 · T${engine.firstOpenedTier}~T${engine.lastOpenedTier}`, '#ffe278', 1.8);
          return;
        case 'pick_calendar':
          drawerOpen = false;
          showTitle = false;
          engine.startCalendarLevel(hit.payload);
          syncAll();
          return;
        case 'switch_main':
          engine.startMainCampaign(engine.campaignId, engine.stageIndex);
          syncAll();
          return;
        case 'booster':
          engine.activateBooster(hit.payload as BoosterType);
          syncAll();
          return;
        case 'btn_hint': {
          const h = engine.getHint();
          activeHint = h.kind === 'none' ? null : h;
          view.setHintSlots(h.kind === 'move' ? [h.sourceSlot, h.targetSlot] : null);
          if (h.kind === 'none') {
            showToast('暂无更优提示', '可按下实体发币按钮或使用道具', '#ffe578', 1.5);
          }
          return;
        }
        case 'btn_restart':
        case 'btn_checkpoint_retry':
          engine.restartFromCheckpoint();
          syncAll();
          return;
        case 'cal_revive':
          engine.reviveCalendarLevel();
          syncAll();
          return;
        case 'cal_next':
          if (engine.calendarIndex < CALENDAR_LEVELS.length) {
            engine.startCalendarLevel(engine.calendarIndex + 1);
            syncAll();
          } else {
            drawerOpen = true;
            drawerTab = 'calendar';
          }
          return;
        case 'btn_mute':
          audio.muted = !audio.muted;
          persist();
          return;
        default:
          return;
      }
    }

    // Block board clicks while title or modal is open
    if (showTitle || drawerOpen) return;
    if (engine.mode === GameMode.MainCampaign && engine.isNoMoreMoves) return;
    if (engine.mode === GameMode.CalendarSingle && engine.calendarStatus !== 'playing') return;

    const snap = engine.getSnapshot();
    const preferCoinPick = engine.activeBooster === BoosterType.FreeMove;
    const picked = view.pickBoard(pt.x, pt.y, snap, preferCoinPick);
    if (!picked) {
      if (engine.selectedSlot !== null) {
        engine.tapSlot(engine.selectedSlot);
        syncAll();
      }
      return;
    }

    if (picked.kind === 'deal_button') {
      dealPointerDown = true;
      view.setDealHeld(true);
      audio.playDealPress();
      plat.vibrate('light');
    } else if (picked.isQuickRent) {
      engine.activateBooster(BoosterType.RentSlot);
      engine.tapSlot(picked.slotIndex);
      syncAll();
    } else {
      engine.tapSlot(picked.slotIndex, picked.coinIdx);
      syncAll();
    }
  });

  // Keyboard shortcuts on desktop (Space holds plunger down, releases to deal!)
  plat.onKey((type, code) => {
    if (showTitle) return;
    if (code === 'Space') {
      if (type === 'down' && !dealKeyDown && !drawerOpen && engine.mode === GameMode.MainCampaign) {
        audio.unlock();
        dealKeyDown = true;
        view.setDealHeld(true);
        audio.playDealPress();
      } else if (type === 'up' && dealKeyDown) {
        dealKeyDown = false;
        view.setDealHeld(false);
        if (!drawerOpen && engine.mode === GameMode.MainCampaign && !engine.isNoMoreMoves) {
          view.pressDealButton();
          engine.deal();
          syncAll();
        }
      }
      return;
    }
    if (type !== 'down') return;
    audio.unlock();
    if (code === 'KeyH' && !drawerOpen) {
      const h = engine.getHint();
      activeHint = h.kind === 'none' ? null : h;
      view.setHintSlots(h.kind === 'move' ? [h.sourceSlot, h.targetSlot] : null);
    } else if (code === 'KeyZ' && !drawerOpen && engine.mode === GameMode.CalendarSingle) {
      engine.activateBooster(BoosterType.Undo);
      syncAll();
    } else if (code === 'KeyR' && !drawerOpen) {
      engine.restartFromCheckpoint();
      syncAll();
    } else if (code === 'Escape') {
      if (drawerOpen) drawerOpen = false;
      else if (engine.activeBooster !== BoosterType.None) {
        engine.activateBooster(BoosterType.None);
        syncAll();
      }
    }
  });

  // QA verification handle (compatible with tools/verify-screens.mjs)
  G.__POCKET_SORT_QA__ = {
    isReady: () => view.isReady(),
    renderer: view.rendererKind,
    getState: () => ({
      showTitle,
      drawerOpen,
      drawerTab,
      snap: engine.getSnapshot(),
      activeHint,
    }),
    goLobby: () => {
      drawerOpen = false;
      showTitle = true;
    },
    startMain: () => {
      drawerOpen = false;
      showTitle = false;
      syncAll();
    },
    tapSlot: (slotIndex: number, coinIdx?: number) => {
      const ok = engine.tapSlot(slotIndex, coinIdx);
      syncAll();
      return ok;
    },
    deal: () => {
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
      const ok = engine.activateBooster(b);
      syncAll();
      return ok;
    },
    openCalendar: (idx: number) => {
      showTitle = false;
      drawerOpen = false;
      engine.startCalendarLevel(idx);
      syncAll();
    },
    openCampaign: (cid: string, stage: number) => {
      showTitle = false;
      drawerOpen = false;
      engine.startMainCampaign(cid, stage);
      syncAll();
    },
    openDrawer: (tab: 'campaign' | 'calendar' = 'campaign') => {
      showTitle = false;
      drawerOpen = true;
      drawerTab = tab;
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

  const frame = (now: number) => {
    plat.raf(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;
    clock += dt;

    if (!showTitle && !drawerOpen) {
      engine.tick(dt);
      const tickEvs = engine.drainEvents();
      if (tickEvs.length > 0) {
        handleEngineEvents(tickEvs);
        view.sync(engine.getSnapshot(), tickEvs);
      }

      // Idle auto-hint (exact MoveHintConfig IdleDelaySecondsByLevel)
      const hintCfg = GAME_CONFIG.moveHint;
      if (hintCfg.enabled && !activeHint && engine.selectedSlot === null && engine.activeBooster === BoosterType.None) {
        const idx = Math.max(0, Math.min(hintCfg.idleDelaySecondsByLevel.length - 1, engine.playerLevel - 1));
        const delay = hintCfg.idleDelaySecondsByLevel[idx] ?? 6;
        idleTime += dt;
        if (idleTime >= delay && engine.playerLevel <= hintCfg.idleDelaySecondsByLevel.length) {
          const h = engine.getHint();
          if (h.kind !== 'none') {
            activeHint = h;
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
        toast.alpha = u < 0.12 ? u / 0.12 : u > 0.78 ? (1 - u) / 0.22 : 1;
        toast.yOff = -Math.min(1, u * 3) * 10;
      }
    }

    const snap = engine.getSnapshot();
    const modalOpen =
      (snap.mode === GameMode.CalendarSingle && snap.calendarStatus !== 'playing') ||
      (snap.mode === GameMode.MainCampaign && snap.isNoMoreMoves);

    view.update(dt, { showTitle, drawerOpen, modalOpen, snap });
    view.render({
      snap,
      muted: audio.muted,
      showTitle,
      drawerOpen,
      drawerTab,
      calendarPage,
      completedCalendars: engine.completedCalendars,
      activeHint,
      toast,
      clock,
    });
  };

  plat.raf(frame);
}

bootstrap();
