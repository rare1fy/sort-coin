// 3D Royal Mint VFX: golden merge star bursts, expanding brass rings, ice/crate/rope/cage shatter shards,
// and subtle sunlit dust motes drifting across the banker's desk!

import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
  gravity: number;
}

interface Ring {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  targetScale: number;
}

function createStarGeo(outerR = 0.068, innerR = 0.032, depth = 0.018): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

export class MintVfx {
  readonly root = new THREE.Group();
  private readonly particles: Particle[] = [];
  private readonly rings: Ring[] = [];
  private readonly starGeo = createStarGeo();
  private readonly shardGeo = new THREE.OctahedronGeometry(0.055, 0);
  private readonly chipGeo = new THREE.BoxGeometry(0.06, 0.025, 0.04);
  private readonly ringGeo = new THREE.RingGeometry(0.24, 0.34, 28);
  private readonly motes: THREE.Points;
  private moteTime = 0;

  constructor() {
    this.ringGeo.rotateX(-Math.PI / 2);

    // Subtle golden sunlit motes floating softly above the velvet desk
    const moteCount = 36;
    const pos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 6.4;
      pos[i * 3 + 1] = 0.4 + Math.random() * 2.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 7.2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xffe8a6,
      size: 0.045,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.motes = new THREE.Points(moteGeo, moteMat);
    this.root.add(this.motes);
  }

  burstMerge(pos: THREE.Vector3, hexColor: string, isBig = false): void {
    const count = isBig ? 22 : 14;
    const baseCol = new THREE.Color(hexColor);
    const goldCol = new THREE.Color(0xffe178);
    const creamCol = new THREE.Color(0xfff7cf);

    for (let i = 0; i < count; i++) {
      const col = i % 3 === 0 ? goldCol : i % 3 === 1 ? baseCol : creamCol;
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.35,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(i % 2 === 0 ? this.starGeo : this.chipGeo, mat);
      mesh.position.copy(pos);
      mesh.position.y += 0.22;
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = (isBig ? 1.7 : 1.2) + Math.random() * 1.6;
      const up = (isBig ? 3.2 : 2.3) + Math.random() * 1.8;
      this.root.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, up, Math.sin(ang) * spd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 11),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.32,
        baseScale: isBig ? 1.05 : 0.82,
        gravity: 6.2,
      });
    }

    const rMat = new THREE.MeshBasicMaterial({
      color: isBig ? 0xffe47a : baseCol,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rMesh = new THREE.Mesh(this.ringGeo, rMat);
    rMesh.position.set(pos.x, pos.y + 0.06, pos.z);
    rMesh.scale.setScalar(0.35);
    this.root.add(rMesh);
    this.rings.push({
      mesh: rMesh,
      life: 0,
      maxLife: isBig ? 0.52 : 0.38,
      targetScale: isBig ? 2.4 : 1.75,
    });
  }

  burstShatter(pos: THREE.Vector3, kind: 'ice' | 'box' | 'rope' | 'cage' | 'curtain' | 'trunk'): void {
    const colorMap: Record<typeof kind, number> = {
      ice: 0xaeeaff,
      box: 0xc28a4f,
      rope: 0xe3c388,
      cage: 0xe6bc5c,
      curtain: 0xc43147,
      trunk: 0x87562b,
    };
    const col = new THREE.Color(colorMap[kind]);
    const geo = kind === 'ice' || kind === 'cage' ? this.shardGeo : this.chipGeo;
    const count = 14;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: kind === 'ice' ? 0x246b8a : 0x000000,
        emissiveIntensity: kind === 'ice' ? 0.3 : 0,
        roughness: kind === 'ice' ? 0.15 : 0.65,
        metalness: kind === 'cage' ? 0.8 : 0.1,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      mesh.position.y += 0.24 + Math.random() * 0.18;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.1 + Math.random() * 1.9;
      this.root.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.0 + Math.random() * 2.1, Math.sin(ang) * spd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        life: 0,
        maxLife: 0.45 + Math.random() * 0.28,
        baseScale: 0.85 + Math.random() * 0.4,
        gravity: 7.5,
      });
    }
  }

  update(dt: number): void {
    this.moteTime += dt;
    this.motes.position.y = Math.sin(this.moteTime * 0.6) * 0.06;
    this.motes.rotation.y = this.moteTime * 0.02;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const u = p.life / p.maxLife;
      if (u >= 1) {
        this.root.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const sc = p.baseScale * (u < 0.16 ? u / 0.16 : 1 - (u - 0.16) / 0.84);
      p.mesh.scale.setScalar(Math.max(0.01, sc));
      (p.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, 1 - u * u);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      const u = r.life / r.maxLife;
      if (u >= 1) {
        this.root.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - u, 3);
      r.mesh.scale.setScalar(0.35 + (r.targetScale - 0.35) * ease);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - u));
    }
  }

  dispose(): void {
    for (const p of this.particles) {
      this.root.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    for (const r of this.rings) {
      this.root.remove(r.mesh);
      (r.mesh.material as THREE.Material).dispose();
    }
    this.starGeo.dispose();
    this.shardGeo.dispose();
    this.chipGeo.dispose();
    this.ringGeo.dispose();
    this.motes.geometry.dispose();
    (this.motes.material as THREE.Material).dispose();
  }
}
