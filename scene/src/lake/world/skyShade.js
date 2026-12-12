// 镜湖 sky colour, shared by the dome, the cloud deck, the far peaks' haze and
// the image-based light, so distant rock and cloud fade into exactly the sky
// that is behind them.
// AIRFORM: daylight comes from a physical atmosphere (Rayleigh, Mie and ozone
// single scattering above a lake at 1840 m). It is integrated into a small
// "sky-view" table whenever the sun moves: one half holds the Rayleigh light
// with its phase, the other the Mie light without it, so the bright aureole
// round the sun is drawn per pixel at full sharpness. Night keeps the hand-set
// palette; the two cross-fade through twilight. The same model runs on the CPU
// for the fog, so the haze on the hills matches the sky above them.
import * as THREE from 'three';

const LUT_W = 128; // azimuth samples per half (0 = toward the sun .. 180 degrees away)
const LUT_H = 128; // elevation samples, packed tight around the horizon

export function createSkyUniforms() {
  return {
    uSkyZen: { value: new THREE.Vector3(0.16, 0.4, 0.8) }, // night palette, sRGB 0..1
    uSkyHor: { value: new THREE.Vector3(0.66, 0.86, 1) },
    uSkySunDir: { value: new THREE.Vector3(0, 1, 0) }, // toward the visible sun or moon
    uSkyGlow: { value: new THREE.Color(0, 0, 0) }, // linear glow colour around it
    uSkyBright: { value: 1 }, // lightning flash
    uSkyLUT: { value: null },
    uSkyPhysSun: { value: new THREE.Vector3(0, 1, 0) }, // toward the true sun, also below the horizon
    uSkyDay: { value: 1 }, // weight of the physical sky against the night palette
    uSkyWeather: { value: new THREE.Vector2(0, 1) }, // x: greying, y: dimming under cloud
    uSkyOvercast: { value: new THREE.Vector4(0.1, 0.1, 0.1, 0) }, // the deck's light from below (rgb) and how much of the sky it closes (a)
  };
}

/** GLSL: lakeSky(dir) returns the linear sky radiance seen along a world direction. */
export const SKY_GLSL = /* glsl */`
uniform vec3 uSkyZen;
uniform vec3 uSkyHor;
uniform vec3 uSkySunDir;
uniform vec3 uSkyGlow;
uniform float uSkyBright;
uniform sampler2D uSkyLUT;
uniform vec3 uSkyPhysSun;
uniform float uSkyDay;
uniform vec2 uSkyWeather;
uniform vec4 uSkyOvercast;
// Physical sky without the weather: Rayleigh from the table, Mie with its phase.
vec3 lakeSkyPhys(vec3 d) {
  float e = asin(clamp(d.y, -1.0, 1.0));
  float v = 0.5 + 0.5 * sign(e) * sqrt(abs(e) * 0.63661977);
  vec2 h = d.xz, s = uSkyPhysSun.xz;
  float hl = length(h), sl = length(s);
  float c = hl > 1e-4 && sl > 1e-4 ? dot(h, s) / (hl * sl) : 1.0;
  float u = clamp(acos(clamp(c, -1.0, 1.0)) * 0.31830989, ${(0.5 / LUT_W).toFixed(6)}, ${(1 - 0.5 / LUT_W).toFixed(6)}) * 0.5;
  vec3 ray = texture2D(uSkyLUT, vec2(u, v)).rgb;
  vec3 mie = texture2D(uSkyLUT, vec2(u + 0.5, v)).rgb;
  float mu = dot(d, uSkyPhysSun);
  const float g = 0.8;
  float pm = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5));
  return ray + mie * pm;
}
vec3 lakeSkyBase(vec3 d) {
  // Night palette: deep zenith easing into the horizon colour, a thin pale band at eye level.
  float hy = max(d.y, 0.0);
  vec3 c = mix(uSkyZen, uSkyHor, pow(max(1.0 - hy, 0.0), 3.2));
  c = mix(c, uSkyHor * 1.04 + 0.012, exp(-hy * 30.0) * 0.3);
  c *= mix(1.0, 0.62, smoothstep(0.0, -0.45, d.y));
  vec3 col = pow(clamp(c, vec3(0.0), vec3(1.0)), vec3(2.2));
  if (uSkyDay > 0.001) col = mix(col, lakeSkyPhys(d), uSkyDay);
  // Cloud cover greys and dims the whole vault.
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  return mix(col, vec3(lum), uSkyWeather.x) * uSkyWeather.y * uSkyBright;
}
vec3 lakeSky(vec3 d) {
  // Extra glow round the moon (and a little round the sun under cloud).
  float mu = max(dot(d, uSkySunDir), 0.0);
  return lakeSkyBase(d) + uSkyGlow * (pow(max(mu, 0.0), 5.0) * 0.16 + pow(max(mu, 0.0), 40.0) * 0.4);
}
// The air between the eye and a distant slope: lit by the sky, or under an overcast by the grey deck.
vec3 lakeHaze(vec3 d) { return mix(lakeSky(d), uSkyOvercast.rgb, uSkyOvercast.a); }`;

// ------------------------------------------------------------------ atmosphere
// Shared by the GPU table and the CPU fog colour. Metres.
const ATMO = {
  Re: 6360e3, Ra: 6460e3, alt: 1840,
  ray: [5.802e-6, 13.558e-6, 33.1e-6], hr: 8000,
  mie: 1.1e-5, mieExt: 1.22e-5, hm: 1200,
  ozone: [0.65e-6, 1.881e-6, 0.085e-6],
  sun: 14,
  ms: 0.45, msWhite: 0.25, // multiple-scattering share and how much whiter it is
};

const ATMO_GLSL = /* glsl */`
const float PI_A = 3.14159265;
const float RE = ${ATMO.Re.toFixed(1)}, RA = ${ATMO.Ra.toFixed(1)}, ALT = ${ATMO.alt.toFixed(1)};
const vec3 BR = vec3(${ATMO.ray.map((v) => v.toExponential(4)).join(', ')});
const float BM = ${ATMO.mie.toExponential(4)}, BME = ${ATMO.mieExt.toExponential(4)};
const vec3 BO = vec3(${ATMO.ozone.map((v) => v.toExponential(4)).join(', ')});
const float HR = ${ATMO.hr.toFixed(1)}, HM = ${ATMO.hm.toFixed(1)};
vec2 aSphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd), c = dot(ro, ro) - r * r, d = b * b - c;
  if (d < 0.0) return vec2(-1.0); // a miss reads as "behind the eye"
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}
vec3 aDens(float h) { return vec3(exp(-h / HR), exp(-h / HM), max(0.0, 1.0 - abs(h - 25000.0) / 15000.0)); }
// Single scattering toward the eye along rd with the sun along sd: Rayleigh (phase applied) and Mie (no phase).
void aScatter(vec3 rd, vec3 sd, out vec3 outR, out vec3 outM) {
  vec3 ro = vec3(0.0, RE + ALT, 0.0);
  float tMax = aSphere(ro, rd, RA).y;
  vec2 tg = aSphere(ro, rd, RE);
  if (tg.x > 0.0) tMax = min(tMax, tg.x);
  const int N = 40, M = 10;
  float dt = tMax / float(N);
  vec3 sumR = vec3(0.0), sumM = vec3(0.0), odV = vec3(0.0);
  for (int i = 0; i < N; i++) {
    // Samples crowd toward the eye, where the air is densest.
    float t0 = tMax * pow(float(i) / float(N), 2.0), t1 = tMax * pow(float(i + 1) / float(N), 2.0);
    float ds = t1 - t0;
    vec3 p = ro + rd * (t0 + ds * 0.5);
    vec3 dn = aDens(length(p) - RE) * ds;
    odV += dn * 0.5;
    if (aSphere(p, sd, RE).x > 0.0) { odV += dn * 0.5; continue; } // in the planet's shadow
    float tl = aSphere(p, sd, RA).y, dl = tl / float(M);
    vec3 odL = vec3(0.0);
    for (int j = 0; j < M; j++) odL += aDens(length(p + sd * (float(j) + 0.5) * dl) - RE) * dl;
    vec3 tau = BR * (odV.x + odL.x) + BME * (odV.y + odL.y) + BO * (odV.z + odL.z);
    vec3 att = exp(-tau);
    sumR += dn.x * att;
    sumM += dn.y * att;
    odV += dn * 0.5;
  }
  float mu = dot(rd, sd);
  // Light scattered more than once arrives from all over the vault: an isotropic,
  // slightly whitened share of what the air scatters (it lifts and pales the sky).
  vec3 ms = (sumR * BR + sumM * BM) * ${(ATMO.ms / (4 * Math.PI)).toFixed(5)};
  ms = mix(ms, vec3(dot(ms, vec3(0.2126, 0.7152, 0.0722))), ${ATMO.msWhite.toFixed(2)});
  outR = ${ATMO.sun.toFixed(2)} * (sumR * BR * (3.0 / (16.0 * PI_A)) * (1.0 + mu * mu) + ms);
  outM = ${ATMO.sun.toFixed(2)} * sumM * BM;
}`;

const LUT_FRAG = /* glsl */`
${ATMO_GLSL}
uniform float uSunEl;
varying vec2 vUv;
void main() {
  float u = fract(vUv.x * 2.0);
  float phi = u * PI_A;
  float a = vUv.y * 2.0 - 1.0;
  float e = sign(a) * a * a * PI_A * 0.5;
  vec3 rd = vec3(cos(e) * cos(phi), sin(e), cos(e) * sin(phi));
  vec3 sd = vec3(cos(uSunEl), sin(uSunEl), 0.0);
  vec3 R, M;
  aScatter(rd, sd, R, M);
  gl_FragColor = vec4(vUv.x < 0.5 ? R : M, 1.0);
}`;

const ENV_FRAG = /* glsl */`
SKY_PARS
CLOUD_PARS
uniform vec3 uGround;
uniform vec3 uEnvCloud;
varying vec2 vUv;
void main() {
  // three.js equirect layout: u from atan(z, x), v from the elevation.
  float phi = (vUv.x - 0.5) * 6.2831853, th = (vUv.y - 0.5) * 3.1415927;
  vec3 d = vec3(cos(phi) * cos(th), sin(th), sin(phi) * cos(th));
  vec3 sd = normalize(vec3(d.x, max(d.y, 0.02), d.z));
  vec3 sky = lakeSky(sd);
#ifdef ENV_CLOUDS
  // What the land actually sees overhead is the deck: under overcast, a dim grey ceiling.
  sky = mix(sky, uEnvCloud, lakeCloudAlpha(sd));
#endif
  // Below eye level: the lit bank and lake, fading out of the horizon haze.
  vec3 col = mix(uGround, sky, smoothstep(-0.12, 0.02, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** CPU twin of aScatter: linear RGB along rd (unit [x,y,z]) with the sun along sd, Mie phase g = 0.8 included. */
export function scatterCPU(rd, sd) {
  const { Re, Ra, alt, ray, mie, mieExt, ozone, hr, hm, sun } = ATMO;
  const sphere = (o, d, r) => {
    const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
    const c = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - r * r;
    const q = b * b - c;
    if (q < 0) return [-1, -1]; // a miss reads as "behind the eye"
    const s = Math.sqrt(q);
    return [-b - s, -b + s];
  };
  const dens = (h) => [Math.exp(-h / hr), Math.exp(-h / hm), Math.max(0, 1 - Math.abs(h - 25000) / 15000)];
  const ro = [0, Re + alt, 0];
  let tMax = sphere(ro, rd, Ra)[1];
  const tg = sphere(ro, rd, Re);
  if (tg[0] > 0) tMax = Math.min(tMax, tg[0]);
  const N = 24, M = 8;
  const sumR = [0, 0, 0], sumM = [0, 0, 0], odV = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const t0 = tMax * (i / N) ** 2, t1 = tMax * ((i + 1) / N) ** 2, ds = t1 - t0, tm = t0 + ds / 2;
    const p = [ro[0] + rd[0] * tm, ro[1] + rd[1] * tm, ro[2] + rd[2] * tm];
    const dn = dens(Math.hypot(...p) - Re).map((v) => v * ds);
    for (let k = 0; k < 3; k++) odV[k] += dn[k] * 0.5;
    if (sphere(p, sd, Re)[0] > 0) { for (let k = 0; k < 3; k++) odV[k] += dn[k] * 0.5; continue; }
    const tl = sphere(p, sd, Ra)[1], dl = tl / M;
    const odL = [0, 0, 0];
    for (let j = 0; j < M; j++) {
      const s = (j + 0.5) * dl;
      const dj = dens(Math.hypot(p[0] + sd[0] * s, p[1] + sd[1] * s, p[2] + sd[2] * s) - Re);
      for (let k = 0; k < 3; k++) odL[k] += dj[k] * dl;
    }
    for (let c = 0; c < 3; c++) {
      const att = Math.exp(-(ray[c] * (odV[0] + odL[0]) + mieExt * (odV[1] + odL[1]) + ozone[c] * (odV[2] + odL[2])));
      sumR[c] += dn[0] * att;
      sumM[c] += dn[1] * att;
    }
    for (let k = 0; k < 3; k++) odV[k] += dn[k] * 0.5;
  }
  const mu = rd[0] * sd[0] + rd[1] * sd[1] + rd[2] * sd[2], g = 0.8;
  const pr = 3 / (16 * Math.PI) * (1 + mu * mu);
  const pm = 0.1193662 * (1 - g * g) * (1 + mu * mu) / ((2 + g * g) * Math.pow(Math.max(1 + g * g - 2 * g * mu, 1e-4), 1.5));
  const ms = [0, 1, 2].map((c) => (sumR[c] * ray[c] + sumM[c] * mie) * ATMO.ms / (4 * Math.PI));
  const msL = ms[0] * 0.2126 + ms[1] * 0.7152 + ms[2] * 0.0722;
  return [0, 1, 2].map((c) => sun * (sumR[c] * ray[c] * pr + sumM[c] * mie * pm + ms[c] + (msL - ms[c]) * ATMO.msWhite));
}

/**
 * The sky-view table and the equirect environment it lights the scene with.
 * update() re-integrates the table only when the sun has moved.
 */
export function createSkyAtmosphere(renderer, uniforms) {
  const lutRT = new THREE.WebGLRenderTarget(LUT_W * 2, LUT_H, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
  lutRT.texture.wrapS = lutRT.texture.wrapT = THREE.ClampToEdgeWrapping;
  uniforms.uSkyLUT.value = lutRT.texture;
  const quad = new THREE.PlaneGeometry(2, 2);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const lutMat = new THREE.ShaderMaterial({ uniforms: { uSunEl: { value: 0.6 } }, vertexShader: QUAD_VERT, fragmentShader: LUT_FRAG, depthTest: false, depthWrite: false });
  const lutScene = new THREE.Scene();
  lutScene.add(new THREE.Mesh(quad, lutMat));

  const envRT = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
  envRT.texture.mapping = THREE.EquirectangularReflectionMapping;
  const envUniforms = { ...uniforms, uGround: { value: new THREE.Color(0.02, 0.03, 0.02) }, uEnvCloud: { value: new THREE.Color(0.3, 0.31, 0.33) } };
  let envMat = new THREE.ShaderMaterial({ uniforms: envUniforms, vertexShader: QUAD_VERT, fragmentShader: ENV_FRAG.replace('SKY_PARS', SKY_GLSL).replace('CLOUD_PARS', ''), depthTest: false, depthWrite: false });
  const envMesh = new THREE.Mesh(quad, envMat);
  const envScene = new THREE.Scene();
  envScene.add(envMesh);

  let lastEl = NaN;
  const render = (scene) => {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(scene === lutScene ? lutRT : envRT);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
  };
  return {
    envTexture: envRT.texture,
    groundColor: envUniforms.uGround.value,
    cloudColor: envUniforms.uEnvCloud.value,
    /** Let the environment see the cloud deck (its GLSL and uniforms come from the cloud layer). */
    useClouds(cloudGlsl, cloudUniforms) {
      Object.assign(envUniforms, cloudUniforms, { uGround: envUniforms.uGround, uEnvCloud: envUniforms.uEnvCloud });
      envMat.dispose();
      envMat = envMesh.material = new THREE.ShaderMaterial({ uniforms: envUniforms, defines: { ENV_CLOUDS: 1 }, vertexShader: QUAD_VERT, fragmentShader: ENV_FRAG.replace('SKY_PARS', SKY_GLSL).replace('CLOUD_PARS', cloudGlsl), depthTest: false, depthWrite: false });
    },
    /** Re-integrate the table for a sun at this elevation (radians). Returns true if it changed. */
    update(sunEl) {
      if (Math.abs(sunEl - lastEl) < 1e-4) return false;
      lastEl = sunEl;
      lutMat.uniforms.uSunEl.value = sunEl;
      render(lutScene);
      return true;
    },
    renderEnv() { render(envScene); },
  };
}
