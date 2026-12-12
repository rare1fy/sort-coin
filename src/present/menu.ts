import { CALENDAR_LEVELS } from '../core/data/calendarLevels';
import { CAMPAIGNS } from '../core/data/stagesData';
import { GameMode } from '../core/types';
import { HAS_DOM } from '../platform';
import { giltText } from './enamel/coins';
import type { EnamelHud } from './enamel/hud';
import { button, cabinet, crest, stud, trimHeld } from './enamel/trim';
import { menuBounds } from './enamel/layout';
import type { LayoutMetrics, Render2DState } from './view2d';

export type DrawerTab = 'settings' | 'calendar' | 'campaign' | 'retry' | 'help';
export const GM =
  HAS_DOM && typeof location !== 'undefined' && new URLSearchParams(location.search).get('gm') === '1';
export const calendarsPerPage = 20;
const ink = '#0e413c',
  ivory = '#fff4d6',
  gold = '#f4cd79';
type Paint = Pick<EnamelHud, 'c' | 'text' | 'key' | 'choice' | 'sparkle' | 'font' | 'hit'>;
type Context = CanvasRenderingContext2D;
type MenuState = Pick<
  Render2DState,
  'showTitle' | 'drawerOpen' | 'calendarPage' | 'completedCalendars' | 'pausedDays' | 'muted' | 'vibration'
> & { snap: Pick<Render2DState['snap'], 'mode' | 'campaignId'> };

function dot(c: Context, x: number, y: number, r: number, fill: string | CanvasGradient) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
}

function resumeMark(c: Context, x: number, y: number) {
  dot(c, x, y + 1, 8, '#60250e');
  dot(c, x, y, 8, '#ffdc7d');
  dot(c, x, y, 6.8, '#cd331d');
  c.fillStyle = '#fff5bd';
  c.beginPath();
  c.moveTo(x - 2, y - 4);
  c.lineTo(x + 4, y);
  c.lineTo(x - 2, y + 4);
  c.fill();
}

function calendarIcon(c: Context, x: number, y: number, size: number) {
  c.save();
  c.translate(x, y);
  c.scale(size / 28, size / 28);
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = 5;
  c.strokeStyle = '#ac672f';
  c.strokeRect(-10, -8, 20, 18);
  c.fillStyle = '#fffaf0';
  c.fillRect(-11, -8, 22, 19);
  c.strokeStyle = '#dc4b22';
  c.beginPath();
  c.moveTo(-10, -8);
  c.lineTo(10, -8);
  c.stroke();
  c.strokeStyle = ink;
  c.lineWidth = 2.8;
  c.beginPath();
  for (const t of [-6, 6]) {
    c.moveTo(t, -12);
    c.lineTo(t, -8);
  }
  c.moveTo(-5, 2);
  c.lineTo(-1.5, 5.5);
  c.lineTo(5, -1);
  c.stroke();
  c.restore();
}

// The logo is stamped from the same rounded typeface as the coins, so it
// scales with the viewport without a second high-resolution texture.
function wordmark(p: Paint, cx: number, cy: number, size: number) {
  const c = p.c;
  c.save();
  c.translate(cx, cy);
  c.font = '900 ' + size + 'px ' + p.font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  const light = c.createLinearGradient(0, -0.43 * size, 0, 0.55 * size);
  light.addColorStop(0, '#fffef5');
  light.addColorStop(0.54, '#ffefba');
  light.addColorStop(1, '#ffbd3e');
  const name = '解压币需的';
  for (let i = 0; i < name.length; i++) {
    const t = i - 2;
    c.save();
    c.translate(t * 1.06 * size, 0.024 * t * t * size);
    c.rotate(0.041 * t);
    c.strokeStyle = '#081f1d';
    c.lineWidth = 0.14 * size;
    c.strokeText(name[i], 0, 0.087 * size);
    c.strokeStyle = '#8d4017';
    c.lineWidth = 0.096 * size;
    c.strokeText(name[i], 0, 0.052 * size);
    c.strokeStyle = '#fff6d2';
    c.lineWidth = 0.021 * size;
    c.strokeText(name[i], 0, 0);
    c.fillStyle = light;
    c.fillText(name[i], 0, 0);
    c.restore();
  }
  c.scale(size, size);
  for (const side of [-1, 1]) {
    p.sparkle(side * 2.99, 0.08, 0.19);
    p.sparkle(side * 3.21, -0.15, 0.07);
    dot(c, side * 2.86, 0.33, 0.037, ivory);
  }
  c.restore();
}

export function drawLobby(p: Paint, L: LayoutMetrics, st: Render2DState, after: number, on: boolean) {
  const { W, dealCx, dealCy, dealW, dealH, dockY, dockCardSize: s } = L;
  const cx = W / 2,
    room = L.trayY - after;
  const showTip = room >= 64;
  const size = Math.min(W * 0.119, room * (showTip ? 0.47 : 0.62));
  wordmark(p, cx, after + room * (showTip ? 0.36 : 0.465), size);
  if (showTip)
    p.text('集齐 10 枚同色硬币，合成升级', cx, after + room * 0.806, Math.min(16, W * 0.04, room * 0.18), ivory);
  if (on) p.hit('title_start_main', dealCx - dealW * 0.54, dealCy - dealH * 0.58, dealW * 1.08, dealH * 1.16);
  const h = Math.min(54, s * 0.82),
    y = dockY + (s - h) * 0.5;
  const w = Math.min(GM ? W * 0.53 : W * 0.615, h * 5.3);
  const other = Math.min(W * 0.34, h * 3.2);
  const x = cx - w / 2 - (GM ? (other + 12) / 2 : 0);
  // A tear-off calendar mounted on a lacquered key with an inset day counter.
  const c = p.c;
  button(c, x, y, w, h, 'jade');
  c.save();
  c.translate(x + w * 0.122, y + h * 0.45);
  c.rotate(-0.15);
  calendarIcon(c, 0, 0, Math.min(h * 0.84, w * 0.204));
  c.restore();
  giltText(c, '日历挑战', x + w * 0.432, y + h * 0.506, h * 0.386, p.font, w * 0.4);
  const progress = st.completedCalendars.size + '/' + CALENDAR_LEVELS.length;
  c.save();
  c.translate(x + w * 0.8, y + h * 0.497);
  const hw = w * 0.142, hh = h * 0.252;
  const edge = c.createLinearGradient(0, -hh, 0, hh);
  edge.addColorStop(0, '#002624');
  edge.addColorStop(1, '#8fc2a3');
  c.beginPath();
  c.arc(hw - hh, 0, hh, -Math.PI / 2, Math.PI / 2);
  c.arc(-hw + hh, 0, hh, Math.PI / 2, Math.PI * 1.5);
  c.closePath();
  c.fillStyle = '#042f2b';
  c.fill();
  c.strokeStyle = edge;
  c.lineWidth = 1.3;
  c.stroke();
  p.text(progress, 0, 0, h * 0.31, '#ffdc7f', w * 0.243);
  c.restore();
  if (on) p.hit('open_drawer_cal', x, y, w, h);
  if (GM) {
    p.choice(x + w + 12, y, other, h, '调试选关', true);
    if (on) p.hit('open_drawer_camp', x + w + 12, y, other, h);
  }
}

// The switches and paper leaves only invalidate the HUD during their short travel.
export class MenuMotion {
  sound = 1;
  vibration = 1;
  private page = -1;
  leaf = 1;

  update(st: Pick<Render2DState, 'drawerOpen' | 'drawerTab' | 'muted' | 'vibration' | 'calendarPage'>, dt: number) {
    const toggle = st.drawerOpen && st.drawerTab === 'settings';
    const slide = (pos: number, on: boolean) => {
      const dest = Number(on);
      return toggle ? pos + Math.sign(dest - pos) * Math.min(Math.abs(dest - pos), dt / 0.135) : dest;
    };
    this.sound = slide(this.sound, !st.muted);
    this.vibration = slide(this.vibration, st.vibration);
    const page = st.drawerOpen && st.drawerTab === 'calendar' ? st.calendarPage : -1;
    this.leaf = page < 0 ? 1 : Math.min(1, (this.page === page ? this.leaf : 0) + dt / 0.225);
    this.page = page;
    return this.leaf < 1 || this.sound !== Number(!st.muted) || this.vibration !== Number(st.vibration);
  }
}

function toggle(c: Context, x: number, y: number, u: number) {
  const on = u >= 0.5;
  c.save();
  c.translate(x, y);
  c.lineCap = c.lineJoin = 'round';
  // The brass collar stands proud of the face. The switch slides in a recessed track.
  const metal = c.createLinearGradient(0, -18, 0, 18);
  metal.addColorStop(0, '#fff6b0');
  metal.addColorStop(0.38, '#e6a442');
  metal.addColorStop(0.65, '#9d5420');
  metal.addColorStop(1, '#ffdd79');
  const track = c.createLinearGradient(0, -14, 0, 14);
  track.addColorStop(0, on ? '#073e36' : '#521b16');
  track.addColorStop(0.4, on ? '#009a6b' : '#b64128');
  track.addColorStop(1, on ? '#41d79b' : '#ed7646');
  c.beginPath();
  c.moveTo(-18, 0);
  c.lineTo(18, 0);
  const band = (width: number, material: string | CanvasGradient) => {
    c.lineWidth = width;
    c.strokeStyle = material;
    c.stroke();
  };
  band(38, '#061f1b');
  band(35, metal);
  band(31, '#582d16');
  band(28, track);
  c.beginPath();
  if (on) {
    c.moveTo(-23, 0);
    c.lineTo(-19, 4);
    c.lineTo(-12, -4);
  } else {
    c.moveTo(14, -4);
    c.lineTo(22, 4);
    c.moveTo(22, -4);
    c.lineTo(14, 4);
  }
  band(3, ivory);
  c.translate(36 * u * u * (3 - 2 * u) - 18, -1 - Math.sin(Math.PI * u) * 1.85);
  stud(c, 0, 0, 14, 'ivory');
  c.lineWidth = 1.6;
  for (const dx of [-3.5, 0, 3.5]) {
    c.beginPath();
    c.moveTo(dx, -4);
    c.lineTo(dx, 4);
    c.strokeStyle = '#bd7942';
    c.stroke();
  }
  c.restore();
}

function symbol(c: Context, x: number, y: number, vibration: boolean) {
  c.save();
  c.translate(x, y);
  c.lineJoin = c.lineCap = 'round';
  stud(c, 0, 0, 18, 'jade');
  const face = c.createLinearGradient(0, -9, 0, 9);
  face.addColorStop(0, '#fffde8');
  face.addColorStop(1, '#ffc95a');
  c.strokeStyle = c.fillStyle = face;
  c.lineWidth = 2.3;
  if (vibration) {
    c.strokeRect(-5.3, -9, 10.6, 18);
    dot(c, 0, 5.7, 1.2, gold);
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(s * 10, -5);
      c.lineTo(s * 11.5, -2);
      c.lineTo(s * 10, 2);
      c.lineTo(s * 11.5, 5);
      c.stroke();
    }
  } else {
    c.beginPath();
    c.moveTo(-10, -3);
    c.lineTo(-6, -3);
    c.lineTo(0, -8);
    c.lineTo(0, 8);
    c.lineTo(-6, 3);
    c.lineTo(-10, 3);
    c.closePath();
    c.stroke();
    c.fill();
    for (const r of [6, 10]) {
      c.beginPath();
      c.arc(0, 0, r, -0.75, 0.75);
      c.stroke();
    }
  }
  c.restore();
}

// Brass bindings and a turned corner distinguish the calendar leaves from
// the cabinet controls. All days on the same page share the paper gradients.
function calendarLeaf(p: Paint, w: number, h: number) {
  const c = p.c;
  const sheet = (light: string, mid: string, edge: string) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, light);
    g.addColorStop(0.7, mid);
    g.addColorStop(1, edge);
    return g;
  };
  const ivoryPage = sheet('#fffef5', '#fff0ca', '#ffdca0');
  const jadePage = sheet('#20897b', '#0e5c52', '#0c3c3c');
  const wire = sheet('#ffefa4', '#e2831e', '#f5b239');
  const fold = Math.min(11, h * 0.21);
  const radius = Math.min(8, h * 0.16);
  return (x: number, y: number, idx: number, done: boolean, paused: boolean) => {
    c.save();
    c.translate(x, y);
    c.lineJoin = c.lineCap = 'round';
    c.beginPath();
    c.moveTo(radius, 2);
    c.arcTo(w, 2, w, h, radius);
    c.lineTo(w, h - fold);
    c.lineTo(w - fold, h);
    c.arcTo(0, h, 0, 2, radius);
    c.arcTo(0, 2, radius, 2, radius);
    c.closePath();
    c.lineWidth = 3;
    c.strokeStyle = '#512814';
    c.stroke();
    c.lineWidth = 1.6;
    c.strokeStyle = '#ffd87a';
    c.stroke();
    c.fillStyle = done ? jadePage : ivoryPage;
    c.fill();
    c.fillStyle = done ? '#d9ffab' : '#eaab49';
    c.beginPath();
    c.moveTo(w - fold, h);
    c.lineTo(w - fold, h - fold);
    c.lineTo(w, h - fold);
    c.fill();
    c.fillStyle = done ? '#93ecd84d' : '#e1743759';
    c.fillRect(2, h * 0.245, w - 4, 1);
    for (const dx of [0.25 * w, 0.75 * w]) {
      dot(c, dx, 6, 3.5, '#653d1e');
      c.beginPath();
      c.moveTo(dx, 0);
      c.lineTo(dx, 6);
      c.strokeStyle = '#60391b';
      c.lineWidth = 5;
      c.stroke();
      c.strokeStyle = wire;
      c.lineWidth = 3.4;
      c.stroke();
    }
    const size = Math.min(22, h * 0.45, w * 0.36);
    p.text(String(idx), w / 2, h * 0.61, size, done ? ivory : '#71351e');
    if (done) {
      c.strokeStyle = '#b2ffbd';
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(w - 14, h * 0.41);
      c.lineTo(w - 11, h * 0.41 + 3);
      c.lineTo(w - 6, h * 0.41 - 3);
      c.stroke();
    }
    if (paused) resumeMark(c, 6, h * 0.42);
    c.restore();
  };
}

function primary(p: Paint, x: number, y: number, w: number, h: number, label: string, resume = false) {
  button(p.c, x, y, w, h, 'red');
  const size = Math.min(22, h * 0.45);
  const cx = x + w / 2, cy = y + h / 2;
  if (resume) {
    const left = cx - size * 2.36;
    p.c.beginPath();
    p.c.moveTo(left - 6, cy - 8);
    p.c.lineTo(left + 7, cy);
    p.c.lineTo(left - 6, cy + 8);
    p.c.lineWidth = 3;
    p.c.lineJoin = 'round';
    p.c.strokeStyle = '#98371b';
    p.c.stroke();
    p.c.fillStyle = '#ffe994';
    p.c.fill();
  }
  giltText(p.c, label, cx + (resume ? 11 : 0), cy, size, p.font, w - 48);
}

function secondary(p: Paint, x: number, y: number, w: number, home: boolean) {
  const c = p.c, size = Math.min(16.5, w * 0.128);
  button(c, x, y, w, 48, 'ivory');
  c.save();
  c.translate(x + w / 2 - size * 2.47, y + 24);
  c.scale(size / 16, size / 16);
  c.lineJoin = c.lineCap = 'round';
  c.lineWidth = 2.7;
  c.strokeStyle = c.fillStyle = ink;
  c.beginPath();
  if (home) {
    c.moveTo(-9, -1);
    c.lineTo(0, -9);
    c.lineTo(9, -1);
    c.stroke();
    c.lineTo(6.5, -1);
    c.lineTo(6.5, 7);
    c.lineTo(2, 7);
    c.lineTo(2, 1);
    c.lineTo(-2, 1);
    c.lineTo(-2, 7);
    c.lineTo(-6.5, 7);
    c.lineTo(-6.5, -1);
  } else {
    c.arc(0, 0, 7.2, 2.7, -2.3, true);
    c.stroke();
    c.beginPath();
    c.moveTo(-9, -9);
    c.lineTo(-9, -1);
    c.lineTo(-1, -2);
  }
  c.fill();
  c.restore();
  p.text(home ? '返回首页' : '重新挑战', x + w / 2 + size * 0.74, y + 24, size, ink);
}

// Normalize the two special tabs before both painting and hit registration.
// A stale QA state must never expose campaign resets in a regular session.
export function menuTab(tab: DrawerTab, lobby: boolean, debug: boolean): DrawerTab {
  if ((tab === 'campaign' && !debug) || (tab === 'retry' && lobby)) return 'settings';
  return tab;
}

export function drawMenu(p: Paint, L: LayoutMetrics, st: MenuState, blend: number, requested: DrawerTab, motion?: MenuMotion) {
  const tab = menuTab(requested, st.showTitle, GM);
  const help = tab === 'help';
  const calendar = tab === 'calendar',
    debug = tab === 'campaign',
    retry = tab === 'retry';
  const c = p.c;
  const height = help ? 416 : calendar ? 470 : debug ? 456 : retry ? 274 : st.showTitle ? 282 : 346;
  const bounds = menuBounds(L, height);
  const { x, w } = bounds;
  // Only the date grid and instructions have flexible row spacing.
  const h = help || calendar ? Math.max(bounds.h, height * 0.88) : height;
  const cx = L.W / 2,
    cy = bounds.y + bounds.h / 2,
    y = cy - h / 2;
  const scale = (bounds.h / h) * (1 + 0.22 * Math.pow(blend - 1, 2) * (2.4 * (blend - 1) + 1.4));
  const interactive = st.drawerOpen && blend > 0.7;
  const hit = (id: string, bx: number, by: number, bw: number, bh: number, data?: unknown) => {
    if (interactive) p.hit(id, cx + (bx - cx) * scale, cy + (by - cy) * scale, bw * scale, bh * scale, data);
  };
  c.save();
  c.fillStyle = 'rgba(0,20,19,' + blend * 0.66 + ')';
  c.fillRect(0, 0, L.W, L.H);
  if (interactive) p.hit('close_drawer', 0, 0, L.W, L.H);
  c.globalAlpha = blend;
  c.translate(cx, cy);
  c.scale(scale, scale);
  c.translate(-cx, -cy);
  hit('drawer_noop', x, y, w, h);
  cabinet(c, x, y, w, h, true);
  const title = help
    ? '玩法说明'
    : calendar
      ? '日历挑战'
      : debug
        ? '调试选关'
        : retry
          ? '重新挑战'
          : st.showTitle
            ? '游戏设置'
            : '已暂停';
  const bannerW = Math.min(220, w - 106);
  const typeSize = Math.min(25, bannerW * 0.13);
  crest(c, cx, y + 28, bannerW, 48);
  giltText(c, title, cx, y + 28, typeSize, p.font, bannerW * 0.59);
  for (const d of [-1, 1]) p.sparkle(cx + d * (title.length * typeSize * 0.5 + 11), y + 28, 4);
  const closeX = x + w - 33;
  stud(c, closeX, y + 33, 16, 'ivory');
  c.lineWidth = 3.3;
  c.lineCap = 'round';
  c.strokeStyle = '#a72d1b';
  c.beginPath();
  c.moveTo(closeX - 5, y + 28);
  c.lineTo(closeX + 5, y + 38);
  c.moveTo(closeX - 5, y + 38);
  c.lineTo(closeX + 5, y + 28);
  c.stroke();
  hit('close_drawer', closeX - 22, y + 11, 44, 44);
  const left = x + 23,
    width = w - 46;
  if (tab === 'settings') {
    stud(c, x + 33, y + 33, 16, 'ivory');
    p.text('?', x + 33, y + 34, 21, ink);
    hit('drawer_tab', x + 11, y + 11, 44, 44, 'help');
  }
  if (help) {
    const daily = st.snap.mode === GameMode.CalendarSingle;
    // Show a concrete merge with three enamel tokens in the same colours as the table.
    const cy = y + 99,
      r = Math.min(21, width * 0.09);
    const token = (tx: number, count: number) => {
      const tier = count > 1 ? 1 : 2;
      const enamel = c.createLinearGradient(tx, cy - r, tx, cy + r);
      enamel.addColorStop(0, tier === 1 ? '#ffac81' : '#8cdfff');
      enamel.addColorStop(0.32, tier === 1 ? '#fe4932' : '#168eff');
      enamel.addColorStop(1, tier === 1 ? '#9a0908' : '#003991');
      for (let j = count - 1; j >= 0; j--) {
        const ty = cy - j * 3;
        dot(c, tx, ty + 2, r + 1, '#70431c');
        dot(c, tx, ty, r + 1, '#ffda85');
        dot(c, tx, ty, r - 0.5, enamel);
      }
      giltText(c, String(tier), tx, cy, 23, p.font, 32);
      p.sparkle(tx - r * 0.64, cy - r * 0.56, r * 0.19);
    };
    const step = width * 0.355;
    token(cx - step, 4);
    token(cx, 6);
    if (!daily) token(cx + step, 1);
    p.text('+', cx - step * 0.5, cy, 20, gold);
    p.text('=', cx + step * 0.5, cy, 20, gold);
    p.text('4 枚', cx - step, cy + 38, 14, ivory);
    p.text('6 枚', cx, cy + 38, 14, ivory);
    p.text(daily ? '收齐' : '合成', cx + step, cy + 38, 14, ivory);
    if (daily) {
      // Collected calendar stacks leave the table rather than creating higher tiers.
      stud(c, cx + step, cy, r, 'jade');
      c.strokeStyle = '#a3ffcf';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(cx + step - 9, cy);
      c.lineTo(cx + step - 3, cy + 6);
      c.lineTo(cx + step + 9, cy - 7);
      c.stroke();
    }
    const rows = [
      ['移动', '拖到同色币或空槽，也可以分两次点选'],
      daily ? ['收集', '凑齐 10 枚，清空所有硬币即可过关'] : ['目标', '同色凑齐 10 枚合成，收集顶部目标币'],
      daily ? ['挑战', '留意剩余步数或时间，点撤销可回退'] : ['发币', '找不到同色时可以发币，连胜会中断'],
      ['道具', daily ? '锤子收齐最前方硬币的所有同色币' : '锤子可清空一槽，反转可调换前后顺序'],
    ];
    const gap = (h - 232) / 4;
    rows.forEach(([name, desc], i) => {
      const py = y + 155 + gap * (i + 0.5);
      p.text(name, left + 16, py, 14, gold);
      p.text(desc, cx + 20, py, 14, ivory, width - 46);
    });
    primary(p, left, y + h - 66, width, 44, '知道了');
    hit('drawer_tab', left, y + h - 66, width, 44, 'settings');
  } else if (calendar) {
    const total = CALENDAR_LEVELS.length;
    const pages = Math.ceil(total / calendarsPerPage);
    const page = Math.max(0, Math.min(st.calendarPage, pages - 1));
    const count = '已完成  ' + st.completedCalendars.size + ' / ' + total;
    if (st.pausedDays?.size) {
      p.text(count, cx - width * 0.205, y + 73, 15, gold, width * 0.52);
      p.text('可继续', cx + width * 0.28, y + 73, 14, gold);
      resumeMark(c, cx + width * 0.28 - 31, y + 73);
    } else p.text(count, cx, y + 73, 15, gold);
    const gap = 9;
    const cw = (width - 3 * gap) / 4,
      ch = (h - 164 - 4 * gap) / 5;
    const start = page * calendarsPerPage;
    const leaf = calendarLeaf(p, cw, ch);
    for (let i = 0; i < calendarsPerPage && i + start < total; i++) {
      const idx = CALENDAR_LEVELS[start + i].index;
      const bx = left + (i % 4) * (cw + gap),
        by = y + 94 + Math.floor(i / 4) * (ch + gap);
      const done = st.completedCalendars.has(idx);
      const t = Math.max(0, Math.min(1, ((motion?.leaf ?? 1) - 0.017 * i) / 0.67));
      const spring = 1 + (t - 1) ** 2 * (2.4 * (t - 1) + 1.4);
      const held = trimHeld(c, bx, by, cw, ch);
      c.save();
      c.translate(bx, by + (held ? 2 : 0));
      c.scale(1, (0.61 + spring * 0.39) * (held ? 0.92 : 1));
      leaf(0, 0, idx, done, !!st.pausedDays?.has(idx));
      c.restore();
      hit('pick_calendar', bx, by, cw, ch, idx);
    }
    const py = y + h - 40;
    p.text(page + 1 + ' / ' + pages, cx, py, 16, ivory);
    for (const d of [-1, 1]) {
      const next = page + d;
      if (next < 0 || next >= pages) continue;
      const bx = d < 0 ? left : left + width - 78;
      p.choice(bx, py - 17, 78, 34, d < 0 ? '上一页' : '下一页', true);
      hit('cal_page', bx, py - 21, 78, 42, next);
    }
  } else if (debug) {
    const list = Object.values(CAMPAIGNS);
    const gap = 8;
    const row = (h - 144) / (list.length + 1);
    list.forEach((campaign, i) => {
      const by = y + 72 + i * row;
      p.choice(left, by, width, row - gap, campaign.label, campaign.id === st.snap.campaignId);
      hit('pick_campaign', left, by, width, row - gap, campaign.id);
    });
    p.text('跳到当前方案的指定阶段', cx, y + h - 99, 14, gold);
    const cell = (width - 3 * gap) / 4;
    [0, 43, 95, 151].forEach((stage, i) => {
      const bx = left + i * (cell + gap),
        by = y + h - 70;
      p.choice(bx, by, cell, 42, String(stage + 1), false);
      hit('jump_stage', bx, by, cell, 42, stage);
    });
  } else if (retry) {
    const daily = st.snap.mode === GameMode.CalendarSingle;
    p.text(daily ? '重新挑战本关？' : '回到最近的检查点？', cx, y + 91, 20, ivory, width);
    p.text(daily ? '当前挑战进度将清空' : '当前盘面将重置，连胜中断', cx, y + 121, 15, gold, width);
    primary(p, left, y + 153, width, 46, '确认重开');
    hit('btn_restart', left, y + 153, width, 46);
    p.choice(left, y + 210, width, 42, '取消', false);
    hit('drawer_tab', left, y + 210, width, 42, 'settings');
  } else {
    const row = (h - (st.showTitle ? 164 : 228)) / 2;
    for (let i = 0; i < 2; i++) {
      const mid = y + 69 + row * (i + 0.5);
      symbol(c, left + 28, mid, !!i);
      p.text(i ? '震动' : '音效', left + 78, mid, 19, ivory);
      const from = left + 111, to = left + width - 97;
      if (to > from) {
        c.fillStyle = '#061a17';
        c.fillRect(from, mid, to - from, 2);
        c.fillStyle = '#d5bb77a8';
        c.fillRect(from, mid + 1.5, to - from, 1);
        dot(c, to, mid, 2, gold);
      }
      toggle(c, left + width - 46, mid, i ? motion?.vibration ?? Number(st.vibration) : motion?.sound ?? Number(!st.muted));
      hit(i ? 'btn_vibe' : 'btn_mute', left, mid - row / 2, width, row);
    }
    const mainY = y + h - (st.showTitle ? 78 : 143);
    primary(p, left, mainY, width, 50, st.showTitle ? '完成' : '继续游戏', !st.showTitle);
    hit('close_drawer', left, mainY, width, 50);
    if (!st.showTitle) {
      const half = (width - 12) / 2;
      secondary(p, left, mainY + 64, half, true);
      hit('go_lobby', left, mainY + 64, half, 48);
      secondary(p, left + half + 12, mainY + 64, half, false);
      hit('drawer_tab', left + half + 12, mainY + 64, half, 48, 'retry');
    }
  }
  c.restore();
}
