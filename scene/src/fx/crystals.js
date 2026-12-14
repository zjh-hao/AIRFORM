// South China University of Technology
// December 12, 2026 20:38 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { CRYSTAL_FACE_LAYER } from '../station/core/renderer.js';
import { TAU, accent, join, part, ring, tint, turn } from './forms.js';

// The bevels are actual facets, with distinct normals all the way around
// the girdle. Use the town's existing transmission mask for the glass.
function cut(profile, sides, spin = 0) {
  const blank = turn(profile,sides);
  const g = blank.toNonIndexed();
  blank.dispose();
  g.rotateY(spin);
  g.computeVertexNormals();
  return g;
}

function crystalMaterial(lake, color, glass) {
  const m = new T.MeshStandardMaterial({
    color, transparent:true, opacity:glass ? (lake ? 0.25 : 0.37) : (lake ? 0.68 : 0.83),
    roughness:lake ? 0.105 : 0.28, metalness:lake ? 0.28 : 0.09, depthWrite:true,
    emissive:color, emissiveIntensity:0.16, envMapIntensity:lake ? 1.5 : 1,
  });
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float fres = pow(1. - clamp(dot(normal, normalize(vViewPosition)),0.,1.), 3.);
      vec3 refl = reflect(-normalize(vViewPosition),normal);
      float facet = clamp(0.5 + 0.5*refl.y, 0., 1.);
      ${lake ? `
        outgoingLight *= 0.72 + 0.34*facet;
        outgoingLight += vec3(0.68,0.84,1.0)*fres*0.65;
      ` : `
        outgoingLight *= 0.76 + 0.24*step(0.43,facet);
        outgoingLight += vec3(0.52,0.77,0.95)*step(0.32,fres)
          + 0.38*step(0.79,facet)*step(facet,0.87);
      `}
      diffuseColor.a += (1.-diffuseColor.a)*fres;
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => lake ? 'lake-cut' : 'town-cut';
  return m;
}

// Each bulb keeps its own sand. As the glass turns, the same grains slide
// from the neck to the cap (or back) without swapping meshes at the end.
function sandBulb(root, material, angle) {
  const funnel = turn([[0,0],[.016,.03],[.123,.13],[.168,.19],[.176,.228],[0,.22]],24);
  const pile = [[0,.146],[.08,.192],[.167,.241],[.181,.293],[.148,.343],[0,.343]];
  const targets = [funnel.clone().scale(0,0,0),turn(pile.map(([r])=>[r,.343]),24),turn(pile,24)];
  for (const attr of ['position','normal']) {
    funnel.morphAttributes[attr] = targets.map(g=>g.attributes[attr]);
  }
  const mesh = part(root,funnel,material,1);
  mesh.rotation.x = angle;
  return (amount,atCap) => {
    mesh.visible = amount > .001;
    const weights = mesh.morphTargetInfluences;
    weights[0] = (1-atCap)*(1-Math.cbrt(amount));
    weights[1] = atCap*(1-amount);
    weights[2] = atCap*amount;
  };
}

function hourglass(root, style, glass, trim, frame) {
  const {lake,finish} = style;
  const cap = [[0,0.35],[0.249,0.35],[0.29,0.369],[0.29,0.396],[0.257,0.414],[0,0.414]];
  const bulb = [[0.017,0],[0.026,0.046],[0.13,0.125],[0.186,0.19],[0.205,0.258],
    [0.196,0.307],[0.167,0.349],[0.152,0.355],[0,0.355]];
  for (const side of [0,Math.PI]) {
    frame.push(turn(cap,32).rotateX(side),ring(0.286,0.009,0.388).rotateX(side));
    glass.push(turn(bulb,lake ? 40 : 14).rotateX(side));
  }
  const n = lake ? 4 : 3;
  for (let i=0; i<n; i++) {
    const column = turn([[0.034,-0.36],[0.034,-0.32],[0.018,-0.29],[0.015,0],
      [0.018,0.29],[0.034,0.32],[0.034,0.36]],10);
    frame.push(column.translate(0,0,0.244).rotateY((i+0.5)*TAU/n));
  }
  const sand = finish(lake ? '#f2c887' : '#ffc06b',{roughness:0.89,emissive:'#ffc25a',emissiveIntensity:0.38});
  const bulbs = [sandBulb(root,sand,0),sandBulb(root,sand,Math.PI)];
  const stream = part(root,new T.CylinderGeometry(0.0055,0.004,1,6),sand,1);
  stream.name = 'Falling sand';
  trim.push(ring(0.027,0.009,0,16));
  const flipTime = .76, drainTime = 13;
  let lastTouch = null, flipStart = null, turns = 0, lastAge = 0, fill = 0;
  return (age,night,response) => {
    const touched = response && response !== lastTouch;
    lastTouch = response;
    if (flipStart === null) {
      fill = Math.min(1,fill+(age-lastAge)/drainTime);
      if (touched || fill >= 1) flipStart = age;
    }
    lastAge = age;
    let slide = 0;
    if (flipStart !== null) {
      const elapsed = age-flipStart;
      root.rotation.z = Math.PI*(turns+T.MathUtils.smootherstep(elapsed,0,flipTime));
      slide = T.MathUtils.smoothstep(elapsed/flipTime,.42,.92);
      if (elapsed >= flipTime) {
        turns++;
        fill = 1-fill;
        slide = 0;
        flipStart = null;
      }
    }
    bulbs[turns%2](1-fill,slide);
    bulbs[1-turns%2](fill,1-slide);
    stream.visible = flipStart === null && fill < 1;
    stream.scale.y = 0.348-0.192*fill;
    stream.position.y = (turns%2 ? 1 : -1)*stream.scale.y/2;
  };
}

function frostBloom(root,lake) {
  const arms = [], flakes = [];
  for (let i=0;i<6;i++) {
    const angle=i*TAU/6;
    const shard = (r,h) => new T.OctahedronGeometry(1).scale(r,h,r*.72);
    arms.push(tint(shard(.034,.38).translate(0,.60,0).rotateZ(angle),'#70d9fa'));
    for (const sign of [-1,1]) {
      for (const y of [.49,.67]) {
        arms.push(tint(shard(.023,.14).translate(0,.12,0).rotateZ(sign*.92)
          .translate(0,y,0).rotateZ(angle),'#aae9ff'));
      }
      flakes.push(tint(shard(.027,.065).translate(0,.64+sign*.13,0)
        .rotateZ(angle+sign*.24).translate(0,0,.22*Math.sin(i*4+sign)),'#a8eeff'));
    }
    flakes.push(tint(shard(.034,.087).translate(0,.96,0).rotateZ(angle),'#efffff'));
  }
  const gain = lake ? 1.55 : 1.25;
  const bloom = accent(root,arms,gain), debris = accent(root,flakes,gain);
  bloom.name = 'Frost bloom';
  debris.name = 'Ice shards';
  bloom.position.z = -.08;
  return (age,night,response) => {
    const t = response?.age ?? Infinity;
    bloom.visible = t<1.15;
    debris.visible = t>.25 && t<1.7;
    if (bloom.visible) {
      bloom.scale.setScalar(.3+.7*T.MathUtils.smootherstep(t,0,.56));
      bloom.material.opacity = 1-T.MathUtils.smoothstep(t,.58,1.15);
    }
    if (debris.visible) {
      const u = (t-.25)/1.45;
      debris.scale.setScalar(.52+1.04*(1-(1-u)**3));
      debris.position.y = .16*u-.79*u*u;
      debris.rotation.z = .12*u;
      debris.material.opacity = T.MathUtils.smoothstep(u,0,.17)*(1-T.MathUtils.smoothstep(u,.37,1));
    }
  };
}

function frost(glass, trim, lights) {
  const radius = 0.46, sides = 6;
  glass.push(cut([[0,-0.125],[radius*0.8,-0.125],[radius,-0.055],[radius,0.055],
    [radius*0.8,0.125],[0,0.125]],sides,Math.PI/2).rotateX(Math.PI/2));
  trim.push(ring(radius,0.012,0,sides).rotateX(Math.PI/2));
  for (const rotation of [0,Math.PI]) {
    trim.push(ring(0.351,0.009,0,sides).rotateX(Math.PI/2).translate(0,0,0.125).rotateY(rotation));
    lights.push(ring(0.078,0.008,0,sides).rotateX(Math.PI/2).translate(0,0,0.132).rotateY(rotation));
    // The same six-fold axis as the outer cut, inlaid on both faces.
    for (let i=0; i<6; i++) {
      const a = i*TAU/6;
      const line = new T.BoxGeometry(0.014,0.261,0.012).translate(0,0.139,0.13);
      lights.push(line.rotateZ(a).rotateY(rotation));
      trim.push(new T.OctahedronGeometry(0.026).scale(0.71,1.27,0.6)
        .translate(0,0.222,0.129).rotateZ(a+Math.PI/6).rotateY(rotation));
      for (const sign of [-1,1]) {
        for (const y of [0.126,0.189]) lights.push(new T.BoxGeometry(0.013,0.093,0.012).rotateZ(sign*0.82)
          .translate(-sign*0.034,y+0.032,0.13).rotateZ(a).rotateY(rotation));
      }
    }
  }
}

// Six ridged ice plates grow out of the central prism. Each side branch
// narrows to a separate hexagonal tip and leaves open air between the arms.
function lakeFrost(glass, lights) {
  const spine = (r,len) => cut([[0,0],[r,0],[r*0.72,len*0.72],[r*0.94,len*0.88],
    [r*0.65,len*0.96],[0,len]],6).scale(1,1,0.58);
  glass.push(cut([[0,-0.047],[0.106,-0.034],[0.132,0],[0.106,0.034],[0,0.047]],6)
    .rotateX(Math.PI/2));
  for (let i=0;i<6;i++) {
    const a = i*TAU/6;
    glass.push(spine(0.043,0.438).translate(0,0.043,0).rotateZ(a));
    lights.push(spine(0.009,0.404).translate(0,0.038,0.018).rotateZ(a));
    for (const s of [-1,1]) {
      for (const [offset,length,radius] of [[0.119,0.105,0.021],[0.206,0.169,0.031],[0.307,0.112,0.023]]) {
        const fork = g => g.rotateZ(s*Math.PI/3).translate(0,offset,0).rotateZ(a);
        glass.push(fork(spine(radius,length)));
        lights.push(fork(spine(0.005,length*0.83).translate(0,0,0.014)));
      }
    }
  }
}

export function makeCrystal(style, kind) {
  const {lake,finish} = style;
  const color = {diamond:lake?'#7ccfff':'#ff92ba',hexagon:lake?'#9ae6ff':'#9673ec',hourglass:'#b6a0ff'}[kind];
  const root = new T.Group(), glass = [], trim = [], frame = [], lights = [];
  root.name = 'Crystal / '+kind;
  let animate = null;
  switch (kind) {
    case 'diamond': {
      const sides = lake ? 10 : 8;
      const gem = cut([[0,-0.48],[0.417,0.067],[0.426,0.106],[0.323,0.222],[0.193,0.286],[0,0.286]],sides);
      const pos = gem.attributes.position;
      for (let j=0; j<pos.count; j++) {
        if (Math.abs(pos.getY(j)-0.222) > 0.001) continue;
        const a = Math.atan2(pos.getX(j),pos.getZ(j))+Math.PI/sides;
        pos.setXYZ(j,0.323*Math.sin(a),0.222,0.323*Math.cos(a));
      }
      gem.computeVertexNormals();
      glass.push(gem);
      break;
    }
    case 'hexagon':
      if (lake) lakeFrost(glass,lights);
      else frost(glass,trim,lights);
      animate = frostBloom(root,lake);
      break;
    case 'hourglass': animate = hourglass(root,style,glass,trim,frame); break;
    default: throw new Error('Unsupported crystal: '+kind);
  }
  const mat = crystalMaterial(lake,color,kind === 'hourglass');
  const opaque = kind === 'hexagon' && !lake;
  if (opaque) {
    mat.transparent = false;
    mat.opacity = 1;
    mat.roughness = 0.32;
  }
  part(root,join(glass),mat,opaque ? 0 : CRYSTAL_FACE_LAYER);
  const inlay = '#f5ce7c', dark = lake ? '#b98239' : '#7541ac';
  if (trim.length) part(root,join(trim),finish(inlay,{metalness:0.48,roughness:0.33}),1);
  if (frame.length) part(root,join(frame),finish(dark,{metalness:0.69,roughness:0.41}));
  const lamp = '#c9f6ff';
  if (lights.length) part(root,join(lights),finish(lamp,{emissive:lamp,emissiveIntensity:0.86}),1);
  return {root,mat,color,animate};
}
