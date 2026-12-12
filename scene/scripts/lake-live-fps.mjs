// Live frame rate of 镜湖 in the normal frame loop (capped at 70 FPS by the page), headless Edge.
// Usage: node scripts/lake-live-fps.mjs [w] [h] [dpr] [seconds] [baseUrl]
import { chromium } from 'playwright';
const [w = '2560', h = '1440', dpr = '1', secs = '8', base = 'http://127.0.0.1:5174'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: Number(dpr) });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push(m.type() + ': ' + m.text()); });
  await page.goto(base + '/lake.html');
  await page.waitForFunction(() => window.__ready, null, { timeout: 240000 });
  for (const [name, x, z, yaw, pitch] of [['pier', 0, 46.5, 0, 1.5], ['bank', -19, 62, 20, -10], ['forest', 6, -80, 10, -4]]) {
    await page.evaluate(([x, z, yaw, pitch]) => window.__setCam(x, null, z, yaw, pitch), [x, z, yaw, pitch]);
    await page.waitForTimeout(1500);
    const r = await page.evaluate((secs) => new Promise((res) => {
      const ren = __ctx.renderer;
      if (!__lake._wrapped) { const r0 = __lake.render; __lake.render = (dt) => { __lake._frames = (__lake._frames || 0) + 1; r0(dt); }; __lake._wrapped = true; }
      let raf = 0; const t0 = performance.now(); const f0 = __lake._frames || 0;
      (function f(t) { raf++; if (t - t0 < secs * 1000) requestAnimationFrame(f); else {
        const sec = (t - t0) / 1000;
        res({ rendersPerSec: ((__lake._frames || 0) - f0) / sec, rafPerSec: raf / sec, buffer: [ren.domElement.width, ren.domElement.height], tier: __lake.qualityTier() });
      } })(t0);
    }), Number(secs));
    console.log(name.padEnd(7), 'frames/s', r.rendersPerSec.toFixed(1), 'rAF/s', r.rafPerSec.toFixed(1), 'buffer', r.buffer.join('x'), 'tier', r.tier);
  }
} finally { await browser.close(); }
if (issues.length) console.log('page messages:\n' + [...new Set(issues)].join('\n'));
