// Bootstrap: renderer, sky, context, module build, batching, main loop, HUD.
import * as THREE from 'three';
import * as L from './station/world/layout.js';
import {wireStation,florist} from './station-input.js';
import { createContext } from './station/core/ctx.js';
import { createRenderPipeline } from './station/core/renderer.js';
import { createSky } from './station/core/sky.js';
import { Player } from './station/core/player.js';
import { batchStatic } from './station/core/batch.js';
import { batchStatic as batchStatic2 } from './station/core/batch2.js';
import { createAudio } from './station/core/audio.js';

export const MODULES = [
  'environment', 'street', 'poles', 'railway', 'station', 'plaza', 'shopsA', 'shopsB', 'houses',
  'sakura', 'trains', 'crossing', 'props', 'vehicles', 'characters', 'petals',
];

const params = new URLSearchParams(location.search);
const SHOT = params.has('shot');

const $ = (id) => document.getElementById(id);

const isTouch = matchMedia('(pointer: coarse)').matches;
const QUALITY = {
  high: { name: 'high', pixelRatio: Math.min(devicePixelRatio, 1.5), msaa: 4, shadowMap: 4096, shadowSize: 75, petals: 1.0 },
  medium: { name: 'medium', pixelRatio: Math.min(devicePixelRatio, 1.0), msaa: 4, shadowMap: 2048, shadowSize: 60, petals: 0.6 },
  low: { name: 'low', pixelRatio: Math.min(devicePixelRatio, 0.75), msaa: 0, shadowMap: 2048, shadowSize: 45, petals: 0.35 },
};
let qName = params.get('q') || (() => { try { return localStorage.getItem('sakura.q'); } catch (e) { return null; } })() || (isTouch ? 'medium' : 'high');
if (!QUALITY[qName]) qName = 'high';
const quality = { ...QUALITY[qName] };
if (SHOT || params.get('render')==='1080') { quality.pixelRatio = 1; }

// ------------------------------------------------------------------ renderer & scene
const canvas = $('town');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: SHOT });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 2500);
const sunDir = new THREE.Vector3(...L.SUN_DIR).normalize();
const sky = createSky(scene, sunDir, quality);
const pipeline = createRenderPipeline(renderer, quality);
const audio = createAudio();
const ctx = createContext({ scene, camera, renderer, audio, quality, sunDir });
ctx.sky = sky;
window.__ctx = ctx; window.THREE = THREE;

// One scene at a time: going to 镜湖 first stops this page (no more loading or drawing) and
// frees its GPU memory, so the lake never has to share the machine with a half-built town.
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

let inputs;
function resize() {
  const fixed=SHOT||params.get('render')==='1080';
  const w=fixed?Number(params.get('w')||1920):innerWidth,h=fixed?Number(params.get('h')||1080):innerHeight;
  renderer.setSize(w,h,false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  pipeline.setSize(w, h, quality.pixelRatio);
  ctx.wires.setResolution(pipeline.size.x, pipeline.size.y);
  inputs?.resize(h);
  inputs?.resizeOverlay?.(w, h);
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ fonts
async function loadFonts() {
  if (!document.fonts || !document.fonts.load) return;
  const faces = ['700 32px "Noto Sans JP"', '400 32px "Noto Sans JP"', '900 32px "Noto Sans JP"', '700 32px "Noto Serif JP"',
    '700 32px "Zen Maru Gothic"', '400 32px "Yusei Magic"', '400 32px "Yuji Syuku"'];
  const jp = '桜ヶ丘駅さくらがおかSakuragaoka和菓子花屋書店喫茶止まれ';
  await Promise.race([Promise.all(faces.map(f => document.fonts.load(f, jp).catch(() => null))), new Promise(r => setTimeout(r, 6000))]);
}

// ------------------------------------------------------------------ build
const errors = []; window.__errors = errors;
const stats = { modules: {} }; window.__stats = stats;
function setProgress(frac, label) {
  const bar = $('bar'); if (bar) bar.style.transform = `scaleX(${frac})`;
  const lab = $('loadlabel'); if (lab) lab.textContent = '正在载入樱丘站街区 · '+Math.round(frac*100)+'%';
}
const LABELS = {
  environment: '地形と河川敷', street: '商店街の道', poles: '電柱と電線', railway: '線路と架線', station: '駅舎とホーム', plaza: '駅前広場',
  shopsA: 'コンビニ・喫茶・花屋・書店', shopsB: '和菓子・よろず屋・ラーメン・自転車店', houses: '住宅街', sakura: '桜並木', trains: '電車',
  crossing: '踏切', props: '自販機と小物', vehicles: '自転車と車', characters: '町の人々', petals: '花びら',
};

async function build() {
  await loadFonts();
  const list = MODULES;
  let i = 0;
  for (const name of list) {
    if (leaving) return;
    setProgress(i / (list.length + 1), `${LABELS[name] || name} を準備中…`);
    await new Promise(r => setTimeout(r, 0));
    const t0 = performance.now();
    try {
      const mod = await import(`./station/world/${name}.js`);
      const before = ctx.staticRoot.children.length + ctx.dynamicRoot.children.length;
      if (typeof mod.build !== 'function') throw new Error('module has no build(ctx) export');
      await mod.build(ctx);
      stats.modules[name] = { ms: Math.round(performance.now() - t0), objects: ctx.staticRoot.children.length + ctx.dynamicRoot.children.length - before };
    } catch (e) {
      console.error(`[module ${name}]`, e);
      errors.push({ module: name, message: String(e && e.stack || e) });
    }
    i++;
  }
  setProgress(list.length / (list.length + 1), '仕上げ中…');
  await new Promise(r => setTimeout(r, 0));
  if (leaving) return;
  const wm = ctx.wires.build(); if (wm) { scene.add(wm); ctx.wires.setResolution(pipeline.size.x, pipeline.size.y); }
  const b = params.get('batch') === '1' ? batchStatic(ctx.staticRoot) : batchStatic2(ctx.staticRoot, { mat: ctx.mat });
  stats.batch = b;
  try { renderer.compile(scene, camera); } catch (e) { console.warn(e); }
  setProgress(1, '');
}

// ------------------------------------------------------------------ player / camera
const player = new Player(camera, canvas, ctx.physics, {x0:-22,x1:29,z0:-27,z1:61});
ctx.playerObj = player;
function parseCam(s) {
  const v = s.split(',').map(Number);
  if (v.length === 4) player.setPose(v[0], v[1], v[2], v[3]);
  else if (v.length >= 5) player.setPose(v[0], v[2], v[3], v[4], v[1]);
}
window.__setCam = (x, y, z, yaw, pitch) => { if (y === null || y === undefined) player.setPose(x, z, yaw, pitch); else player.setPose(x, z, yaw, pitch, y); };

// ------------------------------------------------------------------ simulation
let simT = params.has('t') ? Number(params.get('t')) : 14; // default: a train is about to reach the crossing
function stepUpdates(dt, t) {
  ctx.time = t; ctx.shared.uTime.value = t;
  ctx.shared.uGust.value = 0.5 + 0.28 * Math.sin(t * 0.37) + 0.14 * Math.sin(t * 1.13 + 1.7) + 0.08 * Math.sin(t * 2.9 + 0.4);
  ctx.player.position.copy(player.pos);
  for (const fn of ctx._updates) { try { fn(dt, t); } catch (e) { if (!fn.__err) { fn.__err = 1; console.error('update error', e); errors.push({ module: 'update', message: String(e && e.stack || e) }); } } }
}
window.__sim = (target) => { let t = 0; const dt = 1 / 30; while (t < target) { stepUpdates(dt, t); t += dt; } simT = target; stepUpdates(0, simT); };


const FRAME_INTERVAL_MS = 1000 / 70;
let nextFrameAt = 0;
let last=0,frames=0,metricsStart=0,lastShadow=-Infinity;
const shadowEye=new THREE.Vector3(),shadowLook=new THREE.Vector3(),look=new THREE.Vector3();
function frame(now){
  if(leaving)return;
  requestAnimationFrame(frame);
  if (now < nextFrameAt) return;
  // Keep the target cadence across refresh ticks and skip missed slots after a stall.
  nextFrameAt = now + FRAME_INTERVAL_MS - ((now - nextFrameAt) % FRAME_INTERVAL_MS);
  const dt=SHOT||!last?0:Math.min(.1,(now-last)*.001);last=now;
  if(!SHOT){
    const {direction,sprint}=inputs.updateAstraInput(dt);
    player.update(dt,direction,sprint);
  }
  simT+=dt;ctx.physics.refreshDynamic();stepUpdates(dt,simT);
  inputs.step(dt,simT);audio.update(camera,dt);camera.getWorldDirection(look);
  // Keep the light-space projection paired with its shadow texture between refreshes.
  const shadowMs=1000/30;
  const shadowDue=now-lastShadow>=shadowMs || camera.position.distanceToSquared(shadowEye)>1 || look.dot(shadowLook)<.98;
  if(shadowDue){lastShadow=now;shadowEye.copy(camera.position);shadowLook.copy(look);}
  sky.update(simT,camera,shadowDue);
  renderer.info.reset();pipeline.render(scene,camera,sunDir,simT,shadowDue);
  stats.calls=renderer.info.render.calls;stats.triangles=renderer.info.render.triangles;
  if (params.has('perf')) {
    if (!metricsStart) metricsStart = now;
    else frames++;
    const elapsedMs = now - metricsStart;
    if (elapsedMs >= 1000) {
      $('metrics').textContent = Math.round(frames * 1000 / elapsedMs) + ' FPS · ' + pipeline.size.x + '×' + pipeline.size.y;
      $('metrics').hidden = false;
      frames = 0;
      metricsStart = now;
    }
  }
}
async function start(){
  await build();if(leaving)return;if(errors.length)throw Error(errors.map(e=>e.module+': '+e.message).join('\n'));
  inputs=wireStation(ctx,player,canvas,pipeline,params);inputs.resize(canvas.height);
  if(params.has('cam'))parseCam(params.get('cam'));else player.setPose(florist.x,florist.z,florist.yaw,florist.pitch);
  player.enabled=!SHOT;
  if(simT>0)window.__sim(simT);else stepUpdates(0,0);
  $('loadlabel').hidden=true;requestAnimationFrame(frame);
  let count=0;function ready(){if(++count>6)window.__ready=true;else requestAnimationFrame(ready);}requestAnimationFrame(ready);
}
start().catch(e=>{console.error(e);$('loadlabel').hidden=true;$('fatal').hidden=false;$('fatal').textContent='街区载入失败 · '+e.message;});
