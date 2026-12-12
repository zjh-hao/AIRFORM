// 镜湖 ground cover and shoreline detail: weathered boulders and pebbles along
// the waterline, wind-swayed meadow grass, wildflowers and ferns, reed beds in
// the shallows, lily pads riding the waves, fallen logs and stumps.
// Everything is instanced; grass is split into spatial chunks so the camera
// frustum can skip what is behind the walker.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng, ValueNoise } from '../sim/rng.js';
import { clamp01 } from '../sim/controls.js';
import { LAKE_WAVE_GLSL } from './water.js';
import { logUv, timberMaterials } from './timber.js';
import { boulderGeometry, boulderMaterial, placedBoulder } from './boulder.js';
import { makeFernTexture } from './foliage.js';
import { createGrassField } from './grassField.js';
import { CABIN, FIREPIT, ISLAND, islandDist, islandPoint, pathDistance } from '../layout.js';

const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// --------------------------------------------------------------- sway shader
// Displacement is applied after the instance transform, in world space (the
// meshes sit at the origin), so blades sway together whatever their rotation.
const SWAY = {
  // Ground plants: bend grows with height above the instance's root. Near the
  // edge of their draw distance they sink smoothly into the turf instead of popping.
  grass: (k, far) => `
  float growD = length(swayIP.xz - cameraPosition.xz);
  mvPosition.xyz = swayIP + (mvPosition.xyz - swayIP) * (1.0 - smoothstep(${(far - 14).toFixed(1)}, ${far.toFixed(1)}, growD));
  float swayH = max(mvPosition.y - swayIP.y, 0.0);
  float swayPh = uTime * 1.9 + swayIP.x * 0.31 + swayIP.z * 0.23;
  float swayGust = 0.55 + 0.45 * sin(uTime * 0.37 + swayIP.x * 0.05 - swayIP.z * 0.04);
  vec2 swayV = vec2(sin(swayPh) + 0.35 * sin(swayPh * 2.3 + 1.1), cos(swayPh * 0.8 + 0.6) * 0.6);
  mvPosition.xz += swayV * (0.08 + uWind * 0.32) * swayGust * swayH * swayH * ${k.toFixed(3)};`,
  // Reeds are rooted in the lakebed but only the part above the water moves.
  reed: (k) => `
  float swayH = max(mvPosition.y, 0.0);
  float swayPh = uTime * 1.3 + swayIP.x * 0.21 + swayIP.z * 0.17;
  float swayGust = 0.6 + 0.4 * sin(uTime * 0.29 + swayIP.x * 0.04);
  vec2 swayV = vec2(sin(swayPh) + 0.3 * sin(swayPh * 2.7), cos(swayPh * 0.7 + 0.4) * 0.5);
  mvPosition.xz += swayV * (0.06 + uWind * 0.3) * swayGust * swayH * swayH * ${k.toFixed(3)};`,
  // Floating leaves follow the lake's wave field.
  wave: () => `
  mvPosition.y += lakeWave(swayIP.x, swayIP.z);`,
};

function addSway(material, uniforms, mode, k = 1, far = 60) {
  const body = SWAY[mode](k, far);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\n' + (mode === 'wave' ? LAKE_WAVE_GLSL : ''))
      .replace('#include <project_vertex>', `
  vec4 mvPosition = vec4( transformed, 1.0 );
  vec3 swayIP = vec3(0.0);
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  swayIP = instanceMatrix[3].xyz;
#endif
${body}
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`);
    // Thin leaves are lit like the ground they grow from on both faces;
    // three.js would otherwise flip the normal and darken every back face.
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
  float faceDirection = 1.0;
  vec3 normal = normalize( vNormal );
  vec3 nonPerturbedNormal = normal;`);
  };
  material.customProgramCacheKey = () => 'lake-sway-' + mode + k + '-' + far;
  return material;
}

// ---------------------------------------------------------------- geometry
function finish(positions, colors, normals, indices) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (normals) g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (indices) g.setIndex(indices);
  if (!normals) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * A tuft of fine, curved blades: narrow at the base, tapering to a point,
 * bowing outward under their own weight. Each blade darkens toward its foot
 * (the turf shades it) and a few are dry and straw-coloured. Normals lean up
 * so blades shade like the turf they grow from.
 */
function grassClump(rng, blades = 16) {
  const P = [], C = [], N = [], I = [];
  const T = [0, 0.38, 0.72];
  for (let b = 0; b < blades; b++) {
    const a = rng.float(0, Math.PI * 2), off = Math.sqrt(rng.float()) * 0.15;
    const bx = Math.cos(a) * off, bz = Math.sin(a) * off;
    const face = rng.float(0, Math.PI * 2), w = rng.float(0.008, 0.017);
    const h = rng.chance(0.15) ? rng.float(0.45, 0.66) : rng.float(0.16, 0.42);
    const bend = rng.float(0.12, 0.5) * h, bd = a + rng.float(-0.8, 0.8);
    const lx = Math.cos(bd) * bend, lz = Math.sin(bd) * bend;
    const px = Math.cos(face) * w, pz = Math.sin(face) * w;
    const nx = -Math.sin(face) * 0.35, nz = Math.cos(face) * 0.35, nl = Math.hypot(nx, 1, nz);
    const dry = rng.chance(0.14);
    const tint = rng.float(0.85, 1.12);
    const col = (t) => {
      const k = (0.28 + 0.82 * Math.pow(t, 0.8)) * tint;
      return dry ? [k * 1.35, k * 1.2, k * 0.62] : [k, k * 1.02, k * 0.92];
    };
    const base = P.length / 3;
    for (const t of T) {
      const ww = 1 - t * 0.55;
      const cx = bx + lx * t * t, cy = h * t * (1 - 0.18 * t * bend / h), cz = bz + lz * t * t;
      P.push(cx - px * ww, cy, cz - pz * ww, cx + px * ww, cy, cz + pz * ww);
      C.push(...col(t), ...col(t));
      N.push(nx / nl, 1 / nl, nz / nl, nx / nl, 1 / nl, nz / nl);
    }
    P.push(bx + lx, h * (1 - 0.18 * bend / h), bz + lz);
    C.push(...col(1));
    N.push(nx / nl, 1 / nl, nz / nl);
    I.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 5, base + 2, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  return finish(P, C, N, I);
}

/** Fern: fronds arching out from the crown, each a tapered strip with a midrib fold. */
function fernGeometry(rng) {
  // Eight to ten fronds arching up and out from the crown; each is a card
  // carrying the frond texture (u across, v from base to tip), lying roughly
  // flat to the sky like real fern fronds.
  const P = [], C = [], N = [], U = [], I = [];
  const fronds = rng.int(8, 11), SEG = 7;
  const tan = new THREE.Vector3(), side = new THREE.Vector3(), nrm = new THREE.Vector3(), prev = new THREE.Vector3(), cur = new THREE.Vector3();
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng.float(-0.25, 0.25);
    const L = rng.float(0.55, 0.95), up = rng.float(0.85, 1.2), hw = 0.17 * L;
    const ca = Math.cos(a), sa = Math.sin(a);
    side.set(-sa, 0, ca);
    const at = (t, out) => {
      const r = L * (0.28 * t + 0.52 * t * t), y = L * up * (1.0 * t - 0.72 * t * t) + 0.02;
      return out.set(ca * r, y, sa * r);
    };
    const base = P.length / 3;
    for (let s2 = 0; s2 <= SEG; s2++) {
      const t = s2 / SEG;
      at(t, cur);
      at(Math.min(1, t + 0.02), prev);
      tan.subVectors(prev, cur).normalize();
      nrm.crossVectors(side, tan).normalize();
      if (nrm.y < 0) nrm.negate();
      nrm.lerp(new THREE.Vector3(0, 1, 0), 0.4).normalize();
      const droop = t * t * 0.04; // the frond's edges curl down a little
      P.push(cur.x - side.x * hw, cur.y - droop, cur.z - side.z * hw, cur.x + side.x * hw, cur.y - droop, cur.z + side.z * hw);
      const lum = 0.6 + 0.5 * t;
      C.push(lum, lum, lum, lum, lum, lum);
      N.push(nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z);
      U.push(0, t, 1, t);
      if (s2) { const k = base + s2 * 2; I.push(k - 2, k - 1, k + 1, k - 2, k + 1, k); }
    }
  }
  const g = finish(P, C, N, I);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}

/** Small six-petal wildflower head, slightly cupped. */
function flowerGeometry() {
  const P = [0, 0.3, 0], C = [0.95, 0.82, 0.3], N = [0, 1, 0], I = [];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = i % 2 ? 0.028 : 0.075;
    P.push(Math.cos(a) * r, 0.3 + (i % 2 ? 0.0 : 0.018), Math.sin(a) * r);
    C.push(1, 1, 1);
    N.push(0, 1, 0);
  }
  for (let i = 0; i < n; i++) I.push(0, 1 + i, 1 + ((i + 1) % n));
  // stem
  const s = P.length / 3;
  P.push(-0.006, 0, 0, 0.006, 0, 0, 0, 0.3, 0);
  C.push(0.18, 0.3, 0.1, 0.18, 0.3, 0.1, 0.25, 0.4, 0.12);
  N.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  I.push(s, s + 1, s + 2);
  return finish(P, C, N, I);
}

/** Reed blade, one unit tall (scaled per instance), rooted at y = 0. */
/**
 * A clump of cattail leaves: long flat straps rising from one base, each
 * twisting a little and arching outward near the tip. Pale where they leave
 * the water, green along the blade, some tips browning; a few leaves dry.
 * Height is 1 (the instance scales it to the water depth plus its reach).
 */
function reedGeometry(rng = new Rng(77)) {
  const P = [], C = [], N = [], I = [];
  const SEG = 8;
  for (let l = 0; l < 6; l++) {
    const a = (l / 6) * Math.PI * 2 + rng.float(-0.5, 0.5);
    const bx = Math.cos(a) * rng.float(0, 0.04), bz = Math.sin(a) * rng.float(0, 0.04);
    const h = rng.float(0.72, 1.0), bend = rng.float(0.06, 0.34), w = rng.float(0.011, 0.018);
    const twist = rng.float(-1.3, 1.3), face = a + Math.PI / 2 + rng.float(-0.5, 0.5);
    const dry = rng.chance(0.14), browning = rng.float(0, 0.6);
    const base = P.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG;
      const ww = w * (1 - Math.pow(t, 2.4)) + 0.001;
      const cx = bx + Math.cos(a) * bend * t * t, cz = bz + Math.sin(a) * bend * t * t;
      const cy = h * t - bend * 0.3 * t * t * t;
      const ang = face + twist * t;
      const px = Math.cos(ang) * ww, pz = Math.sin(ang) * ww;
      P.push(cx - px, cy, cz - pz, cx + px, cy, cz + pz);
      const lum = 0.55 + 0.6 * Math.min(1, t * 1.7);
      const tip = smooth(0.7, 1, t) * (dry ? 1 : browning);
      const col = dry ? [lum * 1.7, lum * 1.35, lum * 0.65] : [lum * (1 + tip * 0.9), lum * (1 - tip * 0.15), lum * (1 - tip * 0.5)];
      C.push(...col, ...col);
      const nx = -Math.sin(ang) * 0.55, nz = Math.cos(ang) * 0.55, nl = Math.hypot(nx, 0.85, nz);
      N.push(nx / nl, 0.85 / nl, nz / nl, nx / nl, 0.85 / nl, nz / nl);
      if (s) { const k = base + s * 2; I.push(k - 2, k - 1, k + 1, k - 2, k + 1, k); }
    }
  }
  return finish(P, C, N, I);
}

/** Cattail flower spike: a velvety brown head of real size with the thin pale spike above it. */
function cattailHeadGeometry() {
  const rng = new Rng(91);
  const colourise = (g, fn) => {
    const p = g.attributes.position, c = [];
    for (let i = 0; i < p.count; i++) c.push(...fn(p.getX(i), p.getY(i), p.getZ(i)));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    return g;
  };
  const brown = () => { const k = rng.float(0.85, 1.12); return [0.2 * k, 0.12 * k, 0.07 * k]; };
  const body = colourise(new THREE.CylinderGeometry(0.02, 0.022, 0.17, 14, 6), brown);
  body.translate(0, 0.085, 0);
  const top = colourise(new THREE.SphereGeometry(0.02, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), brown);
  top.scale(1, 0.7, 1); top.translate(0, 0.17, 0);
  const bottom = colourise(new THREE.SphereGeometry(0.022, 14, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), brown);
  bottom.scale(1, 0.6, 1);
  const spike = colourise(new THREE.CylinderGeometry(0.0022, 0.0035, 0.14, 5), () => [0.55, 0.47, 0.32]);
  spike.translate(0, 0.17 + 0.07, 0);
  return mergeGeometries([body, top, bottom, spike]);
}

/** Lily pad with its notch, a hair above the water. */
function padGeometry() {
  const g = new THREE.CircleGeometry(0.42, 14, 0.3, Math.PI * 2 - 0.42);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, colors = [];
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    p.setY(i, 0.035 + r * 0.04); // the rim curls up a little
    const k = 0.85 + r * 0.45;
    colors.push(k, k, k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** Water-lily blossom: two rings of pointed petals around a golden centre. */
function lilyGeometry() {
  const P = [], C = [], N = [], I = [];
  const ring = (count, len, tilt, y0, phase) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + phase, w = 0.4 / count * Math.PI;
      const b = P.length / 3;
      P.push(Math.cos(a - w) * 0.03, y0, Math.sin(a - w) * 0.03, Math.cos(a + w) * 0.03, y0, Math.sin(a + w) * 0.03,
        Math.cos(a) * len * Math.cos(tilt), y0 + len * Math.sin(tilt), Math.sin(a) * len * Math.cos(tilt));
      C.push(0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 1, 1, 1);
      N.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      I.push(b, b + 1, b + 2);
    }
  };
  ring(8, 0.16, 0.35, 0.06, 0);
  ring(7, 0.12, 0.85, 0.07, 0.4);
  const c = P.length / 3;
  P.push(0, 0.1, 0, 0.03, 0.07, 0, -0.015, 0.07, 0.026, -0.015, 0.07, -0.026);
  C.push(1.2, 0.85, 0.2, 1.1, 0.75, 0.15, 1.1, 0.75, 0.15, 1.1, 0.75, 0.15);
  N.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  I.push(c, c + 2, c + 1, c, c + 3, c + 2, c, c + 1, c + 3);
  return finish(P, C, N, I);
}

// ---------------------------------------------------------------- builder
export function createShore({ heightAt, shoreRadius, meadowAt = null, avoid = () => false, waveUniforms, seed = 6161 }) {
  const rng = new Rng(seed);
  const noise = new ValueNoise(seed + 7, 64);
  const group = new THREE.Group();
  group.name = 'shore-detail';
  // Ground cover and floating leaves are left out of the lake's mirror image.
  const ground = new THREE.Group(), floating = new THREE.Group();
  ground.name = 'ground-cover';
  floating.name = 'floating-leaves';
  group.add(ground, floating);
  const colliders = [];
  const uniforms = { uTime: { value: 0 }, uWind: { value: 0.4 } };
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  const slopeAt = (x, z) => Math.abs(heightAt(x + 0.8, z) - heightAt(x - 0.8, z)) / 1.6 + Math.abs(heightAt(x, z + 0.8) - heightAt(x, z - 0.8)) / 1.6;
  const nearPier = (x, z) => Math.abs(x) < 3.4 && z > 36 && z < 64;
  const cabinFootprint = (x, z) => Math.hypot(x - CABIN.x, z - CABIN.z) < 5.6;
  const clearGround = (x, z) => nearPier(x, z) || cabinFootprint(x, z) || pathDistance(x, z, 1.05) < 1.05 || Math.hypot(x - FIREPIT.x, z - FIREPIT.z) < 2.9;

  /** Fill instanced meshes from a list of {x,y,z,rotY,sx,sy,sz,color} records. */
  function instanced(geo, mat, items, { cast = false, receive = true, name, parent = group } = {}) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.rotY || 0, it.rz || 0);
      dummy.scale.set(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (it.color) mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.computeBoundingSphere();
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  /** Split items into square cells so each chunk is frustum-culled on its own,
   *  and hidden entirely once it is further than `far` metres from the walker. */
  const fading = [];
  function chunked(geo, mat, items, cell, opts, far = 60) {
    const cells = new Map();
    for (const it of items) {
      const key = Math.floor(it.x / cell) + ',' + Math.floor(it.z / cell);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(it);
    }
    for (const list of cells.values()) {
      const mesh = instanced(geo, mat, list, opts);
      if (mesh) fading.push({ mesh, x: mesh.boundingSphere.center.x, z: mesh.boundingSphere.center.z, reach: far + mesh.boundingSphere.radius });
    }
  }

  // ------------------------------------------------------------ rocks
  // Placement (and the rng sequence the rest of the bank depends on) is
  // unchanged; the boulders are baked into one mesh per cell, in two levels of detail.
  const ROCK_SEEDS = [11, 23, 37, 41, 59];
  const rockList = [];
  const hash01 = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
  const addRock = (x, z, s, sink = 0.16, flat = 1, mossy = 0) => {
    const h = heightAt(x, z);
    const it = {
      x, z, y: h - s * sink, rotY: rng.float(0, Math.PI * 2), rx: rng.float(-0.12, 0.12), rz: rng.float(-0.12, 0.12),
      sx: s * rng.float(0.85, 1.25), sy: s * rng.float(0.75, 1.25) * flat, sz: s * rng.float(0.85, 1.2),
      color: col.setHSL(0.09 + rng.float(-0.03, 0.03), rng.float(0.04, 0.14), rng.float(0.48, 0.8)).clone(),
    };
    it.shape = rng.int(0, ROCK_SEEDS.length);
    // Moss grows on stones in the meadows and woods; the waterline ones stay bare.
    it.moss = mossy * (0.55 + 0.45 * hash01(x, z)) * smooth(0.4, 1.6, h);
    rockList.push(it);
    if (h > -0.05 && s > 0.45) colliders.push([x, z, Math.max(it.sx, it.sz) * 0.78]);
    return it;
  };
  // Along the waterline: groups of boulders and pebbles, half in the water.
  for (let i = 0; i < 120; i++) {
    const th = rng.float(-Math.PI, Math.PI);
    const r = shoreRadius(th) + rng.float(-2.6, 1.6);
    const x = Math.sin(th) * r, z = Math.cos(th) * r;
    if (nearPier(x, z) || cabinFootprint(x, z)) continue;
    const n = rng.int(1, 5), big = rng.chance(0.28);
    for (let k = 0; k < n; k++) {
      const ox = x + rng.float(-1.4, 1.4), oz = z + rng.float(-1.4, 1.4);
      if (nearPier(ox, oz)) continue;
      addRock(ox, oz, k === 0 && big ? rng.float(0.75, 1.45) : rng.float(0.14, 0.5));
    }
  }
  // Scattered boulders on the meadows and among the trees.
  for (let i = 0, placed = 0; i < 400 && placed < 46; i++) {
    const th = rng.float(-Math.PI, Math.PI), r = rng.float(62, 128);
    const x = Math.sin(th) * r, z = Math.cos(th) * r;
    const h = heightAt(x, z);
    if (h < 0.5 || avoid(x, z)) continue;
    addRock(x, z, rng.float(0.5, 2.1), 0.35, 1, 0.6);
    if (rng.chance(0.5)) addRock(x + rng.float(-1.8, 1.8), z + rng.float(-1.8, 1.8), rng.float(0.2, 0.6), 0.16, 1, 0.6);
    placed++;
  }
  // The islet: a granite shelf runs out of its west end into the lake in
  // broad, ice-smoothed slabs; boulders and cobbles ring the waterline; a few
  // mossy stones lie among the pines.
  {
    for (const [u, v, s, sink, flat] of [[-6.4, 0.6, 2.4, 0.52, 0.4], [-7.8, -0.9, 1.8, 0.58, 0.42], [-5.0, 2.3, 1.5, 0.5, 0.46], [-8.6, 1.3, 1.15, 0.62, 0.5], [-4.4, -2.6, 1.2, 0.55, 0.5], [5.6, -2.4, 1.3, 0.56, 0.5]]) {
      const [x, z] = islandPoint(u, v);
      addRock(x, z, s, sink, flat, 0.3);
    }
    const isleShore = (th) => {
      let lo = 0, hi = 14;
      for (let k = 0; k < 18; k++) {
        const mid = (lo + hi) / 2;
        if (heightAt(ISLAND.x + Math.cos(th) * mid, ISLAND.z + Math.sin(th) * mid) > 0) lo = mid; else hi = mid;
      }
      return lo;
    };
    for (let i = 0; i < 22; i++) {
      const th = (i / 22) * Math.PI * 2 + rng.float(-0.12, 0.12);
      const r = isleShore(th) + rng.float(-0.5, 0.8);
      const n = rng.int(1, 4);
      for (let k = 0; k < n; k++) {
        addRock(ISLAND.x + Math.cos(th) * r + rng.float(-0.6, 0.6), ISLAND.z + Math.sin(th) * r + rng.float(-0.6, 0.6), k === 0 ? rng.float(0.3, 0.85) : rng.float(0.1, 0.3));
      }
    }
    for (const [u, v, s] of [[2.6, 1.6, 0.6], [-2.2, -1.8, 0.45], [3.8, -0.8, 0.38], [-3.4, 1.1, 0.7], [0.9, 2.8, 0.32]]) {
      const [x, z] = islandPoint(u, v);
      addRock(x, z, s, 0.38, 0.75, 1);
    }
  }
  // Near / far subdivision by size: big boulders keep a smooth outline up close.
  const rockDetail = (s) => (s >= 0.9 ? [18, 6] : s >= 0.4 ? [11, 4] : [6, 3]);
  const rockMat = boulderMaterial('shore-boulder');
  const rockCells = new Map(), ROCK_CELL = 30;
  for (const it of rockList) {
    const key = Math.floor(it.x / ROCK_CELL) + ',' + Math.floor(it.z / ROCK_CELL);
    if (!rockCells.has(key)) rockCells.set(key, []);
    rockCells.get(key).push(it);
  }
  const rockLods = [];
  for (const list of rockCells.values()) {
    const parts = [[], []];
    for (const it of list) {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.rotY, it.rz);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      const detail = rockDetail(Math.max(it.sx, it.sz));
      for (let lod = 0; lod < 2; lod++) parts[lod].push(placedBoulder(boulderGeometry(ROCK_SEEDS[it.shape], detail[lod]), dummy.matrix, it.color, it.moss));
    }
    const [near, far] = parts.map((list2, lod) => {
      const geo = mergeGeometries(list2);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, rockMat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = 'rocks';
      mesh.userData.lod = lod ? 'far' : 'near';
      mesh.userData.rocks = list.map((r) => ({ x: r.x, y: r.y, z: r.z, s: Math.max(r.sx, r.sz), sy: r.sy }));
      group.add(mesh);
      return mesh;
    });
    near.visible = false;
    const sphere = far.geometry.boundingSphere;
    rockLods.push({ near, far, x: sphere.center.x, z: sphere.center.z, r: sphere.radius, fine: true });
  }
  // Only test the stones overlapping the sample's cell when baking the grass.
  const rockGrid = new Map();
  function indexRock(c) {
    const [x,z,r] = c;
    for (let i=Math.floor((x-r)/4); i<=Math.floor((x+r)/4); i++) {
      for (let j=Math.floor((z-r)/4); j<=Math.floor((z+r)/4); j++) {
        const key = i*1024+j;
        if (!rockGrid.has(key)) rockGrid.set(key, []);
        rockGrid.get(key).push(c);
      }
    }
  }
  colliders.forEach(indexRock);
  const rockAt = (x,z) => rockGrid.get(Math.floor(x/4)*1024+Math.floor(z/4))
    ?.some(c => (x-c[0])**2 + (z-c[1])**2 < c[2]*c[2]*0.7) ?? false;

  // ------------------------------------------------------------ dense grass round the walker
  // Coloured from the same patch and moor fields as the turf under it, so the
  // tufts melt into the ground where the field ends.
  const field = createGrassField({
    heightAt,
    sample: (x, z, h, slope) => {
      if (h < 0.3 || h > 12 || slope > 0.9 || clearGround(x, z) || rockAt(x, z)) return [0, 0, 0];
      const [patch, moor] = meadowAt ? meadowAt(x, z) : [0.5, 0.5];
      const clump = noise.fbm(x * 0.11 + 7, z * 0.11 + 19, 2) * 0.5 + 0.5;
      const d = smooth(0.3, 0.62, h) * smooth(1.05, 2.0, pathDistance(x, z, 2)) * (0.45 + 0.55 * smooth(0.25, 0.65, clump));
      return [d, smooth(0.55, 0.8, moor) * 0.65, patch];
    },
  });
  ground.add(field.mesh);

  // ------------------------------------------------------------ meadow grass
  const grassGeo = grassClump(new Rng(seed + 1));
  const grassMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 }), uniforms, 'grass', 1.6, 52);
  const grass = [];
  const meadow = [[0.095, 0.142, 0.04], [0.07, 0.118, 0.033], [0.16, 0.152, 0.065], [0.058, 0.102, 0.032]];
  for (let tries = 0; tries < 180000 && grass.length < 28000; tries++) {
    // One sample in twenty lands on the islet: tussocks fringing its shore, sparse under the pines.
    const isle = tries % 20 === 0;
    const th = rng.float(-Math.PI, Math.PI);
    const r = isle ? 0 : Math.sqrt(rng.float(44 * 44, 118 * 118));
    const [x, z] = isle ? islandPoint(rng.float(-1, 1) * ISLAND.len * 1.15, rng.float(-1, 1) * ISLAND.wid * 1.15) : [Math.sin(th) * r, Math.cos(th) * r];
    const h = heightAt(x, z);
    if (h < 0.32 || h > 11 || clearGround(x, z)) continue;
    if (isle && rng.float() > 0.25 + 0.75 * smooth(0.45, 0.85, islandDist(x, z))) continue;
    const patch = noise.fbm(x * 0.06 + 3, z * 0.06 + 11, 3) * 0.5 + 0.5;
    const nearWater = 1 - smooth(0.4, 4, h);
    const keep = 0.25 + nearWater * 0.4 + smooth(0.35, 0.75, patch) * 0.55 - smooth(70, 110, r) * 0.3;
    if (rng.float() > keep || slopeAt(x, z) > 0.8 || rockAt(x, z)) continue;
    const dry = smooth(0.6, 0.85, noise.fbm(x * 0.015 + 40, z * 0.015 + 13, 2) * 0.5 + 0.5);
    const base = meadow[rng.int(0, 2)];
    const c = base.map((v, j) => v + (meadow[2][j] - v) * dry * 0.7);
    const jit = rng.float(0.85, 1.15);
    const s = rng.float(0.75, 1.25) * (0.85 + patch * 0.4);
    grass.push({ x, z, y: h - 0.03, rotY: rng.float(0, Math.PI * 2), sx: s, sy: s * rng.float(0.75, 1.35), sz: s, color: new THREE.Color(c[0] * jit, c[1] * jit, c[2] * jit) });
  }
  chunked(grassGeo, grassMat, grass, 24, { name: 'grass', parent: ground }, 52);

  // ------------------------------------------------------------ wildflowers
  const flowerMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }), uniforms, 'grass', 1.6, 42);
  const petals = [[0.95, 0.95, 0.9], [1.0, 0.78, 0.15], [0.55, 0.38, 0.95], [1.0, 0.5, 0.65], [0.4, 0.55, 1.0]];
  const flowers = [];
  for (let tries = 0; tries < 30000 && flowers.length < 2400; tries++) {
    const th = rng.float(-Math.PI, Math.PI), r = rng.float(50, 100);
    const x = Math.sin(th) * r, z = Math.cos(th) * r;
    const h = heightAt(x, z);
    if (h < 0.45 || h > 6 || clearGround(x, z)) continue;
    const bloom = noise.fbm(x * 0.09 + 17, z * 0.09 + 4, 2) * 0.5 + 0.5;
    if (bloom < 0.56 || rng.float() > smooth(0.56, 0.75, bloom)) continue;
    const hue = Math.floor((noise.fbm(x * 0.03 + 60, z * 0.03 + 2, 2) * 0.5 + 0.5) * petals.length * 1.6 + rng.float(0, 1.4)) % petals.length;
    const p = petals[hue];
    const s = rng.float(0.8, 1.25);
    flowers.push({ x, z, y: h - 0.02, rotY: rng.float(0, Math.PI * 2), sx: s, sy: s * rng.float(0.8, 1.5), sz: s, color: new THREE.Color(...p) });
  }
  chunked(flowerGeometry(), flowerMat, flowers, 32, { name: 'flowers', parent: ground }, 42);

  // ------------------------------------------------------------ ferns in the woods
  const fernMat = addSway(new THREE.MeshStandardMaterial({ map: makeFernTexture(), vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, alphaTest: 0.45, alphaToCoverage: true }), uniforms, 'grass', 0.9, 48);
  const ferns = [];
  for (let tries = 0; tries < 12000 && ferns.length < 1100; tries++) {
    const th = rng.float(-Math.PI, Math.PI), r = rng.float(68, 125);
    const x = Math.sin(th) * r, z = Math.cos(th) * r;
    const h = heightAt(x, z);
    if (h < 1 || h > 13 || avoid(x, z) || slopeAt(x, z) > 0.9) continue;
    const s = rng.float(0.7, 1.45);
    const g = rng.float(0.75, 1.1);
    ferns.push({ x, z, y: h - 0.04, rotY: rng.float(0, Math.PI * 2), s, color: new THREE.Color(0.08 * g, 0.15 * g, 0.042 * g) });
  }
  chunked(fernGeometry(new Rng(seed + 3)), fernMat, ferns, 32, { name: 'ferns', parent: ground }, 48);

  // ------------------------------------------------------------ reeds and cattails
  const reedMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, metalness: 0 }), uniforms, 'reed', 0.22);
  const headMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), uniforms, 'reed', 0.22);
  const stemMat = addSway(new THREE.MeshStandardMaterial({ color: 0x5e6b34, roughness: 0.8, metalness: 0 }), uniforms, 'reed', 0.22);
  const headGeo = cattailHeadGeometry();
  const stemGeo = new THREE.CylinderGeometry(0.0045, 0.007, 1, 5, 1);
  stemGeo.translate(0, 0.5, 0);
  const reeds = [], heads = [], stems = [];
  const tip = new THREE.Vector3(), euler = new THREE.Euler();
  for (let c = 0, made = 0; c < 200 && made < 30; c++) {
    const th = rng.float(-Math.PI, Math.PI);
    const r0 = shoreRadius(th) - rng.float(0.4, 3.2);
    const cx = Math.sin(th) * r0, cz = Math.cos(th) * r0;
    if (Math.abs(cx) < 5 && cz > 30) continue; // keep the pier's sight lines open
    made++;
    const spread = rng.float(1.2, 2.8), count = rng.int(10, 24);
    for (let k = 0; k < count; k++) {
      const a = rng.float(0, Math.PI * 2), d = Math.sqrt(rng.float()) * spread;
      const x = cx + Math.cos(a) * d * 1.5, z = cz + Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h > 0.25 || h < -1.1) continue;
      const above = rng.float(0.7, 1.45), len = above - Math.min(h, 0);
      const tan = rng.chance(0.18);
      const g = rng.float(0.8, 1.15);
      const color = tan ? new THREE.Color(0.5 * g, 0.42 * g, 0.22 * g) : new THREE.Color(0.24 * g, 0.36 * g, 0.12 * g);
      const rotY = rng.float(0, Math.PI * 2), rx = rng.float(-0.12, 0.12), rz = rng.float(-0.12, 0.12);
      const sxz = rng.float(0.9, 1.4);
      reeds.push({ x, z, y: Math.min(h, 0) - 0.02, rotY, rx: rx * 0.5, rz: rz * 0.5, sx: sxz, sy: len, sz: sxz, color });
      if (rng.chance(0.55)) {
        // A flowering stem rises from the clump, usually standing above the leaves.
        const sl = rng.float(1.0, 1.75) - Math.min(h, 0), srx = rng.float(-0.06, 0.06), srz = rng.float(-0.06, 0.06);
        const ox = x + rng.float(-0.05, 0.05), oz = z + rng.float(-0.05, 0.05), oy = Math.min(h, 0) - 0.02;
        stems.push({ x: ox, z: oz, y: oy, rx: srx, rotY: 0, rz: srz, sx: 1, sy: sl, sz: 1 });
        tip.set(0, sl, 0).applyEuler(euler.set(srx, 0, srz));
        heads.push({ x: ox + tip.x, y: oy + tip.y, z: oz + tip.z, rx: srx, rotY: rng.float(0, Math.PI * 2), rz: srz, s: rng.float(0.85, 1.2) });
      }
    }
  }
  instanced(reedGeometry(), reedMat, reeds, { name: 'reeds' });
  instanced(stemGeo, stemMat, stems, { name: 'cattail-stems' });
  instanced(headGeo, headMat, heads, { name: 'cattails' });

  // ------------------------------------------------------------ lily pads
  const padMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.45, metalness: 0 }), { ...uniforms, ...waveUniforms }, 'wave');
  const lilyMat = addSway(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.6, metalness: 0, emissive: 0x221a14 }), { ...uniforms, ...waveUniforms }, 'wave');
  const pads = [], lilies = [];
  for (let c = 0, made = 0; c < 300 && made < 12; c++) {
    const th = rng.float(-Math.PI, Math.PI);
    const r0 = shoreRadius(th) - rng.float(3, 7.5);
    const cx = Math.sin(th) * r0, cz = Math.cos(th) * r0;
    if (r0 < 36 || (Math.abs(cx) < 9 && cz > 28)) continue;
    const h0 = heightAt(cx, cz);
    if (h0 > -0.4 || h0 < -2.6) continue;
    made++;
    const count = rng.int(7, 18);
    for (let k = 0; k < count; k++) {
      const a = rng.float(0, Math.PI * 2), d = Math.sqrt(rng.float()) * rng.float(1.5, 3.2);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (heightAt(x, z) > -0.25) continue;
      const s = rng.float(0.55, 1.35), g = rng.float(0.8, 1.15);
      pads.push({ x, y: 0, z, rotY: rng.float(0, Math.PI * 2), s, color: new THREE.Color(0.14 * g, 0.3 * g, 0.08 * g) });
      if (rng.chance(0.22)) {
        const pink = rng.chance(0.4);
        lilies.push({ x: x + 0.05, y: 0.01, z: z + 0.05, rotY: rng.float(0, Math.PI * 2), s: rng.float(0.85, 1.2), color: pink ? new THREE.Color(1, 0.62, 0.78) : new THREE.Color(1, 0.98, 0.94) });
      }
    }
  }
  const padMesh = instanced(padGeometry(), padMat, pads, { name: 'lily-pads', parent: floating });
  const lilyMesh = instanced(lilyGeometry(), lilyMat, lilies, { name: 'lilies', parent: floating });
  for (const m of [padMesh, lilyMesh]) if (m) m.frustumCulled = false; // shader lifts them off their bounds

  // ------------------------------------------------------------ fallen logs and stumps
  const { bark, end: endWood } = timberMaterials();
  // Fallen trunks: moss creeps over their upper side in patches (shaded on the bark, not stuck on).
  const mossyBark = bark.clone();
  mossyBark.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMossN;\nvarying vec3 vMossP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vMossN = normalize(mat3(modelMatrix) * objectNormal);\n  vMossP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vMossN;
varying vec3 vMossP;
float mossH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mossN(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mossH(i), mossH(i + vec3(1, 0, 0)), f.x), mix(mossH(i + vec3(0, 1, 0)), mossH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(mossH(i + vec3(0, 0, 1)), mossH(i + vec3(1, 0, 1)), f.x), mix(mossH(i + vec3(0, 1, 1)), mossH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float up = smoothstep(0.15, 0.75, normalize(vMossN).y);
    float patchy = mossN(vMossP * 1.7) * 0.65 + mossN(vMossP * 6.3 + 4.1) * 0.35;
    float moss = up * smoothstep(0.42, 0.62, patchy);
    vec3 mossCol = mix(vec3(0.05, 0.075, 0.02), vec3(0.1, 0.13, 0.035), mossN(vMossP * 14.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, moss * 0.9);
  }`);
  };
  mossyBark.customProgramCacheKey = () => 'lake-mossy-bark';
  const logGeo = logUv(new THREE.CylinderGeometry(0.24, 0.29, 1, 18, 1), 2, 0.28); // stretched along x by each log's length
  logGeo.rotateZ(Math.PI / 2);
  const stumpGeo = logUv(new THREE.CylinderGeometry(0.32, 0.46, 0.55, 18, 1), 2, 0.8);
  stumpGeo.translate(0, 0.27, 0);
  const rootGeo = new THREE.ConeGeometry(0.12, 0.5, 5);
  rootGeo.rotateZ(Math.PI / 2);
  rootGeo.translate(0.3, 0.06, 0);
  for (let i = 0, logs = 0, stumps = 0; i < 600 && (logs < 9 || stumps < 12); i++) {
    const th = rng.float(-Math.PI, Math.PI), r = rng.float(64, 110);
    const x = Math.sin(th) * r, z = Math.cos(th) * r;
    const h = heightAt(x, z);
    if (h < 0.6 || avoid(x, z) || slopeAt(x, z) > 0.45 || rockAt(x, z)) continue;
    if (logs < 9 && rng.chance(0.5)) {
      const len = rng.float(2.6, 5.2), rot = th + Math.PI / 2 + rng.float(-0.7, 0.7);
      const dx = Math.cos(rot) * len / 2, dz = -Math.sin(rot) * len / 2;
      // Lie along the ground: tilt with the slope between the two ends and settle a few
      // centimetres into the turf (a trunk that has lain for years sinks in).
      const hA = heightAt(x + dx, z + dz), hB = heightAt(x - dx, z - dz);
      const mid = (hA + hB) / 2;
      rng.float(-0.05, 0.05); // (the old random tilt: still drawn so every later log and stump keeps its place)
      const y = Math.max(mid, h - 0.05) + 0.25; // resting on the turf, only just settled into it
      const log = new THREE.Mesh(logGeo, [mossyBark, endWood, endWood]);
      log.position.set(x, y, z);
      log.rotation.set(0, rot, Math.atan2(hA - hB, len));
      log.scale.set(len, 1, 1);
      log.castShadow = log.receiveShadow = true;
      group.add(log);
      colliders.push({ box: [x, z, len, 0.6, rot] });
      logs++;
    } else if (stumps < 12) {
      const s = rng.float(0.8, 1.3);
      const stump = new THREE.Group();
      stump.position.set(x, h - 0.05, z);
      stump.rotation.y = rng.float(0, Math.PI * 2);
      stump.scale.setScalar(s);
      const body = new THREE.Mesh(stumpGeo, [bark, endWood, endWood]);
      stump.add(body);
      for (let k = 0; k < 4; k++) {
        const root = new THREE.Mesh(rootGeo, bark);
        root.rotation.y = (k / 4) * Math.PI * 2 + rng.float(-0.3, 0.3);
        stump.add(root);
      }
      stump.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      group.add(stump);
      colliders.push([x, z, 0.45 * s]);
      indexRock(colliders.at(-1));
      stumps++;
    }
  }

  return {
    group,
    // Grass, flowers and ferns are too small to read in the mirror; lily pads lie on it.
    reflectionHidden: [ground, floating],
    counts: { grass: grass.length, flowers: flowers.length, ferns: ferns.length, reeds: reeds.length, pads: pads.length, rocks: rockList.length },
    addColliders(physics) {
      for (const c of colliders) {
        if (Array.isArray(c)) physics.addCylinder(c[0], c[1], c[2]);
        else physics.addBox(c.box[0], c.box[1], c.box[2], c.box[3], c.box[4]);
      }
    },
    update(time, wind, eye) {
      uniforms.uTime.value = time;
      uniforms.uWind.value = wind;
      field.update(time, wind, eye);
      if (eye) for (const f of fading) f.mesh.visible = (f.x - eye.x) ** 2 + (f.z - eye.z) ** 2 < f.reach * f.reach;
      // Boulder cells within ~26 m of the walker use the finely subdivided mesh (with a little hysteresis).
      if (eye) for (const c of rockLods) {
        const d = Math.hypot(c.x - eye.x, c.z - eye.z) - c.r;
        const fine = d < (c.near.visible ? 30 : 26);
        c.near.visible = fine;
        c.far.visible = !fine;
      }
    },
  };
}
