// 《里维埃拉筹码社 · Riviera Vintage Club》 Architectural 3D Parlor Table & Sculpted Oak-Brass Models:
// - Warm Oiled Walnut Parlor Table + Matte Pine-Green Cream-Stitched Baize Card Mat with Soft Gaussian Contact Shadows
// - TRUE 3D RECESSED Caramel-Oak 3×5 Coin Box (raised perimeter & grid divider walls casting genuine depth shadows!)
// - 10 SCULPTED CONCAVE CURVED OAK CRADLES per open slot (hugging coin curvature just like Concept D!)
// - Flush-Recessed Oak Shutters + Single Classic Antique Brass Keyhole Escutcheon
// - Crisp Shadow-Casting Minted Metallic Coin Stacks + Vintage Clay Chips + Carved Bone Dice
// - Iconic ROUND Retro-Mechanical Cream-Brass-Emerald Bakelite 3D Deal Button ("发币")!

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BOARD_SLOTS_COUNT, COINS_PER_SLOT_CAPACITY, CoinType, SLOTS_PER_LINE } from '../../core/types';
import { bakeAndMerge, getTierPalette, type MintMaterialBank } from '../look/materials';

export const BOARD_COLS = SLOTS_PER_LINE;
export const BOARD_ROWS = BOARD_SLOTS_COUNT / SLOTS_PER_LINE;

export const SLOT_STEP_X = 1.02;
export const SLOT_STEP_Z = 2.02;
export const SLOT_WELL_W = 0.86;
export const SLOT_WELL_D = 1.84;
export const BOARD_TOTAL_W = BOARD_COLS * SLOT_STEP_X + 0.56;
export const BOARD_TOTAL_D = BOARD_ROWS * SLOT_STEP_Z + 0.56;

// Coin geometry & stacking metrics — every coin sits physically DEEP inside its carved crescent oak groove!
// Exact trigonometric fit inside SLOT_WELL_W (0.86) × SLOT_WELL_D (1.84):
// - Tilt -0.88 rad (-50.4°): faces camera cleanly (cos 19.6° = 0.94) while sinking 85% of each coin INSIDE the oak box!
// - Pitch 0.126 -> perpendicular spacing 0.0803 > max coin thickness 0.072 -> ZERO coin-to-coin or wood clipping!
export const COIN_RADIUS = 0.355;
export const COIN_THICK = 0.062;
export const COIN_PITCH_Z = 0.126;
export const COIN_TILT_X = -0.88;

// Round Retro-Mechanical Bakelite 3D Deal Button world anchor (centered cleanly below the oak tray!)
export const DEAL_BTN_Z = BOARD_TOTAL_D * 0.5 + 1.08;

/**
 * BOTTOM-TO-TOP slot layout:
 * - Slots 0..4   -> Bottom Row (visualRow = 2, +Z, closest to Round Bakelite Deal Button!)
 * - Slots 5..9   -> Middle Row (visualRow = 1, Z = 0)
 * - Slots 10..14 -> Top Row    (visualRow = 0, -Z, furthest from player)
 */
export function getSlotCenter(slotIndex: number): THREE.Vector3 {
  const col = slotIndex % BOARD_COLS;
  const logicalRow = Math.floor(slotIndex / BOARD_COLS);
  const visualRow = BOARD_ROWS - 1 - logicalRow;
  const x = (col - (BOARD_COLS - 1) * 0.5) * SLOT_STEP_X;
  const z = (visualRow - (BOARD_ROWS - 1) * 0.5) * SLOT_STEP_Z;
  return new THREE.Vector3(x, 0, z);
}

/** Local position of coin `posInSlot` (0..9) nested physically DEEP inside its carved crescent oak groove. */
export function getCoinLocalPos(posInSlot: number): THREE.Vector3 {
  const startZ = -((COINS_PER_SLOT_CAPACITY - 1) * COIN_PITCH_Z) * 0.5;
  const z = startZ + posInSlot * COIN_PITCH_Z;
  const y = 0.075;
  return new THREE.Vector3(0, y, z);
}

export interface DealButtonRig {
  root: THREE.Group;
  capGroup: THREE.Group;
  hitMesh: THREE.Mesh;
  press: () => void;
  update: (dt: number, clock: number, visible: boolean) => void;
}

export interface CasinoTableRig {
  root: THREE.Group;
  dealButton: DealButtonRig;
  update: (dt: number, clock: number, showDealButton: boolean) => void;
}

/**
 * Builds a single sculpted TILTED CONCAVE CRESCENT OAK CRADLE RIB whose circular cutout (R = COIN_RADIUS + 0.007)
 * hugs the coin's lower 160° circumference with ZERO clipping while creating 10 deep, countable curved wooden slots!
 * Placed in the exact tilted plane (`rotation.x = COIN_TILT_X`) at every midpoint between coins.
 */
function buildConcaveCradleRibGeometry(width: number, thicknessZ: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const arcR = COIN_RADIUS + 0.007; // 0.362 > COIN_RADIUS 0.355 -> snug physical cradle, ZERO clipping!
  const botY = -0.378;
  const shoulderY = 0.065;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, botY);
  shape.lineTo(hw, botY);
  shape.lineTo(hw, shoulderY);
  shape.lineTo(arcR, shoulderY * 0.25);

  // Smooth semicircular concave cradle arc from right (+arcR, 0) through bottom (0, -arcR) to left (-arcR, 0)
  const segs = 22;
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI * (i / segs); // 0 -> -PI
    const x = Math.cos(a) * arcR;
    const y = Math.sin(a) * arcR;
    shape.lineTo(x, y);
  }

  shape.lineTo(-hw, shoulderY);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thicknessZ,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -thicknessZ * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export class MintModelFactory {
  private readonly mats: MintMaterialBank;
  private readonly coinRimGeo: THREE.CylinderGeometry;
  private readonly coinBevelRingGeo: THREE.TorusGeometry;
  private readonly coinFaceGeo: THREE.CircleGeometry;
  private readonly concaveRibGeo: THREE.ExtrudeGeometry;
  private readonly iceShellGeo: THREE.CylinderGeometry;
  private readonly ropeRingGeo: THREE.TorusGeometry;

  constructor(mats: MintMaterialBank) {
    this.mats = mats;

    // 1. Milled metallic coin cylinder body (rotated so coin faces +Z toward camera)
    this.coinRimGeo = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, COIN_THICK, 44, 1, true);
    this.coinRimGeo.rotateX(Math.PI * 0.5);

    // 2. Sculpted raised metallic outer bevel ring on front & back faces (proportioned to authentic COIN_THICK!)
    this.coinBevelRingGeo = new THREE.TorusGeometry(COIN_RADIUS - 0.018, 0.014, 14, 44);

    // 3. Stamped satin-metal coin face discs
    this.coinFaceGeo = new THREE.CircleGeometry(COIN_RADIUS - 0.013, 44);

    // 4. Shared sculpted tilted concave crescent oak cradle rib geometry
    this.concaveRibGeo = buildConcaveCradleRibGeometry(SLOT_WELL_W - 0.004, 0.030);

    // 5. Special obstacle meshes (Frozen frost shell & Tied braided twine)
    this.iceShellGeo = new THREE.CylinderGeometry(COIN_RADIUS + 0.048, COIN_RADIUS + 0.048, COIN_THICK + 0.055, 18);
    this.iceShellGeo.rotateX(Math.PI * 0.5);
    this.ropeRingGeo = new THREE.TorusGeometry(COIN_RADIUS + 0.026, 0.032, 10, 28);
  }

  /**
   * Builds the Riviera Vintage Club Parlor Tabletop:
   * - Outer oiled dark-walnut parlor table deck
   * - Raised matte pine-green wool card mat with cream double-stitched border + Gaussian soft shadow
   * - TRUE 3D RECESSED Caramel-Oak 3×5 Coin Box with raised outer/interior divider walls, cream marquetry & 4 antique brass corner brackets
   * - Vintage clay-composite poker chips & bone dice with individual grounded soft contact shadows
   * - Iconic ROUND Cream-Brass-Emerald Bakelite 3D Deal Button ("发币")!
   */
  buildCasinoEnvironment(): CasinoTableRig {
    const root = new THREE.Group();

    // 1. Outer Warm Oiled Dark-Walnut Parlor Table Surface
    const woodTable = new THREE.Mesh(new THREE.PlaneGeometry(24, 34), this.mats.parlorTableWood);
    woodTable.rotation.x = -Math.PI * 0.5;
    woodTable.position.set(0, -0.50, 0.25);
    woodTable.receiveShadow = true;
    root.add(woodTable);

    // 2. Raised Pine-Green Stitched Baize Card Mat resting cleanly on the walnut parlor table
    const matW = BOARD_TOTAL_W + 1.55;
    const matD = BOARD_TOTAL_D + 4.85;
    const matZ = 0.08;

    // Silky Gaussian soft contact shadow beneath the wool parlor mat (ZERO hard rectangle!)
    const matShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(matW + 0.65, matD + 0.65),
      new THREE.MeshBasicMaterial({
        map: this.mats.softShadowRect,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    matShadow.rotation.x = -Math.PI * 0.5;
    matShadow.position.set(0.14, -0.494, matZ + 0.14);
    root.add(matShadow);

    const feltMatBase = new THREE.Mesh(
      new RoundedBoxGeometry(matW, 0.07, matD, 4, 0.03),
      this.mats.baizeFelt,
    );
    feltMatBase.position.set(0, -0.475, matZ);
    feltMatBase.receiveShadow = true;
    root.add(feltMatBase);

    // Crisp top UV-mapped stitched wool mat sheet flush on top of feltMatBase
    const feltTop = new THREE.Mesh(new THREE.PlaneGeometry(matW - 0.04, matD - 0.04), this.mats.baizeFelt);
    feltTop.rotation.x = -Math.PI * 0.5;
    feltTop.position.set(0, -0.437, matZ);
    feltTop.receiveShadow = true;
    root.add(feltTop);

    // 3. TRUE 3D RECESSED Caramel-Oak 3×5 Coin Box!
    // Soft feathered Gaussian contact AO under the wooden tray (blends seamlessly with live PCFSoftShadowMap!)
    const trayShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_TOTAL_W + 0.92, BOARD_TOTAL_D + 0.92),
      new THREE.MeshBasicMaterial({
        map: this.mats.softShadowRect,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      }),
    );
    trayShadow.rotation.x = -Math.PI * 0.5;
    trayShadow.position.set(0.16, -0.432, 0.16);
    root.add(trayShadow);

    // Solid oiled-oak lower box base (bottom of all 15 DEEP recessed compartments sits at y = -0.19!)
    const trayBase = new THREE.Mesh(
      new RoundedBoxGeometry(BOARD_TOTAL_W + 0.04, 0.25, BOARD_TOTAL_D + 0.04, 4, 0.045),
      this.mats.oakMedium,
    );
    trayBase.position.set(0, -0.31, 0);
    trayBase.castShadow = true;
    trayBase.receiveShadow = true;
    root.add(trayBase);

    // TALL RAISED OUTER PERIMETER OAK WALLS (y = -0.20..+0.25 -> real 0.45 deep carved box embracing every coin stack!)
    const wallH = 0.45;
    const wallY = 0.025;
    const outerSideW = (BOARD_TOTAL_W - (BOARD_COLS * SLOT_STEP_X - (SLOT_STEP_X - SLOT_WELL_W))) * 0.5;
    const outerEndD = (BOARD_TOTAL_D - (BOARD_ROWS * SLOT_STEP_Z - (SLOT_STEP_Z - SLOT_WELL_D))) * 0.5;

    const addWall = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.022), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
    };

    // North (-Z) & South (+Z) outer oak walls
    addWall(BOARD_TOTAL_W, wallH, outerEndD, 0, wallY, -(BOARD_TOTAL_D - outerEndD) * 0.5, this.mats.oakLight);
    addWall(BOARD_TOTAL_W, wallH, outerEndD, 0, wallY,  (BOARD_TOTAL_D - outerEndD) * 0.5, this.mats.oakLight);
    // West (-X) & East (+X) outer oak walls
    addWall(outerSideW, wallH, BOARD_TOTAL_D - outerEndD * 1.6, -(BOARD_TOTAL_W - outerSideW) * 0.5, wallY, 0, this.mats.oakLight);
    addWall(outerSideW, wallH, BOARD_TOTAL_D - outerEndD * 1.6,  (BOARD_TOTAL_W - outerSideW) * 0.5, wallY, 0, this.mats.oakLight);

    // 4 TALL RAISED INTERIOR VERTICAL OAK DIVIDER WALLS (cradling coins deeply inside each compartment!)
    const divW = SLOT_STEP_X - SLOT_WELL_W - 0.012;
    for (let c = 0; c < BOARD_COLS - 1; c++) {
      const dx = (c - (BOARD_COLS - 2) * 0.5) * SLOT_STEP_X;
      addWall(divW, wallH - 0.012, BOARD_TOTAL_D - outerEndD * 1.75, dx, wallY - 0.006, 0, this.mats.oakLight);
    }

    // 2 TALL RAISED INTERIOR HORIZONTAL OAK DIVIDER WALLS (separating rows cleanly!)
    const divD = SLOT_STEP_Z - SLOT_WELL_D - 0.012;
    for (const rz of [-SLOT_STEP_Z * 0.5, SLOT_STEP_Z * 0.5]) {
      addWall(BOARD_TOTAL_W - outerSideW * 1.6, wallH - 0.008, divD, 0, wallY - 0.004, rz, this.mats.oakLight);
    }

    // Cream-Ivory Marquetry Inlay Frame seated flush atop the raised oak perimeter & row dividers!
    const marqW = BOARD_TOTAL_W - 0.18;
    const marqD = BOARD_TOTAL_D - 0.18;
    const marqT = 0.044;
    const marqY = wallY + wallH * 0.5 + 0.004;
    const marqParts: Parameters<typeof bakeAndMerge>[0] = [
      { geo: new THREE.BoxGeometry(marqW, 0.012, marqT), color: 0xebe0c8, pos: [0, marqY, -marqD * 0.5] },
      { geo: new THREE.BoxGeometry(marqW, 0.012, marqT), color: 0xebe0c8, pos: [0, marqY,  marqD * 0.5] },
      { geo: new THREE.BoxGeometry(marqT, 0.012, marqD), color: 0xebe0c8, pos: [-marqW * 0.5, marqY, 0] },
      { geo: new THREE.BoxGeometry(marqT, 0.012, marqD), color: 0xebe0c8, pos: [ marqW * 0.5, marqY, 0] },
    ];
    for (const rz of [-SLOT_STEP_Z * 0.5, SLOT_STEP_Z * 0.5]) {
      marqParts.push({ geo: new THREE.BoxGeometry(marqW - 0.08, 0.010, 0.022), color: 0xe3d4b3, pos: [0, marqY - 0.004, rz] });
    }
    const marqMesh = new THREE.Mesh(bakeAndMerge(marqParts), this.mats.ivoryMarquetry);
    marqMesh.receiveShadow = true;
    root.add(marqMesh);

    // 4 Sculpted L-Shaped Brushed Antique-Brass Corner Brackets hugging every outer corner of the deep oak box!
    const armLen = 0.44;
    const armW = 0.13;
    const brkH = 0.46;
    const rivetGeo = new THREE.CylinderGeometry(0.025, 0.029, 0.022, 12);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cornerGrp = new THREE.Group();
        const cx = sx * (BOARD_TOTAL_W * 0.5 + 0.008);
        const cz = sz * (BOARD_TOTAL_D * 0.5 + 0.008);

        const armX = new THREE.Mesh(new RoundedBoxGeometry(armLen, brkH, armW, 2, 0.016), this.mats.brassAntique);
        armX.position.set(cx - sx * (armLen * 0.5 - 0.02), 0.032, cz - sz * (armW * 0.5 - 0.02));
        armX.castShadow = true;
        armX.receiveShadow = true;
        cornerGrp.add(armX);

        const armZ = new THREE.Mesh(new RoundedBoxGeometry(armW, brkH, armLen, 2, 0.016), this.mats.brassAntique);
        armZ.position.set(cx - sx * (armW * 0.5 - 0.02), 0.032, cz - sz * (armLen * 0.5 - 0.02));
        armZ.castShadow = true;
        armZ.receiveShadow = true;
        cornerGrp.add(armZ);

        const r1 = new THREE.Mesh(rivetGeo, this.mats.brassBright);
        r1.position.set(cx - sx * 0.30, 0.266, cz - sz * 0.055);
        cornerGrp.add(r1);
        const r2 = new THREE.Mesh(rivetGeo, this.mats.brassBright);
        r2.position.set(cx - sx * 0.055, 0.266, cz - sz * 0.30);
        cornerGrp.add(r2);

        root.add(cornerGrp);
      }
    }

    // 4. Vintage Parlor Tabletop Props on Upper Edge (Muted Terracotta, French Navy & Cream Chips + Carved Bone Dice!)
    const chipParts: Parameters<typeof bakeAndMerge>[0] = [];
    const chipGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.062, 28);
    const chipInnerRingGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.064, 28);
    const chipCenterGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.066, 24);
    const chipDashGeo = new THREE.BoxGeometry(0.056, 0.065, 0.095);

    const addPropContactShadow = (x: number, z: number, radius: number, opacity = 0.65) => {
      const sh = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 2.5, radius * 2.5),
        new THREE.MeshBasicMaterial({
          map: this.mats.softShadowCircle,
          transparent: true,
          opacity,
          depthWrite: false,
        }),
      );
      sh.rotation.x = -Math.PI * 0.5;
      sh.position.set(x + 0.08, -0.433, z + 0.08);
      root.add(sh);
    };

    const addVintageChipStack = (x: number, z: number, count: number, mainCol: number, stripeCol: number) => {
      addPropContactShadow(x, z, 0.34, 0.72);
      for (let i = 0; i < count; i++) {
        const y = -0.405 + i * 0.064;
        const jx = ((i * 37) % 5 - 2) * 0.007;
        const jz = ((i * 53) % 5 - 2) * 0.007;
        chipParts.push({ geo: chipGeo, color: mainCol, ao: [-0.03, 0.03, 0.76, 1.0], pos: [x + jx, y, z + jz] });
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + i * 0.25;
          chipParts.push({
            geo: chipDashGeo,
            color: stripeCol,
            ao: [-0.03, 0.03, 0.80, 1.0],
            pos: [x + jx + Math.cos(a) * 0.22, y, z + jz + Math.sin(a) * 0.22],
            rot: [0, -a + Math.PI * 0.5, 0],
          });
        }
        if (i === count - 1) {
          chipParts.push({ geo: chipInnerRingGeo, color: stripeCol, pos: [x + jx, y + 0.001, z + jz] });
          chipParts.push({ geo: chipCenterGeo, color: mainCol, pos: [x + jx, y + 0.002, z + jz] });
        }
      }
    };

    addVintageChipStack(-2.45, -BOARD_TOTAL_D * 0.5 - 0.72, 4, 0xab5f4a, 0xede2c9);
    addVintageChipStack(-1.82, -BOARD_TOTAL_D * 0.5 - 0.86, 3, 0x354d69, 0xede2c9);
    addVintageChipStack(2.38, -BOARD_TOTAL_D * 0.5 - 0.74, 3, 0xe2d6be, 0x947340);

    // Two warm carved bone dice with recessed espresso pips & grounded soft shadows
    const dieGeo = new RoundedBoxGeometry(0.28, 0.28, 0.28, 3, 0.048);
    const pipGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.012, 10);
    const addBoneDie = (dx: number, dz: number, rotY: number, pips: Array<[number, number]>) => {
      addPropContactShadow(dx, dz, 0.23, 0.68);
      chipParts.push({ geo: dieGeo, color: 0xe4dac0, ao: [-0.14, 0.14, 0.74, 1.0], pos: [dx, -0.30, dz], rot: [0, rotY, 0] });
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      for (const [px, pz] of pips) {
        const wx = dx + px * c + pz * s;
        const wz = dz - px * s + pz * c;
        chipParts.push({ geo: pipGeo, color: 0x2c1c12, pos: [wx, -0.158, wz] });
      }
    };
    addBoneDie(1.18, -BOARD_TOTAL_D * 0.5 - 0.74, 0.34, [[-0.068, -0.068], [0.068, -0.068], [0, 0], [-0.068, 0.068], [0.068, 0.068]]);
    addBoneDie(1.62, -BOARD_TOTAL_D * 0.5 - 0.82, -0.24, [[-0.068, -0.068], [0.068, 0.068]]);

    const propsMesh = new THREE.Mesh(bakeAndMerge(chipParts), this.mats.bakedVertex);
    propsMesh.castShadow = true;
    propsMesh.receiveShadow = true;
    root.add(propsMesh);
    chipGeo.dispose();
    chipInnerRingGeo.dispose();
    chipCenterGeo.dispose();
    chipDashGeo.dispose();
    dieGeo.dispose();
    pipGeo.dispose();

    // 5. Iconic ROUND Retro-Mechanical Bakelite 3D Deal Button ("发币") mounted cleanly on the stitched mat!
    const dealButton = this.buildRoundBakeliteDealButton();
    dealButton.root.position.set(0, -0.34, DEAL_BTN_Z);
    root.add(dealButton.root);

    return {
      root,
      dealButton,
      update: (dt, clock, showDealButton) => {
        dealButton.update(dt, clock, showDealButton);
      },
    };
  }

  /**
   * Builds Concept D's signature ROUND Retro-Mechanical Bakelite 3D Deal Button:
   * - Soft feathered circular contact shadow toward (+X, +Z)
   * - Antique brass outer knurled base flange
   * - Chunky sculpted warm cream-ivory Bakelite circular collar with smooth clearcoat Fresnel lip
   * - Dark recessed mechanical switch socket well (strong Crevice AO contrast!)
   * - Movable round matte-satin pine-emerald 3D push-cap with 2 antique-gold coins & "发币"
   */
  private buildRoundBakeliteDealButton(): DealButtonRig {
    const root = new THREE.Group();

    // Silky Gaussian circular contact AO beneath the Bakelite Deal Button (blends cleanly with live shadow!)
    const btnShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.55, 2.55),
      new THREE.MeshBasicMaterial({
        map: this.mats.softShadowCircle,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      }),
    );
    btnShadow.rotation.x = -Math.PI * 0.5;
    btnShadow.position.set(0.12, -0.094, 0.12);
    root.add(btnShadow);

    // 1. Brushed Antique-Brass Lower Flange Ring
    const brassBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.98, 1.05, 0.14, 52),
      this.mats.brassAntique,
    );
    brassBase.position.y = -0.02;
    brassBase.castShadow = true;
    brassBase.receiveShadow = true;
    root.add(brassBase);

    // 2. Sculpted Warm Cream-Ivory Bakelite Collar Ring
    const creamCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.90, 0.96, 0.16, 52),
      this.mats.dealHousingCream,
    );
    creamCollar.position.y = 0.09;
    creamCollar.castShadow = true;
    creamCollar.receiveShadow = true;
    root.add(creamCollar);

    const creamLip = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.075, 16, 52),
      this.mats.dealHousingCream,
    );
    creamLip.rotation.x = Math.PI * 0.5;
    creamLip.position.y = 0.165;
    creamLip.castShadow = true;
    creamLip.receiveShadow = true;
    root.add(creamLip);

    // 3. Deep Recessed Mechanical Socket Well (strong dark crevice shadow between cream collar & green push-cap!)
    const socket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.78, 0.08, 48),
      new THREE.MeshStandardMaterial({ color: 0x17100b, roughness: 0.95, metalness: 0.0 }),
    );
    socket.position.y = 0.182;
    socket.receiveShadow = true;
    root.add(socket);

    // 4. Movable Chunky Round Pine-Emerald Bakelite Push-Cap!
    const capGroup = new THREE.Group();
    const restY = 0.255;
    capGroup.position.set(0, restY, 0);

    const capSide = new THREE.Mesh(
      new THREE.CylinderGeometry(0.70, 0.73, 0.22, 52),
      this.mats.dealCapSide,
    );
    capSide.castShadow = true;
    capSide.receiveShadow = true;
    capGroup.add(capSide);

    // Smooth chamfered upper Bakelite bevel lip (catches warm specular Fresnel highlight!)
    const capBevel = new THREE.Mesh(
      new THREE.TorusGeometry(0.675, 0.032, 14, 52),
      this.mats.dealCapSide,
    );
    capBevel.rotation.x = Math.PI * 0.5;
    capBevel.position.y = 0.102;
    capBevel.castShadow = true;
    capBevel.receiveShadow = true;
    capGroup.add(capBevel);

    // Circular printed top face with embossed antique gold coin pair & cream "发币"
    const capFace = new THREE.Mesh(new THREE.CircleGeometry(0.675, 52), this.mats.dealCapTop);
    capFace.rotation.x = -Math.PI * 0.5;
    capFace.position.y = 0.126;
    capFace.receiveShadow = true;
    capGroup.add(capFace);

    root.add(capGroup);

    // Generous invisible cylindrical raycast hit volume covering the entire round 3D button
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.12, 0.65, 24),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.set(0, 0.22, 0);
    hitMesh.userData = { isDealButton: true };
    root.add(hitMesh);

    let pressT = 0;
    return {
      root,
      capGroup,
      hitMesh,
      press: () => {
        pressT = 1.0;
      },
      update: (dt, clock, visible) => {
        root.visible = visible;
        if (!visible) return;
        if (pressT > 0) {
          pressT = Math.max(0, pressT - dt * 5.2);
          const dep = Math.sin(pressT * Math.PI) * 0.13;
          capGroup.position.y = restY - dep;
          const sc = 1 - Math.sin(pressT * Math.PI) * 0.03;
          capGroup.scale.set(sc, 1, sc);
        } else {
          const breath = Math.sin(clock * 2.2) * 0.008;
          capGroup.position.y = restY + breath;
          capGroup.scale.set(1, 1, 1);
        }
      },
    };
  }

  /**
   * Builds one recessed oak compartment with:
   * - Deep dark-oak cavity floor + subtle crevice AO shadow edge
   * - 10 DISTINCT SCULPTED CONCAVE CURVED OAK CRADLES (countable at a glance, catching directional light like Concept D!)
   * - Flush-recessed European oak shutter lid (nested inside the raised walls so walls cast crisp shadows!)
   * - Single classic antique-brass vertical keyhole escutcheon on the next plain locked slot
   */
  buildSlotChannel(): {
    root: THREE.Group;
    bed: THREE.Mesh;
    groovesGroup: THREE.Group;
    glowFrame: THREE.Mesh;
    lockOverlay: THREE.Group;
    lockPadlock: THREE.Group;
    completeBadge: THREE.Group;
  } {
    const root = new THREE.Group();

    // Deep recessed dark-oak compartment floor (y = -0.18 -> real deep carved wooden well!)
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(SLOT_WELL_W + 0.02, 0.04, SLOT_WELL_D + 0.02),
      this.mats.oakDark,
    );
    bed.position.set(0, -0.185, 0);
    bed.receiveShadow = true;
    root.add(bed);

    // 10 PHYSICALLY ALIGNED TILTED CONCAVE CRESCENT OAK GROOVES (plus 2 back-cradle ribs filling to the north wall!)
    // Every coin pos 0..9 nests directly inside the crescent slot between rib i and rib i+1 with ZERO clipping!
    const groovesGroup = new THREE.Group();
    const startZ = -((COINS_PER_SLOT_CAPACITY - 1) * COIN_PITCH_Z) * 0.5;

    for (let i = -2; i <= COINS_PER_SLOT_CAPACITY; i++) {
      const gz = startZ - COIN_PITCH_Z * 0.5 + i * COIN_PITCH_Z;
      const rib = new THREE.Mesh(this.concaveRibGeo, this.mats.grooveRib);
      rib.position.set(0, 0.075, gz);
      rib.rotation.x = COIN_TILT_X;
      rib.castShadow = true;
      rib.receiveShadow = true;
      groovesGroup.add(rib);
    }
    root.add(groovesGroup);

    // Subtle warm-gold / sage selection & valid-target glow frame
    const glowMat = new THREE.MeshBasicMaterial({
      map: this.mats.glowTex,
      color: 0xe8c96b,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const glowFrame = new THREE.Mesh(new THREE.PlaneGeometry(SLOT_WELL_W + 0.02, SLOT_WELL_D + 0.02), glowMat);
    glowFrame.rotation.x = -Math.PI * 0.5;
    glowFrame.position.set(0, 0.246, 0);
    root.add(glowFrame);

    // Flush-Recessed European Oak Wooden Shutter Lid (sits cleanly at y = 0.225, recessed 0.025 below the 0.25 oak walls!)
    const lockOverlay = new THREE.Group();
    // Dark hairline cabinetmaker seam recessed beneath shutter edges
    const seamBed = new THREE.Mesh(
      new THREE.PlaneGeometry(SLOT_WELL_W + 0.02, SLOT_WELL_D + 0.02),
      new THREE.MeshBasicMaterial({ color: 0x1a0d05 }),
    );
    seamBed.rotation.x = -Math.PI * 0.5;
    seamBed.position.set(0, 0.175, 0);
    lockOverlay.add(seamBed);

    const lid = new THREE.Mesh(
      new RoundedBoxGeometry(SLOT_WELL_W - 0.025, 0.078, SLOT_WELL_D - 0.025, 3, 0.018),
      this.mats.slotLockedLid,
    );
    lid.position.set(0, 0.186, 0);
    lid.castShadow = true;
    lid.receiveShadow = true;
    lockOverlay.add(lid);

    // Classic vertical antique-brass keyhole escutcheon plate (shown ONLY on the next plain locked slot!)
    const lockPadlock = new THREE.Group();
    // Subtle recessed shadow collar beneath the brass escutcheon
    const escShadow = new THREE.Mesh(
      new RoundedBoxGeometry(0.255, 0.012, 0.355, 2, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x261408, transparent: true, opacity: 0.55 }),
    );
    escShadow.position.set(0.014, 0.227, -0.046);
    lockPadlock.add(escShadow);

    const escutcheon = new THREE.Mesh(
      new RoundedBoxGeometry(0.235, 0.036, 0.335, 3, 0.045),
      this.mats.brassBright,
    );
    escutcheon.position.set(0, 0.236, -0.06);
    escutcheon.castShadow = true;
    escutcheon.receiveShadow = true;
    lockPadlock.add(escutcheon);

    const holeMat = new THREE.MeshStandardMaterial({ color: 0x140b05, roughness: 0.96, metalness: 0.0 });
    const holeTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.040, 0.040, 0.044, 16),
      holeMat,
    );
    holeTop.position.set(0, 0.240, -0.105);
    lockPadlock.add(holeTop);

    const holeSlot = new THREE.Mesh(
      new THREE.BoxGeometry(0.040, 0.044, 0.108),
      holeMat,
    );
    holeSlot.position.set(0, 0.240, -0.036);
    lockPadlock.add(holeSlot);

    lockOverlay.add(lockPadlock);
    lockOverlay.visible = false;
    root.add(lockOverlay);

    // Completed Slot Antique-Brass Seal (Calendar mode)
    const completeBadge = new THREE.Group();
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.055, 28), this.mats.brassBright);
    seal.position.set(0, 0.225, 0);
    seal.castShadow = true;
    completeBadge.add(seal);
    completeBadge.visible = false;
    root.add(completeBadge);

    return { root, bed, groovesGroup, glowFrame, lockOverlay, lockPadlock, completeBadge };
  }

  /**
   * Builds an Authentic Satin-Brushed Minted Metal Coin (Concept D):
   * - Finely reeded 108-ridge outer metallic edge with dark contact troughs
   * - Raised beveled outer collar rims (front & back, shadow-casting!)
   * - Anisotropic satin-brushed tangent-normal embossed metal faces with serif numerals
   */
  buildCoinMesh(type: CoinType, tier: number, stage: number): THREE.Group {
    const grp = new THREE.Group();
    const isHidden = type === CoinType.Hidden && stage > 0;
    const isRainbow = type === CoinType.Rainbow;
    const variant: 'default' | 'hidden' | 'rainbow' = isHidden ? 'hidden' : isRainbow ? 'rainbow' : 'default';

    const rimMat = this.mats.getCoinRimMat(tier, variant);
    const faceMat = this.mats.getCoinFaceMat(tier, variant);

    const rim = new THREE.Mesh(this.coinRimGeo, rimMat);
    rim.castShadow = true;
    rim.receiveShadow = true;
    grp.add(rim);

    const bevelF = new THREE.Mesh(this.coinBevelRingGeo, rimMat);
    bevelF.position.z = COIN_THICK * 0.5 - 0.008;
    bevelF.castShadow = true;
    bevelF.receiveShadow = true;
    grp.add(bevelF);

    const bevelB = new THREE.Mesh(this.coinBevelRingGeo, rimMat);
    bevelB.position.z = -COIN_THICK * 0.5 + 0.008;
    bevelB.castShadow = true;
    bevelB.receiveShadow = true;
    grp.add(bevelB);

    const faceF = new THREE.Mesh(this.coinFaceGeo, faceMat);
    faceF.position.z = COIN_THICK * 0.5 + 0.002;
    faceF.castShadow = true;
    faceF.receiveShadow = true;
    grp.add(faceF);

    const faceB = new THREE.Mesh(this.coinFaceGeo, faceMat);
    faceB.position.z = -COIN_THICK * 0.5 - 0.002;
    faceB.rotation.y = Math.PI;
    faceB.castShadow = true;
    faceB.receiveShadow = true;
    grp.add(faceB);

    if (type === CoinType.Frozen && stage > 0) {
      grp.add(new THREE.Mesh(this.iceShellGeo, this.mats.iceFrost));
    } else if (type === CoinType.Tied && stage > 0) {
      const rope1 = new THREE.Mesh(this.ropeRingGeo, this.mats.ropeMat);
      rope1.rotation.y = Math.PI * 0.5;
      rope1.castShadow = true;
      grp.add(rope1);
      if (stage >= 2) {
        const rope2 = new THREE.Mesh(this.ropeRingGeo, this.mats.ropeMat);
        rope2.rotation.x = Math.PI * 0.5;
        rope2.castShadow = true;
        grp.add(rope2);
      }
    }

    grp.rotation.x = COIN_TILT_X;
    return grp;
  }

  /** Vintage Burgundy Velvet & Antique-Brass Curtain Cover (snugly seated over deeply nested coins!) */
  buildCurtainCover(startIdx: number, count: number, targetTier: number, stage: number): THREE.Group {
    const grp = new THREE.Group();
    const pStart = getCoinLocalPos(startIdx);
    const pEnd = getCoinLocalPos(Math.min(COINS_PER_SLOT_CAPACITY - 1, startIdx + count - 1));
    const midZ = (pStart.z + pEnd.z) * 0.5;
    const spanZ = Math.max(0.46, Math.abs(pEnd.z - pStart.z) + 0.44);

    const hood = new THREE.Mesh(
      new RoundedBoxGeometry(SLOT_WELL_W - 0.03, 0.42, spanZ, 3, 0.042),
      this.mats.curtainMat,
    );
    hood.position.set(0, 0.24, midZ);
    hood.castShadow = true;
    hood.receiveShadow = true;
    grp.add(hood);

    const brassTrim = new THREE.Mesh(new THREE.BoxGeometry(SLOT_WELL_W - 0.01, 0.04, 0.05), this.mats.brassBright);
    brassTrim.position.set(0, 0.448, midZ + spanZ * 0.5 - 0.02);
    brassTrim.castShadow = true;
    grp.add(brassTrim);

    const badge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.04, 24),
      this.mats.getCoinFaceMat(targetTier, 'default'),
    );
    badge.position.set(0, 0.47, midZ);
    badge.rotation.y = Math.PI * 0.5;
    grp.add(badge);
    grp.userData = { stage };
    return grp;
  }

  /** Brushed-Steel Vintage Vault Cage Cover */
  buildCageCover(startIdx: number, count: number): THREE.Group {
    const grp = new THREE.Group();
    const pStart = getCoinLocalPos(startIdx);
    const pEnd = getCoinLocalPos(Math.min(COINS_PER_SLOT_CAPACITY - 1, startIdx + count - 1));
    const midZ = (pStart.z + pEnd.z) * 0.5;
    const spanZ = Math.max(0.44, Math.abs(pEnd.z - pStart.z) + 0.42);

    const barGeo = new THREE.CylinderGeometry(0.022, 0.022, spanZ, 8);
    barGeo.rotateX(Math.PI * 0.5);
    for (const bx of [-0.30, -0.10, 0.10, 0.30]) {
      const bar = new THREE.Mesh(barGeo, this.mats.cageBar);
      bar.position.set(bx, 0.36, midZ);
      bar.castShadow = true;
      grp.add(bar);
    }
    const crossGeo = new THREE.BoxGeometry(SLOT_WELL_W - 0.06, 0.04, 0.04);
    for (const cz of [midZ - spanZ * 0.46, midZ + spanZ * 0.46]) {
      const cb = new THREE.Mesh(crossGeo, this.mats.brassAntique);
      cb.position.set(0, 0.36, cz);
      cb.castShadow = true;
      grp.add(cb);
    }
    return grp;
  }

  /** Tier-Colored Satin-Metal SlotTag Collar */
  buildSlotTagCollar(coinTier: number): THREE.Group {
    const grp = new THREE.Group();
    const pal = getTierPalette(coinTier);
    const collar = new THREE.Mesh(
      new RoundedBoxGeometry(SLOT_WELL_W + 0.04, 0.055, 0.18, 2, 0.02),
      new THREE.MeshStandardMaterial({
        color: pal.metalHex,
        roughness: 0.26,
        metalness: 0.90,
        envMapIntensity: 1.25,
      }),
    );
    collar.position.set(0, 0.26, SLOT_WELL_D * 0.5 - 0.04);
    collar.castShadow = true;
    grp.add(collar);
    return grp;
  }

  /** Sculpted Oak & Antique-Brass Parlor Mallet Prop for Hammer Booster */
  buildHammerProp(): THREE.Group {
    const grp = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.062, 1.15, 14), this.mats.oakMedium);
    handle.position.y = 0.55;
    handle.castShadow = true;
    grp.add(handle);

    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.60, 20), this.mats.brassBright);
    head.rotation.z = Math.PI * 0.5;
    head.position.y = 1.08;
    head.castShadow = true;
    grp.add(head);
    return grp;
  }
}
