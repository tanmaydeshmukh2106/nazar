import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FallWatch, FALL } from '../src/fall.js';

const at = { x: 0, z: 3 };
function run(w, frames) { const out = []; for (const [t, input] of frames) out.push(...w.step(t, { seen: true, bodyH: 0.3, at, ...input }).map(e => ({ ...e, t }))); return out; }

test('a fast drop, then lying still for 5 s: SOS once', () => {
  const w = new FallWatch(), fr = [];
  for (let t = 0; t <= 400; t += 100) fr.push([t, { hipY: 0.4, posture: 'stand' }]);
  fr.push([600, { hipY: 0.52, posture: 'lying' }]);
  for (let t = 700; t <= 8000; t += 100) fr.push([t, { hipY: 0.52, posture: 'lying' }]);
  const ev = run(w, fr);
  assert.deepEqual(ev.map(e => e.type), ['fall-sos']);
  assert.ok(ev[0].t >= 600 + FALL.settleMs + FALL.stillMs - 150 && ev[0].t <= 7000);
});

test('no SOS for sitting down, getting up again, or moving after the drop; a climb first asks to check', () => {
  const sit = new FallWatch(), fr = [[0, { hipY: 0.4, posture: 'stand' }], [300, { hipY: 0.5, posture: 'sit' }]];
  for (let t = 400; t <= 8000; t += 100) fr.push([t, { hipY: 0.5, posture: 'sit' }]);
  assert.equal(run(sit, fr).length, 0);
  const crawl = new FallWatch(), fr2 = [[0, { hipY: 0.4, posture: 'stand', climbed: true }], [300, { hipY: 0.52, posture: 'lying', climbed: true }]];
  for (let t = 400; t <= 8000; t += 100) fr2.push([t, { hipY: 0.52, posture: 'crawl', at: { x: t / 4000, z: 3 } }]);
  assert.deepEqual(run(crawl, fr2).map(e => e.type), [], 'crawling away after a drop');
  const down = new FallWatch(), fr4 = [[0, { hipY: 0.4, posture: 'stand', climbed: true }], [300, { hipY: 0.52, posture: 'lying', climbed: true }]];
  for (let t = 400; t <= 8000; t += 100) fr4.push([t, { hipY: 0.52, posture: 'lying' }]);
  assert.deepEqual(run(down, fr4).map(e => e.type), ['fall-check', 'fall-sos'], 'after a climb: check first, then SOS');
  const slow = new FallWatch(), fr3 = [];
  for (let t = 0; t <= 3000; t += 100) fr3.push([t, { hipY: 0.4 + t / 3000 * 0.12, posture: t > 2000 ? 'lying' : 'sit' }]);
  assert.equal(run(slow, fr3).length, 0, 'lying down slowly is not a fall');
});

test('no SOS when an adult puts the child down: a drop while held or with an adult in reach is not a fall', () => {
  const w = new FallWatch(), fr = [];
  for (let t = 0; t <= 400; t += 100) fr.push([t, { hipY: 0.4, posture: 'stand', held: true }]);
  fr.push([600, { hipY: 0.52, posture: 'lying', held: true }]);
  for (let t = 700; t <= 8000; t += 100) fr.push([t, { hipY: 0.52, posture: 'lying', held: false }]);
  assert.deepEqual(run(w, fr), []);
});
