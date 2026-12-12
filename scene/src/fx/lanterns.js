// South China University of Technology
// December 12, 2026 20:48 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { texture } from '../model.js';
import { TAU, bead, join, part, point, ring, strand, turn } from './forms.js';

function paperLamp(root, style) {
  const lacquer = style.finish('#452635'), brass = style.finish('#ffc55c');
  const frame = [], details = [];
  const profile = [];
  for (let i=0; i<=40; i++) {
    const y = (i/40-0.5)*0.636;
    const r = 0.169+0.104*Math.sqrt(1-(y/0.32)**2)+(i%2 ? 0.004 : 0);
    profile.push([r,y]);
  }
  const paper = texture(512,256,(c,w,h) => {
    const g = c.createLinearGradient(0,0,0,h);
    for (const [t,col] of [[0,'#991e2e'],[0.17,'#ef392c'],[0.5,'#ff9f45'],[0.83,'#ef392c'],[1,'#991e2e']]) g.addColorStop(t,col);
    c.fillStyle = g; c.fillRect(0,0,w,h);
    c.fillStyle = '#7e141947';
    for (let i=0;i<=20;i++) c.fillRect(0,i*12.8,w,2);
    for (let k=0;k<4;k++) {
      c.save();c.translate(64+k*128,128);
      c.fillStyle = '#fff0ca';
      for (let i=0;i<5;i++) {
        c.rotate(TAU/5);
        c.beginPath(); c.moveTo(0,-4); c.bezierCurveTo(6,-18,28,-57,6,-68);
        c.lineTo(0,-60); c.lineTo(-6,-68); c.bezierCurveTo(-28,-57,-6,-18,0,-4); c.fill();
      }
      c.restore();
    }
  });
  paper.userData.ownedByMagic = true;
  const mat = style.finish('#ffffff',{map:paper,emissiveMap:paper,emissive:'#ffffff',emissiveIntensity:0.42});
  part(root,turn(profile,40),mat);
  for (const side of [-1,1]) {
    frame.push(new T.CylinderGeometry(0.196,0.196,0.066,32).translate(0,0.331*side,0));
    details.push(ring(0.196,0.009,0.333*side));
  }
  frame.push(strand([point(-0.133,0.36,0),point(0,0.521,0),point(0.133,0.36,0)],0.012,22));
  details.push(bead(0,-0.394,0,0.045));
  const tassel = new T.Group();
  tassel.position.y = -0.424;
  root.add(tassel);
  part(tassel,turn([[0,-0.183],[0.058,-0.18],[0.031,-0.027],[0.019,0],[0,0]],12),style.finish('#d83235'));
  part(tassel,ring(0.03,0.007,-0.028),brass);
  part(root,join(frame),lacquer);
  part(root,join(details),brass,1);
  return {mat,tassel};
}

function stormLamp(root, style) {
  const frame = [], rims = [];
  const metal = style.finish('#204b47',{metalness:0.63,roughness:0.29});
  const brass = style.finish('#c18847',{metalness:0.78,roughness:0.26});
  frame.push(turn([[0,-0.435],[0.221,-0.435],[0.236,-0.415],[0.234,-0.387],[0.213,-0.374],
    [0.207,-0.288],[0.159,-0.244],[0.112,-0.236],[0,-0.236]]));
  frame.push(turn([[0,0.181],[0.232,0.181],[0.239,0.198],[0.192,0.218],
    [0.156,0.255],[0.142,0.316],[0.174,0.331],[0.171,0.349],[0.124,0.374],[0,0.374]]));
  for (const side of [-1,1]) {
    frame.push(strand([point(0.152*side,-0.315,0),point(0.257*side,-0.18,0),
      point(0.26*side,0.152,0),point(0.203*side,0.297,0),point(0.123*side,0.314,0)],0.028,20,8));
    rims.push(bead(0.253*side,0.138,0,0.031,0.031,0.04));
    for (const s of [-1,1]) {
      rims.push(strand([point(0.127*side,-0.231,0),point(0.115*side,-0.131,0.151*s),
        point(-0.09*side,0.07,0.122*s),point(-0.158*side,0.184,0)],0.007,16,5));
    }
  }
  rims.push(strand([point(-0.267,0.131,0),point(-0.285,0.427,0),point(0,0.603,0),
    point(0.285,0.427,0),point(0.267,0.131,0)],0.012,28,7));
  rims.push(ring(0.231,0.009,-0.392),ring(0.211,0.008,-0.304),ring(0.234,0.009,0.194),
    turn([[0,-0.245],[0.11,-0.245],[0.077,-0.17],[0,-0.17]]));
  part(root,join(frame),metal);
  part(root,join(rims),brass);
  const glass = new T.MeshPhysicalMaterial({color:'#ffecc5',roughness:0.12,metalness:0.14,
    clearcoat:1,transparent:true,opacity:0.27,depthWrite:false,envMapIntensity:1.3});
  part(root,turn([[0.096,-0.24],[0.152,-0.204],[0.184,-0.148],[0.192,-0.07],
    [0.179,0.022],[0.154,0.093],[0.155,0.19]],40),glass,1);
  const mat = style.finish('#fff0bd',{emissive:'#ff9d32',emissiveIntensity:2});
  const flame = part(root,turn([[0,0],[0.038,0.01],[0.047,0.059],[0.033,0.111],[0,0.214]],14),mat,1);
  flame.position.y = -0.174;
  return {mat,flame};
}

export function makeLantern(style, glowMap) {
  const root = new T.Group();
  root.name = style.lake ? 'Storm lantern' : 'Sakura lantern';
  const {mat,flame,tassel} = style.lake ? stormLamp(root,style) : paperLamp(root,style);
  const glow = new T.Sprite(new T.SpriteMaterial({map:glowMap,color:'#ff982d',blending:T.AdditiveBlending,
    transparent:true,depthWrite:false,fog:false}));
  glow.layers.set(1);
  glow.position.y = style.lake ? -0.039 : 0;
  glow.scale.setScalar(style.lake ? 0.77 : 1.27);
  root.add(glow);
  return {root,color:'#ffae55',animate(age,night,response) {
    const heat = response?.heat??0, sway = response?.sway??0;
    const flicker = 1+Math.sin(age*11)*0.038+Math.cos(age*19.1)*0.026;
    if (flame) {
      flame.scale.y = flicker*(1+0.36*heat);
      flame.rotation.z = 0.079*Math.sin(age*7)-0.41*sway;
    }
    if (tassel) tassel.rotation.z = Math.sin(age*2.18)*0.17 - 0.62*sway;
    root.rotation.z = Math.sin(age*2.18-0.4)*0.061+0.42*sway;
    mat.emissiveIntensity = (style.lake ? 2.7 : 0.46+night*0.52)*flicker*(1+1.14*heat);
    glow.scale.setScalar((style.lake ? 0.77 : 1.27)*(1+heat*0.56));
    glow.material.opacity = Math.min(1,(style.lake ? 0.61 : 0.22+night*0.39)*flicker+heat*0.32);
  }};
}
