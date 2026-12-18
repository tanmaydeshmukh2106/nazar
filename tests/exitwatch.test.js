import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExitWatch, EXIT } from '../src/exitwatch.js';

const door = (d, open = true, known = open) => [{ id: 'door', open, known, d }];
const run = (w, from, to, step, input) => { const out = []; for (let t = from; t <= to; t += step) out.push(...w.step(t, input(t)).map(e => ({ ...e, t }))); return out; };

test('out of view for 10 s after the open main door: gone out, once, then back in view', () => {
  const w = new ExitWatch();
  w.step(0, { childSeen: true, exits: door(0.6), adultInReach: false, adultsInView: false });
  const ev = run(w, 500, 15000, 500, () => ({ childSeen: false, exits: door(Infinity), adultInReach: false, adultsInView: false }));
  assert.deepEqual(ev.map(e => [e.type, e.t]), [['gone-out', 10000]]);
  assert.equal(w.goneS(12000), 12);
  const back = w.step(16000, { childSeen: true, exits: door(2), adultInReach: false, adultsInView: false });
  assert.equal(back[0].type, 'back-in-view'); assert.equal(back[0].afterS, 16);
  assert.equal(w.goneS(16000), null);
});

test('no alarm when the door was closed, the child was far from it, or an adult was in reach', () => {
  for (const [exits, adultInReach] of [[door(0.6, false), false], [door(1.5), false], [door(0.6), true]]) {
    const w = new ExitWatch();
    w.step(0, { childSeen: true, exits, adultInReach, adultsInView: adultInReach });
    const ev = run(w, 500, 20000, 500, () => ({ childSeen: false, exits, adultInReach: false, adultsInView: false }));
    assert.equal(ev.filter(e => e.type === 'gone-out').length, 0);
  }
});

test('a main door seen open for 2 minutes, child alone: one nudge per 30 minutes', () => {
  const w = new ExitWatch();
  const ev = run(w, 0, 40 * 60000, 1000, t => ({ childSeen: true, exits: door(3), adultInReach: false, adultsInView: t > 35 * 60000 }));
  assert.deepEqual(ev.filter(e => e.type === 'exit-open').map(e => e.t), [EXIT.openNudgeMs, EXIT.openNudgeMs + EXIT.nudgeEveryMs]);
  // Not when the state is unknown (never taught or not seen open).
  const u = new ExitWatch();
  assert.equal(run(u, 0, 5 * 60000, 1000, () => ({ childSeen: true, exits: door(3, true, false), adultInReach: false, adultsInView: false })).length, 0);
});
