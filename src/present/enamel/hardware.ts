import * as T from 'three';
import { BoosterType, CoinType } from '../../core/types';
import { DISTANCE, PITCH, cos, sin, type EnamelLayout } from './layout';
import { Finish, Parts } from './model';
import { boosterGlass, boosterModel } from './boosters';
import { Inlay, Lid, ornament } from './ornaments';
import type { CoinBatch } from './coins';
import type { GoalSeat } from './rack';

// The sockets, bezels, screws and enamel share a single indexed mesh per
// moving key. Reserve the original inlay indices for the sculpted symbols.
const { Gold, Amber, Ruby, Teal, Sand, Blue, Violet, Green, Walnut } = Inlay;
const Ivory = Walnut + 1,
  Jade = Ivory + 1,
  Recess = Jade + 1,
  Ceramic = Recess + 1;
const paint = Finish.Ornament;
function stud(m: Parts, x: number, y: number, r: number, z: number, color: number) {
  m.rim(
    x,
    y,
    r * 2,
    r * 2,
    r,
    [
      [0, z - 0.028, 1.56],
      [0, z - 0.012, 1.1],
      [-0.009, z, 0],
    ],
    paint,
    color,
  );
}

// Bake the cast silhouette once, including crossed arrows and hollow
// spaces. A 64 px mask per key avoids shadow passes or a blurred canvas.
function keyShadow(m: Parts, first: number) {
  const n = 64,
    mask = new Uint8Array(n * n),
    tmp = new Uint8Array(mask.length);
  const project = (i: number) => {
    const j = m.faces[i] * 3,
      p = m.positions;
    const height = p[j + 2] - 0.03;
    return [(p[j] + 0.31 * height + 0.5) * n, (p[j + 1] - 0.46 * height + 0.5) * n];
  };
  for (let i = first; i < m.faces.length; i += 3) {
    const [x, y] = project(i),
      [bx, by] = project(i + 1),
      [cx, cy] = project(i + 2);
    const dx = bx - x,
      dy = by - y,
      ex = cx - x,
      ey = cy - y;
    const area = dx * ey - dy * ex;
    if (area <= 0) continue;
    const maxX = Math.min(n - 1, Math.max(x, bx, cx)),
      maxY = Math.min(n - 1, Math.max(y, by, cy));
    for (let v = Math.max(0, Math.ceil(Math.min(y, by, cy))); v <= maxY; v++) {
      for (let u = Math.max(0, Math.ceil(Math.min(x, bx, cx))); u <= maxX; u++) {
        const a = (u - x) * ey - (v - y) * ex,
          b = (v - y) * dx - (u - x) * dy;
        if (a >= 0 && b >= 0 && a + b <= area) mask[v * n + u] = 255;
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 2; i < mask.length - 2; i++)
      tmp[i] = (mask[i - 2] + mask[i - 1] + mask[i] + mask[i + 1] + mask[i + 2]) / 5;
    for (let i = n * 2; i < mask.length - n * 2; i++)
      mask[i] = (tmp[i - 2 * n] + tmp[i - n] + tmp[i] + tmp[i + n] + tmp[i + 2 * n]) / 5;
  }
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < mask.length; i++) data[4 * i] = mask[i];
  const map = new T.DataTexture(data, n, n);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function keyGeometry(kind: BoosterType, loose = false) {
  const m = new Parts();
  if (!loose) {
    m.slab(0, 0, 1, 1, 0.238, -0.042, 0.132, 0.04, paint, Gold);
    m.slab(0, 0, 0.95, 0.95, 0.205, -0.022, 0.06, 0.018, paint, Recess);
    m.slab(0, 0, 0.913, 0.915, 0.195, 0.028, 0.069, 0.051, paint, Ceramic);
  }
  const first = m.faces.length;
  boosterModel(kind, (g, color) => {
    if (!loose) g.scale(0.916, 0.916, 0.916).translate(-0.033, 0.012, 0.034);
    m.mount(g, paint, color);
  });
  return { geo: m.geometry(), shadow: loose ? null : keyShadow(m, first) };
}

function clock(m: Parts, x: number) {
  m.slab(x, 0.332, 0.161, 0.128, 0.032, 0.035, 0.091, 0.024, paint, Gold);
  for (const side of [-1, 1]) {
    m.mount(
      new T.CylinderGeometry(0.047, 0.041, 0.105, 12).rotateZ(-side * 0.81).translate(x + side * 0.239, 0.2, 0.033),
      paint,
      Gold,
    );
  }
  stud(m, x, -0.025, 0.348, 0.054, Gold);
  stud(m, x, -0.025, 0.3, 0.061, Recess);
  stud(m, x, -0.025, 0.272, 0.069, Ivory);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    m.mount(
      new T.BoxGeometry(0.023, i % 3 === 0 ? 0.067 : 0.036, 0.015)
        .translate(0, 0.23, 0)
        .rotateZ(a)
        .translate(x, -0.025, 0.077),
      paint,
      Jade,
    );
  }
  m.mount(
    new T.BoxGeometry(0.04, 0.184, 0.018).translate(0, 0.08, 0).rotateZ(0.97).translate(x, -0.025, 0.09),
    paint,
    Jade,
  );
  m.mount(
    new T.BoxGeometry(0.035, 0.251, 0.018).translate(0, 0.09, 0).rotateZ(-0.65).translate(x, -0.025, 0.11),
    paint,
    Ruby,
  );
  stud(m, x, -0.025, 0.048, 0.134, Gold);
}

function footprints(m: Parts, x: number) {
  for (const side of [-1, 1]) {
    const foot = (g: T.BufferGeometry) =>
      m.mount(g.rotateZ(-side * 0.24).translate(x + 0.154 * side, -side * 0.105, 0.052), paint, Gold);
    foot(new T.SphereGeometry(0.107, 16, 9).scale(1, 1.53, 0.49).translate(0, 0.055, 0));
    foot(new T.SphereGeometry(0.081, 14, 8).scale(1, 0.92, 0.6).translate(0, -0.201, 0));
  }
}

function goalGeometry(g: GoalSeat) {
  const m = new Parts(),
    w = g.width;
  m.slab(0, 0, w, 1, 0.248, -0.025, 0.135, 0.046, paint, Gold);
  m.slab(0, 0, w - 0.091, 0.904, 0.203, 0.001, 0.07, 0.031, paint, Jade);
  for (const side of [-1, 1]) {
    stud(m, side * (w / 2 - 0.172), 0, 0.055, 0.042, Gold);
  }
  for (const [i, item] of g.items.entries()) {
    stud(m, item.coinX, 0, 0.418, 0.016, Gold);
    stud(m, item.coinX, 0, 0.393, 0.022, Recess);
    if (i) m.slab(item.center - g.step * 0.5, 0, 0.018, 0.482, 0.008, 0.014, 0.016, 0.005, paint, Gold);
  }
  if (g.checkpoint) m.slab(0.59, 0, 0.024, 0.55, 0.011, 0.014, 0.019, 0.008, paint, Gold);
  if (g.dial === 'time' || g.dial === 'moves') {
    if (g.dial === 'time') clock(m, -1.707);
    else footprints(m, -1.707);
    m.slab(0.19, 0, 0.024, 0.52, 0.011, 0.014, 0.019, 0.008, paint, Gold);
  }
  return m.geometry();
}

// This small untextured shader is shared by all keys and the goal plaque.
// state.x is key travel, state.y is how far to mute an unavailable tool.
function enamel(mask: T.Texture | null = null) {
  return new T.ShaderMaterial({
    uniforms: { contactMask: { value: mask }, state: { value: new T.Vector2() } },
    vertexShader: `
      attribute vec4 info;
      varying vec3 p,n,v,base;
      varying float id;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        v=-mv.xyz; n=normalMatrix*normal; p=position;
        id=info.y;
        base=vec3(1.,.69,.10);
        if(id==${Amber}.) base=vec3(.97,.32,.021);
        if(id==${Ruby}.) base=vec3(.97,.052,.07);
        if(id==${Teal}.) base=vec3(.036,.58,.73);
        if(id==${Sand}.) base=vec3(1.,.59,.065);
        if(id==${Blue}.) base=vec3(.035,.49,.99);
        if(id==${Violet}.) base=vec3(.58,.16,.94);
        if(id==${Green}.) base=vec3(.006,.76,.54);
        if(id==${Walnut}.) base=vec3(.62,.24,.082);
        if(id==${Ivory}.) base=vec3(1.,.94,.77);
        if(id==${Jade}.) base=vec3(.038,.265,.246);
        if(id==${Recess}.) base=vec3(.054,.102,.098);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      uniform sampler2D contactMask;
      uniform vec2 state;
      varying vec3 p,n,v,base;
      varying float id;
      void main(){
        vec3 N=normalize(n),V=normalize(v),R=reflect(-V,N);
        float l=clamp(dot(N,vec3(-.48,.52,.71)), -.55,1.);
        float spec=pow(max(0.,dot(N,normalize(V+vec3(-.41,.47,.81)))),24.);
        float edge=1.-clamp(dot(N,V),0.,1.);
        float band=1.-smoothstep(.03,.21,abs(R.x-.23*R.y+.58));
        vec3 col=base*(.66+.53*l+.155*p.y);
        if (id<.5) {
          float f=.34+.33*l+.18*N.z+.105*sin(13.*p.x+8.*p.y)+.13*sin(13.*R.y+4.*R.x);
          col=mix(vec3(.39,.128,.008),vec3(1.,.748,.168),clamp(f,0.,1.));
          col+=vec3(.57,.57,.79)*(.53*band+.58*spec+.38*edge*edge+smoothstep(.81,1.14,f)*.64);
          col*=.61+.39*smoothstep(-.176,-.04,p.z);
          col+=vec3(.54,.32,.10)*state.x;
        } else if(id>${Ceramic}.-.5) {
          float occl=texture2D(contactMask,p.xy+.508).r;
          col=mix(vec3(.92,.656,.365),vec3(1.,.97,.858),.57+p.y);
          col=mix(col,vec3(.279,.94,.73)+.10*p.y,state.x);
          col*=.632+.429*l;
          col*=1.-vec3(.386,.515,.617)*occl;
          col+=.14*band+.061*spec;
        } else if(id>${Jade}.-.5) {
          col*=.89+.41*p.y;
          col+=.14*spec+.063*band;
        } else {
          col*=.81+.38*p.y-.136*p.x;
          float line=1.-smoothstep(.017,.066,abs(p.x-.49*p.y+.144));
          col+=vec3(.85,.94,1.)*(.31*spec+.12*band+.23*edge*edge+.16*line);
          col+=.095*smoothstep(.22,.36,p.y);
          col*=.71+.29*smoothstep(.026,.101,p.z);
        }
        float gray=dot(col,vec3(.26,.61,.13));
        gl_FragColor=vec4(mix(col,vec3(.82,.88,.84)*gray+.047,state.y),1.);
      }`,
  });
}

// Screen anchors on a plane in the perspective camera's frame. Keep the
// controls out of the board shake, but in the same depth buffer and pass.
export class Hardware {
  readonly group = new T.Group();
  private keys = new Map<BoosterType, T.Mesh<T.BufferGeometry, T.ShaderMaterial>>();
  private plaque = new T.Mesh(new T.BufferGeometry(), enamel());
  private geometryKey = '';
  private hammers: T.Mesh[] = [];
  private swings = 0;
  private reverse?: T.Mesh;
  private trophy?: T.Mesh;
  private L!: EnamelLayout;

  constructor(
    glass: T.ShaderMaterial,
    private coins: CoinBatch,
  ) {
    this.group.add(this.plaque);
    for (const kind of [
      BoosterType.Hammer,
      BoosterType.FreeMove,
      BoosterType.Shuffle,
      BoosterType.Reverse,
      BoosterType.RentSlot,
      BoosterType.Undo,
    ]) {
      const part = keyGeometry(kind);
      const key = new T.Mesh(part.geo, enamel(part.shadow));
      if (kind === BoosterType.RentSlot) {
        const crystal = new T.Mesh(boosterGlass(), glass);
        crystal.scale.setScalar(0.916);
        crystal.position.set(-0.033, 0.012, 0.034);
        key.add(crystal);
      }
      this.group.add(key);
      this.keys.set(kind, key);
    }
  }

  begin(L: EnamelLayout, refresh: boolean) {
    this.L = L;
    this.swings = 0;
    if (this.trophy) this.trophy.visible = false;
    if (this.reverse) this.reverse.visible = false;
    for (const m of refresh ? this.group.children : this.hammers) m.visible = false;
  }

  private point(x: number, y: number, depth: number) {
    const L = this.L,
      unit = depth / (L.scale * DISTANCE),
      up = (L.centerY - y) * unit;
    return {
      x: (x - L.W * 0.5) * unit,
      y: (depth - DISTANCE) * sin + up * cos,
      z: (DISTANCE - depth) * cos + up * sin,
    };
  }

  private place(m: T.Mesh, x: number, y: number, size: number, tilt: number, depth = 13) {
    const p = this.point(x, y, depth);
    m.visible = true;
    m.position.set(p.x, p.y, p.z);
    m.scale.setScalar((size * depth) / (this.L.scale * DISTANCE));
    m.rotation.set(PITCH + tilt, 0, 0, 'XYZ');
  }

  key(kind: BoosterType, x: number, y: number, s: number, lift: number, press: number, muted: boolean) {
    const m = this.keys.get(kind)!;
    this.place(m, x, y, s * (1 + 0.031 * lift - 0.054 * press), -0.582 + 0.075 * lift);
    m.material.uniforms.state.value.set(lift, muted ? 0.8 : 0);
  }

  goals(g: GoalSeat, zoom: number) {
    const cx = this.L.W / 2,
      h = g.size * zoom;
    const id = g.dial + g.width;
    if (id !== this.geometryKey) {
      this.geometryKey = id;
      this.plaque.geometry.dispose();
      this.plaque.geometry = goalGeometry(g);
    }
    this.place(this.plaque, cx, g.y, h, 0.06);
    for (const item of g.items) {
      this.token(item.tier, cx + h * item.coinX, g.y, h * 0.734, 12.74, 0.51, -0.072);
    }
  }

  token(tier: number, x: number, y: number, size: number, depth: number, tilt: number, turn: number) {
    // Compensate for the translation of the coin batch's parent (board shake).
    const p = this.point(x, y, depth),
      board = this.coins.mesh.parent!.position;
    p.x -= board.x;
    p.y -= board.y;
    const d = (size * depth) / (this.L.scale * DISTANCE);
    this.coins.put(CoinType.Default, tier, 0, p, d, d, true, turn, PITCH + tilt);
  }

  victory(overlay: T.Scene, x: number, y: number, size: number, blend: number) {
    if (!this.trophy) {
      const parts = new Parts();
      ornament(Lid.Crown, (g, color) => parts.mount(g.translate(0, -0.32, -0.083), paint, color));
      const gold = enamel();
      // Depth-sort within the crown but composite it after the transparent menu plane.
      gold.transparent = true;
      this.trophy = new T.Mesh(parts.geometry(), gold);
      this.trophy.renderOrder = 1;
      overlay.add(this.trophy);
    }
    this.place(this.trophy, x, y, size, -0.45, 8.5);
    this.trophy.rotation.y = (1 - blend) * -1.12;
    this.trophy.rotation.z = -0.065 + (1 - blend) * 0.26;
  }

  floatingTool(kind: BoosterType, x: number, y: number, size: number, bank: number) {
    if (kind === BoosterType.Hammer) return this.strike(x, y, size, 1.95 + bank);
    if (!this.reverse) {
      this.reverse = new T.Mesh(keyGeometry(BoosterType.Reverse, true).geo, this.plaque.material);
      this.group.add(this.reverse);
    }
    this.place(this.reverse, x, y, size, -0.32, 10);
    this.reverse.rotation.z = bank;
  }

  strike(x: number, y: number, size: number, angle: number) {
    if (!this.hammers.length)
      this.hammers.push(new T.Mesh(keyGeometry(BoosterType.Hammer, true).geo, this.plaque.material));
    if (this.swings === this.hammers.length) this.hammers.push(this.hammers[0].clone());
    const m = this.hammers[this.swings++];
    if (!m.parent) this.group.add(m);
    this.place(m, x, y, size, -0.19, 10);
    m.rotation.z = angle;
  }
}
