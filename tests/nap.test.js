import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nap, NAP } from '../src/nap.js';

const base = { seen: true, inBed: true, standing: false, edgeD: 1, adultInView: false, adultInReach: false };
const types = (n, t, input) => n.step(t, { ...base, ...input }).map(e => e.type);

test('asleep, then sitting up 3 s: waking once; voice off until off the bed', () => {
  const n = new Nap(); n.set(true, 0);
  assert.equal(n.voiceOff, true);
  assert.deepEqual(types(n, 1000, { posture: 'lying' }), []);
  assert.deepEqual(types(n, 1500, { posture: 'crawl' }), [], 'low on the bed is not waking');
  assert.deepEqual(types(n, 2000, { posture: 'sit' }), []);
  assert.deepEqual(types(n, 4900, { posture: 'sit' }), []);
  assert.deepEqual(types(n, 5000, { posture: 'sit' }), ['nap-waking']);
  assert.deepEqual(types(n, 6000, { posture: 'sit' }), []);
  assert.deepEqual(types(n, 7000, { posture: 'walk', inBed: false }), []);
  assert.deepEqual(types(n, 8500, { posture: 'walk', inBed: false }), ['nap-left']);
  assert.equal(n.voiceOff, false);
});

test('standing on the bed or sitting at its edge: near the edge, at most once a minute', () => {
  const n = new Nap(); n.set(true, 0);
  assert.deepEqual(types(n, 1000, { posture: 'stand', standing: true }), ['nap-edge']);
  assert.deepEqual(types(n, 4000, { posture: 'stand', standing: true }), ['nap-waking'], 'up for 3 s is awake too');
  assert.deepEqual(types(n, 30000, { posture: 'stand', standing: true }), []);
  assert.deepEqual(types(n, 30000 + NAP.edgeEveryMs, { posture: 'sit', edgeD: 0.2 }).includes('nap-edge'), true);
});

test('off the bed with an adult: no voice change, and nap mode ends after 2 minutes', () => {
  const n = new Nap(); n.set(true, 0);
  assert.deepEqual(types(n, 1000, { posture: 'walk', inBed: false, adultInView: true, adultInReach: true }), []);
  assert.equal(n.voiceOff, true);
  assert.deepEqual(types(n, 1000 + NAP.offAfterMs, { posture: 'walk', inBed: false, adultInView: true, adultInReach: true }), ['nap-off']);
  assert.equal(n.on, false); assert.equal(n.voiceOff, false);
  assert.deepEqual(types(n, 200000, { posture: 'sit' }), [], 'nothing while off');
});

test('off the bed with an adult in view but out of reach: the voice and the normal ladder come back', () => {
  const n = new Nap(); n.set(true, 0);
  types(n, 1000, { posture: 'walk', inBed: false, adultInView: true, adultInReach: false });
  assert.deepEqual(types(n, 1000 + NAP.leftMs, { posture: 'walk', inBed: false, adultInView: true, adultInReach: false }), ['nap-left']);
  assert.equal(n.voiceOff, false);
});
