import { describe, expect, it, vi } from 'vitest';
import { PlayOffer } from '../src/core/playOffer';
import { returnStamina, runAfterEvents, settleRun, spendStamina, stamina } from '../src/core/stamina';

describe('daily starts and revives', () => {
  it('keeps a paid run through consecutive wins and board changes until the next committed play', () => {
    const clear = { type: 'level_up', newLevel: 2, levelsGained: 1, rewardGold: 35 } as const;
    const move = { type: 'move' as const, srcSlot: 0, dstSlot: 1, movedUids: [1], isGroup: false, srcStartIdx: 0, dstStartIdx: 0 };
    expect(runAfterEvents('playing', [move, clear])).toBe('next');
    expect(runAfterEvents('next', [{ type: 'slot_unlocked', slotIndex: 4, auto: true }])).toBe('next');
    expect(runAfterEvents('next', [{ type: 'select', slotIndex: 0, range: { start: 0, end: 0 } }])).toBe('next');
    expect(runAfterEvents('next', [move, clear])).toBe('next');
    expect(runAfterEvents('playing', [{ type: 'board_change', newBoardIndex: 1, firstTier: 10, lastTier: 15 }])).toBe('next');
    expect(runAfterEvents('next', [{ type: 'deal', dealtSlots: [], isHardDeal: false }])).toBe('playing');
    expect(runAfterEvents('next', [move])).toBe('playing');
    expect(runAfterEvents('playing', [{ type: 'calendar_win', levelIndex: 1, firstClear: true, rewardGold: 40 }])).toBe('idle');
  });

  it('returns one point per clear, reserves the next on play, and never refunds an exit', () => {
    const day = new Date(2026, 11, 31, 23, 59);
    const level = { type: 'level_up', newLevel: 2, levelsGained: 1, rewardGold: 35 } as const;
    const board = { type: 'board_change', newBoardIndex: 1, firstTier: 10, lastTier: 15 } as const;
    const first = spendStamina(null, day)!;
    const entry = spendStamina(first, day)!;
    const clear = settleRun('playing', entry, [level, board], day);
    expect(clear).toEqual({run: 'next', energy: first});
    expect(settleRun('next', first, [level], day)).toEqual(clear);
    expect(settleRun('next', first, [{ type: 'slot_unlocked', slotIndex: 4, auto: true }], day)).toEqual(clear);
    const play = settleRun('next', first, [{ type: 'deal', dealtSlots: [], isHardDeal: false }], day);
    expect(play).toEqual({run: 'playing', energy: entry});
    expect(settleRun('playing', entry, [{ type: 'no_more_moves' }], day)).toEqual(play);
    expect(settleRun('idle', entry, [board], day)).toEqual({run: 'idle', energy: entry});
    const revive = spendStamina(entry, day)!;
    const win = settleRun('playing', revive, [{type:'calendar_win', levelIndex: 1, firstClear: false, rewardGold: 0}], day);
    expect(win).toEqual({run: 'idle', energy: entry});
  });

  it('returns only the winning entry, including an ad-funded entry', () => {
    const today = new Date(2026, 11, 31, 23, 59);
    const tomorrow = new Date(2027, 0, 1);
    const entry = spendStamina(undefined, today)!;
    const revive = spendStamina(entry, today)!;
    expect(returnStamina(revive, revive.day, today).points).toBe(2);
    expect(returnStamina(entry, null, today).points).toBe(2);
    const empty = spendStamina(revive, today)!;
    const adWin = returnStamina(empty, empty.day, today);
    expect(adWin.points).toBe(1);
    expect(spendStamina(adWin, today)?.points).toBe(0);
    expect(returnStamina(stamina(null, today), entry.day, today).points).toBe(3);
    expect(returnStamina(revive, revive.day, tomorrow).points).toBe(3);
    const newDay = spendStamina(revive, tomorrow)!;
    expect(returnStamina(newDay, revive.day, tomorrow).points).toBe(2);
  });

  it('shares three plays per local date, with no rolling balance', () => {
    const today = new Date(2026, 11, 31, 23, 59);
    const tomorrow = new Date(2027, 0, 1);
    let state = stamina(undefined, today);
    expect(state.points).toBe(3);
    for (const n of [2, 1, 0]) {
      state = spendStamina(state, today)!;
      expect(state.points).toBe(n);
    }
    expect(spendStamina(state, today)).toBeNull();
    expect(stamina(state, tomorrow).points).toBe(3);
    expect(stamina({ ...state, points: 20 }, today).points).toBe(3);
    expect(stamina({ ...state, points: -2 }, today).points).toBe(0);
  });

  it('uses six foreground seconds only and cancels the exact pending action', async () => {
    const offer = new PlayOffer(null, false);
    const done = vi.fn();
    offer.request(done);
    await offer.watch();
    offer.tick(50);
    expect(done).not.toHaveBeenCalled();
    offer.cancel();
    expect(done).toHaveBeenCalledWith(false);
    offer.request(done);
    await offer.watch();
    for (let i = 0; i < 59; i++) offer.tick(0.1);
    expect(done).toHaveBeenCalledTimes(1);
    offer.tick(0.15);
    offer.tick(0.15);
    expect(done).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenLastCalledWith(true);
  });

  it('does not turn an unavailable real provider into a promotion', async () => {
    const offer = new PlayOffer(null, true);
    const done = vi.fn();
    offer.request(done);
    await offer.watch();
    expect(offer.phase).toBe('error');
    expect(done).not.toHaveBeenCalled();
  });

  it('ignores repeated taps and only accepts an explicit completion', async () => {
    const play = vi.fn().mockResolvedValueOnce('cancelled').mockResolvedValueOnce('completed');
    const offer = new PlayOffer(play, true);
    const done = vi.fn();
    offer.request(done);
    await Promise.all([offer.watch(), offer.watch()]);
    expect(play).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
    await offer.watch();
    expect(done).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledWith(true);
  });
});
