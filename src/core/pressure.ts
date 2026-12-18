// Campaign pacing uses player-facing levels, including stages between two saves.
// High pressure changes only the incoming pieces. No board is rearranged.
type Difficulty = '入门' | '进阶' | '困难' | '高难';
export interface Opening {
  tier: number;
  count: number;
  pressure: 0 | 1 | 2;
  grade: Difficulty;
  /** Fill the extra pocket only while the tray is still this empty. */
  wideBelow?: number;
  hiddenChance?: number;
}

// Keep stage numbers and tier milestones stable across existing saves.
// The first mixed deal has a buffer. The first mystery stack is followed
// by a short rainbow level before the second challenge.
export const opening: readonly Opening[] = [
  { tier: 4, count: 1, pressure: 0, grade: '入门' },
  { tier: 5, count: 1, pressure: 0, grade: '入门' },
  { tier: 5, count: 7, pressure: 2, grade: '进阶' },
  { tier: 6, count: 1, pressure: 1, grade: '进阶' },
  { tier: 6, count: 5, pressure: 2, grade: '困难', wideBelow: 0.33 },
  { tier: 6, count: 9, pressure: 2, grade: '高难', wideBelow: 0.50, hiddenChance: 100 },
  { tier: 7, count: 1, pressure: 1, grade: '进阶' },
  { tier: 7, count: 5, pressure: 2, grade: '高难', wideBelow: 0.50, hiddenChance: 85 },
  { tier: 7, count: 7, pressure: 2, grade: '困难' },
  { tier: 8, count: 1, pressure: 2, grade: '高难', wideBelow: 0.50 },
  { tier: 8, count: 5, pressure: 1, grade: '困难' },
  { tier: 9, count: 1, pressure: 2, grade: '困难' },
  { tier: 9, count: 5, pressure: 1, grade: '困难' },
  { tier: 10, count: 1, pressure: 2, grade: '困难' },
  { tier: 10, count: 7, pressure: 2, grade: '高难', wideBelow: 0.40 },
];

export function difficultyLabel(level: number): Difficulty {
  return opening[level - 1]?.grade ?? (level % 5 === 0 ? '高难' : '困难');
}
