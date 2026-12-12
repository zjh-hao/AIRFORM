// 镜湖 cloud shadows: every lit surface (bank, peaks, forest, grass, timber)
// looks up the cloud map along the sun's ray and dims its direct sunlight where
// a heap passes overhead, so soft shadows drift over the meadows and climb the
// mountainsides with the wind. Under an overcast deck everything sits in the
// shade, as it should. One blurred texture read per pixel.
import * as THREE from 'three';
import { CLOUD_BASE, CLOUD_TILE } from './clouds.js';

const PARS = /* glsl */`
#ifdef LAKE_CLOUD_SHADOW
uniform sampler2D uCsMap;
uniform vec2 uCsWind;
uniform vec3 uCsDeck;
// viewPos and viewDir are in view space (as the light loop has them).
float lakeCloudShadow(vec3 viewPos, vec3 viewDir) {
  mat3 toWorld = transpose(mat3(viewMatrix));
  vec3 P = cameraPosition + toWorld * viewPos;
  vec3 L = toWorld * viewDir;
  if (L.y < 0.03) return 1.0;
  float t = (${CLOUD_BASE.toFixed(1)} + uCsDeck.y * 0.3 - P.y) / L.y;
  float cov = textureLod(uCsMap, (P.xz + L.xz * t + uCsWind) * ${(1 / CLOUD_TILE).toExponential(6)}, 2.5).r;
  float c = (cov - uCsDeck.x) / max(1.0 - uCsDeck.x, 0.1);
  // (Under an overcast deck c stays above ~0.15 everywhere: the whole land is in shade.)
  return mix(1.0, 0.12, smoothstep(0.0, 0.15, c));
}
#endif`;

const LOOP_HOOK = 'getDirectionalLightInfo( directionalLight, directLight );';

let patched = false;
/** Teach three.js's light chunks the cloud shadow (only materials that define LAKE_CLOUD_SHADOW use it). */
export function patchCloudShadowChunks() {
  if (patched) return;
  patched = true;
  THREE.ShaderChunk.lights_pars_begin += '\n' + PARS;
  const src = THREE.ShaderChunk.lights_fragment_begin;
  if (!src.includes(LOOP_HOOK)) { console.warn('[lake] cloud shadows: light chunk changed, skipped'); return; }
  THREE.ShaderChunk.lights_fragment_begin = src.replace(LOOP_HOOK, LOOP_HOOK + `
		#ifdef LAKE_CLOUD_SHADOW
		directLight.color *= lakeCloudShadow( geometryPosition, directLight.direction );
		#endif`);
}

const LIT = (m) => m && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial);

/**
 * Give every lit mesh material under root the cloud shadow. Each material keeps
 * its own program key (taken before its compile hook is wrapped), so materials
 * with different hooks never share a program.
 */
export function addCloudShadows(root, uniforms) {
  patchCloudShadowChunks();
  const done = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!LIT(m) || done.has(m) || m.userData.cloudShadow) continue;
      done.add(m);
      m.userData.cloudShadow = true;
      const baseKey = m.customProgramCacheKey();
      const prev = m.onBeforeCompile;
      m.defines = { ...(m.defines || {}), LAKE_CLOUD_SHADOW: '' };
      m.onBeforeCompile = function (shader, renderer) {
        if (prev) prev.call(this, shader, renderer);
        shader.uniforms.uCsMap = uniforms.uCloudMap;
        shader.uniforms.uCsWind = uniforms.uWind;
        shader.uniforms.uCsDeck = uniforms.uDeck;
      };
      m.customProgramCacheKey = () => baseKey + '|cloud-shadow';
      m.needsUpdate = true;
    }
  });
}
