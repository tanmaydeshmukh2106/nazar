import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Today, CELL_M } from '../src/today.js';

test('time on the floor goes to 0.25 m cells, with gaps counted as at most 1 s', () => {
  const t = new Today();
  t.frame(0, { x: 0.1, z: 0.1 });
  t.frame(500, { x: 0.1, z: 0.1 });
  t.frame(1000, { x: 0.6, z: 0.1 });
  t.frame(6000, { x: 0.6, z: 0.1 });           // 5 s gap counts as 1 s
  t.frame(6500, null);                          // child out of view: nothing counted
  const v = t.view();
  const at = (x, z) => v.cells.find(c => c.x === x && c.z === z);
  assert.ok(Math.abs(at(0, 0).f - 1 / 3) < 1e-9);   // 500 ms against the longest stay, 1500 ms
  assert.equal(at(0.5, 0).f, 1);
  assert.equal(at(0.5, 0).w, CELL_M);
});

test('the risk trace keeps 2 minutes, one point per 100 ms with its highest risk', () => {
  const t = new Today();
  for (let ms = 0; ms <= 130000; ms += 50) t.frame(ms, null, ms === 125050 ? 0.7 : 0.1);
  assert.ok(t.trace[0].t >= 10000 && t.trace.length <= 1201, `${t.trace[0].t} ${t.trace.length}`);
  assert.ok(t.trace.some(p => p.R === 0.7));
});

test('near misses are marked where they start, and a clock going back starts a new day', () => {
  const t = new Today();
  t.frame(1000, { x: 1, z: 2 }); t.mark({ x: 1, z: 2 }, 'balcony'); t.mark(null, 'stove');
  assert.deepEqual(t.view().dots, [{ x: 1, z: 2, kind: 'balcony' }]);
  t.frame(10, { x: 1, z: 2 });
  assert.equal(t.view().dots.length, 0);
  assert.equal(t.trace.length, 1);
});
