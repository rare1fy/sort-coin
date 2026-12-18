// Shared HUD, animation and input. Retain Canvas2D for devices without WebGL.
import { faceAnchor, guideCurve, paintGuide, shineGuide } from './guide';
import { Grip, drawDropTarget, gripLift, type GripPose } from './grip';
import { Feedback, type FeedbackKind } from './feedback';
import { boosterBlock, boosterPrice } from '../core/boosters';
import { calendarSets, goalSeat, quickRentIndex, rentLidIndex, toolSeat, toolsFor, type GoalSeat } from './enamel/rack';
import { Lid } from './enamel/ornaments';
import { emblemAwake } from './enamel/dealEmblem';
import { EnamelTable } from './enamel/scene';
import {
  COIN_TILT,
  DIAMETER,
  hitsCoin,
  layoutFor,
  renderScale,
  MiniResolution,
  seat,
  seatPoint,
  project,
  unproject,
  slotAt,
  type EnamelLayout,
} from './enamel/layout';
import { cabinet, crest, pressTrim } from './enamel/trim';
import { giltText } from './enamel/coins';
import { EnamelHud } from './enamel/hud';
import {
  CASINO_2D_DIMS,
  CASINO_2D_URIS,
  DEAL_SOCKET_NORM,
  TRAY_SIZE,
  TRAY_SLOT_RECTS,
  type Casino2DSpriteKey,
} from '../assets/casino2dAtlas';
import { CALENDAR_LEVELS } from '../core/data/calendarLevels';
import type { Cup } from '../platform/cup';
import { hasCalendarMove } from '../core/hintAndStuck';
import type { CalendarRun } from '../core/save';
import type { DrawerTab } from './menu';
import { drawCelebration, type Celebration } from './celebration';
import { paintStarCoach, type StarCue } from './starCoach';
import { GAME_CONFIG } from '../core/data/configData';
import {
  BoosterType,
  COINS_PER_SLOT_CAPACITY,
  CoinType,
  GameMode,
  SingleLevelFailType,
  SlotState,
  type EngineSnapshot,
  type GameEvent,
  type MoveHintResult,
  type SlotModel,
} from '../core/types';
import { G, HAS_DOM, TOUCH_WEB, type SafeArea } from '../platform/index';

export interface ToastBanner {
  slot?: number;
  urgent?: boolean;
  text: string;
  subText?: string;
  color: string;
  alpha: number;
  yOff: number;
  age: number;
}

export interface HitRegion2D {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  payload?: any;
}

export type VideoStatus = 'off' | 'ready' | 'playing' | 'cancelled' | 'error';

export interface Render2DState {
  greeting?: import('../core/opinion').Greeting;
  canVote?: boolean;
  vote?: import('../core/opinion').Vote;
  energy?: number;
  offer?: import('../core/playOffer').PlayOffer;
  effects?: boolean;
  scene?: import('../audio/scenes').Scene;
  roomVolume?: import('../audio/scenes').RoomVolume;
  roomStatus?: import('../audio/scenes').RoomStatus;
  snap: EngineSnapshot;
  muted: boolean;
  showTitle: boolean;
  drawerOpen: boolean;
  drawerTab: DrawerTab;
  vibration: boolean;
  calendarPage: number;
  completedCalendars: Set<number>;
  pausedDays: ReadonlyMap<number, CalendarRun>;
  cup?: Cup;
  dayResult: string;
  slotOffer?: { index: number; price: number };
  saveNotice: string;
  celebration?: Celebration;
  star?: StarCue | null;
  starTime?: number;
  gm?: import('../preview').Preview;
  activeHint: MoveHintResult | null;
  toast: ToastBanner | null;
  purchase: BoosterType;
  videoStatus: VideoStatus;
  clock: number;
}

const LIFT_ANGLE = 0.15;
const LIFT_SCALE = 0.055;
const LIFT_HEIGHT = 0.32;

interface FlyingCoinAnim {
  uid: number;
  tier: number;
  type: CoinType;
  stage: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  targetSlot: number;
  targetIdx: number;
  t: number;
  delay: number;
  dur: number;
  arcH: number;
  fromDeal: boolean;
  startScale: number;
  startLift: number;
  grab?: GripPose;
  returning?: boolean;
  announce?: number;
  source?: { slot: number; index: number };
}

interface GlideAnim {
  fromX: number;
  fromY: number;
  t: number;
  dur: number;
  arcH: number;
}

interface MergeAnim {
  slotIndex: number;
  cx: number;
  cy: number;
  t: number; // 0 .. startDelay + 0.72s
  startDelay: number; // waits for incoming moved/dealt coins to finish flying cleanly into the slot!
  fromTier: number;
  toTier: number;
  isNewTier: boolean;
  matchesGoal: boolean;
  calendar: boolean;
  sounded?: boolean;
  gather?: boolean;
  shuffle?: boolean;
  waveSparkIdx: number;
  flashFired: boolean;
  flyingRemovedUids: Set<number>;
  oldCoins: Array<{
    origin?: CachedCoinMeta;
    uid: number;
    x: number;
    y: number;
    size: number;
    type: CoinType;
    tier: number;
    stage: number;
  }>;
  spawnedUids: Set<number>;
}

interface GoalOrbAnim {
  tier: number;
  fromX: number;
  fromY: number;
  ctrlX: number;
  ctrlY: number;
  toX: number;
  toY: number;
  t: number;
  dur: number;
}

interface FlipRevealAnim {
  t: number; // 0..0.28s
}

interface HammerAnim {
  slotIndex: number;
  x: number;
  y: number;
  t: number; // 0..0.42s
  hitFired: boolean;
}

interface DebrisCoin {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  slot: number;
  index: number;
  size: number;
  type: CoinType;
  tier: number;
  stage: number;
  life: number;
  maxLife: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'star' | 'ring' | 'dot' | 'sprite';
  rot: number;
  vrot: number;
  spriteKey?: Casino2DSpriteKey;
}

interface UnlockAnim {
  slotIndex: number;
  t: number;
  lidKey: Casino2DSpriteKey;
  hadLock: boolean;
  kind: Lid;
}

interface CachedCoinMeta {
  x: number;
  y: number;
  size: number;
  slot: number;
  idx: number;
  type: CoinType;
  tier: number;
  stage: number;
}

function getMintFont(): string {
  const wxFont = G.__MINT_FONT__;
  return wxFont
    ? `"${wxFont}", "MintRounded", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`
    : '"MintRounded", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
}
const FONT = getMintFont();
const INK_DARK = '#302326';
const CREAM_BG = '#fff9ee';
const GREEN_DEEP = '#167834';
const ORANGE_DEEP = '#b34b0a';

// Luminous, color-harmonized Korean candy numeral outlines (ZERO dirty jet-black soot!)
const COIN_NUM_STYLES: ReadonlyArray<{ outline: string; fill: string }> = [
  { outline: '#8c2b10', fill: '#ffffff' }, // T1 Coral-Orange
  { outline: '#435368', fill: '#ffffff' }, // T2 Cool Silver-Blue
  { outline: '#965008', fill: '#ffffff' }, // T3 Honey-Gold
  { outline: '#144d94', fill: '#ffffff' }, // T4 Sky-Blue
  { outline: '#1f6b18', fill: '#ffffff' }, // T5 Lime-Apple Green
  { outline: '#531e8c', fill: '#ffffff' }, // T6 Grape-Violet
  { outline: '#961e52', fill: '#ffffff' }, // T7 Bubblegum-Pink
  { outline: '#0f6b64', fill: '#ffffff' }, // T8 Mint-Turquoise
  { outline: '#8f1723', fill: '#ffffff' }, // T9 Cherry-Red
  { outline: '#193b8f', fill: '#ffffff' }, // T10 Royal Cobalt-Indigo
  { outline: '#9e480a', fill: '#ffffff' }, // T11 Mango-Amber
  { outline: '#126630', fill: '#ffffff' }, // T12 Emerald-Jade
  { outline: '#851b54', fill: '#ffffff' }, // T13 Berry-Magenta
  { outline: '#8f6114', fill: '#ffffff' }, // T14 Butter-Champagne
];

function easeOutCubic(u: number): number {
  const k = 1 - Math.max(0, Math.min(1, u));
  return 1 - k * k * k;
}

function easeInOutCubic(u: number): number {
  const x = Math.max(0, Math.min(1, u));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(u: number, s = 1.75): number {
  const x = Math.max(0, Math.min(1, u)) - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
}

function easeInBack(u: number, s = 1.55): number {
  const x = Math.max(0, Math.min(1, u));
  return (s + 1) * x * x * x - s * x * x;
}

function getCoinSpriteKey(type: CoinType, tier: number, stage: number): Casino2DSpriteKey {
  if (type === CoinType.Hidden && stage > 0) return 'coin_hidden';
  if (type === CoinType.Rainbow) return 'coin_rainbow';
  const idx = ((Math.max(1, tier) - 1) % 14) + 1;
  return `coin_t${idx}` as Casino2DSpriteKey;
}

function getCoinNumStyle(tier: number): { outline: string; fill: string } {
  const idx = (Math.max(1, tier) - 1) % COIN_NUM_STYLES.length;
  return COIN_NUM_STYLES[idx];
}

function getSuitIconKey(slotIndex: number, isPrimaryLock: boolean): Casino2DSpriteKey | null {
  if (isPrimaryLock) return null;
  const col = slotIndex % 5;
  const map: Array<Casino2DSpriteKey | null> = [
    null,
    'icon_suit_heart',
    'icon_suit_club',
    'icon_suit_diamond',
    'icon_suit_spade',
  ];
  return map[col] ?? null;
}

function rrPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  stroke: string,
  strokeW: number,
  shadowDy = 0,
): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (shadowDy > 0) {
    ctx.fillStyle = 'rgba(28, 14, 6, 0.34)';
    ctx.fillText(text, x, y + shadowDy);
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeW;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawCartoonPillButton(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  topCol: string,
  botCol: string,
  lipCol: string,
): void {
  ctx.save();
  rrPath(ctx, x, y + 4, w, h, r);
  ctx.fillStyle = lipCol;
  ctx.fill();
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, topCol);
  g.addColorStop(1, botCol);
  rrPath(ctx, x, y, w, h, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  rrPath(ctx, x + 8, y + 4, w - 16, Math.max(5, h * 0.24), r * 0.5);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fill();
  ctx.restore();
}

export interface LayoutMetrics {
  W: number;
  H: number;
  topY: number;
  trayX: number;
  trayY: number;
  trayW: number;
  trayH: number;
  dealCx: number;
  dealCy: number;
  dealW: number;
  dealH: number;
  dockY: number;
  dockCardSize: number;
  slotRects: Array<{ x: number; y: number; w: number; h: number }>;
}

export class TableView {
  private readonly table: EnamelTable | null;
  private readonly enamel: EnamelHud;
  private idleFrame = '';
  private shakeX = 0;
  private shakeY = 0;
  private revision = 0;
  get showcase() { return this.table?.showcase; }
  get finishingLevel() { return this.pendingFinale === 'level'; }
  get canTeachStar() {
    return !this.intro && !this.grip && !this.flyingCoins.length && !this.coinGlides.size &&
      !this.mergeAnims.length && !this.flipAnims.size && !this.hammerAnims.length && !this.pendingFinale &&
      !this.showcase?.moving && this.drawerBlend < 0.05;
  }
  lobbyPointer(type: string, id: number, x: number, y: number, time: number) {
    const display = this.showcase;
    if (!display || this.drawerBlend > 0.01 || this.modalBlend > 0.01) return false;
    if (type === 'down' && this.hitTest(x, y)) return false;
    if (type !== 'down' && !display.interacting) return false;
    display.pointer(this.layout as EnamelLayout, type, id, x, y, time);
    this.idleFrame = '';
    this.idleUpdate = false;
    return true;
  }

  declare readonly preview?: {
    renderer: 'enamel' | 'canvas';
    goals: Array<{ coinTier: number; remaining: number }> | null;
    setGoals(goals: Array<{ coinTier: number; remaining: number }> | null): void;
  };
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprites: Partial<Record<Casino2DSpriteKey, HTMLImageElement>> = {};
  private loadedCount = 0;
  private readonly totalSprites: number;

  private cssW = 412;
  private cssH = 915;
  private dpr = 2;
  private miniResolution = new MiniResolution();
  private frameSeconds = 0;
  private safe: SafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
  private layout!: LayoutMetrics;
  private hits: HitRegion2D[] = [];

  // Interactive & tactile plunger states
  private validTargetSlots = new Set<number>();
  private hintSlots: [number, number] | null = null;
  private dealHeld = false;
  private dealPressPos = 0; // 0 = up, 1 = fully plunged inside socket
  private dealPressVel = 0;
  private dealBurstFlash = 0;

  // Continuous zero-hard-cut UI blend states
  private titleBlend = 1; // 1 = title visible, 0 = gameplay visible
  private drawerBlend = 0; // 0 = closed, 1 = fully open
  private lastDrawerTab: DrawerTab = 'settings';
  private modalBlend = 0;
  private displayGold = 0;
  private goldPop = 0;
  private goalPop = 0;
  private goalPlaqueCx = 206;
  private goalPlaqueCy = 104;
  private rack?: GoalSeat;
  private toolPush = new Array<number>(5).fill(0);
  private focusMoving = false;
  private shadeMoving = false;
  private overlayOnCoins = false;
  private idleUpdate = false;
  private toolReason = new Map<BoosterType, string | null>();

  pushTool(type: BoosterType) {
    if (!this.lastSnap) return;
    const i = toolsFor(this.lastSnap.mode).findIndex((t) => t === type);
    if (i >= 0) this.toolPush[i] = 1;
    this.idleUpdate = false;
  }

  private firstMoveGuide = 0;

  private get guideBlocked() {
    return !!(this.intro || this.grip || this.flyingCoins.length || this.coinGlides.size ||
      this.mergeAnims.length || this.coinSelectLift.size || this.flipAnims.size || this.hammerAnims.length);
  }
  private goldFrom?: { x: number; y: number; t: number };
  private intro = 0;
  private inLobby?: boolean;
  private previousDial?: EngineSnapshot;
  private pendingFinale?: 'win' | 'fail' | 'level';
  private finaleDelay = 0;
  private lastWarning = Infinity;
  onFinale?: (kind: 'win' | 'fail' | 'level') => void;

  private resetMotion() {
    this.fx.clear();
    this.firstMoveGuide = 0;
    this.goldFrom = undefined;
    this.flyingCoins.length = 0;
    this.coinGlides.clear();
    this.goalOrbs.length = 0;
    this.mergeAnims.length = 0;
    this.landingBounce.clear();
    this.coinRecoil.clear();
    this.flipAnims.clear();
    this.hammerAnims.length = this.debrisCoins.length = this.unlockAnims.length = this.particles.length = 0;
    this.pendingFinale = undefined;
    this.previousDial = undefined;
    this.grip = undefined;
    this.lastWarning = Infinity;
    this.boardShakeT = this.boardShake = 0;
  }
  private enterBoard() {
    this.intro = 0.5;
    this.firstMoveGuide = this.inLobby ? 0 : 2.8;
    this.idleUpdate = false;
    for (let col = 0; col < 5; col++) this.slotFx('start', col, 0.13 + col * 0.037);
  }
  private tickFinale(dt: number) {
    if (
      this.mergeAnims.length ||
      this.goalOrbs.length ||
      this.goldFrom ||
      this.flyingCoins.length ||
      this.hammerAnims.length ||
      this.coinGlides.size ||
      this.unlockAnims.length
    )
      return;
    if (this.previousDial) {
      this.previousDial = undefined;
      this.goalPop = 1;
      this.revision++;
    }
    if (!this.pendingFinale) return;
    this.finaleDelay -= dt;
    if (this.finaleDelay > 0) return;
    const finale = this.pendingFinale;
    const L = this.layout;
    if (finale === 'fail') this.fx.emit('fail', L.W / 2, L.H * 0.48, Math.min(40, L.W * 0.09));
    else {
      this.fx.emit('win', L.W / 2, L.H * (finale === 'level' ? 0.4 : 0.5), Math.min(34, L.W * 0.082));
      this.fx.emit('goal', this.goalPlaqueCx, this.goalPlaqueCy, 24);
    }
    this.onFinale?.(finale);
    this.pendingFinale = undefined;
    this.revision++;
  }

  private grip?: Grip;
  private pressY = 0;
  private liftTime = 0;
  private readonly lifting: GripPose[] = [];

  // Interpolate from the actual lifted grooves, including when the release
  // comes before the first frame of the drag. Draw and release use one pose.
  private heldPose(g: Grip, i: number) {
    const lift = gripLift(this.layout, g.y - this.pressY);
    const p = g.pose(this.layout, i, lift);
    const start = this.lifting[i];
    if (g.tool || !start || this.liftTime >= 0.126) return p;
    const back = g.uids.length - 1 - i;
    const u = Math.min(1, this.liftTime / (0.098 + Math.min(0.028, back * 0.005)));
    const e = easeOutCubic(u);
    p.x = start.x + (p.x - start.x) * e;
    p.y = start.y + (p.y - start.y) * e - Math.sin(u * Math.PI) * this.layout.slotRects[2].w * 0.064;
    p.z = start.z + (p.z - start.z) * e;
    p.scale = start.scale + (p.scale - start.scale) * e;
    p.turn = p.turn * e + 0.13 * Math.sin(u * Math.PI);
    p.spin *= e;
    p.tilt = start.tilt! + (COIN_TILT - LIFT_ANGLE - start.tilt!) * e;
    return p;
  }
  private readonly fx = new Feedback();
  onImpact?: (kind: 'land' | 'merge', value: number, slot: number) => void;
  onLand?: (tier: number, slot: number, depth: number, action: 'move' | 'deal' | 'return', offset: number) => void;
  onPraise?: (slot: number) => void;
  private lastPraise?: ToastBanner;
  onRail?: (kind: 'brush' | 'target' | 'hinge' | 'close', slot: number) => void;
  private brushDistance = 0;
  private pressed?: HitRegion2D;

  pressAt(x: number, y: number) {
    this.pressY = y;
    this.pressed = this.hitTest(x, y) ?? undefined;
    if (this.pressed?.id === 'booster') this.pushTool(this.pressed.payload);
    if (this.pressed?.id === 'title_start_main') this.setDealHeld(true);
    if (this.pressed) this.fx.emit('press', x, y, 16);
    this.idleUpdate = false;
    if (this.pressed) this.revision++;
  }
  clearPress() {
    if (this.pressed?.id === 'title_start_main') this.setDealHeld(false);
    if (this.pressed) this.revision++;
    this.pressed = undefined;
  }

  dragCoins(snap: EngineSnapshot, x: number, y: number, hover: number, capacity: number) {
    if (!this.grip) {
      const g = Grip.pick(snap, x, y);
      if (!g) return;
      this.grip = g;
      this.brushDistance = 0;
      this.liftTime = 0;
      this.lifting.length = 0;
      for (let i = 0; i < g.uids.length; i++) {
        const uid = g.uids[i];
        const lift = this.coinSelectLift.get(uid) ?? 0;
        const idx = snap.selectedRange!.start + i;
        const seat = seatPoint(g.source, idx);
        seat.z += lift * LIFT_HEIGHT;
        const origin = this.table ? project(this.layout as EnamelLayout, seat) : this.getCoinPos(g.source, idx);
        this.lifting.push({
          x: origin.x, y: origin.y - (this.table ? 0 : lift * 7.5), z: seat.z,
          turn: 0, spin: 0, tilt: COIN_TILT - lift * LIFT_ANGLE, scale: 1 + lift * LIFT_SCALE,
        });
      }
      this.revision++;
      // A new gesture can interrupt the last few frames of a landing.
      this.flyingCoins = this.flyingCoins.filter((f) => !g.uids.includes(f.uid));
      for (const uid of g.uids) {
        this.coinGlides.delete(uid);
        this.landingBounce.delete(uid);
      }
    }
    this.trackPointer(x, y, hover, capacity);
  }

  dragTool(type: BoosterType, x: number, y: number, hover: number, valid: boolean) {
    if (!this.grip) this.grip = new Grip(x, y, type);
    this.trackPointer(x, y, hover, valid ? 1 : 0);
  }
  private trackPointer(x: number, y: number, hover: number, capacity: number) {
    const g = this.grip!;
    this.idleUpdate = false;
    if (!g.tool) this.brushDistance += Math.hypot(x - g.x, y - g.y);
    const changed = g.move(x, y, hover, capacity);
    if (changed) this.revision++;
    // A snap replaces the travel sound, even on a large pointer step.
    if (changed && capacity > 0) {
      this.brushDistance = 0;
      this.slotFx('snap', hover);
      this.onRail?.('target', hover);
    } else if (!g.tool) {
      const step = this.layout.slotRects[2].w * 0.9;
      if (this.brushDistance >= step) {
        this.brushDistance %= step;
        this.onRail?.('brush', hover >= 0 ? hover : g.source);
      }
    }
  }

  private slotFx(kind: FeedbackKind, slot: number, delay = 0) {
    const r = this.layout.slotRects[slot];
    if (r) this.fx.emit(kind, r.x + r.w / 2, r.y + r.h * 0.48, r.w * 0.45, delay);
  }

  releaseDrag(accepted: boolean) {
    const g = this.grip;
    if (!g) return;
    this.idleUpdate = false;
    this.revision++;
    this.grip = undefined;
    if (!accepted && g.hover >= 0 && g.hover !== g.source) this.slotFx('miss', g.hover);
    // Queue a return for each lifted piece. A successful engine event replaces
    // only the flights for the UIDs that actually fit into the new pocket.
    g.uids.forEach((uid, i) => {
      const prev = this.prevCoinMeta.get(uid);
      if (!prev) return;
      const grab = this.heldPose(g, i);
      const dist = Math.hypot(prev.x - grab.x, prev.y - grab.y);
      this.coinSelectLift.delete(uid);
      this.flyingCoins.push({
        uid,
        tier: prev.tier,
        type: prev.type,
        stage: prev.stage,
        fromX: grab.x,
        fromY: grab.y,
        toX: prev.x,
        toY: prev.y,
        targetSlot: prev.slot,
        targetIdx: prev.idx,
        t: 0,
        delay: i * 0.012,
        dur: Math.min(0.32, 0.17 + dist / 2300),
        arcH: 17,
        fromDeal: false,
        startScale: grab.scale,
        startLift: 0,
        grab,
        returning: true,
      });
    });
  }

  private drawGrip(refresh: boolean) {
    const g = this.grip;
    if (!g) return;
    const l = this.layout as EnamelLayout,
      t = this.table;
    const p = this.heldPose(g, g.uids.length - 1);
    const d = l.slotRects[2].w;
    if (g.changed) {
      this.fx.trail(p.x, p.y, d, g.capacity ? '#93ffe8' : '#ffdb71');
      g.changed = false;
    }
    if (g.tool) {
      if (t) t.hardware.floatingTool(g.tool, p.x, p.y, d * 1.44, p.spin);
      else this.drawSpriteFit(g.tool === BoosterType.Hammer ? 'icon_hammer' : 'icon_reverse', p.x, p.y, d, d);
    }
    if (t) {
      t.sparks.glow(p.x, p.y + d * 0.28, d * 0.83, g.capacity ? '#93ffe8' : '#ffe897', 0.15);
      t.sparks.put(p.x + d * 0.41, p.y - d * 0.33, d * 0.092, 0.2, '#fffde2', 0.98);
    }
    for (let i = 0; i < g.uids.length; i++) {
      const m = this.prevCoinMeta.get(g.uids[i]);
      if (!m) continue;
      const a = i === g.uids.length - 1 ? p : this.heldPose(g, i),
        front = i === g.uids.length - 1;
      if (t) {
        const pt = unproject(l, a.x, a.y, a.z);
        const size = DIAMETER * a.scale;
        t.batch.put(
          g.covered ? CoinType.Hidden : m.type,
          m.tier,
          g.covered ? 1 : m.stage,
          pt,
          size,
          size,
          front,
          a.turn,
          a.tilt ?? COIN_TILT - LIFT_ANGLE,
          a.spin,
          0.41 + g.bank * 0.23,
        );
      } else
        this.drawUprightCoin(
          g.covered ? CoinType.Hidden : m.type,
          m.tier,
          g.covered ? 1 : m.stage,
          a.x,
          a.y,
          m.size,
          a.scale,
          a.scale,
          front && !g.covered,
        );
    }
    if (refresh) drawDropTarget(this.ctx, l, g, FONT);
  }

  private prompt(s: EngineSnapshot) {
    switch (s.activeBooster) {
      case BoosterType.Hammer:
        return s.mode === GameMode.CalendarSingle ? '收齐前排同色币' : '点槽锤碎';
      case BoosterType.Reverse:
        return '点槽反转';
      case BoosterType.FreeMove:
        return s.selectedSlot === null ? '选择硬币' : '选择目标槽';
      default:
        return '';
    }
  }
  private goldInitialized = false;
  private slotHighlightAlpha: number[] = new Array(15).fill(0);
  private slotHighlightTarget: number[] = new Array(15).fill(0);
  private boosterCardLift: number[] = new Array(5).fill(0);

  // Per-coin & per-slot continuous choreography states
  private propBounce = 0;
  private boardShake = 0;
  private boardShakeT = 0;
  private flyingCoins: FlyingCoinAnim[] = [];
  private coinGlides = new Map<number, GlideAnim>();
  private coinSelectLift = new Map<number, number>(); // uid -> 0..1 smooth lift
  private coinRecoil = new Map<number, number>(); // uid -> 0..1 stack impact ripple
  private landingBounce = new Map<number, number>(); // uid -> 1..0 squash-and-stretch
  private flipAnims = new Map<number, FlipRevealAnim>(); // uid -> hidden card flip
  private mergeAnims: MergeAnim[] = [];
  private goalOrbs: GoalOrbAnim[] = [];
  private hammerAnims: HammerAnim[] = [];
  private debrisCoins: DebrisCoin[] = [];
  private particles: SparkParticle[] = [];
  private unlockAnims: UnlockAnim[] = [];
  private lockShake = new Map<number, number>();

  // Continuous position cache of last rendered coins (prevents ANY 1-frame teleport!)
  private prevCoinMeta = new Map<number, CachedCoinMeta>();
  private lastSnap: EngineSnapshot | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.table = EnamelTable.create(canvas, FONT);
    if (__GM_ENABLED__) {
      this.preview = {
        renderer: this.table ? 'enamel' : 'canvas',
        goals: null,
        setGoals: (goals) => {
          this.preview!.goals = goals;
          this.revision++;
        },
      };
    }
    const ctx = this.table?.ctx ?? canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.enamel = new EnamelHud(
      ctx,
      FONT,
      (...args) => this.addHit(...args),
      (...args) => this.drawSpriteFit(...args),
    );

    const keys: Casino2DSpriteKey[] = this.table
      ? ['icon_star_coin', 'obs_ice', 'obs_curtain_tassel', 'icon_crown']
      : (Object.keys(CASINO_2D_URIS) as Casino2DSpriteKey[]);
    this.totalSprites = keys.length;
    for (const k of keys) {
      const img: HTMLImageElement | null =
        G.wx && typeof G.wx.createImage === 'function'
          ? G.wx.createImage()
          : typeof Image !== 'undefined'
            ? new Image()
            : null;
      if (!img) {
        this.loadedCount++;
        continue;
      }
      img.onload = () => {
        this.sprites[k] = img;
        this.loadedCount++;
      };
      img.onerror = () => {
        this.loadedCount++;
      };
      img.src = CASINO_2D_URIS[k];
    }

    this.computeLayout();
  }

  isReady(): boolean {
    return this.loadedCount >= this.totalSprites;
  }

  resize(cssW: number, cssH: number, dpr: number, safe: SafeArea): void {
    this.idleUpdate = false;
    this.rack = undefined;
    this.grip = undefined;
    this.fx.clear();
    this.clearPress();
    this.flyingCoins.length = 0;
    this.mergeAnims.length = 0;
    this.coinGlides.clear();
    this.goalOrbs.length = 0;
    this.idleFrame = '';
    this.cssW = cssW;
    this.cssH = cssH;
    if (this.table) {
      const desktop = HAS_DOM && window.innerWidth > window.innerHeight * 0.64;
      dpr = renderScale(cssW, cssH, desktop ? 2 * dpr : dpr, HAS_DOM, TOUCH_WEB);
      if (!HAS_DOM || TOUCH_WEB) dpr = this.miniResolution.limit(dpr, cssW, cssH);
    } else dpr = Math.min(2, Math.max(1, dpr));
    this.dpr = dpr;
    this.safe = safe;
    if (this.table) {
      const L = layoutFor(cssW, cssH, safe);
      this.layout = L;
      this.table.resize(L, dpr);
      this.prevCoinMeta.forEach((meta) => Object.assign(meta, this.getCoinPos(meta.slot, meta.idx)));
      return;
    }
    const canvas = this.ctx.canvas;
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    this.computeLayout();
  }

  setValidTargetSlots(slots: Set<number>): void {
    this.validTargetSlots = slots;
  }

  hintDeal() {
    this.idleUpdate = false;
    const L = this.layout;
    for (const side of [-1, 1])
      for (let i = 0; i < 2; i++) {
        this.fx.emit('snap', L.dealCx + side * L.dealW * 0.43, L.dealCy, L.dealH * 0.27, i * 0.32, '#ffde74');
      }
  }

  setHintSlots(pair: [number, number] | null): void {
    this.revision++;
    this.idleUpdate = false;
    this.hintSlots = pair;
    this.firstMoveGuide = pair ? 2.8 : 0;
  }

  setDealHeld(held: boolean, instant = false): void {
    this.idleUpdate = false;
    this.dealHeld = held;
    if (__GM_ENABLED__ && instant) {
      this.idleFrame = '';
      this.dealPressPos = held ? 0.96 : 0;
      this.dealPressVel = 0;
    } else if (held) {
      this.dealPressVel = Math.max(this.dealPressVel, 14);
    }
  }

  pressDealButton(): void {
    this.idleUpdate = false;
    this.dealPressPos = 1.0;
    this.dealPressVel = -7.8;
    this.dealBurstFlash = 1.0;
    this.propBounce = 1.0;
    this.fx.emit('deal', this.layout.dealCx, this.layout.dealCy, this.layout.dealH * 0.42);
    if (!this.table) this.spawnBurst(this.layout.dealCx, this.layout.dealCy - 4, 12, '#ffe45e');
  }

  private computeLayout(): void {
    const W = this.cssW;
    const H = this.cssH;
    // Generous, airy top & bottom safe margins matching Scheme-C concept proportions (ZERO bezel crowding!)
    const topY = Math.max(18, this.safe.top + 16);
    const botSafe = Math.max(26, this.safe.bottom + 22);

    const topBandH = Math.min(132, Math.max(114, H * 0.14));
    const sideInset = 18;
    const cardGap = 11;
    const dockCardSize = Math.min(64, Math.max(50, Math.floor((W - sideInset * 2 - cardGap * 4) / 5)));
    const dockBandH = dockCardSize + botSafe + 10;
    const dealBandH = Math.min(118, Math.max(96, H * 0.128));

    const availTrayH = Math.max(260, H - topY - topBandH - dealBandH - dockBandH - 12);
    const trayAspect = TRAY_SIZE[0] / TRAY_SIZE[1];
    const maxTrayW = W * 0.875;
    let trayW = Math.min(maxTrayW, availTrayH * trayAspect);
    let trayH = trayW / trayAspect;
    if (trayH > availTrayH) {
      trayH = availTrayH;
      trayW = trayH * trayAspect;
    }

    const trayX = (W - trayW) * 0.5;
    const midStartY = topY + topBandH;
    const extraY = Math.max(0, availTrayH - trayH);
    const trayY = midStartY + extraY * 0.42;

    // Compact, plump, chunky Scheme-C "发币" button proportions (exact match to mockup!)
    const dealW = Math.min(W * 0.52, trayW * 0.59, 214);
    const dealAspect = CASINO_2D_DIMS.deal_base[1] / CASINO_2D_DIMS.deal_base[0];
    const dealH = dealW * dealAspect;
    const dealCx = W * 0.5;
    const dockY = H - botSafe - dockCardSize;
    const midGapTop = trayY + trayH;
    const midGapBot = dockY;
    const dealCy = midGapTop + (midGapBot - midGapTop) * 0.53;

    const slotRects = TRAY_SLOT_RECTS.map((r) => ({
      x: trayX + r.x * trayW,
      y: trayY + r.y * trayH,
      w: r.w * trayW,
      h: r.h * trayH,
    }));

    this.layout = {
      W,
      H,
      topY,
      trayX,
      trayY,
      trayW,
      trayH,
      dealCx,
      dealCy,
      dealW,
      dealH,
      dockY,
      dockCardSize,
      slotRects,
    };
  }

  // Both rendering and picking use the same projected centres.
  private getCoinPos(slotIndex: number, posInSlot: number): { x: number; y: number; size: number } {
    if (this.table) return seat(this.layout as EnamelLayout, slotIndex, posInSlot);
    const r = this.layout.slotRects[slotIndex];
    const size = r.w * 0.945;
    const topY = r.y + r.h * 0.105;
    const botY = r.y + r.h - size * 0.525;
    const stepY = (botY - topY) / (COINS_PER_SLOT_CAPACITY - 1);
    return {
      x: r.x + r.w * 0.5,
      y: topY + posInSlot * stepY,
      size,
    };
  }

  private spawnBurst(cx: number, cy: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = 75 + Math.random() * 145;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: 5 + Math.random() * 6,
        color,
        alpha: 1,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.24,
        kind: i % 3 === 0 ? 'star' : 'dot',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
      });
    }
    this.particles.push({
      x: cx,
      y: cy,
      vx: 0,
      vy: 0,
      size: 16,
      color,
      alpha: 0.9,
      life: 0,
      maxLife: 0.34,
      kind: 'ring',
      rot: 0,
      vrot: 0,
    });
  }

  private spawnSpriteShards(cx: number, cy: number, key: Casino2DSpriteKey, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
      const spd = 85 + Math.random() * 135;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 20,
        y: cy + (Math.random() - 0.5) * 20,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 50,
        size: 14 + Math.random() * 10,
        color: '#ffffff',
        alpha: 1,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.22,
        kind: 'sprite',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        spriteKey: key,
      });
    }
  }

  sync(snap: EngineSnapshot, events: GameEvent[]): void {
    this.revision++;
    this.idleUpdate = false;
    this.toolReason.clear();
    this.overlayOnCoins = snap.slots.some((s) =>
      s.coins.some((c) => c.stage > 0 && (c.type === CoinType.Frozen || c.type === CoinType.Tied)),
    );
    const explicitAnimUids = new Set<number>();

    if (!this.goldInitialized) {
      this.displayGold = snap.gold;
      this.goldInitialized = true;
    } else if (snap.gold > this.displayGold) {
      this.goldPop = 1.0;
    }

    // Detect clean board switch (campaign/calendar switch) so old board coins don't fly across new level
    const isBoardReset =
      !this.lastSnap ||
      (this.lastSnap.slots !== snap.slots &&
        !events.some((e) => e.type === 'booster_used' && e.booster === BoosterType.Undo)) ||
      this.lastSnap.mode !== snap.mode ||
      this.lastSnap.campaignId !== snap.campaignId ||
      this.lastSnap.boardIndex !== snap.boardIndex ||
      this.lastSnap.calendarIndex !== snap.calendarIndex ||
      (Math.abs(this.lastSnap.stageIndex - snap.stageIndex) > 1 && !events.some((e) => e.type === 'level_up'));

    if (events.some((e) => e.type === 'booster_used' && e.booster === BoosterType.Undo)) this.resetMotion();
    if (isBoardReset) {
      this.resetMotion();
      if (this.lastSnap) this.enterBoard();
      this.toolPush.fill(0);
      this.boosterCardLift.fill(0);
      this.slotHighlightAlpha.fill(0);
      this.lockShake.clear();
      this.particles.length = 0;
      this.goalPop = 0;
      this.rack = undefined;
      this.coinSelectLift.clear();
      this.prevCoinMeta.clear();
      this.displayGold = snap.gold;
    }

    if (!isBoardReset && this.lastSnap && snap.gold > this.lastSnap.gold) {
      const merged = events.find((e) => e.type === 'merge');
      if (merged) {
        const r = this.layout.slotRects[merged.slotIndex];
        this.goldFrom = { x: r.x + r.w * 0.5, y: r.y + r.h * 0.45, t: -1 };
        this.goldPop = 0;
      } else this.fx.emit('reward', this.layout.W * 0.19, this.layout.topY + 18, 22);
    }
    if (
      !isBoardReset &&
      this.lastSnap &&
      snap.mode === GameMode.MainCampaign &&
      events.some(
        (e) =>
          e.type === 'level_up' ||
          (e.type === 'merge' && this.lastSnap?.goals.some((g) => g.coinTier === e.toTier)),
      )
    ) {
      this.previousDial ??= this.lastSnap;
    }
    // Calendar hammers collect one denomination across the board. Keep each
    // removed coin at its actual pre-hit position until the hammer lands.
    const hammer = events.find((e) => e.type === 'booster_used' && e.booster === BoosterType.Hammer);
    const shuffled = events.some((e) => e.type === 'booster_used' && e.booster === BoosterType.Shuffle);
    let mergeOrder = 0;
    const changedBoard = events.some((e) => e.type === 'board_change');
    if (snap.calendarStatus === 'playing' && !snap.isNoMoreMoves && this.pendingFinale === 'fail')
      this.pendingFinale = undefined;
    for (const ev of events) {
      if (
        ev.type === 'calendar_win' ||
        ev.type === 'calendar_fail' ||
        ev.type === 'no_more_moves' ||
        ev.type === 'level_up' ||
        ev.type === 'board_change'
      ) {
        this.pendingFinale =
          ev.type === 'calendar_win'
            ? 'win'
            : ev.type === 'level_up' || ev.type === 'board_change'
              ? 'level'
              : 'fail';
        this.finaleDelay = this.pendingFinale === 'fail' ? 0.2 : 0.105;
      }
      if (changedBoard) continue;
      if (ev.type === 'select') {
        this.intro = 0;
        this.firstMoveGuide = 0;
        const p = this.getCoinPos(ev.slotIndex, ev.range.end);
        this.fx.emit('pick', p.x, p.y, p.size * 0.5);
      } else if (ev.type === 'rainbow_resolve') this.slotFx('free', ev.slotIndex, 0.13);
      if (ev.type === 'booster_used') {
        this.pushTool(ev.booster);
        const i = toolsFor(snap.mode).findIndex((b) => b === ev.booster);
        const p = toolSeat(this.layout, i, 0, 0);
        const kind =
          ev.booster === BoosterType.Shuffle
            ? 'shuffle'
            : ev.booster === BoosterType.Reverse
              ? 'reverse'
              : ev.booster === BoosterType.FreeMove
                ? 'free'
                : ev.booster === BoosterType.Undo
                  ? 'undo'
                  : ev.booster === BoosterType.RentSlot
                    ? 'rent'
                    : 'hammer';
        this.fx.emit(kind, p.x, p.y, p.s * 0.44);
        if (kind === 'shuffle' || kind === 'undo' || kind === 'reverse') {
          this.flyingCoins.length = 0;
          for (const sm of snap.slots)
            if (sm.coins.length && (kind !== 'reverse' || sm.index === ev.slotIndex))
              this.slotFx(kind, sm.index, 0.022 * (sm.index % 5));
        }
        if (kind === 'hammer') this.flyingCoins = this.flyingCoins.filter((f) => f.targetSlot !== ev.slotIndex);
      }
      if (ev.type === 'move') {
        const dstSlot = snap.slots[ev.dstSlot];
        if (dstSlot) {
          // Estimate pre-merge destination start index when move immediately triggers a 10-coin merge in the same tick!
          const existingBeforeMove = ev.dstStartIdx;
          const movedCount = ev.movedUids.length;
          for (let k = 0; k < movedCount; k++) {
            const uid = ev.movedUids[k];
            const dstIdxLive = dstSlot.coins.findIndex((c) => c.uid === uid);
            const prev = this.prevCoinMeta.get(uid);
            const dstIdx =
              dstIdxLive >= 0 ? dstIdxLive : Math.min(COINS_PER_SLOT_CAPACITY - 1, existingBeforeMove + k);
            const liveCoin = dstIdxLive >= 0 ? dstSlot.coins[dstIdxLive] : null;
            if (!liveCoin && !prev) continue;
            const tier = liveCoin ? liveCoin.tier : prev!.tier;
            const type = liveCoin ? liveCoin.type : prev!.type;
            const stage = liveCoin ? liveCoin.stage : prev!.stage;
            const toPt = this.getCoinPos(ev.dstSlot, dstIdx);
            const startLift = this.coinSelectLift.get(uid) ?? 0;
            const from = prev ?? this.getCoinPos(ev.srcSlot, Math.max(0, ev.srcStartIdx + k));
            const interrupted = this.flyingCoins.findIndex((f) => f.uid === uid);
            const grab = interrupted >= 0 ? this.flyingCoins.splice(interrupted, 1)[0].grab : undefined;
            const fromX = grab?.x ?? from.x;
            const fromY = grab?.y ?? from.y - startLift * (this.table ? 12 : 7.5);
            this.flyingCoins.push({
              uid,
              tier,
              type,
              stage,
              fromX,
              fromY,
              toX: toPt.x,
              toY: toPt.y,
              targetSlot: ev.dstSlot,
              targetIdx: dstIdx,
              t: 0,
              grab,
              announce: k === 0 ? movedCount : 0,
              delay: k * (grab ? 0.022 : 0.033),
              dur: grab ? Math.min(0.255, 0.152 + Math.hypot(toPt.x - fromX, toPt.y - fromY) / 2000)
                : this.table ? 0.285 : 0.21,
              arcH: grab ? 15 : 40 + Math.min(44, Math.hypot(toPt.x - fromX, toPt.y - fromY) * 0.16),
              fromDeal: false,
              source: { slot: ev.srcSlot, index: prev?.idx ?? Math.max(0, ev.srcStartIdx + k) },
              startScale: grab?.scale ?? 1 + startLift * (this.table ? LIFT_SCALE : 0.06),
              startLift: grab ? 0 : startLift,
            });
            this.coinSelectLift.delete(uid);
            explicitAnimUids.add(uid);
          }
        }
      } else if (ev.type === 'deal') {
        let waveIdx = 0;
        for (const ds of ev.dealtSlots) {
          const slot = snap.slots[ds.slotIndex];
          if (!slot) continue;
          const addedCount = ds.addedUids.length;
          for (let ai = 0; ai < addedCount; ai++) {
            const uid = ds.addedUids[ai];
            const coinIdxLive = slot.coins.findIndex((c) => c.uid === uid);
            const coinIdx =
              coinIdxLive >= 0
                ? coinIdxLive
                : Math.min(COINS_PER_SLOT_CAPACITY - 1, COINS_PER_SLOT_CAPACITY - addedCount + ai);
            const c = coinIdxLive >= 0 ? slot.coins[coinIdxLive] : null;
            const toPt = this.getCoinPos(ds.slotIndex, coinIdx);
            this.flyingCoins.push({
              uid,
              tier: c ? c.tier : (slot.coins[0]?.tier ?? 1),
              type: c ? c.type : CoinType.Default,
              stage: c ? c.stage : 0,
              fromX: this.layout.dealCx + (Math.random() - 0.5) * 42,
              fromY: this.layout.dealCy - 12,
              toX: toPt.x,
              toY: toPt.y,
              targetSlot: ds.slotIndex,
              targetIdx: coinIdx,
              t: 0,
              delay: waveIdx * 0.026,
              dur: 0.28,
              arcH: 60,
              fromDeal: true,
              startScale: 0.58,
              startLift: 0,
            });
            explicitAnimUids.add(uid);
            waveIdx++;
          }
        }
      } else if (ev.type === 'merge' || ev.type === 'slot_complete') {
        const calendar = ev.type === 'slot_complete';
        const fromTier = calendar ? ev.tier : ev.fromTier;
        const toTier = calendar ? ev.tier : ev.toTier;
        const r = this.layout.slotRects[ev.slotIndex];
        if (r) {
          const removedSet = new Set<number>(ev.removedUids);
          const flyingRemovedUids = new Set<number>();
          let arrivalDelay = 0;
          for (const fc of this.flyingCoins) {
            if (removedSet.has(fc.uid) && fc.targetSlot === ev.slotIndex) {
              flyingRemovedUids.add(fc.uid);
              const rem = Math.max(0, fc.delay) + fc.dur * (1 - fc.t);
              if (rem > arrivalDelay) arrivalDelay = rem;
            }
          }
          // Seat ALL 10 removed coins cleanly top-to-bottom (grooves 0..9) INSIDE the merge slot!
          const gather = calendar && hammer?.type === 'booster_used' && hammer.slotIndex === ev.slotIndex;
          if (gather) this.flyingCoins = this.flyingCoins.filter((f) => !removedSet.has(f.uid));
          const oldCoins: MergeAnim['oldCoins'] = [];
          const count = Math.max(1, ev.removedUids.length);
          for (let k = 0; k < count; k++) {
            const uid = ev.removedUids[k];
            const meta = this.prevCoinMeta.get(uid);
            const p =
              gather && meta ? meta : this.getCoinPos(ev.slotIndex, Math.min(COINS_PER_SLOT_CAPACITY - 1, k));
            oldCoins.push({
              origin: shuffled ? meta : undefined,
              uid,
              x: p.x,
              y: p.y,
              size: p.size,
              type: meta ? meta.type : CoinType.Default,
              tier: meta ? meta.tier : fromTier,
              stage: meta ? meta.stage : 0,
            });
          }
          const spawnedSet = new Set<number>(calendar ? [] : ev.spawnedUids);
          for (const uid of spawnedSet) explicitAnimUids.add(uid);
          const matchesGoal = (this.previousDial ?? snap).goals.some((g) => g.coinTier === toTier);
          this.mergeAnims.push({
            slotIndex: ev.slotIndex,
            cx: r.x + r.w * 0.5,
            cy: r.y + r.h * 0.44,
            t: 0,
            gather,
            shuffle: shuffled,
            startDelay: gather
              ? 0.15
              : (shuffled ? 0.282 : arrivalDelay > 0 ? arrivalDelay + 0.02 : 0) + Math.min(6, mergeOrder++) * 0.033,
            fromTier,
            toTier,
            calendar,
            isNewTier: !calendar && ev.isNewTier,
            matchesGoal,
            waveSparkIdx: 0,
            flashFired: false,
            flyingRemovedUids,
            oldCoins,
            spawnedUids: spawnedSet,
          });
        }
      } else if (ev.type === 'reveal_hidden') {
        for (const uid of ev.uids) {
          this.flipAnims.set(uid, { t: 0 });
          const meta = this.prevCoinMeta.get(uid);
          if (meta) this.spawnBurst(meta.x, meta.y, 7, '#a8e6ff');
        }
      } else if (
        ev.type === 'slot_unlocked' ||
        (this.table &&
          ev.type === 'booster_used' &&
          ev.booster === BoosterType.RentSlot &&
          ev.slotIndex !== undefined &&
          this.table.visibleLid(ev.slotIndex) !== null)
      ) {
        if (ev.slotIndex === undefined) continue;
        const r = this.layout.slotRects[ev.slotIndex];
        if (r) {
          this.slotFx(ev.type === 'slot_unlocked' ? 'open' : 'rent', ev.slotIndex, 0.12);
          if (!this.table) this.spawnBurst(r.x + r.w * 0.5, r.y + r.h * 0.5, 14, '#7aff95');
          this.unlockAnims.push({
            slotIndex: ev.slotIndex,
            t: 0,
            kind: this.table?.visibleLid(ev.slotIndex) ?? Lid.Lock,
            lidKey: 'lid_wood_plain',
            hadLock: true,
          });
          this.boardShake = Math.max(this.boardShake, 4.2);
          this.boardShakeT = 0.2;
        }
      } else if (ev.type === 'mistake') {
        this.slotFx('miss', ev.slotIndex);
        this.lockShake.set(ev.slotIndex, 1.0);
      } else if (ev.type === 'mechanic_hit') {
        const r = this.layout.slotRects[ev.slotIndex];
        if (r) {
          const cx = r.x + r.w * 0.5;
          const cy = r.y + r.h * 0.44;
          this.spawnBurst(cx, cy, 10, ev.kind === 'ice' ? '#9be8ff' : '#ffd86b');
          if (ev.kind === 'ice') this.spawnSpriteShards(cx, cy, 'obs_ice', 5);
          else if (ev.kind === 'curtain') this.spawnSpriteShards(cx, cy, 'obs_curtain_tassel', 3);
        }
      } else if (ev.type === 'booster_used') {
        if (ev.booster === BoosterType.Hammer && typeof ev.slotIndex === 'number') {
          const r = this.layout.slotRects[ev.slotIndex];
          if (r) {
            this.hammerAnims.push({
              slotIndex: ev.slotIndex,
              x: r.x + r.w * 0.5,
              y: r.y + r.h * 0.45,
              t: 0,
              hitFired: false,
            });
            if (snap.mode === GameMode.CalendarSingle) continue;
            // Turn smashed coins from prevCoinMeta in that slot into spinning flying debris!
            for (const [, meta] of this.prevCoinMeta) {
              if (meta.slot === ev.slotIndex) {
                const ang = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
                const spd = 140 + Math.random() * 190;
                this.debrisCoins.push({
                  slot: meta.slot,
                  index: meta.idx,
                  x: meta.x,
                  y: meta.y,
                  vx: Math.cos(ang) * spd,
                  vy: Math.sin(ang) * spd - 90,
                  rot: 0,
                  vrot: (Math.random() - 0.5) * 14,
                  size: meta.size,
                  type: meta.type,
                  tier: meta.tier,
                  stage: meta.stage,
                  life: -0.17,
                  maxLife: 0.48 + Math.random() * 0.2,
                });
              }
            }
          }
        } else {
          this.boardShake = Math.max(this.boardShake, 4.0);
          this.boardShakeT = 0.18;
        }
      }
    }

    // Zero-Teleport Guarantee: Any existing coin whose target (x,y) changed (Shuffle / Reverse / Undo / shift) glides smoothly!
    const nextMeta = new Map<number, CachedCoinMeta>();
    for (const sm of snap.slots) {
      for (let i = 0; i < sm.coins.length; i++) {
        const c = sm.coins[i];
        const pt = this.getCoinPos(sm.index, i);
        const prev = this.prevCoinMeta.get(c.uid);
        if (!isBoardReset && prev && !explicitAnimUids.has(c.uid)) {
          const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
          if (dist > 2.5) {
            this.coinGlides.set(c.uid, {
              fromX: prev.x,
              fromY: prev.y,
              t: 0,
              dur: Math.min(0.32, Math.max(0.16, dist / 950)),
              arcH: prev.slot !== sm.index ? Math.min(54, 18 + dist * 0.14) : 0,
            });
          }
        }
        nextMeta.set(c.uid, {
          x: pt.x,
          y: pt.y,
          size: pt.size,
          slot: sm.index,
          idx: i,
          type: c.type,
          tier: c.tier,
          stage: c.stage,
        });
        if (explicitAnimUids.has(c.uid)) {
          this.landingBounce.delete(c.uid);
        }
      }
    }
    for (const uid of this.coinSelectLift.keys()) if (!nextMeta.has(uid)) this.coinSelectLift.delete(uid);
    this.prevCoinMeta = nextMeta;
    this.lastSnap = snap;
  }

  update(
    dt: number,
    st?: { showTitle: boolean; drawerOpen: boolean; modalOpen: boolean; snap: EngineSnapshot },
  ): void {
    this.frameSeconds = dt;
    const display = this.showcase;
    const moving = !!display?.moving;
    if (display?.shown && !st?.drawerOpen)
      display.advance(dt, !!this.pressed || this.drawerBlend > 0 || this.modalBlend > 0);
    if (moving && !display?.moving) { this.revision++; this.rack = undefined; }
    if (st && this.inLobby !== st.showTitle) {
      this.inLobby = st.showTitle;
      if (st.showTitle) {
        this.resetMotion();
        display?.home();
      } else if (!display?.moving) display?.finish();
      if (!display?.shown) this.enterBoard();
      else { this.intro = 0; this.revision++; this.idleUpdate = false; }
    }
    if (st && st.snap.mode === GameMode.CalendarSingle && !st.showTitle && !st.drawerOpen && !st.modalOpen) {
      const timer = st.snap.calendarFailType === SingleLevelFailType.Time;
      const left = timer ? Math.ceil(st.snap.timeLeft) : st.snap.movesLeft;
      if (left !== this.lastWarning && left > 0 && left <= (timer ? 5 : 3)) {
        this.fx.emit('warn', this.goalPlaqueCx - 20, this.goalPlaqueCy, 22);
        this.idleUpdate = false;
      }
      this.lastWarning = left;
    }
    if (
      (this.table || !HAS_DOM) &&
      this.idleUpdate &&
      st &&
      this.drawerBlend === Number(st.drawerOpen) &&
      this.titleBlend === Number(st.showTitle) &&
      this.modalBlend === Number(st.modalOpen)
    )
      return;
    this.fx.update(dt);
    this.intro = Math.max(0, this.intro - dt);
    if (
      st && !this.hintSlots &&
      (st.drawerOpen ||
        st.showTitle ||
        st.snap.lastOpenedTier > 2 ||
        st.snap.mode !== GameMode.MainCampaign ||
        st.snap.dealCountOnLevel ||
        st.snap.playerLevel !== 1 ||
        st.snap.activeBooster)
    )
      this.firstMoveGuide = 0;
    if (!this.guideBlocked && !st?.drawerOpen && !st?.modalOpen)
      this.firstMoveGuide = Math.max(0, this.firstMoveGuide - dt);
    if (this.goldFrom) {
      if (this.goldFrom.t < 0) {
        if (this.mergeAnims.some((m) => m.flashFired) || !this.mergeAnims.length) this.goldFrom.t = 0;
      } else if ((this.goldFrom.t += dt / 0.4) >= 1) {
        this.goldFrom = undefined;
        this.goldPop = 1;
        this.fx.emit('reward', this.layout.W * 0.17, this.layout.topY + 19, 25);
      }
    }
    this.tickFinale(dt);
    this.grip?.update(dt);
    if (this.grip && this.liftTime < 0.126) this.liftTime += dt;
    this.focusMoving = false;
    this.shadeMoving = false;
    // 1. Tactile spring physics on the 3-layer nested 2.5D "发币" plunger button!
    const targetPress = this.dealHeld ? 0.94 : 0.0;
    const stiffness = this.dealHeld ? 360 : 250;
    const damping = this.dealHeld ? 26 : 13.5; // juicy tactile rebound overshoot!
    const acc = (targetPress - this.dealPressPos) * stiffness - this.dealPressVel * damping;
    this.dealPressVel += acc * dt;
    this.dealPressPos += this.dealPressVel * dt;
    if (Math.abs(this.dealPressPos - targetPress) < 0.002 && Math.abs(this.dealPressVel) < 0.01) {
      this.dealPressPos = targetPress;
      this.dealPressVel = 0;
    }
    this.dealPressPos = Math.max(-0.18, Math.min(1.06, this.dealPressPos));

    if (this.dealBurstFlash > 0) this.dealBurstFlash = Math.max(0, this.dealBurstFlash - dt * 3.8);
    if (this.propBounce > 0) this.propBounce = Math.max(0, this.propBounce - dt * 3.2);
    if (this.goldPop > 0) this.goldPop = Math.max(0, this.goldPop - dt * 4.5);
    if (this.goalPop > 0) this.goalPop = Math.max(0, this.goalPop - dt * 4.2);
    if (this.boardShakeT > 0) {
      this.boardShakeT = Math.max(0, this.boardShakeT - dt);
      if (this.boardShakeT === 0) this.boardShake = 0;
    }

    // 2. Crisp deterministic UI blend transitions (200ms — snappy, smooth, ZERO lingering ghost tail!)
    if (st) {
      const step200 = dt / 0.2;
      if (st.showTitle) this.titleBlend = Math.min(1, this.titleBlend + step200);
      else this.titleBlend = Math.max(0, this.titleBlend - step200);

      const step180 = dt / 0.18;
      if (st.drawerOpen) this.drawerBlend = Math.min(1, this.drawerBlend + step180);
      else this.drawerBlend = Math.max(0, this.drawerBlend - step180);

      if (st.modalOpen && !this.pendingFinale) this.modalBlend = Math.min(1, this.modalBlend + step180);
      else this.modalBlend = Math.max(0, this.modalBlend - step180);

      // Rolling gold balance counter
      const diffG = this.goldFrom ? 0 : st.snap.gold - this.displayGold;
      if (Math.abs(diffG) < 0.8 && !this.goldFrom) this.displayGold = st.snap.gold;
      else this.displayGold += diffG * Math.min(1, dt * 12);

      // Per-slot highlight glow & per-coin continuous spring selection lift!
      const snap = st.snap;
      for (let s = 0; s < 15; s++) {
        const isSel = snap.selectedSlot === s;
        const isTgt = this.isDestination(s);
        const isHint = Boolean(this.hintSlots && (this.hintSlots[0] === s || this.hintSlots[1] === s));
        const target = isSel || isTgt || isHint ? 1 : 0;
        this.slotHighlightTarget[s] = target;
        this.slotHighlightAlpha[s] += (target - this.slotHighlightAlpha[s]) * Math.min(1, dt * 14);
        if (Math.abs(target - this.slotHighlightAlpha[s]) < 0.005) this.slotHighlightAlpha[s] = target;
        else this.shadeMoving = true;

        const sm = snap.slots[s];
        if (!sm) continue;
        for (let ci = 0; ci < sm.coins.length; ci++) {
          const uid = sm.coins[ci].uid;
          const inSel =
            isSel && snap.selectedRange !== null && ci >= snap.selectedRange.start && ci <= snap.selectedRange.end;
          const cur = this.coinSelectLift.get(uid) ?? 0;
          if (!inSel && cur === 0) continue;
          const tgt = inSel ? 1 : 0;
          const next = tgt + (cur - tgt) * Math.exp(-dt * (inSel ? 24 : 19));
          if (Math.abs(tgt - next) < 0.004) {
            if (tgt === 0) this.coinSelectLift.delete(uid);
            else this.coinSelectLift.set(uid, 1);
          } else {
            this.coinSelectLift.set(uid, next);
            this.shadeMoving = true;
          }
        }
      }

      const bTypes = toolsFor(snap.mode);
      for (let i = 0; i < bTypes.length; i++) {
        const tgt = Number(snap.activeBooster === bTypes[i]);
        const value = this.boosterCardLift[i] + (tgt - this.boosterCardLift[i]) * Math.min(1, dt * 18);
        this.boosterCardLift[i] = Math.abs(value - tgt) < 0.005 ? tgt : value;
        this.toolPush[i] = Math.max(0, this.toolPush[i] - dt * 6.25);
        if (this.toolPush[i] || this.boosterCardLift[i] !== tgt) this.focusMoving = true;
      }
    }

    // 3. Flying coins (trigger squash + stack-recoil ripple on arrival!)
    for (let i = this.flyingCoins.length - 1; i >= 0; i--) {
      const fc = this.flyingCoins[i];
      const advance = dt - Math.max(0, fc.delay);
      fc.delay = Math.max(0, fc.delay - dt);
      if (advance <= 0) continue;
      fc.t += advance / fc.dur;
      if (fc.t >= 1) {
        // Preserve the within-frame spacing when several coins land on a slow display.
        const offset = Math.max(0, dt - (fc.t - 1) * fc.dur);
        this.onLand?.(fc.tier, fc.targetSlot, fc.targetIdx, fc.returning ? 'return' : fc.fromDeal ? 'deal' : 'move', offset);
        if (fc.announce) this.onImpact?.('land', fc.announce, fc.targetSlot);
        if (!fc.returning) this.fx.emit('land', fc.toX, fc.toY + 9, this.layout.slotRects[fc.targetSlot].w * 0.38);
        this.landingBounce.set(fc.uid, fc.returning ? 0.54 : 1.0);
        // Cascade subtle groove recoil to coins behind the landed coin!
        const dstSlot = this.lastSnap?.slots[fc.targetSlot];
        if (dstSlot) {
          for (let k = Math.max(0, fc.targetIdx - 3); k < fc.targetIdx; k++) {
            const behind = dstSlot.coins[k];
            if (behind) {
              const strength = 1 - (fc.targetIdx - k) * 0.28;
              this.coinRecoil.set(behind.uid, Math.max(this.coinRecoil.get(behind.uid) ?? 0, strength));
            }
          }
        }
        this.flyingCoins.splice(i, 1);
      }
    }

    // 4. Smooth zero-teleport glides
    for (const [uid, g] of this.coinGlides) {
      g.t += dt / g.dur;
      if (g.t >= 1) {
        this.coinGlides.delete(uid);
        this.landingBounce.set(uid, 0.55);
      }
    }

    // 5. 4-Phase Silky Wave-Ripple Merge Choreography (arrival wait -> wave sweep -> magnetic collapse -> candy starburst -> elastic fan-out)
    for (let i = this.mergeAnims.length - 1; i >= 0; i--) {
      const ma = this.mergeAnims[i];
      ma.t += dt;
      const lt = ma.t - ma.startDelay;
      if (lt < 0) continue; // Phase 0: waiting smoothly while incoming moved/dealt coins land into the slot!
      if (!ma.sounded) {
        ma.sounded = true;
        this.onImpact?.('merge', ma.toTier, ma.slotIndex);
      }
      // Phase 1: Spawn luminous cream-gold candy sparkles right as each coin 0..N-1 crests its wave!
      while (ma.waveSparkIdx < ma.oldCoins.length && lt >= ma.waveSparkIdx * 0.019 + 0.055) {
        const oc = ma.oldCoins[ma.waveSparkIdx];
        if (this.table && ma.waveSparkIdx % 2) {
          ma.waveSparkIdx++;
          continue;
        }
        for (let j = 0; j < (this.table ? 1 : 2); j++) {
          const k = this.table ? (ma.waveSparkIdx / 2) % 2 : j;
          const ang = -Math.PI * 0.5 + (k === 0 ? -0.95 : 0.95) + (Math.random() - 0.5) * 0.45;
          const spd = 46 + Math.random() * 52;
          this.particles.push({
            x: oc.x + (k === 0 ? -oc.size * 0.34 : oc.size * 0.34),
            y: oc.y - 6,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 18,
            size: 4.2 + Math.random() * 2.8,
            color: k === 0 ? '#ffffff' : '#ffe86b',
            alpha: 0.96,
            life: 0,
            maxLife: 0.28 + Math.random() * 0.14,
            kind: 'star',
            rot: Math.random() * Math.PI,
            vrot: (Math.random() - 0.5) * 8,
          });
        }
        ma.waveSparkIdx++;
      }
      // Target the matching socket after the current stage is resolved.
      if (!ma.flashFired && lt >= 0.39) {
        ma.flashFired = true;
        const face = this.table && ma.spawnedUids.size
          ? faceAnchor(this.layout as EnamelLayout, ma.slotIndex, ma.spawnedUids.size)
          : undefined;
        this.fx.merge(ma.cx, ma.cy, this.layout.slotRects[ma.slotIndex].w * (ma.isNewTier ? 0.62 : 0.5),
          ma.isNewTier, face);
        if (!this.table)
          this.spawnBurst(ma.cx, ma.cy, ma.isNewTier ? 22 : 16, ma.isNewTier ? '#fff078' : '#ffe55c');
        this.boardShake = Math.max(this.boardShake, ma.isNewTier ? 3.8 : 2.2);
        this.boardShakeT = 0.18;
        this.propBounce = 1.0;
        const dest = this.rack?.items.find((item) => item.tier === ma.toTier);
        if (!ma.calendar && (this.table ? dest : ma.matchesGoal || ma.isNewTier)) {
          const targetX = this.goalPlaqueCx + (dest ? dest.coinX * this.rack!.size : 0);
          const side = ma.cx < this.layout.W * 0.5 ? -44 : 44;
          this.goalOrbs.push({
            tier: ma.toTier,
            fromX: ma.cx,
            fromY: ma.cy,
            ctrlX: (ma.cx + targetX) * 0.5 + side,
            ctrlY: Math.min(ma.cy, this.goalPlaqueCy) - 24,
            toX: targetX,
            toY: this.goalPlaqueCy,
            t: 0,
            dur: 0.42,
          });
        }
      }
      if (lt >= (ma.calendar && this.table ? 1.02 : 0.72)) {
        this.mergeAnims.splice(i, 1);
      }
    }

    // Follow the goal coin through to impact.
    for (let i = this.goalOrbs.length - 1; i >= 0; i--) {
      const go = this.goalOrbs[i];
      if (this.table && this.rack) {
        const dest = this.rack.items.find((item) => item.tier === go.tier);
        if (!dest) {
          this.goalOrbs.splice(i, 1);
          continue;
        }
        go.toX = this.goalPlaqueCx + dest.coinX * this.rack.size;
      }
      go.t += dt / go.dur;
      if (go.t >= 1) {
        this.goalPop = 1.0;
        this.fx.emit('goal', go.toX, go.toY, 22);
        if (!this.table) this.spawnBurst(go.toX, go.toY, 9, '#ffe975');
        this.goalOrbs.splice(i, 1);
      } else if (Math.random() < 0.55) {
        const u = easeInOutCubic(go.t);
        const inv = 1 - u;
        const px = inv * inv * go.fromX + 2 * inv * u * go.ctrlX + u * u * go.toX;
        const py = inv * inv * go.fromY + 2 * inv * u * go.ctrlY + u * u * go.toY;
        this.particles.push({
          x: px + (Math.random() - 0.5) * 6,
          y: py + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 18,
          vy: 15 + Math.random() * 18,
          size: 3.8 + Math.random() * 2.5,
          color: '#fff6b3',
          alpha: 0.9,
          life: 0,
          maxLife: 0.22,
          kind: 'dot',
          rot: 0,
          vrot: 0,
        });
      }
    }

    // 6. Hidden card-flip reveals
    for (const [uid, fa] of this.flipAnims) {
      fa.t += dt;
      if (fa.t >= 0.28) this.flipAnims.delete(uid);
    }

    // 7. Swinging Hammer smash animations
    for (let i = this.hammerAnims.length - 1; i >= 0; i--) {
      const ha = this.hammerAnims[i];
      ha.t += dt;
      if (!ha.hitFired && ha.t >= 0.17) {
        ha.hitFired = true;
        this.fx.emit('hammer', ha.x, ha.y, this.layout.slotRects[ha.slotIndex].w * 0.54);
        if (!this.table) this.spawnBurst(ha.x, ha.y, 16, '#ffd25a');
        this.boardShake = Math.max(this.boardShake, 7.5);
        this.boardShakeT = 0.24;
        this.propBounce = 1.0;
      }
      if (ha.t >= 0.44) this.hammerAnims.splice(i, 1);
    }

    // 8. Spinning smashed coin debris
    for (let i = this.debrisCoins.length - 1; i >= 0; i--) {
      const dc = this.debrisCoins[i];
      dc.life += dt;
      if (dc.life < 0) continue;
      if (dc.life >= dc.maxLife) {
        this.debrisCoins.splice(i, 1);
        continue;
      }
      dc.x += dc.vx * dt;
      dc.y += dc.vy * dt;
      dc.vy += 680 * dt;
      dc.rot += dc.vrot * dt;
    }

    // 9. Landing bounce, stack recoil, lock rattles, unlock flips
    for (const [uid, v] of this.landingBounce) {
      const nv = v - dt * 5.8;
      if (nv <= 0) this.landingBounce.delete(uid);
      else this.landingBounce.set(uid, nv);
    }
    for (const [uid, v] of this.coinRecoil) {
      const nv = v - dt * 7.5;
      if (nv <= 0) this.coinRecoil.delete(uid);
      else this.coinRecoil.set(uid, nv);
    }
    for (const [idx, v] of this.lockShake) {
      const nv = v - dt * 4.5;
      if (nv <= 0) this.lockShake.delete(idx);
      else this.lockShake.set(idx, nv);
    }
    for (let i = this.unlockAnims.length - 1; i >= 0; i--) {
      const lid = this.unlockAnims[i], before = lid.t;
      lid.t += dt / 0.62;
      if (before < 0.58 && lid.t >= 0.58) this.onRail?.('hinge', lid.slotIndex);
      if (before < 0.94 && lid.t >= 0.94) this.onRail?.('close', lid.slotIndex);
      if (lid.t >= 1) this.unlockAnims.splice(i, 1);
    }

    // 10. Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      const u = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.kind === 'sprite' ? 460 : 260) * dt;
      p.rot += p.vrot * dt;
      p.alpha = 1 - u * u;
      if (p.kind === 'ring') p.size += 195 * dt;
    }
  }

  hitTest(x: number, y: number): HitRegion2D | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
    return null;
  }

  private slotIndexAt(x: number, y: number) {
    if (this.table) return slotAt(this.layout as EnamelLayout, x, y);
    return this.layout.slotRects.findIndex(
      (r) => x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 12 && y <= r.y + r.h + 4,
    );
  }

  pickBoard(
    x: number,
    y: number,
    snap: EngineSnapshot,
    mode: 'slot' | 'coin' | 'drop' = 'slot',
  ): { kind: 'deal_button' } | { kind: 'slot'; slotIndex: number; coinIdx?: number; isQuickRent?: boolean } | null {
    const L = this.layout;
    if (mode !== 'drop' && snap.mode === GameMode.MainCampaign) {
      const dx = Math.abs(x - L.dealCx);
      const dy = Math.abs(y - L.dealCy);
      if (dx <= L.dealW * 0.54 && dy <= L.dealH * 0.68) {
        return { kind: 'deal_button' };
      }
    }

    // Project the lead coin, even if the finger is over a different pocket.
    // A finger on the far rim can still aim when the coin has cleared the board.
    const drop = mode === 'drop';
    let slotIndex = this.slotIndexAt(x, drop ? y - gripLift(L, y - this.pressY) : y);
    if (drop && slotIndex < 0) slotIndex = this.slotIndexAt(x, y);
    if (slotIndex < 0) return null;
    if (slotIndex === quickRentIndex(snap)) return { kind: 'slot', slotIndex, isQuickRent: true };
    if (mode === 'coin') {
      for (let coinIdx = snap.slots[slotIndex].coins.length - 1; coinIdx >= 0; coinIdx--) {
        if (this.table) {
          if (hitsCoin(L as EnamelLayout, x, y, slotIndex, coinIdx)) return { kind: 'slot', slotIndex, coinIdx };
        } else {
          const pt = this.getCoinPos(slotIndex, coinIdx);
          if (Math.hypot(x - pt.x, y - pt.y) <= pt.size * 0.55) return { kind: 'slot', slotIndex, coinIdx };
        }
      }
    }
    return { kind: 'slot', slotIndex };
  }

  private addHit(id: string, x: number, y: number, w: number, h: number, payload?: any): void {
    this.hits.push({ id, x, y, w, h, payload });
  }

  private drawSprite(key: Casino2DSpriteKey, x: number, y: number, w: number, h: number, rot = 0, alpha = 1): void {
    const im = this.sprites[key];
    if (!im) return;
    const ctx = this.ctx;
    ctx.save();
    if (alpha < 1) ctx.globalAlpha *= alpha;
    if (rot !== 0) {
      ctx.translate(x + w * 0.5, y + h * 0.5);
      ctx.rotate(rot);
      ctx.drawImage(im, -w * 0.5, -h * 0.5, w, h);
    } else {
      ctx.drawImage(im, x, y, w, h);
    }
    ctx.restore();
  }

  private drawSpriteFit(
    key: Casino2DSpriteKey,
    cx: number,
    cy: number,
    maxW: number,
    maxH: number,
    rot = 0,
    alpha = 1,
  ): { w: number; h: number } {
    const dims = CASINO_2D_DIMS[key];
    const sc = Math.min(maxW / dims[0], maxH / dims[1]);
    const w = dims[0] * sc;
    const h = dims[1] * sc;
    this.drawSprite(key, cx - w * 0.5, cy - h * 0.5, w, h, rot, alpha);
    return { w, h };
  }

  /**
   * True 9-slice renderer preserving exact 1:1 corner radius & uniform stroke width on variable-ratio
   * vertical slot tiles (`lid_wood_plain`, `tile_green_blank`, `tile_orange_blank`) and horizontal capsules (`hud_coin_pill`)!
   */
  private draw9Slice(
    key: Casino2DSpriteKey,
    x: number,
    y: number,
    w: number,
    h: number,
    srcCapX: number,
    srcCapY: number,
    dstCap: number,
    alpha = 1,
  ): void {
    const im = this.sprites[key];
    if (!im) return;
    const ctx = this.ctx;
    const sw = im.width;
    const sh = im.height;
    const sx0 = 0;
    const sx1 = Math.min(srcCapX, sw * 0.45);
    const sx2 = Math.max(sx1 + 1, sw - sx1);
    const sy0 = 0;
    const sy1 = Math.min(srcCapY, sh * 0.45);
    const sy2 = Math.max(sy1 + 1, sh - sy1);

    const dcX = Math.min(dstCap, w * 0.45);
    const dcY = Math.min(dstCap, h * 0.45);
    const dx0 = x;
    const dx1 = x + dcX;
    const dx2 = x + w - dcX;
    const dy0 = y;
    const dy1 = y + dcY;
    const dy2 = y + h - dcY;

    const sxs = [sx0, sx1, sx2, sw];
    const sys = [sy0, sy1, sy2, sh];
    const dxs = [dx0, dx1, dx2, x + w];
    const dys = [dy0, dy1, dy2, y + h];

    ctx.save();
    if (alpha < 1) ctx.globalAlpha *= alpha;
    for (let r = 0; r < 3; r++) {
      const shSeg = sys[r + 1] - sys[r];
      const dhSeg = dys[r + 1] - dys[r];
      if (shSeg <= 0.5 || dhSeg <= 0.5) continue;
      for (let c = 0; c < 3; c++) {
        const swSeg = sxs[c + 1] - sxs[c];
        const dwSeg = dxs[c + 1] - dxs[c];
        if (swSeg <= 0.5 || dwSeg <= 0.5) continue;
        ctx.drawImage(im, sxs[c], sys[r], swSeg, shSeg, dxs[c], dys[r], dwSeg, dhSeg);
      }
    }
    ctx.restore();
  }

  /** Clean, aspect-accurate horizontal pill capsule with uniform warm-cocoa stroke at ANY width! */
  private drawCleanCapsule(x: number, y: number, w: number, h: number): void {
    const ctx = this.ctx;
    const r = h * 0.5;
    ctx.save();
    // Subtle crisp lower rim shadow
    rrPath(ctx, x, y + 2, w, h, r);
    ctx.fillStyle = 'rgba(130, 96, 68, 0.22)';
    ctx.fill();
    // Luminous cream body
    rrPath(ctx, x, y, w, h, r);
    ctx.fillStyle = '#fffcf4';
    ctx.fill();
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  private coverKind(sm: SlotModel, quickRentIdx: number) {
    if (sm.index === quickRentIdx) return Lid.Hourglass;
    if (sm.state === SlotState.RentLocked) return Lid.Lock;
    if (sm.state === SlotState.Free || sm.state === SlotState.Completed) return Lid.Crown;
    if (sm.state === SlotState.Purchaseable) return Lid.Star;
    if (sm.state === SlotState.Locked) return Lid.Lock;
    return null;
  }

  private findPrimaryLockedSlotIndex(snap: EngineSnapshot, quickRentIdx: number): number {
    const topLeft = snap.slots[10];
    if (topLeft && topLeft.state === SlotState.Locked && 10 !== quickRentIdx) return 10;
    for (const s of snap.slots) {
      if (s.state === SlotState.Locked && s.index !== quickRentIdx) return s.index;
    }
    return -1;
  }

  render(st: Render2DState): void {
    const ctx = this.ctx;
    const L = this.layout;
    const menuMoving = this.enamel.menuMotion.update(st, this.frameSeconds);
    const display = this.showcase;
    const entering = !!display?.moving;
    const star = st.star && this.canTeachStar && !st.celebration && !st.activeHint;
    let hudKey = '',
      shadeKey = '';
    if (this.table || !HAS_DOM) {
      const s = st.snap;
      const lease = s.slots.find((slot) => slot.state === SlotState.RentOpened);
      const rentSec = lease ? Math.ceil(lease.rentTimeLeft) : -1;
      const change =
        entering || st.celebration || (star && (st.starTime ?? 0) < 2.5) ||
        menuMoving ||
        this.drawerBlend !== Number(st.drawerOpen) ||
        (this.modalBlend > 0 && this.modalBlend < 1) ||
        this.titleBlend !== Number(st.showTitle);
      const motion =
        (!st.drawerOpen && display?.awake) ||
        this.intro ||
        this.boardShakeT ||
        this.flyingCoins.length ||
        this.coinGlides.size ||
        this.mergeAnims.length ||
        this.landingBounce.size ||
        this.coinRecoil.size ||
        this.shadeMoving;
      const pulse =
        HAS_DOM &&
        !st.showTitle &&
        !st.drawerOpen &&
        !this.modalBlend &&
        !st.purchase &&
        !this.grip &&
        s.selectedSlot !== null;
      const paint =
        (motion && !st.showTitle && this.overlayOnCoins) ||
        this.particles.some((p) => p.kind === 'sprite') ||
        this.lockShake.size ||
        this.focusMoving ||
        this.mergeAnims.some((m) => m.calendar && m.t >= m.startDelay + 0.66) ||
        change ||
        this.unlockAnims.length ||
        (st.greeting && (st.greeting.age < 0.35 || st.greeting.age > 2.4)) ||
        (st.toast && (st.toast.slot !== undefined || st.toast.alpha < 1 || st.toast.age < 0.14));
      const running =
        this.goldPop ||
        this.goalPop ||
        this.displayGold !== s.gold ||
        this.goldFrom ||
        this.pendingFinale ||
        this.fx.active ||
        this.grip?.changed ||
        (this.grip && (this.grip.moving || this.liftTime < 0.126)) ||
        motion ||
        this.particles.length ||
        this.goalOrbs.length ||
        paint ||
        pulse ||
        this.hammerAnims.length ||
        this.debrisCoins.length ||
        this.flipAnims.size ||
        this.dealPressVel ||
        this.dealBurstFlash;
      this.idleUpdate = !running && !this.firstMoveGuide;
      if (this.table && (!HAS_DOM || TOUCH_WEB) && this.miniResolution.observe(!!running, this.frameSeconds)) {
        const next = this.miniResolution.limit(this.dpr, L.W, L.H);
        if (next < this.dpr) {
          this.dpr = next;
          this.table.resize(L as EnamelLayout, next);
        }
      }
      // Wall clocks only change their glyphs once per second. In the mini-game
      // the settled selection, hint and open panels have no idle animation.
      const key = [
        this.revision,
        Math.round(this.displayGold),
        Math.ceil(this.goldPop * 4),
        Math.ceil(this.goalPop * 8),
        st.showTitle,
        st.muted, st.effects, st.scene,
        st.drawerOpen && st.drawerTab === 'ambience' ? st.roomStatus : '', st.roomVolume,
        st.vibration,
        this.loadedCount,
        st.drawerOpen,
        st.drawerTab,
        st.calendarPage,
        st.cup?.revision, st.cup?.round, st.cup?.used, st.cup?.choice,
        st.saveNotice,
        star,
        st.star?.starUid,
        ...(__GM_ENABLED__ ? [st.gm?.active, st.gm?.calendar, st.gm?.level] : []),
        s.calendarStatus,
        s.isNoMoreMoves,
        st.videoStatus,
        st.energy,
        st.offer?.phase,
        Math.floor((st.offer?.elapsed ?? 0) * 30),
        Math.ceil(s.timeLeft),
        s.movesLeft,
        s.mixedDeals,
        rentSec,
        st.purchase,
        st.greeting?.title, st.vote, st.canVote,
        st.toast?.text,
        st.toast?.subText,
        st.activeHint?.kind,
        this.guideBlocked,
      ].join('/');
      // Cap the intro glint alone. Keep physical animations at full cadence.
      const frame = running
        ? ''
        : key + '/' + this.dealPressPos + '/' + Math.ceil(this.firstMoveGuide * (HAS_DOM ? 60 : 24));
      // The small enamel crests breathe independently of the 2D upload budget.
      const liveBadge = !st.showTitle && !st.drawerOpen && !st.purchase && !this.modalBlend &&
        ((s.mode === GameMode.MainCampaign && !display?.reduced && !this.prompt(s) && emblemAwake(st.clock)) ||
          rentLidIndex(s) >= 0 || s.slots.some(slot =>
          slot.state === SlotState.Free || slot.state === SlotState.Purchaseable || slot.state === SlotState.Completed));
      // Camera-only frames reuse the title, buttons and hit regions.
      const tick = frame && st.showTitle && display ? frame + '/' + display.idleTick
        : frame && liveBadge ? frame + '/' + Math.floor(st.clock * 18) : frame;
      if (tick && this.idleFrame === tick && !this.table?.invalidated) return;
      this.idleFrame = tick;
      if (entering) hudKey = display!.layerKey;
      else if (!paint && !pulse) hudKey = key;
      if (!motion && !pulse) shadeKey = this.revision + '/' + st.showTitle + '/' + (rentSec < 0);
    }
    const shake = (this.boardShake * this.boardShakeT) / 0.24;
    // A damped impulse has a repeatable direction on both 30 and 120 Hz screens.
    const shakeX = shake * 0.29 * Math.sin(this.boardShakeT * 104.72),
      shakeY = shake * 0.79 * Math.sin(this.boardShakeT * 69.81);
    this.shakeX = shakeX;
    this.shakeY = shakeY;
    if (st.drawerOpen) this.lastDrawerTab = st.drawerTab;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (this.table) {
      this.table.lidClock = st.clock;
      this.table.begin(
        st.showTitle || display?.changingLabel
          ? '开始游戏'
          : st.snap.mode === GameMode.MainCampaign
            ? this.prompt(st.snap) || '发币'
            : '',
        Math.max(this.dealPressPos, display?.plunger ?? 0),
        shakeX,
        shakeY,
        hudKey,
        shadeKey,
        st.snap.mixedDeals,
        this.dealBurstFlash,
      );
      const won =
        !st.showTitle &&
        !st.drawerOpen &&
        this.modalBlend > 0 &&
        st.snap.mode === GameMode.CalendarSingle &&
        st.snap.calendarStatus === 'won';
      this.table.sparks.mesh.renderOrder = won ? 2 : -1;
      if (st.showTitle && !st.drawerOpen && !this.drawerBlend && !display?.reduced)
        this.enamel.cupOrbit(this.table.sparks, L, st.clock);
      if (won) {
        const t = this.modalBlend;
        const sc = Math.min(1, (L.H - 60) / 268) * (0.84 + 0.16 * easeOutBack(t, 1.65));
        const y = L.H * 0.5 - 184 * sc;
        const d = Math.min(125, L.W * 0.34, Math.max(0, (y - L.topY) * 2.5));
        if (d > 12) this.table.victory(L.W / 2, y, d * sc * easeOutBack(t, 1.18), t);
      }
    } else this.drawMintCheckerBackground();
    const refresh = !this.table || this.table.paintHud;
    if (refresh) {
      this.hits = [];
      const p = this.pressed;
      pressTrim(ctx, p && !st.drawerOpen && !st.purchase && !this.modalBlend && p.id !== 'drawer_noop' && p.w < L.W * 0.96 ? p : undefined);
    }
    ctx.save();
    ctx.translate(shakeX, shakeY);
    if (!this.table) this.drawSprite('tray_empty', L.trayX, L.trayY, L.trayW, L.trayH);
    if (this.table && display?.shown) {
      const table = this.table;
      const rent = rentLidIndex(st.snap);
      display.draw(L as EnamelLayout, st.snap, table.batch, table.sparks,
        (i, kind, u) => table.cover(i, kind, 0, u),
        i => this.coverKind(st.snap.slots[i], rent),
        (x, y, size, lift) => table.contacts.put(x, y, size, lift));
    }
    else {
      this.drawSlotsAndCoins(st);
      this.drawMergeAnims();
      this.drawUnlockAnims();
      this.drawFlyingCoins(st);
      this.drawDebrisCoins();
      this.drawHammerAnims();
      this.drawGrip(refresh);
    }
    ctx.restore();

    // 4. Gameplay HUD + 3-Layer Nested "发币" Plunger Button (fades smoothly in/out against Title!)
    const playAlpha = this.table ? (st.showTitle ? 0 : display!.gameAlpha) : 1 - this.titleBlend;
    if (!refresh && this.table && playAlpha > 0.01 && this.rack) {
      this.table.goals(this.rack, 1 + Math.sin(this.goalPop * Math.PI) * 0.048);
      if (entering) this.drawBottomDock(st, false, L);
    }
    if (refresh) {
      if (playAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = entering ? 1 : playAlpha;
        if (this.table) {
          const g = this.enamel.header(
            this.table,
            L,
            this.previousDial ? { ...st, snap: this.previousDial } : st,
            __GM_ENABLED__ ? this.preview?.goals ?? null : null,
            this.displayGold,
            this.goldPop,
            this.goalPop,
            playAlpha > 0.5,
            this.previousDial !== undefined && this.pendingFinale === 'level',
          );
          this.goalPlaqueCx = L.W / 2;
          this.rack = g;
          this.goalPlaqueCy = g.y;
        } else {
          if (st.snap.mode === GameMode.MainCampaign) {
            this.drawSplitDealButton(st.clock, playAlpha);
          }
          this.drawTopHud(st, playAlpha > 0.5);
        }
        this.drawBottomDock(st, playAlpha > 0.5, L);
        ctx.restore();
      }

      // 5. Title Overlay (slides & fades smoothly — ZERO 1-frame hard cut!)
      if (st.showTitle || (entering && display!.titleAlpha > 0)) {
        if (!this.table)
          this.enamel.choice(
            L.dealCx - L.dealW / 2,
            L.dealCy - L.dealH * 0.4,
            L.dealW,
            L.dealH * 0.8,
            '进入游戏',
            true,
          );
        this.enamel.title(L, st, 1);
      }

      // The backdrop owns every pointer throughout the modal transition.
      if (
        st.drawerOpen ||
        this.drawerBlend > 0 ||
        this.modalBlend > 0 ||
        st.purchase ||
        this.pendingFinale === 'win' ||
        this.pendingFinale === 'fail'
      ) {
        const p = this.pressed;
        pressTrim(ctx, p && p.id !== 'drawer_noop' && p.w < L.W * 0.96 ? p : undefined);
        this.hits.length = 0;
        this.addHit('drawer_noop', 0, 0, L.W, L.H);
      }
      // 6. Calendar / No-Moves Modals (smooth scale+fade)
      if (!st.showTitle && !st.drawerOpen && this.modalBlend > 0.01) {
        if (st.snap.mode === GameMode.CalendarSingle && st.snap.calendarStatus !== 'playing') {
          this.drawOutcome(st, this.modalBlend);
        } else if (st.snap.mode === GameMode.MainCampaign && st.snap.isNoMoreMoves) {
          this.drawOutcome(st, this.modalBlend);
        }
      }
    }
    // 7. VFX Sparkles, Shards & Goal Resonance Comets
    if (!st.showTitle && !st.drawerOpen && !st.purchase && !this.modalBlend) {
      if (star && st.star && refresh) {
        paintStarCoach(ctx, L as EnamelLayout, st.snap, st.star, st.starTime ?? 0, FONT,
          this.table ? undefined : i => this.getCoinPos(i, st.snap.slots[i].coins.length - 1));
      } else if (!entering && !st.greeting && !st.celebration && !this.pendingFinale && !this.guideBlocked && this.drawerBlend < 0.05)
        this.drawGuide(st, refresh);
      if (this.table && this.goldFrom && this.goldFrom.t >= 0) {
        const f = this.goldFrom,
          t = f.t,
          u = t * t * (3 - 2 * t);
        const d = Math.min(L.W * 0.091, (L.trayY - L.topY) * 0.354);
        const x = f.x + (L.W * 0.024 + d * 1.52 - f.x) * u + Math.sin(t * Math.PI) * (f.x < L.W * 0.5 ? 34 : -34);
        const y = f.y + (L.topY + d * 0.5 - f.y) * u;
        const size = d * (0.18 + Math.sin(t * Math.PI) * 0.32);
        this.fx.trail(x, y, size * 1.5);
        const sparks = this.table.sparks;
        sparks.glow(x, y, size * 1.9, '#ffda58', 0.42);
        sparks.ring(x, y, size * 0.57, size * 0.36, '#ffb423', 1);
        sparks.put(x, y, size * 0.8, 0.5 * u, '#fff7c0', 1);
      }
    }
    this.drawGoalOrbs();
    if (this.table) this.fx.draw(this.table.sparks);
    this.drawParticles();

    // 8. Drawer Modal (smooth spring scale+fade!) & Toast Banner
    if (refresh) {
      if (st.greeting && !this.modalBlend && !st.purchase) {
        const { age, title, tip } = st.greeting;
        const a = Math.min(1, age / 0.26);
        const out = Math.max(0, Math.min(1, (age - 2.4) / 0.25));
        const w = Math.min(L.W - 30, 358);
        const h = Math.min(76, L.H * 0.135);
        // An entry-only banner sits above the playable stacks and yields on touch.
        const y = L.trayY + Math.min(L.trayH / 7, h * 0.63) - 14 * ((1 - a) ** 3 + out * out);
        ctx.save();
        ctx.globalAlpha *= Math.min(1, a * 1.8) * (1 - out);
        ctx.translate(L.W / 2, y);
        const z = 0.94 + 0.06 * easeOutBack(a, 1.3);
        ctx.scale(z, z);
        this.enamel.key(-w / 2, -h / 2, w, h, 18, true);
        for (const side of [-1, 1]) this.enamel.sparkle(side * (w / 2 - 22), -h * 0.17, 7);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 ' + Math.min(22, h * 0.31) + 'px ' + FONT;
        ctx.fillStyle = '#ffe282';
        ctx.fillText(title, 0, -h * 0.16, w - 66);
        ctx.font = '700 ' + Math.min(15, h * 0.22) + 'px ' + FONT;
        ctx.fillStyle = '#fff7de';
        ctx.fillText(tip, 0, h * 0.2, w - 25);
        ctx.restore();
      }
      if (st.purchase) this.enamel.confirm(L, st);
      if (this.drawerBlend > 0.01) {
        this.enamel.drawer(L, st, this.drawerBlend, st.drawerOpen ? st.drawerTab : this.lastDrawerTab);
      }
      if (
        st.toast &&
        !st.purchase &&
        (st.toast.urgent || (!st.showTitle && !st.drawerOpen && this.modalBlend === 0)) &&
        st.toast.alpha > 0.01
      ) {
        this.drawToast(st.toast, st);
      }
    }
    if (refresh && st.celebration) {
      this.hits = [];
      drawCelebration(ctx, L.W, L.H, FONT, st.celebration);
    }
    ctx.restore();
    this.table?.draw();
  }

  private drawMintCheckerBackground(): void {
    const ctx = this.ctx;
    const { W, H } = this.layout;
    // Exact sampled Scheme-C fresh spring-mint gingham (#d6f8dd / #c4f0d2) — crisp, juicy, youthful, ZERO washed-out pale veil!
    const tile = Math.max(40, Math.round(W / 8.5));
    ctx.fillStyle = '#d6f8dd';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#c4f0d2';
    const cols = Math.ceil(W / tile) + 1;
    const rows = Math.ceil(H / tile) + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = r & 1; c < cols; c += 2) {
        ctx.fillRect(c * tile, r * tile, tile, tile);
      }
    }
    // Whisper-light vertical airiness without desaturating the crisp mint gingham
    const sheen = ctx.createLinearGradient(0, 0, 0, H);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.0)');
    sheen.addColorStop(1, 'rgba(24, 156, 108, 0.05)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, H);
  }

  private isDestination(slot: number) {
    return (
      this.validTargetSlots.has(slot) ||
      (this.table !== null && this.flyingCoins.some((f) => !f.fromDeal && f.targetSlot === slot))
    );
  }

  private drawSlotsAndCoins(st: Render2DState): void {
    const ctx = this.ctx;
    const { snap, clock } = st;
    const quickRentIdx = rentLidIndex(snap);
    const primaryLockIdx = this.findPrimaryLockedSlotIndex(snap, quickRentIdx);

    // Hide flying coins AND newly spawned coins during Phases 0-2 of their Wave-Merge choreography!
    const hiddenUids = new Set<number>(this.grip?.uids);
    for (const fc of this.flyingCoins) hiddenUids.add(fc.uid);
    const spawningState = new Map<number, { sc: number; fromX: number; fromY: number; u: number }>();
    for (const ma of this.mergeAnims) {
      const lt = ma.t - ma.startDelay;
      if (lt < 0.4) {
        for (const uid of ma.spawnedUids) hiddenUids.add(uid);
      } else {
        const u = Math.min(1, (lt - 0.4) / 0.28);
        const sc = 0.24 + 0.76 * easeOutBack(u, 2.2);
        for (const uid of ma.spawnedUids) {
          spawningState.set(uid, { sc, fromX: ma.cx, fromY: ma.cy, u: easeOutCubic(u) });
        }
      }
    }

    const drawOrder = [10, 11, 12, 13, 14, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4];

    const aimed = this.grip && !this.grip.tool && this.grip.capacity > 0 ? this.grip.hover : -1;
    for (const slotIdx of drawOrder) {
      const sm = snap.slots[slotIdx];
      const r = this.layout.slotRects[slotIdx];
      if (!sm || !r) continue;

      const isValidTarget = this.isDestination(slotIdx);
      // Make the destination legible even with the count under the finger.
      const hlAlpha = aimed === slotIdx ? 1 : this.slotHighlightAlpha[slotIdx] * (aimed >= 0 ? 0.32 : 1);

      if (this.table) {
        if (hlAlpha > 0.01 && this.table.paintShade)
          this.enamel.focus(
            this.table.shade,
            this.layout as EnamelLayout,
            slotIdx,
            hlAlpha,
            isValidTarget || this.hintSlots?.[1] === slotIdx,
            clock,
          );
        const kind = this.coverKind(sm, quickRentIdx);
        if (kind !== null) {
          const u = this.lockShake.get(slotIdx) ?? 0;
          const shake = Math.sin(u * 18) * 4 * u;
          const completing =
            sm.state === SlotState.Completed ? this.mergeAnims.find((m) => m.slotIndex === slotIdx) : undefined;
          const t = completing ? Math.max(0, Math.min(1, (completing.t - completing.startDelay - 0.4) / 0.62)) : 1;
          if (!t) continue;
          this.table.cover(slotIdx, kind, shake, 1 - t);
          if (t < 1) continue;
          if (kind !== Lid.Lock && this.table.paintHud)
            this.enamel.offer({ ...r, x: r.x + shake }, sm, kind === Lid.Hourglass);
          continue;
        }
      }
      // Smoothly lerped highlight aura (zero hard on/off flash!)
      if (!this.table && hlAlpha > 0.01) {
        const pulse = 0.65 + 0.35 * Math.sin(clock * 7.2);
        ctx.save();
        ctx.globalAlpha = hlAlpha;
        rrPath(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 8);
        ctx.fillStyle = isValidTarget
          ? `rgba(104, 240, 122, ${0.2 + 0.14 * pulse})`
          : `rgba(255, 224, 96, ${0.15 + 0.12 * pulse})`;
        ctx.fill();
        ctx.strokeStyle = isValidTarget ? '#48e662' : '#ffe04d';
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.restore();
      }

      if (slotIdx === quickRentIdx || sm.state === SlotState.RentLocked) {
        this.drawOrangeRentCover(r, snap.boosterCounts[BoosterType.RentSlot] ?? 0, clock);
        continue;
      }
      if (sm.state === SlotState.Free || sm.state === SlotState.Purchaseable) {
        this.drawGreenUnlockCover(r, sm, clock);
        continue;
      }
      if (sm.state === SlotState.Locked) {
        const rattle = this.lockShake.get(slotIdx) ?? 0;
        const jx = rattle > 0 ? Math.sin(rattle * Math.PI * 6) * 4 * rattle : 0;
        const isPrimary = slotIdx === primaryLockIdx;
        // Scheme-C 9-sliced shutters: toasted caramel primary lock lid vs light cream suit lid + 1:1 calm embossed icons!
        this.draw9Slice(
          isPrimary ? 'lid_wood_primary' : 'lid_wood_plain',
          r.x - 0.5 + jx,
          r.y - 0.5,
          r.w + 1,
          r.h + 1,
          24,
          28,
          10,
        );
        if (isPrimary) {
          const padBob = Math.sin(clock * 2.8) * 1.1;
          this.drawSpriteFit(
            'icon_padlock',
            r.x + r.w * 0.5 + jx,
            r.y + r.h * 0.5 + padBob,
            r.w * 0.58,
            r.w * 0.68,
          );
        } else {
          const suitKey = getSuitIconKey(slotIdx, false);
          if (suitKey) {
            this.drawSpriteFit(suitKey, r.x + r.w * 0.5 + jx, r.y + r.h * 0.5, r.w * 0.52, r.w * 0.54);
          }
        }
        continue;
      }

      // Open / RentOpened / Completed -> Draw Upright Standing Coins Top-to-Bottom!
      const visibleCoins: Array<{ idx: number; coin: SlotModel['coins'][number] }> = [];
      for (let i = 0; i < sm.coins.length; i++) {
        if (!hiddenUids.has(sm.coins[i].uid)) {
          visibleCoins.push({ idx: i, coin: sm.coins[i] });
        }
      }

      // The closest opaque disc rejects fragments of every disc behind it.
      for (let k = 0; k < visibleCoins.length; k++) {
        const vi = this.table ? visibleCoins.length - 1 - k : k;
        const { idx, coin } = visibleCoins[vi];
        const pt = this.getCoinPos(slotIdx, idx);
        const isFront = vi === visibleCoins.length - 1;

        let cx = pt.x;
        let cy = pt.y + Math.sin((this.lockShake.get(slotIdx) ?? 0) * 20) * (this.lockShake.get(slotIdx) ?? 0) * 5;
        let sx = 1;
        let sy = 1;

        // Smooth zero-teleport glide (Shuffle / Reverse / Undo / shift)
        const gl = this.coinGlides.get(coin.uid);
        if (gl) {
          const u = easeOutCubic(gl.t);
          cx = gl.fromX + (pt.x - gl.fromX) * u;
          cy = gl.fromY + (pt.y - gl.fromY) * u - Math.sin(Math.min(1, gl.t) * Math.PI) * gl.arcH;
        }

        // Smooth spring selection lift + gentle floating breathe (zero instant jump!)
        const selLift = this.coinSelectLift.get(coin.uid) ?? 0;
        if (selLift > 0.002) {
          const waveBob = !HAS_DOM ? 0 : Math.sin(clock * 8.5 - idx * 0.45) * 1.6 * selLift;
          cy -= (this.table ? 0 : selLift * 7.5) + waveBob;
          sx *= 1 + selLift * LIFT_SCALE;
          sy *= 1 + selLift * LIFT_SCALE;
        }

        // Subtle backward groove recoil when a new coin lands in front of this coin
        const rec = this.coinRecoil.get(coin.uid) ?? 0;
        if (rec > 0.002) {
          cy -= Math.sin(rec * Math.PI) * 2.4;
        }

        // Elastic squash-and-stretch on landing
        const lb = this.landingBounce.get(coin.uid) ?? 0;
        if (lb > 0) {
          const s = this.table ? Math.sin((1 - lb) * Math.PI * 2.55) * lb * 0.49 : Math.sin(lb * Math.PI);
          sx *= 1 + s * 0.13;
          sy *= 1 - s * 0.11;
          cy += s * 2.5;
        }

        // Phase 4: Silky elastic pop-in at merge center + smooth groove fan-out into final seat!
        const sp = spawningState.get(coin.uid);
        if (sp !== undefined) {
          cx = sp.fromX + (pt.x - sp.fromX) * sp.u;
          cy = sp.fromY + (pt.y - sp.fromY) * sp.u;
          sx *= sp.sc;
          sy *= sp.sc;
        }

        // 3D Card-flip Hidden-coin reveal (`scaleX: 1 -> 0 -> 1`)
        let drawType = coin.type;
        let drawStage = coin.stage;
        const fa = this.flipAnims.get(coin.uid);
        if (fa) {
          const u = Math.min(1, fa.t / 0.28);
          if (!this.table) sx *= Math.max(0.06, Math.abs(Math.cos(u * Math.PI)));
          if (u < 0.5) {
            drawType = CoinType.Hidden;
            drawStage = 1;
          }
        }

        // The 3D pass draws the contact shadow on the lining before the coins.
        if (this.table) {
          this.drawMesh(
            drawType,
            coin.tier,
            drawStage,
            slotIdx,
            idx,
            isFront,
            sx,
            sy,
            cx - pt.x,
            cy - pt.y,
            selLift,
            fa ? Math.PI * Math.min(1, fa.t / 0.28) : 0,
            gl ? Math.sin(gl.t * Math.PI) : 0,
            sp ? Math.sin(sp.u * Math.PI) * 0.95 : 0,
            lb,
          );
          continue;
        }
        if (isFront && !gl) {
          const shadowAlpha = Math.max(0.04, 0.15 * (1 - selLift * 0.7));
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(
            pt.x,
            pt.y + pt.size * 0.43,
            pt.size * (0.41 - selLift * 0.05),
            pt.size * 0.095,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fillStyle = `rgba(116, 74, 44, ${shadowAlpha.toFixed(3)})`;
          ctx.fill();
          ctx.restore();
        }

        const showNum =
          isFront &&
          !(drawType === CoinType.Hidden && drawStage > 0) &&
          drawType !== CoinType.Rainbow &&
          (!fa || fa.t >= 0.14);
        this.drawUprightCoin(drawType, coin.tier, drawStage, cx, cy, pt.size, sx, sy, showNum);
      }

      if (!this.table || this.table.paintHud) this.drawSlotObstaclesAndTags(sm, r, clock);
    }
  }

  /**
   * 4-Phase Ultra-Silky Wave-Ripple Merge Choreography:
   *   Phase 1 (0.00..0.30s): Rapid sequential wave-ripple down the 10-coin stack ("一排币快速挨个波浪式刷过弹亮")
   *   Phase 2 (0.24..0.42s): Seamless overlapping magnetic suction into glowing candy core
   *   Phase 3 (0.40..0.58s): Radiant candy starburst + dual expanding shockwave rings
   *   Phase 4 (0.41..0.74s): Elastic Tier+1 pop-in & smooth groove fan-out (handled in drawSlotsAndCoins) + Goal Comet!
   */
  private drawMergeAnims(): void {
    const ctx = this.ctx;
    const stillFlying = new Set<number>();
    for (const fc of this.flyingCoins) stillFlying.add(fc.uid);

    for (const ma of this.mergeAnims) {
      const n = ma.oldCoins.length;
      const lt = ma.t - ma.startDelay;

      if (ma.gather) {
        if (lt >= 0.41) continue;
        for (let i = 0; i < n; i++) {
          const oc = ma.oldCoins[i];
          const u = Math.max(0, Math.min(1, (lt - i * 0.009) / 0.32)),
            v = easeInOutCubic(u);
          const arc = Math.sin(u * Math.PI);
          const x = oc.x + (ma.cx - oc.x) * v + arc * (i % 2 === 0 ? -14 : 14);
          const y = oc.y + (ma.cy - oc.y) * v - arc * 26;
          const size = oc.size * (1 - v * 0.76 + arc * 0.096);
          if (this.table)
            this.table.hardware.token(
              oc.tier,
              x,
              y,
              size,
              12 - 0.1 * i,
              0.4 + 0.12 * arc,
              arc * (0.38 + 0.26 * (i % 4)),
            );
          else this.drawUprightCoin(oc.type, oc.tier, oc.stage, x, y, size, 1, 1, true);
        }
        continue;
      }
      // Even when the engine completes a full stack immediately, each coin
      // starts from its original groove instead of blinking to the new one.
      if (ma.shuffle && ma.t < 0.282) {
        for (let i = 0; i < n; i++) {
          const oc = ma.oldCoins[i],
            src = oc.origin ?? oc;
          const u = Math.min(1, Math.max(0, (ma.t - i * 0.005) / 0.235)),
            v = easeInOutCubic(u),
            a = Math.sin(u * Math.PI);
          const dx = (src.x - oc.x) * (1 - v),
            dy = (src.y - oc.y) * (1 - v);
          if (this.table)
            this.drawMesh(
              oc.type,
              oc.tier,
              oc.stage,
              ma.slotIndex,
              i,
              i === n - 1 || a > 0.27,
              1,
              1,
              dx,
              dy,
              0,
              0,
              a,
            );
          else this.drawUprightCoin(oc.type, oc.tier, oc.stage, oc.x + dx, oc.y + dy - a * 25, oc.size, 1, 1, true);
        }
        continue;
      }
      // Phase 0 (lt < 0): Render stationary coins seated peacefully in the merge slot while incoming coins fly in!
      if (lt < 0) {
        let lastVisible = -1;
        for (let i = 0; i < n; i++) {
          if (!stillFlying.has(ma.oldCoins[i].uid)) lastVisible = i;
        }
        for (let i = 0; i < n; i++) {
          const oc = ma.oldCoins[i];
          if (stillFlying.has(oc.uid)) continue;
          const lb = this.landingBounce.get(oc.uid) ?? 0;
          const s = lb > 0 ? Math.sin(lb * Math.PI) : 0;
          const sx = 1 + s * 0.12;
          const sy = 1 - s * 0.1;
          if (this.table)
            this.drawMesh(oc.type, oc.tier, oc.stage, ma.slotIndex, i, i === lastVisible, sx, sy, 0, s);
          else
            this.drawUprightCoin(
              oc.type,
              oc.tier,
              oc.stage,
              oc.x,
              oc.y + s * 2.2,
              oc.size,
              sx,
              sy,
              i === lastVisible,
            );
        }
        continue;
      }

      if (lt < 0.41) {
        const collapseStart = 0.23;
        const collapseDur = 0.17;
        for (let i = 0; i < n; i++) {
          const oc = ma.oldCoins[i];
          // Phase 1: Per-coin staggered wave-ripple bell curve (19ms stagger, 130ms silky pulse down Slot!)
          const wStart = i * 0.019;
          const wDur = 0.13;
          const w = Math.max(0, Math.min(1, (lt - wStart) / wDur));
          const bell = w > 0 && w < 1 ? Math.sin(w * Math.PI) : 0;

          let x = oc.x;
          let y = oc.y - bell * 12.0;
          let sx = 1 + bell * 0.16;
          let sy = 1 + bell * 0.19;
          let rot = bell > 0 ? Math.sin(w * Math.PI * 2) * 0.055 : 0;

          // Phase 2: Smooth overlapping magnetic convergence into radiant candy core
          const cStart = collapseStart + (n - 1 - i) * 0.005;
          let pullU = 0;
          if (lt > cStart) {
            pullU = Math.min(1, (lt - cStart) / collapseDur);
            const pull = easeInOutCubic(pullU);
            x = x + (ma.cx - x) * pull;
            y = y + (ma.cy - y) * pull;
            const shrink = 1 - pull * 0.34 + Math.sin(pullU * Math.PI) * 0.12;
            sx *= shrink;
            sy *= shrink;
            rot *= 1 - pull;
          }

          const isFront = i === n - 1;
          ctx.save();
          ctx.translate(x, y);
          if (Math.abs(rot) > 0.001) ctx.rotate(rot);
          if (this.table)
            this.drawMesh(
              oc.type,
              oc.tier,
              oc.stage,
              ma.slotIndex,
              i,
              isFront,
              sx,
              sy,
              x - oc.x,
              y - oc.y + bell * 12,
              bell,
              rot,
            );
          else this.drawUprightCoin(oc.type, oc.tier, oc.stage, 0, 0, oc.size, sx, sy, isFront && pullU < 0.72);

          if (!this.table && bell > 0.04) {
            ctx.beginPath();
            ctx.arc(0, 0, oc.size * 0.47 * sx, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 255, 236, ${(bell * 0.42).toFixed(3)})`;
            ctx.fill();
          }
          ctx.restore();
        }

        if (this.table && lt >= collapseStart) {
          const gu = Math.min(1, (lt - collapseStart) / collapseDur);
          this.table.sparks.glow(ma.cx, ma.cy, 26 + gu * 22, '#ffe572', gu * 0.88);
          this.table.sparks.ring(ma.cx, ma.cy, 48 - gu * 36, 1 + gu * 2, '#fff8cf', gu);
        } else if (lt >= collapseStart) {
          const gu = Math.min(1, (lt - collapseStart) / collapseDur);
          ctx.save();
          ctx.globalAlpha = gu * 0.72;
          const rad = 16 + gu * 32;
          const g = ctx.createRadialGradient(ma.cx, ma.cy, 2, ma.cx, ma.cy, rad);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.5, '#ffe875');
          g.addColorStop(1, 'rgba(255, 232, 117, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(ma.cx, ma.cy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Phase 3: Radiant candy starburst & crisp expanding shockwave ring!
      if (!this.table && lt >= 0.37 && lt < 0.59) {
        const u = (lt - 0.37) / 0.22;
        const rad = 18 + easeOutCubic(u) * (ma.isNewTier ? 60 : 46);
        ctx.save();
        ctx.globalAlpha = (1 - u) * 0.88;
        const g = ctx.createRadialGradient(ma.cx, ma.cy, 2, ma.cx, ma.cy, rad);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.42, '#ffea7a');
        g.addColorStop(1, 'rgba(255, 234, 122, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ma.cx, ma.cy, rad, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#fff5b8';
        ctx.lineWidth = Math.max(1.5, (1 - u) * 4.5);
        ctx.beginPath();
        ctx.arc(ma.cx, ma.cy, rad * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawGoalOrbs(): void {
    const ctx = this.ctx;
    for (const go of this.goalOrbs) {
      const u = easeInOutCubic(Math.min(1, go.t));
      const inv = 1 - u;
      const x = inv * inv * go.fromX + 2 * inv * u * go.ctrlX + u * u * go.toX;
      const y = inv * inv * go.fromY + 2 * inv * u * go.ctrlY + u * u * go.toY;
      const sc = 0.88 - u * 0.32 + Math.sin(u * Math.PI) * 0.25;

      if (this.table) {
        this.table.hardware.token(go.tier, x, y, 29 * sc, 10, 0.25 + Math.sin(Math.PI * u) * 0.52, Math.PI * 2 * u);
        continue;
      }
      ctx.save();
      const g = ctx.createRadialGradient(x, y, 2, x, y, 22 * sc);
      g.addColorStop(0, 'rgba(255, 250, 210, 0.92)');
      g.addColorStop(0.55, 'rgba(255, 220, 90, 0.45)');
      g.addColorStop(1, 'rgba(255, 220, 90, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 22 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawUprightCoin(CoinType.Default, go.tier, 0, x, y, 26, sc, sc, true);
    }
  }

  private drawDebrisCoins(): void {
    const ctx = this.ctx;
    for (const dc of this.debrisCoins) {
      if (dc.life < 0 && this.table) {
        this.drawMesh(dc.type, dc.tier, dc.stage, dc.slot, dc.index, true);
        continue;
      }
      const u = dc.life / dc.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - u * u);
      ctx.translate(dc.x, dc.y);
      ctx.rotate(dc.rot);
      const sc = 1 - u * 0.35;
      if (this.table) {
        const L = this.layout as EnamelLayout;
        const point = unproject(L, dc.x, dc.y, 0.6 + Math.sin(u * Math.PI));
        const w = (DIAMETER * dc.size * sc * (1 - u * u)) / project(L, point).size;
        this.table.batch.put(dc.type, dc.tier, dc.stage, point, w, w, true, u * 7, COIN_TILT, dc.rot);
      } else this.drawUprightCoin(dc.type, dc.tier, dc.stage, 0, 0, dc.size, sc, sc, false);
      ctx.restore();
    }
  }

  private drawHammerAnims(): void {
    const ctx = this.ctx;
    for (const ha of this.hammerAnims) {
      let ang = 0;
      if (this.table) {
        // Rotate about the hand. At contact the lower striking cap is
        // centred on the chosen slot and only then does the stack scatter.
        const down = Math.min(1, Math.max(0, (ha.t - 0.075) / 0.095));
        const up = Math.min(1, Math.max(0, (ha.t - 0.17) / 0.27));
        const t = down * down,
          rise = easeOutCubic(up);
        const angle = 2.16 - 1.02 * t + 0.78 * rise;
        const s = 1.52 * this.layout.dockCardSize;
        const scale = (0.71 + 0.29 * easeOutCubic(Math.min(1, ha.t / 0.1))) * (1 - up * up);
        this.table.hardware.strike(
          ha.x + s * (0.32 - 0.12 * t),
          ha.y + s * (-0.51 + 0.37 * t - 0.38 * rise),
          s * scale,
          angle,
        );
        continue;
      }
      let ox = 24;
      let oy = -28;
      let alpha = 1;
      let sc = 1;
      if (ha.t < 0.11) {
        // Cock back anticipation
        const u = easeOutCubic(ha.t / 0.11);
        ang = 0.25 + u * 0.55;
        ox = 36 - u * 6;
        oy = -34 - u * 10;
        sc = 0.8 + u * 0.28;
      } else if (ha.t < 0.18) {
        // Fast downward SMASH!
        const u = (ha.t - 0.11) / 0.07;
        ang = 0.8 - u * 1.45;
        ox = 30 - u * 18;
        oy = -44 + u * 42;
        sc = 1.08;
      } else {
        // Rebound & smooth fade out
        const u = (ha.t - 0.18) / 0.26;
        ang = -0.65 + easeOutCubic(u) * 0.55;
        ox = 12 + u * 14;
        oy = -2 - u * 22;
        alpha = Math.max(0, 1 - u * 1.15);
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      this.drawSpriteFit('icon_hammer', ha.x + ox, ha.y + oy, 64 * sc, 64 * sc, ang);
      ctx.restore();
    }
  }

  private drawGreenUnlockCover(
    r: { x: number; y: number; w: number; h: number },
    sm: SlotModel,
    clock: number,
  ): void {
    const ctx = this.ctx;
    // 9-sliced glossy green tile -> 100% crisp uniform borders & corners!
    this.draw9Slice('tile_green_blank', r.x - 0.5, r.y - 0.5, r.w + 1, r.h + 1, 28, 32, 11);

    const bob = Math.sin(clock * 3.4) * 1.6;
    this.drawSpriteFit('icon_crown', r.x + r.w * 0.5, r.y + r.h * 0.29 + bob, r.w * 0.62, r.w * 0.5);

    const isFree = sm.state === SlotState.Free;
    const line1 = isFree ? '免费开' : `－${sm.price}`;
    const line2 = isFree ? '点此开' : sm.openAtPlayerLevel > 0 ? `第${sm.openAtPlayerLevel}关` : '金币开';

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sz1 = Math.max(11, Math.round(r.w * 0.245));
    const sz2 = Math.max(10, Math.round(r.w * (line2.length >= 4 ? 0.185 : 0.21)));
    ctx.font = `900 ${sz1}px ${FONT}`;
    drawOutlinedText(ctx, line1, r.x + r.w * 0.5, r.y + r.h * 0.6, '#fffdf0', GREEN_DEEP, 3.2, 1.2);
    ctx.font = `900 ${sz2}px ${FONT}`;
    drawOutlinedText(ctx, line2, r.x + r.w * 0.5, r.y + r.h * 0.8, '#ffffff', GREEN_DEEP, 2.8, 1.0);
    ctx.restore();
  }

  private drawOrangeRentCover(
    r: { x: number; y: number; w: number; h: number },
    ticketCount: number,
    clock: number,
  ): void {
    const ctx = this.ctx;
    // 9-sliced glossy orange tile -> 100% crisp uniform borders & corners!
    this.draw9Slice('tile_orange_blank', r.x - 0.5, r.y - 0.5, r.w + 1, r.h + 1, 28, 32, 11);

    const tilt = Math.sin(clock * 2.8) * 0.08;
    this.drawSpriteFit('icon_hourglass_board', r.x + r.w * 0.5, r.y + r.h * 0.49, r.w * 0.5, r.h * 0.34, tilt);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sz = Math.max(11, Math.round(r.w * 0.24));
    ctx.font = `900 ${sz}px ${FONT}`;
    drawOutlinedText(ctx, '额外', r.x + r.w * 0.5, r.y + r.h * 0.19, '#ffffff', ORANGE_DEEP, 3.2, 1.1);
    drawOutlinedText(ctx, '60秒', r.x + r.w * 0.5, r.y + r.h * 0.81, '#ffffff', ORANGE_DEEP, 3.2, 1.1);
    ctx.restore();

    if (ticketCount > 0) {
      const bSize = Math.max(19, Math.round(r.w * 0.35));
      const bx = r.x + r.w - 1;
      const by = r.y + r.h - 1;
      this.drawSpriteFit('badge_red_blank', bx, by, bSize, bSize);
      ctx.save();
      ctx.font = `900 ${Math.round(bSize * 0.55)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(ticketCount), bx, by + 0.5);
      ctx.restore();
    }
  }

  private drawUprightCoin(
    type: CoinType,
    tier: number,
    stage: number,
    cx: number,
    cy: number,
    size: number,
    sx: number,
    sy: number,
    showNum: boolean,
  ): void {
    const key = getCoinSpriteKey(type, tier, stage);
    const im = this.sprites[key];
    const dims = CASINO_2D_DIMS[key];
    const ctx = this.ctx;
    // Preserve 100% NATIVE upright aspect ratio (dims[1]/dims[0] ≈ 1.055) -> ZERO vertical squash!
    const w = size * sx;
    const h = size * (dims[1] / dims[0]) * sy;

    if (im) {
      ctx.drawImage(im, cx - w * 0.5, cy - h * 0.5, w, h);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.46, 0, Math.PI * 2);
      ctx.fillStyle = '#e89d3c';
      ctx.fill();
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }

    if (showNum) {
      const label = String(tier);
      const st = getCoinNumStyle(tier);
      const fSize = Math.round(size * (label.length >= 2 ? 0.38 : 0.48));
      ctx.save();
      ctx.translate(cx, cy + h * 0.055);
      ctx.scale(sx, sy);
      ctx.font = `900 ${fSize}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawOutlinedText(ctx, label, 0, 0, st.fill, st.outline, Math.max(2.6, size * 0.068), 1.1);
      ctx.restore();
    }

    if (type === CoinType.Frozen && stage > 0) {
      this.drawSpriteFit('obs_ice', cx, cy, w * 1.08, h * 1.08, 0, 0.86);
    } else if (type === CoinType.Tied && stage > 0) {
      ctx.save();
      ctx.strokeStyle = '#6e3f16';
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.42, cy - h * 0.12);
      ctx.lineTo(cx + w * 0.42, cy + h * 0.18);
      if (stage >= 2) {
        ctx.moveTo(cx + w * 0.42, cy - h * 0.12);
        ctx.lineTo(cx - w * 0.42, cy + h * 0.18);
      }
      ctx.stroke();
      ctx.strokeStyle = '#e0ab58';
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSlotObstaclesAndTags(
    sm: SlotModel,
    r: { x: number; y: number; w: number; h: number },
    clock: number,
  ): void {
    const ctx = this.ctx;

    if (sm.state === SlotState.RentOpened) {
      const pw = Math.min(r.w * 0.88, 46);
      const ph = 18;
      const px = r.x + (r.w - pw) * 0.5;
      const py = r.y - 8;
      drawCartoonPillButton(ctx, px, py, pw, ph, 9, '#ffaa38', '#e66c12', ORANGE_DEEP);
      ctx.font = `900 10.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawOutlinedText(
        ctx,
        sm.rentTimeLeft > 0 ? `${Math.ceil(sm.rentTimeLeft)}s` : '清空后关',
        px + pw * 0.5,
        py + ph * 0.5 + 0.5,
        '#ffffff',
        ORANGE_DEEP,
        2.5,
      );
    }

    if (sm.state === SlotState.Completed) {
      this.drawSpriteFit(
        'icon_crown',
        r.x + r.w * 0.5,
        r.y + r.h * 0.42 + Math.sin(clock * 3) * 2,
        r.w * 0.72,
        r.w * 0.62,
      );
      const pw = Math.min(r.w * 0.92, 50);
      const ph = 20;
      const px = r.x + (r.w - pw) * 0.5;
      const py = r.y + r.h * 0.62;
      drawCartoonPillButton(ctx, px, py, pw, ph, 10, '#5ce05e', '#29a834', GREEN_DEEP);
      ctx.font = `900 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawOutlinedText(ctx, '完成✓', px + pw * 0.5, py + ph * 0.5 + 0.5, '#ffffff', GREEN_DEEP, 2.5);
    }

    for (const c of sm.covers) {
      if (this.grip?.source === sm.index && this.grip.uids.includes(sm.coins[c.startIndex]?.uid)) continue;
      if (c.type === 1) {
        const covEndIdx = Math.min(COINS_PER_SLOT_CAPACITY - 1, c.startIndex + Math.max(1, c.coinsCount) - 1);
        const topCoin = this.getCoinPos(sm.index, c.startIndex);
        const endCoin = this.getCoinPos(sm.index, covEndIdx);
        const cy0 = Math.min(r.y - 4, topCoin.y - topCoin.size * 0.54);
        const isAllCovered = sm.coins.length <= covEndIdx + 1;
        const maxBot = isAllCovered
          ? Math.min(r.y + r.h - 2, endCoin.y + endCoin.size * 0.44)
          : Math.min(r.y + r.h * 0.5, endCoin.y + endCoin.size * 0.08);
        const ch = Math.max(46, maxBot - cy0);
        if (this.table) {
          this.enamel.curtain(
            this.layout as EnamelLayout,
            sm.index,
            isAllCovered ? r.h : ch,
            c.targetTier,
            c.stage,
          );
          continue;
        }

        ctx.save();
        rrPath(ctx, r.x + 1, cy0, r.w - 2, ch, 8);
        const cg = ctx.createLinearGradient(r.x, cy0, r.x, cy0 + ch);
        cg.addColorStop(0, '#c9344c');
        cg.addColorStop(1, '#8c1b30');
        ctx.fillStyle = cg;
        ctx.fill();
        ctx.strokeStyle = INK_DARK;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
        this.drawSpriteFit('obs_curtain_tassel', r.x + r.w * 0.5, cy0 + ch * 0.34, r.w * 0.48, ch * 0.48);
        const pw = r.w * 0.9;
        const ph = 17;
        const px = r.x + (r.w - pw) * 0.5;
        const py = cy0 + ch - ph - 4;
        rrPath(ctx, px, py, pw, ph, 8.5);
        ctx.fillStyle = CREAM_BG;
        ctx.fill();
        ctx.strokeStyle = INK_DARK;
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.fillStyle = INK_DARK;
        ctx.font = `900 10px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`T${c.targetTier}×${c.stage}`, px + pw * 0.5, py + ph * 0.5 + 0.5);
      } else if (c.type === 2) {
        ctx.save();
        ctx.strokeStyle = '#60748a';
        ctx.lineWidth = 4.5;
        for (let b = 1; b <= 3; b++) {
          const bx = r.x + (r.w * b) / 4;
          ctx.beginPath();
          ctx.moveTo(bx, r.y + 4);
          ctx.lineTo(bx, r.y + r.h - 4);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (this.grip?.hover === sm.index) return;
    if (sm.slotTag) {
      const pw = Math.min(r.w * 0.78, 40);
      const ph = 16;
      const px = r.x + (r.w - pw) * 0.5;
      const py = r.y + r.h - ph - 3;
      rrPath(ctx, px, py, pw, ph, 8);
      ctx.fillStyle = '#3688d6';
      ctx.fill();
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 10px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`限${sm.slotTag.coinTier}`, px + pw * 0.5, py + ph * 0.5 + 0.5);
    }

    if (this.table) {
      if (this.lastSnap && !sm.slotTag && !this.grip)
        this.enamel.stackBadge(this.layout as EnamelLayout, this.lastSnap, sm, this.validTargetSlots.has(sm.index));
      return;
    }
    // Compact 10/10 full-stack micro-badge seated neatly INSIDE the bottom slot rim (ZERO collision with row below!)
    if (
      sm.coins.length === COINS_PER_SLOT_CAPACITY &&
      (sm.state === SlotState.Opened || sm.state === SlotState.RentOpened)
    ) {
      const pw = 32;
      const ph = 12;
      const px = r.x + (r.w - pw) * 0.5;
      const py = r.y + r.h - 13;
      rrPath(ctx, px, py, pw, ph, 6);
      ctx.fillStyle = CREAM_BG;
      ctx.fill();
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = INK_DARK;
      ctx.font = `900 8.2px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('10/10', px + pw * 0.5, py + ph * 0.5 + 0.4);
    }
  }

  private drawUnlockAnims(): void {
    const ctx = this.ctx;
    for (const ua of this.unlockAnims) {
      if (this.table) {
        this.table.cover(ua.slotIndex, ua.kind, 0, Math.min(1, ua.t));
        continue;
      }
      const r = this.layout.slotRects[ua.slotIndex];
      if (!r) continue;
      const u = Math.min(1, ua.t);
      const ease = easeOutCubic(u);
      const alpha = 1 - u * u;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(r.x + r.w * 0.5, r.y + r.h * 0.5 - ease * 46);
      ctx.rotate(ease * 0.38);
      ctx.scale(1 + ease * 0.14, 1 - ease * 0.14);
      this.draw9Slice(ua.lidKey, -r.w * 0.5, -r.h * 0.5, r.w, r.h, 28, 32, 11);
      if (ua.hadLock) {
        this.drawSpriteFit('icon_padlock', 0, -ease * 34, r.w * 0.64, r.w * 0.7, -ease * 0.65);
      }
      ctx.restore();
    }
  }

  private drawMesh(
    type: CoinType,
    tier: number,
    stage: number,
    slot: number,
    index: number,
    front: boolean,
    sx = 1,
    sy = 1,
    offsetX = 0,
    offsetY = 0,
    lift = 0,
    turn = 0,
    glide = 0,
    reveal = 0,
    impact = 0,
  ) {
    const table = this.table!;
    const L = this.layout as EnamelLayout;
    const anchor = seatPoint(slot, index);
    // Ease legacy effect offsets onto a plane through the actual groove.
    // Resting coins are placed directly at their physical centres.
    let point = anchor;
    if (offsetX || offsetY) {
      const base = project(L, anchor);
      point = unproject(L, base.x + offsetX, base.y + offsetY, anchor.z);
    }
    if (front && table.paintShade) {
      const contact = project(L, point);
      this.enamel.shadow(
        table.shade,
        contact.x + this.shakeX,
        contact.y + this.shakeY,
        contact.size,
        Math.max(lift * 0.56, glide),
      );
    }
    if (this.intro > 0) {
      const t = Math.min(
        1,
        Math.max(0, (0.5 - this.intro - (slot % 5) * 0.031 - Math.floor(slot / 5) * 0.029 - index * 0.006) / 0.25),
      );
      const spring = 1 - easeOutBack(t, 1.38);
      point.z += spring * 0.69;
      point.y += spring * 0.12;
      turn += spring * 0.23;
    }
    const settle = Math.sin((1 - impact) * Math.PI * 2.55) * impact;
    point.z += lift * LIFT_HEIGHT + glide * 0.95 + reveal * 0.61 - settle * 0.052;
    table.batch.put(
      type,
      tier,
      stage,
      point,
      DIAMETER * sx,
      DIAMETER * sy,
      front,
      turn + glide * 0.68 - reveal * 0.49 + settle * 0.097,
      COIN_TILT - lift * LIFT_ANGLE - reveal * 0.29 + settle * 0.062,
      reveal * 0.21 - settle * 0.054,
      lift * 0.66 + reveal * 0.91 + impact * 0.29,
    );
    if (!table.paintHud || stage <= 0) return;
    const { x, y, size } = project(L, point);
    if (type === CoinType.Frozen) this.drawSpriteFit('obs_ice', x, y, size, size, 0, 0.74);
    if (stage > 0 && type === CoinType.Tied && front) {
      const c = this.ctx;
      c.save();
      for (const k of stage > 1 ? [-1, 1] : [1]) {
        c.beginPath();
        c.moveTo(x - size * 0.44, y - size * 0.16 * k);
        c.lineTo(x + size * 0.44, y + size * 0.16 * k);
        c.strokeStyle = '#643210';
        c.lineWidth = 6;
        c.stroke();
        c.strokeStyle = '#e9b765';
        c.lineWidth = 3;
        c.stroke();
      }
      c.restore();
    }
  }

  private drawFlight3D(fc: FlyingCoinAnim) {
    const table = this.table!,
      L = this.layout as EnamelLayout;
    if (fc.delay > 0 && fc.fromDeal) return;
    const start = fc.grab
      ? unproject(L, fc.grab.x, fc.grab.y, fc.grab.z)
      : fc.source
        ? seatPoint(fc.source.slot, fc.source.index)
        : unproject(L, fc.fromX, fc.fromY, 0.45);
    const end = seatPoint(fc.targetSlot, fc.targetIdx);
    const u = fc.delay > 0 ? 0 : Math.min(1, Math.max(0, fc.t));
    const ease = u * u * (3 - 2 * u);
    const a = Math.sin(u * Math.PI);
    const lift = fc.startLift * (1 - ease);
    const height = fc.grab
      ? Math.max(fc.returning ? 0.39 : 0.16, 1.14 - start.z * 0.72)
      : 1.16 + Math.min(0.59, Math.hypot(end.x - start.x, end.y - start.y) * 0.15);
    const path = (t: number) => {
      const g = t * t * (3 - 2 * t);
      return {
        x: start.x + (end.x - start.x) * g,
        y: start.y + (end.y - start.y) * g,
        z: start.z + (end.z - start.z) * g + Math.sin(t * Math.PI) * height + fc.startLift * (1 - g) * LIFT_HEIGHT,
      };
    };
    const point = path(u);
    const contact = project(L, { ...point, z: start.z + (end.z - start.z) * ease });
    const dir = end.x >= start.x ? 1 : -1;
    const turn = fc.grab
      ? fc.grab.turn * (1 - ease) + dir * a * (fc.returning ? 0.48 : 0.32)
      : dir * (fc.fromDeal ? 2 * Math.PI * ease : 1.39 * a);
    const w = DIAMETER * (fc.startScale + (1 - fc.startScale) * ease);
    this.enamel.shadow(table.shade, contact.x, contact.y, contact.size, Math.max(a, lift * 0.56));
    if (fc.grab && u > 0 && u < 0.86 && fc.announce) {
      const p = project(L, point);
      this.fx.trail(p.x, p.y, p.size);
    }
    if (!fc.fromDeal && !fc.grab && u > 0 && u < 0.92) {
      this.enamel.trail(table.shade, u, (t) => project(L, path(t)));
    }
    table.batch.put(
      fc.type,
      fc.tier,
      fc.stage,
      point,
      w,
      w,
      true,
      turn,
      fc.grab ? COIN_TILT + ((fc.grab.tilt ?? COIN_TILT - LIFT_ANGLE) - COIN_TILT) * (1 - ease) - a * 0.12
        : COIN_TILT - a * 0.46 - lift * LIFT_ANGLE,
      fc.grab ? fc.grab.spin * (1 - ease) + dir * 0.135 * a : dir * a * 0.24,
      (1 - a) * lift * 0.66 + a * 0.33,
    );
  }

  private drawFlyingCoins(_st: Render2DState): void {
    const ctx = this.ctx;
    for (const fc of this.flyingCoins) {
      if (this.table) {
        this.drawFlight3D(fc);
        continue;
      }
      if (fc.delay > 0) continue;
      const u = Math.max(0, Math.min(1, fc.t));
      const ease = easeInOutCubic(u);
      const x = fc.fromX + (fc.toX - fc.fromX) * ease;
      const arc = Math.sin(u * Math.PI) * fc.arcH;
      const y = fc.fromY + (fc.toY - fc.fromY) * ease - arc;
      const r = this.layout.slotRects[fc.targetSlot];
      const baseSize = r ? r.w * 0.945 : 52;
      const sc = fc.startScale + (1 - fc.startScale) * easeOutCubic(u) + Math.sin(u * Math.PI) * 0.16;
      // Subtle dynamic banking tilt along travel direction
      const bank = Math.max(-0.22, Math.min(0.22, (fc.toX - fc.fromX) * 0.0009)) * Math.sin(u * Math.PI);
      const showNum = !(fc.type === CoinType.Hidden && fc.stage > 0) && fc.type !== CoinType.Rainbow;

      // Ground projection shadow under flying coin for genuine 2.5D altitude readability!
      ctx.save();
      const shadowScale = Math.max(0.45, 1 - arc / 130);
      ctx.beginPath();
      ctx.ellipse(
        x,
        y + arc * 0.72 + baseSize * 0.36,
        baseSize * 0.38 * shadowScale,
        baseSize * 0.12 * shadowScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = `rgba(116, 74, 44, ${(0.18 * shadowScale).toFixed(3)})`;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(bank);
      this.drawUprightCoin(fc.type, fc.tier, fc.stage, 0, 0, baseSize, sc, sc, showNum);
      ctx.restore();
    }
  }

  /**
   * TRUE 3-LAYER NESTED PHYSICAL 2.5D "发币" PLUNGER BUTTON:
   *   Layer 1: `deal_base`       (back golden bezel + inner cream slope + recessed dark-green socket well)
   *   Layer 2: `deal_cap`        (sized strictly inside socket width, clipped cleanly at front inner rim!)
   *   Layer 3: `deal_base_front` (extracted front cream lip + golden front rim wrapping OVER the plunger's base!)
   * Pressing down physically plunges the emerald cap BEHIND the front golden bezel collar!
   */
  private drawSplitDealButton(clock: number, alpha = 1): void {
    const L = this.layout;
    const ctx = this.ctx;
    const bx = L.dealCx - L.dealW * 0.5;
    const by = L.dealCy - L.dealH * 0.5;

    ctx.save();
    if (alpha < 1) ctx.globalAlpha *= alpha;

    // Layer 1: Full stationary golden housing & recessed socket well
    this.drawSprite('deal_base', bx, by, L.dealW, L.dealH);

    // Layer 2: Snug plump emerald plunger cap hugging the inner golden collar walls tightly (ZERO bathtub side gaps!)
    const sockW = L.dealW * (DEAL_SOCKET_NORM.x1 - DEAL_SOCKET_NORM.x0);
    const capW = Math.min(L.dealW * 0.9, sockW * 1.08);
    const capH = capW * (CASINO_2D_DIMS.deal_cap[1] / CASINO_2D_DIMS.deal_cap[0]);
    const sockBotY = by + L.dealH * DEAL_SOCKET_NORM.y1;

    const idleBreath = this.dealHeld ? 0 : Math.sin(clock * 2.8) * 1.2;
    const pressTravelPx = L.dealH * 0.22;
    const pressShift = this.dealPressPos * pressTravelPx;

    // Stand tall & proud above the snug golden rim when up; sink cleanly behind golden front collar when pressed!
    const capTopUp = sockBotY - capH - L.dealH * 0.025;
    const capCenterX = bx + L.dealW * ((DEAL_SOCKET_NORM.x0 + DEAL_SOCKET_NORM.x1) * 0.5);
    const capCenterY = capTopUp + capH * 0.5 + pressShift + idleBreath;

    // Pure uniform motion (ZERO non-uniform horizontal/vertical squish on "发币" lettering!)
    const capScale = 1 - Math.max(0, this.dealPressPos) * 0.014;

    // Clip bottom strictly behind front lip so plunged cap NEVER pokes below the golden front rim!
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by - capH, L.dealW, sockBotY + L.dealH * 0.04 - (by - capH));
    ctx.clip();

    ctx.save();
    ctx.translate(capCenterX, capCenterY);
    ctx.scale(capScale, capScale);
    this.drawSprite('deal_cap', -capW * 0.5, -capH * 0.5, capW, capH);

    if (this.dealBurstFlash > 0.02) {
      ctx.globalAlpha *= this.dealBurstFlash * 0.34;
      rrPath(ctx, -capW * 0.46, -capH * 0.44, capW * 0.92, capH * 0.7, 14);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();

    // Layer 3: Extracted front cream bezel & golden front collar wrapping CLEANLY IN FRONT OF the plunger!
    this.drawSprite('deal_base_front', bx, by, L.dealW, L.dealH);

    ctx.restore();
  }

  private drawTopHud(st: Render2DState, interactive: boolean): void {
    const ctx = this.ctx;
    const L = this.layout;
    const { snap } = st;
    const isCal = snap.mode === GameMode.CalendarSingle;
    const padX = Math.max(16, this.safe.left + 16);
    const btnD = 40;

    // Top-left utility: [Settings Gear] + CLEAN 13px breathing gap + [Star Coin + Gold Pill] (ZERO collision!)
    this.drawSpriteFit('btn_gear', padX + btnD * 0.5, L.topY + btnD * 0.5, btnD, btnD);
    if (interactive) this.addHit('open_drawer', padX, L.topY, btnD, btnD);

    const starD = 36;
    const starCx = padX + btnD + 13 + starD * 0.5;
    const pillX = starCx - 4;
    const pillW = 82;
    const pillH = 29;
    const pillY = L.topY + (btnD - pillH) * 0.5;
    this.drawCleanCapsule(pillX, pillY, pillW, pillH);
    const starSc = 1 + Math.sin(this.goldPop * Math.PI) * 0.22;
    this.drawSpriteFit('icon_star_coin', starCx, L.topY + btnD * 0.5, starD * starSc, starD * starSc);
    ctx.save();
    ctx.fillStyle = INK_DARK;
    ctx.font = `900 15.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(this.displayGold)), pillX + pillW * 0.58, pillY + pillH * 0.5 + 0.8);
    ctx.restore();

    // Top-right utility: [Hint Lightbulb] + CLEAN 12px gap + [Sound Toggle]
    const soundX = L.W - padX - btnD;
    this.drawSpriteFit(
      st.muted ? 'btn_sound_off' : 'btn_sound_on',
      soundX + btnD * 0.5,
      L.topY + btnD * 0.5,
      btnD,
      btnD,
    );
    if (interactive) this.addHit('btn_mute', soundX, L.topY, btnD, btnD);

    const hintX = soundX - btnD - 12;
    this.drawSpriteFit('btn_hint', hintX + btnD * 0.5, L.topY + btnD * 0.5, btnD, btnD);
    if (interactive) this.addHit('btn_hint', hintX, L.topY, btnD, btnD);

    // === Scheme-C Symmetrical Centered Header Group with Dual Horizontal 9-Slice Adaptation ===
    // Anchored harmoniously right above the 3×5 tray (ZERO desert gap above tray, ZERO crowding against top bar!)
    const levelTxt = isCal ? `赛题#${snap.calendarIndex}` : `第${snap.playerLevel}关`;
    const cx = L.W * 0.5;
    const ribH = 40;
    const plaqueH = 30;
    const minRibY = L.topY + btnD + 16;
    const idealRibY = L.trayY - plaqueH - ribH - 8;
    const ribY = Math.max(minRibY, idealRibY);

    // 1. Measure dynamic Goal Plaque content (all active goals in campaign, or timer/moves in calendar)
    const override = __GM_ENABLED__ ? this.preview?.goals : null;
    const goals = isCal ? [] : (override ?? snap.goals.slice(0, 1));
    const coinD = 20;
    const goalFontSz = 13.5;
    const itemGap = 11;
    let contentW = 0;
    const measuredGoals: Array<{ tier: number; txt: string; done: boolean; itemW: number }> = [];
    let calLabel = '';
    let calUrgent = false;

    ctx.save();
    if (isCal) {
      const isMoves = snap.calendarFailType === SingleLevelFailType.Moves;
      if (isMoves) {
        calLabel = `剩余 ${snap.movesLeft} 步`;
        calUrgent = snap.movesLeft <= 8;
      } else {
        const timeSec = Math.max(0, Math.ceil(snap.timeLeft));
        const mm = Math.floor(timeSec / 60);
        const ss = timeSec % 60;
        calLabel = `剩余 ${mm}:${String(ss).padStart(2, '0')}`;
        calUrgent = timeSec <= 25;
      }
      const { done, total } = calendarSets(snap.slots);
      calLabel += '   ·   收齐 ' + done + '/' + total + ' 组';
      ctx.font = `900 13.5px ${FONT}`;
      contentW = ctx.measureText(calLabel).width;
    } else if (goals.length > 0) {
      ctx.font = `900 ${goalFontSz}px ${FONT}`;
      for (let i = 0; i < goals.length; i++) {
        const g = goals[i];
        const rem = Math.max(0, g.remaining);
        const goal = override ? null : snap.goals[i];
        const txt = goal ? ` ${goal.currentCount}/${goal.targetCount}` : rem === 0 ? '✓' : `×${rem}`;
        const tw = ctx.measureText(txt).width;
        const itemW = coinD + 3 + tw;
        measuredGoals.push({ tier: g.coinTier, txt, done: rem === 0, itemW });
        contentW += itemW + (i > 0 ? itemGap : 0);
      }
    }
    ctx.font = `900 19px ${FONT}`;
    const lvlTextW = ctx.measureText(levelTxt).width;
    ctx.restore();

    const showPlaque = isCal || measuredGoals.length > 0;
    const maxPlaqueW = L.W - 76;
    const minPlaqueW = 98;
    const padPlaqueX = 15;
    const rawPlaqueW = contentW + padPlaqueX * 2;
    const plaqueW = showPlaque ? Math.max(minPlaqueW, Math.min(maxPlaqueW, rawPlaqueW)) : 0;
    const fitScale =
      showPlaque && rawPlaqueW > maxPlaqueW ? (maxPlaqueW - padPlaqueX * 2) / Math.max(1, contentW) : 1;

    // Coupled Golden Ribbon Center Body width expands smoothly in unison with Goal Plaque!
    const tailH = ribH * 1.16;
    const tailDims = CASINO_2D_DIMS.hud_ribbon_left_tail;
    const tailW = tailH * (tailDims[0] / tailDims[1]);
    const maxRibBodyW = Math.max(120, L.W - tailW * 1.65 - 20);
    const minRibBodyW = Math.max(124, lvlTextW + 44);
    const ribBodyW = Math.min(maxRibBodyW, Math.max(minRibBodyW, showPlaque ? plaqueW + 22 : minRibBodyW));

    const plaqueY = ribY + ribH - 7;
    this.goalPlaqueCx = cx;
    this.goalPlaqueCy = plaqueY + plaqueH * 0.5 + 1;

    // 2. Draw Hanging Cream Goal Plaque FIRST (tucked cleanly under golden ribbon bottom lip!)
    if (showPlaque) {
      const popSc = 1 + Math.sin(this.goalPop * Math.PI) * 0.11;
      ctx.save();
      ctx.translate(cx, plaqueY + plaqueH * 0.5);
      ctx.scale(popSc, popSc);
      this.draw9Slice('goal_plaque', -plaqueW * 0.5, -plaqueH * 0.5, plaqueW, plaqueH, 28, 22, 10);

      if (isCal) {
        ctx.fillStyle = calUrgent ? '#d92b3a' : INK_DARK;
        ctx.font = `900 13.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(calLabel, 0, 2);
      } else {
        ctx.scale(fitScale, fitScale);
        let curX = -contentW * 0.5;
        ctx.font = `900 ${goalFontSz}px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < measuredGoals.length; i++) {
          const mg = measuredGoals[i];
          const coinCx = curX + coinD * 0.5;
          this.drawUprightCoin(CoinType.Default, mg.tier, 0, coinCx, 1.5, coinD, 1, 1, true);
          ctx.fillStyle = mg.done ? GREEN_DEEP : INK_DARK;
          ctx.fillText(mg.txt, curX + coinD + 3, 2.2);
          curX += mg.itemW + itemGap;
        }
      }
      ctx.restore();
    }

    // 3. Draw 1:1 Native-Aspect Left & Right Notched Swallowtail Ribbon Ends (anchored cleanly to stretched body!)
    const tailOverlap = tailW * 0.34;
    const tailY = ribY + (ribH - tailH) * 0.5 + 4;
    this.drawSprite('hud_ribbon_left_tail', cx - ribBodyW * 0.5 - tailW + tailOverlap, tailY, tailW, tailH);
    this.drawSprite('hud_ribbon_right_tail', cx + ribBodyW * 0.5 - tailOverlap, tailY, tailW, tailH);

    // 4. Draw Horizontally 9-Sliced Golden Ribbon Center Body (ZERO corner distortion at ANY width!)
    this.draw9Slice('hud_ribbon_body', cx - ribBodyW * 0.5, ribY, ribBodyW, ribH, 26, 18, 10);

    // 5. Draw 1:1 Flat-Cel Golden Vector Crown + Crisp Outlined Stage Title!
    this.drawSpriteFit('icon_crown', cx, ribY - 4, 42, 33);
    ctx.save();
    ctx.font = `900 19px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawOutlinedText(ctx, levelTxt, cx, ribY + ribH * 0.5, '#ffffff', '#8c4514', 4.2, 1.2);
    ctx.restore();

    if (snap.activeBooster !== BoosterType.None) {
      const tipMap: Partial<Record<BoosterType, string>> = {
        [BoosterType.Hammer]: isCal ? '收齐前排同色币' : '点任意币槽敲碎该槽硬币',
        [BoosterType.FreeMove]: '自由移：点任意币再点目标槽',
        [BoosterType.Reverse]: '反转：点任意槽倒转硬币顺序',
        [BoosterType.RentSlot]: '租槽：点锁定槽开启60秒临时槽',
      };
      const tip = tipMap[snap.activeBooster] ?? '请选择目标槽位';
      const bw = Math.min(L.W - 36, 250);
      const bx = (L.W - bw) * 0.5;
      const by = L.trayY - 26;
      drawCartoonPillButton(ctx, bx, by, bw, 28, 14, '#5ce05e', '#29a834', GREEN_DEEP);
      ctx.font = `900 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawOutlinedText(ctx, tip, L.W * 0.5, by + 14.5, '#ffffff', GREEN_DEEP, 3);
    }
  }

  private drawBottomDock(st: Render2DState, interactive: boolean, L: LayoutMetrics): void {
    const ctx = this.ctx;
    const { snap } = st;
    const isCal = snap.mode === GameMode.CalendarSingle;

    if (isCal && st.cup) {
      this.enamel.cupDock(L, st, interactive);
      return;
    }
    if (isCal) {
      const bw = Math.min(138, (L.W - 88) * 0.48);
      const bh = 38;
      const by = L.dealCy - bh * 0.5;
      const lx = L.W * 0.5 - bw - 7;
      const rx = L.W * 0.5 + 7;

      if (this.table && this.prompt(snap)) {
        this.enamel.choice(lx, by, bw * 2 + 14, bh, this.prompt(snap) + '   ·   取消', true);
        if (interactive) this.addHit('booster', lx, by, bw * 2 + 14, bh, BoosterType.None);
      } else if (this.table) {
        this.enamel.choice(lx, by, bw, bh, '返回首页', false);
        this.enamel.choice(rx, by, bw, bh, `赛题  ${snap.calendarIndex}/${CALENDAR_LEVELS.length}`, true);
        if (interactive) {
          this.addHit('switch_main', lx, by, bw, bh);
          this.addHit('open_drawer_cal', rx, by, bw, bh);
        }
      } else {
        drawCartoonPillButton(ctx, lx, by, bw, bh, 17, '#fffaf0', '#efe0be', '#9e7438');
        ctx.fillStyle = INK_DARK;
        ctx.font = `900 13px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('返回首页', lx + bw * 0.5, by + bh * 0.5 + 0.5);
        if (interactive) this.addHit('switch_main', lx, by, bw, bh);

        drawCartoonPillButton(ctx, rx, by, bw, bh, 17, '#5eb4ff', '#2a7dd4', '#164d8c');
        ctx.font = `900 13px ${FONT}`;
        drawOutlinedText(
          ctx,
          `赛题 (${snap.calendarIndex}/${CALENDAR_LEVELS.length})`,
          rx + bw * 0.5,
          by + bh * 0.5 + 0.5,
          '#ffffff',
          '#164d8c',
          3,
        );
        if (interactive) this.addHit('open_drawer_cal', rx, by, bw, bh);
      }
    }

    if (this.table) {
      const types = toolsFor(snap.mode);
      for (let i = 0; i < types.length; i++) {
        const type = types[i],
          lift = this.boosterCardLift[i],
          press = Math.sin(this.toolPush[i] * Math.PI);
        const { x, y, s, hit } = toolSeat(L, i, lift, press);
        const count = snap.boosterCounts[type] ?? 0;
        if (!this.toolReason.has(type)) this.toolReason.set(type, boosterBlock(snap, type));
        const refill = snap.canRefill && st.videoStatus !== 'off';
        const disabled = !!this.toolReason.get(type) || (!count && snap.gold < boosterPrice(type) && !refill);
        this.table.hardware.key(type, x, y + this.table.dockShift, s, lift, press, disabled);
        if (this.table.paintHud) this.enamel.inventory(x, y, s, count, disabled);
        if (interactive) this.addHit('booster', hit.x, hit.y, hit.w, hit.h, type);
      }
      return;
    }
    const items: Array<{ type: BoosterType; card: Casino2DSpriteKey; icon: Casino2DSpriteKey; label: string }> =
      isCal
        ? [
            { type: BoosterType.Undo, card: 'card_gold', icon: 'icon_undo', label: '撤销' },
            { type: BoosterType.Reverse, card: 'card_teal', icon: 'icon_reverse', label: '反转' },
            { type: BoosterType.FreeMove, card: 'card_purple', icon: 'icon_freemove', label: '自由移' },
            { type: BoosterType.Hammer, card: 'card_red', icon: 'icon_hammer', label: '锤碎' },
            { type: BoosterType.Shuffle, card: 'card_blue', icon: 'icon_shuffle', label: '洗牌' },
          ]
        : [
            { type: BoosterType.Hammer, card: 'card_red', icon: 'icon_hammer', label: '锤碎' },
            { type: BoosterType.Shuffle, card: 'card_blue', icon: 'icon_shuffle', label: '洗牌' },
            { type: BoosterType.FreeMove, card: 'card_gold', icon: 'icon_freemove', label: '自由移' },
            { type: BoosterType.RentSlot, card: 'card_purple', icon: 'icon_rent', label: '租槽' },
            { type: BoosterType.Reverse, card: 'card_teal', icon: 'icon_reverse', label: '反转' },
          ];

    const cardS = L.dockCardSize;
    const gap = Math.min(13, Math.max(9, (L.W - 36 - items.length * cardS) / (items.length - 1)));
    const totalW = items.length * cardS + (items.length - 1) * gap;
    const startX = (L.W - totalW) * 0.5;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const count = snap.boosterCounts[it.type] ?? 0;
      const lift = this.boosterCardLift[i] ?? 0;
      const cx = startX + i * (cardS + gap);
      const cy = L.dockY - lift * 8.5;

      if (lift > 0.02) {
        ctx.save();
        ctx.globalAlpha *= lift;
        rrPath(ctx, cx - 5, cy - 5, cardS + 10, cardS + 10, 16);
        ctx.fillStyle = 'rgba(255, 224, 72, 0.72)';
        ctx.fill();
        ctx.restore();
      }

      // Scheme-C pure iconic colored booster cards (clean rounded-square frame + centered flat-cel icon + red count badge, ZERO noisy bottom micro-text!)
      this.drawSpriteFit(it.card, cx + cardS * 0.5, cy + cardS * 0.5, cardS, cardS, 0, count > 0 ? 1 : 0.62);
      const iconBob = lift > 0.1 ? Math.sin(st.clock * 10) * 2.5 * lift : 0;
      this.drawSpriteFit(
        it.icon,
        cx + cardS * 0.5,
        cy + cardS * 0.5 + iconBob,
        cardS * 0.66,
        cardS * 0.66,
        0,
        count > 0 ? 1 : 0.55,
      );

      const bSize = Math.max(22, Math.round(cardS * 0.35));
      const bx = cx + cardS - 3;
      const by = cy + 3;
      this.drawSpriteFit('badge_red_blank', bx, by, bSize, bSize);
      ctx.save();
      ctx.font = `900 ${Math.round(bSize * 0.54)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(count), bx, by + 0.5);
      ctx.restore();

      if (interactive) this.addHit('booster', cx, cy, cardS, cardS, it.type);
    }
  }

  private drawGuide(st: Render2DState, refresh: boolean) {
    const s = st.snap, l = this.layout;
    if (s.activeBooster || s.selectedSlot !== null || s.isNoMoreMoves || s.calendarStatus !== 'playing') return;
    const tutorial =
      s.mode === GameMode.MainCampaign && s.playerLevel === 1 && s.lastOpenedTier === 2 && !s.dealCountOnLevel &&
      s.slots[0].coins.length === 4 && s.slots[1].coins.length === 6 &&
      s.slots[0].coins[3].tier === s.slots[1].coins[5].tier;
    const hint = st.activeHint;
    const from = hint?.kind === 'move' ? hint.sourceSlot : tutorial ? 0 : -1;
    const to = hint?.kind === 'move' ? hint.targetSlot : tutorial ? 1 : -1;
    if (!s.slots[from]?.coins.length || !s.slots[to] || from === to) return;
    const anchor = (i: number) => {
      const n = s.slots[i].coins.length;
      if (!n) {
        const r = l.slotRects[i];
        return { x: r.x + r.w / 2, y: r.y + r.h * 0.5, size: r.w * 0.9 };
      }
      return this.table ? faceAnchor(l as EnamelLayout, i, n) : this.getCoinPos(i, n - 1);
    };
    const a = anchor(from), b = anchor(to);
    const curve = guideCurve(a, b, l.W, !s.slots[to].coins.length);
    if (refresh) paintGuide(this.ctx, curve);
    if (this.firstMoveGuide && this.table) {
      this.table.sparks.mesh.renderOrder = 1;
      shineGuide(this.table.sparks, curve, this.firstMoveGuide);
    }
    if (!refresh || !tutorial || from !== 0 || to !== 1) return;
    const r = l.slotRects[0], c = this.ctx;
    const size = Math.min(15, r.w * 0.215);
    const cx = (a.x + b.x) * 0.5, y = r.y + r.h - size * 1.06;
    c.save();
    c.font = '900 ' + size + 'px ' + FONT;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.strokeStyle = '#133a31';
    c.shadowColor = '#093b31'; c.shadowBlur = 3;
    c.fillStyle = '#fff3c8';
    c.fillText('拖到一起', cx, y);
    for (const side of [-1, 1]) this.enamel.sparkle(cx + side * size * 2.58, y - 1, size * 0.32);
    c.restore();
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      if (this.table && p.kind !== 'sprite') {
        this.table.sparks.put(
          p.x,
          p.y,
          p.kind === 'ring' ? -p.size : p.size * 0.86,
          p.rot,
          p.kind === 'star' ? '#fff8cd' : p.color,
          p.alpha,
        );
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'sprite' && p.spriteKey) {
        this.drawSpriteFit(p.spriteKey, p.x, p.y, p.size, p.size, p.rot);
      } else if (p.kind === 'star') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = INK_DARK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = k % 2 === 0 ? p.size * 1.3 : p.size * 0.52;
          const a = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = INK_DARK;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawOutcome(st: Render2DState, blend: number) {
    const s = st.snap,
      c = this.ctx,
      L = this.layout;
    const cal = s.mode === GameMode.CalendarSingle;
    const won = cal && s.calendarStatus === 'won';
    const time = s.calendarStatus === 'lost_time';
    const cup = cal ? st.cup : undefined;
    const next = cup && cup.round < 10;
    const exhausted = cal && !won && (cup ? cup.used : s.calendarRevived);
    const cfg = GAME_CONFIG.singleLevel;
    const stock = s.boosterCounts[BoosterType.RentSlot];
    const price = boosterPrice(BoosterType.RentSlot);
    const tool = s.canRentToContinue && stock > 0;
    const video = s.canRentToContinue && !tool && st.videoStatus !== 'off';
    const gold = s.canRentToContinue && !tool && s.gold >= price;
    const rescue = tool || video || gold;
    const duration = GAME_CONFIG.mechanics.rentSlot.rentDuration;
    const mx = L.W * 0.5,
      my = L.H * 0.5;
    const w = Math.min(L.W - 42, 320),
      h = video && gold ? 324 : won ? 292 : 268;
    const left = mx - w * 0.5 + 20,
      top = my - h * 0.5,
      inner = w - 40;
    c.save();
    c.fillStyle = 'rgba(4,24,28,' + 0.64 * blend + ')';
    c.fillRect(0, 0, L.W, L.H);
    const voting = !cal && st.canVote;
    const scale = Math.min(1, Math.max(0.25, (L.H - (voting ? 142 : 60)) / h)) * (0.84 + 0.16 * easeOutBack(blend, 1.65));
    c.globalAlpha = blend;
    c.translate(mx, my);
    c.scale(scale, scale);
    c.translate(-mx, -my);
    cabinet(c, mx - w * 0.5, top, w, h, false);
    const banner = Math.min(w - 36, 222);
    crest(c, mx, top + 3, banner, 46);
    if (won) {
      for (const side of [-1, 1]) {
        this.enamel.sparkle(mx + side * 76, top + 56, 6);
        this.enamel.sparkle(mx + side * 86, top + 63, 3);
      }
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    giltText(c, cal ? cup ? '锦标赛  ' + cup.round + '/10' : '赛题试玩' : '第 ' + s.playerLevel + ' 关',
      mx, top + 3, 19, FONT, banner * 0.69);
    c.fillStyle = INK_DARK;
    c.font = '900 26px ' + FONT;
    c.fillText(won ? next || !cup ? '一盘全收，漂亮！' : '十关全胜，太强了！' : !cal ? '差一点就拿下了！' : time ? '时间到' : s.movesLeft ? '这盘没有空位了' : '步数用完了', mx, top + 59, inner);
    c.font = '700 14px ' + FONT;
    c.fillStyle = '#80512a';
    c.fillText(
      won
        ? st.dayResult
        : rescue
          ? video && st.videoStatus === 'error' ? '广告暂时无法播放'
            : video && st.videoStatus === 'cancelled' ? '广告未播完，请重试'
            : '保留当前盘面，借用一个空槽 ' + duration + ' 秒'
        : !cal
          ? '从本关最近的检查点重新开始'
          : cup ? cup.error || (exhausted ? '今日挑战结束，成绩已保留' : !hasCalendarMove(s.slots) ? '没有可走的步了，看广告可重开本关' : '看广告可重开本关或续命，二选一') : '试玩模式不计入排名',
      mx,
      top + 92,
      inner,
    );
    if (!won) {
      c.font = '900 12px ' + FONT;
      c.fillStyle = '#176449';
      c.fillText(cup ? '已闯过 ' + (cup.round - 1) + ' 关，继续加油！' :
        st.energy === undefined || cal ? '找准顺序，下次更稳！' : '重试或续关消耗 1 点体力 · 剩余 ' + st.energy, mx, top + 112, inner);
    }
    if (won) c.fillText(cup ? cup.error || (cup.data?.me && cup.data.me.cleared >= cup.round
      ? '当前第 ' + cup.data.me.rank + ' 名  ·  已过 ' + cup.round + ' 关' : '正在核对成绩…') : '试玩完成', mx, top + 116, inner);
    const primary = won ? next ? '继续第 ' + (cup!.round + 1) + ' 关' : '查看排行榜'
      : !cal ? '从检查点重试' : time ? '再加 ' + cfg.additionalTime + ' 秒' : '再加 ' + cfg.additionalMovesCount + ' 步';
    const button = (label: string, id: string, x: number, y: number, bw: number, bh: number, accent = false) => {
      this.enamel.choice(x, y, bw, bh, label, accent);
      if (blend > 0.87) this.addHit(id, mx + (x - mx) * scale, my + (y - my) * scale, bw * scale, bh * scale);
    };
    if (voting) {
      const y = top + h + 16;
      const bw = Math.floor((w - 126) / 2);
      this.enamel.key(mx - w / 2, y, w, 48, 14, true);
      c.font = '700 14px ' + FONT;
      c.fillStyle = '#fff1cb';
      c.fillText(st.vote ? '谢谢评价！' : '这关感觉如何？', mx - w / 2 + 57, y + 24, 101);
      for (const [i, value] of (['easy','hard'] as const).entries()) {
        const x = mx + w / 2 - 8 - bw - (1 - i) * (bw + 5);
        this.enamel.choice(x, y + 5, bw, 36, i ? '很难' : '简单', st.vote === value);
        if (blend > 0.87) this.addHit('rate_' + value, mx + (x - mx) * scale, my + (y - my) * scale, bw * scale, 46 * scale);
      }
    }
    if (cup) {
      const half = (inner - 10) * 0.5;
      const failed = !won && !exhausted;
      const stuck = failed && !hasCalendarMove(s.slots);
      const action = cup.busy ? '正在同步…' : won ? primary : exhausted ? '查看排行榜' :
        stuck ? '看广告重开本关' : '看广告续命  +5 步';
      button(action, won && next ? 'cal_next' : !failed ? 'cup_board' :
        stuck ? 'cup_restart' : 'cup_revive', left, top + h - 143, inner, 50, true);
      const restart = failed && !stuck;
      if (next && won || failed) {
        button(restart ? '广告重开' : '排行榜', restart ? 'cup_restart' : 'cup_board', left, top + h - 76, half, 46);
        button('返回首页', 'go_lobby', left + half + 10, top + h - 76, half, 46);
      } else {
        button('返回首页', 'go_lobby', left, top + h - 76, inner, 46);
      }
      c.restore();
      return;
    }
    if (rescue) {
      if (tool) button('使用租槽  ·  剩余 ' + stock + ' 次', 'rescue_tool', left, top + 123, inner, 52, true);
      if (video) button(st.videoStatus === 'playing' ? '广告加载中' : '看完广告借槽 ' + duration + ' 秒',
        'rescue_video', left, top + 123, inner, 52, true);
      if (gold) button(price + ' 金币借槽', 'rescue_gold', left, top + (video ? 186 : 123), inner, video ? 44 : 52, !video);
    } else {
      button(primary, won ? 'cal_next' : !cal || exhausted ? 'btn_checkpoint_retry' : 'cal_revive',
        left, top + h - 145, inner, 52, true);
    }
    if (cal || rescue) {
      const half = (inner - 10) * 0.5;
      button(exhausted ? '返回首页' : cal ? '重新挑战' : '重试',
        exhausted ? 'open_drawer_cal' : 'btn_restart', left, top + h - 74, half, 46);
      button('返回首页', 'go_lobby', left + half + 10, top + h - 74, half, 46);
    } else button('返回首页', 'go_lobby', left, top + 194, inner, 46);
    c.restore();
  }

  private drawToast(toast: ToastBanner, st: Render2DState): void {
    const ctx = this.ctx;
    const L = this.layout;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, toast.alpha));
    const anchor = toast.slot === undefined ? null : L.slotRects[toast.slot];
    if (anchor && toast.slot !== undefined) {
      // A queued cue can be replaced or hidden. Sound only its first visible frame.
      if (this.lastPraise !== toast) {
        this.lastPraise = toast;
        this.onPraise?.(toast.slot);
      }
      // One brief glint at the move, with no persistent cover over the coins.
      const t = Math.min(1, toast.age / 0.95);
      const size = Math.min(20, L.W * 0.052);
      ctx.font = '900 ' + size + 'px ' + FONT;
      const half = Math.min(L.W * 0.215, ctx.measureText(toast.text).width * 0.5) + 13;
      const x = Math.max(half + 4, Math.min(L.W - half - 4, anchor.x + anchor.w / 2));
      const y = anchor.y + anchor.h * (0.4 - 0.53 * Math.sqrt(t));
      ctx.translate(x, y);
      const pop = 1 - 0.3 * Math.exp(-13 * t) * Math.cos(16 * t);
      ctx.scale(pop, pop);
      ctx.shadowColor = '#15352b';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#173f32';
      ctx.fillText(toast.text, 0, 1.8, half * 2 - 26);
      ctx.shadowBlur = ctx.shadowOffsetY = 0;
      ctx.fillStyle = toast.color;
      ctx.fillText(toast.text, 0, 0, half * 2 - 26);
      this.enamel.sparkle(half - 6, -5, 5 * Math.sin(Math.PI * t));
      this.enamel.sparkle(-half + 6, 1, 4 * Math.sin(Math.PI * t));
      ctx.restore();
      return;
    }
    // On short screens reuse a non-interactive plaque, never the front row
    // or the deal button. In the cup the progress strip can host any cue.
    const cup = !!st.cup && st.snap.mode === GameMode.CalendarSingle;
    const edge = L.trayY + L.trayH;
    const short = L.dealCy - L.dealH * 0.55 - edge < (toast.subText ? 68 : 52);
    const compact = !!this.table && (cup || short);
    const face = compact && !cup ? goalSeat(L, st.snap, null) : null;
    const tw = compact ? (cup ? Math.min(375, L.W * 0.88) : L.W * 0.91) : Math.min(L.W - 48, 286);
    const th = compact ? (cup ? Math.min(54, L.dockY - edge - 4) : Math.max(42, face!.size + 2)) : toast.subText ? 54 : 38;
    const tx = (L.W - tw) * 0.5;
    const ty = compact ? (cup ? L.dealCy : face!.y) - th * 0.5 :
      this.table ? edge + 4 - (toast.yOff + 10) : L.trayY + 18 + toast.yOff;
    this.enamel.key(tx, ty, tw, th, 16, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = toast.color;
    ctx.font = `900 15px ${FONT}`;
    ctx.fillText(toast.text, L.W * 0.5, ty + th * 0.5 + (toast.subText ? -8 : 0.5), tw - 16);
    if (toast.subText) {
      ctx.fillStyle = '#fff3d6';
      ctx.font = `700 13.5px ${FONT}`;
      ctx.fillText(toast.subText, L.W * 0.5, ty + th * 0.5 + 9, tw - 16);
    }
    ctx.restore();
  }
}
