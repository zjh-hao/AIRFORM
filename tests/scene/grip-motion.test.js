import test from 'node:test';
import assert from 'node:assert/strict';
import { GripMotion } from '../../scene/src/grip-motion.js';

const target = {id:1};
const p = (x=.5,z=650) => ({x,y:.5,z});

test('equal physical X and Z motions have equal gain and deadband on both sides of 680 mm', () => {
  for (const depth of [450,650,680,800,1100]) {
    const g = new GripMotion();
    g.calibrate({width:640,intrinsics:[500,500,320,240]});
    for (let t=0;t<=1000;t+=33) {
      const mm = Math.max(0, Math.min(100, (t-300)*.25));
      g.update(t,target,true,false,p(.5+mm*500/(640*depth),depth+mm));
      if (g.held) assert.ok(Math.abs(g.offset.x-g.offset.z/g.mmPerWidth)<1e-9);
    }
    assert.ok(g.offset.z>80);
  }
});

test('a single bad Z frame or a depth hole never moves Z or interrupts X', () => {
  for (const dt of [16,33,50,70]) {
    const g = new GripMotion();
    let t=0;
    for (;t<500;t+=dt) g.update(t,target,true,false,p());
    for (const z of [700,650,650,650,650,null,750,750,750,750,750,750,750]) {
      g.update(t,target,true,false,p(.62,z));
      assert.equal(g.offset.z,0);
      t+=dt;
    }
    assert.ok(g.offset.x>.1);
    for(let i=0;i<15;i++,t+=dt) g.update(t,target,true,false,p(.62,710));
    assert.ok(g.offset.z < -30);
    const before = g.offset.z;
    for(const z of [null,1200,900,900,900,900,900,900,900,900]) {
      g.update(t,target,true,false,p(.62,z));
      assert.equal(g.offset.z,before);
      t+=dt;
    }
  }
});

test('closing and small palm jitter never translate the target', () => {
  const g = new GripMotion();
  for (let t=0;t<180;t+=30) {
    assert.equal(g.update(t,target,true,false,p(.4+t*.0005)),null);
    assert.equal(g.held,null);
  }
  for(let t=180;t<=660;t+=30) {
    assert.equal(g.update(t,null,true,false,p(.5+.004*Math.sin(t),650+5*Math.sin(t))),null);
  }
  assert.equal(g.held,target);
  assert.deepEqual(g.offset,{x:0,y:0,z:0});
});

test('intentional translation survives the deadband; opening discards uncommitted displacement', () => {
  const g = new GripMotion();
  for(let t=0;t<=240;t+=30) g.update(t,target,true,false,p());
  assert.equal(g.held,target);
  for(let t=270;t<=750;t+=30) g.update(t,target,true,false,p(.62,690));
  assert.ok(g.offset.x>.09 && g.offset.z>20);
  g.update(780,target,true,false,p(.62,690));
  const before={...g.offset};
  for(let t=810;t<=900;t+=30) {
    g.update(t,target,false,false,p(.72,750),false);
    assert.deepEqual(g.offset,before);
  }
  for(let t=930;t<=1020;t+=30) {
    assert.equal(g.update(t,target,false,true,p(.78,800)),null);
    assert.equal(g.held,target);
    assert.deepEqual(g.offset,before);
  }
  g.update(1050,target,false,true,p(.78,800));
  assert.equal(g.held,null);
});

test('short hand loss freezes then rebases; long loss cancels the grip', () => {
  const g = new GripMotion();
  for(let t=0;t<=240;t+=30) g.update(t,target,true,false,p());
  g.update(270,null,false,false,null);
  for(let t=330;t<=600;t+=30) assert.equal(g.update(t,null,true,false,p(.72)),null);
  assert.equal(g.held,target);
  g.update(1000,null,false,false,null);
  assert.equal(g.held,null);
});

test('no palm depth keeps a grip in the image plane, resuming without a z jump', () => {
  const g=new GripMotion();
  for(let t=0;t<=360;t+=30) g.update(t,target,true,false,p(.5,null));
  assert.equal(g.held,target);
  for(let t=390;t<=600;t+=30) g.update(t,null,true,false,p(.5,940));
  assert.equal(g.offset.z,0);
});

test('a looser fist keeps moving the original object through a one-frame false open', () => {
  const g = new GripMotion();
  for(let t=0;t<=300;t+=30) g.update(t,target,true,false,p());
  for(let t=330;t<=990;t+=30) {
    const falseOpen = t===450;
    g.update(t,null,false,falseOpen,p(.5+(t-300)*.0002),!falseOpen);
    assert.equal(g.held,target);
  }
  assert.ok(g.offset.x>.10);
});

test('visible but ambiguous fingers pause without expiring the grip or jumping on recovery', () => {
  const g = new GripMotion();
  for(let t=0;t<=300;t+=30) g.update(t,target,true,false,p());
  for(let t=330;t<1200;t+=30) {
    assert.equal(g.update(t,null,false,false,p(.6),false),null);
    assert.equal(g.held,target);
  }
  assert.equal(g.update(1200,null,false,false,p(.6),true),null);
  assert.equal(g.held,target);
  assert.equal(g.offset.x,0);
});
