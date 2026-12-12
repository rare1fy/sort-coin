import * as T from 'three';
import { HAS_DOM, makeCanvas } from '../../platform';
import { DISTANCE, PITCH, slotX, slotY, cos, sin, perspective, unproject, type EnamelLayout } from './layout';
import { tray, lid, plunger } from './model';
import { Lid, glassShell } from './ornaments';
import { grainMap, material, felt, glassMaterial } from './surface';
import { CoinBatch, giltText } from './coins';

function flatLayer(map: T.Texture) {
  const m = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { art: { value: map } },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `uniform sampler2D art; varying vec2 vUv;void main(){gl_FragColor=texture2D(art,vUv);}`,
    }),
  );
  m.frustumCulled = false;
  return m;
}

export class EnamelTable {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(45, 1, 3, 36);
  private grain = grainMap();
  private floor = felt(this.grain);
  private decal = new T.CanvasTexture(makeCanvas(1536, 512));
  private shadow = new T.CanvasTexture(makeCanvas(2, 2));
  private finish = material(this.grain, this.decal, this.shadow);
  private covers = {
    [Lid.Lock]: lid(Lid.Lock),
    [Lid.Crown]: lid(Lid.Crown),
    [Lid.Hourglass]: lid(Lid.Hourglass),
    [Lid.Star]: lid(Lid.Star),
  };
  private glass = glassShell();
  private crystal = glassMaterial();
  private lids = Array.from({ length: 15 }, () => {
    const wood = new T.Mesh(this.covers[Lid.Lock], this.finish);
    const shell = new T.Mesh(this.glass, this.crystal);
    wood.add(shell);
    return { wood, shell, kind: Lid.Lock as Lid };
  });
  private base = new T.Mesh(plunger(false), this.finish);
  private cap = new T.Mesh(plunger(true), this.finish);
  private hud = new T.CanvasTexture(makeCanvas(2, 2));
  private overlay = new T.Scene();
  private label = '';
  private scale = 1;
  private L!: EnamelLayout;
  private board = new T.Group();
  readonly batch: CoinBatch;
  readonly ctx: CanvasRenderingContext2D = this.hud.image.getContext('2d');
  readonly shade: CanvasRenderingContext2D = this.shadow.image.getContext('2d');
  invalidated = true;

  static create(canvas: HTMLCanvasElement, font: string) {
    const options: WebGLContextAttributes = { alpha: false, antialias: true, depth: true, stencil: false };
    // A 2D context remains available to the old renderer when WebGL is disabled.
    let gl: WebGLRenderingContext | null = null;
    // The mini-game adapter implements WebGL1. Probe extension support on a
    // spare canvas before taking ownership of the display on older devices.
    if (HAS_DOM) gl = canvas.getContext('webgl2', options);
    if (!gl) {
      const probe = makeCanvas(2, 2).getContext('webgl', options);
      if (!probe?.getExtension('ANGLE_instanced_arrays')) return null;
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      gl = canvas.getContext('webgl', options);
    }
    if (!gl) return null;
    return new EnamelTable(canvas, gl, font);
  }

  private constructor(
    canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
    private font: string,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: false });
    this.renderer.autoClear = false;
    const cloth = new T.Mesh(new T.PlaneGeometry(2, 2), this.floor);
    cloth.frustumCulled = false;
    cloth.renderOrder = -2;
    this.scene.add(cloth, this.board, this.cap, this.base);
    this.board.add(new T.Mesh(tray(), this.finish), ...this.lids.map((l) => l.wood));
    this.camera.position.set(0, -DISTANCE * sin, DISTANCE * cos);
    this.camera.rotation.x = PITCH;
    const derivatives = this.renderer.capabilities.isWebGL2 || !!gl.getExtension('OES_standard_derivatives');
    this.batch = new CoinBatch(font);
    for (const shader of [this.batch.mesh.material, this.finish]) {
      shader.extensions.derivatives = derivatives;
      shader.defines.PIXEL_FOOTPRINT = derivatives ? 1 : 0;
    }
    this.board.add(this.batch.mesh);
    for (const tex of [this.shadow, this.hud, this.decal]) {
      tex.generateMipmaps = false;
      tex.minFilter = T.LinearFilter;
    }
    this.overlay.add(flatLayer(this.hud));
    if (HAS_DOM) {
      document.fonts.load('900 24px MintRounded').then(() => {
        this.batch.clearFontCache();
        this.label = '';
        this.invalidated = true;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        this.invalidated = true;
      });
    }
  }

  resize(L: EnamelLayout, dpr: number) {
    this.L = L;
    this.invalidated = true;
    // Three floors fractional backing sizes by default. Round once for
    // both layers so that a HUD texel always maps to one physical pixel.
    this.renderer.setSize(Math.round(L.W * dpr), Math.round(L.H * dpr), false);
    for (const tex of [this.hud, this.shadow]) {
      tex.dispose();
      const ratio = tex === this.hud ? dpr : Math.min(2, dpr);
      tex.image.width = Math.round(L.W * ratio);
      tex.image.height = Math.round(L.H * ratio);
    }
    const shadeScale = Math.min(2, dpr);
    this.shade.setTransform(shadeScale, 0, 0, shadeScale, 0, 0);
    const cam = this.camera;
    cam.aspect = L.W / L.H;
    cam.fov = (2 * Math.atan(L.H / (2 * L.scale * DISTANCE)) * 180) / Math.PI;
    cam.updateProjectionMatrix();
    cam.projectionMatrix.elements[9] = (2 * L.centerY) / L.H - 1;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    this.floor.uniforms.screen.value.set(L.W, L.H);
    this.floor.uniforms.board.value.set(L.W / 2, L.centerY, L.scale, 0);
    const { y, z } = unproject(L, L.dealCx, L.dealCy, -0.36);
    this.scale = L.dealW / (3 * perspective(y, z) * L.scale);
    this.base.position.set(0, y, z);
    this.base.scale.setScalar(this.scale);
    this.cap.scale.copy(this.base.scale);
  }

  private drawLabel(text: string) {
    this.label = text;
    const c: CanvasRenderingContext2D = this.decal.image.getContext('2d');
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, 768, 256);
    if (text === '发币') {
      for (const [x, y, angle] of [
        [223, 143, 0.22],
        [176, 102, -0.48],
      ]) {
        c.save();
        c.translate(x, y);
        c.rotate(angle);
        c.scale(1, 0.76);
        for (let k = 13; k >= 0; k -= 13) {
          const g = c.createLinearGradient(0, -54, 0, 54);
          g.addColorStop(0, '#fff8a0');
          g.addColorStop(0.4, '#ffd934');
          g.addColorStop(1, '#ed8900');
          c.fillStyle = k ? '#ad4d02' : g;
          c.strokeStyle = k ? '#812a05' : '#ffef8a';
          c.lineWidth = 6;
          c.beginPath();
          c.arc(0, k, 53, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        }
        c.fillStyle = '#fff2a0';
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = i * Math.PI * 0.2 - 1.57,
            r = i % 2 ? 16 : 33;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.fill();
        c.restore();
      }
      giltText(c, text, 465, 131, 158, this.font, 346);
    } else giltText(c, text, 384, 131, 133, this.font, 548);
    this.decal.needsUpdate = true;
  }

  begin(button: string, press: number, shakeX: number, shakeY: number) {
    this.invalidated = false;
    const L = this.L;
    this.ctx.clearRect(0, 0, this.hud.image.width, this.hud.image.height);
    this.shade.clearRect(0, 0, L.W, L.H);
    this.batch.begin();
    this.board.position.set(shakeX / L.scale, -shakeY / L.scale, 0);
    for (const lid of this.lids) lid.wood.visible = false;
    this.base.visible = this.cap.visible = !!button;
    this.floor.uniforms.button.value.set(L.dealCx, L.dealCy, L.dealW / 3, button ? 1 : 0);
    this.cap.position.copy(this.base.position);
    this.cap.position.z -= press * 0.188 * this.scale;
    this.finish.uniforms.press.value = press;
    if (this.label !== button && button) this.drawLabel(button);
  }

  visibleLid(i: number) {
    const lid = this.lids[i];
    return lid?.wood.visible ? lid.kind : null;
  }

  cover(i: number, kind: Lid, shake = 0, u = 0) {
    const { wood: m, shell } = this.lids[i];
    this.lids[i].kind = kind;
    m.geometry = this.covers[kind];
    shell.visible = kind === Lid.Hourglass;
    m.visible = true;
    m.position.set(slotX(i) + shake / this.L.scale, slotY(i) + u * 0.75, 1.12 * u);
    m.rotation.x = u * 1.15;
    m.scale.setScalar(1 - u * u);
  }

  draw() {
    const r = this.renderer;
    r.clear();
    this.shadow.needsUpdate = true;
    this.batch.flush();
    // The tray, lining, lids and all coins share one depth buffer.
    r.render(this.scene, this.camera);
    this.hud.needsUpdate = true;
    r.render(this.overlay, this.camera);
  }
}
