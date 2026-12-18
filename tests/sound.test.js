import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CueGate } from '../src/sound.js';
import { SOUND_GROUPS, DISTRACTION_CAUSE } from '../src/config.js';
import { Engine } from '../src/engine.js';
import { assumedFloor, zoneAt, track } from './helpers.js';

const cat = (categoryName, score) => ({ categoryName, score });

test('each sound group has its own lowest score', () => {
  const g = new CueGate();
  assert.deepEqual(g.feed([cat('Doorbell', 0.29)], 0), []);
  assert.deepEqual(g.feed([cat('Doorbell', 0.31)], 1000).map(c => c.group), ['distraction']);
  assert.deepEqual(g.feed([cat('Glass', 0.3)], 3000), [], 'breaking needs 0.35');
  assert.deepEqual(g.feed([cat('Glass', 0.4)], 4000).map(c => c.group), ['breaking']);
  assert.deepEqual(g.feed([cat('Thump, thud', 0.25)], 5000).map(c => c.group), ['thud']);
});

test('cooking counts on the second hit within 10 s, and a group fires at most every 1.5 s', () => {
  const g = new CueGate();
  assert.deepEqual(g.feed([cat('Sizzle', 0.25)], 0), []);
  assert.deepEqual(g.feed([cat('Sizzle', 0.25)], 11000), [], 'the first hit is too old');
  assert.deepEqual(g.feed([cat('Boiling', 0.22)], 12000).map(c => c.label), ['Boiling']);
  const d = new CueGate();
  assert.equal(d.feed([cat('Ringtone', 0.5)], 0).length, 1);
  assert.equal(d.feed([cat('Ringtone', 0.5)], 1000).length, 0);
  assert.equal(d.feed([cat('Ringtone', 0.5)], 1600).length, 1);
});

test('every distraction sound has a name, and glass breaking is no longer a thud', () => {
  for (const n of SOUND_GROUPS.distraction.names) assert.ok(DISTRACTION_CAUSE[n], n);
  assert.ok(!SOUND_GROUPS.thud.names.includes('Shatter'));
  assert.ok(SOUND_GROUPS.breaking.names.includes('Shatter'));
});

function engine() {
  const events = [], eng = new Engine(e => events.push(e));
  eng.setFloor(assumedFloor());
  eng.setProfile({ name: 'Aaru', stage: 'crawler' });
  eng.setZones([zoneAt('door', 'balcony', -0.5, 0.5, 5.0, 2.1)]);
  return { eng, events };
}

test('a doorbell opens one 90 s window of closer watching; repeats extend it without new messages', () => {
  const { eng, events } = engine();
  eng.soundCue('distraction', 'Ding-dong', 1000);
  eng.soundCue('distraction', 'Doorbell', 3000);
  assert.deepEqual(events.map(e => e.text), ['Doorbell heard. Watching more closely for 90 s.']);
  assert.equal(eng.sup.distracted(92000), true, 'extended by the second ring');
  assert.equal(eng.sup.distracted(93001), false);
  // A cooker whistle is cooking and a distraction.
  eng.soundCue('cooking', 'Steam whistle', 100000);
  assert.deepEqual(events.slice(1).map(e => e.text), ['Cooking heard', 'Cooker whistle heard. Watching more closely for 90 s.']);
  eng.soundCue('cooking', 'Sizzle', 120000);
  assert.equal(events.length, 3, 'cooking is said once in 10 minutes');
});

test('breaking glass is a notice only with the child in view', () => {
  const { eng, events } = engine();
  eng.soundCue('breaking', 'Shatter', 1000);
  assert.equal(events[0].notice, false);
  eng.step(40000, [track(1, 'child', 0, 2.0)]);
  eng.soundCue('breaking', 'Glass', 41000);
  assert.equal(events.at(-1).text, 'Something broke');
  assert.equal(events.at(-1).notice, true);
  // Sound alone never plays the voice.
  assert.ok(!events.some(e => e.type === 'voice'));
});

test('the stove counts for 0.6 only after 10 minutes of listening without cooking', () => {
  const eng = new Engine(() => {});
  eng.setFloor(assumedFloor());
  eng.setZones([zoneAt('hob', 'stove', 1.0, 1.6, 3.0, 0.9)]);
  const S = now => { eng.step(now, []); return eng.state('hob').S; };
  assert.equal(S(1000), 1, 'nothing listening: full');
  eng.setListening(true);
  assert.equal(S(60000), 1, 'just started listening: full');
  assert.ok(Math.abs(S(1000 + 10 * 60000 + 1) - 0.6) < 1e-9, '10 minutes of quiet: 0.6');
  eng.soundCue('cooking', 'Sizzle', 700000);
  assert.equal(S(700001), 1, 'cooking heard: full');
  assert.ok(Math.abs(S(700000 + 10 * 60000 + 1) - 0.6) < 1e-9);
  eng.setListening(false);
  assert.equal(S(2e6), 1, 'microphone off: full again');
});
