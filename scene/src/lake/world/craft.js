// 镜湖 small craft: the upturned canvas canoe on the bank with its paddle,
// and the planked rowboat that drifts on the lake.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hullGeometry, taperTube } from './shapes.js';

const NOISE = `
float crH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float crN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(crH(i), crH(i + vec2(1.0, 0.0)), u.x), mix(crH(i + vec2(0.0, 1.0)), crH(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

/** Painted canvas over cedar: sun-faded on the upturned bottom, scuffed, darker inside. */
function canoePaint() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8e3324, roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCnP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCnP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCnP;\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float n = crN(vCnP.xz * 2.2) * 0.6 + crN(vCnP.xz * 7.0 + 3.0) * 0.4;
    diffuseColor.rgb *= 0.84 + 0.26 * n;
    // Paint worn thin along the keel and at the ends: faded, a little canvas showing through.
    float wear = smoothstep(0.62, 0.85, crN(vCnP.xz * 3.1 + 9.0)) * smoothstep(0.05, 0.3, 0.34 - abs(vCnP.z));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.34), wear * 0.55);
    // Fine scratches along the hull.
    float sc = 1.0 - smoothstep(0.0, 0.04, abs(fract(vCnP.x * 3.0 + crN(vCnP.xz * 4.0) * 2.0) - 0.5));
    diffuseColor.rgb *= 1.0 + 0.18 * sc * step(0.6, crN(vCnP.xz * 1.3 + 5.0));
    if (!gl_FrontFacing) diffuseColor.rgb *= 0.45;
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-canoe-paint';
  return mat;
}

/** Varnished planking: strakes running the length of the hull with dark seams; weed below the waterline. */
export function plankMaterial({ strakes = 8, waterline = null } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPkUv;\nvarying vec3 vPkP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPkUv = uv;\n  vPkP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPkUv;\nvarying vec3 vPkP;\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float s = abs(vPkUv.y - 0.5) * 2.0 * ${strakes.toFixed(1)};
    float id = floor(s), f = fract(s);
    vec3 c = mix(vec3(0.36, 0.22, 0.12), vec3(0.52, 0.34, 0.19), crH(vec2(id, 2.0)));
    c *= 0.84 + 0.26 * crN(vec2(vPkUv.x * 90.0, s * 3.0 + id * 7.0));
    c *= 1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.07, min(f, 1.0 - f)));
    ${waterline !== null ? `c = mix(c, c * vec3(0.55, 0.62, 0.45), 1.0 - smoothstep(${(waterline - 0.04).toFixed(3)}, ${(waterline + 0.03).toFixed(3)}, vPkP.y));` : ''}
    if (!gl_FrontFacing) c *= 0.72;
    diffuseColor.rgb = c;
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-planks-' + strakes + '-' + waterline;
  return mat;
}

/**
 * Upturned canoe resting on its gunwale ends; origin on the ground at
 * midships, length along x. Cedar gunwales; the paddle lies beside it.
 */
export function buildCanoe({ wood, shade = (m) => m }) {
  const g = new THREE.Group();
  const L = 4.6, depth = 0.34, sheer = 0.14;
  const hull = hullGeometry({ length: L, beam: 0.86, depth, sheer, rocker: 0.05, nu: 48, nv: 20 });
  const flip = new THREE.Group();
  flip.rotation.x = Math.PI;
  flip.position.y = depth + sheer + 0.01; // the ends' gunwales touch the ground
  g.add(flip);
  flip.add(shade(new THREE.Mesh(hull.geometry, canoePaint())));
  const rails = [];
  for (const side of [-1, 1]) {
    const [tube, cap] = taperTube(hull.gunwaleLine(side, 28).map(([x, y, z]) => [x, y + 0.008, z * 1.01]), 0.022, 0.018, { segs: 40, radial: 8 });
    rails.push(tube.deleteAttribute('color'), cap.deleteAttribute('color'));
  }
  // Short decks closing the bow and stern.
  for (const end of [-1, 1]) {
    const deck = new THREE.ConeGeometry(0.1, 0.34, 3);
    deck.rotateZ(end * Math.PI / 2);
    deck.scale(1, 0.25, 1);
    deck.translate(end * (L / 2 - 0.2), depth + sheer * 0.85, 0);
    rails.push(deck.deleteAttribute('uv'));
  }
  flip.add(shade(new THREE.Mesh(mergeGeometries(rails.map((r) => (r.attributes.uv ? r.deleteAttribute('uv') : r))), wood)));
  return g;
}

/** Ottertail paddle lying flat: shaft along x, pear grip at -x, blade toward +x. */
export function buildPaddle(wood) {
  const shaft = new THREE.CylinderGeometry(0.016, 0.018, 1.12, 12);
  shaft.rotateZ(Math.PI / 2);
  shaft.translate(-0.17, 0, 0);
  const grip = new THREE.SphereGeometry(0.03, 14, 10);
  grip.scale(1.6, 0.8, 1.2);
  grip.translate(-0.75, 0, 0);
  const s = new THREE.Shape();
  s.moveTo(0.38, 0.02);
  s.bezierCurveTo(0.5, 0.05, 0.62, 0.075, 0.8, 0.078);
  s.bezierCurveTo(0.95, 0.08, 1.03, 0.04, 1.03, 0);
  s.bezierCurveTo(1.03, -0.04, 0.95, -0.08, 0.8, -0.078);
  s.bezierCurveTo(0.62, -0.075, 0.5, -0.05, 0.38, -0.02);
  s.closePath();
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.006, bevelSegments: 2, curveSegments: 18 });
  blade.translate(0, 0, -0.004);
  blade.rotateX(Math.PI / 2); // lie flat
  const parts = [shaft.toNonIndexed(), grip.toNonIndexed(), blade].map((p) => { p.deleteAttribute('uv'); return p; });
  return new THREE.Mesh(mergeGeometries(parts), wood);
}
