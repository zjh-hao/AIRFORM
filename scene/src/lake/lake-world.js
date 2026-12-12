// 镜湖 world: assembles the adapted Luminous Lake systems around a walkable
// bank, the pier and the cabin, and exposes the lights contract that
// AIRFORM's weather effects drive (day / night / pulse / reset / step).
import * as THREE from 'three';
import { Physics } from '../station/core/physics.js';
import { Rng } from './sim/rng.js';
import { clamp01, wrapTime } from './sim/controls.js';
import { TimeCycle, fireflyVisibility, dawnFactor, nightFactor } from './sim/timecycle.js';
import { WeatherMachine, WEATHER_STATES, stateToSlider } from './sim/weather.js';
import { QualityScaler, FpsMeter } from './sim/quality.js';
import { createTerrain } from './world/terrain.js';
import { createWater } from './world/water.js';
import { createForest } from './world/forest.js';
import { createSky } from './world/sky.js';
import { createRain, createMist } from './world/weatherView.js';
import { createBloom } from './world/bloom.js';
import { createAnimalsView } from './world/animalsView.js';
import { createFishingBoat } from './world/boat.js';
import { createShore } from './world/shore.js';
import { createMountains } from './world/mountains.js';
import { createLakeProps, addShoreWalls } from './props.js';
import { addCloudShadows, patchCloudShadowChunks } from './world/cloudShadow.js';
import { TOD, ISLAND, islandPoint, keepClear } from './layout.js';

/** Placing a sun or moon moves the lake's clock forward through dawn or dusk. */
function createLakeLights({ sky, cycle, weather }) {
  const state = { value: 1, target: 1, flash: 0 };
  const ov = { sun: null, moon: null, hideSun: false, hideMoon: false };
  sky.override = ov;
  let target = TOD.day;
  return {
    state,
    day(d) {
      state.target = 1; target = TOD.day;
      ov.sun = d ? d.clone().normalize() : null; ov.hideSun = Boolean(d);
      ov.moon = null; ov.hideMoon = false;
    },
    night(d) {
      state.target = 0; target = TOD.night;
      if (d) ov.moon = d.clone().normalize();
      ov.hideMoon = Boolean(ov.moon);
      ov.sun = null; ov.hideSun = false;
    },
    pulse() { state.flash = 1; },
    // 手势百科 effects win where they clash with the lake's own weather: a placed sun,
    // moon or star clears the sky, snow stops the rain, and a placed bolt ends the
    // storm's own random lightning (the rain keeps falling).
    yieldTo(kind) {
      const s = weather.state;
      if ((kind === 'sun' || kind === 'moon' || kind === 'star') && s !== 'clear') weather.setSlider(stateToSlider('clear'));
      else if (kind === 'snow' && (s === 'rain' || s === 'storm')) weather.setSlider(stateToSlider('cloudy'));
      else if (kind === 'lightning' && s === 'storm') weather.setSlider(stateToSlider('rain'));
    },
    reset() {
      state.target = 1; state.flash = 0; target = TOD.day;
      weather.setSlider(stateToSlider('clear'));
      ov.sun = ov.moon = null; ov.hideSun = ov.hideMoon = false;
    },
    step(dt) {
      const rem = wrapTime(target - cycle.t);
      if (rem > 0) cycle.set(rem < 0.0015 ? target : cycle.t + rem * (1 - Math.exp(-dt * 1.3)) + Math.min(rem, dt * 0.004));
      state.value = 1 - nightFactor(cycle.t);
      state.flash = Math.max(0, state.flash - dt * 2);
    },
  };
}

export const WEATHER_LABELS = { clear: '晴', cloudy: '阴', rain: '雨', storm: '雷雨' };

export async function createLakeWorld({ renderer, scene, camera, isMobile = false, bloom: useBloom = !isMobile, progress }) {
  const rng = new Rng(4242);
  patchCloudShadowChunks();

  await progress?.('铺设湖床');
  const terrain = createTerrain(20260717, { size: 760 });
  scene.add(terrain.mesh);
  await progress?.('生成湖水和森林');
  const water = createWater({ isMobile, heightAt: terrain.heightAt });
  scene.add(water.mesh);
  // The islet's trees: a knot of wind-bent spruce on its crown, a young one and
  // a birch toward the east end, scrub round the edges (u along its length, v across).
  const isleTrees = [
    [0.3, -0.4, 1.25, 'spruce'], [-1.7, 0.9, 0.9, 'spruce'], [1.6, 1.3, 0.7, 'spruce'], [-0.8, 2.1, 0.55, 'spruce'], [-3.2, -1.0, 0.62, 'spruce'],
    [4.2, 0.4, 0.95, 'birch'], [3.0, -2.2, 0.42, 'spruce'],
    [6.2, -0.4, 0.45, 'spruce'],
    [5.4, 1.4, 1.1, 'bush'], [2.4, 2.9, 0.9, 'bush'], [-2.6, 2.8, 0.8, 'bush'], [-4.6, 1.6, 0.7, 'bush'], [0.8, -2.9, 1.0, 'bush'], [-1.4, -2.6, 0.75, 'bush'], [5.8, -1.0, 0.8, 'bush'],
    [6.9, 0.5, 0.85, 'bush'], [4.8, -2.5, 0.8, 'bush'], [7.3, -1.2, 0.65, 'bush'], [3.4, 1.0, 0.7, 'bush'], [-5.8, -0.6, 0.8, 'bush'], [1.8, -1.2, 0.6, 'bush'],
  ].map(([u, v, s, kind], i) => {
    const [x, z] = islandPoint(u, v);
    return { x, z, scale: s, kind, lean: i % 2 ? -0.07 : 0.08 };
  });
  const forest = createForest({ heightAt: terrain.heightAt, avoid: keepClear, extra: isleTrees });
  scene.add(forest.group);
  await progress?.('绘制远山与云层');
  const sky = createSky({ lowQuality: isMobile, renderer });
  scene.add(sky.group);
  // The peaks fade into the sky's own colour, so they share its uniforms.
  const mountains = createMountains({ sky: sky.uniforms, haze: 1.0, snowLine: 64, steps: isMobile ? 14 : 26, ...(isMobile ? { around: 720, rings: 84 } : {}) });
  scene.add(mountains.mesh);
  // A taller, hazier range beyond: it shows through the saddles and over the low ridge behind the cabin.
  const farRange = createMountains({
    sky: sky.uniforms, seed: 5150, rIn: 560, rOut: 820, around: isMobile ? 960 : 1280, rings: isMobile ? 56 : 72, scale: 250, detailScale: 140,
    base: 40, amp: 215, detailAmp: 34, grand: [0.86, 0.2], front: 0.55, back: [0.62, 0.9],
    haze: 2.4, snowLine: 108, steps: isMobile ? 10 : 18, name: 'mountains-far',
  });
  scene.add(farRange.mesh);
  scene.fog = sky.fog;
  const dome = sky.group.getObjectByName('skyDome');
  dome.renderOrder = -10; // drawn first: the far peaks reach past its radius
  await progress?.('铺设湖岸植被');
  const shore = createShore({ heightAt: terrain.heightAt, shoreRadius: terrain.shoreRadius, meadowAt: terrain.meadowAt, avoid: keepClear, waveUniforms: water.waveUniforms });
  scene.add(shore.group);
  await progress?.('布置栈桥与林间小屋');
  // Trunk lookup so deer and foxes walk around trees instead of through them.
  const trunkGrid = new Map();
  const cellKey = (x, z) => Math.floor(x / 4) + ',' + Math.floor(z / 4);
  for (const p of forest.placements) {
    const k = cellKey(p.x, p.z);
    if (!trunkGrid.has(k)) trunkGrid.set(k, []);
    trunkGrid.get(k).push(p);
  }
  const nearTrunk = (x, z) => {
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      for (const p of trunkGrid.get((cx + i) + ',' + (cz + j)) || []) {
        // Spruce boughs sweep almost to the ground: keep clear of the whole skirt, not just the trunk.
        const r = p.kind === 'birch' ? 0.35 * p.scale + 0.5 : 1.85 * p.scale + 0.35;
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
      }
    }
    return false;
  };
  const rain = createRain({});
  scene.add(rain.points);
  const mist = createMist({ avoid: [{ x: ISLAND.x, z: ISLAND.z, r: ISLAND.len + 10 }] });
  scene.add(mist.group);
  // Birds keep high over the islet's pines and clear of walkers on the pier.
  const birdKeepOut = [{ x: ISLAND.x, z: ISLAND.z, r: 11, minY: 26, steer: true }, { x: 0, z: 50, r: 13, minY: 9 }];
  const animals = createAnimalsView({ heightAt: terrain.heightAt, avoid: keepClear, blocked: nearTrunk, birdKeepOut });
  scene.add(animals.group);
  const boat = createFishingBoat();
  scene.add(boat.group);
  const props = createLakeProps({ heightAt: terrain.heightAt });
  scene.add(props.group);
  // The mirror shows sky, clouds, moon, stars, forest, rocks and wildlife; rain
  // streaks around the walker, mist banks and the ground cover stay out of it.
  water.hiddenFromReflection = [mist.group, rain.points, ...shore.reflectionHidden];

  // Image-based light: the sky canvas is re-filtered at most five times a second.
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envAge = 1;
  function refreshEnv(dt) {
    envAge += dt;
    if (!sky.envDirty || envAge < 0.2) return;
    sky.envDirty = false; envAge = 0;
    sky.renderEnv();
    envRT = pmrem.fromEquirectangular(sky.envTexture, envRT);
    scene.environment = envRT.texture;
  }

  // Walking: terrain height, a wall along the waterline, pier, cabin and trunks.
  const physics = new Physics(terrain.heightAt);
  addShoreWalls(physics, terrain.heightAt);
  props.addColliders(physics);
  shore.addColliders(physics);
  for (const p of forest.placements) {
    if (Math.hypot(p.x, p.z) < 135) physics.addCylinder(p.x, p.z, (p.kind === 'birch' ? 0.14 : 0.22) * p.scale + 0.08);
  }
  for (const b of forest.bushes) {
    if (b.scale > 0.95 && Math.hypot(b.x, b.z) < 135) physics.addCylinder(b.x, b.z, 0.42 * b.scale);
  }
  const groundAt = (x, z) => Math.max(physics.groundHeight(x, z), 0);
  water.obstacles = props.pierBounds;

  const cycle = new TimeCycle(TOD.day);
  cycle.auto = false;
  const weather = new WeatherMachine(rng);
  weather.autoDrift = false;
  const state = { wind: 0.45, wildlife: 0.65, calmness: 0.6, mist: 0.35 };
  const lights = createLakeLights({ sky, cycle, weather });

  const scaler = new QualityScaler({ startTier: isMobile ? 1 : 0 });
  const fps = new FpsMeter(1.2);
  // Tiers only change resolution. Shadows stay on: switching them (and
  // recompiling every shader) mid-walk was a visible flicker.
  function applyTier() {
    water.resolutionScale = scaler.tier.mirrorScale * (isMobile ? 0.75 : 1);
  }
  renderer.shadowMap.enabled = !isMobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sky.sunLight.castShadow = !isMobile;
  sky.sunLight.shadow.mapSize.set(2048, 2048);
  applyTier();

  // Drifting cloud shadows on everything lit by the sun.
  addCloudShadows(scene, sky.cloudLayer.uniforms);

  let forceSky = true;
  // A faint lens glow round the brightest light; the composite does the tone mapping.
  const bloom = useBloom ? createBloom(renderer, { samples: 4 }) : null;

  return {
    physics, terrain, sky, water, forest, props, shore, animals, weather, cycle, lights, groundAt, bloom,
    nightFactor: () => nightFactor(cycle.t),
    shoreDistance: () => Math.max(0, Math.hypot(camera.position.x, camera.position.z) - 57),
    windLevel: () => clamp01(state.wind + weather.rainIntensity * 0.35),
    pixelRatioCap: () => scaler.tier.pixelRatioCap,
    qualityTier: () => scaler.tierName,
    /** Cycle the lake's own weather: clear → cloudy → rain → storm, or only through `states`. Returns the new state. */
    cycleWeather(states = WEATHER_STATES) {
      const next = states[(states.indexOf(weather.state) + 1) % states.length];
      weather.setSlider(stateToSlider(next));
      return next;
    },
    /**
     * For a placed sun, moon or star: the lake's cloud deck passes in front of it
     * (mostly hiding it, as it does the lake's own sun) instead of it hanging in front of the clouds.
     */
    skyMaterial(material) {
      sky.cloudLayer.occlude(material);
      const patch = material.onBeforeCompile;
      material.onBeforeCompile = (shader, r) => {
        patch(shader, r);
        shader.fragmentShader = shader.fragmentShader.replace('*= 1.0 - lakeCloudAlpha', '*= 1.0 - 0.8 * lakeCloudAlpha');
      };
      material.customProgramCacheKey = () => 'lake-fx-sky';
      return material;
    },
    setWeather(name) { if (WEATHER_STATES.includes(name)) weather.setSlider(stateToSlider(name)); },
    setTimeOfDay(t) { cycle.set(t); forceSky = true; },

    update(dt, time) {
      weather.update(dt);
      const tod = cycle.t, nf = nightFactor(tod), tier = scaler.tier;
      const wind = clamp01(state.wind + weather.rainIntensity * 0.35);
      const calm = clamp01(state.calmness - weather.rainIntensity * 0.3);

      sky.focus.set(camera.position.x, 0, camera.position.z);
      sky.setFlash(Math.max(weather.lightningFlash, lights.state.flash ** 2));
      sky.update(tod, weather.cloudCover, weather.darkness, dt, wind, forceSky);
      forceSky = false;
      mountains.update(sky.sunLight);
      farRange.update(sky.sunLight);
      dome.position.set(camera.position.x, 0, camera.position.z);
      sky.stars.position.copy(dome.position);
      refreshEnv(dt);
      water.setLighting(sky.sunLight, sky.hemi, weather.rainIntensity);

      water.setCalmLook(calm);
      water.setNightLook(nf);
      water.update(time, calm, wind);
      forest.setWind(wind);
      forest.update(time);
      shore.update(time, wind, camera.position);
      boat.update(dt, time, calm, wind);
      animals.update(dt, time, {
        density: state.wildlife,
        calmness: calm,
        wind,
        fireflyVis: fireflyVisibility(tod) * (1 - weather.cloudCover * 0.35),
        fireflyCap: tier.fireflyMax,
      });
      // Drops pick up the grey light of the rain haze; the field wraps round the walker in the shader.
      rain.setLight(sky.fog.color, nf);
      rain.update(dt, weather.rainIntensity, wind, tier.rainMax, camera.position);
      const mistLevel = clamp01(state.mist * (0.45 + dawnFactor(tod) * 0.9) * (1 - nf * 0.7) + weather.rainIntensity * 0.1);
      mist.update(dt, time, mistLevel, camera.position);
      props.update(nf, time);
    },

    render(dt) {
      water.updateReflection(renderer, scene, camera);
      if (bloom) bloom.render(scene, camera); else renderer.render(scene, camera);
      if (dt > 0 && scaler.update(dt, fps.sample(dt))) applyTier();
    },
  };
}
