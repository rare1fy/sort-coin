declare const __FREE_MAIN__: boolean;
declare const __DEV__: boolean;
declare const __GM_ENABLED__: boolean;
declare const __BUILD__: string;
declare const GameGlobal: any;
declare const wx: any;
declare const tt: any;

declare module 'pxui/platform/index.js' {
  export interface PxPointerEvent {
    type: 'down' | 'move' | 'up' | 'cancel';
    id: number;
    x: number;
    y: number;
    raw?: any;
  }
  export interface PxPlatform {
    name: 'browser' | 'wx' | 'tt';
    readonly canvas: HTMLCanvasElement;
    createCanvas(): HTMLCanvasElement;
    dpr(): number;
    canvasSize(): { w: number; h: number };
    safeArea(): { top: number; right: number; bottom: number; left: number };
    now(): number;
    raf(cb: (t: number) => void): number;
    onPointer(fn: (ev: PxPointerEvent) => boolean | void): void;
    onResize(fn: () => void): void;
    storage: { get(k: string): any; set(k: string, v: any): void };
  }
  export function createPlatform(opts?: any): PxPlatform;
}
