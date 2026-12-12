// 镜湖 timber and stone for the hand-built props: barked logs (seats, firewood,
// chopping block, fallen logs), peeled logs (the cabin walls), cut ends with
// growth rings, and weathered stones with smooth, irregular surfaces.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSpruceBark, makeLogWood, makeEndGrain } from './foliage.js';

/**
 * Side UVs of a CylinderGeometry still standing along y: u wraps the log
 * `around` times, v runs one texture tile every `tile` metres. The end caps
 * keep their disc UVs, which the end-grain texture expects.
 */
export function logUv(g, around, tile) {
  const p = g.parameters, side = (p.radialSegments + 1) * (p.heightSegments + 1);
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < side; i++) uv.setXY(i, uv.getX(i) * around, (pos.getY(i) + p.height / 2) / tile);
  return g;
}

let shared = null;
/** One set of timber materials for the whole lake. */
export function timberMaterials() {
  if (shared) return shared;
  const bark = makeSpruceBark(17);
  const wood = makeLogWood();
  const ends = makeEndGrain();
  shared = {
    bark: new THREE.MeshStandardMaterial({ color: 0x9c8878, map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.95, metalness: 0 }),
    peeled: new THREE.MeshStandardMaterial({ color: 0xa8988a, map: wood.map, normalMap: wood.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.84, metalness: 0 }),
    end: new THREE.MeshStandardMaterial({ color: 0x9a8f86, map: ends, roughness: 0.88, metalness: 0 }),
  };
  return shared;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Weathered stone: a subdivided sphere dented by layered noise, flattened
 * underneath, smooth-shaded. Vertex colours: mottled grey with a little warmth,
 * darker toward the foot, and soot on the faces turned toward `sootDir` (unit
 * vector in the stone's own space, or null).
 */
export function stoneGeometry(noise, seed, scale, { sootDir = null, base = [0.34, 0.33, 0.31], detail = 3 } = {}) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let k = 0.8 + 0.3 * (noise.fbm(v.x * 1.3 + seed * 3.1, v.y * 1.3 + v.z * 0.9 + seed, 3) * 0.5 + 0.5);
    k += 0.05 * noise.fbm(v.x * 4.2 + seed, v.y * 4.2 + v.z * 3.3, 2);
    let y = v.y * k;
    if (y < -0.25) y = -0.25 + (y + 0.25) * 0.3;
    p.setXYZ(i, v.x * k * scale[0], y * scale[1], v.z * k * scale[2]);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal, col = [];
  for (let i = 0; i < p.count; i++) {
    const grain = 0.82 + 0.3 * (noise.fbm(p.getX(i) * 9 + seed, p.getZ(i) * 9 + p.getY(i) * 5, 2) * 0.5 + 0.5);
    let r = base[0] * grain, gg = base[1] * grain, b = base[2] * grain;
    const foot = smooth(0.05, -0.2, p.getY(i) / scale[1]) * 0.35;
    let soot = 0;
    if (sootDir) soot = smooth(-0.2, 0.8, n.getX(i) * sootDir.x + n.getY(i) * sootDir.y + n.getZ(i) * sootDir.z) * 0.78;
    const k = (1 - foot) * (1 - soot);
    col.push(r * k, gg * k, b * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/**
 * Fieldstone masonry for the cabin footing and chimney: irregular stones
 * (Voronoi cells) in grey and buff, set in darker recessed mortar, projected
 * along whichever axis each face looks down, so boxes of any size tile evenly.
 */
export function fieldstoneMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStoneP;\nvarying vec3 vStoneN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vStoneP = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vStoneN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vStoneP;
varying vec3 vStoneN;
vec2 stHash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float stNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(stHash2(i).x, stHash2(i + vec2(1.0, 0.0)).x, u.x), mix(stHash2(i + vec2(0.0, 1.0)).x, stHash2(i + vec2(1.0, 1.0)).x, u.x), u.y);
}
// x: distance to the stone's edge (0 at the mortar line), y: per-stone random.
vec2 stCells(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0; vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 r = g + 0.15 + 0.7 * stHash2(n + g) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) { d2 = d; }
  }
  return vec2(sqrt(d2) - sqrt(d1), fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453));
}
float stHeight(vec2 q) {
  vec2 c = stCells(q);
  return smoothstep(0.02, 0.2, c.x) * (0.85 + 0.15 * stNoise(q * 3.0));
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec3 stAn = abs(vStoneN);
  int stAxis = stAn.y > max(stAn.x, stAn.z) ? 1 : (stAn.x > stAn.z ? 0 : 2);
  vec2 stQ = (stAxis == 1 ? vStoneP.xz : (stAxis == 0 ? vStoneP.zy : vStoneP.xy)) * vec2(3.0, 4.0);
  {
    vec2 c = stCells(stQ);
    float mortar = 1.0 - smoothstep(0.03, 0.11, c.x);
    vec3 stone = mix(vec3(0.22, 0.215, 0.205), vec3(0.33, 0.3, 0.26), c.y) * mix(0.75, 1.1, fract(c.y * 7.31));
    stone *= 0.82 + 0.3 * stNoise(stQ * 4.0);
    stone = mix(stone, stone * vec3(0.8, 0.9, 0.7), smoothstep(0.6, 0.9, stNoise(stQ * 0.7 + 4.0)) * 0.5); // a little lichen
    diffuseColor.rgb = mix(stone, vec3(0.14, 0.132, 0.118), mortar);
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float e = 0.03, h0 = stHeight(stQ);
    vec2 g = vec2(stHeight(stQ + vec2(e, 0.0)) - h0, stHeight(stQ + vec2(0.0, e)) - h0) / e * 0.045;
    vec3 gw = stAxis == 1 ? vec3(g.x, 0.0, g.y) : (stAxis == 0 ? vec3(0.0, g.y, g.x) : vec3(g.x, g.y, 0.0));
    float fade = 1.0 - smoothstep(12.0, 40.0, length(vViewPosition));
    normal = normalize(normal - (viewMatrix * vec4(gw * 3.5 * fade, 0.0)).xyz);
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-fieldstone';
  return mat;
}

// ------------------------------------------------------------------ rock
const ROCK_NOISE = `
float rkH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rkN(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rkH(i), rkH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(rkH(i + vec3(0.0, 1.0, 0.0)), rkH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(rkH(i + vec3(0.0, 0.0, 1.0)), rkH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(rkH(i + vec3(0.0, 1.0, 1.0)), rkH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float rkF(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * rkN(p); p = p * 2.07 + 3.1; a *= 0.5; } return s / 0.9375; }`;

/**
 * Weathered stone surface on top of a material's own colours (vertex or
 * instance): mottled granite with fine grain, dark veins, pale lichen crusts on
 * faces open to the sky, a dark wet band at the waterline (y = 0) and green
 * algae below it, plus fine relief. Detail fades with distance.
 */
export function rockSurface(mat, key = 'rock') {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRkP;\nvarying vec3 vRkN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 rkW = vec4(transformed, 1.0);
    mat3 rkM = mat3(modelMatrix);
#ifdef USE_INSTANCING
    rkW = instanceMatrix * rkW;
    rkM = rkM * mat3(instanceMatrix);
#endif
    vRkP = (modelMatrix * rkW).xyz;
    vRkN = normalize(rkM * objectNormal);
  }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRkP;\nvarying vec3 vRkN;\n' + ROCK_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float rkD = length(vViewPosition);
  float rkNear = 1.0 - smoothstep(4.0, 14.0, rkD);
  float rkMid = 1.0 - smoothstep(12.0, 45.0, rkD);
  float rkGrain = rkN(vRkP * 40.0);
  diffuseColor.rgb *= mix(0.74, 1.16, rkF(vRkP * 1.1));
  diffuseColor.rgb *= mix(1.0, mix(0.74, 1.2, step(0.52, rkGrain)), 0.45 * rkNear);
  float rkVein = 1.0 - smoothstep(0.0, 0.03, abs(rkF(vRkP * 1.9 + 7.0) - 0.5));
  diffuseColor.rgb *= 1.0 - 0.45 * rkVein * rkMid;
  float rkLichen = smoothstep(0.6, 0.66, rkF(vRkP * 3.3 + 11.0)) * smoothstep(-0.1, 0.4, vRkN.y) * smoothstep(0.15, 0.3, vRkP.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.47) * mix(0.82, 1.1, rkGrain), rkLichen * 0.6 * rkMid);
  float rkWet = 1.0 - smoothstep(0.0, 0.22, vRkP.y);
  diffuseColor.rgb *= mix(1.0, 0.62, rkWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.78, 0.5), smoothstep(0.0, -0.35, vRkP.y) * 0.7);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= mix(1.0, 0.45, rkWet * step(-0.05, vRkP.y));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float e = 0.04;
    vec3 p = vRkP * 2.6;
    float c0 = rkF(p);
    vec3 g = vec3(rkF(p + vec3(e, 0.0, 0.0)) - c0, rkF(p + vec3(0.0, e, 0.0)) - c0, rkF(p + vec3(0.0, 0.0, e)) - c0) / e;
    g -= vRkN * dot(g, vRkN);
    normal = normalize(normal - (viewMatrix * vec4(g, 0.0)).xyz * 0.1 * rkMid);
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-' + key;
  return mat;
}

// ------------------------------------------------------------------ cabin
const SURF_NOISE = `
float sfH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sfN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sfH(i), sfH(i + vec2(1.0, 0.0)), u.x), mix(sfH(i + vec2(0.0, 1.0)), sfH(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

/**
 * Cedar-shake roof on a roof slab built as a box (local x along the ridge,
 * local z across the slope, local +y the roofing face). down = +1 if local +z
 * runs down the slope, -1 if it runs up. Staggered courses of weathered
 * shakes, shadowed under each butt edge, with moss patches; the slab's other
 * faces are the timber fascia and soffit.
 */
export function shingleMaterial(down = 1) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShP;\nvarying vec3 vShN;\nvarying vec3 vShDown;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vShP = position;
  vShN = normal;
  vShDown = normalize((modelViewMatrix * vec4(0.0, 0.0, ${down.toFixed(1)}, 0.0)).xyz);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShP;\nvarying vec3 vShN;\nvarying vec3 vShDown;\n' + SURF_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float shTop = step(0.5, vShN.y);
  vec2 shQ = vec2(vShP.x, vShP.z * ${down.toFixed(1)});
  float shRowF = shQ.y / 0.19;
  float shRow = floor(shRowF), shFy = fract(shRowF);
  float shWq = shQ.x / 0.16 + sfH(vec2(shRow, 4.7)) * 3.0;
  vec2 shId = vec2(floor(shWq), shRow);
  float shGx = fract(shWq);
  {
    float h1 = sfH(shId), h2 = sfH(shId + 7.7);
    vec3 c = mix(vec3(0.27, 0.23, 0.19), vec3(0.43, 0.37, 0.3), h1) * mix(0.84, 1.1, h2);
    c *= 0.86 + 0.22 * sfN(vec2(shQ.x * 45.0, shQ.y * 3.0 + h1 * 13.0));
    c *= 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.2, shFy));               // shadow under the course above
    c *= 1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.04, min(shGx, 1.0 - shGx))); // joints between shakes
    float moss = smoothstep(0.58, 0.8, sfN(shQ * 0.8 + 3.0)) * (0.45 + 0.55 * step(0.55, h2));
    c = mix(c, vec3(0.17, 0.23, 0.09) * mix(0.8, 1.15, h1), moss * 0.7);
    vec3 trim = vec3(0.31, 0.21, 0.14) * (0.88 + 0.2 * sfN(vShP.xz * 18.0 + vShP.y * 9.0));
    diffuseColor.rgb = mix(trim, c, shTop);
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  // Each shake thickens toward its butt: the face tips slightly down the slope.
  normal = normalize(normal - vShDown * 0.16 * shTop * (1.0 - smoothstep(0.85, 1.0, shFy)));`);
  };
  mat.customProgramCacheKey = () => 'lake-shingle-' + down;
  return mat;
}

/**
 * Vertical boards on a face lying in its local x-y plane (gables, the door):
 * boards `board` metres wide with dark joints, wood grain running up them,
 * and optional battens covering the joints.
 */
export function boardMaterial({ board = 0.2, battens = true, tone = [0.36, 0.24, 0.15], key = 'boards' } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  const t = tone.map((v) => v.toFixed(3)).join(', ');
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBdP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vBdP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBdP;\n' + SURF_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float bx = vBdP.x / ${board.toFixed(3)};
    float id = floor(bx), f = fract(bx);
    float h = sfH(vec2(id, 3.1));
    vec3 c = vec3(${t}) * mix(0.82, 1.2, h);
    c *= 0.84 + 0.26 * sfN(vec2(vBdP.x * 70.0, vBdP.y * 2.2 + h * 9.0));
    c *= 0.9 + 0.12 * sfN(vec2(vBdP.x * 6.0, vBdP.y * 0.8 + 2.0));
    float edge = min(f, 1.0 - f);
    c *= 1.0 - 0.65 * (1.0 - smoothstep(0.0, 0.035, edge));
    ${battens ? 'c = mix(c, c * 1.12, 1.0 - smoothstep(0.1, 0.13, edge));' : ''}
    diffuseColor.rgb = c;
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-' + key;
  return mat;
}
