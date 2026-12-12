// 镜湖 boulders: weathered granite for the shore, the meadows and the islet,
// and the flat landing stone at the foot of the cabin stair.
// A boulder is a domain-warped lump trimmed by a few rounded fracture planes,
// so it has broad faces and soft edges instead of a dented-ball outline. The
// surface is shaded per pixel in world space: granite grains, crustose lichen,
// moss on forest stones, rain streaks and a wet band at the waterline. The
// finest detail fades out before it is smaller than a pixel.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../sim/rng.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Polynomial smooth minimum: min(a, b) with the corner rounded over k. */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Seeded 3D value noise; fbm returns roughly [-1, 1]. */
function noise3(seed) {
  const rand = mulberry32(seed);
  const perm = new Uint16Array(512), val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = rand(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const lat = (x, y, z) => val[perm[perm[perm[x & 255] + (y & 255)] + (z & 255)]];
  const fade = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const n = (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    return lerp(
      lerp(lerp(lat(xi, yi, zi), lat(xi + 1, yi, zi), u), lerp(lat(xi, yi + 1, zi), lat(xi + 1, yi + 1, zi), u), v),
      lerp(lerp(lat(xi, yi, zi + 1), lat(xi + 1, yi, zi + 1), u), lerp(lat(xi, yi + 1, zi + 1), lat(xi + 1, yi + 1, zi + 1), u), v), w);
  };
  return {
    fbm(x, y, z, octaves = 3) {
      let s = 0, a = 1, norm = 0;
      for (let i = 0; i < octaves; i++) {
        s += a * (n(x, y, z) * 2 - 1); norm += a; a *= 0.5;
        x = x * 2.03 + 1.7; y = y * 2.03 + 3.1; z = z * 2.03 + 5.3;
      }
      return s / norm;
    },
  };
}

const cache = new Map();

/**
 * Boulder about one unit across (radius ~1, a little squat), resting on a
 * flattened underside near y = -0.24. The same seed gives the same shape at
 * every detail level, so switching levels does not change the outline.
 * flatTop levels the top at that height (a stepping slab).
 * Attributes: position, normal, color (granite tone, pits darkened, the foot
 * earth-stained). Cached; clone before transforming.
 */
export function boulderGeometry(seed, detail, { flatTop = null } = {}) {
  const key = seed + ':' + detail + ':' + flatTop;
  if (cache.has(key)) return cache.get(key);
  const nz = noise3(seed * 9973 + 17);
  const rand = mulberry32(seed * 7 + 3);
  const cuts = [];
  for (let i = 0, n = 6 + Math.floor(rand() * 3); i < n; i++) {
    const d = new THREE.Vector3(rand() * 2 - 1, rand() * 1.3 - 0.3, rand() * 2 - 1).normalize();
    cuts.push({ d, at: 0.74 + rand() * 0.2 });
  }
  const squash = 0.7 + rand() * 0.16;
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes.position, v = new THREE.Vector3();
  const pit = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    // Broad lumps on a warped domain, so the bulges are not all round.
    const wx = v.x + 0.3 * nz.fbm(v.x * 1.2 + 4.1, v.y * 1.2, v.z * 1.2, 2);
    const wy = v.y + 0.3 * nz.fbm(v.x * 1.2, v.y * 1.2 + 8.3, v.z * 1.2, 2);
    const wz = v.z + 0.3 * nz.fbm(v.x * 1.2, v.y * 1.2, v.z * 1.2 + 2.9, 2);
    let r = 1 + 0.2 * nz.fbm(wx * 1.25, wy * 1.25, wz * 1.25, 3);
    // Old fracture faces, their edges rounded off by weathering.
    for (const c of cuts) {
      const along = v.dot(c.d);
      if (along > 0.12) r = smin(r, c.at / along, 0.13);
    }
    // Knobs and hollows, then fine pitting (the finest only shows on the near level).
    const knob = nz.fbm(v.x * 4.3 + 11, v.y * 4.3, v.z * 4.3 + 7, 3);
    const fine = nz.fbm(v.x * 12 + 3, v.y * 12 + 9, v.z * 12, 2);
    r += 0.038 * knob + 0.01 * fine;
    pit[i] = smooth(0.05, -0.45, knob) * 0.7 + smooth(0.1, -0.5, fine) * 0.3;
    let y = v.y * r * squash;
    if (flatTop !== null) y = smin(y, flatTop, 0.07);
    if (y < -0.24) y = -0.24 + (y + 0.24) * 0.3; // flattened underside, buried in the ground
    p.setXYZ(i, v.x * r, y, v.z * r);
  }
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Cool to warm grey, with a few rust-stained patches.
    const tone = nz.fbm(x * 1.8 + 40, y * 1.8, z * 1.8, 3) * 0.5 + 0.5;
    let r = 0.335 + 0.04 * tone, gg = 0.33 + 0.032 * tone, b = 0.305 + 0.016 * tone;
    const rust = smooth(0.32, 0.62, nz.fbm(x * 2.4 + 70, y * 2.4, z * 2.4, 3)) * 0.4;
    r += (0.37 - r) * rust; gg += (0.3 - gg) * rust; b += (0.23 - b) * rust;
    const k = (1 - 0.25 * pit[i]) * (1 - 0.4 * smooth(0.02, -0.26, y));
    col[i * 3] = r * k; col[i * 3 + 1] = gg * k; col[i * 3 + 2] = b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

// Integer-hash value noise: stable at any world coordinate (no sin/fract banding).
const BOULDER_NOISE = `
uint bdHash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x;
}
float bdH(vec3 i) { return float(bdHash(uvec3(ivec3(i) + 32768))) * (1.0 / 4294967295.0); }
float bdN(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bdH(i), bdH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(bdH(i + vec3(0.0, 1.0, 0.0)), bdH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(bdH(i + vec3(0.0, 0.0, 1.0)), bdH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(bdH(i + vec3(0.0, 1.0, 1.0)), bdH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float bdF(vec3 p) { return (bdN(p) * 0.5714 + bdN(p * 2.03 + 3.1) * 0.2857 + bdN(p * 4.11 + 7.7) * 0.1429); }`;

/**
 * Granite surface for boulder geometry baked in world-ready meshes. Reads the
 * vertex colours and a float attribute aMoss (0 bare .. 1 thick moss on top;
 * negative for a trodden stone that grows neither lichen nor moss).
 */
export function boulderMaterial(key = 'boulder') {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMoss;\nvarying vec3 vBdP;\nvarying vec3 vBdN;\nvarying float vBdMoss;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vBdP = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vBdN = normalize(mat3(modelMatrix) * objectNormal);
  vBdMoss = aMoss;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBdP;\nvarying vec3 vBdN;\nvarying float vBdMoss;\n' + BOULDER_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec3 bdP = vBdP;
  vec3 bdNw = normalize(vBdN);
  float bdPx = length(fwidth(bdP));                       // world size of a pixel here
  float bdMid = 1.0 - smoothstep(14.0, 50.0, length(vViewPosition));
  float bdGrainVis = 1.0 - smoothstep(0.0022, 0.0065, bdPx); // mineral grains, ~5 mm
  float bdFineVis = 1.0 - smoothstep(0.006, 0.02, bdPx);     // fine texture, ~2 cm
  // Broad tonal patches.
  diffuseColor.rgb *= mix(0.86, 1.1, bdF(bdP * 0.9));
  // Granite: dark mica and pale feldspar grains over a fine mottle.
  float bdMica = smoothstep(0.68, 0.78, bdN(bdP * 170.0)) * bdGrainVis;
  float bdSpar = smoothstep(0.7, 0.8, bdN(bdP * 140.0 + 19.0)) * bdGrainVis;
  float bdMottle = bdN(bdP * 45.0);
  diffuseColor.rgb *= 1.0 - 0.38 * bdMica;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.32 + 0.03, bdSpar * 0.5);
  diffuseColor.rgb *= mix(1.0, mix(0.88, 1.07, bdMottle), bdFineVis);
  float bdCoarse = bdN(bdP * 19.0 + 3.0);
  diffuseColor.rgb *= mix(1.0, mix(0.9, 1.06, bdCoarse), 1.0 - smoothstep(0.012, 0.04, bdPx));
  // Relief in metres, turned into a bump below.
  float bdHeight = 0.016 * bdF(bdP * 2.6 + 31.0) + 0.006 * bdF(bdP * 9.0 + 5.0) + 0.0022 * bdMottle * bdFineVis + 0.0005 * (bdSpar - bdMica);
  // Faint rain streaks down the steep faces.
  float bdSide = 1.0 - smoothstep(0.3, 0.75, abs(bdNw.y));
  diffuseColor.rgb *= 1.0 - 0.15 * smoothstep(0.52, 0.8, bdN(vec3(bdP.x * 8.0, bdP.y * 0.7, bdP.z * 8.0) + 5.0)) * bdSide;
  // Lichen keeps above the splash zone, on faces open to the sky.
  float bdDry = smoothstep(0.28, 0.65, bdP.y);
  float bdUp = smoothstep(-0.1, 0.5, bdNw.y) * step(0.0, vBdMoss);
  vec3 bdLq = bdP * 6.0 + (vec3(bdN(bdP * 17.0), bdN(bdP * 17.0 + 7.0), bdN(bdP * 17.0 + 13.0)) - 0.5) * 0.7;
  float bdLf = bdF(bdLq + 11.0);
  float bdLichen = smoothstep(0.61, 0.64, bdLf) * bdUp * bdDry * bdMid * (1.0 - 0.6 * clamp(vBdMoss * 1.6, 0.0, 1.0));
  vec3 bdLc = mix(vec3(0.5, 0.51, 0.45), vec3(0.42, 0.47, 0.4), bdN(bdP * 2.3 + 3.0));
  bdLc *= mix(1.0, mix(0.82, 1.06, bdN(bdP * 90.0)), bdGrainVis);                  // areolate crust
  bdLc *= 1.0 - 0.15 * (smoothstep(0.61, 0.625, bdLf) - smoothstep(0.625, 0.66, bdLf)); // darker rim
  diffuseColor.rgb = mix(diffuseColor.rgb, bdLc * mix(0.85, 1.0, bdMottle), bdLichen * 0.5);
  bdHeight += 0.0006 * bdLichen;
  // Small dark lichen dots and the odd orange rosette.
  float bdDots = smoothstep(0.72, 0.75, bdF(bdP * 14.0 + 23.0)) * bdUp * bdDry * bdMid;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.09, 0.085), bdDots * 0.4);
  float bdOrange = smoothstep(0.84, 0.87, bdN(bdP * 12.0 + 41.0)) * smoothstep(0.84, 0.9, bdN(bdP * 1.3 + 9.0)) * smoothstep(0.35, 0.8, bdNw.y) * bdUp * bdDry * bdMid;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.4, 0.14), bdOrange * 0.45);
  // Moss cushions on the tops of forest and meadow stones.
  float bdMf = 0.5 * smoothstep(0.25, 0.9, bdNw.y) + 0.5 * bdF(bdP * 3.0 + 60.0) + 0.07 * (bdN(bdP * 40.0) - 0.5);
  float bdMoss = smoothstep(1.06 - vBdMoss, 1.18 - vBdMoss, bdMf) * step(0.01, vBdMoss) * smoothstep(0.15, 0.45, bdP.y);
  vec3 bdMc = mix(vec3(0.075, 0.1, 0.035), vec3(0.15, 0.19, 0.06), bdN(bdP * 24.0 + 2.0)) * mix(0.8, 1.1, bdN(bdP * 70.0) * bdFineVis + 0.5 * (1.0 - bdFineVis));
  bdMc = mix(bdMc, vec3(0.2, 0.17, 0.09), smoothstep(0.6, 0.8, bdN(bdP * 6.0 + 9.0)) * 0.35); // dry, browner tufts
  diffuseColor.rgb = mix(diffuseColor.rgb, bdMc, bdMoss * 0.92);
  bdHeight += bdMoss * (0.004 + 0.004 * bdN(bdP * 30.0) * bdFineVis);
  // Wet, darker band at the waterline; a brownish-green film below it.
  float bdWet = 1.0 - smoothstep(0.0, 0.2, bdP.y);
  diffuseColor.rgb *= mix(1.0, 0.58, bdWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.72, 0.52), smoothstep(0.0, -0.35, bdP.y) * 0.6);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.97, max(bdLichen, bdMoss));
  roughnessFactor *= mix(1.0, 0.42, bdWet * step(-0.05, bdP.y));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // Bump from the relief height (metres) with screen-space derivatives.
    vec3 bdSx = dFdx(-vViewPosition), bdSy = dFdy(-vViewPosition);
    vec3 bdR1 = cross(bdSy, normal), bdR2 = cross(normal, bdSx);
    float bdDet = dot(bdSx, bdR1) * faceDirection;
    vec3 bdGrad = sign(bdDet) * (dFdx(bdHeight) * bdR1 + dFdy(bdHeight) * bdR2);
    vec3 bdN = abs(bdDet) * normal - bdGrad; // zero where the screen derivatives degenerate: keep the plain normal there
    normal = dot(bdN, bdN) > 1e-20 ? normalize(bdN) : normal;
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-' + key;
  return mat;
}

/** Copy of a boulder geometry placed by matrix m, its colours tinted and a moss amount attached. */
export function placedBoulder(geo, m, tint, moss) {
  const g = geo.clone().applyMatrix4(m);
  const c = g.attributes.color, l = (tint.r + tint.g + tint.b) / 3;
  const tr = (tint.r + l) / 2, tg = (tint.g + l) / 2, tb = (tint.b + l) / 2;
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tr, c.getY(i) * tg, c.getZ(i) * tb);
  g.setAttribute('aMoss', new THREE.BufferAttribute(new Float32Array(c.count).fill(moss), 1));
  return g;
}
