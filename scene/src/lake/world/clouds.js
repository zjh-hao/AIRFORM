// 镜湖 cloud deck, seen from below: fair-weather cumulus that thicken into a
// broken, then an overcast layer as the weather turns, with thin cirrus high
// above them in clear weather.
// AIRFORM: the cumulus are volumes. A tileable cloud map is drawn once on the
// GPU (Perlin-Worley coverage, cell height, billows and wisps); each sky pixel
// then marches through the cloud slab, where a column of the map is cloud up
// to a height set by its coverage, so heaps rise into domes over flat, grey
// bases. A short march toward the sun shadows the far side of every heap and
// the base under it; forward scattering silvers the thin rims round the sun,
// and distance fades everything into the sky behind it.
// The deck's coverage (CLOUD_GLSL) is shared with the sun, moon and stars,
// which are drawn later and fade wherever the deck passes over them.
import * as THREE from 'three';
import { SKY_GLSL } from './skyShade.js';

const TILE = 7200; // metres covered by one tile of the cloud map
const MAP = 1024;
export const CLOUD_BASE = 340;
export const CLOUD_TILE = TILE;

/** Periodic noise for the tileable map (period P cells). */
const MAP_NOISE = /* glsl */`
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec2 gv(vec2 i, float P) { vec2 h = h22(mod(i, P)) * 6.2831853; return vec2(cos(h.x), sin(h.x)); }
// Gradient noise, periodic with P cells, about [-1, 1].
float gn(vec2 p, float P) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(gv(i, P), f), b = dot(gv(i + vec2(1.0, 0.0), P), f - vec2(1.0, 0.0));
  float c = dot(gv(i + vec2(0.0, 1.0), P), f - vec2(0.0, 1.0)), d = dot(gv(i + vec2(1.0, 1.0), P), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.6;
}
float fbmP(vec2 uv, float F, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * gn(uv * F, F); n += a; a *= 0.5; F *= 2.0; }
  return s / n;
}
// Distance to the nearest feature point of a periodic Worley grid of F cells (0 at a point).
float worleyP(vec2 uv, float F) {
  vec2 p = uv * F, i = floor(p), f = fract(p);
  float m = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 r = g + h22(mod(i + g, F) + 7.31) - f;
    m = min(m, dot(r, r));
  }
  return sqrt(m);
}
// Dome-shaped heaps on a jittered periodic grid of F cells: each cell holds one
// heap (or none) of its own size and strength; neighbours overlap into clusters.
float heaps(vec2 uv, float F, float seed, float fill) {
  vec2 p = uv * F, i = floor(p), f = fract(p);
  float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 cell = mod(i + g, F);
    vec2 h = h22(cell + seed), k = h22(cell + seed + 17.7);
    vec2 r = g + 0.2 + 0.6 * h - f;
    float rad = mix(0.38, 0.9, k.x);
    float q = dot(r, r) / (rad * rad);
    s += step(1.0 - fill, k.y) * max(0.0, 1.0 - q) * mix(0.55, 1.0, fract(k.y * 7.3));
  }
  return s;
}
float remap(float v, float a, float b, float c, float d) { return c + (v - a) / max(b - a, 1e-4) * (d - c); }`;

const MAP_FRAG = /* glsl */`
${MAP_NOISE}
varying vec2 vUv;
void main() {
  vec2 uv = vUv;
  // A periodic warp, so heaps are lumpy and bunch into streets instead of a lattice of discs.
  vec2 w = vec2(fbmP(uv + 0.13, 9.0, 4), fbmP(uv + 0.71, 9.0, 4));
  vec2 q = uv + w * 0.011;
  // Where the heaps gather (km scale): clusters and clear lanes.
  float field = fbmP(uv, 2.0, 3) * 0.5 + 0.5;
  // Big heaps (~700 m cells) carrying smaller ones (~300 m) and puffs (~140 m).
  float big = heaps(q, 10.0, 0.0, 0.7);
  float mid = heaps(q + w * 0.004, 24.0, 5.0, 0.75);
  float small = heaps(q + w * 0.006, 52.0, 9.0, 0.8);
  float fine = fbmP(q, 40.0, 4);
  float cov = (big * 0.5 + mid * 0.45 + small * 0.22) * mix(0.35, 1.45, smoothstep(0.25, 0.75, field)) + fine * 0.08;
  cov = clamp(cov * 0.72, 0.0, 1.0);
  // Cell height: the big heaps tower, the scattered puffs stay flat.
  float tall = clamp(big * 0.7 + mid * 0.25 + fbmP(q + 0.5, 6.0, 3) * 0.25, 0.0, 1.0);
  // Billows: inverted Worley at three sizes (used at 4x, so ~110, 55 and 27 m puffs).
  float bil = (1.0 - worleyP(uv, 16.0)) * 0.56 + (1.0 - worleyP(uv, 32.0)) * 0.29 + (1.0 - worleyP(uv, 64.0)) * 0.15;
  // Wisps: fine fBm for the frayed edges.
  float wisp = fbmP(uv, 24.0, 4) * 0.5 + 0.5;
  gl_FragColor = vec4(cov, tall, bil, wisp);
}`;

/** GLSL: the deck's uniforms, shape and lakeCloudAlpha(dir), its opacity along a world direction. */
export const CLOUD_GLSL = /* glsl */`
uniform sampler2D uCloudMap;
uniform float uCover;    // 0 clear .. 1 overcast
uniform float uCirrus;
uniform float uTime;
uniform vec2 uWind;      // accumulated drift, metres
uniform vec3 uDeck;      // coverage threshold, slab thickness, extinction per metre
const float CLOUD_H = ${CLOUD_BASE.toFixed(1)};
const float CIRRUS_H = 1500.0;
const float TILE_INV = ${(1 / TILE).toExponential(6)};

float cHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float cNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), u.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 CROT = mat2(1.6, 1.2, -1.2, 1.6);
float cFbm3(vec2 p) {
  float s = 0.5 * cNoise(p); p = CROT * p;
  s += 0.25 * cNoise(p); p = CROT * p;
  return (s + 0.125 * cNoise(p)) / 0.875;
}
float cFbm5(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * cNoise(p); p = CROT * p; a *= 0.5; }
  return s / 0.96875;
}
// High cirrus: long, thin wisps combed out along the wind.
float cirrusOpacity(vec3 d, float horizon) {
  if (uCirrus <= 0.01) return 0.0;
  float t2 = (CIRRUS_H - cameraPosition.y) / d.y;
  vec2 pc = cameraPosition.xz + d.xz * t2 + uWind * 1.8;
  vec2 qc = mat2(0.94, 0.34, -0.34, 0.94) * pc;
  qc = vec2(qc.x * 0.0009, qc.y * 0.0032);
  float c1 = cFbm5(qc + (cFbm3(qc * 1.3 + 4.0) - 0.5) * 0.5);
  float fib = cNoise(vec2(qc.x * 6.0, qc.y * 0.8) + 3.0); // fibres along the streak
  return smoothstep(0.6, 0.92, c1) * mix(0.55, 1.0, fib) * uCirrus * horizon * exp(-t2 * 0.00006);
}
// Cloud amount in the deck at p, before the billows (can be negative = clear air).
// hf: height through the slab, 0 at the base .. 1 at the top; above: metres of
// this column's cloud still overhead (it filters the skylight reaching p).
float cloudShape(vec3 p, float lod, out float hf, out float above) {
  vec4 m = textureLod(uCloudMap, (p.xz + uWind) * TILE_INV, lod);
  hf = (p.y - CLOUD_H) / uDeck.y;
  float thr = uDeck.x, span = max(1.0 - thr, 0.1);
  // The threshold rises with height: every cell becomes a dome, tall cells reach the top.
  float reach = mix(0.42, 1.0, m.g);
  float rise = pow(clamp(hf / reach, 0.0, 1.2), 1.5);
  above = max(reach * pow(clamp((m.r - thr) / span, 0.0, 1.0), 0.6667) - hf, 0.0) * uDeck.y;
  float d = (m.r - thr - (1.0 - thr) * rise) / span;
  // Flat but slightly ragged base.
  return d * smoothstep(0.0, 0.07, hf + (m.a - 0.5) * 0.05);
}
float cloudShape(vec3 p, float lod, out float hf) { float a; return cloudShape(p, lod, hf, a); }
float lakeCloudAlpha(vec3 d) {
  if (d.y < 0.012) return 0.0;
  float horizon = smoothstep(0.012, 0.09, d.y);
  float aC = cirrusOpacity(d, horizon);
  float t = (CLOUD_H + uDeck.y * 0.15 - cameraPosition.y) / d.y;
  float hf;
  float aU = smoothstep(0.0, 0.18, cloudShape(cameraPosition + d * t, 1.5, hf)) * horizon * exp(-t * 0.00003);
  return aU + aC * (1.0 - aU);
}`;

const VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */`
${SKY_GLSL}
${CLOUD_GLSL}
uniform float uShade;    // weather darkening of the whole deck
uniform float uFlash;
uniform vec3 uCloudSun;  // linear light reaching the deck (sun or moon)
uniform float uPixelAngle;
varying vec3 vWorld;

// Henyey-Greenstein phase, scaled so isotropic scattering is 1.
float hg(float mu, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * mu, 1.5); }

// Full density with the billows biting into the rims.
float cloudDensity(vec3 p, float lod, out float hf, out float above) {
  float d = cloudShape(p, lod, hf, above);
  if (d <= 0.0) return 0.0;
  // The puffs churn: the billow field drifts a little against the deck.
  vec2 q = (p.xz + uWind * 1.18 + vec2(uTime * 0.9, uTime * 0.4)) * (TILE_INV * 6.0) + vec2(hf * 0.031, -hf * 0.019);
  vec4 b = textureLod(uCloudMap, q, lod + 1.0);
  // Billow cores stand proud; the creases between them are bitten deep (cauliflower rims).
  float erode = smoothstep(0.22, 0.72, 1.0 - b.b) * 0.82 + (1.0 - b.a) * 0.18;
  float edge = 1.0 - smoothstep(0.0, 0.45, d);
  d -= erode * mix(0.08, 0.42, edge) * (0.7 + hf * 0.9);
  // A steep ramp: the rims are crisp a few metres in, as real cumulus are.
  return clamp(d * 10.0, 0.0, 1.0);
}

// Optical depth toward the light over a few growing steps. The first two see the
// billows (each bulge shades the next), the far ones only the heap's bulk.
float lightDepth(vec3 p, vec3 L, float lod) {
  float od = 0.0, prev = 0.0, hf, ab;
  for (int i = 0; i < 5; i++) {
    float t = 5.0 * pow(2.3, float(i));
    vec3 q = p + L * t;
    float dn = i < 2 ? cloudDensity(q, lod, hf, ab) : clamp(cloudShape(q, lod + 0.5, hf) * 10.0, 0.0, 1.0);
    od += dn * (t - prev);
    prev = t;
  }
  return od * uDeck.z;
}

void main() {
  vec3 d = normalize(vWorld - cameraPosition);
  if (d.y < 0.012) discard;
  vec3 L = normalize(uSkySunDir);
  float mu = dot(d, L);
  float horizon = smoothstep(0.012, 0.09, d.y);
  // Light from the sky vault above and the land below.
  vec3 skyUp = lakeSkyBase(vec3(0.0, 1.0, 0.0)), skyHor = lakeSkyBase(normalize(vec3(d.x, 0.08, d.z)));
  vec3 ambTop = (skyUp * 0.65 + skyHor * 0.35) * 1.45;
  vec3 ambBase = (skyHor * 0.5 + vec3(0.05, 0.056, 0.052) * length(uCloudSun)) * 0.8;

  vec4 acc = vec4(0.0);
  // Cirrus, lit almost straight through.
  float aC = cirrusOpacity(d, horizon);
  vec3 cirrus = ambTop * 0.5 + uCloudSun * (0.5 + 1.4 * pow(max(mu, 0.0), 6.0));

  // March the cumulus slab.
  float y0 = cameraPosition.y;
  float tIn = max((CLOUD_H - y0) / d.y, 0.0);
  float tOut = (CLOUD_H + uDeck.y - y0) / d.y;
  tOut = min(tOut, tIn + 4200.0); // grazing rays: the far part is haze anyway
  vec3 col = vec3(0.0);
  float T = 1.0;
  float sunUp = smoothstep(-0.1, 0.06, L.y);
  float phase = mix(hg(mu, 0.62), hg(mu, -0.22), 0.4);
  float phaseMS = mix(1.0, phase, 0.12);
  float dt = (tOut - tIn) / float(CLOUD_STEPS);
  // Interleaved-gradient jitter hides the step banding.
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = tIn + dt * jit;
  float hazeK = 1.0 - exp(-tIn * 0.000075);
  float stride = 1.0; // big strides through clear air, fine ones once inside a heap
  for (int i = 0; i < CLOUD_STEPS; i++) {
    if (T < 0.015 || t > tOut) break;
    vec3 p = cameraPosition + d * t;
    float lod = clamp(log2(max(t * uPixelAngle * float(${MAP}) * TILE_INV * 1.5, 1e-3)), 0.0, 6.0);
    float hf, above;
    float dens = cloudDensity(p, lod, hf, above);
    if (dens > 0.003) {
      if (stride > 0.5) { stride = 0.4; t -= dt * 0.6; continue; } // stepped into a heap: back up and refine
      float od = lightDepth(p, L, lod);
      // Beer's law plus a softer multiple-scattering share, and the dark "powder" rims facing the light.
      // (Light scattered many times has forgotten its direction: its phase is nearly flat.)
      float sunT = (exp(-od) * 0.78 * phase + exp(-od * 0.12) * 0.34 * phaseMS) * sunUp;
      float powder = 1.0 - exp(-dens * 4.0);
      // Skylight reaches the base of a towering heap only through the cloud above it.
      vec3 amb = mix(ambBase, ambTop, smoothstep(0.0, 0.9, hf)) * mix(0.3, 1.0, exp(-above * uDeck.z * 0.18));
      vec3 S = uCloudSun * sunT * mix(0.55, 1.0, powder) * 1.2 + amb;
      float st = exp(-dens * uDeck.z * dt * stride);
      col += T * S * (1.0 - st);
      T *= st;
    }
    t += dt * stride;
  }
  float aU = (1.0 - T) * horizon;
  if (aU > 0.0) {
    col /= max(1.0 - T, 1e-4);
    // Silver lining: thin rims crossing in front of the sun.
    // (By moonlight only a faint rim: the moon is far too dim for a bright silver edge.)
    col += uCloudSun * pow(max(mu, 0.0), 12.0) * (1.0 - aU) * 2.0 * sunUp * mix(0.2, 1.0, uSkyDay);
    col *= uShade;
    col += uFlash * vec3(0.85, 0.88, 1.0) * 1.2;
    // Aerial perspective: far cloud fades into the sky behind it.
    vec3 sky = lakeSkyBase(d);
    col = mix(col, sky, clamp(hazeK, 0.0, 0.85));
    aU *= 1.0 - hazeK * hazeK * 0.5;
  }
  acc = vec4(cirrus, aC);
  acc = vec4(col * aU + acc.rgb * acc.a * (1.0 - aU), aU + acc.a * (1.0 - aU));
  if (acc.a < 0.003) discard;
  acc.rgb /= acc.a;
  gl_FragColor = acc;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Draw the tileable cloud map once (RGBA: coverage, cell height, billows, wisps). */
function makeCloudMap(renderer) {
  const rt = new THREE.WebGLRenderTarget(MAP, MAP, {
    type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
  });
  const mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: MAP_FRAG, depthTest: false, depthWrite: false });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  scene.add(quad);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  renderer.setRenderTarget(prev);
  quad.geometry.dispose();
  mat.dispose();
  rt.texture.userData.rt = rt; // kept for QA read-back
  return rt.texture;
}

export function createCloudLayer({ skyUniforms, renderer, radius = 382, lowQuality = false }) {
  const map = makeCloudMap(renderer);
  const uniforms = {
    ...skyUniforms,
    uCloudMap: { value: map },
    uCover: { value: 0.12 },
    uCirrus: { value: 0.5 },
    uTime: { value: 0 },
    uShade: { value: 1 },
    uFlash: { value: 0 },
    uWind: { value: new THREE.Vector2(1830, -940) },
    uDeck: { value: new THREE.Vector3(0.5, 160, 0.03) },
    uCloudSun: { value: new THREE.Color(1, 1, 1) },
    uPixelAngle: { value: 0.0008 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    defines: { CLOUD_STEPS: lowQuality ? 20 : 40 },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    // Drawn in the opaque pass right after the sky dome and before the land,
    // so the peaks stand in front of it: blend it by hand.
    transparent: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  // Upper hemisphere only: nothing of the deck lies below eye level.
  const geo = new THREE.SphereGeometry(radius, 48, 16, 0, Math.PI * 2, 0, Math.PI * 0.5 + 0.02);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'cloudLayer';
  mesh.renderOrder = -8;
  mesh.frustumCulled = false;
  // The march's texture detail follows the size of a pixel on screen.
  mesh.onBeforeRender = (r, s, camera) => {
    const h = r.getRenderTarget() ? r.getRenderTarget().height : r.getDrawingBufferSize(pixelSize).y;
    uniforms.uPixelAngle.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov || 58) / 2) / Math.max(1, h);
  };
  const pixelSize = new THREE.Vector2();

  /**
   * Let a sprite or points material fade where the deck passes in front of it.
   * The view direction comes from the view-space position, so it is right in the mirror too.
   */
  function occlude(material) {
    const shared = { uCloudMap: uniforms.uCloudMap, uCover: uniforms.uCover, uCirrus: uniforms.uCirrus, uTime: uniforms.uTime, uWind: uniforms.uWind, uDeck: uniforms.uDeck };
    const perVertex = material.isPointsMaterial; // stars: one look-up per star
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared);
      const dir = 'normalize(transpose(mat3(viewMatrix)) * mvPosition.xyz)';
      if (perVertex) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\n' + CLOUD_GLSL + '\nvarying float vCloudClear;')
          .replace('#include <project_vertex>', '#include <project_vertex>\n  vCloudClear = 1.0 - lakeCloudAlpha(' + dir + ');');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vCloudClear;')
          .replace('#include <opaque_fragment>', 'diffuseColor.a *= vCloudClear;\n#include <opaque_fragment>');
      } else {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCloudDir;')
          .replace('#include <logdepthbuf_vertex>', 'vCloudDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#include <logdepthbuf_vertex>');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n' + CLOUD_GLSL + '\nvarying vec3 vCloudDir;')
          .replace('#include <opaque_fragment>', 'diffuseColor.a *= 1.0 - lakeCloudAlpha(normalize(vCloudDir));\n#include <opaque_fragment>');
      }
    };
    material.customProgramCacheKey = () => 'lake-cloud-occluded-v2-' + (perVertex ? 'points' : 'sprite');
    return material;
  }

  const windDir = new THREE.Vector2(0.97, 0.24).normalize();
  return {
    mesh,
    uniforms,
    occlude,
    /** cover 0..1, dt seconds, wind 0..1, light: linear colour on the deck, shade/flash 0..1. */
    update({ cover, dt, wind, light, shade, flash }) {
      uniforms.uCover.value = cover;
      uniforms.uCirrus.value = 0.3 * Math.max(0, 1 - cover * 1.15);
      // Coverage threshold, slab depth and density: scattered heaps -> broken deck -> one grey overcast.
      // (The map's coverage median is ~0.25: a threshold of 0.42 leaves ~18% of the sky to heaps.)
      const c = Math.min(1, Math.max(0, cover));
      const over = THREE.MathUtils.smoothstep(c, 0.85, 1);
      uniforms.uDeck.value.set(0.5 - 0.52 * Math.pow(c, 0.9) - 0.2 * over, 190 + 220 * c * c, 0.09 + 0.03 * c);
      uniforms.uWind.value.addScaledVector(windDir, (2.5 + wind * 9) * dt);
      uniforms.uTime.value += dt;
      uniforms.uShade.value = shade;
      uniforms.uFlash.value = flash;
      uniforms.uCloudSun.value.copy(light);
    },
  };
}
