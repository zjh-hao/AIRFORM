// South China University of Technology
// December 12, 2026 20:33 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TAU = Math.PI * 2;
export const point = (x,y,z) => new T.Vector3(x,y,z);

// The town shares its palette ramp and blossom maps with summoned objects.
export function modelStyle({ style = 'town', gradientMap = null, sakura } = {}) {
  const lake = style === 'lake';
  return {
    lake, sakura,
    finish(color, { roughness = 0.56, metalness = 0, ...options } = {}) {
      return lake
        ? new T.MeshStandardMaterial({ color, roughness, metalness, ...options })
        : new T.MeshToonMaterial({ color, gradientMap, ...options });
    },
  };
}

export function part(parent, geometry, material, layer = 0) {
  const mesh = new T.Mesh(geometry, material);
  mesh.layers.set(layer);
  mesh.castShadow = layer === 0 && !material.transparent;
  mesh.receiveShadow = !material.transparent;
  parent.add(mesh);
  return mesh;
}

// Decorative meshes follow the held model but never enlarge its hit area.
export function accent(parent, pieces, intensity) {
  const mesh = part(parent, join(pieces), new T.MeshBasicMaterial({
    transparent:true, depthWrite:false, fog:false, vertexColors:true,
  }), 1);
  mesh.material.color.multiplyScalar(intensity);
  mesh.raycast = () => {};
  mesh.visible = false;
  return mesh;
}

// Batch fixed details by finish. The component geometries are consumed here.
export function join(pieces) {
  if (pieces.length === 1) return pieces[0];
  const indexed = pieces.every(g => g.index);
  const ready = pieces.map(g => {
    if (indexed || !g.index) return g;
    const unpacked = g.toNonIndexed();
    g.dispose();
    return unpacked;
  });
  const merged = mergeGeometries(ready);
  for (const g of ready) g.dispose();
  return merged;
}

export function tint(g, color) {
  const c = new T.Color(color), n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  return g.setAttribute('color', new T.BufferAttribute(colors, 3));
}

export function patch(columns, rows, sample) {
  const positions = [], uv = [], indices = [], colors = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const u = i / columns, v = j / rows;
      const [x,y,z,c] = sample(u, v);
      positions.push(x,y,z);
      uv.push(u,v);
      if (c) colors.push(c.r,c.g,c.b);
      if (i === 0 || j === 0) continue;
      const d = j * (columns+1) + i, a = d-columns-2;
      indices.push(a,a+1,d, a,d,d-1);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  if (colors.length) g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function turn(profile, steps = 32) {
  return new T.LatheGeometry(profile.map(([r,y]) => new T.Vector2(r,y)), steps);
}

export function strand(points, radius, segments = 12, sides = 6, closed = false) {
  const curve = new T.CatmullRomCurve3(points, closed);
  const g = new T.TubeGeometry(curve, segments, radius, sides, closed);
  if (!closed) {
    // Cap each end with a fan. The last point of a ring repeats the first.
    const indices = Array.from(g.index.array), end = segments*(sides+1);
    for (let j=1; j<sides-1; j++) indices.push(0,j,j+1, end,end+j+1,end+j);
    g.setIndex(indices);
  }
  return g;
}

export function bead(x,y,z,rx,ry = rx,rz = rx, segments = 10) {
  return new T.SphereGeometry(1,segments,Math.max(5,segments >> 1)).scale(rx,ry,rz).translate(x,y,z);
}

export function ring(r, width, y, steps = 48) {
  return new T.TorusGeometry(r, width, 6, steps).rotateX(Math.PI/2).translate(0,y,0);
}
