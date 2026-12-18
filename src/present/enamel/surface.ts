import * as T from 'three';
import { Lid, Inlay } from './ornaments';
import { Finish } from './model';
import { HEIGHT, LENGTH, DEPTH, WELL, frontContact, grooveStep, lastGroove, liningLength } from './layout';

// A repeatable fine-grain noise field shared by the maple, felt and metal.
// Mipmaps filter the fine texture on small screens.
export function grainMap() {
  const pixels = new Uint8Array(512 * 512 * 4);
  let seed = 531;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const tex = new T.DataTexture(pixels, 512, 512);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipMapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// The same band of window light crosses the maple and enamel.
export const windowLight = `
varying vec3 clipPos;
float windowLight() {
  vec2 s=clipPos.xy/clipPos.z;
  float t=s.y+.63*s.x;
  float wash=1.-smoothstep(.04,.22,abs(t-.13));
  float strip=1.-smoothstep(.0,.055,abs(t-.395));
  return .949-.065*s.x+.035*s.y+.094*wash+.083*strip;
}
`;

const helpers = `
#ifndef PIXEL_FOOTPRINT
#define PIXEL_FOOTPRINT 0
#endif
uniform sampler2D grain;
float box(vec2 p, vec2 r, float b) {
  vec2 q=abs(p)-r+b;
  return min(max(q.x,q.y),0.) + length(max(q,0.))-b;
}
float band(float d, float w) {
  float aa=w*.35;
  #if PIXEL_FOOTPRINT
    aa=max(aa,.55*fwidth(d));
  #endif
  return 1.-smoothstep(w*.65-aa,w*.65+aa,abs(d));
}
vec3 brass(vec3 n, vec3 v, vec2 p) {
  vec3 r=reflect(-v,n);
  float k=r.x*.64 + r.y + sin(p.y*4.+p.x*2.)*.14;
  float visibility=1.;
  #if PIXEL_FOOTPRINT
    visibility=1.-smoothstep(.09,.34,fwidth(k));
  #endif
  float f=.46+(.23*cos(k*7.+.5)+.11*cos(16.*k))*visibility;
  f+=.28*band(k-.29,.32)+.39*band(k+.83,.23)+.44*band(k-.93,.31);
  f+=.19*n.z+.09*n.y-.08*n.x;
  vec3 col=mix(vec3(.26,.105,.019),vec3(1.,.715,.279),clamp(f,0.,1.));
  col+=vec3(.44,.56,.92)*smoothstep(.78,1.25,f);
  return col;
}
`;

export function felt(grain: T.Texture) {
  return new T.ShaderMaterial({
    uniforms: {
      grain: { value: grain },
      screen: { value: new T.Vector2() },
      board: { value: new T.Vector4() },
      footUV: { value: new T.Matrix3() },
      button: { value: new T.Vector4() },
      rack: { value: new T.Vector4() },
      plaque: { value: new T.Vector4() },
    },
    depthTest: true,
    depthWrite: false,
    vertexShader: `
    varying vec2 uv0;
    void main() {
      uv0=vec2(uv.x,1.-uv.y);
      gl_Position=vec4(position.xy,1.,1.);
    }`,
    fragmentShader:
      helpers +
      `
    varying vec2 uv0;
    uniform vec2 screen;
    uniform vec4 board,button,rack,plaque;
    uniform mat3 footUV;
    void main() {
      vec2 p=uv0*screen;
      vec2 q=(p-board.xy)/board.z;
      float speck=texture2D(grain,q*.32).r-.5;
      float nap=texture2D(grain,q*.11).g-.5;
      float cloud=texture2D(grain,q*.024).b-.5;
      float m=.95-.30*length(uv0-.4)+.235*speck+.12*nap+.083*cloud;
      float diag=uv0.y-.63*uv0.x + .014*cloud;
      float sun=(smoothstep(-.15,-.04,diag)-smoothstep(.23,.45,diag));
      sun*=.75-.65*smoothstep(.14,.51,uv0.x);
      sun*=1.-.80*band(diag-.052,.079);
      vec3 col=vec3(.074,.281,.254)*m + vec3(.39,.398,.255)*sun*(.91+.26*speck);
      col+=vec3(.11,.15,.115)*band(diag-.68,.34);
      // Project the felt onto the plane beneath the feet of the box.
      vec3 ground=footUV*vec3(uv0.x*2.-1.,1.-uv0.y*2.,1.);
      q=ground.xy*vec2(1.,-1.)/max(.0001,ground.z);
      float sd=box(q-vec2(.20,.23),vec2(2.775,${HEIGHT / 2}),.37);
      col*=.70+.30*smoothstep(-.15,.76,sd);
      float contact=box(q-vec2(.02,.0),vec2(2.72,${HEIGHT / 2 - 0.07}),.34);
      col*=.33+.67*smoothstep(-.04,.35,sd);
      col*=.46+.54*smoothstep(-.02,.12,contact);
      if(button.w>0.) {
        float d=box((p-button.xy)/button.z-vec2(.04,.092),vec2(1.45,.469),.33);
        col*=.22+.78*smoothstep(-.02,.23,d);
      }
      if (rack.w>0.) {
        vec2 k=p-rack.xy;
        k.x-=clamp(floor(k.x/rack.z+.5),-2.,2.)*rack.z;
        float d=box(k/rack.w-vec2(.031,.107),vec2(.49),.216);
        col*=.29+.71*smoothstep(-.04,.19,d);
        float h=box((p-plaque.xy)/plaque.z-vec2(.023,.08),vec2(plaque.w*.5,.48),.24);
        col*=.28+.72*smoothstep(-.03,.21,h);
      }
      gl_FragColor=vec4(col,1.);
    }`,
  });
}

// Transparent crystal is drawn after the opaque brass caps, rails and sand.
// Only its front surface contributes reflections, leaving the contents readable.
export function glassMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 n,v;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        v=-mv.xyz;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying vec3 n,v;
      void main(){
        vec3 N=normalize(n),V=normalize(v);
        float fresnel=pow(1.-clamp(dot(N,V),0.,1.),2.);
        float shine=pow(max(dot(normalize(vec3(-.42,.46,.78)),N),0.),14.);
        float softbox=1.-smoothstep(.025,.15,abs(N.x+.44-.28*V.x));
        float light=shine*.8+softbox*.53;
        vec3 color=mix(vec3(.18,.76,.93),vec3(.95,1.,1.),min(1.,fresnel+light));
        gl_FragColor=vec4(color,clamp(.17+fresnel*.85+light,.0,.98));
      }`,
  });
}

export function material(grain: T.Texture, label: T.Texture, shade: T.Texture) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      shade: { value: shade }, grain: { value: grain }, label: { value: label }, press: { value: 0 },
      coinShadows: { value: new T.Vector4() }, latchPress: { value: 0 },
      lidClock: { value: 0 }, lidShadows: { value: new Float32Array(15 * 4) },
    },
    vertexShader: `
    varying vec3 clipPos;
    attribute vec4 info;
    varying vec4 data;
    uniform vec4 lidShadows[15];
    uniform float latchPress;
    varying vec4 shutter;
    varying vec3 p,n,v;
    void main() {
      data=info;
      shutter=vec4(0.);
      if (abs(info.x-${Finish.Velvet}.)<.5) shutter=lidShadows[int(info.y+.5)];
      p=position;
      mat4 model=modelMatrix;
      #ifdef USE_INSTANCING
        model=modelMatrix*instanceMatrix;
      #endif
      n=normalize(mat3(model)*normal);
      // The sprung lining drops clear of the blade, then follows it back
      // up from below. Its perimeter stays inside the maple walls.
      vec3 local=position;
      if(abs(info.x-${Finish.Clasp}.)<.5) local.y+=latchPress*info.y;
      if(shutter.w>0.) local.z=mix(local.z,${0.025 - DEPTH},min(1.,1.22*shutter.w));
      vec4 w=model*vec4(local,1.);
      if(abs(info.x-${Finish.Velvet}.)>.5) shutter.x=w.z;
      v=cameraPosition-w.xyz;
      gl_Position=projectionMatrix*viewMatrix*w;
      clipPos=gl_Position.xyw;
    }`,
    fragmentShader:
      helpers +
      `
    varying vec3 p,n,v;
    ${windowLight}
    varying vec4 data;
    uniform float press;
    uniform vec4 coinShadows;
    uniform float lidClock;
    varying vec4 shutter;
    uniform sampler2D label,shade;
    vec3 maple(vec3 N,float grainDir) {
      vec2 g=mix(p.yx,p.xy,grainDir);
      float pores=texture2D(grain,g*vec2(.16,.056)).g-.5;
      float broad=texture2D(grain,g*vec2(.009,.003)).b-.5;
      float bend=.04*sin(2.4*g.y+g.x*3.1)+.018*sin(g.y*4.)+.025*broad;
      float stripes=texture2D(grain,vec2(g.x+bend,g.y*.028)*.094).b-.5;
      float grainV=.073*stripes+.070*pores+.082*broad+.008*sin((g.x+bend)*93.);
      vec3 c=vec3(1.,.769,.531)+vec3(.72,1.,1.33)*grainV;
      vec3 l=normalize(vec3(-.56,.48,.79));
      float b=dot(N,l);
      float lum=.63+.494*b;
      c*=lum;
      c+=vec3(.159,.143,.128)*pow(max(0.,dot(N,normalize(normalize(v)+l))),30.);
      c+=vec3(.042,.063,.078)*(-.34*p.x+.16*p.y);
      return c;
    }

    void main() {
      vec3 N=normalize(n), V=normalize(v);
      float keyLight=windowLight();
      vec2 uv=data.zw;
      float kind=data.x;
      float fleck=texture2D(grain,p.xy*.27).b-.5;
      vec3 col;
      if(kind>${Finish.Ornament}.-.5) {
        vec3 R=reflect(-V,N);
        vec3 light=normalize(vec3(-.52,.48,.85));
        float l=clamp(dot(N,light),-.6,1.);
        float h=pow(max(dot(normalize(light+V),N),0.),18.);
        float stripe=band(R.x+.29*R.y+.53,.21);
        float bounce=band(R.y+.17,.23);
        float edge=pow(1.-max(0.,dot(N,V)),2.);
        if(data.y<.5){
          float warm=.35+.39*l+.157*N.z+.105*sin(19.*p.x+9.*p.y)+.12*bounce;
          col=mix(vec3(.54,.194,.019),vec3(1.,.76,.12),clamp(warm,0.,1.));
          col+=vec3(.61,.61,.72)*(.39*stripe+.66*h+.22*edge);
          col+=vec3(.13,.14,.17)*band(R.x-.79,.16);
        } else if(data.y>${Inlay.Sand}.-.5) {
          col=vec3(1.,.55,.028)*(.86+.34*l)+vec3(.14,.24,.13)*max(0.,N.y)+.11*fleck;
        } else {
          vec3 ink=data.y<1.5?vec3(.91,.354,.011):
            (data.y<2.5?vec3(.97,.027,.086):vec3(.02,.48,.54));
          col=ink*(.65+.55*l+.13*bounce);
          col+=vec3(.84,.91,.96)*(.58*h+.18*stripe+.24*edge);
        }
        // A narrow softbox reflection passes over the metal only briefly.
        float phase=fract(lidClock*.211+.19+.059*v.x);
        float stripeX=p.x+.38*(p.y-.3)-mix(-.72,.72,phase*3.9);
        float gleam=.12*band(stripeX,.21)+.35*band(stripeX,.061);
        if(data.y<${Inlay.Sand}.-.5) col+=vec3(.9,.80,.62)*gleam*(.45+.55*max(0.,N.z));
        col*=.64+.36*smoothstep(.014,.091,p.z);
      } else if(kind<.5) {
        col=maple(N,step(abs(p.y),${HEIGHT / 2 - 0.22}));
        vec2 a=vec2(2.775,${HEIGHT / 2})-abs(p.xy);
        float corner=max(a.x,a.y);
        float edge=min(a.x,a.y);
        float mask=max(corner-.495,edge-.171);
        mask=min(mask,max(corner-.35,edge-.21));
        if(mask<.002 && data.y<.5){
          col=brass(N,V,p.xy) + .038*fleck;
          col*=.60+.4*smoothstep(.0,.018,abs(mask));
          col+=.20*band(mask+.022,.014);
          col*=1.-.45*band(length(a-.185)-.055,.024);
        }else{
          if (data.y<.5) col*=1.-.27*band(mask,.018);
          if (edge>.11 && p.z<0.) {
            // Darken the interior cut, leaving a slim lit line on the rounded rim.
            col*=vec3(1.,.94,.88)*(.56+.44*smoothstep(-.082,-.003,p.z));
            col+=vec3(.21,.21,.17)*band(p.z+.007,.009)*max(.0,N.z);
          }
          if(edge>.11 && p.z<-.08) {
            float depth=smoothstep(.08,.27,-p.z);
            float seam = .5+.5*cos(26.*p.z);
            col=mix(col,vec3(.017,.111,.101)*(.73+.27*seam)+.05*fleck,depth);
            col*=1.-.5*smoothstep(.31,.6,-p.z);
          }
          if(edge<.105 && p.z>-.08) col+=.11*band(edge-.085,.009);
          if(p.z<-.09 && edge<.02) col*=vec3(.97,.83,.69)*(.92+.11*p.z);
        }
      } else if(kind<1.5 || kind>5.5) {
        col=brass(N,V,p.xy)+fleck*.035;
        if(kind>7.-.5) {
          float k=min(length(uv*vec2(1.,.714)-vec2(0.,.042))-.095,
                      box(uv*vec2(1.,.714)+vec2(0.,.087),vec2(.05,.09),.015));
          col+=.38*band(k,.027);
          col=mix(vec3(.194,.094,.024),col,smoothstep(-.012,.017,k));
          col*=1.-.23*band(box(uv,vec2(.414,.395),.056),.024);
        }
      } else if(kind<2.5) {
        // Suede lining with ten softly sculpted crescent rests.
        float y=(uv.y+.5)*1.96;
        float s=(uv.y*${liningLength}-(${frontContact})-.58*uv.x*uv.x)/${grooveStep};
        float rib=fract(s);
        float depth=box(vec2(uv.x,uv.y*1.96),vec2(.50,.98),.214);
        float ao=smoothstep(.0,.234,-depth);
        float nap=texture2D(grain,p.xy*.082).r-.5;
        float lit=.56-.25*cos(6.283*rib+.53);
        lit+=.26*band(rib-.71,.10)-.19*band(rib-.91,.09);
        lit+=.04*sin(s*3.14)+.31*fleck+.14*nap-.16*uv.x;
        lit*=.27+.73*ao;
        lit*=smoothstep(-1.65,-.1,s)*(1.-smoothstep(${lastGroove.toFixed(1)},${lastGroove + 1.5},s));
        lit*=.37+.63*smoothstep(.01,.45,1.95-y);
        col=vec3(.006,.028,.034)+vec3(.053,.278,.247)*lit;
        if(shutter.w>0.) {
          float rise=max(.0,shutter.z-p.z);
          float dist=abs(${WELL}*uv.x-shutter.x-.57*rise)-shutter.y;
          float blur=.052+.17*rise;
          col*=1.-.54*shutter.w*(1.-smoothstep(-blur,blur,dist));
        }
      } else if(kind<3.5) {
        col=vec3(.095,.037,.016);
      } else if(kind<4.5) {
        float sd=-box(p.xy,vec2(1.34,.415),.282);
        float travel=smoothstep(0.,.97,press);
        // A translucent cherry dome over a brighter core, with a deep red
        // return at the lower edge where the curved glass meets the socket.
        col=mix(vec3(.606,.018,.042),vec3(1.106,.221,.102),.49+p.y);
        col*=.60+.44*N.z-.20*N.x+.16*N.y;
        col+=.176*band(sd-.109,.015);
        col*=1.-.22*band(sd-.078,.019);
        vec3 R=reflect(-V,N);
        col+=vec3(.95,.91,.82)*pow(max(0.,dot(R,normalize(vec3(-.62,.65,.57)))),46.);
        col+=vec3(1.,.87,.69)*pow(max(0.,dot(R,normalize(vec3(.79,.51,.24)))),95.);
        vec2 win=(p.xy-vec2(-1.02,.191))*vec2(1.,1.12);
        win.x-=win.y*.33;
        col+=vec3(.54,.53,.45)* (1.-smoothstep(-.02,.016,box(win,vec2(.131,.119),.023)))*
          smoothstep(.003,.014,abs(win.x))*smoothstep(.002,.012,abs(win.y-.032));
        col+=.18*band(sd-.20,.13)*max(0.,p.y-.03);
        // The strip follows the radius of the moulded shoulder. As the
        // cap sinks, its reflection glides towards the centre and narrows.
        float crown=sd-.154+.031*p.x*p.x-.037*travel;
        float top=smoothstep(.11,.26,p.y);
        float gleam=band(p.x+.54-.34*travel,.312);
        float strip=band(crown,.065-.021*travel)*.125+
                    band(crown,.018)*(.085+.505*gleam);
        col+=vec3(1.,.91,.78)*strip*top;
        col+=vec3(.218,.023,.021)*band(sd-.044,.05)*max(0.,-N.y);
        float contact=min(length(p.xy-coinShadows.xy)-.184,length(p.xy-coinShadows.zw)-.195);
        col*=.52+.48*smoothstep(-.052,.048,contact);
        col*=1.-travel*(.092+.22*(1.-smoothstep(.14,.304,p.z)));
        vec2 face=p.xy/vec2(2.4,.80)+.5;
        vec4 art=texture2D(label,face);
        // Raised ivory casts a fine scarlet shadow without outlining glyphs.
        float relief=texture2D(label,face+vec2(-.003,.029)).a;
        col*=1.-vec3(.36,.60,.52)*relief;
        col=mix(col,art.rgb,art.a);
        keyLight=mix(keyLight,1.,art.a);
      } else {
        col=maple(N,1.)*vec3(1.,.984,.962);
        col+=vec3(.025,.038,.04)*cos(2.5*(v.x+v.y*.53));
        float d=box(vec2(p.x,p.y),vec2(.375,${LENGTH / 2 - 0.108}),.136);
        col*=1.-.24*band(d,.014);
        col+=.127*band(d+.017,.011);
        col*=.80+.20*smoothstep(.0,.08,p.z+.055);
        if(data.y<.5) {
          // Walnut recess and the two screw seats on the underside.
          col*=vec3(.82,.65,.49);
          col+=vec3(.19,.10,.046)*band(d,.028);
          float pin=length(vec2(p.x,abs(p.y)-.97));
          col+=vec3(.34,.24,.11)*band(pin-.045,.018);
          col*=1.-.47*(1.-smoothstep(.015,.04,pin));
        } else if(data.y<${Lid.Crown}.-.5) {
          // Brushed brass lock: body shadow and two arcs engraved in the lid.
          float b=box(p.xy-vec2(.046,-.13),vec2(.204,.153),.056);
          col*=.45+.55*smoothstep(-.036,.073,b);
          col*=.80+.20*smoothstep(.0,.13,b);
          col*=1.-.27*band(length(p.xy-vec2(.022,.096))-.133,.084);
          vec2 f=abs(p.xy)-vec2(.298,${LENGTH / 2 - 0.185});
          col*=1.-.25*band(length(f)-.027,.016);
        } else {
          // Lid-local contact shadows remain attached during shake and lift.
          vec2 q=p.xy-vec2(.037,.244);
          float d;
          if(data.y<${Lid.Hourglass}.-.5){
            d=box(q,vec2(.207,.174),.073);
            d=min(d,length(q-vec2(.012,.178))-.082);
            col*=.53+.47*smoothstep(-.006,.059,box(p.xy-vec2(.01,.102),vec2(.211,.031),.019));
          } else if(data.y<${Lid.Star}.-.5){
            vec2 a=mat2(.978,.208,-.208,.978)*(q-vec2(.018,-.013));
            d=box(a,vec2(.147,.272),.084);
            d=min(d,box(vec2(a.x,abs(a.y)-.279),vec2(.18,.062),.046));
          } else {
            d=length(q)-.278;
          }
          col*=.65+.35*smoothstep(-.055,.078,d);
          col*=.69+.31*smoothstep(-.026,.117,d);
        }
      }
      // Roll off the brightest wood grain without bleaching the bevels.
      if(kind<.5 || abs(kind-5.)<.5) keyLight=min(1.03,keyLight);
      // As the shutter descends beneath the rim, its materials lose the key
      // light and pick up the same cool bounce as the suede. Keep it opaque.
      if(abs(kind-${Finish.Cover}.)<.5 || kind>${Finish.Lock}.-.5 || data.y<-.5) {
        float depth=smoothstep(.025,.67,-shutter.x);
        col=mix(col,vec3(.024,.135,.123)+col*vec3(.08,.18,.17),depth);
      }
      col*=mix(vec3(1.),vec3(keyLight),vec3(.85,.97,1.08));
      vec4 shading=texture2D(shade,.5+.5*clipPos.xy/clipPos.z);
      col=mix(col,shading.rgb,shading.a);
      gl_FragColor=vec4(col,1.);
    }`,
  });
}
