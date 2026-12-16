import test from 'node:test';
import assert from 'node:assert/strict';
import { DrawingDepth, mapDepthMmToSceneDist } from '../../scene/src/drawing-depth.js';

test('a missing depth stream offers a usable plane without claiming a sensor value', () => {
  const d = new DrawingDepth();
  for (let t=0;t<=3000;t+=45) {
    d.update(t,null);
    assert.equal(d.distanceM,10);
    assert.equal(d.tip,null);
    assert.equal(d.mm,null);
    assert.equal(d.canLock,false);
  }
  d.update(3100,{tipMm:750,palmMm:null});
  d.update(3145,null);
  d.update(3190,{tipMm:745,palmMm:null});
  assert.ok(d.canLock);
  assert.equal(d.distanceM,mapDepthMmToSceneDist(745));
  d.update(3250,null);
  assert.ok(d.canLock);
  assert.equal(d.distanceM,mapDepthMmToSceneDist(745));
  d.update(3500,null);
  assert.equal(d.distanceM,10);
  assert.equal(d.canLock,false);
});

test('placement grows continuously from 3.2 to 32 m, including the slope change', () => {
  assert.equal(mapDepthMmToSceneDist(300),3.2);
  assert.equal(mapDepthMmToSceneDist(680),12);
  assert.equal(mapDepthMmToSceneDist(1500),32);
  for (let mm=340;mm<1250;mm++) {
    const delta = mapDepthMmToSceneDist(mm+1)-mapDepthMmToSceneDist(mm);
    assert.ok(delta>0 && delta<.036);
  }
});

test('transient tip loss follows the palm without adding the finger length', () => {
  const d = new DrawingDepth();
  for (const t of [0,50]) d.update(t,{tipMm:520,palmMm:610});
  d.update(100,{tipMm:null,palmMm:610});
  assert.equal(d.mm,520);
  d.update(150,{tipMm:null,palmMm:630});
  assert.ok(d.ready && d.mm>520 && d.mm<540);
  for (let t=200;t<=1100;t+=50) {
    const before=d.mm;
    d.update(t,{tipMm:null,palmMm:630});
    assert.ok(d.ready && d.mm>=before && d.mm-before<12);
  }
  assert.ok(d.mm>625);
});

test('bad frames never provide a lock, reacquisition does not blend stale depth', () => {
  const d = new DrawingDepth();
  for (const t of [0,50]) d.update(t,{tipMm:600,palmMm:650});
  d.update(100,{tipMm:1800,palmMm:1800});
  assert.equal(d.ready,false);
  d.update(150,{tipMm:600,palmMm:650});
  assert.equal(d.mm,600);
  d.update(200,null);
  assert.equal(d.ready,false);
  d.update(700,null);
  assert.equal(d.mm,null);
  d.update(750,{tipMm:null,palmMm:930});
  assert.equal(d.ready,false);
  d.update(800,{tipMm:null,palmMm:930});
  assert.equal(d.mm,930);
  assert.equal(d.ready,true);
});
