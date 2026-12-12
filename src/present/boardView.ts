// 《皇家筹码局 · Royal Mint Table》 Interactive 3D Board View:
// - Luxury Emerald Casino Baize Table & Bottom-to-Top Lacquered Mahogany 3×5 Ribbed Coin Rack
// - Real Metallic Bullion Coins with Parabolic Arc Flights, Squash-Stretch Landings & Golden Merge Bursts
// - Physical 3D Big Emerald Deal Button ("发币") with Direct 3D Raycast Picking & Spring Push Animation!
// - Live 3D Metallic Coin Icon Renderer for HUD Goal Badges!

import * as THREE from 'three';
import { isSlotActive } from '../core/hintAndStuck';
import {
  BOARD_SLOTS_COUNT,
  BoosterType,
  CoinType,
  CoverType,
  GameMode,
  SlotState,
  type CoinEntity,
  type EngineSnapshot,
  type GameEvent,
  type SlotModel,
} from '../core/types';
import { makeCanvas } from '../platform/index';
import { createMintMaterials, getTierPalette, type MintMaterialBank } from './look/materials';
import { buildMintStudio, fitCasinoCamera, type MintStudio } from './look/studio';
import {
  BOARD_TOTAL_D,
  BOARD_TOTAL_W,
  COIN_TILT_X,
  getCoinLocalPos,
  getSlotCenter,
  MintModelFactory,
  type CasinoTableRig,
} from './models/coinModels';
import { MintVfx } from './vfx';

interface SlotVisual {
  index: number;
  center: THREE.Vector3;
  root: THREE.Group;
  bed: THREE.Mesh;
  groovesGroup: THREE.Group;
  glowFrame: THREE.Mesh;
  lockOverlay: THREE.Group;
  lockPadlock: THREE.Group;
  completeBadge: THREE.Group;
  hitMesh: THREE.Mesh;
  coverGroup: THREE.Group;
  tagGroup: THREE.Group;
  shakeT: number;
}

interface CoinVisual {
  uid: number;
  type: CoinType;
  tier: number;
  stage: number;
  mesh: THREE.Group;
  slotIndex: number;
  posInSlot: number;
  curPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  flying: boolean;
  flyFrom: THREE.Vector3;
  flyTo: THREE.Vector3;
  flyDelay: number;
  flyT: number;
  flyDur: number;
  arcH: number;
  spinSign: number;
  bounceT: number;
  selectedLift: number;
}

interface HammerAnim {
  active: boolean;
  t: number;
  dur: number;
  targetPos: THREE.Vector3;
  impacted: boolean;
}

export type BoardPickResult =
  | { kind: 'deal_button' }
  | { kind: 'slot'; slotIndex: number; coinIdx?: number };

export class MintBoardView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 0.485, 0.1, 60);
  readonly mats: MintMaterialBank;
  readonly studio: MintStudio;
  readonly factory: MintModelFactory;
  readonly vfx = new MintVfx();

  private readonly slotVisuals: SlotVisual[] = [];
  private readonly coinVisuals = new Map<number, CoinVisual>();
  private readonly coinsRoot = new THREE.Group();
  private readonly tableRig: CasinoTableRig;
  private readonly hammerProp: THREE.Group;
  private readonly hammerAnim: HammerAnim = {
    active: false,
    t: 0,
    dur: 0.56,
    targetPos: new THREE.Vector3(),
    impacted: false,
  };

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly baseCamPos = new THREE.Vector3();
  private readonly baseCamLook = new THREE.Vector3(0, 0.02, 0.42);

  private trauma = 0;
  private clock = 0;
  private lastSnap: EngineSnapshot | null = null;
  private validTargetSlots = new Set<number>();
  private hintSlots: [number, number] | null = null;
  private iconCache = new Map<number, HTMLCanvasElement>();

  constructor(renderer: THREE.WebGLRenderer, shadowSize = 2048) {
    this.scene.background = new THREE.Color(0x3a2617);
    this.mats = createMintMaterials();
    this.studio = buildMintStudio(this.scene, renderer, shadowSize);
    this.factory = new MintModelFactory(this.mats);

    this.tableRig = this.factory.buildCasinoEnvironment();
    this.scene.add(this.tableRig.root);
    this.scene.add(this.coinsRoot);
    this.scene.add(this.vfx.root);

    // Build all 15 bottom-to-top ribbed slot channels + generous raycast hit boxes
    const hitGeo = new THREE.BoxGeometry(0.94, 0.50, 1.88);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < BOARD_SLOTS_COUNT; i++) {
      const center = getSlotCenter(i);
      const ch = this.factory.buildSlotChannel();
      ch.root.position.copy(center);
      this.scene.add(ch.root);

      const coverGroup = new THREE.Group();
      ch.root.add(coverGroup);

      const tagGroup = new THREE.Group();
      ch.root.add(tagGroup);

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.set(0, 0.24, 0);
      hitMesh.userData = { slotIndex: i };
      ch.root.add(hitMesh);

      this.slotVisuals.push({
        index: i,
        center,
        root: ch.root,
        bed: ch.bed,
        groovesGroup: ch.groovesGroup,
        glowFrame: ch.glowFrame,
        lockOverlay: ch.lockOverlay,
        lockPadlock: ch.lockPadlock,
        completeBadge: ch.completeBadge,
        hitMesh,
        coverGroup,
        tagGroup,
        shakeT: 0,
      });
    }

    // Sculpted 3D brass casino hammer booster prop
    this.hammerProp = this.factory.buildHammerProp();
    this.hammerProp.visible = false;
    this.scene.add(this.hammerProp);
  }

  resize(w: number, h: number): void {
    fitCasinoCamera(this.camera, w / Math.max(1, h), BOARD_TOTAL_W, BOARD_TOTAL_D);
    this.baseCamPos.copy(this.camera.position);
  }

  /** Triggers the physical 3D Deal Button press-down spring animation! */
  pressDealButton(): void {
    this.tableRig.dealButton.press();
  }

  setValidTargetSlots(targets: Set<number>): void {
    this.validTargetSlots = targets;
  }

  setHintSlots(pair: [number, number] | null): void {
    this.hintSlots = pair;
  }

  private getCoinWorldPos(slotIndex: number, posInSlot: number): THREE.Vector3 {
    const center = this.slotVisuals[slotIndex].center;
    const local = getCoinLocalPos(posInSlot);
    return new THREE.Vector3(center.x + local.x, center.y + local.y, center.z + local.z);
  }

  sync(snap: EngineSnapshot, events: readonly GameEvent[]): void {
    this.lastSnap = snap;

    // 1. Update slot open/locked visibility (ribbed 10-groove channel vs locked mahogany shutter!)
    // Show brass padlock ONLY on the first plain locked slot (matching reference screenshot restraint!)
    const hasExplicitRent = snap.slots.some((s) => s.state === SlotState.RentLocked);
    const hasRentBooster = (snap.boosterCounts[BoosterType.RentSlot] ?? 0) > 0;
    let skippedFirstForRent = false;
    let shownPadlock = false;

    for (let i = 0; i < BOARD_SLOTS_COUNT; i++) {
      const sv = this.slotVisuals[i];
      const sm = snap.slots[i];

      if (sm.state === SlotState.Opened || sm.state === SlotState.RentOpened) {
        sv.groovesGroup.visible = true;
        sv.lockOverlay.visible = false;
        sv.lockPadlock.visible = false;
        sv.completeBadge.visible = false;
      } else if (sm.state === SlotState.Completed) {
        sv.groovesGroup.visible = true;
        sv.lockOverlay.visible = false;
        sv.lockPadlock.visible = false;
        sv.completeBadge.visible = true;
      } else {
        sv.groovesGroup.visible = false;
        sv.lockOverlay.visible = true;
        sv.completeBadge.visible = false;
        const isCardSlot =
          snap.mode === GameMode.MainCampaign &&
          (sm.state === SlotState.Free ||
            sm.state === SlotState.Purchaseable ||
            sm.state === SlotState.RentLocked ||
            (!hasExplicitRent && hasRentBooster && sm.state === SlotState.Locked && !skippedFirstForRent));
        if (!hasExplicitRent && hasRentBooster && sm.state === SlotState.Locked && !skippedFirstForRent) {
          skippedFirstForRent = true;
        }
        if (!isCardSlot && !shownPadlock) {
          sv.lockPadlock.visible = true;
          shownPadlock = true;
        } else {
          sv.lockPadlock.visible = false;
        }
      }

      this.syncSlotCovers(sv, sm);
      this.syncSlotTag(sv, sm);
    }

    // 2. Collect per-event animation cues
    const moveFlights = new Map<number, { srcSlot: number; srcIdx: number; delay: number; arcH: number }>();
    const dealFlights = new Map<number, { delay: number }>();
    const mergeSpawns = new Set<number>();

    for (const ev of events) {
      if (ev.type === 'move') {
        const count = ev.movedUids.length;
        for (let k = 0; k < count; k++) {
          const uid = ev.movedUids[count - 1 - k];
          moveFlights.set(uid, {
            srcSlot: ev.srcSlot,
            srcIdx: ev.srcStartIdx + (count - 1 - k),
            delay: ev.isGroup ? 0 : k * 0.032,
            arcH: ev.isGroup ? 1.05 : 1.18,
          });
        }
      } else if (ev.type === 'deal') {
        this.tableRig.dealButton.press();
        let waveIdx = 0;
        for (const ds of ev.dealtSlots) {
          for (const uid of ds.addedUids) {
            dealFlights.set(uid, { delay: waveIdx * 0.022 });
            waveIdx++;
          }
        }
      } else if (ev.type === 'merge') {
        for (const uid of ev.spawnedUids) mergeSpawns.add(uid);
        const p = this.getCoinWorldPos(ev.slotIndex, 1);
        const pal = getTierPalette(ev.toTier);
        this.vfx.burstMerge(p, '#' + pal.metalHex.toString(16).padStart(6, '0'), ev.isNewTier);
        this.trauma = Math.min(1, this.trauma + (ev.isNewTier ? 0.55 : 0.34));
      } else if (ev.type === 'slot_complete') {
        const p = this.slotVisuals[ev.slotIndex].center.clone().add(new THREE.Vector3(0, 0.5, 0));
        this.vfx.burstMerge(p, '#ffdf6b', true);
        this.trauma = Math.min(1, this.trauma + 0.45);
      } else if (ev.type === 'mechanic_hit') {
        const p = this.slotVisuals[ev.slotIndex].center.clone().add(new THREE.Vector3(0, 0.45, 0));
        const shatterKind =
          ev.kind === 'ice' ||
          ev.kind === 'box' ||
          ev.kind === 'rope' ||
          ev.kind === 'cage' ||
          ev.kind === 'curtain' ||
          ev.kind === 'trunk'
            ? ev.kind
            : 'box';
        this.vfx.burstShatter(p, shatterKind);
        if (ev.broken) this.trauma = Math.min(1, this.trauma + 0.25);
      } else if (ev.type === 'mistake') {
        if (ev.slotIndex !== undefined && this.slotVisuals[ev.slotIndex]) {
          this.slotVisuals[ev.slotIndex].shakeT = 0.24;
        }
      } else if (ev.type === 'booster_used' && ev.booster === BoosterType.Hammer && ev.slotIndex !== undefined) {
        this.triggerHammerAnim(ev.slotIndex);
      } else if (ev.type === 'slot_unlocked') {
        const p = this.slotVisuals[ev.slotIndex].center.clone().add(new THREE.Vector3(0, 0.35, 0));
        this.vfx.burstMerge(p, '#62f29e', false);
      }
    }

    // 3. Reconcile active CoinVisuals against EngineSnapshot
    const aliveUids = new Set<number>();

    for (const sm of snap.slots) {
      for (let ci = 0; ci < sm.coins.length; ci++) {
        const coin: CoinEntity = sm.coins[ci];
        aliveUids.add(coin.uid);
        const targetPos = this.getCoinWorldPos(sm.index, ci);
        let cv = this.coinVisuals.get(coin.uid);

        if (!cv) {
          const mesh = this.factory.buildCoinMesh(coin.type, coin.tier, coin.stage);
          const dealInfo = dealFlights.get(coin.uid);
          const isMergeNew = mergeSpawns.has(coin.uid);

          // Dealt coins shoot smoothly out of the Round Bakelite 3D Deal Button at the bottom!
          const startPos = dealInfo
            ? new THREE.Vector3(0, 0.42, BOARD_TOTAL_D * 0.5 + 1.08)
            : targetPos.clone();

          mesh.position.copy(startPos);
          this.coinsRoot.add(mesh);

          cv = {
            uid: coin.uid,
            type: coin.type,
            tier: coin.tier,
            stage: coin.stage,
            mesh,
            slotIndex: sm.index,
            posInSlot: ci,
            curPos: startPos.clone(),
            targetPos: targetPos.clone(),
            flying: Boolean(dealInfo),
            flyFrom: startPos.clone(),
            flyTo: targetPos.clone(),
            flyDelay: dealInfo?.delay ?? 0,
            flyT: 0,
            flyDur: 0.32,
            arcH: 1.35,
            spinSign: sm.index % 2 === 0 ? 1 : -1,
            bounceT: isMergeNew ? 0.36 : 0,
            selectedLift: 0,
          };
          this.coinVisuals.set(coin.uid, cv);
        } else {
          // Rebuild coin mesh if mechanic stage or type changed (e.g. Hidden revealed or Frozen thawed!)
          if (cv.type !== coin.type || cv.tier !== coin.tier || cv.stage !== coin.stage) {
            this.coinsRoot.remove(cv.mesh);
            cv.mesh = this.factory.buildCoinMesh(coin.type, coin.tier, coin.stage);
            cv.mesh.position.copy(cv.curPos);
            this.coinsRoot.add(cv.mesh);
            cv.type = coin.type;
            cv.tier = coin.tier;
            cv.stage = coin.stage;
            cv.bounceT = 0.24;
          }

          const moveInfo = moveFlights.get(coin.uid);
          if (moveInfo) {
            cv.flying = true;
            cv.flyFrom.copy(cv.curPos);
            cv.flyTo.copy(targetPos);
            cv.flyDelay = moveInfo.delay;
            cv.flyT = 0;
            cv.flyDur = 0.25;
            cv.arcH = moveInfo.arcH;
            cv.spinSign = targetPos.x >= cv.curPos.x ? 1 : -1;
          } else if (cv.slotIndex !== sm.index || cv.posInSlot !== ci) {
            if (!cv.flying) {
              cv.flying = true;
              cv.flyFrom.copy(cv.curPos);
              cv.flyTo.copy(targetPos);
              cv.flyDelay = 0;
              cv.flyT = 0;
              cv.flyDur = 0.18;
              cv.arcH = 0.32;
              cv.spinSign = 1;
            } else {
              cv.flyTo.copy(targetPos);
            }
          }
          cv.slotIndex = sm.index;
          cv.posInSlot = ci;
          cv.targetPos.copy(targetPos);
        }
      }
    }

    for (const [uid, cv] of this.coinVisuals) {
      if (!aliveUids.has(uid)) {
        this.coinsRoot.remove(cv.mesh);
        this.coinVisuals.delete(uid);
      }
    }
  }

  private syncSlotCovers(sv: SlotVisual, sm: SlotModel): void {
    const sig = sm.covers.map((c) => `${c.id}:${c.type}:${c.startIndex}:${c.coinsCount}:${c.targetTier}:${c.stage}`).join('|');
    if (sv.coverGroup.userData.sig === sig) return;
    sv.coverGroup.userData.sig = sig;
    while (sv.coverGroup.children.length > 0) sv.coverGroup.remove(sv.coverGroup.children[0]);
    for (const c of sm.covers) {
      const m =
        c.type === CoverType.Curtain
          ? this.factory.buildCurtainCover(c.startIndex, c.coinsCount, c.targetTier, c.stage)
          : this.factory.buildCageCover(c.startIndex, c.coinsCount);
      sv.coverGroup.add(m);
    }
  }

  private syncSlotTag(sv: SlotVisual, sm: SlotModel): void {
    const sig = sm.slotTag ? `${sm.slotTag.coinTier}` : '';
    if (sv.tagGroup.userData.sig === sig) return;
    sv.tagGroup.userData.sig = sig;
    while (sv.tagGroup.children.length > 0) sv.tagGroup.remove(sv.tagGroup.children[0]);
    if (sm.slotTag) {
      sv.tagGroup.add(this.factory.buildSlotTagCollar(sm.slotTag.coinTier));
    }
  }

  private triggerHammerAnim(slotIndex: number): void {
    const center = this.slotVisuals[slotIndex].center;
    this.hammerAnim.active = true;
    this.hammerAnim.t = 0;
    this.hammerAnim.impacted = false;
    this.hammerAnim.targetPos.set(center.x + 0.55, 0.35, center.z + 0.15);
    this.hammerProp.visible = true;
  }

  update(dt: number, forceHideDealButton = false): void {
    this.clock += dt;
    this.vfx.update(dt);

    const showDealButton = !forceHideDealButton && (this.lastSnap?.mode ?? GameMode.MainCampaign) === GameMode.MainCampaign;
    this.tableRig.update(dt, this.clock, showDealButton);

    // 1. Trauma^2 micro-camera shake
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 1.9);
      const shake = this.trauma * this.trauma * 0.13;
      this.camera.position.set(
        this.baseCamPos.x + (Math.random() * 2 - 1) * shake,
        this.baseCamPos.y + (Math.random() * 2 - 1) * shake * 0.5,
        this.baseCamPos.z + (Math.random() * 2 - 1) * shake,
      );
      this.camera.lookAt(this.baseCamLook);
    } else {
      this.camera.position.copy(this.baseCamPos);
      this.camera.lookAt(this.baseCamLook);
    }

    // 2. Slot highlights & mistake shakes
    const selSlot = this.lastSnap?.selectedSlot ?? null;
    const selRange = this.lastSnap?.selectedRange ?? null;
    const activeBooster = this.lastSnap?.activeBooster ?? BoosterType.None;
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 6.0);

    for (const sv of this.slotVisuals) {
      if (sv.shakeT > 0) {
        sv.shakeT = Math.max(0, sv.shakeT - dt);
        sv.root.position.x = sv.center.x + Math.sin(sv.shakeT * 58) * 0.08 * (sv.shakeT / 0.24);
      } else {
        sv.root.position.x = sv.center.x;
      }

      const sm = this.lastSnap?.slots[sv.index];
      const glowMat = sv.glowFrame.material as THREE.MeshBasicMaterial;
      let op = 0;
      let col = 0x52ff9a;

      if (selSlot === sv.index) {
        op = 0.28 + pulse * 0.14;
        col = 0xffe066;
      } else if (this.validTargetSlots.has(sv.index)) {
        op = 0.26 + pulse * 0.18;
        col = 0x52ff9a;
      } else if (this.hintSlots && (this.hintSlots[0] === sv.index || this.hintSlots[1] === sv.index)) {
        op = 0.24 + pulse * 0.20;
        col = this.hintSlots[0] === sv.index ? 0xffe066 : 0x52ff9a;
      } else if (activeBooster === BoosterType.Hammer && sm && isSlotActive(sm) && sm.coins.length > 0) {
        op = 0.22 + pulse * 0.16;
        col = 0xff6b5a;
      } else if (activeBooster === BoosterType.Reverse && sm && isSlotActive(sm) && sm.coins.length >= 2) {
        op = 0.22 + pulse * 0.16;
        col = 0x70d0ff;
      } else if (activeBooster === BoosterType.RentSlot && sm && sm.state === SlotState.Locked) {
        op = 0.26 + pulse * 0.16;
        col = 0xffb84d;
      }

      glowMat.opacity = op;
      glowMat.color.setHex(col);
    }

    // 3. Coin flight arcs, selection lift & landing bounce
    for (const cv of this.coinVisuals.values()) {
      const isSelected =
        selSlot === cv.slotIndex &&
        selRange !== null &&
        cv.posInSlot >= selRange.start &&
        cv.posInSlot <= selRange.end;

      const targetLift = isSelected ? 0.34 + Math.sin(this.clock * 7.5 + cv.posInSlot * 0.35) * 0.025 : 0;
      cv.selectedLift += (targetLift - cv.selectedLift) * Math.min(1, dt * 18);

      if (cv.flying) {
        if (cv.flyDelay > 0) {
          cv.flyDelay -= dt;
        } else {
          cv.flyT += dt / cv.flyDur;
          if (cv.flyT >= 1) {
            cv.flying = false;
            cv.flyT = 1;
            cv.curPos.copy(cv.flyTo);
            cv.bounceT = 0.22;
            cv.mesh.rotation.set(COIN_TILT_X, 0, 0);
          } else {
            const u = cv.flyT;
            const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) * 0.5;
            cv.curPos.lerpVectors(cv.flyFrom, cv.flyTo, ease);
            cv.curPos.y += Math.sin(u * Math.PI) * cv.arcH;
            cv.mesh.rotation.set(
              COIN_TILT_X + Math.sin(u * Math.PI) * 0.65,
              u * Math.PI * 2 * cv.spinSign,
              Math.sin(u * Math.PI) * 0.22 * cv.spinSign,
            );
          }
        }
      } else {
        cv.curPos.lerp(cv.targetPos, Math.min(1, dt * 16));
        cv.mesh.rotation.set(COIN_TILT_X, 0, 0);
      }

      cv.mesh.position.set(cv.curPos.x, cv.curPos.y + cv.selectedLift, cv.curPos.z);

      if (cv.bounceT > 0) {
        cv.bounceT = Math.max(0, cv.bounceT - dt);
        const k = cv.bounceT / 0.24;
        const s = 1 + Math.sin(k * Math.PI * 2) * 0.055 * k;
        cv.mesh.scale.set(s, s, 2 - s);
      } else {
        const sc = isSelected ? 1.06 : 1.0;
        cv.mesh.scale.set(sc, sc, sc);
      }
    }

    // 4. Hammer swing animation
    if (this.hammerAnim.active) {
      this.hammerAnim.t += dt / this.hammerAnim.dur;
      const u = this.hammerAnim.t;
      if (u >= 1) {
        this.hammerAnim.active = false;
        this.hammerProp.visible = false;
      } else {
        this.hammerProp.position.copy(this.hammerAnim.targetPos);
        let rotZ = 0;
        if (u < 0.35) {
          rotZ = -0.35 - (u / 0.35) * 0.78;
        } else if (u < 0.55) {
          const k = (u - 0.35) / 0.20;
          rotZ = -1.13 + k * k * 2.25;
        } else {
          if (!this.hammerAnim.impacted) {
            this.hammerAnim.impacted = true;
            this.trauma = Math.min(1, this.trauma + 0.42);
            this.vfx.burstShatter(this.hammerAnim.targetPos.clone().add(new THREE.Vector3(-0.5, 0.1, 0)), 'box');
          }
          const k = (u - 0.55) / 0.45;
          rotZ = 1.12 * (1 - k);
        }
        this.hammerProp.rotation.set(0.25, 0, rotZ);
      }
    }
  }

  /** Raycasts screen coordinates against the physical 3D Deal Button FIRST, then individual coins (FreeMove), then 15 slots! */
  pick(
    clientX: number,
    clientY: number,
    viewW: number,
    viewH: number,
    preferCoinPick: boolean,
  ): BoardPickResult | null {
    this.ndc.set((clientX / Math.max(1, viewW)) * 2 - 1, -(clientY / Math.max(1, viewH)) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);

    // 1. Check physical 3D Deal Button first when visible (Main Campaign mode)
    if (this.tableRig.dealButton.root.visible) {
      const btnHits = this.raycaster.intersectObject(this.tableRig.dealButton.hitMesh, false);
      if (btnHits.length > 0) {
        return { kind: 'deal_button' };
      }
    }

    // 2. If FreeMove booster is active, allow picking an exact coin anywhere inside a slot!
    if (preferCoinPick) {
      const coinMeshes: THREE.Object3D[] = [];
      for (const cv of this.coinVisuals.values()) {
        cv.mesh.userData = { slotIndex: cv.slotIndex, coinIdx: cv.posInSlot };
        coinMeshes.push(cv.mesh);
      }
      const hits = this.raycaster.intersectObjects(coinMeshes, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && obj.userData.slotIndex === undefined) obj = obj.parent;
        if (obj && typeof obj.userData.slotIndex === 'number') {
          return { kind: 'slot', slotIndex: obj.userData.slotIndex, coinIdx: obj.userData.coinIdx };
        }
      }
    }

    // 3. Slot channel hitboxes
    const hitMeshes = this.slotVisuals.map((s) => s.hitMesh);
    const hits = this.raycaster.intersectObjects(hitMeshes, false);
    if (hits.length > 0) {
      const idx = hits[0].object.userData.slotIndex as number;
      return { kind: 'slot', slotIndex: idx };
    }
    return null;
  }

  /** Projects a 3D slot position into crisp 2D CSS pixel coordinates for HUD badges/slot cards. */
  projectSlot(slotIndex: number, viewW: number, viewH: number, yOff = 0.25, zOff = 0): [number, number] {
    const sv = this.slotVisuals[slotIndex];
    if (!sv) return [viewW * 0.5, viewH * 0.5];
    const v = new THREE.Vector3(sv.center.x, sv.center.y + yOff, sv.center.z + zOff);
    v.project(this.camera);
    return [(v.x * 0.5 + 0.5) * viewW, (-v.y * 0.5 + 0.5) * viewH];
  }

  /** Projects a slot's full screen rectangle [x, y, w, h] so unlock/rent cards fit snugly inside the 3D slot footprint! */
  projectSlotRect(slotIndex: number, viewW: number, viewH: number): [number, number, number, number] {
    const sv = this.slotVisuals[slotIndex];
    if (!sv) return [0, 0, 50, 90];
    const hw = 0.43;
    const hd = 0.90;
    const pts = [
      new THREE.Vector3(sv.center.x - hw, 0.228, sv.center.z - hd),
      new THREE.Vector3(sv.center.x + hw, 0.228, sv.center.z - hd),
      new THREE.Vector3(sv.center.x - hw, 0.228, sv.center.z + hd),
      new THREE.Vector3(sv.center.x + hw, 0.228, sv.center.z + hd),
    ];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      p.project(this.camera);
      const sx = (p.x * 0.5 + 0.5) * viewW;
      const sy = (-p.y * 0.5 + 0.5) * viewH;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    return [minX, minY, Math.max(24, maxX - minX), Math.max(40, maxY - minY)];
  }

  /** Renders a crisp high-res 3D metallic coin portrait to an offscreen canvas (cached per tier for HUD Goal cards!). */
  getCoinIcon(renderer: THREE.WebGLRenderer, tier: number): HTMLCanvasElement {
    const cached = this.iconCache.get(tier);
    if (cached) return cached;

    const size = 96;
    const rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
    });
    const iconScene = new THREE.Scene();
    iconScene.environment = this.scene.environment;
    const iconCam = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
    iconCam.position.set(0, 0.14, 2.05);
    iconCam.lookAt(0, 0, 0);

    const k = new THREE.DirectionalLight(0xfff2d8, 5.2);
    k.position.set(-2.0, 2.8, 3.6);
    iconScene.add(k);
    const f = new THREE.DirectionalLight(0xd4e4f7, 1.8);
    f.position.set(2.4, 1.6, 3.4);
    iconScene.add(f);
    iconScene.add(new THREE.HemisphereLight(0xfaf3e4, 0x4a3826, 1.35));

    const coin = this.factory.buildCoinMesh(CoinType.Default, tier, 0);
    coin.rotation.set(-0.28, 0.10, 0);
    iconScene.add(coin);

    const prevTarget = renderer.getRenderTarget();
    const prevClearAlpha = renderer.getClearAlpha();
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);

    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(iconScene, iconCam);

    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, size, size, pixels);

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    rt.dispose();

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext('2d')!;
    const imgData = ctx.createImageData(size, size);
    const dst = imgData.data;
    // Linear -> sRGB gamma encoding on offscreen render target readback so HUD coin icons shine like live board coins!
    for (let y = 0; y < size; y++) {
      const srcRow = (size - 1 - y) * size * 4;
      const dstRow = y * size * 4;
      for (let x = 0; x < size * 4; x += 4) {
        dst[dstRow + x] = Math.min(255, Math.round(Math.pow(pixels[srcRow + x] / 255, 1 / 2.2) * 255));
        dst[dstRow + x + 1] = Math.min(255, Math.round(Math.pow(pixels[srcRow + x + 1] / 255, 1 / 2.2) * 255));
        dst[dstRow + x + 2] = Math.min(255, Math.round(Math.pow(pixels[srcRow + x + 2] / 255, 1 / 2.2) * 255));
        dst[dstRow + x + 3] = pixels[srcRow + x + 3];
      }
    }
    ctx.putImageData(imgData, 0, 0);
    this.iconCache.set(tier, canvas);
    return canvas;
  }
}
