// QA: the 手势百科 effects in 樱町 and 镜湖, alone and in the combinations that
// used to clash with each scene's own weather (headless Edge, full frame, live clock).
// Usage: node scripts/fx-shots.mjs <outDir> [baseUrl] [filter] [w] [h]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const [outArg = 'fx-shots', base = 'http://127.0.0.1:5174', filter = '', w = '1280', h = '720'] = process.argv.slice(2);
const out = resolve(outArg);
await mkdir(out, { recursive: true });

// [name, page, setup { weather, freeze }, steps: [kind, [right, up, forward], extra?] | ['wait', s]]
// A bolt lives 0.8 s, so lightning shots freeze the clock (?shot: every frame steps by 0) and catch its first frame.
const WEATHER = { clear: { cloudCover: 0.12, rain: 0, darkness: 0 }, cloudy: { cloudCover: 0.72, rain: 0, darkness: 0.18 }, rain: { cloudCover: 0.92, rain: 0.6, darkness: 0.38 }, storm: { cloudCover: 1, rain: 1, darkness: 0.62 } };
const SHOTS = [
  ['town-sun', 'index.html', {}, [['sun', [0, 3, 8]], ['wait', 4]]],
  ['town-night', 'index.html', {}, [['moon', [-3, 3, 8]], ['star', [3, 3.4, 8]], ['star', [5, 2.2, 8]], ['wait', 5]]],
  ['town-lightning', 'index.html', { freeze: true }, [['cloud', [0, 4, 16]], ['lightning', [0, 4, 16]], ['wait', 0.5]]],
  ['town-snow', 'index.html', {}, [['snow', [0, 0, 9]], ['umbrella', [0, -0.2, 5]], ['wait', 3]]],
  ['town-magic', 'index.html', {}, [['flower', [-1.6, -1, 5]], ['butterfly', [-1, 0, 5]], ['crown', [1.6, 0.2, 5]], ['wait', 2.5]]],
  ['town-crystals', 'index.html', {}, [['cube', [-2.2, 0, 6]], ['diamond', [-0.8, 0.3, 6]], ['smiley', [0.6, 0, 6]], ['letter', [2.1, 0.2, 6], { text: 'A' }], ['wait', 2]]],
  ['town-magic-night', 'index.html', {}, [['moon', [-3, 3, 8]], ['flower', [-1.6, -1, 5]], ['butterfly', [-1, 0, 5]], ['crown', [1.6, 0.2, 5]], ['wait', 5]]],
  ['lake-sun', 'lake.html', {}, [['sun', [0, 2.5, 8]], ['wait', 5]]],
  ['lake-night', 'lake.html', {}, [['moon', [-3, 3, 8]], ['star', [3, 3.4, 8]], ['star', [5, 2.2, 8]], ['wait', 9]]],
  ['lake-lightning', 'lake.html', { freeze: true }, [['cloud', [0, 4, 16]], ['lightning', [0, 4, 16]], ['wait', 0.5]]],
  ['lake-snow', 'lake.html', {}, [['snow', [0, 0, 9]], ['umbrella', [0, -0.2, 5]], ['wait', 3]]],
  ['lake-snow-rain', 'lake.html', { weather: 'rain' }, [['snow', [0, 0, 9]], ['umbrella', [0, -0.2, 5]], ['wait', 3]]],
  ['lake-storm-lightning', 'lake.html', { weather: 'storm', freeze: true }, [['cloud', [0, 4, 16]], ['lightning', [0, 4, 16]], ['wait', 0.5]]],
  ['lake-sun-storm', 'lake.html', { weather: 'storm' }, [['sun', [0, 2.5, 8]], ['wait', 6]]],
  ['lake-magic', 'lake.html', {}, [['flower', [-1.6, -1, 5]], ['butterfly', [-1, 0, 5]], ['crown', [1.6, 0.2, 5]], ['wait', 2.5]]],
  ['lake-crystals', 'lake.html', {}, [['cube', [-2.2, 0, 6]], ['diamond', [-0.8, 0.3, 6]], ['smiley', [0.6, 0, 6]], ['letter', [2.1, 0.2, 6], { text: 'A' }], ['wait', 2]]],
  ['lake-magic-night', 'lake.html', {}, [['moon', [-3, 3, 8]], ['flower', [-1.6, -1, 5]], ['butterfly', [-1, 0, 5]], ['crown', [1.6, 0.2, 5]], ['wait', 9]]],
].filter(([name]) => name.includes(filter));

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
  for (const [name, file, setup, steps] of SHOTS) {
    // Every shot starts from a fresh page so earlier effects and weather never leak into it.
    await page.goto(`${base}/${file}?check&clean&render=1080&w=${w}&h=${h}${setup.freeze ? '&shot' : ''}`, { timeout: 180000 });
    await page.waitForFunction(() => window.__ready || !document.getElementById('fatal')?.hidden, null, { timeout: 240000 });
    await page.evaluate(({ weather, freeze, blend }) => {
      const lake = window.__lake;
      if (!weather || !lake) return;
      lake.setWeather(weather);
      // A frozen clock never blends, so set the weather outright (as lake-view-shot does).
      if (freeze) { Object.assign(lake.weather.blend, blend); lake.update(0.25, 0); Object.assign(lake.weather.blend, blend); lake.weather.lightningFlash = 0; }
    }, { ...setup, blend: WEATHER[setup.weather] });
    if (setup.weather && !setup.freeze) await page.waitForTimeout(5000);
    for (const step of steps) {
      if (step[0] === 'wait') { await page.waitForTimeout(step[1] * 1000); continue; }
      const [kind, at, extra = {}] = step;
      const r = await page.evaluate(({ kind, at, extra }) => {
        const T = window.THREE, cam = window.__ctx.camera;
        cam.updateMatrixWorld();
        const f = cam.getWorldDirection(new T.Vector3());
        const right = new T.Vector3().crossVectors(f, new T.Vector3(0, 1, 0)).normalize();
        const up = new T.Vector3().crossVectors(right, f).normalize();
        const p = cam.position.clone().addScaledVector(right, at[0]).addScaledVector(up, at[1]).addScaledVector(f, at[2]);
        const direction = p.clone().sub(cam.position).normalize();
        return window.airformCheck.apply({ kind, position: p, direction, fromSketch: true, ...extra });
      }, { kind, at, extra });
      if (!r?.ok) issues.push(`${name}: ${kind} → ${JSON.stringify(r)}`);
      // Frozen, the lake would hold the strike's full-sky flash; show it a moment later instead.
      if (setup.freeze && kind === 'lightning') await page.evaluate(() => { if (window.__lake) window.__lake.lights.state.flash = 0.3; });
    }
    const file2 = resolve(out, name + '.png');
    await page.screenshot({ path: file2 });
    console.log('shot', file2);
  }
} finally { await browser.close(); }
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); process.exitCode = 1; }
