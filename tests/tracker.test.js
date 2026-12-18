import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tracker } from '../src/scene.js';
import { assumedFloor, ASPECT } from './helpers.js';

// A person as toPerson hands it to the tracker: hips at (u, v) and a box `h` tall (image units).
const person = (u, v, h) => ({ hip: { x: u, y: v }, foot: { x: u, y: v + h / 2 }, contacts: [{ x: u, y: v + h / 2 }], box: { x0: u - h / 6, y0: v - h / 2, x1: u + h / 6, y1: v + h / 2 }, feetSeen: true, ext: [], pts: null });

test('two people passing close keep their own tracks: body size breaks the tie', () => {
  const tr = new Tracker(), floor = assumedFloor();
  // The child (small) rises into the adult's arms until its hips sit where the adult's were, and the adult's hips
  // dip a little: by hips alone the nearest pairing is the crossed one.
  tr.update([person(0.50, 0.60, 0.20), person(0.50, 0.46, 0.42)], 0, floor, ASPECT);
  const [small, big] = tr.tracks.map(t => t.id);
  tr.update([person(0.50, 0.53, 0.20), person(0.50, 0.46, 0.42)], 66, floor, ASPECT);
  tr.update([person(0.50, 0.50, 0.20), person(0.50, 0.46, 0.42)], 133, floor, ASPECT);
  tr.update([person(0.50, 0.46, 0.20), person(0.50, 0.47, 0.42)], 200, floor, ASPECT);
  const bySize = Object.fromEntries(tr.tracks.map(t => [t.person.box.y1 - t.person.box.y0 < 0.3 ? 'small' : 'big', t.id]));
  assert.deepEqual(bySize, { small, big });
});
