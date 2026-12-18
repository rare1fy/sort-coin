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

// A local calendar day grants three starts or revives, shared across modes.
// A completed ad authorizes only the requested action, never a stored credit.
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
