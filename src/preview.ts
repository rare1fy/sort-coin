import type { SoundPreferences } from './audio/sfx';
import { PocketSortEngine } from './core/engine';
import { CALENDAR_LEVELS } from './core/data/calendarLevels';
import { getCampaignData } from './core/progress';
import { readJournal, type Journal } from './core/journal';
import { BoosterType, GameMode } from './core/types';

export interface Profile extends SoundPreferences {
  engine: PocketSortEngine;
  journal: Journal;
  showTitle: boolean;
  vibration: boolean;
  dayResult: string;
}

export const supplies = [BoosterType.Hammer, BoosterType.Shuffle, BoosterType.FreeMove,
  BoosterType.Reverse, BoosterType.RentSlot, BoosterType.Undo] as const;

// A visible level can contain several intermediate goals. Jump to its first one.
export function firstStage(campaign: string, level: number) {
  const { stages, loop } = getCampaignData(campaign);
  const last = stages[stages.length - 1].lvl;
  if (level <= last) return Math.max(0, stages.findIndex(s => s.lvl === level));
  const period = loop.reduce((n, s) => Math.max(n, s.lvl), 1);
  const offset = level - last - 1;
  return stages.length + Math.floor(offset / period) * loop.length +
    Math.max(0, loop.findIndex(s => s.lvl === 1 + offset % period));
}

/** Retain the whole live game, including transient undo history, without writing a second save. */
export class Preview {
  private original?: Profile;
  calendar = false;
  main = 1;
  day = 1;

  get active() { return !!this.original; }
  get level() { return this.calendar ? this.day : this.main; }
  get limit() { return this.calendar ? CALENDAR_LEVELS.length : 10000; }

  select(g: PocketSortEngine) {
    this.calendar = g.mode === GameMode.CalendarSingle;
    this.main = Math.min(10000, g.playerLevel);
    this.day = this.calendar ? g.calendarIndex : (Array.from(g.pausedDays.keys()).pop() ?? 1);
  }

  step(delta: number) {
    if (!Number.isSafeInteger(delta)) return;
    const level = Math.min(this.limit, Math.max(1, this.level + delta));
    if (this.calendar) this.day = level;
    else this.main = level;
  }

  start(current: Profile, action: 'fresh' | 'copy' | 'jump'): Profile {
    const reuse = action === 'jump' && this.active;
    this.original ??= current;
    const engine = reuse ? current.engine : new PocketSortEngine();
    let journal = reuse ? current.journal : readJournal(undefined, engine.lastOpenedTier, new Set());
    if (action === 'copy') {
      engine.importProgress(current.engine.exportProgress());
      journal = { ...current.journal, best: { ...current.journal.best } };
      if (current.engine.mode === GameMode.CalendarSingle) engine.startCalendarLevel(current.engine.calendarIndex, true);
      return { ...current, engine, journal };
    }
    if (action === 'jump') {
      if (this.calendar) engine.startCalendarLevel(this.day);
      else engine.startMainCampaign('full', firstStage('full', this.main));
    }
    return { ...current, engine, journal, showTitle: false, dayResult: '' };
  }

  adjust(engine: PocketSortEngine, action: 'gm_gold' | 'gm_tools' | 'gm_no_gold' | 'gm_no_tools') {
    if (!this.original || engine === this.original.engine) return;
    // A tool armed before clearing supplies must not fire against an empty wallet.
    engine.activateBooster(BoosterType.None);
    if (action === 'gm_gold') engine.gold += 1000;
    if (action === 'gm_no_gold') engine.gold = 0;
    if (action === 'gm_tools' || action === 'gm_no_tools') {
      for (const id of supplies)
        engine.boosterCounts[id] = action === 'gm_tools' ? engine.boosterCounts[id] + 5 : 0;
    }
  }

  restore() {
    const original = this.original;
    this.original = undefined;
    return original;
  }
}
