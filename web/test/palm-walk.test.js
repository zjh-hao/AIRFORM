import test from 'node:test';
import assert from 'node:assert/strict';
import { PalmWalk } from '../../scene/src/palm-walk.js';
import { sceneHandRoles } from '../../scene/src/two-hand-pen.js';

function fingers({index=true, back=true, thumb=true}={}) {
  const points=Array.from({length:21},()=>({x:0,y:0,z:0}));
  for(const [i,mcp] of [5,9,13,17].entries()){
    const x=(1.5-i)*.023;
    const straight=i===0?index:back;
    for(const [j,y] of [-.09,-.125,-.15,straight?-.18:-.068].entries())points[mcp+j]={x,y,z:0};
  }
  points[4]={x:thumb?.084:.018,y:-.067,z:0};
  return points;
}

test('only a lone labelled left hand can walk; only an unambiguous right hand can draw or grab', () => {
  const roles = (...sides) => sceneHandRoles({landmarks:sides.map(()=>Array(21)),handedness:sides.map(categoryName=>[{categoryName}])});
  assert.deepEqual(roles('Left'), {right:null, walk:true});
  assert.deepEqual(roles('Right'), {right:0, walk:false});
  assert.deepEqual(roles('Left','Right'), {right:1, walk:false});
  assert.deepEqual(roles('Right','Left'), {right:0, walk:false});
  assert.deepEqual(roles('Right','Right'), {right:null, walk:false});
  assert.deepEqual(roles('Unknown'), {right:null, walk:false});
});

test('orientation drives walking independently of hand position, with a half-second initial hold', () => {
  const walk = new PalmWalk();
  function pose(dx, dy, x=.5, y=.5) {
    const hand=Array.from({length:21},()=>({x:x+dx,y:y+dy}));
    hand[0]={x,y};
    return hand;
  }
  const world=fingers();
  walk.observe(pose(-.1,0),0,world);
  for (const t of [100,200,300,400,500]) walk.observe(pose(0,-.1),t,world);
  assert.equal(walk.current(500),'');
  walk.observe(pose(0,-.1,.7,.8),600,world);
  assert.equal(walk.current(600),'W');
  for (const [dx,dy,direction] of [[.1,0,'A'],[-.1,0,'D'],[0,.1,'S'],[0,0,'']]) {
    walk.observe(pose(dx,dy),650,world);
    assert.equal(walk.current(650),direction);
  }
  walk.observe(null,700);
  assert.equal(walk.armed,false);
  walk.observe(pose(-.1,0),710,world);
  assert.equal(walk.current(710),'');
  assert.equal(walk.current(1000),'');
});

test('walking and sprinting preserve all four headings; walking index edge jumps once until reopened',()=>{
  for(const [turn,direction] of [[0,'W'],[1,'D'],[2,'S'],[3,'A']]){
    const walk=new PalmWalk();let t=0,jumps=0;
    const observe=(opts,n)=>{
      const angle=-turn*Math.PI/2, c=Math.cos(angle),s=Math.sin(angle);
      const world=fingers(opts).map(({x,y,z})=>({x:c*x-s*y,y:s*x+c*y,z}));
      const image=world.map(({x,y})=>({x:.5+x*.75,y:.5+y}));
      for(let i=0;i<n;i++,t+=35)if(walk.observe(image,t,world))jumps++;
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
    const world=fingers({index,back:false,thumb});
    const image=world.map(({x,y})=>({x:.5+x,y:.5+y}));
    for(let i=0;i<n;i++,t+=30) {
      if(walk.observe(image,t,world)) jumps++;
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
