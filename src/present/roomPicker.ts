import { sceneIds, scenes, type AmbienceScene, type Scene } from '../audio/scenes';
import type { EnamelHud } from './enamel/hud';
import { button, trimHeld } from './enamel/trim';
import type { Render2DState } from './view2d';

type Paint = Pick<EnamelHud, 'c' | 'text'>;
type Hit = (id: string, x: number, y: number, w: number, h: number, payload: unknown) => void;
const ink = '#123f38', gold = '#ffe299', ivory = '#fff7dc';

const enamel: Record<AmbienceScene, [string, string]> = {
  rain: ['#57aed4', '#18498a'], fire: ['#ff814a', '#941c1a'],
  summer: ['#ffc94a', '#ae4811'], sea: ['#39d5d9', '#005499'],
  train: ['#8395d3', '#26255d'], shop: ['#ea8150', '#7c241a'],
  night: ['#7767d2', '#272061'], cafe: ['#c78b59', '#5d301d'],
  stream: ['#56c787', '#065644'], snow: ['#7cd6ed', '#2a609f'],
  space: ['#ae75dc', '#423483'], deep: ['#208ecb', '#052155'],
};

// Small stamped scenes. Canvas paths keep the artwork consistent on hosts
// without an emoji font, using the same panel texture as the rest of the menu.
function mark(c: CanvasRenderingContext2D, id: AmbienceScene, x: number, y: number, radius: number) {
  c.save();
  c.translate(x, y);
  c.scale(radius / 15, radius / 15);
  c.lineJoin = c.lineCap = 'round';
  const circle = (x: number, y: number, r: number, paint?: string | CanvasGradient) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (paint) { c.fillStyle = paint; c.fill(); } else c.stroke();
  };
  const line = (...pts: number[]) => {
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke();
  };
  const g = c.createLinearGradient(0, -14, 0, 14);
  const [top, bottom] = enamel[id];
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  circle(0, 0.6, 15, '#703c17');
  circle(0, 0, 14.4, gold);
  circle(0, 0, 13, g);
  c.strokeStyle = c.fillStyle = ivory;
  c.lineWidth = 1.9;
  switch (id) {
    case 'rain':
      circle(-5, -2.3, 3.6, ivory);
      circle(0, -4, 4.8, ivory);
      circle(5, -2.2, 3.5, ivory);
      for (const dx of [-5, 0, 5]) line(dx, 3.7, dx - 1.3, 6.7);
      break;
    case 'fire':
      c.beginPath();
      c.moveTo(-1, -10);
      c.bezierCurveTo(1, -4, -7, -2, -6.8, 3);
      c.bezierCurveTo(-6, 11, 7, 11, 7, 2);
      c.quadraticCurveTo(7, -2, 5, -4);
      c.lineTo(4, -1);
      c.quadraticCurveTo(3, -7, -1, -10);
      c.fillStyle = '#ffe772';
      c.fill();
      circle(0, 4, 3.2, ivory);
      break;
    case 'summer':
      circle(0, 0, 4.6, ivory);
      for (let i = 0; i < 8; i++) { line(0, -7.1, 0, -9.3); c.rotate(Math.PI / 4); }
      break;
    case 'sea':
      circle(3.8, -5.3, 3.1, '#ffe47c');
      for (const dy of [0, 4.8]) {
        c.beginPath();
        c.moveTo(-8, dy);
        c.bezierCurveTo(-2, dy - 5, 1, dy + 5, 8, dy);
        c.stroke();
      }
      break;
    case 'train':
      line(-5.5, 4, -5.5, -6, -3, -8, 3, -8, 5.5, -6, 5.5, 4, -5.5, 4);
      line(-5, -1, 5, -1);
      for (const dx of [-1, 1]) {
        circle(dx * 3, 1.5, 1, gold);
        line(dx * 3, 4, dx * 6, 8);
      }
      break;
    case 'shop':
      line(-8, -2, 0, -8, 8, -2, -8, -2);
      for (const dx of [-5, 0, 5]) line(dx, 0, dx, 4);
      line(-7, 6.6, 7, 6.6);
      break;
    case 'night':
      circle(-1, 0, 8, '#fff2b4');
      circle(2.2, -2.5, 7, g);
      circle(5, -5, 1.7, ivory);
      circle(7.5, 0, 1, gold);
      break;
    case 'cafe':
      circle(5.5, 1, 3);
      c.fillStyle = ivory;
      c.fillRect(-7, -2, 12, 6);
      line(-4, 4, -3, 5, 2, 5, 3, 4);
      line(-6, 7, 5, 7);
      for (const dx of [-3, 1]) line(dx, -5, dx + 1, -7, dx, -9);
      break;
    case 'stream':
      line(-8, 1, -3, -7, 0, -2, 3, -6, 8, 1);
      line(-7, 2, 3, 2, -3, 5, 5, 6);
      break;
    case 'snow':
      for (let i = 0; i < 6; i++) {
        line(0, 0, 0, -9);
        line(-2.5, -6.8, 0, -4.5, 2.5, -6.8);
        c.rotate(Math.PI / 3);
      }
      break;
    case 'space':
      c.rotate(-0.5);
      circle(0, 0, 5.8, gold);
      c.scale(1, 0.3);
      circle(0, 0, 10);
      break;
    case 'deep':
      circle(-3, 3, 4.8);
      circle(4, -4, 3.1);
      circle(-5, -6.5, 1.5, ivory);
      circle(6, 5, 1.5, gold);
      break;
  }
  c.restore();
}

export function roomSelector(p: Paint, x: number, y: number, w: number, scene: Scene) {
  const c = p.c;
  const cy = y + (trimHeld(c, x, y, w, 42) ? 23 : 21);
  button(c, x, y, w, 42, 'jade');
  c.save();
  c.strokeStyle = gold;
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = 2.7;
  for (const [i, h] of [3, 7, 11, 5, 8].entries()) {
    c.beginPath();
    c.moveTo(x + 18 + i * 4.8, cy - h);
    c.lineTo(x + 18 + i * 4.8, cy + h);
    c.stroke();
  }
  p.text('环境音', x + 77, cy, 17, ivory);
  const name = scene === 'off' ? '已关闭' : scenes[scene][0];
  const labelWidth = Math.min(16 * name.length, w - 175);
  const end = x + w - 33;
  if (scene !== 'off') mark(c, scene, end - labelWidth - 20, cy, 13);
  p.text(name, end - labelWidth / 2, cy, 16, gold, labelWidth);
  c.beginPath();
  c.moveTo(x + w - 20, cy - 5);
  c.lineTo(x + w - 15, cy);
  c.lineTo(x + w - 20, cy + 5);
  c.stroke();
  c.restore();
}

export function roomPicker(p: Paint, hit: Hit, x: number, y: number, w: number,
    st: Pick<Render2DState, 'scene' | 'roomVolume' | 'roomStatus' | 'muted'>) {
  const c = p.c;
  const scene = st.scene ?? (st.muted ? 'off' : 'rain');
  const hint = scene === 'off' ? '环境音已关，轻点下方场景试听'
    : st.roomStatus === 'unavailable' ? '当前设备暂时无法播放环境音'
    : st.roomStatus === 'loading' ? '正在准备「' + scenes[scene][0] + '」…'
    : scenes[scene][1];
  p.text(hint, x + w / 2, y + 69, 14, gold, w);
  const cell = (w - 10) / 2;
  for (const [i, id] of sceneIds.entries()) {
    const bx = x + (i % 2) * (cell + 10), by = y + 86 + Math.floor(i / 2) * 47;
    const on = scene === id;
    const cy = by + (trimHeld(c, bx, by, cell, 40) ? 22 : 20);
    button(c, bx, by, cell, 40, on ? 'jade' : 'ivory');
    mark(c, id, bx + 22, cy, 14);
    p.text(scenes[id][0], bx + (cell + 28) / 2, cy, 16, on ? ivory : ink, cell - 57);
    if (on) {
      c.save();
      // Pin the tick to the brass corner, outside the longest scene title.
      c.translate(bx + cell - 7, by + 6);
      c.beginPath();
      c.arc(0, 0, 8.5, 0, Math.PI * 2);
      c.fillStyle = '#00694e';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = gold;
      c.stroke();
      c.lineWidth = 2.1;
      c.strokeStyle = ivory;
      c.lineJoin = c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-4, 0);
      c.lineTo(-1.4, 3);
      c.lineTo(4, -3);
      c.stroke();
      c.restore();
    }
    hit('btn_scene', bx, by - 2, cell, 46, id);
  }
  const stride = (w - 44) / 4;
  const volumeY = y + 388;
  p.text('音量', x + 18, volumeY, 16, ivory);
  for (const [i, label] of ['关', '轻柔', '标准', '饱满'].entries()) {
    const bx = x + 44 + i * stride;
    const on = i === (scene === 'off' ? 0 : st.roomVolume ?? 2);
    button(c, bx + 2, volumeY - 18, stride - 4, 36, on ? 'jade' : 'ivory');
    p.text(label, bx + stride / 2, volumeY, 15, on ? gold : ink, stride - 12);
    hit(i ? 'btn_room_volume' : 'btn_scene', bx, volumeY - 23, stride, 46, i || 'off');
  }
  p.text(scene === 'off' ? '下次打开游戏仍会关闭环境音' : '每次打开游戏随机播放，可随时切换',
    x + w / 2, y + 420, 13, gold, w);
}
