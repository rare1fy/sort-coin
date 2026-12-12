import { CALENDAR_LEVELS } from '../core/data/calendarLevels';
import { CAMPAIGNS } from '../core/data/stagesData';
import { GameMode } from '../core/types';
import { HAS_DOM } from '../platform';
import type { EnamelHud } from './enamel/hud';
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
  dot(c, x, y, 7, '#713f1c');
  c.fillStyle = '#ffe28a';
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
  const name = '珐琅铸币坊';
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
  p.key(x, y, w, h, h * 0.34);
  calendarIcon(p.c, x + w * 0.147, y + h * 0.49, h * 0.585);
  p.text('日历挑战', x + w * 0.437, y + h * 0.5, h * 0.38, ink, w * 0.415);
  const progress = st.completedCalendars.size + '/' + CALENDAR_LEVELS.length;
  p.text(progress, x + w * 0.807, y + h * 0.51, h * 0.338, '#906029', w * 0.25);
  if (on) p.hit('open_drawer_cal', x, y, w, h);
  if (GM) {
    p.choice(x + w + 12, y, other, h, '调试选关', true);
    if (on) p.hit('open_drawer_camp', x + w + 12, y, other, h);
  }
}

function toggle(c: Context, x: number, y: number, on: boolean) {
  c.save();
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x - 12, y);
  c.lineTo(x + 12, y);
  c.lineWidth = 29;
  c.strokeStyle = '#092824';
  c.stroke();
  c.lineWidth = 26;
  c.strokeStyle = on ? '#37ae7b' : '#55726e';
  c.stroke();
  const light = c.createLinearGradient(x, y - 11, x, y + 11);
  light.addColorStop(0, '#fffffe');
  light.addColorStop(0.74, '#ffe8b9');
  light.addColorStop(1, '#ebad62');
  const dir = on ? 1 : -1;
  dot(c, x + dir * 12, y + 1.2, 11, '#11312f99');
  dot(c, x + dir * 12, y - 0.5, 10.8, light);
  c.strokeStyle = ivory;
  c.lineWidth = 2.1;
  c.beginPath();
  if (on) {
    c.moveTo(x - 16, y);
    c.lineTo(x - 13, y + 3);
    c.lineTo(x - 7, y - 3);
  } else {
    c.moveTo(x + 8, y);
    c.lineTo(x + 16, y);
  }
  c.stroke();
  c.restore();
}

function symbol(c: Context, x: number, y: number, vibration: boolean) {
  c.save();
  c.translate(x, y);
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = c.fillStyle = gold;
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

// Normalize the two special tabs before both painting and hit registration.
// A stale QA state must never expose campaign resets in a regular session.
export function menuTab(tab: DrawerTab, lobby: boolean, debug: boolean): DrawerTab {
  if ((tab === 'campaign' && !debug) || (tab === 'retry' && lobby)) return 'settings';
  return tab;
}

export function drawMenu(p: Paint, L: LayoutMetrics, st: MenuState, blend: number, requested: DrawerTab) {
  const tab = menuTab(requested, st.showTitle, GM);
  const help = tab === 'help';
  const calendar = tab === 'calendar',
    debug = tab === 'campaign',
    retry = tab === 'retry';
  const c = p.c;
  const bounds = menuBounds(L, help ? 416 : calendar ? 470 : debug ? 456 : retry ? 274 : st.showTitle ? 282 : 346);
  const { x, y, w, h } = bounds;
  const cx = L.W / 2,
    cy = y + h / 2;
  const scale = 1 + 0.22 * Math.pow(blend - 1, 2) * (2.4 * (blend - 1) + 1.4);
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
  p.key(x, y, w, h, 24, true);
  // Polished, pinned brass rails on the enamel face.
  const rail = c.createLinearGradient(x, y, x + w, y + h);
  rail.addColorStop(0, '#fff7bd');
  rail.addColorStop(0.42, '#de9842');
  rail.addColorStop(0.67, '#fff2b5');
  rail.addColorStop(1, '#b5732d');
  c.strokeStyle = rail;
  c.lineWidth = 2.6;
  c.beginPath();
  c.moveTo(x + 24, y + 3);
  c.arcTo(x + w - 3, y + 3, x + w - 3, y + h - 3, 21);
  c.arcTo(x + w - 3, y + h - 3, x + 3, y + h - 3, 21);
  c.arcTo(x + 3, y + h - 3, x + 3, y + 3, 21);
  c.arcTo(x + 3, y + 3, x + w - 3, y + 3, 21);
  c.closePath();
  c.stroke();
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
  p.text(title, cx, y + 40, 25, ivory);
  for (const d of [-1, 1]) p.sparkle(cx + d * (title.length * 12.5 + 16), y + 40, 5);
  const closeX = x + w - 33;
  p.key(closeX - 15, y + 18, 30, 30, 15);
  c.lineWidth = 2.7;
  c.lineCap = 'round';
  c.strokeStyle = ink;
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
    p.key(x + 18, y + 18, 30, 30, 15);
    p.text('?', x + 33, y + 34, 21, ink);
    hit('drawer_tab', x + 11, y + 11, 44, 44, 'help');
  }
  if (help) {
    const daily = st.snap.mode === GameMode.CalendarSingle;
    // Show a concrete merge with three enamel tokens in the same colours as the table.
    const cy = y + 99,
      r = Math.min(21, width * 0.09);
    const token = (tx: number, tier: number, color: string) => {
      dot(c, tx, cy + 3, r + 2, '#70431c');
      dot(c, tx, cy, r + 2, '#ffda85');
      dot(c, tx, cy, r, color);
      p.text(String(tier), tx, cy + 1, 23, ivory);
      p.sparkle(tx - r * 0.64, cy - r * 0.56, r * 0.18);
    };
    const step = width * 0.355;
    token(cx - step, 1, '#e12f23');
    token(cx, 1, '#e12f23');
    token(cx + step, 2, '#167de5');
    p.text('+', cx - step * 0.5, cy, 20, gold);
    p.text('=', cx + step * 0.5, cy, 20, gold);
    p.text('4 枚', cx - step, cy + 38, 14, ivory);
    p.text('6 枚', cx, cy + 38, 14, ivory);
    p.text(daily ? '收齐' : '合成', cx + step, cy + 38, 14, ivory);
    if (daily) {
      // Collected calendar stacks leave the table rather than creating higher tiers.
      dot(c, cx + step, cy, r, '#125a4c');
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
    p.key(left, y + h - 66, width, 44, 15);
    p.text('知道了', cx, y + h - 44, 18, ink);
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
    for (let i = 0; i < calendarsPerPage && i + start < total; i++) {
      const idx = CALENDAR_LEVELS[start + i].index;
      const bx = left + (i % 4) * (cw + gap),
        by = y + 94 + Math.floor(i / 4) * (ch + gap);
      const done = st.completedCalendars.has(idx);
      p.choice(bx, by, cw, ch, String(idx), done);
      if (st.pausedDays?.has(idx)) resumeMark(c, bx + 12, by + 12);
      if (done) {
        c.strokeStyle = '#84ffb9';
        c.lineWidth = 2.1;
        c.beginPath();
        c.moveTo(bx + cw - 15, by + 10);
        c.lineTo(bx + cw - 12, by + 13);
        c.lineTo(bx + cw - 7, by + 7);
        c.stroke();
      }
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
    p.choice(left, y + 153, width, 46, '确认重开', false);
    hit('btn_restart', left, y + 153, width, 46);
    p.text('取消', cx, y + 231, 17, ivory);
    hit('drawer_tab', left, y + 210, width, 42, 'settings');
  } else {
    const row = (h - (st.showTitle ? 164 : 228)) / 2;
    for (let i = 0; i < 2; i++) {
      const mid = y + 69 + row * (i + 0.5);
      symbol(c, left + 19, mid, !!i);
      p.text(i ? '震动' : '音效', left + 62, mid, 18, ivory);
      toggle(c, left + width - 35, mid, i ? st.vibration : !st.muted);
      hit(i ? 'btn_vibe' : 'btn_mute', left, mid - row / 2, width, row);
    }
    c.fillStyle = '#91b3a452';
    c.fillRect(left + 2, y + 69 + row, width - 4, 1);
    const primary = y + h - (st.showTitle ? 78 : 143);
    p.key(left, primary, width, 50, 15);
    p.text(st.showTitle ? '完成' : '继续游戏', cx, primary + 25, 19, ink, width - 25);
    hit('close_drawer', left, primary, width, 50);
    if (!st.showTitle) {
      const half = (width - 12) / 2;
      p.choice(left, primary + 64, half, 48, '返回首页', true);
      hit('go_lobby', left, primary + 64, half, 48);
      p.choice(left + half + 12, primary + 64, half, 48, '重新挑战', true);
      hit('drawer_tab', left + half + 12, primary + 64, half, 48, 'retry');
    }
  }
  c.restore();
}
