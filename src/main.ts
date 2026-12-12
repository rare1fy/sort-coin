// Enamel coin table: shared campaign, audio, controls and persistence.
import { MintAudio } from './audio/sfx';
import { CALENDAR_LEVELS } from './core/data/calendarLevels';
import { GAME_CONFIG } from './core/data/configData';
import { PocketSortEngine, type SerializedProgress } from './core/engine';
import { boosterBlock, boosterPrice, validBoosterTarget, validMoveSpace } from './core/boosters';
import { isCoinAllowedInSlot } from './core/hintAndStuck';
import {
  BoosterType,
  SlotState,
  type EngineSnapshot,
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
  let purchase: BoosterType = BoosterType.None;
  let current: EngineSnapshot;
  let lease: EngineSnapshot['slots'][number] | undefined;
  let lastTool = BoosterType.None,
    lastUse = -Infinity;
  let pointer: number | null = null;

  const showToast = (text: string, subText?: string, color = '#ffe878', dur = 2.0) => {
    toast = { text, subText, color, alpha: 1, yOff: 0, age: 0, timer: 0, dur };
  };

  const computeValidTargets = (snap: EngineSnapshot): Set<number> => {
    const out = new Set<number>();
    if (snap.selectedSlot === null || !snap.selectedRange) {
      if (snap.activeBooster !== BoosterType.None)
        for (const s of snap.slots) if (validBoosterTarget(snap.activeBooster, s, snap.slots)) out.add(s.index);
      return out;
    }
    const srcSlot = snap.slots[snap.selectedSlot];
    const srcCoin = srcSlot?.coins[snap.selectedRange.end];
    if (!srcCoin) return out;
    const isFreeMove = snap.activeBooster === BoosterType.FreeMove;

    for (const s of snap.slots) {
      if (!validMoveSpace(srcSlot, snap.selectedRange, s, isFreeMove)) continue;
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
        showToast(
          `开启第 ${ev.slotIndex + 1} 号槽!`,
          ev.auto ? '随关卡自动免费开启' : '新槽位已就绪',
          '#72ff9e',
          1.8,
        );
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
        lastTool = ev.booster;
        lastUse = plat.now();
        plat.vibrate('medium');
      } else if (ev.type === 'calendar_win') {
        audio.playVictory();
        plat.vibrate('heavy');
      } else if (ev.type === 'calendar_fail' || ev.type === 'no_more_moves') {
        audio.playError();
        plat.vibrate('heavy');
      } else if (ev.type === 'mistake') {
        audio.playError();
        if (engine.activeBooster !== BoosterType.None) {
          const reasons: Record<string, string> = {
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
        showToast('检查点自动减压!', `连续失败触发智能清障（${ev.simplifiedSlots.length} 槽减轻）`, '#72ff9e', 2.4);
      }
    }
  };

  const syncAll = (events = engine.drainEvents()) => {
    current = engine.getSnapshot();
    lease = current.slots.find((s) => s.state === SlotState.RentOpened);
    handleEngineEvents(events);
    view.setValidTargetSlots(computeValidTargets(current));
    view.sync(current, events);
    if (events.length > 0 || current.activeBooster !== BoosterType.None || activeHint) {
      idleTime = 0;
      activeHint = null;
      view.setHintSlots(null);
      if (events.some((e) => e.type !== 'select' && e.type !== 'deselect' && e.type !== 'mistake')) persist();
    }
  };

  const useTool = (type: BoosterType, confirmed = false) => {
    if (type !== BoosterType.None && type !== engine.activeBooster) {
      // Ignore overlapping taps on an immediate action while it rebounds.
      if (type === lastTool && plat.now() - lastUse < 280) return;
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
        if (current.gold < cost) {
          showToast('金币不足，需要 ' + cost + ' 金币', undefined, '#ffd085', 1.45);
          return;
        }
        if (!confirmed) {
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

  // Resize handler
  plat.onResize((w, h, nextDpr) => {
    cssW = w;
    cssH = h;
    view.resize(cssW, cssH, nextDpr, plat.safeArea());
  });

  // Pointer routing (supports tactile plunger press-down & spring release!)
  plat.onPointer((type, pt) => {
    if (type === 'up' || type === 'cancel') {
      if (pointer !== pt.id) return;
      pointer = null;
      if (dealPointerDown) {
        dealPointerDown = false;
        view.setDealHeld(false);
        if (
          type === 'up' &&
          !showTitle &&
          !drawerOpen &&
          !purchase &&
          engine.mode === GameMode.MainCampaign &&
          !engine.isNoMoreMoves &&
          view.pickBoard(pt.x, pt.y, current, false)?.kind === 'deal_button'
        ) {
          view.pressDealButton();
          engine.deal();
          syncAll();
        }
      }
      return;
    }
    if (type !== 'down' || pointer !== null || dealKeyDown) return;
    pointer = pt.id;
    audio.unlock();
    idleTime = 0;

    const hit = view.hitTest(pt.x, pt.y);
    if (purchase) {
      const buy = purchase;
      if (hit?.id === 'buy_tool' && hit.payload === buy) {
        purchase = BoosterType.None;
        useTool(buy, true);
      } else if (hit?.id === 'cancel_tool') purchase = BoosterType.None;
      return;
    }
    if (hit?.id === 'buy_tool' || hit?.id === 'cancel_tool') return;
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
          showToast(
            `Stage ${hit.payload + 1}`,
            `第 ${engine.playerLevel} 关 · T${engine.firstOpenedTier}~T${engine.lastOpenedTier}`,
            '#ffe278',
            1.8,
          );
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
          useTool(hit.payload as BoosterType);
          return;
        case 'btn_hint': {
          if (engine.activeBooster !== BoosterType.None) {
            showToast('请点选亮起的币槽，或再次点道具取消');
            return;
          }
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

    const snap = current;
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
      if (engine.activeBooster !== BoosterType.None) {
        useTool(BoosterType.None);
        return;
      }
      dealPointerDown = true;
      view.setDealHeld(true);
      audio.playDealPress();
      plat.vibrate('light');
    } else if (picked.isQuickRent) {
      useTool(BoosterType.RentSlot);
    } else {
      engine.tapSlot(picked.slotIndex, picked.coinIdx);
      syncAll();
    }
  });

  // Keyboard shortcuts on desktop (Space holds plunger down, releases to deal!)
  plat.onKey((type, code) => {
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
        pointer === null &&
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
          view.pressDealButton();
          engine.deal();
          syncAll();
        }
      }
      return;
    }
    if (type !== 'down') return;
    audio.unlock();
    if (code === 'KeyH' && !drawerOpen && engine.activeBooster === BoosterType.None) {
      const h = engine.getHint();
      activeHint = h.kind === 'none' ? null : h;
      view.setHintSlots(h.kind === 'move' ? [h.sourceSlot, h.targetSlot] : null);
    } else if (code === 'KeyZ' && !drawerOpen && engine.mode === GameMode.CalendarSingle) {
      useTool(BoosterType.Undo);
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
      purchase,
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

  const resume = () => {
    pointer = null;
    dealPointerDown = dealKeyDown = false;
    view.setDealHeld(false, true);
    prevTime = plat.now();
  };

  // Main render loop
  let prevTime = plat.now();
  let clock = 0;
  if (typeof wx !== 'undefined') wx.onShow?.(resume);
  else if (typeof tt !== 'undefined') tt.onShow?.(resume);
  else if (HAS_DOM) window.addEventListener('blur', resume);

  const frame = (now: number) => {
    plat.raf(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;
    clock += dt;

    if (!showTitle && !drawerOpen && !purchase) {
      engine.tick(dt);
      const tickEvs = engine.drainEvents();
      // Slots are shared with the engine. Refresh derived goals, target
      // masks and inventory only on mutations, including a silent expiry.
      if (tickEvs.length || (lease && lease.state !== SlotState.RentOpened)) syncAll(tickEvs);
      else current.timeLeft = engine.timeLeft;

      // Idle auto-hint (exact MoveHintConfig IdleDelaySecondsByLevel)
      const hintCfg = GAME_CONFIG.moveHint;
      if (
        !current.isNoMoreMoves &&
        (current.mode !== GameMode.CalendarSingle || current.calendarStatus === 'playing') &&
        hintCfg.enabled &&
        !activeHint &&
        engine.selectedSlot === null &&
        engine.activeBooster === BoosterType.None
      ) {
        const idx = Math.max(0, Math.min(hintCfg.idleDelaySecondsByLevel.length - 1, engine.playerLevel - 1));
        const delay = hintCfg.idleDelaySecondsByLevel[idx] ?? 6;
        idleTime += dt;
        if (idleTime >= delay && engine.playerLevel <= hintCfg.idleDelaySecondsByLevel.length) {
          const h = engine.getHint();
          idleTime = 0;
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

    const snap = current;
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
      purchase,
      toast,
      clock,
    });
  };

  plat.raf(frame);
}

bootstrap();
