import { examplesFor } from './sketch-examples.js';
import { installGestureLessons } from './gesture-lessons.js';

function sketchPad(strokes, instruction) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 180;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',instruction);
  const ctx = canvas.getContext('2d');
  ctx.scale(1.8,1.8);
  ctx.lineWidth = 2.3;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = '#92e8f0';
  for (const stroke of strokes) {
    ctx.beginPath();
    ctx.moveTo(...stroke[0]);
    for (const point of stroke.slice(1)) ctx.lineTo(...point);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffb9be';
  for (const [start] of strokes) {
    ctx.beginPath();
    ctx.arc(...start, 2.1, 0, Math.PI*2);
    ctx.fill();
  }
  return canvas;
}

export function installGestureGuide(placeExample, style) {
  const sketchExamples = examplesFor(style);
  const guide = document.querySelector('#gesture-guide');
  installGestureLessons(guide);
  const catalog = guide.querySelector('#sketch-cards');
  const switches = guide.querySelectorAll('[data-guide]');
  const startOf = kind => sketchExamples.findIndex(([key]) => key === kind);
  const groups = [['天气',startOf('flower')],['魔法',startOf('sphere')],['召唤与造物',startOf('letter')],['字牌',sketchExamples.length]];
  let start = 0;
  for (const [group,end] of groups) {
    const heading = document.createElement('h3');
    heading.textContent = group;
    const list = document.createElement('ul');
    for (const [kind,name,instruction,result,strokes] of sketchExamples.slice(start,end)) {
      const card = document.createElement('li');
      const copy = document.createElement('div');
      const title = document.createElement('strong');
      const draw = document.createElement('p');
      const outcome = document.createElement('p');
      title.textContent = name;
      draw.textContent = instruction;
      outcome.textContent = '→ ' + result;
      const place = document.createElement('button');
      place.type = 'button';
      place.textContent = '在场景中生成';
      place.setAttribute('aria-label','在场景中生成'+name);
      place.onclick = ()=>{
        guide.open = false;
        document.querySelector('#town').focus();
        placeExample(kind);
      };
      copy.append(title,draw,outcome,place);
      card.append(sketchPad(strokes,instruction),copy);
      list.append(card);
    }
    catalog.append(heading,list);
    start = end;
  }
  for (const button of switches) {
    button.addEventListener('click',()=>{
      for (const candidate of switches) {
        const selected = candidate === button;
        candidate.setAttribute('aria-pressed',String(selected));
        document.getElementById(candidate.dataset.guide).hidden = !selected;
      }
    });
  }
  // Scroll the reference without adjusting the placement distance in the scene.
  guide.addEventListener('wheel',event=>event.stopPropagation(),{passive:true});
  guide.addEventListener('keydown',event=>{
    if (event.key === 'Escape' && guide.open) {
      guide.open=false;
      guide.querySelector('summary').focus();
      event.stopPropagation();
    }
    if (['Enter',' ','ArrowUp','ArrowDown'].includes(event.key)) event.stopPropagation();
  });
}
