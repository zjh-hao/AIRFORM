// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Rain streaks, mist banks — classic Points/Sprites, recycled around origin.
import * as THREE from 'three';
import { Rng } from '../sim/rng.js';
import { clamp01 } from '../sim/controls.js';
import { makeMistTexture } from './textures.js';

const RAIN_CAP = 14000;

// AIRFORM: rain as a field of soft, thin streaks drawn on the GPU. Every drop
// has a fixed place on a world lattice that wraps round the walker, falls at
// near its terminal speed (about 9 m/s), drifts with the wind and is drawn as
// a camera-facing streak along its own velocity, as long as it moves during a
// camera exposure. It shows by the grey daylight it refracts: a little lighter
// than what is behind it, nearly lost against the sky, plain against the
// trees and the water. Near drops are larger and fainter, far ones melt into
// a haze. Splash rings on the lake come from the water shader.
const RAIN_VERT = /* glsl */`
attribute vec2 corner;   // x across the streak (-1..1), y along it (0 head .. 1 tail)
attribute vec4 aSeed;    // lattice x, z, fall phase, speed
attribute float aRank;   // 0..1: drops are switched on in this order as the rain thickens
uniform vec3 uEye;
uniform float uTime;
uniform float uDensity;
uniform vec2 uWind;
uniform float uRadius;
uniform float uHeight;
uniform float uFall;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float on = step(aRank, uDensity);
  float speed = uFall * (0.8 + 0.4 * aSeed.w);
  float H = uHeight;
  float fallen = mod(uTime * speed + aSeed.z * H, H);
  vec3 vel = vec3(uWind.x, -speed, uWind.y);
  vec2 drift = uWind * (fallen / speed);
  vec2 xz = aSeed.xy * 2.0 * uRadius + drift;
  xz = uEye.xz - uRadius + mod(xz - (uEye.xz - uRadius), 2.0 * uRadius);
  vec3 P = vec3(xz.x, uEye.y + H * 0.45 - fallen, xz.y);
  vec3 dir = normalize(vel);
  vec3 toEye = cameraPosition - P;
  float d = length(toEye);
  vec3 side = normalize(cross(dir, toEye / max(d, 1e-3)));
  // Streak: about one 1/40 s exposure of the fall; a little thicker far off so it covers a pixel.
  float len = speed * 0.028 * (0.8 + 0.4 * aSeed.w);
  float wid = 0.0035 + d * 0.0011;
  vec3 pos = P - dir * len * corner.y + side * wid * corner.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  vUv = corner;
  // Fade the drops right at the lens and those far out, where they become haze.
  vAlpha = on * smoothstep(0.6, 2.5, d) * (1.0 - smoothstep(uRadius * 0.55, uRadius, d));
}`;

const RAIN_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float across = 1.0 - vUv.x * vUv.x;
  float along = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  float a = across * along * vAlpha * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createRain({ seed = 31 }) {
  const rng = new Rng(seed);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); // placed in the shader
  geo.setAttribute('corner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, -1, 1, 1, 1], 2));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  const seeds = new Float32Array(RAIN_CAP * 4), ranks = new Float32Array(RAIN_CAP);
  for (let i = 0; i < RAIN_CAP; i++) {
    seeds[i * 4] = rng.float(); seeds[i * 4 + 1] = rng.float(); seeds[i * 4 + 2] = rng.float(); seeds[i * 4 + 3] = rng.float();
    ranks[i] = (i + rng.float()) / RAIN_CAP;
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.setAttribute('aRank', new THREE.InstancedBufferAttribute(ranks, 1));
  geo.instanceCount = RAIN_CAP;
  const uniforms = {
    uEye: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uDensity: { value: 0 },
    uWind: { value: new THREE.Vector2() },
    uRadius: { value: 24 },
    uHeight: { value: 16 },
    uFall: { value: 8.8 },
    uColor: { value: new THREE.Color(0.55, 0.6, 0.66) },
    uOpacity: { value: 0.3 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, uniforms, transparent: true, depthWrite: false });
  const points = new THREE.Mesh(geo, mat);
  points.name = 'rain';
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 4; // after the water and its rings
  let t = 0;
  const api = {
    points,
    activeCount: 0,
    /** Tint for the drops (the light they pick up): call with the sky's haze colour. */
    setLight(color, night = 0) {
      uniforms.uColor.value.copy(color).multiplyScalar(1.35);
      uniforms.uOpacity.value = 0.3 * (1 - night * 0.55);
    },
    update(dt, intensity, wind, maxCount, eye) {
      const k = clamp01(intensity);
      const count = Math.min(maxCount, Math.round(RAIN_CAP * k));
      this.activeCount = count;
      points.visible = count > 20;
      if (!points.visible) return;
      t += dt;
      uniforms.uTime.value = t;
      uniforms.uDensity.value = count / RAIN_CAP;
      uniforms.uWind.value.set(1.0 + wind * 3.5, 0.4 + wind * 1.2);
      if (eye) uniforms.uEye.value.copy(eye);
    },
  };
  return api;
}

export function createMist({ seed = 87, avoid = [] }) {
  const rng = new Rng(seed);
  const tex = makeMistTexture();
  const group = new THREE.Group();
  group.name = 'mist';
  const banks = [];
  for (let i = 0; i < 12; i++) {
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
    const s = new THREE.Sprite(mat);
    const angle = rng.float(0, Math.PI * 2);
    const radius = rng.float(6, 52);
    s.position.set(Math.cos(angle) * radius, rng.float(0.35, 1.1), Math.sin(angle) * radius);
    const w = rng.float(10, 22);
    s.scale.set(w, w * 0.22, 1);
    s.userData = { drift: rng.float(0.2, 0.7), phase: rng.float(0, Math.PI * 2) };
    group.add(s);
    banks.push(s);
  }
  const api = {
    group,
    update(dt, time, mistLevel, cameraPos) {
      const vis = clamp01(mistLevel);
      group.visible = vis > 0.02;
      if (!group.visible) return;
      for (const s of banks) {
        s.position.x += Math.cos(s.userData.phase) * s.userData.drift * dt;
        s.position.z += Math.sin(s.userData.phase) * s.userData.drift * dt;
        s.userData.phase += dt * 0.05;
        const r = Math.hypot(s.position.x, s.position.z);
        if (r > 58) {
          s.position.x *= -0.9;
          s.position.z *= -0.9;
        }
        // fade banks that drift too close to the camera (no giant blobs)
        let near = 1;
        if (cameraPos) {
          const d = Math.hypot(s.position.x - cameraPos.x, s.position.z - cameraPos.z);
          near = clamp01((d - 7) / 12);
        }
        // Flat banks must not drift through solid ground (the islet): there the sprite's
        // cut edge would show as a pale hillside.
        let clear = 1;
        for (const a of avoid) clear = Math.min(clear, clamp01((Math.hypot(s.position.x - a.x, s.position.z - a.z) - a.r) / 8));
        s.material.opacity =
          vis * near * clear * (0.11 + 0.07 * Math.sin(time * 0.3 + s.userData.phase * 4));
      }
    }
  };
  return api;
}
