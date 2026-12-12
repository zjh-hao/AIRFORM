// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Sky dome, sun/moon, stars, drifting clouds, fog.
// AIRFORM: the dome is shaded per pixel (a smooth zenith-to-horizon curve and
// a glow around the sun) and the old cloud sprites are replaced by a lit
// procedural cloud deck, drawn right after the dome and before the land.
import * as THREE from 'three';
import { Rng } from '../sim/rng.js';
import { skyPalette, sunLight, starVisibility, nightFactor, sunElevation, sunAzimuth } from '../sim/timecycle.js';
import { lerp, clamp01 } from '../sim/controls.js';
import { makeGlowTexture, makeMoonTexture, makeSunCoreTexture } from './textures.js';
import { createSkyUniforms, createSkyAtmosphere, scatterCPU, SKY_GLSL } from './skyShade.js';
import { createCloudLayer, CLOUD_GLSL } from './clouds.js';

const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Daylight balance: sun light gain over the old palette value, and the hemisphere fill by day. */
const SUN_GAIN = 2.6;
const HEMI_DAY = 0.24;

export function createSky({ seed = 777, lowQuality = false, renderer }) {
  const rng = new Rng(seed);
  const skyUniforms = createSkyUniforms();
  const atmo = createSkyAtmosphere(renderer, skyUniforms);

  // Dome
  const domeGeo = new THREE.SphereGeometry(390, 48, 24);
  const domeMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      varying vec3 vWorld;
      void main() {
        gl_FragColor = vec4(lakeSky(normalize(vWorld - cameraPosition)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.name = 'skyDome';
  dome.renderOrder = -10;

  // Clouds: a deck that rides along with the dome. The sun, moon and stars are
  // drawn after the land (as before, so they stay framed over the peaks) and
  // fade wherever the deck passes in front of them.
  const cloudLayer = createCloudLayer({ skyUniforms, renderer, lowQuality });
  atmo.useClouds(CLOUD_GLSL, cloudLayer.uniforms);
  dome.add(cloudLayer.mesh);
  const occlude = cloudLayer.occlude;

  // Sun: crisp core disc + separate soft glow sprite (high contrast)
  const sunMat = occlude(new THREE.SpriteMaterial({ map: makeGlowTexture('rgba(255,244,214,1)', 'rgba(255,214,140,0.5)'), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const sun = new THREE.Sprite(sunMat);
  sun.scale.setScalar(72);
  const sunCoreMat = occlude(new THREE.SpriteMaterial({ map: makeSunCoreTexture(), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const sunCore = new THREE.Sprite(sunCoreMat);
  sunCore.scale.setScalar(17);

  // Moon: bright disc + wide soft halo
  const moonMat = occlude(new THREE.SpriteMaterial({ map: makeMoonTexture(), fog: false, transparent: true, depthWrite: false }));
  const moon = new THREE.Sprite(moonMat);
  moon.scale.setScalar(42);
  const moonHaloMat = occlude(new THREE.SpriteMaterial({ map: makeGlowTexture('rgba(214,228,255,0.95)', 'rgba(160,190,240,0.22)'), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const moonHalo = new THREE.Sprite(moonHaloMat);
  moonHalo.scale.setScalar(115);

  // Stars
  const starCount = 650;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = rng.float(0, Math.PI * 2);
    const phi = Math.acos(rng.float(0.02, 1)); // upper hemisphere
    const r = 375;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = occlude(new THREE.PointsMaterial({ color: 0xcdd8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  const stars = new THREE.Points(starGeo, starMat);
  stars.name = 'stars';

  // Fog — gentle, starts beyond the far shore so trees stay saturated
  const fog = new THREE.Fog(0xaad4f0, 190, 470);

  // Lights
  const sunLightObj = new THREE.DirectionalLight(0xffffff, 2);
  sunLightObj.castShadow = false;
  sunLightObj.shadow.mapSize.set(2048, 2048);
  sunLightObj.shadow.camera.near = 10;
  sunLightObj.shadow.camera.far = 260;
  const S = 95;
  sunLightObj.shadow.camera.left = -S;
  sunLightObj.shadow.camera.right = S;
  sunLightObj.shadow.camera.top = S;
  sunLightObj.shadow.camera.bottom = -S;
  sunLightObj.shadow.bias = -0.0004;
  sunLightObj.shadow.normalBias = 0.05; // no acne crawling over the turf and crowns
  const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x2a3a28, 0.7);
  const ambient = new THREE.AmbientLight(0xffffff, 0.12);

  const group = new THREE.Group();
  group.add(dome, sun, sunCore, moon, moonHalo, stars, sunLightObj, sunLightObj.target, hemi, ambient);

  let lastPaletteKey = '';
  let flashBrighten = 0;
  // AIRFORM: a placed sun or moon overrides the celestial direction, and the
  // shadow frustum follows the walker instead of the lake centre.
  const focus = new THREE.Vector3();
  // Shadow frustum snapping: the frustum follows the walker in whole shadow-map
  // texels, so shadow edges stay put instead of shimmering as you move.
  const lightZ = new THREE.Vector3(), lightX = new THREE.Vector3(), lightY = new THREE.Vector3();
  const anchor = new THREE.Vector3(), lightOffset = new THREE.Vector3();
  const WORLD_UP = new THREE.Vector3(0, 1, 0);
  function snapToTexels(p, dir) {
    const texel = (S * 2) / sunLightObj.shadow.mapSize.x;
    lightZ.copy(dir).normalize();
    lightX.crossVectors(WORLD_UP, lightZ);
    if (lightX.lengthSq() < 1e-6) lightX.set(1, 0, 0);
    lightX.normalize();
    lightY.crossVectors(lightZ, lightX);
    const a = p.dot(lightX), b = p.dot(lightY);
    return p.addScaledVector(lightX, Math.round(a / texel) * texel - a).addScaledVector(lightY, Math.round(b / texel) * texel - b);
  }
  const lin = new THREE.Color();
  const bodyLight = new THREE.Color();
  const physSun = new THREE.Vector3();
  // The physical sky's horizon colour, for the fog (CPU, cached per sun elevation).
  let fogEl = NaN;
  const fogDay = new THREE.Color();
  const skyFog = new THREE.Color();

  const api = {
    group,
    envTexture: atmo.envTexture,
    /** Draw the equirect environment from the current sky (before it is pre-filtered). */
    renderEnv() { atmo.renderEnv(); },
    sunLight: sunLightObj,
    hemi,
    ambient,
    fog,
    cloudLayer,
    uniforms: skyUniforms,
    moonHalo,
    stars,
    focus,
    override: null, // { sun: Vector3|null, moon: Vector3|null, hideSun, hideMoon }
    envDirty: true,
    setFlash(v) {
      flashBrighten = v;
    },

    // force: regenerate textures even if palette key unchanged
    update(timeOfDay, cloudCover, darkness, dt, wind, force = false) {
      const pal = skyPalette(timeOfDay);
      const light = sunLight(timeOfDay);
      const ov = api.override;
      const ovDir = ov && (light.isMoon ? ov.moon : ov.sun);
      const az0 = ovDir ? Math.atan2(-ovDir.z, ovDir.x) : light.azimuth;
      const el0 = ovDir ? Math.asin(Math.max(-1, Math.min(1, ovDir.y))) / (Math.PI * 0.5) : light.elevation;

      // Weather desaturation/darkening toward gray.
      const gray = (c, k) => {
        const lum = c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2;
        return c.map((v) => lerp(v, lum, k * 0.7) * (1 - k * 0.55));
      };
      const wk = clamp01(cloudCover * 0.75 + darkness * 0.4);
      const zen = gray(pal.zenith, wk);
      const hor = gray(pal.horizon, wk);
      const brighten = 1 + flashBrighten * 2.2;
      // The night palette goes in as set; the shader greys the whole sky under cloud.
      skyUniforms.uSkyZen.value.set(pal.zenith[0] / 255, pal.zenith[1] / 255, pal.zenith[2] / 255);
      skyUniforms.uSkyHor.value.set(pal.horizon[0] / 255, pal.horizon[1] / 255, pal.horizon[2] / 255);
      skyUniforms.uSkyBright.value = brighten;
      skyUniforms.uSkyWeather.value.set(wk * 0.7, 1 - wk * 0.55);

      // The true sun drives the physical sky, also while it is below the horizon
      // (a placed sun by day; the clock otherwise, on the same arc as the disc).
      if (!light.isMoon && ovDir) physSun.copy(ovDir);
      else {
        const e = sunElevation(timeOfDay), az = sunAzimuth(timeOfDay);
        physSun.set(Math.cos(az) * 340, Math.sin(e * Math.PI * 0.5) * 300 + 20, -Math.sin(az) * 340).normalize();
      }
      skyUniforms.uSkyPhysSun.value.copy(physSun);
      // Daylight through twilight; the hand-set night palette below about -11 degrees.
      const day = smooth(-0.2, -0.03, physSun.y);
      skyUniforms.uSkyDay.value = day;
      const physEl = Math.asin(Math.max(-1, Math.min(1, physSun.y)));
      if (atmo.update(physEl)) api.envDirty = true;
      if (Math.abs(physEl - fogEl) > 0.002) {
        fogEl = physEl;
        // Haze colour: the sky just above the horizon, a quarter turn from the sun.
        const side = new THREE.Vector3(-physSun.z, 0, physSun.x).normalize();
        const c = scatterCPU([side.x * 0.9994, 0.035, side.z * 0.9994], physSun.toArray());
        fogDay.setRGB(c[0], c[1], c[2]);
      }

      const key = `${Math.round(wk * 60)},${Math.round(el0 * 40)},${Math.round(az0 * 20)},${Math.round(flashBrighten * 10)},${Math.round(day * 40)}`;
      if (force || key !== lastPaletteKey) {
        lastPaletteKey = key;
        api.envDirty = true;
        // Night keeps its old, slightly lifted fog; by day the fog is the physical horizon haze.
        skyFog.setRGB(hor[0] / 255, hor[1] / 255, hor[2] / 255);
        const lum = fogDay.r * 0.2126 + fogDay.g * 0.7152 + fogDay.b * 0.0722;
        lin.copy(fogDay).lerp(new THREE.Color(lum, lum, lum), wk * 0.7).multiplyScalar((1 - wk * 0.55) * brighten);
        fog.color.copy(skyFog).lerp(lin, day);
        // The ground seen in the environment: grass and water lit by the sun and the sky.
        const sunUp = Math.max(0, physSun.y) * day;
        atmo.groundColor.setRGB(0.05, 0.07, 0.04).multiplyScalar((sunUp * 1.6 + 0.35) * (1 - wk * 0.5) * brighten + 0.02);
        // The deck seen from below: bright heaps in fair weather, a dim ceiling under a storm.
        const fogL = fog.color.r * 0.2126 + fog.color.g * 0.7152 + fog.color.b * 0.0722;
        const deck = lerp(0.6, 0.3, clamp01(cloudCover)) * fogL * Math.pow(Math.max(0, 1 - darkness * 1.15), 1.5) * brighten;
        atmo.cloudColor.setRGB(deck * 0.94, deck * 0.97, deck);
        // Under a closing deck the haze and fog take its grey (rain veils keep them from going black).
        const shut = THREE.MathUtils.smoothstep(cloudCover, 0.55, 1);
        const veil = Math.max(deck * 1.6, fogL * 0.12);
        skyUniforms.uSkyOvercast.value.set(veil * 0.94, veil * 0.97, veil, shut * 0.85);
        fog.color.lerp(new THREE.Color(veil * 0.94, veil * 0.97, veil), shut * 0.85);
      }

      // Sun / moon placement on the dome
      const sunEl = light.isMoon ? -0.3 : Math.max(-0.15, el0);
      let glow = 0;
      if (!light.isMoon) {
        const az = az0;
        if (ovDir) sun.position.copy(ovDir).multiplyScalar(330);
        else sun.position.set(Math.cos(az) * 340, Math.sin(sunEl * Math.PI * 0.5) * 300 + 20, -Math.sin(az) * 340);
        sun.position.add(focus); // centred on the walker, so it frames a placed sun
        sunCore.position.copy(sun.position);
        // The cloud deck hides the disc itself; overcast still dulls the whole glow.
        const vis = clamp01(el0 * 4 + 0.35) * (1 - cloudCover * 0.4);
        sunMat.opacity = vis * (ov?.hideSun ? 0.32 : 0.55); // soft glow stays subtle
        sunCoreMat.opacity = ov?.hideSun ? 0 : vis; // crisp core carries the disc
        const warm = clamp01(1 - el0 * 2.2);
        sunMat.color.setRGB(1, lerp(1, 0.72, warm), lerp(1, 0.45, warm));
        sunCoreMat.color.setRGB(1, lerp(1, 0.82, warm), lerp(1, 0.6, warm));
        skyUniforms.uSkySunDir.value.copy(sun.position).sub(focus).normalize();
        // The physical sky already carries the aureole; keep a little warmth for the low sun.
        glow = vis * (0.7 + warm * 0.6) * (1 - day * 0.8);
      } else {
        sunMat.opacity = 0;
        sunCoreMat.opacity = 0;
      }
      if (light.isMoon) {
        const az = az0;
        // Keep the moon low over the treeline so the default orbit view
        // actually frames it (and its reflection streak) — uncapped it
        // rides at ~42°, far above the frame.
        const me = ovDir ? Math.max(0.05, el0) : Math.max(0.1, Math.min(0.13, light.elevation));
        if (ovDir) moon.position.copy(ovDir).multiplyScalar(330);
        else moon.position.set(Math.cos(az) * 340, Math.sin(me * Math.PI * 0.5) * 280 + 30, -Math.sin(az) * 340);
        moon.position.add(focus);
        moonHalo.position.copy(moon.position);
        moonMat.opacity = clamp01(0.4 + light.elevation) * (1 - cloudCover * 0.4);
        moonHaloMat.opacity = moonMat.opacity * (ov?.hideMoon ? 0.4 : 0.85);
        if (ov?.hideMoon) moonMat.opacity = 0;
        skyUniforms.uSkySunDir.value.copy(moon.position).sub(focus).normalize();
        glow = moonHaloMat.opacity * 0.12;
      } else {
        moonMat.opacity = 0;
        moonHaloMat.opacity = 0;
      }
      lin.setRGB(light.color[0] / 255, light.color[1] / 255, light.color[2] / 255, THREE.SRGBColorSpace);
      skyUniforms.uSkyGlow.value.copy(lin).multiplyScalar(glow);

      // Directional light from whichever body is up
      const laz = az0;
      const lel = Math.max(0.12, el0);
      lightOffset.set(Math.cos(laz) * 140, lel * 160 + 10, -Math.sin(laz) * 140);
      snapToTexels(anchor.set(focus.x, 0, focus.z), lightOffset);
      sunLightObj.target.position.copy(anchor);
      sunLightObj.position.copy(anchor).add(lightOffset);
      const baseI = light.intensity * (1 - darkness * 0.75) * (1 - cloudCover * 0.45);
      // Daylight balance: the sun several times the sky's light, as outdoors, so
      // sunlit faces stand out against the shaded ones (the sky light now comes
      // mostly from the physical environment; the hemisphere light only fills).
      const sunGain = light.isMoon ? 1 : lerp(1, SUN_GAIN, day);
      sunLightObj.intensity = baseI * sunGain + flashBrighten * 5;
      sunLightObj.userData.waterIntensity = baseI + flashBrighten * 5; // the water shader keeps its own balance
      sunLightObj.color.setRGB(light.color[0] / 255, light.color[1] / 255, light.color[2] / 255);

      const nf = nightFactor(timeOfDay);
      const hemiOld = lerp(0.55, 0.14, nf) * (1 - darkness * 0.65) + flashBrighten * 2;
      hemi.intensity = lerp(HEMI_DAY, 0.14, nf) * (1 - darkness * 0.65) * (1 + cloudCover * 0.6) + flashBrighten * 2;
      hemi.userData.waterIntensity = hemiOld;
      const hemiDay = [zen[0] / 255 + 0.25, zen[1] / 255 + 0.28, zen[2] / 255 + 0.35];
      hemi.color.setRGB(
        lerp(hemiDay[0], 0.22, nf),
        lerp(hemiDay[1], 0.3, nf),
        lerp(hemiDay[2], 0.52, nf)
      );
      ambient.intensity = 0.1 + flashBrighten * 1.2;

      // Stars: the cloud deck covers them where it is thick; overcast hazes the rest.
      starMat.opacity = starVisibility(timeOfDay) * (1 - cloudCover * 0.45) * (1 - flashBrighten * 0.6);
      // The deck is lit by the sun (or, dimly, the moon) through the weather.
      bodyLight.copy(lin).multiplyScalar((light.isMoon ? light.intensity * 0.07 : (light.intensity / 1.75) * 1.7) * Math.max(0.15, 1 - darkness * 1.2));
      cloudLayer.update({
        cover: cloudCover,
        dt,
        wind,
        light: bodyLight,
        shade: 1 - darkness * 0.72,
        flash: flashBrighten,
      });
    }
  };
  return api;
}
