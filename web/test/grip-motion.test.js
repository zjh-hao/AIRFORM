import test from 'node:test';
import assert from 'node:assert/strict';
import { GripMotion, palmSample } from '../../scene/src/grip-motion.js';

const target = {id:1};
const p = (x=.5,z=650) => ({x,y:.5,z});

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

test('palm translation ignores fingertip curl and fingertip depth', () => {
  const hand=Array.from({length:21},()=>({x:.6,y:.4}));
  const a=palmSample(hand,{palmMm:640,tipMm:550});
  hand[8]={x:.32,y:.7};
  assert.deepEqual(palmSample(hand,{palmMm:640,tipMm:800}),a);
  assert.equal(palmSample(hand,{tipMm:600}).z,null);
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
