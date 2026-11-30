import * as T from 'three';
import {createEffects} from './effects.js';
import {createPlacement} from './placement.js';
import {createStrokeInput,astraToTown} from './stroke-input.js';
import {stationWeather} from './station-weather.js';

export const florist={x:-4.67,z:19.15,yaw:-3.4,pitch:5};
export function wireStation(ctx,player,canvas,pipeline,params){
  const {scene,camera,physics}=ctx;
  const hud=document.querySelector('#hud'),status=document.querySelector('#status');
  let timer;
  function feedback(s){status.textContent=s;clearTimeout(timer);timer=setTimeout(()=>{status.textContent=''},2450);}
  const groundAt=(x,z)=>physics.groundHeight(x,z);
  const lights=stationWeather(ctx,pipeline);
  const effects=createEffects(scene,lights,feedback,camera,{snow:2670,snowPerField:890,groundAt});
  const nav={lock:()=>player.requestLock(),isLocked:()=>document.pointerLockElement===canvas,groundAt};
  const placement=createPlacement(scene,camera,canvas,nav,effects,feedback);
  const adapters=new Set();
  function reset(){for(const a of adapters)a.reset();effects.reset();placement.select(null);feedback('天气已重置');}
  function home(){player.fly=false;player.vel.set(0,0,0);player.keys.clear();player.setPose(florist.x,florist.z,florist.yaw,florist.pitch);placement.select(null);feedback('已回到花店门口');}
  const petals=['petals-fall','petals-soft','petals-glint'].map(n=>scene.getObjectByName(n)).filter(Boolean);
  function hide(){hud.classList.toggle('hidden');}
  function mute(e){const m=effects.audio.toggle();ctx.audio.muted=m;e.currentTarget.textContent=m?'已静音':'声音开';e.currentTarget.setAttribute('aria-pressed',String(m));if(!m)effects.audio.arm();}
  document.querySelector('#home').onclick=home;document.querySelector('#reset').onclick=reset;
  document.querySelector('#hide').onclick=hide;document.querySelector('#move').onclick=placement.move;document.querySelector('#mute').onclick=mute;
  hud.classList.toggle('hidden',params.has('clean')||params.has('shot'));
  const locked=()=>{hud.classList.toggle('locked',nav.isLocked());placement.showStatus();};
  document.addEventListener('pointerlockchange',locked);
  let audioStarted=false;canvas.addEventListener('click',()=>{if(!audioStarted){ctx.audio.start();audioStarted=true;}});
  addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.code==='KeyR')home();if(e.code==='KeyH')hide();if(e.code==='Delete')reset();
    if(e.code==='Escape')placement.select(null);
    if(e.code==='KeyP'){const enabled=!petals[0]?.visible;petals.forEach(p=>p.visible=enabled);feedback(enabled?'落花已开启':'落花已暂停');}
  });
  function capture(){camera.updateMatrixWorld(true);return {cameraWorld:camera.matrixWorld.clone(),projectionMatrix:camera.projectionMatrix.clone()};}
  window.AIRFORM={applyEffect:effects.apply,capture,astraToTown,attachHand(hand){scene.add(hand);return ()=>hand.removeFromParent();},
    connectStroke(recognize){const adapter=createStrokeInput(effects.apply,recognize);adapters.add(adapter);return {...adapter,disconnect(){adapter.reset();adapters.delete(adapter);}};},reset};
  if(params.has('check'))window.airformCheck={inspect:effects.inspect,apply:effects.apply,placement:placement.state,reset,home,
    recordThunder:()=>effects.audio.recordTrack(),
    moveUmbrella:(id,x,y,z)=>effects.moveUmbrella(effects.findUmbrella(id),new T.Vector3(x,y,z),undefined,true)};
  return {step(dt,t){lights.step(dt);placement.update();effects.step(dt,t);},resize:h=>effects.resize(h)};
}
