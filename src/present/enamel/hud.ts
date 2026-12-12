import type { Casino2DSpriteKey } from '../../assets/casino2dAtlas';
import { BoosterType, GameMode, SlotState, type SlotModel } from '../../core/types';
import type { LayoutMetrics, Render2DState } from '../view2d';
import { colorOf, giltText } from './coins';
import type { EnamelTable } from './scene';
import { goalSeat, toolNames, type Goal } from './rack';
import { boosterPackSize, boosterPrice } from '../../core/boosters';
import { project, unproject, slotX, slotY, LENGTH, WELL, type EnamelLayout } from './layout';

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

export class EnamelHud {
  constructor(
    private c: Context,
    private font: string,
    private hit: (id: string, x: number, y: number, w: number, h: number, payload?: unknown) => void,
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

  private text(t: string, x: number, y: number, size: number, color = ink, width = 400) {
    const c = this.c;
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 ' + size + 'px ' + this.font;
    c.fillText(t, x, y + 0.027 * size, width);
  }

  key(x: number, y: number, w: number, h: number, r: number, dark = false) {
    const c = this.c;
    c.save();
    c.shadowColor = '#00191399';
    c.shadowBlur = 9;
    c.shadowOffsetY = 6;
    const edge = Math.min(3, h * 0.06);
    rect(c, x, y + edge, w, h, r);
    c.fillStyle = dark ? '#092524' : '#936032';
    c.fill();
    c.shadowColor = 'transparent';
    rect(c, x, y, w, h, r);
    const g = c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, dark ? '#47857a' : '#fffdf1');
    g.addColorStop(0.28, dark ? '#1d5751' : '#fff3d6');
    g.addColorStop(0.94, dark ? '#0c3836' : '#f9dfb2');
    g.addColorStop(1, dark ? '#0b2926' : '#dea569');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = dark ? '#9ac5ab' : '#ffedc4';
    c.lineWidth = 1.3;
    c.stroke();
    rect(c, x + 1.7, y + 1.8, w - 3.4, h - 4, r - 2);
    c.strokeStyle = dark ? '#194a40' : '#ffe7bbb0';
    c.lineWidth = 1;
    c.stroke();
    c.restore();
  }

  private sparkle(x: number, y: number, r: number) {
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
    const action = (x: number, image: Casino2DSpriteKey, id: string) => {
      this.key(x - s * 0.49, y - s * 0.49, s * 0.98, s * 0.98, s * 0.267);
      const c = this.c;
      c.save();
      c.translate(x, y);
      c.scale(s / 40, s / 40);
      c.fillStyle = ink;
      c.lineWidth = 2.2;
      c.lineCap = 'round';
      c.strokeStyle = ink;
      if (image === 'btn_gear') {
        for (let j = 0; j < 8; j++) {
          c.rotate(Math.PI / 4);
          rect(c, -2.32, -12.5, 4.64, 6, 1.2);
          c.fill();
        }
        c.beginPath();
        c.arc(0, 0, 10, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.arc(0, 0, 4.15, 0, Math.PI * 2);
        c.fillStyle = ivory;
        c.fill();
      } else if (image === 'btn_hint') {
        const glow = c.createLinearGradient(0, -11, 0, 5);
        glow.addColorStop(0, '#ffdf46');
        glow.addColorStop(1, '#f5940b');
        c.fillStyle = glow;
        c.beginPath();
        c.arc(0, -3.6, 8.5, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 1.2;
        c.strokeStyle = '#cb7112';
        c.stroke();
        c.fillStyle = ink;
        rect(c, -4.45, 4, 8.9, 6, 1.9);
        c.fill();
        rect(c, -2.45, 8.5, 4.9, 3.4, 1.2);
        c.fill();
        c.strokeStyle = '#fffde2';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, -3, 5, 3.55, 4.78);
        c.stroke();
      } else {
        c.beginPath();
        c.moveTo(-11, -4.1);
        c.lineTo(-6, -4.1);
        c.lineTo(1, -10);
        c.lineTo(1, 10);
        c.lineTo(-6, 4.1);
        c.lineTo(-11, 4.1);
        c.closePath();
        c.fill();
        c.stroke();
        if (st.muted) {
          c.beginPath();
          c.moveTo(6, -3);
          c.lineTo(12, 3);
          c.moveTo(12, -3);
          c.lineTo(6, 3);
          c.stroke();
        } else
          for (const r of [6.4, 11]) {
            c.beginPath();
            c.arc(0, 0, r, -0.85, 0.85);
            c.stroke();
          }
      }
      c.restore();
      if (interactive) this.hit(id, x - s * 0.56, y - s * 0.56, s * 1.12, s * 1.12);
    };
    action(pad + s * 0.5, 'btn_gear', 'open_drawer');
    const x = pad + s * 1.17;
    this.key(x, y - s * 0.346, s * 1.94, s * 0.69, s * 0.32, true);
    const d = s * (0.58 + Math.sin(pop * Math.PI) * 0.104);
    this.icon('icon_star_coin', x + s * 0.35, y, d, d);
    this.text(String(Math.round(gold)), x + s * 1.246, y, s * 0.41, ivory, s * 1.12);
    const right = W - pad - s * 0.5;
    action(right, st.muted ? 'btn_sound_off' : 'btn_sound_on', 'btn_mute');
    const cal = st.snap.mode === GameMode.CalendarSingle;
    if (!menu) action(right - s * 1.21, 'btn_hint', 'btn_hint');
    const t = menu ? '珐琅铸币坊' : cal ? '日历 ' + st.snap.calendarIndex : '第' + st.snap.playerLevel + '关';
    const cx = W * (menu ? 0.564 : 0.537);
    this.c.save();
    this.c.shadowColor = '#001d1be6';
    this.c.shadowBlur = 5;
    this.c.shadowOffsetY = 4;
    this.text(t, cx, y, s * (menu ? 0.76 : 0.705), ivory, W * (menu ? 0.396 : 0.272));
    this.c.restore();
    if (!menu && t.length < 5) {
      const w = t.length === 3 ? 0.134 : 0.151;
      this.sparkle(cx - W * w, y, s * 0.147);
      this.sparkle(cx + W * w, y, s * 0.147);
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
  ) {
    this.balance(L, st, gold, pop, on, false);
    const s = st.snap,
      g = goalSeat(L, s, override);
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
      this.text('清空币槽', x + 1.18 * h, g.y, h * 0.36, ivory, h * 1.63);
    } else if (g.dial === 'empty') {
      this.text('凑齐 10 枚合成', x, g.y, h * 0.35, ivory, h * 3.01);
    } else {
      for (const item of g.items) {
        const cx = x + item.textX * h;
        if (item.count > 0) {
          this.text('×' + item.count, cx, g.y, 0.49 * h, ivory, 0.99 * h);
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
    const { W, dealCx, dealCy, dealW, dealH, dockY, dockCardSize } = L;
    const on = st.showTitle && alpha > 0.6;
    const c = this.c;
    c.save();
    c.globalAlpha = alpha;
    const after = this.balance(L, st, st.snap.gold, 0, on, true);
    const cy = (after + L.trayY) * 0.5,
      h = L.trayY - after;
    this.text('集齐 10 枚同色硬币，合成升级', W * 0.5, cy, Math.min(h * 0.31, W * 0.044), ivory);
    for (const k of [-1, 1]) this.sparkle(W * (0.5 + k * 0.34), cy, 6);
    const labels = ['日历挑战', '选择关卡', '高阶体验'];
    const ids = ['title_start_calendar', 'open_drawer_camp', 'title_demo_lategame'];
    if (on) this.hit('title_start_main', dealCx - dealW * 0.54, dealCy - dealH * 0.58, dealW * 1.08, dealH * 1.16);
    labels.forEach((t, i) => {
      const w = W * 0.286,
        x = W * (0.041 + i * 0.316),
        height = dockCardSize * 0.742,
        y = dockY + dockCardSize * 0.13;
      this.key(x, y, w, height, 13);
      this.text(t, x + w / 2, y + height / 2, w * 0.143);
      if (on) this.hit(ids[i], x, y, w, height);
    });
    c.restore();
  }

  choice(x: number, y: number, w: number, h: number, text: string, active: boolean) {
    this.key(x, y, w, h, Math.min(h * 0.32, 15), active);
    this.text(text, x + w / 2, y + h / 2, Math.min(h * 0.4, 15), active ? ivory : ink, w * 0.87);
  }

  inventory(x: number, y: number, s: number, count: number, muted: boolean) {
    const price = count <= 0;
    const text = price ? '+' : count > 99 ? '99+' : String(count);
    const c = this.c;
    const w = s * (text.length > 2 ? 0.48 : text.length === 2 ? 0.405 : 0.338),
      h = 0.338 * s;
    const cx = x + s * 0.487 - w * 0.5,
      cy = y + s * 0.323;
    c.save();
    rect(c, cx - w / 2, cy - h / 2, w, h, h * 0.49);
    c.fillStyle = muted ? '#495454' : price ? '#a83c0e' : '#073c37';
    c.fill();
    c.strokeStyle = muted ? '#c9c5ae' : '#ffe39c';
    c.lineWidth = Math.max(1, s * 0.023);
    c.stroke();
    this.text(text, cx, cy, s * (price ? 0.305 : 0.231), ivory, w * 0.82);
    c.restore();
  }

  confirm(L: LayoutMetrics, type: BoosterType) {
    const c = this.c,
      w = Math.min(315, L.W - 38),
      h = 166,
      x = (L.W - w) / 2,
      y = (L.H - h) / 2;
    c.save();
    c.fillStyle = 'rgba(3,27,26,.66)';
    c.fillRect(0, 0, L.W, L.H);
    this.hit('cancel_tool', 0, 0, L.W, L.H);
    this.key(x, y, w, h, 20);
    this.hit('drawer_noop', x, y, w, h);
    const targeted = type === BoosterType.Hammer || type === BoosterType.FreeMove || type === BoosterType.Reverse;
    this.text('补充' + toolNames[type], L.W / 2, y + 34, 22);
    this.text(
      boosterPrice(type) +
        ' 金币购买 ' +
        boosterPackSize(type) +
        (targeted ? ' 次，选好目标后扣款' : ' 次，立即使用 1 次'),
      L.W / 2,
      y + 72,
      15,
      ink,
      w - 32,
    );
    const bw = (w - 48) / 2;
    for (let i = 0; i < 2; i++) {
      const bx = x + 17 + i * (bw + 14);
      this.choice(bx, y + 104, bw, 44, i ? (targeted ? '选择目标' : '购买并使用') : '取消', !!i);
      this.hit(i ? 'buy_tool' : 'cancel_tool', bx, y + 104, bw, 44, type);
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
      this.text(sm.openAtPlayerLevel + '关免费', cx, cy + w * 0.59, w * 0.159, '#673713', w * 0.8);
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

  full(L: EnamelLayout, slot: number) {
    const r = L.slotRects[slot];
    const x = project(L, { x: slotX(slot), y: slotY(slot) - LENGTH / 2, z: 0 }).x;
    const c = this.c;
    const w = r.w * 0.49,
      h = r.w * 0.169;
    rect(c, x - w / 2, r.y + r.h - h * 0.85, w, h, h / 2);
    c.fillStyle = '#093834';
    c.fill();
    c.strokeStyle = '#efcd89';
    c.lineWidth = 0.75;
    c.stroke();
    this.text('10/10', x, r.y + r.h - h * 0.35, h * 0.81, ivory, w * 0.87);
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
