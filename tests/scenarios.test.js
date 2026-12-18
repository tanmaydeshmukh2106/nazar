import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { Floor } from '../src/floor.js';
import { toPerson, Tracker } from '../src/scene.js';
import { Engine } from '../src/engine.js';
import { upVector } from '../src/posture.js';
import { DOOR } from '../src/hazardstate.js';
import { SCENARIOS, scenarioById, judge, groupOf } from '../src/scenarios.js';

// Runs a demo room scenario the way the demo room does: the simulation at 60 steps a second, and the tracker and
// risk engine at `fps` frames a second, with the doors and sounds the scenario scripts.
export function runScenario(sc, fps = 15) {
  const sim = new Sim(sc), floor = new Floor(), log = { events: [], statuses: new Set(), marks: {}, postures: new Set() };
  floor.setCamera(sim.cam, sim.aspect, 'walk');
  let now = 0, done = false;
  const engine = new Engine(e => {
    log.events.push({ type: e.type, kind: e.zone?.kind, at: e.now, dFloor: e.s?.dFloor });
    if (e.type === 'voice' || e.type === 'voice-skipped') sim.notify('voice', e.zone.kind);
    if (e.type === 'gone-out' || e.type.startsWith('nap-')) sim.notify(e.type, e.zone?.kind);
  });
  const tracker = new Tracker();
  tracker.place = (t, p, fp) => engine.place(t, p, fp);
  const zones = sim.zones();
  engine.setFloor(floor);
  engine.setZones(zones);
  engine.setProfile({ name: 'Aaru', stage: sc.stage, ageMonths: null });
  engine.setUp(upVector(sim.cam.tiltDeg, 0));
  if (sc.nap) engine.setNap(true, 0);
  const hooks = {
    ack: by => engine.acknowledge(by, now),
    sound: label => engine.soundCue(groupOf(label), label, now),
    mark: m => { log.marks[m] = now; },
    end: () => { done = true; },
  };
  sim.start(hooks);
  const STEP = 1000 / 60, every = 1000 / fps;
  let next = 0;
  while (!done && now < 120000) {
    sim.tick(STEP / 1000, hooks);
    now += STEP;
    if (now < next) continue;
    next += every;
    for (const z of zones) { const st = sim.door(z.id); engine.setFactor(z.id, st ? DOOR.factor[st] : 1, st); }
    tracker.update(sim.landmarks().map(toPerson).filter(Boolean), now, floor, sim.aspect);
    const snap = engine.step(now, tracker.tracks);
    log.statuses.add(snap.status.title);
    if (snap.posture) log.postures.add(snap.posture);
  }
  log.endedAt = now;
  return log;
}

const list = log => log.events.filter(e => e.type !== 'sound').map(e => `${e.type}${e.kind ? ':' + e.kind : ''}@${(e.at / 1000).toFixed(1)}`).join(', ');

for (const sc of SCENARIOS) {
  test(`scenario "${sc.title}" shows what it should`, () => {
    const log = runScenario(sc);
    assert.ok(log.endedAt < 120000, 'the scenario ends');
    for (const r of judge(sc, log)) assert.ok(r.ok, `${r.text}. Events: ${list(log)}. Statuses: ${[...log.statuses].join(' / ')}`);
  });
}

test('without the doorbell, the same walk to the stove stays silent', () => {
  const sc = scenarioById('doorbell');
  const quiet = { ...sc, phases: sc.phases.map(ph => ({ ...ph, sounds: [] })) };
  const log = runScenario(quiet);
  assert.ok(!log.events.some(e => e.type === 'voice'), `events: ${list(log)}`);
  assert.ok(!log.statuses.has('Watching more closely'));
});

test('main door: notice, voice, out of view, then every phone 10 s after the last sighting', () => {
  const log = runScenario(scenarioById('main-door'));
  const at = t => log.events.find(e => e.type === t && e.kind === 'exit')?.at;
  assert.ok(at('start') < at('voice') && at('voice') < at('end') && at('end') < at('gone-out'), `events: ${list(log)}`);
  assert.ok(log.statuses.has('Aaru may have gone out'));
});

test('a fall with no thud heard still raises the SOS, from the pose', () => {
  const sc = scenarioById('fall');
  const log = runScenario({ ...sc, phases: sc.phases.map(ph => ({ ...ph, sounds: [] })) });
  assert.ok(log.events.some(e => e.type === 'sos'), `events: ${list(log)}`);
});

test('judge reads a run against the expectations', () => {
  const sc = { expect: [{ has: 'voice', kind: 'window', withinS: { mark: 'climb', s: 1 }, text: 'Voice for {name}' }, { none: ['sos'], text: 'No SOS' }] };
  const log = { events: [{ type: 'voice', kind: 'window', at: 5800 }], marks: { climb: 5000 }, statuses: new Set() };
  assert.deepEqual(judge(sc, log), [{ ok: true, text: 'Voice for Aaru' }, { ok: true, text: 'No SOS' }]);
  log.marks.climb = 4500;
  assert.equal(judge(sc, log)[0].ok, false);
  assert.equal(groupOf('Doorbell'), 'distraction');
  assert.equal(groupOf('Thump, thud'), 'thud');
});
