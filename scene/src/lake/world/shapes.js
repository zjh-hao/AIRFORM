// 镜湖 shape helpers for organic and boat forms: a loft that sweeps
// elliptical cross-sections along a path (animal bodies, limbs, fish), a
// tapered tube along a curve (antlers, handles), and a small-boat hull.
import * as THREE from 'three';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Smooth tube through rings: [{ p: [x, y, z], w, h }]. Each ring is an ellipse
 * with half-size h along its "up" axis (perpendicular to the path, in the
 * plane spanned by the path and `up0`) and w along the side axis. Ends are
 * closed with rounded tips. color(i, theta, pos) gives each vertex a colour;
 * theta 0 is the up side, PI the opposite side.
 */
export function loft(rings, { segs = 16, side = [0, 0, 1], color = null, caps = true, smooth = 1, fur = 1 } = {}) {
  // smooth > 1: pass the rings through a Catmull-Rom spline first, so a few
  // authored sections give a smooth silhouette. color() then sees the ring's
  // fractional index in the authored list (1.5 = halfway between rings 1 and 2).
  if (smooth > 1) rings = smoothRings(rings, smooth);
  const S = new THREE.Vector3(...side).normalize();
  // furDir: the way hair or feathers lie (along the path, scaled by fur; 0 = bare).
  const P = [], C = [], I = [], F = [];
  const pts = rings.map((r) => new THREE.Vector3(...r.p));
  const tan = (i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    return b.clone().sub(a).normalize();
  };
  const up = new THREE.Vector3(), lat = new THREE.Vector3(), v = new THREE.Vector3();
  rings.forEach((r, i) => {
    const t = tan(i);
    up.crossVectors(S, t);
    if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
    up.normalize();
    lat.crossVectors(t, up).normalize();
    for (let j = 0; j < segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      v.copy(pts[i]).addScaledVector(up, Math.cos(th) * r.h).addScaledVector(lat, Math.sin(th) * r.w);
      P.push(v.x, v.y, v.z);
      C.push(...(color ? color(r.src ?? i, th, v) : [1, 1, 1]));
      F.push(t.x * fur, t.y * fur, t.z * fur);
    }
  });
  const n = rings.length;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j, b = i * segs + ((j + 1) % segs), c = (i + 1) * segs + j, d = (i + 1) * segs + ((j + 1) % segs);
      I.push(a, b, c, b, d, c);
    }
  }
  if (caps) {
    for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
      const t = tan(i), r = rings[i];
      const tip = pts[i].clone().addScaledVector(t, dir * Math.min(r.w, r.h) * 0.7);
      const k = P.length / 3;
      P.push(tip.x, tip.y, tip.z);
      C.push(...(color ? color(r.src ?? i, Math.PI / 2, tip) : [1, 1, 1]));
      F.push(t.x * fur, t.y * fur, t.z * fur);
      for (let j = 0; j < segs; j++) {
        const a = i * segs + j, b = i * segs + ((j + 1) % segs);
        if (dir < 0) I.push(a, k, b); else I.push(a, b, k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('furDir', new THREE.Float32BufferAttribute(F, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/**
 * Resample loft rings along a Catmull-Rom spline through their centres (sizes
 * interpolated the same way), `per` rings for every authored span. Each ring
 * keeps `src`, its fractional index in the authored list.
 */
export function smoothRings(rings, per = 3) {
  const n = rings.length, out = [];
  const get = (i) => rings[Math.max(0, Math.min(n - 1, i))];
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < n - 1; i++) {
    const a = get(i - 1), b = get(i), c = get(i + 1), d = get(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push({
        p: [0, 1, 2].map((j) => cr(a.p[j], b.p[j], c.p[j], d.p[j], t)),
        h: Math.max(0.002, cr(a.h, b.h, c.h, d.h, t)),
        w: Math.max(0.002, cr(a.w, b.w, c.w, d.w, t)),
        src: i + t,
      });
    }
  }
  out.push({ ...rings[n - 1], src: n - 1 });
  return out;
}

/** Tube along a curve, its radius tapering from r0 to r1; vertex colours from colorAt(t). */
export function taperTube(points, r0, r1, { segs = 20, radial = 8, colorAt = () => [1, 1, 1] } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = g.attributes.position, mid = new THREE.Vector3(), c = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, r = r0 + (r1 - r0) * t;
    curve.getPointAt(t, mid);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.setXYZ(k, mid.x + (p.getX(k) - mid.x) * r, mid.y + (p.getY(k) - mid.y) * r, mid.z + (p.getZ(k) - mid.z) * r);
      c.push(...colorAt(t));
    }
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  // A small round cap at the thin end.
  const end = curve.getPointAt(1), cap = new THREE.SphereGeometry(r1 * 1.02, radial, 4);
  cap.deleteAttribute('uv');
  cap.translate(end.x, end.y, end.z);
  const cc = [];
  for (let i = 0; i < cap.attributes.position.count; i++) cc.push(...colorAt(1));
  cap.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
  return [g, cap];
}

/**
 * Open small-boat hull, upright, length along x (u = 0 stern, 1 bow), y up
 * from the keel. beam/depth in metres; transom (0..1) widens the stern into a
 * flat transom; sheer lifts the gunwale toward the ends; rocker lifts the keel.
 * uv: x = along the hull, y = around the half-section (0 one gunwale, 1 the other).
 */
export function hullGeometry({ length = 4.6, beam = 0.88, depth = 0.36, transom = 0, sheer = 0.12, rocker = 0.04, nu = 40, nv = 18 } = {}) {
  const P = [], U = [], I = [];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, e = Math.abs(2 * u - 1);
    const stern = u < 0.5;
    const shape = stern && transom > 0 ? Math.max(transom, Math.pow(Math.max(0, 1 - Math.pow(e, 2.4)), 0.55)) : Math.pow(Math.max(0, 1 - Math.pow(e, 2.4)), 0.55);
    const halfBeam = (beam / 2) * shape;
    const gunwale = depth + sheer * Math.pow(e, 2.5);
    const keel = rocker * e * e + (stern && transom > 0 ? sm(0.75, 1, e) * depth * 0.25 : 0);
    const x = (u - 0.5) * length;
    for (let j = 0; j <= nv; j++) {
      const v = (j / nv) * Math.PI;
      const sv = Math.sin(v), cv = Math.cos(v);
      const z = halfBeam * Math.sign(cv) * Math.pow(Math.abs(cv), 0.75);
      const y = keel + (gunwale - keel) * (1 - Math.pow(sv, 0.7));
      P.push(x, y, z);
      U.push(u, j / nv);
    }
  }
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + 1, c = a + nv + 1, d = c + 1;
      I.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  /** Gunwale line on one side (side = +1 / -1) as points, for rails. */
  const gunwaleLine = (sideSign, steps = 24) => {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const u = 0.01 + (i / steps) * 0.98, e = Math.abs(2 * u - 1);
      const stern = u < 0.5;
      const shape = stern && transom > 0 ? Math.max(transom, Math.pow(Math.max(0, 1 - Math.pow(e, 2.4)), 0.55)) : Math.pow(Math.max(0, 1 - Math.pow(e, 2.4)), 0.55);
      out.push([(u - 0.5) * length, depth + sheer * Math.pow(e, 2.5), sideSign * (beam / 2) * shape]);
    }
    return out;
  };
  return { geometry: g, gunwaleLine };
}

export { sm };
