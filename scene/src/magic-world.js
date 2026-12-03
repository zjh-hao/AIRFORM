import * as T from 'three';
import { CRYSTAL_FACE_LAYER } from './station/core/renderer.js';

const TAU = Math.PI * 2;
const WORK_A = new T.Vector3();
const WORK_B = new T.Vector3();
const RIGHT_VEC = new T.Vector3();
const UP_AXIS = new T.Vector3(0, 1, 0);

function disposeObject(root) {
  if (!root) return;
  const textures = new Set();
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const mat of mats) {
      if (mat.map && mat.map.userData?.ownedByMagic) textures.add(mat.map);
      mat.dispose();
    }
  });
  for (const tex of textures) tex.dispose();
}

function makeHeartGeometry() {
  const s = new T.Shape();
  s.moveTo(0, -0.34);
  s.bezierCurveTo(0.05, -0.26, 0.42, -0.02, 0.42, 0.22);
  s.bezierCurveTo(0.42, 0.44, 0.14, 0.48, 0, 0.26);
  s.bezierCurveTo(-0.14, 0.48, -0.42, 0.44, -0.42, 0.22);
  s.bezierCurveTo(-0.42, -0.02, -0.05, -0.26, 0, -0.34);
  const g = new T.ExtrudeGeometry(s, {
    steps: 1,
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  g.center();
  return g;
}

function makeWingGeometry() {
  const s = new T.Shape();
  s.moveTo(0, 0.04);
  s.bezierCurveTo(0.18, 0.42, 0.56, 0.36, 0.52, 0.08);
  s.bezierCurveTo(0.48, -0.05, 0.24, -0.04, 0.18, -0.08);
  s.bezierCurveTo(0.36, -0.14, 0.38, -0.38, 0.12, -0.34);
  s.bezierCurveTo(0.04, -0.32, 0.02, -0.14, 0, -0.08);
  s.closePath();
  return new T.ShapeGeometry(s, 8);
}

function makePetalGeometry() {
  const s = new T.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.14, 0.08, 0.17, 0.28, 0, 0.34);
  s.bezierCurveTo(-0.17, 0.28, -0.14, 0.08, 0, 0);
  const g = new T.ExtrudeGeometry(s, {
    steps: 1,
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
  });
  return g;
}

function makeRoundedSignPlate(w, h) {
  const r = 0.11;
  const hw = w / 2, hh = h / 2;
  const s = new T.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const g = new T.ExtrudeGeometry(s, {
    steps: 1,
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 1,
  });
  g.center();
  return g;
}

function makeSignTexture(text, accent = '#7cf7ff') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, 256, 256);

  c.strokeStyle = accent;
  c.lineWidth = 6;
  c.globalAlpha = 0.55;
  c.strokeRect(18, 18, 220, 220);
  c.globalAlpha = 1;

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // Keep glyph ink and its glow inside the inner edges of the frame.
  let bounds;
  for (let size = 154; ; ) {
    c.font = `900 ${size}px "Bahnschrift","Segoe UI","Microsoft YaHei UI",sans-serif`;
    bounds = c.measureText(text);
    const width = bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight;
    const height = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
    const span = Math.max(width, height);
    if (span <= 170) break;
    size = Math.floor(size * 170 / span);
  }
  const x = 128 + (bounds.actualBoundingBoxLeft - bounds.actualBoundingBoxRight) / 2;
  const y = 128 + (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2;
  c.shadowColor = accent;
  c.shadowBlur = 24;
  c.fillStyle = accent;
  c.fillText(text, x, y);
  c.shadowBlur = 8;
  c.fillStyle = '#ffffff';
  c.fillText(text, x, y);

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.ownedByMagic = true;
  return tex;
}

/**
 * Lightweight zero-asset Web Audio magic chimes sharing thunderAudio's mute flag
 * without altering thunderAudio.stats().played.
 */
export function createMagicChimes(thunderAudio) {
  let ctx = null;
  const isMuted = () => Boolean(thunderAudio?.stats?.().muted);

  function ensureContext() {
    if (isMuted()) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx ??= new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx.state === 'running' ? ctx : ctx;
  }

  function tone(ac, freq, delay, duration, type = 'sine', peak = 0.075) {
    const start = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(ac.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function play(kind) {
    if (isMuted()) return;
    const ac = ensureContext();
    if (!ac) return;
    const playSequence = () => {
      if (ac.state !== 'running' || isMuted()) return;
      switch (kind) {
        case 'sun':
          [523.25, 659.25, 783.99, 987.77].forEach((f, i) => tone(ac, f, i * 0.055, 0.42, 'triangle', 0.065));
          break;
        case 'moon':
        case 'star':
          [659.25, 987.77, 1318.5].forEach((f, i) => tone(ac, f, i * 0.065, 0.52, 'sine', 0.055));
          break;
        case 'cloud':
          [329.63, 392.0].forEach((f, i) => tone(ac, f, i * 0.07, 0.36, 'sine', 0.045));
          break;
        case 'snow':
          [1046.5, 1318.5, 1567.98].forEach((f, i) => tone(ac, f, i * 0.05, 0.35, 'sine', 0.042));
          break;
        case 'umbrella':
          tone(ac, 440, 0, 0.16, 'triangle', 0.07);
          tone(ac, 659.25, 0.04, 0.22, 'sine', 0.05);
          break;
        case 'flower':
        case 'butterfly':
          [523.25, 587.33, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ac, f, i * 0.042, 0.34, 'sine', 0.052));
          break;
        case 'heart':
        case 'crown':
        case 'sign':
        case 'glyph':
        default:
          [587.33, 739.99, 880.0, 1174.66].forEach((f, i) => tone(ac, f, i * 0.045, 0.38, 'triangle', 0.055));
          break;
      }
    };
    if (ac.state === 'suspended') {
      ac.resume().then(playSequence).catch(() => {});
    } else {
      playSequence();
    }
  }

  return {
    arm: ensureContext,
    play,
  };
}

export function createMagicWorld(scene, { groundAt = () => 0, camera, glowMap }) {
  const root = new T.Group();
  root.name = 'MagicWorld';
  scene.add(root);

  const heartGeo = makeHeartGeometry();
  const wingGeo = makeWingGeometry();
  const petalGeo = makePetalGeometry();
  const signPlateGeo = makeRoundedSignPlate(0.92, 0.92);
  signPlateGeo.computeBoundingBox();
  const signFaceDepth = signPlateGeo.boundingBox.max.z + 0.001;

  const flowers = [];
  const butterflies = [];
  const hearts = [];
  const crowns = [];
  const signs = [];
  const glyphs = [];
  const bursts = [];

  let clock = 0;
  let seq = 0;
  let lastSign = null;

  function pushLimited(list, item, limit) {
    while (list.length >= limit) {
      const old = list.shift();
      root.remove(old.root);
      disposeObject(old.root);
    }
    list.push(item);
    root.add(item.root);
  }

  function spawnBurst(position, colorHex = '#ffd8ea') {
    if (!position) return;
    const count = 26;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (i % 3) * 0.21;
      const elev = 0.25 + ((i * 7) % 11) * 0.08;
      const speed = 1.15 + ((i * 5) % 9) * 0.22;
      velocities[i * 3] = Math.cos(a) * speed;
      velocities[i * 3 + 1] = elev * speed + 0.55;
      velocities[i * 3 + 2] = Math.sin(a) * speed;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(positions, 3));
    const mat = new T.PointsMaterial({
      map: glowMap,
      color: colorHex,
      size: 0.42,
      transparent: true,
      opacity: 0.95,
      blending: T.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const points = new T.Points(geo, mat);
    points.position.copy(position);
    points.layers.set(1);
    points.frustumCulled = false;
    root.add(points);
    bursts.push({ points, geo, mat, positions, velocities, age: 0, life: 0.58 });
  }

  function addFlower(position, scale = 1, id = ++seq) {
    const g = new T.Group();
    const gy = groundAt(position.x, position.z);
    const anchor = new T.Vector3(position.x, Math.max(gy, position.y - 0.15), position.z);
    // Keep flowers visually rooted near ground or planter height (within 1.8m above floor)
    if (anchor.y - gy > 1.8) anchor.y = gy;
    g.position.copy(anchor);

    const stemMat = new T.MeshStandardMaterial({ color: '#4d9258', roughness: 0.8 });
    const stem = new T.Mesh(new T.CylinderGeometry(0.032, 0.048, 0.68, 8), stemMat);
    stem.position.y = 0.34;
    g.add(stem);

    for (const side of [-1, 1]) {
      const leaf = new T.Mesh(new T.SphereGeometry(0.11, 8, 6), stemMat);
      leaf.scale.set(1.6, 0.35, 0.8);
      leaf.position.set(side * 0.14, 0.26, 0);
      leaf.rotation.z = side * 0.42;
      g.add(leaf);
    }

    const head = new T.Group();
    head.position.y = 0.68;
    const petalColor = id % 2 === 0 ? '#ff9ec0' : '#ffb8d2';
    const petalMat = new T.MeshStandardMaterial({
      color: petalColor,
      emissive: '#ff6ca5',
      emissiveIntensity: 0.28,
      roughness: 0.5,
      side: T.DoubleSide,
    });
    for (let i = 0; i < 5; i++) {
      const pWrap = new T.Group();
      pWrap.rotation.y = (i / 5) * TAU;
      const petal = new T.Mesh(petalGeo, petalMat);
      petal.rotation.x = -Math.PI * 0.36;
      petal.position.z = 0.04;
      pWrap.add(petal);
      head.add(pWrap);
    }

    // Close the gaps between petal bases and recess the pistil below the rim.
    const cupProfile = [
      [0, -0.012], [0.055, -0.012], [0.095, 0.012], [0.105, 0.044],
      [0.085, 0.094], [0.065, 0.086], [0.052, 0.059], [0, 0.059],
    ].map(([r, y]) => new T.Vector2(r, y));
    const cup = new T.Mesh(new T.LatheGeometry(cupProfile, 20), petalMat);
    const centerMat = new T.MeshBasicMaterial({ color: '#ffe88a', toneMapped: false, fog: false });
    const pistil = new T.Mesh(new T.SphereGeometry(0.058, 10, 8), centerMat);
    pistil.scale.y = 0.48;
    pistil.position.y = 0.061;
    const glow = new T.Sprite(new T.SpriteMaterial({
      map: glowMap,
      color: '#ffbad6',
      opacity: 0.55,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    glow.scale.set(1.35, 1.35, 1);
    glow.layers.set(1);
    head.add(cup, pistil, glow);
    g.add(head);

    g.scale.setScalar(0.05);
    spawnBurst(anchor.clone().add(new T.Vector3(0, 0.65 * scale, 0)), '#ffb3d1');

    const item = {
      id,
      kind: 'flower',
      root: g,
      anchor: anchor.clone(),
      scale: T.MathUtils.clamp(scale, 0.65, 1.85),
      born: clock,
      phase: (id * 1.7) % TAU,
      petalMat,
      glow,
      head,
    };
    pushLimited(flowers, item, 14);
    return item;
  }

  function addButterfly(position, scale = 1, id = ++seq) {
    const g = new T.Group();
    const gy = groundAt(position.x, position.z);
    const spawn = new T.Vector3(position.x, Math.max(gy + 0.9, position.y), position.z);
    g.position.copy(spawn);

    const bodyMat = new T.MeshStandardMaterial({ color: '#3b334f', roughness: 0.7 });
    const body = new T.Mesh(new T.CapsuleGeometry(0.025, 0.24, 4, 8), bodyMat);
    body.rotation.x = Math.PI / 2;
    g.add(body);

    const palettes = [
      ['#ff94c2', '#ffd1e8'],
      ['#72dcff', '#c9f3ff'],
      ['#ffd27a', '#fff1b8'],
      ['#c9a6ff', '#efe0ff'],
    ];
    const [baseCol, emissiveCol] = palettes[id % palettes.length];
    const wingMat = new T.MeshBasicMaterial({
      color: baseCol,
      transparent: true,
      opacity: 0.92,
      side: T.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    const wingR = new T.Group();
    const meshR = new T.Mesh(wingGeo, wingMat);
    meshR.rotation.x = -Math.PI / 2;
    wingR.add(meshR);

    const wingL = new T.Group();
    const meshL = new T.Mesh(wingGeo, wingMat);
    meshL.rotation.x = -Math.PI / 2;
    meshL.scale.x = -1;
    wingL.add(meshL);

    const aura = new T.Sprite(new T.SpriteMaterial({
      map: glowMap,
      color: emissiveCol,
      opacity: 0.45,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    aura.scale.set(0.95, 0.95, 1);
    aura.layers.set(1);

    g.add(wingR, wingL, aura);
    const s = T.MathUtils.clamp(scale, 0.65, 1.75);
    g.scale.setScalar(s);
    spawnBurst(spawn, baseCol);

    const item = {
      id,
      kind: 'butterfly',
      root: g,
      anchor: spawn.clone(),
      pos: spawn.clone(),
      prevPos: spawn.clone(),
      scale: s,
      born: clock,
      phase: (id * 2.13) % TAU,
      wingL,
      wingR,
      flowerIndex: id,
    };
    pushLimited(butterflies, item, 10);
    return item;
  }

  function addHeart(position, scale = 1, id = ++seq) {
    const g = new T.Group();
    const gy = groundAt(position.x, position.z);
    const anchor = new T.Vector3(position.x, Math.max(gy + 0.8, position.y), position.z);
    g.position.copy(anchor);

    const mat = new T.MeshStandardMaterial({
      color: '#ff527e',
      emissive: '#ff2f6e',
      emissiveIntensity: 0.42,
      roughness: 0.35,
      metalness: 0.08,
    });
    const mesh = new T.Mesh(heartGeo, mat);
    g.add(mesh);

    const glow = new T.Sprite(new T.SpriteMaterial({
      map: glowMap,
      color: '#ff8cb3',
      opacity: 0.5,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    glow.scale.set(1.85, 1.85, 1);
    glow.layers.set(1);
    g.add(glow);

    const sparksCount = 10;
    const sparkPos = new Float32Array(sparksCount * 3);
    const sparksGeo = new T.BufferGeometry();
    sparksGeo.setAttribute('position', new T.BufferAttribute(sparkPos, 3));
    const sparks = new T.Points(sparksGeo, new T.PointsMaterial({
      map: glowMap,
      color: '#ffd0e2',
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    sparks.layers.set(1);
    sparks.frustumCulled = false;
    g.add(sparks);

    const s = T.MathUtils.clamp(scale, 0.7, 1.9);
    g.scale.setScalar(s);
    spawnBurst(anchor, '#ff6ea1');

    const item = {
      id,
      kind: 'heart',
      root: g,
      mesh,
      mat,
      glow,
      sparksGeo,
      sparkPos,
      anchor: anchor.clone(),
      scale: s,
      born: clock,
      phase: (id * 1.37) % TAU,
    };
    pushLimited(hearts, item, 10);
    return item;
  }

  function addCrown(position, scale = 1, id = ++seq) {
    const g = new T.Group();
    const gy = groundAt(position.x, position.z);
    const anchor = new T.Vector3(position.x, Math.max(gy + 0.9, position.y), position.z);
    g.position.copy(anchor);

    const goldMat = new T.MeshStandardMaterial({
      color: '#e7b85f',
      emissive: '#ffaa2b',
      emissiveIntensity: 0.12,
      metalness: 0.28,
      roughness: 0.55,
    });
    const bandProfile = [
      [0.34, -0.09], [0.38, -0.09], [0.42, 0.09], [0.34, 0.09], [0.34, -0.09],
    ].map(([r, y]) => new T.Vector2(r, y));
    const bandMat = goldMat.clone();
    bandMat.onBeforeCompile = (shader) => {
      // The last quarter of LatheGeometry's profile UV runs down the hollow inner wall.
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vBandProfile;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBandProfile = uv.y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBandProfile;')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 1.0 - 0.75 * smoothstep(0.75, 0.80, vBandProfile);');
    };
    const band = new T.Mesh(new T.LatheGeometry(bandProfile, 36), bandMat);
    g.add(band);

    const innerBand = new T.Mesh(new T.TorusGeometry(0.40, 0.04, 8, 24), goldMat);
    innerBand.rotation.x = Math.PI / 2;
    innerBand.position.y = -0.08;
    g.add(innerBand);

    const gemMats = ['#e98db2', '#8acdd0'].map(color => new T.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 0, roughness: 0.54,
    }));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const spike = new T.Mesh(new T.ConeGeometry(0.11, 0.38, 5), goldMat);
      spike.scale.z = 0.2;
      spike.position.set(Math.cos(a) * 0.402, 0.24, Math.sin(a) * 0.402);
      spike.rotation.set(0.14, Math.PI / 2 - a, 0, 'YXZ');
      g.add(spike);

      const orb = new T.Mesh(new T.SphereGeometry(0.055, 8, 6), gemMats[i % gemMats.length]);
      orb.position.set(Math.cos(a) * 0.41, 0.43, Math.sin(a) * 0.41);
      g.add(orb);
    }

    const glow = new T.Sprite(new T.SpriteMaterial({
      map: glowMap,
      color: '#ffe296',
      opacity: 0.44,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    glow.scale.set(1.75, 1.75, 1);
    glow.layers.set(1);
    g.add(glow);

    const s = T.MathUtils.clamp(scale, 0.7, 1.9);
    g.scale.setScalar(s);
    spawnBurst(anchor, '#ffe073');

    const item = {
      id,
      kind: 'crown',
      root: g,
      goldMat,
      bandMat,
      gemMats,
      glow,
      anchor: anchor.clone(),
      scale: s,
      born: clock,
      phase: (id * 1.1) % TAU,
    };
    pushLimited(crowns, item, 8);
    return item;
  }

  function addSign(position, text, scale = 1, id = ++seq) {
    const label = String(text || 'A').slice(0, 4).toUpperCase();
    const g = new T.Group();
    const gy = groundAt(position.x, position.z);
    const s = T.MathUtils.clamp(scale, 0.68, 1.85);
    let anchor = new T.Vector3(position.x, Math.max(gy + 0.85, position.y), position.z);

    // Align sequential letter drawings within 5s & 4.5m into a clean 3D marquee row
    if (lastSign && clock - lastSign.born <= 5.0 && anchor.distanceTo(lastSign.anchor) <= 4.5) {
      RIGHT_VEC.set(1, 0, 0).applyQuaternion(camera.quaternion);
      RIGHT_VEC.y = 0;
      if (RIGHT_VEC.lengthSq() > 1e-4) {
        RIGHT_VEC.normalize();
        const step = 0.96 * lastSign.scale;
        anchor = lastSign.anchor.clone().addScaledVector(RIGHT_VEC, step);
      }
    }
    g.position.copy(anchor);

    const plateMat = new T.MeshStandardMaterial({
      color: '#1f263b',
      emissive: '#22385e',
      emissiveIntensity: 0.45,
      roughness: 0.45,
      metalness: 0.3,
    });
    const plate = new T.Mesh(signPlateGeo, plateMat);
    g.add(plate);

    const accentPalette = ['#7cf7ff', '#ffb0d8', '#ffe382', '#9affb8'];
    const accent = accentPalette[id % accentPalette.length];
    const tex = makeSignTexture(label, accent);
    const faceMat = new T.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const faceFront = new T.Mesh(new T.PlaneGeometry(0.84, 0.84), faceMat);
    faceFront.position.z = signFaceDepth;
    faceFront.layers.set(1);
    const faceBack = new T.Mesh(new T.PlaneGeometry(0.84, 0.84), faceMat);
    faceBack.position.z = -signFaceDepth;
    faceBack.rotation.y = Math.PI;
    faceBack.layers.set(1);
    g.add(faceFront, faceBack);

    g.scale.setScalar(s);
    g.lookAt(camera.position.x, anchor.y, camera.position.z);
    spawnBurst(anchor, accent);

    const item = {
      id,
      kind: 'sign',
      label,
      root: g,
      plateMat,
      faceMat,
      anchor: anchor.clone(),
      baseQuat: g.quaternion.clone(),
      scale: s,
      born: clock,
      phase: lastSign && clock - lastSign.born <= 5.0 ? lastSign.phase + 0.55 : (id * 0.7) % TAU,
    };
    pushLimited(signs, item, 16);
    lastSign = item;
    return item;
  }

  function makeCrystalGeometry(shapeType) {
    switch (shapeType) {
      case 'sphere': return new T.IcosahedronGeometry(0.42, 2);
      case 'cube': return new T.BoxGeometry(0.68, 0.68, 0.68);
      case 'pyramid': {
        const cone = new T.ConeGeometry(0.46, 0.72, 4);
        const geo = cone.toNonIndexed();
        cone.dispose();
        geo.computeVertexNormals();
        return geo;
      }
      case 'diamond': return new T.OctahedronGeometry(0.46, 0);
      case 'hexagon': return new T.CylinderGeometry(0.44, 0.44, 0.24, 6).rotateX(Math.PI / 2);
      case 'house': return new T.CylinderGeometry(0.44, 0.48, 0.64, 5);
      case 'tree': return new T.ConeGeometry(0.44, 0.86, 7);
      case 'hourglass': return new T.OctahedronGeometry(0.42, 0);
      case 'smiley':
      default: return new T.DodecahedronGeometry(0.42, 0);
    }
  }

  function addGlyph(position, shapeType = 'diamond', scale = 1, id = ++seq) {
    const g = new T.Group();
    const gy = groundAt(position.x, position.z);
    const anchor = new T.Vector3(position.x, Math.max(gy + 0.85, position.y), position.z);
    g.position.copy(anchor);

    const colors = {
      sphere: '#7ce8ff',
      cube: '#86ffc9',
      pyramid: '#ffe07d',
      diamond: '#b7f5ff',
      hexagon: '#bca8ff',
      house: '#ffc29e',
      tree: '#93f2a8',
      smiley: '#ffe88a',
      hourglass: '#d2b4ff',
    };
    const col = colors[shapeType] || '#9be7ff';
    const geo = makeCrystalGeometry(shapeType);
    const mat = new T.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.34,
      roughness: 0.25,
      metalness: 0.18,
      transparent: true,
      opacity: 0.82,
      // Preserve the colour pass's occlusion when crystal faces intersect.
      depthWrite: true,
    });
    let wire;
    if (shapeType !== 'sphere') {
      const edges = new T.EdgesGeometry(geo);
      geo.computeBoundingSphere();
      // Sort the wire and face at the same depth, with the wire drawn first.
      edges.boundingSphere = geo.boundingSphere.clone();
      wire = new T.LineSegments(
        edges,
        new T.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.68, toneMapped: false, fog: false })
      );
      wire.layers.set(1);
    }
    const body = new T.Mesh(geo, mat);
    body.layers.set(CRYSTAL_FACE_LAYER);
    g.add(body);
    if (wire) g.add(wire);
    const glow = new T.Sprite(new T.SpriteMaterial({
      map: glowMap,
      color: col,
      opacity: 0.36,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    glow.scale.set(1.5, 1.5, 1);
    glow.layers.set(1);

    g.add(glow);
    const s = T.MathUtils.clamp(scale, 0.7, 1.85);
    g.scale.setScalar(s);
    spawnBurst(anchor, col);

    const item = {
      id,
      kind: 'glyph',
      shapeType,
      root: g,
      mat,
      anchor: anchor.clone(),
      scale: s,
      born: clock,
      phase: (id * 1.4) % TAU,
    };
    pushLimited(glyphs, item, 12);
    return item;
  }

  function step(dt, time, daylight = 1) {
    clock = time;
    const night = 1 - T.MathUtils.clamp(daylight, 0, 1);

    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.age += dt;
      if (b.age >= b.life) {
        root.remove(b.points);
        b.geo.dispose();
        b.mat.dispose();
        bursts.splice(i, 1);
        continue;
      }
      const drag = Math.max(0.15, 1 - b.age * 1.4);
      for (let k = 0; k < b.velocities.length; k += 3) {
        b.positions[k] += b.velocities[k] * dt * drag;
        b.positions[k + 1] += (b.velocities[k + 1] * drag - b.age * 0.4) * dt;
        b.positions[k + 2] += b.velocities[k + 2] * dt * drag;
      }
      b.geo.attributes.position.needsUpdate = true;
      b.mat.opacity = (1 - b.age / b.life) ** 1.4;
    }

    for (const f of flowers) {
      const age = Math.max(0, time - f.born);
      const pop = Math.min(1, age * 3.2);
      const ease = 1 - (1 - pop) ** 3;
      f.root.scale.setScalar(f.scale * Math.max(0.05, ease));
      f.root.position.copy(f.anchor);
      f.head.rotation.z = Math.sin(time * 1.7 + f.phase) * 0.08;
      f.head.rotation.x = Math.cos(time * 1.3 + f.phase) * 0.06;
      f.petalMat.emissiveIntensity = 0.22 + night * 0.62;
      f.glow.material.opacity = 0.35 + night * 0.45 + 0.1 * Math.sin(time * 2.2 + f.phase);
    }

    for (const b of butterflies) {
      const flap = Math.sin(time * 19.5 + b.phase);
      b.wingL.rotation.z = flap * 0.92 + 0.18;
      b.wingR.rotation.z = -flap * 0.92 - 0.18;
      b.prevPos.copy(b.pos);
      if (flowers.length > 0) {
        const slot = (Math.floor(time / 6.5) + b.flowerIndex) % flowers.length;
        const target = flowers[slot];
        const a = time * 1.35 + b.phase;
        WORK_A.set(
          target.anchor.x + Math.cos(a) * 0.85,
          target.anchor.y + 0.88 + Math.sin(a * 2.0) * 0.22,
          target.anchor.z + Math.sin(a) * 0.85
        );
      } else {
        const a = time * 1.15 + b.phase;
        WORK_A.set(
          b.anchor.x + Math.sin(a) * 1.05,
          b.anchor.y + Math.sin(a * 2.0) * 0.25,
          b.anchor.z + Math.sin(a * 2.0) * 0.55
        );
      }
      b.pos.lerp(WORK_A, 1 - Math.exp(-dt * 2.6));
      b.root.position.copy(b.pos);
      WORK_B.copy(b.pos).sub(b.prevPos);
      if (WORK_B.lengthSq() > 1e-7) {
        WORK_B.y *= 0.35;
        b.root.lookAt(b.pos.x + WORK_B.x, b.pos.y + WORK_B.y, b.pos.z + WORK_B.z);
      }
    }

    for (const h of hearts) {
      const cycle = ((time * 1.15 + h.phase) % 1);
      const pulse = cycle < 0.14
        ? Math.sin((cycle / 0.14) * Math.PI) * 0.14
        : cycle > 0.22 && cycle < 0.36
          ? Math.sin(((cycle - 0.22) / 0.14) * Math.PI) * 0.09
          : 0;
      h.root.scale.setScalar(h.scale * (1 + pulse));
      h.root.position.set(h.anchor.x, h.anchor.y + Math.sin(time * 1.5 + h.phase) * 0.12, h.anchor.z);
      h.root.rotation.y = Math.sin(time * 0.65 + h.phase) * 0.35;
      h.mat.emissiveIntensity = 0.36 + pulse * 1.6 + night * 0.45;
      h.glow.material.opacity = 0.35 + pulse * 1.4 + night * 0.35;
      for (let i = 0; i < 10; i++) {
        const p = ((time * 0.42 + i * 0.1 + h.phase) % 1);
        const a = i * 2.399 + time * 0.4;
        h.sparkPos[i * 3] = Math.cos(a) * (0.28 + p * 0.32);
        h.sparkPos[i * 3 + 1] = -0.22 + p * 0.88;
        h.sparkPos[i * 3 + 2] = Math.sin(a) * (0.28 + p * 0.32);
      }
      h.sparksGeo.attributes.position.needsUpdate = true;
    }

    for (const c of crowns) {
      c.root.position.set(c.anchor.x, c.anchor.y + Math.sin(time * 1.4 + c.phase) * 0.11, c.anchor.z);
      c.root.rotation.y = time * 0.72 + c.phase;
      c.goldMat.emissiveIntensity = 0.12 + night * 0.16;
      c.bandMat.emissiveIntensity = c.goldMat.emissiveIntensity;
      for (const gemMat of c.gemMats) gemMat.emissiveIntensity = night * 0.44;
      // Keep the billboard behind the entire crown at every viewing angle.
      camera.getWorldDirection(c.glow.position).applyAxisAngle(UP_AXIS, -c.root.rotation.y).multiplyScalar(0.68);
      c.glow.material.opacity = 0.34 + night * 0.35 + 0.08 * Math.sin(time * 2.5 + c.phase);
    }

    for (const s of signs) {
      s.root.position.set(s.anchor.x, s.anchor.y + Math.sin(time * 1.85 + s.phase) * 0.09, s.anchor.z);
      s.plateMat.emissiveIntensity = 0.35 + night * 0.45;
    }

    for (const gl of glyphs) {
      gl.root.position.set(gl.anchor.x, gl.anchor.y + Math.sin(time * 1.55 + gl.phase) * 0.1, gl.anchor.z);
      gl.root.rotation.y = time * 0.65 + gl.phase;
      gl.root.rotation.x = Math.sin(time * 0.5 + gl.phase) * 0.14;
      gl.mat.emissiveIntensity = 0.28 + night * 0.48;
    }
  }

  function nearestMovable(rayOrigin, rayDir, maxDist = 2.1) {
    let best = null;
    let bestSq = maxDist * maxDist;
    const collections = [hearts, crowns, signs, flowers, glyphs];
    for (const list of collections) {
      for (const item of list) {
        WORK_A.copy(item.anchor).sub(rayOrigin);
        const along = WORK_A.dot(rayDir);
        if (along < 0.2) continue;
        const offSq = WORK_A.addScaledVector(rayDir, -along).lengthSq();
        const limitSq = (maxDist * Math.max(0.85, item.scale * 0.75)) ** 2;
        if (offSq <= limitSq && offSq < bestSq) {
          bestSq = offSq;
          best = item;
        }
      }
    }
    return best;
  }

  function forEachMovable(visit) {
    for (const collection of [hearts,crowns,signs,flowers,glyphs]) {
      for (const item of collection) visit(item);
    }
  }

  function moveMovable(item, newPos) {
    if (!item || !newPos) return false;
    const gy = groundAt(newPos.x, newPos.z);
    if (item.kind === 'flower') {
      item.anchor.set(newPos.x, gy, newPos.z);
    } else {
      item.anchor.set(newPos.x, Math.max(gy + 0.55, newPos.y), newPos.z);
    }
    item.root.position.copy(item.anchor);
    if (item.kind === 'sign') {
      item.root.lookAt(camera.position.x, item.anchor.y, camera.position.z);
    }
    return true;
  }

  function reset() {
    for (const list of [flowers, butterflies, hearts, crowns, signs, glyphs]) {
      for (const item of list.splice(0)) {
        root.remove(item.root);
        disposeObject(item.root);
      }
    }
    for (const b of bursts.splice(0)) {
      root.remove(b.points);
      b.geo.dispose();
      b.mat.dispose();
    }
    lastSign = null;
  }

  function inspect() {
    return {
      flowers: flowers.length,
      butterflies: butterflies.length,
      hearts: hearts.length,
      crowns: crowns.length,
      signs: signs.map((s) => s.label),
      glyphs: glyphs.length,
    };
  }

  return {
    spawnBurst,
    addFlower,
    addButterfly,
    addHeart,
    addCrown,
    addSign,
    addGlyph,
    nearestMovable,
    forEachMovable,
    moveMovable,
    step,
    reset,
    inspect,
    UP_AXIS,
  };
}
