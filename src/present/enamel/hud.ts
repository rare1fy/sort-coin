import type { Casino2DSpriteKey } from '../../assets/casino2dAtlas';
import { BoosterType, CoinType, COINS_PER_SLOT_CAPACITY, GameMode, SlotState, type EngineSnapshot, type SlotModel } from '../../core/types';
import { getCurrentWinStreakReward } from '../../core/progress';
import { openingLesson, stackLabel } from '../guide';
import type { LayoutMetrics, Render2DState } from '../view2d';
import { colorOf, giltText } from './coins';
import type { EnamelTable } from './scene';
import type { Sparks } from './sparks';
import { calendarSets, cupSeat, goalSeat, toolNames, type Goal } from './rack';
import { boosterPackSize, boosterPrice } from '../../core/boosters';
import { project, unproject, slotX, slotY, LENGTH, WELL, type EnamelLayout } from './layout';
import { STAMINA_MAX } from '../../core/stamina';
import { drawMenu, drawLobby, GM, MenuMotion, type DrawerTab } from '../menu';
import { button, cabinet, crest, stud } from './trim';

type Rect = LayoutMetrics['slotRects'][number];

type Context = CanvasRenderingContext2D;
const ink = '#103f3b',
  ivory = '#fff1d2';

function rect(c: Context, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, h / 2, w / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

// Follow the projected rounded rim, including the change in width between
// the front and back of a well. The label inside stays horizontal.
function pocketPath(c: Context, L: EnamelLayout, slot: number, height?: number) {
  const cx = slotX(slot),
    far = slotY(slot) + LENGTH / 2;
  const near = height === undefined ? far - LENGTH : unproject(L, L.W / 2, L.slotRects[slot].y + height).y;
  const radius = Math.min(0.215, (far - near) / 2);
  c.beginPath();
  for (let k = 0; k < 4; k++) {
    const x = cx + (k === 0 || k === 3 ? 1 : -1) * (WELL / 2 - radius);
    const y = k < 2 ? far - radius : near + radius;
    for (let j = 0; j <= 8; j++) {
      const theta = ((k + j / 8) * Math.PI) / 2;
      const p = project(L, { x: x + Math.cos(theta) * radius, y: y + Math.sin(theta) * radius, z: 0 });
      if (k === 0 && j === 0) c.moveTo(p.x, p.y);
      else c.lineTo(p.x, p.y);
    }
  }
  c.closePath();
}

// Sculpt each pictogram in the same 40-unit die. The short dark extrusion
// and the moving light across the dial stay inside the button's brass rim.
function medallion(c: Context, x: number, y: number, d: number, id: string, muted: boolean) {
  const travel = stud(c, x, y, d * 0.51, 'jade');
  c.save();
  c.translate(x, y + travel);
  c.scale(d / 40, d / 40);
  c.lineJoin = c.lineCap = 'round';
  const metal = c.createLinearGradient(0, -11, 0, 11);
  metal.addColorStop(0, '#ffffff');
  metal.addColorStop(0.53, '#ffefbd');
  metal.addColorStop(1, '#ffb44e');
  const relief = () => {
    c.save();
    c.translate(0, 1.5);
    c.fillStyle = c.strokeStyle = '#381708';
    c.lineWidth = 1.6;
    c.stroke();
    c.fill();
    c.restore();
    c.strokeStyle = '#f6aa40';
    c.lineWidth = 0.68;
    c.stroke();
    c.fillStyle = metal;
    c.fill();
  };
  c.beginPath();
  if (id === 'open_drawer') {
    for (let i = 0; i < 8; i++) {
      c.lineTo(-4, -8);
      c.lineTo(-2.9, -8.8);
      c.lineTo(-2.3, -11.9);
      c.lineTo(2.3, -11.9);
      c.lineTo(2.9, -8.8);
      c.lineTo(4, -8);
      c.rotate(Math.PI / 4);
    }
    c.closePath();
    relief();
    c.beginPath();
    c.arc(0, 0, 4.6, 0, 2 * Math.PI);
    c.fillStyle = '#073a32';
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = '#b3621a';
    c.stroke();
  } else if (id === 'btn_hint') {
    metal.addColorStop(0.35, '#ffdf33');
    metal.addColorStop(0.68, '#ff9100');
    c.moveTo(-3.6, 4.8);
    c.bezierCurveTo(-3.6, 2, -7.9, 1.4, -7.9, -4);
    c.arc(0, -4, 7.9, Math.PI, 2 * Math.PI);
    c.bezierCurveTo(7.9, 1.4, 3.6, 2, 3.6, 4.8);
    c.closePath();
    relief();
    c.lineWidth = 2.2;
    c.strokeStyle = '#fff9d6';
    c.beginPath();
    c.arc(0, -4, 4.8, 3.42, 4.62);
    c.stroke();
    c.beginPath();
    for (const side of [-1, 1]) {
      c.moveTo(side * 10.6, -5.8);
      c.lineTo(side * 12.1, -6.4);
      c.moveTo(side * 9.3, 1.6);
      c.lineTo(side * 10.9, 2.8);
    }
    c.moveTo(-3, 7.3);
    c.lineTo(3, 7.3);
    c.moveTo(-1.6, 10.6);
    c.lineTo(1.6, 10.6);
    c.stroke();
  } else {
    c.moveTo(-11, -4.6);
    c.lineTo(-6, -4.6);
    c.lineTo(0.6, -10);
    c.lineTo(0.6, 10);
    c.lineTo(-6, 4.6);
    c.lineTo(-11, 4.6);
    c.closePath();
    relief();
    c.beginPath();
    if (muted) {
      c.moveTo(5, -3.4);
      c.lineTo(11.5, 3.4);
      c.moveTo(11.5, -3.4);
      c.lineTo(5, 3.4);
    } else {
      for (const r of [6, 11]) {
        c.moveTo(r * Math.cos(0.81), -r * Math.sin(0.81));
        c.arc(0, 0, r, -0.81, 0.81);
      }
    }
    c.lineWidth = 3.7;
    c.strokeStyle = '#381708';
    c.stroke();
    c.lineWidth = 2.6;
    c.strokeStyle = muted ? '#ff7d5f' : metal;
    c.stroke();
  }
  c.restore();
}

export class EnamelHud {
  constructor(
    readonly c: Context,
    readonly font: string,
    readonly hit: (id: string, x: number, y: number, w: number, h: number, payload?: unknown) => void,
    private icon: (
      name: Casino2DSpriteKey,
      x: number,
      y: number,
      w: number,
      h: number,
      rot?: number,
      alpha?: number,
    ) => void,
  ) {}

  text(t: string, x: number, y: number, size: number, color = ink, width = 400) {
    const c = this.c;
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = (size < 18 && /[\u3400-\u9fff]/.test(t) ? '700 ' : '900 ') + size + 'px ' + this.font;
    c.fillText(t, x, y + 0.027 * size, width);
  }

  key(x: number, y: number, w: number, h: number, _r: number, dark = false) {
    button(this.c, x, y, w, h, dark ? 'jade' : 'ivory');
  }

  sparkle(x: number, y: number, r: number) {
    const c = this.c;
    c.fillStyle = '#ffcf54';
    c.beginPath();
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4,
        t = j % 2 ? r * 0.4 : r;
      c.lineTo(x + Math.cos(a) * t * 0.86, y + Math.sin(a) * t);
    }
    c.fill();
  }

  private balance(
    L: LayoutMetrics,
    st: Render2DState,
    gold: number,
    pop: number,
    interactive: boolean,
    menu: boolean,
  ) {
    const { W, topY } = L,
      s = Math.min(W * 0.091, (L.trayY - topY) * 0.354),
      pad = W * 0.024;
    const y = topY + s / 2;
    const c = this.c;
    const action = (x: number, id: string) => {
      medallion(c, x, y, s, id, st.muted);
      if (interactive) {
        const w = Math.min(s * 1.2, Math.max(42, s * 1.12));
        const h = Math.max(w, 40);
        this.hit(id, x - w / 2, Math.max(topY - 6, y - h / 2), w, h);
      }
    };
    action(pad + s * 0.5, 'open_drawer');
    // The star coin doubles as the end cap. Keep it on the reward flight's target.
    const star = pad + s * 1.52;
    const amount = String(Math.round(gold));
    const w = s * (1.75 + Math.min(0.28, Math.max(0, amount.length - 4) * 0.14));
    c.save();
    c.translate(star, y);
    const rim = c.createLinearGradient(0, -s * 0.35, 0, s * 0.41);
    rim.addColorStop(0, '#fff7bb');
    rim.addColorStop(0.18, '#e8a54c');
    rim.addColorStop(0.62, '#985018');
    rim.addColorStop(0.92, '#ffe29b');
    rim.addColorStop(1, '#703509');
    rect(c, 0, -s * 0.33, w, s * 0.71, s * 0.18);
    c.fillStyle = rim;
    c.fill();
    rect(c, 0, -s * 0.28, w - s * 0.05, s * 0.58, s * 0.134);
    const bed = c.createLinearGradient(0, -s * 0.28, 0, s * 0.3);
    bed.addColorStop(0, '#001010');
    bed.addColorStop(0.52, '#10332f');
    bed.addColorStop(1, '#1d5342');
    c.fillStyle = bed;
    c.fill();
    c.restore();
    const d = s * (0.81 + Math.sin(pop * Math.PI) * 0.104);
    this.icon('icon_star_coin', star, y, d, d);
    this.text(amount, star + (w + s * 0.31) * 0.5, y, s * 0.42, '#fff2c2', w - s * 0.55);
    const right = W - pad - s * 0.5;
    action(right, 'btn_mute');
    const cal = !menu && st.snap.mode === GameMode.CalendarSingle;
    const cup = cal && st.cup;
    if (!menu && !cup) action(right - s * 1.21, 'btn_hint');
    const trial = __GM_ENABLED__ && st.gm?.active;
    const t = cup ? '锦标赛 ' + cup.round + '/10'
      : cal ? '试玩 ' + st.snap.calendarIndex
      : '第 ' + st.snap.playerLevel + ' 关';
    const railLeft = star + w + s * 0.12;
    const span = cup ? Math.min(s * 4.4, Math.max(s * 3.55, W - 2 * railLeft))
      : s * (t.length <= 5 ? 3.13 : 3.56);
    const cx = Math.max(W / 2, railLeft + span / 2);
    if (trial && interactive) this.hit('gm_badge', cx - span / 2, y - 21, span, 42);
    crest(c, cx, y, span, s * 0.946);
    giltText(c, t, cx, y - s * 0.028, s * 0.5, this.font, span * 0.72);
    if (menu && st.energy !== undefined) {
      const left = cx + span / 2 + 2;
      const width = right - s * 0.62 - left;
      if (width > 0) {
        this.key(left, y - s * 0.34, width, s * 0.68, s * 0.24, true);
        this.text('体力 ' + st.energy + '/' + STAMINA_MAX,
          left + width / 2, y, s * 0.4, ivory, width * 0.91);
      }
    }
    return topY + s;
  }

  token(tier: number, x: number, y: number, r: number) {
    const c = this.c;
    const g = c.createRadialGradient(x - r * 0.36, y - r * 0.5, r * 0.08, x, y, r);
    g.addColorStop(0, '#fff3ce');
    g.addColorStop(0.34, colorOf(tier));
    g.addColorStop(0.79, colorOf(tier));
    g.addColorStop(1, '#603621');
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = '#d3973e';
    c.lineWidth = 1.1;
    c.stroke();
    giltText(c, String(tier), x, y + r * 0.03, r * (tier < 10 ? 1.38 : 1.05), this.font, r * 1.6);
  }

  header(
    table: EnamelTable,
    L: LayoutMetrics,
    st: Render2DState,
    override: Goal[] | null,
    gold: number,
    pop: number,
    resonance: number,
    on: boolean,
    finished = false,
  ) {
    this.balance(L, st, gold, pop, on, false);
    const s = st.snap,
      g = goalSeat(L, s, override, !!st.cup && s.mode === GameMode.CalendarSingle);
    const zoom = 1 + Math.sin(resonance * Math.PI) * 0.048;
    table.goals(g, zoom);
    const h = g.size * zoom,
      x = L.W / 2;
    if (g.dial === 'time' || g.dial === 'moves') {
      const moves = g.dial === 'moves';
      const sec = Math.max(0, Math.ceil(s.timeLeft));
      const txt = moves
        ? Math.max(0, s.movesLeft) + ' 步'
        : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      this.text(
        txt,
        x - 0.59 * h,
        g.y,
        h * 0.485,
        (moves ? s.movesLeft <= 8 : sec <= 25) ? '#ff9874' : ivory,
        h * 1.34,
      );
      const { done, total } = calendarSets(s.slots);
      this.text('收齐', x + 0.73 * h, g.y, h * 0.34, '#ffda80', h * 0.79);
      this.text(done + '/' + total + ' 组', x + 1.79 * h, g.y, h * 0.398, ivory, h * 1.21);
    } else if (g.dial === 'empty') {
      this.text('凑齐 10 枚合成', x, g.y, h * 0.35, ivory, h * 3.01);
    } else if (g.checkpoint) {
      const target = g.checkpoint;
      // The goal plaque follows the outgoing level until the final coin lands.
      const amount = finished ? target.targetCount : Math.min(target.currentCount, target.targetCount);
      this.text('目标', x - h * 2.36, g.y, h * 0.35, '#ffda80', h * 0.81);
      const progress = amount + '/' + target.targetCount;
      this.text(progress, x + g.items[0].textX * h, g.y, h * 0.47, finished ? '#a4ffc6' : ivory, h * 1.25);
      const firstHidden = s.playerLevel === 6 && s.slots.some(slot => slot.coins.some(coin => coin.type === CoinType.Hidden));
      const lesson = firstHidden ? ['移开前面的币', '问号就会揭开'] : openingLesson(s);
      if (finished) {
        this.text('目标达成', x + 1.74 * h, g.y, h * 0.362, '#a4ffc6', h * 1.9);
      } else if (lesson) {
        this.text(lesson[0], x + 1.74 * h, g.y - 0.17 * h, h * 0.293, '#ffda80', h * 1.94);
        this.text(lesson[1], x + 1.74 * h, g.y + 0.177 * h, h * 0.295, ivory, h * 1.94);
      } else {
        this.text('连胜', x + 1.135 * h, g.y, h * 0.33, '#ffda80', h * 0.72);
        const { merges } = getCurrentWinStreakReward(s.winStreak);
        const c = this.c;
        c.save();
        for (let i = 0; i < merges; i++) {
          const cx = x + h * (2.22 + (i - (merges - 1) / 2) * 0.309);
          const lit = i < s.winStreak.mergesCount;
          c.beginPath();
          c.arc(cx, g.y, h * 0.127, 0, 2 * Math.PI);
          c.fillStyle = lit ? '#ffad15' : '#062e2b';
          c.fill();
          c.strokeStyle = lit ? '#fff2ab' : '#729a83';
          c.lineWidth = h * 0.026;
          c.stroke();
          if (lit) {
            c.beginPath();
            c.arc(cx - h * 0.036, g.y - h * 0.046, h * 0.044, 0, 2 * Math.PI);
            c.fillStyle = ivory;
            c.fill();
          }
        }
        c.restore();
      }
    } else {
      for (const item of g.items) {
        const cx = x + item.textX * h;
        if (item.count > 0) {
          const n = String(item.count);
          const offset = n.length === 1 ? 0.26 : 0.33;
          this.text('×', cx - offset * h, g.y, h * 0.35, '#ffc664', h * 0.31);
          this.text(n, cx + h * 0.139, g.y + h * 0.033, h * 0.5, '#05201b', h * 0.65);
          this.text(n, cx + h * 0.139, g.y, h * 0.5, ivory, h * 0.65);
        } else {
          const c = this.c;
          c.save();
          c.translate(cx, g.y);
          c.strokeStyle = '#8dffaf';
          c.lineCap = c.lineJoin = 'round';
          c.lineWidth = h * 0.092;
          c.beginPath();
          c.moveTo(-0.195 * h, 0.004 * h);
          c.lineTo(-0.06 * h, 0.142 * h);
          c.lineTo(0.203 * h, -0.157 * h);
          c.stroke();
          c.restore();
        }
      }
    }
    return g;
  }

  title(L: LayoutMetrics, st: Render2DState, alpha: number) {
    const on = st.showTitle && alpha > 0.6;
    const c = this.c;
    c.save();
    c.globalAlpha = alpha;
    const after = this.balance(L, st, st.snap.gold, 0, on, true);
    drawLobby(this, L, st, after, on);
    c.restore();
  }

  // A pair of travelling highlights follows the brass edge at constant
  // speed. These quads share the GPU batch and the static HUD stays cached.
  cupOrbit(sparks: Sparks, L: LayoutMetrics, time: number) {
    const { x, y, w, h } = cupSeat(L, __GM_ENABLED__ && GM);
    sparks.mesh.renderOrder = 1;
    // Match trim.outline's four corners, including the two short verticals.
    const corner = h * 0.315, radius = corner + 1;
    const long = w - 2 * corner, short = h - 2 * corner;
    const cx = x + w / 2, cy = y + h / 2;
    const half = long + short + Math.PI * radius;
    const vertical = long + Math.PI / 2 * radius;
    for (let side = 0; side < 2; side++) {
      for (let j = 0; j < 7; j++) {
        const d = (half * (2.3 + side + time * 0.43) - j * h * 0.144) % (half * 2);
        const sign = d < half ? 1 : -1;
        const u = d % half;
        const v = Math.min(short, Math.max(0, u - vertical));
        const a = Math.max(0, u - long - v) / radius;
        const px = cx + sign * (Math.min(u, long) - long / 2 + radius * Math.sin(a));
        const py = cy + sign * (v - short / 2 - radius * Math.cos(a));
        const angle = a + (sign === 1 ? 0 : Math.PI);
        const fade = 1 - j / 7;
        sparks.streak(px, py, h * 0.38, h * 0.17 * fade, angle, '#ffd14e', 0.85 * fade);
        if (!j) {
          sparks.glow(px, py, h * 0.39, '#ffb324', 0.52);
          sparks.put(px, py, h * (0.16 + 0.03 * Math.cos(time * 5 + side)), time * 0.92, '#fffce4', 1);
        }
      }
    }
  }

  cupDock(L: LayoutMetrics, st: Render2DState, on: boolean) {
    if (!st.cup) return;
    const { round, used } = st.cup;
    const width = Math.min(375, L.W * 0.88), x = (L.W - width) / 2;
    const h = Math.min(L.dealH * 0.7, 48), cy = L.dealCy, c = this.c;
    const done = Math.min(10, Math.max(0, round - (st.snap.calendarStatus === 'won' ? 0 : 1)));
    button(c, x, cy - h / 2, width, h, 'jade');
    this.text('已过 ' + done + '/10 关', x + width * 0.205, cy, h * 0.36, ivory, width * 0.31);
    const step = width * 0.058;
    for (let i = 0; i < 10; i++) {
      const px = x + width * 0.411 + i * step;
      c.beginPath();
      c.arc(px, cy, step * 0.333, 0, 2 * Math.PI);
      c.fillStyle = i < done ? '#ffcb42' : '#092e29';
      c.fill();
      c.lineWidth = 1.35;
      c.strokeStyle = i < done ? '#fff4b3' : i === done ? '#ffdc7d' : '#69a696';
      c.stroke();
      if (i === done) this.sparkle(px, cy, step * 0.238);
    }
    const bh = Math.min(54, L.dockCardSize * 0.86);
    const y = L.dockY + (L.dockCardSize - bh) / 2;
    const right = x + width, bw = Math.min(136, width * 0.39);
    const mid = x + (width - bw - 9) / 2;
    this.text(used ? '重开或续命已用完' : '重开或续命 ×1', mid, y + bh * 0.29,
      Math.min(18, bh * 0.39), used ? ivory : '#ffdf87', width - bw - 16);
    this.text(used ? '坚持到最后！' : '看广告，共用一次机会', mid, y + bh * 0.76,
      Math.min(15, bh * 0.3), ivory, width - bw - 16);
    this.choice(right - bw, y, bw, bh, '排行榜', true);
    if (on) this.hit('cup_board', right - bw, y, bw, bh);
  }

  readonly menuMotion = new MenuMotion();

  drawer(L: LayoutMetrics, st: Render2DState, blend: number, tab: DrawerTab) {
    drawMenu(this, L, st, blend, tab, this.menuMotion);
  }

  choice(x: number, y: number, w: number, h: number, text: string, active: boolean) {
    const main = active && w > 104;
    const travel = button(this.c, x, y, w, h, main ? 'red' : active ? 'jade' : 'ivory');
    y += travel;
    const size = Math.min(h * 0.405, main ? 21 : 17);
    if (main) giltText(this.c, text, x + w / 2, y + h * 0.49, size, this.font, w * 0.85);
    else this.text(text, x + w / 2, y + h / 2, size, active ? ivory : ink, w * 0.85);
  }

  inventory(x: number, y: number, s: number, count: number, muted: boolean) {
    const price = count <= 0;
    const text = price ? '+' : count > 99 ? '99+' : String(count);
    const c = this.c;
    const w = s * (text.length > 2 ? 0.52 : text.length === 2 ? 0.443 : 0.364),
      h = s * 0.364;
    const cx = x + s * 0.487 - w * 0.5, cy = y + s * 0.306;
    // Tiny inset counters reuse the finish of the top register. Keep their
    // profiles shallow so they never hide the neighbouring tool silhouettes.
    c.save();
    c.translate(cx, cy);
    rect(c, -w / 2, -h / 2, w, h, h * 0.5);
    const rim = c.createLinearGradient(0, -h / 2, 0, h / 2);
    rim.addColorStop(0, muted ? '#dedecb' : '#fffcce');
    rim.addColorStop(0.53, muted ? '#877660' : '#ca741b');
    rim.addColorStop(1, muted ? '#bcbaa4' : '#ffda79');
    c.fillStyle = rim;
    c.fill();
    rect(c, -w / 2 + h * 0.083, -h * 0.42, w - h * 0.166, h * 0.84, h * 0.42);
    const face = c.createLinearGradient(0, -h * 0.4, 0, h * 0.4);
    face.addColorStop(0, muted ? '#696e66' : price ? '#ff7234' : '#278573');
    face.addColorStop(0.55, muted ? '#494e4c' : price ? '#b51f0c' : '#075042');
    face.addColorStop(1, muted ? '#343b39' : price ? '#751507' : '#032725');
    c.fillStyle = face;
    c.fill();
    this.text(text, 0, 0, s * (price ? 0.291 : 0.227), ivory, w - h * 0.244);
    c.restore();
  }

  confirm(L: LayoutMetrics, st: Render2DState) {
    const type = st.purchase;
    const video = st.snap.canRefill && st.videoStatus !== 'off';
    const canBuy = st.snap.gold >= boosterPrice(type);
    const c = this.c,
      w = Math.min(315, L.W - 38),
      h = video ? 224 : 166,
      x = (L.W - w) / 2,
      y = (L.H - h) / 2;
    c.save();
    c.fillStyle = 'rgba(3,27,26,.66)';
    c.fillRect(0, 0, L.W, L.H);
    this.hit('cancel_tool', 0, 0, L.W, L.H);
    cabinet(c, x, y, w, h, false);
    crest(c, L.W / 2, y + 8, Math.min(w - 36, 218), 47);
    this.hit('drawer_noop', x, y, w, h);
    const targeted = type === BoosterType.Hammer || type === BoosterType.FreeMove || type === BoosterType.Reverse;
    giltText(c, '补充' + toolNames[type], L.W / 2, y + 7, 21, this.font, w * 0.54);
    const offer = boosterPrice(type) + ' 金币购买 ' + boosterPackSize(type) +
      (targeted ? ' 次，选好目标后扣款' : ' 次，立即使用 1 次');
    let info = canBuy ? offer : '金币不足，需要 ' + boosterPrice(type) + ' 金币';
    if (video && st.videoStatus === 'error') info = '广告暂时无法播放';
    if (video && st.videoStatus === 'cancelled') info = '广告未播完，请重试';
    this.text(info, L.W / 2, y + 72, 15, ink, w - 32);
    if (video) {
      const text = st.videoStatus === 'playing' ? '广告加载中' : '看完广告补充 1 次' + toolNames[type];
      this.choice(x + 21, y + 98, w - 42, 44, text, true);
      this.hit('refill_video', x + 21, y + 98, w - 42, 44, type);
    }
    const bottom = y + h - 68;
    const bw = (w - 56) / 2;
    const cancelWidth = canBuy ? bw : w - 42;
    this.choice(x + 21, bottom, cancelWidth, 44, '取消', false);
    this.hit('cancel_tool', x + 21, bottom, cancelWidth, 44, type);
    if (canBuy) {
      const bx = x + 35 + bw;
      this.choice(bx, bottom, bw, 44, video ? boosterPrice(type) + ' 金币购买' : targeted ? '选择目标' : '购买并使用', !video);
      this.hit('buy_tool', bx, bottom, bw, 44, type);
    }
    c.restore();
  }

  offer(r: Rect, sm: SlotModel, rent: boolean) {
    const w = r.w,
      cx = r.x + w / 2,
      cy = r.y + r.h / 2;
    const free = sm.state === SlotState.Free;
    const done = sm.state === SlotState.Completed;
    this.key(cx - w * 0.409, cy + w * 0.056, w * 0.818, w * 0.4, w * 0.14, true);
    this.text(
      done ? '完成' : rent ? '借 60 秒' : free ? '免费开' : String(sm.price) + ' 金',
      cx,
      cy + w * 0.25,
      w * 0.205,
      ivory,
      w * 0.719,
    );
    if (!done && !rent && !free && sm.openAtPlayerLevel > 0)
      this.text(sm.openAtPlayerLevel + '关免费', cx, cy + w * 0.59, w * 0.19, '#502404', w * 0.846);
  }

  curtain(L: EnamelLayout, slot: number, height: number, tier: number, count: number) {
    const r = L.slotRects[slot];
    const c = this.c;
    const x = r.x + 1,
      y = r.y + 1,
      w = r.w - 2,
      h = Math.min(r.h - 1, height);
    c.save();
    const g = c.createLinearGradient(x, 0, x + w, 0);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 ? '#bf3740' : '#70182a');
    pocketPath(c, L, slot, h);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 1.15;
    c.strokeStyle = '#ebbc69';
    c.stroke();
    c.clip();
    const shine = c.createLinearGradient(x, y, x, y + h);
    shine.addColorStop(0, '#30071399');
    shine.addColorStop(0.25, '#ffbe6c28');
    shine.addColorStop(1, '#27081699');
    c.fillStyle = shine;
    c.fillRect(x, y, w, h);
    const cx = x + w / 2;
    if (h > 49) {
      const d = Math.min(w * 0.55, h * 0.39);
      this.icon('obs_curtain_tassel', cx, y + h * 0.36, d, d);
    }
    const cy = y + h - 14;
    const labelX = project(L, { x: slotX(slot), y: unproject(L, cx, cy).y, z: 0 }).x;
    this.key(labelX - w * 0.434, cy - 9, w * 0.868, 18, 8);
    this.token(tier, labelX - w * 0.215, cy, 8);
    this.text('×' + count, labelX + w * 0.126, cy, 12, ink, w * 0.42);
    c.restore();
  }

  stackBadge(L: EnamelLayout, snap: EngineSnapshot, slot: SlotModel, validTarget: boolean) {
    const label = stackLabel(snap, slot, validTarget);
    if (!label && slot.coins.length !== COINS_PER_SLOT_CAPACITY) return;
    const r = L.slotRects[slot.index];
    const x = project(L, { x: slotX(slot.index), y: slotY(slot.index) - LENGTH / 2, z: 0 }).x;
    const c = this.c;
    const w = r.w * (label ? 0.71 : 0.53);
    const h = r.w * (label ? 0.304 : 0.187);
    const y = r.y + r.h - h * (label ? 0.52 : 0.35);
    c.save();
    rect(c, x - w / 2, y - h * 0.5, w, h, h / 2);
    c.fillStyle = !label ? '#093834' : label.source ? '#61310b' : '#075344';
    c.fill();
    c.strokeStyle = !label ? '#efcd89' : label.source ? '#ffdf72' : '#76ffe0';
    c.lineWidth = label ? 1.5 : 0.75;
    c.stroke();
    this.text(label?.text ?? '10/10', x, y, h * (label ? 0.716 : 0.81), ivory, w * 0.87);
    c.restore();
  }

  focus(c: Context, L: EnamelLayout, slot: number, alpha: number, target: boolean, time: number) {
    c.save();
    c.globalAlpha = alpha * (0.86 + 0.14 * Math.sin(time * 7));
    const color = target ? '#54fffb' : '#ffd458';
    c.shadowColor = color;
    c.shadowBlur = 7;
    pocketPath(c, L, slot);
    c.strokeStyle = color;
    c.lineWidth = 2.4;
    c.stroke();
    c.stroke();
    c.restore();
  }

  shadow(c: Context, x: number, y: number, w: number, lift: number) {
    c.save();
    // The grazing shadow hugs the lower rim at rest, then spreads and
    // separates from the silhouette as the coin rises into the light.
    c.translate(x + w * (0.051 + lift * 0.065), y + w * (0.116 + lift * 0.08));
    c.scale(1, 0.85 - lift * 0.26);
    const g = c.createRadialGradient(0, 0, w * 0.3, 0, 0, w * (0.63 + lift * 0.12));
    g.addColorStop(0, 'rgba(0,5,10,.96)');
    g.addColorStop(0.42, 'rgba(0,4,8,.85)');
    g.addColorStop(0.62, 'rgba(0,4,8,.54)');
    g.addColorStop(1, 'rgba(0,5,11,0)');
    c.globalAlpha = 1 - 0.68 * lift;
    c.fillStyle = g;
    c.fillRect(-w, -w, w * 2, w * 2);
    c.restore();
  }

  trail(c: Context, u: number, sample: (t: number) => { x: number; y: number }) {
    c.save();
    c.beginPath();
    for (let j = 0; j <= 12; j++) {
      const p = sample((j / 12) * u);
      c.lineTo(p.x, p.y);
    }
    c.lineWidth = 1.65;
    c.shadowColor = '#6beafb';
    c.shadowBlur = 7;
    c.strokeStyle = 'rgba(191,248,255,.59)';
    c.stroke();
    c.restore();
  }
}
