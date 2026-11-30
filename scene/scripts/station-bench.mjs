import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const out=new URL('../media/美术五版/',import.meta.url);await mkdir(out,{recursive:true});
const sample=process.argv.includes('--sample'),seconds=sample?8:61,headless=process.argv.includes('--headless');
const b=await chromium.launch({channel:'msedge',headless,args:['--force-device-scale-factor=1','--disable-renderer-backgrounding','--disable-background-timer-throttling','--window-size=1960,1160']});
try{
 const p=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1}),issues=[],rows=[];p.on('pageerror',e=>issues.push(e.message));
 await p.goto((process.env.AIRFORM_QA_URL||'http://127.0.0.1:4173')+'/?check&render=1080&q=high',{timeout:120000});
 await p.waitForFunction(()=>window.__ready,null,{timeout:240000});await p.bringToFront();
 for(const label of ['商业街步行','广场树下仰视','落花与雪伞并行']){
  await p.evaluate(label=>{
   const a=airformCheck,player=__ctx.playerObj;a.reset();player.keys.clear();player.vel.set(0,0,0);player.fly=false;
   if(label==='商业街步行'){player.setPose(1.1,34,2,4);player.keys.add('KeyW');}
   else if(label==='广场树下仰视')player.setPose(.8,-10.9,49,48);
   else{player.setPose(4.8,-5.9,28,4);for(const [kind,y] of [['snow',3.7],['umbrella',1.85]])a.apply({kind,position:{x:1.9,y,z:-10.7}});}
  },label);
  await p.waitForTimeout(6000);
  const row=await p.evaluate(({label,seconds})=>new Promise(resolve=>{
   const c=__ctx,pl=c.playerObj,gl=c.renderer.getContext(),samples=[],gaps=[];let start,last,next=0,leg=0;
   const stage=t=>{if(start===undefined){start=last=t;requestAnimationFrame(stage);return;}gaps.push(t-last);last=t;const s=(t-start)/1000;
    if(label==='商业街步行'&&Math.floor(s/6)!==leg){leg=Math.floor(s/6);pl.yaw=leg%2?Math.PI:0;}
    if(label==='落花与雪伞并行'){const u=airformCheck.inspect().umbrellas[0];airformCheck.moveUmbrella(u.id,1.9+Math.sin(s*.38)*4.3,1.85,-10.7);}
    if(s>=next){next+=1;samples.push({t:s,calls:__stats.calls,tris:__stats.triangles,position:pl.pos.toArray(),visible:document.visibilityState});}
    if(s<seconds){requestAnimationFrame(stage);return;}
    pl.keys.clear();const sorted=[...gaps].sort((a,b)=>a-b);
    resolve({label,seconds:s,frames:gaps.length,fps:gaps.length/s,p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1),over33:gaps.filter(n=>n>33.3).length,gaps,samples,quality:c.quality,petals:c.services.petals.counts,effects:airformCheck.inspect(),buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)});
   };requestAnimationFrame(stage);
  }),{label,seconds});
  assert.deepEqual(row.buffer,[1920,1080]);assert(row.petals.fall>0);if(label==='落花与雪伞并行')assert(row.effects.hits>0);
  rows.push(row);console.log(label,row.fps,row.p95,row.over33,row.max);
  const name=sample?'优化前短测':headless?'1080p无头':'1080p可见窗口';await writeFile(new URL(name+'.json',out),JSON.stringify({headless,browser:b.version(),warmupSeconds:6,issues,rows},null,1));
 }
 assert.deepEqual(issues,[]);
}finally{await b.close()}
