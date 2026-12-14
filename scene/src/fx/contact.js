// South China University of Technology
// December 12, 2026 21:51 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { rng, texture } from '../model.js';
import { patch, TAU } from './forms.js';
import { UMBRELLA } from './umbrellas.js';

const limit = 96;
const clamp = T.MathUtils.clamp;
const kindOf = entry => entry.target.shapeType ?? entry.kind;

// Two small batches, created on first use. Detached petals and drops stay in
// world space when the hand moves on. No particle joins the picking meshes.
export function createContactEffects(parent, {style,camera,groundAt,water,umbrellas,chimes}) {
  const random = rng(1765), dummy = new T.Object3D(), delta = new T.Vector3();
  const active = new Set(), particles = [], batches = new Map(), ripples = [];
  let time = 0;

  function glintMap() {
    return texture(64,64,ctx=>{
      ctx.translate(32,32);
      const halo=ctx.createRadialGradient(0,0,0,0,0,32);
      halo.addColorStop(0,'#fff');
      halo.addColorStop(0.16,'#ffffffed');
      halo.addColorStop(0.32,style.lake?'#ffffff78':'#ffffff35');
      halo.addColorStop(0.65,'#ffffff22');
      halo.addColorStop(1,'#ffffff00');
      ctx.fillStyle=halo;
      ctx.fillRect(-32,-32,64,64);
      if (!style.lake) {
        ctx.fillStyle='#fff';
        ctx.beginPath();
        ctx.moveTo(0,-31);
        for(let i=0;i<4;i++){
          ctx.quadraticCurveTo(4,-4,31,0);
          ctx.rotate(Math.PI/2);
        }
        ctx.fill();
      }
    });
  }

  function batch(leaves) {
    if (batches.has(leaves)) return batches.get(leaves);
    const geo = leaves ? patch(6,5,(u,v)=>{
      const x=2*u-1, w=Math.sin(Math.PI*v)**0.63;
      return [0.65*x*w,2*v-1-(style.lake?0:0.18*v**5*(1-Math.abs(x))),0.26*x*x+0.18*v*v];
    }) : new T.PlaneGeometry(2,2);
    const mesh = new T.InstancedMesh(geo,new T.MeshBasicMaterial({
      side:leaves?T.DoubleSide:T.FrontSide, transparent:true, opacity:leaves?0.93:1, depthWrite:false,
      map:leaves?null:glintMap(),blending:leaves?T.NormalBlending:T.AdditiveBlending,
    }),limit);
    mesh.name = leaves ? 'Drifting petals' : 'Glints and droplets';
    mesh.layers.set(1);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count=0;
    mesh.frustumCulled=false;
    parent.add(mesh);
    batches.set(leaves,mesh);
    return mesh;
  }

  function emit(kind, item, start, count) {
    const leaf = kind==='tree' || kind==='flower';
    const drop = kind==='cloud' || kind==='umbrella';
    const fish = kind==='sphere', s = item.scale;
    const color = leaf ? (style.lake ? (kind==='tree'?'#b8d082':'#fff3d0') : '#ffb6d7')
      : drop || fish ? '#bceaff' : item.color ?? item.baseCol ?? '#ffdf91';
    for (let i=0; i<count; i++) {
      if (particles.length===limit) particles.shift();
      const a = random()*TAU, x = Math.cos(a), z = Math.sin(a);
      const pos = start.clone(), v = new T.Vector3(x,0,z).multiplyScalar(0.15+random()*0.6);
      let size=0.015+random()*0.023, life=0.42+random()*0.44;
      v.y = 0.25+random()*0.65;
      if (leaf) {
        const tree = kind==='tree';
        const height = item.spruceHeight ? item.spruceHeight*(0.3+random()*0.45)
          : tree ? 1.3+random()*0.75 : 0.75;
        // Shed needles from the sloping outer branches, clear of the trunk.
        const radius = item.spruceHeight ? 0.28*(item.spruceHeight-height) : tree ? 0.48 : 0.22;
        pos.x+=radius*x*s; pos.z+=radius*z*s;
        pos.y+=height*s;
        size=0.04+random()*0.038; life=1.65+random()*0.7;
      } else if (drop) {
        const rain = kind==='cloud';
        const r = s*(rain ? Math.sqrt(random())*1.5 : UMBRELLA.radius);
        pos.x+=x*r; pos.z+=z*r;
        v.multiplyScalar(rain ? 0.12 : 1.5);
        v.y = rain ? -2-random()*1.4 : 0.36+random();
        size=0.013+random()*0.012; life=1.8;
      } else if (fish) {
        v.y*=0.65;
      }
      const floor = drop ? groundAt(pos.x,pos.z) : 0;
      particles.push({pos,v,leaf,drop,rain:kind==='cloud',floor,age:0,life,size:size*s,a,
        color:new T.Color(color).multiplyScalar((style.lake ? 1.8 : 1.1)*(0.7+random()*0.55))});
    }
  }

  function touch(entry) {
    const item=entry?.target;
    if (!item?.root.parent || time-(item.touchedAt ?? -Infinity)<0.82) return false;
    const kind=kindOf(entry);
    item.touchedAt=time;
    item.response={kind,age:0,heat:1,sway:0,travel:0,velocity:new T.Vector3(),last:item.root.position.clone(),rain:0};
    active.add(item);
    if (kind==='flower' || kind==='tree' || kind==='umbrella') emit(kind,item,item.root.position,kind==='tree'?18:10);
    else if (kind!=='house') emit(kind,item,entry.contact ?? item.root.position,6);
    chimes.play(kind==='house' || kind==='cube' ? 'knock' : 'touch');
    return true;
  }

  function hold(entry,held) {
    const item=entry.target;
    if (held) {
      if (!item.response) touch(entry);
      const r=item.response;
      if (!r) return;
      r.velocity.set(0,0,0);
      r.last.copy(entry.position);
      r.travel=0;
      r.released=null;
    } else if (item.response) {
      const r=item.response;
      r.released=time;
      r.velocity.y=0;
      r.velocity.clampLength(0,2.4*item.scale);
    }
  }

  function step(dt,now) {
    time=now;
    for (const item of active) {
      const r=item.response;
      r.age=Math.max(0,now-item.touchedAt);
      const sinceRelease=now-(r.released ?? -Infinity);
      if (!item.root.parent || (!item.held && r.age>3.6 && sinceRelease>2)) {
        active.delete(item);
        item.response=null;
        continue;
      }
      if (item.held && dt>0) {
        const p=item.roams || !item.anchor ? item.root.position : item.anchor;
        delta.subVectors(p,r.last);
        const length=delta.length();
        r.velocity.lerp(delta.multiplyScalar(1/dt).clampLength(0,7),1-Math.exp(-dt*12));
        r.travel+=length;
        const spacing=0.12*item.scale, count=Math.min(6,Math.floor(r.travel/spacing));
        if (count && r.kind!=='cloud' && r.kind!=='house') {
          for (let i=0; i<count; i++) emit(r.kind,item,delta.lerpVectors(r.last,p,i/count),1);
        }
        r.travel%=spacing;
        r.last.copy(p);
      }
      const speed=item.held ? Math.min(1,r.velocity.length()/3) : 0;
      r.heat=Math.max(Math.exp(-r.age*1.8),item.held ? 0.36+0.64*speed : Math.exp(-sinceRelease*3)*0.55);
      const swing = item.held ? 1 : sinceRelease<2 ? Math.cos(sinceRelease*9)*Math.exp(-sinceRelease*3) : 0;
      r.sway=Math.sin(r.age*11)*Math.exp(-r.age*2.3) - clamp(r.velocity.x*0.17,-0.8,0.8)*swing;
      if (r.kind==='cloud' && (r.age<1.15 || speed>0.1)) {
        r.rain+=dt*48;
        const n=Math.floor(r.rain);
        if (n) emit('cloud',item,item.root.position,n);
        r.rain-=n;
      }
    }
  }

  function falling(dt) {
    if (!particles.length && !ripples.length) return;
    for (const mesh of batches.values()) mesh.count=0;
    for (let i=particles.length-1; i>=0; i--) {
      const p=particles[i], {pos,v,leaf,drop,a}=p;
      p.age+=dt;
      if (p.age>=p.life) {particles.splice(i,1); continue;}
      const y=pos.y;
      v.y-=dt*(drop ? 8.4 : leaf ? 1.85 : 0.36);
      pos.addScaledVector(v,dt);
      if (leaf) pos.x+=dt*0.52*Math.cos(a+p.age*5);
      if (p.rain) for (const u of umbrellas) {
        const q=u.root.position, x=pos.x-q.x,z=pos.z-q.z;
        const d=(x*x+z*z)/(UMBRELLA.radius*u.scale)**2;
        const top=q.y+UMBRELLA.rise*u.scale*(1-d);
        if (d<=1 && y>=top && pos.y<top) {
          pos.y=top;
          v.set(x,0,z).normalize().multiplyScalar(1.8); v.y=0.8;
          p.rain=false;
          break;
        }
      }
      if (drop && pos.y<p.floor) {
        if (water && p.floor<=0 && ripples.length<4 && water.isWet(pos.x,pos.z)) {
          ripples.push({x:pos.x,z:pos.z,age:0});
        }
        particles.splice(i,1);
        continue;
      }
      const s=p.size*Math.min(1,(1-p.age/p.life)*3);
      dummy.position.copy(pos);
      if (leaf) {
        dummy.rotation.set(p.age*5,a+p.age*4,a+p.age*3);
        dummy.scale.set(s,s*1.22,s);
      } else {
        dummy.quaternion.copy(camera.quaternion);
        if (!drop) dummy.rotateZ(a+p.age*1.7);
        const radius=s*(style.lake?1.85:1.56);
        dummy.scale.set(radius,drop ? radius*clamp(Math.abs(v.y),1,5) : radius,1);
      }
      dummy.updateMatrix();
      const mesh=batch(leaf);
      mesh.setMatrixAt(mesh.count,dummy.matrix);
      mesh.setColorAt(mesh.count++,p.color);
    }
    // Reuse the lake's reflection distortion, after the swimming fish have
    // reserved their wakes. A drop spreads across the surface for half a second.
    for (let i=ripples.length-1; i>=0; i--) {
      const r=ripples[i];
      r.age+=dt;
      if (r.age>=0.5) ripples.splice(i,1);
      else water.wake(r.x,r.z,0.08+r.age*0.59);
    }
    for (const mesh of batches.values()) {
      mesh.visible=mesh.count>0;
      if (mesh.visible) {mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;}
    }
  }

  function reset() {
    active.clear();
    particles.length=0;
    ripples.length=0;
    for (const mesh of batches.values()) {
      mesh.removeFromParent(); mesh.dispose(); mesh.geometry.dispose();
      mesh.material.map?.dispose(); mesh.material.dispose();
    }
    batches.clear();
  }
  return {touch,hold,step,falling,reset};
}
