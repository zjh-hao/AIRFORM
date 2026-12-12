// South China University of Technology
// December 12, 2026 20:54 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { rng, texture } from '../model.js';
import { point, part, join, bead, strand, tint, turn } from './forms.js';

const block = (x,y,z,w,h,d) => new T.BoxGeometry(w,h,d).translate(x,y,z);
const rod = (a,b,r) => {
  const dir = b.clone().sub(a), mid = a.clone().lerp(b,0.5);
  return new T.CylinderGeometry(r,r,dir.length(),r>0.02 ? 16 : 10)
    .applyQuaternion(new T.Quaternion().setFromUnitVectors(point(0,1,0),dir.normalize()))
    .translate(...mid.toArray());
};

// Quarter-sawn grain with fibres bending around knots. A neutral map lets
// the beams, log courses and small keepsakes keep their own stain.
function woodGrain() {
  const random = rng(674);
  const map = texture(384,256,(c,w,h) => {
    c.fillStyle = '#f7e8cd';
    c.fillRect(0,0,w,h);
    for (let i=-18; i<h+18; i++) {
      c.strokeStyle = i%3 ? '#82462a32' : '#fffbe5be';
      c.lineWidth = 0.32+random()**3*1.35;
      c.beginPath();
      for (let x=0; x<=w; x+=3) {
        let y = i+3.9*Math.sin(i*0.09+x*0.027)+2.5*Math.cos(i*0.051-x*0.039)+random()*0.88;
        for (const [cx,cy] of [[72,149],[286,74],[160,232]]) {
          const dy = i-cy;
          y += Math.sign(dy)*9*Math.exp(-((x-cx)**2/1520+dy*dy/247));
        }
        c.lineTo(x,y);
      }
      c.stroke();
    }
    c.strokeStyle = '#8e532c99';
    for (const [x,y] of [[72,149],[286,74],[160,232]]) for(let i=1;i<6;i++) {
      c.beginPath(); c.ellipse(x,y,2.4*i,i,-0.04,0,2*Math.PI); c.stroke();
    }
  });
  map.userData.ownedByMagic = true;
  return {map,bumpMap:map,bumpScale:0.0025};
}

export function makeCottage({lake,finish}) {
  const root = new T.Group(), timber = [], roof = [], glass = [], trim = [], logs = [];
  const wood = lake ? woodGrain() : {};
  root.name = lake ? 'Lakeside log cabin' : 'Machiya';
  const beam = lake ? '#5f3925' : '#6c3832';
  const wall = lake ? '#b9733d' : '#ffe2b8';
  const slate = lake ? '#385352' : '#434568';
  const halfHeight = lake ? 0.343 : 0.276;
  const pitch = Math.atan2(halfHeight,0.445);
  const span = Math.hypot(0.445,halfHeight);
  const eave = 0.09+halfHeight*(1-0.361/0.445);
  const outline = new T.Shape([[-0.361,-0.31],[0.361,-0.31],[0.361,eave],
    [0,0.09+halfHeight],[-0.361,eave]].map(([x,y])=>new T.Vector2(x,y)));
  part(root,new T.ExtrudeGeometry(outline,{depth:0.55,bevelEnabled:false}).translate(0,0,-0.275),
    finish(wall,{roughness:0.88,...wood}));
  timber.push(block(0,-0.328,0,0.79,0.052,0.68),block(0,-0.3355,0.346,0.244,0.037,0.123));
  for (const side of [-1,1]) {
    const onRoof = g => g.rotateZ(-side*pitch).translate(0.2225*side,0.09+halfHeight/2,0);
    roof.push(onRoof(block(0,0,0,span+0.028,0.045,0.757)));
    for (let i=0; i<(lake ? 7 : 15); i++) {
      const z = 0.362-0.724*i/(lake ? 6 : 14);
      roof.push(onRoof(rod(point(-span/2,0.024,z),point(span/2,0.024,z),lake ? 0.006 : 0.015)));
    }
    for (const z of [-0.375,0.375]) {
      timber.push(onRoof(block(0,-0.012,z,span+0.04,0.066,0.021)));
      trim.push(tint(onRoof(block(0,0.013,z*1.04,span+0.046,0.01,0.012)),lake ? '#bc8955' : '#f6cf9a'));
    }
    if (lake) {
      for (let j=0;j<12;j++) {
        const y = -0.286+j*0.058;
        const w = j<7 ? 0.403 : (0.408-y)*1.21;
        const course = rod(point(-w,y,side*0.27),point(w,y,side*0.27),0.033);
        // Longitudinal grain, shifted along the log for each course.
        const uv = course.attributes.uv;
        for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getY(i),0.13*uv.getX(i)+(j*0.257)%0.86);
        logs.push(tint(course,j%2 ? '#ae6c40' : '#c18150'));
        if (j<7) {
          logs.push(tint(rod(point(side*0.352,y,-0.334),point(side*0.352,y,0.334),0.033),j%2 ? '#c3804b' : '#ac6537'));
          for (const x of [-0.352,0.352]) {
            trim.push(tint(bead(x,y,side*0.334,0.025,0.025,0.002),'#d59560'));
          }
        }
      }
    } else {
      for (let j=-2;j<=2;j++) timber.push(block(side*0.364,-0.089,j*0.13,0.021,0.442,0.02));
      for (const y of [-0.254,0.056]) timber.push(block(side*0.365,y,0,0.028,0.036,0.56));
      for (const x of [-0.347,-0.104,0.104,0.347]) timber.push(block(x,-0.1,side*0.283,0.026,0.414,0.028));
      timber.push(block(0,0.082,side*0.282,0.74,0.034,0.026));
      for (let j=-2;j<=2;j++) {
        const h = 0.244-Math.abs(j)*0.064;
        timber.push(block(j*0.103,0.1+h/2,side*0.281,0.018,h,0.032));
      }
    }
    // Deep sills, inset wooden frames, separate panes and muntins.
    for (const x of [-0.224,0.224]) {
      const z = side*0.314;
      timber.push(block(x,-0.085,side*0.299,0.186,0.206,0.055),block(x,-0.188,z,0.206,0.024,0.068));
      glass.push(block(x,-0.082,z+side*0.015,0.154,0.165,0.012));
      timber.push(block(x,-0.082,z+side*0.026,0.013,0.17,0.015),
        block(x,-0.075,z+side*0.026,0.168,0.012,0.015));
      if (!lake) {
        for (const offset of [-0.042,0.042]) timber.push(block(x+offset,-0.083,z+side*0.025,0.006,0.17,0.01));
      }
      if (side>0) {
        trim.push(tint(block(x,-0.218,0.346,0.186,0.045,0.062),lake ? '#72452c' : '#994838'));
        for (let i=0;i<9;i++) {
          const px=x+(i-4)*0.019, py=-0.191+0.014*Math.sin(7*i);
          trim.push(tint(bead(px,py,0.359,0.019,0.024,0.021,6),i%2 ? '#68853a' : '#43652a'));
          if (i%2) trim.push(tint(bead(px,py+0.017,0.375,0.014),lake ? '#fff5d4' : '#ff91ad'));
        }
      }
    }
    if (lake) {
      timber.push(block(0,0.212,side*0.306,0.137,0.122,0.022),block(0,0.212,side*0.336,0.011,0.105,0.013));
      glass.push(block(0,0.212,side*0.321,0.106,0.093,0.012));
    }
  }
  roof.push(rod(point(0,0.104+halfHeight,-0.401),point(0,0.104+halfHeight,0.401),0.037));
  timber.push(block(0,-0.154,0.298,0.176,0.321,0.054));
  for (let i=0; i<5; i++) trim.push(tint(block((i-2)*0.03,-0.155,0.327,0.026,0.29,0.013),lake ? '#92532f' : '#aa4840'));
  trim.push(tint(bead(0.05,-0.165,0.344,0.012),'#f7bc59'));
  if (lake) {
    part(root,join(logs),finish('white',{...wood,vertexColors:true,roughness:0.87}));
    trim.push(tint(block(0.227,0.313,-0.165,0.115,0.331,0.125),'#795047'),
      tint(block(0.227,0.485,-0.165,0.14,0.035,0.152),'#4d403b'));
    for (let i=0;i<4;i++) trim.push(tint(block(0.227,0.321+i*0.041,-0.165,0.117,0.004,0.127),'#b19c8a'));
  } else {
    timber.push(block(0,0.034,0.352,0.298,0.024,0.105));
    for (const s of [-1,1]) {
      trim.push(tint(block(s*0.054,-0.032,0.387,0.103,0.103,0.012),'#ba3235'),
        tint(bead(s*0.054,-0.027,0.396,0.019,0.019,0.005),'#ffefc8'));
    }
  }
  part(root,join(timber),finish(beam,{...wood,roughness:0.83}));
  part(root,join(roof),finish(slate,{metalness:lake ? 0.32 : 0.05,roughness:0.52}));
  part(root,join(trim),finish('white',{vertexColors:true,roughness:0.76}));
  const pane = finish(lake ? '#536972' : '#fac27c',{emissive:'#ff9d39',emissiveIntensity:0.22,roughness:0.24});
  part(root,join(glass),pane,1);
  return {root,color:'#ffb06e',animate(age,night) {pane.emissiveIntensity = 0.18+night*2.8;}};
}

export function makeSmiley({lake,finish}) {
  const root = new T.Group(), features = [], trim = [];
  root.name = lake ? 'Carved wooden charm' : 'Enamel badge';
  const face = turn([[0,-0.06],[0.359,-0.06],[0.385,-0.049],[0.405,-0.017],
    [0.403,0.024],[0.388,0.051],[0.35,0.067],[0,0.067]],64).rotateX(Math.PI/2);
  let material;
  if (lake) {
    const {position,uv} = face.attributes;
    for (let i=0;i<position.count;i++) uv.setXY(i,0.5+position.getX(i),0.5+position.getY(i));
    material = finish('#de9f5a',{...woodGrain(),roughness:0.71});
    features.push(strand([point(0,0.317,0.081),point(0.067,0.464,0.028),point(0,0.625,0),
      point(-0.061,0.503,-0.018),point(0,0.317,-0.076)],0.012,24));
    features.push(new T.TorusGeometry(0.363,0.006,6,64).translate(0,0,0.059));
    trim.push(new T.TorusGeometry(0.027,0.011,6,16).translate(0,0.316,0.071));
  } else {
    material = finish('#ffbf30',{emissive:'#ffa61c',emissiveIntensity:0.2});
    trim.push(new T.TorusGeometry(0.391,0.024,8,56).translate(0,0,0.036));
    // A hinged brooch pin on the back is visible when walking around the badge.
    trim.push(block(0,0.058,-0.07,0.415,0.056,0.024),
      rod(point(-0.194,0.058,-0.101),point(0.194,0.058,-0.101),0.009));
    for (const s of [-1,1]) trim.push(bead(s*0.186,0.058,-0.087,0.029));
    for (const s of [-1,1]) trim.push(bead(s*0.239,-0.036,0.066,0.055,0.032,0.01,20));
  }
  part(root,face,material);
  const eye = new T.Group();
  eye.position.set(0.147,0.081,0.07);
  root.add(eye);
  const ink = finish(lake ? '#482413' : '#43213b');
  part(eye,bead(0,0,0,0.035,0.063,0.014,20),ink,1);
  features.push(bead(-0.147,0.081,0.07,0.035,0.063,0.014,20));
  if (!lake) {
    const glint = finish('white');
    part(eye,bead(-0.009,0.022,0.014,0.011),glint,1);
    part(root,bead(-0.156,0.103,0.084,0.011),glint,1);
  }
  const smile = Array.from({length:11},(_,i) => {
    const a = (i-5)*0.221;
    return point(0.187*Math.sin(a),0.012-0.187*Math.cos(a),0.068);
  });
  features.push(strand(smile,0.019,20,8),bead(...smile[0].toArray(),0.019),bead(...smile.at(-1).toArray(),0.019));
  part(root,join(features),ink,1);
  part(root,join(trim),finish(lake ? '#d69b54' : '#ff6d62',{metalness:0.56}),1);
  return {root,color:'#ffd479',animate(age,night,response) {
    const t=response?.age??1;
    const wink=T.MathUtils.smoothstep(t,0,0.1)*(1-T.MathUtils.smoothstep(t,0.33,0.52));
    eye.scale.set(1+0.45*wink,1-0.86*wink,1);
    root.rotation.z=0.36*(response?.sway??0);
  }};
}
