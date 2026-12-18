import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Supervision, SUP } from '../src/supervision.js';
import { Engine } from '../src/engine.js';
import { CFG } from '../src/config.js';
import { assumedFloor, zoneAt, track } from './helpers.js';

const DT = 1000 / 30;

test('an adult counts within reach or in time to get there, with less credit after a distraction', () => {
  const sup = new Supervision();
  const calm = sup.judge(0, 1.2, Infinity, 'crawl');
  assert.deepEqual(calm, { supervised: true, reason: 'reach', G: CFG.reach.supervisedG, distracted: false });
  // 2.5 m away needs 2.5 / 1.4 + 0.8 = 2.6 s.
  assert.equal(sup.judge(0, 2.5, 3, 'crawl').reason, 'intercept');
  assert.equal(sup.judge(0, 2.5, 2.5, 'crawl').supervised, false);

  sup.distract(1000, 'Doorbell');
  assert.equal(sup.leftS(1000), 90);
  // 1.2 m is out of reach now (1.0 m), and in time only with 1.5 s more to react.
  const d = sup.judge(2000, 1.2, Infinity, 'crawl');
  assert.equal(d.supervised, false);
  assert.equal(d.G, 1);
  const late = sup.judge(2000, 1.2, 1.2 / 1.4 + 0.8 + SUP.distractReactS + 0.1, 'crawl');
  assert.deepEqual(late, { supervised: true, reason: 'intercept', G: SUP.distractG, distracted: true });
  assert.equal(sup.judge(2000, 0.9, Infinity, 'crawl').G, SUP.distractG);
  // Judged as if nothing had been heard.
  assert.equal(sup.judge(2000, 1.2, Infinity, 'crawl', true).supervised, true);
  // Carried is always with the adult, distracted or not.
  assert.deepEqual(sup.judge(2000, Infinity, Infinity, 'carried'), { supervised: true, reason: 'carried', G: 0, distracted: true });
  // The window closes after 90 s.
  assert.equal(sup.distracted(1000 + SUP.distractMs - 1), true);
  assert.equal(sup.distracted(1000 + SUP.distractMs), false);
  assert.equal(sup.leftS(1000 + SUP.distractMs), 0);
});

// The child crawls toward the balcony door at 0.4 m/s with an adult 1.2 m to the side.
function approach(distracted) {
  const events = [], eng = new Engine(e => events.push(e));
  eng.setFloor(assumedFloor());
  eng.setProfile({ name: 'Aaru', stage: 'crawler' });
  eng.setZones([zoneAt('door', 'balcony', -0.5, 0.5, 5.0, 2.1)]);
  if (distracted) eng.distract(0, 'Doorbell');
  let z = 2.4, now = 0, status = null;
  const statuses = new Set();
  for (let i = 0; i < 30 * 12 && z < 5.0; i++) {
    now += DT; z += 0.4 * DT / 1000;
    const snap = eng.step(now, [track(1, 'child', 0, z, 0, 0.4), track(2, 'adult', 1.2, z - 0.1)]);
    status = snap.status; statuses.add(status.title);
  }
  return { events, eng, status, statuses };
}

test('after a doorbell, an adult 1.2 m away no longer silences an approach', () => {
  const calm = approach(false);
  assert.deepEqual(calm.events.filter(e => e.type === 'start' || e.type === 'voice'), [], 'silent with the adult in reach');

  const rung = approach(true);
  const start = rung.events.find(e => e.type === 'start'), voice = rung.events.find(e => e.type === 'voice');
  assert.ok(start && voice, `events: ${rung.events.map(e => e.type)}`);
  assert.equal(start.distraction, 'Doorbell');
  assert.ok(rung.statuses.has('Watching more closely'));
  assert.ok([...rung.statuses].some(t => t.startsWith('Heading to the')));
});

test('the distraction is named in the notice and in the watching status', () => {
  const events = [], eng = new Engine(e => events.push(e));
  eng.setFloor(assumedFloor());
  eng.setProfile({ name: 'Aaru', stage: 'crawler' });
  eng.setZones([zoneAt('door', 'balcony', -0.5, 0.5, 5.0, 2.1)]);
  eng.distract(0, 'Doorbell');
  const snap = eng.step(1000, [track(1, 'child', 0, 2.0), track(2, 'adult', 1.2, 2.0)]);
  assert.equal(snap.status.title, 'Watching more closely');
  assert.equal(snap.status.detail, 'Doorbell heard. Watching more closely for 89 s.');
  // Lingering by the door with the adult near: the notice names the doorbell instead of saying nobody can step in.
  let s = null;
  for (let t = 1000; t < 4000; t += DT) s = eng.step(t, [track(1, 'child', 0, 4.4), track(2, 'adult', 1.2, 4.4)]).status;
  assert.equal(s.level, 'notice');
  assert.match(s.detail, /An adult is 1\.2 m away, but may be distracted \(doorbell heard\)\./);
  // A restart forgets the doorbell.
  eng.reset();
  assert.equal(eng.sup.distracted(5000), false);
});

test('"I\'m here" on the guardian phone counts as supervision for 60 s', () => {
  const s = new Supervision();
  s.here(1000);
  const j = s.judge(30000, Infinity, 2, 'crawl');
  assert.equal(j.supervised, true); assert.equal(j.reason, 'here');
  assert.equal(s.judge(61001, Infinity, 2, 'crawl').supervised, false);
});
