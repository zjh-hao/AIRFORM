// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Instanced forest.
// AIRFORM: spruces are built from a dozen whorls of drooping, star-shaped
// boughs (three variants, so neighbours differ), with soft volumetric normals
// instead of faceted cones, on trunks with scaly bark. Birches grow a gently
// curved white trunk that forks into limbs and drooping twigs, each twig
// carrying sprays of small leaves (alpha-to-coverage cards, so the edges stay
// smooth); some turn gold. Bushes are leafy sprays too. The islet carries a few
// wind-bent pines. Wind sway runs in the vertex shader (and in the shadow
// pass), so every tree bends continuously and its shadow moves with it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/rng.js';
import { makeLeafTexture, makeSpruceBark, makeBirchBark, makeNeedleTexture, makeSpruceBranchTexture } from './foliage.js';

const MAX_TREES = 760;
const SPRUCE_VARIANTS = 3;
const BIRCH_VARIANTS = 2;
const UP = new THREE.Vector3(0, 1, 0);

function build(P, N, C, I, U) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

/**
 * Spruce crown: whorls of boughs from the base to the leader. Each whorl is a
 * drooping star: a hub at the trunk, an inner ring, and a rim whose radius
 * peaks at each bough tip. Normals point out and up from the trunk so the
 * crown shades like a soft volume; the rim tips are lighter (new growth) and
 * the inner, lower boughs darker (self-shadowed). Each lobe carries one bough
 * of the needle texture (u across it, v out to its tip), so the rim breaks up
 * into fringed shoots.
 */
export function buildSpruceCanopy(seed, slender = 1, core = 1, coreShade = 1) {
  const rng = new Rng(seed);
  const P = [], N = [], C = [], I = [], U = [];
  const base = 0.9, top = 8.6;
  const spire = top - 0.95; // the last whorl; the leader rises from inside it to the tip
  const whorls = 18;
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    // Whorls crowd together toward the top, as on a real spruce spire.
    const y0 = base + (spire - base) * (1 - Math.pow(1 - t, 1.35)) + rng.float(-0.05, 0.05) * (1 - t);
    const R = (0.16 + 1.95 * Math.pow(1 - t, 1.12)) * slender * core * rng.float(0.9, 1.1);
    // Lower boughs droop; near the top they sweep up toward the leader.
    const droop = (-0.12 + 0.68 * (1 - t)) * R;
    // Each whorl is a shallow cone, deep enough to meet the next one up: no bare trunk between them.
    const hubH = 0.14 + 0.36 * R;
    const lobes = Math.max(5, Math.round(5 + (1 - t) * 5 + rng.float(-1, 1)));
    const A = lobes * 2;
    const rot = rng.float(0, Math.PI * 2);
    const shade = (0.72 + 0.28 * t) * coreShade; // lower whorls sit in the crown's own shade
    // One hub vertex per segment, so each segment's texture u stays continuous.
    const hub = P.length / 3;
    for (let a = 0; a < A; a++) {
      P.push(0, y0 + hubH, 0);
      N.push(0, 1, 0);
      C.push(0.32 * shade, 0.32 * shade, 0.32 * shade);
      U.push(0.5 + (a + 0.5) / 2, 0);
    }
    const rows = [];
    for (const k of [0.46, 1]) {
      rows.push(P.length / 3);
      let first = null;
      for (let a = 0; a <= A; a++) { // a = A repeats a = 0 with u one bough further on
        let v = first;
        if (a < A) {
          const tip = a % 2 === 0;
          const ang = rot + (a / A) * Math.PI * 2 + rng.float(-0.1, 0.1);
          const reach = k < 1 ? rng.float(0.85, 1.05) : tip ? rng.float(0.88, 1.12) : rng.float(0.5, 0.66);
          const rr = R * k * reach;
          const yy = y0 - droop * Math.pow(k, 1.5) * (tip ? 1 : 0.7) + (k < 1 ? 0.04 : rng.float(-0.06, 0.06));
          const cx = Math.cos(ang), cz = Math.sin(ang);
          const ny = 0.5 + 0.35 * (1 - k) + t * 0.2;
          const l = Math.hypot(cx, ny, cz);
          const lum = (k < 1 ? 0.62 : tip ? 1.02 + rng.float(0, 0.12) : 0.82) * shade;
          v = { p: [cx * rr, yy, cz * rr], n: [cx / l, ny / l, cz / l], c: [lum * 0.97, lum, lum * 0.95] };
          if (a === 0) first = v;
        }
        P.push(...v.p); N.push(...v.n); C.push(...v.c);
        U.push(0.5 + a / 2, k < 1 ? k : a % 2 === 0 ? 0.97 : 0.56);
      }
    }
    const [r0, r1] = rows;
    for (let a = 0; a < A; a++) {
      I.push(hub + a, r0 + a + 1, r0 + a);
      I.push(r0 + a, r1 + a + 1, r1 + a, r0 + a, r0 + a + 1, r1 + a + 1);
    }
  }
  // Leader: a short needled shoot rising out of the top whorls (its base hidden inside them).
  const lead = P.length / 3;
  P.push(0, top, 0); N.push(0, 1, 0); C.push(1.08, 1.1, 1.0); U.push(0.5, 0.2);
  for (let a = 0; a < 6; a++) {
    const ang = (a / 6) * Math.PI * 2;
    P.push(Math.cos(ang) * 0.13, spire - 0.1, Math.sin(ang) * 0.13);
    N.push(Math.cos(ang) * 0.85, 0.5, Math.sin(ang) * 0.85);
    C.push(0.85, 0.87, 0.82);
    U.push(0.5, 0.2); // the solid needle mat near the trunk
  }
  for (let a = 0; a < 6; a++) I.push(lead, lead + 1 + ((a + 1) % 6), lead + 1 + a);
  return build(P, N, C, I, U);
}

/**
 * Branch cards round the core: each whorl sends out four to nine branches, each
 * a card that leaves the trunk level, droops toward its tip and turns up a
 * little at the very end, as spruce shoots do. Each is rolled a little about
 * its own axis, so the crown has depth seen from the side and its outline
 * breaks into single branches with sky between them. Normals lean out from the
 * trunk so the crown lights as one soft volume; inner and lower branches are
 * darker. u runs across a branch, v from the trunk to the tip.
 */
export function buildSpruceBranches(seed, slender = 1) {
  const rng = new Rng(seed + 101);
  const P = [], N = [], C = [], I = [], U = [];
  const base = 1.0, top = 8.6, spire = top - 0.75;
  const whorls = 22;
  const S = [0, 0.4, 0.75, 1];
  const W = [0.32, 0.95, 1.0, 0.62];
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    const y0 = base + (spire - base) * (1 - Math.pow(1 - t, 1.3)) + rng.float(-0.06, 0.06) * (1 - t);
    const R = (0.22 + 2.1 * Math.pow(1 - t, 1.1)) * slender * rng.float(0.88, 1.12);
    const n = Math.max(5, Math.round(5 + (1 - t) * 6 + rng.float(-1, 1.5)));
    const rot = rng.float(0, Math.PI * 2);
    const shade = 0.62 + 0.38 * t;
    for (let b = 0; b < n; b++) {
      const ang = rot + (b / n) * Math.PI * 2 + rng.float(-0.3, 0.3);
      const len = R * rng.float(0.78, 1.12);
      const width = Math.max(0.22, len * rng.float(0.6, 0.8));
      const droop = (0.04 + 0.5 * (1 - t)) * len * rng.float(0.7, 1.3);
      const roll = rng.float(-0.55, 0.55);
      const dx = Math.cos(ang), dz = Math.sin(ang), cr = Math.cos(roll), sr = Math.sin(roll);
      const sx = -dz * cr, sy = sr, sz = dx * cr; // the card's width, rolled about the branch
      const i0 = P.length / 3;
      S.forEach((s, k) => {
        const r = 0.03 + len * s;
        const y = y0 - droop * s * s + Math.max(0, s - 0.8) * len * 0.22;
        const hw = width * 0.5 * W[k];
        const ny = 0.5 + 0.3 * (1 - s), l = Math.hypot(dx, ny, dz);
        const lum = (0.5 + 0.38 * s) * shade * rng.float(0.92, 1.08);
        P.push(dx * r - sx * hw, y - sy * hw, dz * r - sz * hw, dx * r + sx * hw, y + sy * hw, dz * r + sz * hw);
        N.push(dx / l, ny / l, dz / l, dx / l, ny / l, dz / l);
        C.push(lum * 0.97, lum, lum * 0.95, lum * 0.97, lum, lum * 0.95);
        U.push(0, s, 1, s);
      });
      for (let k = 0; k < S.length - 1; k++) { const a = i0 + k * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
  }
  // Leader: two crossed upright cards carrying the top shoot.
  for (const a of [0, Math.PI / 2]) {
    const sx = Math.cos(a) * 0.22, sz = Math.sin(a) * 0.22, i0 = P.length / 3;
    for (const [s, y] of [[0, spire - 0.45], [1, top + 0.1]]) {
      P.push(-sx, y, -sz, sx, y, sz);
      N.push(-Math.sin(a), 0.6, Math.cos(a), -Math.sin(a), 0.6, Math.cos(a));
      C.push(1, 1.02, 0.96, 1, 1.02, 0.96);
      U.push(0, s, 1, s);
    }
    I.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
  }
  return build(P, N, C, I, U);
}

export function buildSpruceTrunk() {
  // Runs from below the ground to the last whorl, thinning to a twig: never above the crown.
  const g = new THREE.CylinderGeometry(0.025, 0.17, 7.95, 10, 4);
  g.translate(0, 3.675, 0);
  barkUv(g, 2, 1.1);
  const p = g.attributes.position, c = [];
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 0.95 - 0.75 * Math.min(1, Math.max(0, (y - 0.6) / 2.2)); c.push(k, k, k); } // inside the crown the trunk is in deep shade
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

/** Bark UVs: u wraps the trunk `around` times, v runs one tile every `tile` metres of height. */
function barkUv(g, around, tile) {
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, p.getY(i) / tile);
  return g;
}

/** Tapered open cylinder from a to b. */
function limb(a, b, r0, r1, radial) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, true);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/**
 * Leaf cards: small quads, each showing a spray of leaves, scattered around
 * anchor points (twig tips). Normals lean away from the crown centre so the
 * crown is lit as one soft volume; inner cards are darker (self-shadowed).
 */
function leafCards(rng, anchors, { center, radii, size, perAnchor, jitter }) {
  const P = [], N = [], C = [], U = [], I = [];
  const n = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3();
  for (const a of anchors) {
    for (let k = 0; k < perAnchor; k++) {
      q.set(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1)).normalize().multiplyScalar(Math.cbrt(rng.float()) * jitter).add(a);
      // Keep every card inside the crown's ellipsoid.
      out.subVectors(q, center).divide(radii);
      const e = out.length();
      if (e > 1) q.copy(center).addScaledVector(out.multiply(radii), 1 / e);
      out.subVectors(q, center).divide(radii);
      const depth = Math.min(1, out.length());
      n.set(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1)).normalize().addScaledVector(out.clone().normalize(), 0.8).normalize();
      t1.crossVectors(n, Math.abs(n.y) < 0.9 ? UP : t2.set(1, 0, 0)).normalize();
      t2.crossVectors(n, t1);
      const s = size * rng.float(0.75, 1.25) * 0.5;
      const lum = (0.5 + 0.55 * depth) * rng.float(0.9, 1.08);
      const base = P.length / 3;
      const flip = rng.chance(0.5) ? 1 : -1;
      for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const vx = q.x + (t1.x * cu * flip + t2.x * cv) * s, vy = q.y + (t1.y * cu * flip + t2.y * cv) * s, vz = q.z + (t1.z * cu * flip + t2.z * cv) * s;
        P.push(vx, vy, vz);
        const nx = (vx - center.x) / radii.x, ny = (vy - center.y) / radii.y * 0.8 + 0.25, nz = (vz - center.z) / radii.z;
        const l = Math.hypot(nx, ny, nz) || 1;
        N.push(nx / l, ny / l, nz / l);
        C.push(lum, lum, lum * 0.97);
        U.push((cu + 1) / 2, (cv + 1) / 2);
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

/**
 * Birch: a slightly wandering white trunk; seven to nine limbs climb out of it
 * in a spiral, each splitting into drooping twigs; leaf sprays hang from the
 * twig tips and along the outer limbs. Returns the woody parts (bark) and the
 * leaf cards as two geometries sharing one skeleton.
 */
function buildBirch(seed) {
  const rng = new Rng(seed);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const spine = [V(0, 0, 0), V(rng.float(-0.05, 0.05), 1.5, rng.float(-0.05, 0.05)), V(rng.float(-0.12, 0.12), 3.1, rng.float(-0.12, 0.12)), V(rng.float(-0.16, 0.16), 4.6, rng.float(-0.16, 0.16)), V(rng.float(-0.2, 0.2), 5.6, rng.float(-0.2, 0.2))];
  const radii = [0.14, 0.11, 0.075, 0.04, 0.012];
  // The trunk is one tapered tube along a smooth curve through the spine: no seams between segments.
  const curve = new THREE.CatmullRomCurve3(spine);
  const TS = 28, RS = 10;
  const tube = new THREE.TubeGeometry(curve, TS, 1, RS, false);
  const tp = tube.attributes.position, tuv = tube.attributes.uv, mid = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const f = (i / TS) * (radii.length - 1), j0 = Math.min(radii.length - 2, Math.floor(f));
    const r = radii[j0] + (radii[j0 + 1] - radii[j0]) * (f - j0);
    curve.getPointAt(i / TS, mid);
    for (let j = 0; j <= RS; j++) {
      const k = i * (RS + 1) + j;
      tp.setXYZ(k, mid.x + (tp.getX(k) - mid.x) * r, mid.y + (tp.getY(k) - mid.y) * r, mid.z + (tp.getZ(k) - mid.z) * r);
      tuv.setXY(k, j / RS, 0);
    }
  }
  const wood = [tube], woodShade = [1];
  const spineAt = (y) => {
    for (let i = 0; i < spine.length - 1; i++) if (y <= spine[i + 1].y) return spine[i].clone().lerp(spine[i + 1], (y - spine[i].y) / (spine[i + 1].y - spine[i].y));
    return spine[spine.length - 1].clone();
  };
  const anchors = [];
  const limbs = rng.int(7, 10);
  for (let i = 0; i < limbs; i++) {
    const t = i / (limbs - 1);
    const y = 2.2 + t * 2.6;
    const az = i * 2.39996 + rng.float(-0.35, 0.35);
    const el = 0.6 + t * 0.45 + rng.float(-0.15, 0.15);
    const len = (1.55 - t * 0.75) * rng.float(0.85, 1.15);
    const a = spineAt(y);
    const dir = V(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    const b = a.clone().addScaledVector(dir, len);
    wood.push(limb(a, b, 0.035 * (1 - t * 0.45), 0.01, 5)); woodShade.push(0.75);
    anchors.push(b, a.clone().lerp(b, 0.6));
    const twigs = rng.int(2, 4);
    for (let k = 0; k < twigs; k++) {
      const s = a.clone().lerp(b, rng.float(0.4, 0.9));
      const side = (k % 2 ? 1 : -1) * rng.float(0.45, 0.9);
      const td = dir.clone().applyAxisAngle(UP, side);
      td.y -= rng.float(0.35, 0.9); // birch twigs hang
      td.normalize();
      const e = s.clone().addScaledVector(td, rng.float(0.45, 0.8));
      wood.push(limb(s, e, 0.012, 0.004, 3)); woodShade.push(0.45);
      anchors.push(e, s.clone().lerp(e, 0.5));
    }
  }
  anchors.push(spine[4], spine[3].clone().lerp(spine[4], 0.5));
  for (const [g, k] of wood.map((g, i) => [g, woodShade[i]])) {
    barkUv(g, 1, 0.9);
    const p = g.attributes.position, c = [];
    for (let i = 0; i < p.count; i++) {
      const foot = p.getY(i) < 0.5 ? 0.45 + p.getY(i) * 1.1 : 1; // weathered dark foot
      c.push(k * foot, k * foot * 0.98, k * foot * 0.95);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  }
  const crown = leafCards(rng, anchors, { center: V(0, 4.1, 0), radii: V(1.55, 1.7, 1.55), size: 0.9, perAnchor: 4, jitter: 0.34 });
  return { wood: mergeGeometries(wood), crown };
}

/** Bush: a low mound of leaf sprays. */
function buildBush(seed) {
  const rng = new Rng(seed);
  const anchors = [];
  for (let i = 0; i < 12; i++) {
    const a = rng.float(0, Math.PI * 2), r = Math.sqrt(rng.float()) * 0.45;
    anchors.push(new THREE.Vector3(Math.cos(a) * r, rng.float(0.18, 0.62) * (1 - r * 0.6), Math.sin(a) * r));
  }
  return leafCards(rng, anchors, { center: new THREE.Vector3(0, 0.34, 0), radii: new THREE.Vector3(0.68, 0.48, 0.68), size: 0.5, perAnchor: 3, jitter: 0.22 });
}

/** Wind sway in world space: bend grows with the square of height above the root. */
const SWAY_GLSL = `
  vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  vec3 swayRoot = instanceMatrix[3].xyz;
  float swayH = max(mvPosition.y - swayRoot.y, 0.0);
  float swayPh = uTime * 1.3 + swayRoot.x * 0.15 + swayRoot.z * 0.11;
  float swayGust = 0.65 + 0.35 * sin(uTime * 0.31 + swayRoot.x * 0.021 - swayRoot.z * 0.017);
  vec2 swayV = vec2(sin(swayPh) + 0.3 * sin(swayPh * 2.1 + 1.3), cos(uTime * 0.9 + swayRoot.z * 0.2) * 0.6);
  mvPosition.xz += swayV * uSway * uGive * swayGust * swayH * swayH * 0.0026;
  // Bough flutter: small and quick, strongest at the crown's rim.
  mvPosition.xz += vec2(sin(uTime * 3.1 + mvPosition.x * 1.7 + mvPosition.z), cos(uTime * 2.7 + mvPosition.z * 1.9)) * uSway * uFlutter * swayH * 0.004;
#endif
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`;

function addSway(material, uniforms, give, flutter, key, leaves = false, evenLight = true) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSway = uniforms.uSway;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uSway;\nconst float uGive = ${give.toFixed(2)};\nconst float uFlutter = ${flutter.toFixed(2)};`)
      .replace('#include <project_vertex>', SWAY_GLSL);
    if (!leaves) return;
    shader.fragmentShader = shader.fragmentShader
      // Mip-mapping thins the leaf sprays with distance; thicken them back so far crowns stay full.
      .replace('#include <alphatest_fragment>', `
#ifdef USE_MAP
  diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + smoothstep(6.0, 70.0, length(vViewPosition)) * 1.3));
#endif
#include <alphatest_fragment>`)
      // Both faces of a leaf card are lit like the crown around it.
      .replace('#include <normal_fragment_begin>', !evenLight ? '#include <normal_fragment_begin>' : `
  float faceDirection = 1.0;
  // (The crown normals of neighbouring vertices can point opposite ways and
  // interpolate through zero: normalizing that gave NaN pixels.)
  vec3 normal = dot( vNormal, vNormal ) > 1e-10 ? normalize( vNormal ) : vec3( 0.0, 0.0, 1.0 );
  vec3 nonPerturbedNormal = normal;`);
  };
  material.customProgramCacheKey = () => 'lake-tree-' + key;
  return material;
}

export function createForest({ heightAt, seed = 5150, avoid = () => false, extra = [] }) {
  const rng = new Rng(seed);

  // Poisson-ish placement: jittered annulus samples spaced by crown size, so no
  // tree grows inside another's crown (neighbouring spruce boughs may interlock).
  const placements = [];
  const cell = 3.4;
  const grid = new Map();
  const keyOf = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  const fits = (x, z, kind, cr) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      for (const q of grid.get((cx + i) + ',' + (cz + j)) || []) {
        const k = kind === 'spruce' && q.kind === 'spruce' ? 0.62 : 0.9;
        if ((q.x - x) ** 2 + (q.z - z) ** 2 < (k * (cr + q.cr)) ** 2) return false;
      }
    }
    return true;
  };
  let attempts = 0;
  while (placements.length < MAX_TREES && attempts < MAX_TREES * 40) {
    attempts++;
    const angle = rng.float(0, Math.PI * 2);
    // denser far ring: bias radius outward
    const u = rng.float();
    const r = 63 + (175 - 63) * (u < 0.45 ? rng.float(0, 0.45) : rng.float(0.3, 1));
    const x = Math.cos(angle) * r + rng.float(-2, 2);
    const z = Math.sin(angle) * r + rng.float(-2, 2);
    const h = heightAt(x, z);
    if (h < 0.8 || h > 16 || avoid(x, z)) continue;
    // Birches gather near the water and in the meadow edge; spruce owns the slopes.
    const birch = rng.chance(r < 95 ? 0.3 : 0.08);
    const scale = birch ? rng.float(0.8, 1.35) : rng.float(0.55, 1.75) * (r > 120 ? rng.float(1, 1.35) : 1);
    const kind = birch ? 'birch' : 'spruce';
    const cr = (birch ? 1.6 : 2.0) * scale; // crown radius
    if (!fits(x, z, kind, cr)) continue;
    const p = { x, z, y: h - 0.15, rotY: rng.float(0, Math.PI * 2), scale, tint: rng.float(), kind, lean: 0, cr };
    placements.push(p);
    const k = keyOf(x, z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  for (const e of extra) {
    if (e.kind === 'bush') continue;
    placements.push({ x: e.x, z: e.z, y: heightAt(e.x, e.z) - 0.15, rotY: rng.float(0, Math.PI * 2), scale: e.scale ?? 1, tint: rng.float(0.4, 1), kind: e.kind ?? 'spruce', lean: e.lean ?? 0.06 });
  }

  // Bushes fringe the meadow between the beach and the trees.
  const bushes = [];
  for (let i = 0; i < 4000 && bushes.length < 200; i++) {
    const a = rng.float(0, Math.PI * 2), r = rng.float(58, 112);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < 0.7 || h > 9 || avoid(x, z) || grid.has(keyOf(x, z)) && rng.chance(0.6)) continue;
    bushes.push({ x, z, y: h - 0.1, rotY: rng.float(0, Math.PI * 2), scale: rng.float(0.7, 1.5), tint: rng.float() });
  }
  // Extra bushes (the islet's crowberry and willow scrub).
  for (const e of extra) {
    if (e.kind === 'bush') bushes.push({ x: e.x, z: e.z, y: heightAt(e.x, e.z) - 0.1, rotY: rng.float(0, Math.PI * 2), scale: e.scale ?? 1, tint: rng.float(0.2, 0.8) });
  }

  const uniforms = { uTime: { value: 0 }, uSway: { value: 0.6 } };
  // alphaShadow: cut the shadow out of the texture too. Spruces skip it: their
  // shadow comes from the solid bough geometry, which is much cheaper to draw.
  const swayed = (mat, give, flutter, key, evenLight = true, alphaShadow = true) => {
    const leaves = Boolean(mat.map && mat.alphaTest);
    addSway(mat, uniforms, give, flutter, key, leaves, evenLight);
    const depth = new THREE.MeshDepthMaterial(leaves && alphaShadow ? { depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: mat.alphaTest } : { depthPacking: THREE.RGBADepthPacking });
    addSway(depth, uniforms, give, flutter, key + '-depth'); // shadow pass: plain alpha test
    return { mat, depth };
  };
  const spruceBark = makeSpruceBark();
  const birchBark = makeBirchBark();
  const leafTex = makeLeafTexture(11, { leaves: 130 });
  const bushTex = makeLeafTexture(23, { leaves: 150, leafLen: [17, 30], spread: 0.47 });
  const leafMat = (map) => new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  const vtx = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...o });
  const spruceCount = placements.filter((p) => p.kind === 'spruce').length;
  const birchCount = placements.length - spruceCount;
  const make = (geo, { mat, depth }, n) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.customDepthMaterial = depth;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  const crownMats = swayed(vtx({ side: THREE.DoubleSide, roughness: 0.92, map: makeNeedleTexture(), alphaTest: 0.42, alphaToCoverage: true }), 1, 1, 'spruce-crown', false, false); // undersides stay in shade
  // Branch cards: cut out of their texture in the shadow pass too, for dappled shade under the trees.
  const branchMats = swayed(vtx({ side: THREE.DoubleSide, roughness: 0.96, envMapIntensity: 0.6, map: makeSpruceBranchTexture(), alphaTest: 0.45, alphaToCoverage: true }), 1, 1.2, 'spruce-branch');
  const trunkMats = swayed(vtx({ roughness: 1, map: spruceBark.map, normalMap: spruceBark.normalMap }), 1, 0, 'spruce-trunk');
  const birchTrunkMats = swayed(vtx({ roughness: 0.75, map: birchBark.map, normalMap: birchBark.normalMap, normalScale: new THREE.Vector2(0.7, 0.7) }), 1.6, 0.5, 'birch-trunk');
  const birchCrownMats = swayed(leafMat(leafTex), 1.6, 1.6, 'birch-crown');
  const bushMats = swayed(leafMat(bushTex), 0.8, 1.2, 'bush');

  const spruceTrunks = make(buildSpruceTrunk(), trunkMats, spruceCount);
  // A narrow, dark core (the inside of the crown, which you cannot see through) under the branch cards.
  const spruceCrowns = Array.from({ length: SPRUCE_VARIANTS }, (_, v) => make(buildSpruceCanopy(seed + 31 * v, [1, 0.86, 1.1][v], 0.56, 0.5), crownMats, spruceCount));
  const spruceBranches = Array.from({ length: SPRUCE_VARIANTS }, (_, v) => make(buildSpruceBranches(seed + 31 * v, [1, 0.86, 1.1][v]), branchMats, spruceCount));
  const birchParts = Array.from({ length: BIRCH_VARIANTS }, (_, v) => buildBirch(seed + 9 + v * 57));
  const birchTrunks = birchParts.map((b) => make(b.wood, birchTrunkMats, birchCount));
  const birchCrowns = birchParts.map((b) => make(b.crown, birchCrownMats, birchCount));
  const bushMesh = make(buildBush(seed + 4), bushMats, bushes.length);
  const meshes = [spruceTrunks, ...spruceCrowns, ...spruceBranches, ...birchTrunks, ...birchCrowns, bushMesh];

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const deepGreen = new THREE.Color(0x1d4222);
  const warmGreen = new THREE.Color(0x34562a);
  const blueSpruce = new THREE.Color(0x203f38);
  const birchLeaf = [new THREE.Color(0x58792c), new THREE.Color(0x6a8530), new THREE.Color(0x466b26)];
  const autumn = [new THREE.Color(0xd2a12e), new THREE.Color(0xc9782a), new THREE.Color(0xb8b23c)];

  const nB = new Array(BIRCH_VARIANTS).fill(0);
  const nS = new Array(SPRUCE_VARIANTS).fill(0);
  let nT = 0;
  const pose = (p) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.lean, p.rotY, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    return dummy.matrix;
  };
  for (const p of placements) {
    const m = pose(p);
    if (p.kind === 'birch') {
      const v = Math.floor(p.tint * 331) % BIRCH_VARIANTS;
      const i = nB[v]++;
      birchTrunks[v].setMatrixAt(i, m);
      birchCrowns[v].setMatrixAt(i, m);
      birchTrunks[v].setColorAt(i, c.setRGB(0.95, 0.94, 0.9));
      if (p.tint < 0.22) c.copy(autumn[Math.floor(p.tint / 0.22 * 3) % 3]);
      else c.copy(birchLeaf[Math.floor(p.tint * 7) % 3]).multiplyScalar(0.85 + p.tint * 0.25);
      birchCrowns[v].setColorAt(i, c);
    } else {
      const v = Math.floor(p.tint * 997) % SPRUCE_VARIANTS;
      p.idx = nT++;
      spruceTrunks.setMatrixAt(p.idx, m);
      spruceTrunks.setColorAt(p.idx, c.setRGB(0.5, 0.44, 0.39).multiplyScalar(0.75 + 0.35 * p.tint)); // grey-brown, the bark map adds the detail
      const crowns = spruceCrowns[v];
      if (p.tint < 0.45) c.lerpColors(deepGreen, warmGreen, p.tint / 0.45);
      else c.lerpColors(warmGreen, blueSpruce, (p.tint - 0.45) / 0.55);
      crowns.setMatrixAt(nS[v], m);
      crowns.setColorAt(nS[v], c);
      spruceBranches[v].setMatrixAt(nS[v], m);
      spruceBranches[v].setColorAt(nS[v], c);
      nS[v]++;
    }
  }
  spruceTrunks.count = nT;
  spruceCrowns.forEach((m, v) => { m.count = spruceBranches[v].count = nS[v]; });
  birchTrunks.forEach((m, v) => { m.count = birchCrowns[v].count = nB[v]; });
  bushes.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.rotY, 0);
    dummy.scale.set(b.scale, b.scale * 0.8, b.scale);
    dummy.updateMatrix();
    bushMesh.setMatrixAt(i, dummy.matrix);
    bushMesh.setColorAt(i, c.setRGB(0.065 + b.tint * 0.045, 0.12 + b.tint * 0.045, 0.04 + b.tint * 0.015));
  });
  bushMesh.count = bushes.length;
  for (const m of meshes) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    // Sway can push the tops a little past the static bounds.
    if (m.boundingSphere) m.boundingSphere.radius += 2;
  }

  const group = new THREE.Group();
  group.add(...meshes);
  group.name = 'forest';

  const api = {
    group,
    placements,
    bushes,
    bushMesh,
    count: placements.length,
    setWind(wind) {
      uniforms.uSway.value = 0.15 + wind * 1.1;
    },
    update(time) {
      uniforms.uTime.value = time;
    },
  };
  return api;
}
