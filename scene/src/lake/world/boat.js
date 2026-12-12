// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Small wooden fishing boat — drifts slowly across the lake, rides the same
// wave field as the water mesh and ducks, and leaves a soft foam wake.
import * as THREE from 'three';
import { waveHeight } from '../sim/waves.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hullGeometry, taperTube } from './shapes.js';
import { plankMaterial } from './craft.js';

function wood(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.02, ...opts });
}

export function createFishingBoat() {
  const group = new THREE.Group();
  group.name = 'fishing-boat';

  const hullMat = wood(0x6b4a2f);
  const darkMat = wood(0x4a3322);
  const trimMat = wood(0x8a6a45);

  // AIRFORM: a planked rowboat with a transom stern instead of a capsule.
  // The keel sits about 15 cm under the water (the group rides 16 cm above it).
  const L = 3.3, depth = 0.55, keelY = -0.31;
  const shape = hullGeometry({ length: L, beam: 1.25, depth, transom: 0.72, sheer: 0.12, rocker: 0.06, nu: 44, nv: 20 });
  const hull = new THREE.Mesh(shape.geometry, plankMaterial({ strakes: 7, waterline: 0.15 }));
  hull.position.y = keelY;
  group.add(hull);
  // Transom: the flat stern board, traced from the hull's last section.
  {
    const p = shape.geometry.attributes.position, nv = 20, pts = [];
    for (let j = 0; j <= nv; j++) pts.push(new THREE.Vector2(p.getZ(j), p.getY(j)));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const P = [];
    for (const t of tris) for (const k of t) P.push(-L / 2, pts[k].y, pts[k].x);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    tg.computeVertexNormals();
    const transomBoard = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.6, side: THREE.DoubleSide }));
    transomBoard.position.y = keelY;
    group.add(transomBoard);
  }
  // Gunwale rails.
  const railParts = [];
  for (const side of [-1, 1]) {
    const [tube, cap] = taperTube(shape.gunwaleLine(side, 24).map(([x, y, z]) => [x, y + keelY + 0.01, z * 1.01]), 0.032, 0.028, { segs: 36, radial: 8 });
    railParts.push(tube.deleteAttribute('color'), cap.deleteAttribute('color'));
  }
  group.add(new THREE.Mesh(mergeGeometries(railParts), trimMat));

  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.03, 0.62), darkMat);
  floor.position.y = keelY + 0.14;
  group.add(floor);

  for (const [x, w] of [[-1.05, 0.98], [0.05, 1.1], [0.95, 0.92]]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, w), trimMat);
    bench.position.set(x, keelY + depth - 0.13, 0);
    group.add(bench);
  }

  // Little outboard motor clamped to the transom: rounded cowling, leg into the water.
  const metal = wood(0x2e3136, { roughness: 0.35, metalness: 0.4 });
  const cowl = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.16, 6, 14), metal);
  cowl.scale.set(1.25, 1, 0.95);
  cowl.position.set(-L / 2 - 0.16, keelY + depth + 0.22, 0);
  group.add(cowl);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.72, 10), wood(0x3a3f45, { roughness: 0.4, metalness: 0.4 }));
  shaft.position.set(-L / 2 - 0.14, keelY + 0.22, 0);
  group.add(shaft);
  const tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8), metal);
  tiller.rotation.z = Math.PI / 2 + 0.25;
  tiller.position.set(-L / 2 + 0.12, keelY + depth + 0.24, 0);
  group.add(tiller);
  const motor = cowl;

  // Fishing rod leaning over the bow.
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.02, 1.8, 8), darkMat);
  rod.position.set(1.05, 0.75, 0.2);
  rod.rotation.z = -0.95;
  rod.rotation.x = 0.15;
  group.add(rod);
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.05, 4), wood(0xd8e4ea, { roughness: 0.4 }));
  line.position.set(1.7, 0.25, 0.32);
  line.rotation.z = 0.18;
  group.add(line);

  // Warm lantern so the boat reads at dusk/night.
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 5), darkMat);
  pole.position.set(-0.55, 0.55, -0.4);
  group.add(pole);
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff9c3c, emissiveIntensity: 1.4, roughness: 0.4 })
  );
  lantern.position.set(-0.55, 0.95, -0.4);
  group.add(lantern);

  // Soft tapered wake trailing behind the stern (no hard rectangle edges).
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xe4f6ff,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  {
    const W = 256, H = 128, cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cg = cv.getContext('2d'), img = cg.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = 1 - x / (W - 1), v = Math.abs(y / (H - 1) - 0.5) * 2; // t: 0 at the stern, 1 far behind
      const arm = 0.1 + 0.85 * t;
      const foam = Math.exp(-(((v - arm) / (0.05 + 0.05 * t)) ** 2)) * Math.pow(1 - t, 1.1);
      const wash = Math.exp(-((v / (0.12 + 0.3 * t)) ** 2)) * Math.pow(1 - t, 2) * 0.7;
      const n = 0.75 + 0.25 * Math.sin(x * 0.9 + Math.sin(y * 0.7) * 3);
      const k = (y * W + x) * 4;
      cv && (img.data[k] = img.data[k + 1] = img.data[k + 2] = 255);
      img.data[k + 3] = Math.round(Math.min(1, (foam + wash) * n) * 255);
    }
    cg.putImageData(img, 0, 0);
    wakeMat.map = new THREE.CanvasTexture(cv);
  }
  const wakeGeo = new THREE.PlaneGeometry(3.2, 2.2);
  wakeGeo.rotateX(-Math.PI / 2);
  wakeGeo.translate(-1.6 - 1.6, 0, 0); // starts at the transom, trails 3.2 m behind
  const wake = new THREE.Mesh(wakeGeo, wakeMat);
  wake.position.y = 0.05;
  wake.renderOrder = 3;
  group.add(wake);

  group.traverse((o) => {
    if (o.isMesh && o !== wake) o.castShadow = true;
  });

  let angle = 0.7;

  return {
    group,
    update(dt, time, calmness, wind) {
      angle += dt * (0.032 + wind * 0.03);
      const r = 11.5 + Math.sin(time * 0.11) * 1.6;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const heading = angle + Math.PI / 2;
      const surface = waveHeight(x, z, time, calmness, wind);

      group.position.set(x, surface * 0.85 + 0.16 + Math.sin(time * 0.8) * 0.025, z);
      group.rotation.y = -heading;

      // Pitch/roll from the local wave slope so the hull rides swells honestly.
      const e = 1.2;
      const sx = (waveHeight(x + e, z, time, calmness, wind) - waveHeight(x - e, z, time, calmness, wind)) / (2 * e);
      const sz = (waveHeight(x, z + e, time, calmness, wind) - waveHeight(x, z - e, time, calmness, wind)) / (2 * e);
      group.rotation.x = THREE.MathUtils.clamp(sz * 0.5, -0.16, 0.16);
      group.rotation.z = THREE.MathUtils.clamp(-sx * 0.5, -0.16, 0.16);

      const pulse = 0.5 + 0.5 * Math.sin(time * 1.7);
      wake.scale.set(1 + pulse * 0.2 + wind * 0.35, 1, 1 + pulse * 0.12);
      wakeMat.opacity = 0.22 + wind * 0.2 + pulse * 0.08;
    }
  };
}
