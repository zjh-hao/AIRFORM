// 镜湖 camp fire: a ring of soot-stained stones around a mounded bed of ash
// and charcoal, a teepee of barked logs charred toward the top with embers
// glowing in their cracks, live flames (a turbulent flame shader on
// camera-facing cards) and a thin column of smoke. Smoulders by day, burns
// bright at night.
import * as THREE from 'three';
import { Rng, ValueNoise } from '../sim/rng.js';
import { logUv, timberMaterials, stoneGeometry, rockSurface } from './timber.js';

const NOISE_GLSL = `
float fh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float fn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), u.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * fn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;

// Card that turns about the vertical to face the camera (also the mirror camera).
const BILLBOARD_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toCam = cameraPosition - center;
  toCam.y = 0.0;
  float l = length(toCam);
  vec3 right = l > 1e-4 ? cross(vec3(0.0, 1.0, 0.0), toCam / l) : vec3(1.0, 0.0, 0.0);
  float sx = length(modelMatrix[0].xyz), sy = length(modelMatrix[1].xyz);
  vec3 world = center + right * position.x * sx + vec3(0.0, position.y * sy, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const FLAME_FRAG = `
uniform float uTime;
uniform float uStrength;
uniform float uSeed;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  float t = uTime;
  // Turbulence rising through the flame: two scales of noise scrolling upward.
  float n = fbm(vec2(uv.x * 3.2 + uSeed, uv.y * 2.6 - t * 2.4));
  float n2 = fbm(vec2(uv.x * 6.0 - uSeed, uv.y * 5.0 - t * 3.6));
  float x = (uv.x - 0.5) * 2.0;
  x += (n - 0.5) * 0.9 * uv.y + sin(t * 2.3 + uSeed + uv.y * 5.0) * 0.08 * uv.y;
  // Teardrop: wide at the base, licking up to a wavering tip.
  float width = (1.0 - pow(clamp(uv.y, 0.0, 1.0), 0.9)) * 0.95;
  float body = (1.0 - smoothstep(width * 0.45, width + 0.02, abs(x))) * smoothstep(0.0, 0.1, uv.y);
  float heat = body * (1.15 - uv.y) + (n2 - 0.5) * 0.5 * body;
  heat = clamp(heat - (1.0 - n) * 0.25 * uv.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.55, 0.06, 0.0), vec3(1.0, 0.42, 0.05), smoothstep(0.1, 0.45, heat));
  col = mix(col, vec3(1.0, 0.88, 0.55), smoothstep(0.5, 0.85, heat));
  float a = smoothstep(0.04, 0.3, heat) * uStrength;
  gl_FragColor = vec4(col * 2.4, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SMOKE_FRAG = `
uniform float uTime;
uniform float uLight;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv;
  float n = fbm(vec2(uv.x * 2.5 + uv.y * 0.6, uv.y * 1.8 - uTime * 0.45));
  float drift = (fbm(vec2(uv.y * 1.2 - uTime * 0.2, 3.0)) - 0.5) * 0.5 * uv.y;
  float x = abs((uv.x - 0.5) * 2.0 - drift);
  float width = 0.25 + 0.6 * uv.y;
  float col = (1.0 - smoothstep(width * 0.3, width, x)) * smoothstep(0.0, 0.25, uv.y) * (1.0 - smoothstep(0.55, 1.0, uv.y));
  float a = col * smoothstep(0.35, 0.75, n) * 0.16;
  gl_FragColor = vec4(vec3(0.62, 0.62, 0.64) * uLight, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Bed of ash: pale in the middle, charcoal around it, burnt earth at a ragged edge; slightly mounded. */
function ashBed(noise) {
  const rings = 8, segs = 44, P = [0, 0.055, 0], C = [0.44, 0.42, 0.4], I = [];
  const ash = [0.44, 0.42, 0.4], coal = [0.06, 0.055, 0.05], earth = [0.15, 0.115, 0.085];
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let r = 1; r <= rings; r++) {
    for (let a = 0; a < segs; a++) {
      const ang = (a / segs) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
      const edge = 0.7 + 0.1 * noise.fbm(ca * 1.6 + 5, sa * 1.6 + 5, 3);
      const t = r / rings, rr = edge * t;
      const x = ca * rr, z = sa * rr;
      const n = noise.fbm(x * 7 + 1, z * 7 + 2, 2) * 0.5 + 0.5;
      P.push(x, 0.075 * (1 - t * t) - 0.025 + 0.012 * n * (1 - t), z);
      let c = mix(ash, coal, sm(0.12, 0.55, t + (n - 0.5) * 0.3));
      c = mix(c, earth, sm(0.6, 1, t));
      C.push(...c.map((v) => v * (0.8 + 0.4 * n)));
    }
  }
  for (let a = 0; a < segs; a++) I.push(0, 1 + ((a + 1) % segs), 1 + a);
  for (let r = 1; r < rings; r++) {
    const r0 = 1 + (r - 1) * segs, r1 = 1 + r * segs;
    for (let a = 0; a < segs; a++) {
      const b = (a + 1) % segs;
      I.push(r0 + a, r1 + b, r1 + a, r0 + a, r0 + b, r1 + b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** Builds the fire into `fire` (a group already standing on the ground) and returns its per-frame update. */
export function createCampfire(fire, { shade = (m) => m } = {}) {
  const rng = new Rng(77);
  const noise = new ValueNoise(78, 32);
  const timber = timberMaterials();

  // ---------------------------------------------------------------- stones
  const stoneMat = rockSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }), 'fire-stone');
  const stones = 13;
  for (let i = 0; i < stones; i++) {
    const a = (i / stones) * Math.PI * 2 + rng.float(-0.08, 0.08);
    const r = rng.float(0.74, 0.84), s = rng.float(0.15, 0.22);
    const scale = [s * rng.float(0.95, 1.3), s * rng.float(0.62, 0.82), s * rng.float(0.85, 1.15)];
    const sootDir = new THREE.Vector3(-Math.cos(a), 0.25, -Math.sin(a)).normalize();
    const tone = rng.float(0.85, 1.1);
    const g = stoneGeometry(noise, i * 1.7 + 3, scale, { sootDir, base: [0.36 * tone, 0.345 * tone, 0.32 * tone] });
    const st = shade(new THREE.Mesh(g, stoneMat));
    st.position.set(Math.cos(a) * r, scale[1] * 0.45, Math.sin(a) * r);
    fire.add(st);
  }

  // ---------------------------------------------------------------- ash and coals
  const bed = new THREE.Mesh(ashBed(noise), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  bed.receiveShadow = true;
  fire.add(bed);
  const emberMat = new THREE.MeshStandardMaterial({ color: 0x2a120a, emissive: 0xff5418, emissiveIntensity: 1, roughness: 0.9, metalness: 0 });
  const coalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  for (let i = 0; i < 16; i++) {
    const a = rng.float(0, Math.PI * 2), r = Math.sqrt(rng.float()) * 0.34;
    const s = rng.float(0.035, 0.07);
    const glowing = i % 2 === 0 && r < 0.26;
    const g = stoneGeometry(noise, 40 + i, [s, s * 0.6, s * rng.float(0.8, 1.3)], { base: [0.07, 0.06, 0.055], detail: 1 });
    const m = new THREE.Mesh(g, glowing ? emberMat : coalMat);
    m.position.set(Math.cos(a) * r, 0.055 * (1 - (r / 0.7) ** 2) + s * 0.2, Math.sin(a) * r);
    m.rotation.y = rng.float(0, Math.PI * 2);
    fire.add(m);
  }

  // ---------------------------------------------------------------- teepee of logs
  const logU = { uTime: { value: 0 }, uEmber: { value: 1 } };
  const logGeo = logUv(new THREE.CylinderGeometry(0.045, 0.07, 0.8, 12, 8), 1, 0.7);
  {
    const p = logGeo.attributes.position, burn = [], col = [];
    for (let i = 0; i < p.count; i++) {
      const b = (p.getY(i) + 0.4) / 0.8; // 0 at the end resting on the ground, 1 at the apex in the fire
      burn.push(b);
      const k = 1 - 0.94 * Math.min(1, Math.max(0, (b - 0.3) / 0.45));
      col.push(k, k * 0.97, k * 0.95);
    }
    logGeo.setAttribute('burn', new THREE.Float32BufferAttribute(burn, 1));
    logGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const logMat = timber.bark.clone();
  logMat.vertexColors = true;
  logMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = logU.uTime;
    sh.uniforms.uEmber = logU.uEmber;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float burn;\nvarying float vBurn;\nvarying vec3 vLogP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBurn = burn;\n  vLogP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uEmber;\nvarying float vBurn;\nvarying vec3 vLogP;\n' + NOISE_GLSL)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    // Embers glowing in the cracks of the charred wood, breathing slowly.
    float crack = fn(vec2(atan(vLogP.z, vLogP.x) * 4.0, vLogP.y * 22.0)) * 0.6 + fn(vLogP.xz * 60.0 + vLogP.y * 30.0) * 0.4;
    float pulse = 0.7 + 0.3 * sin(uTime * 2.1 + vLogP.y * 25.0);
    float glow = smoothstep(0.5, 0.95, vBurn) * smoothstep(0.5, 0.82, crack) * pulse;
    totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * glow * uEmber;
  }`);
  };
  logMat.customProgramCacheKey = () => 'lake-fire-log';
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng.float(-0.2, 0.2);
    const base = new THREE.Vector3(Math.cos(a) * 0.45, 0.03, Math.sin(a) * 0.45);
    const apex = new THREE.Vector3(Math.cos(a + 0.5) * 0.05, rng.float(0.5, 0.58), Math.sin(a + 0.5) * 0.05);
    dir.subVectors(apex, base);
    const len = dir.length();
    const log = shade(new THREE.Mesh(logGeo, [logMat, logMat, timber.end]));
    log.quaternion.setFromUnitVectors(up, dir.normalize());
    log.scale.set(1, len / 0.8, 1);
    log.position.copy(base).addScaledVector(dir, len / 2);
    log.rotateY(rng.float(0, Math.PI * 2));
    fire.add(log);
  }

  // ---------------------------------------------------------------- flames and smoke
  const flameU = { uTime: { value: 0 }, uStrength: { value: 1 } };
  const flames = [];
  const card = new THREE.PlaneGeometry(1, 1);
  card.translate(0, 0.5, 0);
  for (const [x, z, w, h, seed] of [[0, 0, 0.55, 0.95, 1.3], [0.1, 0.05, 0.34, 0.62, 4.7], [-0.09, -0.04, 0.32, 0.55, 8.1]]) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: flameU.uTime, uStrength: flameU.uStrength, uSeed: { value: seed } },
      vertexShader: BILLBOARD_VERT,
      fragmentShader: FLAME_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const f = new THREE.Mesh(card, mat);
    f.position.set(x, 0.08, z);
    f.scale.set(w, h, 1);
    f.renderOrder = 4;
    f.userData.h = h;
    flames.push(f);
    fire.add(f);
  }
  const smokeU = { uTime: { value: 0 }, uLight: { value: 1 } };
  const smoke = new THREE.Mesh(card, new THREE.ShaderMaterial({
    uniforms: smokeU,
    vertexShader: BILLBOARD_VERT,
    fragmentShader: SMOKE_FRAG,
    transparent: true,
    depthWrite: false,
  }));
  smoke.position.set(0, 0.45, 0);
  smoke.scale.set(1.1, 3.2, 1);
  smoke.renderOrder = 5;
  fire.add(smoke);

  const light = new THREE.PointLight(0xff8a3a, 0, 13, 1.7);
  light.position.set(0, 0.9, 0);
  fire.add(light);

  return {
    /** glow: 0 by day .. 1 at night. */
    update(glow, time) {
      const flicker = 0.88 + 0.07 * Math.sin(time * 4.1) + 0.035 * Math.sin(time * 6.7 + 0.7) + 0.015 * Math.sin(time * 9.3 + 2.1);
      emberMat.emissiveIntensity = (0.9 + glow * 2.4) * flicker;
      logU.uTime.value = time;
      logU.uEmber.value = (0.6 + glow * 1.8) * flicker;
      flameU.uTime.value = time;
      // By day the fire is low and pale against the sunlit grass; at night it stands up and burns bright.
      flameU.uStrength.value = 0.32 + glow * 0.68;
      for (const f of flames) f.scale.y = f.userData.h * (0.55 + 0.45 * glow);
      smokeU.uTime.value = time;
      smokeU.uLight.value = 1 - glow * 0.8;
      light.intensity = glow * 9 * flicker;
    },
  };
}
