// South China University of Technology
// December 12, 2026 20:36 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { TAU, accent, bead, join, part, patch, point, ring, strand, tint, turn } from './forms.js';

function risingHalo(root, lake) {
  const stars = [tint(ring(.59,.009,0,64),'#ffbb32'),tint(ring(.53,.005,.024,64),'#fff2ab')];
  const sparks = [];
  for (let i=0;i<12;i++) {
    const angle = i*TAU/12;
    const star = (w,h) => new T.OctahedronGeometry(1).scale(w,h,.017).translate(0,0,.59).rotateY(angle);
    stars.push(tint(star(.025,i%2 ? .068 : .112),'#fff3bc'),tint(star(.063,.017),'#ffcb47'));
    const y = .09 + .3*Math.sin(i*2.4);
    sparks.push(tint(new T.OctahedronGeometry(1).scale(.016,.053,.016)
      .translate(0,y,.47+.10*(i%3)).rotateY(angle+.13),'#ffe382'));
  }
  const gain = lake ? 1.65 : 1.25;
  const halo = accent(root,stars,gain), glints = accent(root,sparks,gain);
  halo.name = 'Coronation halo';
  return t => {
    halo.visible = glints.visible = t<1.65;
    if (!halo.visible) return;
    const rise = T.MathUtils.smootherstep(t,0,.78);
    halo.position.y = .12+.50*rise+.12*t;
    halo.scale.setScalar(.54+.46*rise);
    halo.material.opacity = T.MathUtils.smoothstep(t,0,.17)*(1-T.MathUtils.smoothstep(t,.85,1.65));
    glints.position.y = .12+t*.66;
    glints.scale.setScalar(.75+.33*t);
    glints.material.opacity = halo.material.opacity;
  };
}

function jewel(size, lake) {
  const sides = lake ? 10 : 6;
  const blank = turn([[0,-0.025],[1,-0.005],[1,0.011],[0.72,0.033],[0.44,0.046],[0,0.046]],sides);
  const g = blank.toNonIndexed();
  blank.dispose();
  g.scale(size,1,size*1.42).rotateX(Math.PI/2);
  g.computeVertexNormals();
  const colors = [];
  for (let i=0; i<g.attributes.position.count; i+=3) {
    const shade = 0.52 + Math.sin(i*2.72)*0.24;
    const c = new T.Color(shade,shade,shade);
    if (i%33 === 0) c.multiplyScalar(2.1);
    for (let k=0;k<3;k++) colors.push(c.r,c.g,c.b);
  }
  return g.setAttribute('color', new T.Float32BufferAttribute(colors,3));
}

// A continuous, hollow coronet. The lathed mouldings sit on the skirt, the
// openwork follows the changing radius of the flared points above it.
export function makeCrown(style) {
  const {lake,finish} = style;
  const root = new T.Group();
  root.name = lake ? 'Filigree diadem' : 'Sakura coronet';
  const n = lake ? 8 : 5, pitch = TAU/n;
  const gold = lake ? '#e2b161' : '#ffbc46', light = lake ? '#f6d793' : '#fff19f';
  const dark = lake ? '#664627' : '#af532c';
  const metal = finish('#ffffff',{metalness:0.82,roughness:0.27,vertexColors:true,
    emissive:'#ffb038',emissiveIntensity:0.09,side:T.DoubleSide});
  const detail = finish('#ffffff',{metalness:0.67,roughness:0.29,vertexColors:true,side:T.DoubleSide});
  const accents = lake ? ['#057367','#861931'] : ['#ff456f','#26c9e5'];
  const gemMats = accents.map(color => finish(color,{emissive:color,emissiveIntensity:0.25,
    roughness:0.12,metalness:0.19,vertexColors:true}));
  const body = [], trim = [], stones = [[],[]];
  const profile = [[0.347,-0.102],[0.373,-0.102],[0.382,-0.087],[0.379,-0.075],
    [0.392,0.032],[0.401,0.055],[0.397,0.067],[0.372,0.064],[0.347,-0.085],[0.347,-0.102]];
  body.push(tint(turn(profile,n*12),gold));
  for (const [r,w,y,col] of [[0.379,0.012,-0.089,light],[0.381,0.006,-0.07,dark],
    [0.396,0.009,0.031,dark],[0.398,0.014,0.054,light]]) {
    trim.push(tint(ring(r,w,y,n*12),col));
  }
  const radius = y => 0.386+0.19*y;
  const polar = (a,y,offset=0) => point(Math.sin(a)*(radius(y)+offset), y, Math.cos(a)*(radius(y)+offset));
  const crest = a => {
    const tip = (1 + Math.cos(n*a))*0.5;
    return (lake ? 0.081 : 0.102) + tip**1.62*(lake ? 0.111 : 0.255);
  };
  // Offset the inner skin, then bridge both skins at the edge.
  for (const depth of [0,-0.022]) {
    body.push(tint(patch(n*22,4,(u,v) => {
      const a = u*TAU, y = 0.052 + v*(crest(a)-0.052);
      return polar(a,y,depth).toArray();
    }),depth ? dark : gold));
  }
  body.push(tint(patch(n*22,1,(u,v) => polar(u*TAU,crest(u*TAU),-v*0.022).toArray()),light));
  const rim = Array.from({length:n*20},(_,i) => polar(i*pitch/20,crest(i*pitch/20),-0.008));
  trim.push(tint(strand(rim,0.012,n*24,6,true),light));

  for (let i=0; i<n; i++) {
    const a = i*pitch, half = a+pitch/2;
    const h = lake ? (i%2 ? 0.27 : 0.36) : 0.40;
    const gemY = lake ? 0.122 : 0.155, size = lake ? 0.041 : 0.07;
    const mount = (g,y,offset,angle=a) => g.rotateX(0.18).translate(0,y,radius(y)+offset).rotateY(angle);
    for (const sign of [-1,1]) {
      // Paired stems form a leaf-shaped opening around each finial.
      const arc = [[0,0.061],[0.24,0.138],[0.21,h*0.68],[0,h]].map(([u,y]) => polar(a+u*sign*pitch,y,0.004));
      trim.push(tint(strand(arc,lake ? 0.009 : 0.015,14),light));
      if (lake) {
        const scroll = [[0.41,0.053],[0.37,0.116],[0.25,0.148],[0.18,0.107],[0.26,0.095]]
          .map(([u,y]) => polar(a+u*sign*pitch,y,0.015));
        trim.push(tint(strand(scroll,0.006,12,5),gold));
      }
    }
    trim.push(tint(mount(new T.TorusGeometry(size+0.005,0.011,6,16).scale(1,1.4,1),gemY,0.015),light));
    stones[i%2].push(mount(jewel(size,lake),gemY,0.019));
    const pearl = lake ? 0.026 : 0.046;
    trim.push(tint(bead(...polar(a,h).toArray(),pearl,pearl,pearl,12),lake ? '#fff1cf' : '#fff4bd'));
    trim.push(tint(mount(new T.TorusGeometry(0.039,0.008,6,12),-0.018,0.01,half),light));
    stones[(i+1)%2].push(mount(jewel(0.032,lake).scale(1,0.77,0.61),-0.018,0.013,half));
    for (const side of [-1,1]) {
      const b = half + side*pitch*0.245;
      trim.push(tint(bead(...polar(b,-0.017,0.006).toArray(),0.013),light));
    }
  }
  part(root,join(body),metal);
  part(root,join(trim),detail,1);
  stones.forEach((pieces,i) => part(root,join(pieces),gemMats[i],1));
  const halo = risingHalo(root,lake);
  function animate(night,response) {
    const t = response?.age ?? Infinity;
    halo(t);
    metal.emissiveIntensity = (lake ? .045 : .13)+night*.16+.54*(response?.heat ?? 0);
    gemMats.forEach((mat,i) => {
      const pulse = Math.max(0, 1-Math.abs(t-.18-i*.31)/.34);
      mat.emissiveIntensity = .24+night*.38+(response?.heat ?? 0)+pulse*3;
    });
  }
  return {root,animate};
}
