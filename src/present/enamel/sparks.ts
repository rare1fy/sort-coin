import * as T from 'three';

// Screen-space glints and rings share one small dynamic buffer. A burst
// doesn't dirty the full-screen canvas of text and tap targets.
const limit = 128;
export class Sparks {
  private geo = new T.InstancedBufferGeometry();
  private transform = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  private color = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  private program = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: { pixel: { value: new T.Vector2() } },
    vertexShader: `
      attribute vec4 pose, tint;
      uniform vec2 pixel;
      varying vec2 local;
      varying float radius;
      varying vec4 color;
      void main(){
        float a=pose.w;
        radius=pose.z;
        float r=radius<0.? 3.-radius : radius*1.55;
        vec2 offset=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*r;
        gl_Position=vec4((pose.xy+offset)*pixel+vec2(-1.,1.),0.,1.);
        color=tint;
        local=position.xy*r;
      }`,
    fragmentShader: `
      varying vec2 local;
      varying float radius;
      varying vec4 color;
      void main(){
        float d=length(local);
        if(radius<0.){
          gl_FragColor=vec4(color.rgb,color.a*(1.-smoothstep(1.,2.,abs(d+radius))));
        }else{
          vec2 q=abs(local);
          float star=max(q.x,q.y)+min(q.x,q.y)*3.2;
          float edge=1.-smoothstep(radius-1.,radius+.25,star);
          float halo=1.-smoothstep(0.,radius*1.55,d);
          gl_FragColor=vec4(mix(vec3(1.,.64,.15),color.rgb,edge),color.a*(edge+halo*.41*(1.-edge)));
        }
      }`,
  });
  readonly mesh = new T.Mesh(this.geo, this.program);
  constructor() {
    this.geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 2, 1, 0, 3, 2]);
    this.geo.setAttribute('pose', this.transform);
    this.geo.setAttribute('tint', this.color);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }
  begin(w: number, h: number) {
    this.mesh.visible = false;
    this.geo.instanceCount = 0;
    this.program.uniforms.pixel.value.set(2 / w, -2 / h);
  }
  put(x: number, y: number, r: number, rot: number, hex: string, alpha: number) {
    const i = this.geo.instanceCount;
    if (i >= limit) return;
    if (!i) {
      this.mesh.visible = true;
      this.transform.needsUpdate = true;
      this.color.needsUpdate = true;
    }
    const rgb = parseInt(hex.slice(1), 16);
    this.transform.setXYZW(i, x, y, r, rot);
    this.color.setXYZW(i, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, alpha);
    this.geo.instanceCount++;
  }
}
