import type { GameEvent } from './types';

export type RunState = 'idle' | 'playing' | 'next';

// Winning takes priority over the action that caused it. The new checkpoint
// is part of this run and cannot be abandoned until the first committed play.
export function runAfterEvents(run: RunState, events: readonly GameEvent[]): RunState {
  if (run === 'idle') return run;
  let next = run;
  for (const e of events) {
    if (e.type === 'calendar_win') return 'idle';
    if (e.type === 'level_up' || e.type === 'board_change') return 'next';
    if (e.type === 'move' || e.type === 'deal' || e.type === 'booster_used' ||
        (e.type === 'slot_unlocked' && !e.auto)) next = 'playing';
  }
  return next;
}

// An entry reserves one daily point (or a completed ad). Only a win returns it.
// Keep the reservation in memory so closing a game cannot refund an unfinished run.
export const STAMINA_MAX = 3;
export interface Stamina { day: string; points: number }

export function stamina(value: unknown, now = new Date()): Stamina {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
  const saved = value as Partial<Stamina> | null;
  const points = saved?.day === day && Number.isInteger(saved.points)
    ? Math.max(0, Math.min(STAMINA_MAX, saved.points!)) : STAMINA_MAX;
  return { day, points };
}

export function spendStamina(value: unknown, now = new Date()): Stamina | null {
  const state = stamina(value, now);
  return state.points > 0 ? { ...state, points: state.points - 1 } : null;
}

export function returnStamina(value: Stamina, reservedDay: string | null, now = new Date()): Stamina {
  const current = stamina(value, now);
  if (reservedDay !== current.day) return current;
  return { ...current, points: Math.min(STAMINA_MAX, current.points + 1) };
}

// There is no "next level" button on the main board. The first actual move
// on the earned checkpoint is its entry, not the automatic unlock or banner.
export function settleRun(
  run: RunState, energy: Stamina, events: readonly GameEvent[], now = new Date(),
): { run: RunState; energy: Stamina } {
  const next = runAfterEvents(run, events);
  if (run === 'playing' && next !== 'playing') {
    energy = returnStamina(energy, energy.day, now);
  } else if (run === 'next' && next === 'playing') {
    // A completed board always just returned one point, even after an ad.
    energy = spendStamina(energy, now)!;
  }
  return { run: next, energy };
}
