// South China University of Technology
// December 12, 2026 20:59 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { rng } from '../model.js';

// In the lake's HDR sky a small solar disc and diffraction spikes have
// enough energy for the bloom pass. The town keeps its gold drawn rays.
export const lakeSun = `
vec3 shade(vec2 p){
  float r=length(p);
  float disc=1.-smoothstep(.091-fwidth(r),.091+fwidth(r),r);
  float limb=exp(-max(0.,r-.09)*14.);
  return vec3(1.,.91,.72)*(disc*5.+limb*.85)+vec3(1.,.76,.52)*.26*exp(-3.8*r);
}`;
export const lakeStar = `
uniform float uFxTwinkle;
vec3 shade(vec2 p){
  float d=length(p);
  vec2 axes=abs(p);
  float spike=exp(-min(axes.x,axes.y)*53.-d*3.);
  return vec3(.84,.92,1.)*(exp(-d*d*120.)*4.+.38*exp(-d*5.)+spike*uFxTwinkle);
}`;

export function crescent(glowMap) {
  const root = new T.Group(), shape = new T.Shape();
  shape.moveTo(1.64,2.55);
  shape.bezierCurveTo(-1.32,3.44,-3.25,1.29,-2.93,-0.71);
  shape.bezierCurveTo(-2.53,-3.04,0.46,-3.88,2.39,-1.64);
  shape.bezierCurveTo(-0.71,-2.39,-1.68,1.54,1.64,2.55);
  const geo = new T.ExtrudeGeometry(shape,{depth:0.16,bevelThickness:0.07,bevelSize:0.04,bevelSegments:3,curveSegments:36});
  const disc = new T.Mesh(geo,new T.MeshBasicMaterial({color:'#fff3b0',transparent:true,fog:false,toneMapped:false}));
  const g = new T.Sprite(new T.SpriteMaterial({map:glowMap,color:'#ffda90',opacity:0.25,
    blending:T.AdditiveBlending,depthWrite:false,toneMapped:false,fog:false}));
  g.scale.set(12,12,1);
  root.add(disc,g);
  return {root,disc,g};
}

// Bake a small density field per placed cloud. Fixed-size storage and one
// draw per cloud, with no per-frame noise generation or fullscreen pass.
function cloudVolume(seed,puffs) {
  const w=48,h=26,d=28, data=new Uint8Array(w*h*d);
  const random=rng(seed), noise=Float32Array.from({length:4096},()=>random()-0.5);
  const at=(x,y,z)=>noise[(x&15)+((y&15)<<4)+((z&15)<<8)];
  const mix=T.MathUtils.lerp;
  function sample(x,y,z) {
    const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
    const a=x-i,b=y-j,c=z-k;
    const slice=l=>mix(mix(at(i,j,l),at(i+1,j,l),a),mix(at(i,j+1,l),at(i+1,j+1,l),a),b);
    return mix(slice(k),slice(k+1),c);
  }
  let index=0;
  for(let k=0;k<d;k++)for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=((i+0.5)/w-0.5)*5.2,y=((j+0.5)/h-0.5)*2.9+0.64,z=((k+0.5)/d-0.5)*3;
    let field=-5;
    for(const [cx,cy,cz,r] of puffs){
      const gap=r-Math.sqrt((cx-x)**2+(cy-y)**2+(cz-z)**2);
      field=Math.max(field,gap)+Math.max(0,0.21-Math.abs(field-gap))*0.24;
    }
    const rough=sample(3*x,3*y,3*z)*0.51+sample(6*x,6*y,6*z)*0.33+sample(12*x,12*y,12*z)*0.17;
    field=Math.min(field,y+0.46)+rough;
    const edge=Math.min(i,j,k,w-1-i,h-1-j,d-1-k);
    data[index++]=255*T.MathUtils.smoothstep(field,-0.16,0.26)*Math.min(1,edge/2);
  }
  const map=new T.Data3DTexture(data,w,h,d);
  map.format=T.RedFormat;
  map.minFilter=map.magFilter=T.LinearFilter;
  map.unpackAlignment=1; map.needsUpdate=true;
  return map;
}

export function lakeCloud(proxyMaterial,seed,scale,puffs) {
  const map=cloudVolume(seed,puffs);
  const root=new T.Group();
  const mat=new T.ShaderMaterial({
    uniforms:{density:{value:map},day:{value:1},flash:{value:0}},
    transparent:true,depthWrite:false,side:T.FrontSide,
    vertexShader:`
      varying vec3 vEntry;
      varying vec3 vRay;
      void main() {
        vEntry=position+0.5;
        vRay=position-(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      precision highp sampler3D;
      uniform sampler3D density;
      uniform float day,flash;
      varying vec3 vEntry;
      varying vec3 vRay;
      void main() {
        vec3 dir=normalize(vRay);
        vec3 farSide=(step(vec3(0.),dir)-vEntry)/(dir+vec3(1.e-7));
        float ds=clamp(min(farSide.x,min(farSide.y,farSide.z)),0.,1.74)/28.;
        vec3 p=vEntry+dir*(ds*0.5);
        float alpha=0.;
        vec3 rgb=vec3(0.);
        for(int i=0;i<28;i++){
          float m=texture(density,p).r;
          if(m>.01) {
            float shadow=texture(density,p+vec3(-.043,.125,.024)).r;
            float lit=clamp(.34+.80*p.y-.40*shadow,0.,1.);
            vec3 color=mix(vec3(.30,.40,.56),vec3(1.73,1.67,1.55),lit);
            color=mix(vec3(.037,.064,.115)*(.55+lit),color,day);
            color+=flash*vec3(2.9,3.2,4.8)*(1.-p.y);
            float contribution=(1.-alpha)*(1.-exp(-m*ds*9.));
            alpha+=contribution; rgb+=color*contribution;
            if(alpha>.993) break;
          }
          p+=dir*ds;
        }
        if(alpha<.01) discard;
        gl_FragColor=vec4(rgb/alpha,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // Pick the approximate mass, excluding the transparent corners of the box.
  const volume=new T.Mesh(new T.BoxGeometry(1,1,1),mat);
  volume.position.y=0.64; volume.scale.set(5.2,2.9,3);
  const hit=new T.Mesh(new T.SphereGeometry(1,22,12).scale(2.09,1.03,1.1).translate(0,0.64,0),proxyMaterial);
  root.add(volume,hit);root.scale.setScalar(scale);
  volume.layers.set(1);hit.layers.set(1);
  return {root,mat,outline:volume,puffs:hit,scale,seed,flash:0,map};
}
