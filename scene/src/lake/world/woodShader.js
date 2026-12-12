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
//  - the raised grain of old boards, and a 5 mm worn round on every edge of a
//    box, so the edges catch the light like real timber.
import * as THREE from 'three';

const VERT_PARS = /* glsl */`
attribute vec3 woodBox;   // half extents of the box this vertex belongs to (object units), 0 if not a box
varying vec3 vWoodL;      // position in the piece's frame, metres (x runs along the grain)
varying vec3 vWoodH;      // half extents in that frame, metres
varying vec3 vWoodN;      // normal in that frame
varying vec3 vWoodRnd;    // the piece's own random numbers (hashed here: a hash of an interpolated seed would scramble per pixel)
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
uniform float uWoodTone;
uniform float uWoodDry;
varying vec3 vWoodL;
varying vec3 vWoodH;
varying vec3 vWoodN;
varying vec3 vWoodRnd;
varying float vWoodUp;
varying float vWoodY;
varying vec3 vWoodAx0;
varying vec3 vWoodAx1;
varying vec3 vWoodAx2;
float wdHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wdNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(wdHash(i), wdHash(i + vec2(1, 0)), u.x), mix(wdHash(i + vec2(0, 1)), wdHash(i + vec2(1, 1)), u.x), u.y);
}
// 1D value noise: lines that run along the grain without the diamond artefacts of stretched 2D noise.
float wdNoise1(float x) { float i = floor(x), f = fract(x); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(wdHash(vec2(i, 0.37)), wdHash(vec2(i + 1.0, 0.37)), f); }
// Ring coordinate at a point of the piece (r grows outward from the pith) and the knot weight there.
float wdRings(vec3 L, vec3 rnd, out float knot) {
  float along = L.x + rnd.x * 9.0;
  vec2 cr = L.yz;
  // The pith runs beside the board, tilting a little along it.
  vec2 pith = vec2(mix(-0.3, 0.3, rnd.y), -0.05 - 0.13 * rnd.z) + vec2(0.03, 0.012) * along * (rnd.z - 0.5);
  float r = length(cr - pith);
  // The rings undulate slowly along the board (no 2D noise here: on 1 cm rings it shows as diamonds).
  r += (wdNoise1(along * 0.9 + rnd.z * 31.0) - 0.5) * 0.014 + (wdNoise1(along * 3.7 + rnd.y * 17.0) - 0.5) * 0.0025;
  // Knots: a branch that grew out through the board leaves a round eye on the
  // broad face, every couple of metres on some boards; the rings swirl round it
  // only close by.
  float seg = floor(along * 0.47 + rnd.y);
  float has = step(0.6, fract(rnd.x * 3.1 + seg * 0.37));
  float kAlong = (fract(along * 0.47 + rnd.y) - 0.5) / 0.47;
  float kz = mix(-0.08, 0.08, fract(rnd.z * 5.3 + seg * 0.61));
  vec2 kd = vec2(kAlong / 0.026, (cr.y - kz) / 0.019);
  float kk = dot(kd, kd);
  knot = has * (1.0 - smoothstep(0.3, 1.0, kk));
  r += has * exp(-kk * 0.6) * 0.006;
  // Good years and lean ones: the ring width wanders with the radius.
  return r * 105.0 + wdNoise1(r * 38.0 + rnd.x * 11.0) * 2.4 + wdNoise1(r * 160.0 + rnd.y * 7.0) * 0.5; // ~1 cm a year
}`;

const COLOR = /* glsl */`#include <color_fragment>
  float wdWeather = 0.0, wdLate = 0.0, wdNear = 0.0, wdRingAA = 1.0;
  vec3 wdRnd = vWoodRnd;
  {
    float knot;
    float rings = wdRings(vWoodL, wdRnd, knot);
    // A smooth band profile (a sharp latewood edge is thinner than a pixel and breaks into dashes);
    // rings finer than a few pixels (far off, or seen edge-on) fade to their average.
    wdRingAA = 1.0 - smoothstep(0.1, 0.3, fwidth(rings));
    wdLate = mix(0.3, pow(max(0.5 + 0.5 * sin(rings * 6.2831853), 0.0), 2.2) * mix(0.55, 1.15, wdNoise1(rings * 0.5 + wdRnd.z * 9.0)), wdRingAA);
    wdNear = 1.0 - smoothstep(2.5, 12.0, length(vViewPosition));
    float along = vWoodL.x + wdRnd.x * 9.0;
    float across = dot(vWoodL.yz, vec2(1.0, 0.7));
    float fibAA = 1.0 - smoothstep(0.18, 0.45, fwidth(across * 120.0));
    float chkAA = 1.0 - smoothstep(0.25, 0.6, fwidth(across * 55.0));
    float fib = mix(0.5, wdNoise1(across * 120.0 + wdNoise1(along * 0.9 + wdRnd.y * 13.0) * 3.0) * 0.6 + wdNoise1(across * 41.0 + along * 0.6 + 17.0) * 0.4, wdNear * fibAA);
    // Bleached grey where the sky reaches, brown in the lee; each piece its own age.
    wdWeather = clamp(mix(0.3, 0.95, wdRnd.y) * (0.5 + 0.5 * smoothstep(-0.3, 0.85, vWoodUp)), 0.0, 1.0);
    vec3 brown = mix(vec3(0.15, 0.088, 0.048), vec3(0.205, 0.128, 0.07), wdRnd.z);
    vec3 grey = mix(vec3(0.2, 0.178, 0.152), vec3(0.275, 0.262, 0.24), wdRnd.x);
    vec3 wood = mix(brown, grey, wdWeather);
    wood *= mix(1.0, mix(0.58, 0.76, wdWeather), wdLate) * mix(0.93, 1.05, fib);
    // Slow streaks of colour along the piece (sapwood and heartwood, uneven greying).
    wood *= mix(0.86, 1.08, wdNoise1(along * 0.35 + wdRnd.z * 7.0) * 0.55 + wdNoise1(across * 7.0 + wdRnd.x * 5.0) * 0.45);
    wood = mix(wood, mix(vec3(0.13, 0.08, 0.045), vec3(0.05, 0.03, 0.017), smoothstep(0.45, 0.9, knot)), knot * 0.9);
    // Nail heads where long planks cross their stringers: two per crossing, rusted dark.
    if (vWoodH.x > 1.2 && vWoodN.y > 0.5) {
      float nx = vWoodL.x - clamp(floor(vWoodL.x / 1.05 + 0.5), -1.0, 1.0) * 1.05;
      float nz = abs(abs(vWoodL.z) - 0.065);
      float nd = length(vec2(nx, nz));
      wood = mix(wood, vec3(0.045, 0.04, 0.036), (1.0 - smoothstep(0.0035, 0.0055, nd)));
      wood *= 1.0 - (1.0 - smoothstep(0.005, 0.02, nd)) * 0.25; // rust stain round it
    }
    // Seasoning checks: thin dark splits along the grain on the weathered faces.
    float chk = smoothstep(0.88, 0.97, wdNoise1(across * 55.0 + 3.1)) * smoothstep(0.45, 0.75, wdNoise1(along * 0.8 + floor(across * 55.0) * 0.37));
    wood *= 1.0 - chk * 0.55 * wdWeather * wdNear * chkAA;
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
    wood = mix(wood, wood * vec3(0.7, 0.95, 0.62), smoothstep(0.1, -0.4, vWoodY + uWoodDry));
    diffuseColor.rgb = wood * uWoodTone;
  }`;

const ROUGH = /* glsl */`#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * mix(0.9, 1.1, wdWeather) * mix(1.0, 0.9, wdLate), 0.4, 1.0);
  roughnessFactor = mix(roughnessFactor, 0.45, 1.0 - smoothstep(0.05, 0.45, vWoodY + uWoodDry));`;

const NORMAL = /* glsl */`#include <normal_fragment_maps>
  {
    // Raised grain on old boards: the latewood stands proud of the worn earlywood.
    float k1, k2;
    float e = 0.0015;
    float h0 = pow(max(0.5 + 0.5 * sin(wdRings(vWoodL, wdRnd, k1) * 6.2831853), 0.0), 3.0);
    float hy = pow(max(0.5 + 0.5 * sin(wdRings(vWoodL + vec3(0.0, e, 0.0), wdRnd, k2) * 6.2831853), 0.0), 3.0);
    float hz = pow(max(0.5 + 0.5 * sin(wdRings(vWoodL + vec3(0.0, 0.0, e), wdRnd, k2) * 6.2831853), 0.0), 3.0);
    vec2 g = vec2(hy - h0, hz - h0) / e * 0.00022 * wdWeather * wdNear * wdRingAA;
    normal = normalize(normal - (vWoodAx1 * g.x + vWoodAx2 * g.y));
    // Worn round edges: within a few millimetres of an edge the face turns toward it.
    if (vWoodH.x > 0.0) {
      vec3 dd = vWoodH - abs(vWoodL);
      vec3 an = abs(vWoodN);
      const float R = 0.006;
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
  const uniforms = { uWoodTone: { value: tone }, uWoodDry: { value: base.userData.dry ? 10 : 0 } };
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
  m.customProgramCacheKey = () => 'lake-wood-v2-' + axis;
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
