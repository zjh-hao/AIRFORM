// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Procedural animal meshes driven by the pure sim modules.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/rng.js';
import { clamp01 } from '../sim/controls.js';
import { DeerSim, FoxSim, BirdSim, DuckSim, FishSim, FireflySim } from '../sim/animals.js';
import { waveHeight } from '../sim/waves.js';
import { makeGlowTexture } from './textures.js';
import { buildDeer, buildFish } from './creatures.js';
import { buildFox, buildBird, buildDuck, coatMaterial } from './fauna.js';
import { islandDist } from '../layout.js';

const DUCK_ORDER = [2, 5, 0, 1, 3, 4]; // leaders before the drakes that follow them

/** Pose a bird from its sim: position, heading, pitch, bank and the two wing joints. */
function poseBird(b) {
  const { sim, view } = b;
  view.group.position.set(sim.x, sim.y, sim.z);
  view.group.rotation.set(sim.bank, -sim.heading, sim.pitch);
  for (const w of view.wings) {
    // + = up for both wings: the +z wing rotates negatively about the body axis.
    w.shoulder.rotation.x = -w.side * sim.wing;
    w.wrist.rotation.x = -w.side * sim.wrist;
    w.wrist.rotation.y = -w.side * sim.fold; // sweep the hand back
  }
  view.body.position.y = -Math.sin(sim.flapPhase) * 0.012 * sim.flapAmt; // body rides the beat
}

// ------------------------------------------------------------------ fish ---

// ------------------------------------------------------------- fireflies ---
const FIREFLY_CAP = 180;

function buildFireflies() {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(FIREFLY_CAP * 3);
  const col = new Float32Array(FIREFLY_CAP * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: makeGlowTexture('rgba(255,236,170,1)', 'rgba(255,200,90,0.4)'),
    size: 1.6, // big enough to read as warm sparks from the orbit camera
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  return { points, pos, col };
}

// --------------------------------------------------------------- splashes ---
// AIRFORM: a soft ripple drawn on a card (two concentric swells with blurred
// edges) replaces the hard-edged polygon rings.
let rippleTex = null;
function rippleTexture() {
  if (rippleTex) return rippleTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const r = Math.hypot(x - 127.5, y - 127.5) / 128;
    const ring = (at, w) => Math.exp(-(((r - at) / w) ** 2));
    const a = Math.min(1, ring(0.8, 0.07) + ring(0.58, 0.05) * 0.55 + ring(0.38, 0.04) * 0.25) * (r < 1 ? 1 : 0);
    const k = (y * 256 + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
    img.data[k + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  rippleTex = new THREE.CanvasTexture(c);
  return rippleTex;
}
const rippleGeo = new THREE.PlaneGeometry(1.2, 1.2);
function buildSplashPool() {
  const pool = [];
  const group = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xdff2ff, map: rippleTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(rippleGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.renderOrder = 3; // above the transparent water surface
    ring.visible = false;
    group.add(ring);
    pool.push({ ring, t: 1 });
  }
  return { group, pool };
}

// AIRFORM: the builders assemble animals from many small parts; bake() then
// merges the parts under every joint into one vertex-coloured mesh, so a deer
// costs about a dozen draw calls instead of forty.
const bakedMat = coatMaterial();

function bake(node) {
  const meshes = node.children.filter((c) => c.isMesh && !c.userData.noBake);
  if (meshes.length) {
    const rot = new THREE.Matrix3(), v = new THREE.Vector3();
    const geos = meshes.map((m) => {
      m.updateMatrix();
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
      const vc = g.attributes.color, fd = g.attributes.furDir;
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      const c = m.material.color, n = g.attributes.position.count, col = new Float32Array(n * 3), fur = new Float32Array(n * 3);
      rot.setFromMatrix4(m.matrix);
      for (let i = 0; i < n; i++) {
        col[i * 3] = c.r * (vc ? vc.getX(i) : 1); col[i * 3 + 1] = c.g * (vc ? vc.getY(i) : 1); col[i * 3 + 2] = c.b * (vc ? vc.getZ(i) : 1);
        if (fd) {
          v.fromBufferAttribute(fd, i);
          const len = v.length();
          if (len > 1e-6) v.applyMatrix3(rot).setLength(len).toArray(fur, i * 3);
        }
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('furDir', new THREE.BufferAttribute(fur, 3));
      return g;
    });
    for (const m of meshes) node.remove(m);
    const merged = new THREE.Mesh(mergeGeometries(geos), bakedMat);
    merged.castShadow = true;
    node.add(merged);
  }
  for (const c of node.children) if (!c.isMesh) bake(c);
  return node;
}

// Gaits as phase offsets for the legs [front +z, front -z, hind +z, hind -z]: the
// four-beat walk (each hind foot a quarter cycle ahead of the fore on its side),
// the trot (diagonal pairs) and the rotary gallop (fores together, then hinds).
const WALK = [0, Math.PI, Math.PI / 2, Math.PI * 1.5];
const TROT = [0, Math.PI, Math.PI, 0];
const GALLOP = [0, 0.4, Math.PI * 0.9, Math.PI * 0.9 + 0.4];
const mixGait = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ease = (x) => x * x * (3 - 2 * x);

/** Leg cycle: each leg swings by its gait offset; knees fold on the forward swing. */
function stride(legs, phase, swing, offs) {
  legs.forEach((l, li) => {
    const p = phase + offs[li];
    const baseHip = l.hind ? -0.12 : 0, baseKnee = l.hind ? 0.24 : 0;
    l.hip.rotation.z = baseHip + Math.sin(p) * swing;
    // Front knees bend backwards (negative), hocks forwards, mostly while the foot is lifted.
    const lift = Math.max(0, Math.cos(p)) * swing * 1.3;
    l.knee.rotation.z = baseKnee + (l.hind ? lift : -lift);
  });
}

// A V of ripples drawn once and laid on the water behind each swimming duck.
let wakeTex = null;
function wakeTexture() {
  if (wakeTex) return wakeTex;
  const W = 128, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const along = y / H; // 0 at the duck, 1 three metres astern
    const across = Math.abs((x + 0.5) / W - 0.5) * 2; // 0 on the track, 1 at the edge
    const arm = along * 0.62 + 0.03; // the arms spread at about 19 degrees
    const onArm = Math.exp(-(((across - arm) / (0.05 + along * 0.1)) ** 2));
    const crest = 0.5 + 0.5 * Math.sin((along * 1.1 + across * 0.6) * 60);
    const track = Math.exp(-((across / (0.05 + along * 0.12)) ** 2)) * 0.35 * (1 - along);
    const a = Math.min(1, (onArm * (0.35 + 0.65 * crest) + track) * Math.exp(-along * 2.6) * Math.min(1, along * 14));
    const k = (y * W + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
    img.data[k + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  wakeTex = new THREE.CanvasTexture(c);
  return wakeTex;
}

// =================================================================== view ===
export function createAnimalsView({ heightAt, seed = 909, avoid = () => false, blocked = () => false, birdKeepOut = [] }) {
  const rng = new Rng(seed);

  const shoreSpot = (rMin, rMax, hMin, hMax) => {
    for (let i = 0; i < 60; i++) {
      const a = rng.float(0, Math.PI * 2);
      const r = rng.float(rMin, rMax);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const h = heightAt(x, z);
      if (h > hMin && h < hMax && !avoid(x, z) && !blocked(x, z)) return { x, z };
    }
    return { x: 0, z: -rMax }; // far north bank, always dry
  };

  // AIRFORM: land animals keep to their band of dry bank. Waypoints are picked
  // a short way along the shore from where the animal stands (never across
  // the water), and every step is checked against canStand.
  const landWalker = (sim, rMin, rMax, hMin, hMax) => {
    sim.canStand = (x, z) => {
      const h = heightAt(x, z);
      return h > hMin && h < hMax + 1.5 && !avoid(x, z) && !blocked(x, z) && Math.hypot(x, z) < rMax + 6;
    };
    sim.pickWaypoint = (s) => {
      const a0 = Math.atan2(s.z, s.x), r0 = Math.hypot(s.x, s.z);
      for (let i = 0; i < 40; i++) {
        const a = a0 + rng.float(-0.4, 0.4);
        const r = Math.min(rMax, Math.max(rMin, r0 + rng.float(-9, 9)));
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const h = heightAt(x, z);
        if (h > hMin && h < hMax && !avoid(x, z) && !blocked(x, z)) return { x, z };
      }
      // Nothing open nearby: step back up the bank.
      return { x: Math.cos(a0) * (r0 + 4), z: Math.sin(a0) * (r0 + 4) };
    };
    return sim;
  };

  const group = new THREE.Group();
  group.name = 'animals';

  // Deer
  const deer = [];
  for (let i = 0; i < 4; i++) {
    const sim = landWalker(new DeerSim(rng, shoreSpot(60, 80, 0.45, 4.5)), 58, 86, 0.45, 4.5);
    const view = buildDeer(i % 2 === 0, i + 1);
    group.add(bake(view.group));
    deer.push({ sim, view, look: 0, flick: 0, flickT: rng.float(2, 8) });
  }

  // Foxes
  const foxes = [];
  for (let i = 0; i < 3; i++) {
    const sim = landWalker(new FoxSim(rng, shoreSpot(64, 100, 0.8, 7)), 62, 105, 0.8, 7);
    const view = buildFox(7 + i);
    group.add(bake(view.group));
    foxes.push({ sim, view, sit: 1, gallop: 0 });
  }

  // Birds: three gulls over the water and one raptor soaring high above.
  const birdRng = new Rng(seed + 501);
  const birds = ['gull', 'gull', 'gull', 'raptor'].map((kind, i) => {
    const sim = new BirdSim(birdRng, i, { kind, lakeR: 36, keepOut: birdKeepOut });
    const view = buildBird(kind);
    group.add(bake(view.group));
    return { sim, view };
  });

  // Ducks
  const ducks = [];
  for (let i = 0; i < 6; i++) {
    for (let k = 0; k < 5; k++) rng.float(); // (what the old circling sim drew: later placements keep their places)
    const sim = new DuckSim(new Rng(seed + 900 + i * 13), i);
    // Open water only: deep enough, clear of the pier and the islet's shelf.
    sim.canSwim = (x, z) => heightAt(x, z) < -0.45 && !(Math.abs(x) < 4.2 && z > 34) && islandDist(x, z) > 1.7;
    const view = buildDuck(i % 3 !== 2, 11 + i); // pairs: two drakes to every hen
    bake(view.group);
    const wake = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.2), new THREE.MeshBasicMaterial({ color: 0xe4f2fa, map: wakeTexture(), transparent: true, opacity: 0.2, depthWrite: false }));
    wake.geometry.rotateX(-Math.PI / 2);
    wake.geometry.rotateY(-Math.PI / 2); // texture's duck end toward +x (the bow)
    wake.geometry.translate(-1.45, 0, 0);
    wake.renderOrder = 3; // above the transparent water surface
    group.add(view.group, wake);
    ducks.push({ sim, view, wake, dip: 0, dipT: rng.float(6, 20) });
  }

  // Drakes start in station behind their hen.
  ducks.forEach((d, i) => {
    if (i % 3 === 2) return;
    const L = ducks[i - (i % 3) + 2]?.sim;
    if (!L) return;
    const side = i % 3 === 0 ? -1 : 1, ch = Math.cos(L.heading), sh = Math.sin(L.heading);
    d.sim.x = L.x - ch * 1.15 - sh * 0.5 * side;
    d.sim.z = L.z - sh * 1.15 + ch * 0.5 * side;
    d.sim.heading = L.heading;
  });

  // Fish + splashes
  const fish = [];
  for (let i = 0; i < 8; i++) {
    const sim = new FishSim(rng);
    const view = buildFish(i % 2 === 1, i + 3); // trout, with a koi or two among them
    view.group.visible = false;
    group.add(view.group);
    fish.push({ sim, view });
  }
  const splashes = buildSplashPool();
  group.add(splashes.group);

  // A faint ripple ring tracks each cruising fish so the surface reads alive
  // even between jumps — expanding/contracting softly right above the fish.
  const fishRipples = [];
  for (let i = 0; i < fish.length; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe6f6ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    mat.map = rippleTexture();
    const ring = new THREE.Mesh(rippleGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 3; // above the transparent water surface
    ring.visible = false;
    group.add(ring);
    fishRipples.push(ring);
  }

  // Fireflies
  const ffAnchors = [];
  for (let i = 0; i < 30; i++) ffAnchors.push(shoreSpot(52, 82, 0.2, 6));
  const fireflySim = new FireflySim(rng, ffAnchors, FIREFLY_CAP);
  const ffView = buildFireflies();
  group.add(ffView.points);
  const ffBuffer = new Float32Array(FIREFLY_CAP * 4);

  let alertTimer = 14;

  const api = {
    group,
    fireflyPoints: ffView.points,
    /** QA: the animals and their sims (read only). */
    debug: { deer, foxes, birds, ducks, fish },
    update(dt, time, { density, calmness, wind, fireflyVis, fireflyCap }) {
      // Deer
      const deerActive = Math.round(2 + clamp01(density) * 2);
      deer.forEach((d, i) => {
        d.view.group.visible = i < deerActive;
        if (!d.view.group.visible) return;
        d.sim.update(dt);
        const { x, z } = d.sim;
        const walk = Math.min(1, d.sim.speed / 1.35);
        // The barrel dips twice a stride as each pair of legs passes under it, and rocks a little.
        d.view.group.position.set(x, heightAt(x, z) - (0.5 - 0.5 * Math.cos(d.sim.legPhase * 2)) * 0.02 * walk, z);
        d.view.group.rotation.set(0, -d.sim.heading, Math.sin(d.sim.legPhase * 2 + 0.6) * 0.012 * walk);
        stride(d.view.legs, d.sim.legPhase, Math.min(1, d.sim.speed) * 0.5, WALK);
        // Idle deer look about; the head nods with the walk.
        const lookTo = d.sim.state === 'idle' || d.sim.state === 'alert' ? Math.sin(time * 0.31 + i * 2.3) * 0.5 : 0;
        d.look += (lookTo - d.look) * Math.min(1, dt * 1.6);
        d.view.neckG.rotation.z = -d.sim.headDown * 1.85 + d.sim.alertness * 0.15 + Math.sin(d.sim.legPhase * 2) * 0.05 * walk;
        d.view.neckG.rotation.y = d.look * (1 - d.sim.headDown);
        d.view.headG.rotation.z = -d.sim.headDown * 0.55 + Math.sin(time * 1.7 + i) * 0.03 * d.sim.headDown - Math.sin(d.sim.legPhase * 2) * 0.03 * walk;
        // Tail: a flick now and then at the flies; raised white flag when alarmed.
        d.flickT -= dt;
        if (d.flickT <= 0) { d.flick = 1; d.flickT = rng.float(2.5, 9); }
        d.flick = Math.max(0, d.flick - dt * 2.2);
        d.view.tail.rotation.z = -d.sim.alertness * 1.45 - Math.sin(d.flick * Math.PI) * 0.45;
        d.view.tail.rotation.x = Math.sin(d.flick * Math.PI * 3) * 0.35 * d.flick;
      });

      // Periodic startle keeps the herd lively
      alertTimer -= dt;
      if (alertTimer <= 0 && deerActive > 0) {
        alertTimer = 12 + (time % 7);
        deer[Math.floor((time * 7) % deerActive)].sim.disturb();
      }

      // Foxes
      const foxActive = Math.round(1 + clamp01(density) * 2);
      foxes.forEach((f, i) => {
        f.view.group.visible = i < foxActive;
        if (!f.view.group.visible) return;
        f.sim.update(dt);
        const { x, z } = f.sim;
        const run = Math.min(1, f.sim.speed / 3);
        f.sit += ((f.sim.state === 'rest' && f.sim.speed < 0.2 ? 1 : 0) - f.sit) * Math.min(1, dt * 2.2);
        f.gallop += ((f.sim.state === 'dash' ? 1 : 0) - f.gallop) * Math.min(1, dt * 3);
        const sit = ease(f.sit), gal = ease(f.gallop);
        // Trot: level back, quick light steps. Gallop: the spine rocks, fores then hinds.
        const bob = (0.5 - 0.5 * Math.cos(f.sim.legPhase * (gal > 0.5 ? 1 : 2))) * (0.012 + gal * 0.03) * run;
        f.view.group.position.set(x, heightAt(x, z) + bob - sit * 0.075, z);
        f.view.group.rotation.set(0, -f.sim.heading, sit * 0.42 + Math.sin(f.sim.legPhase) * 0.07 * gal * run);
        stride(f.view.legs, f.sim.legPhase, run * (0.55 + gal * 0.25), mixGait(TROT, GALLOP, gal));
        if (sit > 0.001) {
          // Sitting: forelegs upright under the chest, haunches folded on the ground.
          for (const l of f.view.legs) {
            if (l.hind) { l.hip.rotation.z += (0.63 - l.hip.rotation.z) * sit; l.knee.rotation.z += (-2.07 - l.knee.rotation.z) * sit; }
            else { l.hip.rotation.z += (-0.42 - l.hip.rotation.z) * sit; l.knee.rotation.z += (0 - l.knee.rotation.z) * sit; }
          }
        }
        f.view.tail.rotation.y = Math.sin(f.sim.tailWag) * 0.25 * (1 - sit * 0.7);
        f.view.tail.rotation.z = (0.38 - run * 0.3 - gal * 0.1) * (1 - sit) - 0.5 * sit;
        f.view.head.rotation.z = -0.05 * (1 - sit) + sit * (-0.42 + Math.sin(time * 0.6 + i) * 0.08) + Math.sin(f.sim.legPhase * 2) * 0.03 * run * (1 - gal);
        f.view.head.rotation.y = sit * Math.sin(time * 0.27 + i * 1.9) * 0.5;
      });

      // Birds: two or three gulls depending on the wildlife level, plus the raptor.
      const gullsActive = density < 0.3 ? 2 : 3;
      birds.forEach((b, i) => {
        b.view.group.visible = b.sim.kind === 'raptor' || i < gullsActive;
        if (!b.view.group.visible) return;
        b.sim.update(dt);
        poseBird(b);
      });

      // Ducks: hens (every third) lead, the two drakes before each follow her, one to each side.
      const duckActive = Math.round(3 + clamp01(density) * 3);
      ducks.forEach((d, i) => {
        const lead = i % 3 === 2 ? -1 : i - (i % 3) + 2;
        d.sim.leader = lead >= 0 && lead < duckActive ? ducks[lead].sim : null;
        d.sim.slot = i % 3 === 0 ? -1 : 1;
      });
      for (const i of DUCK_ORDER) {
        const d = ducks[i];
        if (i < duckActive) d.sim.update(dt, time, calmness, wind);
      }
      // Ducks give each other a little room.
      for (let a = 0; a < duckActive; a++) for (let b = a + 1; b < duckActive; b++) {
        const A = ducks[a].sim, B = ducks[b].sim, dx = B.x - A.x, dz = B.z - A.z, dd = Math.hypot(dx, dz);
        if (dd > 1e-3 && dd < 0.65) { const push = (0.65 - dd) * 0.5 / dd; A.x -= dx * push; A.z -= dz * push; B.x += dx * push; B.z += dz * push; }
      }
      ducks.forEach((d, i) => {
        d.view.group.visible = i < duckActive;
        d.wake.visible = false;
        if (!d.view.group.visible) return;
        // Now and then a duck dabbles: tips forward, bill under, tail up, then rights itself.
        d.dipT -= dt;
        if (d.dipT <= 0) { d.dip = 1; d.dipT = rng.float(12, 30); }
        d.dip = Math.max(0, d.dip - dt / 2.6);
        const tip = Math.sin(d.dip * Math.PI) ** 0.6;
        d.view.group.position.set(d.sim.x, d.sim.y - 0.1, d.sim.z); // body rides low in the water
        d.view.group.rotation.set(0, -d.sim.heading, Math.sin(time * 1.3 + i * 2.1) * 0.04 - tip * 0.8);
        d.wake.visible = true;
        d.wake.position.set(d.sim.x, d.sim.y + 0.01, d.sim.z);
        d.wake.rotation.y = -d.sim.heading;
        d.wake.material.opacity = 0.2 * clamp01(d.sim.speed / 0.4) * (1 - tip * 0.6); // no wake while it drifts
      });

      // Fish + splash rings
      const fishActive = Math.round(4 + clamp01(density) * 4);
      fish.forEach((f, i) => {
        // Fish stay visible while swimming — the transparent water shows them
        // gliding under the surface — and arc out of it on jumps.
        f.view.group.visible = i < fishActive;
        const ripple = fishRipples[i];
        if (i < fishActive) {
          f.sim.update(dt);
          if (f.sim.splash) api._spawnSplash(f.sim.splash.x, f.sim.splash.z);
          f.view.group.position.set(f.sim.x, f.sim.y, f.sim.z);
          f.view.group.rotation.y = -f.sim.heading;
          f.view.group.rotation.z = f.sim.state === 'jump' ? Math.cos(f.sim.jumpT * Math.PI) * 0.9 : 0;
          if (f.sim.state === 'swim') {
            const pulse = 0.5 + 0.5 * Math.sin(time * 2.1 + i * 1.7);
            ripple.visible = true;
            ripple.position.set(f.sim.x, waveHeight(f.sim.x, f.sim.z, time, calmness, wind) + 0.05, f.sim.z);
            ripple.scale.setScalar(0.9 + pulse * 1.1);
            ripple.material.opacity = 0.08 + pulse * 0.09;
          } else {
            ripple.visible = false;
          }
        } else {
          ripple.visible = false;
        }
      });
      for (const s of splashes.pool) {
        if (s.t >= 1) continue;
        s.t = Math.min(1, s.t + dt / 0.9);
        const k = s.t;
        s.ring.scale.setScalar(1 + k * 4.5);
        s.ring.material.opacity = 0.65 * (1 - k);
        s.ring.visible = k < 1;
      }

      // Fireflies
      const active = fireflySim.update(dt, time, density * clamp01(fireflyVis), ffBuffer);
      const show = fireflyVis > 0.03 && active > 0;
      ffView.points.visible = show;
      if (show) {
        const cap = Math.min(fireflyCap, FIREFLY_CAP);
        for (let i = 0; i < FIREFLY_CAP; i++) {
          const o = i * 4;
          const on = i < cap ? ffBuffer[o + 3] * fireflyVis : 0;
          ffView.pos[i * 3] = ffBuffer[o];
          ffView.pos[i * 3 + 1] = on > 0 ? ffBuffer[o + 1] : -50;
          ffView.pos[i * 3 + 2] = ffBuffer[o + 2];
          // HDR-ish vertex colors (>1) push a bloom-like glow via additive blending
          ffView.col[i * 3] = on * 1.6;
          ffView.col[i * 3 + 1] = on * 1.3;
          ffView.col[i * 3 + 2] = on * 0.62;
        }
        ffView.points.geometry.attributes.position.needsUpdate = true;
        ffView.points.geometry.attributes.color.needsUpdate = true;
      }
    },

    _spawnSplash(x, z) {
      const s = splashes.pool.find((p) => p.t >= 1);
      if (!s) return;
      s.t = 0;
      s.ring.position.set(x, 0.06, z);
      s.ring.visible = true;
    }
  };
  return api;
}
