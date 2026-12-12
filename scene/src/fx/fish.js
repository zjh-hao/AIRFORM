// South China University of Technology
// December 12, 2026 20:46 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { rng, texture } from '../model.js';
import { TAU, point, part, join, patch, bead, strand, tint } from './forms.js';

// Test the centre and edges of the swimming ellipse. Search only at
// placement, keeping the drawing direction when the pier isn't in the way.
export function placeTrout(anchor, scale, camera, water, groundAt) {
  const eye = camera.position, ahead = anchor.clone().sub(eye);
  ahead.y = 0;
  const start = ahead.length();
  if (start < 0.01) camera.getWorldDirection(ahead);
  ahead.y = 0;
  ahead.normalize();
  const right = point(-ahead.z,0,ahead.x);
  const ray = new T.Ray(eye), contact = point(), sample = point(), candidate = point();
  const open = (x,z) => water.isWet(x,z) && groundAt(x,z)<=0;
  const free = (x,z) => {
    sample.set(x,0.06*scale,z);
    ray.lookAt(sample);
    const length = eye.distanceToSquared(sample);
    return !water.obstacles?.some(box=>ray.intersectBox(box,contact) && eye.distanceToSquared(contact)<length);
  };
  const r = 0.76*scale;
  let best = Infinity;
  for (let i=0;i<=20;i++) {
    const depth = Math.max(2.5,start)+i*0.75;
    if (i*0.75>=best) break;
    for (const side of [0,0.21,-0.21,0.37,-0.37,0.58,-0.58,0.79,-0.79]) {
      let score = i*0.75+Math.abs(side)*depth*1.3;
      if (score>=best) continue;
      candidate.copy(eye).addScaledVector(ahead,depth).addScaledVector(right,side*depth);
      const {x,z} = candidate;
      if (!open(x,z) || !free(x,z)) continue;
      sample.set(x,0,z).project(camera);
      if (Math.abs(sample.x)>0.92 || sample.z>1) continue;
      score += 7*T.MathUtils.smoothstep(Math.abs(sample.x),0.61,0.91);
      if (score>=best) continue;
      if (![1,-1].every(s=>open(x+s*(r+0.4),z) && open(x,z+s*(0.63*r+0.35))
        && free(x+s*r,z) && free(x,z+s*0.63*r))) continue;
      anchor.set(x,water.surface(x,z)+0.054*scale,z);
      best = score;
    }
  }
  return Number.isFinite(best);
}

// A player may release a fish very close to the bank. Shorten its circuit
// there instead of switching between the water and land on every lap.
export function troutRadius(anchor, scale, water, groundAt) {
  const {x,z} = anchor;
  let radius = 0.76*scale;
  for (let attempt=0;attempt<4;attempt++,radius*=0.5) {
    let i=0;
    for (;i<12;i++) {
      const a = i*TAU/12;
      const px=x+radius*Math.cos(a), pz=z+0.63*radius*Math.sin(a);
      if (!water.isWet(px,pz) || groundAt(px,pz)>0) break;
    }
    if (i===12) return radius;
  }
  return 0;
}

function markings(lake, seed) {
  const rand = rng(seed);
  const map = texture(512,256,(c,w,h) => {
    const g = c.createLinearGradient(0,0,0,h);
    const colors = lake ? ['#273e35','#7f947f','#d58b91','#d9c9b2','#e8ede3']
      : ['#ffe7c8','#fffbf1','#fff6ef','#ffefde','#ffd5ae'];
    colors.forEach((color,i) => {
      g.addColorStop(i/8,color);
      if (i<4) g.addColorStop(1-i/8,color);
    });
    c.fillStyle = g;
    c.fillRect(0,0,w,h);
    if (lake) {
      c.fillStyle = '#1a241fcc';
      for (let i=0;i<400;i++) {
        const y = rand()**1.5*80, x = rand()*440, r = 0.8+rand()*2;
        c.beginPath();
        c.ellipse(x,i%2 ? y : 256-y,r*1.2,r,0,0,TAU);
        c.fill();
      }
    } else {
      for (const [x,y,r,color] of [[454,0,43,'#e94422'],[326,33,63,'#e63a21'],
        [205,4,54,'#ff5a1a'],[130,45,32,'#222035'],[252,58,22,'#252338'],
        [352,70,17,'#f65012'],[48,10,37,'#e83b1c']]) {
        c.fillStyle = color;
        for (const side of [-1,1]) {
          for (let j=0;j<11;j++) {
            c.beginPath();
            const cy = (side<0 ? h : 0)+side*y;
            c.ellipse(x+(rand()-0.5)*r,cy+(rand()-0.5)*r,r*0.65,r*0.48,rand(),0,TAU);
            c.fill();
          }
        }
      }
    }
    c.lineWidth = lake ? 0.7 : 1.25;
    c.strokeStyle = lake ? '#f3fbe237' : '#b2783138';
    const pitch = lake ? 10 : 19;
    for (let i=1;i<410/pitch;i++) for (let j=-1;j<=h/pitch+1;j++) {
      c.beginPath();
      c.arc(i*pitch,(j+(i%2)/2)*pitch,pitch*0.67,2.25,4.03);
      c.stroke();
    }
    c.strokeStyle = lake ? '#5c575d' : '#ac513c';
    c.lineWidth = 2;
    for (const y of [63,193]) {
      c.beginPath(); c.ellipse(432,y,29,37,0,1.7,4.58); c.stroke();
    }
  });
  map.userData.ownedByMagic = true;
  return map;
}

// Two travelling wave components bend both the body and fins. Shared
// positions at their roots move together. Normals bend with the skin.
function swimming(g) {
  const pos = g.attributes.position;
  g.morphTargetsRelative = true;
  const offsets = [], normals = [];
  for (const phase of [0,Math.PI/2]) {
    const p = pos.clone(), n = g.attributes.normal.clone();
    for (let i=0;i<pos.count;i++) {
      const k = Math.max(0,0.27-pos.getX(i));
      const a = 5*k+phase, dz = 0.24*k*k*Math.sin(a);
      const slope = -0.24*k*(2*Math.sin(a)+5*k*Math.cos(a));
      p.setXYZ(i,0,0,dz);
      n.setXYZ(i,-n.getZ(i)*slope,0,0);
    }
    offsets.push(p); normals.push(n);
  }
  g.morphAttributes.position = offsets;
  g.morphAttributes.normal = normals;
  return g;
}

export function makeFish(style, id) {
  const {lake,finish} = style;
  const root = new T.Group(), fish = new T.Group();
  root.add(fish);
  root.name = lake ? 'Rainbow trout' : 'Festival koi';
  const profile = new T.CatmullRomCurve3([
    [-0.373,0.041,0.025],[-0.245,0.068,0.043],[-0.081,0.126,0.067],
    [0.098,0.148,0.082],[0.26,0.126,0.08],[0.375,0.077,0.056],[0.453,0.026,0.021],[0.46,0,0],
  ].map(p=>point(...p)));
  const shape = patch(36,32,(u,v) => {
    const p = profile.getPointAt(u);
    return [p.x,p.y*Math.cos(TAU*v)*(lake ? 0.83 : 1),-p.z*Math.sin(TAU*v)];
  });
  const map = markings(lake,id);
  const skin = finish('#ffffff',{map,emissiveMap:map,emissive:'#ffffff',emissiveIntensity:0.13,roughness:0.34,metalness:0.12});
  const body = part(fish,swimming(shape),skin);
  const fins = [], face = [];
  const edge = new T.Color(lake ? '#38453b' : '#eb491b'), base = new T.Color(lake ? '#ac9980' : '#fff0b7');
  const fin = (u,v) => base.clone().lerp(edge,v*0.78+0.18*Math.cos(12*u*TAU)**2);
  fins.push(patch(36,5,(u,v) => {
    const s = 2*u-1, fork = Math.abs(s)**1.4;
    return [-0.346 - v*(0.111+fork*(lake ? 0.087 : 0.16)),s*(0.04+0.129*v),0.026*v*s,fin(u,v)];
  }));
  fins.push(patch(26,4,(u,v) => [0.115-0.25*u-0.086*v,0.092+v*(0.077+0.052*Math.sin(Math.PI*u)) - u*u*0.036,0,fin(u,v)]));
  for (const sign of [-1,1]) {
    fins.push(patch(24,5,(u,v) => [0.227-0.049*u-v*(0.158+0.055*Math.sin(u*Math.PI)),
      -0.018-u*0.039-v*u*0.078,sign*(0.052+v*(0.108-0.04*u)),fin(u,v)]));
    face.push(tint(bead(0.353,0.029,sign*0.055,0.029),lake ? '#c5ae6f' : '#ffe079'),
      tint(bead(0.357,0.03,sign*0.068,0.021),'#211d25'),
      tint(bead(0.364,0.04,sign*0.085,0.006),'white'));
    if (!lake) face.push(tint(strand([point(0.433,-0.015,sign*0.02),point(0.45,-0.035,sign*0.069),
      point(0.396,-0.075,sign*0.095)],0.004,8,4),'#e89c39'));
  }
  const rays = part(fish,swimming(join(fins)),finish('#ffffff',{vertexColors:true,side:T.DoubleSide}));
  part(fish,join(face),finish('#ffffff',{vertexColors:true,roughness:0.3}));
  return {root,color:lake ? '#90def9' : '#ffa442',animate(age,night) {
    const beat = age*6.8 + id;
    for (const m of [body,rays]) {
      m.morphTargetInfluences[0] = Math.sin(beat);
      m.morphTargetInfluences[1] = Math.cos(beat);
    }
    skin.emissiveIntensity = 0.1+night*(lake ? 0.22 : 0.49);
    fish.rotation.y = 0.083*Math.sin(beat-1);
  }};
}
