// Enamel coin table: shared campaign, audio, controls and persistence.
import { isScene, isVolume } from './audio/scenes';
import { MintAudio, type SoundPreferences } from './audio/sfx';
import { CALENDAR_LEVELS } from './core/data/calendarLevels';
import { knownCampaign } from './core/save';
import { GAME_CONFIG } from './core/data/configData';
import { PocketSortEngine, type SerializedProgress } from './core/engine';
import { hasCalendarMove } from './core/hintAndStuck';
import { collectStamp, nextChallenge, nextStamp, PAGE_SIZE, readJournal, recordClear, type Journal } from './core/journal';
import { SaveSlot } from './platform/saveSlot';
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
import { Preview, type Profile } from './preview';
import { CELEBRATION_SECONDS, CELEBRATION_EXIT, type Celebration } from './present/celebration';
import { starCoach, type StarCue } from './present/starCoach';
import { G, HAS_DOM, initPlatform, VIBE } from './platform/index';
import { createRewardedVideo, hasRewardedProvider } from './platform/rewarded';
import { type RunState, runAfterEvents, type Stamina, stamina, spendStamina } from './core/stamina';
import { PlayOffer } from './core/playOffer';
import { toolNames } from './present/enamel/rack';
import { calendarsPerPage, GM, type DrawerTab } from './present/menu';
import { TableView, type HitRegion2D, type ToastBanner, type VideoStatus } from './present/view2d';

const SAVE_KEY = 'pocket_sort_mint_v1';

interface StoredSave extends SoundPreferences {
  vibration: boolean;
  progress: SerializedProgress;
  journal?: Journal;
  stamina?: Stamina;
  attempt?: 'main' | 'next' | number | null;
}

function bootstrap(): void {
  const plat = initPlatform();
  const audio = new MintAudio();
  let engine = new PocketSortEngine();
  const gm = __GM_ENABLED__ ? new Preview() : undefined;
  const playVideo = createRewardedVideo(plat.name);
  const offer = new PlayOffer(playVideo, hasRewardedProvider(plat.name));
  let videoStatus: VideoStatus = playVideo ? 'ready' : 'off';

  let celebration: Celebration | undefined;
  let star: StarCue | null = null;
  let starTime = 0;
  let drawerOpen = false;
  let drawerTab: DrawerTab = 'settings';
  let calendarPage = 0;
  let day = 1, dayResult = '', journalPage = 0, journalReceipt = '';
  let slotOffer: { index: number; price: number } | undefined;
  let preview = GM;

  const saveSlot = new SaveSlot(plat, SAVE_KEY);
  const saved = saveSlot.load<StoredSave>();
  let showTitle = true;
  let energy = stamina(saved?.stamina);
  let run: RunState = 'idle';
  let interrupted = saved?.attempt;
  audio.startSession(saved);
  if (typeof saved?.vibration === 'boolean') VIBE.on = saved.vibration;
  if (saved?.progress) {
    const p = saved.progress;
    engine.importProgress({ ...p, calendarRuns: [] });
    if (interrupted === undefined) {
      // The previous format did not mark an active run explicitly.
      const changed = p.checkpointSlots && p.slots &&
        JSON.stringify(p.slots) !== JSON.stringify(p.checkpointSlots);
      const days = Array.isArray(p.calendarRuns) ? p.calendarRuns : [];
      interrupted = days[days.length - 1]?.day || (changed ? 'main' : null);
      if (changed && interrupted !== 'main') engine.restartFromCheckpoint(true);
    }
    if (interrupted === 'main') engine.restartFromCheckpoint(true);
    // Reopening during a clear resumes the earned board, even at zero energy.
    if (interrupted === 'next') {
      interrupted = null;
      run = 'next';
      showTitle = false;
    }
    engine.drainEvents();
  }
  let journal = readJournal(saved?.journal, engine.lastOpenedTier, engine.completedCalendars);

  // URL parameter overrides (?play=1, ?mode=calendar&cal=10, ?campaign=full&stage=44)
  if (__GM_ENABLED__ && HAS_DOM && typeof location !== 'undefined') {
    const qs = new URLSearchParams(location.search);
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
      const cid = knownCampaign(campParam) ? campParam : engine.campaignId;
      const stg = Math.min(1_000_000, Math.max(0, parseInt(stageParam || '0', 10) || 0));
      engine.startMainCampaign(cid, stg);
      showTitle = false;
    }
  }

  const persist = () => {
    // Preview links, QA board jumps and GM sessions never replace the player's save.
    if (__GM_ENABLED__ && (preview || gm?.active)) return;
    const data: StoredSave = {
      ...audio.preferences,
      vibration: VIBE.on,
      progress: engine.exportProgress(),
      stamina: stamina(energy),
      attempt: run === 'idle' ? null : run === 'next' ? 'next' :
        engine.mode === GameMode.CalendarSingle ? engine.calendarIndex : 'main',
      journal,
    };
    const before = saveSlot.notice;
    saveSlot.save(data);
    if (saveSlot.notice && before !== saveSlot.notice) showToast(saveSlot.notice, undefined, '#ffd085', 3);
  };

  const view = new TableView(plat.canvas);
  let lastTick = -Infinity;
  if (view.showcase) view.showcase.sound = (kind, tone, force, pan) => {
    audio.playFidget(kind === 'coin' && !showTitle ? 'drop' : kind, tone, force, pan);
    const notch = kind === 'tooth' || kind === 'groove';
    if (showTitle && kind !== 'felt' && (notch || force >= 0.8) && plat.now() - lastTick > (notch ? 120 : 90)) {
      lastTick = plat.now();
      plat.vibrate('light');
    }
  };

  // Wake real rounded Chinese webfont immediately for crisp Canvas2D & stamped coin numerals
  if (HAS_DOM && document.fonts?.load) {
    for (const weight of [700, 900]) {
      Promise.resolve().then(() => document.fonts.load(weight + ' 18px MintRounded')).catch(() => {});
    }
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

  const showToast = (text: string, subText?: string, color = '#ffe878', dur = 2.0, urgent = false) => {
    toast = { text, subText, color, urgent, alpha: 1, yOff: 0, age: 0, timer: 0, dur };
  };

  let lastMerge = -Infinity;
  view.onLand = (tier, slot, depth, action, offset) => {
    if (!showTitle) audio.playMove(tier, slot, depth, action, offset);
  };
  view.onRail = (kind, slot) => { if (!showTitle) audio.playRail(kind, slot); };
  view.onImpact = (kind, value, slot) => {
    if (showTitle) return;
    if (kind === 'land') {
      plat.vibrate('light');
    } else {
      // A shuffle can produce many simultaneous waves. One sound covers the chord.
      const now = plat.now();
      if (now - lastMerge < 100) return;
      lastMerge = now;
      audio.playMerge(value, current.mode === GameMode.CalendarSingle || value === current.lastOpenedTier, slot);
      plat.vibrate('medium');
    }
  };

  let cleared = 0;
  let newBoard: number | undefined;
  let rewardGold = 0;
  view.onFinale = (kind) => {
    if (showTitle) return;
    if (kind === 'fail') audio.playError();
    else audio.playVictory();
    plat.vibrate('heavy');
    toast = null;
    if (kind === 'level') {
      idleTime = 0;
      celebration = {
        age: 0, level: cleared || current.playerLevel, nextLevel: current.playerLevel,
        goal: current.goals.find(g => g.isRealCheckPoint) ?? current.goals[0], board: newBoard, rewardGold,
      };
    }
    rewardGold = cleared = 0;
    newBoard = undefined;
  };

  const handleEngineEvents = (events: GameEvent[]) => {
    let impact: Extract<GameEvent, { type: 'mechanic_hit' }> | undefined;
    for (const ev of events) {
      if (ev.type === 'select') {
        audio.playSelect(ev.range.end - ev.range.start + 1, ev.slotIndex,
          current.slots[ev.slotIndex]?.coins[ev.range.end]?.tier);
        plat.vibrate('light');
      } else if (ev.type === 'deselect') {
        audio.playDeselect(ev.slotIndex);
      } else if (ev.type === 'rainbow_resolve') {
        audio.playRail('star', ev.slotIndex);
      } else if (ev.type === 'merge') {
        if (ev.isNewTier) {
          const reward = nextStamp(journal);
          showToast('合成了 ' + ev.toTier + ' 号新币',
            ev.toTier === reward.target ? '可在设置里的藏币册领取道具' : undefined, '#ffe578', 1.65);
        }
      } else if (ev.type === 'deal') {
        audio.playDeal(ev.dealtSlots.length);
        plat.vibrate('light');
        if (ev.isHardDeal) {
          showToast('这次多发了几枚，先凑齐同色币', undefined, '#ffcd8e', 1.65);
        }
      } else if (ev.type === 'mechanic_hit') {
        // One merge can hit several obstacles at once. Prioritise a real break.
        if (!impact || (ev.broken && !impact.broken)) impact = ev;
      } else if (ev.type === 'slot_unlocked') {
        audio.playSlotUnlock(ev.slotIndex);
        plat.vibrate('medium');
        if (!ev.auto) showToast('新币槽已开启', undefined, '#a2ffc9', 1.25);
      } else if (ev.type === 'level_up') {
        cleared = Math.max(1, ev.newLevel - ev.levelsGained);
        rewardGold += ev.rewardGold;
      } else if (ev.type === 'board_change') {
        newBoard = ev.newBoardIndex + 1;
        rewardGold += 350;
      } else if (ev.type === 'win_streak_reward') {
        audio.playSlotUnlock();
        const desc =
          ev.rewardType === WinStreakRewardType.RainbowCoin
            ? '获得 1 枚星星币'
            : ev.rewardType === WinStreakRewardType.HighTierCoin
              ? `获得 1 枚 ${ev.tier ?? ''} 号币`
              : `获得 ${ev.amount} 金币`;
        const stamp = nextStamp(journal);
        if (events.some(e => e.type === 'merge' && e.isNewTier && e.toTier === stamp.target)) {
          showToast('连胜' + desc, '新币已入册，点设置可领道具', '#ffe478', 2.3);
        } else showToast('连胜奖励', desc, '#ffe478', 2.2);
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
        if (ev.type === 'calendar_win') dayResult = recordClear(journal, current, ev.rewardGold);
        toast = null;
        videoStatus = playVideo ? 'ready' : 'off';
      } else if (ev.type === 'mistake') {
        audio.playError();
        if (ev.reason === 'no_space_to_deal') showToast('币槽已满，先挪出空位', undefined, '#ffd085', 1.3);
        else if (ev.reason === 'not_enough_gold')
          showToast('金币不足，合成硬币可以赚取金币', undefined, '#ffd085', 1.4);
        else if (ev.reason === 'blocked_edge') showToast('先解开最前面的障碍', '点设置中的玩法说明查看机关', '#ffd085', 1.7);
        else if (ev.reason === 'locked') {
          const at = current.slots[ev.slotIndex]?.openAtPlayerLevel;
          showToast(current.mode === GameMode.CalendarSingle ? '本关不使用这个槽' :
            at && at > current.playerLevel ? '第 ' + at + ' 关免费开启' : '请先开启前一个币槽', undefined, '#ffd085', 1.3);
        }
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
    if (impact) {
      audio.playMechanicHit(impact.kind, impact.broken);
      if (impact.broken) plat.vibrate('medium');
    }
  };

  const syncAll = (events = engine.drainEvents()) => {
    if (!current || current.slots !== engine.slots || current.mode !== engine.mode || showTitle) {
      lastTool = BoosterType.None;
      toast = null;
      idleTime = 0;
      cleared = rewardGold = 0;
      newBoard = undefined;
      celebration = undefined;
    }
    current = engine.getSnapshot();
    const nextStar = !showTitle ? starCoach(current, star?.starUid) : null;
    if (nextStar?.starUid !== star?.starUid || nextStar?.sourceSlot !== star?.sourceSlot ||
        nextStar?.targetSlot !== star?.targetSlot || nextStar?.reveal !== star?.reveal) starTime = 0;
    star = nextStar;
    if (current.mode === GameMode.MainCampaign) journal.highest = Math.max(journal.highest, current.lastOpenedTier);
    lease = current.slots.find((s) => s.state === SlotState.RentOpened);
    if (!(__GM_ENABLED__ && (preview || gm?.active))) run = runAfterEvents(run, events);
    handleEngineEvents(events);
    const resolved = events.find(ev => ev.type === 'rainbow_resolve');
    if (resolved?.type === 'rainbow_resolve' && !events.some(ev => ev.type === 'level_up')) {
      showToast('星星币变成了 ' + resolved.resolvedTier + ' 号币', '同号凑满十枚即可合成', '#ffe578', 1.55);
    }
    view.setValidTargetSlots(validTargets(engine, current));
    view.sync(current, events);
    if (current.mode === GameMode.CalendarSingle && current.calendarStatus === 'playing' &&
        events.some(e => e.type === 'move' || e.type === 'booster_used') && !hasCalendarMove(current.slots)) {
      showToast('暂时无法继续整理', current.canUndo ? '可撤销上一步，或用洗牌重新整理' : '可用洗牌，或从设置中重试', '#ffdb8a', 2.6);
    }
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

  const staging = () => !!(view.showcase?.moving || view.finishingLevel || celebration);
  const playable = () =>
    !staging() && !showTitle &&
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

  const trial = () => __GM_ENABLED__ && (preview || gm?.active);
  const leaveBoard = () => {
    if (engine.mode === GameMode.CalendarSingle) engine.leaveCalendar();
    else if (!showTitle && run === 'playing' && !trial()) engine.restartFromCheckpoint(true);
    if (!trial()) run = 'idle';
    drawerOpen = false;
    showTitle = true;
    toast = null;
    syncAll();
    persist();
  };

  // Defer the exact input until the player chooses to watch. A failed revive
  // never spends stamina, and no ad reward can be stored for a different run.
  const payForPlay = (hit: HitRegion2D, watched: boolean, revive?: () => boolean) => {
    if (trial()) return !revive || revive();
    if (!saveSlot.isCurrent()) {
      showToast('其他窗口已更新进度，请刷新后再玩', undefined, '#ffd085', 3, true);
      return false;
    }
    const next = watched ? stamina(energy) : spendStamina(energy);
    if (!next) {
      const previous = { drawerOpen, drawerTab, board: engine.slots };
      drawerOpen = true;
      drawerTab = 'energy';
      offer.request(ok => {
        drawerOpen = previous.drawerOpen;
        drawerTab = previous.drawerTab;
        if (ok && engine.slots === previous.board) runButton(hit, true);
      });
      return false;
    }
    if (revive && !revive()) return false;
    energy = next;
    run = 'playing';
    return true;
  };

  const enterDay = (index: number, hit: HitRegion2D, watched: boolean) => {
    if (!CALENDAR_LEVELS[index - 1]) return;
    if (engine.mode === GameMode.CalendarSingle && engine.calendarIndex === index && engine.calendarStatus === 'playing') {
      drawerOpen = false;
      return;
    }
    const abandoning = run === 'playing' && !showTitle && !trial();
    if (!payForPlay(hit, watched)) return;
    if (engine.mode === GameMode.CalendarSingle) engine.leaveCalendar();
    else if (abandoning) engine.restartFromCheckpoint(true);
    drawerOpen = showTitle = false;
    dayResult = '';
    engine.startCalendarLevel(index);
    syncAll();
    persist();
  };

  const openDay = (index: number) => {
    if (!CALENDAR_LEVELS[index - 1]) return;
    day = index;
    calendarPage = Math.floor((day - 1) / calendarsPerPage);
    drawerOpen = true;
    drawerTab = 'day';
  };

  if (interrupted && !trial()) {
    if (typeof interrupted === 'number') openDay(interrupted);
    persist();
    if (!saveSlot.notice) showToast('上局中途退出，挑战失败，请重新开始', undefined, '#ffd085', 3, true);
  }

  const requestHint = () => {
    // A suggested source may differ from the current selection. Return the
    // selected stack to its groove before placing a guide on another pair.
    if (engine.selectedSlot !== null) {
      engine.activateBooster(BoosterType.None);
      syncAll();
    }
    const hint: MoveHintResult = star
      ? { kind: 'move', sourceSlot: star.sourceSlot, targetSlot: star.targetSlot }
      : engine.getHint();
    activeHint = hint.kind === 'none' ? null : hint;
    view.setHintSlots(hint.kind === 'move' ? [hint.sourceSlot, hint.targetSlot] : null);
    if (hint.kind === 'deal') view.hintDeal();
    return hint;
  };

  const watchVideo = async (tool?: BoosterType) => {
    if (!playVideo || videoStatus === 'playing' || !(tool ? engine.canRefill : engine.canRentToContinue)) return;
    const board = engine.slots;
    videoStatus = 'playing';
    audio.setVisible(false);
    const result = await playVideo().catch(() => 'error' as const);
    audio.setVisible(!suspended);
    videoStatus = result === 'completed' ? 'ready' : result;
    if (result !== 'completed' || board !== engine.slots) return;
    if (tool) {
      if (purchase !== tool || !engine.refillBooster(tool)) return;
      purchase = BoosterType.None;
      syncAll();
      persist();
      showToast('获得 1 次' + toolNames[tool], undefined, '#a2ffc9', 1.4);
    } else {
      // A full rescue ad covers this action even if the free daily plays ran out.
      if (!trial() && !saveSlot.isCurrent()) return;
      if (engine.rentToContinue('video')) {
        if (!trial()) energy = spendStamina(energy) ?? stamina(energy);
        syncAll();
        persist();
      }
    }
  };

  const switchProfile = (profile: Profile) => {
    cancelInput();
    engine = profile.engine;
    journal = profile.journal;
    showTitle = profile.showTitle;
    audio.restore(profile);
    VIBE.on = profile.vibration;
    dayResult = profile.dayResult;
    drawerOpen = false;
    slotOffer = undefined;
    purchase = BoosterType.None;
    lastTool = BoosterType.None;
    activeHint = null;
    view.setHintSlots(null);
    view.preview?.setGoals(null);
    journalReceipt = '';
    idleTime = 0;
    controls = makeControls();
    syncAll();
  };

  const runButton = (hit: HitRegion2D, watched = false): void => {
    if (offer.phase !== 'idle') {
      if (hit.id === 'close_drawer') offer.cancel();
      if (hit.id === 'watch') void offer.watch();
      return;
    }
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
    if (hit.id !== 'drawer_noop' && hit.id !== 'btn_scene' && hit.id !== 'btn_room_volume' && hit.id !== 'btn_effects' && hit.id !== 'btn_mute')
      audio.playButton();
    if (__GM_ENABLED__ && gm && hit.id.startsWith('gm_')) {
      if ((hit.id === 'gm_badge' && gm.active && !drawerOpen) ||
          (hit.id === 'gm_open' && drawerOpen && drawerTab === 'settings')) {
        drawerOpen = true;
        gm.select(engine);
        drawerTab = 'gm';
        return;
      }
      if (!drawerOpen || drawerTab !== 'gm') return;
      switch (hit.id) {
        case 'gm_main': gm.calendar = false; break;
        case 'gm_calendar': gm.calendar = true; break;
        case 'gm_step': gm.step(hit.payload); break;
        case 'gm_fresh':
        case 'gm_copy':
        case 'gm_jump': {
          const action = hit.id === 'gm_fresh' ? 'fresh' : hit.id === 'gm_copy' ? 'copy' : 'jump';
          if (action === 'copy' && gm.active) break;
          switchProfile(gm.start({ engine, journal, showTitle, ...audio.preferences, vibration: VIBE.on, dayResult }, action));
          if (action === 'copy') drawerOpen = true;
          break;
        }
        case 'gm_return': {
          const original = gm.restore();
          if (original) switchProfile(original);
          break;
        }
        case 'gm_gold':
        case 'gm_tools':
        case 'gm_no_gold':
        case 'gm_no_tools':
          if (gm.active) {
            gm.adjust(engine, hit.id);
            syncAll();
          }
          break;
      }
      return;
    }
    if (__GM_ENABLED__ && GM) {
      switch (hit.id) {
        case 'title_demo_lategame':
          showTitle = false;
          drawerOpen = false;
          engine.startMainCampaign('full', 151);
          engine.deal();
          syncAll();
          showToast('高阶机关体验!', 'Stage 152 · 帘幕 / 隐藏币 / 冰封已开启', '#ffe278', 2.2);
          return;
        case 'open_drawer_camp':
          drawerOpen = true;
          drawerTab = 'campaign';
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
      }
    }
    switch (hit.id) {
      case 'title_start_main':
        if (!showTitle || !payForPlay(hit, watched)) return;
        if (!engine.isNoMoreMoves) {
          view.showcase?.start();
          audio.setTransitioning(!!view.showcase?.moving);
        }
        showTitle = drawerOpen = false;
        engine.resumeMainCampaign();
        syncAll();
        persist();
        return;
      case 'title_start_calendar':
        enterDay(engine.calendarIndex || 1, hit, watched);
        return;
      case 'go_lobby':
      case 'switch_main':
        leaveBoard();
        return;
      case 'open_drawer':
        drawerOpen = true;
        drawerTab = 'settings';
        persist();
        return;
      case 'open_journal':
        journalReceipt = '';
        journalPage = Math.floor((journal.highest - 1) / PAGE_SIZE);
        drawerTab = 'journal';
        drawerOpen = true;
        return;
      case 'journal_page':
        if (hit.payload >= 0 && hit.payload <= Math.floor(journal.highest / PAGE_SIZE)) journalPage = hit.payload;
        return;
      case 'collect_stamp': {
        const reward = nextStamp(journal);
        if (drawerOpen && drawerTab === 'journal' && collectStamp(journal, hit.payload, engine.boosterCounts)) {
          journalReceipt = '已领取 ' + toolNames[reward.tool] + ' ×1';
          audio.playSlotUnlock();
          plat.vibrate('medium');
          syncAll();
          persist();
        }
        return;
      }
      case 'buy_slot': {
        if (!drawerOpen || drawerTab !== 'slot' || !slotOffer || slotOffer.index !== hit.payload) return;
        const { index, price } = slotOffer;
        drawerOpen = false;
        const target = engine.slots[index];
        if (target?.state === SlotState.Purchaseable && target.price === price &&
            engine.gold >= price && engine.mode === GameMode.MainCampaign && !engine.activeBooster &&
            engine.selectedSlot === null && !engine.isNoMoreMoves) {
          engine.tapSlot(index);
          syncAll();
        }
        return;
      }
      case 'open_drawer_cal': {
        if (engine.mode === GameMode.CalendarSingle) persist();
        const latest = showTitle && Array.from(engine.pausedDays.keys()).pop();
        if (latest) openDay(latest);
        else openCalendar();
        return;
      }
      case 'close_drawer':
        drawerOpen = false;
        return;
      case 'drawer_tab':
      case 'help_topic':
        if (hit.payload === 'campaign' && !GM) return;
        if (hit.payload === 'calendar') openCalendar();
        else drawerTab = hit.payload;
        return;
      case 'cal_page':
        calendarPage = hit.payload;
        return;
      case 'back_calendar':
        drawerTab = 'calendar';
        return;
      case 'pick_calendar':
        openDay(hit.payload);
        return;
      case 'enter_day':
        if (drawerOpen && drawerTab === 'day' && hit.payload === day) enterDay(day, hit, watched);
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
            current.mode === GameMode.CalendarSingle ? '可用洗牌或重试' :
              current.canDeal ? '盘面较挤，留好空位再发币' : '请先开启空槽或使用道具',
            '#ffe578',
            1.5,
          );
        }
        return;
      }
      case 'rescue_tool':
      case 'rescue_gold':
        if (payForPlay(hit, watched, () => engine.rentToContinue(hit.id === 'rescue_tool' ? 'tool' : 'gold'))) {
          syncAll();
          persist();
        }
        return;
      case 'rescue_video':
        void watchVideo();
        return;
      case 'btn_restart':
      case 'btn_checkpoint_retry':
        if (showTitle || (!drawerOpen && !engine.isNoMoreMoves && engine.calendarStatus === 'playing') ||
            !payForPlay(hit, watched)) return;
        drawerOpen = false;
        engine.restartFromCheckpoint();
        syncAll();
        persist();
        return;
      case 'cal_revive':
        if (payForPlay(hit, watched, () => engine.reviveCalendarLevel())) {
          syncAll();
          persist();
        }
        return;
      case 'cal_next': {
        const next = nextChallenge(engine.calendarIndex, engine.completedCalendars);
        if (next) openDay(next);
        else openCalendar();
        return;
      }
      case 'btn_vibe':
        VIBE.on = !VIBE.on;
        if (VIBE.on) plat.vibrate('light');
        persist();
        return;
      case 'btn_scene':
        if (!drawerOpen || drawerTab !== 'ambience' || !isScene(hit.payload)) return;
        audio.chooseScene(hit.payload);
        persist();
        return;
      case 'btn_room_volume':
        if (!drawerOpen || drawerTab !== 'ambience' || !isVolume(hit.payload)) return;
        audio.chooseVolume(hit.payload);
        persist();
        return;
      case 'btn_effects':
        audio.toggleEffects();
        audio.playButton();
        persist();
        return;
      case 'btn_mute':
        audio.muted = !audio.muted;
        audio.playButton();
        persist();
        return;
      default:
        return;
    }
  };

  const makeControls = (): TableControls => new TableControls(engine, view, {
    snapshot: () => current,
    playing: playable,
    sync: syncAll,
    button: runButton,
    toolReady,
    useTool,
    offerSlot: (index) => {
      const s = current.slots[index];
      if (s?.state !== SlotState.Purchaseable || !playable()) return;
      slotOffer = { index, price: s.price };
      drawerTab = 'slot';
      drawerOpen = true;
      audio.playButton();
    },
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

  let controls = makeControls();
  if (__GM_ENABLED__ && HAS_DOM && !trial() && !interrupted && new URLSearchParams(location.search).get('play') === '1') {
    runButton({ id: 'title_start_main', x: 0, y: 0, w: 0, h: 0 });
  }
  const cancelInput = () => {
    controls.cancel();
    view.showcase?.cancel();
    dealKeyDown = false;
    view.setDealHeld(false, true);
  };

  plat.onResize((w, h, nextDpr) => {
    cancelInput();
    cssW = w;
    cssH = h;
    view.resize(cssW, cssH, nextDpr, plat.safeArea());
  });

  const skipCelebration = () => {
    if (celebration && celebration.age > 0.24)
      celebration.age = Math.max(celebration.age, CELEBRATION_SECONDS - CELEBRATION_EXIT);
  };
  plat.onPointer((type, pt) => {
    if (staging()) {
      if (type === 'down') skipCelebration();
      if (controls.busy) cancelInput();
      return;
    }
    if (type === 'down') {
      if (controls.busy || view.showcase?.interacting || dealKeyDown || (pt.raw?.button != null && pt.raw.button !== 0)) return;
      audio.unlock();
      idleTime = 0;
    } else if (!controls.busy && !view.showcase?.interacting) return;
    if (type === 'down' && pt.raw?.pointerId != null) {
      try {
        plat.canvas.setPointerCapture?.(pt.raw.pointerId);
      } catch {
        /* Native mini game surfaces handle capture themselves. */
      }
    }
    if (type === 'move' && pt.raw?.pointerType === 'mouse' && pt.raw.buttons === 0) type = 'cancel';
    if (showTitle && !drawerOpen && !controls.busy && view.lobbyPointer(type, pt.id, pt.x, pt.y, plat.now())) return;
    controls.pointer(type, pt);
  });

  // Keyboard shortcuts on desktop (Space holds plunger down, releases to deal!)
  plat.onKey((type, code) => {
    if (staging()) {
      if (type === 'down' && (code === 'Enter' || code === 'Space')) skipCelebration();
      return;
    }
    if (videoStatus === 'playing') return;
    if (controls.busy || view.showcase?.interacting || (dealKeyDown && code !== 'Space')) {
      if (type === 'down' && code === 'Escape') cancelInput();
      return;
    }
    if (offer.phase !== 'idle') {
      if (code === 'Escape' && type === 'down') offer.cancel();
      return;
    }
    if (drawerOpen && code === 'Escape' && type === 'down') {
      if (drawerTab === 'ambience') drawerTab = 'settings';
      else drawerOpen = false;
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
    celebration = undefined;
    cancelInput();
    purchase = BoosterType.None;
    activeHint = null;
    view.setHintSlots(null);
    toast = null;
    idleTime = 0;
  };
  if (__GM_ENABLED__) G.__POCKET_SORT_QA__ = {
    isReady: () => view.isReady(),
    renderer: view.preview?.renderer,
    getState: () => ({
      energy: stamina(energy),
      offer: offer.phase,
      showTitle,
      drawerOpen,
      drawerTab,
      calendarPage,
      muted: audio.muted, effects: audio.effects, scene: audio.scene,
      roomVolume: audio.roomVolume, roomStatus: audio.roomStatus,
      vibration: VIBE.on,
      pressing: controls.busy,
      entering: !!view.showcase?.moving,
      celebrating: celebration,
      star,
      trial: !!gm?.active,
      trialLevel: gm?.level,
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
      view.preview?.setGoals(goals);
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
  let contextLost = false;
  const resume = () => {
    if (contextLost || (HAS_DOM && document.hidden)) return;
    cancelInput();
    suspended = false;
    audio.setVisible(videoStatus !== 'playing');
    prevTime = plat.now();
  };
  const mini = typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : null;
  if (mini) {
    mini.onHide?.(pause);
    mini.onShow?.(resume);
  } else if (HAS_DOM) {
    plat.canvas.addEventListener('webglcontextlost', () => {
      contextLost = true;
      pause();
    });
    plat.canvas.addEventListener('webglcontextrestored', () => {
      contextLost = false;
      resume();
    });
    window.addEventListener('blur', cancelInput);
    plat.canvas.addEventListener?.('lostpointercapture', (event) =>
      controls.pointer('cancel', { id: event.pointerId, x: 0, y: 0 }),
    );
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()));
  }

  let boot = HAS_DOM ? document.getElementById('boot') : null;
  const frame = () => {
    plat.raf(frame);
    if (suspended) return;
    // Mini-game frame timestamps can have a different origin than Date.now().
    const now = plat.now();
    const elapsed = Math.max(0, (now - prevTime) / 1000);
    const dt = Math.min(0.05, Math.max(0.001, elapsed));
    prevTime = now;
    clock += dt;
    offer.tick(elapsed);

    if (celebration) {
      celebration.age += Math.min(0.08, elapsed);
      if (celebration.age >= CELEBRATION_SECONDS) celebration = undefined;
    }
    if (!showTitle && !drawerOpen && !purchase && !staging()) {
      if (star && view.canTeachStar) starTime += dt;
      const leaseBucket = lease ? Math.ceil(lease.rentTimeLeft / 10) : 0;
      const dayClock = engine.calendarTimerStarted ? Math.ceil(engine.timeLeft / 10) : 0;
      engine.tick(elapsed);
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
        !activeHint && !star &&
        engine.selectedSlot === null &&
        engine.activeBooster === BoosterType.None
      ) {
        const level = current.mode === GameMode.CalendarSingle ? current.calendarIndex : engine.playerLevel;
        const idx = Math.max(0, Math.min(hintCfg.idleDelaySecondsByLevel.length - 1, level - 1));
        const delay = hintCfg.idleDelaySecondsByLevel[idx] ?? 6;
        idleTime += dt;
        const lastAutoLevel = current.mode === GameMode.MainCampaign ? 2 : hintCfg.idleDelaySecondsByLevel.length;
        if (idleTime >= delay && level <= lastAutoLevel) {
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
    // The saved campaign can be stuck while its owner is back in the lobby.
    // Only the current board should own the outcome and its pointer shield.
    const modalOpen = !showTitle && !drawerOpen &&
      (snap.mode === GameMode.CalendarSingle ? snap.calendarStatus !== 'playing' : snap.isNoMoreMoves);

    view.update(dt, { showTitle, drawerOpen, modalOpen, snap });
    audio.setTransitioning(!!view.showcase?.moving);
    view.render({
      snap, celebration, star, starTime, energy: stamina(energy).points, offer,
      muted: audio.muted, effects: audio.effects, scene: audio.scene,
      roomVolume: audio.roomVolume, roomStatus: audio.roomStatus,
      vibration: VIBE.on,
      showTitle,
      drawerOpen,
      drawerTab,
      calendarPage,
      completedCalendars: engine.completedCalendars,
      pausedDays: engine.pausedDays,
      journal, journalPage, journalReceipt, day, dayResult, slotOffer,
      ...(__GM_ENABLED__ && { gm }),
      saveNotice: __GM_ENABLED__ && (preview || gm?.active) ? '试玩模式 · 本次进度不保存' : saveSlot.notice,
      activeHint,
      purchase,
      toast,
      videoStatus,
      clock,
    });
    if (boot && view.isReady()) {
      boot.remove();
      boot = null;
    }
  };

  plat.raf(frame);
}

if (HAS_DOM) {
  const showRetry = () => {
    const panel = document.getElementById('boot');
    if (!panel) return;
    panel.querySelector('span')!.textContent = '币盘加载遇到问题';
    panel.querySelector('button')!.hidden = false;
  };
  window.addEventListener('error', showRetry, { once: true });
  window.setTimeout(showRetry, 16000);
}
bootstrap();
