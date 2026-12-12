// QA: one or more free camera shots of 镜湖 (headless Edge, full frame).
// Usage: node scripts/lake-view-shot.mjs <out.png> "x,y,z,yawDeg,pitchDeg[,fovDeg]" [tod] [weather] [w] [h] [baseUrl]
import { chromium } from 'playwright';
import { resolve } from 'node:path';
const [outArg, camArg = '0,2.45,46.5,0,3', tod = '0.36', weather = 'clear', w = '1600', h = '900', base = 'http://127.0.0.1:5174', extra = ''] = process.argv.slice(2);
const WEATHER = { clear: { cloudCover: 0.12, rain: 0, darkness: 0 }, cloudy: { cloudCover: 0.72, rain: 0, darkness: 0.18 }, rain: { cloudCover: 0.92, rain: 0.6, darkness: 0.38 }, storm: { cloudCover: 1, rain: 1, darkness: 0.62 } };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
  await page.goto(`${base}/lake.html?shot&render=1080&w=${w}&h=${h}${extra}`, { timeout: 180000 });
  await page.waitForFunction(() => window.__ready || !document.getElementById('fatal')?.hidden, null, { timeout: 240000 });
  if (issues.length) throw new Error(issues.join('\n'));
  await page.evaluate(() => document.getElementById('hud')?.setAttribute('hidden', ''));
  await page.evaluate(({ tod, state, weather }) => {
    __lake.weather.state = state; Object.assign(__lake.weather.blend, weather);
    __lake.setTimeOfDay(tod); __lake.update(0.25, 0); Object.assign(__lake.weather.blend, weather); __lake.weather.lightningFlash = 0; __lake.update(0, 0);
  }, { tod: Number(tod), state: weather, weather: WEATHER[weather] });
  const cams = camArg.split(';');
  for (const [k, c] of cams.entries()) {
    const parts = c.split(','); const [x, , z, yaw, pitch, fov] = parts.map(Number);
    // y may be given as g<metres> (height above the walkable ground).
    const y = parts[1].startsWith('g') ? await page.evaluate(([gx, gz, up]) => __lake.groundAt(gx, gz) + up, [x, z, Number(parts[1].slice(1))]) : Number(parts[1]);
    await page.evaluate(({ x, y, z, yaw, pitch, fov }) => {
      const cam = __ctx.camera, d = Math.PI / 180;
      cam.fov = fov || 58; cam.updateProjectionMatrix();
      cam.position.set(x, y, z);
      cam.lookAt(x - Math.sin(yaw * d) * Math.cos(pitch * d), y + Math.sin(pitch * d), z - Math.cos(yaw * d) * Math.cos(pitch * d));
      cam.updateMatrixWorld();
    }, { x, y, z, yaw, pitch, fov });
    for (let i = 0; i < 3; i++) await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const file = cams.length > 1 ? resolve(outArg.replace(/\.png$/, `-${k}.png`)) : resolve(outArg);
    await page.screenshot({ path: file });
    console.log('shot', file);
  }
} finally { await browser.close(); }
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); process.exitCode = 1; }
