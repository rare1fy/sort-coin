import * as T from 'three';

export const enum Lid {
  Lock = 1,
  Crown,
  Hourglass,
  Star,
}

// The hand-held timer is larger than the insert that fits between the rails.
// Machine the caps and glass to the same fixed size when baking their meshes.
export function timerInsert(g: T.BufferGeometry) {
  const size = 0.94;
  return g.scale(size, size, size).translate(0, 0.279 * (1 - size), 0);
}

// Animate the gold, sand and glass as a single assembly. Dampen the idle
// motion as the shutter takes the weight, with locks kept completely steady.
export function badgeMotion(object: T.Object3D, kind: Lid, clock: number, open: number) {
  const phase = clock * 2.3 + kind * 2.17;
  const rest = Math.max(0, 1 - 5 * open);
  const wave = Math.sin(phase) * rest;
  const lift = 0.5 * (1 + Math.sin(phase - 0.54)) * rest;
  object.position.set(0, wave * 0.013, lift * 0.024);
  object.rotation.set(0, 0.038 * wave, (kind === Lid.Hourglass ? 0.07 : 0.034) * wave);
}

export enum Inlay {
  Gold,
  Amber,
  Ruby,
  Teal,
  Sand,
  Blue,
  Violet,
  Green,
  Walnut,
}

type Profile = Array<[radius: number, y: number]>;
export type Mount = (geometry: T.BufferGeometry, inlay: Inlay) => void;

export function turned(profile: Profile, segments = 32) {
  return new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r, y)),
    segments,
  );
}

export function relief(outline: number[][], height: number, bevel: number, bevelSegments = 3) {
  const shape = new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y)));
  return new T.ExtrudeGeometry(shape, {
    depth: height,
    bevelSegments,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 6,
  });
}

// Each piece is built in the wooden lid's coordinates. The glass is the
// only translucent surface, so the sand can be rendered in the opaque pass.
export function ornament(kind: Lid, mount: Mount) {
  const { Gold, Amber, Ruby, Teal, Sand } = Inlay;
  if (kind === Lid.Crown) {
    const crown = (g: T.BufferGeometry, paint = Gold) => {
      g.rotateX(0.23).translate(0, 0.32, 0.083);
      mount(g, paint);
    };
    // Curve the raised front of the diadem around its three stones.
    const bend = (g: T.BufferGeometry) => {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.045 - 0.55 * p.getX(i) ** 2);
      g.computeVertexNormals();
      return g;
    };
    crown(
      bend(
        relief(
          [
            [-0.203, -0.175],
            [-0.286, 0.143],
            [-0.14, 0.04],
            [-0.112, 0.048],
            [0, 0.242],
            [0.112, 0.048],
            [0.14, 0.04],
            [0.286, 0.143],
            [0.203, -0.175],
          ],
          0.086,
          0.017,
        ),
      ),
    );
    for (const x of [-0.286, 0, 0.286]) {
      const y = x === 0 ? 0.247 : 0.155;
      crown(new T.SphereGeometry(x === 0 ? 0.049 : 0.044, 16, 10).translate(x, y, x === 0 ? 0.087 : 0.041));
    }
    for (const [y, h, z, paint] of [
      [-0.204, 0.074, 0.091, Amber],
      [-0.212, 0.019, 0.105, Gold],
      [-0.149, 0.017, 0.105, Gold],
    ] as const) {
      crown(
        bend(
          relief(
            [
              [-0.202, y],
              [0.202, y],
              [0.207, y + h],
              [-0.207, y + h],
            ],
            z,
            0.012,
          ),
        ),
        paint,
      );
    }
    const diamond = [
      [0, 0.11],
      [-0.066, 0.011],
      [0, -0.086],
      [0.066, 0.011],
    ];
    crown(relief(diamond, 0.039, 0.009).translate(0, 0, 0.126));
    crown(new T.OctahedronGeometry(0.059).scale(0.89, 1.39, 0.64).translate(0, 0.011, 0.176), Ruby);
    for (const x of [-0.141, 0.141]) {
      crown(new T.SphereGeometry(0.036, 16, 10).translate(x, -0.038, 0.129));
      crown(new T.SphereGeometry(0.025, 14, 9).translate(x, -0.038, 0.149), Teal);
    }
  } else if (kind === Lid.Hourglass) {
    const part = (g: T.BufferGeometry, paint = Gold) => mount(placeTimer(g), paint);
    // Double turned end caps with enamel waists and a bright brass lip.
    for (const sign of [-1, 1]) {
      const cap = (profile: Profile, paint = Gold) => {
        const g = turned(profile);
        if (sign < 0) g.rotateX(Math.PI);
        part(g, paint);
      };
      cap([
        [0, 0.228],
        [0.183, 0.228],
        [0.207, 0.24],
        [0.213, 0.256],
        [0.2, 0.27],
        [0.2, 0.307],
        [0.211, 0.32],
        [0.201, 0.336],
        [0.168, 0.346],
        [0, 0.346],
      ]);
      cap(
        [
          [0.2, 0.266],
          [0.206, 0.273],
          [0.206, 0.303],
          [0.2, 0.313],
        ],
        Teal,
      );
      cap(
        [
          [0.15, 0.344],
          [0.145, 0.351],
          [0.138, 0.355],
          [0, 0.355],
        ],
        Amber,
      );
    }
    for (const x of [-0.179, 0.179]) {
      part(
        turned(
          [
            [0.023, -0.235],
            [0.023, -0.195],
            [0.014, -0.164],
            [0.014, 0.164],
            [0.023, 0.195],
            [0.023, 0.235],
          ],
          12,
        ).translate(x, 0, 0),
      );
    }
    part(
      turned([
        [0, 0.003],
        [0.021, 0.012],
        [0.076, 0.071],
        [0.121, 0.134],
        [0.126, 0.154],
        [0, 0.154],
      ]),
      Sand,
    );
    part(
      turned([
        [0, -0.23],
        [0.126, -0.23],
        [0.138, -0.19],
        [0.121, -0.132],
        [0.021, -0.066],
        [0, -0.062],
      ]),
      Sand,
    );
    part(new T.CylinderGeometry(0.01, 0.008, 0.121, 10).translate(0, -0.041, 0), Sand);
  } else if (kind === Lid.Star) {
    starCoin((g, part) => {
      mount(g.rotateX(0.23).translate(0, 0.314, 0.084), part === Face.Field ? Amber : Gold);
    });
  }
}

// Cast the same beveled rim and raised star for a lid and the deal key.
export const enum Face { Rim, Field, Star }
export function starCoin(coin: (geometry: T.BufferGeometry, part: Face) => void, segments = 48) {
  const lathe = (profile: Profile) => turned(profile, segments).rotateX(Math.PI / 2);
  coin(
    lathe([
      [0, 0],
      [0.252, 0],
      [0.275, 0.016],
      [0.283, 0.035],
      [0.283, 0.094],
      [0.27, 0.12],
      [0.251, 0.128],
      [0.225, 0.125],
      [0.211, 0.106],
      [0, 0.106],
    ]),
    Face.Rim,
  );
  coin(
    lathe([
      [0.218, 0.104],
      [0.204, 0.114],
      [0, 0.114],
    ]),
    Face.Field,
  );
  const star = Array.from({ length: 10 }, (_, k) => {
    const a = (k * Math.PI) / 5,
      r = k % 2 ? 0.097 : 0.171;
    return [Math.sin(a) * r, Math.cos(a) * r];
  });
  coin(relief(star, 0.024, 0.012).translate(0, 0, 0.12), Face.Star);
}

function placeTimer(g: T.BufferGeometry) {
  return g.rotateX(0.11).rotateZ(-0.206).translate(0, 0.279, 0.258);
}

export function glassShell() {
  return placeTimer(
    turned([
      [0, -0.23],
      [0.114, -0.23],
      [0.139, -0.216],
      [0.148, -0.18],
      [0.144, -0.15],
      [0.122, -0.106],
      [0.055, -0.039],
      [0.031, -0.012],
      [0.031, 0.012],
      [0.055, 0.039],
      [0.122, 0.106],
      [0.144, 0.15],
      [0.148, 0.18],
      [0.139, 0.216],
      [0.114, 0.23],
      [0, 0.23],
    ]),
  );
}
