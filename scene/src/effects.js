import * as T from 'three';
import {lakeSun,lakeStar,crescent,lakeCloud} from './fx/sky.js';
import {modelStyle} from './fx/forms.js';
import {createContactEffects} from './fx/contact.js';
import {examplesFor,sketchExamples} from './sketch-examples.js';
import {rng,texture,vec} from './model.js';
import {SnowField,makeUmbrella,UMBRELLA} from './snow.js';
import {createMagicChimes,createMagicWorld} from './magic-world.js';

export const TOOLS=Object.freeze([
  {kind:'sun',label:'太阳',icon:'☼',distance:80,color:'#ffd580',sky:true},
  {kind:'moon',label:'月亮',icon:'☽',distance:80,color:'#e0ddff',sky:true},
  {kind:'star',label:'星星',icon:'✦',distance:80,color:'#ffe6ac',sky:true},
  {kind:'cloud',label:'云朵',icon:'☁',distance:19,color:'#e5eeff',min:3,max:70},
  {kind:'lightning',label:'闪电',icon:'ϟ',distance:19,color:'#d7d8ff',min:3,max:70},
  {kind:'snow',label:'雪花',icon:'❅',distance:12,color:'#d5f2ff',min:3,max:50},
  {kind:'umbrella',label:'雨伞',icon:'☂',distance:5,color:'#f3a1ab',min:2,max:55}
]);
export const MAGIC_TOOLS=Object.freeze([
  {kind:'flower',label:'花朵',icon:'❀',distance:5.5,color:'#ffb0d2',min:2,max:36,ground:true,magic:true},
  {kind:'butterfly',label:'蝴蝶',icon:'❦',distance:6,color:'#8ae2ff',min:2,max:36,magic:true},
  {kind:'crown',label:'皇冠',icon:'♔',distance:6,color:'#ffe074',min:2,max:36,magic:true}
]);
const GLYPH_SHAPES=new Set(sketchExamples.map(([kind])=>kind).filter(kind =>
  ![...TOOLS,...MAGIC_TOOLS].some(t=>t.kind===kind)&&kind!=='snowflake'));
const toolByKind=new Map([...TOOLS,...MAGIC_TOOLS].map(tool=>[tool.kind,tool]));

export function normalizeKind(kind){
  if(kind==='snowflake')return 'snow';
  if(GLYPH_SHAPES.has(kind))return 'glyph';
  return kind;
}

const work=vec();
const basic=(color,extra={})=>new T.MeshBasicMaterial({color,...extra});
const uniformScale=(value,min,max)=>T.MathUtils.clamp(Number.isFinite(value)?value:1,min,max);

function radial(inner,outer){
  return texture(96,96,(c,w)=>{
    const g=c.createRadialGradient(w/2,w/2,0,w/2,w/2,w/2);
    g.addColorStop(0,inner);g.addColorStop(.27,outer);g.addColorStop(1,'#fff4cc00');
    c.fillStyle=g;c.fillRect(0,0,w,w);
  });
}

// The sun and the stars are camera-facing quads drawn by small shaders: crisp shapes inside a
// soft glow, no texture seams. They add light (additive). The standard chunks let a host scene
// patch them (镜湖 hides them behind its clouds); uFxGain lifts them for a tone-mapped world (the uFx names keep clear of the host's own uniforms).
const GLOW_VERT=`#include <common>
varying vec2 vP;
void main(){
  vP=uv*2.-1.;
  vec4 mvPosition=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <logdepthbuf_vertex>
}`;
function glowMaterial(body,uniforms={}){
  return new T.ShaderMaterial({
    uniforms:{uFxTime:{value:0},uFxOpacity:{value:1},uFxGain:{value:1},...uniforms},
    vertexShader:GLOW_VERT,
    // body defines col; the quad's rim always fades to nothing.
    fragmentShader:`#include <common>
uniform float uFxTime,uFxOpacity,uFxGain;
varying vec2 vP;
${body}
void main(){
  vec3 col=shade(vP)*(1.-smoothstep(.72,1.,length(vP)));
  vec4 diffuseColor=vec4(col*uFxGain*uFxOpacity,1.);
  vec3 outgoingLight=diffuseColor.rgb;
  #include <opaque_fragment>
}`,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,fog:false,toneMapped:false,
  });
}

// A white-hot disc with a warm limb, a golden corona and two sets of soft rays turning slowly.
const SUN_SHADE=`
vec3 shade(vec2 p){
  float r=length(p),a=atan(p.y,p.x);
  const float R=.16;
  float aa=fwidth(r)*1.5;
  float disc=1.-smoothstep(R-aa,R+aa,r);
  vec3 core=mix(vec3(1.,.99,.94),vec3(1.,.84,.52),smoothstep(.3,1.,r/R));
  float x=max(r-R,0.);
  float corona=exp(-x*11.)*.85+exp(-x*3.2)*.3;
  float rays=pow(.5+.5*cos(12.*(a+uFxTime*.05)),14.)*.5+pow(.5+.5*cos(7.*(a-uFxTime*.035)+1.7),20.)*.38;
  rays*=exp(-x*3.4)*smoothstep(R,R*1.45,r);
  vec3 warm=mix(vec3(1.,.66,.28),vec3(1.,.9,.64),exp(-x*7.));
  return core*disc+warm*(corona+rays)*(1.-disc);
}`;

function sunModel(lake) {
  const root=new T.Group(),mat=glowMaterial(lake?lakeSun:SUN_SHADE);
  const mesh=new T.Mesh(new T.PlaneGeometry(26,26),mat);
  root.add(mesh);
  return {root,mesh,mat};
}

// A rounded five-point star (exact 2D distance, after Inigo Quilez) with a cream-to-gold body,
// a soft halo and a thin four-point glint that flares as the star twinkles.
const STAR_SHADE=`
uniform float uFxTwinkle;
float starDistance(vec2 p,float r,float rf){
  const vec2 k1=vec2(.809016994375,-.587785252292);
  const vec2 k2=vec2(-k1.x,k1.y);
  p.x=abs(p.x);
  p-=2.*max(dot(k1,p),0.)*k1;
  p-=2.*max(dot(k2,p),0.)*k2;
  p.x=abs(p.x);
  p.y-=r;
  vec2 ba=rf*vec2(-k1.y,k1.x)-vec2(0,1);
  float h=clamp(dot(p,ba)/dot(ba,ba),0.,r);
  return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y);
}
vec3 shade(vec2 p){
  float d=starDistance(p,.5,.42)-.05;
  float aa=fwidth(d)*1.2;
  float fill=1.-smoothstep(-aa,aa,d);
  vec3 body=mix(vec3(1.,.98,.88),vec3(1.,.8,.42),smoothstep(-.24,0.,d));
  float halo=exp(-max(d,0.)*9.)*.5;
  float glint=(exp(-abs(p.y)*70.)*exp(-abs(p.x)*2.4)+exp(-abs(p.x)*70.)*exp(-abs(p.y)*2.4))*uFxTwinkle;
  return body*fill+vec3(1.,.84,.52)*halo*(1.-fill)+vec3(1.,.95,.84)*glint*.75;
}`;
const starMaterial=lake=>glowMaterial(lake?lakeStar:STAR_SHADE,{uFxTwinkle:{value:0}});

function moonModel(glowMap){
  const m=texture(768,384,(c,w,h)=>{
    const stops=[[0,213,218,228],[.29,254,243,221],[.55,221,220,231],[1,131,141,169]];
    const img=c.createImageData(w,h),data=img.data;
    for(let y=0;y<h;y++){
      const v=(y+.5)/h;
      for(let x=0;x<w;x++){
        const u=(x+.5)/w;
        const t=T.MathUtils.clamp(.52*(.5-.5*Math.cos(u*Math.PI*2+.45))+.48*v,0,1);
        let s0=stops[0],s1=stops[stops.length-1];
        for(let k=1;k<stops.length;k++){
          if(t<=stops[k][0]){s0=stops[k-1];s1=stops[k];break;}
        }
        const f=(t-s0[0])/Math.max(1e-6,s1[0]-s0[0]);
        const idx=(y*w+x)*4;
        data[idx]=s0[1]+(s1[1]-s0[1])*f;
        data[idx+1]=s0[2]+(s1[2]-s0[2])*f;
        data[idx+2]=s0[3]+(s1[3]-s0[3])*f;
        data[idx+3]=255;
      }
    }
    c.putImageData(img,0,0);
    const random=rng(224);
    for(let i=0;i<160;i++){
      const x=random()*w,y=random()*h,rad=random()**2*31+2,rot=random();
      const fill=i%4?'#6e789c45':'#a297a653',margin=rad*1.6+4;
      for(const ox of [-w,0,w]){
        const cx=x+ox;
        if(cx+margin<0||cx-margin>w)continue;
        c.fillStyle=fill;
        c.beginPath();c.ellipse(cx,y,rad*1.6,rad,rot,0,Math.PI*2);c.fill();
        c.strokeStyle='#f2dfbc82';c.lineWidth=1.3;
        c.beginPath();c.ellipse(cx+1,y+1,rad*1.6,rad,0,0,2.1);c.stroke();
      }
    }
  });
  m.wrapS=T.RepeatWrapping;
  m.wrapT=T.ClampToEdgeWrapping;
  const root=new T.Group();
  // Written with the standard chunks so a host scene can patch it (镜湖 hides it behind its cloud deck).
  const disc=new T.Mesh(new T.SphereGeometry(2.67,32,22),new T.ShaderMaterial({
    uniforms:{map:{value:m},opacity:{value:1},gain:{value:1}},transparent:true,
    vertexShader:`#include <common>
    varying vec2 u;varying vec3 n;
    void main(){u=uv;n=normalize(normalMatrix*normal);vec4 mvPosition=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mvPosition;
    #include <logdepthbuf_vertex>
    }`,
    fragmentShader:`#include <common>
    varying vec2 u;varying vec3 n;uniform sampler2D map;uniform float opacity,gain;
    void main(){float d=dot(normalize(n),normalize(vec3(-.6,.34,.69)));
    vec3 outgoingLight=texture2D(map,u).rgb*mix(.32,1.20,smoothstep(-.23,.79,d))*gain;vec4 diffuseColor=vec4(outgoingLight,opacity);
    #include <opaque_fragment>
    #include <colorspace_fragment>
    }`
  }));
  const g=new T.Sprite(new T.SpriteMaterial({map:glowMap,color:'#b6c0ff',opacity:.32,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false,fog:false}));
  g.scale.set(12,12,1);root.add(g,disc);
  return {root,disc,g};
}

// A placed cloud: a cartoon cumulus. Round puffs in three tiers (a broad row on the base, a
// middle row, two on top) melt into one heap with a flat underside: a smooth union of spheres
// cut by the base plane. Vertex colours carry the light a real one gets: a white crown, a
// cooler grey base and darker creases where the puffs meet.
const CLOUD_BASE=-.34,CLOUD_CENTER=.72;
function cloudPuffs(seed){
  const r=rng(seed),j=s=>(r()-.5)*s,flip=r()<.5?-1:1;
  const puffs=[
    [-1.5,.06,.02,.6],[-.55,.14,.08,.78],[.5,.12,-.06,.8],[1.48,.04,.04,.6],
    [-.98,.66,0,.6],[.06,.82,.04,.78],[.98,.6,-.04,.56],
    [-.36,1.24,0,.5],[.46,1.18,.02,.44],
    [0,.3,.55,.62],[-.1,.32,-.5,.62],
  ].map(([x,y,z,rad])=>[x*flip+j(.2),y+j(.12),z+j(.16),rad*(.9+r()*.2)]);
  if(r()<.35)puffs.splice(8,1); // some clouds keep a single top
  return puffs;
}
function cloudField(puffs,x,y,z){
  let d=1e9;
  for(const [px,py,pz,pr] of puffs){
    const s=Math.hypot(x-px,y-py,z-pz)-pr,h=Math.max(.14-Math.abs(d-s),0)/.14;
    d=Math.min(d,s)-h*h*.035;
  }
  const b=CLOUD_BASE-y,h=Math.max(.12-Math.abs(d-b),0)/.12;
  return Math.max(d,b)+h*h*.03;
}
const CLOUD_TOP=new T.Color('#ffffff'),CLOUD_BOTTOM=new T.Color('#c3cde0');
function cloudGeometry(seed){
  const puffs=cloudPuffs(seed),f=(x,y,z)=>cloudField(puffs,x,y,z);
  // Shrink-wrap a sphere onto the heap: march each vertex in from outside along its ray.
  const geo=new T.SphereGeometry(1,96,48),pos=geo.attributes.position,count=pos.count;
  const normal=new Float32Array(count*3),color=new Float32Array(count*3),contour=new Float32Array(count*3);
  const d=vec(),p=vec(),n=vec(),o=vec(),col=new T.Color(),e=.012;
  for(let i=0;i<count;i++){
    d.set(pos.getX(i)*2.3,pos.getY(i)*1.15,pos.getZ(i)*1.25).normalize();
    let t=3.4;
    for(let k=0;k<80;k++){
      const s=f(d.x*t,CLOUD_CENTER+d.y*t,d.z*t);
      if(s<.0015||t<=0)break;
      t=Math.max(0,t-s);
    }
    p.set(d.x*t,CLOUD_CENTER+d.y*t,d.z*t);
    pos.setXYZ(i,p.x,p.y,p.z);
    n.set(f(p.x+e,p.y,p.z)-f(p.x-e,p.y,p.z),f(p.x,p.y+e,p.z)-f(p.x,p.y-e,p.z),f(p.x,p.y,p.z+e)-f(p.x,p.y,p.z-e)).normalize();
    normal.set([n.x,n.y,n.z],i*3);
    // 樱町 outlines the cloud from a proxy whose normals lean toward the heap's overall
    // shape, so the toon pass draws its contour but no lines between the puffs.
    o.set(p.x/2.2,(p.y-CLOUD_CENTER)/1.1,p.z/1.2).normalize().multiplyScalar(.6).addScaledVector(n,.4).normalize();
    contour.set([o.x,o.y,o.z],i*3);
    const crown=T.MathUtils.smoothstep(p.y,CLOUD_BASE,1.5);
    const open=T.MathUtils.clamp(f(p.x+n.x*.25,p.y+n.y*.25,p.z+n.z*.25)/.25,0,1);
    col.copy(CLOUD_BOTTOM).lerp(CLOUD_TOP,crown).multiplyScalar(.74+.26*open);
    color.set([col.r,col.g,col.b],i*3);
  }
  geo.deleteAttribute('uv');
  geo.setAttribute('normal',new T.BufferAttribute(normal,3));
  geo.setAttribute('color',new T.BufferAttribute(color,3));
  geo.computeBoundingSphere();
  const proxy=new T.BufferGeometry();
  proxy.setIndex(geo.index.clone());
  proxy.setAttribute('position',pos.clone());
  proxy.setAttribute('normal',new T.BufferAttribute(contour,3));
  proxy.computeBoundingSphere();
  return {geo,proxy};
}

const cloudColor=new T.Color('#f6f7fa');
// Wrapped light: the sunlit side brightens gently and the shadow side never goes dark, as on a
// real cumulus, which scatters skylight everywhere. That skylight is the emissive term (set per
// frame from the daylight); it is tinted by the vertex colours so the creases stay. Lambert also
// keeps 镜湖's sky-blue environment map off it. A cloud is a sky object: street lamps, lanterns
// and campfires (point and spot lights) do not reach it.
function cloudMaterial(){
  const mat=new T.MeshLambertMaterial({color:cloudColor,vertexColors:true,emissive:'#6b7586',emissiveIntensity:.16});
  mat.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <lights_lambert_pars_fragment>',
      T.ShaderChunk.lights_lambert_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        'float dotNL = smoothstep( -0.45, 0.85, dot( geometryNormal, directLight.direction ) );'))
      .replace('#include <lights_fragment_begin>',T.ShaderChunk.lights_fragment_begin
        .replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )','#if 0')
        .replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )','#if 0'))
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;');
  };
  mat.customProgramCacheKey=()=>'fx-cloud-wrap';
  return mat;
}

function cloudModel(outlineMat,seed,scale) {
  const root=new T.Group(),{geo,proxy}=cloudGeometry(seed),mat=cloudMaterial();
  const puffs=new T.Mesh(geo,mat);
  puffs.layers.set(1);
  const outline=new T.Mesh(proxy,outlineMat);
  outline.layers.set(0);
  root.add(puffs,outline);root.scale.setScalar(scale);
  return {root,mat,puffs,outline,scale,seed,flash:0};
}

function polylineTubeGeometry(polylines,sides=6){
  const positions=[],indices=[];
  const dPrev=vec(),dNext=vec(),tang=vec(),right=vec(),up=vec(),ref=vec(),ringPt=vec();
  let vBase=0;
  for(const {points,r0,r1} of polylines){
    const n=points.length;
    if(n<2)continue;
    let totalLen=0;
    const cum=[0];
    for(let i=1;i<n;i++){totalLen+=points[i].distanceTo(points[i-1]);cum.push(totalLen);}
    const invLen=totalLen>1e-6?1/totalLen:0;
    for(let i=0;i<n;i++){
      if(i===0){
        dNext.subVectors(points[1],points[0]);
        if(dNext.lengthSq()<1e-10)dNext.set(0,-1,0);
        else dNext.normalize();
        tang.copy(dNext);
      }else if(i===n-1){
        dPrev.subVectors(points[n-1],points[n-2]);
        if(dPrev.lengthSq()<1e-10)dPrev.set(0,-1,0);
        else dPrev.normalize();
        tang.copy(dPrev);
      }else{
        dPrev.subVectors(points[i],points[i-1]);
        dNext.subVectors(points[i+1],points[i]);
        if(dPrev.lengthSq()>1e-10)dPrev.normalize(); else dPrev.set(0,-1,0);
        if(dNext.lengthSq()>1e-10)dNext.normalize(); else dNext.copy(dPrev);
        tang.addVectors(dPrev,dNext);
        if(tang.lengthSq()<1e-6)tang.copy(dNext);
        else tang.normalize();
      }
      if(i===0){
        ref.set(Math.abs(tang.x)<.8?1:0,Math.abs(tang.x)<.8?0:1,0);
        right.crossVectors(tang,ref).normalize();
      }else{
        right.addScaledVector(tang,-right.dot(tang));
        if(right.lengthSq()<1e-6){
          ref.set(Math.abs(tang.x)<.8?1:0,Math.abs(tang.x)<.8?0:1,0);
          right.crossVectors(tang,ref).normalize();
        }else right.normalize();
      }
      up.crossVectors(tang,right).normalize();
      const radius=T.MathUtils.lerp(r0,r1,cum[i]*invLen);
      for(let s=0;s<sides;s++){
        const a=s*Math.PI*2/sides,ca=Math.cos(a)*radius,sa=Math.sin(a)*radius;
        ringPt.copy(points[i]).addScaledVector(right,ca).addScaledVector(up,sa);
        positions.push(ringPt.x,ringPt.y,ringPt.z);
      }
      if(i>0){
        const prevRow=vBase+(i-1)*sides,currRow=vBase+i*sides;
        for(let s=0;s<sides;s++){
          const nextS=(s+1)%sides;
          indices.push(prevRow+s,currRow+nextS,currRow+s,prevRow+s,prevRow+nextS,currRow+nextS);
        }
      }
    }
    vBase+=n*sides;
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setIndex(indices);
  return geo;
}

// One trunk and two side forks: a thick white core inside a soft violet sheath.
function arcGeometry(origin,scale,seed,lake){
  const random=rng(seed),path=[origin.clone()],jitter=()=>random()-.5;
  for(let i=1;i<=13;i++)path.push(origin.clone().add(vec(jitter()*1.21*scale,-i*.34*scale,jitter()*1.13*scale)));
  const branches=[];
  for(const i of [3,7]){
    const a=path[i],side=i===3?1:-1,branch=[a.clone()];
    for(let j=1;j<=4;j++)branch.push(a.clone().add(vec((side*j*.31+jitter()*.37)*scale,-j*.29*scale,jitter()*scale)));
    branches.push(branch);
  }
  if(lake){
    // Finer secondary paths branch off the main channel at oblique angles.
    for(const i of [2,5,8,10]){
      const a=path[i],side=random()>.5?1:-1,twig=[a.clone()];
      for(let j=1;j<=6;j++)twig.push(a.clone().add(vec((side*j*.11+jitter()*.2)*scale,-j*.15*scale,jitter()*.39*scale)));
      branches.push(twig);
    }
  }
  const haloLines=[{points:path,r0:.11*scale,r1:.07*scale},...branches.map(points=>({points,r0:.06*scale,r1:.025*scale}))];
  const coreLines=[{points:path,r0:.038*scale,r1:.024*scale},...branches.map(points=>({points,r0:.02*scale,r1:.008*scale}))];
  if(lake)for(const line of [...haloLines,...coreLines]){
    line.r0*=.5;line.r1*=.35;
  }
  return {
    halo:polylineTubeGeometry(haloLines,6),
    bolt:polylineTubeGeometry(coreLines,5),
    path,
    branches
  };
}

function thunder() {
  let context,muted=false,buffer=null,played=0,recorderBus;
  const active=new Set();
  const stop=()=>{for(const sample of active)sample.stop();active.clear();};
  return {
    toggle(){muted=!muted;if(muted)stop();return muted;},
    stop,
    recordTrack(){
      this.arm();if(!context)return null;
      recorderBus??=context.createMediaStreamDestination();
      // Keep the Opus clock running during the quiet approach, before the first thunder.
      const silence=context.createConstantSource();silence.offset.value=0;silence.connect(recorderBus);silence.start();
      return {track:recorderBus.stream.getAudioTracks()[0].clone(),finish(){silence.stop();silence.disconnect();}};
    },
    stats:()=>({muted,played,active:active.size,state:context?.state??'idle'}),
    arm(){
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(muted||!Audio)return;
      context??=new Audio();
      if(context.state==='suspended')context.resume().catch(()=>{});
    },
    play(length){
      if(muted||context?.state!=='running')return;
      if(!buffer){
        buffer=context.createBuffer(1,Math.floor(context.sampleRate*1.72),context.sampleRate);
        const a=buffer.getChannelData(0),random=rng(973);
        let smooth=0;
        for(let i=0;i<a.length;i++){
          const t=i/context.sampleRate,n=random()*2-1;
          smooth=.965*smooth+.035*n;
          a[i]=(smooth*2.9+n*Math.exp(-t*19)*.51)*Math.exp(-t*3.1)*Math.min(1,t*245);
        }
      }
      const sample=context.createBufferSource(),filter=context.createBiquadFilter(),vol=context.createGain();
      sample.buffer=buffer;
      filter.type='lowpass';filter.frequency.value=Math.max(260,880-length*9);
      vol.gain.value=.61/(1+length*.028);
      sample.connect(filter).connect(vol).connect(context.destination);
      if(recorderBus)vol.connect(recorderBus);
      active.add(sample);played++;sample.onended=()=>active.delete(sample);
      sample.start(context.currentTime+.05);
    }
  };
}

function surroundStars(map){
  const positions=[],r=rng(4912);
  for(let i=0;i<580;i++){
    const y=.065+r()*.935,a=r()*Math.PI*2,radius=Math.sqrt(1-y*y);
    positions.push(Math.cos(a)*radius*138,y*138,Math.sin(a)*radius*138-7);
  }
  const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(positions,3));
  return new T.Points(geo,new T.PointsMaterial({color:'#e2e8ff',size:.72,map,transparent:true,opacity:0,depthWrite:false,fog:false,toneMapped:false}));
}

function isVec(v){return v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z);}

/**
 * Shared scene entry point returned as apply({kind, position, direction?, scale?, yaw?, requestId?}).
 * A host world can tune the sky bodies through quality: starDome (false when its own sky has stars),
 * skyMinY (lowest sine of elevation for a placed sun, moon or star), skyGain (brightness for a
 * tone-mapped world) and skyMaterial(material) (lets the world hide them behind its own clouds).
 * lights.yieldTo?.(kind) runs after each placement so the world can step its own weather aside.
 */
export function createEffects(scene,lights,feedback,camera,quality) {
  const style=modelStyle(quality);
  const names=new Map(examplesFor(quality.style).map(([kind,name])=>[kind,name]));
  const skyOrigin=camera.position, groundAt=quality.groundAt??(()=>0);
  const skyMinY=quality.skyMinY??.105, skyGain=quality.skyGain??1;
  const skyMaterial=quality.skyMaterial?(m=>{m.transparent=true;return quality.skyMaterial(m);}):(m=>m);
  const commonGlow=radial('#fffadbef','#fff4c680');
  const cloudOutlineMat=new T.MeshBasicMaterial({colorWrite:false,depthWrite:false}),starQuad=new T.PlaneGeometry(3.6,3.6);
  const blasts=[],clouds=[],stars=[],umbrellas=[];
  const group=new T.Group();group.name='Weather';scene.add(group);
  const background=quality.starDome===false?null:surroundStars(commonGlow);
  if(background){background.layers.set(1);background.visible=false;group.add(background);}
  const sun=sunModel(style.lake),moon=style.lake?moonModel(commonGlow):crescent(commonGlow);
  sun.mat.uniforms.uFxGain.value=skyGain;
  if(style.lake)moon.disc.material.uniforms.gain.value=skyGain;
  for(const m of [sun.mat,moon.disc.material,moon.g.material])skyMaterial(m);
  const skyV=vec(), facing=vec();
  const sunState={active:false,alpha:0,scale:1},moonState={active:false,alpha:0};
  group.add(sun.root,moon.root);[sun.root,moon.root].forEach(r=>r.traverse(o=>o.layers.set(1)));
  sun.root.visible=moon.root.visible=false;
  const snow=new SnowField(group,quality);
  const audio=thunder();
  const chimes=createMagicChimes(audio);
  const contacts=createContactEffects(group,{style,camera,groundAt,water:quality.water,umbrellas,chimes});
  const magic=createMagicWorld(scene,{groundAt,camera,glowMap:commonGlow,style,water:quality.water});
  const handled=new Map();
  let mode='sun',sequence=0,chosenUmbrella=null,clock=0;

  const directionFor=(command)=>{
    skyV.copy(isVec(command.direction)?command.direction:work.copy(command.position).sub(skyOrigin));
    if(skyV.lengthSq()<1e-8)skyV.set(0,.35,-1);
    skyV.normalize();
    skyV.y=Math.max(skyMinY,skyV.y);
    return skyV.normalize();
  };

  const add=(collection,value,limit,remove)=>{
    if(collection.length>=limit)remove(collection.shift());
    collection.push(value);group.add(value.root);
  };
  const makeCloud=(seed,scale)=>style.lake?lakeCloud(cloudOutlineMat,seed,scale,cloudPuffs(seed)):cloudModel(cloudOutlineMat,seed,scale);
  const removeCloud=c=>{group.remove(c.root);c.map?.dispose();c.mat.dispose();c.puffs.geometry.dispose();c.outline.geometry.dispose();};
  const removeStar=s=>{group.remove(s.root);s.mesh.material.dispose();};
  const removeUmbrella=u=>{group.remove(u.root);u.dispose();};
  const removeArc=a=>{
    group.remove(a.group);
    a.core.geometry.dispose();a.core.material.dispose();
    a.bolt.geometry.dispose();a.bolt.material.dispose();
  };

  function strikeTarget(point,command) {
    // A drawn bolt may start on the cloud and finish well below it. The depth
    // of the next stroke can also differ from the one that placed the cloud.
    const origin=isVec(command.aimOrigin) ? command.aimOrigin : camera.position;
    const rays=[point.clone().sub(origin).normalize()];
    if(command.fromSketch){
      if(isVec(command.direction))rays.push(vec().copy(command.direction).normalize());
      if(isVec(command.strokeStart))rays.push(vec().subVectors(command.strokeStart,origin).normalize());
    }
    const radius=command.fromSketch?10:5.3;
    let aimed=null,nearby=null,aimDistance=Infinity,nearDistance=Infinity;
    for(const cloud of clouds){
      const center=cloud.root.getWorldPosition(work);
      const d=center.distanceToSquared(point);
      // Test the drifting cloud mass, not its original anchor at the base.
      center.y+=.64*cloud.scale;
      center.sub(origin);
      for(const ray of rays){
        const depth=center.dot(ray);
        if(depth<=0)continue;
        if(d<nearDistance && d<=(radius*cloud.scale)**2){
          nearby=cloud;
          nearDistance=d;
        }
        const offSq=Math.max(0,center.lengthSq()-depth*depth);
        const reach=2.2*cloud.scale + depth*(command.fromSketch ? .065 : .025);
        if(offSq<=reach*reach && d<aimDistance){
          aimed=cloud;
          aimDistance=d;
        }
      }
    }
    // When clouds overlap on screen, depth still selects the intended one.
    return aimed ?? nearby;
  }

  function apply(command) {
    const rawKind=command?.kind;
    const kind=normalizeKind(rawKind);
    const {position,direction,yaw=0,requestId}=command??{};
    const tool=toolByKind.get(kind);
    if((!tool&&kind!=='glyph')||!isVec(position))return {ok:false,reason:'invalid-command'};
    if(requestId!==undefined&&handled.has(requestId))return handled.get(requestId);
    const id=++sequence;
    const p=vec().copy(position);
    const seed=101+id*177, scale=uniformScale(command.scale,.48,2.2);
    let result={ok:true,id,kind};
    if(names.has(rawKind))result.displayName=names.get(rawKind);
    if(kind==='sun'||kind==='moon'){
      const d=directionFor({position:p,direction});
      const body=kind==='sun'?sun:moon;
      body.direction=d.clone();body.root.position.copy(skyOrigin).addScaledVector(d,102);
      body.root.scale.setScalar(scale);
      mode=kind;
      if(kind==='sun'){sunState.active=true;sunState.scale=scale;lights.day(d);chimes.play('sun');feedback('太阳升起，街道逐渐转暖');}
      else{moonState.active=true;lights.night(d);chimes.play('moon');feedback('月亮升起，店灯逐渐亮起');}
    }
    if(kind==='star'){
      const d=directionFor({position:p,direction});
      const mat=skyMaterial(starMaterial(style.lake));mat.uniforms.uFxGain.value=skyGain;
      const root=new T.Group(),mesh=new T.Mesh(starQuad,mat);
      const anchor=d.clone().multiplyScalar(95);
      root.position.copy(anchor).add(camera.position);root.scale.setScalar(scale);root.add(mesh);root.traverse(o=>o.layers.set(1));
      add(stars,{root,mesh,anchor,phase:seed%127,scale,id},28,removeStar);
      mode='star';lights.night();chimes.play('star');feedback('星星已定在天空，夜色正在过渡');
    }
    if(kind==='cloud'){
      const c=makeCloud(seed,scale),random=rng(seed);
      c.root.position.copy(p);c.anchor=p;c.id=id;c.phase=random()*9;
      c.wind=.065+random()*.04;c.start=clock;
      add(clouds,c,12,removeCloud);magic.spawnBurst(p,tool.color);chimes.play('cloud');feedback('云朵已放置');
    }
    if(kind==='lightning'){
      let nearest=strikeTarget(p,command);
      if(!nearest&&command?.fromSketch&&clouds.length===0){
        const autoCloud=makeCloud(seed,scale),random=rng(seed);
        autoCloud.root.position.copy(p);autoCloud.anchor=p.clone();autoCloud.id=++sequence;
        autoCloud.phase=random()*9;autoCloud.wind=.065+random()*.04;autoCloud.start=clock;
        add(clouds,autoCloud,12,removeCloud);
        nearest=autoCloud;
      }
      if(!nearest){
        feedback('落点附近没有云，试着调节距离');
        result={ok:false,reason:'no-cloud',kind};
      }else{
        nearest.flash=.79;lights.pulse();
        const origin=nearest.root.getWorldPosition(vec());
        const {halo,bolt:boltGeo}=arcGeometry(origin,nearest.scale,seed,style.lake),g=new T.Group();
        // A violet sheath laid over the sky (not added to it), so the bolt also reads against a bright day.
        const pulse=new T.Mesh(halo,basic(style.lake?'#a3caff':'#9d8cff',{transparent:true,depthWrite:false,fog:false,toneMapped:false}));
        const bolt=new T.Mesh(boltGeo,basic('#fbf8ff',{transparent:true,depthWrite:false,fog:false,toneMapped:false}));
        if(style.lake)bolt.material.color.multiplyScalar(5);
        pulse.renderOrder=1;bolt.renderOrder=2;
        g.add(pulse,bolt);g.traverse(o=>o.layers.set(1));group.add(g);
        blasts.push({group:g,core:pulse,bolt,age:0});
        audio.play(origin.distanceTo(camera.position));
        result.cloudId=nearest.id;
        feedback('雷击命中目标云');
      }
    }
    if(kind==='snow'){
      snow.addZone(p,scale,id);
      magic.spawnBurst(p,tool.color);chimes.play('snow');
      feedback('局部降雪已开始');
    }
    if(kind==='umbrella'){
      p.y=Math.max(groundAt(p.x,p.z)+UMBRELLA.minimumY,p.y);
      const u=makeUmbrella(p,scale,Number.isFinite(yaw)?yaw:0,style);u.id=id;
      add(umbrellas,u,6,removeUmbrella);
      chosenUmbrella=u;magic.spawnBurst(p,tool.color);chimes.play('umbrella');
      feedback('雨伞已放置 · 握拳或按 M 可移动');
    }
    if(kind==='flower'){
      magic.addFlower(p,scale,id);chimes.play('flower');
      feedback(`${result.displayName}已绽放，蝴蝶会绕花飞舞`);
    }
    if(kind==='butterfly'){
      magic.addButterfly(p,scale,id);chimes.play('butterfly');
      feedback(`${result.displayName}已振翅起舞`);
    }
    if(kind==='crown'){
      magic.addCrown(p,scale,id);chimes.play('crown');
      feedback(`${result.displayName}已悬浮`);
    }
    if(kind==='glyph'){
      const shapeType=command?.shapeType??(GLYPH_SHAPES.has(rawKind)?rawKind:'diamond');
      if(!GLYPH_SHAPES.has(shapeType))return {ok:false,reason:'unknown-shape'};
      const item=magic.addGlyph(p,shapeType,scale,id);
      item.label=names.get(shapeType);result.displayName=item.label;
      chimes.play('glyph');
      result.shapeType=shapeType;
      feedback(`已召唤${item.label}`);
    }
    if(requestId!==undefined){
      if(handled.size>=512)handled.delete(handled.keys().next().value);
      handled.set(requestId,result);
    }
    if(result.ok)lights.yieldTo?.(kind);
    return result;
  }

  function nearestUmbrella(rayOrigin,rayDir){
    let nearest=null,best=Infinity;
    for(const u of umbrellas){
      work.copy(u.root.position).sub(rayOrigin);
      const d=work.dot(rayDir);
      if(d<0)continue;
      const off=work.addScaledVector(rayDir,-d).lengthSq();
      if(off<best&&off<(1.38*u.scale)**2){best=off;nearest=u;}
    }
    return nearest??chosenUmbrella;
  }

  function moveUmbrella(u,p,yaw,quiet=false){
    if(!umbrellas.includes(u)||!isVec(p))return false;
    u.root.position.copy(p);
    u.root.position.y=Math.max(u.root.position.y,groundAt(p.x,p.z)+UMBRELLA.minimumY);
    if(Number.isFinite(yaw))u.root.rotation.y=yaw;
    chosenUmbrella=u;
    if(!quiet)feedback('雨伞已移到新位置');
    return true;
  }

  function nearestMovable(rayOrigin,rayDir){
    let bestU=null,bestUSq=Infinity;
    for(const u of umbrellas){
      work.copy(u.root.position).sub(rayOrigin);
      const d=work.dot(rayDir);
      if(d<0.2)continue;
      const off=work.addScaledVector(rayDir,-d).lengthSq();
      if(off<bestUSq&&off<(2.1*u.scale)**2){bestUSq=off;bestU=u;}
    }
    if(bestU)return {kind:'umbrella',target:bestU,position:bestU.root.position,label:'雨伞'};
    const magicHit=magic.nearestMovable(rayOrigin,rayDir,2.3);
    if(magicHit)return {kind:magicHit.kind,target:magicHit,position:magicHit.roams?magicHit.root.position:magicHit.anchor,label:toolByKind.get(magicHit.kind)?.label??magicHit.label??'魔法物体'};
    let bestC=null,bestCSq=Infinity;
    for(const c of clouds){
      c.root.updateWorldMatrix(true,false);
      work.copy(c.root.getWorldPosition(facing)).sub(rayOrigin);
      const d=work.dot(rayDir);
      if(d<0.5)continue;
      const off=work.addScaledVector(rayDir,-d).lengthSq();
      if(off<bestCSq&&off<(3.2*c.scale)**2){bestCSq=off;bestC=c;}
    }
    if(bestC)return {kind:'cloud',target:bestC,position:bestC.anchor,label:'云朵'};
    return null;
  }

  const pickRay = new T.Raycaster();
  pickRay.layers.enableAll();
  const intersections = [];
  function pickMovable(origin, direction) {
    pickRay.set(origin,direction);
    let closest = Infinity, hit = null;
    function inspect(item, kind, position, label) {
      item.root.updateWorldMatrix(true,true);
      item.root.traverseVisible(node => {
        if (!node.isMesh || node === item.outline) return;
        intersections.length = 0;
        pickRay.intersectObject(node,false,intersections);
        if (intersections.length && intersections[0].distance < closest) {
          closest = intersections[0].distance;
          hit = {kind,target:item,position,label,contact:intersections[0].point};
        }
      });
    }
    for (const u of umbrellas) inspect(u,'umbrella',u.root.position,'雨伞');
    for (const c of clouds) inspect(c,'cloud',c.anchor,'云朵');
    magic.forEachMovable(item=>inspect(item,item.kind,item.roams?item.root.position:item.anchor,toolByKind.get(item.kind)?.label??item.label??'魔法物体'));
    return hit;
  }

  function moveMovable(entry,p,yaw){
    if(!entry||!isVec(p))return false;
    if(entry.kind==='umbrella')return moveUmbrella(entry.target,p,yaw,true);
    if(entry.kind==='cloud'){
      const c=entry.target;
      if(!clouds.includes(c))return false;
      c.anchor.copy(p);
      c.root.position.copy(p);
      return true;
    }
    return magic.moveMovable(entry.target,p);
  }

  function holdMovable(entry,held) {
    const item=entry?.target;
    if(!item?.root.parent || Boolean(item.held)===held)return;
    if(entry.kind==='cloud'){
      // Stop wind while grabbed, then resume from the release position.
      item.anchor.copy(item.root.position);
      item.start=clock;
    }
    item.held=held;
    if(item.roams) magic.holdMovable(item,held);
    contacts.hold(entry,held);
  }

  function step(dt,time){
    clock=time;
    contacts.step(dt,time);
    const state=lights.state,night=1-state.value;
    sunState.alpha=T.MathUtils.damp(sunState.alpha,sunState.active&&mode==='sun'?1:0,3.8,dt);
    moonState.alpha=T.MathUtils.damp(moonState.alpha,moonState.active&&mode!=='sun'?1:0,3.8,dt);
    sun.root.visible=sunState.alpha>.018;moon.root.visible=moonState.alpha>.018;
    if(sun.root.visible){
      sun.root.position.copy(camera.position).addScaledVector(sun.direction,102);
      sun.root.quaternion.copy(camera.quaternion);
      sun.mat.uniforms.uFxTime.value=time;sun.mat.uniforms.uFxOpacity.value=Math.min(1,sunState.alpha*1.2);
      sun.root.scale.setScalar(Math.max(.07,sunState.alpha)*sunState.scale);
    }
    if(moon.root.visible){
      moon.root.position.copy(camera.position).addScaledVector(moon.direction,102);
      if(style.lake){
        moon.disc.rotation.y=time*.024;
        moon.disc.material.uniforms.opacity.value=moonState.alpha;
      }else{
        moon.root.quaternion.copy(camera.quaternion);
        moon.disc.material.opacity=moonState.alpha;
      }
      moon.g.material.opacity=moonState.alpha*.32;
    }
    if(background){
      background.visible=night>.002;background.position.copy(camera.position);background.position.z+=7;
      background.material.opacity=night*.75;
    }
    for(const s of stars){
      s.root.position.copy(s.anchor).add(camera.position);
      s.root.quaternion.copy(camera.quaternion);
      const pulse=.875+Math.sin(time*(1.32+(s.phase%6)*.17)+s.phase)*.125;
      s.root.scale.setScalar((.23+.77*night)*pulse*s.scale);
      const u=s.mesh.material.uniforms;
      u.uFxTwinkle.value=Math.max(0,(pulse-.8)*5);u.uFxOpacity.value=Math.min(1,night*1.3);
      s.root.visible=night>.025;
    }
    for(const u of umbrellas){
      // Spin about the shaft to keep the snow and shower collision surface aligned.
      if(u.response || u.spin){
        const spin=(u.response?.sway??0)*.57;
        u.root.rotation.y+=spin-(u.spin??0);
        u.spin=spin;
      }
    }
    for(const c of clouds){
      const age=c.held?0:time-c.start,shift=Math.sin(age*.029)*c.wind*32;
      c.root.position.copy(c.anchor).add(facing.set(shift,Math.sin(age*.38+c.phase)*.17+Math.sin(c.phase)*-.17,shift*.34));
      c.flash=Math.max(0,c.flash-dt);
      const flash=Math.max(c.flash>0?Math.pow(c.flash/.79,1.65):0,(c.response?.heat??0)*.16);
      if(c.map){
        c.mat.uniforms.day.value=state.value;
        c.mat.uniforms.flash.value=flash;
        continue;
      }
      // Keep the struck cloud's shading below the exposure shoulder during the daylight flash.
      const dayFlash=state.value*Math.min(flash,state.flash**2);
      c.mat.color.copy(cloudColor).multiplyScalar(1/(1+.55*dayFlash));
      const nightFlash=flash*night;
      // Skylight: a bright, faintly cool lift by day so even the underside stays a light grey,
      // a dim blue one by night, and the strike's own glow.
      const day=state.value;
      c.mat.emissiveIntensity=.18+.3*day+nightFlash*.62;
      c.mat.emissive.setRGB(.42+.4*day+nightFlash*.3,.46+.4*day+nightFlash*.3,.54+.38*day+nightFlash*.28);
    }
    for(let i=blasts.length-1;i>=0;i--){
      const a=blasts[i];a.age+=dt;
      if(a.age>.81){removeArc(a);blasts.splice(i,1);continue;}
      const f=(1-a.age/.81)**1.55,flicker=.72+.28*Math.sin(a.age*95)**2;
      a.bolt.material.opacity=f*(.82+.18*flicker);
      a.core.material.opacity=f*.62*flicker;
    }
    snow.step(dt,umbrellas);
    magic.step(dt,time,lights.state.value);
    contacts.falling(dt);
  }

  function reset(){
    clouds.splice(0).forEach(removeCloud);stars.splice(0).forEach(removeStar);
    umbrellas.splice(0).forEach(removeUmbrella);blasts.splice(0).forEach(removeArc);
    chosenUmbrella=null;sunState.active=moonState.active=false;
    sunState.alpha=moonState.alpha=0;sun.root.visible=moon.root.visible=false;
    contacts.reset();snow.reset();magic.reset();audio.stop();lights.reset();mode='sun';
  }

  function inspect(){
    const counts=snow.inspect();
    const magicCounts=magic.inspect();
    return {
      daylight:lights.state.value,target:lights.state.target,flash:lights.state.flash,
      sun:sun.root.visible,moon:moon.root.visible,arcs:blasts.length,
      clouds:clouds.map(c=>({id:c.id,position:c.root.getWorldPosition(vec()).toArray(),flash:c.flash})),
      stars:stars.length,umbrellas:umbrellas.map(u=>({id:u.id,position:u.root.position.toArray()})),
      audio:audio.stats(),...counts,...magicCounts
    };
  }
  // Placed effects a host world's own weather should not cover (镜湖 keeps rain off them).
  const active=()=>({snow:snow.zones.length>0,sun:sunState.active&&mode==='sun'});
  return {apply,step,reset,inspect,active,audio,chimes,nearestUmbrella,moveUmbrella,nearestMovable,pickMovable,moveMovable,holdMovable,touchMovable:contacts.touch,directionFor,findUmbrella:id=>umbrellas.find(u=>u.id===id),resize:(height)=>snow.resize(height)};
}





