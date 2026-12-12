// South China University of Technology
// December 12, 2026 20:35 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { rng, texture } from '../model.js';
import { TAU, bead, join, part, patch, point, strand, tint, turn } from './forms.js';

// The span runs from the thorax out to a curved, scalloped margin. Each
// vein gets its own cell in UV space, even on the swallowtail's long tails.
const MONARCH = [
  [[0.045,0.11],[0.24,0.295],[0.46,0.359],[0.55,0.323],[0.56,0.207],
    [0.528,0.097],[0.465,0.017],[0.36,-0.043],[0.16,-0.058],[0.036,-0.03]],
  [[0.042,0.021],[0.29,0.01],[0.406,-0.05],[0.418,-0.17],[0.36,-0.255],
    [0.261,-0.305],[0.174,-0.311],[0.095,-0.276],[0.045,-0.184],[0.022,-0.074]],
];
const SWALLOWTAIL = [
  [[0.04,0.115],[0.27,0.34],[0.51,0.392],[0.61,0.422],[0.57,0.265],
    [0.565,0.14],[0.49,0.016],[0.33,-0.05],[0.042,-0.025]],
  [[0.04,0.022],[0.29,0.02],[0.45,-0.068],[0.41,-0.21],[0.335,-0.26],
    [0.28,-0.435],[0.215,-0.295],[0.12,-0.288],[0.051,-0.187],[0.024,-0.079]],
];

function membrane(lake, hind) {
  const path = new T.CatmullRomCurve3((lake ? MONARCH : SWALLOWTAIL)[+hind].map(([x,z]) => point(x,0,z)));
  return patch(54,10,(u,v) => {
    const margin = path.getPointAt(u);
    const fluting = Math.sin(u*Math.PI*10)**2;
    const k = v - v**5*fluting*(lake ? 0.013 : 0.022);
    const x = T.MathUtils.lerp(0.016, margin.x, k);
    const z = T.MathUtils.lerp(hind ? -0.021 : 0.03,margin.z,k);
    const camber = 0.056*Math.sin(Math.PI*v)*Math.sin(Math.PI*u);
    return [x,camber + 0.006*fluting*v*v + (hind ? -0.022 : 0.016) + v*v*z*0.09,z];
  });
}

function scales(lake, hind, variant) {
  const inks = [
    ['#363485','#6262ec','#25dfff','#c6fbff'],
    ['#5b207d','#bd3fad','#ff85bd','#ffe39d'],
    ['#224b75','#1095ae','#50f2d9','#ffeda1'],
  ];
  const palette = lake ? ['#6a2d12','#bf4812','#fe8c16','#ffc14f'] : inks[variant];
  const map = texture(512,512,c => {
    const random = rng(184+variant);
    const edge = lake ? '#1d1719' : '#24204e';
    const shade = c.createLinearGradient(0,512,0,52);
    palette.forEach((color,i) => shade.addColorStop(i/3,color));
    c.fillStyle = edge;
    c.fillRect(0,0,512,512);
    c.fillStyle = shade;
    const cells = hind ? 8 : 9;
    for (let i=0; i<cells; i++) {
      const a = 12 + 488*i/cells, b = a+488/cells-(lake ? 5 : 8), mid = (a+b)/2;
      const y = (lake ? 62 : 90) + 26*Math.sin(i*0.9) + (i === 0 || i === cells-1 ? 42 : 0);
      c.beginPath();
      c.moveTo(mid, 474);
      c.bezierCurveTo(a,395,a-3,246,a,y+46);
      c.quadraticCurveTo(a+1,y,mid,y);
      c.quadraticCurveTo(b+4,y,b,y+36);
      c.bezierCurveTo(b,220,b,410,mid,474);
      c.fill();
      // Forked veins, then the paired ivory scales in the black margin.
      c.strokeStyle = edge;
      c.lineWidth = lake ? 4.2 : 6;
      c.beginPath();
      c.moveTo(a,286);
      c.quadraticCurveTo(mid,238,b+6,248);
      c.stroke();
      for (const dy of [0.42,0.78]) {
        c.fillStyle = dy < 0.5 ? '#fff8dc' : palette[3];
        c.beginPath();
        c.ellipse(mid,y*dy,lake ? 6 : 10,lake ? 8 : 12,0,0,TAU);
        c.fill();
      }
      c.fillStyle = shade;
    }
    if (lake) {
      // Fine, stable mottling in the pigment, baked only at creation.
      for (let i=0; i<12000; i++) {
        c.fillStyle = i%2 ? '#2a100e22' : '#fff6ce23';
        c.fillRect(random()*512,random()*512,1.5,2.5);
      }
    } else {
      const x = hind ? 241 : 194, y = hind ? 145 : 165;
      for (const [r,ink] of [[54,edge],[45,'#ffcb69'],[34,edge],[19,palette[2]],[9,'#fffbe4']]) {
        c.beginPath();
        c.ellipse(x,y,r,1.37*r,0,0,TAU);
        c.fillStyle = ink;
        c.fill();
      }
    }
  });
  map.userData.ownedByMagic = true;
  return map;
}

export function makeButterfly(style, id) {
  const {lake,finish} = style;
  const root = new T.Group(), wings = [];
  root.name = lake ? 'Monarch' : 'Jewel swallowtail';
  const ink = lake ? '#231b1b' : '#302247';
  const gold = lake ? '#ffe9c8' : '#ffcc63';
  const abdomen = turn([[0,-0.185],[0.014,-0.172],[0.022,-0.1],[0.019,-0.034],[0.023,0.014]],12).rotateX(Math.PI/2);
  const parts = [tint(abdomen,ink),tint(bead(0,0,0.022,0.038,0.039,0.073),ink),
    tint(bead(0,0.007,0.107,0.035,0.03,0.032),ink)];
  for (let i=0; i<5; i++) {
    parts.push(tint(new T.TorusGeometry(0.020,0.0026,4,12).translate(0,0,-0.055-i*0.02), gold));
  }
  for (const side of [-1,1]) {
    const tip = point(side*0.106,0.097,0.215);
    parts.push(tint(strand([point(side*0.012,0.021,0.116),point(side*0.04,0.063,0.18),tip],lake ? 0.003 : 0.005),ink));
    parts.push(tint(bead(tip.x,tip.y,tip.z,0.008,0.007,0.012),gold));
    parts.push(tint(bead(side*0.025,0.017,0.117,0.014),lake ? '#756153' : '#81f6ff'));
    for (let i=0; i<3; i++) {
      const z = 0.066-i*0.04;
      parts.push(tint(strand([point(side*0.016,-0.012,z),point(side*0.052,-0.04,z+0.02),
        point(side*0.036,-0.081,z-0.025)],0.0028,5,4),ink));
    }
  }
  part(root,join(parts),finish('#ffffff',{vertexColors:true,roughness:0.68}));
  const variant = (id-1)%3;
  for (const hind of [false,true]) {
    const map = scales(lake,hind,variant);
    const material = finish('#ffffff',{map,side:T.DoubleSide,roughness:0.84,
      emissive:'#ffffff',emissiveMap:map,emissiveIntensity:lake ? 0.12 : 0.39});
    const geometry = membrane(lake,hind);
    for (const side of [-1,1]) {
      const pivot = new T.Group();
      root.add(pivot);
      part(pivot,geometry,material).scale.x = side;
      wings.push({pivot,side,hind});
    }
  }
  return {root,wings,baseCol:lake ? '#ed9a38' : ['#60e4ff','#ffa1ce','#71efde'][variant]};
}
