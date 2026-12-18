import * as T from 'three';
import { CoinType } from '../../core/types';
import { HAS_DOM, TOUCH_WEB, makeCanvas } from '../../platform';
import { BARREL_HALF_DEPTH, COIN_PROFILE, COIN_TILT, PITCH, type Point3 } from './layout';
import { windowLight } from './surface';

// The same 14 pigments repeat as the campaign advances. Keep pink (7)
// and ice blue (13) distinct even when only a sliver of the rim is visible.
export const colors = [
  '#e52423',
  '#087bea',
  '#ffbc07',
  '#6ac51b',
  '#ff720d',
  '#a243dd',
  '#fc63ae',
  '#08c6ab',
  '#900f42',
  '#3533a7',
  '#a26416',
  '#159454',
  '#80daff',
  '#6b7085',
];
export const colorOf = (tier: number) => colors[(Math.max(1, tier) - 1) % colors.length];
const pigments = colors.map((hex) =>
  new T.Color().setHex(parseInt(hex.slice(1), 16), T.SRGBColorSpace).convertLinearToSRGB(),
);
const slate = new T.Color(0.19, 0.28, 0.37);
const poolSize = 320;
const side = 8;
const desktop = HAS_DOM && !TOUCH_WEB;
const tile = desktop ? 256 : TOUCH_WEB ? 160 : 128;

// Non-WebGL devices use the same pigments. Keep the sprite's moulded
// edge and white reflections by treating its centre as the unlit colour.
// Run once during sprite loading, never in the animation loop.
export function tintCoinSprite(img: HTMLImageElement, tier: number): HTMLCanvasElement | HTMLImageElement {
  const { width, height } = img;
  try {
    const canvas: HTMLCanvasElement = makeCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, width, height);
    const pixels = image.data;
    const center = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    const mid = pixels[center] + pixels[center + 1] + pixels[center + 2];
    if (!mid || mid === 765) return img;
    const hex = parseInt(colorOf(tier).slice(1), 16);
    const rgb = [hex >> 16, (hex >> 8) & 255, hex & 255];
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue;
      const value = pixels[i] + pixels[i + 1] + pixels[i + 2];
      const shade = Math.min(1, value / mid);
      const light = Math.max(0, (value - mid) / (765 - mid));
      for (let k = 0; k < 3; k++) pixels[i + k] = rgb[k] * shade + (255 - rgb[k]) * light;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  } catch {
    // Some mini-game canvases can draw a sprite but don't allow pixel reads.
    return img;
  }
}

export function giltText(
  ctx: CanvasRenderingContext2D,
  txt: string,
  x: number,
  y: number,
  height: number,
  font: string,
  maxWidth: number,
) {
  ctx.save();
  ctx.font = '900 ' + height + 'px ' + font;
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Leave Chinese counters open at phone sizes. The raised die is useful
  // on numeral-only coin faces where strokes have room to breathe.
  if (/[^0-9]/.test(txt)) {
    if (height >= 18) {
      ctx.fillStyle = '#36120491';
      ctx.fillText(txt, x, y + height * 0.064, maxWidth);
    }
    ctx.fillStyle = '#fff6d9';
    ctx.fillText(txt, x, y, maxWidth);
    ctx.restore();
    return;
  }
  // A narrow gold bevel and a deep offset shadow keep the embossed edge
  // readable when the face is foreshortened.
  ctx.lineWidth = height * 0.042;
  ctx.strokeStyle = '#270b01a8';
  ctx.strokeText(txt, x + 0.018 * height, y + 0.076 * height, maxWidth);
  ctx.strokeStyle = '#612300';
  ctx.strokeText(txt, x, y + 0.052 * height, maxWidth);
  ctx.strokeStyle = '#b46512';
  ctx.strokeText(txt, x, y + 0.028 * height, maxWidth);
  ctx.strokeStyle = '#ffda7e';
  ctx.lineWidth = height * 0.034;
  ctx.strokeText(txt, x, y, maxWidth);
  ctx.strokeStyle = '#fff7cc';
  ctx.lineWidth = height * 0.015;
  ctx.strokeText(txt, x, y - 0.012 * height, maxWidth);
  const grad = ctx.createLinearGradient(0, y - height * 0.39, 0, y + height * 0.37);
  grad.addColorStop(0, '#fffff7');
  grad.addColorStop(0.65, '#fff0cf');
  grad.addColorStop(1, '#ffdc99');
  ctx.fillStyle = grad;
  ctx.fillText(txt, x, y, maxWidth);
  ctx.restore();
}

function disc() {
  // Rings run from the back stamp over the reeded edge to the convex face.
  // The grooves are shaded on the cylindrical wall, never stamped onto the face.
  const geo = new T.BufferGeometry();
  const pos: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  const segments = desktop ? 96 : TOUCH_WEB ? 48 : 40;
  // At phone scale the narrowest rings fall on the same pixel. Keep both
  // normal discontinuities at the gold rim and the full rotating reverse.
  const rings = desktop ? COIN_PROFILE : COIN_PROFILE.filter((_, i) => i !== 1 && i !== 3 && i !== 4);
  let ring = 0;
  let prevFinish = -1;
  for (const s of [-1, 1]) {
    for (const [radius, z, angle, finish] of s < 0 ? rings : [...rings].reverse()) {
      for (let j = 0; j < segments; j++) {
        const a = (j / segments) * Math.PI * 2,
          c = Math.cos(a),
          t = Math.sin(a);
        pos.push(radius * c, radius * t, (z + BARREL_HALF_DEPTH) * s);
        normals.push(Math.sin(angle) * c, Math.sin(angle) * t, Math.cos(angle) * s, finish);
        if (ring > 0 && finish + prevFinish !== 1) {
          const u = ring * segments + j,
            b = ring * segments + ((j + 1) % segments);
          if (ring !== 1) indices.push(u - segments, b - segments, u);
          if (radius !== 0) indices.push(b - segments, b, u);
        }
      }
      ring++;
      prevFinish = finish;
    }
  }
  geo.setIndex(indices);
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  // Position, normal+finish, stamp, colour, and a matrix fit WebGL1's 8 slots.
  geo.setAttribute('normalFinish', new T.Float32BufferAttribute(normals, 4));
  geo.setAttribute(
    'stamp',
    new T.InstancedBufferAttribute(new Float32Array(poolSize * 4), 4).setUsage(T.DynamicDrawUsage),
  );
  return geo;
}

const vertexShader = `
varying vec3 clipPos;
attribute vec4 stamp;
attribute vec4 normalFinish;
varying vec3 p,n,paint,eye;
varying vec4 mark;
varying float metal, below;
void main(){
  p=position;
  n=normalMatrix*mat3(instanceMatrix)*normalFinish.xyz;
  paint=instanceColor;
  mark=stamp;
  metal=normalFinish.w;
  vec4 board=instanceMatrix*vec4(position,1.);
  below=-board.z;
  vec4 mv=modelViewMatrix*board;
  eye=-mv.xyz;
  gl_Position=projectionMatrix*mv;
  clipPos=gl_Position.xyw;
}`;

const fragmentShader = `
uniform sampler2D digits;
${windowLight}
varying vec3 p,n,paint,eye;
varying vec4 mark;
varying float metal, below;
// Integrate sub-pixel stripes over the fragment footprint. Geometry MSAA
// alone does not sample a procedurally shaded bevel more than once.
float footprint(float x){
  #if PIXEL_FOOTPRINT
    return fwidth(x);
  #else
    return 0.;
  #endif
}
float band(float d,float w){
  float halfWidth=w*.76;
  float aa=max(w*.24,.55*footprint(d));
  return 1.-smoothstep(halfWidth-aa,halfWidth+aa,abs(d));
}
void main(){
  float keyLight=windowLight();
  vec3 N=normalize(n);
  vec3 V=normalize(eye);
  vec3 R=reflect(-V,N);
  float r=length(p.xy);
  vec3 c;
  float roll=dot(N,vec3(-.56,.66,.50));
  vec3 base=paint;
  if(mark.z>.5) base=.54+.44*cos(2.5*(p.x+p.y)+vec3(0.,2.,4.));
  if(metal>.5){
    // Rounded gold lips frame a coloured, milled barrel. Its centre band
    // carries the denomination colour even when the next face covers it.
    float k=R.x*.82+R.y*.59+R.z*.72;
    float phase=atan(p.y,p.x)*84.;
    float ridges=sin(phase)*(1.-smoothstep(1.9,3.35,footprint(phase)));
    float freq=footprint(k);
    float v=.53+.21*cos(k*4.)*(1.-smoothstep(.28,.96,freq))
      +.062*cos(k*9.)*(1.-smoothstep(.12,.43,freq))+.15*roll;
    v+=.39*band(k-.73,.34)+.24*band(k+.68,.37);
    vec3 gold=mix(vec3(.37,.137,.018),vec3(1.,.72,.28),clamp(v,0.,1.));
    gold+=vec3(.38,.52,.84)*smoothstep(.72,1.18,v);
    gold+=vec3(.32,.27,.18)*band(k-.70,.42);
    gold=mix(gold,gold*base*1.16,.56*(1.-mark.y));
    float side=abs(p.z)/${BARREL_HALF_DEPTH};
    float reflection=N.x-.47*V.x-p.z*.42;
    float shine=band(reflection+.42,.29);
    float glint=band(reflection+.407,.096);
    vec3 enamel=base*(.64+.49*roll+.065*ridges);
    enamel*=.78+.26*smoothstep(-.97,.52,p.z/${BARREL_HALF_DEPTH});
    enamel+=vec3(.235,.252,.28)*shine+vec3(.35,.36,.39)*glint;
    enamel+=.17*base*band(p.z+.012,.072);
    enamel+=vec3(.10,.11,.13)*band(N.x-.63,.123);
    enamel*=1.-.23*smoothstep(.40,.74,side);
    float edge=max(.08,.55*footprint(side));
    c=mix(enamel,gold,smoothstep(.71-edge,.71+edge,side));
    c+=vec3(.32,.31,.23)*band(side-.84,.13)*(.74+.26*ridges);
    c+=vec3(.31,.28,.25)*shine*max(0.,p.y)*smoothstep(.82,1.1,side);
    // The next coin cuts off the light along the leading edge of each band.
    c*=1.-.42*smoothstep(.51,1.15,p.z/${BARREL_HALF_DEPTH})*(1.-mark.y);
    c+=vec3(.19,.2,.23)*band(N.x-.76,.097)*band(side-.68,.36);
    c*=keyLight;
  }else{
    float t=p.y*.76-p.x*.46;
    float light=.89+.39*t+.13*roll-.092*r;
    c=base*light+vec3(.115,.106,.09)*smoothstep(.06,.94,t);
    c*=1.-.39*smoothstep(.75,.91,r);
    c+=base*.25*band(r-.85,.031);
    c+=vec3(.36,.26,.13)*band(r-.906,.019);
    // A pair of rectangular studio windows moves over the dome with its normal.
    vec2 q=N.xy - V.xy*.31 + p.xy*.287 + vec2(0.,${Math.sin(COIN_TILT - PITCH) - 0.242});
    vec2 h=mat2(.891,-.454,.454,.891)*(q-vec2(-.25,.002));
    float window=band(h.x,.099)*band(h.y,.131)*smoothstep(.003,.012,abs(h.x+.012))*smoothstep(.002,.01,abs(h.y-.047));
    c+=vec3(.61,.64,.69)*window*(.22+.78*mark.y);
    c+=vec3(.28,.29,.32)*band(length(q-vec2(.295,-.463)),.043);
    c+=vec3(.15,.17,.18)*band(length(q-vec2(-.313,.08)),.14);
    c+=vec3(.13,.15,.15)*band(length(q-vec2(-.29,.005)),.28);
    c+=vec3(.32,.24,.15)*band(r-.835,.022)*max(0.,-t);
    c+=vec3(.075,.093,.122)*band(r-.77,.096)*max(0.,p.x-p.y);
    c*=keyLight;
    if(mark.x>=0.){
      vec2 uv=p.xy*.5*vec2(sign(p.z),.97)+vec2(.5,.489);
      const float tiles=${side.toFixed(1)};
      // Perspective interpolation can land just below an integer row boundary.
      float id=floor(mark.x+.5);
      vec2 cell=vec2(mod(id,tiles),tiles-1.-floor(id/tiles));
      vec4 d=texture2D(digits,(cell+uv)/tiles);
      c=mix(c,d.rgb,d.a);
    }
  }
  // Tight occlusion from the next coin, leaving the broad coloured band intact.
  float crown=smoothstep(.48,.97,p.y-.085*p.x);
  c*=mix(.53+.47*crown,1.,mark.y);
  c*=1.-.14*smoothstep(.38,1.,p.x-.38*p.y);
  // As the front disc rises, a slim reflection crosses its enamel and milled rim.
  if(mark.w>.001){
    float rake=p.x-.38*p.y-3.5*mark.w+1.23;
    float gloss=1.-smoothstep(.035,.29,abs(rake));
    c+=vec3(.11,.105,.075)*mark.w+vec3(.34,.31,.21)*gloss*min(1.,mark.w*8.)*(.3+.7*mark.y);
  }
  // The maple lip shades the submerged rim. Use tray-space depth so
  // the occlusion follows a moving coin and clears on lift.
  c*=1.-.4*smoothstep(.12,.44,below)*smoothstep(.52,.92,r);
  gl_FragColor=vec4(c,1.);
}`;

export class CoinBatch {
  private canvas = makeCanvas(side * tile, side * tile);
  private atlas = new T.CanvasTexture(this.canvas);
  private cells = new Map<string, number>();
  private matrix = new T.Object3D();
  readonly mesh = new T.InstancedMesh(
    disc(),
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { digits: { value: this.atlas } },
    }),
    poolSize,
  );
  private stamp = this.mesh.geometry.getAttribute('stamp') as T.InstancedBufferAttribute;
  private frameLabels = new Set<string>();
  constructor(private font: string) {
    // Sample the full-resolution stamp, avoiding trilinear blur on the
    // small, steeply tilted lettering.
    this.atlas.generateMipmaps = false;
    this.atlas.minFilter = T.LinearFilter;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.setColorAt(0, pigments[0]);
  }

  clearFontCache() {
    this.cells.clear();
  }

  begin() {
    this.mesh.count = 0;
    this.frameLabels.clear();
  }

  private cell(text: string) {
    this.frameLabels.add(text);
    const prev = this.cells.get(text);
    if (prev !== undefined) return prev;
    let i = this.cells.size;
    if (i >= side * side) {
      for (const [key, id] of this.cells)
        if (!this.frameLabels.has(key)) {
          this.cells.delete(key);
          i = id;
          break;
        }
    }
    const ctx = this.canvas.getContext('2d');
    const x = (i % side) * tile,
      y = Math.floor(i / side) * tile;
    ctx.clearRect(x, y, tile, tile);
    giltText(
      ctx,
      text,
      x + tile / 2,
      y + tile * 0.505,
      tile * (text.length === 1 ? 0.651 : 0.495),
      this.font,
      tile * 0.73,
    );
    this.cells.set(text, i);
    this.atlas.needsUpdate = true;
    return i;
  }

  put(
    type: CoinType,
    tier: number,
    stage: number,
    position: Point3,
    w: number,
    h: number,
    front: boolean,
    turn = 0,
    tilt = COIN_TILT,
    spin = 0,
    light = 0,
  ) {
    const i = this.mesh.count;
    if (i >= poolSize || w < 0.01 || h < 0.01) return;
    const hidden = type === CoinType.Hidden && stage > 0;
    const rainbow = type === CoinType.Rainbow;
    const m = this.matrix;
    m.position.set(position.x, position.y, position.z);
    m.scale.set(w * 0.5, h * 0.5, w * 0.5);
    m.rotation.set(tilt, turn, spin, 'ZXY');
    m.updateMatrix();
    this.mesh.setMatrixAt(i, m.matrix);
    this.mesh.setColorAt(i, hidden ? slate : pigments[(Math.max(1, tier) - 1) % pigments.length]);
    const text = hidden ? '?' : rainbow ? '★' : String(tier);
    this.stamp.setXYZW(i, front ? this.cell(text) : -1, front ? 1 : 0, rainbow ? 1 : 0, light);
    this.mesh.count++;
  }

  flush() {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.stamp.needsUpdate = true;
  }
}
