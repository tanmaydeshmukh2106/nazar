import test from 'node:test';
import assert from 'node:assert/strict';
import { HoldTimer } from '../src/ui/motion.js';

test('a hold completes only after its full duration and clamps progress', () => {
  const hold = new HoldTimer(1200);
  assert.equal(hold.progress(0), 0);
  assert.equal(hold.done(1200), false);

  hold.start(500);
  assert.equal(hold.progress(1100), 0.5);
  assert.equal(hold.done(1699), false);
  assert.equal(hold.done(1700), true);
  assert.equal(hold.progress(2000), 1);
  assert.equal(hold.release(1700), true);
  assert.equal(hold.done(2500), true);
});

test('an early release freezes an incomplete hold and a new start resets it', () => {
  const hold = new HoldTimer(1200).start(100);
  assert.equal(hold.progress(700), 0.5);
  assert.equal(hold.release(700), false);
  assert.equal(hold.progress(1500), 0.5);
  assert.equal(hold.done(1500), false);

  hold.start(2000);
  assert.equal(hold.progress(2000), 0);
  assert.equal(hold.done(3200), true);
});
