// Platform abstraction wrapping pxui's browser / WeChat / Douyin platform layer.
// Enforces a sleek mobile-first 9:19 portrait phone stage on desktop monitors (and full-bleed on mobile & WeChat).
import { createPlatform, type PxPlatform, type PxPointerEvent } from 'pxui/platform/index.js';

export const G: any = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
export const HAS_DOM: boolean =
  typeof document !== 'undefined' &&
  typeof document.createElement === 'function' &&
  typeof wx === 'undefined' &&
  typeof tt === 'undefined';

// Embedded phone browsers expose the DOM, yet share the GPU budget of
// mobile mini games. Leave desktop supersampling and mouse input alone.
export const TOUCH_WEB = HAS_DOM && typeof navigator !== 'undefined' &&
  (navigator.maxTouchPoints > 0 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

export type VibeLevel = 'light' | 'medium' | 'heavy';

export interface SafeArea {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Platform {
  readonly raw: PxPlatform;
  readonly name: 'browser' | 'wx' | 'tt';
  readonly canvas: HTMLCanvasElement;
  width(): number;
  height(): number;
  dpr(): number;
  now(): number;
  raf(cb: (t: number) => void): number;
  onResize(fn: (w: number, h: number, dpr: number) => void): void;
  onPointer(fn: (type: 'down' | 'move' | 'up' | 'cancel', pt: PxPointerEvent) => void): void;
  onKey(fn: (type: 'down' | 'up', code: string) => void): void;
  vibrate(level: VibeLevel): void;
  safeArea(): SafeArea;
  readStore(key: string): string | null;
  writeStore(key: string, val: string): void;
}

export function makeCanvas(w: number, h: number): any {
  let c: any;
  const mini =
    typeof tt !== 'undefined' && tt?.createCanvas ? tt : typeof wx !== 'undefined' && wx?.createCanvas ? wx : null;
  if (mini && G.canvas) c = mini.createCanvas();
  else if (typeof document !== 'undefined' && document.createElement) c = document.createElement('canvas');
  else if (typeof OffscreenCanvas !== 'undefined') c = new OffscreenCanvas(w, h);
  else throw new Error('No 2D canvas factory available');
  c.width = w;
  c.height = h;
  return c;
}

export const VIBE = { on: true };
let lastVibe = -Infinity;

export function initPlatform(): Platform {
  const raw = createPlatform();
  const canvas = raw.createCanvas();
  const mini = raw.name === 'wx' ? wx : raw.name === 'tt' ? tt : null;

  let cssW = raw.canvasSize().w;
  let cssH = raw.canvasSize().h;
  let scale = 1;

  const fitPortraitStage = () => {
    if (!HAS_DOM || typeof window === 'undefined' || !canvas.style) {
      const sz = raw.canvasSize();
      cssW = sz.w;
      cssH = sz.h;
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    // A half-pixel CSS transform resamples the entire canvas on odd stage widths.
    const centered = (space: number) => Math.round(space * dpr * 0.5) / dpr;
    canvas.style.position = 'fixed';
    canvas.style.transform = 'none';
    canvas.style.imageRendering = 'auto';

    scale = 1;
    if (vw > vh * 0.64 || vh < 568 || vw < 320) {
      const targetH = Math.max(568, Math.min(vh - 20, 920));
      const targetW = Math.max(320, Math.min(vw - 24, Math.min(448, Math.round(targetH * 0.485))));
      cssW = targetW;
      cssH = targetH;
      scale = Math.max(0.01, Math.min(1, (vw - 12) / cssW, (vh - 12) / cssH));
      canvas.style.left = `${centered(vw - cssW * scale)}px`;
      canvas.style.top = `${centered(vh - cssH * scale)}px`;
      canvas.style.borderRadius = '28px';
      canvas.style.boxShadow =
        '0 24px 72px rgba(7, 18, 15, 0.56), 0 0 0 3px rgba(214, 178, 108, 0.72), 0 0 0 6px rgba(24, 48, 42, 0.85)';
    } else {
      cssW = vw;
      cssH = vh;
      canvas.style.left = '0';
      canvas.style.top = '0';
      canvas.style.borderRadius = '0';
      canvas.style.boxShadow = 'none';
    }
    canvas.style.width = `${cssW * scale}px`;
    canvas.style.height = `${cssH * scale}px`;
  };

  fitPortraitStage();

  let cachedSafe: SafeArea | null = null;

  const plat: Platform = {
    raw,
    name: raw.name,
    canvas,
    width: () => cssW,
    height: () => cssH,
    dpr: () => raw.dpr(),
    now: () => raw.now(),
    raf: (cb) => raw.raf(cb),
    onResize: (fn) => {
      raw.onResize(() => {
        cachedSafe = null;
        fitPortraitStage();
        fn(cssW, cssH, raw.dpr());
      });
    },
    onPointer: (fn) => {
      raw.onPointer((ev) => {
        if (HAS_DOM && ev.type === 'down' && ev.raw?.target === canvas) {
          // Keep receiving the matching release when the mouse leaves the portrait canvas.
          try {
            canvas.setPointerCapture?.(ev.id);
          } catch {
            /* cancelled before capture */
          }
        }
        fn(ev.type, scale === 1 ? ev : { ...ev, x: ev.x / scale, y: ev.y / scale });
        return true;
      });
      if (HAS_DOM) {
        canvas.addEventListener('lostpointercapture', (e) =>
          fn('cancel', { type: 'cancel', id: e.pointerId, x: 0, y: 0, raw: e }),
        );
      }
    },
    onKey: (fn) => {
      if (HAS_DOM && typeof window !== 'undefined') {
        window.addEventListener('keydown', (e) => {
          if (!e.repeat) fn('down', e.code);
        });
        window.addEventListener('keyup', (e) => fn('up', e.code));
      }
    },
    vibrate: (level: VibeLevel) => {
      if (!VIBE.on) return;
      try {
        // Multiple mechanics may break in a single resolution wave.
        const now = raw.now();
        if (now - lastVibe < (mini ? 70 : 35)) return;
        lastVibe = now;
        if (mini?.vibrateShort) {
          mini.vibrateShort({ type: level });
          return;
        }
        const nav: any = G.navigator;
        if (nav && typeof nav.vibrate === 'function') {
          nav.vibrate(level === 'heavy' ? 45 : level === 'medium' ? 22 : 12);
        }
      } catch {
        /* ignore */
      }
    },
    safeArea: () => {
      if (cachedSafe) return cachedSafe;
      const sa = raw.safeArea();
      // The mini-game capsule extends below the status bar on some phones.
      let capsuleBottom = 0;
      if (mini?.getMenuButtonBoundingClientRect) {
        try {
          const box = mini.getMenuButtonBoundingClientRect();
          if (box?.bottom > 0 && box.bottom < cssH * 0.25) capsuleBottom = box.bottom;
        } catch {
          /* retain the reported safe area */
        }
      }
      cachedSafe = {
        top: Math.max(capsuleBottom, sa.top || 0),
        bottom: sa.bottom || 0,
        left: sa.left || 0,
        right: sa.right || 0,
      };
      return cachedSafe;
    },
    readStore: (key: string) => {
      try {
        const v = raw.storage.get(key);
        if (v === null || v === undefined) return null;
        return typeof v === 'string' ? v : JSON.stringify(v);
      } catch {
        return null;
      }
    },
    writeStore: (key: string, val: string) => {
      try {
        raw.storage.set(key, val);
      } catch {
        /* ignore */
      }
    },
  };

  return plat;
}
