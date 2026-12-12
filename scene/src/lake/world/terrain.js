// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Procedural terrain: heightmap ring with a lake bowl, vertex colors.
// AIRFORM: the bowl follows an irregular shoreline (bays, headlands and a
// rocky islet), the grid is dense around the lake and coarse under the far
// hills, and the colours grade lakebed → pebble beach → meadow → forest floor.
import * as THREE from 'three';
import { ValueNoise } from '../sim/rng.js';
import { clamp01, lerp } from '../sim/controls.js';
import { LAKE_R, ISLAND, islandDist, shoreWarp, pathDistance } from '../layout.js';
import { makeLawnTexture } from './foliage.js';

function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Grid coordinates along one axis: fine around the lake, growing to coarse under the far hills. */
function axisCoords(half, fine, fineTo, coarse, coarseFrom) {
  const pos = [0];
  for (let x = 0; x < half;) {
    const step = lerp(fine, coarse, smoothstep(fineTo, coarseFrom, x));
    x = Math.min(half, x + step);
    pos.push(x);
  }
  const neg = pos.slice(1).reverse().map((v) => -v);
  return neg.concat(pos);
}

const PAL = {
  bedDeep: [0.03, 0.075, 0.085],
  bedMid: [0.085, 0.12, 0.1],
  bedShallow: [0.13, 0.12, 0.08],
  wetSand: [0.11, 0.097, 0.072],
  gravel: [0.185, 0.172, 0.142],
  pebbleDark: [0.09, 0.084, 0.072],
  // Real turf is dark: about a tenth of the light in green, less in red and far less in blue.
  meadowA: [0.085, 0.128, 0.036],
  meadowB: [0.058, 0.098, 0.03],
  meadowDry: [0.165, 0.152, 0.072],
  forestFloor: [0.052, 0.066, 0.03],
  needles: [0.105, 0.078, 0.046],
  rock: [0.27, 0.26, 0.24],
  moss: [0.07, 0.1, 0.035],
  path: [0.36, 0.29, 0.2],
};

export function createTerrain(seed = 20260717, { size = 420 } = {}) {
  const noise = new ValueNoise(seed, 128);

  /** Radius rescaled so the shoreline follows shoreWarp instead of a circle. */
  function warpedRadius(x, z) {
    const r = Math.hypot(x, z);
    if (r < 1e-3) return 0;
    return r * LAKE_R / (LAKE_R + shoreWarp(Math.atan2(x, z)));
  }

  // The islet: a low knoll of till, flat-domed on top with a few hummocks,
  // banking down to the water and running on underwater as a stony slope that
  // meets the lakebed a few metres out. Absolute heights, blended into the bowl.
  function islandShape(x, z, base) {
    // The largest lobe reaches 1.25 times the major radius; the blend ends at 2.3.
    if (Math.abs(x - ISLAND.x) > 2.875 * ISLAND.len || Math.abs(z - ISLAND.z) > 2.875 * ISLAND.len) return base;
    const s = islandDist(x, z);
    if (s > 2.3) return base;
    let h;
    if (s <= 1) {
      h = ISLAND.top * (1 - Math.pow(s, 2.4));
      h += noise.fbm(x * 0.42 + 3.3, z * 0.42 + 8.1, 2) * 0.32 * smoothstep(1.0, 0.55, s); // hummocks
    } else {
      h = -2.4 * ISLAND.top * (s - 1) * (1 - 0.18 * Math.min(1, s - 1));
    }
    return lerp(base, h, smoothstep(2.3, 1.45, s));
  }

  // World-space height at (x, z). Water level is y = 0.
  function heightAt(x, z, r = warpedRadius(x, z)) {
    const hills = r <= 60 ? 0 : noise.fbm(x * 0.012 + 7.3, z * 0.012 + 3.1, 4) * 17 * smoothstep(60, 185, r);
    const detail = r <= 48 ? 0 : noise.fbm(x * 0.05 + 1.7, z * 0.05 + 9.2, 3) * 1.7 * smoothstep(48, 85, r);
    const rim = 2.8 * smoothstep(52, 80, r);
    const bowl = -4.6 * (1 - smoothstep(26, 62, r));
    // Gentle undulation on the lakebed so the shallows are not a perfect ramp.
    const bed = r >= 62 ? 0 : noise.fbm(x * 0.07 + 13.1, z * 0.07 + 2.9, 2) * 0.35 * (1 - smoothstep(50, 62, r));
    // Hollows in the far hills stay dry meadow instead of dipping below the lake level.
    const base = hills + detail + rim + bowl + bed;
    const floor = 0.6 * smoothstep(64, 86, r);
    return islandShape(x, z, floor > 0 ? Math.max(base, floor) : base);
  }

  /** Radius along bearing theta = atan2(x, z) where the bank first becomes dry. */
  function shoreRadius(theta, lo = 42, hi = 74) {
    const sx = Math.sin(theta), cz = Math.cos(theta);
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (heightAt(sx * mid, cz * mid) < 0) lo = mid; else hi = mid;
    }
    return hi;
  }

  const coords = axisCoords(size / 2, 0.85, 84, 7, 175);
  const N = coords.length - 1;
  const geo = new THREE.PlaneGeometry(1, 1, N, N);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const pathD = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const x = coords[i % (N + 1)];
    const z = coords[Math.floor(i / (N + 1))];
    const r = warpedRadius(x, z);
    const h = heightAt(x, z, r);
    pos.setXYZ(i, x, h, z);

    const e = 1.0;
    const slope = (Math.abs(heightAt(x + e, z) - h) + Math.abs(heightAt(x, z + e) - h)) / e;
    const patch = noise.fbm(x * 0.03 + 21, z * 0.03 + 5, 3) * 0.5 + 0.5;
    const moor = noise.fbm(x * 0.008 + 40, z * 0.008 + 13, 3) * 0.5 + 0.5;
    const speck = noise.fbm(x * 0.9 + 5.5, z * 0.9 + 1.2, 2) * 0.5 + 0.5; // pebble-scale dapple

    let c;
    if (h < -0.12) {
      // Lakebed: olive pebbles in the shallows, quickly falling away to a dark basin
      // so the surface reads as a mirror rather than a milky ring.
      const depth = clamp01((-h - 0.12) / 3.4);
      c = mix3(PAL.bedShallow, PAL.bedMid, smoothstep(0, 0.4, depth));
      c = mix3(c, PAL.bedDeep, smoothstep(0.3, 1, depth));
      c = mix3(c, PAL.pebbleDark, (1 - depth) * smoothstep(0.55, 0.8, speck) * 0.6);
    } else if (h < 0.55) {
      // Narrow beach: wet sand at the waterline, dry gravel above it.
      c = mix3(PAL.wetSand, PAL.gravel, smoothstep(-0.05, 0.4, h));
      c = mix3(c, PAL.pebbleDark, smoothstep(0.5, 0.85, speck) * 0.55);
      const toGrass = smoothstep(0.16, 0.42, h);
      const g = mix3(PAL.meadowA, PAL.meadowB, patch);
      c = mix3(c, g, toGrass);
    } else {
      let g = mix3(PAL.meadowA, PAL.meadowB, patch);
      g = mix3(g, PAL.meadowDry, smoothstep(0.55, 0.8, moor) * 0.65);
      g = g.map((v) => v * lerp(0.78, 1.05, speck));
      // Forest floor: darker green with brown needle litter further from the water.
      const forest = smoothstep(66, 92, r) * lerp(0.55, 1, patch);
      const floor = mix3(PAL.forestFloor, PAL.needles, smoothstep(0.4, 0.75, speck) * 0.6);
      c = mix3(g, floor, forest * 0.85);
      c = mix3(c, PAL.forestFloor, smoothstep(6, 14, h) * 0.5);
    }
    // Islet: moss and crowberry over the till, needle litter under the pines,
    // tussock grass toward the shore; the stony fringe comes from the beach shading.
    const si = islandDist(x, z);
    if (si < 1.2 && h > 0.06) {
      let isle = mix3([0.048, 0.082, 0.025], PAL.forestFloor, patch * 0.6); // deep moss and crowberry
      isle = mix3(isle, PAL.needles, smoothstep(0.45, 0.8, speck) * smoothstep(0.75, 0.35, si) * 0.55);
      isle = mix3(isle, mix3(PAL.meadowB, PAL.meadowDry, 0.2), smoothstep(0.55, 0.9, si) * 0.5);
      isle = isle.map((v) => v * lerp(0.82, 1.08, speck));
      c = mix3(c, isle, smoothstep(1.2, 0.9, si) * smoothstep(0.06, 0.3, h));
    }
    if ((slope > 0.75 && si > 1.15) || h > 15) { // (the islet's banks stay mossy: its boulders carry the rock)
      const k = clamp01(Math.max((slope - 0.75) * 1.4, (h - 15) * 0.2));
      const stone = mix3(PAL.rock, PAL.moss, smoothstep(0.35, 0.7, patch) * 0.5);
      c = mix3(c, stone, Math.min(0.85, k));
    }
    // Trodden gravel path from the pier landing to the cabin: drawn in the shader from this distance.
    pathD[i] = pathDistance(x, z);

    colors[i * 3] = c[0];
    colors[i * 3 + 1] = c[1];
    colors[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('pathD', new THREE.BufferAttribute(pathD, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    flatShading: false
  });
  // AIRFORM: per-pixel ground detail on top of the vertex palette — mottled
  // turf, pebble grain on the beach and lakebed, and a little relief. The fine
  // layers fade out with distance so they never shimmer.
  const lawn = makeLawnTexture();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tLawn = { value: lawn };
    shader.uniforms.uLawnMean = { value: lawn.userData.mean };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTerPos;\nattribute float pathD;\nvarying float vPathD;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vTerPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vPathD = pathD;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vTerPos;
uniform sampler2D tLawn;
uniform vec3 uLawnMean;
float tHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1, 0)), u.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), u.x), u.y);
}
varying float vPathD;
// The islet's normalised distance (1 on its shoreline), as islandDist() in layout.js.
float tIsleDist(vec2 p) {
  vec2 d = p - vec2(${ISLAND.x.toFixed(3)}, ${ISLAND.z.toFixed(3)});
  float c = ${Math.cos(ISLAND.axis).toFixed(5)}, s = ${Math.sin(ISLAND.axis).toFixed(5)};
  float u = (d.x * c + d.y * s) / ${ISLAND.len.toFixed(3)}, v = (-d.x * s + d.y * c) / ${ISLAND.wid.toFixed(3)};
  float th = atan(v, u + 1e-5);
  return length(vec2(u, v)) / (1.0 + 0.12 * sin(3.0 * th + 1.3) + 0.08 * sin(5.0 * th + 0.4) + 0.05 * sin(2.0 * th + 2.1));
}
// One layer of loose stones on a jittered grid of size s metres. Returns the
// stone colour (rgb) and how much of this pixel it covers (a); h is the stone's
// dome height (0..1), shade a contact shadow ringing it, grad the slope of the
// dome in world units for the bump.
vec4 tStones(vec2 p, float s, float density, out float h, out float shade, out vec2 grad) {
  vec2 x = p / s;
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0; vec2 id = vec2(0.0), rn = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 r = g + 0.15 + 0.7 * vec2(tHash(n + g), tHash(n + g + 31.7)) - f;
    float d = dot(r, r);
    if (d < d1) { d1 = d; id = n + g; rn = r; }
  }
  float d = sqrt(d1);
  float on = step(1.0 - density, tHash(id + 7.1));
  float rad = 0.28 + 0.17 * tHash(id + 21.9);
  // Squash each stone a little along its own random axis: pebbles are not discs.
  float ang = tHash(id + 5.5) * 6.283;
  vec2 ax = vec2(cos(ang), sin(ang));
  vec2 rs = vec2(dot(rn, ax), dot(rn, vec2(-ax.y, ax.x)) * 1.35);
  float e = length(rs) / rad;
  // Irregular, slightly angular outlines.
  float sa = atan(rs.y, rs.x);
  e *= 1.0 + 0.12 * sin(sa * 3.0 + tHash(id) * 6.28) + 0.07 * sin(sa * 5.0 + tHash(id + 1.3) * 6.28);
  float cover = on * (1.0 - smoothstep(0.82, 1.0, e));
  h = on * sqrt(max(0.0, 1.0 - e * e));
  shade = on * (1.0 - smoothstep(1.0, 1.5, e)) * (1.0 - cover);
  grad = on * step(e, 1.0) * rn / (rad * rad * max(h, 0.3)) * 0.3;
  float tone = tHash(id + 13.3);
  vec3 col = mix(vec3(0.12, 0.112, 0.103), vec3(0.26, 0.24, 0.208), tone);
  col = mix(col, vec3(0.23, 0.17, 0.12), step(0.8, tHash(id + 3.3)) * 0.7);  // iron-stained ones
  col = mix(col, vec3(0.07, 0.07, 0.076), step(0.88, tHash(id + 9.7)) * 0.7); // dark slate
  col *= 0.78 + 0.32 * h;
  return vec4(col, cover);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float tDist = length(vTerPos - cameraPosition);
  float tFine = 1.0 - smoothstep(14.0, 48.0, tDist);
  float tMid = tNoise(vTerPos.xz * 0.21) * 0.6 + tNoise(vTerPos.xz * 0.53 + 3.1) * 0.4;
  float tGrain = tNoise(vTerPos.xz * 2.3) * 0.55 + tNoise(vTerPos.xz * 5.7 + 7.3) * 0.45;
  float tGreen = clamp((diffuseColor.g - diffuseColor.r) / max(diffuseColor.g, 0.02) * 3.0, 0.0, 1.0); // turf vs sand / stone
  vec3 tDry = diffuseColor.rgb * vec3(1.18, 1.06, 0.78);
  diffuseColor.rgb = mix(diffuseColor.rgb, tDry, tGreen * smoothstep(0.55, 0.85, tMid) * 0.45);
  diffuseColor.rgb *= mix(0.86, 1.12, tMid);
  // Seen from across the lake a meadow is a patchwork: dark tussocks and lush hollows, paler dry
  // knolls, a haze of seed heads. Broad patches a few metres across, on the turf only.
  {
    float tP = tNoise(vTerPos.xz * 0.11 + 7.7) * 0.55 + tNoise(vTerPos.xz * 0.29 + 1.9) * 0.3 + tNoise(vTerPos.xz * 0.8 + 4.4) * 0.15;
    vec3 lush = diffuseColor.rgb * vec3(0.72, 0.84, 0.78);
    vec3 pale = diffuseColor.rgb * vec3(1.22, 1.12, 0.86);
    vec3 tPatch = mix(lush, diffuseColor.rgb, smoothstep(0.3, 0.5, tP));
    tPatch = mix(tPatch, pale, smoothstep(0.6, 0.78, tP) * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, tPatch, tGreen);
  }
  // Meadow: a close-cropped lawn texture at two scales (the larger one breaks up the tiling).
  vec3 tLawnC = (texture2D(tLawn, vTerPos.xz * 0.6).rgb * 0.62 + texture2D(tLawn, vTerPos.xz * 0.13 + 0.37).rgb * 0.38) / uLawnMean;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * clamp(tLawnC, 0.0, 2.2), tGreen);
  diffuseColor.rgb *= mix(1.0, mix(0.8, 1.16, tGrain), tFine * (1.0 - tGreen) * 0.85);
  // Gravel path and pebble beach: packed earth or damp sand with loose stones of two sizes.
  vec2 tStoneGrad = vec2(0.0);
  {
    float en = tNoise(vTerPos.xz * 1.6) * 0.6 + tNoise(vTerPos.xz * 4.1 + 2.0) * 0.4;
    float pathK = 1.0 - smoothstep(0.6 + 0.32 * en, 0.84 + 0.32 * en, vPathD); // ragged grass edge
    // The islet keeps its moss and grass down to a narrow strip of cobbles at the water.
    float isle = 1.0 - smoothstep(1.15, 1.6, tIsleDist(vTerPos.xz));
    float beachTop = mix(0.6, 0.3, isle);
    float beachK = (1.0 - tGreen) * (1.0 - smoothstep(beachTop - 0.28, beachTop, vTerPos.y)) * smoothstep(-1.8, -0.7, vTerPos.y);
    float k = max(pathK, beachK);
    if (k > 0.002) {
      bool onPath = pathK >= beachK;
      vec3 soil = mix(vec3(0.19, 0.152, 0.11), vec3(0.25, 0.212, 0.158), tNoise(vTerPos.xz * 0.8));
      soil *= 0.84 + 0.26 * tNoise(vTerPos.xz * 6.5);
      vec3 sand = mix(vec3(0.27, 0.247, 0.2), vec3(0.165, 0.152, 0.122), smoothstep(0.3, -0.1, vTerPos.y));
      sand *= mix(1.0, 0.58, isle); // the islet's shore is dark, wave-washed cobble rather than sand
      vec3 col = onPath ? soil : sand;
      // Feet wear stones out of the middle of the path; the beach grows stonier up the bank.
      float dens = onPath ? mix(0.62, 0.3, 1.0 - smoothstep(0.15, 0.5, vPathD)) : mix(mix(0.35, 0.7, smoothstep(-0.6, 0.35, vTerPos.y)), 0.92, isle);
      float nearS = 1.0 - smoothstep(6.0, 18.0, tDist), nearB = 1.0 - smoothstep(12.0, 38.0, tDist);
      float nearG = 1.0 - smoothstep(3.0, 9.0, tDist);
      float hg, sg, hs, ss, hb, sb; vec2 gg, gs, gb;
      vec4 grit = tStones(vTerPos.xz + 9.1, 0.022, 0.8, hg, sg, gg);
      vec4 small = tStones(vTerPos.xz, 0.05, dens, hs, ss, gs);
      vec4 big = tStones(vTerPos.xz + 3.7, 0.15, dens * 0.5, hb, sb, gb);
      vec3 far = mix(col, vec3(0.19, 0.178, 0.16), dens * 0.5);
      vec3 near = mix(col * (1.0 - 0.15 * sg), grit.rgb, grit.a * 0.85);
      near = mix(col * mix(0.94, 1.0, nearG), near, nearG);
      near *= 1.0 - 0.22 * ss;
      near = mix(near, small.rgb, small.a);
      near = mix(col, near, nearS) * (1.0 - 0.3 * sb * nearB);
      near = mix(near, big.rgb, big.a * nearB);
      col = mix(far, near, max(nearS, nearB));
      // Wet stones darken at the waterline; underwater they take on the lake's green.
      col *= mix(1.0, 0.72, smoothstep(0.22, 0.0, vTerPos.y));
      col *= mix(vec3(1.0), vec3(0.62, 0.78, 0.72), smoothstep(0.0, -1.2, vTerPos.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, col, k);
      tStoneGrad = (gs * small.a * nearS * 0.7 + gb * big.a * nearB) * k;
    }
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec2 q = vTerPos.xz * 0.9;
    float e = 0.25, c0 = tNoise(q);
    vec2 g = vec2(tNoise(q + vec2(e, 0.0)) - c0, tNoise(q + vec2(0.0, e)) - c0) / e;
    normal = normalize(normal - (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz * 0.12 * tFine);
    normal = normalize(normal - (viewMatrix * vec4(tStoneGrad.x, 0.0, tStoneGrad.y, 0.0)).xyz);
  }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  // Turf is a tangle of blades, not a sheet: they shade and hide each other, so at grazing
  // angles it does not mirror the sky the way a smooth surface of the same roughness would.
  reflectedLight.indirectSpecular *= mix(1.0, 0.25, tGreen);
  reflectedLight.directSpecular *= mix(1.0, 0.5, tGreen);`);
  };
  mat.customProgramCacheKey = () => 'lake-terrain-detail-6';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  /** The meadow palette's patch and dry-moor fields at (x, z), 0..1, as the vertex colours use them. */
  const meadowAt = (x, z) => [noise.fbm(x * 0.03 + 21, z * 0.03 + 5, 3) * 0.5 + 0.5, noise.fbm(x * 0.008 + 40, z * 0.008 + 13, 3) * 0.5 + 0.5];
  return { mesh, heightAt, shoreRadius, meadowAt };
}
