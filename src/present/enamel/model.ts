import * as T from 'three';
import { Lid, ornament, timerInsert } from './ornaments';
import { PANEL_DEPTH, PANEL_END, PANEL_HALF, PIN_Z } from './hinge';
import { WIDTH, HEIGHT, DEPTH, WELL, LENGTH, liningZ, liningLength, slotX, slotY } from './layout';

export const enum Finish {
  Maple,
  Gold,
  Velvet,
  Ebony,
  Lacquer,
  Cover,
  Clasp,
  Lock,
  Ornament,
}
type Ring = [number, number, number]; // outward offset, depth, tilt of normal from +Z
const quarter = Math.PI * 0.5;
const N = 10;

function loop(w: number, h: number, r: number, x: number, y: number) {
  const points: T.Vector2[] = [];
  for (let c = 0; c < 4; c++) {
    const cx = x + (c === 0 || c === 3 ? 1 : -1) * (w / 2 - r);
    const cy = y + (c < 2 ? 1 : -1) * (h / 2 - r);
    for (let k = 0; k <= N; k++) {
      const a = (c + k / N) * quarter;
      points.push(new T.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
  }
  return points;
}

// One indexed mesh per moving part. Rounded contours are shared by the
// planar cutouts and the bevel sweeps, so there's no seam around the wells.
export class Parts {
  positions: number[] = [];
  normals: number[] = [];
  info: number[] = [];
  faces: number[] = [];

  rim(x: number, y: number, w: number, h: number, r: number, profile: Ring[], finish: Finish, tag = 0, cap = true) {
    const count = 4 * (N + 1);
    const start = this.positions.length / 3;
    for (const [offset, z, angle] of profile) {
      const pts = loop(w + 2 * offset, h + 2 * offset, r + offset, x, y);
      for (let i = 0; i < count; i++) {
        const a = (Math.floor(i / (N + 1)) + (i % (N + 1)) / N) * quarter;
        this.positions.push(pts[i].x, pts[i].y, z);
        this.normals.push(Math.cos(a) * Math.sin(angle), Math.sin(a) * Math.sin(angle), Math.cos(angle));
        this.info.push(finish, tag, (pts[i].x - x) / w, (pts[i].y - y) / h);
      }
    }
    for (let j = 0; j < profile.length - 1; j++) {
      const base = start + count * j;
      for (let i = 0; i < count; i++) {
        const a = base + i,
          b = base + ((i + 1) % count);
        this.faces.push(a, b, b + count, a, b + count, a + count);
      }
    }
    if (cap) {
      const base = start + count * (profile.length - 1);
      for (let i = 1; i < count - 1; i++) this.faces.push(base, base + i, base + i + 1);
    }
  }

  slab(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    z: number,
    d: number,
    b: number,
    finish: Finish,
    tag = 0,
  ) {
    this.rim(
      x,
      y,
      w,
      h,
      r,
      [
        [-b * 0.6, z - d, 2.1],
        [0, z - d + b * 0.4, quarter],
        [0, z - b, quarter],
        [-b * 0.14, z - b * 0.48, 1.02],
        [-b * 0.5, z - b * 0.12, 0.46],
        [-b, z, 0],
      ],
      finish,
      tag,
    );
  }

  tabletop() {
    const outer = loop(WIDTH - 0.14, HEIGHT - 0.14, 0.3, 0, 0);
    const holes = Array.from({ length: 15 }, (_, i) => loop(WELL + 0.07, LENGTH + 0.07, 0.25, slotX(i), slotY(i)));
    const faces = T.ShapeUtils.triangulateShape(outer, holes);
    for (const p of outer.concat(...holes)) {
      this.positions.push(p.x, p.y, 0);
      this.normals.push(0, 0, 1);
      this.info.push(Finish.Maple, 0, p.x / WIDTH, p.y / HEIGHT);
    }
    for (const f of faces) this.faces.push(...f);
    this.rim(
      0,
      0,
      WIDTH,
      HEIGHT,
      0.37,
      [
        [-0.052, -DEPTH, 2.4],
        [-0.014, 0.035 - DEPTH, 1.95],
        [0, 0.07 - DEPTH, quarter],
        [0, -0.075, quarter],
        [-0.008, -0.038, 1.1],
        [-0.028, -0.012, 0.6],
        [-0.07, 0, 0],
      ],
      Finish.Maple,
      0,
      false,
    );
    for (let i = 0; i < 15; i++) {
      const x = slotX(i),
        y = slotY(i);
      this.rim(
        x,
        y,
        WELL,
        LENGTH,
        0.215,
        [
          [0.035, 0, 0],
          [0.012, -0.007, -0.68],
          [0, -0.033, -1.48],
          [0, -DEPTH, -quarter],
        ],
        Finish.Maple,
        1,
        false,
      );
      // Sweep the floor into the well. Its contact plane is calculated
      // from the same coin profile and rail pitch used for placement.
      const floor = this.positions.length;
      this.rim(x, y, WELL + 0.002, liningLength, 0.216, [[0, 0, 0]], Finish.Velvet, i);
      for (let j = floor; j < this.positions.length; j += 3) {
        this.positions[j + 2] = liningZ(this.positions[j + 1] - y);
      }
    }
    for (const sign of [-1, 1]) {
      for (const end of [-1, 1]) {
        const x = sign * 2.59,
          y = end * (HEIGHT / 2 - 0.184);
        this.slab(x, y, 0.126, 0.126, 0.062, 0.009, 0.02, 0.009, Finish.Ebony);
        this.slab(x, y, 0.114, 0.114, 0.056, 0.042, 0.039, 0.031, Finish.Gold);
      }
      this.slab(sign * 2.31, -HEIGHT / 2 + 0.211, 0.44, 0.4, 0.198, -DEPTH + 0.007, 0.19, 0.059, Finish.Gold);
    }
    // Leave the backplate and dark socket fixed. Only the centre button
    // carries a nonzero stroke (in board units) in its clasp vertices.
    this.slab(0, -HEIGHT / 2 - 0.026, 0.62, 0.08, 0.039, -0.126, 0.368, 0.031, Finish.Clasp);
    this.slab(0, -HEIGHT / 2 - 0.062, 0.337, 0.024, 0.011, -0.176, 0.268, 0.006, Finish.Ebony);
    this.slab(0, -HEIGHT / 2 - 0.09, 0.28, 0.095, 0.045, -0.202, 0.216, 0.03, Finish.Clasp, 0.055);
  }

  // Combine all solid fittings carried by the same moving part.
  mount(g: T.BufferGeometry, finish: Finish, tag = 0) {
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal');
    const base = this.positions.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normals.push(n.getX(i), n.getY(i), n.getZ(i));
      this.info.push(finish, tag, 0, 0);
    }
    if (g.index) for (const i of g.index.array) this.faces.push(base + i);
    else for (let i = 0; i < p.count; i++) this.faces.push(base + i);
    g.dispose();
  }

  geometry() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('info', new T.Float32BufferAttribute(this.info, 4));
    geo.setIndex(this.faces);
    return geo;
  }
}

export function tray() {
  const m = new Parts();
  m.tabletop();
  return m.geometry();
}

export function lid(kind: Lid) {
  const m = new Parts();
  const w = PANEL_HALF * 2, h = PANEL_END * 2, r = 0.197, bevel = 0.058;
  m.slab(0, 0, w, h, r, PIN_Z, PANEL_DEPTH, bevel, Finish.Cover, kind);
  // A slab normally rests on a surface. Here its lower bevel needs its own
  // outward-facing maple back, with neither keyhole nor top-side contact AO.
  const lip = bevel * 0.6, first = m.faces.length;
  m.rim(0, 0, w - 2 * lip, h - 2 * lip, r - lip, [[0, PIN_Z - PANEL_DEPTH, Math.PI]], Finish.Cover, 0);
  for (let i = first; i < m.faces.length; i += 3) {
    const a = m.faces[i];
    m.faces[i] = m.faces[i + 1];
    m.faces[i + 1] = a;
  }
  for (const sign of [-1, 1]) {
    const pin = (offset: number, radius: number, length: number) =>
      new T.CylinderGeometry(radius, radius, length, 12)
        .translate(0, sign * (PANEL_END - offset), PIN_Z);
    m.mount(pin(0.04, 0.023, 0.116), Finish.Gold, -1);
    m.mount(pin(0.063, 0.041, 0.069), Finish.Gold, -1);
    m.mount(pin(0.063, 0.042, 0.011), Finish.Ebony);
  }
  if (kind === Lid.Lock) {
    // Bent brass shackle, with the flat body sitting in front of the ends.
    m.mount(new T.TorusGeometry(0.129, 0.034, 10, 30, Math.PI).translate(0, 0.119, 0.083), Finish.Gold, -1);
    for (const sign of [-1, 1]) m.slab(sign * 0.129, 0.061, 0.067, 0.133, 0.03, 0.113, 0.064, 0.018, Finish.Gold, -1);
    m.slab(0, -0.063, 0.409, 0.302, 0.052, 0.155, 0.116, 0.027, Finish.Lock);
  }
  return m.geometry();
}

export function badge(kind: Lid) {
  const m = new Parts();
  ornament(kind, (g, paint) => m.mount(kind === Lid.Hourglass ? timerInsert(g) : g, Finish.Ornament, paint));
  return m.geometry();
}

export function plunger(cap: boolean) {
  const m = new Parts();
  if (cap) {
    m.rim(
      0,
      0,
      2.68,
      0.83,
      0.282,
      [
        [-0.055, 0, 1.9],
        [0, 0.06, quarter],
        [0, 0.198, 1.47],
        [-0.022, 0.253, 1.04],
        [-0.057, 0.286, 0.62],
        [-0.102, 0.304, 0.32],
        [-0.17, 0.315, 0.08],
        [-0.234, 0.318, 0],
      ],
      Finish.Lacquer,
    );
  } else {
    m.slab(0, 0, 3, 1, 0.326, 0, 0.178, 0.062, Finish.Gold);
    m.slab(0, 0, 2.754, 0.906, 0.312, 0.019, 0.049, 0.022, Finish.Ebony);
    for (const s of [-1, 1])
      for (const t of [-1, 1]) m.slab(1.307 * s, 0.342 * t, 0.068, 0.068, 0.033, 0.028, 0.039, 0.022, Finish.Gold);
  }
  return m.geometry();
}
