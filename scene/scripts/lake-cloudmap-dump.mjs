// QA: dump the 镜湖 cloud map channels as PNGs (headless Edge).
// Usage: node scripts/lake-cloudmap-dump.mjs <outDir> [baseUrl]
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const out = resolve(process.argv[2] || 'local-output/lake-cloudmap');
const base = process.argv[3] || 'http://127.0.0.1:5174';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(base + '/lake.html?shot&render=1080&w=800&h=600');
  await page.waitForFunction(() => window.__ready, null, { timeout: 240000 });
  const urls = await page.evaluate(() => {
    const tex = __lake.sky.cloudLayer.uniforms.uCloudMap.value, rt = tex.userData.rt;
    const n = rt.width, px = new Uint8Array(n * n * 4);
    __ctx.renderer.readRenderTargetPixels(rt, 0, 0, n, n, px);
    const hist = new Array(20).fill(0);
    for (let i = 0; i < n * n; i++) hist[Math.min(19, Math.floor(px[i * 4] / 255 * 20))]++;
    const res = { hist: hist.map((h) => (h / (n * n) * 100).toFixed(1)) };
    for (let ch = 0; ch < 4; ch++) {
      const c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d'), img = g.createImageData(n, n);
      for (let i = 0; i < n * n; i++) { const v = px[i * 4 + ch]; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
      g.putImageData(img, 0, 0);
      res['ch' + ch] = c.toDataURL('image/png');
    }
    return res;
  });
  console.log('coverage histogram (% per 0.05 bin):', urls.hist.join(' '));
  for (const k of ['ch0', 'ch1', 'ch2', 'ch3']) await writeFile(resolve(out, k + '.png'), Buffer.from(urls[k].split(',')[1], 'base64'));
} finally { await browser.close(); }
