// 《里维埃拉筹码社 · Riviera Vintage Club》 Physically Grounded Parlor Studio & High-Contrast IBL:
// Built directly on principles from Color & Light (Gurney), How to Render (Robertson), Light for Visual Artists (Yot),
// Physically Based Rendering in Filament (Google), and Real-Time Rendering 4th Ed:
// - Single dominant 3/4 upper-left-back Warm Parlor Window Key Light (~5.5:1 Key:Fill) casting crisp +X/+Z shadows
// - Cool-sky chromatic shadow fill (Warm-Cool Polarity — zero washed-out flat ambient, zero muddy black)
// - Physical inverse-square overhead brass parlor pendant SpotLight pool concentrating light on the tray & Bakelite button
// - High-contrast studio PMREM dome with sharp Reflected Horizon Line + dark negative-fill baffles so milled metal gleams!

import * as THREE from 'three';

export interface MintStudio {
  envTex: THREE.Texture;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  spotAccent: THREE.SpotLight;
}

/**
 * Generates a High-Contrast Parisian Parlor Studio PMREM HDRI:
 * Following Scott Robertson's "Reflected Horizon Line" & Google Filament's Split-Sum IBL discipline:
 * - Deep velvet pine-green & oiled walnut lower hemisphere (prevents milky washed-out metal)
 * - Crisp warm-to-cool horizon transition with deliberate dark negative-fill studio baffles
 * - Focused sunlit upper-left window softbox + narrow warm overhead brass lamp strip for authentic minted metal sheen
 * - Subtle cool-slate opposite fill edge so shadowed metallic bevels stay legible without flattening form
 */
function buildRivieraMetalEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;

        // Deep grounded lower hemisphere (pine baize + dark walnut) -> rich dark metallic contrast!
        vec3 floorCol = vec3(0.022, 0.055, 0.038);
        vec3 wallLow  = vec3(0.085, 0.058, 0.036);
        // Subtle cool-neutral parlor upper room -> crisp Reflected Horizon Line for metallic coins & brass!
        vec3 wallHigh = vec3(0.14, 0.135, 0.13);
        vec3 ceilCol  = vec3(0.065, 0.072, 0.084);

        vec3 col;
        if (y < 0.0) {
          col = mix(wallLow, floorCol, smoothstep(0.0, 0.55, -y));
        } else {
          // Sharp reflected horizon band at y = 0.0..0.14 (How to Render Ch.4!)
          float hBreak = smoothstep(0.0, 0.12, y);
          vec3 upper = mix(wallHigh, ceilCol, smoothstep(0.12, 0.85, y));
          col = mix(wallLow, upper, hBreak);
        }

        // 1. Primary Sunlit French Parlor Window Softbox (upper-left-back -> matches Key Light!)
        vec3 winDir = normalize(vec3(-0.52, 0.74, -0.42));
        float wCore = smoothstep(0.86, 0.965, dot(d, winDir));
        float wHalo = smoothstep(0.68, 0.92, dot(d, winDir));
        col += vec3(5.8, 5.15, 4.15) * wCore + vec3(0.95, 0.86, 0.70) * wHalo;

        // 2. Focused Overhead Warm Brass Lamp Specular Strip (sculpts raised coin rims & Bakelite bevels)
        vec3 lampDir = normalize(vec3(-0.10, 0.95, 0.28));
        float wLamp = smoothstep(0.90, 0.985, dot(d, lampDir));
        col += vec3(4.2, 3.65, 2.65) * wLamp;

        // 3. Subtle Cool-Ivory Grazing Rim Fill on opposite right-front side (Warm-Cool Polarity!)
        vec3 coolDir = normalize(vec3(0.68, 0.44, 0.58));
        float wCool = smoothstep(0.80, 0.96, dot(d, coolDir));
        col += vec3(1.15, 1.32, 1.58) * wCool;

        // 4. Negative-fill dark parlor drapery on right-back to carve crisp dark bands across shiny metal rims!
        vec3 darkDir = normalize(vec3(0.55, 0.65, -0.52));
        float wDark = smoothstep(0.55, 0.90, dot(d, darkDir));
        col *= (1.0 - 0.78 * wDark);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 40, 24), domeMat));

  // Crisp studio window softbox diffuser card (sharp edge produces clean metallic bevel reflections!)
  const cardMat1 = new THREE.MeshBasicMaterial({ color: new THREE.Color(6.2, 5.5, 4.35) });
  const card1 = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.8), cardMat1);
  card1.position.set(-5.8, 9.6, -4.0);
  card1.lookAt(0, 0, 0);
  envScene.add(card1);

  // Slim brass lamp reflection strip for crisp specular catchlights along coin faces
  const cardMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.8, 3.25, 2.35) });
  const card2 = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.4), cardMat2);
  card2.position.set(-1.0, 10.8, 3.6);
  card2.lookAt(0, 0, 0);
  envScene.add(card2);

  // Explicit black velvet studio negative-fill flags (gives bare metal unmistakable dark/bright contrast!)
  const baffleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.015, 0.018) });
  const baffle1 = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 5.2), baffleMat);
  baffle1.position.set(5.6, 6.2, -3.5);
  baffle1.lookAt(0, 0, 0);
  envScene.add(baffle1);

  const baffle2 = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 3.6), baffleMat);
  baffle2.position.set(2.5, 8.8, 6.4);
  baffle2.lookAt(0, 0, 0);
  envScene.add(baffle2);

  const rt = pmrem.fromScene(envScene, 0.012);
  domeMat.dispose();
  cardMat1.dispose();
  cardMat2.dispose();
  baffleMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

export function buildMintStudio(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  shadowSize = 2048,
): MintStudio {
  const envTex = buildRivieraMetalEnvMap(renderer);
  scene.environment = envTex;

  // 1. Dominant Warm Afternoon Parlor Window Key Light (Upper-Left-Back -> casts crisp +X/+Z shadows just like Concept D!)
  const keyLight = new THREE.DirectionalLight(0xffefd2, 3.35);
  keyLight.position.set(-5.8, 8.8, -3.6);
  keyLight.target.position.set(0.15, 0, 0.35);
  scene.add(keyLight.target);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  // Tight shadow frustum around the 3×5 tray, props & round Bakelite button for maximum texel precision!
  keyLight.shadow.camera.near = 2.0;
  keyLight.shadow.camera.far = 22.0;
  keyLight.shadow.camera.left = -4.9;
  keyLight.shadow.camera.right = 5.5;
  keyLight.shadow.camera.top = 6.2;
  keyLight.shadow.camera.bottom = -6.5;
  keyLight.shadow.bias = -0.00024;
  keyLight.shadow.normalBias = 0.014;
  keyLight.shadow.radius = 3.0;
  scene.add(keyLight);

  // 2. Restrained Cool North-Window Sky Fill (Color & Light Ch.3 Warm-Cool Polarity -> Key:Fill ~ 5.5:1!)
  const fillLight = new THREE.DirectionalLight(0xc9dcf5, 0.48);
  fillLight.position.set(5.8, 5.4, 5.2);
  scene.add(fillLight);

  // 3. Delicate Front-Left Low Rim Light to glint milled coin edges & antique brass bevels without washing shadows
  const rimLight = new THREE.DirectionalLight(0xffe0ae, 0.42);
  rimLight.position.set(-2.6, 4.0, 7.6);
  scene.add(rimLight);

  // 4. Low-Level Parlor Room Bounce (warm plaster ceiling + deep pine baize floor bounce; keeps Form Shadow deep!)
  const hemiLight = new THREE.HemisphereLight(0xf2ebdc, 0x153524, 0.34);
  scene.add(hemiLight);

  // 5. Physical Inverse-Square Overhead Brass Parlor Pendant SpotLight (creates warm focused light pool like Concept D!)
  const spotAccent = new THREE.SpotLight(0xffe6bc, 26.0, 17.5, Math.PI * 0.30, 0.86, 2.0);
  spotAccent.position.set(-0.55, 6.7, 0.25);
  spotAccent.target.position.set(0.05, 0.0, 0.55);
  scene.add(spotAccent);
  scene.add(spotAccent.target);

  return { envTex, keyLight, fillLight, rimLight, hemiLight, spotAccent };
}

/**
 * Frames the 3×5 Handcrafted Oak & Ivory-Inlaid Coin Tray AND the Round Bakelite 3D Deal Button
 * with editorial breathing room for the cream-parchment top header and bottom mechanical keycap dock.
 */
export function fitCasinoCamera(
  camera: THREE.PerspectiveCamera,
  aspect: number,
  boardW: number,
  boardD: number,
): void {
  const a = Math.max(0.38, aspect);
  camera.aspect = a;
  camera.fov = 33;

  const lookZ = 0.44;
  const target = new THREE.Vector3(0, 0.02, lookZ);

  const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
  const tanV = Math.tan(halfFovRad);
  const tanH = tanV * a;

  const reqW = boardW * 0.575;
  const reqH = (boardD + 3.05) * 0.52;

  const distW = reqW / tanH;
  const distH = reqH / tanV;
  const dist = Math.max(distW, distH) * 1.03;

  // Editorial top-angled parlor POV (~70°) — shows all 10 carved oak grooves, coin stacks & round Bakelite button crisply!
  const pitch = THREE.MathUtils.degToRad(70);
  const camY = Math.sin(pitch) * dist;
  const camZ = lookZ + Math.cos(pitch) * dist;

  camera.position.set(0, camY, camZ);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}
