// South China University of Technology
// December 12, 2026 20:34 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { TAU, point, part, patch, bead, join, strand, tint, turn } from './forms.js';

// Petals grow along local +Z. The fluted sides curl upward, the tip rolls
// back, and the shallow cleft is confined to the rim of a cherry petal.
function petal(lake, length, width, seed, inner) {
  const root = new T.Color(lake ? '#e99d38' : '#bd275e');
  const middle = new T.Color(lake ? '#ffefd8' : inner ? '#ff94b8' : '#ffadc6');
  const tip = new T.Color(lake ? '#fffdf6' : '#fff0f5');
  return patch(12, 14, (u,v) => {
    const s = 1-2*u, edge = Math.abs(s);
    const profile = Math.sin(Math.PI * (0.045+0.945*v**1.32)) ** (lake ? 0.50 : 0.40);
    const notch = lake ? 0.004 * Math.cos(8*s) : -0.065 * Math.exp(-s*s*13);
    const x = s*width*profile + 0.016*v*v*Math.cos(seed);
    const z = 0.035 + length*v + notch*v**6;
    const vein = Math.cos(s*13 + Math.sin(v*5+seed)*0.45);
    const y = (lake ? 0.034 : 0.066)*edge**1.75*profile
      + 0.04*Math.sin(v*3.6) - (lake ? 0.052 : 0.022)*v**4
      + v*(s*0.017*Math.sin(seed)+0.003*vein);
    const color = root.clone().lerp(middle, T.MathUtils.smoothstep(v,0,0.48))
      .lerp(tip, T.MathUtils.smoothstep(v,0.34,1));
    color.multiplyScalar(0.93 + vein*0.065 + 0.07*edge);
    return [x,y,z,color];
  });
}

function foliage(group, style) {
  const {lake,finish} = style;
  const greens = [], veins = [];
  const stem = [point(0,-0.02,0),point(-0.035,0.22,0),point(0.035,0.48,-0.015),point(0,0.72,0)];
  const stemColor = lake ? '#56802f' : '#588b53';
  greens.push(tint(strand(stem,lake ? 0.014 : 0.022,18,9),stemColor));
  const path = new T.CatmullRomCurve3(stem);
  for (let i=0; i<(lake ? 5 : 3); i++) {
    const a = i * 2.57 + 1.22, origin = path.getPointAt(0.22 + i*(lake ? 0.124 : 0.19));
    const length = (lake ? 0.37 : 0.39)-i*0.038, width = lake ? 0.06 : 0.10;
    const leaf = (u,v) => {
      const s = 1-2*u, curl = Math.sin(Math.PI*v);
      const notch = lake ? 0.85 + 0.15*Math.sin(v*47) : 1;
      const color = new T.Color(lake ? '#285524' : '#45875e').lerp(new T.Color(lake ? '#92b237' : '#b3d566'),v);
      return [width*s*notch*curl**0.78, 0.11*v+0.078*curl+0.038*s*s*curl, length*v, color];
    };
    const place = g => g.rotateY(a).translate(...origin.toArray());
    greens.push(place(patch(6,lake ? 26 : 10,leaf)));
    veins.push(place(strand([0,0.3,0.6,0.92].map(t => {
      const [x,y,z] = leaf(0.5,t);
      return point(x,y+0.003,z);
    }),lake ? 0.0024 : 0.004,10,4)));
  }
  greens.push(tint(turn([[0.012,-0.11],[0.032,-0.068],[0.074,-0.02],[0.082,0.004],[0,0.015]],16).translate(0,0.72,0),stemColor));
  part(group,join(greens),finish('#ffffff',{vertexColors:true,side:T.DoubleSide,roughness:0.83}));
  part(group,join(veins),finish('#bad680'),1);
}

export function makeFlower(style, yaw, id) {
  const {lake,finish} = style;
  const root = new T.Group(), face = new T.Group(), head = new T.Group();
  root.name = lake ? 'Alpine daisy' : 'Double cherry blossom';
  root.rotation.y = yaw;
  foliage(root,style);
  face.position.y = 0.72;
  face.rotation.x = lake ? 0.78 : 0.89;
  face.add(head);
  root.add(face);

  // One merged mesh per whorl. A second position set lets each petal
  // unfold around its own base without animating individual vertices on CPU.
  const petals = [];
  const petalMat = finish('#ffffff',{vertexColors:true,side:T.DoubleSide,
    roughness:0.76,emissive:lake ? '#ffe7bf' : '#ff87ae',emissiveIntensity:0.055});
  for (let layer=0; layer<2; layer++) {
    const count = lake ? (layer ? 10 : 13) : 5;
    const open = [], bud = [];
    for (let i=0; i<count; i++) {
      const seed = i*37+layer*7+id;
      const spin = (i+layer*0.5)*TAU/count;
      const length = (lake ? 0.44 : 0.45) - layer*(lake ? 0.05 : 0.117) + (lake ? 0.035 : 0.009)*Math.sin(seed);
      const width = lake ? 0.068 : layer ? 0.136 : 0.202;
      const g = petal(lake,length,width,seed,layer);
      const tilt = 0.16 + layer*0.29 + Math.sin(seed*0.7)*(lake ? 0.14 : 0.04);
      bud.push(g.clone().scale(0.32,1,1).rotateX(-1.36).rotateY(spin));
      open.push(g.rotateX(-tilt).rotateY(spin));
    }
    const g = join(open), folded = join(bud);
    g.morphAttributes.position = [folded.attributes.position];
    g.morphAttributes.normal = [folded.attributes.normal];
    petals.push(part(head,g,petalMat));
  }
  const pollen = [], filaments = [];
  const core = bead(0,0.045,0,0.115,lake ? 0.078 : 0.052,0.115,20);
  part(head,core,finish(lake ? '#c36c08' : '#ef6088',{roughness:0.84}));
  if (lake) {
    for (let i=0; i<105; i++) {
      const a = i*2.39996, r = Math.sqrt(i/105);
      pollen.push(bead(0.113*r*Math.cos(a),0.05+0.073*Math.sqrt(1-r*r),0.113*r*Math.sin(a),
        0.011,0.016+0.004*Math.sin(i),0.011,5));
    }
  } else {
    for (let i=0; i<17; i++) {
      const a = i*2.39996, r = 0.045 + 0.08*i/17, h = 0.172+Math.cos(i*3)*0.028;
      filaments.push(strand([point(0,0.045,0),point(0,h*0.71,r*0.43),point(0,h,r)],0.0046,5,5).rotateY(a));
      pollen.push(bead(0,h,r,0.016,0.019,0.016,7).rotateY(a));
    }
    part(head,join(filaments),finish('#ffebde'),1);
  }
  part(head,join(pollen),finish(lake ? '#ffb31a' : '#ffcf42',{emissive:'#ffac26',emissiveIntensity:0.28}),1);
  return {root,head,petals,petalMat};
}
