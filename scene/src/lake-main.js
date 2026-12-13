import { loading } from './loading/screen.js';
// 镜湖绘境 bootstrap: a calm alpine lake (adapted from Luminous Lake, MIT)
// sharing the Sakuramachi player, Astra RGB-D input, sketch magic and weather.
import * as THREE from 'three';
import { wireStation } from './station-input.js';
import { Player } from './station/core/player.js';
import { createLakeWorld, WEATHER_LABELS } from './lake/lake-world.js';
import { createLakeAmbience } from './lake/ambience.js';
import { SPAWN, BOUNDS } from './lake/layout.js';

const params = new URLSearchParams(location.search);
// QA: where the load time goes (ms since navigation): modules fetched, world built, shaders compiled.
const timing = window.__lakeTiming = { modules: Math.round(performance.now()) };
const SHOT = params.has('shot');
const FIXED = SHOT || params.get('render') === '1080';
const $ = (id) => document.getElementById(id);
const isMobile = matchMedia('(pointer: coarse)').matches;

const canvas = $('town');
// With bloom the scene renders into its own 4x MSAA half-float target, so the canvas needs no MSAA of its own.
const BLOOM = !isMobile && !params.has('nobloom');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !BLOOM, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: SHOT });
renderer.outputColorSpace = THREE.SRGBColorSpace;
// QA: ?tm=agx|neutral|aces and ?exp= compare tone curves (default ACES).
const TM = { agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping };
renderer.toneMapping = TM[params.get('tm')] ?? THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = params.has('exp') ? Number(params.get('exp')) : 0.92;
renderer.setClearColor(0x0a1420, 1);

// One scene at a time: going to 樱町 first stops this page (no more drawing) and frees its GPU
// memory, so the town never has to share the machine with the lake.
let leaving = false;
function releaseScene() {
  if (leaving) return;
  leaving = true;
  try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) { /* the context is already gone */ }
}
const worldSwitch = $('world-switch');
worldSwitch?.addEventListener('click', (e) => {
  e.preventDefault();
  const target = new URL(worldSwitch.getAttribute('href').split('?')[0], location.href);
  target.search = location.search;
  releaseScene();
  location.replace(target);
});
worldSwitch?.addEventListener('auxclick', (e) => e.preventDefault()); // no second scene in a new tab
addEventListener('pagehide', releaseScene);
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 1300); // the far range stands ~950 m off
camera.layers.enableAll();

const errors = []; window.__errors = errors;
// Five world-building stages, then lighting and the first render.
const milestones = [6, 15, 37, 48, 57, 70, 92];
let stageIndex = 0;
async function progress(stage) {
  loading.progress(milestones[stageIndex++] ?? 95, stage);
  // Let the browser paint and handle input between the one-time build stages.
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
function loadFailure(e) {
  console.error(e);
  loading.close();
  $('fatal').hidden = false;
  $('fatal').textContent = '湖畔载入失败 · ' + e.message;
}
const world = await createLakeWorld({ renderer, scene, camera, isMobile, bloom: BLOOM, progress })
  .catch(e => { loadFailure(e); throw e; });
timing.world = Math.round(performance.now());
const audio = createLakeAmbience({ nightFactor: world.nightFactor, shoreDistance: world.shoreDistance, windLevel: world.windLevel });
const ctx = { THREE, scene, camera, renderer, audio, physics: world.physics, player: { position: new THREE.Vector3() }, time: 0 };
window.__ctx = ctx; window.__lake = world; window.THREE = THREE;

const player = new Player(camera, canvas, world.physics, BOUNDS);
ctx.playerObj = player;
window.__setCam = (x, y, z, yaw, pitch) => { if (y === null || y === undefined) player.setPose(x, z, yaw, pitch); else player.setPose(x, z, yaw, pitch, y); };

// The shared effects talk about streets and shop lights; the lake has a bank and lanterns.
const WORDING = [['街道逐渐转暖', '湖面逐渐转暖'], ['店灯逐渐亮起', '湖畔灯笼逐渐亮起'], ['店灯亮起', '灯笼亮起']];
const inputs = wireStation(ctx, player, canvas, null, params, {
  lights: world.lights,
  home: SPAWN,
  homeFeedback: '已回到栈桥',
  groundAt: world.groundAt,
  // The lake's sky has its own stars; placed suns, moons and stars sit above the peaks,
  // behind its clouds, and a little brighter to hold up under its filmic tone curve.
  effects: { style: 'lake', water: world.water, starDome: false, skyMinY: 0.28, skyGain: 1.8, skyMaterial: world.skyMaterial },
  rewrite: (s) => WORDING.reduce((t, [a, b]) => t.replace(a, b), String(s)),
});

// Lake weather button: clear → cloudy → rain → storm. Placed snow or a placed sun
// keeps the lake dry: the button then only cycles clear and cloudy.
const weatherBtn = $('lake-weather');
let shownWeather = '';
function showWeather() {
  if (!weatherBtn || shownWeather === world.weather.state) return;
  shownWeather = world.weather.state;
  weatherBtn.textContent = '湖面 · ' + WEATHER_LABELS[shownWeather] + ' · N';
}
function cycleWeather() {
  const fx = inputs.effectsActive();
  const dry = fx.snow || fx.sun;
  const next = world.cycleWeather(dry ? ['clear', 'cloudy'] : undefined);
  showWeather();
  inputs.feedback?.('湖面天气：' + WEATHER_LABELS[next] + (dry ? '（' + (fx.snow ? '雪花' : '太阳') + '在场，湖面暂不下雨）' : ''));
}
if (weatherBtn) weatherBtn.onclick = cycleWeather;
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.target?.closest?.('input,textarea,select')) return;
  if (e.code === 'KeyN') { e.preventDefault(); cycleWeather(); }
});
showWeather();

let pixelRatio = 0;
function resize() {
  const w = FIXED ? Number(params.get('w') || 1920) : innerWidth;
  const h = FIXED ? Number(params.get('h') || 1080) : innerHeight;
  pixelRatio = FIXED ? 1 : Math.min(devicePixelRatio || 1, 1.5, world.pixelRatioCap());
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  inputs.resize(h);
  inputs.resizeOverlay?.(w, h);
}
addEventListener('resize', resize);
resize();

if (params.has('cam')) {
  const v = params.get('cam').split(',').map(Number);
  if (v.length === 4) player.setPose(v[0], v[1], v[2], v[3]); else if (v.length >= 5) player.setPose(v[0], v[2], v[3], v[4], v[1]);
} else player.setPose(SPAWN.x, SPAWN.z, SPAWN.yaw, SPAWN.pitch);
player.enabled = !SHOT;
if (params.has('tod')) world.setTimeOfDay(Number(params.get('tod')));
if (params.has('weather')) { world.setWeather(params.get('weather')); showWeather(); }

const FRAME_INTERVAL_MS = 1000 / 70;
let nextFrameAt = 0, last = 0, simT = 0, frames = 0, metricsStart = 0;
function step(dt) {
  if (!SHOT) {
    const { direction, sprint } = inputs.updateAstraInput(dt);
    player.update(dt, direction, sprint);
  }
  simT += dt;
  ctx.time = simT;
  ctx.player.position.copy(player.pos);
  world.physics.refreshDynamic();
  try { world.update(dt, simT); inputs.step(dt, simT); } catch (e) {
    if (!errors.length) console.error(e);
    errors.push({ module: 'lake', message: String(e?.stack || e) });
  }
  audio.update(camera, dt);
  showWeather();
}
function frame(now) {
  if (leaving) return;
  requestAnimationFrame(frame);
  if (now < nextFrameAt) return;
  nextFrameAt = now + FRAME_INTERVAL_MS - ((now - nextFrameAt) % FRAME_INTERVAL_MS);
  const dt = SHOT || !last ? 0 : Math.min(0.1, (now - last) * 0.001);
  last = now;
  step(dt);
  world.render(dt);
  if (!FIXED) {
    const target = Math.min(devicePixelRatio || 1, 1.5, world.pixelRatioCap());
    if (Math.abs(target - pixelRatio) > 0.01) resize();
  }
  if (params.has('perf')) {
    if (!metricsStart) metricsStart = now; else frames++;
    if (now - metricsStart >= 1000) {
      $('metrics').textContent = Math.round(frames * 1000 / (now - metricsStart)) + ' FPS · ' + world.qualityTier();
      $('metrics').hidden = false;
      frames = 0; metricsStart = now;
    }
  }
}

try {
  await progress('准备光照和倒影');
  // Warm up the simulation so the sky, reflections and wildlife are settled on the first frame.
  for (let i = 0; i < 4; i++) step(i ? 1 / 30 : 0);
  // Both the mirror and bloom draw into linear render targets. Compiling the
  // screen variant here would leave the HDR programs to block the first frame.
  const previous = renderer.getRenderTarget();
  try {
    if (world.bloom) renderer.setRenderTarget(world.bloom.target);
    await renderer.compileAsync(scene, camera);
  } finally {
    renderer.setRenderTarget(previous);
  }
  timing.compiled = Math.round(performance.now());
  await progress('绘制湖面');
  world.render(0);
  timing.firstFrame = Math.round(performance.now());
  await loading.finish();
  requestAnimationFrame(frame);
  let readyFrames = 0;
  (function ready() { if (++readyFrames > 6) window.__ready = true; else requestAnimationFrame(ready); })();
} catch (e) {
  loadFailure(e);
}
