import { sketchbook, makePage, clamp, ink, paper } from './paper.js';
import { town } from './town.js';
import { lake as lakeside } from './lake.js';

const tau = Math.PI * 2;
function ellipse(ctx, x, y, rx, ry, fill, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x,y,rx,ry,angle,0,tau);
  ctx.fillStyle = fill;
  ctx.fill();
}

function petals(ctx, time) {
  for (let i=0; i<29; i++) {
    const t = (time * (.11+.017*(i%4)) + i*.313) % 1;
    const x = 68 + (i*139 % 680) + t*125 + Math.sin(i*7 + t*11)*24;
    const y = 13+t*390;
    ctx.globalAlpha = Math.min(1,t*8,(1-t)*7);
    ellipse(ctx,x,y,3+i%4,1.5+Math.sin(i+time*4),'#ec788a',Math.sin(i+time*2)*1.6);
  }
  ctx.globalAlpha = 1;
}

function ripples(ctx, time) {
  for (const [x,y,offset] of [[255,358,0],[752,303,.7],[805,369,.23],[156,275,.45]]) {
    const r = (time*.48+offset)%1;
    ctx.globalAlpha = Math.sin(r*Math.PI);
    ctx.strokeStyle = '#317e84';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.ellipse(x,y,8+r*41,1+r*7,0,0,tau);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function butterfly(ctx, phase) {
  ctx.translate(-94*phase, 14*phase + Math.sin(phase*10)*14);
  ctx.rotate(-.5 + Math.sin(phase*10)*.37);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.3;
  for (const side of [-1,1]) {
    ctx.save();
    ctx.scale(side*(.65 + .35*Math.sin(phase*46)),1);
    ctx.beginPath();
    ctx.moveTo(0,1);
    ctx.bezierCurveTo(2,-20,32,-31,30,-21);
    ctx.bezierCurveTo(29,-10,23,-4,18,-1);
    ctx.bezierCurveTo(28,8,16,11,18,19);
    ctx.bezierCurveTo(7,15,4,12,0,1);
    ctx.fillStyle = '#7cd3f4';
    ctx.fill();
    ctx.stroke();
    ellipse(ctx,15,6,4,3,'#225b87');
    ellipse(ctx,22,-15,4,2,paper,-.7);
    ctx.beginPath();
    ctx.moveTo(1,0);
    ctx.lineTo(17,-10);
    ctx.moveTo(0,-6);
    ctx.lineTo(6,-15);
    ctx.stroke();
    ctx.restore();
  }
  ellipse(ctx,0,0,2.4,11,ink);
}

function trout(ctx, phase) {
  ctx.translate((phase-.5)*113,17-Math.sin(phase*Math.PI)*33);
  ctx.rotate(-Math.cos(phase*Math.PI)*.63);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.3;
  const tail = Math.sin(phase*25)*5;
  ctx.beginPath();
  ctx.moveTo(-24,0);
  ctx.lineTo(-40,tail-10);
  ctx.lineTo(-37,tail);
  ctx.lineTo(-40,tail+10);
  ctx.lineTo(-21,4);
  ctx.lineTo(-5,12);
  ctx.lineTo(-12,19);
  ctx.lineTo(7,12);
  ctx.quadraticCurveTo(25,11,34,1);
  ctx.quadraticCurveTo(20,-12,2,-11);
  ctx.lineTo(-14,-19);
  ctx.lineTo(-11,-9);
  ctx.closePath();
  ctx.fillStyle = '#9ac6bb';
  ctx.fill();
  ctx.stroke();
  ellipse(ctx,1,2,25,3.3,'#e87569');
  ellipse(ctx,23,-1,2.8,2.8,ink);
  for (const x of [-12,-6,0,6,12]) ellipse(ctx,x,Math.sin(x*2)*1.4-5,1.2,1.3,ink);
}

// Match the guide's blue stroke and pink start point. Finish a real in-game
// gesture before showing the creature it summons.
function gesture(ctx, lake, time) {
  const t = time % 4;
  ctx.save();
  ctx.translate(lake ? 238 : 538, lake ? 318 : 58);
  if (t < 1.66) {
    ctx.globalAlpha = clamp((1.66-t)*3);
    ctx.beginPath();
    let x,y;
    for (let i=0; i<=Math.min(100,Math.floor(t*80)); i++) {
      const a=i*tau/100;
      x = lake ? 29*Math.sin(a) : 45*Math.sin(a);
      y = lake ? -28*Math.cos(a) : -20*Math.sin(2*a);
      ctx.lineTo(x,y);
    }
    ctx.strokeStyle = paper;
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#418fea';
    ctx.lineWidth = 4;
    ctx.stroke();
    ellipse(ctx,0,lake ? -28 : 0,5,5,'#ff7395');
    ellipse(ctx,x,y,4,4,ink);
  }
  if (t > 1.4) {
    const u = (t-1.4)/2.6;
    ctx.globalAlpha = clamp(Math.min(u*9,(1-u)*6));
    ctx.scale(ctx.globalAlpha,ctx.globalAlpha);
    if (lake) trout(ctx,u);
    else butterfly(ctx,u);
  }
  ctx.restore();
}

export function createIllustration(canvas, { lake, width }) {
  canvas.width = width;
  canvas.height = Math.round(width*.43);
  const page = sketchbook();
  if (lake) lakeside(page);
  else town(page);
  const draw = makePage(canvas,page.layers);
  return function render(elapsed, detailTime = elapsed) {
    const ctx = draw(elapsed);
    if (lake) ripples(ctx, detailTime);
    else petals(ctx, detailTime);
    if (detailTime >= 1) gesture(ctx,lake,detailTime-1);
  };
}

export function paint(canvas, settings) {
  const render = createIllustration(canvas, settings);
  if (settings.still) {
    render(4, 4);
    return;
  }
  const start = performance.now();
  let frame, last = -100, percent = 0, drawn = 0;
  function tick(now) {
    if (now - last >= 30) {
      const elapsed = Math.max(0, now-start)/1000;
      // The town builds in many small steps. Follow its milestones, but keep
      // sketching even while the main thread is compiling a single large step.
      const target = settings.lake ? elapsed * 1.12 : elapsed * .17 + percent * .026 + .16;
      const step = Math.max(0, now-last) / 1000;
      drawn = percent === 100 ? 4 : Math.min(target, drawn + step * 1.25);
      render(drawn, elapsed);
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }
  tick(start);
  return {
    stop() { cancelAnimationFrame(frame); },
    progress(value) { percent = value; }
  };
}
