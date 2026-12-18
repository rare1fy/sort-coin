import type { Cup } from '../platform/cup';
import type { EnamelHud } from './enamel/hud';
import { cupAvatar } from './cupAvatar';

type Paint = Pick<EnamelHud, 'c' | 'font' | 'text' | 'key' | 'sparkle'>;
type Context = CanvasRenderingContext2D;
const paper = '#fff4d9', gold = '#ffda84', mist = '#c5dfd5';
const metals = [
  ['#fff4c0', '#ffc037', '#995224', '#69370e'],
  ['#f8fcff', '#aec7d4', '#657d8f', '#283f52'],
  ['#ffdebf', '#d88b59', '#8a4730', '#662e1e'],
];

// A small numbered medal on a folded ribbon. The numeral stays dark on every metal.
function medal(p: Paint, x: number, y: number, rank: number) {
  const c = p.c;
  const [light, mid, edge, ink] = metals[rank - 1];
  c.save();
  c.translate(x, y - 1.6);
  for (const side of [-1, 1]) {
    c.fillStyle = edge;
    c.beginPath();
    c.moveTo(0, 6);
    c.lineTo(side * 8, 4);
    c.lineTo(side * 10, 14);
    c.lineTo(side * 6, 12);
    c.lineTo(side * 3, 15);
    c.fill();
  }
  const rim = c.createLinearGradient(-6, -9, 6, 9);
  rim.addColorStop(0, light);
  rim.addColorStop(0.45, mid);
  rim.addColorStop(0.72, edge);
  rim.addColorStop(1, mid);
  const face = c.createLinearGradient(0, -9, 0, 9);
  face.addColorStop(0, light);
  face.addColorStop(1, mid);
  c.beginPath();
  c.arc(0, 0, 11.3, 0, Math.PI * 2);
  c.fillStyle = rim;
  c.fill();
  c.beginPath();
  c.arc(0, 0, 9.3, 0, Math.PI * 2);
  c.lineWidth = 0.9;
  c.strokeStyle = edge;
  c.stroke();
  c.fillStyle = face;
  c.fill();
  p.text(String(rank), 0, -0.25, 14, ink, 15);
  c.restore();
}

// The first visitor sees a trophy framed by two engraved laurel sprigs,
// instead of an empty set of column headers.
function laurels(c: Context, cx: number, cy: number) {
  for (const side of [-1, 1]) {
    c.save();
    c.translate(cx, cy);
    c.scale(side, 1);
    const metal = c.createLinearGradient(0, -46, 0, 61);
    metal.addColorStop(0, '#a77a38');
    metal.addColorStop(0.44, '#ffeabe');
    metal.addColorStop(1, '#bb8a43');
    c.beginPath();
    c.arc(0, 0, 65, -0.56, 1.47);
    c.strokeStyle = metal;
    c.lineWidth = 1.4;
    c.stroke();
    c.fillStyle = metal;
    for (let i = 0; i < 9; i++) {
      c.save();
      c.rotate(1.35 - i * 0.21);
      c.translate(65, 0);
      for (const direction of [-1, 1]) {
        c.beginPath();
        c.moveTo(0, 1);
        c.quadraticCurveTo(9 * direction, -5, 9 * direction, -15);
        c.quadraticCurveTo(direction, -11, 0, 1);
        c.fill();
      }
      c.restore();
    }
    c.restore();
  }
}

export function standings(
  p: Paint, cup: Cup | undefined, left: number, y: number, width: number,
  trophy: (c: Context, cx: number, cy: number, size: number) => void,
) {
  const c = p.c, data = cup?.data;
  const cx = left + width / 2;
  p.text('每日十关  ·  北京时间零点换题', cx, y + 55, 15, gold, width - 16);
  p.text('过关多的领先，同关比步数，再比达成先后', cx, y + 79, 13.5, mist, width);
  if (!data?.count) {
    laurels(c, cx, y + 195);
    trophy(c, cx, y + 196, 101);
    p.sparkle(cx - 48, y + 143, 6);
    p.sparkle(cx + 41, y + 127, 4);
    p.sparkle(cx + 52, y + 144, 8);
    const empty = !!data && !cup?.error;
    p.text(empty ? '首席虚位以待！' : cup?.error || (cup ? '榜单加载中…' : '试玩模式不参与排名'),
      cx, y + 300, empty ? 23 : 17, paper, width);
    if (empty || !cup) p.text(empty ? '来拿下今天的第一个名次' : '回到正式存档即可参赛',
      cx, y + 332, 15, gold, width);
    return;
  }

  const self = data.me;
  const line = self ? '我的名次  ' + self.rank + ' / ' + data.count + '   ·   已过 ' + self.cleared + ' 关'
    : '今日已有 ' + data.count + ' 人参赛';
  p.key(left, y + 95, width, 35, 12, true);
  p.text(line, cx, y + 113, 16, '#fff2c7', width - 38);
  for (const x of [left + 11, left + width - 11]) {
    c.save();
    c.translate(x, y + 113);
    c.rotate(Math.PI / 4);
    c.fillStyle = gold;
    c.fillRect(-2, -2, 4, 4);
    c.restore();
  }

  const rankX = left + width * 0.08;
  const avatarX = left + width * 0.155 + 14;
  const nameX = avatarX + 19;
  const winsX = left + width * 0.728, movesX = left + width * 0.91;
  const repaint = () => { if (cup) cup.revision++; };
  for (const [i, label] of ['名次', '参赛者', '过关', '用步'].entries()) {
    p.text(label, [rankX, avatarX + 8, winsX, movesX][i], y + 148, 13, gold);
  }
  // Keep the same five rows above the pagination controls on small screens.
  const step = data.pages > 1 ? 35 : 43;
  for (const [i, r] of data.rows.entries()) {
    const top = y + 162 + i * step;
    const py = top + step / 2;
    c.fillStyle = i === 0 ? '#eac48480' : '#abdaca30';
    c.fillRect(left, top, width, 0.8);
    if (r.mine) {
      const focus = c.createLinearGradient(left, top, left + width, top);
      focus.addColorStop(0, '#dfb86f1a');
      focus.addColorStop(0.3, '#f7d78b4a');
      focus.addColorStop(1, '#dfb86f1a');
      c.fillStyle = focus;
      c.fillRect(left, top + 1, width, step - 1);
    }
    const fg = r.mine ? '#ffe8a8' : paper;
    if (r.rank <= 3) medal(p, rankX, py, r.rank);
    else p.text(String(r.rank), rankX, py, 16, r.mine ? fg : mist, width * 0.14);
    cupAvatar(c, avatarX, py, r, repaint);
    c.save();
    c.font = '700 ' + (width < 268 ? 14 : 15) + 'px ' + p.font;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillStyle = fg;
    const room = winsX - width * 0.08 - nameX - (r.mine ? 22 : 0);
    const chars = Array.from(r.name);
    let label = r.name;
    while (chars.length && c.measureText(label).width > room) {
      chars.pop();
      label = chars.join('') + '…';
    }
    c.fillText(label, nameX, py + 0.5, room);
    if (r.mine) {
      const meX = nameX + c.measureText(label).width + 13;
      c.beginPath();
      c.arc(meX, py, 9, 0, Math.PI * 2);
      c.fillStyle = '#ffdc91';
      c.fill();
      p.text('我', meX, py, 12, '#0d3833');
    }
    c.restore();
    p.text(String(r.cleared), winsX, py, 17, fg);
    p.text(String(r.moves), movesX, py, 16, r.mine ? fg : '#deeee6');
  }

  // During the opening hours the board may hold only one or two entries.
  // Use the remaining room for a small invitation without inventing rows.
  if (data.pages === 1 && data.count <= 3) {
    const bottom = y + 162 + step * data.rows.length;
    const space = y + 380 - bottom;
    const size = space * 0.46;
    const ty = bottom + space * 0.37;
    trophy(c, cx, ty, size);
    for (const side of [-1, 1]) p.sparkle(cx + side * size * 0.64, ty - 6, size * 0.07);
    p.text(!self ? '上榜就看你了！' : self.rank === 1 ? '暂时领先，太强了！' : '看好你！',
      cx, ty + size * 0.5 + 17, 15, gold, width);
  }
}
