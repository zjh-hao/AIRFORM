// South China University of Technology
// December 12, 2026 20:47 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { buildBird, coatMaterial } from '../lake/world/fauna.js';
import { join, part } from './forms.js';

// Folded paper panels with actual ridges and differently coloured reverses.
function paper(faces) {
  const pos = [], colors = [];
  for (const [color,...vertices] of faces) {
    const c = new T.Color(color);
    for (const p of vertices) {
      pos.push(...p);
      colors.push(c.r,c.g,c.b);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

function crane(style) {
  const group = new T.Group(), body = new T.Group(), wings = [];
  group.add(body);
  const mat = style.finish('#ffffff',{side:T.DoubleSide,vertexColors:true,emissive:'#ffb5ae',emissiveIntensity:0.13});
  const ruby = '#dd3036', blush = '#ff937c', white = '#fff2d7', fold = '#de986e', gold = '#ffbb40';
  const chest = [0.23,0.032,0], rump = [-0.21,0.024,0], tip = [0,0.206,0], keel = [0,-0.13,0];
  const nape = [0.352,0.412,0], bill = [0.55,0.279,0], tail = [-0.57,0.341,0];
  for (const side of [1,-1]) {
    const rib = [0,0.028,side*0.131], chin = [0.384,0.342,side*0.026];
    const neck = [0.122,0.07,side*0.063], back = [-0.13,0.1,side*0.047];
    part(body,paper([[white,chest,keel,rib],[blush,rump,rib,keel],[white,tip,rump,rib],[gold,tip,rib,chest],
      [fold,rump,tail,back],[white,tail,back,tip],[white,neck,nape,chest],[blush,chest,nape,chin],
      [ruby,nape,bill,chin],[fold,neck,chest,rib],[blush,back,rib,rump]]),mat);
    const shoulder = new T.Group();
    const ridge = [-0.058,0.055,side*0.34], wingtip = [-0.279,0.158,side*0.78];
    const edge = [-0.332,0.029,side*0.318], leading = [0.187,0.02,side*0.232];
    part(shoulder,paper([[white,rib,leading,chest],[blush,rib,leading,ridge],[ruby,ridge,leading,wingtip],
      [white,ridge,wingtip,edge],[ruby,rump,edge,ridge],[gold,rib,rump,ridge],[white,rib,ridge,chest]]),mat);
    body.add(shoulder);
    wings.push({side,shoulder});
  }
  return {group,body,wings};
}

export function makeBird(style) {
  const {group:root,body,wings} = style.lake ? buildBird('gull') : crane(style);
  root.name = style.lake ? 'Lake gull' : 'Paper crane';
  if (style.lake) {
    // The lake wildlife builder leaves the body parts for its scene batcher.
    // Bake only this bird, keeping the two wing joints free.
    const pieces = body.children.filter(m => m.isMesh);
    const geos = pieces.map(m => {
      m.removeFromParent();
      m.material.dispose();
      return m.geometry;
    });
    part(body,join(geos),coatMaterial());
    for (const {shoulder} of wings) shoulder.children[0].material.map.userData.ownedByMagic = true;
  }
  return {root,color:'#ffeec6',animate(age) {
    const phase = age*(style.lake ? 10.4 : 4.8);
    const strength = 0.7+0.3*Math.cos(age*1.7);
    for (const {side,shoulder,wrist} of wings) {
      shoulder.rotation.x = -side*(0.25+0.47*strength*Math.sin(phase));
      if (wrist) {
        wrist.rotation.x = -side*(-0.36+0.44*strength*Math.sin(phase-0.97));
        wrist.rotation.y = -side*(0.1+0.12*strength*Math.cos(phase));
      }
    }
    body.position.y = -0.028*Math.sin(phase)*strength;
  }};
}
