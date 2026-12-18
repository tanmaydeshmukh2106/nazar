import test from 'node:test';
import assert from 'node:assert/strict';
import { Recorder } from '../src/recorder.js';

test('event ids differ between sessions, so an old alert never finds a newer recording', () => {
  const a = new Recorder(), b = new Recorder();
  const a1 = a.begin({}, 0, []).id, a2 = a.begin({}, 10, []).id, b1 = b.begin({}, 0, []).id;
  assert.notEqual(a1, a2);
  assert.notEqual(a1, b1);
  assert.equal(a.get(a2)?.id, a2);
});
