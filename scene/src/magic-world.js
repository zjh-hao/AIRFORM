import * as T from 'three';
import { TAU } from './fx/forms.js';
import { makeFish, placeTrout, troutRadius } from './fx/fish.js';
import { makeLantern } from './fx/lanterns.js';
import { makeBird } from './fx/birds.js';
import { makeTree } from './fx/trees.js';
import { makeCottage, makeSmiley } from './fx/keepsakes.js';
import { makeCrown } from './fx/crown.js';
import { makeCrystal } from './fx/crystals.js';
import { makeFlower } from './fx/flowers.js';
import { makeButterfly } from './fx/butterflies.js';

const WORK_A = new T.Vector3();
const WORK_B = new T.Vector3();
const RIGHT_VEC = new T.Vector3();
const UP_AXIS = new T.Vector3(0, 1, 0);

function disposeObject(root) {
  if (!root) return;
  const textures = new Set(), geometries = new Set(), materials = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const mat of mats) {
      if (mat.map && mat.map.userData?.ownedByMagic) textures.add(mat.map);
      materials.add(mat);
    }
  });
  for (const item of [...geometries,...materials,...textures]) item.dispose();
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
        case 'touch':
          tone(ac, 1046.5, 0, 0.21, 'sine', 0.032);
          tone(ac, 1568, 0.032, 0.27, 'sine', 0.017);
          break;
        case 'knock':
          tone(ac, 392, 0, 0.13, 'triangle', 0.038);
          tone(ac, 523.25, 0.085, 0.32, 'sine', 0.035);
          break;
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

export function createMagicWorld(scene, { groundAt = () => 0, camera, glowMap, style, water }) {
  const root = new T.Group();
  root.name = 'MagicWorld';
  scene.add(root);

  const flowers = [];
  const butterflies = [];
  const crowns = [];
  const signs = [];
  const glyphs = [];
  // A fixed light count avoids recompiling the whole town on every placement.
  const lamps = Array.from({length:2}, () => {
    const light = new T.PointLight('#ffad5e',0,5.4,2);
    light.layers.enableAll();
    root.add(light);
    return light;
  });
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
    const anchor = position.clone();
    anchor.y = groundAt(anchor.x,anchor.z);
    const yaw = Math.atan2(camera.position.x-anchor.x,camera.position.z-anchor.z);
    const item = {
      ...makeFlower(style,yaw,id), id, kind:'flower', anchor,
      scale:T.MathUtils.clamp(scale,0.65,1.85), born:clock, phase:(id*1.7)%TAU,
    };
    item.root.position.copy(anchor);
    item.root.scale.setScalar(0.05);
    spawnBurst(anchor.clone().addScaledVector(UP_AXIS,0.72*item.scale),style.lake ? '#fff4c1' : '#ffb3d1');
    pushLimited(flowers,item,14);
    return item;
  }

  function addButterfly(position, scale = 1, id = ++seq) {
    const anchor = position.clone();
    anchor.y = Math.max(groundAt(anchor.x,anchor.z)+0.9,anchor.y);
    const item = {
      ...makeButterfly(style,id), id, kind:'butterfly', anchor, roams:true,
      pos:anchor.clone(), prevPos:anchor.clone(), flowerIndex:id,
      scale:T.MathUtils.clamp(scale,0.65,1.75), born:clock, phase:(id*2.13)%TAU,
    };
    item.root.position.copy(anchor);
    item.root.scale.setScalar(item.scale);
    spawnBurst(anchor,item.baseCol);
    pushLimited(butterflies,item,10);
    return item;
  }

  function addCrown(position, scale = 1, id = ++seq) {
    const anchor = position.clone();
    anchor.y = Math.max(groundAt(anchor.x,anchor.z)+0.9,anchor.y);
    const item = {
      ...makeCrown(style), id, kind:'crown', anchor,
      scale:T.MathUtils.clamp(scale,0.7,1.9), born:clock, phase:(id*1.1)%TAU,
    };
    item.root.position.copy(anchor);
    item.root.scale.setScalar(item.scale);
    spawnBurst(anchor,'#ffe073');
    pushLimited(crowns,item,8);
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

    const signPlateGeo = makeRoundedSignPlate(0.92, 0.92);
    signPlateGeo.computeBoundingBox();
    const signFaceDepth = signPlateGeo.boundingBox.max.z + 0.001;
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

  function addGlyph(position, shapeType = 'diamond', scale = 1, id = ++seq) {
    const anchor = position.clone();
    const gy = groundAt(anchor.x,anchor.z);
    scale = T.MathUtils.clamp(scale,0.7,1.85);
    const swims = shapeType === 'sphere' && water && placeTrout(anchor,scale,camera,water,groundAt);
    if (shapeType === 'tree') anchor.y = gy;
    else if (shapeType === 'house') anchor.y = gy + 0.354*scale;
    else if (!swims) anchor.y = Math.max(gy+0.85,anchor.y);
    let model;
    switch (shapeType) {
      case 'sphere': model = makeFish(style,id); break;
      case 'cube': model = makeLantern(style,glowMap); break;
      case 'pyramid': model = makeBird(style); break;
      case 'tree': model = makeTree(style,id); break;
      case 'house': model = makeCottage(style); break;
      case 'smiley': model = makeSmiley(style); break;
      default: model = makeCrystal(style,shapeType);
    }
    // Keep the recognizer's shape keys for compatibility with existing sketches.
    const group = new T.Group();
    group.name = model.root.name;
    group.add(model.root);
    const item = {
      ...model, model:model.root, root:group, id, kind:'glyph', shapeType, anchor, born:clock,
      yaw:Math.atan2(camera.position.x-anchor.x,camera.position.z-anchor.z),
      scale, phase:(id*1.4)%TAU, orbit:0, travel:0, swims,
      roams:shapeType === 'sphere' || shapeType === 'pyramid',
    };
    group.position.copy(anchor);
    group.rotation.y = item.yaw;
    group.scale.setScalar(item.scale);
    spawnBurst(anchor,item.color);
    pushLimited(glyphs,item,12);
    return item;
  }

  function stepSummons(dt,time,night) {
    const lit = [];
    water?.clearWakes();
    for (const gl of glyphs) {
      const age = Math.max(0,time-gl.born);
      const {root:g,anchor,shapeType:kind,phase,scale,response} = gl;
      const heat=response?.heat ?? 0;
      g.position.copy(anchor);
      if (kind === 'tree' || kind === 'house') {
        g.rotation.y = gl.yaw;
        if (kind === 'house') {
          gl.windowLight = Math.max(night,gl.held ? 1 : response ? 1-T.MathUtils.smoothstep(response.age,1.6,3.4) : 0);
          if (gl.windowLight>0.12) lit.push(gl);
          if (water && groundAt(anchor.x,anchor.z)<=0 && water.isWet(anchor.x,anchor.z)) {
            g.position.y += water.surface(anchor.x,anchor.z);
          }
        }
      } else if (gl.roams && !gl.held) {
        gl.orbit += dt*(1+heat*1.2);
        gl.travel += dt;
        const bird = kind === 'pyramid';
        // Draw a compact ellipse about the sketch. Birds widen their turn
        // around a nearby summoned tree. A drag re-centres the path.
        let tree, best = 5.5**2;
        if (bird) for (const other of glyphs) {
          if (other.shapeType !== 'tree') continue;
          const d = other.anchor.distanceToSquared(anchor);
          if (d < best) {best=d; tree=other;}
        }
        gl.center ??= anchor.clone();
        WORK_A.copy(tree ? tree.anchor : anchor);
        if (tree) WORK_A.y += 2.45*tree.scale;
        gl.center.lerp(WORK_A,1-Math.exp(-dt*1.6));
        const a = gl.orbit*(bird ? 1.02 : 1.16);
        const ease = T.MathUtils.smoothstep(gl.travel,0,0.8);
        const radius = gl.swims ? (gl.swimRadius ??= troutRadius(anchor,scale,water,groundAt))
          : (bird ? 1.32 : 0.76)*scale;
        const r = radius*ease;
        g.position.copy(gl.center);
        // Carry a moving release into the new orbit. Over water the glide
        // shares the same bank-safe radius as the rest of the circuit.
        if (response?.released!=null && gl.travel<0.8) {
          WORK_B.copy(response.velocity).multiplyScalar(gl.travel*(1-ease));
          if (gl.swims) WORK_B.clampLength(0,radius*(1-ease)*0.63);
          g.position.add(WORK_B);
        }
        g.position.x += r*Math.sin(a);
        g.position.z += r*0.63*Math.cos(a);
        g.position.y += (bird ? 0.21 : 0.08)*Math.sin(2*a)*ease;
        if (bird) g.position.y+=heat*0.64*Math.min(1,(response?.age??0)*5);
        const {x,z} = g.position;
        if (gl.swims) {
          const breach = Math.max(0,Math.sin(a*1.6))**6;
          g.position.y = T.MathUtils.lerp(anchor.y,water.surface(x,z)+(0.054+0.38*breach)*scale,ease);
          if (breach < 0.55 && g.position.y<0.2*scale) water.wake(x,z,scale);
        } else {
          g.position.y = Math.max(g.position.y,groundAt(x,z)+0.53*scale);
        }
        g.rotation.set(bird ? -0.35 : -0.12, Math.atan2(0.63*Math.sin(a),Math.cos(a)),
          0.13*Math.cos(2*a),'YZX');
      } else if (gl.roams) {
        if (gl.swims && g.position.y<0.2*scale) water.wake(g.position.x,g.position.z,scale);
        const v=response?.velocity;
        if (v && Math.hypot(v.x,v.z)>0.25) {
          const d=Math.atan2(-v.z,v.x)-g.rotation.y;
          g.rotation.y+=Math.atan2(Math.sin(d),Math.cos(d))*(1-Math.exp(-dt*10));
        }
      } else {
        g.position.y += Math.sin(time*1.55+phase)*0.1;
        const front = ['smiley','hexagon','cube'].includes(kind);
        g.rotation.y = gl.yaw + (front ? 0.38*Math.sin(age*0.86) : age*0.52);
        g.rotation.x = Math.sin(time*0.5+phase)*0.08;
        if (kind === 'cube') lit.push(gl);
        if (gl.mat) {
          gl.mat.emissiveIntensity = (style.lake ? 0.11 : 0.22)+night*0.36+heat*1.1;
          g.rotation.y += TAU*T.MathUtils.smoothstep(response?.age??0,0,0.92);
        }
      }
      if (gl.roams) gl.extraBeat=(gl.extraBeat??0)+heat*dt*1.7;
      gl.animate?.(age+(gl.extraBeat??0),gl.windowLight??night,response);
    }
    lit.sort((a,b) => a.anchor.distanceToSquared(camera.position)-b.anchor.distanceToSquared(camera.position));
    lamps.forEach((light,i) => {
      const lamp = lit[i];
      light.intensity = lamp ? (1.2+night*3.8)*(1+0.024*Math.sin(time*11+lamp.phase))*lamp.scale**2 : 0;
      if (lamp) {
        light.intensity *= 1+1.35*(lamp.response?.heat??0);
        light.position.copy(lamp.root.position);
        if (lamp.shapeType === 'house') {
          light.position.y -= 0.095*lamp.scale;
          light.position.x += 0.54*Math.sin(lamp.root.rotation.y)*lamp.scale;
          light.position.z += 0.54*Math.cos(lamp.root.rotation.y)*lamp.scale;
          light.intensity *= 0.105*lamp.windowLight;
        }
      }
    });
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

    let favorite=null;
    for (const f of flowers) {
      const age = Math.max(0, time - f.born);
      const pop = Math.min(1, age * 3.2);
      const ease = 1 - (1 - pop) ** 3;
      f.root.scale.setScalar(f.scale * Math.max(0.05, ease));
      f.root.position.copy(f.anchor);
      if (f.response && (!favorite || f.touchedAt>favorite.touchedAt)) favorite=f;
      f.head.rotation.z = Math.sin(time * 1.7 + f.phase) * 0.08 + 0.38*(f.response?.sway??0);
      f.head.rotation.x = Math.cos(time * 1.3 + f.phase) * 0.06;
      f.petalMat.emissiveIntensity = (style.lake ? 0.035 : 0.1) + night*0.35 + (f.response?.heat??0)*0.45;
      for (let i=0; i<f.petals.length; i++) {
        f.petals[i].morphTargetInfluences[0] = 1-T.MathUtils.smoothstep(age,0.11+i*0.19,0.89+i*0.25);
      }
    }

    for (const b of butterflies) {
      b.extraBeat=(b.extraBeat??0)+dt*14*(b.response?.heat??0);
      const beat = time*(style.lake ? 23 : 17) + b.phase + Math.sin(time*3+b.phase)+b.extraBeat;
      const glide = 0.65 + 0.35*Math.cos(time*3.14+b.phase);
      for (const {pivot,side,hind} of b.wings) {
        const flap = Math.sin(beat-(hind ? 0.32 : 0));
        pivot.rotation.z = side*(0.37 + flap*glide*(hind ? 0.69 : 0.84));
        pivot.rotation.y = side*Math.cos(beat)*0.055;
      }
      if (b.held) {
        b.pos.copy(b.anchor);
        b.root.position.copy(b.pos);
        continue;
      }
      b.prevPos.copy(b.pos);
      if (flowers.length > 0) {
        const slot = (Math.floor(time / 6.5) + b.flowerIndex) % flowers.length;
        const target = favorite ?? flowers[slot];
        const a = time * 1.35 + b.phase;
        WORK_A.set(
          target.anchor.x + Math.cos(a) * 0.85,
          target.anchor.y + 0.78*target.scale + 0.34 + Math.sin(a * 2.0) * 0.22,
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
      WORK_A.y+=(b.response?.heat??0)*0.82;
      b.pos.lerp(WORK_A, 1 - Math.exp(-dt * 2.6));
      b.root.position.copy(b.pos);
      WORK_B.copy(b.pos).sub(b.prevPos);
      if (WORK_B.lengthSq() > 1e-7) {
        WORK_B.y = WORK_B.y*0.35 + WORK_B.length()*0.42;
        b.root.lookAt(b.pos.x + WORK_B.x, b.pos.y + WORK_B.y, b.pos.z + WORK_B.z);
        b.root.rotateZ(Math.sin(time*2.3+b.phase)*0.38);
      }
    }

    for (const c of crowns) {
      c.root.position.set(c.anchor.x, c.anchor.y + Math.sin(time * 1.4 + c.phase) * 0.11, c.anchor.z);
      c.root.rotation.y = time * 0.72 + c.phase + TAU*T.MathUtils.smoothstep(c.response?.age??0,0,0.9);
      c.metal.emissiveIntensity = (style.lake ? 0.045 : 0.13) + night*0.16;
      for (const gemMat of c.gemMats) gemMat.emissiveIntensity = 0.24 + night*0.38 + (c.response?.heat??0);
    }

    for (const s of signs) {
      s.root.position.set(s.anchor.x, s.anchor.y + Math.sin(time * 1.85 + s.phase) * 0.09, s.anchor.z);
      s.plateMat.emissiveIntensity = 0.35 + night * 0.45 + (s.response?.heat??0)*1.6;
    }

    stepSummons(dt,time,night);
  }

  function nearestMovable(rayOrigin, rayDir, maxDist = 2.1) {
    let best = null;
    let bestSq = maxDist * maxDist;
    const collections = [crowns, signs, flowers, glyphs, butterflies];
    for (const list of collections) {
      for (const item of list) {
        WORK_A.copy(item.roams ? item.root.position : item.anchor).sub(rayOrigin);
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
    for (const collection of [crowns,signs,flowers,glyphs,butterflies]) {
      for (const item of collection) visit(item);
    }
  }

  function holdMovable(item, held) {
    // The palm can stay still for several seconds without a move event.
    // Start a fresh orbit only after the actual release or tracking loss.
    item.anchor.copy(item.root.position);
    item.pos?.copy(item.anchor);
    item.center?.copy(item.anchor);
    item.travel = 0;
    const v=item.response?.velocity;
    if (!held && item.kind==='glyph' && v && Math.hypot(v.x,v.z)>0.25) {
      item.orbit=Math.atan2(-v.z/0.63,v.x)/(item.shapeType==='pyramid'?1.02:1.16);
    }
    if (!held && item.shapeType === 'sphere' && water) {
      const {x,z} = item.anchor;
      item.swims = groundAt(x,z)<=0 && water.isWet(x,z);
      item.swimRadius = null;
    }
  }

  function moveMovable(item, newPos) {
    if (item?.root.parent!==root || !newPos) return false;
    const gy = groundAt(newPos.x, newPos.z);
    if (item.kind === 'flower' || item.shapeType === 'tree') {
      item.anchor.set(newPos.x, gy, newPos.z);
    } else if (item.shapeType === 'house') {
      item.anchor.set(newPos.x,gy+0.354*item.scale,newPos.z);
    } else if (item.roams) {
      const wet = item.shapeType === 'sphere' && water && gy<=0 && water.isWet(newPos.x,newPos.z);
      item.anchor.set(newPos.x, Math.max(wet ? 0 : gy+0.53*item.scale,newPos.y), newPos.z);
      item.swims = wet;
      item.pos?.copy(item.anchor);
      item.swimRadius = null;
      item.center?.copy(item.anchor);
      item.travel = 0;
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
    for (const list of [flowers, butterflies, crowns, signs, glyphs]) {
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
    for (const light of lamps) light.intensity = 0;
    water?.clearWakes();
    lastSign = null;
  }

  function inspect() {
    return {
      flowers: flowers.length,
      butterflies: butterflies.length,
      crowns: crowns.length,
      signs: signs.map((s) => s.label),
      glyphs: glyphs.length,
    };
  }

  return {
    spawnBurst,
    addFlower,
    addButterfly,
    addCrown,
    addSign,
    addGlyph,
    nearestMovable,
    forEachMovable,
    holdMovable,
    moveMovable,
    step,
    reset,
    inspect,
    UP_AXIS,
  };
}
