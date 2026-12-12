// 镜湖 foliage textures, drawn once at start-up: leaf clusters for the
// birches and bushes, spruce and birch bark (colour + normal maps), and a
// close-cropped lawn for the meadow ground. All tile seamlessly and are
// mip-mapped, so they stay steady at a distance.
import * as THREE from 'three';
import { Rng, ValueNoise } from '../sim/rng.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true }) };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Draw `fn` nine times around the tile so shapes crossing an edge wrap around. */
function wrapped(w, h, x, y, fn) {
  for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
    if (x + dx < -64 || x + dx > w + 64 || y + dy < -64 || y + dy > h + 64) continue;
    fn(x + dx, y + dy);
  }
}

/** Tangent-space normal map from a height field (Sobel, wrapping at the edges). */
function normalFromHeight(H, w, h, strength) {
  const data = new Uint8Array(w * h * 4);
  const at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength, ny = dy * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const k = (y * w + x) * 4;
      data[k] = (nx * inv * 0.5 + 0.5) * 255;
      data[k + 1] = (ny * inv * 0.5 + 0.5) * 255;
      data[k + 2] = (inv * 0.5 + 0.5) * 255;
      data[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  return finishTiled(t, false);
}

function finishTiled(t, srgb = true) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------ leaves
/**
 * A spray of small leaves on thin twigs, on a transparent card. The leaves
 * are nearly neutral in hue (light to mid grey-green) so each tree's instance
 * colour tints them summer green or autumn gold.
 */
export function makeLeafTexture(seed = 11, { leaves = 95, size = 256, leafLen = [15, 27], spread = 0.44 } = {}) {
  const rng = new Rng(seed);
  const { c, g } = canvas(size, size);
  g.clearRect(0, 0, size, size);
  const cx = size / 2, cy = size / 2;
  // Twigs: a short stem with side shoots; leaves hang off them.
  const tips = [];
  g.lineCap = 'round';
  for (let t = 0; t < 5; t++) {
    const a = -Math.PI / 2 + rng.float(-1.3, 1.3);
    let x = cx + rng.float(-10, 10), y = cy + size * 0.32, ang = a;
    g.strokeStyle = 'rgba(70,58,46,0.95)';
    for (let s = 0; s < 6; s++) {
      const nx = x + Math.cos(ang) * size * 0.07, ny = y + Math.sin(ang) * size * 0.07;
      g.lineWidth = Math.max(0.8, 2.2 - s * 0.3);
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      x = nx; y = ny; ang += rng.float(-0.35, 0.35);
      tips.push([x, y, ang]);
    }
  }
  for (let i = 0; i < leaves; i++) {
    // Leaves gather along the twigs, a few stray toward the rim of the spray.
    const [tx, ty, ta] = rng.pick(tips);
    const r = Math.sqrt(rng.float()) * size * 0.1;
    const pa = rng.float(0, Math.PI * 2);
    const x = tx + Math.cos(pa) * r, y = ty + Math.sin(pa) * r;
    if (Math.hypot(x - cx, y - cy) > size * spread) continue;
    const len = rng.float(leafLen[0], leafLen[1]) * size / 256, wid = len * rng.float(0.55, 0.72);
    const rot = ta + rng.float(-1.6, 1.6) + Math.PI / 2;
    // Leaves deep in the spray sit in each other's shade; those at its rim catch the light.
    const rim = Math.min(1, Math.hypot(x - cx, y - cy) / (size * spread));
    const light = rng.float(0.45, 0.9) * (0.72 + 0.36 * rim);
    const warm = rng.float(-1, 1);
    const tone = (k) => `rgb(${[150 + 90 * light + 12 * warm, 160 + 90 * light, 112 + 66 * light - 10 * warm].map((v) => Math.round(Math.min(255, v * k))).join(',')})`;
    // Some leaves are seen half edge-on.
    const w2 = wid * (rng.chance(0.25) ? rng.float(0.35, 0.7) : 1);
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    // Ovate-triangular birch leaf with a drawn-out tip. No outline: the blade is
    // shaded instead, folded a little along the midrib (one half catches more
    // light) and darker toward its edges and base.
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(w2 * 0.75, -len * 0.08, w2 * 0.62, -len * 0.62, 0, -len);
    g.bezierCurveTo(-w2 * 0.62, -len * 0.62, -w2 * 0.75, -len * 0.08, 0, 0);
    const across = g.createLinearGradient(-w2 * 0.6, 0, w2 * 0.6, 0);
    const lit = rng.chance(0.5) ? 1 : -1;
    across.addColorStop(0, tone(lit > 0 ? 0.84 : 0.76));
    across.addColorStop(0.47, tone(lit > 0 ? 1.04 : 0.95));
    across.addColorStop(0.53, tone(lit > 0 ? 0.95 : 1.04));
    across.addColorStop(1, tone(lit > 0 ? 0.76 : 0.84));
    g.fillStyle = across;
    g.fill();
    const along = g.createLinearGradient(0, 0, 0, -len);
    along.addColorStop(0, 'rgba(30,40,20,0.22)');
    along.addColorStop(0.35, 'rgba(30,40,20,0)');
    along.addColorStop(1, 'rgba(255,255,220,0.06)');
    g.fillStyle = along;
    g.fill();
    // Faint midrib and a few side veins.
    g.lineWidth = 0.5;
    g.strokeStyle = 'rgba(255,255,225,0.13)';
    g.beginPath(); g.moveTo(0, -len * 0.04); g.lineTo(0, -len * 0.85);
    for (let v = 0.22; v < 0.75; v += 0.17) { g.moveTo(0, -len * v); g.lineTo(w2 * 0.32, -len * (v + 0.1)); g.moveTo(0, -len * v); g.lineTo(-w2 * 0.32, -len * (v + 0.1)); }
    g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------- bark
/**
 * Conifer bark: irregular, flat-topped plates (a tileable Voronoi field
 * stretched up the trunk) split by deep, dark furrows with a rust-brown inner
 * bark showing in them, flaking a little at the edges, with patches of pale
 * lichen. Neutral-ish so the instance colour can warm it.
 */
export function makeSpruceBark(seed = 3) {
  const w = 256, h = 512;
  const n = new ValueNoise(seed, 16), m = new ValueNoise(seed + 1, 32);
  const rng = new Rng(seed + 2);
  // Plates: feature points on a jittered 9 x 11 grid (wrapping), cells about twice as tall as wide.
  const GX = 9, GY = 11, pts = [];
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) pts.push([(i + 0.15 + 0.7 * rng.float()) / GX, (j + 0.15 + 0.7 * rng.float()) / GY, rng.float()]);
  const { c, g } = canvas(w, h);
  const img = g.createImageData(w, h);
  const H = new Float32Array(w * h);
  const sx = GX, sy = GY * 0.55; // anisotropy: distances across the trunk count more
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const wu = u + n.fbm(u * 16, v * 16, 3) * 0.012, wv = v + n.fbm(u * 16 + 7, v * 16 + 3, 3) * 0.02;
      const ci = Math.floor(wu * GX), cj = Math.floor(wv * GY);
      let d1 = 9, d2 = 9, tone = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = ((ci + di) % GX + GX) % GX, jj = ((cj + dj) % GY + GY) % GY;
        const pt = pts[jj * GX + ii];
        let dx = pt[0] - wu, dy = pt[1] - wv;
        dx -= Math.round(dx); dy -= Math.round(dy); // the tile wraps
        const d = Math.hypot(dx * sx, dy * sy);
        if (d < d1) { d2 = d1; d1 = d; tone = pt[2]; } else if (d < d2) d2 = d;
      }
      const edge = d2 - d1; // 0 on a furrow
      const flake = m.fbm(u * 32, v * 32, 3) * 0.5 + 0.5;
      const plate = smooth(0.02, 0.16, edge + (flake - 0.5) * 0.05);
      const hgt = plate * (0.72 + 0.28 * smooth(0.0, 0.5, edge)) * (0.85 + 0.15 * flake);
      H[y * w + x] = hgt;
      // Plates grey-brown and weathered; the furrows dark with rust-brown inner bark on their walls.
      const t = 0.85 + 0.3 * tone;
      let r = (0.3 + 0.12 * flake) * t, gg = (0.265 + 0.1 * flake) * t, b = (0.235 + 0.08 * flake) * t;
      const wall = smooth(0.0, 0.05, edge) * (1 - smooth(0.05, 0.14, edge));
      r = r * plate + (0.075 + 0.2 * wall) * (1 - plate); gg = gg * plate + (0.055 + 0.1 * wall) * (1 - plate); b = b * plate + (0.045 + 0.06 * wall) * (1 - plate);
      const lichen = smooth(0.66, 0.82, n.fbm(u * 16 + 30, v * 16 + 7, 3) * 0.5 + 0.5) * plate;
      r += (0.5 - r) * lichen * 0.3; gg += (0.55 - gg) * lichen * 0.36; b += (0.45 - b) * lichen * 0.25;
      const k = (y * w + x) * 4;
      img.data[k] = Math.min(255, r * 1.5 * 255); img.data[k + 1] = Math.min(255, gg * 1.5 * 255); img.data[k + 2] = Math.min(255, b * 1.5 * 255); img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return { map: finishTiled(new THREE.CanvasTexture(c)), normalMap: normalFromHeight(H, w, h, 2.2) };
}

/** Birch: chalk-white bark with dark horizontal lenticels, black scars and a few peeling strips. */
export function makeBirchBark(seed = 5) {
  const w = 256, h = 512;
  const rng = new Rng(seed);
  const n = new ValueNoise(seed + 3, 16);
  const { c, g } = canvas(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const mott = n.fbm(u * 16, v * 16 * 0.5, 3) * 0.5 + 0.5;
      const L = 0.82 + 0.14 * mott;
      const k = (y * w + x) * 4;
      img.data[k] = L * 248; img.data[k + 1] = L * 244; img.data[k + 2] = L * 234; img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // Peeling strips: faintly warm, horizontal.
  for (let i = 0; i < 14; i++) {
    const x = rng.float(0, w), y = rng.float(0, h), len = rng.float(20, 70), th = rng.float(2, 6);
    wrapped(w, h, x, y, (px, py) => { g.fillStyle = 'rgba(214,170,140,0.35)'; g.fillRect(px, py, len, th); });
  }
  // Lenticels: short dark dashes running around the trunk.
  for (let i = 0; i < 420; i++) {
    const x = rng.float(0, w), y = rng.float(0, h), len = rng.float(6, 34), th = rng.float(0.8, 2.6);
    const d = Math.round(rng.float(40, 110));
    wrapped(w, h, x, y, (px, py) => {
      g.fillStyle = `rgba(${d},${d - 4},${d - 8},${rng.float(0.55, 0.9).toFixed(2)})`;
      g.beginPath(); g.ellipse(px, py, len / 2, th / 2, 0, 0, Math.PI * 2); g.fill();
    });
  }
  // Black scars and knots where old branches fell away.
  for (let i = 0; i < 7; i++) {
    const x = rng.float(0, w), y = rng.float(0, h), rx = rng.float(8, 26), ry = rng.float(5, 16);
    wrapped(w, h, x, y, (px, py) => {
      g.fillStyle = 'rgba(28,26,24,0.85)';
      g.beginPath(); g.moveTo(px - rx, py); g.quadraticCurveTo(px, py - ry, px + rx, py); g.quadraticCurveTo(px, py + ry * 0.6, px - rx, py); g.fill();
    });
  }
  const data = g.getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) H[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / (3 * 255);
  return { map: finishTiled(new THREE.CanvasTexture(c)), normalMap: normalFromHeight(H, w, h, 1.2) };
}

// ------------------------------------------------------------------- lawn
/**
 * Close-cropped meadow seen from above: thousands of short blades over dark
 * thatch. The terrain shader multiplies it, normalised by its mean, over the
 * vertex palette so the meadow keeps its broad colours but gains real texture.
 */
export function makeLawnTexture(seed = 17) {
  const size = 512;
  const rng = new Rng(seed);
  const n = new ValueNoise(seed + 1, 16);
  const { c, g } = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = n.fbm(x / size * 16, y / size * 16, 3) * 0.5 + 0.5;
      const k = (y * size + x) * 4;
      img.data[k] = 52 + 30 * t; img.data[k + 1] = 60 + 26 * t; img.data[k + 2] = 30 + 12 * t; img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let i = 0; i < 16000; i++) {
    const x = rng.float(0, size), y = rng.float(0, size);
    const len = rng.float(3, 11), a = rng.float(0, Math.PI * 2);
    const dry = rng.chance(0.12);
    const L = rng.float(0.55, 1.05);
    const r = (dry ? 150 : 88) * L, gg = (dry ? 150 : 138) * L, b = (dry ? 82 : 52) * L;
    const ex = Math.cos(a) * len, ey = Math.sin(a) * len;
    g.strokeStyle = `rgba(${r | 0},${gg | 0},${b | 0},0.9)`;
    g.lineWidth = rng.float(0.8, 1.7);
    wrapped(size, size, x, y, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + ex, py + ey); g.stroke(); });
  }
  const data = g.getImageData(0, 0, size, size).data;
  const mean = [0, 0, 0];
  for (let i = 0; i < size * size; i++) for (let k = 0; k < 3; k++) mean[k] += data[i * 4 + k];
  const t = finishTiled(new THREE.CanvasTexture(c));
  // Mean in linear space, so the shader can normalise the texture to keep the palette's brightness.
  t.userData.mean = new THREE.Color().setRGB(mean[0] / size / size / 255, mean[1] / size / size / 255, mean[2] / size / size / 255, THREE.SRGBColorSpace);
  return t;
}

// ------------------------------------------------------------- spruce boughs
/**
 * One spruce bough seen from above, mapped across each lobe of a whorl: u runs
 * across the bough (0.5 = its axis), v from the trunk (0) to the tip (1). Near
 * the trunk the needles close into a solid mat; further out the bough breaks
 * into fringed side shoots, so the whorl's rim reads as needles, not a cut edge.
 */
export function makeNeedleTexture(seed = 29) {
  const size = 256;
  const rng = new Rng(seed);
  const { c, g } = canvas(size, size);
  g.clearRect(0, 0, size, size);
  // Canvas y = 0 is the bough tip (v = 1); y = size is the trunk (v = 0).
  // A solid needle mat whose edge runs from each side (v = 0.58) up to the tip;
  // the lobe's rim edge in the crown geometry is mapped onto that line.
  const edge = (u) => size * (0.42 * Math.abs(u - 0.5) * 2 + 0.04); // canvas y of the mat's edge at u
  g.fillStyle = 'rgb(176,186,166)';
  g.beginPath();
  g.moveTo(0, size);
  for (let i = 0; i <= 32; i++) { const u = i / 32; g.lineTo(u * size, edge(u) + size * 0.06); }
  g.lineTo(size, size);
  g.fill();
  g.lineCap = 'round';
  const needle = (x, y, ang, len, light) => {
    const L = Math.round(140 + 112 * light);
    g.strokeStyle = `rgba(${L - 10},${L},${L - 20},0.95)`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); g.stroke();
  };
  // Needle texture over the mat.
  for (let i = 0; i < 2600; i++) {
    const u = rng.float(0, 1), y = rng.float(edge(u) + size * 0.06, size);
    const t = 1 - y / size;
    g.lineWidth = rng.float(1, 1.6);
    needle(u * size, y, -Math.PI / 2 + rng.float(-1.2, 1.2), rng.float(4, 8), rng.float(0.2, 0.75) + t * 0.2);
  }
  // Fringe: side shoots poking out past the mat's edge, lighter at their tips (new growth).
  for (let i = 0; i < 70; i++) {
    const u = rng.float(0.02, 0.98), y0 = edge(u) + size * rng.float(0.06, 0.12);
    const side = u < 0.5 ? -1 : 1;
    const ang = -Math.PI / 2 + side * rng.float(0.5, 0.95);
    const reach = rng.float(14, 26);
    const ex = u * size + Math.cos(ang) * reach, ey = y0 + Math.sin(ang) * reach;
    const n = Math.round(reach / 2.4);
    g.lineWidth = rng.float(1.1, 1.6);
    for (let k = 0; k <= n; k++) {
      const f = k / n, px = u * size + (ex - u * size) * f, py = y0 + (ey - y0) * f;
      const len = rng.float(4, 7) * (1 - f * 0.3);
      needle(px, py, ang - 0.85, len, 0.45 + f * 0.5);
      needle(px, py, ang + 0.85, len, 0.45 + f * 0.5);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * A whole spruce branch seen from above, on a transparent card: u across
 * (0.5 = the branch axis), v from the trunk (0) to the tip (1). A gently
 * curving main shoot carries alternate side shoots angled toward the tip; every
 * shoot is clothed in short needles all round, dark and dense on the old wood,
 * pale and fresh at the tips. Near-neutral greens, so each tree's instance
 * colour sets the hue.
 */
export function makeSpruceBranchTexture(seed = 37) {
  const w = 256, h = 512;
  const rng = new Rng(seed);
  const { c, g } = canvas(w, h);
  g.clearRect(0, 0, w, h);
  g.lineCap = 'round';
  // Canvas y = h is the trunk end (v = 0), y = 0 the tip (v = 1).
  const axisX = (t) => w / 2 + Math.sin(t * 2.6 + 0.4) * 7;
  const needle = (x, y, ang, len, light, width) => {
    const L = Math.round(112 + 104 * Math.min(1, light));
    g.strokeStyle = `rgba(${L - 14},${L},${L - 26},0.97)`;
    g.lineWidth = width;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); g.stroke();
  };
  // Needles along a shoot from (x0, y0) toward angle a over length L; t0 is how far out the shoot starts.
  const shoot = (x0, y0, a, L, t0, density) => {
    const n = Math.max(3, Math.round((L / 2.2) * density));
    for (let k = 0; k <= n; k++) {
      const f = k / n, px = x0 + Math.cos(a) * L * f, py = y0 + Math.sin(a) * L * f;
      const age = 1 - Math.min(1, t0 + f * 0.6); // old wood near the trunk
      const fresh = Math.pow(f, 2.5) * (0.4 + 0.6 * t0);
      for (const side of [-1, 1]) {
        const na = a + side * rng.float(0.5, 1.05);
        needle(px, py, na, rng.float(4.5, 8) * (1 - f * 0.25), 0.18 + 0.32 * (1 - age) + fresh * 0.55 + rng.float(-0.06, 0.06), rng.float(1.1, 1.7));
      }
      if (rng.chance(0.5)) needle(px, py, a + rng.float(-0.3, 0.3), rng.float(3, 6), 0.3 + fresh * 0.5, 1.3);
    }
  };
  // Main shoot with its needles.
  const steps = 60;
  for (let s = 0; s < steps; s++) {
    const t = s / steps, t1 = (s + 1) / steps;
    g.strokeStyle = 'rgba(78,64,48,0.95)';
    g.lineWidth = 3.2 - t * 2.2;
    g.beginPath(); g.moveTo(axisX(t), h * (1 - t)); g.lineTo(axisX(t1), h * (1 - t1)); g.stroke();
  }
  // Side shoots: alternate, longest a third of the way out, angled toward the tip.
  for (let k = 0; k < 26; k++) {
    const t = 0.06 + (k / 25) * 0.9;
    const side = k % 2 ? 1 : -1;
    const x0 = axisX(t), y0 = h * (1 - t);
    const L = (Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.85 + 0.15) * w * 0.4 * rng.float(0.8, 1.1);
    const a = -Math.PI / 2 + side * rng.float(0.75, 1.05);
    g.strokeStyle = 'rgba(86,70,52,0.9)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * L, y0 + Math.sin(a) * L); g.stroke();
    shoot(x0, y0, a, L, t, 1);
    // A pair of small secondary shoots off the longer ones.
    if (L > w * 0.18) for (const f of [0.4, 0.7]) {
      const sx = x0 + Math.cos(a) * L * f, sy = y0 + Math.sin(a) * L * f;
      shoot(sx, sy, a - side * 0.65, L * 0.32, t, 0.9);
    }
  }
  shoot(axisX(0.02), h * 0.98, -Math.PI / 2, h * 0.96, 0, 1.2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------- logs
/** Peeled log (the cabin walls): honey-brown wood with long grain lines, darker weathering streaks and a few knots. v runs along the log. */
export function makeLogWood(seed = 41) {
  const w = 256, h = 512;
  const rng = new Rng(seed);
  const n = new ValueNoise(seed + 1, 16);
  const { c, g } = canvas(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const warp = n.fbm(u * 16, v * 2, 3) * 0.6;
      const grain = Math.sin((u * 24 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const fine = n.fbm(u * 16 * 4 % 16 + 3, v * 16, 2) * 0.5 + 0.5;
      const weather = n.fbm(u * 4 + 7, v * 3 + 1, 3) * 0.5 + 0.5;
      const L = (0.78 + 0.16 * Math.pow(grain, 3) + 0.08 * fine) * (0.82 + 0.3 * weather);
      const k = (y * w + x) * 4;
      const grey = Math.min(1, Math.max(0, (weather - 0.55) * 2.2)); // sun-bleached stretches
      img.data[k] = Math.min(255, (196 - 30 * grey) * L); img.data[k + 1] = Math.min(255, (156 - 8 * grey) * L); img.data[k + 2] = Math.min(255, (112 + 14 * grey) * L); img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 5; i++) {
    const x = rng.float(0, w), y = rng.float(0, h), r = rng.float(5, 11);
    wrapped(w, h, x, y, (px, py) => {
      for (let k = 3; k >= 1; k--) {
        g.fillStyle = `rgba(${90 - k * 12},${52 - k * 8},${28 - k * 4},${0.18 + 0.2 * (3 - k)})`;
        g.beginPath(); g.ellipse(px, py, r * (0.6 + k * 0.5), r * (1.2 + k * 1.1), 0, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgba(48,26,14,0.95)';
      g.beginPath(); g.ellipse(px, py, r * 0.55, r * 0.8, 0, 0, Math.PI * 2); g.fill();
    });
  }
  // Seasoning checks: thin dark cracks running along the log.
  g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x = rng.float(0, w), y = rng.float(0, h), len = rng.float(40, 160);
    g.strokeStyle = 'rgba(52,30,16,0.6)'; g.lineWidth = rng.float(0.8, 1.6);
    wrapped(w, h, x, y, (px, py) => { g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + rng.float(-4, 4), py + len / 2, px + rng.float(-3, 3), py + len); g.stroke(); });
  }
  const data = g.getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) H[i] = data[i * 4 + 1] / 255;
  return { map: finishTiled(new THREE.CanvasTexture(c)), normalMap: normalFromHeight(H, w, h, 1.4) };
}

/** Cut log end on a cylinder cap (uv centre 0.5, 0.5): growth rings, radial checks and a band of bark at the rim. */
export function makeEndGrain(seed = 43) {
  const size = 256;
  const rng = new Rng(seed);
  const n = new ValueNoise(seed + 2, 16);
  const { c, g } = canvas(size, size);
  const img = g.createImageData(size, size);
  const cracks = Array.from({ length: rng.int(2, 5) }, () => [rng.float(0, Math.PI * 2), rng.float(0.25, 0.9)]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x / size - 0.5, dy = y / size - 0.5;
      const r = Math.hypot(dx, dy) * 2, a = Math.atan2(dy, dx);
      const wob = n.fbm(Math.cos(a) * 2 + 8, Math.sin(a) * 2 + 8, 3) * 0.05 + n.fbm(x / size * 16, y / size * 16, 2) * 0.012;
      const ring = Math.pow(Math.sin((r + wob) * 26 * Math.PI) * 0.5 + 0.5, 6);
      let R = 196, G = 160, B = 118;
      const late = 1 - 0.32 * ring - 0.1 * r;
      R *= late; G *= late; B *= late;
      for (const [ca, cl] of cracks) {
        const da = Math.abs(((a - ca + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (r < cl && da * r < 0.012 + 0.004 * r) { R *= 0.35; G *= 0.3; B *= 0.28; }
      }
      if (r > 0.86) { const k = Math.min(1, (r - 0.86) / 0.05); R += (78 - R) * k; G += (58 - G) * k; B += (42 - B) * k; }
      const o = (y * size + x) * 4;
      img.data[o] = R; img.data[o + 1] = G; img.data[o + 2] = B; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------- fern
/**
 * One fern frond on a transparent card: u across, v from the base (0) to the
 * tip (1). A curving rachis carries paired pinnae, longest a third of the way
 * up, each made of rounded lobes that shrink toward its tip. Neutral greens
 * so the instance colour sets the hue.
 */
export function makeFernTexture(seed = 61) {
  const w = 128, h = 512;
  const rng = new Rng(seed);
  const { c, g } = canvas(w, h);
  g.clearRect(0, 0, w, h);
  g.lineCap = 'round';
  const axisX = (t) => w / 2 + Math.sin(t * 2.2) * 4; // a slight curve along the frond
  for (let i = 0; i < 30; i++) {
    const t = 0.05 + (i / 29) * 0.92;
    const y = h * (1 - t), x0 = axisX(t);
    const len = (Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.75) * (1 - 0.3 * t) * 56 + 3) * rng.float(0.9, 1.05);
    for (const side of [-1, 1]) {
      const ang = -Math.PI / 2 + side * (1.05 + rng.float(-0.06, 0.06)); // angled up toward the tip
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const yoff = side > 0 ? 3 : 0; // alternate slightly
      const n = Math.max(2, Math.round(len / 4.2));
      for (let k = 0; k < n; k++) {
        const f = k / n;
        const px = x0 + dx * len * f, py = y + yoff + dy * len * f;
        const r = 4.6 * (1 - f * 0.65) * (0.55 + 0.45 * Math.min(1, t * 4));
        const L = rng.float(0.55, 0.85) + t * 0.15 + f * 0.1;
        g.fillStyle = `rgb(${Math.round(150 + 80 * L)},${Math.round(175 + 75 * L)},${Math.round(130 + 60 * L)})`;
        g.beginPath(); g.ellipse(px - dy * r * 0.35 * side, py + dx * r * 0.35 * side, r, r * 0.75, ang, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgba(110,130,90,0.9)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x0, y + yoff); g.lineTo(x0 + dx * len * 0.9, y + yoff + dy * len * 0.9); g.stroke();
    }
  }
  g.strokeStyle = 'rgb(120,140,95)';
  for (let y = h; y > 4; y -= 8) {
    const t = 1 - y / h;
    g.lineWidth = 2.4 - t * 1.6;
    g.beginPath(); g.moveTo(axisX(t), y); g.lineTo(axisX(t + 8 / h), y - 8); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
