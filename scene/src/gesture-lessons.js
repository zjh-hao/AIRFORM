// The lesson clock is shared by the input illustration and the miniature scene.
// Drawing uses coordinates local to a 240 × 150 panel and never sends live input.
const lessons = [
  ['walk','左掌行走','J',10,'只让张开的左掌入镜。四指的朝向决定前后左右，首次保持约半秒后开始行走。收起左掌或让右手入镜即停。'],
  ['run','拇指疾跑','J',6,'左手保持行走朝向，只收拢拇指切换为疾跑；重新张开拇指恢复普通行走。四个方向均可。'],
  ['jump','食指跳跃','J',8,'原地先握左拳，再只伸食指起跳。行走中保持其余三指伸直，单独收起食指起跳。保持动作到落地也只跳一次；恢复原手势后可再次触发。'],
  ['look','头部环视','K',10,'正视屏幕校准。左右转头环视，抬头或低头上下看；越过死区才转动，回正即停。需要时点击「正视校准」。'],
  ['both','双手绘画','L',7.5,'右手食指定位，左手握拳落笔、张开收笔。分两笔画伞面和伞柄，最后一笔结束后等 1.5 秒。'],
  ['pinch','捏合绘','L',7.5,'按 L 切到捏合绘。右手拇指和食指轻捏落笔，分开收笔。画好伞面后，移到弧顶再捏合，向下画伞柄。'],
  ['index','单指绘','L',7.5,'按 L 切到单指绘。只伸右手食指落笔，张开手掌收笔。L 也可切到「绘画关」。'],
  ['grab','右手抓取','',6,'右手指尖对准生成物，光标蓝黄闪动时稍停即可轻碰。握拳等光标变黄，移动手掌拖动，张掌释放。'],
  ['mouse','鼠标绘画','G',7.5,'按 G 进入手绘，按住左键画图，滚轮调节深度。退出手绘并停用 Astra 后，可用左键点按或拖动生成物。'],
  ['monitor','深度监控','V',6,'按 V 查看实景、深度或双图。绿线标出手部骨架，橙色椭圆标出头部，短线显示朝向。'],
];
const ink='#97e6ee', coral='#f4a7b2', paper='#f8e9d0', amber='#ffc075';
const clamp = n => Math.min(1,Math.max(0,n));
const ramp = (t,a,b) => clamp((t-a)/(b-a));
const mix = (a,b,k) => a+(b-a)*k;

function line(c, points, color, width=2) {
  c.strokeStyle=color;c.lineWidth=width;c.beginPath();
  c.moveTo(...points[0]);
  for(const p of points.slice(1)) c.lineTo(...p);
  c.stroke();
}
function oval(c,x,y,rx,ry,color) {
  c.fillStyle=color;c.beginPath();c.ellipse(x,y,rx,ry,0,0,2*Math.PI);c.fill();
}
function label(c,text,x,y,color=paper) {
  c.font='bold 12px "Microsoft YaHei UI",sans-serif';c.fillStyle=color;c.textAlign='center';c.fillText(text,x,y);
}
function grid(c) {
  c.fillStyle='#19242d';c.fillRect(0,0,240,150);
  for(let x=12;x<240;x+=16) for(let y=10;y<150;y+=16) oval(c,x,y,.65,.65,'#42525a');
}

const fingerX=[-15,-5,6,16], fingerLength=[36,45,40,30];
function hand(c,x,y,{side='right',scale=1,angle=0,fold=0,indexFold=fold,thumbFold=fold,point=0,pinch=0,skeleton=false}={}) {
  c.save();c.translate(x,y);c.rotate(angle);c.scale(side==='left'?-scale:scale,scale);
  const skin=side==='left'? '#edbc99':'#f3cba8', shade='#8e695a';
  c.fillStyle=side==='left'? '#699895':'#a6768c';
  c.fillRect(-13,15,26,21);
  c.fillStyle=skin;c.beginPath();c.moveTo(-18,-10);c.quadraticCurveTo(-24,3,-17,17);
  c.quadraticCurveTo(-12,30,2,28);c.quadraticCurveTo(18,28,21,12);
  c.lineTo(22,-9);c.quadraticCurveTo(7,-20,-18,-10);c.fill();
  const fingers=[];
  for(let i=0;i<4;i++){
    const bend=i===0?indexFold:clamp(fold+point);
    const base=[fingerX[i],-9],spread=(i-1.5)*3;
    let knuckle=[fingerX[i]+spread*.55,-11-fingerLength[i]*(1-.68*bend)*.6];
    let tip=[fingerX[i]+spread,-11-fingerLength[i]*(1-bend)+9*bend];
    if(i===0){
      knuckle=[mix(knuckle[0],-23,pinch),mix(knuckle[1],-33,pinch)];
      tip=[mix(tip[0],-31,pinch),mix(tip[1],-22,pinch)];
    }
    fingers.push([base,knuckle,tip]);
  }
  fingers.push([[-14,10],[mix(-29,-32,pinch),mix(2,-6,pinch)],
    [mix(mix(-39,0,thumbFold),-31,pinch),mix(mix(-10,0,thumbFold),-22,pinch)]]);
  for(const joints of fingers){
    line(c,joints,shade,10);line(c,joints,skin,8);
    if(skeleton){line(c,[[0,21],...joints],'#70ecae',1.7);for(const [jx,jy] of joints)oval(c,jx,jy,2,2,'#70ecae');}
  }
  if(!skeleton)line(c,[[-10,9],[0,12],[10,8]],'#c39076',1);
  c.restore();
}

function walking(a,b,t) {
  // Rotate about the wrist without translating the hand. The marker moves only
  // during the held part of each direction, after the initial arming interval.
  const dirs=['朝上 · 前进','朝右 · 右移','朝下 · 后退','朝左 · 左移'];
  const i=Math.min(3,Math.floor(t/2)), local=t-i*2;
  const angle=(i===0?0:i-1+ramp(local,0,.4))*Math.PI/2;
  hand(a,124,80,{side:'left',scale:.94,angle,fold:ramp(t,8,8.4)});
  label(a,'左手',120,137);
  grid(b);
  for(const [x,y] of [[24,17],[172,20],[22,96],[170,98]]){
    b.fillStyle='#50626c';b.fillRect(x,y,42,24);
    line(b,[[x-3,y],[x+21,y-9],[x+45,y]],'#a47e86',3);
  }
  const path=[[96,102],[96,49],[144,49],[144,102],[96,102]];
  line(b,path,'#425a63',2);
  const k=ramp(local,i===0?.5:.4,1.85);
  const pos=[mix(path[i][0],path[i+1][0],k),mix(path[i][1],path[i+1][1],k)];
  line(b,[...path.slice(0,i+1),pos],ink,3);
  oval(b,...pos,7,7,coral);
  label(b,'人物位置 · 俯视',120,139);
  return t>=8?'收掌 → 人物停止':t<.5?'保持朝上约半秒 → 准备行走':dirs[i];
}

function locomotion(a,b,t,id){
  const run=id==='run', movingJump=!run && t>=4, local=t%4;
  const action=local>=1 && local<3.3;
  const tucked=run ? t>=2 && t<4 : !movingJump;
  hand(a,120,81,{side:'left',scale:.86,fold:!run && !movingJump?1:0,
    indexFold:run?0:movingJump?Number(action):Number(!action),thumbFold:Number(tucked)});
  label(a,'左手',120,139);grid(b);
  const x=run ? 34+19*t+40*ramp(t,2,4) : movingJump ? 60+local*26 : 120;
  const flight=clamp((local-1)/.7);
  const y=105-(run?0:40*4*flight*(1-flight));
  line(b,[[16,106],[224,106]],paper,2);
  oval(b,x,105,10,2,'#76858b');oval(b,x,y-9,8,8,coral);
  label(b,run?(tucked?'疾跑':'步行'):(y<104?'空中':'地面'),120,138);
  if(run)return tucked?'拇指收拢 → 同方向加速':'拇指张开 → 普通速度';
  if(local<1)return movingJump?'左掌行走 → 准备收食指':'原地握拳 → 准备伸食指';
  if(local<1.7)return movingJump?'只收食指 → 行进中起跳':'只伸食指 → 原地起跳';
  return action?'保持手势 → 落地后不连跳':'恢复原手势 → 可再次触发';
}

function face(c,x,y,yaw,pitch,tracked=false) {
  oval(c,x,y+26,29,17,'#789a9c');oval(c,x,y,21,27,'#e8bb9a');
  const fx=x+yaw*10,fy=y-pitch*8;
  for(const off of [-7,7])oval(c,fx+off,fy-4,2,2,'#3a3336');
  line(c,[[fx,fy],[fx+yaw*3,fy+4],[fx+2,fy+4]],'#a57460',1.5);
  line(c,[[fx-4,fy+11],[fx+4,fy+11]],'#a57460',1.5);
  if(tracked){
    c.strokeStyle=amber;c.lineWidth=2;c.beginPath();c.ellipse(x,y,23,30,0,0,2*Math.PI);c.stroke();
    line(c,[[x,y],[x+16*yaw,y-12*pitch]],amber,2);
  }
}
function street(c,x,y) {
  c.save();c.translate(x,y);c.fillStyle='#354e63';c.fillRect(-150,-90,550,175);
  c.fillStyle='#556069';c.fillRect(-150,84,550,155);
  for(let i=-2;i<6;i++){
    const bx=i*65+8;c.fillStyle=i%2?'#bc9a88':'#89969c';c.fillRect(bx,48,52,36);
    line(c,[[bx-3,49],[bx+26,33],[bx+55,49]],'#655062',5);
    c.fillStyle='#e6c9a0';c.fillRect(bx+6,58,12,12);c.fillRect(bx+31,58,12,12);
  }
  for(let i=0;i<5;i++)line(c,[[-40+i*65,125],[-27+i*65,117]],'#dcd4bf',4);
  c.restore();
}
function looking(a,b,t) {
  const phase=Math.min(4,Math.floor(t/2));
  const wave=Math.sin((t%2)*Math.PI/2);
  const yaw=[0,-1,1,0,0][phase]*wave, pitch=[0,0,0,1,-1][phase]*wave;
  face(a,120,69,yaw,pitch);
  // Integrate the gaze sweep: scenery stays where the previous turn ended.
  const sweep=(1-Math.cos((t%2)*Math.PI/2))/2;
  const progress=-(phase===1?sweep:phase===2?1-sweep:0);
  const vertical=phase===3?sweep:phase===4?1-sweep:0;
  street(b,-progress*52,vertical*24);
  line(b,[[115,75],[125,75]],paper,1);line(b,[[120,70],[120,80]],paper,1);
  return ['正视校准 → 视角静止','向左转头 → 向左环视','向右转头 → 向右环视','抬头 → 向上看','低头 → 向下看'][phase];
}

function drawing(a,b,t,mode) {
  const top=ramp(t,1,2.3), stem=ramp(t,3.2,4.5);
  const down=(t>=1 && t<2.3)||(t>=3.2 && t<4.5);
  const arcPoint=k=>[120-41*Math.cos(Math.PI*k),56-30*Math.sin(Math.PI*k)];
  const lift=ramp(t,2.3,3.2);
  const [x,y]=t<2.3?arcPoint(top):[mix(161,120,lift),mix(56,26,lift)+stem*76];
  if(mode==='mouse'){
    a.save();a.translate(x-120,y-42);
    a.fillStyle='#9eb4bd';a.beginPath();a.roundRect(103,46,34,52,15);a.fill();
    if(down){a.fillStyle=coral;a.fillRect(105,56,14,13);}
    line(a,[[120,47],[120,68]],'#465a65');a.restore();
  }else{
    const two=mode==='both';
    if(two){hand(a,53,90,{side:'left',scale:.64,fold:down?1:0});label(a,'左手',50,138);}
    const handX=(two?163:120)+(x-120)*.58;
    hand(a,handX,73+(y-42)*.50,{scale:.72,point:mode==='index'?(down?1:0):two?1:0,pinch:mode==='pinch'&&down?1:0});
    label(a,'右手',two?169:120,138);
  }
  grid(b);
  const recognizeAt = 4.5 + 1.5;
  if(t>=recognizeAt){
    line(b,[[120,22],[120,102],[124,108],[131,108],[135,102]],paper,4);
    b.fillStyle=coral;b.beginPath();b.ellipse(120,56,41,30,0,Math.PI,2*Math.PI);b.fill();
    b.fillStyle=paper;b.beginPath();b.ellipse(120,56,18,30,0,Math.PI,2*Math.PI);b.fill();
    label(b,'雨伞',120,137);
    return '识别完成 → 生成雨伞';
  }
  if(top>0)line(b,Array.from({length:25},(_,i)=>arcPoint(top*i/24)),ink,4);
  if(stem>0)line(b,[[120,26],[120,y]],ink,4);
  oval(b,x,y,4,4,down?coral:paper);
  if(t>=4.5)return '收笔 → 等待识别 '+(Math.ceil((recognizeAt-t)*10)/10).toFixed(1)+' 秒';
  if(t<1)return '定位 → 光标移到第一笔起点';
  if(t<2.3)return '落笔 → 画开口向下的弧线';
  if(t<3.2)return '收笔换位置 → 光标回到弧顶';
  return '再次落笔 → 向下画伞柄';
}
function grabbing(a,b,t) {
  const travel=ramp(t,1.5,3.6),release=ramp(t,4,5.4);
  const held=t>=1 && t<4, x=69+travel*100;
  hand(a,80+76*travel-56*release,84,{scale:.83,fold:held?1:0});
  label(a,'右手',120,138);
  street(b,0,0);
  b.fillStyle=held?'#ffc2c9':'#e694a1';
  b.beginPath();b.arc(x,75,31,Math.PI,2*Math.PI);b.fill();
  line(b,[[x,75],[x,102],[x+4,106],[x+8,102]],paper,3);
    if (t>0.18 && t<0.95) {
      const drop=(t-0.18)/0.77;
      for (const side of [-1,1]) oval(b,x+side*(31+drop*11),75-9*drop+43*drop*drop,1.7,3.2,ink);
    }
  const color=t<1.2 || (t>=4 && release<.4) ? (Math.cos(t*8)>0?'#42abff':'#ffe04c') : held?'#ffe04c':ink;
  oval(b,x-56*release,83,4,4,color);
    return t<1?'对准雨伞稍停 → 抖落水滴':t<1.5?'握拳确认 → 光标常黄':t<4?'保持握拳并移动 → 雨伞跟随':'右手张开 → 雨伞留在放下的位置';
}
function monitoring(a,b,t) {
  const yaw=Math.sin(t*Math.PI/3),x=160+16*yaw;
  face(a,76,61,yaw,0);hand(a,x,92,{scale:.65,angle:yaw*.32});
  grid(b);face(b,76,61,yaw,0,true);hand(b,x,92,{scale:.65,angle:yaw*.32,skeleton:true});
  return '移动手掌与头部 → 骨架与头部朝向同步更新';
}

export function installGestureLessons(guide) {
  const section=guide.querySelector('#guide-actions');
  const choices=section.querySelector('#lesson-choices');
  const input=section.querySelector('#lesson-input').getContext('2d');
  const result=section.querySelector('#lesson-result').getContext('2d');
  const phase=section.querySelector('#lesson-phase'),seek=section.querySelector('#lesson-seek');
  const play=section.querySelector('#lesson-play');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let index=0,elapsed=0,playing=!motion.matches,request=0,previous=null;
  function paint(){
    for(const c of [input,result]){
      c.setTransform(2,0,0,2,0,0);c.lineCap=c.lineJoin='round';grid(c);
    }
    const [id,,,duration]=lessons[index];
    const render={walk:walking,run:locomotion,jump:locomotion,look:looking,grab:grabbing,monitor:monitoring}[id]??drawing;
    const message=render(input,result,elapsed,id);
    if(phase.textContent!==message)phase.textContent=message;
    seek.value=String(Math.round(elapsed/duration*1000));
    seek.setAttribute('aria-valuetext',elapsed.toFixed(1)+' 秒，'+message);
    play.textContent=playing?'暂停':'播放';
  }
  function tick(now){
    if(previous!==null)elapsed=(elapsed+Math.min((now-previous)/1000,.12))%lessons[index][3];
    previous=now;paint();request=requestAnimationFrame(tick);
  }
  function sync(){
    cancelAnimationFrame(request);previous=null;
    if(guide.open && !section.hidden && !document.hidden && !guide.closest('#hud.hidden')){
      paint();
      if(playing)request=requestAnimationFrame(tick);
    }
  }
  function select(i){
    index=i;elapsed=0;
    const [,title,key,,instruction]=lessons[i];
    section.querySelector('#lesson-title').textContent=title;
    section.querySelector('#lesson-key').textContent=key;
    section.querySelector('#lesson-key').hidden=!key;
    section.querySelector('#lesson-instruction').textContent=instruction;
    Array.from(choices.children).forEach((button,n)=>button.setAttribute('aria-pressed',String(n===i)));
    sync();
  }
  lessons.forEach(([,title],i)=>{
    const button=document.createElement('button');button.type='button';button.textContent=title;
    button.onclick=()=>select(i);choices.append(button);
  });
  play.onclick=()=>{playing=!playing;sync();};
  seek.oninput=()=>{playing=false;elapsed=Number(seek.value)/1000*lessons[index][3];sync();};
  guide.addEventListener('toggle',sync);
  document.addEventListener('visibilitychange',sync);
  motion.addEventListener('change',()=>{playing=!motion.matches;sync();});
  const observer=new MutationObserver(sync);
  observer.observe(section,{attributes:true,attributeFilter:['hidden']});
  observer.observe(guide.closest('#hud'),{attributes:true,attributeFilter:['class']});
  select(0);
}
