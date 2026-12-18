import { describe, expect, it } from 'vitest';
import { welcome } from '../src/core/opinion';
import { Coach } from '../src/core/coach';
import { PocketSortEngine } from '../src/core/engine';
import { CoinType, type GameEvent } from '../src/core/types';

describe('Level introduction and coaching', () => {
  it('never represents an estimate or another level as player votes', () => {
    expect(welcome(6).title).toBe('预计这关很难');
    expect(welcome(1, {level:1, easy:4, hard:0}).title).toBe('预计这关很简单');
    expect(welcome(6, {level:1, easy:25, hard:5}).title).not.toContain('%');
    expect(welcome(6, {level:6, easy:2, hard:7}).title).toBe('78% 的玩家觉得这关很难');
    expect(welcome(2, {level:2, easy:9, hard:1}).title).toBe('90% 的玩家觉得这关很简单');
  });
  it('only praises nine matching, visible coins and never leaks a hidden value', () => {
    const g = new PocketSortEngine();
    const s = g.getSnapshot();
    const target = s.slots.findIndex(slot => slot.coins.length > 0);
    const slot = s.slots[target];
    const coach = new Coach();
    coach.observe(s, []);
    slot.coins = Array.from({length:9}, (_,i) => ({...slot.coins[0],uid:i,tier:2,type:CoinType.Default}));
    const move: GameEvent = {type:'move', srcSlot:0, dstSlot:target, srcStartIdx:1, dstStartIdx:8, movedUids:[8], isGroup:false};
    slot.coins[0].type = CoinType.Hidden;
    coach.observe(s,[move]);
    expect(coach.take(s,0,3)).toBeUndefined();
    slot.coins[0].type = CoinType.Default;
    slot.coins[0].tier = 3;
    coach.observe(s,[move]);
    expect(coach.take(s,0,6)).toBeUndefined();
    slot.coins[0].tier = 2;
    coach.observe(s,[move]);
    expect(coach.take(s,0,9)?.[0]).toContain('还差一枚');
  });
});
