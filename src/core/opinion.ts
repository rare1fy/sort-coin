import { difficultyLabel } from './pressure';

export type Vote = 'easy' | 'hard';
export interface Opinion { level: number; easy: number; hard: number; mine?: Vote }
export interface Greeting { level: number; age: number; title: string; tip: string }

const tips = [
  '同号凑满十枚就能合成，试试你的第一手！',
  '手感来了！用空槽中转，凑满十枚再升级',
  '你已摸到门道，先腾一槽，再接不同色的币',
  '看你的布局了，先合最满的一叠',
  '先合再发，必要时用锤子腾出一槽',
  '看好你！移开前面的币，就能揭开问号',
  '扛过难关，太稳了！星星币能补齐同号币',
];

// Display only genuine player opinions. Sparse samples use authored copy,
// never percentages inferred from level tuning or simulated solutions.
export function welcome(level: number, opinion?: Opinion): Greeting {
  const grade = difficultyLabel(level);
  let title = grade === '高难' ? '预计这关很难' : grade === '困难' ? '预计这关有点难' :
    grade === '入门' ? '预计这关很简单' : '预计这关难度适中';
  if (opinion?.level === level && opinion.easy + opinion.hard >= 5) {
    const { easy, hard } = opinion;
    const percent = Math.round(100 * Math.max(easy, hard) / (easy + hard));
    title = percent + '% 的玩家觉得这关' + (hard > easy ? '很难' : '很简单');
  }
  return { level, age: 0, title, tip: tips[level - 1] ?? (level % 5 === 0 ?
    '关键一关，看你大显身手！' : '这盘看你的！先凑目标币，留个空槽周转') };
}
