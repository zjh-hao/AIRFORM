// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// The hero: a mirror lake.
// AIRFORM: the tinted cube-map surface is replaced by a planar mirror. Every
// frame the scene is rendered once more from a camera reflected through the
// water plane (an oblique near plane keeps the lakebed out of it). The water
// shader blends that mirror image with the lake's own colour by a Fresnel
// term, so the far water reflects the peaks and forest like glass while the
// shallows at your feet stay clear down to the pebbles. Ripples come from a
// pre-baked tileable normal map scrolled on the GPU and fade with distance,
// which keeps the surface from glittering or shimmering as you move.
import * as THREE from 'three';
import { waveHeight } from '../sim/waves.js';

const DAY_DEEP = new THREE.Color(0x0b3036);
const DAY_SHALLOW = new THREE.Color(0x2f5a4c);
const NIGHT_DEEP = new THREE.Color(0x01060c);
const NIGHT_SHALLOW = new THREE.Color(0x061316);

/** GLSL twin of sim/waves.js waveHeight; lily pads use it to ride the same surface. */
export const LAKE_WAVE_GLSL = `
uniform float uWaveT;
uniform float uWaveCalm;
uniform float uWaveWind;
float lakeWave(float x, float z) {
  float c = clamp(uWaveCalm, 0.0, 1.0);
  float a = 0.3 * (1.0 - c) + 0.012;
  float w = 1.0 + uWaveWind * 1.05;
  float t = uWaveT * (0.72 + uWaveWind * 1.05);
  float swell = sin(x * 0.105 * w + t * 1.08) * 0.4 + sin(z * 0.138 * w - t * 0.92 + 1.7) * 0.3
    + sin((x + z) * 0.066 * w + t * 0.56 + 4.2) * 0.2 + sin((x * 0.22 - z * 0.185) * w + t * 1.55 + 2.6) * 0.1;
  float chop = (sin(x * 0.62 * w + z * 0.31 + t * 2.9) * 0.55 + sin(z * 0.74 * w - x * 0.28 - t * 3.6 + 0.9) * 0.45)
    * (0.09 + uWaveWind * 0.24) * (1.0 - uWaveCalm * 0.55);
  return swell * a + chop * a;
}`;

/**
 * Tileable ripple normal map: a sum of sine waves whose wave vectors are whole
 * numbers of cycles per tile, so the pattern wraps seamlessly. The gradient is
 * analytic, so the map is exact and free of grid artefacts.
 */
function makeRippleNormals(size = 256, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const waves = [];
  for (let i = 0; i < 56; i++) {
    const k = 3 + Math.pow(rnd(), 1.6) * 26; // cycles per tile
    const a = rnd() * Math.PI * 2;
    const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k);
    if (!kx && !ky) continue;
    waves.push({ kx, ky, amp: Math.pow(Math.hypot(kx, ky), -1.25), ph: rnd() * Math.PI * 2 });
  }
  const data = new Uint8Array(size * size * 4);
  const TAU = Math.PI * 2;
  let max = 0;
  const gx = new Float32Array(size * size), gy = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      let dx = 0, dy = 0;
      for (const w of waves) {
        const c = Math.cos(TAU * (w.kx * u + w.ky * v) + w.ph) * w.amp * TAU;
        dx += c * w.kx; dy += c * w.ky;
      }
      const k = j * size + i;
      gx[k] = dx; gy[k] = dy;
      max = Math.max(max, Math.abs(dx), Math.abs(dy));
    }
  }
  const scale = 1.6 / max;
  for (let k = 0; k < size * size; k++) {
    const nx = -gx[k] * scale, ny = -gy[k] * scale;
    const inv = 1 / Math.hypot(nx, ny, 1);
    data[k * 4] = (nx * inv * 0.5 + 0.5) * 255;
    data[k * 4 + 1] = (ny * inv * 0.5 + 0.5) * 255;
    data[k * 4 + 2] = (inv * 0.5 + 0.5) * 255;
    data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
${LAKE_WAVE_GLSL}
uniform mat4 uTextureMatrix;
attribute float depth;
varying vec4 vMirror;
varying vec3 vWorld;
varying float vDepth;
varying vec2 vSwell;
void main() {
  vec3 p = position;
  float h = lakeWave(p.x, p.z);
  // Analytic slope of the swell: it bends the mirror image in long, slow folds.
  float e = 0.6;
  vSwell = vec2(lakeWave(p.x + e, p.z) - lakeWave(p.x - e, p.z), lakeWave(p.x, p.z + e) - lakeWave(p.x, p.z - e)) / (2.0 * e);
  vMirror = uTextureMatrix * vec4(p, 1.0); // projected from the flat plane: steady under waves
  p.y += h;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vDepth = depth;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAG = /* glsl */ `
uniform sampler2D tMirror;
uniform sampler2D tRipple;
uniform float uTime;
uniform float uWind;
uniform float uChop;
uniform float uRain;
uniform float uMirrorOk;
uniform int uWakeCount;
uniform vec3 uWakes[12];
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyLight;
uniform vec3 uFallback;
varying vec4 vMirror;
varying vec3 vWorld;
varying float vDepth;
varying vec2 vSwell;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}

// Rain on the lake: every cell of a jittered grid takes a drop at its own moment and a
// ring runs out from it and dies away; three offset layers of different size hide the grid.
vec2 rainRings(vec2 p, float t, float amount) {
  vec2 acc = vec2(0.0);
  for (int layer = 0; layer < 3; layer++) {
    float s = 0.42 + float(layer) * 0.19;
    vec2 q = p / s + float(layer) * vec2(17.3, 9.1);
    vec2 id = floor(q), f = fract(q) - 0.5;
    float h1 = hash12(id), h2 = hash12(id + 7.7), h3 = hash12(id + 3.1), h4 = hash12(id + 5.3);
    float period = 0.75 + h4 * 0.6;
    float cyc = t / period + h3;
    float age = fract(cyc);
    // Only some drops land in light rain: a fresh coin each cycle.
    float lands = step(hash12(id + floor(cyc) * 1.37), amount);
    vec2 d = f - (vec2(h1, h2) - 0.5) * 0.4;
    float r = length(d);
    float x = (r - age * 0.42) / 0.05;
    float env = (1.0 - age) * (1.0 - age) * exp(-x * x);
    float dh = -(2.0 * x * cos(x * 2.6) + 2.6 * sin(x * 2.6));
    acc += d / max(r, 1e-4) * dh * env * lands / s;
  }
  return acc;
}

vec2 ripple(vec2 uv, float scale, vec2 drift) {
  return texture2D(tRipple, uv * scale + drift).xy * 2.0 - 1.0;
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  // Wind patches: cat's-paws of ripples drifting over otherwise glassy water.
  vec2 wp = vWorld.xz * 0.028 + vec2(uTime * 0.035, uTime * 0.018) * (0.4 + uWind);
  float gust = smoothstep(0.25, 0.85, vnoise(wp) * 0.65 + vnoise(wp * 2.3 + 7.1) * 0.35);
  float strength = mix(0.012, 0.1, uChop) * mix(0.35, 1.35, gust) + uRain * 0.12;

  float spd = 0.6 + uWind * 1.4;
  vec2 uv = vWorld.xz;
  vec2 r = ripple(uv, 0.085, vec2(0.021, 0.013) * uTime * spd) * 0.55
         + ripple(uv, 0.19, vec2(-0.017, 0.029) * uTime * spd) * 0.45;
  // Fine ripples only up close: at a distance they would only alias into sparkle.
  float near = 1.0 - smoothstep(6.0, 30.0, dist);
  r += ripple(uv, 0.47, vec2(0.04, -0.033) * uTime * spd) * 0.35 * near;
  r += ripple(uv, 0.9, vec2(-0.06, 0.05) * uTime * spd) * uRain * 0.6 * near;
  // Detail fades with distance (and grazing view) like a real surface seen through a lens.
  float fade = mix(1.0, 0.3, smoothstep(12.0, 95.0, dist));
  vec2 slope = r * strength * fade + vSwell;
  if (uRain > 0.01) slope += rainRings(uv, uTime, clamp(uRain * 1.4, 0.0, 1.0)) * 0.035 * (1.0 - smoothstep(8.0, 34.0, dist));
  // Surface wakes distort the reflected scene and sun glints together.
  for (int i=0; i<uWakeCount; ++i) {
    vec2 delta = (uv-uWakes[i].xy)/uWakes[i].z;
    float d2 = dot(delta,delta);
    if (d2 < 2.25) {
      float d = sqrt(d2);
      float wave = sin(d*27.0-uTime*7.5)*0.105*(1.0-smoothstep(0.14,1.5,d));
      slope += wave*delta/max(0.09,d);
    }
  }
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

  float cosV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(clamp(1.0 - cosV, 0.0, 1.0), 5.0);

  // Mirror image, nudged by the ripples. Rougher water samples a blurrier mip.
  vec2 muv = vMirror.xy / vMirror.w + slope * (0.2 / (1.0 + dist * 0.03));
  float blur = clamp(uChop * 0.8 + uRain * 1.3 + gust * uChop * 0.6, 0.0, 3.5);
  vec3 refl = texture2D(tMirror, muv, blur).rgb;
  refl = mix(uFallback, refl, uMirrorOk);

  // Water body: light scattered back out of the column, darker over deep water.
  float deepK = smoothstep(0.0, 3.2, vDepth);
  vec3 body = mix(uShallow, uDeep, deepK) * (uSkyLight + uSunColor * max(uSunDir.y, 0.0) * 0.35);
  // How much of the lakebed shows: clear in the shallows, opaque over the deep basin.
  float bodyAlpha = mix(0.1, 0.82, smoothstep(0.0, 4.5, vDepth));
  // Soft edge at the waterline instead of a hard cut.
  float edge = smoothstep(0.0, 0.12, vDepth);

  // Sun glint, broadened with distance so it never breaks into sub-pixel sparkle.
  vec3 H = normalize(uSunDir + V);
  float shin = mix(900.0, 120.0, smoothstep(8.0, 120.0, dist)) * mix(1.0, 0.35, uChop);
  float spec = pow(max(dot(N, H), 0.0), shin) * (shin + 8.0) / 25.0;
  vec3 glint = uSunColor * spec * fresnel * 0.6 * step(0.0, uSunDir.y);

  vec3 rgb = refl * fresnel + body * (1.0 - fresnel) * bodyAlpha + glint;
  float alpha = fresnel + (1.0 - fresnel) * bodyAlpha;
  rgb *= edge; alpha *= edge; // premultiplied
  gl_FragColor = vec4(rgb, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createWater({ isMobile = false, heightAt = null } = {}) {
  const R = 68;
  const SEGS = isMobile ? 112 : 168;
  const geo = new THREE.PlaneGeometry(R * 2, R * 2, SEGS, SEGS);
  geo.rotateX(-Math.PI / 2);
  // Water depth at every vertex, for clear shallows and a soft waterline.
  const pos = geo.attributes.position;
  const depth = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) depth[i] = heightAt ? Math.max(0, -heightAt(pos.getX(i), pos.getZ(i))) : 4;
  geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));

  const waveUniforms = { uWaveT: { value: 0 }, uWaveCalm: { value: 0.55 }, uWaveWind: { value: 0.3 } };
  const textureMatrix = new THREE.Matrix4();
  const mirrorRT = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType, // keeps the sun and bright sky above 1.0 for the tone mapper
    samples: isMobile ? 0 : 4,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const uniforms = {
    ...waveUniforms,
    uTextureMatrix: { value: textureMatrix },
    tMirror: { value: mirrorRT.texture },
    tRipple: { value: makeRippleNormals(isMobile ? 128 : 256) },
    uTime: { value: 0 },
    uWind: { value: 0.3 },
    uChop: { value: 0.4 },
    uRain: { value: 0 },
    uMirrorOk: { value: 1 },
    uWakeCount: { value: 0 },
    uWakes: { value: Array.from({length:12},()=>new THREE.Vector3()) },
    uDeep: { value: DAY_DEEP.clone() },
    uShallow: { value: DAY_SHALLOW.clone() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uSkyLight: { value: new THREE.Color(0.5, 0.55, 0.6) },
    uFallback: { value: new THREE.Color(0.35, 0.45, 0.55) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false, // fish / lakebed / boat hull stay visible through the surface
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water';
  mesh.renderOrder = 2; // after opaque world, before splash rings / wake foam
  mesh.frustumCulled = false;

  // ------------------------------------------------------------ planar mirror
  const mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.layers.enableAll(); // placed suns, moons, stars and clouds live on layer 1
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3(0, 1, 0);
  const origin = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const rot = new THREE.Matrix4();
  const look = new THREE.Vector3();
  const target = new THREE.Vector3();
  const view = new THREE.Vector3();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const size = new THREE.Vector2();
  let mirrorFailed = false;

  const lightDir = new THREE.Vector3();

  const api = {
    mesh,
    waveUniforms,
    clearWakes() { uniforms.uWakeCount.value = 0; },
    wake(x,z,scale) {
      const slot = uniforms.uWakeCount.value;
      if (slot >= uniforms.uWakes.value.length) return;
      uniforms.uWakes.value[slot].set(x,z,scale);
      uniforms.uWakeCount.value++;
    },
    isWet(x,z) { return heightAt(x,z)<-0.12 && Math.max(Math.abs(x),Math.abs(z))<R; },
    surface(x,z) {
      return waveHeight(x,z,waveUniforms.uWaveT.value,waveUniforms.uWaveCalm.value,waveUniforms.uWaveWind.value);
    },
    /** Fraction of the drawing buffer the mirror image is rendered at. */
    resolutionScale: isMobile ? 0.35 : 0.5,
    // Objects hidden while the mirror image renders (ground cover nobody sees
    // in the reflection, rain streaks around the walker).
    hiddenFromReflection: [],

    update(time, calmness, wind) {
      waveUniforms.uWaveT.value = time;
      waveUniforms.uWaveCalm.value = calmness;
      waveUniforms.uWaveWind.value = wind;
      uniforms.uTime.value = time;
      uniforms.uWind.value = wind;
    },

    /** Sun / moon light, sky light and rain from the sky and weather systems. */
    setLighting(sunLight, hemi, rain = 0) {
      lightDir.subVectors(sunLight.position, sunLight.target.position).normalize();
      uniforms.uSunDir.value.copy(lightDir);
      // The sky rebalances its lights for the land; the water keeps the balance it was tuned for.
      const sunI = sunLight.userData.waterIntensity ?? sunLight.intensity;
      const skyI = hemi.userData.waterIntensity ?? hemi.intensity;
      uniforms.uSunColor.value.copy(sunLight.color).multiplyScalar(sunI);
      uniforms.uSkyLight.value.copy(hemi.color).multiplyScalar(skyI * 0.9);
      uniforms.uFallback.value.copy(hemi.color).multiplyScalar(skyI * 0.8);
      uniforms.uRain.value = rain;
    },

    // Renders the mirror image; called right before the main render.
    updateReflection(renderer, scene, camera) {
      if (mirrorFailed) return;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(64, Math.round(size.x * api.resolutionScale)), h = Math.max(64, Math.round(size.y * api.resolutionScale));
      if (mirrorRT.width !== w || mirrorRT.height !== h) mirrorRT.setSize(w, h);

      mesh.updateMatrixWorld();
      origin.setFromMatrixPosition(mesh.matrixWorld);
      camPos.setFromMatrixPosition(camera.matrixWorld);
      view.subVectors(origin, camPos);
      if (view.dot(normal) > 0) return; // eye below the surface
      view.reflect(normal).negate().add(origin);
      rot.extractRotation(camera.matrixWorld);
      look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
      target.subVectors(origin, look).reflect(normal).negate().add(origin);
      mirrorCam.position.copy(view);
      mirrorCam.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
      mirrorCam.lookAt(target);
      mirrorCam.far = camera.far;
      mirrorCam.updateMatrixWorld();
      mirrorCam.projectionMatrix.copy(camera.projectionMatrix);

      textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      textureMatrix.multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse).multiply(mesh.matrixWorld);

      // Oblique near plane at the water level: nothing below the surface ends up in the mirror.
      plane.setFromNormalAndCoplanarPoint(normal, origin).applyMatrix4(mirrorCam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const pm = mirrorCam.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + pm[8]) / pm[0], (Math.sign(clip.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1 - 0.002; pm[14] = clip.w;
      mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert();

      const hidden = api.hiddenFromReflection;
      const prevVis = hidden.map((o) => o.visible);
      for (const o of hidden) o.visible = false;
      mesh.visible = false;
      const prevTarget = renderer.getRenderTarget();
      const autoShadow = renderer.shadowMap.autoUpdate;
      const xr = renderer.xr.enabled;
      renderer.shadowMap.autoUpdate = false; // reuse the frame's shadow map
      renderer.xr.enabled = false;
      try {
        renderer.setRenderTarget(mirrorRT);
        renderer.state.buffers.depth.setMask(true);
        if (renderer.autoClear === false) renderer.clear();
        renderer.render(scene, mirrorCam);
      } catch (err) {
        mirrorFailed = true;
        uniforms.uMirrorOk.value = 0;
        console.warn('[lake] mirror reflections disabled:', err.message || err);
      } finally {
        renderer.setRenderTarget(prevTarget);
        renderer.shadowMap.autoUpdate = autoShadow;
        renderer.xr.enabled = xr;
        mesh.visible = true;
        hidden.forEach((o, i) => { o.visible = prevVis[i]; });
      }
    },

    // Night: a darker water column; the mirror carries the moon and stars.
    setNightLook(nf) {
      uniforms.uDeep.value.copy(DAY_DEEP).lerp(NIGHT_DEEP, nf);
      uniforms.uShallow.value.copy(DAY_SHALLOW).lerp(NIGHT_SHALLOW, nf);
    },

    setCalmLook(calmness) {
      // Calmer water = sharper mirror; choppier = broken, blurrier reflections.
      uniforms.uChop.value = THREE.MathUtils.clamp(1 - calmness, 0, 1);
    },
  };

  return api;
}
