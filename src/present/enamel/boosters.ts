import * as T from 'three';
import { BoosterType } from '../../core/types';
import { Inlay, Lid, glassShell, ornament, relief, turned, type Mount } from './ornaments';

const { Gold, Ruby, Blue, Green, Amber, Violet, Walnut } = Inlay;
const diagonal = -Math.PI / 4;

function handle(mount: Mount, paint: Inlay) {
  const grip = (profile: Parameters<typeof turned>[0], color = Gold) =>
    mount(turned(profile, 14).rotateZ(diagonal).translate(0, 0, 0.099), color);
  grip(
    [
      [0.058, -0.404],
      [0.056, -0.33],
      [0.043, -0.133],
      [0.046, 0.095],
    ],
    paint,
  );
  grip([
    [0, -0.46],
    [0.04, -0.46],
    [0.061, -0.449],
    [0.065, -0.4],
    [0.059, -0.385],
    [0.053, -0.385],
  ]);
  grip([
    [0.045, -0.078],
    [0.055, -0.072],
    [0.058, -0.048],
    [0.054, -0.042],
    [0.053, 0.05],
  ]);
}

function hammer(mount: Mount) {
  handle(mount, Walnut);
  // Tip the crossbar out of the key to expose the right striking face.
  const head = (g: T.BufferGeometry, color = Gold) =>
    mount(
      g
        .rotateZ(-Math.PI / 2)
        .rotateY(-0.135)
        .scale(1, 1, 0.86)
        .translate(0, 0.137, 0.15)
        .rotateZ(diagonal),
      color,
    );
  head(
    turned(
      [
        [0.113, -0.17],
        [0.129, -0.15],
        [0.135, -0.118],
        [0.135, 0.118],
        [0.129, 0.15],
        [0.113, 0.17],
      ],
      20,
    ),
    Ruby,
  );
  for (const sign of [-1, 1]) {
    const cap = turned(
      [
        [0.115, 0.144],
        [0.139, 0.15],
        [0.144, 0.159],
        [0.144, 0.211],
        [0.135, 0.224],
        [0.106, 0.229],
        [0, 0.229],
      ],
      20,
    );
    head(sign < 0 ? cap.rotateX(Math.PI) : cap);
  }
  head(new T.SphereGeometry(0.046, 12, 7).scale(1, 1, 0.52).translate(0, 0, 0.131));
}

function wand(mount: Mount) {
  handle(mount, Violet);
  const points = Array.from({ length: 10 }, (_, k) => {
    const a = (k * Math.PI) / 5 + 0.12;
    const r = k % 2 ? 0.123 : 0.223;
    return [Math.sin(a) * r, Math.cos(a) * r];
  });
  const star = (g: T.BufferGeometry, color: Inlay) => mount(g.translate(0.121, 0.117, 0), color);
  star(relief(points, 0.09, 0.018, 2).translate(0, 0, 0.038), Amber);
  // Ten flat facets give the star its alternating bright and dark rays.
  const facets = new T.BufferGeometry();
  const vertices: number[] = [];
  for (let i = 0; i < points.length; i++) {
    vertices.push(0, 0, 0.257, ...points[(i + 1) % points.length], 0.146, ...points[i], 0.146);
  }
  facets.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  facets.computeVertexNormals();
  star(facets, Gold);
}

// A rolled brass backing and a raised enamel insert share a contour.
function arrow(mount: Mount, points: number[][], paint: Inlay, z = 0) {
  mount(relief(points, 0.036, 0.019, 2).translate(0, 0, z + 0.02), Gold);
  mount(relief(points, 0.011, 0.006, 1).translate(0, 0, z + 0.073), paint);
}

function shuffle(mount: Mount) {
  const path = [
    [-0.333, -0.25],
    [-0.234, -0.25],
    [-0.171, -0.236],
    [-0.117, -0.204],
    [0.089, 0.096],
    [0.123, 0.133],
    [0.17, 0.146],
    [0.184, 0.146],
    [0.184, 0.068],
    [0.334, 0.192],
    [0.334, 0.204],
    [0.184, 0.327],
    [0.184, 0.25],
    [0.152, 0.25],
    [0.085, 0.236],
    [0.022, 0.197],
    [-0.18, -0.103],
    [-0.212, -0.133],
    [-0.253, -0.146],
    [-0.333, -0.146],
  ];
  // The two ribbons cross at different heights.
  arrow(
    mount,
    path.map(([x, y]) => [x, -y]),
    Blue,
  );
  arrow(mount, path, Blue, 0.095);
}

function arc(r: number, start: number, end: number, cx = 0, cy = 0) {
  return Array.from({ length: 13 }, (_, k) => {
    const a = ((start + (k * (end - start)) / 12) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

function reverse(mount: Mount) {
  const path = [
    ...arc(0.332, 163, 35),
    [0.339, 0.236],
    [0.325, 0.015],
    [0.312, 0.006],
    [0.115, 0.08],
    ...arc(0.224, 35, 163),
  ];
  arrow(mount, path, Green);
  arrow(
    mount,
    path.map(([x, y]) => [-x, -y]),
    Green,
  );
}

function undo(mount: Mount) {
  arrow(
    mount,
    [
      [-0.34, 0.158],
      [-0.126, 0.332],
      [-0.126, 0.216],
      ...arc(0.27, 90, -90, 0.057, -0.054),
      [-0.169, -0.324],
      [-0.169, -0.194],
      ...arc(0.14, -90, 90, 0.057, -0.054),
      [-0.126, 0.086],
      [-0.126, -0.024],
      [-0.34, 0.146],
    ],
    Amber,
  );
}

function centerTimer(g: T.BufferGeometry) {
  return g.translate(0, -0.279, -0.004);
}

export function boosterGlass() {
  return centerTimer(glassShell());
}

// All solids are baked into the key's mesh once. Only the glass is translucent.
export function boosterModel(kind: BoosterType, mount: Mount) {
  switch (kind) {
    case BoosterType.Hammer:
      return hammer(mount);
    case BoosterType.Shuffle:
      return shuffle(mount);
    case BoosterType.FreeMove:
      return wand(mount);
    case BoosterType.RentSlot:
      return ornament(Lid.Hourglass, (g, paint) => mount(centerTimer(g), paint));
    case BoosterType.Reverse:
      return reverse(mount);
    case BoosterType.Undo:
      return undo(mount);
  }
}
