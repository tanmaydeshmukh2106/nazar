import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whyOf, sentence, theName } from '../src/explain.js';
import { Engine } from '../src/engine.js';
import { assumedFloor, zoneAt, track } from './helpers.js';

// Engine state for one hazard, as `_geometry` leaves it.
const st = o => ({ eta: Infinity, dFloor: 2, vToward: 0, climbNear: false, adultD: Infinity, distraction: null, supervised: false, supReason: '', ...o });
const say = (s, ctx = {}) => sentence(whyOf(st(s), { label: 'Balcony door', kind: 'balcony', state: null, posture: 'crawl', ...ctx }), 'Aaru');

test('the hazard, the child and the adults, each from the engine factors', () => {
  assert.equal(say({ eta: 2.04, vToward: 0.4 }, { state: 'open' }), 'The balcony door is open. Aaru is crawling toward it, 2.0 s away. No adult is in view.');
  assert.equal(say({ eta: 2.04, vToward: 0.4 }), 'Aaru is crawling toward the balcony door, 2.0 s away. No adult is in view.');
  assert.equal(say({ eta: 14, dFloor: 4.06, vToward: 0.3 }, { posture: 'walk' }), 'Aaru is walking toward the balcony door, 4.1 m away. No adult is in view.');
  assert.equal(say({ eta: 0, dFloor: 0.1 }, { state: 'unknown' }), 'Nazar cannot tell whether the balcony door is closed. Aaru can reach it now. No adult is in view.');
  assert.equal(say({ dFloor: 1.24, adultD: 3.6 }, { posture: 'sit' }), 'Aaru is sitting 1.2 m from the balcony door. The nearest adult is 3.6 m away, too far to step in.');
  assert.equal(say({ climbNear: true, dFloor: 0.8 }), 'Aaru is climbing next to the balcony door. No adult is in view.');
});

test('adults: in reach, first to get there, distracted, carrying the child', () => {
  assert.match(say({ adultD: 0.9, supervised: true, supReason: 'reach' }), /An adult is 0\.9 m away and can step in\.$/);
  assert.match(say({ adultD: 2.5, supervised: true, supReason: 'intercept' }), /An adult 2\.5 m away can get there first\.$/);
  assert.match(say({ adultD: 1.1, distraction: 'Doorbell' }), /An adult is 1\.1 m away, but may be distracted \(doorbell heard\)\.$/);
  assert.match(say({ adultD: 0.2, supervised: true, supReason: 'carried' }, { posture: 'carried' }), /^Aaru is 2\.0 m from the balcony door\. Aaru is in an adult's arms\.$/);
});

test('stove and other hazards, and names someone typed', () => {
  assert.equal(sentence(whyOf(st({ eta: 0, dFloor: 0.3 }), { label: 'Stove', kind: 'stove', cooking: true, posture: 'stand' }), 'Aaru'),
    'Cooking was heard. Aaru can reach the stove now. No adult is in view.');
  assert.equal(theName('Water'), 'the water');
  assert.equal(theName('Medicines and cleaners'), 'the medicines and cleaners');
  assert.equal(theName('TV unit'), 'the TV unit');
  assert.equal(sentence(null), '');
  const w = whyOf(st({ eta: 1.5, dFloor: 0.9, vToward: 0.5, adultD: 3 }), { label: 'Socket', kind: 'socket', posture: 'walk' });
  assert.deepEqual([w.hazard, w.etaS, w.distM, w.approaching, w.adult.distM, w.adult.attentive], ['Socket', 1.5, 0.9, true, 3, true]);
});

test('the engine attaches the reasons to each hazard and uses them in its status', () => {
  const events = [], eng = new Engine(e => events.push(e));
  eng.setFloor(assumedFloor());
  eng.setProfile({ name: 'Aaru', stage: 'crawler' });
  eng.setZones([zoneAt('b', 'balcony', -0.5, 0.5, 5.0, 2.1)]);
  eng.setFactor('b', 1, 'open');
  let snap = null;
  // Crawling toward the door at 0.4 m/s from 2.4 m.
  for (let t = 0; t < 5000; t += 1000 / 30) snap = eng.step(t, [track(1, 'child', 0, 2.4 + t / 1000 * 0.4, 0, 0.4)]);
  const s = eng.state('b');
  assert.equal(s.why.state, 'open');
  assert.equal(s.why.hazard, 'Balcony door');
  const start = events.find(e => e.type === 'start');
  assert.ok(start, `events: ${events.map(e => e.type)}`);
  assert.match(sentence(start.s.why, 'Aaru'), /^The balcony door is open\. Aaru is (crawling|heading) toward it, \d\.\d s away\. No adult is in view\.$/);
  assert.match(snap.status.detail, /^The balcony door is open\. Aaru /);
});
