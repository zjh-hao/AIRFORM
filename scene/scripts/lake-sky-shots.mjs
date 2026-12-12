// QA shots of the 镜湖 skyline: far peaks and clouds at a few times of day and weathers
// (headless Edge, full frame).
// Usage: node scripts/lake-sky-shots.mjs <outDir> [baseUrl] [only-substring]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const out = resolve(process.argv[2] || 'local-output/lake-sky');
const base = process.argv[3] || 'http://127.0.0.1:5174';
const only = process.argv[4] || '';
await mkdir(out, { recursive: true });

const deg = Math.PI / 180;
// Eye and a look direction (yaw 0 = north / -Z, yaw 90 = west / -X; pitch up is positive).
const VIEWS = [
  { name: 'pier-north', eye: [0, 2.45, 46.5], yaw: 0, pitch: 3 },
  { name: 'pier-sky', eye: [0, 2.45, 46.5], yaw: 18, pitch: 22 },
  { name: 'bank-northeast', eye: [-40, 3.2, 52], yaw: -35, pitch: 5 },
  { name: 'north-shore-range', eye: [6, 6, -96], yaw: 8, pitch: 7 },
  { name: 'pier-west', eye: [0, 2.45, 46.5], yaw: 80, pitch: 4 },
  { name: 'north-bank-south', eye: [4, 4, -70], yaw: 180, pitch: 4 },
];
const CONDS = [
  { name: 'morning', tod: 0.36, state: 'clear', weather: { cloudCover: 0.12, rain: 0, darkness: 0 } },
  { name: 'noon-cloudy', tod: 0.5, state: 'cloudy', weather: { cloudCover: 0.72, rain: 0, darkness: 0.18 } },
  { name: 'sunset', tod: 0.735, state: 'clear', weather: { cloudCover: 0.12, rain: 0, darkness: 0 } },
  { name: 'storm', tod: 0.45, state: 'storm', weather: { cloudCover: 1, rain: 1, darkness: 0.62 } },
  { name: 'night', tod: 0.93, state: 'cloudy', weather: { cloudCover: 0.72, rain: 0, darkness: 0.18 } },
  { name: 'night-clear', tod: 0.93, state: 'clear', weather: { cloudCover: 0.12, rain: 0, darkness: 0 } },
];
const PLAN = [
  ['morning', ['pier-north', 'pier-sky', 'bank-northeast', 'north-shore-range', 'north-bank-south']],
  ['noon-cloudy', ['pier-north', 'pier-sky']],
  ['sunset', ['pier-west', 'pier-north']],
  ['storm', ['pier-north']],
  ['night', ['pier-north']],
  ['night-clear', ['pier-north']],
];

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
  await page.goto(base + '/lake.html?shot&render=1080&w=1600&h=900');
  for (let t = 0; ; t += 250) {
    if (issues.length) throw new Error(issues.join('\n'));
    if (await page.evaluate(() => window.__ready || !document.getElementById('fatal')?.hidden)) break;
    if (t > 240000) throw new Error('lake page never became ready');
    await new Promise((r) => setTimeout(r, 250));
  }
  const fatal = await page.evaluate(() => (document.getElementById('fatal')?.hidden ? '' : document.getElementById('fatal').textContent));
  if (fatal) throw new Error(fatal + '\n' + issues.join('\n'));
  await page.evaluate(() => document.getElementById('hud')?.setAttribute('hidden', ''));

  for (const [condName, viewNames] of PLAN) {
    const cond = CONDS.find((c) => c.name === condName);
    await page.evaluate(({ tod, state, weather }) => {
      __lake.weather.state = state;
      Object.assign(__lake.weather.blend, weather);
      __lake.setTimeOfDay(tod);
      // Shot mode steps with dt = 0; one real step lets the image-based light re-filter the new sky.
      __lake.update(0.25, 0);
      Object.assign(__lake.weather.blend, weather);
      __lake.weather.lightningFlash = 0;
      __lake.update(0, 0);
    }, cond);
    for (const vn of viewNames) {
      const label = `${condName}-${vn}`;
      if (only && !label.includes(only)) continue;
      const v = VIEWS.find((x) => x.name === vn);
      await page.evaluate(({ eye, yaw, pitch }) => {
        const cam = __ctx.camera;
        cam.position.set(...eye);
        const dir = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
        cam.lookAt(eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]);
        cam.updateMatrixWorld();
      }, { eye: v.eye, yaw: v.yaw * deg, pitch: v.pitch * deg });
      // A few frames so the sky redraw, env refresh and the mirror catch up with the new pose.
      for (let i = 0; i < 3; i++) await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: resolve(out, label + '.png') });
      console.log('shot', label);
    }
  }
} finally {
  await browser.close();
}
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); process.exitCode = 1; }
