import * as T from 'three';

// At daylight=1 and warmth=0 every value below is the upstream value.
export function stationWeather(ctx,pipeline){
  const {sky,sunDir,shared,scene}=ctx;
  const original=sunDir.clone(),solar=original.clone(),lunar=new T.Vector3(.36,.67,-.60).normalize(),aim=new T.Vector3();
  const state={value:1,target:1,flash:0};
  let warmth=0,warmTarget=0;
  const colors=[
    [sky.uniforms.uZenith.value,'#0a1637'],[sky.uniforms.uMid.value,'#1c3158'],[sky.uniforms.uHorizon.value,'#475074'],
    [sky.uniforms.uWarm.value,'#685b80'],[sky.uniforms.uFog.value,'#414865'],[scene.fog.color,'#414865'],
    [sky.sun.color,'#abbdf5'],[sky.hemi.color,'#8296d2'],[sky.hemi.groundColor,'#68637f']
  ].map(([out,night])=>({out,day:out.clone(),night:new T.Color(night)}));
  const gold=new T.Color('#ffdaab');
  return {state,
    day(d){state.target=1;warmTarget=1;solar.copy(d);},
    night(d){state.target=0;warmTarget=0;if(d)lunar.copy(d);},
    pulse(){state.flash=1;},
    reset(){state.target=1;state.flash=0;warmTarget=0;solar.copy(original);},
    step(dt){
      const f=1-Math.exp(-dt*1.45);
      const approach=(a,b)=>Math.abs(a-b)<.0003?b:T.MathUtils.lerp(a,b,f);
      state.value=approach(state.value,state.target);warmth=approach(warmth,warmTarget);
      state.flash=Math.max(0,state.flash-dt*2.0);
      const day=state.value,flash=state.flash**2;
      aim.copy(lunar).lerp(solar,day).normalize();sunDir.lerp(aim,Math.min(1,f*1.7)).normalize();
      if(sunDir.distanceToSquared(aim)<1e-7)sunDir.copy(aim);
      for(const c of colors)c.out.copy(c.night).lerp(c.day,day);
      sky.sun.color.lerp(gold,warmth*.57);
      sky.sun.intensity=.42+2.33*day+.32*warmth+flash*2.6;
      sky.hemi.intensity=.60+1.02*day+flash*1.60;
      sky.uniforms.uSun.value.copy(sunDir);shared.uSunDir.value.copy(sunDir);
      sky.uniforms.uDaylight.value=day;sky.uniforms.uSolarDisc.value=day*(1-warmth);
      pipeline.compMat.uniforms.uDaylight.value=day;
      pipeline.compMat.uniforms.uExposure.value=1+.035*warmth+flash*.48;
    }
  };
}
