import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEARTBEAT, pairLink, parsePair, recipients, guardianState, guardianLine, phoneLine, homeLine, routeOf } from '../src/pairing.js';
import { newKey } from '../src/relay.js';

test('the QR link carries the code and the relay key, and reads back', () => {
  const key = newKey(), link = pairLink('https://example.org/nazar/', 'abc234', key);
  assert.equal(link, `https://example.org/nazar/#/family/abc234~${key}`);
  assert.deepEqual(parsePair(link), { code: 'abc234', key });
  assert.deepEqual(parsePair(`#/family/ABC234~${key}`), { code: 'abc234', key });
  assert.deepEqual(parsePair('#/family/abc234'), { code: 'abc234', key: '' });
});

test('older links and typed codes still work; anything else is refused', () => {
  assert.deepEqual(parsePair('https://example.org/#/family?code=xyz789'), { code: 'xyz789', key: '' });
  assert.deepEqual(parsePair('#/family?name=Mum&code=xyz789'), { code: 'xyz789', key: '' });
  assert.deepEqual(parsePair(' Qm7k2p '), { code: 'qm7k2p', key: '' });
  assert.equal(parsePair('#/family/abc23'), null, 'five characters');
  assert.deepEqual(parsePair('#/family/abc234~short'), { code: 'abc234', key: '' }, 'a cut-off key is dropped');
  assert.equal(parsePair('#/family/abc2345'), null, 'seven characters');
  assert.equal(parsePair('#/guard'), null);
  assert.equal(parsePair(''), null);
});

test('notices go to phones at home; voice, escalate and SOS go to everyone', () => {
  const mum = { name: 'Mum', presence: 'home' }, papa = { name: 'Papa', presence: 'away' }, dadi = { name: 'Dadi' };
  const all = [mum, papa, dadi];
  assert.deepEqual(recipients('notice', all), [mum, dadi], 'unknown presence counts as at home');
  assert.deepEqual(recipients('info', all), [mum, dadi]);
  for (const level of ['voice', 'escalate', 'sos', 'ack', 'clear', 'test']) assert.deepEqual(recipients(level, all), all, level);
  assert.deepEqual(recipients('notice', [papa]), [papa], 'nobody at home: everyone gets it');
  assert.deepEqual(recipients('notice', []), []);
});

test('the guardian lists each phone with where it is and how the test went', () => {
  assert.deepEqual(phoneLine({ name: 'Mum', presence: 'home', rtt: null, testAt: null }, 0), { title: 'Mum is connected', detail: 'At home.', ok: true });
  assert.equal(phoneLine({ name: 'Papa', presence: 'away', rtt: null, testAt: 1000 }, 3000).detail, 'Away. Test sent.');
  assert.equal(phoneLine({ name: 'Papa', presence: 'away', rtt: 132, testAt: 1000 }, 3000).detail, 'Away. Test answered in 132 ms.');
  const lost = phoneLine({ name: 'Dadi', rtt: null, testAt: 1000 }, 7000);
  assert.deepEqual([lost.title, lost.detail, lost.ok], ['Dadi did not answer the test', 'At home. Nazar may be closed or asleep on that phone.', false]);
});

test('the guardian is OK, then late, then offline as heartbeats stop', () => {
  assert.equal(guardianState(null, 1000).state, 'waiting');
  assert.deepEqual(guardianState(0, 4000), { state: 'ok', agoS: 4 });
  assert.equal(guardianState(0, HEARTBEAT.lateMs - 1).state, 'ok');
  assert.equal(guardianState(0, HEARTBEAT.lateMs).state, 'late');
  assert.equal(guardianState(0, HEARTBEAT.offlineMs).state, 'offline');
  assert.equal(guardianState(5000, 1000).agoS, 0, 'clock skew never goes negative');
});

test('the family status line says how the guardian is', () => {
  const ok = guardianLine({ health: 'ok', battery: 0.82, charging: true }, { state: 'ok', agoS: 4 });
  assert.deepEqual(ok, { level: 'calm', text: 'Guardian OK, 4 s ago', detail: 'Battery 82%, charging.' });
  const low = guardianLine({ health: 'ok', battery: 0.15, charging: false }, { state: 'ok', agoS: 2 });
  assert.equal(low.level, 'notice');
  assert.equal(low.detail, 'Battery 15%, not charging.');
  assert.equal(guardianLine({ health: 'setup' }, { state: 'ok', agoS: 1 }).text, 'Guardian is being set up, 1 s ago');
  const held = guardianLine({ health: 'held' }, { state: 'ok', agoS: 3 });
  assert.equal(held.text, 'Guarding paused for 10 minutes, 3 s ago');
  assert.equal(held.level, 'notice');
  const sim = guardianLine({ health: 'sim' }, { state: 'ok', agoS: 3 });
  assert.deepEqual([sim.level, sim.text], ['calm', 'Simulation running, 3 s ago']);
  const late = guardianLine({ health: 'ok' }, { state: 'late', agoS: 30 });
  assert.deepEqual([late.level, late.text, late.detail], ['notice', 'No word from the guardian for 30 s', 'Checking the link.']);
  const off = guardianLine({ health: 'ok' }, { state: 'offline', agoS: 41 });
  assert.deepEqual([off.level, off.text], ['escalate', 'Guardian offline']);
  assert.equal(guardianLine(null, { state: 'ok', agoS: 3 }).detail, '', 'no battery reading');
});

test('family alert presentation: banner for notices, takeover and repeat ring for urgent levels', async () => {
  const { alertUi, agoText, ringDue, RING_MAX_MS } = await import('../src/pairing.js');
  assert.equal(alertUi('notice').takeover, false);
  for (const l of ['voice', 'escalate', 'sos']) assert.equal(alertUi(l).takeover, true);
  assert.equal(alertUi('info'), null);
  assert.equal(agoText(1000, 4400), '3 s ago');
  assert.equal(agoText(5000, 1000), '0 s ago');
  assert.equal(agoText(0, 125000), '2 min ago');
  const esc = alertUi('escalate');
  assert.equal(ringDue(esc, 0, 0, 4999), false);
  assert.equal(ringDue(esc, 0, 0, 5000), true);
  assert.equal(ringDue(esc, 0, RING_MAX_MS - 10, RING_MAX_MS + 6000), false);
  assert.equal(ringDue(alertUi('voice'), 0, 0, 60000), false);
});

test('live view: off by default, needs a picture, two viewers at most, 60 s plus one extension', async () => {
  const { viewDecision, viewerLine, viewLeft } = await import('../src/pairing.js');
  assert.deepEqual(viewDecision({ enabled: false, hasVideo: true }), { ok: false, reason: 'off' });
  assert.equal(viewDecision({ enabled: true, hasVideo: false }).reason, 'novideo');
  assert.equal(viewDecision({ enabled: true, hasVideo: true, viewers: 2 }).reason, 'busy');
  assert.equal(viewDecision({ enabled: true, hasVideo: true, viewers: 1 }).ok, true);
  assert.equal(viewerLine([]), '');
  assert.equal(viewerLine(['Papa']), 'Papa is viewing');
  assert.equal(viewerLine(['Papa', 'Mum', 'Papa']), 'Papa and Mum are viewing');
  assert.equal(viewLeft(0, false, 59001), 1);
  assert.equal(viewLeft(0, false, 61000), 0);
  assert.equal(viewLeft(0, true, 61000), 59);
});

test('family home: "Aaru is safe." only while just watching with Aaru in view', () => {
  const st = { level: 'watch', title: 'Watching', detail: 'Aaru is in view, with no adult nearby.' };
  assert.deepEqual(homeLine(st, [{ r: 'c' }], 'Aaru'), { level: 'watch', title: 'Aaru is safe.', detail: st.detail });
  assert.equal(homeLine(st, [{ r: 'a' }], 'Aaru').title, 'Watching', 'not when Aaru is out of view');
  assert.equal(homeLine({ level: 'voice', title: 'Aaru, ruko!' }, [{ r: 'c' }], 'Aaru').title, 'Aaru, ruko!');
  assert.equal(homeLine({ level: 'calm', title: 'Aaru is asleep' }, [{ r: 'c' }], 'Aaru').title, 'Aaru is asleep');
  assert.equal(homeLine(undefined, undefined).level, 'idle');
});

test('the guardian line gives the frame rate and the battery', () => {
  const l = guardianLine({ health: 'ok', fps: 4.6, battery: 0.82, charging: true }, { state: 'ok', agoS: 3 });
  assert.equal(l.detail, '5 fps. Battery 82%, charging.');
  assert.equal(guardianLine({ health: 'ok' }, { state: 'ok', agoS: 3 }).detail, '');
});

test('pictures go only on a direct route: a relay at either end, or no route yet, is not direct', () => {
  const stats = (local, remote, how = 'transport') => [
    ...(how === 'transport' ? [{ id: 'T', type: 'transport', selectedCandidatePairId: 'P' }] : []),
    { id: 'P', type: 'candidate-pair', state: 'succeeded', nominated: how !== 'transport', localCandidateId: 'L', remoteCandidateId: 'R' },
    { id: 'L', type: 'local-candidate', candidateType: local }, { id: 'R', type: 'remote-candidate', candidateType: remote },
  ];
  assert.equal(routeOf(stats('host', 'host')), 'direct');
  assert.equal(routeOf(stats('srflx', 'prflx')), 'direct');
  assert.equal(routeOf(stats('host', 'relay')), 'relay');
  assert.equal(routeOf(stats('relay', 'srflx', 'pair')), 'relay');
  assert.equal(routeOf(stats('host', 'host', 'pair')), 'direct');
  assert.equal(routeOf([{ id: 'P', type: 'candidate-pair', state: 'in-progress', localCandidateId: 'L', remoteCandidateId: 'R' }]), 'unknown');
  assert.equal(routeOf([]), 'unknown');
});
