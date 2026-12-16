// Browser half of verify_input.py. Only the camera has been replaced.
const path = require('node:path');
const fromScene = require('node:module').createRequire(path.resolve(__dirname,'../../scene/package.json'));
const {chromium} = fromScene('playwright');
const [port, output] = process.argv.slice(2);

async function exercise(page) {
  return page.evaluate(async () => {
    const player = __ctx.playerObj, camera = __ctx.camera;
    const start = player.pos.clone(), yaw = player.yaw;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    const position = camera.position.clone().addScaledVector(direction, 4);
    airformCheck.apply({kind:'diamond', position, direction, fromSketch:true});
    const crystal = AIRFORM.nearestMovable(camera.position, direction);
    const initial = crystal.position.clone();
    if (!await AIRFORM.startAstra()) throw Error('Cannot start replay');
    let peak=0, walk=false, run=false, drew=false, gripped=false, released=false;
    let grabOrigin, grabView, checkedLock=false, checkedFallback=false, data;
    const deadline = performance.now()+30000;
    while (performance.now()<deadline) {
      await new Promise(requestAnimationFrame);
      const t = AIRFORM.getTelemetry();
      const status = document.getElementById('palm-walk').textContent;
      walk ||= status.includes('行走');
      run ||= status.includes('疾跑');
      drew ||= t.gestureState==='Pinching';
      if (t.gestureState==='Pinching' && t.tipDepthMm===800) {
        if (Math.abs(t.sceneDistanceM-(3.2+210/340*8.8))>.01) throw Error('Incorrect pen-down depth: '+t.sceneDistanceM);
        checkedLock=true;
      }
      if (!gripped && t.gestureState==='Grabbing') {
        grabOrigin=crystal.position.clone();
        grabView=camera.quaternion.clone().invert();
      }
      gripped ||= t.gestureState==='Grabbing';
      released ||= gripped && t.gestureState==='Idle' && !crystal.target.held;
      peak = Math.max(peak, Math.abs(yaw-player.yaw));
      if (t.recognitionCount===1 && !data) data=t;
      if (data && t.pendingStrokeCount && t.tipDepthMm==null && t.smoothDepthMm==null &&
          t.sceneDistanceM===10 && t.depthMode==='rgbd') checkedFallback=true;
      if (t.recognitionCount>=2 || !t.astraRunning) break;
    }
    const after = AIRFORM.getTelemetry();
    if (!checkedFallback || after.recognitionCount!==2 || !after.lastRecognition?.ok ||
        after.lastRecognition.type!=='butterfly') throw Error('Missing-depth drawing failed');
    const moved = initial.distanceTo(crystal.position);
    if (!checkedLock) throw Error('No locked drawing depth observed');
    const delta=crystal.position.clone().sub(grabOrigin).applyQuaternion(grabView);
    if (delta.x<.1 || Math.abs(delta.x+delta.z)>.05*delta.x) throw Error('Unequal X/Z gain: '+delta.toArray());
    await AIRFORM.stopAstra();
    return {walk, run, drew, gripped, released, moved, checkedFallback, drag:delta.toArray(), distance:start.distanceTo(player.pos),
      yaw:peak, frames:data.frames, tip:data.tipDepthMm, recognition:data.lastRecognition,
      stopped:!AIRFORM.getTelemetry().astraRunning, errors:[...window.__errors]};
  });
}

// Use the actual guide and recognition endpoint, then strike the same drifting
// cloud from a much nearer drawing plane in daylight and both night modes.
async function checkSceneEffects(page,style) {
  await page.evaluate(async style => {
    const {examplesFor} = await import('./src/sketch-examples.js');
    const {camera} = __ctx;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    const at = distance => camera.position.clone().addScaledVector(direction,distance);
    const place = (kind,distance,extra) => airformCheck.apply({kind,position:at(distance),direction,...extra});
    airformCheck.reset();
    const [,name,,,lines] = examplesFor(style).find(([kind])=>kind==='tree');
    const tree = await airformCheck.recognizeStrokes(lines.map(s=>s.map(([x,y])=>[x/50-1,1-y/50])));
    if(!tree.ok || tree.shapeType!=='tree' || tree.displayName!==name) throw Error('Tree guide mismatch: '+name);
    const far=place('cloud',25);
    for(const sky of ['sun','moon','star']){
      place(sky,40);
      const deadline=performance.now()+15000;
      while(Math.abs(airformCheck.inspect().daylight-(sky==='sun'?1:0))>.06){
        if(performance.now()>deadline)throw Error('Sky transition timed out: '+sky);
        await new Promise(requestAnimationFrame);
      }
      if(place('lightning',8,{fromSketch:true}).cloudId!==far.id || place('lightning',19).cloudId!==far.id)
        throw Error('Missed aligned cloud under '+sky);
    }
    const near=place('cloud',9);
    if(place('lightning',9).cloudId!==near.id || place('lightning',25).cloudId!==far.id)
      throw Error('Overlapping clouds lost depth selection');
    airformCheck.reset();
    if(place('lightning',19).reason!=='no-cloud')throw Error('Manual lightning needs a cloud');
  },style);
}

// Drive the same ray picker and contact callbacks as the right-hand cursor.
// Advance a separate simulation clock to inspect short animations reliably.
async function checkTouches(page,style) {
  await page.evaluate(async style => {
    const {createEffects}=await import('./src/effects.js');
    const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
    camera.position.y=1.5;
    const fx=createEffects(scene,{state:{value:1},reset(){}},()=>{},camera,{style,snow:10,snowPerField:10});
    fx.audio.toggle();
    const items=['crown','hexagon','hourglass'].map((kind,i)=>{
      const position=new THREE.Vector3((i-1)*2,1.5,-4);
      fx.apply({kind,position});
      return fx.nearestMovable(camera.position,position.sub(camera.position).normalize()).target;
    });
    const halo=scene.getObjectByName('Coronation halo'), frost=scene.getObjectByName('Frost bloom');
    const shards=scene.getObjectByName('Ice shards'), stream=scene.getObjectByName('Falling sand');
    const tick=t=>fx.step(.02,t);
    for(const turn of [0,1]){
      const start=4+turn*2.5;
      tick(start);
      for(const item of items){
        const ray=item.root.position.clone().sub(camera.position).normalize();
        const hit=fx.pickMovable(camera.position,ray);
        if(hit?.target!==item || !fx.touchMovable(hit) || fx.touchMovable(hit))throw Error('Touch or debounce failed');
      }
      tick(start+.001);
      tick(start+.38);
      if(!halo.visible || !frost.visible || !shards.visible || stream.visible)throw Error('Incorrect touch animation');
      tick(start+.83);
      if(Math.abs(stream.parent.rotation.z/Math.PI-turn-1)>.001 || !stream.visible ||
          stream.getWorldPosition(new THREE.Vector3()).y>=items[2].root.position.y)throw Error('Sand flow after flip');
      tick(start+2);
      if(halo.visible || frost.visible || shards.visible)throw Error('Accents did not fade');
    }
    fx.reset();
    if(style==='lake'){
      const position=new THREE.Vector3(0,1,-12);
      fx.apply({kind:'tree',position,fromSketch:true});
      tick(12);
      const aim=new THREE.Vector3(0,6,-12).sub(camera.position).normalize();
      const hit=fx.pickMovable(camera.position,aim);
      if(hit?.target.shapeType!=='tree')throw Error('Cannot pick the upper spruce crown');
      const bounds=new THREE.Box3().setFromObject(hit.target.root,true);
      const size=bounds.getSize(new THREE.Vector3());
      if(Math.abs(bounds.max.y-8.55)>.05 || size.x<3.5 || size.z<3.5)
        throw Error('Summoned spruce no longer matches forest scale: '+size.toArray());
      fx.holdMovable(hit,true);
      fx.moveMovable(hit,new THREE.Vector3(3,5,-12));
      fx.holdMovable(hit,false);
      if(hit.target.anchor.x!==3 || hit.target.anchor.y!==0)throw Error('Moved spruce lost ground contact');
      fx.reset();
    }
  },style);
}

(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=d3d11']});
  const report = {};
  try {
    for(const [name,file] of [['town','index.html'],['lake','lake.html']]) {
      const page = await browser.newPage({viewport:{width:960,height:540}});
      const issues = [];
      page.on('pageerror', e=>issues.push(e.message));
      await page.goto(`http://127.0.0.1:${port}/scene/${file}?input=astra&check&clean&q=medium`,{timeout:90000});
      await page.waitForFunction(()=>window.__ready || !document.getElementById('fatal').hidden,null,{timeout:150000});
      if (!await page.evaluate(()=>!!window.__ready)) throw Error(await page.locator('#fatal').textContent());
      report[name] = await exercise(page);
      await page.screenshot({path:path.join(output,name+'.png')});
      await checkSceneEffects(page,name);
      await checkTouches(page,name);
      report[name].errors.push(...issues);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(JSON.stringify(report));
})().catch(error=>{console.error(error);process.exitCode=1});
