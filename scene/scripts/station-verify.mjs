import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {lotById,lotFrame,lotToWorld} from '../src/station/world/layout.js';
const out=new URL('../media/美术五版/回归/',import.meta.url);await mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true}),issues=[],shops=[],actions=[];
try{
 const p=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
 p.on('pageerror',e=>issues.push(e.message));p.on('console',m=>{if(m.type()==='error')issues.push(m.text())});p.on('requestfailed',r=>issues.push(r.url()));
 p.on('request',r=>{if(r.url().startsWith('http')&&!r.url().startsWith('http://127.0.0.1:'))issues.push('external '+r.url())});
 await p.goto((process.env.AIRFORM_QA_URL||'http://127.0.0.1:4173')+'/?check&render=1080');await p.waitForFunction(()=>window.__ready,null,{timeout:240000});
 const readDay=()=>p.evaluate(()=>{const c=__ctx;return {sun:c.sky.sun.intensity,hemi:c.sky.hemi.intensity,dir:c.sunDir.toArray(),sky:c.sky.uniforms.uZenith.value.toArray(),fog:c.scene.fog.color.toArray()}});
 const baseline=await readDay();
 await p.mouse.click(960,540);await p.waitForFunction(()=>document.pointerLockElement===document.querySelector('#town'));
 await p.mouse.move(1020,505);await p.evaluate(()=>document.exitPointerLock());await p.waitForFunction(()=>!document.pointerLockElement);
 for(const [id,lx,front] of [['W2',0,-2.50],['W1',1,-2.60],['W6',.4,-2.50],['E2',.84,-1.20]]){
  const lot=lotById(id),f=lotFrame(lot),start=lotToWorld(lot,lx,front+1.65),yaw=f.rotY*180/Math.PI;
  await p.evaluate(([start,yaw])=>{const pl=__ctx.playerObj;pl.fly=false;pl.vel.set(0,0,0);pl.setPose(start.x,start.z,yaw,0)},[start,yaw]);
  const pos=()=>p.evaluate(()=>__ctx.playerObj.pos.toArray());
  const walk=async(key,time)=>{await p.keyboard.down(key);await p.waitForTimeout(time);await p.keyboard.up(key);await p.waitForTimeout(250);return pos();};
  const inner=await walk('w',1550),dist=(inner[0]-start.x)*-Math.sin(f.rotY)+(inner[2]-start.z)*-Math.cos(f.rotY);
  await p.screenshot({path:decodeURIComponent(new URL(id+'-入店.png',out).pathname.slice(1))});
  const outer=await walk('s',1700);const back=(outer[0]-start.x)*-Math.sin(f.rotY)+(outer[2]-start.z)*-Math.cos(f.rotY);
  shops.push({id,start,inner,outer,dist,back});console.log('door',id,dist,back);assert(dist>1.83&&back<1.4,id+' doorway');
 }
 await p.evaluate(()=>{__ctx.playerObj.setPose(5,-4,27,25)});
 async function button(kind,scroll=0){
  if(!await p.locator('#gesture-guide').evaluate(el=>el.open))await p.locator('#gesture-guide > summary').click();
  await p.getByRole('button',{name:'绘画与生成物',exact:true}).click();
  if(!await p.locator('#manual-tools').evaluate(el=>el.open))await p.locator('#manual-tools > summary').click();
  await p.locator('#tools [data-kind="'+kind+'"]').click();
  if(scroll){await p.mouse.move(960,450);for(let i=0;i<Math.abs(scroll);i++)await p.mouse.wheel(0,Math.sign(scroll)*120);}
  const pre=await p.evaluate(()=>airformCheck.placement());await p.keyboard.press('Enter');await p.waitForTimeout(120);
  const s=await p.evaluate(()=>airformCheck.inspect());actions.push({kind,pre,state:s});return s;
 }
 const wait=async fn=>p.waitForFunction(fn,null,{timeout:18000});
 const snap=async name=>{await p.keyboard.press('h');await p.screenshot({path:decodeURIComponent(new URL(name+'.png',out).pathname.slice(1))});await p.keyboard.press('h');};
 await button('moon');await wait(()=>airformCheck.inspect().daylight<.03);await snap('广场月夜');
 await button('sun');await wait(()=>airformCheck.inspect().daylight>.97);await snap('暖日');
 await button('star');await wait(()=>airformCheck.inspect().stars===1&&airformCheck.inspect().daylight<.03);
 await p.keyboard.press('Delete');await wait(()=>airformCheck.inspect().daylight>.99);
 await button('lightning');assert.match(await p.locator('#status').textContent(),/没有云/);await p.keyboard.press('q');
 const near=(await button('cloud',-4)).clouds[0],far=(await button('cloud',4)).clouds.at(-1);
 const hit=await button('lightning',4);assert(hit.clouds.find(c=>c.id===far.id).flash>0&&hit.clouds.find(c=>c.id===near.id).flash===0&&hit.audio.played===1);await snap('远云闪电');
 await wait(()=>airformCheck.inspect().arcs===0&&airformCheck.inspect().flash===0);
 const stroke=await p.evaluate(async()=>{
  const a=window.AIRFORM,t=__ctx.THREE,cloud=airformCheck.inspect().clouds.at(-1),point=new t.Vector3(...cloud.position);let response;
  const drawing=a.connectStroke(()=>new Promise(resolve=>{response=resolve}));const capture=a.capture(),token=drawing.begin(capture);
  for(let k=3;k>=0;k--)drawing.append(token,point.clone().add(new t.Vector3(k*.09,k*.06,.0)));
  const done=drawing.end(token);await Promise.resolve();__ctx.playerObj.setPose(-4.67,19.15,0,3);
  response({kind:'lightning'});const result=await done,again=await drawing.end(token);
  const next=drawing.begin(a.capture());for(let i=0;i<4;i++)drawing.append(next,point);const pending=drawing.end(next);await Promise.resolve();a.reset();response({kind:'cloud'});const stale=await pending;drawing.disconnect();
  return {result,again,stale,expected:cloud.id,point:point.toArray(),played:airformCheck.inspect().audio.played};
 });
 assert(stroke.result.cloudId===far.id&&stroke.again.id===stroke.result.id&&stroke.played===2&&stroke.stale.reason==='stale-stroke');
 const picking=await p.evaluate(async()=>{
  const {createEffects}=await import('/src/effects.js');
  const {THREE:T,camera,quality}=__ctx,scene=new T.Scene();
  const effects=createEffects(scene,{reset(){}},()=>{},camera,quality);
  const origin=new T.Vector3(0,5,0),forward=new T.Vector3(0,0,-1);
  const far=effects.apply({kind:'cloud',position:new T.Vector3(0,5,-12)});
  const near=effects.apply({kind:'cloud',position:new T.Vector3(0,5,-8)});
  const roots=scene.getObjectByName('Weather').children.filter(o=>o.children[1]?.material?.colorWrite===false);
  let proxyTests=0;
  for(const root of roots)root.children[1].raycast=()=>{proxyTests++;};
  const hit=effects.pickMovable(origin,forward);
  const miss=effects.pickMovable(origin,forward.clone().negate())===null;
  const destination=new T.Vector3(5,5,-8);
  const moved=hit&&effects.moveMovable(hit,destination)&&hit.position.equals(destination);
  const behind=effects.pickMovable(origin,forward);
  effects.reset();
  const reset=effects.pickMovable(origin,forward)===null;
  const umbrella=effects.apply({kind:'umbrella',position:new T.Vector3(0,2,-8)});
  const canopy=effects.pickMovable(new T.Vector3(.42,8,-8),new T.Vector3(0,-1,0));
  const rim=effects.pickMovable(new T.Vector3(0,2,0),forward);
  const handle=effects.pickMovable(new T.Vector3(0,1.15,0),forward);
  effects.reset();
  return {proxyTests,miss,moved,reset,near:hit?.target.id===near.id&&hit.contact.z>-8,far:behind?.target.id===far.id,
   canopy:canopy?.target.id===umbrella.id&&canopy.contact.y>2.3,
   rim:rim?.target.id===umbrella.id&&rim.contact.z>-7.2,
   handle:handle?.target.id===umbrella.id};
 });
 assert.deepEqual(picking,{proxyTests:0,miss:true,moved:true,reset:true,near:true,far:true,canopy:true,rim:true,handle:true});
 await p.evaluate(()=>__ctx.playerObj.setPose(4.8,-5.9,26,4));
 await button('snow',-8);await button('umbrella');await wait(()=>airformCheck.inspect().hits>=2);await snap('广场雪与伞');
 const canopyNormals=await p.evaluate(()=>{
  const {THREE:T,camera}=__ctx;
  const umbrella=AIRFORM.nearestUmbrella(camera.position,camera.getWorldDirection(new T.Vector3()));
  const {position,normal}=umbrella.root.children[0].geometry.attributes;
  const seen=new Map();let shared=0,maxGap=0,maxLengthError=0;
  for(let i=0;i<position.count;i++){
   const key=new T.Vector3().fromBufferAttribute(position,i).toArray().map(v=>Math.round(v*1e6)).join(',');
   const n=new T.Vector3().fromBufferAttribute(normal,i),other=seen.get(key);
   maxLengthError=Math.max(maxLengthError,Math.abs(n.length()-1));
   if(other){shared++;maxGap=Math.max(maxGap,n.distanceTo(other));}else seen.set(key,n);
  }
  return {shared,maxGap,maxLengthError};
 });
 assert(canopyNormals.shared>0&&canopyNormals.maxGap<1e-6&&canopyNormals.maxLengthError<1e-6,JSON.stringify(canopyNormals));
 const umbrellaGeometry=await p.evaluate(()=>{
  const {THREE:T,camera}=__ctx;
  const umbrella=AIRFORM.nearestUmbrella(camera.position,camera.getWorldDirection(new T.Vector3()));
  const [canopy,rim,...rest]=umbrella.root.children;
  const cPos=canopy.geometry.attributes.position,cIdx=canopy.geometry.index;
  const v0=new T.Vector3(),v1=new T.Vector3(),v2=new T.Vector3(),e1=new T.Vector3(),e2=new T.Vector3();
  let validTris=0,degenTris=0;
  for(let i=0;i<cIdx.count;i+=3){
   v0.fromBufferAttribute(cPos,cIdx.getX(i));v1.fromBufferAttribute(cPos,cIdx.getX(i+1));v2.fromBufferAttribute(cPos,cIdx.getX(i+2));
   e1.subVectors(v1,v0);e2.subVectors(v2,v0);
   if(e1.cross(e2).length()*.5>1e-10)validTris++;else degenTris++;
  }
  const rPos=rim.geometry.attributes.position,rNorm=rim.geometry.attributes.normal;
  const {tubularSegments:rSeg,radialSegments:rRad,closed:rimClosed,path:rimPath}=rim.geometry.parameters;
  let rimSeamPosGap=0,rimSeamNormGap=0;
  for(let j=0;j<=rRad;j++){
   const p0=new T.Vector3().fromBufferAttribute(rPos,j),p1=new T.Vector3().fromBufferAttribute(rPos,rSeg*(rRad+1)+j);
   const n0=new T.Vector3().fromBufferAttribute(rNorm,j),n1=new T.Vector3().fromBufferAttribute(rNorm,rSeg*(rRad+1)+j);
   rimSeamPosGap=Math.max(rimSeamPosGap,p0.distanceTo(p1));
   rimSeamNormGap=Math.max(rimSeamNormGap,n0.distanceTo(n1));
  }
  const countBoundaryEdges=g=>{
   const pos=g.attributes.position,idx=g.index,edges=new Map();
   const key=i=>`${Math.round(pos.getX(i)*1e5)},${Math.round(pos.getY(i)*1e5)},${Math.round(pos.getZ(i)*1e5)}`;
   const add=(a,b)=>{const ka=key(a),kb=key(b);if(ka===kb)return;const k=ka<kb?ka+'|'+kb:kb+'|'+ka;edges.set(k,(edges.get(k)||0)+1);};
   for(let i=0;i<idx.count;i+=3){const a=idx.getX(i),b=idx.getX(i+1),c=idx.getX(i+2);add(a,b);add(b,c);add(c,a);}
   let open=0;for(const c of edges.values())if(c===1)open++;return open;
  };
  let openSolidMeshes=0,minCapDot=1,maxRibExceed=-Infinity,maxRibRadius=0;
  for(const mesh of [rim,...rest]){
   if(countBoundaryEdges(mesh.geometry)>0)openSolidMeshes++;
   const g=mesh.geometry,params=g.parameters;
   if(g.type==='TubeGeometry'&&!params.closed){
    const pos=g.attributes.position,norm=g.attributes.normal,idx=g.index;
    const capStart=params.tubularSegments*params.radialSegments*6;
    for(let i=capStart;i<idx.count;i+=3){
     const ia=idx.getX(i),ib=idx.getX(i+1),ic=idx.getX(i+2);
     v0.fromBufferAttribute(pos,ia);v1.fromBufferAttribute(pos,ib);v2.fromBufferAttribute(pos,ic);
     e1.subVectors(v1,v0);e2.subVectors(v2,v0);
     const fn=e1.cross(e2).normalize(),vn=new T.Vector3().fromBufferAttribute(norm,ia);
     minCapDot=Math.min(minCapDot,fn.dot(vn));
    }
   }
  }
  for(const mesh of [umbrella.root.getObjectByName('ribs')]){
   const pos=mesh.geometry.attributes.position;
   for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),r=Math.hypot(x,z);
    maxRibRadius=Math.max(maxRibRadius,r);
    maxRibExceed=Math.max(maxRibExceed,y-.40*(1-(r/.94)**2));
   }
  }
  return {
   validTris,degenTris,
   canopyCastShadow:canopy.castShadow,canopyReceiveShadow:canopy.receiveShadow,
   rimClosed:!!rimClosed,rimCurveClosed:!!rimPath?.closed,rimSeamPosGap,rimSeamNormGap,
   openSolidMeshes,minCapDot,maxRibExceed,maxRibRadius,
  };
 });
 assert(umbrellaGeometry.validTris===2700&&umbrellaGeometry.degenTris===0,JSON.stringify(umbrellaGeometry));
 assert(umbrellaGeometry.canopyCastShadow&&umbrellaGeometry.canopyReceiveShadow,JSON.stringify(umbrellaGeometry));
 assert(umbrellaGeometry.rimClosed&&umbrellaGeometry.rimCurveClosed&&umbrellaGeometry.rimSeamPosGap<1e-6&&umbrellaGeometry.rimSeamNormGap<1e-6,JSON.stringify(umbrellaGeometry));
 assert(umbrellaGeometry.openSolidMeshes===0&&umbrellaGeometry.minCapDot>1-1e-6,JSON.stringify(umbrellaGeometry));
 assert(umbrellaGeometry.maxRibExceed<0&&umbrellaGeometry.maxRibRadius<=.94,JSON.stringify(umbrellaGeometry));
 await p.locator('#move').click();await p.mouse.move(940,420);for(let i=0;i<10;i++)await p.mouse.wheel(0,120);await p.keyboard.press('Enter');
 await p.waitForTimeout(600);const outside=await p.evaluate(()=>airformCheck.inspect());await p.waitForTimeout(1000);
 assert.equal(await p.evaluate(()=>airformCheck.inspect().hits),outside.hits);
 await p.locator('#move').click();await p.mouse.move(940,420);for(let i=0;i<10;i++)await p.mouse.wheel(0,-120);await p.keyboard.press('Enter');
 await p.waitForFunction(n=>airformCheck.inspect().hits>n,outside.hits,{timeout:10000});
 await p.locator('#reset').click();await button('umbrella');await button('snow',-8);await wait(()=>airformCheck.inspect().hits>=2);
 await p.keyboard.press('Delete');const reset=await p.evaluate(()=>airformCheck.inspect());assert(reset.flakes===0&&reset.clouds.length===0&&reset.stars===0&&!reset.sun&&!reset.moon);
 await wait(()=>airformCheck.inspect().daylight===1);await p.waitForTimeout(300);const restored=await readDay();
 for(const k of ['sun','hemi'])assert(Math.abs(baseline[k]-restored[k])<.003,k);for(const k of ['dir','sky','fog'])for(let j=0;j<3;j++)assert(Math.abs(baseline[k][j]-restored[k][j])<.001,k);
 assert.deepEqual(issues,[]);await writeFile(new URL('结果.json',out),JSON.stringify({issues,shops,actions,stroke,picking,canopyNormals,umbrellaGeometry,reset,outside,baseline,restored},null,2));
 console.log('四店与七按钮、远云、两种雪伞顺序、异步笔迹通过');
}finally{await b.close()}
