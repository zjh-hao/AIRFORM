import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const out=new URL('../media/美术五版/回归/',import.meta.url);
await mkdir(out,{recursive:true});
const b=await chromium.launch({channel:'msedge',headless:true});
try{const p=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
 await p.goto((process.env.AIRFORM_QA_URL||'http://127.0.0.1:4173')+'/?check&render=1080');await p.waitForFunction(()=>window.__ready,null,{timeout:240000});
 await p.evaluate(()=>{__ctx.playerObj.setPose(2,-2,-38,40);});
 for(const [kind,name] of [['moon','月面'],['sun','太阳日芒']]){
  if(!await p.locator('#gesture-guide').evaluate(el=>el.open))await p.locator('#gesture-guide > summary').click();
  await p.getByRole('button',{name:'绘画与生成物',exact:true}).click();
  if(!await p.locator('#manual-tools').evaluate(el=>el.open))await p.locator('#manual-tools > summary').click();
  await p.locator('#tools [data-kind='+kind+']').click();await p.keyboard.press('Enter');await p.waitForTimeout(4200);
  const vectors=await p.evaluate(()=>{const c=__ctx;return c.scene.getObjectByName('Weather').children.filter(o=>o.visible&&o.isGroup).map(o=>[o.position.toArray(),o.position.clone().project(c.camera).toArray(),o.scale.toArray()])});
  console.log(name,vectors);assert(vectors.some(x=>Math.hypot(...x[1].slice(0,2))<.03));
  await p.keyboard.press('h');await p.screenshot({path:fileURLToPath(new URL(name+'.png',out))});await p.keyboard.press('h');
 }
}finally{await b.close()}
