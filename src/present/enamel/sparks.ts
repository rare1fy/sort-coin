import * as T from 'three';

// All screen-space effects use one batch of unit quads. Coordinates are
// in layout pixels and angles rotate clockwise, just like the 2D canvas.
const limit = 128;
const enum Shape {
  Glint,
  Streak,
  Glow,
  Confetti,
  Ring,
}

export class Sparks {
  private geo = new T.InstancedBufferGeometry();
  private transform = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  private shape = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  private color = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  private program = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: { pixel: { value: new T.Vector2() } },
    vertexShader: `
      attribute vec4 pose, shape, tint;
      uniform vec2 pixel;
      varying vec2 local;
      varying vec4 style;
      varying vec4 color;
      void main(){
        vec2 offset=mat2(pose.z,pose.w,-pose.w,pose.z)*(position.xy*shape.xy);
        gl_Position=vec4((pose.xy+offset)*pixel+vec2(-1.,1.),0.,1.);
        color=tint;
        style=shape;
        local=position.xy;
      }`,
    fragmentShader: `
      varying vec2 local;
      varying vec4 style;
      varying vec4 color;
      void main(){
        vec3 rgb=color.rgb;
        float opacity;
        if(style.z<${Shape.Glint}.5){
          float radius=style.w;
          vec2 q=abs(local)*style.xy;
          float star=max(q.x,q.y)+min(q.x,q.y)*3.2;
          float edge=1.-smoothstep(radius-1.,radius+.25,star);
          float halo=1.-smoothstep(0.,1.,length(local));
          rgb=mix(vec3(1.,.64,.15),rgb,edge);
          opacity=edge+halo*.41*(1.-edge);
        }else if(style.z<${Shape.Streak}.5){
          // A tapered tail and a narrow white-hot core at the leading end.
          float t=local.x*.5+.5;
          float tail=smoothstep(0.,.68,t)*(1.-smoothstep(.74,1.,t));
          float side=abs(local.y);
          float core=1.-smoothstep(0.,.15+.46*t,side);
          rgb=mix(rgb,vec3(1.),.56*core*t);
          opacity=tail*(.73*core+.27*(1.-smoothstep(0.,1.,side)));
        }else if(style.z<${Shape.Glow}.5){
          float fade=max(0.,1.-dot(local,local));
          opacity=fade*fade*fade;
        }else if(style.z<${Shape.Confetti}.5){
          float fold=local.x+.54*local.y;
          rgb*=mix(.70,1.06,smoothstep(-.06,.06,fold));
          rgb+=vec3(.26,.24,.19)*(1.-smoothstep(.0,.2,abs(fold)));
          vec2 edge=(1.-abs(local))*style.xy;
          opacity=smoothstep(0.,.58,min(edge.x,edge.y));
        }else{
          // Negative stroke selects the original, uniformly thin ring.
          float halfWidth=abs(style.w);
          float d=(length(local)-1.)*style.x+halfWidth+.5;
          float rim=1.-smoothstep(halfWidth-.5,halfWidth+.5,abs(d));
          float glow=1.-smoothstep(0.,max(3.,halfWidth*5.),-d);
          opacity=style.w<0.? rim : rim+.32*glow*(1.-rim)*step(d,0.);
        }
        gl_FragColor=vec4(rgb,color.a*opacity);
      }`,
  });
  readonly mesh = new T.Mesh(this.geo, this.program);
  constructor() {
    this.geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 2, 1, 0, 3, 2]);
    this.geo.setAttribute('pose', this.transform);
    this.geo.setAttribute('shape', this.shape);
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
    if (r < 0) return this.emit(Shape.Ring, x, y, 2 - r, 2 - r, 0, -1.5, hex, alpha);
    this.emit(Shape.Glint, x, y, r * 1.55, r * 1.55, rot, r, hex, alpha);
  }
  streak(x: number, y: number, length: number, width: number, angle: number, hex: string, alpha: number) {
    this.emit(Shape.Streak, x, y, length * 0.5, width * 0.5, angle, 0, hex, alpha);
  }
  glow(x: number, y: number, r: number, hex: string, alpha: number) {
    this.emit(Shape.Glow, x, y, r, r, 0, 0, hex, alpha);
  }
  confetti(x: number, y: number, w: number, h: number, angle: number, hex: string, alpha: number) {
    this.emit(Shape.Confetti, x, y, w * 0.5, h * 0.5, angle, 0, hex, alpha);
  }
  ring(x: number, y: number, r: number, width: number, hex: string, alpha: number) {
    if (r <= 0 || width <= 0) return;
    const extent = r + width * 0.5 + 0.5;
    this.emit(Shape.Ring, x, y, extent, extent, 0, width * 0.5, hex, alpha);
  }
  private emit(
    kind: Shape,
    x: number,
    y: number,
    rx: number,
    ry: number,
    angle: number,
    detail: number,
    hex: string,
    alpha: number,
  ) {
    const i = this.geo.instanceCount;
    if (i >= limit || alpha <= 0 || rx <= 0 || ry <= 0) return;
    if (!i) {
      this.mesh.visible = true;
      this.transform.needsUpdate = true;
      this.shape.needsUpdate = true;
      this.color.needsUpdate = true;
    }
    const rgb = parseInt(hex.slice(1), 16);
    this.transform.setXYZW(i, x, y, Math.cos(angle), Math.sin(angle));
    this.shape.setXYZW(i, rx, ry, kind, detail);
    this.color.setXYZW(i, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, alpha);
    this.geo.instanceCount++;
  }
}
