// South China University of Technology
// December 12, 2026 20:56 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { texture, rng } from '../model.js';
import { TAU, bead, join, modelStyle, part, patch, point, ring, strand, turn } from './forms.js';

export const UMBRELLA = Object.freeze({radius:0.94,rise:0.40,minimumY:1.05});

function canopyPrint(lake,sectors) {
  const map = texture(1024,256,(c,w,h) => {
    const rand = rng(506), step = w/sectors;
    for (let i=0; i<sectors; i++) {
      const x = i*step;
      const g = c.createLinearGradient(x,0,x+step,0);
      g.addColorStop(0,lake ? '#194551' : '#a6283e');
      g.addColorStop(0.48,lake ? '#387984' : (i%2 ? '#ff5963' : '#ef3b4e'));
      g.addColorStop(1,lake ? '#215767' : '#b83944');
      c.fillStyle = g; c.fillRect(x,0,step+1,h);
      c.fillStyle = lake ? '#092b35' : '#751431';
      c.fillRect(x,0,2,h);
      if (lake) {
        c.fillStyle = '#a5d5c191';
        for (let j=0; j<h; j+=4) c.fillRect(x+3,j,1,2);
      }
    }
    if (lake) {
      for (let i=0;i<24000;i++) {
        c.fillStyle = i%2 ? '#badddf24' : '#15253226';
        c.fillRect(rand()*w,rand()*h,1,1.5);
      }
      c.fillStyle = '#dba05e'; c.fillRect(0,10,w,3);
    } else {
      c.fillStyle = '#ffe7c2'; c.fillRect(0,13,w,8);c.fillRect(0,73,w,3);c.fillRect(0,183,w,13);
      c.fillStyle = '#741732'; c.fillRect(0,0,w,7);c.fillRect(0,203,w,53);
      for (let j=0;j<sectors;j++) {
        c.save();c.translate((j+0.5)*step,46);c.scale(1,1.47);
        for (let i=0;i<5;i++) {
          c.rotate(TAU/5);
          c.fillStyle = '#ffe4ca';
          c.beginPath(); c.moveTo(0,-1); c.quadraticCurveTo(10,-9,3,-15);
          c.lineTo(0,-12); c.lineTo(-3,-15); c.quadraticCurveTo(-10,-9,0,-1); c.fill();
        }
        c.restore();
      }
    }
  });
  map.userData.ownedByMagic = true;
  return map;
}

function canopyMesh(steps, rows, sample) {
  const g = patch(steps,rows,sample);
  // At the apex a row collapses to a point. Drop the zero-area half
  // of each quad, and weld the shading across the print's UV seam.
  const indices = [];
  for (let i=0;i<g.index.count;i+=3) {
    if (i<steps*6 && i%6===0) continue;
    indices.push(g.index.array[i],g.index.array[i+1],g.index.array[i+2]);
  }
  g.setIndex(indices);
  g.computeVertexNormals();
  const normals = g.attributes.normal;
  for (let i=0;i<=steps;i++) normals.setXYZ(i,0,1,0);
  for (let j=1;j<=rows;j++) {
    const a = j*(steps+1), b = a+steps;
    const n = point().fromBufferAttribute(normals,a).add(point().fromBufferAttribute(normals,b)).normalize();
    normals.setXYZ(a,n.x,n.y,n.z);
    normals.setXYZ(b,n.x,n.y,n.z);
  }
  return g;
}

export function makeUmbrella(position,scale,yaw,style = modelStyle()) {
  const {lake,finish} = style;
  const root = new T.Group(), ribs = [], edging = [], wood = [];
  root.name = lake ? 'Storm umbrella' : 'Sakura wagasa';
  root.position.copy(position);
  root.rotation.y = yaw;
  root.scale.setScalar(scale);
  const sectors = lake ? 8 : 20, steps = lake ? 80 : 100;
  // Both canopies follow the same paraboloid as the snow collision query.
  const surface = (u,v) => {
    const a = -TAU*u, slack = Math.sin(a*sectors*0.5)**2;
    const r = UMBRELLA.radius*v*(1-(lake ? 0.042 : 0.008)*v*slack);
    const y = UMBRELLA.rise*(1-(r/UMBRELLA.radius)**2)-(lake ? 0.024 : 0.007)*slack*v*v;
    return [Math.sin(a)*r,y,Math.cos(a)*r];
  };
  const print = canopyPrint(lake,sectors);
  const fabric = finish('#ffffff',{side:T.DoubleSide,map:print,roughness:0.91,
    emissive:'#fff3df',emissiveMap:print,emissiveIntensity:lake ? 0.035 : 0.13});
  const canopy = canopyMesh(steps,14,surface);
  part(root,canopy,fabric).name = 'canopy';
  const outline = Array.from({length:steps},(_,i)=>point(...surface(i/steps,1)));
  const brass = finish(lake ? '#d49748' : '#ffbd67',{metalness:0.43,roughness:0.4});
  part(root,strand(outline,lake ? 0.009 : 0.013,steps,6,true),brass).name = 'rim';
  for (let i=0;i<sectors;i++) {
    const line = [];
    for (let j=0;j<=8;j++) {
      const p = point(...surface(i/sectors,j/8*0.986));
      p.y -= 0.014;
      line.push(p);
    }
    ribs.push(strand(line,lake ? 0.011 : 0.007,12,5));
    ribs.push(strand([point(0,-0.078,0),line[5]],lake ? 0.007 : 0.005,2,5));
    edging.push(bead(...surface(i/sectors,1),lake ? 0.019 : 0.013,0.023,0.014,6));
  }
  ribs.push(turn([[0,-0.13],[0.026,-0.13],[0.044,-0.084],[0.05,-0.053],[0.026,-0.04],[0,-0.04]],16));
  wood.push(new T.CylinderGeometry(0.019,0.023,1.2,12).translate(0,-0.16,0));
  if (lake) {
    ribs.push(turn([[0,0.38],[0.053,0.38],[0.049,0.413],[0.025,0.426],[0.018,0.52],[0,0.531]],20));
    // Overlapping vent, held just above the rain fly.
    const vent = canopyMesh(steps,6,(u,v)=>{
      const [x,y,z] = surface(u,v*0.34);
      return [x,y+0.014+0.022*v*v,z];
    });
    part(root,vent,finish('#2b6572',{side:T.DoubleSide,roughness:0.83}));
    const grip = [point(0,-0.657,0),point(0,-0.85,0),point(0.075,-0.969,0),
      point(0.191,-0.96,0),point(0.253,-0.893,0),point(0.261,-0.823,0)];
    wood.push(strand(grip,0.041,24,10),bead(0.261,-0.823,0,0.041));
    edging.push(new T.CylinderGeometry(0.044,0.044,0.071,14).translate(0,-0.661,0),
      ring(0.042,0.006,-0.734,16),bead(0.261,-0.85,0,0.043,0.01,0.043));
  } else {
    wood.push(turn([[0,0.383],[0.094,0.383],[0.093,0.418],[0.051,0.439],[0.047,0.482],[0,0.492]],20));
    wood.push(turn([[0,-0.941],[0.039,-0.941],[0.039,-0.701],[0.03,-0.646],[0,-0.646]],16));
    edging.push(ring(0.05,0.008,0.454),ring(0.04,0.006,-0.931),ring(0.037,0.007,-0.693));
    const tassel = strand([point(0,-0.81,0),point(0.099,-0.87,0),point(0.101,-0.945,0)],0.008);
    part(root,join([tassel,turn([[0,-0.095],[0.037,-0.095],[0.021,0],[0,0]],10)
      .translate(0.101,-0.936,0)]),finish('#e73342'));
  }
  part(root,join(wood),finish(lake ? '#7b4022' : '#421d31',{roughness:0.38}));
  part(root,join(ribs),finish(lake ? '#60727a' : '#b47943',{roughness:0.47,metalness:lake ? 0.74 : 0.02}),1).name = 'ribs';
  part(root,join(edging),brass,1);
  return {root,scale,dispose(){
    print.dispose();
    root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  }};
}
