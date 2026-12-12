// 镜湖 wildlife built from smooth lofts (see shapes.js), coloured per vertex:
// the red fox, the gulls and the raptor overhead, and the mallards. Also the
// shared coat material: a soft fur / plumage shader with hair strands running
// along each part, tufts, and a fine bump so the coat catches the light.
import * as THREE from 'three';
import { Rng } from '../sim/rng.js';
import { loft, sm } from './shapes.js';

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const R = (list) => list.map(([x, y, h, w]) => ({ p: [x, y, 0], h, w }));

const COAT_GLSL = /* glsl */`
varying vec3 vFurP;
varying vec3 vFurDir;
float furH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float furN(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(furH(i), furH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(furH(i + vec3(0.0, 1.0, 0.0)), furH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(furH(i + vec3(0.0, 0.0, 1.0)), furH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(furH(i + vec3(0.0, 1.0, 1.0)), furH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
// Hair: noise squashed along the strand direction d, so it streaks the way the coat lies, in tufts.
float furHair(vec3 p, vec3 d) {
  vec3 q = p - d * dot(p, d) * 0.78;
  return furN(q * 240.0) * 0.6 + furN(q * 62.0 + 3.1) * 0.4;
}`;

/**
 * The shared coat for every baked animal: vertex colours carry the markings;
 * the shader adds strands, tufts, a broad mottle and a fine bump, all fading
 * out with distance.
 */
export function coatMaterial() {
  // (A physical sheen lobe was tried here: under this sun it washed every coat out to pastel.)
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 furDir;\nvarying vec3 vFurP;\nvarying vec3 vFurDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFurP = position;\n  vFurDir = furDir;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COAT_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float furAmt = clamp(length(vFurDir) * 1.5, 0.0, 1.0); // 0 on bare parts: eyes, bills, hooves, antlers
  float furNear = (1.0 - smoothstep(2.5, 16.0, length(vViewPosition))) * furAmt;
  float furV = furHair(vFurP, vFurDir / max(length(vFurDir), 1e-4));
  diffuseColor.rgb *= mix(1.0, 0.74 + 0.4 * furV, furNear);
  diffuseColor.rgb *= mix(1.0, 0.9 + 0.2 * furN(vFurP * 7.0 + 11.0), furAmt); // broad mottle`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // Bump from the strands (screen-space derivatives; the detail fades before it could shimmer).
    vec3 sp = -vViewPosition, sx = dFdx(sp), sy = dFdy(sp);
    float hh = furV * 0.0016 * furNear;
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 grad = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2);
    vec3 nn = abs(det) * normal - grad; // zero where the screen derivatives degenerate
    normal = dot(nn, nn) > 1e-20 ? normalize(nn) : normal;
  }`);
  };
  mat.customProgramCacheKey = () => 'lake-coat-3';
  return mat;
}

/** A part with one flat colour and no fur (eyes, claws). */
function solid(geo, rgb) {
  geo.deleteAttribute('uv');
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill(0).flatMap(() => rgb), 3));
  geo.setAttribute('furDir', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  return geo;
}

function mesh(geo, parent) {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** A thin tapering lobe (ear, tail fan): a flattened loft from base to tip. */
function lobe(base, tip, w0, t0, color, side = [0, 0, 1], segs = 10) {
  const mid = base.map((v, i) => v + (tip[i] - v) * 0.5);
  return loft([{ p: base, h: w0, w: t0 }, { p: mid, h: w0 * 0.75, w: t0 * 0.8 }, { p: tip, h: w0 * 0.08, w: t0 * 0.3 }], { segs, side, color, smooth: 2 });
}

// ------------------------------------------------------------------- fox ---
/**
 * Red fox, about 0.65 m long and 0.38 m at the shoulder: a slim continuous body,
 * a narrow head drawn out to a black nose, white muzzle, cheeks and throat,
 * tall black-backed ears, a full brush with a white tip, black stockings.
 * Returns { group, legs, tail, head } as the view expects.
 */
export function buildFox(seed = 7) {
  const rng = new Rng(seed);
  const j = () => rng.float(0.95, 1.05);
  const red = [0.34, 0.095, 0.026], spine = [0.19, 0.05, 0.015], flank = [0.38, 0.15, 0.05];
  const cream = [0.6, 0.57, 0.52], black = [0.025, 0.022, 0.02], sock = [0.045, 0.034, 0.027];
  const coat = (th, white = 1) => {
    const c = Math.cos(th);
    let col = mix(flank, red, sm(-0.3, 0.3, c));
    col = mix(col, spine, sm(0.75, 1.0, c) * 0.55);
    col = mix(col, cream, sm(-0.45, -0.85, c) * white);
    return col.map((v) => v * j());
  };
  const g = new THREE.Group();
  // Body: rump (x < 0) to chest; the belly pale toward the front, white on the chest.
  mesh(loft(R([[-0.37, 0.44, 0.035, 0.035], [-0.33, 0.445, 0.1, 0.085], [-0.22, 0.44, 0.125, 0.105], [-0.07, 0.42, 0.112, 0.098], [0.07, 0.425, 0.122, 0.1], [0.19, 0.45, 0.135, 0.104], [0.28, 0.49, 0.122, 0.09], [0.33, 0.53, 0.092, 0.074], [0.36, 0.57, 0.07, 0.06], [0.375, 0.6, 0.045, 0.042]]), {
    segs: 22, smooth: 3, color: (i, th) => coat(th, i > 4.6 ? 1.0 : 0.55 + 0.1 * i),
    // (rings 6-8 are the withers and the root of the neck)
  }), g);
  // Head on its own joint (the view tilts it while the fox rests).
  const head = new THREE.Group();
  head.position.set(0.37, 0.57, 0);
  g.add(head);
  mesh(loft(R([[-0.08, -0.03, 0.062, 0.058], [-0.03, 0.01, 0.072, 0.064], [0.03, 0.025, 0.068, 0.06]]), {
    segs: 18, smooth: 2, color: (i, th) => mix(coat(th), cream, sm(-0.15, -0.6, Math.cos(th))),
  }), head);
  mesh(loft(R([[-0.01, 0.045, 0.05, 0.048], [0.03, 0.055, 0.074, 0.07], [0.09, 0.05, 0.07, 0.066], [0.15, 0.03, 0.045, 0.04], [0.21, 0.015, 0.028, 0.026], [0.245, 0.008, 0.017, 0.017]]), {
    segs: 18, smooth: 3,
    color: (i, th) => {
      const c = Math.cos(th);
      if (i > 4.55) return black; // nose
      if (i > 3.9 && c > 0.2) return mix(coat(th, 0), black, 0.35);
      if (c < -0.05 && i > 0.8) return cream.map((v) => v * j()); // white muzzle and cheeks
      return coat(th, 0);
    },
  }), head);
  // Eyes, set a little forward and up, slanting.
  for (const s of [-1, 1]) {
    const e = new THREE.SphereGeometry(0.013, 10, 8);
    e.scale(1.25, 0.75, 0.6);
    e.rotateY(s * 0.35);
    e.translate(0.1, 0.075, s * 0.049);
    mesh(solid(e, [0.05, 0.025, 0.008]), head);
  }
  // Ears: tall triangles, rufous in front, black behind.
  for (const s of [-1, 1]) {
    const ear = lobe([0.0, 0.07, s * 0.045], [-0.025, 0.175, s * 0.06], 0.035, 0.012, (i, th) => (Math.cos(th) < -0.2 || i > 1.3 ? black : mix(red, cream, 0.25)), [1, 0, 0], 10);
    mesh(ear, head);
  }
  // Brush: thick and soft, darker above, white tip.
  const tail = new THREE.Group();
  tail.position.set(-0.34, 0.47, 0);
  g.add(tail);
  mesh(loft(R([[0.02, 0.0, 0.035, 0.035], [-0.1, -0.035, 0.07, 0.068], [-0.23, -0.085, 0.088, 0.085], [-0.35, -0.13, 0.08, 0.078], [-0.43, -0.16, 0.05, 0.05], [-0.47, -0.17, 0.018, 0.018]]), {
    segs: 18, smooth: 3,
    color: (i, th) => (i > 3.85 ? cream : mix(coat(th, 0.25), spine, sm(0.6, 1, Math.cos(th)) * 0.4)).map((v) => v * j()),
  }), tail);
  tail.rotation.z = 0.35;
  // Legs: hip / knee joints, muscled tops in coat colour, black stockings and paws.
  const legs = [];
  for (const [x, z, hind] of [[0.21, 0.052, false], [0.21, -0.052, false], [-0.24, 0.06, true], [-0.24, -0.06, true]]) {
    const hip = new THREE.Group();
    hip.position.set(x, 0.4, z);
    g.add(hip);
    mesh(loft(R(hind
      ? [[0.0, 0.1, 0.05, 0.03], [0.0, 0.05, 0.075, 0.042], [-0.01, -0.03, 0.06, 0.036], [-0.005, -0.12, 0.033, 0.025], [0, -0.2, 0.022, 0.02]]
      : [[0.0, 0.08, 0.04, 0.026], [0.0, 0.04, 0.052, 0.034], [0.0, -0.03, 0.045, 0.031], [0.0, -0.12, 0.027, 0.022], [0, -0.2, 0.02, 0.018]]), {
      segs: 12, smooth: 2, color: (i, th) => mix(coat(th, 0.3), sock, sm(2.6, 3.8, i)),
    }), hip);
    const knee = new THREE.Group();
    knee.position.y = -0.19;
    hip.add(knee);
    mesh(loft(R([[hind ? -0.01 : 0, 0.03, 0.022, 0.019], [0, -0.08, 0.017, 0.015], [0, -0.17, 0.016, 0.014], [0.012, -0.195, 0.017, 0.02], [0.022, -0.205, 0.01, 0.016]]), {
      segs: 10, smooth: 2, color: () => sock,
    }), knee);
    legs.push({ hip, knee, hind });
  }
  return { group: g, legs, tail, head };
}

// ----------------------------------------------------------------- birds ---
/**
 * Wing plumage drawn once per kind on a transparent card: u runs from the
 * shoulder (0) to the wingtip (1) across both panels (arm 0..0.46, hand
 * 0.46..1), v from the leading (0) to the trailing edge (1). Rows of coverts
 * over long flight feathers whose tips scallop the trailing edge; the
 * primaries separate at the tip (the raptor's "fingers"). Upper side colours.
 */
function wingTexture(kind) {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const gull = kind === 'gull';
  const rng = new Rng(gull ? 71 : 73);
  const rgb = (a) => `rgb(${a.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(',')})`;
  g.clearRect(0, 0, W, H);
  const yOf = (v) => v * H;
  g.fillStyle = rgb(gull ? [170, 177, 184] : [92, 70, 49]);
  g.fillRect(0, 0, W * 0.985, yOf(0.42));
  if (gull) { g.fillStyle = rgb([30, 30, 32]); g.fillRect(W * 0.8, 0, W * 0.185, yOf(0.42)); }
  // Flight feathers: secondaries along the arm, primaries fanning out on the hand.
  const feathers = [];
  for (let k = 0; k < 13; k++) feathers.push({ u0: 0.015 + k * 0.034, w: 0.044, prim: false });
  for (let k = 0; k < 10; k++) feathers.push({ u0: 0.46 + k * 0.054, w: 0.06, prim: true, k });
  for (const f of feathers) {
    const x0 = f.u0 * W, x1 = (f.u0 + f.w) * W;
    // Primaries splay toward the tip: the outer ones are slotted (gaps between them).
    const tipLen = f.prim ? 0.97 - (gull ? 0.02 : 0.0) + rng.float(-0.015, 0.015) : 0.95 + rng.float(-0.015, 0.015);
    const slot = !gull && f.prim && f.k >= 6;
    const narrow = slot ? 0.72 : 1;
    const base = gull
      ? (f.prim ? (f.k >= 4 ? [22, 22, 24] : [150, 158, 166]) : [168, 175, 182])
      : (f.prim ? [58, 44, 32] : [84, 64, 45]);
    const cx = (x0 + x1) / 2, hw = ((x1 - x0) / 2) * narrow;
    g.fillStyle = rgb(base.map((v) => v * rng.float(0.92, 1.06)));
    g.beginPath();
    g.moveTo(cx - hw, yOf(0.18));
    const round = f.prim ? 0.08 : 0.04;
    g.lineTo(cx - hw, yOf(tipLen - round));
    g.quadraticCurveTo(cx - hw, yOf(tipLen), cx, yOf(tipLen + round * 0.25));
    g.quadraticCurveTo(cx + hw, yOf(tipLen), cx + hw, yOf(tipLen - round));
    g.lineTo(cx + hw, yOf(0.18));
    g.closePath();
    g.fill();
    // Shaft and vane edge.
    g.strokeStyle = gull ? 'rgba(20,18,16,0.3)' : 'rgba(20,18,16,0.16)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx, yOf(0.2)); g.lineTo(cx, yOf(tipLen)); g.stroke();
    if (gull) {
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.beginPath(); g.moveTo(cx - hw + 1, yOf(0.2)); g.lineTo(cx - hw + 1, yOf(tipLen - 0.05)); g.stroke();
    }
    if (gull) {
      // White trailing edge on the arm, white "mirrors" in the black tips.
      if (!f.prim) { g.fillStyle = 'rgba(245,245,242,0.95)'; g.fillRect(cx - hw, yOf(tipLen - 0.12), hw * 2, yOf(0.14)); }
      if (f.prim && f.k >= 7) { g.fillStyle = 'rgba(240,240,236,0.95)'; g.beginPath(); g.ellipse(cx, yOf(tipLen - 0.1), hw * 0.7, yOf(0.06), 0, 0, Math.PI * 2); g.fill(); }
    } else {
      // Raptor flight feathers: dark bars across each feather.
      g.fillStyle = 'rgba(25,18,12,0.32)';
      for (let b = 0.32 + rng.float(0, 0.05); b < tipLen - 0.06; b += rng.float(0.1, 0.15)) g.fillRect(cx - hw, yOf(b), hw * 2, yOf(rng.float(0.02, 0.04)));
    }
  }
  // Coverts: overlapping rows of small rounded feathers toward the leading edge.
  for (let row = 0; row < 4; row++) {
    const v0 = 0.02 + row * 0.1, len = 0.2 - row * 0.02;
    for (let u = 0.0; u < (row < 2 ? 0.98 : 0.8); u += 0.03) {
      const tone = gull ? (row < 1 ? [178, 184, 190] : [164, 171, 178]) : [96 - row * 8, 74 - row * 6, 52 - row * 4];
      if (gull && u > 0.8 && row < 2) tone.splice(0, 3, 30, 30, 32);
      g.fillStyle = rgb(tone.map((v) => v * rng.float(0.9, 1.08)));
      const x = u * W + rng.float(-2, 2);
      g.beginPath();
      g.moveTo(x, yOf(v0));
      g.lineTo(x, yOf(v0 + len - 0.04));
      g.quadraticCurveTo(x + W * 0.015, yOf(v0 + len + 0.02), x + W * 0.03, yOf(v0 + len - 0.04));
      g.lineTo(x + W * 0.03, yOf(v0));
      g.closePath();
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Strip of quads from root (z = 0) to tip (z = len), leading edge at x = 0; uv u from u0 to u1, v across the chord. */
function wingPanel(len, rootChord, tipChord, sweep, u0, u1) {
  const P = [], U = [], I = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const chord = rootChord + (tipChord - rootChord) * Math.pow(t, 1.4);
    const lead = -sweep * t * t;
    const z = len * t;
    const camber = 0.014 * (1 - t);
    P.push(lead, camber, z, lead - chord, 0, z);
    U.push(u0 + (u1 - u0) * t, 1, u0 + (u1 - u0) * t, 0);
    if (i) { const k = i * 2; I.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/**
 * A gull (white head and body, pale grey mantle, black-and-white wingtips,
 * yellow bill with a red spot) or a raptor (dark brown, paler streaked breast,
 * barred tail and flight feathers, slotted primaries, hooked bill).
 * Forward is +x, wings reach along ±z; the body is one smooth loft from the
 * crown to the tail, and each wing an arm and a hand on separate joints.
 */
export function buildBird(kind = 'gull') {
  const gull = kind === 'gull';
  const g = new THREE.Group();
  g.rotation.order = 'YZX'; // yaw, then pitch, then bank about the body axis
  const body = new THREE.Group();
  g.add(body);
  const white = [0.86, 0.86, 0.84], mantle = [0.5, 0.54, 0.58], brown = [0.2, 0.14, 0.09], buff = [0.55, 0.42, 0.28];
  const rng = new Rng(gull ? 3 : 5);
  const plumage = (i, th) => {
    const c = Math.cos(th);
    if (gull) return mix(white, mantle, sm(0.35, 0.7, c) * sm(1.6, 2.4, i) * (1 - sm(5.2, 6.0, i)));
    // Raptor: dark above, a paler, streaked breast; a pale head.
    const breast = mix(buff, brown, rng.chance(0.35) ? 0.7 : 0.15);
    return mix(mix(brown, breast, sm(-0.1, -0.6, c)), [0.6, 0.5, 0.38], sm(1.2, 0.4, i) * 0.6);
  };
  const shape = gull
    ? [[0.3, 0.04, 0.034, 0.03], [0.265, 0.045, 0.05, 0.044], [0.21, 0.03, 0.044, 0.04], [0.13, 0.012, 0.068, 0.068], [0.02, 0.0, 0.078, 0.082], [-0.1, 0.004, 0.064, 0.07], [-0.19, 0.01, 0.038, 0.046], [-0.235, 0.012, 0.016, 0.026]]
    : [[0.27, 0.035, 0.036, 0.034], [0.235, 0.04, 0.054, 0.05], [0.18, 0.025, 0.05, 0.048], [0.1, 0.01, 0.08, 0.08], [-0.02, 0.0, 0.088, 0.09], [-0.14, 0.004, 0.07, 0.074], [-0.22, 0.01, 0.04, 0.05], [-0.26, 0.012, 0.018, 0.03]];
  const coatGeo = [];
  coatGeo.push(loft(R(shape), { segs: 18, smooth: 3, color: plumage }));
  // Bill.
  const bx = shape[0][0];
  coatGeo.push(loft(gull
    ? R([[bx - 0.01, 0.038, 0.016, 0.012], [bx + 0.03, 0.034, 0.012, 0.009], [bx + 0.065, 0.03, 0.01, 0.007], [bx + 0.082, 0.024, 0.006, 0.004]])
    : R([[bx - 0.01, 0.034, 0.02, 0.016], [bx + 0.02, 0.03, 0.016, 0.012], [bx + 0.04, 0.02, 0.011, 0.008], [bx + 0.05, 0.004, 0.005, 0.004]]), {
    segs: 10, smooth: 2,
    fur: 0,
    color: (i, th) => (gull ? (i > 1.9 && i < 2.6 && Math.cos(th) < -0.2 ? [0.7, 0.08, 0.04] : [0.85, 0.66, 0.16]) : (i < 0.6 ? [0.8, 0.66, 0.2] : [0.07, 0.07, 0.08])),
  }));
  for (const s of [-1, 1]) {
    const e = new THREE.SphereGeometry(0.009, 8, 6);
    e.translate(bx - 0.035, 0.052, s * 0.034);
    coatGeo.push(solid(e, gull ? [0.55, 0.45, 0.1] : [0.6, 0.42, 0.06])); // pale gull eye, the raptor's yellow
    const pupil = new THREE.SphereGeometry(0.0052, 6, 5);
    pupil.translate(bx - 0.033, 0.052, s * 0.0405);
    coatGeo.push(solid(pupil, [0.01, 0.01, 0.01]));
  }
  // Tail fan.
  const tailCol = gull ? [0.88, 0.88, 0.86] : [0.32, 0.23, 0.15];
  const tail = new THREE.Shape();
  tail.moveTo(-0.17, -0.035); tail.lineTo(-0.17, 0.035);
  tail.quadraticCurveTo(-0.33, gull ? 0.085 : 0.095, -0.37, gull ? 0.07 : 0.085);
  tail.quadraticCurveTo(-0.39, 0, -0.37, gull ? -0.07 : -0.085);
  tail.quadraticCurveTo(-0.33, gull ? -0.085 : -0.095, -0.17, -0.035);
  const tg = new THREE.ShapeGeometry(tail, 6);
  tg.rotateX(Math.PI / 2);
  tg.translate(0, 0.012, 0);
  tg.deleteAttribute('uv');
  tg.setAttribute('furDir', new THREE.Float32BufferAttribute(new Array(tg.attributes.position.count).fill(0).flatMap(() => [-0.6, 0, 0]), 3));
  const tp = tg.attributes.position, tcol = [];
  for (let k = 0; k < tp.count; k++) {
    const bar = !gull && Math.sin(tp.getX(k) * 90) > 0.4 ? 0.55 : 1;
    tcol.push(...tailCol.map((v) => v * bar));
  }
  tg.setAttribute('color', new THREE.Float32BufferAttribute(tcol, 3));
  coatGeo.push(tg);
  for (const geo of coatGeo) mesh(geo, body);

  // Wings: plumage cards on two joints each; the underside is paler.
  const tex = wingTexture(kind);
  const wingMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 });
  wingMat.onBeforeCompile = (sh) => {
    // Seen from below, a wing is paler and the sun shines through its flight feathers.
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float wingUnder = dot(vNormal, vViewPosition) < 0.0 ? 1.0 : 0.0;
  if (wingUnder > 0.5) { // the camera sees the side the wing's normal points away from: underneath
    float dark = 1.0 - smoothstep(0.04, 0.2, dot(diffuseColor.rgb, vec3(0.333)));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${gull ? 'vec3(0.92, 0.92, 0.91)' : 'vec3(0.62, 0.53, 0.42) * (0.78 + 0.3 * smoothstep(0.3, 0.7, fract(vMapUv.y * 7.0 + vMapUv.x * 2.0)))'}, (1.0 - dark * ${gull ? '0.92' : '0.2'}) * 0.88);
  }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += wingUnder * max(0.0, dot(-normal, directionalLights[0].direction)) * directionalLights[0].color * diffuseColor.rgb * ${gull ? '0.32' : '0.22'};
#endif`);
  };
  wingMat.customProgramCacheKey = () => 'lake-wing-2-' + kind;
  const span = gull ? 1 : 1.18;
  const armGeo = wingPanel(0.37 * span, 0.2, 0.18, 0.024, 0.0, 0.48);
  const handGeo = wingPanel(0.4 * span, 0.18, gull ? 0.06 : 0.13, gull ? 0.14 : 0.05, 0.46, 1.0);
  const wings = [];
  for (const side of [1, -1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.08, 0.025, side * 0.05);
    const arm = new THREE.Mesh(armGeo, wingMat);
    arm.scale.z = side;
    arm.castShadow = true;
    arm.userData.noBake = true;
    shoulder.add(arm);
    const wrist = new THREE.Group();
    wrist.position.set(-0.014, 0, side * 0.34 * span);
    const hand = new THREE.Mesh(handGeo, wingMat);
    hand.scale.z = side;
    hand.castShadow = true;
    hand.userData.noBake = true;
    wrist.add(hand);
    shoulder.add(wrist);
    body.add(shoulder);
    wings.push({ shoulder, wrist, side });
  }
  g.scale.setScalar(gull ? 0.95 : 1.25);
  return { group: g, body, wings };
}

// ------------------------------------------------------------------ duck ---
/**
 * Mallard riding at the waterline (origin): a boat-shaped body with a full
 * breast and an upturned tail, the neck and head on top, a flat spoon bill.
 * Drakes: glossy green head, white collar, chestnut breast, pale grey flanks,
 * black tail coverts with a curl, a blue speculum. Hens: mottled browns.
 */
export function buildDuck(drake = true, seed = 11) {
  const rng = new Rng(seed);
  const j = () => rng.float(0.92, 1.08);
  const g = new THREE.Group();
  const green = [0.02, 0.16, 0.07], chestnut = [0.3, 0.11, 0.05], flankC = [0.55, 0.54, 0.5], backC = [0.28, 0.22, 0.15], black = [0.025, 0.025, 0.03];
  const henA = [0.2, 0.125, 0.062], henB = [0.075, 0.047, 0.025];
  const hen = () => (rng.chance(0.4) ? henB : henA).map((v) => v * j());
  mesh(loft(R([[-0.3, 0.175, 0.014, 0.03], [-0.25, 0.15, 0.055, 0.08], [-0.16, 0.118, 0.09, 0.126], [-0.04, 0.1, 0.105, 0.142], [0.08, 0.104, 0.106, 0.132], [0.17, 0.122, 0.088, 0.102], [0.225, 0.145, 0.05, 0.055]]), {
    segs: 20, smooth: 3,
    color: (i, th) => {
      if (!drake) return hen();
      const c = Math.cos(th);
      if (i > 3.9) return chestnut.map((v) => v * j());
      if (i < 0.45) return [0.62, 0.62, 0.6]; // white outer tail feathers
      if (i < 1.35) return black; // black tail coverts
      if (c > 0.55) return backC.map((v) => v * j());
      if (c > 0.25 && i > 1.4 && i < 3.3) return (i > 1.8 && i < 2.2 && c < 0.4 ? [0.04, 0.06, 0.24] : [0.33, 0.3, 0.25]).map((v) => v * j()); // folded wing, speculum
      if (i < 1.7 && Math.abs(Math.sin(th)) > 0.7 && c > -0.2) return [0.75, 0.74, 0.72]; // white beside the tail
      return flankC.map((v) => v * j());
    },
  }), g);
  // Neck and head in one sweep up and forward.
  mesh(loft(R([[0.15, 0.15, 0.058, 0.06], [0.185, 0.205, 0.047, 0.046], [0.21, 0.255, 0.046, 0.041], [0.235, 0.295, 0.058, 0.048], [0.28, 0.305, 0.05, 0.04], [0.305, 0.295, 0.034, 0.03]]), {
    segs: 16, smooth: 3,
    color: (i) => (drake ? (i < 0.6 ? chestnut : i < 0.95 ? [0.82, 0.82, 0.8] : green) : hen()),
  }), g);
  // Bill: a flat spoon.
  mesh(loft(R([[0.3, 0.285, 0.016, 0.022], [0.34, 0.277, 0.01, 0.022], [0.38, 0.27, 0.007, 0.02], [0.395, 0.266, 0.004, 0.012]]), {
    segs: 10, smooth: 2, fur: 0, color: (i) => (i > 2.6 ? [0.05, 0.04, 0.03] : drake ? [0.82, 0.68, 0.18] : [0.62, 0.38, 0.12]), // dark nail at the tip
  }), g);
  for (const s of [-1, 1]) {
    const e = new THREE.SphereGeometry(0.009, 8, 6);
    e.translate(0.275, 0.315, s * 0.04);
    mesh(solid(e, [0.02, 0.015, 0.01]), g);
  }
  if (drake) {
    // The drake's tail curl.
    const curl = loft(R([[-0.245, 0.165, 0.008, 0.007], [-0.262, 0.19, 0.007, 0.006], [-0.252, 0.207, 0.006, 0.005], [-0.238, 0.2, 0.004, 0.004]]), { segs: 6, smooth: 2, color: () => black });
    mesh(curl, g);
  }
  return { group: g };
}
