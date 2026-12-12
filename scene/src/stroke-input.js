import {Vector3,Matrix4} from 'three';

const tools=new Set([
  'sun','moon','star','cloud','lightning','snow','snowflake','umbrella',
  'flower','butterfly','crown','sign','letter','glyph',
  'sphere','cube','pyramid','diamond','hexagon','house','tree','smiley','hourglass'
]);
let adapters=0;

/**
 * Convert a point already deprojected to Astra color-camera millimeters.
 * cameraWorld is the town camera's capture-time matrix.
 */
export function astraToTown(pointMm,cameraWorld,rig={}){
  const {unitsPerMeter=1,astraToViewer=new Matrix4()}=rig;
  return new Vector3(pointMm.x,-pointMm.y,-pointMm.z)
    .multiplyScalar(unitsPerMeter/1000).applyMatrix4(astraToViewer).applyMatrix4(cameraWorld);
}

/**
 * The caller supplies sketch recognition and a capture-time camera.
 * begin() returns an opaque token. Calling end(token) twice joins the first result.
 */
export function createStrokeInput(applyEffect,recognize) {
  let epoch=0, counter=0;
  const prefix='astra-'+ ++adapters;
  let current=null;
  const completed=new WeakMap();

  function begin({cameraWorld,projectionMatrix,project}){
    const token=Object.freeze({id:prefix+'-'+ ++counter});
    const observer=new Vector3().setFromMatrixPosition(cameraWorld);
        let projectWorld=project;
    if(!projectWorld){
      const worldToClip=projectionMatrix.clone().multiply(cameraWorld.clone().invert());
      projectWorld=point=>{
        const clip=point.applyMatrix4(worldToClip);
        return [clip.x,clip.y];
      };
    }
    current={token,observer,project:projectWorld,world:[],epoch};
    return token;
  }

  function append(token,worldPoint){
    if(current?.token!==token||!worldPoint||![worldPoint.x,worldPoint.y,worldPoint.z].every(Number.isFinite))return false;
    current.world.push(new Vector3().copy(worldPoint));
    return true;
  }

  function end(token){
    if(!token)return Promise.resolve({ok:false,reason:'inactive-stroke'});
    if(completed.has(token))return completed.get(token);
    if(current?.token!==token)return Promise.resolve({ok:false,reason:'inactive-stroke'});
    const stroke=current;current=null;
    const result=Promise.resolve().then(async()=>{
      if(stroke.epoch!==epoch)return {ok:false,reason:'stale-stroke'};
      if(stroke.world.length<4)return {ok:false,reason:'short-stroke'};
      const projected=stroke.world.map(p=>stroke.project(p.clone()));
      const center=stroke.world.reduce((c,p)=>c.add(p),new Vector3()).divideScalar(stroke.world.length);
      const endpoint=stroke.world.at(-1).clone();
      const direction=center.clone().sub(stroke.observer).normalize();
      let classification;
      try{classification=await recognize(projected,token.id);}
      catch{return {ok:false,reason:'recognition-error'};}
      if(stroke.epoch!==epoch)return {ok:false,reason:'stale-stroke'};
      const rawKind=classification?.kind==='pattern'?classification.type:classification?.kind;
      if(!tools.has(rawKind))return {ok:false,reason:'unknown-shape'};
      const kind=rawKind==='snowflake'?'snow':rawKind;
      return applyEffect({
        kind,position:kind==='lightning'?endpoint:center,
        direction,scale:classification.scale,
        text:classification.text??classification.char,
        shapeType:classification.shapeType,fromSketch:true,
        requestId:token.id
      });
    });
    completed.set(token,result);
    return result;
  }

  function cancel(token){
    if(current?.token!==token)return false;
    current=null;
    return true;
  }
  function reset(){current=null;epoch++;}
  return {begin,append,end,cancel,reset};
}


