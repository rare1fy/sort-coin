// 《里维埃拉筹码社 · Riviera Vintage Club》 Physically Grounded HDR Post-Processing Pipeline:
// Engineered from Real-Time Rendering 4th Ed (Ch.6/Ch.7) & Google Filament (Ch.7/Ch.8):
// 1. 4× MSAA Half-Float Linear HDR Beauty Render Pass (razor-crisp coins, inlay & brass bevels)
// 2. Half-Resolution Opaque Linear Depth Pass -> 12-Tap Interleaved-Gradient-Noise Screen-Space Contact AO (SSAO)
//    with range-clamped anti-halo falloff & Filament specular-preserving chromatic crevice shading
// 3. Whisper-Subtle High-Threshold HDR Specular Glint Bloom (threshold 1.55, strength 0.085)
// 4. Khronos PBR Neutral Filmic Tone Mapping + Subtle Warm-Key/Cool-Shadow Split-Grade + Triangular 8-Bit Dither

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const RivieraContactAOGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 60.0 },
    uTanHalfFov: { value: 0.296 },
    uAspect: { value: 0.5 },
    uAoStrength: { value: 0.62 },
    uExposure: { value: 1.06 },
    uVignette: { value: 0.24 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uNear;
    uniform float uFar;
    uniform float uTanHalfFov;
    uniform float uAspect;
    uniform float uAoStrength;
    uniform float uExposure;
    uniform float uVignette;
    varying vec2 vUv;

    // Three.js RGBADepthPacking exact unpack
    float unpackRGBAToDepth(const in vec4 v) {
      return dot(v, vec4(1.0 / (256.0 * 256.0 * 256.0), 1.0 / (256.0 * 256.0), 1.0 / 256.0, 1.0));
    }

    float getLinearDepth(vec2 uv) {
      float fragCoordZ = unpackRGBAToDepth(texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))));
      float viewZ = (uNear * uFar) / max(0.0001, uFar - fragCoordZ * (uFar - uNear));
      return viewZ;
    }

    vec3 reconstructViewPos(vec2 uv, float linearZ) {
      vec2 ndc = uv * 2.0 - 1.0;
      float vx = ndc.x * linearZ * uTanHalfFov * uAspect;
      float vy = ndc.y * linearZ * uTanHalfFov;
      return vec3(vx, vy, -linearZ);
    }

    // Jorge Jimenez Interleaved Gradient Noise (RTR4 Ch.6 — ultra-low-discrepancy per-pixel kernel rotation)
    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    // 12-Tap Golden-Angle Horizon/Contact SSAO with range-clamped anti-halo falloff (uniform control flow -> zero X3595!)
    float computeContactAO(vec2 uv) {
      float z0 = getLinearDepth(uv);
      float validMask = step(z0, uFar * 0.96);

      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec3 p0 = reconstructViewPos(uv, z0);

      // Depth-aware tangent normal reconstruction (picks closer neighbor to eliminate silhouette edge artifacts!)
      float zL = getLinearDepth(uv - vec2(texel.x * 1.5, 0.0));
      float zR = getLinearDepth(uv + vec2(texel.x * 1.5, 0.0));
      float zD = getLinearDepth(uv - vec2(0.0, texel.y * 1.5));
      float zU = getLinearDepth(uv + vec2(0.0, texel.y * 1.5));

      vec3 dx = (abs(zR - z0) < abs(z0 - zL))
        ? (reconstructViewPos(uv + vec2(texel.x * 1.5, 0.0), zR) - p0)
        : (p0 - reconstructViewPos(uv - vec2(texel.x * 1.5, 0.0), zL));
      vec3 dy = (abs(zU - z0) < abs(z0 - zD))
        ? (reconstructViewPos(uv + vec2(0.0, texel.y * 1.5), zU) - p0)
        : (p0 - reconstructViewPos(uv - vec2(0.0, texel.y * 1.5), zD));
      vec3 n = normalize(cross(dx, dy));

      float angle0 = ign(gl_FragCoord.xy) * 6.2831853;
      const float GOLDEN_ANGLE = 2.39996323;
      const float WORLD_RADIUS = 0.28;
      // Convert world contact radius into UV radius at current depth
      float uvRadY = WORLD_RADIUS / max(0.5, z0 * uTanHalfFov * 2.0);
      vec2 maxUvRad = vec2(uvRadY / max(0.25, uAspect), uvRadY);
      maxUvRad = clamp(maxUvRad, texel * 3.0, texel * 26.0);

      float occ = 0.0;
      for (int i = 0; i < 12; i++) {
        float fi = (float(i) + 0.5) / 12.0;
        float r = sqrt(fi);
        float a = angle0 + float(i) * GOLDEN_ANGLE;
        vec2 off = vec2(cos(a), sin(a)) * r * maxUvRad;
        vec2 suv = uv + off;
        float zs = getLinearDepth(suv);
        vec3 ps = reconstructViewPos(suv, zs);
        vec3 v = ps - p0;
        float dist = length(v);
        float inRange = step(0.008, dist) * step(dist, WORLD_RADIUS * 1.45);
        float ndv = dot(n, v / max(dist, 0.0001));
        float rangeAtten = 1.0 - smoothstep(WORLD_RADIUS * 0.35, WORLD_RADIUS * 1.45, dist);
        // Positive bias 0.08 prevents self-occlusion noise on flat tabletop & sloped oak planes!
        occ += max(0.0, ndv - 0.08) * rangeAtten * inRange;
      }

      float ao = 1.0 - clamp((occ / 12.0) * 2.35 * uAoStrength * validMask, 0.0, 0.68);
      return ao;
    }

    // Khronos PBR Neutral tone mapper — zero hue distortion on antique gold/copper & pine felt!
    vec3 pbrNeutral(vec3 color) {
      const float startCompression = 0.8 - 0.04;
      const float desaturation = 0.16;
      float x = min(color.r, min(color.g, color.b));
      float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
      color -= offset;
      float peak = max(color.r, max(color.g, color.b));
      if (peak < startCompression) return color;
      const float d = 1.0 - startCompression;
      float newPeak = 1.0 - d * d / (peak + d - startCompression);
      color *= newPeak / peak;
      float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
      return mix(color, vec3(newPeak), g);
    }

    vec3 linearToSrgb(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    void main() {
      vec4 raw = texture2D(tDiffuse, vUv);
      vec3 col = raw.rgb;

      // Apply Filament Ch.7 Specular-Preserving Chromatic Contact AO (grounds coins, walls, grooves & button!)
      float ao = computeContactAO(vUv);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float specProtect = 1.0 - smoothstep(0.68, 1.45, lum) * 0.62;
      float effAo = mix(1.0, ao, specProtect);
      // Warm-dark chromatic crevice tint (Color & Light Ch.3: shadows are chromatic darks, NEVER dead neutral gray!)
      vec3 aoTint = mix(vec3(0.32, 0.28, 0.24), vec3(1.0), effAo);
      col *= mix(vec3(effAo), aoTint, 0.22);

      // Exposure & subtle editorial parlor-lamp corner falloff (focused center glow, rich velvety corners!)
      col *= uExposure;
      vec2 p = vUv * 2.0 - 1.0;
      // Slightly off-center sunlit pool favoring upper-left-to-center like Concept D!
      vec2 pOff = (p - vec2(-0.10, 0.06)) * vec2(0.78, 0.90);
      float r2 = dot(pOff, pOff);
      float vig = 1.0 - smoothstep(0.36, 1.50, r2) * uVignette;
      col *= vig;

      // Whisper-subtle Warm-Highlight / Cool-Shadow editorial split-grade (Color & Light Ch.3)
      float toneLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.97, 0.99, 1.03);
      vec3 hiTint = vec3(1.025, 1.005, 0.975);
      col *= mix(shadowTint, hiTint, smoothstep(0.08, 0.75, toneLum));

      // Filmic Khronos PBR Neutral tone mapping + subtle editorial contrast S-curve
      col = pbrNeutral(max(col, vec3(0.0)));
      col = linearToSrgb(col);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.11);

      // Triangular-PDF 8-bit dither (RTR4 Ch.7 — eliminates gradient banding on smooth pine baize!)
      float n1 = ign(gl_FragCoord.xy);
      float n2 = ign(gl_FragCoord.xy + vec2(17.0, 31.0));
      col += (n1 - n2) * (0.75 / 255.0);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), raw.a);
    }
  `,
};

export class CasinoPostPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly depthRT: THREE.WebGLRenderTarget;
  private readonly depthMat: THREE.MeshDepthMaterial;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    cssW: number,
    cssH: number,
    dpr: number,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera as THREE.PerspectiveCamera;

    const rw = Math.max(1, Math.round(cssW * dpr));
    const rh = Math.max(1, Math.round(cssH * dpr));

    this.rt = new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
      colorSpace: THREE.LinearSRGBColorSpace,
    });

    // Half-resolution opaque depth buffer for fast, zero-MSAA-conflict Contact SSAO!
    const dw = Math.max(1, Math.round(rw * 0.5));
    const dh = Math.max(1, Math.round(rh * 0.5));
    this.depthRT = new THREE.WebGLRenderTarget(dw, dh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
    });
    this.depthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
    });

    this.composer = new EffectComposer(renderer, this.rt);
    this.composer.setPixelRatio(1);
    this.composer.setSize(rw, rh);

    this.composer.addPass(new RenderPass(scene, camera));

    // Whisper-subtle specular glint bloom (high threshold 1.55, low strength 0.085 -> zero greasy haze!)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(rw, rh), 0.085, 0.25, 1.55);
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(RivieraContactAOGradeShader);
    this.grade.uniforms.tDepth.value = this.depthRT.texture;
    this.grade.uniforms.uResolution.value.set(rw, rh);
    this.composer.addPass(this.grade);
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    const rw = Math.max(1, Math.round(cssW * dpr));
    const rh = Math.max(1, Math.round(cssH * dpr));
    this.composer.setSize(rw, rh);
    this.bloom.setSize(rw, rh);
    this.depthRT.setSize(Math.max(1, Math.round(rw * 0.5)), Math.max(1, Math.round(rh * 0.5)));
    this.grade.uniforms.uResolution.value.set(rw, rh);
  }

  private renderOpaqueDepthPass(): void {
    // Temporarily hide transparent decals & invisible raycast hit meshes so ONLY real solid 3D geometry writes depth!
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((obj) => {
      if (!obj.visible) return;
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        const mat = mesh.material as THREE.Material | THREE.Material[];
        const isNonOpaque = Array.isArray(mat)
          ? mat.some((m) => m.transparent || !m.visible || !m.depthWrite)
          : (mat.transparent || !mat.visible || !mat.depthWrite);
        if (isNonOpaque) {
          obj.visible = false;
          hidden.push(obj);
        }
      }
    });

    const prevBg = this.scene.background;
    const prevOverride = this.scene.overrideMaterial;
    const prevTarget = this.renderer.getRenderTarget();
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();

    this.scene.background = null;
    this.scene.overrideMaterial = this.depthMat;
    this.renderer.setRenderTarget(this.depthRT);
    // Clear RGBA to (1,1,1,1) = far depth 1.0
    this.renderer.setClearColor(0xffffff, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, this.camera);

    this.scene.overrideMaterial = prevOverride;
    this.scene.background = prevBg;
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevClearColor, prevClearAlpha);

    for (let i = 0; i < hidden.length; i++) {
      hidden[i].visible = true;
    }
  }

  render(): void {
    this.renderOpaqueDepthPass();

    this.grade.uniforms.uNear.value = this.camera.near;
    this.grade.uniforms.uFar.value = this.camera.far;
    this.grade.uniforms.uAspect.value = this.camera.aspect;
    this.grade.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));

    this.composer.render();
  }

  dispose(): void {
    this.bloom.dispose();
    this.depthMat.dispose();
    this.depthRT.dispose();
    this.rt.dispose();
    this.composer.dispose();
  }
}
