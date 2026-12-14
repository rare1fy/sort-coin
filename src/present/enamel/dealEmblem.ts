import * as T from 'three';
import { Finish, Parts } from './model';
import { Face, starCoin } from './ornaments';

const gold = new T.Color(1, 0.59, 0.025);
const blue = new T.Color(0.025, 0.53, 1);
const period = 4.8;
const rockTime = 1.45;
const lag = 0.17;

// A brief roll of light across the pair, then a long rest. Keep the idle
// renderer asleep between gestures, including when no other crests are live.
export const emblemAwake = (clock: number) => clock % period <= rockTime + lag;

function pair() {
  const parts = new Parts();
  starCoin((g, face) => parts.mount(g, Finish.Ornament, face), 28);
  const metal = new T.ShaderMaterial({
    vertexShader: `
      attribute vec4 info;
      varying vec3 N, V, tint, local;
      varying float face;
      void main(){
        mat4 m=modelMatrix*instanceMatrix;
        vec4 world=m*vec4(position,1.);
        N=normalize(mat3(m)*normal);
        V=cameraPosition-world.xyz;
        tint=instanceColor;
        local=position;
        face=info.y;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader: `
      varying vec3 N, V, tint, local;
      varying float face;
      void main(){
        vec3 n=normalize(N), v=normalize(V);
        vec3 r=reflect(-v,n);
        float key=dot(n,normalize(vec3(-.58,.58,.9)));
        float stripe=1.-smoothstep(.02,.25,abs(r.x+.42*r.y+.27+.95*local.x));
        vec3 c;
        if(face<${Face.Field}.-.5){
          float k=.5+.28*key+.22*n.z+.13*cos(11.*r.x+5.*r.y);
          c=mix(vec3(.45,.14,.015),vec3(1.,.74,.15),smoothstep(.19,.88,k));
          c+=vec3(.49,.51,.67)*(.88*stripe+smoothstep(.84,1.,k));
          // A narrow polished lip and a darker groove beneath it.
          c*=.73+.27*smoothstep(.024,.055,local.z);
          if(local.z>.034 && local.z<.095)
            c*=.86+.14*cos(32.*atan(local.y,local.x));
        }else if(face<${Face.Star}.-.5){
          float field=1.-smoothstep(.15,.222,length(local.xy));
          c=tint*(.8+.24*key+.92*local.y+.15*field)+vec3(.17,.23,.28)*stripe;
        }else{
          c=mix(vec3(.65,.27,.015),vec3(1.,.975,.68),smoothstep(.05,.91,n.z));
          c+=vec3(.24,.21,.25)*(stripe+.45*key);
        }
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const mesh = new T.InstancedMesh(parts.geometry(), metal, 2);
  mesh.setColorAt(0, gold);
  mesh.setColorAt(1, gold);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

// Both coins ride the plunger as rigid bodies. All poses are in cap space.
export class DealEmblem {
  readonly mesh = pair();
  readonly shadows = new T.Vector4();
  private pose = new T.Object3D();
  private mixed = false;

  update(show: boolean, mixed: boolean, clock: number, press: number, recoil: number, reduced: boolean) {
    this.mesh.visible = show;
    if (!show) {
      this.shadows.set(4, 4, 4, 4);
      return;
    }
    if (mixed !== this.mixed) {
      this.mixed = mixed;
      this.mesh.setColorAt(0, mixed ? blue : gold);
      this.mesh.instanceColor!.needsUpdate = true;
    }
    const down = Math.min(1, Math.max(0, press));
    const t = clock % period;
    const m = this.pose;
    for (let i = 0; i < 2; i++) {
      const phase = Math.min(1, Math.max(0, (t - i * lag) / rockTime));
      const sway = reduced ? 0 : Math.sin(Math.PI * phase) ** 2 * (1 - down);
      const wave = sway * Math.sin(2 * Math.PI * phase);
      const u = Math.max(0, Math.min(1, (1 - recoil - i * 0.15) / 0.85));
      const kick = reduced ? 0 : 4 * u * (1 - u);
      const lift = 0.028 * sway + (i ? 0.119 : 0.067) * kick;
      const x = i ? -0.485 + 0.024 * kick : -0.746 - 0.026 * kick;
      const y = i ? -0.138 - 0.018 * sway : 0.074 + 0.022 * sway;
      m.position.set(x, y, (i ? 0.6 : 0.388) + lift);
      m.rotation.set(i ? -0.37 + 0.19 * wave : -0.105 + 0.16 * sway,
        i ? -0.285 + 0.46 * wave - 0.26 * kick : 0.235 - 0.38 * wave + 0.21 * kick,
        i ? -0.19 - 0.19 * sway - 0.28 * kick : 0.29 + 0.18 * sway + 0.24 * kick);
      m.scale.setScalar(i ? 0.715 : 0.67);
      m.updateMatrix();
      this.mesh.setMatrixAt(i, m.matrix);
      this.shadows.setComponent(2 * i, x + 0.026 + lift * 0.35);
      this.shadows.setComponent(2 * i + 1, y - 0.031 - lift * 0.29);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
