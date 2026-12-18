import { PROMO_SECONDS } from '../core/playOffer';
import { STAMINA_MAX } from '../core/stamina';
import { roomPicker, roomSelector } from './roomPicker';
import { CALENDAR_LEVELS } from '../core/data/calendarLevels';
import { CAMPAIGNS } from '../core/data/stagesData';
import { GameMode, SingleLevelFailType, WinStreakRewardType, type EngineSnapshot } from '../core/types';
import { getCurrentWinStreakReward } from '../core/progress';
import { CALENDAR_GOLD, nextStamp, PAGE_SIZE, remainingLabel } from '../core/journal';
import { toolNames } from './enamel/rack';
import { HAS_DOM } from '../platform';
import { colorOf, giltText } from './enamel/coins';
import type { EnamelHud } from './enamel/hud';
import { button, cabinet, crest, stud, trimHeld } from './enamel/trim';
import { menuBounds } from './enamel/layout';
import type { LayoutMetrics, Render2DState } from './view2d';

export type DrawerTab = 'energy' | 'settings' | 'ambience' | 'gm' | 'calendar' | 'day' | 'campaign' | 'retry' | 'help' | 'tools' | 'obstacles' | 'journal' | 'slot';
export const GM =
  __GM_ENABLED__ && HAS_DOM && typeof location !== 'undefined' && new URLSearchParams(location.search).get('gm') === '1';
export const calendarsPerPage = 20;
const ink = '#0e413c',
  ivory = '#fff4d6',
  gold = '#f4cd79';
type Paint = Pick<EnamelHud, 'c' | 'text' | 'key' | 'choice' | 'sparkle' | 'font' | 'hit'>;
type Context = CanvasRenderingContext2D;
type MenuState = Pick<
  Render2DState,
  'showTitle' | 'drawerOpen' | 'calendarPage' | 'completedCalendars' | 'pausedDays' | 'muted' | 'effects' | 'scene' | 'roomVolume' | 'roomStatus' | 'vibration'
  | 'energy' | 'offer' | 'gm' | 'journal' | 'journalPage' | 'journalReceipt' | 'day' | 'slotOffer' | 'saveNotice'
> & { snap: EngineSnapshot };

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
  const name = '码了个币';
  for (let i = 0; i < name.length; i++) {
    const t = i - (name.length - 1) / 2;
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
    p.sparkle(side * 2.41, 0.08, 0.18);
    p.sparkle(side * 2.64, -0.15, 0.07);
    dot(c, side * 2.29, 0.33, 0.037, ivory);
  }
  c.restore();
}

export function drawLobby(p: Paint, L: LayoutMetrics, st: Render2DState, after: number, on: boolean) {
  const { W, dealCx, dealCy, dealW, dealH, dockY, dockCardSize: s } = L;
  const cx = W / 2,
    room = L.trayY - after;
  const showTip = room >= 64;
  const size = Math.min(W * 0.145, room * (showTip ? 0.49 : 0.66));
  wordmark(p, cx, after + room * (showTip ? 0.36 : 0.465), size);
  const goal = st.snap.goals[0];
  const tip = ((!__GM_ENABLED__ || !st.gm?.active) && st.saveNotice) || (goal && st.snap.playerLevel > 1
    ? '本关还需  ' + goal.remaining + ' 枚 ' + goal.coinTier + ' 号币'
    : '集齐 10 枚同色硬币，合成升级');
  if (showTip) p.text(tip, cx, after + room * 0.81, Math.min(16, W * 0.04, room * 0.19), ivory, W * 0.88);
  if (on) p.hit('title_start_main', dealCx - dealW * 0.54, dealCy - dealH * 0.58, dealW * 1.08, dealH * 1.16);
  const h = Math.min(54, s * 0.82),
    y = dockY + (s - h) * 0.5;
  const w = Math.min(W * 0.54, h * 4.5);
  const other = Math.min(W * 0.335, h * 2.93);
  const x = cx - (w + other + 12) / 2;
  // A tear-off calendar mounted on a lacquered key with an inset day counter.
  const c = p.c;
  button(c, x, y, w, h, 'jade');
  c.save();
  c.translate(x + w * 0.122, y + h * 0.45);
  c.rotate(-0.15);
  calendarIcon(c, 0, 0, Math.min(h * 0.84, w * 0.204));
  c.restore();
  giltText(c, st.pausedDays.size ? '继续日历' : '日历挑战', x + w * 0.432, y + h * 0.506, h * 0.386, p.font, w * 0.4);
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
  if (__GM_ENABLED__ && GM) {
    p.choice(x + w + 12, y, other, h, '调试选关', true);
    if (on) p.hit('open_drawer_camp', x + w + 12, y, other, h);
  } else {
    const bx = x + w + 12, cy = y + h / 2;
    button(c, bx, y, other, h, 'ivory');
    const r = Math.min(h * 0.23, other * 0.1);
    medal(p, bx + other * 0.204, cy, r, st.journal.highest, true);
    p.text('藏币册', bx + other * 0.605, cy, h * 0.39, ink, other * 0.54);
    if (nextStamp(st.journal).ready) {
      dot(c, bx + other - 7, y + 6, 10, gold);
      dot(c, bx + other - 7, y + 6, 8.5, '#ce2711');
      p.text('!', bx + other - 7, y + 6, 14, ivory);
    }
    if (on) p.hit('open_journal', bx, y, other, h);
  }
}

// Engraved sockets turn into enamel medallions as their numbers are minted.
function medal(p: Paint, x: number, y: number, r: number, tier: number, minted: boolean) {
  const c = p.c;
  c.save();
  c.translate(x, y);
  dot(c, 0, 2, r + 1, minted ? '#542409' : '#548474');
  dot(c, 0, 0, r + 1, '#031b1b');
  if (minted) {
    const rim = c.createLinearGradient(0, -r, r * 0.45, r);
    ['#ffdf75','#fff7cc','#be7119','#ffdf73','#a74f09'].forEach((t, i) => rim.addColorStop(i / 4, t));
    dot(c, 0, 0, r, rim);
    const surface = c.createLinearGradient(0, -r, 0, r);
    surface.addColorStop(0, '#ffffef');
    surface.addColorStop(0.42, colorOf(tier));
    surface.addColorStop(0.67, colorOf(tier));
    surface.addColorStop(1, '#341003');
    dot(c, 0, 0, r * 0.86, surface);
    giltText(c, String(tier), 0, 0, r * 1.04, p.font, r * 1.48);
    p.sparkle(-r * 0.63, -r * 0.55, r * 0.18);
  } else {
    dot(c, 0, 1, r * 0.88, '#083732');
    p.text(String(tier), 0, 1, r * 0.77, '#8db4a6', r * 1.45);
  }
  c.restore();
}

// The switches and paper leaves only invalidate the HUD during their short travel.
export class MenuMotion {
  sound = 1;
  vibration = 1;
  private page = -1;
  leaf = 1;

  update(st: Pick<Render2DState, 'drawerOpen' | 'drawerTab' | 'muted' | 'effects' | 'vibration' | 'calendarPage'>, dt: number) {
    const toggle = st.drawerOpen && st.drawerTab === 'settings';
    const slide = (pos: number, on: boolean) => {
      const dest = Number(on);
      return toggle ? pos + Math.sign(dest - pos) * Math.min(Math.abs(dest - pos), dt / 0.135) : dest;
    };
    const effects = st.effects ?? !st.muted;
    this.sound = slide(this.sound, effects);
    this.vibration = slide(this.vibration, st.vibration);
    const page = st.drawerOpen && st.drawerTab === 'calendar' ? st.calendarPage : -1;
    this.leaf = page < 0 ? 1 : Math.min(1, (this.page === page ? this.leaf : 0) + dt / 0.225);
    this.page = page;
    return this.leaf < 1 || this.sound !== Number(effects) || this.vibration !== Number(st.vibration);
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
  if ((tab === 'gm' && !__GM_ENABLED__) || (tab === 'campaign' && !debug) || (tab === 'retry' && lobby)) return 'settings';
  return tab;
}

export function drawMenu(p: Paint, L: LayoutMetrics, st: MenuState, blend: number, requested: DrawerTab, motion?: MenuMotion) {
  const gm = __GM_ENABLED__ ? st.gm : undefined;
  const tab = menuTab(requested === 'gm' && !gm ? 'settings' : requested, st.showTitle, GM);
  const help = tab === 'help' || tab === 'tools' || tab === 'obstacles';
  const calendar = tab === 'calendar',
    debug = __GM_ENABLED__ && tab === 'campaign',
    retry = tab === 'retry',
    day = tab === 'day',
    journal = tab === 'journal',
    slot = tab === 'slot';
  const c = p.c;
  const height = tab === 'energy' ? 346 : tab === 'ambience' ? 498 : __GM_ENABLED__ && tab === 'gm' ? (gm?.active ? 526 : 490) : help ? 464 : calendar ? 470 : debug ? 456 : retry ? 274 : day ? 358 :
    journal ? 450 : slot ? 302 : (st.showTitle ? 388 : 452) + (gm ? 52 : 0);
  const bounds = menuBounds(L, height);
  const { x, w } = bounds;
  // Only the date grid and instructions have flexible row spacing.
  const h = calendar ? Math.max(bounds.h, height * 0.88) : height;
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
  const title = tab === 'energy' ? (st.offer?.phase === 'promo' ? '游戏推荐' : '体力用完了')
    : tab === 'ambience' ? '环境音' : __GM_ENABLED__ && tab === 'gm' ? 'GM 验收' : day ? '日历 ' + st.day : journal ? '藏币册' : slot ? '提前开槽' : help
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
  if (tab === 'energy') {
    const phase = st.offer?.phase;
    const configured = st.offer?.configured;
    if (phase === 'promo') {
      const seconds = st.offer?.elapsed ?? 0;
      const fraction = seconds / PROMO_SECONDS;
      for (const i of [-1, 0, 1]) {
        const bob = Math.sin(i + 4 * seconds);
        medal(p, cx + i * 56, y + 107 + 4 * bob, i ? 16 : 23, i + 3, true);
        p.sparkle(cx + i * 55 + 21, y + 88, 5 + 2 * bob);
      }
      p.text('海豹硬币屋', cx, y + 161, 24, ivory, width);
      p.text('和小海豹一起，整理海边的彩色硬币', cx, y + 193, 16, gold, width);
      c.lineCap = 'round';
      for (const n of [1, fraction]) {
        c.strokeStyle = n === 1 ? '#002b2c' : '#81ebae';
        c.lineWidth = n === 1 ? 12 : 8;
        c.beginPath();
        c.moveTo(left + 15, y + 226);
        c.lineTo(left + 15 + (width - 30) * n, y + 226);
        c.stroke();
      }
      p.text('还剩 ' + Math.ceil(PROMO_SECONDS - seconds) + ' 秒', cx, y + 252, 14, ivory, width);
    } else {
      p.text('每天零点恢复 3 点体力', cx, y + 100, 20, ivory, width);
      p.text(configured ? '看完一段广告即可继续本次操作' : '看完 6 秒游戏推荐即可继续本次操作', cx, y + 137, 15, gold, width);
      if (phase === 'error' || phase === 'cancelled')
        p.text(phase === 'error' ? '广告暂时无法播放' : '广告未播完，请重试', cx, y + 171, 14, '#ffb59a', width);
      const watching = phase === 'video';
      primary(p, left, y + 200, width, 50, watching ? '广告加载中' : configured ? '看广告继续' : '观看游戏推荐');
      if (!watching) hit('watch', left, y + 200, width, 50);
    }
    if (phase !== 'video') {
      p.choice(left, y + 276, width, 44, '取消', false);
      hit('close_drawer', left, y + 276, width, 44);
    }
  } else if (tab === 'ambience') {
    roomPicker(p, hit, left, y, width, st);
    primary(p, left, y + h - 65, width, 43, '返回设置');
    hit('drawer_tab', left, y + h - 65, width, 43, 'settings');
  } else if (__GM_ENABLED__ && gm && tab === 'gm') {
    const gap = 10, half = (width - gap) / 2;
    const action = (id: string, label: string, px: number, dy: number, bw: number, on = false, payload?: number) => {
      p.choice(px, y + dy, bw, 42, label, on);
      hit(id, px, y + dy, bw, 42, payload);
    };
    const stock = Object.values(st.snap.boosterCounts).reduce((sum, n) => sum + n, 0);
    const label = gm.active ? '试玩中' : '原存档';
    p.text(label + '    金币 ' + st.snap.gold + '    道具 ' + stock, cx, y + 77, 16, ivory, width);
    primary(p, left, y + 99, half, 46, '全新试玩');
    hit('gm_fresh', left, y + 99, half, 46);
    action(gm.active ? 'gm_return' : 'gm_copy', gm.active ? '退出试玩' : '复制原档试玩', left + half + gap, 101, half);
    p.text('试玩不写入原档，刷新后自动恢复', cx, y + 165, 14, gold, width);
    action('gm_main', '主线选关', left, 189, half, !gm.calendar);
    action('gm_calendar', '日历选关', left + half + gap, 189, half, gm.calendar);
    const cell = Math.min(52, (width - 78) / 4);
    for (const [i, step] of [-10, -1, 1, 10].entries()) {
      const bx = i < 2 ? left + (cell + 5) * i : left + width - cell - (cell + 5) * (3 - i);
      const available = step < 0 ? gm.level > 1 : gm.level < gm.limit;
      c.save();
      if (!available) c.globalAlpha *= 0.45;
      p.choice(bx, y + 242, cell, 42, (step > 0 ? '+' : '') + step, false);
      if (available) hit('gm_step', bx, y + 242, cell, 42, step);
      c.restore();
    }
    p.text(String(gm.level), cx, y + 263, 23, ivory, width - 4 * cell - 18);
    primary(p, left, y + 295, width, 46, gm.calendar ? '试玩日历 ' + gm.level : '试玩第 ' + gm.level + ' 关');
    hit('gm_jump', left, y + 295, width, 46);
    if (gm.active) {
      action('gm_gold', '金币 +1000', left, 357, half);
      action('gm_no_gold', '金币清零', left + half + gap, 357, half);
      action('gm_tools', '道具各 +5', left, 409, half);
      action('gm_no_tools', '清空道具', left + half + gap, 409, half);
    } else {
      p.text('进入试玩后可加金币、补道具或清空资源', cx, y + 382, 14, gold, width);
    }
    p.choice(left, y + h - 65, width, 42, gm.active ? '继续试玩' : '返回设置', gm.active);
    if (gm.active) hit('close_drawer', left, y + h - 65, width, 42);
    else hit('drawer_tab', left, y + 425, width, 42, 'settings');
  } else if (journal) {
    const book = st.journal;
    const page = st.journalPage;
    const start = page * PAGE_SIZE;
    const last = Math.floor(book.highest / PAGE_SIZE);
    const stamp = nextStamp(book);
    p.text('已收集 ' + book.highest + ' 种硬币', cx, y + 80, 18, gold);
    const cell = width / 5;
    for (let i = 0; i < PAGE_SIZE; i++) {
      const tier = start + i + 1;
      medal(p, left + (i % 5 + 0.5) * cell, y + 125 + 56 * Math.floor(i / 5), Math.min(23, cell * 0.408),
        tier, tier <= book.highest);
    }
    const py = y + 292;
    p.text((start + 1) + ' – ' + (start + PAGE_SIZE) + ' 号', cx, py, 15, ivory, width - 152);
    for (const d of [-1, 1]) {
      if (page + d < 0 || page + d > last) continue;
      const bx = d < 0 ? left : left + width - 72;
      p.choice(bx, py - 16, 72, 32, d < 0 ? '上一页' : '下一页', false);
      hit('journal_page', bx, py - 21, 72, 42, page + d);
    }
    c.fillStyle = '#c3985c';
    c.fillRect(left, y + 320, width, 1);
    const prize = toolNames[stamp.tool] + ' ×1';
    p.text(st.journalReceipt || (stamp.ready ? '集齐 ' + stamp.target + ' 种硬币' : '合出 ' + stamp.target + ' 号币可领 ' + prize),
      cx, y + 347, 16, gold, width);
    primary(p, left, y + h - 78, width, 50, stamp.ready ? '领取' + prize : st.showTitle ? '去合成' : '继续游戏');
    hit(stamp.ready ? 'collect_stamp' : st.showTitle ? 'title_start_main' : 'close_drawer',
      left, y + h - 78, width, 50, stamp.ready ? stamp.target : undefined);
  } else if (slot && st.slotOffer) {
    const { index, price } = st.slotOffer;
    const freeAt = st.snap.slots[index].openAtPlayerLevel;
    const enough = st.snap.gold >= price;
    p.text('开启新币槽 · ' + price + ' 金币', cx, y + 90, 21, ivory, width);
    p.text(freeAt > st.snap.playerLevel ? '也可等到第 ' + freeAt + ' 关免费开启' : '换到下一个币盘时重新解锁', cx, y + 122, 16, gold, width);
    p.text('本币盘有效，重试保留', cx, y + 149, 15, ivory);
    p.text(enough ? '余额  ' + st.snap.gold + '  →  ' + (st.snap.gold - price) : '还差 ' + (price - st.snap.gold) + ' 金币，通关可获得',
      cx, y + 184, 16, gold, width);
    const half = (width - 12) / 2;
    p.choice(left, y + 222, enough ? half : width, 50, enough ? '暂不开启' : '知道了', false);
    hit('close_drawer', left, y + 222, enough ? half : width, 50);
    if (enough) {
      p.choice(cx + 6, y + 222, half, 50, '确认开启', true);
      hit('buy_slot', cx + 6, y + 222, half, 50, index);
    }
  } else if (day) {
    const level = CALENDAR_LEVELS[st.day - 1];
    const run = st.pausedDays.get(st.day);
    const timed = level.failType === SingleLevelFailType.Time;
    const best = st.journal.best[st.day];
    const done = st.completedCalendars.has(st.day);
    const limit = remainingLabel(st.day, timed ? level.timeLeft : level.movesLeft);
    const leftInRun = run && remainingLabel(st.day, timed ? Math.ceil(run.seconds) : run.moves);
    const sets = level.board.slots.flat().reduce((sum, pack) => sum + pack[3], 0) / 10;
    p.text((timed ? '限时  ' : '限步  ') + limit + '    ·    收齐 ' + sets + ' 组', cx, y + 88, 20, ivory, width);
    p.text('同色凑满 10 枚收走，清空全部硬币', cx, y + 120, 15, ivory, width);
    p.text(run ? '上次剩余 ' + leftInRun + (run.revived ? ' · 已续关' : '') :
      timed ? '开始操作后计时，每局可续关一次' : '移动一次算一步，每局可续关一次', cx, y + 150, 15, gold, width);
    p.text(!done ? '首次通关奖励  +' + CALENDAR_GOLD + ' 金币' :
      best !== undefined ? '个人最佳   剩余 ' + remainingLabel(st.day, best) : '已通关 · 不续关可留下个人纪录',
      cx, y + 193, 17, '#aaffcf', width);
    const sameDay = st.snap.mode === GameMode.CalendarSingle && st.day === st.snap.calendarIndex && st.snap.calendarStatus === 'playing';
    const price = '体力 -1  (' + (st.energy ?? STAMINA_MAX) + '/' + STAMINA_MAX + ')';
    primary(p, left, y + 224, width, 50, sameDay ? '继续挑战' : (done ? '再玩一次' : '开始挑战') + ' · ' + price);
    hit('enter_day', left, y + 224, width, 50, st.day);
    p.choice(left, y + 286, width, 44, '返回日历', false);
    hit('back_calendar', left, y + 286, width, 44);
  } else if (help) {
    const daily = st.snap.mode === GameMode.CalendarSingle;
    const topics = [['help','玩法'], ['tools','道具'], ['obstacles','机关']];
    const cell = (width - 16) / 3;
    topics.forEach(([key, title], i) => {
      const tx = left + (cell + 8) * i;
      p.choice(tx, y + 68, cell, 37, title, tab === key);
      hit('help_topic', tx, y + 65, cell, 43, key);
    });
    if (tab === 'help') {
      c.save();
      c.translate(0, 49);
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
        ['移动', '拖到同号币或空槽，也可依次点选两槽'],
        daily ? ['收集', '凑齐 10 枚，清空所有硬币即可过关'] : ['目标', '同色凑齐 10 枚合成，收集顶部目标币'],
        daily ? ['挑战', '续关仍有首通奖励，但不计个人纪录'] : ['发币', '连续合成可获奖励，发币会中断连胜'],
        daily ? ['暂停', '点齿轮暂停，回首页会保留当前盘面'] : ['收藏', '每集齐 3 种硬币，可在藏币册领道具'],
      ];
      const gap = (h - 281) / 4;
      rows.forEach(([name, desc], i) => {
        const py = y + 155 + gap * (i + 0.5);
        p.text(name, left + 16, py, 14, gold);
        p.text(desc, cx + 20, py, 14, ivory, width - 46);
      });
      c.restore();
    } else {
      const details = tab === 'tools' ? [
        ['锤碎', '主线清空一槽，日历收齐最前方同号币'],
        ['洗牌', '重新整理盘面，为合成腾出空间'],
        ['自由移', '选一组可见币，移到有空位的槽里'],
        ['反转', '把同槽前排可见的硬币前后对调'],
        ['租槽', '主线借槽 60 秒，到期清空后关闭'],
        ['撤销', '日历退回上一步，时间和道具不返还'],
      ] : [
        ['星星币', '叠到数字币上，就会变成相同号码'],
        ['问号', '移走前面的硬币，露出隐藏的号码'],
        ['绳结', '整组移动，凑齐同号硬币一起合成'],
        ['冰块', '在其他槽合成，按次数融冰或开箱'],
        ['帘幕', '合出帘上标明的硬币，次数够就打开'],
        ['牢笼', '让配对的钥匙露在最前面就能开锁'],
        ['其他', '同组拼图放一起，合成可逐段清除木桩'],
        ['限号', '有标记的槽只放指定号码或星星币'],
      ];
      const gap = (h - 197) / details.length;
      details.forEach(([name, desc], i) => {
        const cy = y + 119 + gap * (i + 0.5);
        p.text(name, left + 22, cy, 15, gold, 46);
        p.text(desc, cx + 26, cy, 14.2, ivory, width - 54);
      });
    }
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
  } else if (__GM_ENABLED__ && debug) {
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
    primary(p, left, y + 153, width, 46, '确认重开' + ' · ' + '体力 -1  (' + (st.energy ?? STAMINA_MAX) + '/' + STAMINA_MAX + ')');
    hit('btn_restart', left, y + 153, width, 46);
    p.choice(left, y + 210, width, 42, '取消', false);
    hit('drawer_tab', left, y + 210, width, 42, 'settings');
  } else {
    const row = 46;
    for (let i = 0; i < 2; i++) {
      const mid = y + 61 + row * (i + 0.5);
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
      toggle(c, left + width - 46, mid, i ? motion?.vibration ?? Number(st.vibration) : motion?.sound ?? Number(st.effects ?? !st.muted));
      hit(i ? 'btn_vibe' : 'btn_effects', left, mid - row / 2, width, row);
    }
    roomSelector(p, left, y + 161, width, st.scene ?? (st.muted ? 'off' : 'rain'));
    hit('drawer_tab', left, y + 157, width, 50, 'ambience');
    const mainY = y + h - (st.showTitle ? 78 : 143);
    const half = (width - 12) / 2;
    const stamp = nextStamp(st.journal);
    p.choice(left, y + 218, half, 42, '玩法说明', false);
    hit('drawer_tab', left, y + 218, half, 42, 'help');
    p.choice(cx + 6, y + 218, half, 42, stamp.ready ? '藏币册 · 领奖' : '藏币册', stamp.ready);
    hit('open_journal', cx + 6, y + 218, half, 42);
    const streak = st.snap.winStreak;
    const prize = getCurrentWinStreakReward(streak);
    const name = prize.type === WinStreakRewardType.RainbowCoin ? '星星币' :
      prize.type === WinStreakRewardType.HighTierCoin ? '高阶币' : '连胜奖励';
    const info = st.showTitle ? '开局 1 体力，过关免费继续，每天零点恢复 3 点' : st.snap.mode === GameMode.CalendarSingle ?
      '退出本局将按挑战失败处理' : '发币前再合成 ' + (prize.merges - streak.mergesCount) + ' 次可获' + name;
    if (__GM_ENABLED__ && gm) {
      p.choice(left, y + 270, width, 42, gm.active ? 'GM 验收 · 试玩中' : 'GM 验收', gm.active);
      hit('gm_open', left, y + 270, width, 42);
    }
    p.text(st.saveNotice || info, cx, y + (gm ? 338 : 286), 14, gold, width);
    primary(p, left, mainY, width, 50, st.showTitle ? '完成' : '继续游戏', !st.showTitle);
    hit('close_drawer', left, mainY, width, 50);
    if (!st.showTitle) {
      secondary(p, left, mainY + 64, half, true);
      hit('go_lobby', left, mainY + 64, half, 48);
      secondary(p, left + half + 12, mainY + 64, half, false);
      hit('drawer_tab', left + half + 12, mainY + 64, half, 48, 'retry');
    }
  }
  c.restore();
}
