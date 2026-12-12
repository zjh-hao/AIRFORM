// 镜湖 layout contract shared by props, physics and the bootstrap.
// Units: metres. Water level is y = 0, the lake is centred on the origin.
// +Z is south, -Z is north. Player yaw 0 looks north, yaw 180 looks south.

export const WATER_Y = 0;

/** Mean shoreline radius before the coves and points are added. */
export const LAKE_R = 57;

/** Invisible wall that keeps walkers on the bank. Placed where the bank is just dry. */
export const SHORE = { dryHeight: 0.06, depth: 0.5, segments: 360, rMin: 44, rMax: 72 };

/** Pier runs north from the south bank into the lake, ending in a wider deck. */
export const PIER = { w: 2.6, zLand: 61.5, zDeck: 42.5, top: 0.82, railFrom: 59.2 };
export const DECK = { x0: -2.8, x1: 2.8, z0: 37.4, z1: 42.5 };
export const RAIL = { h: 0.98, t: 0.14 };

/** Log cabin on the bank south-west of the pier, its porch facing the lake. */
export const CABIN = { x: -11.5, z: 69.5, w: 5.4, d: 4.2, porch: 1.7 };
CABIN.rotY = Math.atan2(-CABIN.x, -CABIN.z);

/**
 * Small islet with a few pines, framed by the view from the pier: a low knoll
 * of glacial till on a granite bed, elongated along the shore (len x wid
 * half-axes, the long one at angle `axis` from +X toward +Z), its top about
 * `top` metres above the water. r is a rough radius for placement.
 */
export const ISLAND = { x: -13, z: -31.5, r: 6.2, len: 7.6, wid: 5.0, axis: -0.39, top: 1.9 };

/** Normalised distance from the islet's centre: 1 on its lobed shoreline, 0 in the middle. */
export function islandDist(x, z) {
  const dx = x - ISLAND.x, dz = z - ISLAND.z;
  const c = Math.cos(ISLAND.axis), s = Math.sin(ISLAND.axis);
  const u = (dx * c + dz * s) / ISLAND.len, v = (-dx * s + dz * c) / ISLAND.wid;
  const th = Math.atan2(v, u);
  const lobes = 1 + 0.12 * Math.sin(3 * th + 1.3) + 0.08 * Math.sin(5 * th + 0.4) + 0.05 * Math.sin(2 * th + 2.1);
  return Math.hypot(u, v) / lobes;
}

/** World position of a point given in the islet's own frame (u along its length, v across). */
export function islandPoint(u, v) {
  const c = Math.cos(ISLAND.axis), s = Math.sin(ISLAND.axis);
  return [ISLAND.x + u * c - v * s, ISLAND.z + u * s + v * c];
}

/** Gravel path from the pier landing to the cabin steps. */
export const PATH = [[0, 61.2], [-1.6, 63.4], [-4.6, 64.9], [-8.2, 65.6], [-11.8, 65.4]];

/** Fire pit with log seats on the bank east of the pier. */
export const FIREPIT = { x: 8.2, z: 66.2 };

/** Start pose: on the pier, looking north across the water. */
export const SPAWN = { x: 0, z: 46.5, yaw: 0, pitch: 1.5 };

/** Player clamp (terrain extends much further; fog hides the rim). */
export const BOUNDS = { x0: -118, x1: 118, z0: -118, z1: 118 };

/** Default and night times of day for the lake's TimeCycle (0 midnight, 0.5 noon). */
export const TOD = { day: 0.36, night: 0.93 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Bays and headlands: a few low harmonics of the bearing. Bearing 0 points at +Z (the pier).
const LOBES = [[2, 3.1, 0.9], [3, 2.6, 2.3], [4, 1.4, 5.1], [5, 1.5, 4.0], [7, 0.9, 0.4], [11, 0.45, 5.3]];
const HOME = -0.08; // between the pier landing and the cabin, where the shoreline stays put

/** Metres the shoreline is pushed outward (bay) or inward (headland) along bearing theta = atan2(x, z). */
export function shoreWarp(theta) {
  let w = 0;
  for (const [f, a, p] of LOBES) w += a * Math.sin(f * theta + p);
  let d = Math.abs(theta - HOME);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return w * smooth(0.14, 0.5, d);
}

/** Approximate dry-shore radius along a bearing (the terrain's bowl crosses y = 0 near LAKE_R). */
export function shoreRadiusAt(theta) { return LAKE_R + shoreWarp(theta); }

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

/** Distance to the cabin path polyline. */
const pathX = PATH.map(p => p[0]), pathZ = PATH.map(p => p[1]);
const minX = Math.min(...pathX), maxX = Math.max(...pathX), minZ = Math.min(...pathZ), maxZ = Math.max(...pathZ);
export function pathDistance(x, z, limit = Infinity) {
  if (x < minX-limit || x > maxX+limit || z < minZ-limit || z > maxZ+limit) return limit;
  let d = limit;
  for (let i = 1; i < PATH.length; i++) {
    const a = PATH[i-1], b = PATH[i];
    d = Math.min(d, segDist(x, z, a[0], a[1], b[0], b[1]));
  }
  return d;
}

/** Areas kept clear of trees and wandering animals. */
export function keepClear(x, z) {
  if (Math.abs(x) < 5 && z > 52 && z < 70) return true;               // pier landing
  if (Math.hypot(x - CABIN.x, z - CABIN.z) < 8.5) return true;        // cabin plot
  if (pathDistance(x, z, 2.2) < 2.2) return true;                    // path between them
  if (Math.hypot(x - FIREPIT.x, z - FIREPIT.z) < 4.2) return true;    // fire pit and its seats
  return false;
}
