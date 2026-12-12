// QA shots of the 镜湖 cabin stair and shore boulders (headless Edge, full frame).
// Usage: node scripts/lake-props-shots.mjs <outDir> [baseUrl]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const out = resolve(process.argv[2] || 'local-output/lake-props');
const base = process.argv[3] || 'http://127.0.0.1:5174';
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
  await page.goto(base + '/lake.html?shot&render=1080&w=1600&h=900');
  // Stop as soon as the page reports an error instead of waiting out the timeout.
  for (let t = 0; ; t += 250) {
    if (issues.length) throw new Error(issues.join('\n'));
    if (await page.evaluate(() => window.__ready || !document.getElementById('fatal')?.hidden)) break;
    if (t > 240000) throw new Error('lake page never became ready');
    await new Promise((r) => setTimeout(r, 250));
  }
  const fatal = await page.evaluate(() => (document.getElementById('fatal')?.hidden ? '' : document.getElementById('fatal').textContent));
  if (fatal) throw new Error(fatal + '\n' + issues.join('\n'));
  await page.evaluate(() => document.getElementById('hud')?.setAttribute('hidden', ''));

  // Views are computed in the page from the live layout: cabin-local stair views, and the shore boulders.
  const views = await page.evaluate(async () => {
    const { CABIN } = await import('/src/lake/layout.js');
    const c = Math.cos(CABIN.rotY), s = Math.sin(CABIN.rotY);
    const floorY = __lake.props.floorY;
    const W = (lx, ly, lz) => [CABIN.x + lx * c + lz * s, floorY + ly, CABIN.z - lx * s + lz * c];
    const v = [];
    // Stair foot sits around local z 5..7, x 1.05; floor is local y 0.
    v.push({ name: 'stair-side', eye: W(4.6, -0.55, 6.6), at: W(1.05, -0.95, 5.0) });
    v.push({ name: 'stair-front', eye: W(2.2, 0.15, 10.5), at: W(1.05, -0.8, 5.0) });
    v.push({ name: 'stair-low', eye: W(-2.4, -1.1, 7.6), at: W(1.05, -0.9, 5.2) });
    // Shore boulders: the biggest near the pier landing and a group along the bank.
    const rocks = [];
    __lake.shore.group.traverse((o) => {
      if (o.name === 'rocks' && o.userData.lod === 'far') rocks.push(...o.userData.rocks);
    });
    // Waterline boulders that stand clear of the water, nearest the pier landing first.
    const h = __lake.terrain.heightAt;
    const big = rocks.filter((r) => r.s > 0.9 && r.y + r.sy * 0.45 > 0.1 && Math.hypot(r.x, r.z) > 48 && Math.hypot(r.x, r.z) < 66)
      .sort((a, b) => Math.hypot(a.x, a.z - 60) - Math.hypot(b.x, b.z - 60));
    const eyeAt = (x, z, up) => [x, Math.max(h(x, z), 0) + up, z];
    for (const [k, r] of big.slice(0, 3).entries()) {
      const out = Math.hypot(r.x, r.z), ux = r.x / out, uz = r.z / out; // unit vector away from the lake centre
      const d = r.s * 1.9 + 0.5;
      v.push({ name: 'rock-close-' + k, eye: eyeAt(r.x + ux * d + uz * 0.5, r.z + uz * d - ux * 0.5, 1.55), at: [r.x, r.y + r.sy * 0.25, r.z] });
      // Arm's length, looking down on it, as a walker standing beside it would.
      const dm = r.s * 1.25 + 0.2;
      v.push({ name: 'rock-macro-' + k, eye: [r.x + ux * dm, r.y + r.sy * 0.6 + 0.85, r.z + uz * dm], at: [r.x - ux * 0.2, r.y + r.sy * 0.2, r.z - uz * 0.2] });
      const m = r.s * 4.5 + 2;
      v.push({ name: 'rock-mid-' + k, eye: eyeAt(r.x + ux * m - uz * 2.2, r.z + uz * m + ux * 2.2, 1.6), at: [r.x, r.y + 0.3, r.z] });
    }
    // A meadow boulder (these grow moss on top).
    const meadow = rocks.filter((r) => r.s > 1.2 && Math.hypot(r.x, r.z) > 66).sort((a, b) => Math.hypot(a.x, a.z - 75) - Math.hypot(b.x, b.z - 75));
    for (const [k, r] of meadow.slice(0, 2).entries()) {
      const out = Math.hypot(r.x, r.z), ux = r.x / out, uz = r.z / out, d = r.s * 2.2 + 0.8;
      v.push({ name: 'rock-meadow-' + k, eye: eyeAt(r.x - ux * d, r.z - uz * d, 1.6), at: [r.x, r.y + r.sy * 0.4, r.z] });
    }
    return v;
  });

  for (const view of views) {
    await page.evaluate(({ eye, at }) => {
      const cam = __ctx.camera;
      cam.position.set(...eye);
      cam.lookAt(...at);
      cam.updateMatrixWorld();
    }, view);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    await page.screenshot({ path: resolve(out, view.name + '.png') });
    console.log('shot', view.name, view.eye.map((n) => n.toFixed(2)).join(','));
  }
} finally {
  await browser.close();
}
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); process.exitCode = 1; }
