import * as T from 'three';
import {rng,vec} from './model.js';

export const UMBRELLA=Object.freeze({radius:.94,rise:.40,minimumY:1.05});
const tau=2*Math.PI;
const canopyY=r=>UMBRELLA.rise*(1-(r/UMBRELLA.radius)**2);

export function makeUmbrella(position,scale,yaw){
  const root=new T.Group(),geo=new T.BufferGeometry();
  root.position.copy(position);root.rotation.y=yaw;root.scale.setScalar(scale);
  const layers=8,sectors=8,slices=5,positions=[],normals=[],indices=[];
  const radius=(r,t)=>r*(1-.035*Math.sin(t*sectors/2)**2);
  const slope=2*UMBRELLA.rise/UMBRELLA.radius**2,normal=vec();
  for(let j=0;j<=layers;j++){
    const r=j/layers*UMBRELLA.radius;
    for(let i=0;i<=sectors*slices;i++){
      const a=i/(sectors*slices)*tau,rr=radius(r,a);
      const x=Math.sin(a)*rr,z=Math.cos(a)*rr;
      positions.push(x,canopyY(rr),z);
      // The paraboloid gives matching normals at the repeated apex and seam vertices.
      normal.set(slope*x,1,slope*z).normalize();
      normals.push(normal.x,normal.y,normal.z);
    }
  }
  const stride=sectors*slices+1;
  for(let s=0;s<sectors;s++){
    const start=indices.length;
    for(let j=0;j<layers;j++)for(let i=s*slices;i<(s+1)*slices;i++){
      const a=j*stride+i,b=a+stride;
      indices.push(a,b,b+1);
      if(j>0)indices.push(a,b+1,a+1);
    }
    geo.addGroup(start,indices.length-start,s%2);
  }
  geo.setIndex(indices);
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  const fabric=['#ba5266','#d86d78'].map(color=>{
    const mat=new T.MeshStandardMaterial({color,roughness:.82,side:T.DoubleSide});
    mat.customProgramCacheKey=()=>'umbrella-canopy';
    mat.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace(
        '#include <lights_fragment_begin>',
        T.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\nif(!gl_FrontFacing){directLight.color=vec3(0.0);directLight.visible=false;}'
        )
      );
    };
    return mat;
  });
  const rim=new T.MeshStandardMaterial({color:'#f0aa9d',roughness:.76});
  const metal=new T.MeshStandardMaterial({color:'#a99b93',roughness:.42,metalness:.47});
  const handle=new T.MeshStandardMaterial({color:'#604750',roughness:.74});
  const canopy=new T.Mesh(geo,fabric);canopy.castShadow=true;canopy.receiveShadow=true;
  root.add(canopy);
  function capTube(tubeGeo){
    const {path,tubularSegments:seg,radialSegments:rad}=tubeGeo.parameters;
    const pos=tubeGeo.attributes.position,norm=tubeGeo.attributes.normal,uv=tubeGeo.attributes.uv;
    const nextPos=[...pos.array],nextNorm=[...norm.array],nextUv=[...uv.array],nextIdx=[...tubeGeo.index.array];
    const ringStride=rad+1,addCap=(ring,center,outNormal,flip)=>{
      const cIdx=nextPos.length/3;
      nextPos.push(center.x,center.y,center.z);
      nextNorm.push(outNormal.x,outNormal.y,outNormal.z);
      nextUv.push(.5,.5);
      const base=nextPos.length/3;
      for(let j=0;j<rad;j++){
        const src=ring*ringStride+j,ang=j/rad*tau;
        nextPos.push(pos.getX(src),pos.getY(src),pos.getZ(src));
        nextNorm.push(outNormal.x,outNormal.y,outNormal.z);
        nextUv.push(.5+.5*Math.cos(ang),.5+.5*Math.sin(ang));
      }
      for(let j=0;j<rad;j++){
        const next=(j+1)%rad;
        if(flip)nextIdx.push(cIdx,base+next,base+j);
        else nextIdx.push(cIdx,base+j,base+next);
      }
    };
    addCap(0,path.getPointAt(0),tubeGeo.tangents[0].clone().negate().normalize(),false);
    addCap(seg,path.getPointAt(1),tubeGeo.tangents[seg].clone().normalize(),true);
    tubeGeo.setIndex(nextIdx);
    tubeGeo.setAttribute('position',new T.Float32BufferAttribute(nextPos,3));
    tubeGeo.setAttribute('normal',new T.Float32BufferAttribute(nextNorm,3));
    tubeGeo.setAttribute('uv',new T.Float32BufferAttribute(nextUv,2));
    return tubeGeo;
  }
  function tube(coords,r,mat,seg,closed=false,radial=6){
    const curve=new T.CatmullRomCurve3(coords,closed);
    const tubeGeo=new T.TubeGeometry(curve,seg,r,radial,closed);
    if(!closed)capTube(tubeGeo);
    const mesh=new T.Mesh(tubeGeo,mat);
    root.add(mesh);return mesh;
  }
  const outline=[];
  for(let i=0;i<sectors*slices;i++){
    const a=i/(sectors*slices)*tau,r=radius(UMBRELLA.radius,a);
    outline.push(vec(Math.sin(a)*r,canopyY(r),Math.cos(a)*r));
  }
  const rimMesh=tube(outline,.020,rim,sectors*slices,true,8);
  rimMesh.castShadow=true;rimMesh.receiveShadow=true;
  const ribMaxR=UMBRELLA.radius-.015;
  for(let s=0;s<sectors;s++){
    const a=s/sectors*tau,points=[];
    for(let j=0;j<=5;j++){
      const r=j/5*ribMaxR;
      points.push(vec(Math.sin(a)*r,canopyY(r)-.020,Math.cos(a)*r));
    }
    const rib=tube(points,.014,metal,7,false,6);rib.receiveShadow=true;
    const strut=tube([vec(0,.02,0),points[3]],.008,metal,2,false,6);strut.receiveShadow=true;
  }
  const shaft=new T.Mesh(new T.CylinderGeometry(.024,.024,1.31,10),metal);
  shaft.position.y=-.193;shaft.castShadow=true;shaft.receiveShadow=true;root.add(shaft);
  const button=new T.Mesh(new T.SphereGeometry(.068,9,6),rim);
  button.position.y=.441;button.castShadow=true;button.receiveShadow=true;root.add(button);
  const handleMesh=tube([vec(0,-.68,0),vec(0,-.88,0),vec(.08,-.988,0),vec(.21,-.965,0),vec(.25,-.857,0)],.038,handle,16,false,10);
  handleMesh.castShadow=true;handleMesh.receiveShadow=true;
  return {root,scale,dispose(){
    root.traverse(o=>o.geometry?.dispose());
    [...fabric,rim,metal,handle].forEach(m=>m.dispose());
  }};
}

const snowVert=`
attribute float size;
attribute float bounced;
varying float vBounce;
varying float vFog;
uniform float pixelHeight;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mv;
  gl_PointSize=clamp(size*pixelHeight/max(.10,-mv.z),1.8,18.);
  vBounce=bounced;
  vFog=smoothstep(31.,65.,-mv.z);
}`;
const snowFrag=`
varying float vBounce;
varying float vFog;
void main(){
  vec2 q=gl_PointCoord-.5;
  float a=length(q);
  float mask=1.-smoothstep(.26,.50,a);
  if(mask<.02)discard;
  vec3 color=mix(vec3(.84,.91,1.),vec3(1.,.88,.72),vBounce);
  gl_FragColor=vec4(color,mask*(.90-vFog*.3));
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
    this.geo=new T.BufferGeometry();
    this.geo.setAttribute('position',new T.BufferAttribute(this.pos,3).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('size',new T.BufferAttribute(this.sizes,1).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute('bounced',new T.BufferAttribute(this.bounced,1).setUsage(T.DynamicDrawUsage));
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
    flake.size=.033+r()**1.3*.112;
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
      index++;
    }
    this.geo.setDrawRange(0,index);
    for(const attribute of Object.values(this.geo.attributes)){
      attribute.clearUpdateRanges();attribute.addUpdateRange(0,index*attribute.itemSize);
      attribute.needsUpdate=true;
    }
  }
}
