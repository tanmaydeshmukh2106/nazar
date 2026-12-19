import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countNearMiss, rankFixes, fixLine, dayOf } from '../src/fixes.js';

const D = 864e5, now = new Date(2026, 11, 19, 12).getTime();
const zones = [{ id: 'b', kind: 'balcony' }, { id: 's', kind: 'stove', label: 'Gas stove' }, { id: 'w', kind: 'water' }, { id: 'k', kind: 'socket' }, { id: 'bed', kind: 'bed' }];

test('near misses count per hazard per day, and old days are dropped', () => {
  const t = {};
  countNearMiss(t, 'b', now); countNearMiss(t, 'b', now); countNearMiss(t, 'b', now - 70 * D);
  countNearMiss(t, 'b', now);
  assert.deepEqual(t.b, { [dayOf(now)]: 3 });
});

test('the top three by near misses this week times severity, with the hazard tip', () => {
  const t = {};
  for (let i = 0; i < 2; i++) countNearMiss(t, 'b', now - i * D);
  for (let i = 0; i < 3; i++) countNearMiss(t, 'k', now);           // socket S 0.8: 2.4 beats balcony 2.0
  countNearMiss(t, 's', now - 8 * D);                                // outside the 7 days
  countNearMiss(t, 'w', now); countNearMiss(t, 'bed', now);          // a bed is no hazard to fix
  const r = rankFixes(t, zones, now);
  assert.deepEqual(r.map(f => [f.id, f.week]), [['k', 3], ['b', 2], ['w', 1]]);
  assert.match(r[1].tip, /latch/i);
  assert.equal(fixLine(r[0]), '3 near misses here in the last 7 days.');
});

test('a fix marked done compares the week before with the days since', () => {
  const t = {};
  for (let i = 1; i <= 5; i++) countNearMiss(t, 'b', now - i * D);
  countNearMiss(t, 'b', now);
  const r = rankFixes(t, zones, now, { b: dayOf(now) });
  assert.equal(fixLine(r[0]), 'Done on 19 Dec. Near misses here: 5 in the week before, 1 since.');
});
