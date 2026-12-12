// 镜湖 hand-built props: the pier with its end deck, lanterns, a bench, the
// log cabin, and the colliders that keep walkers on the bank.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PIER, DECK, RAIL, CABIN, SHORE, FIREPIT } from './layout.js';
import { logUv, timberMaterials, fieldstoneMaterial, shingleMaterial, boardMaterial } from './world/timber.js';
import { boulderGeometry, boulderMaterial, placedBoulder } from './world/boulder.js';
import { createCampfire } from './world/campfire.js';
import { buildCanoe, buildPaddle } from './world/craft.js';
import { woodMaterial, tagWoodBox } from './world/woodShader.js';
import { buildParkSign, buildRingBuoy } from './world/signage.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0, ...o });

function shade(mesh) { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; }

// ------------------------------------------------------------- wood grain
// AIRFORM: the sawn timber (planks, beams, posts, rails) is shaded per pixel in
// each piece's own frame: see world/woodShader.js.

/** Swap the timber materials in a group for grained copies oriented along each piece. */
function applyWoodGrain(root, timber) {
  const cache = new Map();
  const size = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), p = new THREE.Vector3(), m4 = new THREE.Matrix4();
  // Darker stains (posts, frames) stay darker than the deck planks, a little less than authored.
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const ref = lum(timber.values().next().value.color);
  const swap = (mat, axis) => {
    if (!timber.has(mat)) return mat;
    const key = mat.uuid + axis;
    if (!cache.has(key)) cache.set(key, woodMaterial(mat, axis, Math.pow(lum(mat.color) / ref, 0.45)));
    return cache.get(key);
  };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!mats.some((mt) => timber.has(mt))) return;
    tagWoodBox(o.geometry);
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    o.geometry.boundingBox.getSize(size);
    s.set(1, 1, 1);
    if (o.isInstancedMesh && o.count) { o.getMatrixAt(0, m4); m4.decompose(p, q, s); }
    size.multiply(s).multiply(o.scale);
    const axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
    o.material = Array.isArray(o.material) ? o.material.map((mt) => swap(mt, axis)) : swap(o.material, axis);
  });
}

/** Where the bank becomes dry along the ray at angle a (0 = +Z, PI/2 = +X). */
function shoreRadius(heightAt, a) {
  let lo = SHORE.rMin, hi = SHORE.rMax;
  const sx = Math.sin(a), cz = Math.cos(a);
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (heightAt(sx * mid, cz * mid) < SHORE.dryHeight) lo = mid; else hi = mid;
  }
  return hi;
}

/** Ring of thin solid boxes along the waterline, open only where the pier leaves the bank. */
export function addShoreWalls(physics, heightAt) {
  const gapX = PIER.w / 2 + 0.1;
  const gap = Math.asin(gapX / shoreRadius(heightAt, 0));
  const n = SHORE.segments;
  const span = Math.PI * 2 - gap * 2;
  const point = (a) => { const r = shoreRadius(heightAt, a) - SHORE.depth / 2; return [Math.sin(a) * r, Math.cos(a) * r]; };
  let prev = point(gap);
  for (let i = 1; i <= n; i++) {
    const a = gap + span * i / n;
    const next = point(a);
    const dx = next[0] - prev[0], dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) + 0.14;
    physics.addBox((prev[0] + next[0]) / 2, (prev[1] + next[1]) / 2, len, SHORE.depth, Math.atan2(-dz, dx));
    prev = next;
  }
}

export function createLakeProps({ heightAt }) {
  const group = new THREE.Group();
  group.name = 'lake-props';
  const colliders = [];
  const solid = (cx, cz, w, d, rotY = 0, y0 = -50, y1 = 200) => colliders.push(['box', cx, cz, w, d, rotY, y0, y1]);

  const mat = {
    plank: std(0x8d6a48), beam: std(0x4f3a28), post: std(0x4a3626), rail: std(0x7b5c3e),
    stone: fieldstoneMaterial(), roof: std(0x3a4046, { roughness: 0.78 }),
    log: std(0x7b5537), logInner: std(0x5d3f29), door: std(0x4b3222), frame: std(0x35261a),
    metal: std(0x2a2d31, { roughness: 0.45, metalness: 0.55 }),
  };
  // Round timber: bark on the firewood, seats and block; peeled logs on the cabin; growth rings on cut ends.
  const timber = timberMaterials();
  const lanternGlass = new THREE.MeshStandardMaterial({ color: 0xffe6bf, emissive: 0xffa548, emissiveIntensity: 0.15, roughness: 0.3 });
  const windowGlass = new THREE.MeshStandardMaterial({ color: 0x1a2228, emissive: 0xffb15f, emissiveIntensity: 0, roughness: 0.05, metalness: 0.6, envMapIntensity: 1.4 });
  const box = (w, h, d, m, x, y, z, parent = group) => {
    const mesh = shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // ------------------------------------------------------------ pier planks
  const top = PIER.top, plankT = 0.06;
  const planks = [];
  for (let z = PIER.zDeck + 0.165; z < PIER.zLand; z += 0.27) planks.push([0, z, PIER.w]);
  for (let z = DECK.z0 + 0.135; z < DECK.z1; z += 0.27) planks.push([0, z, DECK.x1 - DECK.x0]);
  const plankMesh = shade(new THREE.InstancedMesh(new THREE.BoxGeometry(1, plankT, 0.24), mat.plank, planks.length));
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  planks.forEach(([x, z, len], i) => {
    dummy.position.set(x + Math.sin(i * 7.31) * 0.03, top - plankT / 2, z);
    dummy.rotation.set(0, Math.sin(i * 3.7) * 0.0045, 0);
    dummy.scale.set(len, 1, 1);
    dummy.updateMatrix();
    plankMesh.setMatrixAt(i, dummy.matrix);
    plankMesh.setColorAt(i, tint.setHSL(0.075 + Math.sin(i * 1.9) * 0.008, 0.36, 0.33 + Math.sin(i * 5.3) * 0.045));
  });
  group.add(plankMesh);

  // stringers and cross beams under the planks
  const pierLen = PIER.zLand - PIER.zDeck;
  for (const x of [-1.05, 0, 1.05]) box(0.14, 0.2, pierLen, mat.beam, x, top - plankT - 0.1, (PIER.zLand + PIER.zDeck) / 2);
  // Cross beams sit a little lower and thinner than the long beams: no shared faces to flicker.
  for (const z of [DECK.z0 + 0.4, (DECK.z0 + DECK.z1) / 2, DECK.z1 - 0.4]) box(DECK.x1 - DECK.x0, 0.17, 0.16, mat.beam, 0, top - plankT - 0.12, z);

  // piles down to the lakebed (visible through the clear water)
  const piles = [];
  for (let z = PIER.zDeck + 1.5; z < PIER.zLand - 1; z += 3) piles.push([-1.2, z], [1.2, z]);
  for (const x of [DECK.x0 + 0.25, 0, DECK.x1 - 0.25]) for (const z of [DECK.z0 + 0.25, DECK.z1 - 0.25]) piles.push([x, z]);
  const pileMesh = shade(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.15, 1, 8), mat.post, piles.length));
  piles.forEach(([x, z], i) => {
    const y0 = heightAt(x, z) - 0.4, y1 = top - plankT;
    dummy.position.set(x, (y0 + y1) / 2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, y1 - y0, 1);
    dummy.updateMatrix();
    pileMesh.setMatrixAt(i, dummy.matrix);
  });
  group.add(pileMesh);

  // ------------------------------------------------------------ railings
  // Only these small, static bounds participate in fish placement. No
  // raycasts against the forest, individual planks or reflected scene.
  const pierBounds = [
    new THREE.Box3(new THREE.Vector3(-PIER.w/2,-1,PIER.zDeck),new THREE.Vector3(PIER.w/2,top,PIER.zLand)),
    new THREE.Box3(new THREE.Vector3(DECK.x0,-1,DECK.z0),new THREE.Vector3(DECK.x1,top,DECK.z1)),
  ];
  const posts = [];
  const railRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 1.9));
    for (let i = 0; i <= n; i++) posts.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n]);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rot = Math.atan2(x1 - x0, z1 - z0);
    // Rails stop at the post centres, so where two runs meet at a corner they end inside the post.
    for (const [y, h] of [[top + RAIL.h - 0.04, 0.08], [top + 0.52, 0.06]]) {
      const r = box(0.09, h, Math.max(0.05, len - 0.1), mat.rail, cx, y, cz);
      r.rotation.y = rot;
      pierBounds.push(new THREE.Box3().setFromObject(r));
    }
  };
  const rx = PIER.w / 2 - RAIL.t / 2;
  railRun(-rx, PIER.zDeck, -rx, PIER.railFrom);
  railRun(rx, PIER.zDeck, rx, PIER.railFrom);
  const dx = DECK.x1 - RAIL.t / 2, dzN = DECK.z0 + RAIL.t / 2, dzS = DECK.z1 - RAIL.t / 2;
  railRun(-dx, dzN, dx, dzN);
  railRun(-dx, dzN, -dx, dzS);
  railRun(dx, dzN, dx, dzS);
  railRun(-dx, dzS, -rx, dzS);
  railRun(rx, dzS, dx, dzS);
  // Posts stand 5 cm proud of the handrail: their tops never share a plane with it.
  const postH = RAIL.h + 0.05;
  const lanternSpots = [[-dx, dzN], [dx, dzN], [-rx, PIER.railFrom], [rx, PIER.railFrom]];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.2;
  const postSpots = [];
  for (const p of posts) if (!postSpots.some((q) => near(p, q)) && !lanternSpots.some((q) => near(p, q))) postSpots.push(p);
  const postMesh = shade(new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, postH, 0.12), mat.post, postSpots.length));
  postSpots.forEach(([x, z], i) => {
    pierBounds.push(new THREE.Box3(new THREE.Vector3(x-0.06,top,z-0.06),new THREE.Vector3(x+0.06,top+postH,z+0.06)));
    dummy.position.set(x, top + postH / 2, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postMesh.setMatrixAt(i, dummy.matrix);
  });
  group.add(postMesh);

  // Rail colliders are widened outward so they seal against the shore walls.
  const pierRailLen = PIER.railFrom + 0.4 - (PIER.zDeck - 0.1);
  for (const s of [-1, 1]) solid(s * (PIER.w / 2 + 0.08), (PIER.railFrom + 0.4 + PIER.zDeck - 0.1) / 2, 0.44, pierRailLen);
  solid(0, DECK.z0 - 0.08, DECK.x1 - DECK.x0 + 0.9, 0.44);
  for (const s of [-1, 1]) {
    solid(s * (DECK.x1 + 0.08), (DECK.z0 + DECK.z1) / 2, 0.44, DECK.z1 - DECK.z0 + 0.9);
    solid(s * (DECK.x1 + PIER.w / 2) / 2, DECK.z1 + 0.08, DECK.x1 - PIER.w / 2 + 0.3, 0.44);
  }

  // ------------------------------------------------------------ lanterns
  const lanterns = [];
  const lantern = (x, y, z, parent = group) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const cap = shade(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 4), mat.metal));
    cap.position.y = 0.26; cap.rotation.y = Math.PI / 4;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.22), lanternGlass);
    body.position.y = 0.07;
    const base = shade(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.26), mat.metal));
    base.position.y = -0.1;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.32, 0.025), mat.metal);
      bar.position.set(sx * 0.11, 0.07, sz * 0.11);
      g.add(bar);
    }
    g.add(cap, body, base);
    parent.add(g);
    lanterns.push(g);
    return g;
  };
  for (const s of [-1, 1]) {
    const lampPost = box(0.16, 1.75, 0.16, mat.post, s * dx, top + 0.875, dzN);
    pierBounds.push(new THREE.Box3().setFromObject(lampPost));
    lantern(s * dx, top + 1.86, dzN);
    box(0.14, 1.35, 0.14, mat.post, s * rx, top + 0.675, PIER.railFrom);
    lantern(s * rx, top + 1.46, PIER.railFrom);
  }
  const deckLight = new THREE.PointLight(0xffb565, 0, 16, 1.6);
  deckLight.position.set(0, top + 2.1, DECK.z0 + 1.2);
  group.add(deckLight);

  // ------------------------------------------------------------ bench on the deck, facing the lake
  const bench = new THREE.Group();
  bench.position.set(0, top, DECK.z0 + 1.05);
  box(1.9, 0.07, 0.44, mat.rail, 0, 0.45, 0, bench);
  const back = box(1.9, 0.36, 0.06, mat.rail, 0, 0.72, 0.24, bench);
  back.rotation.x = -0.16;
  for (const sx of [-0.8, 0.8]) for (const sz of [-0.16, 0.16]) box(0.07, 0.45, 0.07, mat.post, sx, 0.225, sz, bench);
  group.add(bench);
  pierBounds.push(new THREE.Box3().setFromObject(bench));
  solid(0, bench.position.z, 1.95, 0.5, 0, -50, top + 0.52);

  // ------------------------------------------------------------ log cabin
  const cabin = new THREE.Group();
  const c = Math.cos(CABIN.rotY), s = Math.sin(CABIN.rotY);
  const toWorld = (lx, lz) => [CABIN.x + lx * c + lz * s, CABIN.z - lx * s + lz * c];
  const fullD = CABIN.d + CABIN.porch;
  let gMin = Infinity, gMax = -Infinity;
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const [wx, wz] = toWorld((i / 6 - 0.5) * (CABIN.w + 0.4), -CABIN.d / 2 - 0.2 + (j / 6) * (fullD + 0.4));
    const h = heightAt(wx, wz);
    gMin = Math.min(gMin, h); gMax = Math.max(gMax, h);
  }
  const floorY = gMax + 0.28;
  cabin.position.set(CABIN.x, floorY, CABIN.z);
  cabin.rotation.y = CABIN.rotY;
  group.add(cabin);

  const W = CABIN.w, D = CABIN.d, wallH = 2.55, logR = 0.15, logStep = 0.28;
  // stone footing down to the lowest ground under the plot
  box(W + 0.5, floorY - gMin + 0.4, D + 0.5, mat.stone, 0, -(floorY - gMin + 0.4) / 2 - 0.02, 0, cabin);
  box(W - 0.2, wallH, D - 0.2, std(0xb9ae98, { roughness: 1 }), 0, wallH / 2, 0, cabin); // chinking between the logs
  const logs = [], ends = [];
  const logEndCap = (x, y, z, axis, sign) => {
    const g = new THREE.CircleGeometry(logR, 18);
    if (axis === 'x') g.rotateY(sign * Math.PI / 2); else if (sign < 0) g.rotateY(Math.PI);
    g.translate(x, y, z);
    ends.push(g);
  };
  for (let k = 0, y = logR; y < wallH; k++, y += logStep) {
    const off = logStep / 2, out = k % 2 ? 0.08 : 0;
    for (const sz of [-1, 1]) {
      const g = logUv(new THREE.CylinderGeometry(logR, logR, W + 0.5 + out, 16, 1, true), 1, 1.3);
      g.rotateZ(Math.PI / 2); g.translate(0, y, sz * (D / 2 - logR));
      logs.push(g);
      for (const e of [-1, 1]) logEndCap(e * (W + 0.5 + out) / 2, y, sz * (D / 2 - logR), 'x', e);
    }
    for (const sx of [-1, 1]) {
      const zl = D + 0.5 + (0.08 - out);
      const g = logUv(new THREE.CylinderGeometry(logR, logR, zl, 16, 1, true), 1, 1.3);
      g.rotateX(Math.PI / 2); g.translate(sx * (W / 2 - logR), y + off, 0);
      logs.push(g);
      for (const e of [-1, 1]) logEndCap(sx * (W / 2 - logR), y + off, e * zl / 2, 'z', e);
    }
  }
  cabin.add(shade(new THREE.Mesh(mergeGeometries(logs), timber.peeled)));
  cabin.add(shade(new THREE.Mesh(mergeGeometries(ends), timber.end)));

  // gable roof, ridge along local x
  const pitch = Math.PI / 6, eave = 0.6, ridgeY = wallH + (D / 2) * Math.tan(pitch);
  const shingles = [shingleMaterial(1), shingleMaterial(-1)]; // local +z runs down / up the slope
  const slopeLen = (D / 2 + eave) / Math.cos(pitch) + 0.1;
  for (const sz of [-1, 1]) {
    const panel = box(W + 1.1, 0.14, slopeLen, shingles[sz > 0 ? 0 : 1], 0, ridgeY - ((D / 2 + eave) / 2) * Math.tan(pitch) + 0.08, sz * (D / 2 + eave) / 2, cabin);
    panel.rotation.x = sz * pitch;
  }
  const ridgeLog = shade(new THREE.Mesh(logUv(new THREE.CylinderGeometry(0.11, 0.11, W + 1.2, 18), 1, 1.3), [timber.peeled, timber.end, timber.end]));
  ridgeLog.rotation.z = Math.PI / 2;
  ridgeLog.position.set(0, ridgeY + 0.17, 0);
  cabin.add(ridgeLog);
  const gableBoards = boardMaterial({ board: 0.2, battens: true, tone: [0.34, 0.23, 0.15], key: 'gable' });
  const gable = new THREE.Shape();
  gable.moveTo(-D / 2, 0); gable.lineTo(D / 2, 0); gable.lineTo(0, ridgeY - wallH); gable.closePath();
  for (const sx of [-1, 1]) {
    const g = shade(new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: 0.22, bevelEnabled: false }), gableBoards));
    g.rotation.y = Math.PI / 2;
    g.position.set(sx * (W / 2 - 0.11) - 0.11, wallH, 0);
    cabin.add(g);
  }
  box(0.62, 2.1, 0.62, mat.stone, W / 2 - 1.0, ridgeY - 0.2, -0.75, cabin);

  // door, windows and frames on the lake-facing (+z) wall
  const front = D / 2 + 0.02;
  box(1.0, 2.0, 0.08, boardMaterial({ board: 0.145, battens: false, tone: [0.31, 0.2, 0.12], key: 'door' }), 1.05, 1.0, front, cabin);
  box(1.16, 0.1, 0.12, mat.frame, 1.05, 2.04, front + 0.02, cabin);
  for (const jx of [-0.54, 0.54]) box(0.08, 2.0, 0.11, mat.frame, 1.05 + jx, 1.0, front + 0.015, cabin);
  for (const by of [0.42, 1.58]) box(0.86, 0.11, 0.03, mat.door, 1.05, by, front + 0.055, cabin);
  const brace = box(0.1, 1.26, 0.03, mat.door, 1.05, 1.0, front + 0.057, cabin);
  brace.rotation.z = -Math.atan2(0.72, 1.16);
  box(0.035, 0.16, 0.035, mat.metal, 1.05 + 0.36, 1.02, front + 0.075, cabin);
  box(0.06, 0.06, 0.02, mat.metal, 1.05 + 0.36, 1.12, front + 0.065, cabin);
  const windows = [];
  const windowAt = (x, z, rotY) => {
    const w = new THREE.Group();
    w.position.set(x, 1.45, z); w.rotation.y = rotY;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.8), windowGlass);
    pane.position.z = 0.012;
    w.add(pane);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.05, 0.16), mat.frame);
    sill.position.set(0, -0.505, 0.07);
    w.add(sill);
    for (const [bw, bh, bx, by] of [[1.1, 0.08, 0, 0.44], [1.1, 0.08, 0, -0.44], [0.08, 0.96, 0.51, 0], [0.08, 0.96, -0.51, 0], [0.05, 0.8, 0, 0], [0.95, 0.05, 0, 0]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.06), mat.frame);
      bar.position.set(bx, by, 0.03);
      w.add(bar);
    }
    cabin.add(w);
    windows.push(w);
  };
  windowAt(-1.2, front, 0);
  windowAt(-W / 2 - 0.02, 0.2, -Math.PI / 2);
  windowAt(W / 2 + 0.02, 0.2, Math.PI / 2);

  // porch: deck, posts, shallow roof and steps down to the bank
  const porchZ = D / 2 + CABIN.porch / 2;
  box(W + 0.3, 0.12, CABIN.porch, mat.plank, 0, -0.06, porchZ, cabin);
  for (const sx of [-1, 1]) {
    const post = shade(new THREE.Mesh(logUv(new THREE.CylinderGeometry(0.075, 0.085, wallH - 0.4, 14), 1, 1.3), [timber.peeled, timber.end, timber.end]));
    post.position.set(sx * (W / 2 - 0.05), (wallH - 0.4) / 2, D / 2 + CABIN.porch - 0.1);
    cabin.add(post);
  }
  const header = shade(new THREE.Mesh(logUv(new THREE.CylinderGeometry(0.09, 0.09, W + 0.4, 16), 1, 1.3), [timber.peeled, timber.end, timber.end]));
  header.rotation.z = Math.PI / 2;
  header.position.set(0, wallH - 0.42, D / 2 + CABIN.porch - 0.1);
  cabin.add(header);
  const porchRoof = box(W + 0.7, 0.1, CABIN.porch + 0.5, shingles[0], 0, wallH - 0.18, D / 2 + CABIN.porch / 2 + 0.15, cabin);
  porchRoof.rotation.x = 0.16;
  const porchEdge = D / 2 + CABIN.porch;
  for (const x of [-W / 2 + 0.25, 0, W / 2 - 0.25]) {
    const [wx, wz] = toWorld(x, porchEdge - 0.2);
    const drop = floorY - heightAt(wx, wz) + 0.25;
    box(0.18, drop, 0.18, mat.post, x, -drop / 2 - 0.1, porchEdge - 0.2, cabin);
  }
  // ------------------------------------------------------------ stair from the porch down to the bank
  // A closed stair in front of the door: three notched stringers hung under the
  // porch edge, two-board treads with a small nosing over riser boards, a log
  // handrail on each side, and a flat stone set into the slope at the foot.
  // The number of risers is chosen so the last one lands where the ground is.
  const stepX = 1.05, run = 0.27, treadT = 0.038, riserT = 0.022, nose = 0.028, deckT = 0.12, treadW = 1.2;
  const localGround = (lx, lz) => { const [gx, gz] = toWorld(lx, lz); return heightAt(gx, gz) - floorY; };
  let nRise = 2, rise = 0.19, landTop = -0.38;
  for (; nRise < 30; nRise++) {
    landTop = localGround(stepX, porchEdge + (nRise - 1) * run + 0.1) + 0.05; // stone top, a little proud of the soil
    rise = -landTop / nRise;
    if (rise <= 0.19) break;
  }
  const riserZ = (k) => porchEdge + (k - 1) * run; // front face of riser k (1 = under the porch edge)
  const treadY = (k) => -k * rise;                  // top of tread k; tread nRise is the landing stone
  const stair = new THREE.Group();
  stair.position.x = stepX;
  cabin.add(stair);
  const plankTint = (i, base, spread) => tint.setScalar(base + spread * Math.sin(i * 4.7 + 1.3));
  // Treads: two boards each, 1 cm apart, the front one overhanging the riser below.
  const boardD = (run + riserT + nose - 0.01) / 2;
  const boards = shade(new THREE.InstancedMesh(new RoundedBoxGeometry(treadW, treadT, boardD, 2, 0.008), mat.plank, (nRise - 1) * 2));
  const nails = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 6), mat.metal, (nRise - 1) * 2 * 3 * 2);
  let bi = 0, ni = 0;
  for (let k = 1; k < nRise; k++) {
    const back = riserZ(k) - riserT, front = riserZ(k + 1) + nose;
    for (let j = 0; j < 2; j++, bi++) {
      const zc = j ? front - boardD / 2 : back + boardD / 2;
      dummy.position.set(Math.sin(bi * 5.1) * 0.006, treadY(k) - treadT / 2, zc);
      dummy.rotation.set(0, Math.sin(bi * 2.3) * 0.005, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      boards.setMatrixAt(bi, dummy.matrix);
      boards.setColorAt(bi, plankTint(bi, 0.95, 0.07));
      // Two nail heads over each stringer.
      for (const sx of [-0.55, 0, 0.55]) for (const dz of [-0.035, 0.035]) {
        dummy.position.set(sx + Math.sin(ni * 3.3) * 0.004, treadY(k) + 0.0008, zc + dz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        nails.setMatrixAt(ni++, dummy.matrix);
      }
    }
  }
  stair.add(boards, nails);
  // Risers close the stair; the first one fills the gap under the porch deck.
  const risers = shade(new THREE.InstancedMesh(new THREE.BoxGeometry(treadW - 0.05, 1, riserT), mat.plank, nRise));
  for (let k = 1; k <= nRise; k++) {
    const top = k === 1 ? -deckT : treadY(k - 1) - treadT, bottom = treadY(k);
    dummy.position.set(0, (top + bottom) / 2, riserZ(k) - riserT / 2);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, top - bottom, 1);
    dummy.updateMatrix();
    risers.setMatrixAt(k - 1, dummy.matrix);
    risers.setColorAt(k - 1, plankTint(k + 40, 0.8, 0.05));
  }
  stair.add(risers);
  // Stringers: a sawtooth profile under the treads and risers, a plumb cut under
  // the porch deck and a level heel standing on the landing stone.
  const slope = rise / run, throat = 0.15, tv = throat * Math.hypot(1, slope);
  const zTop = riserZ(1) - riserT, zFoot = riserZ(nRise) - riserT;
  const zHeel = zFoot - (treadT + tv) / slope;
  const underside = (z) => -rise - treadT - (z - zTop) * slope - tv;
  const profile = new THREE.Shape();
  profile.moveTo(zTop - 0.06, -deckT);
  profile.lineTo(zTop, -deckT);
  for (let k = 1; k < nRise; k++) {
    profile.lineTo(riserZ(k) - riserT, treadY(k) - treadT);
    profile.lineTo(riserZ(k + 1) - riserT, treadY(k) - treadT);
  }
  profile.lineTo(zFoot, landTop);
  profile.lineTo(zHeel, landTop);
  profile.lineTo(zTop - 0.06, underside(zTop - 0.06));
  profile.closePath();
  const stringerT = 0.045, stairPitch = Math.atan(slope);
  const stringerGeo = new THREE.ExtrudeGeometry(profile, { depth: stringerT, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelOffset: -0.004, bevelSegments: 1 });
  stringerGeo.rotateY(-Math.PI / 2).translate(stringerT / 2, 0, 0);
  stringerGeo.rotateX(-stairPitch); // lie along local z so the grain follows the stringer; the instances tilt it back
  const stringers = shade(new THREE.InstancedMesh(stringerGeo, mat.plank, 3));
  [-0.55, 0, 0.55].forEach((sx, i) => {
    dummy.position.set(sx, 0, 0);
    dummy.rotation.set(stairPitch, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stringers.setMatrixAt(i, dummy.matrix);
    stringers.setColorAt(i, plankTint(i + 70, 0.78, 0.04));
  });
  stair.add(stringers);
  // Landing stone: a flat-topped granite slab under the stringer heels, sunk into the slope.
  const slabSrc = boulderGeometry(83, 14, { flatTop: 0.1 });
  if (!slabSrc.boundingBox) slabSrc.computeBoundingBox();
  const slabScale = new THREE.Vector3(0.88, 1.1, 0.56);
  const slabZ = (zHeel - 0.12 + riserZ(nRise) + 0.62) / 2;
  dummy.position.set(0, landTop - slabSrc.boundingBox.max.y * slabScale.y + 0.004, slabZ);
  dummy.rotation.set(0, 0.06, 0);
  dummy.scale.copy(slabScale);
  dummy.updateMatrix();
  const slab = shade(new THREE.Mesh(placedBoulder(slabSrc, dummy.matrix, tint.setRGB(0.74, 0.72, 0.68), -1), boulderMaterial('shore-boulder')));
  stair.add(slab);
  // Handrails: peeled-log posts and rails on both sides, 0.9 m over the nosings.
  const railX = 0.665, railH = 0.9;
  const noseY = (z) => -((z - porchEdge - nose) / run) * rise;
  const zPostTop = porchEdge - 0.07, zPostBot = riserZ(nRise) - 0.12, zPostMid = (zPostTop + zPostBot) / 2;
  const logGeo = (r, len) => logUv(new THREE.CylinderGeometry(r, r * 1.04, len, 14), 1, 1.3);
  const post = (x, z, y0, y1) => {
    const m = shade(new THREE.Mesh(logGeo(0.055, y1 - y0), [timber.peeled, timber.end, timber.end]));
    m.position.set(x, (y0 + y1) / 2, z);
    m.rotation.y = x * 3.1;
    stair.add(m);
  };
  const rail = (x, r, drop) => {
    const y0 = noseY(zPostTop) + railH - drop, y1 = noseY(zPostBot) + railH - drop;
    const m = shade(new THREE.Mesh(logGeo(r, Math.hypot(zPostBot - zPostTop, y1 - y0)), [timber.peeled, timber.end, timber.end]));
    m.position.set(x, (y0 + y1) / 2, (zPostTop + zPostBot) / 2);
    m.rotation.x = Math.atan2(zPostBot - zPostTop, y1 - y0);
    stair.add(m);
  };
  for (const s of [-1, 1]) {
    const x = s * railX;
    post(x, zPostTop, 0, noseY(zPostTop) + railH + 0.09);
    post(x, zPostMid, localGround(stepX + x, zPostMid) - 0.15, noseY(zPostMid) + railH + 0.09);
    post(x, zPostBot, landTop - 0.01, noseY(zPostBot) + railH + 0.09);
    rail(x, 0.04, 0);
    rail(x, 0.03, 0.44);
  }
  const porchLantern = lantern(W / 2 - 0.55, wallH - 0.62, D / 2 + CABIN.porch - 0.35, cabin);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), mat.metal);
  hook.position.set(0, 0.42, 0);
  porchLantern.add(hook);
  const porchLight = new THREE.PointLight(0xffb062, 0, 14, 1.6);
  porchLight.position.set(W / 2 - 0.55, wallH - 0.75, D / 2 + CABIN.porch - 0.1);
  cabin.add(porchLight);
  const roomLight = new THREE.PointLight(0xffa858, 0, 7, 1.8);
  roomLight.position.set(-1.2, 1.6, front + 1.2);
  cabin.add(roomLight);

  // ------------------------------------------------------------ cabin details
  // Chimney cap and flue.
  box(0.86, 0.1, 0.86, mat.stone, W / 2 - 1.0, ridgeY + 0.9, -0.75, cabin);
  box(0.36, 0.06, 0.36, mat.frame, W / 2 - 1.0, ridgeY + 0.97, -0.75, cabin);
  // Flower box under the lake-facing window.
  box(1.12, 0.2, 0.24, mat.beam, -1.2, 0.92, front + 0.13, cabin);
  // Blooms: five soft petals round a yellow eye, over a mound of leafy clumps.
  const bloomColors = [0xe85d75, 0xf2c14e, 0xf7f3ea, 0xb07cd8];
  const blooms = bloomColors.map(() => []), eyes = [], leafy = [];
  for (let i = 0; i < 9; i++) {
    const fx = -1.62 + i * 0.105, fy = 1.1 + Math.sin(i * 2.3) * 0.03, fz = front + 0.13 + Math.sin(i * 1.7) * 0.05;
    for (let k = 0; k < 5; k++) {
      const pa = (k / 5) * Math.PI * 2 + i;
      const g = new THREE.SphereGeometry(0.03, 10, 8);
      g.scale(1, 0.42, 0.72);
      g.rotateZ(0.25);
      g.rotateY(-pa);
      g.translate(fx + Math.cos(pa) * 0.032, fy, fz + Math.sin(pa) * 0.032);
      blooms[i % 4].push(g);
    }
    const e = new THREE.SphereGeometry(0.016, 8, 6);
    e.translate(fx, fy + 0.01, fz);
    eyes.push(e);
  }
  for (let i = 0; i < 12; i++) {
    const g = new THREE.SphereGeometry(0.075, 12, 8);
    g.scale(1.2, 0.55, 0.9);
    g.translate(-1.69 + i * 0.089, 1.04 + Math.sin(i * 1.9) * 0.014, front + 0.13 + Math.sin(i * 2.7) * 0.045);
    leafy.push(g);
  }
  blooms.forEach((list, k) => cabin.add(shade(new THREE.Mesh(mergeGeometries(list), std(bloomColors[k], { roughness: 0.6 })))));
  cabin.add(new THREE.Mesh(mergeGeometries(eyes), std(0xd9a21b, { roughness: 0.7 })));
  cabin.add(shade(new THREE.Mesh(mergeGeometries(leafy), std(0x3d6a2a, { roughness: 0.85 }))));
  // Two porch chairs facing the water, a little table between them.
  const chair = (x, z, rot) => {
    const c = new THREE.Group();
    c.position.set(x, 0, z);
    c.rotation.y = rot;
    box(0.62, 0.06, 0.6, mat.rail, 0, 0.38, 0, c);
    const backRest = box(0.62, 0.7, 0.06, mat.rail, 0, 0.72, -0.32, c);
    backRest.rotation.x = -0.28;
    for (const sx of [-1, 1]) {
      box(0.07, 0.05, 0.66, mat.beam, sx * 0.34, 0.58, 0.02, c);
      for (const sz of [-1, 1]) box(0.06, sz > 0 ? 0.58 : 0.4, 0.06, mat.post, sx * 0.3, sz > 0 ? 0.29 : 0.2, sz * 0.26, c);
    }
    cabin.add(c);
  };
  chair(-1.85, D / 2 + 0.85, 0.25);
  chair(-0.55, D / 2 + 0.85, -0.2);
  box(0.42, 0.04, 0.42, mat.rail, -1.2, 0.46, D / 2 + 0.75, cabin);
  box(0.06, 0.44, 0.06, mat.post, -1.2, 0.22, D / 2 + 0.75, cabin);
  // Woodpile stacked against the east footing. The bank is lower than the floor
  // here, so the pile and its posts stand on the ground (following its slope).
  const logEnd = timber.end;
  const splitLog = logUv(new THREE.CylinderGeometry(0.11, 0.12, 0.6, 14), 1, 0.9);
  splitLog.rotateZ(Math.PI / 2);
  const groundLocal = (lx, lz) => { const [gx, gz] = toWorld(lx, lz); return heightAt(gx, gz) - floorY; };
  const pileX = W / 2 + 0.42, pileZ0 = -1.75, pileZ1 = 1.3;
  const pileG0 = groundLocal(pileX, pileZ0), pileG1 = groundLocal(pileX, pileZ1);
  const pileBase = (z) => pileG0 + (pileG1 - pileG0) * (z - pileZ0) / (pileZ1 - pileZ0) - 0.02;
  const woodSpots = [];
  for (let row = 0; row < 4; row++) for (let k = 0; k < 11 - row; k++) woodSpots.push([row, k]);
  const wood = shade(new THREE.InstancedMesh(splitLog, [timber.bark, logEnd, logEnd], woodSpots.length));
  woodSpots.forEach(([row, k], i) => {
    const wz = -1.55 + k * 0.24 + row * 0.12;
    dummy.position.set(pileX, pileBase(wz) + 0.12 + row * 0.2, wz);
    dummy.rotation.set(Math.sin(i * 3.1) * 0.3, Math.sin(i * 1.7) * 0.06, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    wood.setMatrixAt(i, dummy.matrix);
    wood.setColorAt(i, tint.setHSL(0.07, 0.3, 0.55 + Math.sin(i * 2.9) * 0.12));
  });
  cabin.add(wood);
  for (const pz of [-1.7, 1.25]) {
    const g0 = groundLocal(W / 2 + 0.74, pz) - 0.15, g1 = pileBase(pz) + 1.0;
    box(0.12, g1 - g0, 0.12, mat.post, W / 2 + 0.74, (g0 + g1) / 2, pz, cabin);
  }
  // Chopping block with an axe beside the porch steps.
  const block = shade(new THREE.Mesh(logUv(new THREE.CylinderGeometry(0.28, 0.32, 0.5, 22), 2, 0.9), [timber.bark, logEnd, logEnd]));
  block.position.set(W / 2 + 1.0, 0, D / 2 + CABIN.porch + 0.9);
  const [bwx, bwz] = toWorld(W / 2 + 1.0, D / 2 + CABIN.porch + 0.9);
  block.position.y = heightAt(bwx, bwz) - floorY + 0.25;
  cabin.add(block);
  const axe = new THREE.Group();
  {
    // Head profile (side view): poll on top, cheeks flaring down to a curved bit.
    const head = new THREE.Shape();
    head.moveTo(-0.032, 0.05); head.lineTo(0.032, 0.05);
    head.quadraticCurveTo(0.036, 0.0, 0.04, -0.03);
    head.quadraticCurveTo(0.06, -0.09, 0.075, -0.13);
    head.quadraticCurveTo(0.0, -0.15, -0.075, -0.13);
    head.quadraticCurveTo(-0.06, -0.09, -0.04, -0.03);
    head.quadraticCurveTo(-0.036, 0.0, -0.032, 0.05);
    const hg = new THREE.ExtrudeGeometry(head, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 2, curveSegments: 10 });
    hg.translate(0, 0, -0.012);
    axe.add(shade(new THREE.Mesh(hg, std(0x3a3d42, { roughness: 0.38, metalness: 0.75 }))));
    // Hickory handle through the eye, gently S-curved, swelling to a knob.
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.06, 0.012, 0), new THREE.Vector3(0.22, 0.004, 0), new THREE.Vector3(0.48, 0.03, 0), new THREE.Vector3(0.74, 0.012, 0)]);
    const tube = new THREE.TubeGeometry(curve, 24, 0.019, 10, false);
    const knob = new THREE.SphereGeometry(0.026, 12, 8);
    knob.scale(1.3, 1, 0.9); knob.translate(0.745, 0.012, 0);
    axe.add(shade(new THREE.Mesh(mergeGeometries([tube.deleteAttribute('uv'), knob.deleteAttribute('uv')]), std(0x9c7448, { roughness: 0.6 }))));
  }
  // Bite about 4 cm into the end grain; the handle rises at ~32 degrees.
  axe.position.set(block.position.x - 0.06, block.position.y + 0.25 + 0.06, block.position.z + 0.02);
  axe.rotation.set(0, 0.7, 0.56);
  cabin.add(axe);
  colliders.push(['cyl', bwx, bwz, 0.35]);
  for (const x of [-1.85, -0.55]) { const [cx, cz] = toWorld(x, D / 2 + 0.85); colliders.push(['cyl', cx, cz, 0.3]); }
  const [wpx, wpz] = toWorld(W / 2 + 0.45, -0.2);
  solid(wpx, wpz, 0.75, 3.3, CABIN.rotY);

  // ------------------------------------------------------------ fire pit with log seats
  const fireY = heightAt(FIREPIT.x, FIREPIT.z);
  const fire = new THREE.Group();
  fire.position.set(FIREPIT.x, fireY, FIREPIT.z);
  group.add(fire);
  const campfire = createCampfire(fire, { shade });
  colliders.push(['cyl', FIREPIT.x, FIREPIT.z, 1.0]);
  const seatGeo = logUv(new THREE.CylinderGeometry(0.21, 0.24, 1.7, 20), 2, 1.0);
  seatGeo.rotateZ(Math.PI / 2);
  for (const [a, len] of [[0.35, 1.7], [2.2, 1.5], [3.9, 1.7]]) {
    const sx = Math.cos(a) * 2.2, sz = Math.sin(a) * 2.2;
    const seat = shade(new THREE.Mesh(seatGeo, [timber.bark, logEnd, logEnd]));
    const sy = heightAt(FIREPIT.x + sx, FIREPIT.z + sz) - fireY;
    seat.position.set(sx, sy + 0.19, sz);
    seat.rotation.y = -a + Math.PI / 2;
    seat.scale.x = len / 1.7;
    fire.add(seat);
    solid(FIREPIT.x + sx, FIREPIT.z + sz, len, 0.5, -a + Math.PI / 2, -50, fireY + sy + 0.3);
  }

  // ------------------------------------------------------------ upturned canoe on the bank
  const canoe = new THREE.Group();
  const canoeBearing = 0.27;
  let canoeR = 52;
  while (canoeR < 70 && heightAt(Math.sin(canoeBearing) * canoeR, Math.cos(canoeBearing) * canoeR) < 0.3) canoeR += 0.25;
  canoeR += 1.6;
  const cx0 = Math.sin(canoeBearing) * canoeR, cz0 = Math.cos(canoeBearing) * canoeR;
  const bowX = cx0 - Math.sin(canoeBearing) * 2.1, bowZ = cz0 - Math.cos(canoeBearing) * 2.1;
  const sternX = cx0 + Math.sin(canoeBearing) * 2.1, sternZ = cz0 + Math.cos(canoeBearing) * 2.1;
  const bowY = heightAt(bowX, bowZ), sternY = heightAt(sternX, sternZ);
  canoe.position.set(cx0, (bowY + sternY) / 2 + 0.03, cz0);
  canoe.rotation.order = 'YZX';
  canoe.rotation.y = Math.atan2(-Math.cos(canoeBearing), Math.sin(canoeBearing)); // hull's +x toward the stern, inland
  canoe.rotation.z = Math.atan2(sternY - bowY, 4.2);
  canoe.add(buildCanoe({ wood: mat.rail, shade }));
  const paddle = shade(buildPaddle(mat.rail));
  paddle.position.set(0.25, 0.02, 0.78);
  paddle.rotation.y = 0.15;
  canoe.add(paddle);
  group.add(canoe);
  solid(cx0, cz0, 4.6, 0.95, canoe.rotation.y);

  // ------------------------------------------------------------ signboard at the pier landing
  const sign = new THREE.Group();
  const sgx = 2.6, sgz = 62.6;
  sign.position.set(sgx, heightAt(sgx, sgz), sgz);
  sign.rotation.y = Math.PI + 0.25; // faces walkers coming off the pier
  // A routed cedar park sign: planks, cream-painted letters cut into them, a small board roof.
  // (Its own timber, marked dry: it stands on the bank, out of the pier posts' splash band.)
  const signWood = mat.rail.clone(), signPost = mat.post.clone();
  signWood.userData.dry = signPost.userData.dry = true;
  sign.add(buildParkSign({ wood: signWood, post: signPost, iron: mat.metal }));
  group.add(sign);
  for (const sx of [-0.55, 0.55]) {
    const c2 = Math.cos(sign.rotation.y), s2 = Math.sin(sign.rotation.y);
    colliders.push(['cyl', sgx + sx * c2, sgz - sx * s2, 0.12]);
  }

  // ------------------------------------------------------------ swim ladder and lifebuoy on the deck
  const ladderX = DECK.x1 + 0.14, ladderZ = (DECK.z0 + DECK.z1) / 2;
  for (const sz of [-0.24, 0.24]) {
    const rail = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, top + 1.9, 6), mat.metal));
    rail.position.set(ladderX, (top + 0.9 - 1.0) / 2, ladderZ + sz);
    group.add(rail);
  }
  for (let y = -0.85; y < top; y += 0.3) {
    const rung = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 5), mat.metal));
    rung.rotation.x = Math.PI / 2;
    rung.position.set(ladderX, y, ladderZ);
    group.add(rung);
  }
  // Ring buoy hung on a peg on the west rail, its grab line looped round the rim.
  const buoy = buildRingBuoy();
  buoy.position.set(-DECK.x1 + 0.2, top + 0.62, DECK.z0 + 1.6);
  buoy.rotation.y = Math.PI / 2;
  buoy.rotation.x = -0.06; // hangs a little off true, against the rail
  const peg = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.2, 10), mat.rail));
  peg.rotation.z = Math.PI / 2;
  peg.position.set(-DECK.x1 + 0.14, top + 0.62 + 0.29 - 0.082 - 0.02, DECK.z0 + 1.6);
  group.add(peg);
  group.add(buoy);

  // cabin colliders (world space)
  const [cbx, cbz] = toWorld(0, 0);
  solid(cbx, cbz, W + 0.45, D + 0.45, CABIN.rotY);
  const [pcx, pcz] = toWorld(0, porchZ);
  const walkTops = [['walk', pcx, pcz, W + 0.3, CABIN.porch, CABIN.rotY, floorY]];
  for (const sx of [-1, 1]) {
    const [px, pz] = toWorld(sx * (W / 2 - 0.05), D / 2 + CABIN.porch - 0.1);
    colliders.push(['cyl', px, pz, 0.14]);
  }
  // Stair: one walkable top per tread, the landing stone, and the two handrails as walls.
  for (let k = 1; k < nRise; k++) {
    const back = riserZ(k) - riserT, front = riserZ(k + 1) + nose;
    const [sx, sz] = toWorld(stepX, (back + front) / 2);
    walkTops.push(['walk', sx, sz, treadW, front - back, CABIN.rotY, floorY + treadY(k)]);
  }
  {
    const [lx, lz] = toWorld(stepX, riserZ(nRise) + 0.25);
    walkTops.push(['walk', lx, lz, 1.5, 0.5, CABIN.rotY, floorY + landTop]);
    for (const s of [-1, 1]) {
      const [rx2, rz2] = toWorld(stepX + s * railX, (zPostTop + zPostBot) / 2);
      solid(rx2, rz2, 0.12, zPostBot - zPostTop + 0.1, CABIN.rotY);
    }
  }

  applyWoodGrain(group, new Set([mat.plank, mat.beam, mat.post, mat.rail, mat.door, mat.frame, signWood, signPost]));

  return {
    group,
    pierBounds,
    floorY,
    addColliders(physics) {
      physics.addWalkBox(0, (PIER.zLand + PIER.zDeck) / 2, PIER.w, PIER.zLand - PIER.zDeck, 0, top);
      physics.addWalkBox(0, (DECK.z0 + DECK.z1) / 2, DECK.x1 - DECK.x0, DECK.z1 - DECK.z0, 0, top);
      for (const [type, ...a] of colliders) {
        if (type === 'box') physics.addBox(...a);
        else if (type === 'cyl') physics.addCylinder(...a);
      }
      for (const [, ...a] of walkTops) physics.addWalkBox(...a);
    },
    /** night: 0 day .. 1 deep night */
    update(night, time) {
      // Lantern flames breathe slowly; fast flicker over the whole bank read as the scene flickering.
      const flicker = 0.965 + 0.022 * Math.sin(time * 2.3) + 0.013 * Math.sin(time * 3.7 + 1.2);
      const glow = THREE.MathUtils.smoothstep(night, 0.15, 0.75);
      lanternGlass.emissiveIntensity = 0.15 + glow * 2.8 * flicker;
      windowGlass.emissiveIntensity = glow * 1.7 * flicker;
      deckLight.intensity = glow * 7 * flicker;
      porchLight.intensity = glow * 5.5 * flicker;
      roomLight.intensity = glow * 3;
      // The camp fire smoulders by day and lights the bank at night.
      campfire.update(glow, time);
    },
  };
}
