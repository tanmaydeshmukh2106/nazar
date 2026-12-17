import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOOR, DoorState, classify, cosine, meanVec, separable, simTo, toB64, fromB64, cropBox, overlaps } from '../src/hazardstate.js';
import { close } from './helpers.js';

// Seeded random numbers, so the made-up embeddings are the same on every run.
function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const unit = v => { const n = Math.hypot(...v); return Float32Array.from(v, x => x / n); };
const randomUnit = (r, n = 64) => unit(Array.from({ length: n }, () => r() - 0.5));
const jitter = (r, base, amount) => unit(Array.from(base, x => x + (r() - 0.5) * amount));

// Feeds labels one per check, 2 s apart; returns the state after each.
function run(ds, labels, t0 = 0) {
  return labels.map((l, i) => { ds.push(l, t0 + i * DOOR.everyMs); return ds.state; });
}

test('a check says open or closed only when one state clearly looks more alike', () => {
  assert.equal(classify(0.9, 0.7), 'open');
  assert.equal(classify(0.7, 0.9), 'closed');
  assert.equal(classify(0.82, 0.8), 'unknown', 'too close to call');
  assert.equal(classify(0.55, 0.3), 'unknown', 'not like either picture');
  assert.equal(classify(0.6, 0.5), 'open', 'just alike enough');
});

test('a taught door starts unknown, which counts as open', () => {
  const ds = new DoorState();
  assert.equal(ds.state, 'unknown');
  assert.equal(ds.factor(0), DOOR.factor.open);
});

test('closed needs three closed checks in a row; open needs two', () => {
  const ds = new DoorState();
  assert.deepEqual(run(ds, ['closed', 'closed', 'closed']), ['unknown', 'unknown', 'closed']);
  assert.equal(ds.factor(6000), DOOR.factor.closed);
  assert.deepEqual(run(ds, ['open', 'open'], 6000), ['closed', 'open']);
  assert.equal(ds.factor(10000), DOOR.factor.open);
});

test('one odd check does not open a closed door', () => {
  const ds = new DoorState();
  run(ds, ['closed', 'closed', 'closed']);
  const states = run(ds, ['unknown', 'closed', 'closed', 'closed', 'open', 'closed', 'closed', 'closed'], 6000);
  assert.ok(states.every(s => s === 'closed'), states.join(' '));
});

test('a closed door that flickers between labels becomes unknown (fail safe)', () => {
  const a = new DoorState();
  run(a, ['closed', 'closed', 'closed']);
  assert.deepEqual(run(a, ['open', 'closed', 'open'], 6000), ['closed', 'closed', 'unknown']);
  const b = new DoorState();
  run(b, ['closed', 'closed', 'closed']);
  assert.deepEqual(run(b, ['open', 'unknown'], 6000), ['closed', 'unknown']);
  assert.equal(b.factor(9000), DOOR.factor.unknown);
});

test('an open door does not close on flicker either', () => {
  const ds = new DoorState();
  run(ds, ['open', 'open']);
  const states = run(ds, ['closed', 'closed', 'open', 'closed', 'unknown', 'closed', 'closed'], 4000);
  assert.ok(!states.includes('closed'), states.join(' '));
});

test('a closed door that cannot be read past a person counts as closed for a while, then as unknown', () => {
  const ds = new DoorState();
  run(ds, ['closed', 'closed', 'closed']);
  const t = 10000;
  ds.pushBlocked('unknown', t); ds.pushBlocked('unknown', t + 2000); ds.pushBlocked('unknown', t + 4000);
  assert.equal(ds.factor(t + DOOR.blockedMs - 1), DOOR.factor.closed);
  assert.equal(ds.current(t + DOOR.blockedMs), 'unknown');
  assert.equal(ds.factor(t + DOOR.blockedMs), DOOR.factor.unknown);
  ds.push('closed', t + DOOR.blockedMs + 2000);
  assert.equal(ds.current(t + DOOR.blockedMs + 2000), 'closed', 'seen again, closed again');
});

test('with someone in front: still reading closed keeps it closed, open counts, but nothing makes it closed', () => {
  const a = new DoorState();
  run(a, ['closed', 'closed', 'closed']);
  for (let i = 0; i < 20; i++) a.pushBlocked('closed', 6000 + i * 2000);
  assert.equal(a.current(46000), 'closed', 'a child playing in front of a closed door that still reads closed');
  const b = new DoorState();
  run(b, ['closed', 'closed', 'closed']);
  b.pushBlocked('open', 6000); b.pushBlocked('open', 8000);
  assert.equal(b.current(8000), 'open', 'opened behind the child');
  const c = new DoorState();
  run(c, ['open', 'open']);
  for (let i = 0; i < 6; i++) c.pushBlocked('closed', 4000 + i * 2000);
  assert.notEqual(c.current(14000), 'closed', 'a person in the doorway can look like a closed door');
  assert.equal(c.factor(14000), DOOR.factor.open);
  const d = new DoorState();
  for (let i = 0; i < 6; i++) d.pushBlocked('closed', i * 2000);
  assert.equal(d.current(10000), 'unknown');
});

test('time spent unknown is counted for the "show me again" prompt and resets when known', () => {
  const ds = new DoorState();
  ds.push('unknown', 1000); ds.push('unknown', 3000);
  assert.equal(ds.unknownFor(601000), 600000);
  run(ds, ['closed', 'closed', 'closed'], 603000);
  assert.equal(ds.unknownFor(700000), 0);
});

test('embeddings: cosine, mean, best match over sessions, base64 round trip', () => {
  const r = rng(7), a = randomUnit(r), b = randomUnit(r);
  close(cosine(a, a), 1, 1e-6);
  close(cosine(a, Float32Array.from(a, x => -x)), -1, 1e-6);
  const m = meanVec([a, a, a]);
  close(cosine(m, a), 1, 1e-6);
  close(Math.hypot(...m), 1, 1e-6);
  close(simTo(a, [b, a]), 1, 1e-6);
  const back = fromB64(toB64(a));
  assert.equal(back.length, a.length);
  assert.ok(back.every((x, i) => x === a[i]));
});

test('a teach session is accepted only when open and closed look different', () => {
  const r = rng(11), open = randomUnit(r), closed = randomUnit(r);
  const shots = (base, k) => Array.from({ length: 3 }, () => jitter(r, base, k));
  assert.equal(separable(shots(open, 0.05), shots(closed, 0.05)), true);
  assert.equal(separable(shots(open, 0.05), shots(open, 0.05)), false, 'the same picture twice');
  // Taught pictures, then fresh checks of each state, classified against the session means.
  const o = shots(open, 0.05), c = shots(closed, 0.05), mo = meanVec(o), mc = meanVec(c);
  for (let i = 0; i < 20; i++) {
    const vo = jitter(r, open, 0.08), vc = jitter(r, closed, 0.08);
    assert.equal(classify(simTo(vo, [mo]), simTo(vo, [mc])), 'open');
    assert.equal(classify(simTo(vc, [mo]), simTo(vc, [mc])), 'closed');
  }
});

test('the checked picture is the box made 15 % larger, kept inside the frame; people in it block the check', () => {
  const b = cropBox({ x0: 0.2, y0: 0.2, x1: 0.4, y1: 0.6 });
  close(b.x0, 0.185, 1e-9); close(b.x1, 0.415, 1e-9); close(b.y0, 0.17, 1e-9); close(b.y1, 0.63, 1e-9);
  const edge = cropBox({ x0: 0, y0: 0.5, x1: 0.1, y1: 1 });
  assert.deepEqual([edge.x0, edge.y1], [0, 1]);
  assert.equal(overlaps(b, { x0: 0.41, y0: 0.5, x1: 0.6, y1: 0.9 }), true, 'a person at the edge of the door');
  assert.equal(overlaps(b, { x0: 0.5, y0: 0.1, x1: 0.7, y1: 0.9 }), false, 'a person beside it');
});
