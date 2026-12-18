import { describe, expect, it } from 'vitest';
import {
  CELEBRATION_EXIT,
  CELEBRATION_SECONDS,
  celebrationVoteAt,
  drawCelebration,
  type Celebration,
} from '../src/present/celebration';

const win: Celebration = {
  level: 17,
  nextLevel: 18,
  age: 0.8,
  rewardGold: 65,
  goal: { coinTier: 9, remaining: 3 },
};

// Track the actual text anchors, including the scaled/translated landscape layout.
function render(s: Celebration, w = 390, h = 844, at?: (text: string, x: number, y: number) => void) {
  const labels: string[] = [];
  let frame = { x: 0, y: 0, sx: 1, sy: 1 };
  const stack: (typeof frame)[] = [];
  const gradient = () => ({ addColorStop() {} });
  const c = new Proxy({
    globalAlpha: 1,
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    save() { stack.push({ ...frame }); },
    restore() { frame = stack.pop()!; },
    translate(x: number, y: number) {
      frame.x += x * frame.sx;
      frame.y += y * frame.sy;
    },
    scale(x: number, y: number) { frame.sx *= x; frame.sy *= y; },
    fillText(text: string, x: number, y: number, maxWidth: number) {
      const cx = frame.x + x * frame.sx;
      const cy = frame.y + y * frame.sy;
      const space = Math.min(cx, w - cx);
      expect(space, text).toBeGreaterThan(0.5 * maxWidth * Math.abs(frame.sx));
      expect(Math.min(cy, h - cy), text).toBeGreaterThan(0);
      at?.(text, cx, cy);
      labels.push(text);
    },
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  drawCelebration(c as unknown as CanvasRenderingContext2D, w, h, 'Test', s);
  expect(stack).toHaveLength(0);
  return labels;
}

describe('Campaign promotion', () => {
  it('shows the actual completed level, reward and primary objective, including a board change', () => {
    expect(render(win)).toEqual(expect.arrayContaining(['第 17 关', '+65', '第 18 关目标', '9', '×3', '点击继续']));
    const unlock = render({ ...win, rewardGold: 415, board: 2 });
    expect(unlock).toContain('解锁第 2 个币盘');
    expect(unlock).toContain('+415');
    expect(unlock).not.toContain('+65');
  });

  it('keeps all text within the screen on a compact phone, a landscape view and a short webview', () => {
    for (const [w, h] of [[320, 495], [568, 260], [844, 390], [335, 225], [240, 300]]) {
      const labels = render({ ...win, level: 9999, nextLevel: 10000, board: 14 }, w, h);
      expect(labels).toContain('第 9999 关');
      expect(labels).toContain('第 10000 关目标');
    }
  });

  it('never fabricates earnings or a target when only the next level is available', () => {
    const labels = render({ ...win, rewardGold: 0, goal: undefined });
    expect(labels).toContain('进入第 18 关');
    expect(labels).not.toContain('金币');
    expect(labels.some(s => s.includes('+') || s.includes('×'))).toBe(false);
  });

  it('maps only the two optional vote labels to their actual screen positions', () => {
    for (const [w, h] of [[390, 844], [320, 495], [568, 260], [844, 390]]) {
      for (const s of [win, { ...win, board: 2, age: 0.26, vote: 'hard' as const }]) {
        const text = render(s, w, h, (label, x, y) => {
          const vote = label === '简单' ? 'easy' : label === '很难' ? 'hard' : undefined;
          expect(celebrationVoteAt(x, y, w, h, s), label).toBe(vote);
          if (!vote) return;
          expect(celebrationVoteAt(x, y, w, h, { ...s, hideVote: true })).toBeUndefined();
          expect(celebrationVoteAt(x, y, w, h, { ...s, age: 0.18 })).toBeUndefined();
          expect(celebrationVoteAt(x, y, w, h, { ...s, age: CELEBRATION_SECONDS - 0.1 })).toBeUndefined();
        });
        expect(text).toEqual(expect.arrayContaining(['这关感觉如何？', '简单', '很难', '点击继续']));
      }
    }
    const hidden = render({ ...win, hideVote: true });
    expect(hidden).not.toContain('这关感觉如何？');
    expect(hidden).not.toContain('简单');
    expect(hidden).not.toContain('很难');
    expect(hidden).toContain('点击继续');
  });

  it('still renders the home prompt on early dismissal and clears the HUD at the deadline', () => {
    const age = CELEBRATION_SECONDS - CELEBRATION_EXIT;
    expect(render({ ...win, age })).toContain('点击继续');
    for (const time of [-1, 0, Number.NaN, CELEBRATION_SECONDS, 100]) {
      expect(render({ ...win, age: time })).toEqual([]);
    }
  });
});
