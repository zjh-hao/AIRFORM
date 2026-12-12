import * as T from 'three';
import {rng} from './model.js';

import { UMBRELLA } from './fx/umbrellas.js';
export { UMBRELLA, makeUmbrella } from './fx/umbrellas.js';
const tau = 2*Math.PI;

// Soft flakes: a bright core that feathers out. fade thins the flakes toward the
// rim and the top of each fall so the zone has no visible cylinder edge.
const snowVert=`
attribute float size;
attribute float bounced;
attribute float fade;
varying float vBounce;
varying float vAlpha;
uniform float pixelHeight;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mv;
  float px=size*pixelHeight/max(.10,-mv.z);
  gl_PointSize=clamp(px,2.5,12.);
  vBounce=bounced;
  // Flakes smaller than the 2.5 px floor fade instead of all looking the same size.
  vAlpha=fade*clamp(px/2.5,.5,1.)*(1.-.3*smoothstep(31.,65.,-mv.z));
}`;
const snowFrag=`
varying float vBounce;
varying float vAlpha;
void main(){
  float a=length(gl_PointCoord-.5)*2.;
  float mask=min(1.,1.25*exp(-a*a*2.2))*(1.-smoothstep(.8,1.,a));
  if(mask*vAlpha<.02)discard;
  vec3 color=mix(vec3(.9,.95,1.),vec3(1.,.9,.76),vBounce);
  gl_FragColor=vec4(color,mask*vAlpha);
  #include <colorspace_fragment>
}`;

export class SnowField {
  constructor(parent,quality){
    this.groundAt=quality.groundAt??(()=>0);
    this.capacity=quality.snow;
    this.perField=quality.snowPerField;
    this.zones=[];
    this.random=rng(9173);
    this.hits=0;
    this.hitsByUmbrella={};
    this.pos=new Float32Array(this.capacity*3);
    this.sizes=new Float32Array(this.capacity);
    this.bounced=new Float32Array(this.capacity);
    this.fade=new Float32Array(this.capacity);
    this.geo=new T.BufferGeometry();
    this.geo.setAttribute('position',new T.BufferAttribute(this.pos,3).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('size',new T.BufferAttribute(this.sizes,1).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('bounced',new T.BufferAttribute(this.bounced,1).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('fade',new T.BufferAttribute(this.fade,1).setUsage(T.DynamicDrawUsage));
    this.geo.setDrawRange(0,0);
    const mat=new T.ShaderMaterial({
      uniforms:{pixelHeight:{value:720}},vertexShader:snowVert,fragmentShader:snowFrag,
      transparent:true,depthWrite:false,toneMapped:false
    });
    this.points=new T.Points(this.geo,mat);this.points.layers.set(1);this.points.frustumCulled=false;this.points.renderOrder=4;
    parent.add(this.points);
  }
  addZone(position,scale,id){
    const floor=this.groundAt(position.x,position.z);
    const radius=3.40*scale,top=Math.min(floor+14,Math.max(floor+4.7,position.y+2.55*scale));
    const count=Math.min(this.perField,Math.round(this.perField*(.62+scale*.38)));
    if(this.zones.length===3)this.zones.shift();
    const zone={id,x:position.x,z:position.z,radius,top,floor,flakes:[]};
    for(let i=0;i<count;i++){
      const flake={};
      this.recycle(zone,flake,true);
      zone.flakes.push(flake);
    }
    this.zones.push(zone);
  }
  recycle(zone,flake,initial=false){
    const r=this.random,angle=r()*tau,d=Math.sqrt(r())*(zone.radius-.2);
    flake.x=zone.x+Math.cos(angle)*d;
    flake.y=initial?zone.floor+.14+r()*(zone.top-zone.floor-.14):zone.top-r()*.07*(zone.top-zone.floor);
    flake.z=zone.z+Math.sin(angle)*d;
    flake.speed=.59+r()*1.59;flake.phase=r()*tau;
    flake.size=.03+r()**1.5*.085;
    flake.kick=0;flake.vx=0;flake.vy=0;flake.vz=0;
  }
  resize(height){this.points.material.uniforms.pixelHeight.value=height*.85;}
  reset(){
    this.zones.length=0;this.hits=0;this.hitsByUmbrella={};this.geo.setDrawRange(0,0);
  }
  inspect(){
    return {zones:this.zones.map(z=>({id:z.id,x:z.x,z:z.z,radius:z.radius,top:z.top})),
      flakes:this.geo.drawRange.count,hits:this.hits,hitsByUmbrella:{...this.hitsByUmbrella}};
  }
  step(dt,umbrellas){
    if(!this.zones.length)return;
    let index=0;
    for(const zone of this.zones)for(const f of zone.flakes){
      if(index>=this.capacity)break;
      f.phase+=dt*.66;
      const x0=f.x,y0=f.y,z0=f.z;
      const bounce=f.kick>0;
      if(bounce){
        f.kick-=dt;f.vy-=dt*3.4;
        f.x+=f.vx*dt;f.y+=f.vy*dt;f.z+=f.vz*dt;
      }else{
        f.x+=(.108+Math.sin(f.phase)*.182)*dt;
        f.y-=f.speed*dt;
        f.z+=Math.cos(f.phase*.82)*.17*dt;
      }
      if(!bounce&&f.y<y0){
        let nearest=2,hit=null;
        for(const u of umbrellas){
          const p=u.root.position,R=UMBRELLA.radius*u.scale,H=UMBRELLA.rise*u.scale;
          if(f.y>p.y+H||y0<p.y)continue;
          const offX=f.x-p.x,offZ=f.z-p.z;
          if(offX*offX+offZ*offZ>(R+.035)**2)continue;
          const gap=t=>{
            const x=x0+(f.x-x0)*t-p.x,z=z0+(f.z-z0)*t-p.z;
            return y0+(f.y-y0)*t-p.y-H*(1-(x*x+z*z)/(R*R));
          };
          if(gap(0)<0||gap(1)>0)continue;
          let a=0,b=1;
          for(let i=0;i<5;i++){
            const mid=(a+b)/2;
            if(gap(mid)>0)a=mid;
            else b=mid;
          }
          const t=(a+b)/2,hx=x0+(f.x-x0)*t,hz=z0+(f.z-z0)*t;
          if((hx-p.x)**2+(hz-p.z)**2>R*R)continue;
          if(t<nearest){nearest=t;hit=u;}
        }
        if(hit){
          const p=hit.root.position,t=nearest;
          f.x=x0+(f.x-x0)*t;f.y=y0+(f.y-y0)*t+.009;f.z=z0+(f.z-z0)*t;
          const ax=f.x-p.x,az=f.z-p.z,magnitude=Math.hypot(ax,az);
          const direction=magnitude<.02?f.phase:Math.atan2(az,ax);
          const outward=1.12+f.speed*.59;
          f.vx=Math.cos(direction)*outward;f.vz=Math.sin(direction)*outward;
          f.vy=.48+this.random()*.64;f.kick=.45+this.random()*.25;
          this.hits++;
          this.hitsByUmbrella[hit.id]=(this.hitsByUmbrella[hit.id]??0)+1;
        }
      }
      if(f.y<zone.floor+.09||Math.hypot(f.x-zone.x,f.z-zone.z)>zone.radius+.52)
        this.recycle(zone,f);
      const i=index*3;
      this.pos[i]=f.x;this.pos[i+1]=f.y;this.pos[i+2]=f.z;
      this.sizes[index]=f.size*(f.kick>0?1.23:1);
      this.bounced[index]=f.kick>0?Math.min(f.kick*1.6,1):0;
      const rim=1-Math.hypot(f.x-zone.x,f.z-zone.z)/zone.radius;
      this.fade[index]=f.kick>0?1:Math.min(1,Math.max(0,rim*3.2),(zone.top-f.y)/1.4);
      index++;
    }
    this.geo.setDrawRange(0,index);
    for(const attribute of Object.values(this.geo.attributes)){
      attribute.clearUpdateRanges();attribute.addUpdateRange(0,index*attribute.itemSize);
      attribute.needsUpdate=true;
    }
  }
}
