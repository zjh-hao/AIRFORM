// 镜湖 sawn timber (pier planks, beams, posts, rails, the bench, porch chairs,
// door frames). Shaded per pixel in each piece's own frame, so the grain runs
// along it and every piece differs:
//  - growth rings from a pith off to one side of the board, so the rings cut
//    the face in long arches (cathedrals) instead of straight stripes, wavering
//    along the length; dark latewood, fine fibres up close, the odd knot with
//    the grain swirling round it, and long seasoning checks;
//  - weathering: faces open to the sky bleach to silver-grey, the sides and
//    undersides keep their brown; each piece weathers by its own amount;
//  - grime in the corners and along the ends, darker wet wood near the water;
//  - raised latewood, recessed screw heads and gently worn edges.
import * as THREE from 'three';
import { mulberry32 } from '../sim/rng.js';

// A shared table of independent noise channels. Hardware filtering integrates
// the narrowest fibres into the board colour at grazing angles and at distance.
function grainNoise() {
  const rand = mulberry32(1667);
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < data.length; i++) data[i] = rand() * 256;
  const t = new THREE.DataTexture(data, 256, 256);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const grain = grainNoise();

const VERT_PARS = /* glsl */`
attribute vec3 woodBox;   // half extents of the box this vertex belongs to (object units), 0 if not a box
varying vec3 vWoodL;      // position in the piece's frame, metres (x runs along the grain)
varying vec3 vWoodH;      // half extents in that frame, metres
varying vec3 vWoodN;      // normal in that frame
flat varying vec3 vWoodRnd;    // the piece's own random numbers (hashed here: a hash of an interpolated seed would scramble per pixel)
varying float vWoodUp;    // how far the surface faces the sky
varying float vWoodY;     // world height
varying vec3 vWoodAx0;    // the frame's axes in view space (for the worn edges)
varying vec3 vWoodAx1;
varying vec3 vWoodAx2;`;

const VERT_BODY = /* glsl */`
  {
    mat4 woodM = modelMatrix;
#ifdef USE_INSTANCING
    woodM = modelMatrix * instanceMatrix;
#endif
    vec3 woodSc = vec3(length(woodM[0].xyz), length(woodM[1].xyz), length(woodM[2].xyz));
    vec3 woodLp = position * woodSc, woodH = woodBox * woodSc;
    mat3 woodV = mat3(viewMatrix) * mat3(woodM);
    vec3 a0 = normalize(woodV * vec3(1.0, 0.0, 0.0)), a1 = normalize(woodV * vec3(0.0, 1.0, 0.0)), a2 = normalize(woodV * vec3(0.0, 0.0, 1.0));
#if WOOD_AXIS == 0
    vWoodL = woodLp; vWoodH = woodH; vWoodN = normal; vWoodAx0 = a0; vWoodAx1 = a1; vWoodAx2 = a2;
#elif WOOD_AXIS == 1
    vWoodL = woodLp.yzx; vWoodH = woodH.yzx; vWoodN = normal.yzx; vWoodAx0 = a1; vWoodAx1 = a2; vWoodAx2 = a0;
#else
    vWoodL = woodLp.zxy; vWoodH = woodH.zxy; vWoodN = normal.zxy; vWoodAx0 = a2; vWoodAx1 = a0; vWoodAx2 = a1;
#endif
    vec3 woodSeed = woodM[3].xyz;
    vWoodRnd = fract(sin(vec3(dot(woodSeed, vec3(12.9898, 78.233, 37.719)), dot(woodSeed, vec3(39.346, 11.135, 83.155)), dot(woodSeed, vec3(73.156, 52.235, 9.151)))) * 43758.5453);
    vWoodUp = normalize(mat3(woodM) * normal).y;
    vWoodY = (woodM * vec4(position, 1.0)).y;
  }`;

const FRAG_PARS = /* glsl */`
uniform sampler2D uGrain;
uniform float uWoodTone;
uniform float uWoodDry;
varying vec3 vWoodL;
varying vec3 vWoodH;
varying vec3 vWoodN;
flat varying vec3 vWoodRnd;
varying float vWoodUp;
varying float vWoodY;
varying vec3 vWoodAx0;
varying vec3 vWoodAx1;
varying vec3 vWoodAx2;
vec4 wdNoise(vec2 p) { return texture2D(uGrain, p / 256.0) - 0.5; }

// Project a branch through the board. Displace the fibres to either side of
// its heart, then use the local cross-section for the small rings inside it.
float wdKnot(vec2 p, out vec2 eye) {
  float cell = floor(p.x / 1.55);
  vec3 seed = fract(vWoodRnd * vec3(5.3, 7.1, 3.7) + cell * vec3(0.47, 0.61, 0.39));
  vec2 d = vec2(p.x - (cell + 0.32 + 0.36 * seed.z) * 1.55, p.y - (seed.y - 0.5) * 0.19);
  float size = 0.008 + 0.018 * seed.z;
  eye = vec2(d.x * 0.57, d.y + d.x * (seed.y - 0.5) * 0.38) / size;
  float has = step(0.49, seed.x);
  vec2 domain = d / vec2(0.10 + 3.0 * size, 3.5 * size);
  float bend = exp(-dot(domain, domain)) * has;
  float flow = d.y / sqrt(d.y * d.y + size * size * 0.15);
  eye = mix(vec2(4.0), eye, has);
  return size * bend * (0.12 - 0.88 * flow);
}`;

const COLOR = /* glsl */`#include <color_fragment>
  float wdWeather, wdLate, wdHeight, wdNail = 0.0;
  {
    vec3 rnd = vWoodRnd;
    float along = vWoodL.x + rnd.x * 12.0;
    vec2 eye;
    float bend = wdKnot(vec2(along, vWoodL.z), eye);
    vec2 cr = vWoodL.yz;
    cr.y += bend;
    // A board cuts a gently wandering, tapered log at a bias. Broad cathedral
    // cuts and narrow quarter-sawn stripes meet continuously at the edges.
    vec2 pith = vec2(-0.095 - 0.11 * rnd.z, (rnd.x - 0.5) * 0.54);
    pith += vWoodL.x * (rnd.yz - 0.5) * vec2(0.075, 0.115);
    vec2 phase = vec2(along, cr.y + cr.x * 0.67) + rnd.yz;
    vec4 drift = wdNoise(phase * vec2(1.35, 4.0));
    vec4 swell = wdNoise(phase * vec2(7.0, 18.0));
    float wander = 0.011 * sin(along * 3.9 + 3.0 * rnd.y) + 0.009 * drift.x + 0.0021 * swell.x;
    float radius = length(cr - pith) + wander + 0.24 * bend;
    float across = phase.y + 0.39 * wander + 0.23 * radius;
    vec2 uv = vec2(along, across);
    vec4 streak = wdNoise(uv * vec2(4.8, 76.0));
    vec4 strand = wdNoise(uv * vec2(13.0, 318.0));
    vec4 fine = wdNoise(uv * vec2(67.0, 790.0));
    vec4 pore = wdNoise(uv * vec2(410.0, 1230.0));

    // Annual bands differ in width and density. Fade to their mean before
    // they can alias. Shorter, broken fibres continue through the latewood.
    // A cross cut exposes the concentric rings of the post, without the
    // long grooves that run down its sides.
    float endCut = smoothstep(0.62, 0.96, abs(vWoodN.x));
    vec2 centre = (rnd.yz - 0.5) * min(vWoodH.yz, vec2(0.16)) * 1.6;
    radius = mix(radius, length(vWoodL.yz - centre) + 0.0017 * swell.r, endCut);
    float rings = radius * (133.0 + 36.0 * rnd.y) + 0.075 * strand.r + 0.14 * streak.r;
    rings += 0.49 * sin(1.06 * rings + rnd.x * 8.0) + 0.11 * sin(2.41 * rings);
    float aa = 1.0 - smoothstep(0.14, 0.52, fwidth(rings));
    float band = 0.5 + 0.5 * sin(6.2831853 * rings);
    wdLate = mix(0.26, band * band * band * band * (0.89 + streak.b + strand.g * 0.45), aa);
    float fibre = 0.33 * streak.y + 0.46 * strand.y + 0.48 * fine.z + 0.36 * pore.x;
    float split = smoothstep(0.23, 0.44, strand.b + 0.25 * fine.y) * smoothstep(-0.1, 0.27, streak.z);
    fibre *= 1.0 - 0.73 * endCut;
    split *= 1.0 - endCut;
    float pits = smoothstep(0.23, 0.51, fine.r + pore.z * 0.45);

    wdWeather = clamp(0.14 + 0.37 * rnd.y + 0.13 * vWoodUp + 0.30 * drift.g + 0.24 * streak.r, 0.0, 0.8);
    vec3 cedar = mix(vec3(0.177, 0.085, 0.040), vec3(0.288, 0.164, 0.078), rnd.z);
    vec3 silver = mix(vec3(0.195, 0.154, 0.117), vec3(0.30, 0.258, 0.214), rnd.x);
    vec3 wood = mix(cedar, silver, wdWeather);
    wood *= (1.08 + fibre + 0.25 * drift.b + 0.17 * swell.g) * (1.0 - 0.44 * split - 0.26 * pits);
    wood *= mix(vec3(1.0), vec3(0.60, 0.49, 0.40), wdLate);
    wdHeight = 0.00021 * wdLate + 0.00031 * fibre - 0.00043 * split - 0.00014 * pits;

    float kr = length(eye * vec2(1.0, 1.0 + 0.13 * sin(eye.x * 3.5))) + 2.0 * endCut + 0.17 * streak.x + 0.10 * strand.y;
    float crack = (1.0 - smoothstep(0.01, 0.09, abs(eye.y + 0.12 * sin(eye.x * 4.0) + 0.13 * strand.g)))
                  * (1.0 - smoothstep(0.5, 1.9, kr));
    float knot = 1.0 - smoothstep(0.75, 1.17, kr);
    float outline = 1.0 - smoothstep(0.015, 0.17, abs(kr - 0.96));
    float knotBand = sin(kr * 24.0 + eye.y * 2.4) * (1.0 - smoothstep(0.04, 0.23, fwidth(kr)));
    float heart = smoothstep(0.08, 0.68, kr) * (0.61 + 0.23 * knotBand + 0.35 * fibre);
    wood = mix(wood, wood * vec3(0.94, 0.68, 0.46) * (0.24 + heart), knot);
    wood *= 1.0 - 0.44 * outline - 0.43 * crack;
    wdHeight -= 0.00045 * outline + 0.00028 * knot;

    // Twin countersunk fasteners only on the deck boards, with a dark
    // compressed rim, recessed slot and a polished edge on each head.
    if (vWoodH.x > 1.2 && vWoodH.z < 0.13 && vWoodN.y > 0.9) {
      float span = vWoodH.x > 2.0 ? 1.24 : 1.05;
      vec2 q = vec2(vWoodL.x - round(vWoodL.x / span) * span, abs(vWoodL.z) - 0.065);
      q += (rnd.xy - 0.5) * 0.008;
      float d = length(q);
      float px = clamp(fwidth(d) * 0.55, 0.0003, 0.004);
      float rim = 1.0 - smoothstep(0.005 - px, 0.007 + px, d);
      wdNail = 1.0 - smoothstep(0.0046 - px, 0.0046 + px, d);
      float angle = rnd.y * 10.0 + sign(vWoodL.z);
      float slot = abs(dot(q, vec2(cos(angle), sin(angle))));
      float groove = 1.0 - smoothstep(0.00035, 0.0006 + px, slot);
      vec3 head = vec3(0.11, 0.089, 0.068) * (1.0 - 0.80 * groove + 0.38 * smoothstep(0.002, 0.004, d));
      wood *= mix(vec3(0.67, 0.49, 0.36), vec3(1.0), smoothstep(0.004, 0.021, d + strand.x * 0.004));
      wood = mix(wood * (1.0 - 0.82 * rim), head, wdNail);
      wdHeight += 0.0008 * (wdNail * (1.0 - 0.4 * groove) - rim);
    }
    // Grime gathers in the corners and toward the ends of a box.
    if (vWoodH.x > 0.0) {
      vec3 dd = vWoodH - abs(vWoodL);
      vec3 an = abs(vWoodN);
      float e = min(an.y > 0.5 ? 9.0 : dd.y, an.z > 0.5 ? 9.0 : dd.z);
      wood *= mix(0.72, 1.0, smoothstep(0.0, 0.02, e));
      wood *= mix(0.82, 1.0, smoothstep(0.0, 0.12, an.x > 0.5 ? 9.0 : dd.x));
    }
    // Wet and green-stained where the lake reaches it.
    float wet = 1.0 - smoothstep(0.05, 0.45, vWoodY + uWoodDry);
    wood *= mix(1.0, 0.55, wet);
    wood = mix(wood, wood * vec3(0.7, 0.95, 0.62), 1.0 - smoothstep(-0.4, 0.1, vWoodY + uWoodDry));
    diffuseColor.rgb = wood * uWoodTone;
  }`;

const ROUGH = /* glsl */`#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * (0.86 + 0.19 * wdWeather - 0.12 * wdLate), 0.4, 1.0);
  roughnessFactor = mix(roughnessFactor, 0.45, 1.0 - smoothstep(0.05, 0.45, vWoodY + uWoodDry));
  roughnessFactor = mix(roughnessFactor, 0.44, wdNail);`;

const NORMAL = /* glsl */`#include <normal_fragment_maps>
  {
    // Convert the height gradient in screen space to a surface gradient in
    // view space. One evaluation covers the grain, checks, knots and nails.
    vec3 sx = -dFdx(vViewPosition), sy = -dFdy(vViewPosition);
    vec3 tx = cross(sy, normal), ty = cross(normal, sx);
    float det = dot(sx, tx);
    vec3 grad = (dFdx(wdHeight) * tx + dFdy(wdHeight) * ty) / max(abs(det), 1e-10);
    normal = normalize(normal - sign(det) * clamp(grad, -0.35, 0.35));
    // Worn round edges: within a few millimetres of an edge the face turns toward it.
    if (vWoodH.x > 0.0) {
      vec3 dd = vWoodH - abs(vWoodL);
      vec3 an = abs(vWoodN);
      const float R = 0.004;
      vec3 tilt = vec3(0.0);
      if (an.x < 0.5) tilt += vWoodAx0 * sign(vWoodL.x) * (1.0 - smoothstep(0.0, R, dd.x));
      if (an.y < 0.5) tilt += vWoodAx1 * sign(vWoodL.y) * (1.0 - smoothstep(0.0, R, dd.y));
      if (an.z < 0.5) tilt += vWoodAx2 * sign(vWoodL.z) * (1.0 - smoothstep(0.0, R, dd.z));
      normal = normalize(normal + tilt * 1.1);
    }
  }`;

/**
 * A grained copy of a timber material whose grain runs along local axis `axis`
 * (0 x, 1 y, 2 z). tone scales the albedo (darker stain for posts and frames).
 */
export function woodMaterial(base, axis, tone = 1) {
  const m = base.clone();
  // userData.dry: this timber stands on dry land, away from the splash zone.
  const uniforms = { uGrain: { value: grain }, uWoodTone: { value: tone }, uWoodDry: { value: base.userData.dry ? 10 : 0 } };
  m.defines = { ...(m.defines || {}), WOOD_AXIS: axis };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', ROUGH)
      .replace('#include <normal_fragment_maps>', NORMAL);
  };
  m.customProgramCacheKey = () => 'lake-wood-v3-' + axis;
  return m;
}

/** Make sure a geometry carries woodBox: half extents for a box, zeros otherwise. */
export function tagWoodBox(geometry) {
  if (geometry.attributes.woodBox) return;
  const n = geometry.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const p = geometry.parameters;
  if (geometry.type === 'BoxGeometry' && p) {
    // RoundedBoxGeometry is a unit BoxGeometry stretched afterwards: its parameters say 1 x 1 x 1, so measure it.
    let hx = p.width / 2, hy = p.height / 2, hz = p.depth / 2;
    if (p.radius !== undefined || geometry.parameters.width === 1) {
      geometry.computeBoundingBox();
      const b = geometry.boundingBox;
      hx = (b.max.x - b.min.x) / 2; hy = (b.max.y - b.min.y) / 2; hz = (b.max.z - b.min.z) / 2;
    }
    for (let i = 0; i < n; i++) { arr[i * 3] = hx; arr[i * 3 + 1] = hy; arr[i * 3 + 2] = hz; }
  }
  geometry.setAttribute('woodBox', new THREE.BufferAttribute(arr, 3));
}
