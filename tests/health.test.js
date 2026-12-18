import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Health, HEALTH, CONDITIONS } from '../src/health.js';

const OK = { light: { mean: 110, std: 40 }, driftDeg: 0.4, knockAt: null, hidden: false, battery: { known: true, level: 0.8, charging: true }, pressure: 'nominal' };
// Runs the checker once a second from `from` for `secs` seconds; `o(t)` overrides the healthy readings.
function run(h, from, secs, o = () => ({})) {
  const log = [];
  for (let t = from; t <= from + secs * 1000; t += 1000) {
    const r = h.update({ now: t, lastFrameAt: t - 100, ...OK, ...o(t) });
    for (const id of r.started) log.push(`+${id}@${(t - from) / 1000}`);
    for (const id of r.ended) log.push(`-${id}@${(t - from) / 1000}`);
  }
  return log;
}

test('dark and covered need 10 s, and covered wins over dark', () => {
  const h = new Health();
  assert.deepEqual(run(h, 0, 12, () => ({ light: { mean: 12, std: 20 } })), ['+dark@10']);
  assert.equal(h.seeing, false);
  assert.deepEqual(run(h, 13000, 12, () => ({ light: { mean: 8, std: 2 } })), ['-dark@0', '+covered@10']);
  assert.equal(h.word, 'covered');
  assert.deepEqual(run(h, 26000, 1), ['-covered@0']);
  assert.equal(h.seeing, true);
  // A dim room (mean 30) is not dark.
  assert.deepEqual(run(new Health(), 0, 15, () => ({ light: { mean: 30, std: 25 } })), []);
});

test('a tilt of more than 3 degrees for 2 s, or a knock, marks the phone moved until measured again', () => {
  const h = new Health();
  assert.deepEqual(run(h, 0, 1, () => ({ driftDeg: 5 })), [], 'one second is not enough');
  assert.deepEqual(run(h, 2000, 3, () => ({ driftDeg: 5 })), ['+moved@0'], 'tilted since 0 s: moved at 2 s');
  assert.deepEqual(run(h, 6000, 3), [], 'stays after the tilt goes away');
  h.clearMoved();
  assert.deepEqual(run(h, 10000, 1), ['-moved@0']);
  const k = new Health();
  assert.deepEqual(run(k, 0, 2, t => ({ knockAt: t === 1000 ? 1000 : null })), ['+moved@1']);
  assert.equal(CONDITIONS.moved.family, true);
});

test('page hidden and stalled frames; each stall counts a restart', () => {
  const h = new Health();
  assert.deepEqual(run(h, 0, 1, () => ({ hidden: true })), ['+paused@0']);
  assert.deepEqual(run(h, 2000, 1), ['-paused@0']);
  const log = [];
  for (const [t, last] of [[10000, 9900], [13000, 9900], [14000, 13950], [20000, 14000]]) {
    const r = h.update({ now: t, lastFrameAt: last, ...OK });
    log.push(...r.started.map(id => `+${id}`), ...r.ended.map(id => `-${id}`));
  }
  assert.deepEqual(log, ['+stalled', '-stalled', '+stalled']);
  assert.equal(h.restarts, 2);
  // Hidden pages are paused, not stalled.
  const p = new Health();
  assert.deepEqual(p.update({ now: 9000, lastFrameAt: 1000, ...OK, hidden: true }).started, ['paused']);
});

test('battery low under 30 % and very low under 15 %, only when not charging; heat is shown', () => {
  const h = new Health();
  assert.deepEqual(run(h, 0, 0, () => ({ battery: { known: true, level: 0.25, charging: false } })), ['+batteryLow@0']);
  assert.deepEqual(run(h, 1000, 0, () => ({ battery: { known: true, level: 0.12, charging: false } })), ['+batteryCritical@0', '-batteryLow@0']);
  assert.deepEqual(run(h, 2000, 0, () => ({ battery: { known: true, level: 0.12, charging: true } })), ['-batteryCritical@0']);
  assert.deepEqual(run(h, 3000, 0, () => ({ battery: { known: false, level: null, charging: null } })), []);
  assert.deepEqual(run(h, 4000, 0, () => ({ pressure: 'serious' })), ['+hot@0']);
  assert.equal(h.word, 'hot');
});

test('the list is ordered most serious first', () => {
  const h = new Health();
  run(h, 0, 11, () => ({ light: { mean: 5, std: 1 }, battery: { known: true, level: 0.2, charging: false }, driftDeg: 9 }));
  assert.deepEqual(h.list().map(c => c.id), ['covered', 'moved', 'batteryLow']);
  assert.equal(h.list()[0].title, 'Camera covered');
  assert.equal(HEALTH.stallMs, 3000);
});
