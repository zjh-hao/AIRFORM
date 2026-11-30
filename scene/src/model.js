import * as T from 'three';
import {springSurface} from './spring-shading.js';

export const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
export function rng(seed) {
  return () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function texture(w,h,paint,repeat=false) {
  const canvas=document.createElement('canvas');
  canvas.width=w; canvas.height=h;
  paint(canvas.getContext('2d'),w,h);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=8;
  if(repeat) map.wrapS=map.wrapT=T.RepeatWrapping;
  return map;
}

export function surfaces() {
  const result={};
  const grains={
    asphalt:['#646875',34,1], concrete:['#a9a9a3',24,2], paint:['#eadfc9',14,3],
    shoulder:['#809b99',17,4], plaster:['#f5f3f2',12,5], cedar:['#c4946f',27,6],
    tile:['#9d9a8e',19,7], darkwood:['#78615a',31,8]
  };
  for(const [id,[base,range,seed]] of Object.entries(grains)) {
    result[id]=texture(256,256,(c,w,h)=>{
      const random=rng(seed);
      c.fillStyle=base; c.fillRect(0,0,w,h);
      const im=c.getImageData(0,0,w,h), d=im.data;
      for(let i=0;i<d.length;i+=4){
        const y=i/(4*w)|0;
        const value=(random()-.5)*range+(id.includes('wood')||id==='cedar'?Math.sin(y*.87)*3+Math.sin(y*.21)*4:0);
        d[i]+=value;d[i+1]+=value;d[i+2]+=value;
      }
      c.putImageData(im,0,0);
      for(let i=0;i<100;i++) {
        const x=random()*w,y=random()*h;
        c.fillStyle=i%2?'#16152517':'#fff7df28';
        c.fillRect(x,y,(random()+.3)*(id==='cedar'?39:4),random()*1.8+.2);
      }
    },true);
  }
  return result;
}

export class Builder {
  constructor(parent){
    this.parent=parent; this.colliders=[]; this.batches=new Map(); this.materials=new Map();
    this.boxGeo=new T.BoxGeometry(1,1,1);
    this.cylGeo=new T.CylinderGeometry(1,1,1,9);
    this.coneGeo=new T.CylinderGeometry(.48,1,1,7);
    this.ballGeo=new T.IcosahedronGeometry(1,1);
    this.transform=new T.Object3D();
    this.up=vec(0,1,0);
    this.scratch=vec();
    this.maps=surfaces();
  }
  mat(color,options={}){
    const key=JSON.stringify([color,options.surface,options.roughness,options.metalness,options.side,options.emissive,options.emissiveIntensity]);
    if(!this.materials.has(key)) {
      const {surface,...params}=options;
      const m=new T.MeshStandardMaterial({color,roughness:.88,map:this.maps[surface]??null,...params});
      this.materials.set(key,surface==='plaster'?springSurface(m):m);
    }
    return this.materials.get(key);
  }
  mesh(geo,mat,x,y,z,shadow=true){
    const mesh=new T.Mesh(geo,mat);
    mesh.position.set(x,y,z);
    mesh.castShadow=shadow;mesh.receiveShadow=true;
    this.parent.add(mesh);
    return mesh;
  }
  stamp(geo,mat,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0,shadow=true,color=null,quaternion=null){
    const key=geo.id+'/'+mat.id+'/'+shadow;
    if (!this.batches.has(key)) this.batches.set(key,{geo,mat,shadow,matrices:[],colors:[]});
    const b=this.batches.get(key),o=this.transform;
    o.position.set(x,y,z);o.scale.set(sx,sy,sz);
    if(quaternion)o.quaternion.copy(quaternion);
    else o.rotation.set(rx,ry,rz);
    o.updateMatrix();
    b.matrices.push(o.matrix.clone());b.colors.push(color);
  }
  box(x,y,z,w,h,d,m,rx=0,ry=0,rz=0,shadow=true){
    this.stamp(this.boxGeo,m,x,y,z,w,h,d,rx,ry,rz,shadow);
  }
  cyl(x,y,z,r,h,m,rx=0,ry=0,rz=0,shadow=true){
    this.stamp(this.cylGeo,m,x,y,z,r,h,r,rx,ry,rz,shadow);
  }
  ball(x,y,z,sx,sy,sz,m,rx=0,ry=0,rz=0,shadow=true){
    this.stamp(this.ballGeo,m,x,y,z,sx,sy,sz,rx,ry,rz,shadow);
  }
  rod(a,b,r,m,taper=false,shadow=true) {
    const v=this.scratch.subVectors(b,a), l=v.length();
    if(l<.0001)return;
    const q=new T.Quaternion().setFromUnitVectors(this.up,v.divideScalar(l));
    this.stamp(taper?this.coneGeo:this.cylGeo,m,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,r,l,r,0,0,0,shadow,null,q);
  }
  tube(points,r,m,segments=20,sides=6,shadow=true) {
    const curve=new T.CatmullRomCurve3(points);
    return this.mesh(new T.TubeGeometry(curve,segments,r,sides,false),m,0,0,0,shadow);
  }
  solid(x,z,w,d) {
    this.colliders.push([x-w/2,x+w/2,z-d/2,z+d/2]);
  }
  finish() {
    for(const b of this.batches.values()){
      const inst=new T.InstancedMesh(b.geo,b.mat,b.matrices.length);
      inst.castShadow=b.shadow;inst.receiveShadow=true;
      const colored=b.colors.some(c=>c!==null),white=new T.Color('white');
      b.matrices.forEach((matrix,i)=>{
        inst.setMatrixAt(i,matrix);
        if(colored)inst.setColorAt(i,b.colors[i]??white);
      });
      inst.computeBoundingSphere();
      this.parent.add(inst);
    }
    this.batches.clear();
  }
}

export function facadeSpace(b,x,z,rot) {
    const c=Math.cos(rot),s=Math.sin(rot);
  const facing=new T.Quaternion().setFromAxisAngle(vec(0,1,0),rot);
  const orientation=(rx,ry,rz)=>facing.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)));
  const P=(u,y,v)=>vec(x+c*u+s*v,y,z-s*u+c*v);
  return {
    p:P,rot,
    box(u,y,v,w,h,d,m,rx=0,ry=0,rz=0,shadow=true){
      const a=P(u,y,v); b.stamp(b.boxGeo,m,a.x,a.y,a.z,w,h,d,0,0,0,shadow,null,orientation(rx,ry,rz));
    },
    cyl(u,y,v,r,h,m,rx=0,ry=0,rz=0,shadow=true){
      const a=P(u,y,v); b.stamp(b.cylGeo,m,a.x,a.y,a.z,r,h,r,0,0,0,shadow,null,orientation(rx,ry,rz));
    },
    ball(u,y,v,sx,sy,sz,m,shadow=true) {
      const a=P(u,y,v); b.ball(a.x,a.y,a.z,sx,sy,sz,m,0,rot,0,shadow);
    },
    rod(a,d,r,m,taper=false,shadow=true){ b.rod(P(...a),P(...d),r,m,taper,shadow); },
    solid(u,v,w,d){
      const a=P(u,0,v);b.solid(a.x,a.z,Math.abs(c)*w+Math.abs(s)*d,Math.abs(s)*w+Math.abs(c)*d);
    },
    panel(u,y,v,w,h,material) {
      const a=P(u,y,v),m=b.mesh(new T.PlaneGeometry(w,h),material,a.x,a.y,a.z,false);
      m.rotation.y=rot;
      return m;
    }
  };
}

const jp='"Yu Gothic","Meiryo","Microsoft YaHei",sans-serif';
export function printed(title,small,options={}) {
  const {ink='#273638',paper='#f5e8cd',accent='#af4b50',vertical=false,mark='',thin=false}=options;
  return texture(vertical?256:1024,vertical?640:256,(c,w,h)=>{
    c.fillStyle=paper;c.fillRect(0,0,w,h);
    c.strokeStyle=ink;c.lineWidth=thin?2:5;c.strokeRect(13,13,w-26,h-26);
    c.strokeStyle=accent;c.lineWidth=2;c.strokeRect(24,24,w-48,h-48);
    c.textBaseline='middle';c.textAlign='center';c.fillStyle=ink;
    if(vertical){
      c.font='700 76px '+jp;
      const chars=Array.from(title);
      chars.forEach((a,i)=>c.fillText(a,w/2,87+i*(h-178)/Math.max(chars.length-1,1),174));
      c.fillStyle=accent;c.font='700 22px sans-serif';c.fillText(small,w/2,h-38,190);
    }else{
      let start=w/2;
      if(mark){
        start+=70;c.fillStyle=accent;c.beginPath();c.arc(122,126,63,0,Math.PI*2);c.fill();
        c.fillStyle=paper;c.font='700 70px '+jp;c.fillText(mark,122,127);c.fillStyle=ink;
      }
      c.font='700 99px '+jp;c.fillText(title,start,108,mark?700:877);
      c.fillStyle=accent;c.font='700 30px sans-serif';c.fillText(small,start,194,mark?680:870);
    }
  });
}

export function sign(f,b,x,y,z,w,h,title,subtitle,opt={}){
  f.box(x,y,z,w+.12,h+.12,.088,b.mat(opt.frame??'#433739'));
  return f.panel(x,y,z+.049,w,h,new T.MeshStandardMaterial({map:printed(title,subtitle,opt),roughness:.9,emissive:'#d0a97e',emissiveIntensity:.13}));
}


