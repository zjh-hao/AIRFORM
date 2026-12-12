// South China University of Technology
// December 12, 2026 21:49 Beijing Time
// Benjamin Dang

import assert from 'node:assert/strict';
import {isMoonStroke} from '../src/moon-stroke.js';
import {sketchExamples} from '../src/sketch-examples.js';
import paths from '../src/gesture-paths.json' with {type:'json'};

for (const [key,,,,lines] of sketchExamples) assert.equal(isMoonStroke(lines),key==='moon',key);
const [full] = paths.moon;
const mid = full.findIndex(p=>p[1]===90);
const open = full.slice(0,mid+1), inner = full.slice(mid);
const noisy = full.slice(0,-4).map(([x,y],i)=>[x+2*Math.cos(i*2.8),y+2*Math.sin(i*2.8)]);
const round = Array.from({length:24},(_,i)=>{
  const angle = (45+270*i/23)*Math.PI/180;
  return [0.82*Math.cos(angle),Math.sin(angle)];
});
assert.ok(isMoonStroke([open.slice(0,10),open.slice(11)]));
assert.ok(isMoonStroke([full.slice(0,10),full.slice(11,29),full.slice(30)]));
for (const lines of [[open],[round],[full],[noisy],[open,inner.slice(0,-4)],[inner.toReversed(),open]]) {
  for (const sign of [-1,1]) {
    const drawn = lines.map(line=>line.toReversed().map(([x,y])=>[x*sign+0.24*y,y-0.24*x*sign]));
    assert.ok(isMoonStroke(drawn),JSON.stringify(lines));
  }
}
const [circle] = paths.sphere;
for (const lines of [[circle.slice(2,-2)],[circle.slice(0,21),circle.slice(20)],
  [open.map(([x,y])=>[y,x])],[[[0,0],[1,1],[2,2],[3,3],[4,4]]],
  [[[1,0],[0.5,0],[0,0],[0,0.5],[0,1],[0.5,1],[1,1]]]]) {
  assert.equal(isMoonStroke(lines),false,JSON.stringify(lines));
}
console.log('Moon gesture, full guide, and near misses passed.');
