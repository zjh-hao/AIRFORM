import * as T from 'three';
import {TOOLS,MAGIC_TOOLS} from './effects.js';
import {UMBRELLA} from './snow.js';
import {texture,vec} from './model.js';

const ALL_TOOLS=[...TOOLS,...MAGIC_TOOLS];
const clamp=T.MathUtils.clamp;
const byKind=new Map(ALL_TOOLS.map(t=>[t.kind,t]));
const axis=vec(0,0,1);

export function createPlacement(scene,camera,canvas,nav,effects,feedback){
  const hud=document.querySelector('#hud'),tray=document.querySelector('#tools');
  const distanceOut=document.querySelector('#distance'),tip=document.querySelector('#hint');
  const distanceLine=vec(),aimDirection=vec(),position=vec(),viewRay=vec();
  const anchor=new T.Group();
  const ring=new T.Mesh(new T.TorusGeometry(.69,.026,6,46),new T.MeshBasicMaterial({
    color:'#f2b7c4',transparent:true,opacity:.85,depthTest:true,depthWrite:false,toneMapped:false
  }));
  anchor.add(ring);anchor.visible=false;scene.add(anchor);
  const labels=new Map(),buttons=new Map();
  let selection=null,distance=0,moving=null,moveYOffset=0;
  let drag=null,objectClick=false;

  const MAGIC_KEYS=['8','9','0'];
  for(const [i,tool] of ALL_TOOLS.entries()){
    const keyLabel=i<TOOLS.length?String(i+1):MAGIC_KEYS[i-TOOLS.length];
    const button=document.createElement('button');
    button.type='button';button.dataset.kind=tool.kind;
    if(tool.magic)button.classList.add('magic-tool');
    button.title=tool.label+'（'+keyLabel+'）';
    button.setAttribute('aria-pressed','false');
    const icon=document.createElement('span');
    icon.className='icon';icon.setAttribute('aria-hidden','true');icon.textContent=tool.icon;
    const title=document.createElement('span');title.textContent=tool.label;
    const key=document.createElement('small');key.textContent=keyLabel;key.setAttribute('aria-hidden','true');
    button.append(icon,title,key);tray.append(button);buttons.set(tool.kind,button);
    button.addEventListener('click',()=>{
      effects.audio.arm();effects.chimes?.arm?.();select(tool.kind);
      document.querySelector('#gesture-guide').open=false;
      canvas.focus();
    });
    const map=texture(128,128,(c,w,h)=>{
      c.font='76px "Segoe UI Symbol","Microsoft YaHei UI",sans-serif';
      c.textAlign='center';c.textBaseline='middle';
      c.fillStyle=tool.color;c.fillText(tool.icon,w/2,h/2+3);
    });
    labels.set(tool.kind,map);
  }
  const sprite=new T.Sprite(new T.SpriteMaterial({map:labels.get('cloud'),transparent:true,depthWrite:false,toneMapped:false}));
  sprite.scale.set(1.23,1.23,1);anchor.add(sprite);anchor.traverse(o=>o.layers.set(1));

  function showStatus(){
    const active=selection!==null;
    hud.classList.toggle('aiming',active);
    for(const [kind,button] of buttons)button.setAttribute('aria-pressed',String(selection?.kind===kind));
    if(!active){
      if(nav.isDrawMode?.()){
        tip.textContent='手绘模式：左键拖拽绘图形/字母 · 滚轮调深度 · G 退出';
      }else if(nav.isAstraRunning?.()){
        tip.textContent='右手光标轻停触碰 · 握拳拖动 · 张掌释放';
      }else{
        tip.textContent=nav.isLocked()?'瞄准物体点按或拖动 · WASD 移动 · Esc 工具栏':'点按或拖动生成物 · 点空白环视 · WASD 移动 · G 手绘';
      }
      distanceOut.textContent='';
      return;
    }
    tip.textContent=moving?'滚轮调距 · 单击或 Enter 移伞 · Q 取消':
      selection.sky?'抬头瞄准 · 单击或 Enter 放置 · Q 取消':
      '滚轮调距 · 单击或 Enter 放置 · Q 取消';
    distanceOut.textContent=selection.sky?'天空':distance.toFixed(1)+' m';
  }

  function select(kind){
    releaseDrag();
    selection=byKind.get(kind)??null;moving=null;moveYOffset=0;
    if(selection){
      distance=selection.distance;
      ring.material.color.set(selection.color);
      sprite.material.map=labels.get(selection.kind);sprite.material.needsUpdate=true;
    }
    showStatus();update();
  }

  function adjust(sign){
    if(!selection||selection.sky)return;
    distance=clamp(distance*Math.pow(1.115,sign),selection.min,selection.max);
    showStatus();update();
  }

  function update(){
    anchor.visible=Boolean(selection);
    if(!selection)return;
    camera.getWorldDirection(aimDirection);
    distanceLine.copy(camera.position).addScaledVector(aimDirection,distance);
    position.copy(distanceLine);
    if(selection.kind==='umbrella')position.y=Math.max((nav.groundAt?.(position.x,position.z)??0)+UMBRELLA.minimumY,position.y+moveYOffset);
    if(selection.kind==='cloud')position.y=Math.max((nav.groundAt?.(position.x,position.z)??0)+.95,position.y);
    if(selection.ground)position.y=nav.groundAt?.(position.x,position.z)??position.y;
    if(selection.sky){
      viewRay.copy(effects.directionFor({position,direction:aimDirection}));
      position.copy(camera.position).addScaledVector(viewRay,95);
    }
    anchor.position.copy(position);
    ring.quaternion.setFromUnitVectors(axis,aimDirection.clone().negate());
    const s=selection.sky?1.75:clamp(distance*.055,.42,1.93);
    ring.scale.setScalar(s);sprite.scale.set(s*1.23,s*1.23,1);
  }

  function confirm(){
    if(!selection)return null;
    update();effects.audio.arm();effects.chimes?.arm?.();
    let result;
    if(moving){
      result=effects.moveUmbrella(moving,position);
    }else{
      result=effects.apply({kind:selection.kind,position,direction:aimDirection});
    }
    if(result?.reason!=='no-cloud')select(null);
    return result;
  }
  function move(){
    camera.getWorldDirection(aimDirection);
    const umbrella=effects.nearestUmbrella(camera.position,aimDirection);
    if(!umbrella){feedback('先放置一把雨伞');return;}
    select('umbrella');
    moving=umbrella;distance=clamp(camera.position.distanceTo(umbrella.root.position),2,55);
    moveYOffset=0;showStatus();update();
  }

  function releaseDrag(){
    if(drag?.held)effects.holdMovable(drag.hit,false);
    drag=null;
  }

  // Capture a hit before the player's drag-look handler. Blank space, tool
  // placement and mouse drawing retain their original input paths.
  canvas.addEventListener('mousedown',e=>{
    if(e.button!==0)return;
    objectClick=false;
    if(selection||nav.isDrawMode?.()||nav.isAstraRunning?.())return;
    const rect=canvas.getBoundingClientRect(),locked=nav.isLocked();
    const x=locked?0:2*(e.clientX-rect.left)/rect.width-1;
    const y=locked?0:1-2*(e.clientY-rect.top)/rect.height;
    camera.updateMatrixWorld();
    const ray=vec(x,y,.5).unproject(camera).sub(camera.position).normalize();
    const hit=effects.pickMovable(camera.position,ray);
    if(!hit)return;
    e.stopImmediatePropagation();
    objectClick=true;
    effects.chimes.arm();
    effects.touchMovable(hit);
    const depth=-hit.contact.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const units=2*depth*Math.tan(T.MathUtils.degToRad(camera.fov/2))/(camera.zoom*rect.height);
    const right=vec(1,0,0).applyQuaternion(camera.quaternion);
    const ground=hit.kind==='flower'||['tree','house'].includes(hit.target.shapeType);
    const up=ground ? vec(right.z,0,-right.x).normalize() : vec(0,1,0).applyQuaternion(camera.quaternion);
    drag={hit,locked,units,right,up,x:e.clientX,y:e.clientY,dx:0,dy:0,held:false,start:vec(),p:vec()};
  },true);
  window.addEventListener('mousemove',e=>{
    if(!drag)return;
    if(!(e.buttons&1)||nav.isDrawMode?.()||drag.locked!==nav.isLocked()){releaseDrag();return;}
    e.stopImmediatePropagation();
    const d=drag;
    d.dx=d.locked?d.dx+e.movementX:e.clientX-d.x;
    d.dy=d.locked?d.dy+e.movementY:e.clientY-d.y;
    if(!d.held){
      if(Math.hypot(d.dx,d.dy)<4)return;
      effects.holdMovable(d.hit,true);
      d.start.copy(d.hit.position);
      d.held=true;
    }
    d.p.copy(d.start).addScaledVector(d.right,d.dx*d.units).addScaledVector(d.up,-d.dy*d.units);
    if(!effects.moveMovable(d.hit,d.p))releaseDrag();
  },true);
  window.addEventListener('mouseup',e=>{if(e.button===0)releaseDrag();});
  window.addEventListener('blur',releaseDrag);
  document.addEventListener('pointerlockchange',releaseDrag);
  canvas.addEventListener('click',()=>{
    if(objectClick){objectClick=false;return;}
    effects.audio.arm();effects.chimes?.arm?.();
    if(selection){confirm();return;}
    if(!nav.isDrawMode?.())nav.lock();
  });
  window.addEventListener('wheel',e=>{
    if(!selection||selection.sky||e.deltaY===0)return;
    e.preventDefault();adjust(e.deltaY>0?1:-1);
  },{passive:false});
  window.addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
    const key=e.code;
    if(/^Digit[1-7]$/.test(key)){
      e.preventDefault();effects.audio.arm();effects.chimes?.arm?.();select(TOOLS[Number(key.at(-1))-1].kind);
    }else if(key==='Digit8'||key==='Digit9'||key==='Digit0'){
      const idx=key==='Digit8'?0:key==='Digit9'?1:2;
      if(MAGIC_TOOLS[idx]){e.preventDefault();effects.audio.arm();effects.chimes?.arm?.();select(MAGIC_TOOLS[idx].kind);}
    }
    if(key==='KeyM'){e.preventDefault();move();}
    if(key==='KeyQ')select(null);
    if(key==='Enter'&&selection){
      e.preventDefault();confirm();
    }
    if(key==='ArrowUp'||key==='ArrowDown')adjust(key==='ArrowUp'?1:-1);
  });
  return {select,update,confirm,adjust,showStatus,move,state:()=>({kind:selection?.kind,distance,position:position.toArray()})};
}

