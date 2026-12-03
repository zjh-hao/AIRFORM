import test from 'node:test';
import assert from 'node:assert/strict';
import { HeadLook } from '../../scene/src/head-look.js';

test('small deviations from calibrated neutral and returning inside the dead zone do not turn', () => {
  const look = new HeadLook(), player = { yaw: 0, pitch: 0 };
  const sample = (t, yaw, pitch) => look.observe({ status:'tracked', sampleMs:t, yaw, pitch },t);
  for(let t=0;t<300;t+=50) sample(t,6,-3);
  for(let t=300;t<900;t+=50) {
    sample(t,18,-13);
    look.step(player,.05,t);
  }
  assert.deepEqual(player,{ yaw:0,pitch:0 });
  sample(1020,35,30);
  look.step(player,.05,1020);
  assert.ok(player.yaw>0 && player.pitch>0);
  const stopped={...player};
  sample(1070,12,2);
  look.step(player,.05,1070);
  assert.deepEqual(player,stopped);
});

test('head look calibrates once per face sample and turns in all four directions without hands', () => {
  for (const [yaw, pitch] of [[20, 0], [-20, 0], [0, 20], [0, -20]]) {
    const look = new HeadLook(), player = { yaw: 0, pitch: 0 };
    const pose = (t, y, p) => look.observe({ status: 'tracked', sampleMs: t, yaw: y, pitch: p }, t);
    for (let t = 0; t < 300; t += 50) pose(t, 3, -4);
    assert.equal(look.status, 'tracked');
    look.step(player, 0.04, 250);
    assert.deepEqual(player, { yaw: 0, pitch: 0 });
    pose(400, 3 + yaw, -4 + pitch);
    look.step(player, 0.04, 400);
    assert.equal(Math.sign(player.yaw), Math.sign(yaw));
    assert.equal(Math.sign(player.pitch), Math.sign(pitch));
    const stopped = { ...player };
    look.observe({ status: 'tracked', sampleMs: 400, yaw, pitch }, 800);
    look.step(player, 0.04, 800);
    assert.deepEqual(player, stopped);
    look.observe({ status: 'lost' }, 810);
    look.step(player, 0.04, 811);
    assert.deepEqual(player, stopped);
    look.reset();
    assert.equal(look.status, 'calibrating');
  }
});
