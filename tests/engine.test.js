import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';
import { CFG } from '../src/config.js';
import { assumedFloor, zoneAt, track, close, proj } from './helpers.js';

const DT = 1000 / 30;

function setup() {
  const events = [];
  const eng = new Engine(e => events.push(e));
  eng.setFloor(assumedFloor());
  eng.setProfile({ name: 'Aaru', stage: 'crawler' });
  eng.setZones([zoneAt('door', 'balcony', -0.5, 0.5, 5.0, 2.1)]);
  return { eng, events };
}

// Walk the child from z0 toward the door at `speed` m/s; adultOffset puts an adult beside the child.
function approach(eng, { now = 0, z0 = 2.4, speed = 0.4, adultOffset = null, untilEvent = null, events } = {}) {
  let z = z0;
  for (let i = 0; i < 30 * 12; i++) {
    now += DT;
    z += speed * DT / 1000;
    const tracks = [track(1, 'child', 0, z, 0, speed)];
    if (adultOffset) tracks.push(track(2, 'adult', adultOffset[0], z + adultOffset[1]));
    eng.step(now, tracks);
    if (untilEvent && events.some(e => untilEvent.includes(e.type) && e.now === now)) break;
    if (z >= 5.0) break;
  }
  return { now, z };
}

// Hold the child still, far from every hazard, so open events end.
function rest(eng, now, seconds) {
  for (let i = 0; i < 30 * seconds; i++) { now += DT; eng.step(now, [track(1, 'child', 0, 1.0)]); }
  return now;
}

test('a lone child heading for the door gets a notice first, then the voice before reaching it', () => {
  const { eng, events } = setup();
  approach(eng, { events, untilEvent: ['voice'] });
  const start = events.find(e => e.type === 'start'), voice = events.find(e => e.type === 'voice');
  assert.ok(start, 'a notice event started');
  assert.ok(voice, 'the voice played');
  assert.ok(start.now < voice.now, 'notice comes before the voice');
  assert.ok(voice.s.dEff > 0, `the voice plays before the child is within arm's reach (dEff ${voice.s.dEff.toFixed(2)} m)`);
  assert.ok(voice.now - start.now >= CFG.ladder.noticeHoldMs - DT, 'the notice was held before escalating to the voice');
});

test('the same approach stays silent while the door is seen closed, and acts again once it is open', () => {
  const { eng, events } = setup();
  eng.setFactor('door', 0.1);
  approach(eng, { events });
  assert.equal(events.filter(e => e.type === 'voice' || e.type === 'start').length, 0, 'no notice and no voice');
  close(eng.state('door').S, 0.1, 1e-9);
  const again = setup();
  again.eng.setFactor('door', 0.1);
  again.eng.setFactor('door', 1);
  approach(again.eng, { events: again.events, untilEvent: ['voice'] });
  assert.ok(again.events.some(e => e.type === 'voice'), 'open again: the voice plays');
});

test('after the voice, the child counts as still going until they turn back', () => {
  const { eng, events } = setup();
  let { now, z } = approach(eng, { events, untilEvent: ['voice'] });
  assert.equal(eng.stillGoing('door'), true, 'right after the voice');
  for (let i = 0; i < 20; i++) { now += DT; z += 0.4 * DT / 1000; eng.step(now, [track(1, 'child', 0, z, 0, 0.4)]); }
  assert.equal(eng.stillGoing('door'), true, 'still heading for the door');
  for (let i = 0; i < 30; i++) { now += DT; z -= 0.8 * DT / 1000; eng.step(now, [track(1, 'child', 0, z, 0, -0.8)]); }
  assert.ok(events.some(e => e.type === 'turned-back'), 'turned back');
  assert.equal(eng.stillGoing('door'), false, 'not after turning back');
  assert.equal(eng.stillGoing('nothing'), false, 'unknown hazard');
});

test('a wall item is measured from its floor line, not from the bottom of its box', () => {
  const eng = new Engine(() => {});
  eng.setFloor(assumedFloor());
  // A window on the wall at z = 5 m, from 0.9 m to 2.0 m above the floor. Its box bottom seen from the camera lands
  // on the floor far behind the wall; the floor line is where the wall meets the floor.
  const box = zoneAt('w', 'window', -0.5, 0.5, 5.0, 2.0), sill = zoneAt('s', 'window', -0.5, 0.5, 5.0, 0.9);
  const win = { ...box, y1: sill.y0 };
  const noLine = eng.segment(win);
  const a = proj(-0.5, 0, 5.0), b = proj(0.5, 0, 5.0), floorLine = { x0: a.u, y0: a.v, x1: b.u, y1: b.v };
  const withLine = eng.segment({ ...win, floorLine });
  assert.ok(noLine[0].z > 6, `without a floor line the edge is ${noLine[0].z.toFixed(2)} m away, behind the wall`);
  close(withLine[0].z, 5.0, 0.05); close(withLine[1].z, 5.0, 0.05);
  close(withLine[0].x, -0.5, 0.05); close(withLine[1].x, 0.5, 0.05);
});

test('the distance from a floor point to a hazard is measured to its nearest floor edge', () => {
  const eng = new Engine(() => {});
  const door = zoneAt('d', 'balcony', -0.5, 0.5, 5.0, 2.1);
  assert.equal(eng.distanceTo(door, { x: 0, z: 3 }), null, 'no floor model, no distance');
  eng.setFloor(assumedFloor());
  close(eng.distanceTo(door, { x: 0, z: 3 }), 2.0, 0.05);
  // Beside the door, the distance is to the end of its floor edge (the box, so a little wider than the door).
  const end = eng.segment(door)[1];
  close(eng.distanceTo(door, { x: end.x + 2, z: end.z }), 2.0, 1e-9);
  assert.equal(eng.distanceTo(door, null), null);
});

test('an Other hazard takes its severity from the zone', () => {
  const eng = new Engine(() => {});
  eng.setFloor(assumedFloor());
  const z = { ...zoneAt('o', 'other', -0.5, 0.5, 4.0), S: 0.3 };
  eng.setZones([z]);
  eng.step(0, [track(1, 'child', 0, 2.0)]);
  close(eng.state('o').S, 0.3, 1e-9);
});

test('the same approach stays silent while an adult is within reach', () => {
  const { eng, events } = setup();
  approach(eng, { events, adultOffset: [0.8, -0.4] });
  assert.equal(events.filter(e => e.type === 'voice').length, 0, 'no voice');
  assert.equal(events.filter(e => e.type === 'start').length, 0, 'no notice either');
  const s = eng.state('door');
  assert.equal(s.supervised, true);
  assert.equal(s.supReason, 'reach');
});

test('an adult who can still get there first counts as supervision, until they no longer can', () => {
  // 2.5 m away is outside reach, but the adult needs only 2.5 / 1.4 + 0.8 = 2.6 s to get to the child.
  const alone = setup(), watched = setup();
  approach(alone.eng, { events: alone.events, speed: 0.25 });
  const reasons = new Set();
  let z = 2.4, now = 0;
  for (let i = 0; i < 30 * 12 && z < 5.0; i++) {
    now += DT; z += 0.25 * DT / 1000;
    watched.eng.step(now, [track(1, 'child', 0, z, 0, 0.25), track(2, 'adult', 2.5, z)]);
    reasons.add(watched.eng.state('door').supReason);
  }
  assert.ok(reasons.has('intercept'), 'the intercept rule applied while the child was far');
  const first = evs => evs.find(e => e.type === 'start');
  assert.ok(first(watched.events).eta < first(alone.events).eta,
    'with the adult nearby, the notice comes later, only once they can no longer get there first');
});

test('the voice is used at most three times per hazard in ten minutes, then only phones are alerted', () => {
  const { eng, events } = setup();
  let now = 0;
  for (let run = 0; run < 4; run++) {
    ({ now } = approach(eng, { now, events, untilEvent: ['voice', 'voice-skipped'] }));
    now = rest(eng, now, 8);
  }
  assert.equal(events.filter(e => e.type === 'voice').length, CFG.voiceBudget.max);
  assert.equal(events.filter(e => e.type === 'voice-skipped').length, 1);
  assert.equal(events.filter(e => e.type === 'end').length, 4, 'each approach closed as its own event');
});

test('an unanswered alert escalates after 15 s, and an acknowledgement prevents it', () => {
  const lingerAt = (eng, now, seconds) => {
    for (let i = 0; i < 30 * seconds; i++) { now += DT; eng.step(now, [track(1, 'child', 0, 4.4)]); }
    return now;
  };
  const a = setup();
  lingerAt(a.eng, 0, 17);
  assert.equal(a.events.filter(e => e.type === 'escalate').length, 1);

  const b = setup();
  let now = lingerAt(b.eng, 0, 3);
  b.eng.acknowledge('Mum', now);
  lingerAt(b.eng, now, 15);
  assert.equal(b.events.filter(e => e.type === 'escalate').length, 0);
});

test('nothing fires with nobody in the room', () => {
  const { eng, events } = setup();
  let now = 0;
  for (let i = 0; i < 90; i++) { now += DT; eng.step(now, []); }
  assert.equal(events.length, 0);
  assert.equal(eng.step(now + DT, []).status.level, 'idle');
});

test('"It\'s fine" from a family phone stops the escalation and keeps phones quiet about that hazard for 2 minutes', () => {
  const b = setup();
  let now = 0, snap = null;
  const linger = s => { for (let i = 0; i < 30 * s; i++) { now += DT; snap = b.eng.step(now, [track(1, 'child', 0, 4.4)]); } };
  linger(3);
  const start = b.events.find(e => e.type === 'start');
  start.s.eventId = 'ev1';
  assert.equal(b.eng.fine('Dadi', now, 'nope'), null);
  const z = b.eng.fine('Dadi', now, 'ev1');
  assert.equal(z.id, 'door');
  linger(15);
  assert.equal(b.events.filter(e => e.type === 'escalate').length, 0);
  assert.equal(b.eng.quiet('door', now), true);
  if (!(b.eng.state('door').voiceAt > b.eng.state('door').fineAt)) assert.match(snap.status.title, /^Dadi checked: it’s fine$/);
  assert.equal(snap.status.hi[0], 'Dadi ने देखा: सब ठीक है');
  assert.equal(b.eng.quiet('door', now + 2 * 60 * 1000), false);
});
