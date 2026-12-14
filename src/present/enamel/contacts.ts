import * as T from 'three';

// The moving camera has one contact ellipse per occupied groove. Send 15
// transforms to a small alpha mask instead of copying a full canvas per frame.
// The tray samples this in screen space, just like its gameplay shadow layer.
export class ShowcaseShadows {
  private target = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false, stencilBuffer: false,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter,
  });
  private pose = new T.InstancedBufferAttribute(new Float32Array(15 * 4), 4).setUsage(T.DynamicDrawUsage);
  private geo = new T.InstancedBufferGeometry();
  private scene = new T.Scene();
  private size = new T.Vector2();

  constructor() {
    this.geo.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    this.geo.setAttribute('pose', this.pose);
    this.geo.setIndex([0,1,2, 0,2,3]);
    const shadow = new T.Mesh(this.geo, new T.ShaderMaterial({
      uniforms: { pixel: { value: this.size } },
      transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `
        uniform vec2 pixel;
        attribute vec4 pose;
        varying vec2 delta;
        varying float lift;
        void main(){
          lift=pose.w;
          delta=position.xy*.75;
          vec2 center=pose.xy+pose.z*(vec2(.051,.116)+lift*vec2(.065,.08));
          vec2 xy=center+delta*pose.z*vec2(1.,-.85+.26*lift);
          gl_Position=vec4(xy*pixel+vec2(-1.,1.),0.,1.);
        }`,
      fragmentShader: `
        varying vec2 delta;
        varying float lift;
        void main(){
          float t=clamp((length(delta)-.3)/(.33+.12*lift),0.,1.);
          float opacity=.96-.11*min(t/.42,1.)-.31*clamp((t-.42)/.2,0.,1.)-.54*max((t-.62)/.38,0.);
          gl_FragColor=vec4(.0,.02,.04,opacity*(1.-.68*lift));
        }`,
    }));
    shadow.frustumCulled = false;
    this.scene.add(shadow);
  }

  begin(w: number, h: number) {
    this.size.set(2 / w, -2 / h);
    this.target.setSize(Math.ceil(w * 0.6), Math.ceil(h * 0.6));
    this.geo.instanceCount = 0;
  }

  put(x: number, y: number, diameter: number, lift: number) {
    this.pose.setXYZW(this.geo.instanceCount++, x, y, diameter, lift);
  }

  draw(renderer: T.WebGLRenderer, camera: T.Camera) {
    this.pose.needsUpdate = true;
    const previous = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearAlpha(0);
    renderer.clear(true, false, false);
    if (this.geo.instanceCount) renderer.render(this.scene, camera);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(previous);
    return this.target.texture;
  }
}
