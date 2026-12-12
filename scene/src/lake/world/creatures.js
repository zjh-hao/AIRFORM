// 镜湖 deer and fish, built from lofted cross-sections so bodies are one
// smooth, continuous form with a natural silhouette, coloured per vertex.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../sim/rng.js';
import { loft, taperTube, sm } from './shapes.js';

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const coatMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });

function mesh(geo, mat, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// ------------------------------------------------------------------ deer
/**
 * White-tailed deer in its summer coat: a continuous body (haunch, barrel,
 * chest) with a darker back, neck and head on their own joints for grazing,
 * a tail that flicks and flags white when alarmed, four jointed legs (thigh
 * or forearm, then cannon, fetlock and hoof), cupped ears and, on bucks,
 * curved, tapering antlers. Every section is splined (smooth: 3) so the
 * silhouette and the markings run smoothly. Returns the joints the view animates.
 */
export function buildDeer(buck, seed = 1) {
  const rng = new Rng(seed);
  const j = () => rng.float(0.95, 1.05);
  const back = buck ? [0.16, 0.08, 0.035] : [0.19, 0.095, 0.042];
  const flank = buck ? [0.29, 0.14, 0.06] : [0.33, 0.165, 0.072];
  const white = [0.72, 0.68, 0.61], legTone = [0.24, 0.14, 0.075], hoof = [0.035, 0.03, 0.026], black = [0.022, 0.018, 0.016];
  const coat = (th, extraWhite = 0, belly = 1) => {
    const c = Math.cos(th);
    let col = mix(flank, back, sm(0.2, 0.95, c));
    col = mix(col, [0.4, 0.3, 0.2], sm(-0.3, -0.75, c) * 0.45); // paler where the flank turns under
    col = mix(col, white, Math.max(sm(-0.8, -0.95, c) * belly, extraWhite));
    return col.map((v) => v * j());
  };
  const mat = coatMat();
  const g = new THREE.Group();
  const R = (list, z = 0) => list.map(([x, y, h, w]) => ({ p: [x, y, z], h, w }));

  // Body, rump (x < 0) to brisket (x > 0). Belly white; white inside the haunch round the tail.
  const body = [
    [-0.67, 1.1, 0.07, 0.06], [-0.62, 1.08, 0.2, 0.14], [-0.5, 1.05, 0.27, 0.2], [-0.32, 1.03, 0.28, 0.22],
    [-0.1, 1.0, 0.26, 0.22], [0.1, 1.0, 0.27, 0.21], [0.28, 1.03, 0.29, 0.19], [0.42, 1.06, 0.26, 0.16],
    [0.52, 1.1, 0.17, 0.12], [0.56, 1.14, 0.07, 0.07],
  ];
  mesh(loft(R(body), {
    segs: 24, smooth: 3,
    color: (i, th) => coat(th, sm(1.7, 0.7, i) * sm(0.6, -0.3, Math.cos(th)) * 0.9),
  }), mat, g);

  // Tail on its own joint: brown above, white beneath and fringed white.
  const tail = new THREE.Group();
  tail.position.set(-0.64, 1.15, 0);
  g.add(tail);
  mesh(loft([{ p: [0.02, 0.02, 0], h: 0.04, w: 0.045 }, { p: [-0.05, -0.03, 0], h: 0.052, w: 0.06 }, { p: [-0.11, -0.12, 0], h: 0.04, w: 0.05 }, { p: [-0.13, -0.17, 0], h: 0.015, w: 0.02 }], {
    segs: 12, smooth: 2, color: (i, th) => (Math.cos(th) > 0.1 && i < 2.6 ? back : white).map((v) => v * j()),
  }), mat, tail);

  // Neck: rises forward from inside the chest; white throat patch under the jaw.
  const neckG = new THREE.Group();
  neckG.position.set(0.46, 1.08, 0);
  g.add(neckG);
  const neck = [[-0.12, -0.12, 0.2, 0.13], [0.0, 0.07, 0.17, 0.11], [0.1, 0.25, 0.13, 0.085], [0.18, 0.41, 0.1, 0.072], [0.24, 0.52, 0.085, 0.065]];
  mesh(loft(R(neck), {
    segs: 18, smooth: 3,
    color: (i, th) => {
      const c = Math.cos(th);
      // The front of the neck is greyish-brown; white only in the patch under the chin.
      return mix(coat(th, sm(3.1, 3.6, i) * sm(-0.3, -0.8, c), 0), [0.3, 0.24, 0.18], sm(-0.5, -0.9, c) * (1 - sm(3.1, 3.6, i)) * 0.5);
    },
  }), mat, neckG);

  // Head: cranium to muzzle; dark forehead, white eye ring and muzzle band, black nose.
  const headG = new THREE.Group();
  headG.position.set(0.24, 0.52, 0);
  neckG.add(headG);
  const head = [[-0.08, 0.04, 0.06, 0.06], [-0.02, 0.05, 0.1, 0.085], [0.06, 0.04, 0.1, 0.08], [0.15, 0.0, 0.075, 0.056], [0.24, -0.04, 0.058, 0.045], [0.31, -0.065, 0.045, 0.038], [0.35, -0.075, 0.032, 0.03]];
  mesh(loft(R(head), {
    segs: 18, smooth: 3,
    color: (i, th) => {
      const c = Math.cos(th), sn = Math.abs(Math.sin(th));
      if (i > 5.45 || (i > 5.0 && c > -0.3)) return black;
      let col = coat(th);
      col = mix(col, [0.12, 0.07, 0.04], sm(0.4, 0.9, c) * sm(1.0, 2.0, i) * (1 - sm(3.2, 4.2, i)) * 0.6); // dark brow and nose bridge
      const band = sm(4.1, 4.6, i) * (c < 0.05 ? 1 : sm(4.6, 4.95, i)); // white band behind the nose, chin white
      const ring = Math.max(0, 1 - Math.abs(i - 1.1) / 0.32) * sm(0.72, 0.9, sn) * sm(-0.2, 0.3, c); // eye ring
      return mix(col, white, Math.min(1, Math.max(band, ring * 0.75)));
    },
  }), mat, headG);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x050403, roughness: 0.15, metalness: 0.1 });
  for (const s of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.017, 10, 8);
    eye.scale(1.2, 0.9, 0.7);
    eye.translate(0.07, 0.065, s * 0.074);
    mesh(eye, eyeMat, headG);
    // Ear: a cupped leaf, outer coat colour, pale inside and at the rim, dark tip.
    const ear = new THREE.SphereGeometry(1, 16, 12, 0, Math.PI, 0, Math.PI);
    const ep = ear.attributes.position, ec = [];
    for (let k = 0; k < ep.count; k++) {
      const yy = ep.getY(k), inner = ep.getZ(k) < 0.25 ? 1 : 0;
      let col = mix(mix(flank, back, 0.4), white, sm(0.72, 1, Math.abs(ep.getX(k))) * 0.55 + inner * 0.35);
      col = mix(col, black, sm(0.75, 0.98, yy) * 0.7);
      ec.push(...col);
    }
    ear.setAttribute('color', new THREE.Float32BufferAttribute(ec, 3));
    ear.deleteAttribute('uv');
    ear.scale(0.048, 0.105, 0.022);
    ear.translate(0, 0.1, 0);
    ear.rotateX(s * -0.85);
    ear.rotateZ(0.35);
    ear.translate(-0.05, 0.1, s * 0.06);
    mesh(ear, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), headG);
  }

  if (buck) {
    const bone = (t) => mix([0.3, 0.24, 0.18], [0.78, 0.72, 0.6], sm(0, 0.9, t));
    const parts = [];
    for (const s of [-1, 1]) {
      // Main beam: back, out and up, then sweeping forward; tines rise from it.
      const beam = [[0.0, 0.1, s * 0.05], [-0.07, 0.24, s * 0.15], [-0.05, 0.4, s * 0.24], [0.06, 0.5, s * 0.27], [0.2, 0.52, s * 0.2]];
      parts.push(...taperTube(beam, 0.022, 0.008, { colorAt: bone }));
      parts.push(...taperTube([[0.02, 0.15, s * 0.08], [0.09, 0.2, s * 0.09], [0.13, 0.27, s * 0.08]], 0.012, 0.005, { segs: 8, colorAt: bone })); // brow tine
      for (const [px, py, pz, h] of [[-0.06, 0.32, 0.2, 0.17], [-0.01, 0.45, 0.26, 0.16], [0.1, 0.5, 0.25, 0.12]]) {
        parts.push(...taperTube([[px, py, s * pz], [px + 0.02, py + h * 0.55, s * (pz - 0.01)], [px + 0.05, py + h, s * (pz - 0.03)]], 0.013, 0.004, { segs: 8, colorAt: bone }));
      }
      const burr = new THREE.TorusGeometry(0.026, 0.009, 6, 12);
      burr.deleteAttribute('uv');
      burr.rotateX(Math.PI / 2); burr.translate(0, 0.1, s * 0.05);
      burr.setAttribute('color', new THREE.Float32BufferAttribute(new Array(burr.attributes.position.count).fill(0).flatMap(() => [0.25, 0.2, 0.15]), 3));
      parts.push(burr);
    }
    mesh(mergeGeometries(parts), mat, headG);
  }

  // Legs. Upper part (forearm / thigh) starts inside the body so it reads as muscle.
  const legs = [];
  const buildLeg = (x, y, z, hind) => {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);
    g.add(hip);
    const U = 0.42, L = hind ? 0.54 : 0.52;
    const upper = hind
      ? [[0.0, 0.2, 0.14, 0.07], [-0.02, 0.05, 0.16, 0.08], [-0.03, -0.15, 0.09, 0.06], [-0.01, -0.32, 0.055, 0.045], [0, -U, 0.048, 0.04]]
      : [[0.0, 0.16, 0.1, 0.06], [0.0, 0.05, 0.11, 0.068], [0.0, -0.15, 0.07, 0.055], [0.0, -0.32, 0.05, 0.042], [0, -U, 0.043, 0.038]];
    mesh(loft(R(upper), {
      segs: 14, smooth: 3,
      // Leg frame: theta 0 faces forward, PI/2 toward +z. Flank colour outside, pale inside, darker down the shank.
      color: (i, th) => {
        const out = Math.sin(th) * Math.sign(z), back = -Math.cos(th);
        let col = mix(flank, back > 0.3 && hind ? mix(flank, white, 0.25) : flank, 0.5).map((v) => v * j());
        col = mix(col, white, sm(-0.3, -0.85, out) * (hind ? 0.75 : 0.45) * (1 - sm(1.5, 3.2, i)));
        return mix(col, legTone, sm(1.2, 3.6, i) * 0.65);
      },
    }), mat, hip);
    const knee = new THREE.Group();
    knee.position.y = -U;
    hip.add(knee);
    const lower = [
      [hind ? -0.02 : 0, 0.03, hind ? 0.06 : 0.046, 0.04], [0, -0.05, 0.034, 0.03], [0, -(L - 0.13), 0.029, 0.025],
      [0, -(L - 0.09), 0.036, 0.03], [0.005, -(L - 0.06), 0.027, 0.024],
    ];
    mesh(loft(R(lower), {
      segs: 12, smooth: 2, color: (i, th) => mix(legTone, [0.42, 0.36, 0.28], sm(2.4, 3.0, i) * 0.45 + sm(-0.2, -0.8, Math.cos(th)) * 0.15).map((v) => v * j()),
    }), mat, knee);
    mesh(loft([{ p: [0.008, -(L - 0.065), 0], h: 0.027, w: 0.024 }, { p: [0.012, -(L - 0.03), 0], h: 0.034, w: 0.027 }, { p: [0.016, -L, 0], h: 0.042, w: 0.03 }], {
      segs: 12, fur: 0, color: () => hoof,
    }), mat, knee);
    const l = { hip, knee, hind };
    legs.push(l);
    return l;
  };
  buildLeg(0.36, 0.92, 0.1, false);
  buildLeg(0.36, 0.92, -0.1, false);
  buildLeg(-0.42, 0.95, 0.1, true);
  buildLeg(-0.42, 0.95, -0.1, true);
  for (const l of legs) if (l.hind) { l.hip.rotation.z = -0.12; l.knee.rotation.z = 0.24; }
  return { group: g, neckG, headG, legs, tail };
}

// ------------------------------------------------------------------ fish
/**
 * A trout about 45 cm long: tapered body, forked tail, dorsal and pectoral
 * fins; olive back with dark spots, silver flanks with a pink band, white
 * belly. Gold ones are koi: orange with white patches.
 */
export function buildFish(gold = false, seed = 3) {
  const rng = new Rng(seed);
  const g = new THREE.Group();
  const spotAt = () => rng.chance(0.18);
  const body = [[0.225, 0.0, 0.012, 0.01], [0.2, 0.004, 0.04, 0.025], [0.14, 0.006, 0.062, 0.035], [0.06, 0.008, 0.07, 0.036], [-0.03, 0.006, 0.062, 0.032], [-0.11, 0.004, 0.043, 0.024], [-0.165, 0.002, 0.023, 0.013], [-0.19, 0.002, 0.02, 0.01]];
  const color = (i, th) => {
    const c = Math.cos(th);
    if (gold) {
      const white = rng.chance(0.3) && c > -0.2;
      return white ? [0.8, 0.76, 0.7] : mix([0.85, 0.28, 0.06], [0.9, 0.55, 0.2], sm(0.4, -0.8, c));
    }
    let col = mix([0.42, 0.44, 0.42], [0.06, 0.08, 0.05], sm(0.15, 0.85, c));
    col = mix(col, [0.6, 0.32, 0.32], (1 - sm(0.0, 0.35, Math.abs(c - 0.05))) * 0.55); // pink lateral band
    col = mix(col, [0.82, 0.82, 0.78], sm(-0.4, -0.85, c));
    if (c > 0.1 && spotAt()) col = col.map((v) => v * 0.35);
    return col;
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.12, emissive: gold ? 0x2a1204 : 0x0d1412, emissiveIntensity: 1 });
  mesh(loft(body.map(([x, y, h, w]) => ({ p: [x, y, 0], h, w })), { segs: 14, color }), mat, g);
  const finMat = new THREE.MeshStandardMaterial({ color: gold ? 0xd8622a : 0x6f7464, roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const fin = (pts) => {
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
    return new THREE.ShapeGeometry(s);
  };
  mesh(fin([[-0.17, 0.0], [-0.255, 0.065], [-0.236, 0.012], [-0.228, 0.0], [-0.236, -0.012], [-0.255, -0.065]]), finMat, g); // forked tail
  mesh(fin([[0.04, 0.06], [0.01, 0.108], [-0.045, 0.1], [-0.06, 0.05]]), finMat, g); // dorsal
  mesh(fin([[-0.1, 0.035], [-0.115, 0.06], [-0.125, 0.034]]), finMat, g); // adipose
  mesh(fin([[-0.02, -0.05], [-0.06, -0.085], [-0.08, -0.045]]), finMat, g); // anal
  for (const s of [-1, 1]) {
    const p = fin([[0.12, -0.03], [0.07, -0.06], [0.06, -0.03]]);
    p.rotateX(s * 0.7);
    p.translate(0, 0, s * 0.03);
    mesh(p, finMat, g);
    const eye = new THREE.SphereGeometry(0.009, 8, 6);
    eye.translate(0.18, 0.016, s * 0.022);
    mesh(eye, new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 0.2 }), g);
  }
  g.scale.setScalar(1.1);
  return { group: g };
}
