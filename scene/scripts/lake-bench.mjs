// GPU cost of one 镜湖 frame at a few views (headless Edge). Each sample renders
// the full frame (mirror pass + main pass) and waits for the GPU with a
// one-pixel read, so the time is the real cost, not capped by vsync.
// Usage: node scripts/lake-bench.mjs [baseUrl] [w] [h] [pixelRatio]
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://127.0.0.1:5174';
const W = Number(process.argv[3] || 2560), H = Number(process.argv[4] || 1440);
const deg = Math.PI / 180;
const VIEWS = [
  { name: 'pier-north', eye: [0, 2.45, 46.5], yaw: 0, pitch: 3 },
  { name: 'bank-northeast', eye: [-40, 3.2, 52], yaw: -35, pitch: 5 },
  { name: 'meadow-cabin', eye: [-4, 2.4, 78], yaw: 150, pitch: -6 },
  { name: 'forest-north', eye: [6, 6, -96], yaw: 8, pitch: 7 },
  { name: 'grass-low', eye: [-19, 3, 62], yaw: 20, pitch: -14 },
];

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
  await page.goto(`${base}/lake.html?shot&render=1080&w=${W}&h=${H}`);
  await page.waitForFunction(() => window.__ready || !document.getElementById('fatal')?.hidden, null, { timeout: 240000 });
  const gpu = await page.evaluate(() => {
    const gl = __ctx.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  console.log('gpu', gpu, 'buffer', W + 'x' + H);
  const rows = [];
  if (process.argv.includes('--breakdown')) {
    // Cost of each part at the pier view: hide it (or switch it off) and time the frame again.
    const v = VIEWS[0];
    const out = await page.evaluate(async ({ eye, yaw, pitch }) => {
      const cam = __ctx.camera, r = __ctx.renderer, gl = r.getContext(), px = new Uint8Array(4);
      cam.position.set(...eye);
      cam.lookAt(eye[0] - Math.sin(yaw) * Math.cos(pitch), eye[1] + Math.sin(pitch), eye[2] - Math.cos(yaw) * Math.cos(pitch));
      cam.updateMatrixWorld();
      const frame = (t) => { __lake.update(1 / 60, t); __lake.render(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      const time = () => { for (let i = 0; i < 12; i++) frame(10 + i / 60); const ts = []; for (let i = 0; i < 40; i++) { const t0 = performance.now(); frame(11 + i / 60); ts.push(performance.now() - t0); } ts.sort((a, b) => a - b); return ts[20]; };
      const sc = __ctx.scene, L = __lake;
      const find = (n) => { let o = null; sc.traverse((x) => { if (!o && x.name === n) o = x; }); return o; };
      const parts = {
        mirror: [() => { L._mirrorRender = L.water.updateReflection; L.water.updateReflection = () => {}; }, () => { L.water.updateReflection = L._mirrorRender; }],
        shadows: [() => { r.shadowMap.autoUpdate = false; }, () => { r.shadowMap.autoUpdate = true; }],
        terrain: [() => { L.terrain.mesh.visible = false; }, () => { L.terrain.mesh.visible = true; }],
        forest: [() => { L.forest.group.visible = false; }, () => { L.forest.group.visible = true; }],
        groundCover: [() => { find('ground-cover').visible = false; }, () => { find('ground-cover').visible = true; }],
        shoreAll: [() => { L.shore.group.visible = false; }, () => { L.shore.group.visible = true; }],
        mountains: [() => { find('mountains').visible = false; find('mountains-far').visible = false; }, () => { find('mountains').visible = true; find('mountains-far').visible = true; }],
        clouds: [() => { find('cloudLayer').visible = false; }, () => { find('cloudLayer').visible = true; }],
        water: [() => { L.water.mesh.visible = false; }, () => { L.water.mesh.visible = true; }],
        props: [() => { L.props.group.visible = false; }, () => { L.props.group.visible = true; }],
      };
      const res = { all: time() };
      for (const [k, [off, on]] of Object.entries(parts)) { off(); res[k] = res.all - time(); on(); }
      return res;
    }, { eye: v.eye, yaw: v.yaw * deg, pitch: v.pitch * deg });
    for (const [k, ms] of Object.entries(out)) console.log((k === 'all' ? 'frame' : 'saved without ' + k).padEnd(28), ms.toFixed(2), 'ms');
  }
  for (const v of VIEWS) {
    const ms = await page.evaluate(async ({ eye, yaw, pitch }) => {
      const cam = __ctx.camera, r = __ctx.renderer, gl = r.getContext(), px = new Uint8Array(4);
      cam.position.set(...eye);
      cam.lookAt(eye[0] - Math.sin(yaw) * Math.cos(pitch), eye[1] + Math.sin(pitch), eye[2] - Math.cos(yaw) * Math.cos(pitch));
      cam.updateMatrixWorld();
      const frame = (t) => { __lake.update(1 / 60, t); __lake.render(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      for (let i = 0; i < 20; i++) frame(10 + i / 60); // warm up (shader compiles, mips)
      const times = [];
      for (let i = 0; i < 60; i++) { const t0 = performance.now(); frame(11 + i / 60); times.push(performance.now() - t0); }
      times.sort((a, b) => a - b);
      return { median: times[30], p90: times[54] };
    }, { eye: v.eye, yaw: v.yaw * deg, pitch: v.pitch * deg });
    rows.push({ view: v.name, ...ms });
    console.log(v.name.padEnd(16), 'median', ms.median.toFixed(2), 'ms', ' p90', ms.p90.toFixed(2), 'ms', ' ~', Math.round(1000 / ms.median), 'fps');
  }
} finally {
  await browser.close();
}
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); process.exitCode = 1; }
