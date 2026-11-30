import * as T from 'three';
import {rng,texture,vec} from './model.js';
import {SnowField,makeUmbrella,UMBRELLA} from './snow.js';

export const TOOLS=Object.freeze([
  {kind:'sun',label:'太阳',icon:'☼',distance:80,color:'#ffd580',sky:true},
  {kind:'moon',label:'月亮',icon:'☽',distance:80,color:'#e0ddff',sky:true},
  {kind:'star',label:'星星',icon:'✦',distance:80,color:'#ffe6ac',sky:true},
  {kind:'cloud',label:'云朵',icon:'☁',distance:19,color:'#e5eeff',min:3,max:70},
  {kind:'lightning',label:'闪电',icon:'ϟ',distance:19,color:'#d7d8ff',min:3,max:70},
  {kind:'snow',label:'雪花',icon:'❅',distance:12,color:'#d5f2ff',min:3,max:50},
  {kind:'umbrella',label:'雨伞',icon:'☂',distance:5,color:'#f3a1ab',min:2,max:55}
]);
const toolByKind=new Map(TOOLS.map(tool=>[tool.kind,tool]));

const work=vec();
const material=(color,extra={})=>new T.MeshStandardMaterial({color,roughness:.88,...extra});
const basic=(color,extra={})=>new T.MeshBasicMaterial({color,...extra});
const uniformScale=(value,min,max)=>T.MathUtils.clamp(Number.isFinite(value)?value:1,min,max);

function radial(inner,outer){
  return texture(96,96,(c,w)=>{
    const g=c.createRadialGradient(w/2,w/2,0,w/2,w/2,w/2);
    g.addColorStop(0,inner);g.addColorStop(.27,outer);g.addColorStop(1,'#fff4cc00');
    c.fillStyle=g;c.fillRect(0,0,w,w);
  });
}

function starGeometry(){
  const shape=new T.Shape();
  for(let i=0;i<10;i++){
    const r=i%2?.46:1,a=Math.PI/2+i*Math.PI/5;
    shape[i===0?'moveTo':'lineTo'](Math.cos(a)*r,Math.sin(a)*r);
  }
  shape.closePath();
  return new T.ExtrudeGeometry(shape,{steps:1,depth:.08,bevelEnabled:true,bevelThickness:.039,bevelSize:.056,bevelSegments:1});
}

function sunModel(glowMap) {
  const root=new T.Group(),rotation=new T.Group();
  const surface=texture(512,256,(c,w,h)=>{
    c.fillStyle='#f9b34f';c.fillRect(0,0,w,h);
    const r=rng(811);
    for(let i=0;i<500;i++){
      const x=r()*w,y=r()*h,d=1+r()*8;
      c.fillStyle=['#ffe69885','#ffebc17c','#f5a24e9c','#ffd05aa4'][i%4];
      c.beginPath();c.ellipse(x,y,d*1.5,d,.16,0,Math.PI*2);c.fill();
    }
  });
  const disc=new T.Mesh(new T.SphereGeometry(2.62,24,16),basic('#fff4d9',{map:surface,toneMapped:false,fog:false}));
  rotation.add(disc);
  const points=[];
  for(let i=0;i<18;i++){
    const a=i*Math.PI*2/18,r=i%2?3.43:4.08,t=i%2?.075:.102;
    points.push(2.65*Math.cos(a-t),2.65*Math.sin(a-t),0,r*Math.cos(a),r*Math.sin(a),0,2.65*Math.cos(a+t),2.65*Math.sin(a+t),0);
  }
  const mesh=new T.Mesh(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(points,3)),
    basic('#ffdb84',{side:T.DoubleSide,transparent:true,opacity:.88,toneMapped:false,fog:false}));
  rotation.add(mesh);
  const glow=new T.Sprite(new T.SpriteMaterial({map:glowMap,color:'#ffdf8f',transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false,toneMapped:false,opacity:.57}));
  glow.scale.set(15,15,1);
  const sparksMat=new T.PointsMaterial({map:glowMap,color:'#ffe296',size:1.53,opacity:.74,transparent:true,depthWrite:false,blending:T.AdditiveBlending,fog:false,toneMapped:false});
  const positions=new Float32Array(126);
  const sparks=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3)),sparksMat);
  sparks.frustumCulled=false;
  root.add(glow,rotation,sparks);
  return {root,rotation,sparks,positions};
}

function moonModel(glowMap){
  const m=texture(768,384,(c,w,h)=>{
    const grad=c.createLinearGradient(0,0,w,h);
    grad.addColorStop(0,'#d5dae4');grad.addColorStop(.29,'#fef3dd');grad.addColorStop(.55,'#dddce7');grad.addColorStop(1,'#838da9');
    c.fillStyle=grad;c.fillRect(0,0,w,h);
    const random=rng(224);
    for(let i=0;i<160;i++){
      const x=random()*w,y=random()*h,rad=random()**2*31+2;
      c.fillStyle=i%4?'#6e789c45':'#a297a653';
      c.beginPath();c.ellipse(x,y,rad*1.6,rad,random(),0,Math.PI*2);c.fill();
      c.strokeStyle='#f2dfbc82';c.lineWidth=1.3;c.beginPath();c.ellipse(x+1,y+1,rad*1.6,rad,0,0,2.1);c.stroke();
    }
  });
  const root=new T.Group();
  const disc=new T.Mesh(new T.SphereGeometry(2.67,32,22),new T.ShaderMaterial({
    uniforms:{map:{value:m},opacity:{value:1}},transparent:true,
    vertexShader:`varying vec2 u;varying vec3 n;void main(){u=uv;n=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 u;varying vec3 n;uniform sampler2D map;uniform float opacity;
    void main(){vec3 normal=normalize(n);float d=dot(normal,normalize(vec3(-.6,.34,.69)));
    vec3 c=texture2D(map,u).rgb*mix(.32,1.20,smoothstep(-.23,.79,d));gl_FragColor=vec4(c,opacity);
    #include <colorspace_fragment>
    }`
  }));
  const g=new T.Sprite(new T.SpriteMaterial({map:glowMap,color:'#b6c0ff',opacity:.32,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false,fog:false}));
  g.scale.set(12,12,1);root.add(g,disc);
  return {root,disc,g};
}

function cloudsGeometry(){
  return new T.IcosahedronGeometry(1,2);
}

function cloudModel(geometry,seed,scale) {
  const random=rng(seed),root=new T.Group(),shape=new T.Object3D();
  const mat=material('#eef0f5',{flatShading:true,emissive:'#869fc7',emissiveIntensity:.16});
  const puffs=new T.InstancedMesh(geometry,mat,19);
  for(let i=0;i<19;i++){
    const x=(random()-.5)*3.45,y=(random()-.4)*.56,z=(random()-.5)*1.47;
    const rad=.62+random()*.42,crest=1-Math.min(1,Math.abs(x)*.58);
    shape.position.set(x,y+crest*.5,z);
    shape.scale.set(rad*(1+random()*.65),rad*(.49+crest*.48),rad*(.61+random()*.41));
    shape.rotation.set(random(),random()*3.2,random());
    shape.updateMatrix();puffs.setMatrixAt(i,shape.matrix);
    puffs.setColorAt(i,new T.Color(['#f0eced','#e3ebf5','#cbd5e8','#f6ebe8'][i%4]));
  }
  root.add(puffs);root.scale.setScalar(scale);
  return {root,mat,puffs,scale,seed,flash:0};
}

function arcGeometry(origin,scale,seed){
  const random=rng(seed),path=[origin.clone()],jitter=()=>random()-.5;
  for(let i=1;i<=13;i++)path.push(origin.clone().add(vec(jitter()*1.21*scale,-i*.34*scale,jitter()*1.13*scale)));
  const segments=[];
  const add=(a,b)=>segments.push(...a.toArray(),...b.toArray());
  for(let i=1;i<path.length;i++){
    add(path[i-1],path[i]);
    if(i%3===1&&i<11){
      const a=path[i],side=i%2?1:-1;
      let previous=a;
      for(let j=1;j<=5;j++){
        const next=a.clone().add(vec(side*j*.31*scale+jitter()*.37,-j*.29*scale,jitter()*scale));
        add(previous,next);previous=next;
      }
    }
  }
  return {segments:new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(segments,3)),path};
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

/** Shared scene entry point returned as apply({kind, position, direction?, scale?, yaw?, requestId?}). */
export function createEffects(scene,lights,feedback,camera,quality) {
  const skyOrigin=camera.position, groundAt=quality.groundAt??(()=>0);
  const commonGlow=radial('#fffadbef','#fff4c680');
  const cloudGeo=cloudsGeometry(),starGeo=starGeometry(),arcMat=new T.LineBasicMaterial({color:'#ede2ff',transparent:true,fog:false,toneMapped:false});
  const blasts=[],clouds=[],stars=[],umbrellas=[];
  const group=new T.Group();group.name='Weather';scene.add(group);
  const background=surroundStars(commonGlow);background.layers.set(1);background.visible=false;group.add(background);
  const sun=sunModel(commonGlow),moon=moonModel(commonGlow);
  const skyV=vec(), facing=vec();
  const sunState={active:false,alpha:0,scale:1},moonState={active:false,alpha:0};
  group.add(sun.root,moon.root);[sun.root,moon.root].forEach(r=>r.traverse(o=>o.layers.set(1)));
  sun.root.visible=moon.root.visible=false;
  const snow=new SnowField(group,quality);
  const audio=thunder();
  const handled=new Map();
  let mode='sun',sequence=0,chosenUmbrella=null,clock=0;

  const directionFor=(command)=>{
    skyV.copy(isVec(command.direction)?command.direction:work.copy(command.position).sub(skyOrigin));
    if(skyV.lengthSq()<1e-8)skyV.set(0,.35,-1);
    skyV.normalize();
    skyV.y=Math.max(.105,skyV.y);
    return skyV.normalize();
  };

  const add=(collection,value,limit,remove)=>{
    if(collection.length>=limit)remove(collection.shift());
    collection.push(value);group.add(value.root);
  };
  const removeCloud=c=>{group.remove(c.root);c.mat.dispose();c.puffs.dispose();};
  const removeStar=s=>{group.remove(s.root);s.mesh.material.dispose();s.glow.material.dispose();};
  const removeUmbrella=u=>{group.remove(u.root);u.dispose();};
  const removeArc=a=>{
    group.remove(a.group);a.geo.dispose();a.line.material.dispose();
    a.core.geometry.dispose();a.core.material.dispose();
  };

  function apply(command) {
    const {kind,position,direction,yaw=0,requestId}=command??{};
    const tool=toolByKind.get(kind);
    if(!tool||!isVec(position))return {ok:false,reason:'invalid-command'};
    if(requestId!==undefined&&handled.has(requestId))return handled.get(requestId);
    const id=++sequence;
    const p=vec().copy(position);
    const seed=101+id*177, scale=uniformScale(command.scale,.48,2.2);
    let result={ok:true,id,kind};
    if(kind==='sun'||kind==='moon'){
      const d=directionFor({position:p,direction});
      const body=kind==='sun'?sun:moon;
      body.direction=d.clone();body.root.position.copy(skyOrigin).addScaledVector(d,102);
      body.root.scale.setScalar(scale);
      mode=kind;
      if(kind==='sun'){sunState.active=true;sunState.scale=scale;lights.day(d);feedback('太阳升起，街道逐渐转暖');}
      else{moonState.active=true;lights.night(d);feedback('月亮升起，店灯逐渐亮起');}
    }
    if(kind==='star'){
      const d=directionFor({position:p,direction});
      const root=new T.Group(),mesh=new T.Mesh(starGeo,basic('#fff0c3',{toneMapped:false,fog:false}));
      const glow=new T.Sprite(new T.SpriteMaterial({map:commonGlow,color:'#ffd7a3',opacity:.38,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false,fog:false}));
      glow.scale.set(4.3,4.3,1);
      const anchor=d.clone().multiplyScalar(95);
      root.position.copy(anchor).add(camera.position);root.scale.setScalar(scale);root.add(mesh,glow);root.traverse(o=>o.layers.set(1));
      add(stars,{root,mesh,glow,anchor,phase:seed%127,scale,id},28,removeStar);
      mode='star';lights.night();feedback('星星已定在天空，夜色正在过渡');
    }
    if(kind==='cloud'){
      const c=cloudModel(cloudGeo,seed,scale),random=rng(seed);
      c.root.position.copy(p);c.anchor=p;c.id=id;c.phase=random()*9;
      c.wind=.065+random()*.04;c.start=clock;
      add(clouds,c,12,removeCloud);feedback('云朵已放置');
    }
    if(kind==='lightning'){
      let nearest=null,sq=Infinity;
      for(const c of clouds){
        c.root.updateWorldMatrix(true,false);
        const d=c.root.getWorldPosition(work).distanceToSquared(p);
        if(d<=(5.3*c.scale)**2&&d<sq){sq=d;nearest=c;}
      }
      if(!nearest){
        feedback('落点附近没有云，试着调节距离');
        result={ok:false,reason:'no-cloud',kind};
      }else{
        nearest.flash=.79;lights.pulse();
        const origin=nearest.root.getWorldPosition(vec());
        const {segments,path}=arcGeometry(origin,nearest.scale,seed);
        const line=new T.LineSegments(segments,arcMat.clone()),g=new T.Group();
        const pulse=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(path,false,'centripetal'),15,.042*nearest.scale,5,false),
          basic('#b0a1ff',{transparent:true,depthWrite:false,fog:false,toneMapped:false}));
        g.add(line,pulse);g.traverse(o=>o.layers.set(1));group.add(g);
        blasts.push({group:g,line,core:pulse,geo:segments,age:0});
        audio.play(origin.distanceTo(camera.position));
        result.cloudId=nearest.id;
        feedback('雷击命中目标云');
      }
    }
    if(kind==='snow'){
      snow.addZone(p,scale,id);
      feedback('局部降雪已开始');
    }
    if(kind==='umbrella'){
      p.y=Math.max(groundAt(p.x,p.z)+UMBRELLA.minimumY,p.y);
      const u=makeUmbrella(p,scale,Number.isFinite(yaw)?yaw:0);u.id=id;
      add(umbrellas,u,6,removeUmbrella);
      chosenUmbrella=u;feedback('雨伞已放置 · M 可移动');
    }
    if(requestId!==undefined){
      if(handled.size>=512)handled.delete(handled.keys().next().value);
      handled.set(requestId,result);
    }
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

  function step(dt,time){
    clock=time;
    const state=lights.state,night=1-state.value;
    sunState.alpha=T.MathUtils.damp(sunState.alpha,sunState.active&&mode==='sun'?1:0,3.8,dt);
    moonState.alpha=T.MathUtils.damp(moonState.alpha,moonState.active&&mode!=='sun'?1:0,3.8,dt);
    sun.root.visible=sunState.alpha>.018;moon.root.visible=moonState.alpha>.018;
    if(sun.root.visible){
      sun.root.position.copy(camera.position).addScaledVector(sun.direction,102);
      sun.root.quaternion.copy(camera.quaternion);
      sun.rotation.rotation.z=time*.25;
      sun.rotation.rotation.y=time*.12;
      sun.root.scale.setScalar(Math.max(.07,sunState.alpha)*sunState.scale);
      const a=sun.positions;
      for(let i=0;i<a.length/3;i++){
        const period=(time*.22+i*.381)%1,t=i*2.3999+time*.04,r=2.9+period*5.0;
        a[i*3]=Math.cos(t)*r;a[i*3+1]=Math.sin(t)*r;a[i*3+2]=Math.sin(i)*.45;
      }
      sun.sparks.geometry.attributes.position.needsUpdate=true;
    }
    if(moon.root.visible){
      moon.root.position.copy(camera.position).addScaledVector(moon.direction,102);
      moon.disc.rotation.y=time*.024;
      moon.disc.material.uniforms.opacity.value=moonState.alpha;
      moon.g.material.opacity=moonState.alpha*.32;
    }
    background.visible=night>.002;background.position.copy(camera.position);background.position.z+=7;
    background.material.opacity=night*.75;
    for(const s of stars){
      s.root.position.copy(s.anchor).add(camera.position).addScaledVector(facing.set(.18,.49,.12),Math.sin(time*.37+s.phase));
      s.root.quaternion.copy(camera.quaternion);
      const pulse=.875+Math.sin(time*(1.32+(s.phase%6)*.17)+s.phase)*.125;
      s.root.scale.setScalar((.23+.77*night)*pulse*s.scale);
      s.mesh.material.color.setRGB(1,.77+.23*pulse,.59+.16*pulse);
      s.glow.material.opacity=night*pulse*.52;
      s.root.visible=night>.025;
    }
    for(const c of clouds){
      const age=time-c.start,shift=Math.sin(age*.029)*c.wind*32;
      c.root.position.copy(c.anchor).add(facing.set(shift,Math.sin(age*.38+c.phase)*.17+Math.sin(c.phase)*-.17,shift*.34));
      c.flash=Math.max(0,c.flash-dt);
      const flash=c.flash>0?Math.pow(c.flash/.79,1.65):0;
      c.mat.emissiveIntensity=.16+flash*4.1;
      c.mat.emissive.setRGB(.31+flash*.60,.42+flash*.52,.66+flash*.29);
    }
    for(let i=blasts.length-1;i>=0;i--){
      const a=blasts[i];a.age+=dt;
      if(a.age>.81){removeArc(a);blasts.splice(i,1);continue;}
      const f=(1-a.age/.81)**1.55;
      a.line.material.opacity=f*(.72+.28*Math.sin(a.age*95)**2);
      a.core.material.opacity=f*.71;
    }
    snow.step(dt,umbrellas);
  }

  function reset(){
    clouds.splice(0).forEach(removeCloud);stars.splice(0).forEach(removeStar);
    umbrellas.splice(0).forEach(removeUmbrella);blasts.splice(0).forEach(removeArc);
    chosenUmbrella=null;sunState.active=moonState.active=false;
    sunState.alpha=moonState.alpha=0;sun.root.visible=moon.root.visible=false;
    snow.reset();audio.stop();lights.reset();mode='sun';
  }

  function inspect(){
    const counts=snow.inspect();
    return {
      daylight:lights.state.value,target:lights.state.target,flash:lights.state.flash,
      sun:sun.root.visible,moon:moon.root.visible,arcs:blasts.length,
      clouds:clouds.map(c=>({id:c.id,position:c.root.getWorldPosition(vec()).toArray(),flash:c.flash})),
      stars:stars.length,umbrellas:umbrellas.map(u=>({id:u.id,position:u.root.position.toArray()})),
      audio:audio.stats(),...counts
    };
  }
  return {apply,step,reset,inspect,audio,nearestUmbrella,moveUmbrella,directionFor,findUmbrella:id=>umbrellas.find(u=>u.id===id),resize:(height)=>snow.resize(height)};
}





