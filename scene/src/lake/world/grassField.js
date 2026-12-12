// 镜湖 meadow grass up close: a dense field of grass tufts that travels with
// the walker. Every tuft owns a fixed spot on a world grid, so nothing swims as
// you walk; tufts that fall off the back of the field reappear at the front,
// already shrunk into the turf. Height, density, dryness and lushness come
// from a map baked once from the terrain (no grass on the beach, the path, the
// pier landing, under boulders or on steep banks). All placement runs in the
// vertex shader: one draw call, no per-frame CPU work beyond a uniform.
import * as THREE from 'three';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A tuft of curved blades, rooted at the origin, about 1 m tall before scaling (bladeT: 0 root .. 1 tip). */
function tuftGeometry(blades = 5, seg = 4) {
  const P = [], N = [], T = [], I = [];
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rnd() * 0.9;
    const off = 0.02 + rnd() * 0.05;
    const bx = Math.cos(a) * off, bz = Math.sin(a) * off;
    const h = 0.55 + rnd() * 0.45, w = 0.022 + rnd() * 0.012;
    const lean = 0.18 + rnd() * 0.32, la = a + (rnd() - 0.5) * 0.8;
    const face = la + Math.PI / 2 + (rnd() - 0.5) * 0.6;
    const px = Math.cos(face) * w, pz = Math.sin(face) * w;
    // Normals lean up and out, so blades shade like the turf they grow from.
    const nx = Math.cos(la) * 0.35, nz = Math.sin(la) * 0.35, nl = Math.hypot(nx, 1, nz);
    const base = P.length / 3;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const ww = k === seg ? 0 : 1 - t * 0.7;
      const cx = bx + Math.cos(la) * lean * t * t * h, cz = bz + Math.sin(la) * lean * t * t * h;
      const cy = h * t * (1 - 0.22 * lean * t);
      if (k === seg) { P.push(cx, cy, cz); N.push(nx / nl, 1 / nl, nz / nl); T.push(1); }
      else {
        P.push(cx - px * ww, cy, cz - pz * ww, cx + px * ww, cy, cz + pz * ww);
        N.push(nx / nl, 1 / nl, nz / nl, nx / nl, 1 / nl, nz / nl);
        T.push(t, t);
      }
    }
    for (let k = 0; k < seg - 1; k++) {
      const i0 = base + k * 2;
      I.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
    }
    const last = base + (seg - 1) * 2;
    I.push(last, last + 1, last + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('bladeT', new THREE.Float32BufferAttribute(T, 1));
  g.setIndex(I);
  return g;
}

const VERT_PARS = /* glsl */`
uniform sampler2D uGFMap;
uniform vec4 uGFRect;   // x0, z0, 1 / span
uniform vec3 uGFEye;    // walker
uniform vec3 uGFGrid;   // spacing, cells per side, radius
uniform float uTime;
uniform float uGFWind;
attribute float bladeT;
varying float vGFT;
varying vec3 vGFTint;
float gfHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`;

const VERT_BODY = /* glsl */`
  float gfSp = uGFGrid.x, gfN = uGFGrid.y;
  float gfId = float(gl_InstanceID);
  vec2 gfCell = floor(uGFEye.xz / gfSp) - floor(gfN * 0.5) + vec2(mod(gfId, gfN), floor(gfId / gfN));
  float gh1 = gfHash(gfCell), gh2 = gfHash(gfCell + 17.3), gh3 = gfHash(gfCell + 41.9), gh4 = gfHash(gfCell + 3.7);
  vec2 gfW = (gfCell + 0.1 + 0.8 * vec2(gh1, gh2)) * gfSp;
  vec4 gfM = textureLod(uGFMap, (gfW - uGFRect.xy) * uGFRect.z, 0.0);
  float gfD = length(gfW - uGFEye.xz);
  // Density test, then shrink into the turf toward the rim of the field.
  float gfS = step(gh3, gfM.g) * (1.0 - smoothstep(uGFGrid.z * 0.6, uGFGrid.z, gfD));
  gfS *= mix(0.22, 0.4, gh4) * (0.8 + gfM.a * 0.5);
  float gfA = gh1 * 6.2831853 + gh2 * 2.0;
  float gfC = cos(gfA), gfSn = sin(gfA);
  vec3 gfP = position * vec3(mix(0.8, 1.2, gh2), mix(0.75, 1.3, gh1), mix(0.8, 1.2, gh2)) * gfS;
  gfP = vec3(gfP.x * gfC - gfP.z * gfSn, gfP.y, gfP.x * gfSn + gfP.z * gfC);
  // Wind: bend grows with the square of the height; gusts roll across the meadow.
  float gfPh = uTime * 1.9 + gfW.x * 0.31 + gfW.y * 0.23;
  float gfGust = 0.55 + 0.45 * sin(uTime * 0.37 + gfW.x * 0.05 - gfW.y * 0.04);
  vec2 gfSway = vec2(sin(gfPh) + 0.35 * sin(gfPh * 2.3 + 1.1), cos(gfPh * 0.8 + 0.6) * 0.6);
  gfP.xz += gfSway * (0.08 + uGFWind * 0.32) * gfGust * gfP.y * gfP.y * 4.0;
  vec3 gfPos = gfP + vec3(gfW.x, gfM.r - 0.03, gfW.y);
  vec3 objectNormal = vec3(normal.x * gfC - normal.z * gfSn, normal.y, normal.x * gfSn + normal.z * gfC);
  vGFT = bladeT;
  // Fresh green, deeper green and straw, by the baked dryness and the tuft's own luck.
  vec3 gfFresh = mix(vec3(0.088, 0.135, 0.038), vec3(0.062, 0.108, 0.032), clamp(gfM.a * 0.7 + gh4 * 0.3, 0.0, 1.0));
  vec3 gfDry = vec3(0.17, 0.155, 0.075) * mix(0.85, 1.1, gh1);
  vGFTint = mix(gfFresh, gfDry, clamp(gfM.b + step(0.92, gh2) * 0.45, 0.0, 1.0)) * mix(0.85, 1.15, gh3);
#ifdef USE_TANGENT
  vec3 objectTangent = vec3( tangent.xyz );
#endif`;

/**
 * @param heightAt  terrain height (x, z)
 * @param sample    (x, z, h, slope) => [density 0..1, dryness 0..1, lushness 0..1]
 */
export function createGrassField({ heightAt, sample, half = 120, res = 0.75, radius = 17, spacing = 0.2 }) {
  // Bake the map: height, density, dryness, lushness (half floats filter everywhere).
  const n = Math.ceil((half * 2) / res) + 1;
  const H = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = heightAt(-half + i * res, -half + j * res);
  const data = new Uint16Array(n * n * 4);
  const toH = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i, h = H[k];
      const hx = H[j * n + Math.min(n - 1, i + 1)] - H[j * n + Math.max(0, i - 1)];
      const hz = H[Math.min(n - 1, j + 1) * n + i] - H[Math.max(0, j - 1) * n + i];
      const slope = Math.hypot(hx, hz) / (2 * res);
      const [d, dry, lush] = sample(-half + i * res, -half + j * res, h, slope);
      data[k * 4] = toH(h); data[k * 4 + 1] = toH(d); data[k * 4 + 2] = toH(dry); data[k * 4 + 3] = toH(lush);
    }
  }
  const map = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.generateMipmaps = false;
  map.needsUpdate = true;

  const cells = Math.ceil((radius * 2) / spacing);
  const geo = tuftGeometry();
  geo.instanceCount = cells * cells;
  const uniforms = {
    uGFMap: { value: map },
    uGFRect: { value: new THREE.Vector4(-half - res / 2, -half - res / 2, 1 / (n * res), 0) }, // texel centres on the baked samples
    uGFEye: { value: new THREE.Vector3() },
    uGFGrid: { value: new THREE.Vector3(spacing, cells, radius) },
    uTime: { value: 0 },
    uGFWind: { value: 0.4 },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', VERT_BODY)
      .replace('#include <begin_vertex>', 'vec3 transformed = gfPos;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGFT;\nvarying vec3 vGFTint;')
      // Dark at the root (the turf shades it), lighter toward the tip.
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vGFTint * mix(0.38, 1.12, pow(clamp(vGFT, 0.0, 1.0), 0.75));')
      // Both faces of a blade are lit like the turf around it.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\n  vec3 normal = normalize( vNormal );\n  vec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => 'lake-grass-field-2';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'grass-field';
  mesh.frustumCulled = false; // placed in the shader around the walker
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return {
    mesh,
    update(time, wind, eye) {
      uniforms.uTime.value = time;
      uniforms.uGFWind.value = wind;
      if (eye) uniforms.uGFEye.value.copy(eye);
    },
  };
}

export { smooth as grassSmooth };
