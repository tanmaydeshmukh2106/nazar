import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sentenceHi, hazardHi, ALERT_HI, STATUS_HI, FAM_HI, outcomeHi, soundHi, guardianLineHi, fill2 } from '../src/i18n.js';
import { HAZARDS } from '../src/config.js';

const why = (o = {}) => ({ hazard: 'Balcony door', kind: 'balcony', state: 'open', etaS: 2.1, distM: 1.24, approaching: true, posture: 'crawl', adult: null, supReason: '', distraction: null, ...o });
const latinLeft = s => s.replace(/Aaru|Mum|SOS|Wi-Fi|QR|fps|I’m here|\d|[.,:%+()“”…!-]/g, '').match(/[A-Za-z]{2,}/g);

test('the Hindi sentence follows the same reasons as the English one, with no gendered verb on the child', () => {
  assert.equal(sentenceHi(why(), 'Aaru'), 'बालकनी का दरवाज़ा खुला है। Aaru को उसकी ओर रेंगते देखा गया, 2.1 सेकंड दूर। कैमरे में कोई बड़ा नहीं दिख रहा।');
  assert.equal(sentenceHi(why({ kind: 'stove', hazard: 'Stove', state: null, etaS: 0, approaching: false }), 'Aaru'), 'चूल्हा अब Aaru की पहुँच में है। कैमरे में कोई बड़ा नहीं दिख रहा।');
  assert.match(sentenceHi(why({ adult: { distM: 0.8 }, supReason: 'reach' }), 'Aaru'), /घर का कोई बड़ा 0\.8 मीटर दूर है और संभाल सकता है।$/);
  assert.match(sentenceHi(why({ adult: { distM: 2 }, distraction: 'Doorbell' }), 'Aaru'), /\(दरवाज़े की घंटी बजी\)।$/);
  // No name: "बच्चा" turns into "बच्चे" before को.
  assert.match(sentenceHi(why({ state: null, kind: 'water', hazard: 'Water bucket' }), ''), /^बच्चे को पानी की बाल्टी की ओर रेंगते देखा गया/);
  for (const w of [why(), why({ climb: true }), why({ approaching: false, posture: 'sit' }), why({ approaching: false, distM: null })]) {
    assert.doesNotMatch(sentenceHi(w, 'Aaru'), /रहा है|रही है|गया था|सकती|चला|चली/);
  }
});

test('hazard names come in Hindi, and a name the parent typed stays as typed', () => {
  for (const k of Object.keys(HAZARDS)) assert.ok(hazardHi(k, HAZARDS[k].label).d && !/[A-Za-z]/.test(hazardHi(k, HAZARDS[k].label).d), k);
  assert.deepEqual(hazardHi('balcony', 'Balcony door'), { d: 'बालकनी का दरवाज़ा', o: 'बालकनी के दरवाज़े' });
  assert.deepEqual(hazardHi('other', 'TV unit'), { d: 'TV unit', o: 'TV unit' });
});

test('every alert and status has Hindi text with nothing left in English', () => {
  const v = { name: 'Aaru', kind: 'balcony', label: 'Balcony door', why: why(), afterS: 15, outcome: 'Stopped after the voice', by: 'Mum', cause: 'thud',
    text: 'Running water heard', secs: 45, obj: 'knife', id: 'covered', on: true, min: 12, goneS: 10, escS: 15, leftS: 60, nearD: '2.3' };
  for (const [k, f] of [...Object.entries(ALERT_HI), ...Object.entries(STATUS_HI)]) {
    const [title, body] = f(v);
    assert.ok(title, k);
    for (const t of [title, body]) assert.ok(!/undefined|NaN|null/.test(t) && !latinLeft(t), `${k}: ${t}`);
  }
});

test('outcomes and sounds are translated, and unknown text passes through', () => {
  assert.equal(outcomeHi('Turned back 1.4 s after the voice'), 'आवाज़ के 1.4 सेकंड बाद मुड़ते देखा गया');
  assert.equal(outcomeHi('Mum went to help'), 'Mum ने ज़िम्मा लिया');
  assert.equal(soundHi('Doorbell heard. Watching more closely for 90 s.'), 'दरवाज़े की घंटी बजी। 90 सेकंड तक ज़्यादा ध्यान से निगरानी।');
  assert.equal(outcomeHi('Something new'), 'Something new');
  // Every outcome and sound text the engine can send has a translation.
  const src = readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
  const outs = [...src.matchAll(/'((?:Stopped|Left|Moved|Out of view|An adult stepped|Picked up|Climbed|Guarding paused)[^']*)'/g)].map(m => m[1]);
  const sounds = [...src.matchAll(/text: (?:childRecent \? )?'([^']+)'(?: : '([^']+)')?/g)].flatMap(m => [m[1], m[2]]).filter(Boolean);
  assert.ok(outs.length >= 8 && sounds.length >= 6);
  for (const t of outs) assert.notEqual(outcomeHi(t), t, t);
  for (const t of sounds) assert.notEqual(soundHi(t), t, t);
});

test('every Hindi key the family phone uses exists', () => {
  const ui = readFileSync(new URL('../src/ui/familyphone.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...ui.matchAll(/this\.tx\((?:'[^']*'|`[^`]*`), '(\w+)'/g), ...html.matchAll(/data-hi(?:-ph)?="(\w+)"/g)].map(m => m[1]);
  assert.ok(keys.length > 50);
  for (const k of keys) assert.ok(FAM_HI[k], k);
  assert.equal(fill2(FAM_HI.watchOther, { who: 'Dadi' }), 'अभी नज़र Dadi की है।');
});

test('the heartbeat line in Hindi keeps its level', () => {
  const line = { level: 'calm', text: 'Guardian OK, 3 s ago', detail: '' };
  const hi = guardianLineHi(line, { health: 'ok', battery: 0.5, charging: true, fps: 5 }, { state: 'ok', agoS: 3 });
  assert.deepEqual(hi, { level: 'calm', text: 'कमरे वाला फ़ोन ठीक है, 3 सेकंड पहले', detail: '5 fps। बैटरी 50%, चार्ज हो रही है।' });
});
