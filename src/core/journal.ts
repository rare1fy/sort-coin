import { CALENDAR_LEVELS } from './data/calendarLevels';
import { BoosterType, SingleLevelFailType, type EngineSnapshot } from './types';

/** Each numbered calendar puzzle pays once, across retries and saved games. */
export const CALENDAR_GOLD = 50;
export const PAGE_SIZE = 15;
const stamps = [
  BoosterType.Hammer, BoosterType.FreeMove, BoosterType.Shuffle, BoosterType.Reverse, BoosterType.RentSlot,
] as const;
const interval = PAGE_SIZE / stamps.length;

export interface Journal {
  highest: number;
  claimed: number;
  /** Most unused seconds / moves in a clear without an extension. Zero is a valid last-move win. */
  best: Record<number, number>;
}

export function readJournal(saved: Partial<Journal> | undefined, tier: number, completed: ReadonlySet<number>): Journal {
  const highest = Math.max(tier, valid(saved?.highest, 1_000_000) ? saved.highest : 0);
  const claimed = valid(saved?.claimed, Math.floor(highest / interval)) ? saved.claimed : 0;
  const best: Journal['best'] = {};
  for (const day of CALENDAR_LEVELS) {
    const record = saved?.best?.[day.index];
    if (completed.has(day.index) && valid(record, Math.max(day.timeLeft, day.movesLeft))) best[day.index] = record;
  }
  return { highest, claimed, best };
}

function valid(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= limit;
}

export function nextStamp(book: Journal) {
  const target = (book.claimed + 1) * interval;
  return { target, ready: book.highest >= target, tool: stamps[book.claimed % stamps.length] };
}

export function collectStamp(book: Journal, target: number, inventory: Record<BoosterType, number>) {
  const stamp = nextStamp(book);
  if (!stamp.ready || stamp.target !== target) return false;
  inventory[stamp.tool]++;
  book.claimed++;
  return true;
}

export function remainingLabel(day: number, value: number) {
  return value + (CALENDAR_LEVELS[day - 1].failType === SingleLevelFailType.Time ? ' 秒' : ' 步');
}

export function recordClear(book: Journal, snap: EngineSnapshot, rewardGold: number) {
  const day = snap.calendarIndex;
  const remaining = snap.calendarFailType === SingleLevelFailType.Time ? Math.ceil(snap.timeLeft) : snap.movesLeft;
  const previous = book.best[day];
  const improved = !snap.calendarRevived && (previous === undefined || remaining > previous);
  if (improved) book.best[day] = remaining;
  const prize = rewardGold ? '首通 +' + rewardGold + ' 金币' : '已通关';
  const result = snap.calendarRevived ? '续关完成' :
    (improved && previous !== undefined ? '新纪录 · ' : '') + '剩余 ' + remainingLabel(day, remaining);
  return prize + '     ' + result;
}

/** Pick the next unfinished puzzle, including gaps before the current page. */
export function nextChallenge(from: number, cleared: ReadonlySet<number>): number | undefined {
  const count = CALENDAR_LEVELS.length;
  for (let i = 0; i < count; i++) {
    const day = (from + i) % count + 1;
    if (!cleared.has(day)) return day;
  }
}
