// 《里维埃拉筹码社 · Riviera Vintage Club》 Artisanal Editorial Cream-Parchment HUD (Concept D 1:1):
// - Zero thick black cartoon outlines, zero neon glossy plastic gradients, zero visual clutter!
// - Top warm cream-parchment header plaque with brass double-hairline filigree border & scalloped level seal
// - On-board perforated vintage paper ticket cards ("第6关 +600" & "额外 60秒") projected cleanly onto locked oak slots
// - Bottom cream-parchment dock with sculpted Bakelite mechanical keycaps & bespoke crisp espresso-brass icons
// - Live 3D metallic coin thumbnails for goal badges + Riviera editorial Title overlay & 2-tab Folio Drawer

import * as THREE from 'three';
import { CALENDAR_LEVELS } from '../../core/data/calendarLevels';
import { GAME_CONFIG } from '../../core/data/configData';
import { CAMPAIGNS } from '../../core/data/stagesData';
import { getCurrentWinStreakReward } from '../../core/progress';
import {
  BoosterType,
  GameMode,
  SingleLevelFailType,
  SlotState,
  WinStreakRewardType,
  type EngineSnapshot,
  type MoveHintResult,
} from '../../core/types';
import { makeCanvas, type SafeArea } from '../../platform/index';
import { getTierPalette } from '../look/materials';

export interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  payload?: any;
}

export interface ToastBanner {
  text: string;
  subText?: string;
  color: string;
  alpha: number;
  yOff: number;
  age: number;
}

export interface HudRenderState {
  snap: EngineSnapshot;
  showTitle: boolean;
  muted: boolean;
  drawerOpen: boolean;
  drawerTab: 'campaign' | 'calendar';
  calendarPage: number;
  completedCalendars: Set<number>;
  activeHint: MoveHintResult | null;
  toast: ToastBanner | null;
  clock: number;
  projectSlot: (slotIndex: number, yOff?: number, zOff?: number) => [number, number];
  projectSlotRect: (slotIndex: number) => [number, number, number, number];
  getCoinIcon: (tier: number) => HTMLCanvasElement;
}

function getMintFont(): string {
  const wxFont = (globalThis as any).__MINT_FONT__;
  return wxFont
    ? `"${wxFont}", "MintRounded", "PingFang SC", "Microsoft YaHei", sans-serif`
    : `"MintRounded", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
}
const FONT = getMintFont();
const SERIF = `Georgia, "Songti SC", "STSong", "MintRounded", serif`;

// Harmonious Riviera Vintage Club Editorial Color System (Concept D exact palette!)
const PAPER_TOP = '#f6efe0';
const PAPER_BOT = '#ece1c8';
const PAPER_DEEP = '#e2d3b3';
const BORDER_BRASS = '#b49a6d';
const BORDER_SOFT = '#cbb790';
const INK_ESPRESSO = '#3b2618';
const INK_SEPIA = '#705842';
const PINE_TOP = '#357353';
const PINE_BOT = '#225239';
const PINE_DARK = '#163826';
const CRIMSON_STAMP = '#a84239';
const NAVY_CLUB = '#37516e';
const OCHRE_CLUB = '#b8883c';

function rrPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const cr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.arcTo(x + w, y, x + w, y + h, cr);
  ctx.arcTo(x + w, y + h, x, y + h, cr);
  ctx.arcTo(x, y + h, x, y, cr);
  ctx.arcTo(x, y, x + w, y, cr);
  ctx.closePath();
}

/** Draws a warm cream-parchment stationery card with delicate brass double-hairline frame & soft parlor drop shadow. */
function drawParchmentPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  insetLine = true,
): void {
  // Soft warm shadow
  ctx.save();
  rrPath(ctx, x, y + 3, w, h, r);
  ctx.fillStyle = 'rgba(20, 12, 6, 0.28)';
  ctx.fill();

  // Outer brass-taupe rim
  rrPath(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, PAPER_TOP);
  g.addColorStop(1, PAPER_BOT);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = BORDER_BRASS;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (insetLine && w > 24 && h > 24) {
    rrPath(ctx, x + 4.5, y + 4.5, w - 9, h - 9, Math.max(4, r - 3.5));
    ctx.strokeStyle = BORDER_SOFT;
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws a tactile sculpted cream-ivory Bakelite mechanical keycap (Concept D bottom booster keys!). */
function drawBakeliteKeycap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  active = false,
): void {
  ctx.save();
  // Grounded mechanical recess shadow
  rrPath(ctx, x, y + 3, w, h, r);
  ctx.fillStyle = 'rgba(42, 26, 12, 0.26)';
  ctx.fill();

  // Outer sculpted keycap rim (warm antique ivory / muted brass-gold when active)
  rrPath(ctx, x, y, w, h, r);
  const gOuter = ctx.createLinearGradient(x, y, x, y + h);
  if (active) {
    gOuter.addColorStop(0, '#e8cf90');
    gOuter.addColorStop(1, '#b58d3c');
  } else {
    gOuter.addColorStop(0, '#ded1b4');
    gOuter.addColorStop(1, '#baa681');
  }
  ctx.fillStyle = gOuter;
  ctx.fill();

  // Raised tactile cream-ivory keycap top face
  const inset = 3.5;
  rrPath(ctx, x + inset, y + inset - 0.8, w - inset * 2, h - inset * 2 - 1.2, Math.max(4, r - 2.5));
  const gTop = ctx.createLinearGradient(x, y + inset, x, y + h - inset);
  if (active) {
    gTop.addColorStop(0, '#fcf3d9');
    gTop.addColorStop(1, '#efd9a0');
  } else {
    gTop.addColorStop(0, '#fbf6ea');
    gTop.addColorStop(1, '#efe4cc');
  }
  ctx.fillStyle = gTop;
  ctx.fill();

  // Subtle upper catchlight rim
  ctx.strokeStyle = 'rgba(255, 252, 244, 0.85)';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  ctx.restore();
}

/** Draws a clean matte-satin Riviera tactile button (Pine Emerald, French Navy, Warm Ochre, Terracotta — ZERO glossy plastic!). */
function drawRivieraButton(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  topCol: string,
  botCol: string,
  rimCol: string,
  strokeCol = 'rgba(246, 238, 219, 0.35)',
): void {
  ctx.save();
  // Grounded base shadow
  rrPath(ctx, x, y + 3.5, w, h, r);
  ctx.fillStyle = 'rgba(14, 10, 6, 0.30)';
  ctx.fill();

  // Tactile lower lip
  rrPath(ctx, x, y + 2, w, h, r);
  ctx.fillStyle = rimCol;
  ctx.fill();

  // Matte-satin top cap
  rrPath(ctx, x, y, w, h - 2.5, r);
  const g = ctx.createLinearGradient(x, y, x, y + h - 2.5);
  g.addColorStop(0, topCol);
  g.addColorStop(1, botCol);
  ctx.fillStyle = g;
  ctx.fill();

  // Fine editorial hairline highlight
  rrPath(ctx, x + 1.5, y + 1.5, w - 3, h - 5.5, Math.max(3, r - 1.5));
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.restore();
}

/** Draws a Perforated Vintage Paper Ticket Card inside a locked oak slot (Concept D's iconic "第6关 +600" & "额外 60秒"!). */
function drawPerforatedTicket(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: 'unlock' | 'rent',
  canAfford: boolean,
): void {
  const notchR = Math.min(6, w * 0.11);
  const midY = y + h * 0.5;
  const cr = 5;

  const ticketPath = (ox: number, oy: number) => {
    ctx.beginPath();
    ctx.moveTo(x + ox + cr, y + oy);
    ctx.lineTo(x + ox + w - cr, y + oy);
    ctx.arcTo(x + ox + w, y + oy, x + ox + w, y + oy + cr, cr);
    ctx.lineTo(x + ox + w, midY + oy - notchR);
    ctx.arc(x + ox + w, midY + oy, notchR, -Math.PI * 0.5, Math.PI * 0.5, true);
    ctx.lineTo(x + ox + w, y + oy + h - cr);
    ctx.arcTo(x + ox + w, y + oy + h, x + ox + w - cr, y + oy + h, cr);
    ctx.lineTo(x + ox + cr, y + oy + h);
    ctx.arcTo(x + ox, y + oy + h, x + ox, y + oy + h - cr, cr);
    ctx.lineTo(x + ox, midY + oy + notchR);
    ctx.arc(x + ox, midY + oy, notchR, Math.PI * 0.5, -Math.PI * 0.5, true);
    ctx.lineTo(x + ox, y + oy + cr);
    ctx.arcTo(x + ox, y + oy, x + ox + cr, y + oy, cr);
    ctx.closePath();
  };

  ctx.save();
  // Soft paper lift shadow onto the oak slot
  ticketPath(1.5, 2.5);
  ctx.fillStyle = 'rgba(28, 16, 6, 0.34)';
  ctx.fill();

  // Warm cream parchment paper stock
  ticketPath(0, 0);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (accent === 'unlock') {
    g.addColorStop(0, canAfford ? '#f7f1e1' : '#ebe3cf');
    g.addColorStop(1, canAfford ? '#e8dcc0' : '#dad0b8');
  } else {
    g.addColorStop(0, '#f5ecd4');
    g.addColorStop(1, '#e6d4ae');
  }
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = accent === 'unlock' && canAfford ? '#5b8267' : '#a88c5c';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Inner dashed hairline ticket border
  ctx.strokeStyle = accent === 'unlock' && canAfford ? 'rgba(45, 107, 75, 0.36)' : 'rgba(138, 104, 52, 0.38)';
  ctx.lineWidth = 0.9;
  ctx.setLineDash([3, 2.5]);
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
  ctx.setLineDash([]);

  // Subtle horizontal perforation line across ticket waist
  ctx.beginPath();
  ctx.moveTo(x + notchR + 3, midY);
  ctx.lineTo(x + w - notchR - 3, midY);
  ctx.strokeStyle = 'rgba(112, 88, 66, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/** Draws a tasteful muted-crimson circular wax/ink count stamp (ZERO bright neon red glare!). */
function drawInkCountBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string, r = 9.5): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + 1, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(28, 12, 8, 0.28)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON_STAMP;
  ctx.fill();
  ctx.strokeStyle = PAPER_TOP;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PAPER_TOP;
  ctx.font = `800 ${Math.round(r * 1.12)}px ${FONT}`;
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

/** Draws a scalloped vintage antique-brass seal around the level number (Concept D top-left signature!). */
function drawLevelSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, label: string): void {
  ctx.save();
  const lobes = 12;
  ctx.beginPath();
  for (let i = 0; i <= lobes * 4; i++) {
    const a = (i / (lobes * 4)) * Math.PI * 2;
    const rad = r + Math.sin(a * lobes) * 1.8;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#f2e8d2';
  ctx.fill();
  ctx.strokeStyle = BORDER_BRASS;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
  ctx.strokeStyle = BORDER_SOFT;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK_ESPRESSO;
  ctx.font = `800 ${label.length > 4 ? 11.5 : 13.5}px ${FONT}`;
  ctx.fillText(label, cx, cy + 0.5);
  ctx.restore();
}

type EditorialIconKind =
  | 'shuffle'
  | 'hammer'
  | 'freemove'
  | 'reverse'
  | 'rent'
  | 'undo'
  | 'calendar'
  | 'scroll'
  | 'coin'
  | 'bulb'
  | 'sound_on'
  | 'sound_off'
  | 'clock'
  | 'steps'
  | 'home';

/** Draws ultra-crisp, bespoke engraved espresso-brown & brass editorial icons (matches Concept D's minimalist embossed look!). */
function drawEditorialIcon(
  ctx: CanvasRenderingContext2D,
  kind: EditorialIconKind,
  cx: number,
  cy: number,
  size: number,
  color = INK_ESPRESSO,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.7, size * 0.115);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = size * 0.44;

  if (kind === 'shuffle') {
    // Clean twin crossing curved arrows
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, -r * 0.45);
    ctx.bezierCurveTo(-r * 0.15, -r * 0.45, r * 0.15, r * 0.45, r * 0.78, r * 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, r * 0.45);
    ctx.bezierCurveTo(-r * 0.15, r * 0.45, r * 0.15, -r * 0.45, r * 0.78, -r * 0.45);
    ctx.stroke();
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.54, sy * r * 0.45 - r * 0.24);
      ctx.lineTo(r * 0.84, sy * r * 0.45);
      ctx.lineTo(r * 0.54, sy * r * 0.45 + r * 0.24);
      ctx.stroke();
    }
  } else if (kind === 'hammer') {
    // Artisanal brass parlor gavel / mallet
    ctx.rotate(-0.68);
    rrPath(ctx, -r * 0.76, -r * 0.62, r * 1.12, r * 0.54, r * 0.16);
    ctx.fill();
    rrPath(ctx, -r * 0.12, -r * 0.12, r * 0.24, r * 1.02, r * 0.10);
    ctx.fill();
  } else if (kind === 'freemove') {
    // Elegant single-coin lift & directional arc
    ctx.beginPath();
    ctx.arc(0, r * 0.18, r * 0.46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, r * 0.18, r * 0.20, 0, Math.PI * 2);
    ctx.fill();
    // Upward lift chevron
    ctx.beginPath();
    ctx.moveTo(-r * 0.36, -r * 0.56);
    ctx.lineTo(0, -r * 0.92);
    ctx.lineTo(r * 0.36, -r * 0.56);
    ctx.stroke();
  } else if (kind === 'reverse') {
    // Clean circular flip-order arrows
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, -Math.PI * 0.82, Math.PI * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, Math.PI * 0.18, Math.PI * 1.12);
    ctx.stroke();
    // Arrowheads
    ctx.beginPath();
    ctx.moveTo(r * 0.44, -r * 0.10);
    ctx.lineTo(r * 0.72, r * 0.18);
    ctx.lineTo(r * 0.90, -r * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.44, r * 0.10);
    ctx.lineTo(-r * 0.72, -r * 0.18);
    ctx.lineTo(-r * 0.90, r * 0.12);
    ctx.stroke();
  } else if (kind === 'rent') {
    // Classic vintage hourglass for 60s extra slot!
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, -r * 0.78);
    ctx.lineTo(r * 0.62, -r * 0.78);
    ctx.moveTo(-r * 0.62, r * 0.78);
    ctx.lineTo(r * 0.62, r * 0.78);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, -r * 0.78);
    ctx.lineTo(0, 0);
    ctx.lineTo(r * 0.48, -r * 0.78);
    ctx.moveTo(-r * 0.48, r * 0.78);
    ctx.lineTo(0, 0);
    ctx.lineTo(r * 0.48, r * 0.78);
    ctx.stroke();
  } else if (kind === 'undo') {
    ctx.beginPath();
    ctx.arc(r * 0.08, r * 0.10, r * 0.64, -Math.PI * 0.85, Math.PI * 0.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 0.16);
    ctx.lineTo(-r * 0.54, -r * 0.62);
    ctx.lineTo(-r * 0.08, -r * 0.46);
    ctx.stroke();
  } else if (kind === 'calendar') {
    rrPath(ctx, -r * 0.78, -r * 0.62, r * 1.56, r * 1.38, r * 0.24);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.78, -r * 0.18);
    ctx.lineTo(r * 0.78, -r * 0.18);
    ctx.moveTo(-r * 0.36, -r * 0.84);
    ctx.lineTo(-r * 0.36, -r * 0.44);
    ctx.moveTo(r * 0.36, -r * 0.84);
    ctx.lineTo(r * 0.36, -r * 0.44);
    ctx.stroke();
    // Tiny checkmark dot inside calendar
    ctx.beginPath();
    ctx.moveTo(-r * 0.28, r * 0.24);
    ctx.lineTo(-r * 0.04, r * 0.48);
    ctx.lineTo(r * 0.36, r * 0.08);
    ctx.stroke();
  } else if (kind === 'scroll') {
    rrPath(ctx, -r * 0.72, -r * 0.78, r * 1.44, r * 1.56, r * 0.22);
    ctx.stroke();
    for (const ly of [-0.34, 0.04, 0.42]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.38, r * ly);
      ctx.lineTo(r * 0.38, r * ly);
      ctx.stroke();
    }
  } else if (kind === 'coin') {
    const cg = ctx.createLinearGradient(-r, -r, r, r);
    cg.addColorStop(0, '#ebd28a');
    cg.addColorStop(0.5, '#c9a145');
    cg.addColorStop(1, '#8c691c');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5e420b';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,248,220,0.75)';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  } else if (kind === 'bulb') {
    ctx.beginPath();
    ctx.arc(0, -r * 0.18, r * 0.62, Math.PI * 0.78, Math.PI * 2.22);
    ctx.lineTo(r * 0.30, r * 0.48);
    ctx.lineTo(-r * 0.30, r * 0.48);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.24, r * 0.78);
    ctx.lineTo(r * 0.24, r * 0.78);
    ctx.stroke();
  } else if (kind === 'sound_on' || kind === 'sound_off') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.84, -r * 0.30);
    ctx.lineTo(-r * 0.38, -r * 0.30);
    ctx.lineTo(r * 0.10, -r * 0.72);
    ctx.lineTo(r * 0.10, r * 0.72);
    ctx.lineTo(-r * 0.38, r * 0.30);
    ctx.lineTo(-r * 0.84, r * 0.30);
    ctx.closePath();
    ctx.fill();
    if (kind === 'sound_on') {
      ctx.beginPath();
      ctx.arc(r * 0.16, 0, r * 0.40, -0.78, 0.78);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 0.16, 0, r * 0.72, -0.72, 0.72);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(r * 0.38, -r * 0.32);
      ctx.lineTo(r * 0.90, r * 0.32);
      ctx.moveTo(r * 0.90, -r * 0.32);
      ctx.lineTo(r * 0.38, r * 0.32);
      ctx.stroke();
    }
  } else if (kind === 'clock') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.50);
    ctx.lineTo(0, 0);
    ctx.lineTo(r * 0.38, r * 0.20);
    ctx.stroke();
  } else if (kind === 'steps') {
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.14, r * 0.24, r * 0.44, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(r * 0.34, r * 0.16, r * 0.24, r * 0.44, 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'home') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.78, r * 0.02);
    ctx.lineTo(0, -r * 0.74);
    ctx.lineTo(r * 0.78, r * 0.02);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.50, -r * 0.04);
    ctx.lineTo(-r * 0.50, r * 0.70);
    ctx.lineTo(r * 0.50, r * 0.70);
    ctx.lineTo(r * 0.50, -r * 0.04);
    ctx.stroke();
  }
  ctx.restore();
}

export class MintHud {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: THREE.CanvasTexture;
  private readonly quad: THREE.Mesh;

  private cssW = 412;
  private cssH = 915;
  private dpr = 2;
  private safe: SafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
  private hits: HitRegion[] = [];

  constructor() {
    this.canvas = makeCanvas(824, 1830);
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;

    const mat = new THREE.MeshBasicMaterial({
      map: this.tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  resize(w: number, h: number, dpr: number, safe: SafeArea): void {
    this.cssW = Math.max(320, w);
    this.cssH = Math.max(480, h);
    this.dpr = Math.min(2, Math.max(1, dpr));
    this.safe = safe;
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
  }

  hitTest(x: number, y: number): HitRegion | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const r = this.hits[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }

  private addHit(id: string, x: number, y: number, w: number, h: number, payload?: any): void {
    this.hits.push({ id, x, y, w, h, payload });
  }

  render(st: HudRenderState): void {
    const ctx = this.ctx;
    const w = this.cssW;
    const h = this.cssH;
    this.hits = [];

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (st.showTitle) {
      this.drawRivieraTitleOverlay(ctx, w, h, st);
      if (st.drawerOpen) this.drawDrawer(ctx, w, h, st);
      this.tex.needsUpdate = true;
      return;
    }

    this.drawTopParchmentBar(ctx, w, st);
    this.drawBoardOverlays(ctx, w, h, st);
    this.drawBottomBakeliteDock(ctx, w, h, st);

    if (st.snap.activeBooster !== BoosterType.None) {
      this.drawActiveBoosterBanner(ctx, w, st);
    }

    if (st.toast && st.toast.alpha > 0.01) {
      this.drawEditorialToast(ctx, w, h, st.toast);
    }

    if (st.snap.mode === GameMode.MainCampaign && st.snap.isNoMoreMoves) {
      this.drawNoMoreMovesModal(ctx, w, h, st);
    } else if (st.snap.mode === GameMode.CalendarSingle && st.snap.calendarStatus !== 'playing') {
      this.drawCalendarEndModal(ctx, w, h, st);
    }

    if (st.drawerOpen) {
      this.drawDrawer(ctx, w, h, st);
    }

    this.tex.needsUpdate = true;
  }

  // ── 1. Riviera Vintage Club Editorial Title Overlay ────────────────────────
  private drawRivieraTitleOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, st: HudRenderState): void {
    const vg = ctx.createRadialGradient(w * 0.5, h * 0.45, 50, w * 0.5, h * 0.5, h * 0.68);
    vg.addColorStop(0, 'rgba(18, 34, 24, 0.22)');
    vg.addColorStop(1, 'rgba(12, 22, 16, 0.66)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    const topY = Math.max(16, this.safe.top + 10);

    // Top-left parchment gold balance card
    drawParchmentPanel(ctx, 14, topY, 114, 34, 10, false);
    drawEditorialIcon(ctx, 'coin', 33, topY + 17, 19);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText(String(st.snap.gold), 48, topY + 17.5);

    // Top-right mute keycap
    drawBakeliteKeycap(ctx, w - 50, topY, 36, 34, 10);
    drawEditorialIcon(ctx, st.muted ? 'sound_off' : 'sound_on', w - 32, topY + 17, 16);
    this.addHit('btn_mute', w - 50, topY, 36, 34);

    // Editorial Cream-Parchment Club Crest Card
    const plaqueW = Math.min(w - 36, 330);
    const plaqueH = 128;
    const px = (w - plaqueW) * 0.5;
    const py = Math.max(topY + 58, h * 0.13);

    drawParchmentPanel(ctx, px, py, plaqueW, plaqueH, 14, true);

    // Subtle antique-brass horizontal decorative divider rules
    ctx.strokeStyle = BORDER_BRASS;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 28, py + 36);
    ctx.lineTo(px + plaqueW - 28, py + 36);
    ctx.moveTo(px + 48, py + 95);
    ctx.lineTo(px + plaqueW - 48, py + 95);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_SEPIA;
    ctx.font = `700 11px ${SERIF}`;
    ctx.fillText('RIVIERA VINTAGE CLUB · EST. 1928', w * 0.5, py + 23);

    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `900 31px ${FONT}`;
    ctx.fillText('里维埃拉筹码社', w * 0.5, py + 66);

    ctx.fillStyle = INK_SEPIA;
    ctx.font = `700 12px ${SERIF}`;
    ctx.fillText('Artisanal 3D Coin Parlor · Pocket Sort', w * 0.5, py + 109);

    // Live 3D satin-metal coin preview line right below crest
    const sampleY = py + plaqueH + 16;
    const coinTiers = [1, 2, 3, 4, 5];
    const spacing = 46;
    const startX = w * 0.5 - ((coinTiers.length - 1) * spacing) * 0.5;
    coinTiers.forEach((t, i) => {
      const icon = st.getCoinIcon(t);
      const bob = Math.sin(st.clock * 2.2 + i * 0.75) * 2.5;
      ctx.drawImage(icon, startX + i * spacing - 22, sampleY + bob, 44, 44);
    });

    // Bottom Editorial Action Stack
    const botBase = h - Math.max(22, this.safe.bottom + 16);
    const ctaW = Math.min(w - 42, 316);
    const ctaX = (w - ctaW) * 0.5;

    // Secondary row (日历挑战 + 高阶机关体验)
    const subY = botBase - 46;
    const subW = (ctaW - 10) * 0.5;
    drawRivieraButton(ctx, ctaX, subY, subW, 44, 11, '#466485', NAVY_CLUB, '#24374d');
    drawEditorialIcon(ctx, 'calendar', ctaX + 24, subY + 21, 17, PAPER_TOP);
    ctx.textAlign = 'left';
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 13.5px ${FONT}`;
    ctx.fillText(`日历 ${st.completedCalendars.size}/38`, ctaX + 40, subY + 21.5);
    this.addHit('title_start_calendar', ctaX, subY, subW, 44);

    drawRivieraButton(ctx, ctaX + subW + 10, subY, subW, 44, 11, '#c99748', OCHRE_CLUB, '#7a5822');
    ctx.textAlign = 'center';
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 13.5px ${FONT}`;
    ctx.fillText('高阶机关体验', ctaX + subW + 10 + subW * 0.5, subY + 21.5);
    this.addHit('title_demo_lategame', ctaX + subW + 10, subY, subW, 44);

    // Primary Pine-Emerald Bakelite CTA Button
    const mainY = subY - 68;
    const campName = CAMPAIGNS[st.snap.campaignId]?.label ?? '全机制进阶版';
    drawRivieraButton(ctx, ctaX, mainY, ctaW, 56, 13, PINE_TOP, PINE_BOT, PINE_DARK);
    ctx.textAlign = 'center';
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `900 21px ${FONT}`;
    ctx.fillText('开始牌局', w * 0.5, mainY + 22);
    ctx.fillStyle = 'rgba(246, 238, 219, 0.82)';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.fillText(`第 ${st.snap.playerLevel} 关 · 第${st.snap.boardIndex + 1}盘 · ${campName}`, w * 0.5, mainY + 42);
    this.addHit('title_start_main', ctaX, mainY, ctaW, 56);

    // Campaign Selector Parchment Pill above CTA
    const selW = 154;
    const selY = mainY - 44;
    drawParchmentPanel(ctx, (w - selW) * 0.5, selY, selW, 34, 10, false);
    drawEditorialIcon(ctx, 'scroll', (w - selW) * 0.5 + 22, selY + 17, 16, INK_ESPRESSO);
    ctx.textAlign = 'left';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `800 12.5px ${FONT}`;
    ctx.fillText('切换官方进度表', (w - selW) * 0.5 + 37, selY + 17.5);
    this.addHit('open_drawer_camp', (w - selW) * 0.5, selY, selW, 34);
  }

  // ── 2. Top Cream-Parchment Editorial Header Bar (Matches Concept D 1:1!) ───
  private drawTopParchmentBar(ctx: CanvasRenderingContext2D, w: number, st: HudRenderState): void {
    const padX = 12;
    const topY = Math.max(10, this.safe.top + 8);
    const snap = st.snap;

    // Unified Cream-Parchment Header Plaque with double brass hairline frame
    const barW = w - padX * 2;
    const barH = 74;
    drawParchmentPanel(ctx, padX, topY, barW, barH, 10, true);

    // Subtle vertical divider separating Level Seal from Goal & Controls (exact Concept D header layout!)
    const leftDivX = padX + 74;
    ctx.strokeStyle = BORDER_SOFT;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(leftDivX, topY + 8);
    ctx.lineTo(leftDivX, topY + barH - 8);
    ctx.stroke();

    // 1. Left Scalloped Brass Medallion Level Seal ("第 X 关" / "日历 #X")
    const lvLabel = snap.mode === GameMode.CalendarSingle ? `日历#${snap.calendarIndex}` : `第${snap.playerLevel}关`;
    drawLevelSeal(ctx, padX + 37, topY + barH * 0.5, 25, lvLabel);

    // 2. Center-Left Goal Coin Medallion(s) OR Calendar Countdown
    const goalStartX = leftDivX + 10;
    if (snap.mode === GameMode.MainCampaign) {
      const goals = snap.goals.slice(0, 2);
      goals.forEach((g, idx) => {
        const gx = goalStartX + idx * 48;
        const gy = topY + 10;
        // Subtle recessed paper circle behind goal coin
        ctx.beginPath();
        ctx.arc(gx + 19, gy + 19, 19, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(180, 154, 109, 0.16)';
        ctx.fill();

        const icon = st.getCoinIcon(g.coinTier);
        ctx.drawImage(icon, gx + 1, gy + 1, 36, 36);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = g.remaining === 0 ? PINE_TOP : INK_ESPRESSO;
        ctx.font = `800 12.5px ${FONT}`;
        ctx.fillText(g.remaining === 0 ? '✓' : `×${g.remaining}`, gx + 19, gy + 47);
      });
    } else {
      const isTime = snap.calendarFailType === SingleLevelFailType.Time;
      const valStr = isTime
        ? `${Math.floor(snap.timeLeft / 60)}:${String(Math.ceil(snap.timeLeft) % 60).padStart(2, '0')}`
        : `${snap.movesLeft} 步`;
      const warn = isTime ? snap.timeLeft <= 15 : snap.movesLeft <= 5;
      rrPath(ctx, goalStartX, topY + 20, 88, 34, 9);
      ctx.fillStyle = warn ? CRIMSON_STAMP : '#e8dcc0';
      ctx.fill();
      ctx.strokeStyle = warn ? '#7a2922' : BORDER_BRASS;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      drawEditorialIcon(ctx, isTime ? 'clock' : 'steps', goalStartX + 18, topY + 37, 15, warn ? PAPER_TOP : INK_ESPRESSO);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = warn ? PAPER_TOP : INK_ESPRESSO;
      ctx.font = `800 14px ${FONT}`;
      ctx.fillText(valStr, goalStartX + 31, topY + 38);
    }

    // 3. Right Side Row 1 (inside parchment bar): Gold Coin Counter + Utility Buttons (Home, Hint, Mute)
    const rightEdge = padX + barW - 10;
    const btnS = 26;
    const row1Y = topY + 9;
    const muteX = rightEdge - btnS;
    const hintX = muteX - btnS - 5;
    const homeX = hintX - btnS - 5;

    // Gold Coin Pill cleanly left of Home button
    const goldW = 76;
    const goldX = homeX - goldW - 6;
    rrPath(ctx, goldX, row1Y, goldW, btnS, 8);
    ctx.fillStyle = '#e8dcc0';
    ctx.fill();
    ctx.strokeStyle = BORDER_SOFT;
    ctx.lineWidth = 1;
    ctx.stroke();
    drawEditorialIcon(ctx, 'coin', goldX + 14, row1Y + btnS * 0.5, 16);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `800 13px ${FONT}`;
    ctx.fillText(String(snap.gold), goldX + 26, row1Y + btnS * 0.5 + 0.5);

    const drawMiniUtilityBtn = (bx: number, by: number, icon: EditorialIconKind, active = false) => {
      rrPath(ctx, bx, by, btnS, btnS, 7);
      ctx.fillStyle = active ? '#e6cf90' : '#ebe0c6';
      ctx.fill();
      ctx.strokeStyle = active ? OCHRE_CLUB : BORDER_BRASS;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      drawEditorialIcon(ctx, icon, bx + btnS * 0.5, by + btnS * 0.5, 13.5, INK_ESPRESSO);
    };

    drawMiniUtilityBtn(homeX, row1Y, 'home');
    this.addHit('go_lobby', homeX, row1Y, btnS, btnS);

    drawMiniUtilityBtn(hintX, row1Y, 'bulb', Boolean(st.activeHint));
    this.addHit('btn_hint', hintX, row1Y, btnS, btnS);

    drawMiniUtilityBtn(muteX, row1Y, st.muted ? 'sound_off' : 'sound_on');
    this.addHit('btn_mute', muteX, row1Y, btnS, btnS);

    // 4. Right Side Row 2 (inside parchment bar): Harmonious WinStreak Pill + Calendar + Campaign Table Pills
    const row2Y = topY + 40;
    const pillH = 24;
    const campW = 54;
    const calW = 54;
    const wsW = 56;
    const campX = rightEdge - campW;
    const calX = campX - calW - 5;
    const wsX = calX - wsW - 5;

    // WinStreak subtle parchment-pine indicator
    const wsReward = getCurrentWinStreakReward(snap.winStreak);
    const req = Math.max(1, wsReward.merges);
    const pct = Math.min(1, snap.winStreak.mergesCount / req);
    rrPath(ctx, wsX, row2Y, wsW, pillH, 7);
    ctx.fillStyle = '#e7dbc0';
    ctx.fill();
    ctx.strokeStyle = BORDER_SOFT;
    ctx.lineWidth = 1;
    ctx.stroke();
    // Subtle pine progress fill along bottom edge of pill
    if (pct > 0) {
      rrPath(ctx, wsX + 2, row2Y + pillH - 4.5, Math.max(6, (wsW - 4) * pct), 3, 1.5);
      ctx.fillStyle = PINE_TOP;
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `800 10.5px ${FONT}`;
    const wsTag =
      wsReward.type === WinStreakRewardType.RainbowCoin
        ? `连${Math.max(1, snap.winStreak.level)}·彩`
        : `连胜 ${Math.max(1, snap.winStreak.level)}`;
    ctx.fillText(wsTag, wsX + wsW * 0.5, row2Y + pillH * 0.5 - 1);

    // Calendar 38 pill (harmonious muted French navy)
    rrPath(ctx, calX, row2Y, calW, pillH, 7);
    ctx.fillStyle = NAVY_CLUB;
    ctx.fill();
    drawEditorialIcon(ctx, 'calendar', calX + 13, row2Y + pillH * 0.5, 12, PAPER_TOP);
    ctx.textAlign = 'left';
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 11px ${FONT}`;
    ctx.fillText('日历', calX + 23, row2Y + pillH * 0.5 + 0.5);
    this.addHit('open_drawer_cal', calX, row2Y, calW, pillH);

    // Campaign / Tables pill (harmonious satin pine-emerald)
    rrPath(ctx, campX, row2Y, campW, pillH, 7);
    ctx.fillStyle = PINE_BOT;
    ctx.fill();
    drawEditorialIcon(ctx, 'scroll', campX + 13, row2Y + pillH * 0.5, 12, PAPER_TOP);
    ctx.textAlign = 'left';
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 11px ${FONT}`;
    ctx.fillText('选表', campX + 23, row2Y + pillH * 0.5 + 0.5);
    this.addHit('open_drawer_camp', campX, row2Y, campW, pillH);
  }

  // ── 3. On-Board Perforated Vintage Ticket Cards & Minimal Badges ───────────
  private drawBoardOverlays(ctx: CanvasRenderingContext2D, _w: number, _h: number, st: HudRenderState): void {
    const snap = st.snap;
    let shownRentCard = false;
    const hasExplicitRentSlot = snap.slots.some((s) => s.state === SlotState.RentLocked);

    for (const sm of snap.slots) {
      // A. Free / Purchaseable Slot -> Perforated Vintage Cream Ticket ("第6关 / +600" or "可开启 / 免费开")!
      if (
        snap.mode === GameMode.MainCampaign &&
        (sm.state === SlotState.Free || sm.state === SlotState.Purchaseable)
      ) {
        const [rx, ry, rw, rh] = st.projectSlotRect(sm.index);
        const pad = 4;
        const cx = rx + pad;
        const cy = ry + pad;
        const cw = Math.max(44, rw - pad * 2);
        const ch = Math.max(78, rh - pad * 2);
        const isFree = sm.state === SlotState.Free || sm.price <= 0;
        const canAfford = isFree || snap.gold >= sm.price;

        drawPerforatedTicket(ctx, cx, cy, cw, ch, 'unlock', canAfford);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = INK_ESPRESSO;
        ctx.font = `800 11.5px ${FONT}`;
        const topTxt = sm.openAtPlayerLevel > 0 ? `第${sm.openAtPlayerLevel}关` : '可开启';
        ctx.fillText(topTxt, cx + cw * 0.5, cy + ch * 0.30);

        ctx.fillStyle = canAfford ? PINE_BOT : INK_SEPIA;
        ctx.font = `900 12.5px ${FONT}`;
        ctx.fillText(isFree ? '免费开' : `+${sm.price}`, cx + cw * 0.5, cy + ch * 0.70);

        this.addHit('unlock_slot', cx, cy, cw, ch, sm.index);
        continue;
      }

      // B. RentLocked / First Locked Slot -> Perforated Vintage Parchment Ticket ("额外 / 60秒")!
      const isRentCandidate =
        sm.state === SlotState.RentLocked || (!hasExplicitRentSlot && sm.state === SlotState.Locked);
      if (
        snap.mode === GameMode.MainCampaign &&
        isRentCandidate &&
        !shownRentCard &&
        (snap.boosterCounts[BoosterType.RentSlot] ?? 0) > 0
      ) {
        shownRentCard = true;
        const [rx, ry, rw, rh] = st.projectSlotRect(sm.index);
        const pad = 4;
        const cx = rx + pad;
        const cy = ry + pad;
        const cw = Math.max(44, rw - pad * 2);
        const ch = Math.max(78, rh - pad * 2);

        drawPerforatedTicket(ctx, cx, cy, cw, ch, 'rent', true);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = INK_ESPRESSO;
        ctx.font = `800 12px ${FONT}`;
        ctx.fillText('额外', cx + cw * 0.5, cy + ch * 0.28);

        ctx.fillStyle = '#85591b';
        ctx.font = `800 12px ${FONT}`;
        ctx.fillText(`${GAME_CONFIG.mechanics.rentSlot.rentDuration}秒`, cx + cw * 0.5, cy + ch * 0.68);

        drawInkCountBadge(ctx, cx + cw - 7, cy + ch - 7, String(snap.boosterCounts[BoosterType.RentSlot] ?? 0), 8.5);
        this.addHit('quick_rent_slot', cx, cy, cw, ch, sm.index);
        continue;
      }

      // C. Rent Countdown Pill on active rented slot
      if (sm.state === SlotState.RentOpened) {
        const [sx, sy] = st.projectSlot(sm.index, 0.28, -0.82);
        rrPath(ctx, sx - 23, sy - 10, 46, 20, 6);
        ctx.fillStyle = PAPER_TOP;
        ctx.fill();
        ctx.strokeStyle = OCHRE_CLUB;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = INK_ESPRESSO;
        ctx.font = `800 10.5px ${FONT}`;
        ctx.fillText(`${Math.ceil(sm.rentTimeLeft)}s`, sx, sy + 0.5);
      }

      // D. SlotTag Badge (tier-restricted slot)
      if (sm.slotTag) {
        const [sx, sy] = st.projectSlot(sm.index, 0.25, 0.94);
        const pal = getTierPalette(sm.slotTag.coinTier);
        rrPath(ctx, sx - 22, sy - 9, 44, 18, 6);
        ctx.fillStyle = pal.faceCenter;
        ctx.fill();
        ctx.strokeStyle = PAPER_TOP;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.numFill;
        ctx.font = `800 10.5px ${FONT}`;
        ctx.fillText(`仅 T${sm.slotTag.coinTier}`, sx, sy + 0.5);
      }

      // E. Burgundy Velvet Curtain Count Tag
      for (const cov of sm.covers) {
        if (cov.targetTier > 0) {
          const [sx, sy] = st.projectSlot(sm.index, 0.72, 0);
          rrPath(ctx, sx - 24, sy - 10, 48, 20, 6);
          ctx.fillStyle = PAPER_TOP;
          ctx.fill();
          ctx.strokeStyle = '#872d38';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#701f29';
          ctx.font = `800 10.5px ${FONT}`;
          ctx.fillText(`T${cov.targetTier}×${cov.stage}`, sx, sy + 0.5);
        }
      }

      // F. Clean Espresso-Parchment Stack Count Pill tucked neatly at bottom lip
      if (sm.coins.length >= 8 && (sm.state === SlotState.Opened || sm.state === SlotState.RentOpened)) {
        const [sx, sy] = st.projectSlot(sm.index, 0.14, 1.07);
        rrPath(ctx, sx - 17, sy - 7, 34, 14, 5);
        ctx.fillStyle = sm.coins.length === 10 ? PINE_BOT : 'rgba(46, 30, 18, 0.84)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(244, 236, 216, 0.65)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = PAPER_TOP;
        ctx.font = `800 9px ${FONT}`;
        ctx.fillText(`${sm.coins.length}/10`, sx, sy + 0.5);
      }
    }

    // Idle MoveHint Floating Antique-Gold Arc
    if (st.activeHint && st.activeHint.kind === 'move') {
      const [x1, y1] = st.projectSlot(st.activeHint.sourceSlot, 0.55, 0);
      const [x2, y2] = st.projectSlot(st.activeHint.targetSlot, 0.55, 0);
      const bob = Math.sin(st.clock * 5.2) * 4;
      ctx.save();
      ctx.strokeStyle = '#ebd084';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(x1, y1 + bob);
      ctx.quadraticCurveTo((x1 + x2) * 0.5, Math.min(y1, y2) - 32 + bob, x2, y2 + bob);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ebd084';
      ctx.beginPath();
      ctx.arc(x2, y2 + bob, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ── 4. Bottom Cream-Parchment Mechanical Bakelite Keycap Dock (Concept D 1:1!) ─
  private drawBottomBakeliteDock(ctx: CanvasRenderingContext2D, w: number, h: number, st: HudRenderState): void {
    const snap = st.snap;
    const padX = 12;
    const botPad = Math.max(12, this.safe.bottom + 10);
    const dockH = 82;
    const dockY = h - botPad - dockH;
    const dockW = w - padX * 2;

    // Calendar Mode has no Round 3D Deal Button -> show clean editorial nav pills in that space!
    if (snap.mode === GameMode.CalendarSingle) {
      const navY = dockY - 48;
      const bw = Math.min(164, (dockW - 10) * 0.5);
      const bxL = w * 0.5 - bw - 5;
      const bxR = w * 0.5 + 5;

      drawParchmentPanel(ctx, bxL, navY, bw, 38, 10, false);
      drawEditorialIcon(ctx, 'scroll', bxL + 20, navY + 19, 15, INK_ESPRESSO);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = INK_ESPRESSO;
      ctx.font = `800 12.5px ${FONT}`;
      ctx.fillText('返回主线牌局', bxL + 34, navY + 19.5);
      this.addHit('switch_main', bxL, navY, bw, 38);

      drawRivieraButton(ctx, bxR, navY, bw, 38, 10, '#466485', NAVY_CLUB, '#24374d');
      drawEditorialIcon(ctx, 'calendar', bxR + 20, navY + 18, 15, PAPER_TOP);
      ctx.textAlign = 'left';
      ctx.fillStyle = PAPER_TOP;
      ctx.font = `800 12.5px ${FONT}`;
      ctx.fillText(`日历 (${snap.calendarIndex}/38)`, bxR + 34, navY + 18.5);
      this.addHit('open_drawer_cal', bxR, navY, bw, 38);
    }

    // Unified Cream-Parchment Framed Dock Plaque (matches Concept D's bottom panel!)
    drawParchmentPanel(ctx, padX, dockY, dockW, dockH, 10, true);

    const boosters: Array<{ type: BoosterType; icon: EditorialIconKind; label: string }> =
      snap.mode === GameMode.CalendarSingle
        ? [
            { type: BoosterType.Undo, icon: 'undo', label: '撤销' },
            { type: BoosterType.Reverse, icon: 'reverse', label: '反转' },
            { type: BoosterType.FreeMove, icon: 'freemove', label: '自由移' },
            { type: BoosterType.Hammer, icon: 'hammer', label: '锤碎' },
            { type: BoosterType.Shuffle, icon: 'shuffle', label: '洗牌' },
          ]
        : [
            { type: BoosterType.Shuffle, icon: 'shuffle', label: '洗牌' },
            { type: BoosterType.Hammer, icon: 'hammer', label: '锤碎' },
            { type: BoosterType.FreeMove, icon: 'freemove', label: '自由移' },
            { type: BoosterType.Reverse, icon: 'reverse', label: '反转' },
            { type: BoosterType.RentSlot, icon: 'rent', label: '租槽' },
          ];

    const gap = 8;
    const innerPad = 14;
    const tileW = Math.min(58, (dockW - innerPad * 2 - gap * (boosters.length - 1)) / boosters.length);
    const keyS = Math.min(tileW, 46);
    const totalW = boosters.length * tileW + (boosters.length - 1) * gap;
    const startX = (w - totalW) * 0.5;

    boosters.forEach((b, idx) => {
      const colX = startX + idx * (tileW + gap);
      const kx = colX + (tileW - keyS) * 0.5;
      const ky = dockY + 10;
      const count = snap.boosterCounts[b.type] ?? 0;
      const isAct = snap.activeBooster === b.type;

      drawBakeliteKeycap(ctx, kx, ky, keyS, keyS, 10, isAct);
      drawEditorialIcon(ctx, b.icon, kx + keyS * 0.5, ky + keyS * 0.5 - 1, 22, isAct ? '#5c3c06' : INK_ESPRESSO);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isAct ? PINE_BOT : INK_ESPRESSO;
      ctx.font = `800 10.5px ${FONT}`;
      ctx.fillText(b.label, colX + tileW * 0.5, dockY + dockH - 13);

      drawInkCountBadge(ctx, kx + keyS - 2, ky + 3, String(count), 8.5);
      this.addHit('booster', colX, dockY + 6, tileW, dockH - 12, b.type);
    });
  }

  private drawActiveBoosterBanner(ctx: CanvasRenderingContext2D, w: number, st: HudRenderState): void {
    const names: Partial<Record<BoosterType, string>> = {
      [BoosterType.Hammer]: '锤碎 · 点选含币槽位击碎顶层障碍',
      [BoosterType.FreeMove]: '自由移 · 点选任意单枚硬币跨槽移动',
      [BoosterType.Reverse]: '反转 · 点选槽位倒置整槽硬币顺序',
      [BoosterType.RentSlot]: '租槽 · 点选锁定槽位临时开启 60 秒',
    };
    const msg = names[st.snap.activeBooster] ?? '点选目标槽位使用道具';
    const bw = Math.min(w - 28, 306);
    const bx = (w - bw) * 0.5;
    const by = Math.max(92, this.safe.top + 90);
    drawRivieraButton(ctx, bx, by, bw, 30, 9, '#c99748', OCHRE_CLUB, '#7a5822');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 11.5px ${FONT}`;
    ctx.fillText(`${msg} (点此取消)`, w * 0.5, by + 14.5);
    this.addHit('booster', bx, by, bw, 30, BoosterType.None);
  }

  private drawEditorialToast(ctx: CanvasRenderingContext2D, w: number, h: number, t: ToastBanner): void {
    ctx.save();
    ctx.globalAlpha = t.alpha;
    const tw = Math.min(w - 40, 286);
    const th = t.subText ? 56 : 40;
    const tx = (w - tw) * 0.5;
    const ty = h * 0.36 + t.yOff;

    drawParchmentPanel(ctx, tx, ty, tw, th, 11, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `900 16.5px ${FONT}`;
    ctx.fillText(t.text, w * 0.5, ty + (t.subText ? 21 : th * 0.5));
    if (t.subText) {
      ctx.fillStyle = INK_SEPIA;
      ctx.font = `700 11.5px ${FONT}`;
      ctx.fillText(t.subText, w * 0.5, ty + 40);
    }
    ctx.restore();
  }

  private drawNoMoreMovesModal(ctx: CanvasRenderingContext2D, w: number, h: number, st: HudRenderState): void {
    ctx.fillStyle = 'rgba(14, 22, 16, 0.68)';
    ctx.fillRect(0, 0, w, h);

    const cw = Math.min(w - 36, 326);
    const ch = 236;
    const cx = (w - cw) * 0.5;
    const cy = (h - ch) * 0.5;
    drawParchmentPanel(ctx, cx, cy, cw, ch, 14, true);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `900 21px ${FONT}`;
    ctx.fillText('牌桌已满 · 无步可走', w * 0.5, cy + 40);

    ctx.fillStyle = INK_SEPIA;
    ctx.font = `700 12px ${FONT}`;
    const nextLoss = st.snap.lossCount + 1;
    ctx.fillText(
      nextLoss >= 4 ? `重试将触发第 ${nextLoss} 次失败自动检查点减压` : '可使用洗牌/租槽脱困，或从检查点重试',
      w * 0.5,
      cy + 72,
    );

    const bw = (cw - 44) * 0.5;
    drawRivieraButton(ctx, cx + 16, cy + 102, bw, 44, 10, '#c99748', OCHRE_CLUB, '#7a5822');
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 14px ${FONT}`;
    ctx.fillText('洗牌脱困', cx + 16 + bw * 0.5, cy + 123);
    this.addHit('booster', cx + 16, cy + 102, bw, 44, BoosterType.Shuffle);

    drawRivieraButton(ctx, cx + 28 + bw, cy + 102, bw, 44, 10, PINE_TOP, PINE_BOT, PINE_DARK);
    ctx.fillStyle = PAPER_TOP;
    ctx.fillText('租借新槽', cx + 28 + bw + bw * 0.5, cy + 123);
    this.addHit('booster', cx + 28 + bw, cy + 102, bw, 44, BoosterType.RentSlot);

    drawRivieraButton(ctx, cx + 16, cy + 164, cw - 32, 44, 10, '#bd534a', CRIMSON_STAMP, '#732922');
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 14.5px ${FONT}`;
    ctx.fillText('从检查点重试本关', w * 0.5, cy + 185);
    this.addHit('btn_checkpoint_retry', cx + 16, cy + 164, cw - 32, 44);
  }

  private drawCalendarEndModal(ctx: CanvasRenderingContext2D, w: number, h: number, st: HudRenderState): void {
    ctx.fillStyle = 'rgba(14, 22, 16, 0.68)';
    ctx.fillRect(0, 0, w, h);

    const won = st.snap.calendarStatus === 'won';
    const cw = Math.min(w - 36, 326);
    const ch = 224;
    const cx = (w - cw) * 0.5;
    const cy = (h - ch) * 0.5;
    drawParchmentPanel(ctx, cx, cy, cw, ch, 14, true);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = won ? PINE_BOT : CRIMSON_STAMP;
    ctx.font = `900 22px ${FONT}`;
    ctx.fillText(
      won ? `日历第 ${st.snap.calendarIndex} 关通关！` : st.snap.calendarStatus === 'lost_time' ? '时间耗尽' : '步数耗尽',
      w * 0.5,
      cy + 46,
    );

    const bw = cw - 40;
    if (won) {
      drawRivieraButton(ctx, cx + 20, cy + 88, bw, 46, 11, PINE_TOP, PINE_BOT, PINE_DARK);
      ctx.fillStyle = PAPER_TOP;
      ctx.font = `800 15px ${FONT}`;
      ctx.fillText(
        st.snap.calendarIndex < CALENDAR_LEVELS.length ? `挑战下一关 (#${st.snap.calendarIndex + 1})` : '返回日历列表',
        w * 0.5,
        cy + 110,
      );
      this.addHit('cal_next', cx + 20, cy + 88, bw, 46);
    } else {
      const reviveTxt =
        st.snap.calendarStatus === 'lost_time'
          ? `续命 +${GAME_CONFIG.singleLevel.additionalTime} 秒`
          : `续命 +${GAME_CONFIG.singleLevel.additionalMovesCount} 步`;
      drawRivieraButton(ctx, cx + 20, cy + 88, bw, 46, 11, '#c99748', OCHRE_CLUB, '#7a5822');
      ctx.fillStyle = PAPER_TOP;
      ctx.font = `800 15px ${FONT}`;
      ctx.fillText(reviveTxt, w * 0.5, cy + 110);
      this.addHit('cal_revive', cx + 20, cy + 88, bw, 46);
    }

    drawRivieraButton(ctx, cx + 20, cy + 150, bw, 42, 11, '#466485', NAVY_CLUB, '#24374d');
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 14px ${FONT}`;
    ctx.fillText('重玩本关', w * 0.5, cy + 170);
    this.addHit('btn_restart', cx + 20, cy + 150, bw, 42);
  }

  // ── 5. Editorial Riviera 2-Tab Folio Drawer (6 Campaigns / 38 Calendars) ───
  private drawDrawer(ctx: CanvasRenderingContext2D, w: number, h: number, st: HudRenderState): void {
    ctx.fillStyle = 'rgba(14, 22, 16, 0.68)';
    ctx.fillRect(0, 0, w, h);
    this.addHit('close_drawer', 0, 0, w, h);

    const dw = Math.min(w - 22, 376);
    const dh = Math.min(h - 76, 592);
    const dx = (w - dw) * 0.5;
    const dy = (h - dh) * 0.5;

    drawParchmentPanel(ctx, dx, dy, dw, dh, 14, true);
    this.addHit('drawer_noop', dx, dy, dw, dh);

    // Header
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK_ESPRESSO;
    ctx.font = `900 18.5px ${FONT}`;
    ctx.fillText(st.drawerTab === 'campaign' ? '官方进度表与关卡跳转' : '每日谜题挑战 (38关)', dx + dw * 0.5, dy + 28);

    // Close X
    drawRivieraButton(ctx, dx + dw - 42, dy + 13, 28, 28, 8, '#bd534a', CRIMSON_STAMP, '#732922');
    ctx.fillStyle = PAPER_TOP;
    ctx.font = `800 13px ${FONT}`;
    ctx.fillText('✕', dx + dw - 28, dy + 26.5);
    this.addHit('close_drawer', dx + dw - 42, dy + 13, 28, 28);

    // 2 Tabs
    const tabY = dy + 52;
    const tabW = (dw - 36) * 0.5;
    const tabs: Array<{ id: 'campaign' | 'calendar'; label: string }> = [
      { id: 'campaign', label: '主线进度 (6套)' },
      { id: 'calendar', label: '日历挑战 (38关)' },
    ];
    tabs.forEach((tb, i) => {
      const tx = dx + 14 + i * (tabW + 8);
      const act = st.drawerTab === tb.id;
      if (act) {
        drawRivieraButton(ctx, tx, tabY, tabW, 34, 9, PINE_TOP, PINE_BOT, PINE_DARK);
        ctx.fillStyle = PAPER_TOP;
      } else {
        rrPath(ctx, tx, tabY, tabW, 34, 9);
        ctx.fillStyle = PAPER_DEEP;
        ctx.fill();
        ctx.strokeStyle = BORDER_SOFT;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = INK_SEPIA;
      }
      ctx.font = `800 13px ${FONT}`;
      ctx.fillText(tb.label, tx + tabW * 0.5, tabY + 16.5);
      this.addHit('drawer_tab', tx, tabY, tabW, 34, tb.id);
    });

    if (st.drawerTab === 'campaign') {
      let y = tabY + 46;
      const allCamps = Object.values(CAMPAIGNS);
      for (const camp of allCamps) {
        const isCur = st.snap.mode === GameMode.MainCampaign && st.snap.campaignId === camp.id;
        rrPath(ctx, dx + 14, y, dw - 28, 52, 10);
        ctx.fillStyle = isCur ? '#e8d7ae' : '#f1e7d0';
        ctx.fill();
        ctx.strokeStyle = isCur ? PINE_BOT : BORDER_SOFT;
        ctx.lineWidth = isCur ? 1.8 : 1.1;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = INK_ESPRESSO;
        ctx.font = `800 13.5px ${FONT}`;
        ctx.fillText(camp.label, dx + 26, y + 19);
        ctx.fillStyle = INK_SEPIA;
        ctx.font = `700 11px ${FONT}`;
        ctx.fillText(`${camp.stages.length} 阶段 · 来源 ${camp.source}`, dx + 26, y + 37);

        if (isCur) {
          ctx.textAlign = 'right';
          ctx.fillStyle = PINE_BOT;
          ctx.font = `800 12px ${FONT}`;
          ctx.fillText('进行中 ✓', dx + dw - 24, y + 26);
        }
        this.addHit('pick_campaign', dx + 14, y, dw - 28, 52, camp.id);
        y += 58;
      }

      // Quick Stage Jump Shortcuts
      y += 6;
      ctx.textAlign = 'left';
      ctx.fillStyle = INK_ESPRESSO;
      ctx.font = `800 12px ${FONT}`;
      ctx.fillText('快捷跳转体验各期机关（当前表）：', dx + 16, y + 10);
      y += 24;

      const curCamp = CAMPAIGNS[st.snap.campaignId] ?? allCamps[0];
      const jumps = [
        { label: '开局 Lv.1', idx: 0 },
        { label: '中期 绳/冰', idx: Math.min(curCamp.stages.length - 1, 24) },
        { label: '中后 帘幕', idx: Math.min(curCamp.stages.length - 1, 80) },
        { label: '高阶 全机关', idx: Math.min(curCamp.stages.length - 1, 151) },
      ];
      const jw = (dw - 28 - 18) / 4;
      jumps.forEach((j, i) => {
        const jx = dx + 14 + i * (jw + 6);
        drawRivieraButton(ctx, jx, y, jw, 36, 9, '#466485', NAVY_CLUB, '#24374d');
        ctx.textAlign = 'center';
        ctx.fillStyle = PAPER_TOP;
        ctx.font = `800 10.5px ${FONT}`;
        ctx.fillText(j.label, jx + jw * 0.5, y + 17.5);
        this.addHit('jump_stage', jx, y, jw, 36, j.idx);
      });
    } else {
      const perPage = 20;
      const totalPages = Math.ceil(CALENDAR_LEVELS.length / perPage);
      const page = Math.max(0, Math.min(totalPages - 1, st.calendarPage));
      const slice = CALENDAR_LEVELS.slice(page * perPage, (page + 1) * perPage);

      const cols = 4;
      const gap = 8;
      const cellW = (dw - 28 - gap * (cols - 1)) / cols;
      const cellH = 74;
      const startY = tabY + 46;

      slice.forEach((lv, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cx = dx + 14 + col * (cellW + gap);
        const cy = startY + row * (cellH + gap);
        const done = st.completedCalendars.has(lv.index);
        const cur = st.snap.mode === GameMode.CalendarSingle && st.snap.calendarIndex === lv.index;

        rrPath(ctx, cx, cy, cellW, cellH, 9);
        ctx.fillStyle = cur ? '#e8d49c' : done ? '#dce8dc' : '#f1e7d0';
        ctx.fill();
        ctx.strokeStyle = cur ? OCHRE_CLUB : done ? PINE_TOP : BORDER_SOFT;
        ctx.lineWidth = cur ? 1.8 : 1.1;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = INK_ESPRESSO;
        ctx.font = `800 15.5px ${FONT}`;
        ctx.fillText(`#${lv.index}`, cx + cellW * 0.5, cy + 21);

        const isTime = lv.failType === SingleLevelFailType.Time;
        drawEditorialIcon(ctx, isTime ? 'clock' : 'steps', cx + cellW * 0.5 - 20, cy + 43, 10.5, INK_SEPIA);
        ctx.textAlign = 'left';
        ctx.fillStyle = INK_SEPIA;
        ctx.font = `700 10.5px ${FONT}`;
        ctx.fillText(isTime ? `${lv.timeLeft}s` : `${lv.movesLeft}步`, cx + cellW * 0.5 - 11, cy + 43.5);
        ctx.textAlign = 'center';
        ctx.font = `700 10px ${FONT}`;
        ctx.fillStyle = done ? PINE_BOT : INK_SEPIA;
        ctx.fillText(done ? '✓ 已通关' : `${lv.slots.filter((s) => s[0] === 20).length}槽`, cx + cellW * 0.5, cy + 60);
        this.addHit('pick_calendar', cx, cy, cellW, cellH, lv.index);
      });

      const py = dy + dh - 46;
      const pw = 96;
      drawBakeliteKeycap(ctx, dx + 14, py, pw, 34, 9);
      ctx.fillStyle = INK_ESPRESSO;
      ctx.font = `800 12px ${FONT}`;
      ctx.fillText('◀ 上一页', dx + 14 + pw * 0.5, py + 16.5);
      this.addHit('cal_page', dx + 14, py, pw, 34, Math.max(0, page - 1));

      ctx.fillStyle = INK_SEPIA;
      ctx.fillText(`第 ${page + 1} / ${totalPages} 页`, dx + dw * 0.5, py + 16.5);

      drawBakeliteKeycap(ctx, dx + dw - 14 - pw, py, pw, 34, 9);
      ctx.fillStyle = INK_ESPRESSO;
      ctx.fillText('下一页 ▶', dx + dw - 14 - pw * 0.5, py + 16.5);
      this.addHit('cal_page', dx + dw - 14 - pw, py, pw, 34, Math.min(totalPages - 1, page + 1));
    }
  }

  dispose(): void {
    this.tex.dispose();
    this.quad.geometry.dispose();
    (this.quad.material as THREE.Material).dispose();
  }
}
