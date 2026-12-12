// QA close-ups of the 镜湖 animals (headless Edge, full frame): each deer, fox,
// gull, the raptor, a drake, a hen and a fish, framed from the side and front.
// Usage: node scripts/lake-animal-shots.mjs <outDir> [baseUrl] [tod] [filter]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const out = resolve(process.argv[2] || 'local-output/lake-animals');
const base = process.argv[3] || 'http://127.0.0.1:5174';
const tod = Number(process.argv[4] || 0.36);
const only = process.argv[5] || '';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
  await page.goto(base + '/lake.html?shot&render=1080&w=1600&h=900');
  await page.waitForFunction(() => window.__ready || !document.getElementById('fatal')?.hidden, null, { timeout: 240000 });
  if (issues.length) throw new Error(issues.join('\n'));
  await page.evaluate((tod) => { document.getElementById('hud')?.setAttribute('hidden', ''); __lake.setTimeOfDay(tod); __lake.update(0.25, 0); __lake.update(0, 0); }, tod);
  const views = await page.evaluate(() => {
    const A = __lake.animals.debug, v = [];
    const add = (name, obj, dist, up, side, fov = 30, pitchAt = 0) => {
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3());
      // The animal's own axes: +x forward (local), so look at its flank and its face.
      const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
      const lat = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const dir = lat.clone().multiplyScalar(Math.cos(side)).addScaledVector(fwd, Math.sin(side));
      const eye = c.clone().addScaledVector(dir, dist); eye.y += up;
      v.push({ name, eye: eye.toArray(), at: [c.x, c.y + pitchAt, c.z], fov });
    };
    A.deer.forEach((d, i) => { add('deer' + i + '-side', d.view.group, 3.2, 0.25, 0); add('deer' + i + '-front', d.view.group, 2.6, 0.35, 1.0); });
    A.foxes.forEach((f, i) => { add('fox' + i + '-side', f.view.group, 1.8, 0.2, 0.2); add('fox' + i + '-front', f.view.group, 1.4, 0.25, 1.1); });
    A.birds.forEach((b, i) => { add(b.sim.kind + i + '-side', b.view.group, 2.4, 0.3, 0.3); add(b.sim.kind + i + '-below', b.view.group, 2.6, -1.6, 0.1); });
    A.ducks.slice(0, 3).forEach((d, i) => add('duck' + i, d.view.group, 1.4, 0.45, 0.4));
    A.fish.slice(0, 2).forEach((f, i) => { f.view.group.visible = true; add('fish' + i, f.view.group, 1.0, 0.7, 0.3); });
    return v;
  });
  for (const view of views) {
    if (only && !view.name.includes(only)) continue;
    await page.evaluate(({ eye, at, fov }) => {
      const cam = __ctx.camera;
      cam.fov = fov; cam.updateProjectionMatrix();
      cam.position.set(...eye); cam.lookAt(...at); cam.updateMatrixWorld();
    }, view);
    for (let i = 0; i < 3; i++) await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: resolve(out, view.name + '.png') });
    console.log('shot', view.name);
  }
} finally { await browser.close(); }
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); process.exitCode = 1; }
