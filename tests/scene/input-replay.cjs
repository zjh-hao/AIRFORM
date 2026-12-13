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
    const deadline = performance.now()+20000;
    while (performance.now()<deadline) {
      await new Promise(requestAnimationFrame);
      const t = AIRFORM.getTelemetry();
      const status = document.getElementById('palm-walk').textContent;
      walk ||= status.includes('行走');
      run ||= status.includes('疾跑');
      drew ||= t.gestureState==='Pinching';
      gripped ||= t.gestureState==='Grabbing';
      released ||= gripped && t.gestureState==='Idle' && !crystal.target.held;
      peak = Math.max(peak, Math.abs(yaw-player.yaw));
      if (t.lastRecognition || !t.astraRunning) break;
    }
    const data = AIRFORM.getTelemetry();
    const moved = initial.distanceTo(crystal.position);
    await AIRFORM.stopAstra();
    return {walk, run, drew, gripped, released, moved, distance:start.distanceTo(player.pos),
      yaw:peak, frames:data.frames, tip:data.tipDepthMm, recognition:data.lastRecognition,
      stopped:!AIRFORM.getTelemetry().astraRunning, errors:[...window.__errors]};
  });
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
      report[name].errors.push(...issues);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(JSON.stringify(report));
})().catch(error=>{console.error(error);process.exitCode=1});
