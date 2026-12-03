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
  await p.locator('#gesture-guide > summary').click();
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
 await p.evaluate(()=>__ctx.playerObj.setPose(4.8,-5.9,26,4));
 await button('snow',-8);await button('umbrella');await wait(()=>airformCheck.inspect().hits>=2);await snap('广场雪与伞');
 await p.locator('#move').click();await p.mouse.move(940,420);for(let i=0;i<10;i++)await p.mouse.wheel(0,120);await p.keyboard.press('Enter');
 await p.waitForTimeout(600);const outside=await p.evaluate(()=>airformCheck.inspect());await p.waitForTimeout(1000);
 assert.equal(await p.evaluate(()=>airformCheck.inspect().hits),outside.hits);
 await p.locator('#move').click();await p.mouse.move(940,420);for(let i=0;i<10;i++)await p.mouse.wheel(0,-120);await p.keyboard.press('Enter');
 await p.waitForFunction(n=>airformCheck.inspect().hits>n,outside.hits,{timeout:10000});
 await p.locator('#reset').click();await button('umbrella');await button('snow',-8);await wait(()=>airformCheck.inspect().hits>=2);
 await p.keyboard.press('Delete');const reset=await p.evaluate(()=>airformCheck.inspect());assert(reset.flakes===0&&reset.clouds.length===0&&reset.stars===0&&!reset.sun&&!reset.moon);
 await wait(()=>airformCheck.inspect().daylight===1);await p.waitForTimeout(300);const restored=await readDay();
 for(const k of ['sun','hemi'])assert(Math.abs(baseline[k]-restored[k])<.003,k);for(const k of ['dir','sky','fog'])for(let j=0;j<3;j++)assert(Math.abs(baseline[k][j]-restored[k][j])<.001,k);
 assert.deepEqual(issues,[]);await writeFile(new URL('结果.json',out),JSON.stringify({issues,shops,actions,stroke,reset,outside,baseline,restored},null,2));
 console.log('四店与七按钮、远云、两种雪伞顺序、异步笔迹通过');
}finally{await b.close()}
