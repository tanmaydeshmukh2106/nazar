import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLIP, toMono, peak, soundSpan, processClip, toDb } from '../src/clip.js';
import { PHRASES, fill, callText, takeLine, spokenCall } from '../src/i18n.js';
import { stageForAge } from '../src/config.js';
import { close } from './helpers.js';

const RATE = 48000;
// Silence (with faint noise), a 1 s tone at the given level, then silence.
function recording({ lead = 0.6, len = 1.0, tail = 0.8, amp = 0.2, noise = 0.0005 } = {}) {
  const n = Math.round((lead + len + tail) * RATE), x = new Float32Array(n);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    x[i] = noise * rnd() + (t >= lead && t < lead + len ? amp * Math.sin(2 * Math.PI * 220 * t) : 0);
  }
  return x;
}

test('silence is trimmed from both ends, keeping 50 ms around the sound', () => {
  const x = recording(), span = soundSpan(x, RATE);
  const frame = RATE * CLIP.frameMs / 1000, keep = RATE * CLIP.keepMs / 1000;
  assert.ok(Math.abs(span.start - (0.6 * RATE - keep)) <= frame, `start ${span.start}`);
  assert.ok(Math.abs(span.end - (1.6 * RATE + keep)) <= frame, `end ${span.end}`);
});

test('a clip is levelled to a -3 dBFS peak, loud or soft', () => {
  for (const amp of [0.9, 0.05, 0.02]) {
    const r = processClip(recording({ amp }), RATE);
    close(toDb(peak(r.pcm)), CLIP.peakDb, 0.01);
    assert.ok(r.ms > 1000 && r.ms < 1250, `${r.ms} ms`);
  }
});

test('in a noisy room the room noise is trimmed too', () => {
  // Noise at about -38 dBFS: louder than the -45 dBFS bar.
  const x = recording({ noise: 0.0436 }), span = soundSpan(x, RATE);
  const frame = RATE * CLIP.frameMs / 1000, keep = RATE * CLIP.keepMs / 1000;
  assert.ok(span.barDb > -38, `bar ${span.barDb.toFixed(1)} dB`);
  assert.ok(Math.abs(span.start - (0.6 * RATE - keep)) <= frame, `start ${span.start}`);
  assert.ok(Math.abs(span.end - (1.6 * RATE + keep)) <= frame, `end ${span.end}`);
});

test('the cuts fade in and out', () => {
  const r = processClip(recording({ noise: 0.0436 }), RATE);
  assert.equal(r.pcm[0] === 0 || Math.abs(r.pcm[0]) < 0.01, true);
  assert.ok(Math.abs(r.pcm[r.pcm.length - 1]) < 0.01);
});

test('a recording with no sound, only steady noise, or only a click, is refused', () => {
  assert.equal(processClip(recording({ amp: 0 }), RATE).why, 'quiet');
  assert.equal(processClip(recording({ amp: 0, noise: 0.08 }), RATE).why, 'quiet');
  assert.equal(processClip(new Float32Array(RATE), RATE).why, 'quiet');
  const click = recording({ len: 0.04, amp: 0.5 });
  assert.equal(processClip(click, RATE).why, 'short');
});

test('stereo is mixed to mono', () => {
  const m = toMono([Float32Array.of(1, 0, -1), Float32Array.of(0, 0, 1)]);
  assert.deepEqual([...m], [0.5, 0, 0]);
});

test('the call reads the same as the old default phrases', () => {
  assert.equal(callText('hi'), '{name}, रुको! इधर आओ!');
  assert.equal(callText('en'), '{name}, stop! Come here!');
  assert.equal(fill(PHRASES.hi.sayStop, 'Aaru'), 'Aaru, ruko!');
});

test('the takes read in the chosen language, and the phone says the name as spelt', () => {
  assert.equal(takeLine('hi', 'stop', 'Aaru'), 'Aaru, ruko!');
  assert.equal(takeLine('en', 'come', 'Aaru'), 'Aaru, come here!');
  assert.equal(takeLine('hi', 'rhyme', 'Aaru'), null);
  const s = { lang: 'en', phraseEn: '{name}, stop!', phraseHi: '', name: 'Aaru', sayName: '' };
  assert.equal(spokenCall(s), 'Aaru, stop!');
  assert.equal(spokenCall({ ...s, sayName: 'Aa-roo' }), 'Aa-roo, stop!');
  assert.equal(spokenCall({ ...s, lang: 'hi' }), 'Aaru, रुको! इधर आओ!', 'empty words fall back to the default call');
});

test('age in months sets the default stage', () => {
  assert.equal(stageForAge(6), 'crawler');
  assert.equal(stageForAge(11), 'crawler');
  assert.equal(stageForAge(12), 'walker');
  assert.equal(stageForAge(24), 'walker');
  assert.equal(stageForAge(25), 'climber');
});
