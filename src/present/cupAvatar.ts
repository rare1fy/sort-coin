import type { Row } from '../core/cup';

type Ctx = CanvasRenderingContext2D;

// Only allow first-party image keys. Never pass a player's arbitrary URL to
// the browser, or let the web canvas follow a redirect or inherit cookies.
const allowed = /^https:\/\/save\.sanplay\.asia\/sort-coin\/avatars\/(?:[\w-]+\/)*[\w-]+(?:\.(?:png|jpe?g|webp))?$/;
const portraits = new Map<string, HTMLImageElement | null>();

function portrait(url: string | undefined, repaint: () => void) {
  if (!url || !allowed.test(url)) return;
  if (portraits.has(url)) return portraits.get(url);
  const host = typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : null;
  if (!host?.createImage && typeof Image === 'undefined') return;
  if (portraits.size >= 30) portraits.delete(portraits.keys().next().value!);
  // Pending and failed keys both draw the same deterministic coin.
  portraits.set(url, null);
  const image: HTMLImageElement = host?.createImage ? host.createImage() : new Image();
  let blobUrl = '';
  const release = () => {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    image.onload = image.onerror = null;
  };
  image.onload = () => {
    release();
    if (!portraits.has(url) || !image.width || !image.height) return;
    portraits.set(url, image);
    repaint();
  };
  image.onerror = release;
  if (host?.createImage) image.src = url;
  else {
    void fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
      .then(async response => {
        if (!response.ok) return;
        const blob = await response.blob();
        if (!portraits.has(url) || !/^image\/(png|jpeg|webp)$/.test(blob.type)) return;
        blobUrl = URL.createObjectURL(blob);
        image.src = blobUrl;
      }).catch(release);
  }
}

const metals = [
  ['#fff9b0', '#f4aa2d', '#994508'],
  ['#f8ffff', '#a7d3f7', '#4b608a'],
  ['#ffe3bc', '#f49165', '#a23c26'],
];
const enamel = [
  ['#fff289', '#ffbe25', '#e87a0e'], ['#ffaed0', '#ff80a6', '#da3465'],
  ['#97ffdb', '#42e1bb', '#099e86'], ['#a6eaff', '#61c7ff', '#3680df'],
  ['#e6c3ff', '#c293ff', '#804bdc'], ['#ddff91', '#a3e352', '#54ac21'],
];
function gradient(c: Ctx, colors: string[]) {
  const g = c.createLinearGradient(-4, -12, 4, 12);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}
function disc(c: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
}

function face(c: Ctx, seed: number) {
  disc(c, 0, 0, 11, gradient(c, enamel[seed % enamel.length]));
  const expression = (seed >>> 8) % 5;
  const ink = '#3a1920';
  c.strokeStyle = c.fillStyle = ink;
  c.lineCap = 'round';
  c.lineWidth = 1.75;
  for (const side of [-1, 1]) {
    const x = side * 4.2;
    disc(c, side * 6.6, 1.7, 1.75, '#ff514fa6');
    if (expression === 1 || expression === 2 && side > 0) {
      c.beginPath();
      c.moveTo(x - 1.65, -1);
      c.quadraticCurveTo(x, -4, x + 1.65, -1);
      c.stroke();
    } else {
      disc(c, x, -1.75, 1.85, ink);
      disc(c, x - 0.48, -2.44, 0.68, '#ffffff');
    }
  }
  if (expression === 3) disc(c, 0, 3.25, 1.75, ink);
  else if (expression === 1 || expression === 4) {
    c.beginPath();
    c.arc(0, 2, 3.65, 0, Math.PI);
    c.fillStyle = ink;
    c.fill();
    c.beginPath();
    c.arc(0, 3, 2.22, 0, Math.PI);
    c.fillStyle = '#ff7983';
    c.fill();
  } else {
    c.beginPath();
    c.moveTo(-2.35, 2.4);
    c.quadraticCurveTo(0, 5.8, 2.35, 2.4);
    c.stroke();
  }
  c.beginPath();
  c.arc(0, 0, 8.9, 3.91, 4.47);
  c.strokeStyle = '#ffffffba';
  c.stroke();
}

export function cupAvatar(c: Ctx, x: number, y: number, row: Row, repaint: () => void) {
  let seed = 2166136261;
  for (const ch of row.avatarSeed || row.name) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  const [light, mid, dark] = metals[(seed >>> 16) % metals.length];
  c.save();
  c.translate(x, y);
  disc(c, 0, 1, 13.8, '#041c18aa');
  disc(c, 0, 0, 13.4, gradient(c, [light, mid, light, dark, mid]));
  disc(c, 0, 0, 11.75, dark);
  const img = portrait(row.avatarUrl, repaint);
  if (img) {
    const s = Math.min(img.width, img.height);
    c.beginPath();
    c.arc(0, 0, 11, 0, 2 * Math.PI);
    c.clip();
    c.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, -11, -11, 22, 22);
  } else face(c, seed);
  c.restore();
}
