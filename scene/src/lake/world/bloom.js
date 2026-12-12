// 镜湖 bloom. The scene renders into a half-float target (4x MSAA) so its
// light keeps its real range; the brightest of it (the sun's glitter on the
// water, sunlit snow and cloud rims, lanterns and fireflies at night) is
// blurred down a mip chain and laid back over the picture as a faint glow,
// the way a lens scatters a little of a bright source. The composite is then
// tone mapped with the renderer's own curve and exposure and written in sRGB,
// so the image matches the direct render apart from the glow.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// 13-tap downsample (Jimenez, "Next generation post processing in Call of Duty").
// The first pass also applies the soft threshold and a Karis average per 2x2
// group, so a single blazing pixel cannot make the glow flicker.
const downFrag = (first) => /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform vec4 uCurve; // threshold - knee, 2 knee, 0.25 / knee, threshold
varying vec2 vUv;
// Non-finite (NaN / Inf) by the bits, which no compiler can optimise away.
bool bad(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }
vec3 S(vec2 o) { vec3 c = texture2D(tSrc, vUv + o * uTexel).rgb; ${first ? 'return bad(c) ? vec3(0.0) : c;' : 'return c;'} }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 bright(vec3 c) {
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uCurve.x, 0.0, uCurve.y);
  rq = uCurve.z * rq * rq;
  return c * max(rq, br - uCurve.w) / max(br, 1e-4);
}
void main() {
  vec3 a = S(vec2(-2.0, 2.0)), b = S(vec2(0.0, 2.0)), c = S(vec2(2.0, 2.0));
  vec3 d = S(vec2(-2.0, 0.0)), e = S(vec2(0.0)), f = S(vec2(2.0, 0.0));
  vec3 g = S(vec2(-2.0, -2.0)), h = S(vec2(0.0, -2.0)), i = S(vec2(2.0, -2.0));
  vec3 j = S(vec2(-1.0, 1.0)), k = S(vec2(1.0, 1.0)), l = S(vec2(-1.0, -1.0)), m = S(vec2(1.0, -1.0));
${first ? `
  vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25;
  vec3 g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
  float w0 = 0.5 / (1.0 + luma(g0)), w1 = 0.125 / (1.0 + luma(g1)), w2 = 0.125 / (1.0 + luma(g2));
  float w3 = 0.125 / (1.0 + luma(g3)), w4 = 0.125 / (1.0 + luma(g4));
  vec3 o = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  gl_FragColor = vec4(bright(min(o, vec3(64.0))), 1.0);` : `
  vec3 o = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(o, 1.0);`}
}`;

// 3x3 tent upsample of the coarser level, added to this level's own blur.
const UP_FRAG = /* glsl */`
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 d = vec4(uTexel, -uTexel.x, 0.0);
  vec3 s = texture2D(tLow, vUv - d.xy).rgb + texture2D(tLow, vUv - d.wy).rgb * 2.0 + texture2D(tLow, vUv - d.zy).rgb
         + texture2D(tLow, vUv + d.zw).rgb * 2.0 + texture2D(tLow, vUv).rgb * 4.0 + texture2D(tLow, vUv + d.xw).rgb * 2.0
         + texture2D(tLow, vUv + d.zy).rgb + texture2D(tLow, vUv + d.wy).rgb * 2.0 + texture2D(tLow, vUv + d.xy).rgb;
  gl_FragColor = vec4(texture2D(tHigh, vUv).rgb + s * (1.0 / 16.0), 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uStrength;
uniform vec2 uTexel;
varying vec2 vUv;
bool bad(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  if (bad(c)) {
    // A broken pixel takes the colour of its sound neighbours instead of flashing black or white.
    vec3 s = vec3(0.0); float n = 0.0;
    for (int k = 0; k < 8; k++) {
      vec2 o = vec2(float(k % 3) - 1.0, float(k / 3) - 1.0);
      if (k == 4) o = vec2(1.0, 1.0);
      vec3 q = texture2D(tScene, vUv + o * uTexel).rgb;
      if (!bad(q)) { s += q; n += 1.0; }
    }
    c = n > 0.0 ? s / n : vec3(0.0);
  }
  gl_FragColor = vec4(c + texture2D(tBloom, vUv).rgb * uStrength, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * render(scene, camera) draws the scene through the bloom. strength is the
 * share of the blurred bright light added back; threshold / knee pick what
 * counts as bright (scene-linear, before exposure).
 */
export function createBloom(renderer, { levels = 6, strength = 0.05, threshold = 1.1, knee = 0.7, samples = 4 } = {}) {
  const hdr = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false });
  const down = Array.from({ length: levels }, () => new THREE.WebGLRenderTarget(1, 1, hdr));
  const up = Array.from({ length: levels - 1 }, () => new THREE.WebGLRenderTarget(1, 1, hdr));

  const pass = (frag, uniforms, toneMapped = false) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped });
  const curve = new THREE.Vector4();
  const firstDown = pass(downFrag(true), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uCurve: { value: curve } });
  const nextDown = pass(downFrag(false), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uCurve: { value: curve } });
  const upMat = pass(UP_FRAG, { tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const composite = pass(COMPOSITE_FRAG, { tScene: { value: sceneRT.texture }, tBloom: { value: null }, uStrength: { value: strength }, uTexel: { value: new THREE.Vector2() } }, true);

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composite);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new THREE.Vector2(), last = new THREE.Vector2();

  const draw = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };
  const resize = () => {
    renderer.getDrawingBufferSize(size);
    if (size.equals(last)) return;
    last.copy(size);
    sceneRT.setSize(size.x, size.y);
    for (let i = 0; i < levels; i++) {
      const w = Math.max(1, size.x >> (i + 1)), h = Math.max(1, size.y >> (i + 1));
      down[i].setSize(w, h);
      if (i < levels - 1) up[i].setSize(w, h);
    }
  };

  const api = {
    strength, threshold, knee,
    /** The half-float target the scene is drawn into (QA reads it). */
    target: sceneRT,
    render(scene, camera) {
      resize();
      const prevTarget = renderer.getRenderTarget(), prevAuto = renderer.autoClear;
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);
      renderer.autoClear = true;
      // Down the chain: bright-pass into half resolution, then halve again each level.
      const kn = Math.max(1e-4, api.threshold * api.knee);
      curve.set(api.threshold - kn, kn * 2, 0.25 / kn, api.threshold);
      let src = sceneRT.texture, srcW = size.x, srcH = size.y;
      for (let i = 0; i < levels; i++) {
        const m = i === 0 ? firstDown : nextDown;
        m.uniforms.tSrc.value = src;
        m.uniforms.uTexel.value.set(1 / srcW, 1 / srcH);
        draw(m, down[i]);
        src = down[i].texture; srcW = down[i].width; srcH = down[i].height;
      }
      // Back up: each level adds the tent-filtered level below it.
      let low = down[levels - 1];
      for (let i = levels - 2; i >= 0; i--) {
        upMat.uniforms.tLow.value = low.texture;
        upMat.uniforms.tHigh.value = down[i].texture;
        upMat.uniforms.uTexel.value.set(1 / low.width, 1 / low.height);
        draw(upMat, up[i]);
        low = up[i];
      }
      // The sum over the levels is about `levels` times the light: scale it back.
      composite.uniforms.tBloom.value = low.texture;
      composite.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
      composite.uniforms.uStrength.value = api.strength / levels;
      draw(composite, prevTarget);
      renderer.autoClear = prevAuto;
    },
    dispose() {
      for (const t of [sceneRT, ...down, ...up]) t.dispose();
      for (const m of [firstDown, nextDown, upMat, composite]) m.dispose();
      quad.geometry.dispose();
    },
  };
  return api;
}
