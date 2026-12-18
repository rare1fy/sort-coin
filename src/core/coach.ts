import { isSlotActive } from './slotRules';
import { CoinType, GameMode, type GameEvent, type EngineSnapshot } from './types';

type Cue = [title: string, hint?: string, tint?: string, slot?: number];
const celebrate = ['好眼力！', '这手漂亮！', '腾得巧！', '手法真稳！'];
const mergePraise = ['合得漂亮！', '高手！', '妙手！', '一气呵成！'];
// Only keep the most recent useful cue. Feedback follows actual actions;
// a rescue or a chain takes precedence over a routine placement.
export class Coach {
  private board = '';
  private empty = 0;
  private chain = 0;
  private rotation = 0;
  private pending?: Cue;
  private last = -10;
  private seenTight = false;
  private nudged = false;
  observe(s: EngineSnapshot, events: GameEvent[]) {
    const daily = s.mode === GameMode.CalendarSingle;
    const board = daily ? 'cup' + s.calendarIndex : 'main' + s.playerLevel + '/' + s.lossCount;
    const free = s.slots.filter(slot => isSlotActive(slot) && !slot.coins.length).length;
    if (this.board !== board) {
      this.board = board;
      this.chain = 0;
      this.empty = free;
      this.nudged = this.seenTight = false;
      this.pending = daily ? ['这关看你大显身手！', '用较少的步数收齐同号币，排名更靠前'] :
        s.lossCount ? ['再来一次，你已经看懂这盘了', '先腾出一个空槽，后面更好挪'] :
        undefined;
      return;
    }
    const made = events.filter(e => e.type === 'merge' || e.type === 'slot_complete').length;
    const moved = events.find(e => e.type === 'move');
    const merged = events.find(e => e.type === 'merge' || e.type === 'slot_complete');
    if (events.some(e => e.type === 'deal')) {
      this.chain = 0;
      if (this.pending?.[3] !== undefined) this.pending = undefined;
    }
    this.chain += made;
    if (events.some(e => e.type === 'booster_used')) this.pending = ['用得巧！这一步很关键'];
    if (this.empty === 0 && free > 0 && moved) {
      // A completed stack can free the destination even on a partial move.
      const empty = s.slots.findIndex(slot => isSlotActive(slot) && !slot.coins.length);
      this.pending = ['绝妙解围！', undefined, '#a2ffc9', empty];
    } else if (made && (this.chain === 3 || this.chain > 0 && this.chain % 5 === 0 || made > 1)) {
      this.pending = [this.chain + ' 连！太强了！', undefined, '#ffdf67', merged?.slotIndex];
    } else if (made || moved && free > this.empty) {
      const lines = made ? mergePraise : celebrate;
      this.pending = [lines[this.rotation++ % lines.length], undefined, '#ffe578', merged?.slotIndex ?? moved?.srcSlot];
    } else if (events.some(e => {
      if (e.type !== 'move') return false;
      const coins = s.slots[e.dstSlot]?.coins;
      return coins?.length === 9 && coins.every(c => c.type === CoinType.Default && c.tier === coins[0].tier);
    })) {
      this.pending = ['眼光真准！还差一枚就能凑满'];
    }
    this.empty = free;
    if (!daily && !free && !this.seenTight && s.playerLevel >= 3 && s.boardFullness > 0.72) {
      this.pending = ['还有机会，先别急着发币', '试试洗牌或租槽，给下一手腾点空间'];
      this.seenTight = true;
    }
  }
  take(s: EngineSnapshot, idle: number, now: number): Cue | undefined {
    if (s.isNoMoreMoves || s.calendarStatus !== 'playing' || s.selectedSlot !== null || s.activeBooster ||
        now - this.last < 2.5) return;
    if (!this.pending && !this.nudged && idle >= 6 && s.mode === GameMode.MainCampaign && s.playerLevel >= 3) {
      this.pending = ['慢慢来，找准这一手', '点右上角灯泡看看怎么挪'];
      this.nudged = true;
    }
    const cue = this.pending;
    if (cue) { this.pending = undefined; this.last = now; }
    return cue;
  }
}
