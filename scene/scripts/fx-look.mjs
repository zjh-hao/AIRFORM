// QA: a look sheet for the 手势百科 effects. One page per scene: a cloud and a sun by day,
// a bolt from that cloud, the magic items up close, then the same by moonlight with stars.
// Each step saves the full frame and close-up crops (headless Edge, live clock).
// Usage: node scripts/fx-look.mjs <outDir> [baseUrl] [scenes=town,lake] [w] [h]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const [outArg = 'fx-look', base = 'http://127.0.0.1:5174', which = 'town,lake', w = '1280', h = '720'] = process.argv.slice(2);
const out = resolve(outArg);
await mkdir(out, { recursive: true });
const PAGES = { town: 'index.html', lake: 'lake.html' };

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push(m.text()); });
  // A bolt lives 0.8 s, less than a screenshot can take: window.__timeScale slows the clock the
  // scenes read from requestAnimationFrame, so the strike can be caught in slow motion.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let real = null, virtual = 0;
    window.__timeScale = 1;
    window.requestAnimationFrame = (cb) => raf((ts) => {
      if (real === null) { real = ts; virtual = ts; }
      virtual += (ts - real) * window.__timeScale; real = ts;
      cb(virtual);
    });
  });
  for (const scene of which.split(',')) {
    await page.goto(`${base}/${PAGES[scene]}?check&clean&render=1080&w=${w}&h=${h}`, { timeout: 180000 });
    await page.waitForFunction(() => window.__ready || !document.getElementById('fatal')?.hidden, null, { timeout: 240000 });
    // Place an effect at [right, up, forward] metres from the camera; returns its screen position.
    const place = (kind, at, extra = {}) => page.evaluate(({ kind, at, extra }) => {
      const T = window.THREE, cam = window.__ctx.camera;
      cam.updateMatrixWorld();
      const f = cam.getWorldDirection(new T.Vector3());
      const right = new T.Vector3().crossVectors(f, new T.Vector3(0, 1, 0)).normalize();
      const up = new T.Vector3().crossVectors(right, f).normalize();
      const p = cam.position.clone().addScaledVector(right, at[0]).addScaledVector(up, at[1]).addScaledVector(f, at[2]);
      const r = window.airformCheck.apply({ kind, position: p, direction: p.clone().sub(cam.position).normalize(), fromSketch: true, ...extra });
      const s = p.clone().project(cam);
      return { ok: r.ok, x: (s.x + 1) / 2 * innerWidth, y: (1 - s.y) / 2 * innerHeight };
    }, { kind, at, extra });
    const shot = async (name, crops = []) => {
      await page.screenshot({ path: resolve(out, `${scene}-${name}.png`) });
      for (const [tag, x, y, cw, ch] of crops) {
        const clip = { x: Math.max(0, Math.min(Number(w) - cw, x - cw / 2)), y: Math.max(0, Math.min(Number(h) - ch, y - ch / 2)), width: cw, height: ch };
        await page.screenshot({ path: resolve(out, `${scene}-${name}-${tag}.png`), clip });
      }
    };
    const wait = (s) => page.waitForTimeout(s * 1000);

    const cloud = await place('cloud', [-3, 2.6, 12]);
    const sun = await place('sun', [4, 3.2, 9]);
    await wait(4);
    await shot('day', [['cloud', cloud.x, cloud.y, 420, 260], ['sun', sun.x, sun.y - 20, 300, 260]]);
    await page.evaluate(() => { window.__timeScale = 0.03; });
    await place('lightning', [-3, 2.6, 12]);
    await wait(1.5);
    await shot('bolt', [['cloud', cloud.x, cloud.y + 60, 420, 380]]);
    await page.evaluate(() => { window.__timeScale = 1; });
    await wait(1);
    const row = [
      await place('flower', [-1.3, -1.1, 4.2]), await place('butterfly', [-0.55, 0.1, 4.2]),
      await place('crown', [1.45, 0.1, 4.2]),
    ];
    await wait(2.5);
    const mid = row.reduce((a, b) => ({ x: a.x + b.x / row.length, y: a.y + b.y / row.length }), { x: 0, y: 0 });
    await shot('magic', [['row', mid.x, mid.y, 760, 400], ...['flower', 'butterfly', 'crown'].map((tag, i) => [tag, row[i].x, row[i].y - (i ? 0 : 50), 300, 260])]);
    const moon = await place('moon', [-4, 3.4, 9]);
    const star1 = await place('star', [2.5, 3.6, 9]), star2 = await place('star', [4.2, 2.6, 9]);
    await wait(scene === 'lake' ? 10 : 6);
    await shot('night', [['sky', (moon.x + star2.x) / 2, (moon.y + star1.y) / 2, 760, 300], ['row', mid.x, mid.y, 760, 400], ['cloud', cloud.x, cloud.y, 420, 260]]);
    console.log('done', scene);
  }
} finally { await browser.close(); }
const real = issues.filter((m) => !/GPU stall|Automatic fallback|DevTools/.test(m));
if (real.length) { console.log('page issues:\n' + real.join('\n')); process.exitCode = 1; }
