import * as T from 'three';
import {createEffects} from './effects.js';
import {createPlacement} from './placement.js';
import {createStrokeInput,astraToTown} from './stroke-input.js';
import {stationWeather} from './station-weather.js';
import {createAstraBridge} from './astra-bridge.js';
import {createDepthHud} from './depth-hud.js';
import {HeadLook} from './head-look.js';
import {PalmWalk} from './palm-walk.js';
import {installGestureGuide} from './gesture-guide.js';

export const florist={x:-4.67,z:19.15,yaw:-3.4,pitch:5};
// opts lets another world reuse this wiring: lights (day/night/pulse/reset/step contract, plus an
// optional yieldTo(kind) that steps the world's own weather aside), home pose and message, groundAt
// for placed effects, effects (sky options for createEffects) and rewrite(text) for feedback wording.
export function wireStation(ctx,player,canvas,pipeline,params,opts={}){
  const {scene,camera,physics}=ctx;
  const homePose=opts.home??florist;
  const hud=document.querySelector('#hud'),status=document.querySelector('#status');
  const modeOut=document.querySelector('#mode');
  let timer;
  function feedback(s){if(opts.rewrite)s=opts.rewrite(s);status.textContent=s;clearTimeout(timer);timer=setTimeout(()=>{status.textContent=''},2450);}
  const groundAt=opts.groundAt??((x,z)=>physics.groundHeight(x,z));
  const lights=opts.lights??stationWeather(ctx,pipeline);
  const effects=createEffects(scene,lights,feedback,camera,{snow:2670,snowPerField:890,groundAt,
    gradientMap:ctx.mat?.gradientMap,sakura:ctx.services?.sakura?.maps,...opts.effects});

  let bridge=null,depthHud=null;
  const nav={
    lock:()=>player.requestLock(),
    isLocked:()=>document.pointerLockElement===canvas,
    groundAt,
    isDrawMode:()=>Boolean(bridge?.isDrawMode?.()),
    isAstraRunning:()=>Boolean(bridge?.isAstraRunning?.()),
  };
  const placement=createPlacement(scene,camera,canvas,nav,effects,feedback);
  installGestureGuide(kind=>{
    placement.select(null);
    effects.audio.arm();
    effects.chimes?.arm?.();
    const direction=camera.getWorldDirection(new T.Vector3());
    const distance = ['cloud','lightning','snowflake'].includes(kind) ? 8 : 4.5;
    const position=camera.position.clone().addScaledVector(direction,distance);
    effects.apply({kind,position,direction,fromSketch:true});
  },opts.effects?.style);
  const adapters=new Set();

  const astraBtn=document.querySelector('#astra-toggle');
  const headToggle=document.querySelector('#head-toggle');
  const headCenter=document.querySelector('#head-center');
  const headLook=new HeadLook();
  const palmWalk=new PalmWalk();
  const walkStatus=document.querySelector('#palm-walk');
  let headEnabled=true;
  let walkEnabled=true;
  walkStatus.onclick=()=>{
    walkEnabled=!walkEnabled;
    palmWalk.reset();
    walkStatus.setAttribute('aria-pressed',String(walkEnabled));
  };
  const headLabels={loading:'头控加载中', calibrating:'请正视屏幕', tracked:'头控开', lost:'头控等待人脸', unavailable:'头控不可用'};
  function showHeadStatus() {
    const label=(headEnabled ? (bridge?.isAstraRunning() && headLabels[headLook.status]) || '头控开' : '头控关')+' · K';
    if(headToggle.textContent!==label) headToggle.textContent=label;
    headToggle.setAttribute('aria-pressed',String(headEnabled));
    headCenter.disabled=!bridge?.isAstraRunning() || !headEnabled;
  }
  headToggle.onclick=()=>{headEnabled=!headEnabled;headLook.reset();showHeadStatus();};
  headCenter.onclick=()=>{headLook.reset();showHeadStatus();};
  const gestureBtn=document.querySelector('#gesture-style');
  const drawBtn=document.querySelector('#draw-toggle');
  const hudBtn=document.querySelector('#hud-toggle');
  const menuLink=document.querySelector('#menu-link');
  if(menuLink && location.pathname.startsWith('/scene/')){
    menuLink.hidden=false;
    menuLink.addEventListener('click',event=>{
      event.preventDefault();
      location.replace(menuLink.href);
    });
  }
  const worldLink=document.querySelector('#world-switch');
  if(worldLink)worldLink.href=worldLink.getAttribute('href').split('?')[0]+location.search;

  depthHud=createDepthHud({
    hudRoot:hud,
    onDepthModeChange:mode=>bridge?.setDepthMode(mode),
    onResetView:visible=>hudBtn?.setAttribute('aria-pressed',String(visible)),
    getSessionToken:()=>bridge?.getSessionToken?.(),
    isAstraRunning:()=>Boolean(bridge?.isAstraRunning?.()),
  });
  bridge=createAstraBridge({
    scene,camera,canvas,
    sceneHint:opts.effects?.style === 'lake' ? 'lake' : 'sakuramachi',
    inkCanvas:document.querySelector('#magic-ink'),
    effects,feedback,
    onWalkPalm:(sample,now)=>{
      if(walkEnabled && !document.hidden && palmWalk.observe(sample,now)) player.jump();
    },
    onHeadPose:(pose,now)=>{
      if(headEnabled){headLook.observe(pose,now);showHeadStatus();}
    },
    onTelemetry:data=>depthHud.update(data),
    onStateChange:({astraRunning,astraStarting,drawMode,gestureStyle})=>{
      if(!astraRunning || drawMode) palmWalk.reset();
      if(!astraRunning){headLook.reset();headLook.status='loading';}
      showHeadStatus();
      astraBtn?.setAttribute('aria-pressed',String(astraRunning));
      if(astraBtn)astraBtn.textContent=astraStarting?'连接中…':astraRunning?'停止 Astra':'Astra 隔空';
      if(gestureBtn){
        gestureBtn.textContent=({'two-hand':'双手绘',index:'单指绘',pinch:'捏合绘',off:'绘画关'}[gestureStyle])+' · L';
      }
      drawBtn?.setAttribute('aria-pressed',String(drawMode));
      if(modeOut)modeOut.textContent=astraRunning?'Astra RGB-D':drawMode?'手绘识别':'按钮模拟';
      placement.showStatus();
    },
  });

  // End the camera lease when returning to the menu or switching worlds.
  addEventListener('pagehide',()=>{if(bridge.isAstraRunning())void bridge.stopAstra(true);},{once:true});
  function reset(){for(const a of adapters)a.reset();bridge.resetStrokes();effects.reset();placement.select(null);feedback('天气与魔法已重置');}
  function home(){player.fly=false;player.vel.set(0,0,0);player.keys.clear();player.setPose(homePose.x,homePose.z,homePose.yaw,homePose.pitch);placement.select(null);feedback(opts.homeFeedback??'已回到花店门口');}
  const petals=['petals-fall','petals-soft','petals-glint'].map(n=>scene.getObjectByName(n)).filter(Boolean);
  function hide(){hud.classList.toggle('hidden');}
  function mute(e){const m=effects.audio.toggle();ctx.audio.muted=m;e.currentTarget.textContent=m?'已静音':'声音开';e.currentTarget.setAttribute('aria-pressed',String(m));if(!m){effects.audio.arm();effects.chimes?.arm?.();}}
  async function toggleAstra(){
    if(bridge.isAstraRunning()){await bridge.stopAstra();}
    else{
      placement.select(null);
      depthHud.setVisible(true);
      await bridge.startAstra();
    }
  }
  function toggleDraw(){
    const next=!bridge.isDrawMode();
    if(next)placement.select(null);
    bridge.setDrawMode(next);
  }
  function toggleGestureStyle(){
    const cur=bridge.getTelemetry().gestureStyle;
    bridge.setGestureStyle(({'two-hand':'pinch',pinch:'index',index:'off',off:'two-hand'})[cur]);
  }
  function toggleHud(){depthHud.toggle();}

  document.querySelector('#home').onclick=home;document.querySelector('#reset').onclick=reset;
  document.querySelector('#hide').onclick=hide;document.querySelector('#move').onclick=placement.move;document.querySelector('#mute').onclick=mute;
  if(astraBtn)astraBtn.onclick=()=>{void toggleAstra();};
  if(gestureBtn)gestureBtn.onclick=toggleGestureStyle;
  if(drawBtn)drawBtn.onclick=toggleDraw;
  if(hudBtn)hudBtn.onclick=toggleHud;

  hud.classList.toggle('hidden',params.has('clean')||params.has('shot'));
  const locked=()=>{hud.classList.toggle('locked',nav.isLocked());placement.showStatus();};
  document.addEventListener('pointerlockchange',locked);
  document.addEventListener('visibilitychange',()=>palmWalk.reset());
  let audioStarted=false;canvas.addEventListener('click',()=>{if(!audioStarted){ctx.audio.start();audioStarted=true;}});
  addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target?.isContentEditable||e.target?.closest?.('input,textarea,select'))return;
    const shortcut={KeyJ:walkStatus,KeyK:headToggle,KeyL:gestureBtn}[e.code];
    if(shortcut){e.preventDefault();shortcut.click();return;}
    if(e.code==='KeyR')home();if(e.code==='KeyH')hide();if(e.code==='Delete')reset();
    if(e.code==='Escape'){placement.select(null);if(bridge.isDrawMode())bridge.setDrawMode(false);}
    if(e.code==='KeyG'){e.preventDefault();toggleDraw();}
    if(e.code==='KeyV'){e.preventDefault();toggleHud();}
    if(e.code==='KeyP'&&petals.length){const enabled=!petals[0]?.visible;petals.forEach(p=>p.visible=enabled);feedback(enabled?'落花已开启':'落花已暂停');}
  });
  function capture(){camera.updateMatrixWorld(true);return {cameraWorld:camera.matrixWorld.clone(),projectionMatrix:camera.projectionMatrix.clone()};}
  window.AIRFORM={
    applyEffect:effects.apply,
    capture,
    astraToTown,
    attachHand(hand){scene.add(hand);return ()=>hand.removeFromParent();},
    connectStroke(recognize){const adapter=createStrokeInput(effects.apply,recognize);adapters.add(adapter);return {...adapter,disconnect(){adapter.reset();adapters.delete(adapter);}};},
    reset,
    nearestUmbrella:effects.nearestUmbrella,
    moveUmbrella:effects.moveUmbrella,
    nearestMovable:effects.nearestMovable,
    moveMovable:effects.moveMovable,
    startAstra:bridge.startAstra,
    stopAstra:bridge.stopAstra,
    setDepthMode:bridge.setDepthMode,
    setGestureStyle:bridge.setGestureStyle,
    setDrawMode:bridge.setDrawMode,
    getTelemetry:bridge.getTelemetry,
  };
  if(params.has('check'))window.airformCheck={
    inspect:effects.inspect,
    apply:effects.apply,
    placement:placement.state,
    reset,
    home,
    recordThunder:()=>effects.audio.recordTrack(),
    moveUmbrella:(id,x,y,z)=>effects.moveUmbrella(effects.findUmbrella(id),new T.Vector3(x,y,z),undefined,true),
    setDrawMode:bridge.setDrawMode,
    setDepthMode:bridge.setDepthMode,
    setGestureStyle:bridge.setGestureStyle,
    getTelemetry:bridge.getTelemetry,
    recognizeStrokes:bridge.recognizeStrokes,
    setDepthHud:visible=>depthHud.setVisible(visible),
    setHudView:view=>depthHud.setViewMode(view),
  };
  return {
    updateAstraInput(dt){
      const now=performance.now();
      if(headEnabled && bridge.isAstraRunning()) headLook.step(player,dt,now);
      const direction=walkEnabled && bridge.isAstraRunning() && !bridge.isDrawMode() && !document.hidden ? palmWalk.current(now) : '';
      const sprint=Boolean(direction && palmWalk.sprint);
      const label=(direction ? (sprint?'疾跑 ':'行走 ')+direction : walkEnabled ? '移动开' : '移动关')+' · J';
      if(walkStatus.textContent!==label) walkStatus.textContent=label;
      return {direction,sprint};
    },
    feedback,
    effectsActive:()=>effects.active(),
    step(dt,t){lights.step(dt);placement.update();effects.step(dt,t);bridge.stepOverlay(dt);},
    resize:h=>effects.resize(h),
    resizeOverlay:(w,h)=>bridge.resizeOverlay(w,h),
    isAstraRunning:()=>bridge.isAstraRunning(),
  };
}
