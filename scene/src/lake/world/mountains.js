// 镜湖 backdrop: a ring of snow-capped peaks beyond the forested hills, so the
// lake has an alpine skyline to mirror, and a taller, hazier range behind it.
// AIRFORM: a dense, smooth-shaded heightfield. Ridged noise on a warped domain
// raises crests that meander instead of repeating like saw teeth, an
// erosion-style fBm (octaves damped where the slope is already steep) carves
// gullies and spurs, and two curvature scales darken the hollows.
// Per pixel, in world space: granite walls split by a crack network running
// down the fall line, pale scree fans under the cliffs, spruce forest (single
// crowns you can count from the pier) up to a ragged treeline, alpine turf,
// and snow that lies on ledges and fills the couloirs. The finest layers fade
// with the size of a pixel, so nothing shimmers. The heightfield is also a
// texture, so each pixel marches toward the sun and falls into the shadow of
// the ridges in front of it; the haze is thickest low down and takes the
// colour of the sky just above the horizon, so the bases fade and the crests
// stand clear.
import * as THREE from 'three';
import { SKY_GLSL } from './skyShade.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Value noise with analytic derivatives, values in [-1, 1]. */
function makeNoise(seed) {
  const hash = (ix, iz) => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return ((h >>> 0) / 4294967295) * 2 - 1;
  };
  const out = { v: 0, dx: 0, dz: 0 };
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const dux = 30 * fx * fx * (fx * (fx - 2) + 1), duz = 30 * fz * fz * (fz * (fz - 2) + 1);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
    const k1 = b - a, k2 = c - a, k3 = a - b - c + d;
    out.v = a + k1 * ux + k2 * uz + k3 * ux * uz;
    out.dx = dux * (k1 + k3 * uz);
    out.dz = duz * (k2 + k3 * ux);
    return out;
  };
}

const PARS = /* glsl */`
${SKY_GLSL}
varying vec3 vMtnPos;
varying vec3 vMtnNrm;
uniform sampler2D uMtnH;
uniform vec4 uMtnRing;   // inner radius, outer radius, rings, columns
uniform float uMtnMaxH;
uniform vec3 uMtnSun;    // world direction toward the sun (or moon)
uniform vec3 uMtnHaze;   // haze density per metre at the waterline, scale height, extra
uniform float uMtnSnow;  // mean snow line
float mHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float mNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mHash(i), mHash(i + vec2(1, 0)), u.x), mix(mHash(i + vec2(0, 1)), mHash(i + vec2(1, 1)), u.x), u.y);
}
float mFbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * mNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s / 0.9375;
}
// Nearest jittered point of a unit grid: x = distance, y = its random id, zw = vector to it.
vec4 mCell(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float m = 9.0, id = 0.0; vec2 to = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 r = g + 0.15 + 0.7 * vec2(mHash(i + g), mHash(i + g + 19.1)) - f;
    float d = dot(r, r);
    if (d < m) { m = d; id = mHash(i + g + 7.7); to = r; }
  }
  return vec4(sqrt(m), id, to);
}
// Flutes on a wall: 1 on a rib, 0 down the gully between two (long down the fall line).
float mFlute(vec2 p) { float n = mNoise(p) * 0.65 + mNoise(p * 2.03 + 5.1) * 0.35; return 1.0 - abs(n * 2.0 - 1.0); }
// Height of this range's heightfield under a world point (bilinear, from the texture).
float mtnHeight(vec2 xz) {
  float r = length(xz);
  float vv = clamp((r - uMtnRing.x) / (uMtnRing.y - uMtnRing.x), 0.0, 1.0);
  float j = uMtnRing.z * pow(vv, 0.8695652);
  float u = atan(xz.x, xz.y) * 0.15915494 + 0.5 / uMtnRing.w;
  float h = texture2D(uMtnH, vec2(u, (j + 0.5) / (uMtnRing.z + 1.0))).r;
  return r > uMtnRing.y ? -100.0 : h;
}
// Soft shadow: march toward the light and keep the closest miss over the ridges.
float mtnShadow(vec3 P, vec3 L) {
  if (L.y < 0.02) return 0.0;
  float res = 1.0, t = 2.0;
  for (int i = 0; i < MTN_STEPS; i++) {
    vec3 Q = P + L * t;
    if (Q.y > uMtnMaxH) break;
    float d = Q.y + 0.7 - mtnHeight(Q.xz);
    res = min(res, 7.0 * d / t);
    if (res <= 0.0) break;
    t += max(1.6, t * 0.2);
  }
  return smoothstep(0.0, 1.0, res);
}`;

const COLOR = /* glsl */`#include <color_fragment>
  float mSteep = 0.0, mSnow = 0.0, mFine = 0.0, mForest = 0.0, mRib = 0.5, mWx = 0.5;
  vec4 mCrown = vec4(1.0, 0.0, 0.0, 0.0);
  {
    vec3 P = vMtnPos;
    vec3 Nw = normalize(vMtnNrm);
    float up = clamp(Nw.y, 0.0, 1.0);
    // Metres per pixel: the finest layers fade before they could shimmer.
    float foot = max(length(dFdx(P)), length(dFdy(P)));
    mFine = 1.0 - smoothstep(0.5, 1.6, foot);
    float n1 = mFbm(P.xz * 0.011);
    float n2 = mFbm(P.xz * 0.045 + 9.0);
    float n3 = mNoise(P.xz * 0.21 + P.y * 0.15);
    // Walls facing mostly east-west carry the crack field on (z, y), north-south ones on (x, y).
    vec2 wxz = pow(abs(Nw.xz) + 1e-3, vec2(4.0));
    mWx = wxz.x / (wxz.x + wxz.y);
    mSteep = smoothstep(0.8, 0.42, up);
    float jt = mix(mFlute(vec2(P.x * 0.11 + 31.0, P.y * 0.018 + 7.0)), mFlute(vec2(P.z * 0.11, P.y * 0.018)), mWx);
    mRib = jt;
    float crack = (1.0 - smoothstep(0.0, 0.2, jt)) * mSteep;
    float rib = smoothstep(0.35, 0.9, jt);
    // Granite: cool grey, warmer iron-stained slabs, darker blocks; ribs stand pale, cracks dark.
    vec3 rock = mix(vec3(0.19, 0.198, 0.208), vec3(0.29, 0.262, 0.228), smoothstep(0.3, 0.8, n1));
    rock = mix(rock, vec3(0.26, 0.2, 0.16), smoothstep(0.62, 0.9, mFbm(P.xz * 0.006 + 17.0)) * 0.6); // iron-stained flanks
    rock = mix(rock, vec3(0.12, 0.122, 0.128), smoothstep(0.55, 0.85, n2) * 0.5);
    // Bedding: alternate paler and darker layers up the walls.
    float bands = sin((P.y + P.x * 0.03 - P.z * 0.02 + n1 * 14.0) * 0.74) * 0.5 + 0.5;
    rock *= mix(1.0, mix(0.82, 1.1, bands), mSteep * 0.8);
    rock *= mix(1.0, mix(0.74, 1.14, rib), mSteep) * mix(0.9, 1.08, n3);
    rock *= mix(1.0, mix(0.8, 1.15, mNoise(P.xz * 0.9 + P.y * 0.7)) * mix(0.88, 1.08, mNoise(vec2(P.x + P.z, P.y) * 2.3)), mFine);
    rock *= 1.0 - crack * 0.4;
    // Lichen and dust lighten the ledges that face the sky.
    rock = mix(rock, vec3(0.34, 0.33, 0.3), smoothstep(0.62, 0.86, up) * smoothstep(0.45, 0.8, n3) * 0.35);
    // Pale scree fans on the mid slopes below the cliffs, grainy up close.
    float scree = smoothstep(0.5, 0.64, up) * (1.0 - smoothstep(0.78, 0.9, up)) * smoothstep(0.35, 0.62, n2 + (n3 - 0.5) * 0.3);
    vec3 screeC = vec3(0.31, 0.3, 0.28) * mix(1.0, mix(0.8, 1.12, mNoise(P.xz * 1.1)), mFine);
    vec3 col = mix(rock, screeC, scree * 0.75);
    // Below the treeline: spruce in broken stands (one crown every ~5 m), alpine turf in the clearings.
    float treeLine = 62.0 + n1 * 30.0 + (n2 - 0.5) * 14.0;
    mCrown = mCell(P.xz * 0.26 + vec2(mNoise(P.xz * 0.05), mNoise(P.zx * 0.05 + 3.0)) * 1.5);
    float crown = 1.0 - smoothstep(0.22, 0.62, mCrown.x);
    float stands = smoothstep(0.32, 0.56, mFbm(P.xz * 0.03 + 4.0) + (1.0 - smoothstep(treeLine - 34.0, treeLine - 8.0, P.y)) * 0.65);
    mForest = (1.0 - smoothstep(treeLine - 8.0, treeLine + 4.0, P.y + (mCrown.y - 0.5) * 10.0)) * smoothstep(0.28, 0.52, up) * stands;
    float gap = mix(crown, 0.75, 1.0 - smoothstep(1.0, 3.0, foot)); // far off, crowns and gaps average out
    vec3 canopy = mix(vec3(0.02, 0.032, 0.022), vec3(0.05, 0.078, 0.042) * mix(0.75, 1.25, mCrown.y), gap);
    float turfK = smoothstep(treeLine - 16.0, treeLine, P.y) * (1.0 - smoothstep(treeLine + 24.0, treeLine + 44.0, P.y)) * smoothstep(0.64, 0.86, up) * smoothstep(0.28, 0.6, n2);
    vec3 turf = mix(vec3(0.075, 0.085, 0.035), vec3(0.14, 0.13, 0.065), n3);
    col = mix(col, turf, turfK * 0.85);
    col = mix(col, canopy, mForest);
    // Snow lies on the ledges above the line, streams down the couloirs and leaves the steep ribs bare.
    float snowLine = uMtnSnow + n1 * 26.0 + (n2 - 0.5) * 16.0;
    float above = P.y - snowLine;
    float gully = max(smoothstep(0.9, 0.66, vColor.r), crack * 0.45);
    float hold = smoothstep(0.56, 0.7, up + (n3 - 0.5) * 0.14 + gully * 0.24 - mSteep * rib * 0.12);
    float snowK = smoothstep(-3.0, 2.0, above + gully * 22.0) * hold;
    snowK = max(snowK, smoothstep(28.0, 58.0, above) * smoothstep(0.42, 0.58, up + gully * 0.3 + (n2 - 0.5) * 0.2));
    snowK = clamp(snowK, 0.0, 1.0) * (1.0 - mForest);
    mSnow = snowK;
    vec3 snow = vec3(0.86, 0.885, 0.92) * mix(0.93, 1.02, n3);
    col = mix(col, snow, snowK);
    diffuseColor.rgb = col * mix(vColor, vec3(1.0), snowK * 0.6 + mForest * 0.3);
  }`;

const NORMAL = /* glsl */`#include <normal_fragment_maps>
  {
    vec3 P = vMtnPos;
    // Broad relief, everywhere.
    vec2 q = P.xz * 0.09;
    float e = 0.35, c0 = mFbm(q);
    vec2 g = vec2(mFbm(q + vec2(e, 0.0)) - c0, mFbm(q + vec2(0.0, e)) - c0) / e;
    vec3 gw = vec3(g.x, 0.0, g.y) * (0.25 + mSteep * 0.5) * (1.0 - mSnow * 0.6) * (1.0 - mForest);
    // Blocky grit a metre or two across, up close.
    vec2 q2 = P.xz * 0.55 + P.y * 0.3;
    float c2 = mNoise(q2);
    gw += vec3(mNoise(q2 + vec2(0.25, 0.0)) - c2, 0.0, mNoise(q2 + vec2(0.0, 0.25)) - c2) * 2.2 * mFine * (1.0 - mSnow) * (1.0 - mForest);
    // Ribs between the cracks: the crack field's slope across each wall.
    float es = 0.6;
    float rx = (mFlute(vec2((P.x + es) * 0.11 + 31.0, P.y * 0.018 + 7.0)) - mFlute(vec2(P.x * 0.11 + 31.0, P.y * 0.018 + 7.0))) / es;
    float rz = (mFlute(vec2((P.z + es) * 0.11, P.y * 0.018)) - mFlute(vec2(P.z * 0.11, P.y * 0.018))) / es;
    gw += vec3(rx * (1.0 - mWx), 0.0, rz * mWx) * 3.2 * mSteep * (1.0 - mSnow * 0.7);
    // Tree crowns are small domes, lit on the side toward the sun.
    gw += vec3(mCrown.z, 0.0, mCrown.w) * (1.0 - smoothstep(0.3, 0.62, mCrown.x)) * 0.7 * mForest * mFine;
    normal = normalize(normal - (viewMatrix * vec4(gw, 0.0)).xyz);
  }`;

export function createMountains({
  seed = 8128, rIn = 236, rOut = 470, around = 1080, rings = 124,
  scale = 165, detailScale = 95, base = 18, amp = 128, detailAmp = 26,
  grand = [0.74, 0.34], front = 0.7, back = [0.72, 0.78],
  haze = 1, snowLine = 70, steps = 26, name = 'mountains', sky,
} = {}) {
  const noised = makeNoise(seed);
  const noised2 = makeNoise(seed + 77);
  const warpN = makeNoise(seed + 191);

  /**
   * Sharp crests: ridged multifractal on a warped domain, each octave weighted
   * by the one before. The warp makes the crests meander, and the weak high
   * octaves leave them jagged rather than toothed.
   */
  function ridged(x, z) {
    const wx = warpN(x * 0.75 + 5.2, z * 0.75 + 1.3).v, wz = warpN(x * 0.75 + 9.1, z * 0.75 + 3.7).v;
    let px = x + wx * 0.32, pz = z + wz * 0.32;
    let sum = 0, a = 0.56, w = 1, f = 1;
    for (let i = 0; i < 5; i++) {
      let r = 1 - Math.abs(noised(px * f, pz * f).v);
      r *= r;
      r *= w;
      w = Math.min(1, r * 1.5);
      sum += r * a;
      a *= i === 0 ? 0.48 : 0.4;
      f *= 2.07;
      const t = px; px = 0.8 * px - 0.6 * pz + 0.37; pz = 0.6 * t + 0.8 * pz - 0.21; // rotate and shift octaves
    }
    return sum;
  }

  /** Eroded detail: octaves fade out where the accumulated slope is steep. */
  function eroded(x, z) {
    let a = 0, b = 1, dx = 0, dz = 0, px = x, pz = z;
    for (let i = 0; i < 8; i++) {
      const n = noised2(px, pz);
      dx += n.dx; dz += n.dz;
      a += b * n.v / (1 + dx * dx + dz * dz);
      b *= 0.5;
      const t = px; px = (0.8 * px - 0.6 * pz) * 2 + 0.31; pz = (0.6 * t + 0.8 * pz) * 2 + 0.67;
    }
    return a;
  }

  // Keep the view north over the water the grandest; lower the range behind the cabin.
  const grandeur = (theta) => grand[0] + grand[1] * Math.cos(theta - Math.PI);

  // Bedding: the range is layered rock. Where it is steep, each layer stands as a
  // cliff band over a ledge that holds scree and snow; the layers dip a little,
  // their thickness wanders, and some flanks are more strongly layered than others.
  const bedN = makeNoise(seed + 313);
  const terrace = (h, x, z) => {
    const w = bedN(x * 0.012, z * 0.012).v;
    // (The phase wanders, so a ridge crossing the layers steps irregularly, not like saw teeth.)
    const thick = 8.5 + 3 * w, dip = x * 0.03 - z * 0.02 + w * 6 + bedN(x * 0.034 + 13, z * 0.034 + 29).v * 7;
    const t = (h + dip) / thick;
    const fl = Math.floor(t), fr = t - fl;
    const s = fr < 0.58 ? fr * 0.22 / 0.58 : 0.22 + 0.78 * smooth(0.58, 1, fr);
    const k = Math.min(1, Math.max(0, 0.5 + 0.35 * bedN(x * 0.021 + 7, z * 0.021 + 3).v)) * smooth(6, 40, h);
    return h + ((fl + s) * thick - dip - h) * k;
  };

  const heightAt = (x, z, v, th) => {
    const f = smooth(0, front, v);
    const b = 1 - smooth(back[0], 1, v) * back[1];
    const crest = ridged(x / scale + 3.1, z / scale + 7.7);
    const detail = eroded(x / detailScale + 11.3, z / detailScale + 2.9);
    const lift = base + crest * amp * grandeur(th) + detail * detailAmp * (1.05 - crest * 0.35);
    return terrace(-16 + lift * Math.pow(f, 2.1) * b, x, z);
  };

  const cols = around + 1, rows = rings + 1;
  const pos = new Float32Array(cols * rows * 3);
  const H = new Float32Array(cols * rows);
  let maxH = -16;
  for (let j = 0; j < rows; j++) {
    // Rings are denser toward the front where the crests are seen closest.
    const v = Math.pow(j / rings, 1.15);
    for (let i = 0; i < cols; i++) {
      const th = (i / around) * Math.PI * 2;
      const r = rIn + (rOut - rIn) * v;
      const x = Math.sin(th) * r, z = Math.cos(th) * r;
      const h = heightAt(x, z, v, th);
      const k = j * cols + i;
      H[k] = h;
      maxH = Math.max(maxH, h);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    }
  }
  {
    const src = H.slice();
    const get = (i, j) => src[Math.min(rows - 1, Math.max(0, j)) * cols + ((i + around) % around)];
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 0; i < cols; i++) {
        const h = (4 * get(i, j) + 2 * (get(i - 1, j) + get(i + 1, j) + get(i, j - 1) + get(i, j + 1)) + get(i - 1, j - 1) + get(i + 1, j - 1) + get(i - 1, j + 1) + get(i + 1, j + 1)) / 16;
        const k = j * cols + i;
        H[k] = h; pos[k * 3 + 1] = h;
      }
    }
  }
  // Hollows and gullies collect shade; crests and spurs catch the sky (two scales: gullies and couloirs).
  const ao = new Float32Array(cols * rows * 3);
  const at = (i, j) => H[Math.min(rows - 1, Math.max(0, j)) * cols + ((i + around) % around)];
  const ringStep = around / 720;
  const near = [[3, 0], [-3, 0], [0, 2], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]].map(([a, b]) => [Math.round(a * ringStep), Math.round(b * ringStep)]);
  const wide = near.map(([a, b]) => [a * 3, b * 3]);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let s = 0, sw = 0;
      for (let k = 0; k < 8; k++) { s += at(i + near[k][0], j + near[k][1]); sw += at(i + wide[k][0], j + wide[k][1]); }
      const h = H[j * cols + i];
      const curv = (h - s / 8) * 0.065 + (h - sw / 8) * 0.022; // > 0 on ridges, < 0 in hollows
      const k = Math.min(1.1, Math.max(0.42, 0.88 + curv));
      ao[(j * cols + i) * 3] = ao[(j * cols + i) * 3 + 1] = ao[(j * cols + i) * 3 + 2] = k;
    }
  }
  const index = new Uint32Array(rings * around * 6);
  let n = 0;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      index[n++] = a; index[n++] = c; index[n++] = b; index[n++] = b; index[n++] = c; index[n++] = d; // counter-clockwise seen from above
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(ao, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  // Seam: the first and last columns share a position; give them one normal.
  const nrm = geo.attributes.normal;
  for (let j = 0; j < rows; j++) {
    const a = j * cols, b = a + around;
    const nx = nrm.getX(a) + nrm.getX(b), ny = nrm.getY(a) + nrm.getY(b), nz = nrm.getZ(a) + nrm.getZ(b);
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm.setXYZ(a, nx / l, ny / l, nz / l);
    nrm.setXYZ(b, nx / l, ny / l, nz / l);
  }
  geo.computeBoundingSphere();

  // The same heights as a texture (half floats filter on every WebGL2 device):
  // columns wrap around the ring, rows run outward.
  const half = new Uint16Array(around * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < around; i++) half[j * around + i] = THREE.DataUtils.toHalfFloat(H[j * cols + i]);
  const hTex = new THREE.DataTexture(half, around, rows, THREE.RedFormat, THREE.HalfFloatType);
  hTex.wrapS = THREE.RepeatWrapping;
  hTex.wrapT = THREE.ClampToEdgeWrapping;
  hTex.magFilter = hTex.minFilter = THREE.LinearFilter;
  hTex.generateMipmaps = false;
  hTex.needsUpdate = true;

  const uniforms = {
    uMtnH: { value: hTex },
    uMtnRing: { value: new THREE.Vector4(rIn, rOut, rings, around) },
    uMtnMaxH: { value: maxH + 1 },
    uMtnSun: { value: new THREE.Vector3(0.5, 0.6, -0.6).normalize() },
    uMtnHaze: { value: new THREE.Vector3(0.0004 * haze, 140, 0) },
    uMtnSnow: { value: snowLine },
  };

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.5, fog: false });
  mat.defines = { MTN_STEPS: steps };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sky, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMtnPos;\nvarying vec3 vMtnNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vMtnPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vMtnNrm = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <color_fragment>', COLOR)
      // Fine relief: world-space bumps, the ribs between cracks and the tree crowns (steady, no screen derivatives).
      .replace('#include <normal_fragment_maps>', NORMAL)
      // Snow is a little glossy; forest canopy and rock are matte.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.62, mSnow);')
      // Ridges in front of the sun throw their shadows down the faces behind them.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    float mSh = mtnShadow(vMtnPos, normalize(uMtnSun));
    reflectedLight.directDiffuse *= mSh;
    reflectedLight.directSpecular *= mSh;
    // A wall sees half the sky a flat meadow does (the rest is valley and the
    // next ridge), so the shaded faces stay dark against the sunlit ones; the
    // forest floor under the crowns sees less still.
    float mSkyVis = mix(0.5, 1.0, clamp(normalize(vMtnNrm).y, 0.0, 1.0)) * (1.0 - mForest * 0.35);
    reflectedLight.indirectDiffuse *= mSkyVis;
    reflectedLight.indirectSpecular *= mSkyVis;
  }`)
      // Aerial perspective, in linear light before tone mapping: an exponential
      // haze layer, so the bases deep in the valley air fade while the crests
      // stand clear. The air between scatters the light of the sky just above
      // the horizon in that direction (warmer looking into the sun).
      .replace('#include <opaque_fragment>', `
  {
    vec3 mV = vMtnPos - cameraPosition;
    float mDist = length(mV);
    float y0 = max(cameraPosition.y, 0.0), y1 = max(vMtnPos.y, 0.0), Hs = uMtnHaze.y;
    float dy = y1 - y0;
    float avgD = abs(dy) < 1.0 ? exp(-y0 / Hs) : Hs * (exp(-y0 / Hs) - exp(-y1 / Hs)) / dy;
    float hazeK = 1.0 - exp(-mDist * uMtnHaze.x * avgD);
    vec3 hd = normalize(vec3(mV.x, 0.0, mV.z) + vec3(0.0, 0.06 * length(mV.xz), 0.0));
    outgoingLight = mix(outgoingLight, lakeHaze(hd), hazeK);
  }
  #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'lake-mountains-v6-' + steps;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  const toLight = new THREE.Vector3();
  return {
    mesh,
    /** Follow the scene's sun (or moon) light: its direction casts the ridge shadows. */
    update(light) {
      toLight.copy(light.position).sub(light.target.position).normalize();
      uniforms.uMtnSun.value.copy(toLight);
    },
  };
}
