import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';
import { assumedFloor, track } from './helpers.js';

test('an SOS needs a thud and then 3 s without movement, counted from 1 s after the thud', () => {
  const run = moveAt => {
    const events = [], eng = new Engine(e => events.push(e));
    eng.setFloor(assumedFloor());
    eng.setProfile({ name: 'Aaru', stage: 'walker' });
    eng.setZones([]);
    let sos = null;
    for (let t = 0; t < 12000; t += 1000 / 15) {
      if (Math.abs(t - 2000) < 1) eng.soundCue('thud', 'Thump, thud', t);
      // Settling 0.4 m in the half second after the thud, then still unless it moves again at `moveAt`.
      const z = 3 + (t > 2000 ? Math.min(0.4, (t - 2000) / 500 * 0.4) : 0) + (moveAt && t > moveAt ? (t - moveAt) / 1000 * 0.5 : 0);
      eng.step(t, [track(1, 'child', 0, z)]);
      if (!sos && events.some(e => e.type === 'sos')) sos = t;
    }
    return sos;
  };
  const at = run(null);
  assert.ok(at >= 6000 && at < 6200, `SOS at ${at} ms`);
  assert.equal(run(2500), null, 'crawling away after the fall is not an SOS');
});
