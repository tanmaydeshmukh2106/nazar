import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selfTest, listing } from '../src/selftest.js';
import { TEST_WAIT_MS } from '../src/pairing.js';

const T0 = 1000;
const VOICE = { ready: true, source: 'recording', lang: 'en', call: 'Aaru, ruko!', played: true, heard: true };
// A guardian where every check has passed; each test changes one part.
const good = (over = {}) => ({
  sim: false,
  camera: { running: true, size: '1280x720', fps: 12, tier: 'present' },
  person: { now: true, seen: true },
  floor: { mode: 'walk', quality: 'good', who: 'You are', dist: [{ label: 'Stove', m: 1.24 }, { label: 'Balcony door', m: 2.5 }] },
  zones: [{ label: 'Stove', teachable: false, taught: false, state: null }, { label: 'Balcony door', teachable: true, taught: true, state: 'closed' }],
  child: { name: 'Aaru', stage: 'Crawler', ageMonths: 14 },
  voice: VOICE,
  sound: { enabled: true, running: true, clap: true },
  family: { phones: [{ name: 'Mum', rtt: 42, testAt: T0 + 10 }, { name: 'Papa', rtt: 61, testAt: T0 + 10 }], since: T0, now: T0 + 500 },
  power: { known: true, level: 0.82, charging: true, awake: true },
  ...over,
});
const row = (r, id) => r.rows.find(x => x.id === id);

test('names are joined the way a sentence joins them', () => {
  assert.equal(listing([]), '');
  assert.equal(listing(['a']), 'a');
  assert.equal(listing(['a', 'b']), 'a and b');
  assert.equal(listing(['a', 'b', 'c']), 'a, b and c');
});

test('every check passing reads Ready, with distances, door states and round trips', () => {
  const r = selfTest(good());
  assert.deepEqual(r.summary, { level: 'calm', title: 'Ready', detail: 'Every check passed.' });
  assert.ok(r.rows.every(x => x.state === 'ok'), r.rows.filter(x => x.state !== 'ok').map(x => x.id).join());
  assert.deepEqual(r.todo, []);
  assert.equal(row(r, 'camera').title, 'Camera on, 1280x720');
  assert.equal(row(r, 'floor').detail, 'You are 1.2 m from the Stove and 2.5 m from the Balcony door.');
  assert.equal(row(r, 'child').title, 'Aaru, crawler, 14 months');
  assert.equal(row(r, 'hazards').title, '2 dangers marked');
  assert.equal(row(r, 'doors').title, 'Balcony door taught');
  assert.equal(row(r, 'doors').detail, 'Balcony door: closed now.');
  assert.equal(row(r, 'voice').detail, 'Nazar plays your recorded call.');
  assert.equal(row(r, 'family').title, '2 family phones answered');
  assert.equal(row(r, 'family').detail, 'Round trip: Mum 42 ms and Papa 61 ms.');
  assert.equal(row(r, 'power').title, 'Charging, 82%');
});

test('a stopped camera or no dangers means Not ready, with the fixes in order', () => {
  const r = selfTest(good({ camera: { running: false }, zones: [] }));
  assert.equal(r.summary.title, 'Not ready');
  assert.equal(r.summary.level, 'escalate');
  assert.equal(r.summary.detail, 'Turn the camera on. Mark the dangers: tap each one.');
  assert.deepEqual(r.todo, [
    { id: 'camera', text: 'Turn the camera on.', go: null },
    { id: 'hazards', text: 'Mark the dangers: tap each one.', go: 'hazards' },
  ]);
  assert.equal(row(r, 'doors'), undefined);
});

test('checks still to do are counted and named in order', () => {
  const r = selfTest(good({
    person: { now: false, seen: false },
    voice: { ...VOICE, played: false, heard: null },
    sound: { enabled: true, running: true, clap: false },
    family: { phones: [{ name: 'Mum', rtt: null, testAt: null }], since: T0, now: T0 + 500 },
  }));
  assert.equal(r.summary.title, '4 checks to go');
  assert.equal(r.summary.detail, 'Still to do: wave at the phone, play the call, clap twice and send a test alert.');
  assert.equal(row(r, 'person').title, 'Wave at the phone');
  assert.equal(row(r, 'voice').title, 'Play the call');
  assert.equal(row(r, 'voice').action, 'play');
  assert.equal(row(r, 'family').detail, 'Mum is linked.');
  assert.equal(row(r, 'family').action, 'test');
  const one = selfTest(good({ person: { now: false, seen: false } }));
  assert.equal(one.summary.title, 'One check to go');
});

test('the call is played, then asked about, then judged', () => {
  const asked = row(selfTest(good({ voice: { ...VOICE, played: true, heard: null } })), 'voice');
  assert.equal(asked.state, 'wait');
  assert.equal(asked.title, 'Could you hear it from the far side?');
  assert.equal(asked.action, 'heard');
  const quiet = selfTest(good({ voice: { ...VOICE, heard: false } }));
  assert.equal(row(quiet, 'voice').state, 'fix');
  assert.equal(row(quiet, 'voice').title, 'Call too quiet');
  assert.equal(row(quiet, 'voice').action, 'play');
  assert.equal(quiet.summary.title, 'Ready, with 1 thing to fix');
  const locked = row(selfTest(good({ voice: { ...VOICE, ready: false, played: false, heard: null } })), 'voice');
  assert.equal(locked.title, 'Sound is off');
  const tts = row(selfTest(good({ voice: { ...VOICE, source: 'tts', lang: 'hi' } })), 'voice');
  assert.equal(tts.detail, 'Nazar plays “Aaru, ruko!” in the phone’s Hindi voice.');
  const hindi = row(selfTest(good({ voice: { ...VOICE, noHindi: true } })), 'hindi');
  assert.equal(hindi.state, 'fix');
  assert.equal(hindi.go, 'child');
});

test('things to fix keep Nazar ready and point to the step that fixes them', () => {
  const r = selfTest(good({
    floor: { mode: 'assumed', dist: [] },
    zones: [{ label: 'Balcony door', teachable: true, taught: false }],
    power: { known: true, level: 0.4, charging: false, awake: true },
  }));
  assert.equal(r.summary.title, 'Ready, with 3 things to fix');
  assert.equal(r.summary.level, 'notice');
  assert.deepEqual(r.todo, [
    { id: 'floor', text: 'Measure the floor: walk once across the room.', go: 'measure' },
    { id: 'doors', text: 'Teach the Balcony door open and closed.', go: 'hazards' },
    { id: 'power', text: 'Plug the phone in.', go: null },
  ]);
  assert.equal(row(r, 'floor').title, 'Floor estimated');
  assert.equal(row(r, 'floor').detail, 'Distances are rough until the floor is measured.');
  assert.equal(row(r, 'doors').title, 'Balcony door not taught');
  assert.equal(row(r, 'power').title, 'Not charging, 40%');
  const rough = row(selfTest(good({ floor: { mode: 'walk', quality: 'poor', dist: [] } })), 'floor');
  assert.equal(rough.state, 'fix');
  assert.equal(rough.detail, 'Stand in the room to see your distance to each danger.');
  const three = row(selfTest(good({ zones: ['Front door', 'Window', 'Balcony door'].map(label => ({ label, teachable: true, taught: false })) })), 'doors');
  assert.equal(three.title, '3 doors not taught');
});

test('a family phone must answer the test within 5 s; tests from before this run do not count', () => {
  const at = T0 + 100, fam = (phones, now) => row(selfTest(good({ family: { phones, since: T0, now } })), 'family');
  const waiting = fam([{ name: 'Mum', rtt: null, testAt: at }], at + TEST_WAIT_MS - 1);
  assert.equal(waiting.state, 'wait');
  assert.equal(waiting.title, 'Waiting for the phones to answer');
  const lost = fam([{ name: 'Mum', rtt: null, testAt: at }], at + TEST_WAIT_MS + 1);
  assert.equal(lost.state, 'fix');
  assert.equal(lost.title, 'Mum did not answer');
  assert.equal(lost.fix, 'Keep Nazar open on Mum’s phone.');
  assert.equal(lost.action, 'test');
  const mixed = fam([{ name: 'Mum', rtt: 42, testAt: at }, { name: 'Papa', rtt: null, testAt: at }], at + TEST_WAIT_MS + 1);
  assert.equal(mixed.title, 'Papa did not answer');
  assert.equal(mixed.detail, 'Nazar may be closed or asleep on that phone. Answered: Mum 42 ms.');
  const old = fam([{ name: 'Mum', rtt: 42, testAt: T0 - 1 }], T0 + 10);
  assert.equal(old.title, 'Send a test alert');
  const none = fam([], T0);
  assert.equal(none.state, 'fix');
  assert.equal(none.go, 'family');
});

test('optional or unreported parts are shown but not counted', () => {
  const r = selfTest(good({ sound: { enabled: false }, power: { known: false, awake: true } }));
  assert.equal(row(r, 'sound').state, 'off');
  assert.equal(row(r, 'power').state, 'off');
  assert.equal(row(r, 'power').title, 'Battery not reported');
  assert.equal(r.summary.title, 'Ready');
  const asleep = selfTest(good({ power: { known: false, awake: false } }));
  assert.equal(row(asleep, 'power').state, 'fix');
  assert.equal(row(asleep, 'power').title, 'The screen may turn off');
  const deaf = row(selfTest(good({ sound: { enabled: true, running: false } })), 'sound');
  assert.equal(deaf.state, 'fix');
});

test('the demo room answers with simulated checks and skips the door watch', () => {
  const r = selfTest({
    sim: true,
    camera: { fps: 30, tier: 'hazard' },
    person: { now: true, seen: true },
    floor: { mode: 'walk', quality: 'good', who: 'Aaru is', dist: [{ label: 'Stove', m: 0.8 }] },
    zones: [{ label: 'Stove', teachable: true, taught: false }],
    child: { name: 'Aaru', stage: 'Crawler', ageMonths: null },
    voice: VOICE,
    sound: {},
    family: { phones: [], simPhone: true },
    power: {},
  });
  assert.equal(r.summary.title, 'Ready');
  assert.equal(r.summary.detail, 'Every check passed, some with simulated answers.');
  assert.equal(row(r, 'doors'), undefined);
  assert.equal(row(r, 'camera').title, 'Simulated camera');
  assert.equal(row(r, 'camera').detail, '30 fps now, someone near a danger.');
  assert.equal(row(r, 'floor').detail, 'Aaru is 0.8 m from the Stove.');
  assert.equal(row(r, 'child').title, 'Aaru, crawler (simulated)');
  assert.equal(row(r, 'sound').title, 'Heard a clap (simulated)');
  assert.equal(row(r, 'family').title, 'Mum’s phone answered (simulated)');
  const early = selfTest({ sim: true, person: { seen: false }, zones: [{ label: 'Stove' }], voice: VOICE, family: { simPhone: true } });
  assert.equal(row(early, 'person').title, 'Waiting for someone to come in');
  assert.equal(row(early, 'floor').state, 'ok');
  assert.equal(early.summary.title, 'One check to go');
});
