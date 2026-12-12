// 镜湖 small furniture that people look at up close: the routed cedar park
// sign at the pier landing and the ring buoy on the deck.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Rng } from '../sim/rng.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Value noise on a wrapping lattice (canvas-scale texture detail). */
function lattice(seed, n) {
  const rng = new Rng(seed), v = new Float32Array(n * n);
  for (let i = 0; i < v.length; i++) v[i] = rng.float();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => v[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

// ----------------------------------------------------------------- park sign
/**
 * The face of a routed cedar sign: three weathered planks, the name cut into
 * them with a round-nosed router bit and painted cream (the paint worn thin
 * on the edges of the cuts), a routed border, grain, checks, rain streaks and
 * a darker, damp lower edge. Returns colour and normal maps for the board face
 * (u across, v up) and where the plank seams fall (v).
 */
function signFace({ W = 1024, H = 452, title = '镜 湖', sub = 'MIRROR LAKE  ·  1840 m' } = {}) {
  const n1 = lattice(5, 64), n2 = lattice(9, 64), n3 = lattice(13, 32);
  const seams = [1 / 3, 2 / 3];
  // Letters and the border, drawn as a mask; blurring it gives the rounded profile of the cut.
  const mask = document.createElement('canvas');
  mask.width = W; mask.height = H;
  const m = mask.getContext('2d');
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  m.fillStyle = '#fff'; m.strokeStyle = '#fff';
  m.textAlign = 'center'; m.textBaseline = 'middle';
  m.font = '700 206px "Noto Serif SC","Source Han Serif SC","Songti SC","SimSun","Microsoft YaHei",serif';
  m.fillText(title, W / 2, H * 0.41);
  m.font = '700 58px "Bahnschrift","Segoe UI","Helvetica Neue",Arial,sans-serif';
  m.fillText(sub, W / 2, H * 0.8);
  m.lineWidth = 9;
  m.beginPath();
  if (m.roundRect) m.roundRect(30, 28, W - 60, H - 56, 26); else m.rect(30, 28, W - 60, H - 56);
  m.stroke();
  const sharp = m.getImageData(0, 0, W, H).data;
  m.filter = 'blur(3px)';
  m.drawImage(mask, 0, 0);
  m.filter = 'none';
  const soft = m.getImageData(0, 0, W, H).data;

  // Height: grooves for the letters and the seams, grain and checks in the wood.
  const h = new Float32Array(W * H), paint = new Float32Array(W * H), edgeWear = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = 1 - y / H;
    let seam = 0;
    for (const s of seams) seam = Math.max(seam, 1 - clamp(Math.abs(v - s) * H / 3.2, 0, 1));
    for (let x = 0; x < W; x++) {
      const i = y * W + x, u = x / W;
      const cut = soft[i * 4] / 255, inside = sharp[i * 4] / 255;
      // Grain runs along the planks: long streaks, a few deeper checks.
      const grain = n1(u * 9, v * 120 + n3(u * 3, v * 6) * 6) * 0.6 + n2(u * 40, v * 400) * 0.4;
      const check = Math.max(0, n2(u * 2.2 + 7, v * 70) - 0.82) * 4;
      h[i] = 1 - cut * 0.9 - seam * 0.8 + grain * 0.06 - check * 0.25;
      // Paint in the cuts, rubbed off in patches and along the lips.
      const worn = n1(u * 60 + 3, v * 26) * 0.7 + n2(u * 140, v * 60) * 0.3;
      paint[i] = inside * clamp((worn - 0.08) * 6, 0.55, 1) * clamp((cut - 0.3) * 3.5, 0, 1);
      edgeWear[i] = clamp(cut * (1 - inside) * 3, 0, 1);
    }
  }
  const col = document.createElement('canvas');
  col.width = W; col.height = H;
  const c = col.getContext('2d');
  const img = c.createImageData(W, H);
  const nrm = document.createElement('canvas');
  nrm.width = W; nrm.height = H;
  const nc = nrm.getContext('2d');
  const nimg = nc.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = 1 - y / H;
    const plank = v < seams[0] ? 0 : v < seams[1] ? 1 : 2;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, u = x / W;
      // Weathered cedar: warm brown in the grain, silvering where sun and rain reach (top plank, upper edges).
      const g1 = n1(u * 9 + plank * 13, v * 120), g2 = n2(u * 40 + plank * 7, v * 400);
      const tone = 0.78 + 0.3 * g1 + 0.12 * g2 + (plank - 1) * 0.04;
      let r = 112 * tone, g = 78 * tone, b = 52 * tone;
      const silver = clamp(0.25 + (v - 0.4) * 0.6 + (n3(u * 4 + 2, v * 5) - 0.5) * 0.5, 0, 0.75);
      r += (128 * tone - r) * silver; g += (118 * tone - g) * silver; b += (104 * tone - b) * silver;
      // Rain streaks run down from the top edge; the lowest few centimetres stay damp and dark.
      const streak = Math.max(0, n2(u * 70, 3) - 0.55) * clamp((v - 0.2) * 2, 0, 1) * 1.2;
      const damp = clamp((0.1 - v) * 10, 0, 1) * 0.35;
      const dark = 1 - streak * 0.25 - damp;
      r *= dark; g *= dark; b *= dark;
      // Inside the cuts: the bare wood is darker (end grain, dirt); the cream paint covers most of it.
      const cut = soft[i * 4] / 255;
      const shadeCut = 1 - cut * 0.45 - edgeWear[i] * 0.1;
      r *= shadeCut; g *= shadeCut; b *= shadeCut;
      const p = paint[i];
      const cream = 0.92 + 0.08 * g2;
      r += (226 * cream - r) * p; g += (214 * cream - g) * p; b += (182 * cream - b) * p;
      // Seams between the planks are dark gaps.
      let seam = 0;
      for (const s of seams) seam = Math.max(seam, 1 - clamp(Math.abs(v - s) * H / 2.2, 0, 1));
      r *= 1 - seam * 0.8; g *= 1 - seam * 0.8; b *= 1 - seam * 0.8;
      const k = i * 4;
      img.data[k] = clamp(r, 0, 255); img.data[k + 1] = clamp(g, 0, 255); img.data[k + 2] = clamp(b, 0, 255); img.data[k + 3] = 255;
      // Normal from the height field (tangent space: +x right, +y up).
      const hl = h[y * W + Math.max(0, x - 1)], hr = h[y * W + Math.min(W - 1, x + 1)];
      const hu = h[Math.max(0, y - 1) * W + x], hd = h[Math.min(H - 1, y + 1) * W + x];
      const dx = (hr - hl) * 1.6, dy = (hu - hd) * 1.6;
      const len = Math.hypot(dx, dy, 1);
      nimg.data[k] = (-dx / len * 0.5 + 0.5) * 255; nimg.data[k + 1] = (-dy / len * 0.5 + 0.5) * 255; nimg.data[k + 2] = (1 / len * 0.5 + 0.5) * 255; nimg.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  nc.putImageData(nimg, 0, 0);
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(nrm);
  normalMap.anisotropy = 8;
  return { map, normalMap };
}

/**
 * A routed cedar sign on two square posts under a small board roof. Origin at
 * the ground between the posts; the face looks along +z. wood: the timber
 * material for posts, edges and roof (it gets its grain from the props pass).
 */
export function buildParkSign({ wood, post, iron }) {
  const g = new THREE.Group();
  const face = signFace();
  const faceMat = new THREE.MeshStandardMaterial({ map: face.map, normalMap: face.normalMap, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.88, metalness: 0 });
  const BW = 1.5, BH = 0.66, BT = 0.055, gap = 0.006, PH = (BH - gap * 2) / 3;
  // Three planks; each face shows its band of the routed face.
  for (let k = 0; k < 3; k++) {
    const geo = new THREE.BoxGeometry(BW + (k === 1 ? 0.004 : 0), PH, BT);
    const uv = geo.attributes.uv, nz = geo.attributes.normal;
    const v0 = (k * (PH + gap)) / BH, v1 = (k * (PH + gap) + PH) / BH;
    for (let i = 0; i < uv.count; i++) if (Math.abs(nz.getZ(i)) > 0.5) uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
    const plank = new THREE.Mesh(geo, [wood, wood, wood, wood, faceMat, faceMat]); // routed on both faces
    plank.position.set(0, 0.9 + PH / 2 + k * (PH + gap), 0.075);
    plank.rotation.z = (k - 1) * 0.0025; // hand-fitted, not machine-true
    plank.castShadow = plank.receiveShadow = true;
    g.add(plank);
  }
  // Posts: rough-sawn 14 cm squares with eased edges and a chamfered top.
  for (const sx of [-0.56, 0.56]) {
    const p = new THREE.Mesh(new RoundedBoxGeometry(0.14, 1.86, 0.14, 2, 0.012), post);
    p.position.set(sx, 0.86, 0);
    p.castShadow = p.receiveShadow = true;
    g.add(p);
    // Carriage bolts through the board into the post.
    for (const by of [1.02, 1.42]) {
      const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), iron);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(sx, by, 0.075 + BT / 2);
      g.add(bolt);
    }
  }
  // A little gable of boards keeps the rain off the face.
  for (const side of [-1, 1]) {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.022, 0.2), wood);
    roof.position.set(0, 1.83 + 0.03, side * 0.085);
    roof.rotation.x = side * 0.42;
    roof.castShadow = roof.receiveShadow = true;
    g.add(roof);
  }
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.04, 0.05), wood);
  ridge.position.set(0, 1.9, 0);
  ridge.castShadow = true;
  g.add(ridge);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.07, 0.09), wood); // top rail between the posts, under the roof
  rail.position.set(0, 1.71, 0.0);
  rail.castShadow = rail.receiveShadow = true;
  g.add(rail);
  return g;
}

// ------------------------------------------------------------------ ring buoy
/** Red and white ring buoy texture: crisp quarters, faded, scuffed and grubby (u round the ring, v round the tube). */
function buoyTexture() {
  const W = 1024, H = 128;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const img = g.createImageData(W, H);
  const n1 = lattice(21, 64), n2 = lattice(23, 64);
  for (let y = 0; y < H; y++) {
    const v = y / H; // 0 outer rim .. 0.5 inner rim .. 1 back to the outer rim
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const seg = Math.floor(u * 8) % 2;
      const sun = 0.5 + 0.5 * Math.cos(v * Math.PI * 2); // the outer rim faces the weather
      let r, gg, b;
      if (seg === 0) { r = 196 - sun * 18; gg = 34 + sun * 22; b = 26 + sun * 16; } // red, sun-faded toward pink-orange
      else { r = 232; gg = 229; b = 220; }
      const dirt = n1(u * 40, v * 6) * 0.6 + n2(u * 160, v * 24) * 0.4;
      const grime = Math.max(0, dirt - 0.55) * 0.5 + (1 - sun) * 0.06;
      const scuff = Math.max(0, n2(u * 300 + 5, v * 40) - 0.8) * 1.5;
      const k = 1 - grime;
      r = r * k + scuff * 30; gg = gg * k + scuff * 30; b = b * k + scuff * 25;
      const o = (y * W + x) * 4;
      img.data[o] = clamp(r, 0, 255); img.data[o + 1] = clamp(gg, 0, 255); img.data[o + 2] = clamp(b, 0, 255); img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/**
 * A 76 cm ring buoy (the ring in the xy plane, axis +z): a slightly oval foam
 * tube in red and white quarters, a grab line looped round its rim through
 * four webbing straps, sagging between them.
 */
export function buildRingBuoy() {
  const g = new THREE.Group();
  const R = 0.29, r = 0.082;
  const ringGeo = new THREE.TorusGeometry(R, r, 24, 96);
  ringGeo.scale(1, 1, 0.82); // foam rings are flatter than they are wide
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ map: buoyTexture(), roughness: 0.55, metalness: 0 }));
  ring.castShadow = ring.receiveShadow = true;
  g.add(ring);
  // Straps at the middle of the white quarters; the line runs just off the outer rim and sags between them.
  const straps = [1, 3, 5, 7].map((k) => ((k + 0.5) / 8) * Math.PI * 2);
  const pts = [];
  const N = 160;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let near = Math.PI;
    for (const s of straps) { let d = Math.abs(a - s); d = Math.min(d, Math.PI * 2 - d); near = Math.min(near, d); }
    const sag = Math.sin(clamp(near / (Math.PI / 4), 0, 1) * Math.PI / 2); // 0 at a strap, 1 midway
    const rad = R + r * 0.98 + 0.004 + sag * 0.05;
    // Gravity: the loose loops hang a little below the ring's own plane.
    pts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad - sag * sag * 0.012 * Math.max(0, -Math.sin(a)), sag * 0.006 * Math.sin(a * 3)));
  }
  const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 320, 0.0062, 6, true),
    new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.92 }));
  line.castShadow = true;
  g.add(line);
  const webbing = new THREE.MeshStandardMaterial({ color: 0xe4e0d6, roughness: 0.85 });
  const strapGeo = new THREE.TorusGeometry(r * 1.03, 0.0045, 4, 28);
  strapGeo.scale(1, 0.84, 1); // follow the oval section
  for (const a of straps) {
    // The strap circles the tube: its x along the ring's radius, y along the ring's axis, z along the rim.
    const X = new THREE.Vector3(Math.cos(a), Math.sin(a), 0), Y = new THREE.Vector3(0, 0, -1), Z = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
    const strap = new THREE.Mesh(strapGeo, webbing);
    strap.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    strap.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    g.add(strap);
  }
  return g;
}
