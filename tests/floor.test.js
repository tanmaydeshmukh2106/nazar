import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Floor, A4, solveHomography, floorLineGuess } from '../src/floor.js';
import { ASPECT, proj, assumedFloor, close } from './helpers.js';

// The demo room's A4 sheet, long side pointing away from the phone.
const SHEET = [[-0.105, 3.4], [0.105, 3.4], [0.105, 3.697], [-0.105, 3.697]];
const sheetTaps = () => SHEET.map(([x, z]) => { const p = proj(x, 0, z); return { u: p.u, v: p.v }; });

test('a homography through four points maps them exactly', () => {
  const src = [[0, 0], [1, 0], [1, 1], [0, 1]], dst = [[2, 3], [5, 3.5], [4.5, 7], [1.5, 6]];
  const H = solveHomography(src, dst);
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], w = H[6] * x + H[7] * y + H[8];
    assert.ok(close((H[0] * x + H[1] * y + H[2]) / w, dst[i][0], 1e-9));
    assert.ok(close((H[3] * x + H[4] * y + H[5]) / w, dst[i][1], 1e-9));
  }
});

test('an A4 sheet measures the whole floor in metres, relative to its near-left corner', () => {
  const f = new Floor();
  const r = f.setSheet(sheetTaps(), ASPECT);
  assert.equal(r.ok, true);
  assert.equal(f.mode, 'sheet');
  for (const [X, Z] of [[0, 2.5], [-1.2, 3], [1.5, 4.2], [0.6, 5.8]]) {
    const p = proj(X, 0, Z), q = f.toFloor(p.u, p.v);
    assert.ok(close(q.x, X + A4.w / 2, 1e-6) && close(q.z, Z - 3.4, 1e-6), `(${X}, ${Z}) came back as (${q.x}, ${q.z})`);
  }
});

test('image to floor and back is the identity', () => {
  const f = new Floor();
  f.setSheet(sheetTaps(), ASPECT);
  for (const [u, v] of [[0.5, 0.9], [0.2, 0.7], [0.8, 0.6], [0.4, 0.5]]) {
    const q = f.toFloor(u, v), b = f.toImage(q.x, q.z);
    assert.ok(close(b.u, u, 1e-9) && close(b.v, v, 1e-9));
  }
});

test('taps in any order give the same floor; a tap inside the other three is refused', () => {
  const a = new Floor(), b = new Floor(), taps = sheetTaps();
  a.setSheet(taps, ASPECT);
  b.setSheet([taps[2], taps[0], taps[3], taps[1]], ASPECT);
  const p = proj(0.7, 0, 4.5);
  assert.deepEqual(a.toFloor(p.u, p.v), b.toFloor(p.u, p.v));
  const f = new Floor();
  const bad = f.setSheet([{ u: 0.3, v: 0.9 }, { u: 0.7, v: 0.9 }, { u: 0.5, v: 0.5 }, { u: 0.5, v: 0.8 }], ASPECT);
  assert.equal(bad.ok, false);
  assert.equal(f.ready, false, 'a refused sheet leaves the floor unmeasured');
});

test('an assumed camera pose maps floor points back exactly, and the scale shrinks with distance', () => {
  const f = assumedFloor();
  for (const [X, Z] of [[0, 2], [1, 3.5], [-2, 5]]) {
    const p = proj(X, 0, Z), q = f.toFloor(p.u, p.v);
    assert.ok(close(q.x, X, 1e-6) && close(q.z, Z, 1e-6));
  }
  const near = f.scaleAt(0, 2), far = f.scaleAt(0, 5);
  assert.ok(near > far && far > 0);
});

test('points above the horizon have no floor position', () => {
  const f = assumedFloor();
  assert.equal(f.toFloor(0.5, 0.02), null);
});

test('the floor straight below a point on a wall is found from its height', () => {
  const f = assumedFloor();
  for (const [x, h, z] of [[0.4, 0.9, 5.0], [-1.2, 0.3, 3.0], [0.8, 1.4, 4.0]]) {
    const p = proj(x, h, z), want = proj(x, 0, z), got = f.below(p.u, p.v, h);
    close(got.u, want.u, 1e-6); close(got.v, want.v, 1e-6);
  }
  assert.equal(f.below(0.5, 0.5, 5), null, 'not above the camera');
});

test('the first floor line of a window lies where its wall meets the floor', () => {
  const f = assumedFloor();
  const sill = [proj(-0.5, 0.9, 5), proj(0.5, 0.9, 5)], top = [proj(-0.5, 2.0, 5), proj(0.5, 2.0, 5)];
  const box = { x0: Math.min(sill[0].u, top[0].u), x1: Math.max(sill[1].u, top[1].u), y0: top[0].v, y1: sill[0].v };
  const L = floorLineGuess(f, box, 0.9), a = f.toFloor(L.x0, L.y0), b = f.toFloor(L.x1, L.y1);
  close(a.z, 5, 0.05); close(b.z, 5, 0.05);
  assert.ok(a.x < -0.45 && b.x > 0.45, 'at least as wide as the window');
  // Without a camera model (A4 sheet) it falls back to half the box height below the box.
  const g = floorLineGuess(null, box, 0.9);
  close(g.y0, box.y1 + 0.5 * (box.y1 - box.y0), 1e-9);
  // Something on the floor keeps the bottom of its box.
  close(floorLineGuess(f, box, 0).y0, box.y1, 1e-6);
});

test('the first floor line of something small is wide enough to drag both ends, and stays in the picture', () => {
  const f = assumedFloor(), socket = { x0: 0.50, y0: 0.60, x1: 0.52, y1: 0.63 };
  const L = floorLineGuess(f, socket, 0.3);
  close(L.x1 - L.x0, 0.08, 1e-6);
  close((L.x0 + L.x1) / 2, 0.51, 0.01);
  const edge = floorLineGuess(null, { x0: 0.0, y0: 0.6, x1: 0.02, y1: 0.63 }, 0.3);
  close(edge.x0, 0, 1e-9); close(edge.x1, 0.08, 1e-9);
});
