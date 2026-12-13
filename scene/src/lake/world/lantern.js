// The pier and porch share the same cast-metal lantern. Dimensions below are
// millimetres, measured from the original fixture origin (post top at -110).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../sim/rng.js';

const iron = 0x3d3933, enamel = 0x354046, edge = 0x695542, brass = 0xc39458, recess = 0x201d19;

// Keep the trim, fasteners, socket and roof in a single shadow caster.
function metalwork() {
  const parts = [];
  function add(geometry, color, turn = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const c = new THREE.Color(color), n = g.attributes.position.count;
    const rgb = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.push(g.rotateY(turn));
  }
  function slab(y, width, height, color, r = 2) {
    add(new RoundedBoxGeometry(width, height, width, 1, r).translate(0, y, 0), color);
  }
  function hip(y0, y1, w0, w1, color) {
    const g = new THREE.CylinderGeometry(w1 / Math.SQRT2, w0 / Math.SQRT2, y1 - y0, 4, 1, true, Math.PI / 4);
    const faces = g.toNonIndexed().translate(0, (y0 + y1) / 2, 0);
    faces.computeVertexNormals();
    add(faces, color);
  }
  function turned(profile, color) {
    add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24), color);
  }
  function rod(a, b, r, color, turn) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const dir = end.clone().sub(start), mid = start.lerp(end, 0.5);
    const bar = new THREE.CylinderGeometry(r, r, dir.length(), 8);
    bar.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    add(bar.translate(mid.x, mid.y, mid.z), color, turn);
  }

  // Stepped cast foot, rolled brass lip and the burner under the opal globe.
  slab(-112, 182, 14, iron);
  hip(-106, -92, 179, 224, enamel);
  slab(-91, 232, 7, edge);
  slab(-83, 224, 11, iron);
  slab(-77, 226, 3, brass, 1);
  slab(-71, 211, 10, iron);
  turned([[70,-67], [68,-61], [49,-55], [43,-48], [42,-36], [0,-36]], edge);
  turned([[49,-51], [50,-48], [46,-45], [45,-42], [52,-38], [52,-34], [0,-34]], brass);
  turned([[0,134], [31,134], [36,140], [32,149], [44,159], [58,168]], iron);

  // A deep eave and a two-pitch roof with folded standing seams. The four
  // panes stop inside the soffit, below both roof slopes.
  slab(164, 243, 15, iron);
  slab(172, 251, 4, brass, 1);
  slab(178, 256, 10, edge);
  slab(184, 301, 7, iron);
  slab(188, 306, 4, edge, 1);
  hip(190, 212, 301, 211, enamel);
  hip(212, 264, 211, 88, enamel);
  slab(264, 94, 6, edge);
  // A louvred vent cap with a turned acorn finial.
  turned([[40,265], [39,288], [0,288]], recess);
  for (const y of [268, 275, 282]) turned([[45,y], [45,y+2], [38,y+5]], edge);
  turned([[38,286], [48,286], [48,289], [39,294], [20,299], [0,299]], enamel);
  turned([[22,297], [22,300], [14,304], [10,308], [12,312], [11,316], [7,322], [0,325]], brass);

  for (let k = 0; k < 4; k++) {
    const turn = k * Math.PI / 2;
    rod([150,190,150], [105,213,105], 3, edge, turn);
    rod([106,212,106], [43,265,43], 3, edge, turn);
    // Tapered frame, corner beads and riveted shoulders.
    const stile = new RoundedBoxGeometry(15, 234, 15, 1, 2);
    stile.rotateX(0.083).rotateZ(-0.083);
    add(stile.translate(101, 46, 101), iron, turn);
    rod([96,-67,96], [115,158,115], 2.2, edge, turn);
    for (const [x, y] of [[92,-58], [109,149]]) {
      add(new RoundedBoxGeometry(19, 14, 19, 1, 1.5).translate(x, y, x), edge, turn);
      for (const s of [-1, 1]) add(new THREE.SphereGeometry(3.3, 8, 5).translate(s * x, y, x + 9), brass, turn);
    }
    // A narrow transom with clipped corners, leaving the centre unobstructed.
    rod([-108,118,108], [108,118,108], 3, edge, turn);
    for (const s of [-1, 1]) rod([s*102,79,105], [s*63,118,108], 2.8, edge, turn);
    rod([0,118,108], [0,159,111], 2.6, edge, turn);
    add(new THREE.BoxGeometry(13, 13, 5).rotateZ(Math.PI / 4).translate(0, 118, 111), brass, turn);
  }
  return mergeGeometries(parts).scale(0.001, 0.001, 0.001);
}

// Lightly fluted, seeded glass. Use one filtered map for all four panes.
// The centre is clear enough to see the globe move behind the frame.
function panes() {
  const sides = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.PlaneGeometry(1, 1);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const top = p.getY(j) > 0, w = top ? 109 : 90;
      p.setXYZ(j, p.getX(j) * 2 * w, top ? 159 : -67, w);
    }
    g.computeVertexNormals();
    sides.push(g.rotateY(i * Math.PI / 2));
  }
  const n = 256, data = new Uint8ClampedArray(n * n * 4), rand = mulberry32(508);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n, v = (y + 0.5) / n;
      const wave = Math.cos(2 * Math.PI * (u * 23 + 0.035 * Math.sin(13 * v + 6 * u)));
      const noise = (rand() - 0.5) * 0.066 + 0.037 * wave;
      const border = Math.min(u, 1 - u, v, 1 - v);
      const halo = Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      const light = (0.29 + 0.66 * halo) * (1 - 0.69 * Math.exp(-border * 19)) + noise;
      const i = (y * n + x) * 4;
      data[i] = 225 * light;
      data[i + 1] = 190 * light;
      data[i + 2] = 139 * light;
      data[i + 3] = 255 * (0.39 + 0.15 * halo + 0.17 * Math.exp(-border * 8) + noise);
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), n, n);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({
    map, transparent: true, depthWrite: false, roughness: 0.19, envMapIntensity: 1.44,
    bumpMap: map, bumpScale: 0.00035, emissiveMap: map, emissive: 0xffac58,
  });
  return new THREE.Mesh(mergeGeometries(sides).scale(0.001, 0.001, 0.001), material);
}

function globe() {
  const profile = [[0,-37], [39,-36], [43,-32], [50,-27], [55,-14], [58,8], [58,63],
    [56,83], [51,98], [42,111], [34,119], [30,130], [30,137], [0,137]];
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const p = g.attributes.position, colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const d = Math.abs((p.getY(i) - 38) / 96);
    const c = new THREE.Color(0xfff3d4).lerp(new THREE.Color(0x99531b), d * d);
    c.multiplyScalar(1 - 0.69 * d * d).toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(g.scale(0.001, 0.001, 0.001), litFinish({ emissive: 0xffbb64, roughness: 0.44 }));
}

// Approximate the light caught on the inside of the casting, without adding
// five point lights to every shader in the lake. The roof stays in shadow.
function litFinish(options) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  const metal = mat.metalness > 0;
  mat.onBeforeCompile = (shader) => {
    if (metal) {
      const varyings = '#include <common>\nvarying vec3 vLanternP;\nvarying vec3 vToGlobe;';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', varyings)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLanternP = position;\nvToGlobe = mat3(modelViewMatrix) * (vec3(0.0, 0.045, 0.0) - position);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', varyings)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 p = fract(floor(vLanternP * 880.0) * 0.1031);
          p += dot(p, p.yzx + 33.33);
          float coverage = 1.0 - smoothstep(0.0006, 0.0022, length(fwidth(vLanternP)));
          float grain = (fract((p.x + p.y) * p.z) - 0.5) * coverage;
          diffuseColor.rgb *= 1.0 + 0.24 * grain;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor += 0.13 * grain;`);
    }
    const warmth = metal ? `
      vec3 lightDir = normalize(vToGlobe);
      float shade = 1.0 - smoothstep(0.158, 0.188, vLanternP.y);
      float bounce = (0.09 + max(0.0, dot(normal, lightDir))) * shade;
      totalEmissiveRadiance *= vColor.rgb * (0.018 + bounce * 0.017 / max(0.006, dot(vToGlobe, vToGlobe)));
    ` : `
      float facing = max(0.0, dot(normal, normalize(vViewPosition)));
      totalEmissiveRadiance *= vColor.rgb * (0.18 + 0.82 * facing * facing);
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n' + warmth);
  };
  mat.customProgramCacheKey = () => metal ? 'lake-lantern-casting' : 'lake-lantern-opal';
  return mat;
}

export function createLanterns() {
  const model = new THREE.Group();
  model.name = 'lake-lantern';
  const frame = new THREE.Mesh(metalwork(), litFinish({
    roughness: 0.49, metalness: 0.58, emissive: 0xffb16b,
  }));
  frame.castShadow = frame.receiveShadow = true;
  const glass = panes(), bulb = globe();
  // The lake draws after other transparent surfaces. Composite the glass
  // over the water and wake foam (2, 3), before nearby rain streaks (4).
  glass.renderOrder = 3.5;
  model.add(frame, bulb, glass);
  return {
    place(x, y, z, parent) {
      const copy = model.clone();
      copy.position.set(x, y, z);
      parent.add(copy);
      return copy;
    },
    update(intensity) {
      bulb.material.emissiveIntensity = 0.30 + 6.0 * intensity;
      glass.material.emissiveIntensity = 0.055 + 1.52 * intensity;
      frame.material.emissiveIntensity = 0.014 + 0.88 * intensity;
    },
  };
}
