// 《里维埃拉筹码社 · Riviera Vintage Club》 Physically Based Editorial Material Bank:
// Engineered directly from Filament PBR, Real-Time Rendering 4th Ed, How to Render & Color and Light:
// - True Sobel Tangent-Space Normal Maps + Micro-Roughness Storytelling Maps (ZERO blurry bumpMap plastic!)
// - Filament Charlie Cloth Sheen on Matte Pine-Green Wool Baize + Pressed Double-Stitch Seam Trench
// - Desaturated Aged European Honey-Oak & Oiled Walnut with Pore Normal/Roughness Variation (ZERO bright orange plastic!)
// - 14 Authentic Satin-Brushed Anisotropic Minted Metals (ZERO clearcoat over raw metal + dark-trough 108-ridge reeding!)
// - Phenolic Bakelite Dual-Specular Clearcoat on the Round 3D Deal Button ("发币")
// - Smooth Gaussian Contact Shadow Maps (replacing hard-edged flat alpha rectangles!)

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeCanvas } from '../../platform/index';

export interface BakePart {
  geo: THREE.BufferGeometry;
  color: number;
  ao?: [number, number, number, number];
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

export interface TierPalette {
  tier: number;
  name: string;
  metalHex: number;       // Satin minted metal body (calibrated for high-contrast HDRI!)
  rimHex: number;         // Raised milled outer rim (no clipping to pure white!)
  faceCenter: string;     // Inner brushed metal light field
  faceEdge: string;       // Inner brushed metal darker patina edge
  numFill: string;        // Deep etched/oxidized recessed numeral
  numShadow: string;      // Crisp warm bevel catchlight along numeral edge
  rimStroke: string;      // Raised beaded collar tone
  roughness: number;      // Satin-brushed metal (0.23..0.30 = real bullion!)
  metalness: number;      // 0.90..0.96 = genuine conductor!
}

// 14 Authoritative Riviera Antique-Modern Minted Metals (calibrated to Concept D's rich, grounded museum patina!)
export const TIER_PALETTES: TierPalette[] = [
  { tier: 1,  name: '古铜币', metalHex: 0xa65e3b, rimHex: 0xc27b56, faceCenter: '#b86d48', faceEdge: '#6e3418', numFill: '#3b1607', numShadow: '#dfa888', rimStroke: '#d49a79', roughness: 0.27, metalness: 0.92 },
  { tier: 2,  name: '锡银币', metalHex: 0x9ea5ae, rimHex: 0xbec5ce, faceCenter: '#b6bdc7', faceEdge: '#676e78', numFill: '#292e36', numShadow: '#e2e8f0', rimStroke: '#d2d8e0', roughness: 0.25, metalness: 0.93 },
  { tier: 3,  name: '古金币', metalHex: 0xbd943a, rimHex: 0xd9b664, faceCenter: '#cca44b', faceEdge: '#7a5916', numFill: '#402c05', numShadow: '#edd38f', rimStroke: '#e3c678', roughness: 0.24, metalness: 0.95 },
  { tier: 4,  name: '法蓝币', metalHex: 0x3b5c96, rimHex: 0x6284bf, faceCenter: '#4b6fab', faceEdge: '#1e3563', numFill: '#0e1b3b', numShadow: '#93b1e0', rimStroke: '#84a3d6', roughness: 0.26, metalness: 0.88 },
  { tier: 5,  name: '橄榄币', metalHex: 0x73874f, rimHex: 0x98ad72, faceCenter: '#879c62', faceEdge: '#445429', numFill: '#1f2a10', numShadow: '#bed49c', rimStroke: '#b2c791', roughness: 0.27, metalness: 0.88 },
  { tier: 6,  name: '梅紫币', metalHex: 0x8d7490, rimHex: 0xb39ab6, faceCenter: '#a188a4', faceEdge: '#543f57', numFill: '#291a2c', numShadow: '#d1bfd4', rimStroke: '#c4b0c7', roughness: 0.26, metalness: 0.89 },
  { tier: 7,  name: '烟粉金', metalHex: 0xb87870, rimHex: 0xd69d96, faceCenter: '#c98b83', faceEdge: '#784039', numFill: '#3d1612', numShadow: '#ebc4bf', rimStroke: '#e0b5af', roughness: 0.25, metalness: 0.90 },
  { tier: 8,  name: '酒红币', metalHex: 0x9c4545, rimHex: 0xc77171, faceCenter: '#b05656', faceEdge: '#611d1d', numFill: '#300a0a', numShadow: '#e0a2a2', rimStroke: '#d69494', roughness: 0.26, metalness: 0.89 },
  { tier: 9,  name: '孔雀青', metalHex: 0x37827d, rimHex: 0x64b0ab, faceCenter: '#499691', faceEdge: '#1a4f4b', numFill: '#0a2624', numShadow: '#99cfcc', rimStroke: '#8cc4c1', roughness: 0.25, metalness: 0.90 },
  { tier: 10, name: '琥珀铜', metalHex: 0xb57b32, rimHex: 0xd6a45e, faceCenter: '#c78f44', faceEdge: '#704410', numFill: '#381e04', numShadow: '#e8c48e', rimStroke: '#deb981', roughness: 0.25, metalness: 0.92 },
  { tier: 11, name: '青灰钢', metalHex: 0x567d96, rimHex: 0x82aac4, faceCenter: '#6b93ad', faceEdge: '#2c4a5e', numFill: '#122433', numShadow: '#b0d0e3', rimStroke: '#a2c4d9', roughness: 0.25, metalness: 0.91 },
  { tier: 12, name: '烟熏铜', metalHex: 0x856244, rimHex: 0xad8b6c, faceCenter: '#997555', faceEdge: '#4d341c', numFill: '#241609', numShadow: '#cfb59b', rimStroke: '#c4a88d', roughness: 0.28, metalness: 0.90 },
  { tier: 13, name: '铂银币', metalHex: 0xb8bec7, rimHex: 0xd8dee6, faceCenter: '#cdd3dc', faceEdge: '#77818f', numFill: '#202833', numShadow: '#f0f4f8', rimStroke: '#dfe5ed', roughness: 0.22, metalness: 0.95 },
  { tier: 14, name: '皇家金', metalHex: 0xc99d2e, rimHex: 0xe6c46a, faceCenter: '#dbb34f', faceEdge: '#85600a', numFill: '#3d2801', numShadow: '#f2dea2', rimStroke: '#ebd38f', roughness: 0.21, metalness: 0.96 },
];

export function getTierPalette(tier: number): TierPalette {
  const idx = ((Math.max(1, tier) - 1) % TIER_PALETTES.length + TIER_PALETTES.length) % TIER_PALETTES.length;
  return TIER_PALETTES[idx];
}

/**
 * Converts a grayscale heightfield canvas into a crisp Linear Tangent-Space Normal Map via 3×3 Sobel kernel.
 * Replaces blurry dFdx/dFdy bumpMap with physically accurate micro-bevels (RTR4 Ch.3 & Filament Ch.7).
 */
function heightCanvasToNormalTexture(
  srcCanvas: HTMLCanvasElement,
  strength = 2.4,
  wrap = false,
): THREE.CanvasTexture {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const srcCtx = srcCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = makeCanvas(w, h);
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    let sx = x;
    let sy = y;
    if (wrap) {
      sx = ((x % w) + w) % w;
      sy = ((y % h) + h) % h;
    } else {
      sx = Math.max(0, Math.min(w - 1, x));
      sy = Math.max(0, Math.min(h - 1, y));
    }
    return src[(sy * w + sx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t  = sample(x,     y - 1);
      const tr = sample(x + 1, y - 1);
      const l  = sample(x - 1, y);
      const r  = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b  = sample(x,     y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny =  dy * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx]     = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  // Data texture: MUST stay Linear (NoColorSpace)! (RTR4 Ch.2 & Filament Ch.3)
  tex.colorSpace = THREE.NoColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.anisotropy = 8;
  return tex;
}

function occludeColor(out: THREE.Color, base: THREE.Color, ao: number): THREE.Color {
  const k = Math.max(0.45, Math.min(1.06, ao));
  const dark = Math.max(0, 1 - k);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  hsl.l = Math.max(0.02, Math.min(0.98, hsl.l * k));
  hsl.s = Math.min(1, hsl.s + dark * 0.08);
  out.setHSL(hsl.h, hsl.s, hsl.l);
  return out;
}

export function bakeAndMerge(parts: BakePart[]): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();
  const baseC = new THREE.Color();
  const col = new THREE.Color();

  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }

    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    baseC.setHex(p.color);
    for (let i = 0; i < pos.count; i++) {
      let ao = 1;
      if (p.ao) {
        const [yMin, yMax, aoMin, aoMax] = p.ao;
        const t = yMax > yMin ? Math.max(0, Math.min(1, (pos.getY(i) - yMin) / (yMax - yMin))) : 1;
        ao = aoMin + (aoMax - aoMin) * t;
      }
      occludeColor(col, baseC, ao);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    tmpP.set(...(p.pos ?? [0, 0, 0]));
    tmpE.set(...(p.rot ?? [0, 0, 0]));
    tmpQ.setFromEuler(tmpE);
    tmpS.set(...(p.scale ?? [1, 1, 1]));
    tmpM.compose(tmpP, tmpQ, tmpS);
    g.applyMatrix4(tmpM);
    list.push(g);
  }

  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!merged) throw new Error('bakeAndMerge failed');
  return merged;
}

/**
 * Generates Smooth Gaussian Procedural Contact Shadow Decals (Penumbra: dark core at contact, silky soft outer edge!)
 * Eliminates the flat hard-edged dark rectangles (How to Render Ch.2 & Color and Light Ch.1).
 */
function createSoftShadowTexture(shape: 'rect' | 'circle'): THREE.CanvasTexture {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  if (shape === 'circle') {
    const g = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.14, s * 0.5, s * 0.5, s * 0.5);
    g.addColorStop(0.0, 'rgba(5, 16, 10, 0.78)');
    g.addColorStop(0.45, 'rgba(6, 18, 12, 0.58)');
    g.addColorStop(0.75, 'rgba(7, 20, 13, 0.22)');
    g.addColorStop(1.0, 'rgba(7, 20, 13, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  } else {
    // Layered soft rounded-rect contact shadow (tight crisp inner core + feathered outer penumbra)
    const drawRounded = (pad: number, r: number, alpha: number) => {
      const x = pad;
      const y = pad;
      const w = s - pad * 2;
      const h = s - pad * 2;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
      ctx.fillStyle = `rgba(5, 16, 10, ${alpha})`;
      ctx.fill();
    };
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const pad = 10 + t * 28;
      const rad = 26 - t * 10;
      const alpha = 0.035 + t * t * 0.075;
      drawRounded(pad, Math.max(8, rad), alpha);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Matte Vintage Pine-Green Parlor Wool Baize Mat (Albedo + Woven Tangent Normal + Pressed Seam Groove!)
 * Includes Concept D's subtle upper-left parlor window light dapple & recessed stitched trench.
 */
function createRivieraStitchedMatMaps(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 1024;
  const h = 1536;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;

  const hc = makeCanvas(512, 768);
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 768);

  // Rich matte pine-green wool felt with gentle directional sunlit warmth (upper-left -> deeper velvet bottom-right)
  const bg = ctx.createRadialGradient(w * 0.34, h * 0.30, 60, w * 0.54, h * 0.56, h * 0.72);
  bg.addColorStop(0.0, '#2e664b');
  bg.addColorStop(0.45, '#21503a');
  bg.addColorStop(0.82, '#183d2c');
  bg.addColorStop(1.0, '#123022');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal French parlor window sunbeam dapple (Concept D's unmistakable atmosphere!)
  ctx.save();
  const beam = ctx.createLinearGradient(0, h * 0.05, w * 0.92, h * 0.55);
  beam.addColorStop(0.0, 'rgba(255, 240, 200, 0.0)');
  beam.addColorStop(0.28, 'rgba(255, 240, 200, 0.065)');
  beam.addColorStop(0.44, 'rgba(255, 240, 200, 0.015)');
  beam.addColorStop(0.56, 'rgba(255, 240, 200, 0.055)');
  beam.addColorStop(0.76, 'rgba(255, 240, 200, 0.0)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Tactile woven wool-felt micro-grain in both Albedo and Heightfield -> crisp tactile wool normal map!
  let seed = 42197;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 30000; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const bright = rnd() > 0.5;
    ctx.fillStyle = bright ? 'rgba(235,230,208,0.032)' : 'rgba(4,16,9,0.058)';
    ctx.fillRect(x, y, 2.2, 2.0);
    if (i < 16000) {
      hctx.fillStyle = bright ? '#989898' : '#686868';
      hctx.fillRect(x * 0.5, y * 0.5, 1.5, 1.5);
    }
  }

  const pad = 34;
  const rad = 42;
  const drawRoundRect = (g: CanvasRenderingContext2D, x: number, y: number, rw: number, rh: number, r: number) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + rw, y, x + rw, y + rh, r);
    g.arcTo(x + rw, y + rh, x, y + rh, r);
    g.arcTo(x, y + rh, x, y, r);
    g.arcTo(x, y, x + rw, y, r);
    g.closePath();
  };

  // Recessed pressed seam groove around the wool perimeter (How to Render Ch.5 seam rule!)
  drawRoundRect(ctx, pad, pad, w - pad * 2, h - pad * 2, rad);
  ctx.strokeStyle = 'rgba(6, 20, 13, 0.52)';
  ctx.lineWidth = 8.0;
  ctx.stroke();

  drawRoundRect(hctx, pad * 0.5, pad * 0.5, 512 - pad, 768 - pad, rad * 0.5);
  hctx.strokeStyle = '#363636';
  hctx.lineWidth = 4.0;
  hctx.stroke();

  drawRoundRect(ctx, pad + 14, pad + 14, w - (pad + 14) * 2, h - (pad + 14) * 2, rad - 10);
  ctx.strokeStyle = 'rgba(6, 20, 13, 0.34)';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Warm cream-linen double-stitching sitting inside the recessed seam groove
  ctx.save();
  ctx.setLineDash([12, 9]);
  ctx.lineCap = 'round';
  drawRoundRect(ctx, pad, pad, w - pad * 2, h - pad * 2, rad);
  ctx.strokeStyle = 'rgba(228, 218, 188, 0.72)';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  drawRoundRect(ctx, pad + 14, pad + 14, w - (pad + 14) * 2, h - (pad + 14) * 2, rad - 10);
  ctx.strokeStyle = 'rgba(222, 212, 184, 0.36)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();

  // Raised stitch threads in height map so light subtly glints off the stitches!
  hctx.save();
  hctx.setLineDash([6, 4.5]);
  hctx.lineCap = 'round';
  drawRoundRect(hctx, pad * 0.5, pad * 0.5, 512 - pad, 768 - pad, rad * 0.5);
  hctx.strokeStyle = '#d4d4d4';
  hctx.lineWidth = 1.6;
  hctx.stroke();
  hctx.restore();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hc, 1.35, false);
  return { map, normalMap };
}

/**
 * Aged European Honey-Oak & Oiled Walnut Texture Set (Albedo + Tangent Normal + Micro-Roughness Map):
 * Desaturated natural oiled wood calibrated strictly inside PBR safe Albedo range (sRGB 50..185) — ZERO plastic orange!
 */
function createEuropeanOakMaps(variant: 'light' | 'medium' | 'dark'): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const s = 512;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d')!;

  const hc = makeCanvas(s, s);
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#868686';
  hctx.fillRect(0, 0, s, s);

  const rc = makeCanvas(s, s);
  const rctx = rc.getContext('2d')!;
  // Base roughness values (multiplied by material roughness = 1.0): oiled wood sits ~0.48..0.78
  rctx.fillStyle = variant === 'light' ? '#929292' : variant === 'medium' ? '#a2a2a2' : '#b2b2b2';
  rctx.fillRect(0, 0, s, s);

  // Calibrated Concept D warm European oak / walnut tones (refined, rich, zero neon orange!)
  const base = variant === 'light' ? '#a67142' : variant === 'medium' ? '#7d4f2b' : '#462a16';
  const streak = variant === 'light' ? 'rgba(68, 36, 12, 0.20)' : variant === 'medium' ? 'rgba(42, 20, 6, 0.24)' : 'rgba(18, 8, 2, 0.30)';
  const highlight = variant === 'light' ? 'rgba(222, 186, 140, 0.12)' : variant === 'medium' ? 'rgba(195, 152, 108, 0.09)' : 'rgba(140, 98, 66, 0.07)';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, s, s);

  let seed = variant === 'light' ? 3101 : variant === 'medium' ? 6203 : 9307;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Organic longitudinal European oak cathedral grain bands
  for (let i = 0; i < 185; i++) {
    const x = rnd() * s;
    const w = 1.2 + rnd() * 6.8;
    const isDark = rnd() > 0.36;
    const wave1 = (rnd() - 0.5) * 16;
    const wave2 = (rnd() - 0.5) * 16;
    const endOff = (rnd() - 0.5) * 6;

    const strokeBand = (g: CanvasRenderingContext2D, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + wave1, s * 0.33, x + wave2, s * 0.66, x + endOff, s);
      g.lineTo(x + w, s);
      g.bezierCurveTo(x + w + wave2, s * 0.66, x + w + wave1, s * 0.33, x + w, 0);
      g.closePath();
      g.fill();
    };

    strokeBand(ctx, isDark ? streak : highlight);
    strokeBand(hctx, isDark ? 'rgba(84,84,84,0.34)' : 'rgba(168,168,168,0.24)');
    // Dark latewood grain rings are slightly more matte/porous than buffed earlywood!
    strokeBand(rctx, isDark ? 'rgba(196,196,196,0.35)' : 'rgba(118,118,118,0.28)');
  }

  // Fine recessed oak open-pore fleck stipples (tactile wood realism!)
  for (let i = 0; i < 2800; i++) {
    const px = rnd() * s;
    const py = rnd() * s;
    const ph = 5 + rnd() * 14;
    ctx.fillStyle = 'rgba(30, 15, 5, 0.13)';
    ctx.fillRect(px, py, 1.3, ph);
    hctx.fillStyle = '#484848';
    hctx.fillRect(px, py, 1.2, ph);
    rctx.fillStyle = '#d4d4d4';
    rctx.fillRect(px, py, 1.3, ph);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hc, 1.55, true);

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  return { map, normalMap, roughnessMap };
}

/**
 * Generates Paired Albedo-AO + Tangent-Space Normal + Micro-Roughness Maps for the 108-Ridge Milled Coin Edge!
 * Darkened crevice troughs between ridges ensure EVERY coin in a 10-coin stack separates crisply without clipping white!
 */
function createCoinReedingMaps(): {
  aoTintMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 64;
  const ac = makeCanvas(w, h);
  const actx = ac.getContext('2d')!;
  const hc = makeCanvas(w, h);
  const hctx = hc.getContext('2d')!;
  const rc = makeCanvas(w, h);
  const rctx = rc.getContext('2d')!;

  const ridges = 108;
  const step = w / ridges;
  for (let i = 0; i < ridges; i++) {
    const x = i * step;

    // Heightfield of sharp milled coin teeth
    const hg = hctx.createLinearGradient(x, 0, x + step, 0);
    hg.addColorStop(0.0, '#181818');
    hg.addColorStop(0.32, '#f2f2f2');
    hg.addColorStop(0.68, '#dedede');
    hg.addColorStop(1.0, '#181818');
    hctx.fillStyle = hg;
    hctx.fillRect(x, 0, step + 0.5, h);

    // Subtle cavity patina darkening in ridge troughs (multiplied with rim color)
    const ag = actx.createLinearGradient(x, 0, x + step, 0);
    ag.addColorStop(0.0, '#8d8d8d');
    ag.addColorStop(0.35, '#ffffff');
    ag.addColorStop(0.65, '#f0f0f0');
    ag.addColorStop(1.0, '#8d8d8d');
    actx.fillStyle = ag;
    actx.fillRect(x, 0, step + 0.5, h);

    // Troughs rougher (0.48), ridge crowns burnished (0.20)
    const rg = rctx.createLinearGradient(x, 0, x + step, 0);
    rg.addColorStop(0.0, '#8a8a8a');
    rg.addColorStop(0.35, '#363636');
    rg.addColorStop(0.65, '#3c3c3c');
    rg.addColorStop(1.0, '#8a8a8a');
    rctx.fillStyle = rg;
    rctx.fillRect(x, 0, step + 0.5, h);
  }

  // Subtle top & bottom chamfer darkening so stacked adjacent coins have crisp contact separation!
  const edgeAo = actx.createLinearGradient(0, 0, 0, h);
  edgeAo.addColorStop(0.0, 'rgba(0,0,0,0.42)');
  edgeAo.addColorStop(0.16, 'rgba(0,0,0,0.0)');
  edgeAo.addColorStop(0.84, 'rgba(0,0,0,0.0)');
  edgeAo.addColorStop(1.0, 'rgba(0,0,0,0.42)');
  actx.fillStyle = edgeAo;
  actx.fillRect(0, 0, w, h);

  const aoTintMap = new THREE.CanvasTexture(ac);
  aoTintMap.colorSpace = THREE.SRGBColorSpace;
  aoTintMap.wrapS = THREE.RepeatWrapping;
  aoTintMap.wrapT = THREE.ClampToEdgeWrapping;
  aoTintMap.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hc, 2.2, true);
  normalMap.wrapT = THREE.ClampToEdgeWrapping;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = 8;

  return { aoTintMap, normalMap, roughnessMap };
}

/** Fine Brushed Antique Brass Normal Map (subtle linear satin brush marks!) */
function createBrushedMetalNormalMap(): THREE.CanvasTexture {
  const s = 256;
  const hc = makeCanvas(s, s);
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, s, s);
  let seed = 8817;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 620; i++) {
    const y = rnd() * s;
    const v = 104 + Math.floor(rnd() * 48);
    hctx.fillStyle = `rgb(${v},${v},${v})`;
    hctx.fillRect(0, y, s, 1);
  }
  return heightCanvasToNormalTexture(hc, 0.75, true);
}

/** Clean hollow rim-only slot highlight frame (keeps deeply nested metallic coin faces 100% pure & un-tinted!) */
function createGlowTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  // Soft glowing inner-wall perimeter halo (transparent center so coin faces stay crisp!)
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 10;
  ctx.shadowColor = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = 14;
  ctx.strokeRect(8, 8, s - 16, s - 16);
  ctx.strokeRect(8, 8, s - 16, s - 16);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an Authentic Minted European Club Metal Coin Face Trio (Albedo + Tangent Normal + Micro-Roughness):
 * - Satin radially-brushed metallic field with concentric lathe micro-grooves
 * - Raised outer rim collar, recessed oxidized inner channel, 36 minted pearls, and engraved serif numeral
 * - Real micro-roughness contrast: recessed stamp/grooves matte-oxidized (0.52) vs burnished rim (0.18)!
 */
function createMetallicCoinFaceMaps(
  tier: number,
  variant: 'default' | 'hidden' | 'rainbow',
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const s = 256;
  const cx = s * 0.5;
  const cy = s * 0.5;

  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d')!;
  const hc = makeCanvas(s, s);
  const hctx = hc.getContext('2d')!;
  const rc = makeCanvas(s, s);
  const rctx = rc.getContext('2d')!;

  // Base heightfield & roughnessfield
  hctx.fillStyle = '#848484';
  hctx.fillRect(0, 0, s, s);
  rctx.fillStyle = '#4e4e4e'; // ~0.30 brushed satin field
  rctx.fillRect(0, 0, s, s);

  // Fine concentric lathe-brushed height & roughness variation
  for (let r = 24; r < 96; r += 3) {
    hctx.strokeStyle = r % 6 === 0 ? 'rgba(148,148,148,0.45)' : 'rgba(116,116,116,0.45)';
    hctx.lineWidth = 1.2;
    hctx.beginPath();
    hctx.arc(cx, cy, r, 0, Math.PI * 2);
    hctx.stroke();

    rctx.strokeStyle = r % 6 === 0 ? 'rgba(66,66,66,0.5)' : 'rgba(92,92,92,0.5)';
    rctx.lineWidth = 1.2;
    rctx.beginPath();
    rctx.arc(cx, cy, r, 0, Math.PI * 2);
    rctx.stroke();
  }

  // Raised outer minted rim lip in height & burnished smoother in roughness
  hctx.strokeStyle = '#f8f8f8';
  hctx.lineWidth = 15;
  hctx.beginPath();
  hctx.arc(cx, cy, 115, 0, Math.PI * 2);
  hctx.stroke();

  rctx.strokeStyle = '#303030'; // burnished outer rim ~0.19
  rctx.lineWidth = 15;
  rctx.beginPath();
  rctx.arc(cx, cy, 115, 0, Math.PI * 2);
  rctx.stroke();

  // Deep recessed oxidized inner groove ring
  hctx.strokeStyle = '#242424';
  hctx.lineWidth = 7;
  hctx.beginPath();
  hctx.arc(cx, cy, 100, 0, Math.PI * 2);
  hctx.stroke();

  rctx.strokeStyle = '#8e8e8e'; // rougher oxidized trench ~0.56
  rctx.lineWidth = 7;
  rctx.beginPath();
  rctx.arc(cx, cy, 100, 0, Math.PI * 2);
  rctx.stroke();

  const pal = getTierPalette(tier);

  if (variant === 'hidden') {
    const bg = ctx.createRadialGradient(cx - 22, cy - 26, 12, cx, cy, 124);
    bg.addColorStop(0, '#626973');
    bg.addColorStop(0.65, '#434850');
    bg.addColorStop(1, '#282c34');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, 125, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#9aa1ab';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 109, 0, Math.PI * 2);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 116px Georgia, "Times New Roman", "MintRounded", serif';
    ctx.fillStyle = '#e4dccb';
    ctx.fillText('?', cx, cy + 5);

    hctx.textAlign = 'center';
    hctx.textBaseline = 'middle';
    hctx.font = '700 116px Georgia, "Times New Roman", "MintRounded", serif';
    hctx.fillStyle = '#e8e8e8';
    hctx.fillText('?', cx, cy + 5);
  } else if (variant === 'rainbow') {
    // Refined Mother-of-Pearl & Champagne-Gold Iridescent Club Wild Token
    const cg = ctx.createConicGradient(-Math.PI * 0.35, cx, cy);
    cg.addColorStop(0, '#d68a82');
    cg.addColorStop(0.20, '#dbbe70');
    cg.addColorStop(0.40, '#82b58f');
    cg.addColorStop(0.60, '#72a7c2');
    cg.addColorStop(0.80, '#a88ebc');
    cg.addColorStop(1, '#d68a82');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, 125, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ebdcba';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();

    const drawStar = (g: CanvasRenderingContext2D) => {
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8 - Math.PI / 2;
        const r = i % 2 === 0 ? 58 : 24;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
    };
    drawStar(ctx);
    ctx.fillStyle = '#faf3e0';
    ctx.fill();
    ctx.strokeStyle = '#6e4e16';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    drawStar(hctx);
    hctx.fillStyle = '#ebebeb';
    hctx.fill();
  } else {
    // Authentic Satin-Brushed Minted Metal Field (subtle patina gradient toward recessed rim!)
    const bg = ctx.createRadialGradient(cx - 24, cy - 28, 12, cx, cy, 122);
    bg.addColorStop(0.0, pal.faceCenter);
    bg.addColorStop(0.72, pal.faceCenter);
    bg.addColorStop(1.0, pal.faceEdge);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, 125, 0, Math.PI * 2);
    ctx.fill();

    // Subtle radial brushed metallic patina marks
    ctx.strokeStyle = 'rgba(255,250,235,0.06)';
    ctx.lineWidth = 1;
    for (let r = 30; r < 90; r += 6) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Oxidized dark inner recess trench (authentic struck-coin cavity darkening!)
    ctx.strokeStyle = 'rgba(14, 8, 4, 0.44)';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 100, 0, Math.PI * 2);
    ctx.stroke();

    // Raised burnished outer collar ring
    ctx.strokeStyle = pal.rimStroke;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 109, 0, Math.PI * 2);
    ctx.stroke();

    // Delicate European coin rim beads (36 fine minted pearls with real tangent-space normal relief!)
    ctx.fillStyle = pal.rimStroke;
    hctx.fillStyle = '#e8e8e8';
    rctx.fillStyle = '#2c2c2c';
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const bx = cx + Math.cos(a) * 90;
      const by = cy + Math.sin(a) * 90;
      ctx.beginPath();
      ctx.arc(bx, by, 2.1, 0, Math.PI * 2);
      ctx.fill();
      hctx.beginPath();
      hctx.arc(bx, by, 2.2, 0, Math.PI * 2);
      hctx.fill();
      rctx.beginPath();
      rctx.arc(bx, by, 2.1, 0, Math.PI * 2);
      rctx.fill();
    }

    // Crisp stamped editorial serif numeral (real etched indentation in Normal & Roughness maps!)
    const txt = String(tier);
    const fontSize = txt.length >= 2 ? 94 : 124;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${fontSize}px Georgia, "Songti SC", "MintRounded", serif`;

    // Subtle warm bevel catchlight along bottom-right edge of recessed stamp
    ctx.fillStyle = pal.numShadow;
    ctx.fillText(txt, cx + 1.8, cy + 4.4);

    // Deep oxidized stamped metallic numeral core
    ctx.fillStyle = pal.numFill;
    ctx.fillText(txt, cx, cy + 2);

    // Physical recessed bevel stamp in Heightfield -> Tangent Normal Map + rougher oxidized recess!
    hctx.textAlign = 'center';
    hctx.textBaseline = 'middle';
    hctx.font = `700 ${fontSize}px Georgia, "Songti SC", "MintRounded", serif`;
    hctx.fillStyle = '#1c1c1c';
    hctx.fillText(txt, cx, cy + 2);

    rctx.textAlign = 'center';
    rctx.textBaseline = 'middle';
    rctx.font = `700 ${fontSize}px Georgia, "Songti SC", "MintRounded", serif`;
    rctx.fillStyle = '#929292'; // matte etched recess (~0.57)
    rctx.fillText(txt, cx, cy + 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hc, 2.1, false);

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = 8;

  return { map, normalMap, roughnessMap };
}

/**
 * Circular Top-Face Maps for Concept D's Iconic Round Matte-Satin Pine-Emerald Bakelite 3D Deal Button ("发币"):
 * Includes subtle pressed emboss normal relief around the antique gold coins & cream "发币" lettering!
 */
function createRoundBakeliteDealFaceMaps(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const s = 512;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d')!;
  const hc = makeCanvas(s, s);
  const hctx = hc.getContext('2d')!;

  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, s, s);

  // Deep rich forest-pine vintage Bakelite dome face (sRGB calibrated, velvety deep green!)
  const g = ctx.createRadialGradient(cx - 58, cy - 78, 22, cx, cy, s * 0.52);
  g.addColorStop(0.0, '#377354');
  g.addColorStop(0.55, '#24573c');
  g.addColorStop(1.0, '#163a27');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  // Subtle concentric engraved gold-ivory parlor hairline groove near perimeter
  ctx.strokeStyle = 'rgba(232, 218, 178, 0.28)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.435, 0, Math.PI * 2);
  ctx.stroke();

  hctx.strokeStyle = '#484848';
  hctx.lineWidth = 5;
  hctx.beginPath();
  hctx.arc(cx, cy, s * 0.435, 0, Math.PI * 2);
  hctx.stroke();

  // Two sculpted antique-gold embossed mini coins perched above "发币"
  const drawAntiqueMiniCoin = (mx: number, my: number, r: number) => {
    ctx.save();
    ctx.translate(mx, my);
    ctx.fillStyle = 'rgba(8, 22, 14, 0.44)';
    ctx.beginPath();
    ctx.arc(3, 6, r + 2, 0, Math.PI * 2);
    ctx.fill();

    const cg = ctx.createLinearGradient(-r, -r, r, r);
    cg.addColorStop(0, '#f0d88c');
    cg.addColorStop(0.5, '#c9a142');
    cg.addColorStop(1, '#856016');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#543a08';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(252, 240, 200, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    hctx.fillStyle = '#dcdcdc';
    hctx.beginPath();
    hctx.arc(mx, my, r, 0, Math.PI * 2);
    hctx.fill();
  };

  drawAntiqueMiniCoin(cx + 28, cy - 92, 34);
  drawAntiqueMiniCoin(cx - 24, cy - 82, 34);

  // Crisp editorial cream-ivory "发币" lettering with physical gentle recessed relief
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 116px "MintRounded", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = 'rgba(8, 24, 15, 0.55)';
  ctx.fillText('发币', cx + 2, cy + 52);

  ctx.fillStyle = '#f2e8d0';
  ctx.fillText('发币', cx, cy + 45);

  hctx.textAlign = 'center';
  hctx.textBaseline = 'middle';
  hctx.font = '800 116px "MintRounded", "PingFang SC", "Microsoft YaHei", sans-serif';
  hctx.fillStyle = '#c8c8c8';
  hctx.fillText('发币', cx, cy + 45);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hc, 1.35, false);
  return { map, normalMap };
}

export interface MintMaterialBank {
  parlorTableWood: THREE.MeshStandardMaterial;
  baizeFelt: THREE.MeshPhysicalMaterial;
  oakLight: THREE.MeshStandardMaterial;
  oakMedium: THREE.MeshStandardMaterial;
  oakDark: THREE.MeshStandardMaterial;
  ivoryMarquetry: THREE.MeshStandardMaterial;
  grooveRib: THREE.MeshStandardMaterial;
  slotLockedLid: THREE.MeshStandardMaterial;
  brassAntique: THREE.MeshStandardMaterial;
  brassBright: THREE.MeshStandardMaterial;
  dealHousingCream: THREE.MeshPhysicalMaterial;
  dealCapSide: THREE.MeshPhysicalMaterial;
  dealCapTop: THREE.MeshPhysicalMaterial;
  bakedVertex: THREE.MeshStandardMaterial;
  iceFrost: THREE.MeshPhysicalMaterial;
  ropeMat: THREE.MeshStandardMaterial;
  curtainMat: THREE.MeshPhysicalMaterial;
  cageBar: THREE.MeshStandardMaterial;
  softShadowRect: THREE.CanvasTexture;
  softShadowCircle: THREE.CanvasTexture;
  glowTex: THREE.CanvasTexture;
  getCoinRimMat: (tier: number, variant: 'default' | 'hidden' | 'rainbow') => THREE.MeshPhysicalMaterial;
  getCoinFaceMat: (tier: number, variant: 'default' | 'hidden' | 'rainbow') => THREE.MeshPhysicalMaterial;
}

export function createMintMaterials(): MintMaterialBank {
  const baizeMaps = createRivieraStitchedMatMaps();
  const oakLightMaps = createEuropeanOakMaps('light');
  const oakMedMaps = createEuropeanOakMaps('medium');
  const oakDarkMaps = createEuropeanOakMaps('dark');
  const reedingMaps = createCoinReedingMaps();
  const brushedBrassNorm = createBrushedMetalNormalMap();
  const glowTex = createGlowTexture();
  const dealFaceMaps = createRoundBakeliteDealFaceMaps();
  const softShadowRect = createSoftShadowTexture('rect');
  const softShadowCircle = createSoftShadowTexture('circle');

  // 1. Warm Dark Oiled Walnut Parlor Table (finely tiled smooth walnut grain — ZERO stretched blobs!)
  const walnutMap = oakDarkMaps.map.clone();
  walnutMap.needsUpdate = true;
  walnutMap.repeat.set(3.5, 5.0);
  const walnutNorm = oakDarkMaps.normalMap.clone();
  walnutNorm.needsUpdate = true;
  walnutNorm.repeat.set(3.5, 5.0);
  const walnutRough = oakDarkMaps.roughnessMap.clone();
  walnutRough.needsUpdate = true;
  walnutRough.repeat.set(3.5, 5.0);

  const parlorTableWood = new THREE.MeshStandardMaterial({
    map: walnutMap,
    normalMap: walnutNorm,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughnessMap: walnutRough,
    color: 0xa6876b,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.34,
  });

  // 2. Velvety Matte Pine-Green Wool Baize Mat (Filament Ch.4 Charlie Cloth Sheen + Woven Normal!)
  const baizeFelt = new THREE.MeshPhysicalMaterial({
    map: baizeMaps.map,
    normalMap: baizeMaps.normalMap,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughness: 0.96,
    metalness: 0.0,
    sheen: 0.68,
    sheenRoughness: 0.88,
    sheenColor: new THREE.Color(0x4c8a69),
    envMapIntensity: 0.22,
  });

  // 3. Satin Oiled Aged European Honey-Oak Tray (hand-sanded silky pore normal + roughness storytelling!)
  const oakLight = new THREE.MeshStandardMaterial({
    map: oakLightMaps.map,
    normalMap: oakLightMaps.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: oakLightMaps.roughnessMap,
    color: 0xebd7bc,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.44,
  });

  const oakMedium = new THREE.MeshStandardMaterial({
    map: oakMedMaps.map,
    normalMap: oakMedMaps.normalMap,
    normalScale: new THREE.Vector2(0.26, 0.26),
    roughnessMap: oakMedMaps.roughnessMap,
    color: 0xe3cbb0,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.38,
  });

  const oakDark = new THREE.MeshStandardMaterial({
    map: oakDarkMaps.map,
    normalMap: oakDarkMaps.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: oakDarkMaps.roughnessMap,
    color: 0xb89678,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.24,
  });

  // 4. Warm Cream-Ivory Marquetry Inlay Frame inside the oak tray
  const ivoryMarquetry = new THREE.MeshStandardMaterial({
    color: 0xe8ddc4,
    roughness: 0.44,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  // 5. Sculpted Concave Caramel-Oak Coin Cradle Ribs (catches warm specular glint on curved ridges!)
  const grooveRib = new THREE.MeshStandardMaterial({
    map: oakLightMaps.map,
    normalMap: oakLightMaps.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: oakLightMaps.roughnessMap,
    color: 0xd9b186,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 0.42,
  });

  // 6. Flush Locked European-Oak Shutter Panel (silky hand-rubbed satin European oak!)
  const slotLockedLid = new THREE.MeshStandardMaterial({
    map: oakLightMaps.map,
    normalMap: oakLightMaps.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: oakLightMaps.roughnessMap,
    color: 0xe6cfa9,
    roughness: 0.76,
    metalness: 0.0,
    envMapIntensity: 0.42,
  });

  // 7. Brushed Antique Museum Brass (Corner L-brackets, Keyhole escutcheon, Deal button flange)
  const brassAntique = new THREE.MeshStandardMaterial({
    color: 0x997d44,
    normalMap: brushedBrassNorm,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.30,
    metalness: 0.93,
    envMapIntensity: 1.25,
  });

  const brassBright = new THREE.MeshStandardMaterial({
    color: 0xc9a85a,
    normalMap: brushedBrassNorm,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.24,
    metalness: 0.95,
    envMapIntensity: 1.42,
  });

  // 8. Phenolic Bakelite Dual-Specular Round Deal Button (How to Render Ch.5 Clear Coat Recipe!)
  const dealHousingCream = new THREE.MeshPhysicalMaterial({
    color: 0xebe0c7,
    roughness: 0.36,
    metalness: 0.0,
    clearcoat: 0.42,
    clearcoatRoughness: 0.26,
    ior: 1.54,
    envMapIntensity: 0.65,
  });

  const dealCapSide = new THREE.MeshPhysicalMaterial({
    color: 0x1b4730,
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 0.54,
    clearcoatRoughness: 0.22,
    ior: 1.54,
    envMapIntensity: 0.72,
  });

  const dealCapTop = new THREE.MeshPhysicalMaterial({
    map: dealFaceMaps.map,
    normalMap: dealFaceMaps.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.30,
    metalness: 0.0,
    clearcoat: 0.46,
    clearcoatRoughness: 0.22,
    ior: 1.54,
    envMapIntensity: 0.72,
  });

  // 9. Vintage Clay-Composite Chips & Warm Carved Bone Dice
  const bakedVertex = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.46,
    metalness: 0.0,
    envMapIntensity: 0.50,
  });

  // 10. Obstacle Materials (Frosted Ice, Braided Hemp Rope, Velvet Burgundy Curtain with Cloth Sheen, Vault Steel)
  const iceFrost = new THREE.MeshPhysicalMaterial({
    color: 0xcdeaf5,
    roughness: 0.14,
    metalness: 0.0,
    transmission: 0.48,
    transparent: true,
    opacity: 0.74,
    clearcoat: 0.85,
    clearcoatRoughness: 0.10,
    envMapIntensity: 1.05,
  });

  const ropeMat = new THREE.MeshStandardMaterial({
    color: 0xc2985d,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });

  const curtainMat = new THREE.MeshPhysicalMaterial({
    color: 0x7d2631,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.82,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(0xc95a68),
    envMapIntensity: 0.30,
  });

  const cageBar = new THREE.MeshStandardMaterial({
    color: 0xb2bac4,
    normalMap: brushedBrassNorm,
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.26,
    metalness: 0.94,
    envMapIntensity: 1.25,
  });

  const rimCache = new Map<string, THREE.MeshPhysicalMaterial>();
  const faceCache = new Map<string, THREE.MeshPhysicalMaterial>();

  // 11. Bare Minted Metallic Coin Rims (ZERO clearcoat! True metallic Fresnel + 108-ridge tangent normal + trough AO!)
  const getCoinRimMat = (tier: number, variant: 'default' | 'hidden' | 'rainbow'): THREE.MeshPhysicalMaterial => {
    const key = variant === 'default' ? `d:${tier}` : variant;
    let m = rimCache.get(key);
    if (!m) {
      if (variant === 'hidden') {
        m = new THREE.MeshPhysicalMaterial({
          color: 0x565c66,
          map: reedingMaps.aoTintMap,
          normalMap: reedingMaps.normalMap,
          normalScale: new THREE.Vector2(0.95, 0.95),
          roughnessMap: reedingMaps.roughnessMap,
          roughness: 0.92,
          metalness: 0.86,
          envMapIntensity: 1.32,
        });
      } else if (variant === 'rainbow') {
        m = new THREE.MeshPhysicalMaterial({
          color: 0xd9bd6a,
          map: reedingMaps.aoTintMap,
          normalMap: reedingMaps.normalMap,
          normalScale: new THREE.Vector2(1.0, 1.0),
          roughnessMap: reedingMaps.roughnessMap,
          roughness: 0.78,
          metalness: 0.94,
          iridescence: 0.65,
          iridescenceIOR: 1.38,
          envMapIntensity: 1.50,
        });
      } else {
        const pal = getTierPalette(tier);
        m = new THREE.MeshPhysicalMaterial({
          color: pal.rimHex,
          map: reedingMaps.aoTintMap,
          normalMap: reedingMaps.normalMap,
          normalScale: new THREE.Vector2(1.0, 1.0),
          roughnessMap: reedingMaps.roughnessMap,
          roughness: 0.86, // multiplied by reedingMaps.roughnessMap (0.20 crests .. 0.54 troughs)
          metalness: pal.metalness,
          envMapIntensity: 1.45,
        });
      }
      rimCache.set(key, m);
    }
    return m;
  };

  // 12. Bare Minted Metallic Coin Faces (Anisotropic Satin Brushed Metal + Sobel Tangent Normal + Micro-Roughness!)
  const getCoinFaceMat = (tier: number, variant: 'default' | 'hidden' | 'rainbow'): THREE.MeshPhysicalMaterial => {
    const key = variant === 'default' ? `d:${tier}` : variant;
    let m = faceCache.get(key);
    if (!m) {
      const { map, normalMap, roughnessMap } = createMetallicCoinFaceMaps(tier, variant);
      const pal = getTierPalette(tier);
      m = new THREE.MeshPhysicalMaterial({
        map,
        normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap,
        roughness: variant === 'hidden' ? 1.0 : 0.92, // multiplied by roughnessMap (0.19 rim .. 0.30 field .. 0.56 stamp)
        metalness: variant === 'hidden' ? 0.78 : pal.metalness * 0.96,
        anisotropy: variant === 'hidden' ? 0.20 : 0.45,
        anisotropyRotation: Math.PI * 0.25,
        iridescence: variant === 'rainbow' ? 0.72 : 0.0,
        iridescenceIOR: 1.36,
        envMapIntensity: 1.38,
      });
      faceCache.set(key, m);
    }
    return m;
  };

  return {
    parlorTableWood,
    baizeFelt,
    oakLight,
    oakMedium,
    oakDark,
    ivoryMarquetry,
    grooveRib,
    slotLockedLid,
    brassAntique,
    brassBright,
    dealHousingCream,
    dealCapSide,
    dealCapTop,
    bakedVertex,
    iceFrost,
    ropeMat,
    curtainMat,
    cageBar,
    softShadowRect,
    softShadowCircle,
    glowTex,
    getCoinRimMat,
    getCoinFaceMat,
  };
}
