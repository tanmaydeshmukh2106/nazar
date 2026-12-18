import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REC, Ring, Clip, toPrune, storageLine, frameAt } from '../src/recordings.js';

const f = (t, size = 15000) => ({ t, blob: null, size });

test('ring keeps the last 5 s, and a clip starts with them', () => {
  const r = new Ring();
  for (let t = 0; t <= 10000; t += 500) r.push(f(t));
  assert.equal(r.frames[0].t, 5000);
  assert.equal(r.frames.length, 11);
  const c = new Clip('e1', 10000, r);
  assert.equal(c.frames.length, 11, 'pre-roll from 5 s before the alert');
});

test('a clip ends 5 s after its event ends, or after 30 s at most', () => {
  const r = new Ring();
  const c = new Clip('e1', 0, r);
  for (let t = 0; t <= 4000; t += 500) c.add(f(t));
  c.end(4000);
  c.add(f(8500)); assert.equal(c.done, false);
  c.add(f(9000)); assert.equal(c.done, true);
  c.add(f(9500)); assert.equal(c.frames.length, 11, 'nothing after done');
  const long = new Clip('e2', 0, r);
  for (let t = 0; t < REC.maxS * 1000; t += 500) long.add(f(t));
  assert.equal(long.done, false);
  long.add(f(REC.maxS * 1000)); assert.equal(long.done, true);
  assert.equal(long.bytes, long.frames.length * 15000);
});

test('pruning drops week-old recordings, then the oldest until under the cap', () => {
  const day = 864e5, now = 30 * day;
  const list = [{ id: 'old', at: now - 8 * day, bytes: 10 }, { id: 'a', at: now - 3 * day, bytes: 60 }, { id: 'b', at: now - 2 * day, bytes: 50 }, { id: 'c', at: now - day, bytes: 40 }];
  assert.deepEqual(toPrune(list, now, 1000), ['old']);
  assert.deepEqual(toPrune(list, now, 100).sort(), ['a', 'old']);
  assert.deepEqual(toPrune([], now), []);
});

test('storage line and replay frame lookup', () => {
  assert.equal(storageLine([]), 'No recordings');
  assert.equal(storageLine([{ bytes: 245760 }]), '1 recording, 240 KB');
  assert.equal(storageLine([{ bytes: 2 * 1048576 }, { bytes: 1468006 }]), '2 recordings, 3.4 MB');
  const fr = [f(1000), f(1500), f(2000)];
  assert.equal(frameAt(fr, 0), 0);
  assert.equal(frameAt(fr, 1700), 1);
  assert.equal(frameAt(fr, 9000), 2);
  assert.equal(frameAt([], 5), -1);
});
