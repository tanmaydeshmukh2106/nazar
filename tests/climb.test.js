import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { Floor } from '../src/floor.js';
import { toPerson, Tracker } from '../src/scene.js';
import { Engine } from '../src/engine.js';
import { upVector } from '../src/posture.js';
import { SCENARIOS } from '../src/scenarios.js';

// The demo room's people, run through the real tracker and risk engine at 30 frames a second.
function room(zones) {
  const sim = new Sim(zones ? { ...SCENARIOS[0], zones } : undefined), floor = new Floor(), events = [];
  floor.setCamera(sim.cam, sim.aspect, 'walk');
  const engine = new Engine(e => events.push(e)), tracker = new Tracker();
  tracker.place = (t, p, fp) => engine.place(t, p, fp);
  engine.setFloor(floor);
  engine.setZones(sim.zones());
  engine.setProfile({ name: 'Aaru', stage: 'crawler', ageMonths: null });
  engine.setUp(upVector(sim.cam.tiltDeg, 0));
  let now = 0, snap = null;
  // scene(t) returns { child: {...}, mum: {...} | null }; actors are placed directly, lifted without animation.
  const play = (secs, scene) => {
    const t0 = now;
    for (let i = 0; i < secs * 30; i++, now += 1000 / 30) {
      const s = scene((now - t0) / 1000), c = sim.actors.child, m = sim.actors.mum;
      Object.assign(m, { visible: !!s.mum, pose: 'stand', prevPose: 'stand', blend: 1, lift: 0, carrier: null, face: Math.PI }, s.mum || {});
      m.prevPose = m.pose;
      Object.assign(c, { visible: true, pose: 'stand', blend: 1, lift: 0, carrier: null, face: Math.PI }, s.child);
      c.prevPose = c.pose;
      if (s.child.carrier) Object.assign(c, { x: m.x + Math.sin(m.face) * 0.16, z: m.z + Math.cos(m.face) * 0.16, face: m.face });
      const people = sim.landmarks().map(toPerson).filter(Boolean);
      tracker.update(people, now, floor, sim.aspect);
      snap = engine.step(now, tracker.tracks);
    }
    return snap;
  };
  return { sim, engine, events, play, at: () => now, last: () => snap };
}
const types = evs => evs.map(e => e.type);

test('climbing next to the balcony door plays the voice at once and escalates after 5 s', () => {
  const r = room();
  // Aaru stands 0.9 m from the balcony door, still: nothing to say.
  r.play(1.5, () => ({ child: { x: -1.75, z: 5.3 } }));
  assert.deepEqual(types(r.events), []);
  assert.equal(r.last().posture, 'stand');
  // Then stands on a stool, 0.45 m up.
  const t0 = r.at();
  r.play(1.2, () => ({ child: { x: -1.75, z: 5.3, lift: 0.45 } }));
  const start = r.events.find(e => e.type === 'start'), voice = r.events.find(e => e.type === 'voice');
  assert.ok(start && voice, `events: ${types(r.events)}`);
  assert.equal(start.climb, true);
  assert.equal(voice.climb, true);
  assert.equal(voice.zone.id, 'sim-balcony');
  assert.ok(voice.now - t0 <= 700, `voice ${((voice.now - t0) / 1000).toFixed(2)} s after the lift`);
  assert.equal(start.now, voice.now, 'no notice step before the voice');
  const s = r.engine.state('sim-balcony');
  assert.ok(Math.abs(s.dFloor - 0.9) < 0.2, `placed ${s.dFloor.toFixed(2)} m from the door (feet off the floor)`);
  assert.equal(r.last().posture, 'climb');
  assert.ok(Math.abs(r.last().liftM - 0.45) < 0.08);
  assert.match(r.last().status.detail, /^Aaru is climbing next to the balcony door\. No adult is in view\. Voice playing/);
  // Nobody answers: escalate 5 s after it started.
  r.play(5, () => ({ child: { x: -1.75, z: 5.3, lift: 0.45 } }));
  const esc = r.events.find(e => e.type === 'escalate');
  assert.ok(esc, `events: ${types(r.events)}`);
  assert.equal(esc.afterS, 5);
  assert.ok(Math.abs(esc.now - start.now - 5000) < 100);
  assert.match(r.last().status.detail, /Nobody answered for 5 s/);
});

test('climbing elsewhere is one notice, over once the child climbs down', () => {
  const r = room();
  r.play(1.5, () => ({ child: { x: 0.2, z: 2.6 } }));
  r.play(1.5, () => ({ child: { x: 0.2, z: 2.6, lift: 0.45 } }));
  assert.deepEqual(types(r.events), ['climb']);
  assert.equal(r.last().status.level, 'notice');
  assert.equal(r.last().status.title, 'Aaru is climbing');
  r.play(2, () => ({ child: { x: 0.2, z: 2.6, lift: 0.45 } }));
  assert.deepEqual(types(r.events), ['climb'], 'one notice per climb');
  r.play(4, () => ({ child: { x: 0.2, z: 2.6 } }));
  assert.deepEqual(types(r.events), ['climb', 'climb-end']);
  assert.equal(r.events[1].outcome, 'Climbed down');
  assert.equal(r.events[1].ev, r.events[0].ev);
});

test('with an adult in reach, a climb by the door stays silent', () => {
  const r = room();
  const mum = { x: -0.55, z: 5.1 };
  r.play(1.5, () => ({ child: { x: -1.75, z: 5.3 }, mum }));
  r.play(2, () => ({ child: { x: -1.75, z: 5.3, lift: 0.45 }, mum }));
  assert.equal(r.last().posture, 'climb');
  assert.ok(!types(r.events).some(t => t === 'voice' || t === 'climb'), `events: ${types(r.events)}`);
  assert.equal(r.last().status.level, 'calm');
});

test('a child in an adult\'s arms never raises an alarm, even at the balcony door', () => {
  const r = room();
  const mum = { x: -1.75, z: 5.5, face: Math.PI };
  // Aaru stands in front of Mum, then Mum lifts Aaru onto her hip over 0.6 s.
  r.play(1, () => ({ child: { carrier: 'mum' }, mum }));
  assert.equal(r.last().child?.role, 'child');
  r.play(3, t => ({ child: { lift: Math.min(0.65, t * 0.65 / 0.6), carrier: 'mum' }, mum }));
  assert.equal(r.last().posture, 'carried');
  const s = r.engine.state('sim-balcony');
  assert.equal(s.G, 0);
  assert.equal(s.supReason, 'carried');
  assert.deepEqual(types(r.events), []);
});

test('alone for a minute: one notice; with Mum in view, none', () => {
  const r = room();
  r.play(62, () => ({ child: { x: 0.2, z: 2.6 } }));
  const al = r.events.filter(e => e.type === 'alone');
  assert.equal(al.length, 1, `events: ${types(r.events)}`);
  assert.ok(al[0].secs >= 60 && al[0].secs <= 62);
  const m = room();
  m.play(62, () => ({ child: { x: 0.2, z: 2.6 }, mum: { x: 1.5, z: 4.0 } }));
  assert.ok(!m.events.some(e => e.type === 'alone'));
});

test('"I’m here" on the guardian phone holds the alone notice while it lasts', () => {
  const r = room();
  r.engine.here(r.at());
  r.play(62, () => ({ child: { x: 0.2, z: 2.6 } }));
  assert.ok(!r.events.some(e => e.type === 'alone'), `events: ${types(r.events)}`);
});

test('pausing ends the open alert, and a sighting at the open main door from before it rings nobody', () => {
  const run = pause => {
    const r = room(['balcony', 'stove', 'water', 'exit']);
    r.engine.setFactor('sim-exit', 1, 'open');
    r.play(4, () => ({ child: { x: 2.6, z: 2.35 } }));
    const open = r.events.some(e => e.type === 'start' && e.zone.kind === 'exit');
    if (pause) r.engine.pause(r.at());
    const end = r.events.find(e => e.type === 'end' && e.zone.kind === 'exit');
    r.play(12, () => ({ child: { x: 2.6, z: 2.35, visible: false } }));
    return { open, end: end?.outcome, gone: r.events.some(e => e.type === 'gone-out') };
  };
  const kept = run(false), paused = run(true);
  assert.equal(kept.open, true);
  assert.equal(kept.gone, true);
  assert.equal(paused.end, 'Guarding paused by an adult');
  assert.equal(paused.gone, false);
});

test('pausing ends an open climbing alert, and a climb after the pause is a new notice', () => {
  const r = room();
  r.play(1.5, () => ({ child: { x: 0.2, z: 2.6 } }));
  r.play(1.5, () => ({ child: { x: 0.2, z: 2.6, lift: 0.45 } }));
  assert.deepEqual(types(r.events), ['climb']);
  r.engine.pause(r.at());
  assert.deepEqual(types(r.events), ['climb', 'climb-end']);
  assert.equal(r.events[1].outcome, 'Guarding paused by an adult');
  r.play(1.5, () => ({ child: { x: 0.2, z: 2.6, lift: 0.45 } }));
  assert.deepEqual(types(r.events), ['climb', 'climb-end', 'climb']);
});
