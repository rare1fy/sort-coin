import { colorOf, giltText } from './enamel/coins';
import { button, cabinet, crest } from './enamel/trim';

export const CELEBRATION_SECONDS = 2.65;
export const CELEBRATION_EXIT = 0.22;
export interface Celebration {
  /** Seconds since the last merge landed. Both levels and the optional board are 1-based. */
  age: number;
  level: number;
  nextLevel: number;
  rewardGold: number;
  vote?: 'easy' | 'hard';
  hideVote?: boolean;
  board?: number;
  goal?: { coinTier: number; remaining: number };
}

type Ctx = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
const tau = Math.PI * 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const valid = (n?: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;
function spring(x: number) {
  const t = clamp(x) - 1;
  return 1 + t * t * (2.55 * t + 1.55);
}

function gilding(c: Ctx, r: number) {
  const gold = c.createLinearGradient(-r * 0.67, -r, r * 0.67, r);
  gold.addColorStop(0, '#ffd05c');
  gold.addColorStop(0.2, '#ffffdd');
  gold.addColorStop(0.38, '#f59b22');
  gold.addColorStop(0.61, '#ffe784');
  gold.addColorStop(0.83, '#ffb82d');
  gold.addColorStop(1, '#a7490a');
  return gold;
}

function disc(c: Ctx, x: number, y: number, r: number, fill: Paint) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fillStyle = fill;
  c.fill();
}

function glint(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x + r * 0.1, y - r * 0.1, x + r * 0.74, y);
  c.quadraticCurveTo(x + r * 0.1, y + r * 0.1, x, y + r);
  c.quadraticCurveTo(x - r * 0.1, y + r * 0.1, x - r * 0.74, y);
  c.quadraticCurveTo(x - r * 0.1, y - r * 0.1, x, y - r);
  c.fillStyle = '#ffffd9';
  c.fill();
}

// Precompute the die and launch trajectories. The same frame always renders
// the same particles, including after a resize or a lost graphics context.
const star = Array.from({ length: 10 }, (_, i) => {
  const a = tau * i / 10, r = i % 2 ? 18.6 : 40;
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
});
const foil = Array.from({ length: 34 }, (_, i) => {
  const f = ((i * 17) % 29) / 29, k = ((i * 7) % 31) / 31;
  return { side: i % 2 ? 1 : -1, delay: (i % 5) * 0.05, vx: 49 + 130 * k,
    vy: 138 + f * 305, spin: 5 + 11 * k, size: 2.7 + 2.3 * f };
});

function burst(c: Ctx, t: number) {
  const light = c.createRadialGradient(0, 0, 18, 0, 0, 281);
  light.addColorStop(0, '#fffada');
  light.addColorStop(0.33, '#ffc03a80');
  light.addColorStop(0.65, '#ffc43d24');
  light.addColorStop(1, '#ffc43d00');
  c.save();
  c.globalAlpha *= ease(t / 0.21);
  disc(c, 0, 0, 281, light);
  c.rotate(t * 0.24);
  c.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = i * tau / 16;
    c.moveTo(0, 0);
    c.lineTo(280 * Math.cos(a), 280 * Math.sin(a));
    c.lineTo(280 * Math.cos(a + 0.166), 280 * Math.sin(a + 0.166));
    c.closePath();
  }
  c.fillStyle = light;
  c.fill();
  c.restore();
  for (const f of foil) {
    const age = t - f.delay;
    if (age <= 0 || age > 1.92) continue;
    const x = f.side * (56 + f.vx * (1 - Math.exp(-2 * age)) + Math.sin(f.spin * age) * 6);
    const y = 28 - f.vy * age + 348 * age * age;
    if (y > 455) continue;
    c.save();
    c.globalAlpha *= clamp((1.92 - age) / 0.48);
    c.translate(x, y);
    c.rotate(age * f.spin);
    const roll = Math.cos(age * f.spin * 1.2);
    c.fillStyle = roll < 0 ? '#fff5ae' : '#ffb925';
    c.fillRect(-f.size, -1.95 * roll, f.size * 2, 3.9 * roll);
    c.restore();
  }
}

function medal(c: Ctx, t: number, level: number, font: string) {
  const gold = gilding(c, 83);
  // Swept branches follow the circular rim, with a folded highlight per leaf.
  for (const direction of [-1, 1]) {
    c.save();
    c.scale(direction, 1);
    c.strokeStyle = gold;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(48, 74);
    c.quadraticCurveTo(116, 54, 101, -30);
    c.stroke();
    for (let i = 0; i < 7; i++) {
      const a = 0.72 - i * 0.16;
      c.save();
      c.translate(Math.cos(a) * 99, Math.sin(a) * 99);
      c.rotate(a + (i % 2 ? -0.59 : 0.54));
      c.beginPath();
      c.moveTo(0, 3);
      c.quadraticCurveTo(-14, -8, 1, -30);
      c.quadraticCurveTo(13, -10, 0, 3);
      c.fillStyle = gold;
      c.fill();
      c.lineTo(1, -30);
      c.fillStyle = '#8c400936';
      c.fill();
      c.restore();
    }
    c.restore();
  }
  disc(c, 0, 4, 83, '#682910');
  disc(c, 0, 0, 82, gold);
  disc(c, 0, 0, 79, '#b96a17');
  c.beginPath();
  for (let i = 0; i < 64; i++) {
    const a = i * tau / 64, x = Math.cos(a), y = Math.sin(a);
    c.moveTo(x * 73, y * 73);
    c.lineTo(x * 78, y * 78);
  }
  c.strokeStyle = gold;
  c.lineWidth = 3.6;
  c.stroke();
  disc(c, 0, 0, 73, gold);
  const face = c.createRadialGradient(-17, -46, 4, 0, 0, 70);
  face.addColorStop(0, '#44d6bb');
  face.addColorStop(0.58, '#078e7d');
  face.addColorStop(1, '#04443a');
  disc(c, 0, 0, 68, face);
  c.save();
  c.translate(0, -23);
  const grow = 0.51 + 0.43 * spring((t - 0.07) / 0.34);
  c.scale(grow, grow);
  c.beginPath();
  for (const p of star) c.lineTo(p.x, p.y);
  c.closePath();
  c.strokeStyle = '#763505';
  c.lineWidth = 6;
  c.stroke();
  c.strokeStyle = '#fff1a2';
  c.lineWidth = 3;
  c.stroke();
  const facet = ['#ffdc49', '#fffab2', '#f69709', '#ffdb36', '#cf6006', '#ffae16', '#ed8610', '#ffcf33', '#f9a417', '#fff7ac'];
  for (const [i, p] of star.entries()) {
    const q = star[(i + 1) % star.length];
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(p.x, p.y);
    c.lineTo(q.x, q.y);
    c.closePath();
    c.fillStyle = facet[i];
    c.fill();
  }
  c.restore();
  giltText(c, valid(level) ? '第 ' + level + ' 关' : '目标达成', 0, 26, 23, font, 98);
  // One shaped reflection follows the diagonal of the enamel face after impact.
  if (t > 0.44 && t < 1.05) {
    c.save();
    c.beginPath();
    c.arc(0, 0, 82, 0, tau);
    c.clip();
    c.rotate(0.39);
    const x = -112 + 224 * (t - 0.44) / 0.61;
    const light = c.createLinearGradient(x - 24, 0, x + 24, 0);
    light.addColorStop(0, '#ffffdd00');
    light.addColorStop(0.53, '#ffffdd66');
    light.addColorStop(1, '#ffffdd00');
    c.fillStyle = light;
    c.fillRect(x - 24, -83, 48, 166);
    c.restore();
  }
  glint(c, -54, -55, 13 + 6 * Math.sin(t * 6));
  glint(c, 46, -28, 5 + 3 * Math.cos(t * 7));
  glint(c, 96, -55, 10 + 5 * Math.cos(t * 4));
  glint(c, -121, -13, 7 + 5 * Math.sin(t * 4));
}

function token(c: Ctx, x: number, y: number, radius: number, font: string, tier?: number) {
  c.save();
  c.translate(x, y);
  const r = radius;
  disc(c, 0, 2, r + 0.5, '#71310c');
  disc(c, 0, 0, r, gilding(c, r));
  disc(c, 0, 0, r * 0.85, '#974719');
  disc(c, 0, 0, r * 0.78, tier ? colorOf(tier) : '#f39a0e');
  if (tier) giltText(c, String(tier), 0, 0, r * 1.2, font, r * 1.35);
  else {
    c.fillStyle = '#fff4aa';
    c.beginPath();
    for (const p of star) c.lineTo(p.x * r / 62, p.y * r / 62);
    c.fill();
  }
  c.restore();
}

const voteKeys = [
  { x: 15, value: 'easy', text: '简单' },
  { x: 83, value: 'hard', text: '很难' },
] as const;
const voteWidth = 60, voteHeight = 38, voteRoom = 54;
const voteY = (s: Celebration) => 109 + (valid(s.board) ? 27 : 0);

// Touch coordinates and ink follow the same transforms, including entry,
// compact landscape, a board unlock and the optional feedback row.
function frame(width: number, height: number, s: Celebration) {
  const wide = width > height * 1.27 && height < 520;
  const room = s.hideVote ? 0 : voteRoom;
  const scale = Math.min(1.25, width / (wide ? 602 : 351), height / (wide ? 309 : 462 + room));
  const exit = clamp((s.age - CELEBRATION_SECONDS + CELEBRATION_EXIT) / CELEBRATION_EXIT);
  const k = scale * (1 - 0.12 * exit * exit);
  const cy = height / 2 - scale * (15 * exit + (wide ? 0 : room * 0.5));
  const lift = (1 - ease((s.age - 0.12) / 0.31)) * 18;
  const prizeY = (wide ? -30 - room * 0.5 - (valid(s.board) ? 13.5 : 0) : 37) - lift;
  return { wide, exit, k, cy, prizeX: wide ? 144 : 0, prizeY };
}

export function celebrationVoteAt(
  x: number, y: number, width: number, height: number, s: Celebration,
): Celebration['vote'] {
  if (s.hideVote || !(s.age > 0.24 && s.age < CELEBRATION_SECONDS - CELEBRATION_EXIT && width > 0 && height > 0)) return;
  const { k, cy, prizeX, prizeY } = frame(width, height, s);
  const localX = (x - width / 2) / k - prizeX;
  const localY = (y - cy) / k - prizeY;
  if (Math.abs(localY - voteY(s)) > voteHeight / 2 + 4) return;
  return voteKeys.find(key => Math.abs(localX - key.x) <= voteWidth / 2)?.value;
}

function voteRow(c: Ctx, s: Celebration, font: string) {
  const y = voteY(s);
  c.font = '700 15px ' + font;
  c.fillStyle = '#ffedbc';
  c.fillText('这关感觉如何？', -66, y, 96);
  for (const key of voteKeys) {
    const selected = s.vote === key.value;
    button(c, key.x - voteWidth / 2, y - voteHeight / 2, voteWidth, voteHeight, selected ? 'red' : 'jade');
    c.font = '700 16px ' + font;
    c.fillStyle = '#fff9e2';
    c.fillText(key.text, key.x + (selected ? 6 : 0), y, 34);
    if (selected) {
      c.beginPath();
      c.moveTo(key.x - 22, y);
      c.lineTo(key.x - 19, y + 3);
      c.lineTo(key.x - 13, y - 4);
      c.lineWidth = 2.7;
      c.strokeStyle = '#ffea82';
      c.stroke();
    }
  }
}

function prize(c: Ctx, s: Celebration, font: string, wide: boolean) {
  const t = s.age;
  const board = valid(s.board), bonus = valid(s.rewardGold);
  const next = valid(s.nextLevel) ? '第 ' + s.nextLevel + ' 关' : '下一关';
  const h = board ? 27 : 0;
  const line = (text: string, x: number, y: number, height: number, w: number) => {
    c.font = '900 ' + height + 'px ' + font;
    c.fillStyle = '#fff1c0';
    c.fillText(text, x, y, w);
  };
  c.save();
  c.globalAlpha *= ease((t - 0.12) / 0.19);
  const room = s.hideVote ? 0 : voteRoom;
  cabinet(c, -132, -60, 264, 162 + h + room, true);
  if (wide && bonus) line('过关奖励', 0, -31, 17, 150);
  if (bonus) {
    const k = spring((t - 0.2) / 0.3);
    c.save();
    c.translate(0, 6);
    c.scale(0.75 + k * 0.25, 0.75 + k * 0.25);
    token(c, -73, 0, 19, font);
    giltText(c, '+' + s.rewardGold, -1, -1, 38, font, 91);
    line('金币', 73, 2, 21, 48);
    c.restore();
  } else line('目标达成', 0, 4, 25, 194);
  if (board) line('解锁第 ' + s.board + ' 个币盘', 0, 39, 16, 200);
  c.fillStyle = '#debd677d';
  c.fillRect(-100, 36 + h, 200, 1);
  if (s.goal && valid(s.goal.coinTier) && valid(s.goal.remaining)) {
    line(next + '目标', -49, 64 + h, 17, 105);
    token(c, 26, 64 + h, 17, font, s.goal.coinTier);
    line('×' + s.goal.remaining, 74, 64 + h, 22, 54);
  } else line('进入' + next, 0, 64 + h, 20, 194);
  if (!s.hideVote) voteRow(c, s, font);
  c.translate(0, 114 + h + room);
  button(c, -88, -23, 176, 46, 'ivory');
  c.font = '900 19px ' + font;
  c.fillStyle = '#124d40';
  c.fillText('点击继续', -8, 0, 106);
  c.translate(46 + Math.sin(t * 6) * 2.7, 0);
  c.lineWidth = 2.6;
  c.strokeStyle = '#186451';
  c.beginPath();
  for (const x of [0, 7]) {
    c.moveTo(x, -5);
    c.lineTo(x + 5, 0);
    c.lineTo(x, 5);
  }
  c.stroke();
  c.restore();
}

/** Compact landscape places the medal beside the reward instead of shrinking the text. */
export function drawCelebration(c: Ctx, width: number, height: number, font: string, s: Celebration) {
  const t = s.age;
  if (!(t > 0 && t < CELEBRATION_SECONDS && width > 0 && height > 0)) return;
  const { wide, exit, k, cy, prizeX, prizeY } = frame(width, height, s);
  c.save();
  c.globalAlpha *= ease(t / 0.15) * (1 - exit * exit);
  c.fillStyle = '#011815b8';
  c.fillRect(0, 0, width, height);
  c.translate(width / 2, cy);
  c.scale(k, k);
  c.lineJoin = c.lineCap = 'round';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const x = wide ? -137 : 0, y = wide ? -28 : -110;
  c.save();
  c.translate(x, y);
  burst(c, t);
  c.restore();
  c.save();
  c.translate(prizeX, prizeY);
  prize(c, s, font, wide);
  c.restore();
  const pop = spring(t / 0.38);
  c.translate(x, y + (1 - pop) * 61);
  c.save();
  c.rotate(-0.27 * (1 - pop));
  const grow = 0.57 + 0.43 * pop;
  c.scale(grow, grow);
  medal(c, t, s.level, font);
  c.restore();
  c.translate(0, 83);
  const spread = spring((t - 0.08) / 0.32);
  c.globalAlpha *= ease((t - 0.08) / 0.14);
  c.scale((wide ? 0.86 : 1) * (0.39 + spread * 0.61), 0.65 + spread * 0.35);
  crest(c, 0, 0, 312, 84);
  const cheers = ['漂亮过关！', '过关啦！', '手法真稳！', '完美解围！', '闯关高手！'];
  giltText(c, cheers[Math.max(0, s.level || 0) % cheers.length], 0, -4, 36, font, 218);
  c.restore();
}
