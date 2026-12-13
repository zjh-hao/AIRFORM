import test from 'node:test';
import assert from 'node:assert/strict';
import { PalmWalk } from '../../scene/src/palm-walk.js';
// Camera landmarks -> intent is covered in tests/python/test_scene_input.py.
// The viewer must use arrival times, including dropped and delayed packets.
const palm = (facing, sprint=false) => ({pose:'palm', backOpen:true, facing, sprint});

test('a new direction needs a half-second initial hold and expires after a gap', () => {
  const walk = new PalmWalk();
  walk.observe(palm('D'),0);
  for (const t of [100,200,300,400,500]) walk.observe(palm('W'),t);
  assert.equal(walk.current(500),'');
  walk.observe(palm('W'),600);
  assert.equal(walk.current(600),'W');
  for (const direction of ['A','D','S','']) {
    walk.observe(palm(direction),650);
    assert.equal(walk.current(650),direction);
  }
  walk.observe(null,700);
  assert.equal(walk.armed,false);
  walk.observe(palm('D'),710);
  assert.equal(walk.current(710),'');
  assert.equal(walk.current(1000),'');
});

test('walking and sprinting preserve all four headings; walking index edge jumps once until reopened',()=>{
  for(const direction of ['W','D','S','A']){
    const walk=new PalmWalk();let t=0,jumps=0;
    const observe=({index=true,thumb=true},n)=>{
      const sample = index ? palm(direction,!thumb)
        : {pose:'index-in', backOpen:true, facing:direction, sprint:thumb?false:null};
      for(let i=0;i<n;i++,t+=35)if(walk.observe(sample,t))jumps++;
    };
    observe({},20);
    assert.equal(walk.direction,direction);assert.equal(walk.sprint,false);
    observe({thumb:false},5);
    assert.equal(walk.direction,direction);assert.equal(walk.sprint,true);
    observe({thumb:false,index:false},60);
    assert.equal(jumps,1);assert.equal(walk.direction,direction);assert.equal(walk.sprint,true);
    observe({},5);assert.equal(walk.sprint,false);
    observe({index:false},10);assert.equal(jumps,2);
    walk.observe(null,t++);
    observe({index:false},40);assert.equal(jumps,2);assert.equal(walk.direction,'');
  }
});

test('stationary jump needs a fist then an index-only extension and a new fist to rearm',()=>{
  const walk=new PalmWalk();let t=0,jumps=0;
  function observe(index,n,thumb=false){
    const pose=index?(thumb?null:'point'):'fist';
    for(let i=0;i<n;i++,t+=30) {
      if(walk.observe({pose,backOpen:false,facing:'',sprint:false},t)) jumps++;
      assert.equal(walk.direction,'');
    }
  }
  observe(true,10);assert.equal(jumps,0);
  observe(false,6);observe(true,1);observe(false,6);assert.equal(jumps,0);
  observe(true,60);assert.equal(jumps,1);
  observe(false,5);observe(true,10,true);assert.equal(jumps,1);
  observe(false,5);observe(true,5);assert.equal(jumps,2);
  walk.reset();observe(true,30);assert.equal(jumps,2);
});

test('sprint hysteresis and an ambiguous pose preserve the correct movement state',()=>{
  const walk=new PalmWalk();
  for(let t=0;t<=500;t+=100) walk.observe(palm('W',true),t);
  walk.observe(palm('W',null),550);
  assert.equal(walk.sprint,true);
  walk.observe({pose:null,backOpen:true,facing:'D',sprint:null},600);
  assert.equal(walk.current(600),'D');
  assert.equal(walk.sprint,true);
  walk.observe(null,620);
  assert.equal(walk.sprint,false);
  assert.equal(walk.current(620),'');
});
