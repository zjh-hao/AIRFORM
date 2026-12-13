import test from 'node:test';
import assert from 'node:assert/strict';
import { drawHeadOverlay } from '../../scene/src/depth-hud.js';

test('face outline mirrors into each registered pane, shows direction and clears on loss', () => {
  const calls = [];
  const ctx = new Proxy({}, {get: (_, name) => (...args) => calls.push([name,...args])});
  const pose = {status:'tracked', bounds:[.125,.25,.375,.75], yaw:30, pitch:30};
  for (const [offset,width,height] of [[0,320,240],[0,240,180],[240,240,180]]) {
    calls.length=0;
    drawHeadOverlay(ctx,pose,offset,width,height);
    const x=offset+.75*width, y=.5*height;
    assert.deepEqual(calls.find(c=>c[0]==='ellipse').slice(1,5),[x,y,.125*width,.25*height]);
    const tip=calls.find(c=>c[0]==='lineTo');
    assert.ok(tip[1]<x && tip[2]<y);
  }
  calls.length=0;
  drawHeadOverlay(ctx,{...pose,status:'lost'},0,320,240);
  assert.equal(calls.length,0);
});
