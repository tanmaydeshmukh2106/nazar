import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AloneWatch, ALONE, aloneFor, watching, watchLeft } from '../src/alone.js';

test('alone for 60 s: one notice, then quiet for 10 minutes; an adult in view resets the count', () => {
  const w = new AloneWatch(60), got = [];
  for (let t = 0; t <= 70000; t += 1000) { const e = w.step(t, { childSeen: true, adultInView: false }); if (e) got.push([t, e.secs]); }
  assert.deepEqual(got, [[60000, 60]]);
  assert.equal(w.step(71000, { childSeen: true, adultInView: true }), null);
  for (let t = 72000; t <= 140000; t += 1000) assert.equal(w.step(t, { childSeen: true, adultInView: false }), null, 'once per 10 minutes');
  const p = new AloneWatch(30);
  for (let t = 0; t <= 40000; t += 1000) assert.equal(p.step(t, { childSeen: true, adultInView: false, paused: true }), null, 'paused (nap mode)');
  assert.equal(aloneFor(60), '60 s'); assert.equal(aloneFor(125), '2 min');
});

test('a watcher lapses after 20 minutes, on leaving or on switching to Away', () => {
  const w = { name: 'Papa', at: 0 };
  assert.equal(watching(w, { presence: 'home' }, 60000), true);
  assert.equal(watching(w, { presence: 'away' }, 60000), false);
  assert.equal(watching(w, null, 60000), false);
  assert.equal(watching(w, { presence: 'home' }, ALONE.watchMs), false);
  assert.equal(watchLeft(w, 61000), 19);
});
