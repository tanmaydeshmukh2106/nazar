import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionAt, traceOutline, simplify, simplifyClosed, outlineAt, OUTLINE } from '../src/mask.js';

// A w x h mask, background `bg`, with `fg` wherever inside(x, y) is true.
function mask(w, h, inside, fg = 1, bg = 0) {
  const m = new Uint8Array(w * h).fill(bg);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) m[y * w + x] = fg;
  return m;
}
const area = poly => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const rect = (x0, y0, x1, y1) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

test('the region under a tap is only the connected part with the same value', () => {
  const w = 60, h = 40, m = mask(w, h, (x, y) => rect(5, 5, 14, 24)(x, y) || rect(30, 10, 49, 29)(x, y));
  const r = regionAt(m, w, h, 8, 10);
  assert.equal(r.n, 10 * 20);
  assert.deepEqual(r.box, { x0: 5, y0: 5, x1: 14, y1: 24 });
  assert.equal(r.inside[12 * w + 35], 0, 'the other blob is not included');
});

test('the boundary of a rectangle is traced clockwise from its top-left corner', () => {
  const w = 30, h = 20, m = mask(w, h, rect(4, 3, 13, 9));
  const r = regionAt(m, w, h, 6, 6), pts = traceOutline(r.inside, w, h, r.box);
  assert.deepEqual(pts[0], [4, 3]);
  assert.deepEqual(pts[1], [5, 3], 'goes right first, so clockwise on screen');
  assert.equal(pts.length, 2 * 10 + 2 * 7 - 4, 'every boundary pixel once');
  assert.ok(pts.every(([x, y]) => x === 4 || x === 13 || y === 3 || y === 9));
});

test('simplified outlines keep the corners: 4 for a rectangle, 6 for an L', () => {
  const w = 50, h = 50;
  const R = mask(w, h, rect(10, 10, 39, 29)), r = regionAt(R, w, h, 20, 20);
  const box4 = simplifyClosed(traceOutline(r.inside, w, h, r.box));
  assert.equal(box4.length, 4, JSON.stringify(box4));
  const L = mask(w, h, (x, y) => rect(5, 5, 14, 44)(x, y) || rect(5, 35, 44, 44)(x, y)), l = regionAt(L, w, h, 8, 40);
  const poly = simplifyClosed(traceOutline(l.inside, w, h, l.box));
  assert.ok(poly.length === 6 || poly.length === 7, `${poly.length} points (the inner corner may be cut by one pixel)`);
  const ratio = area(poly) / l.n;
  // The polygon runs through the centres of the edge pixels, half a pixel inside: a 10 px wide L loses about 11 %.
  assert.ok(ratio > 0.85 && ratio < 1, `area ratio ${ratio.toFixed(3)}`);
});

test('a disc becomes at most 24 points that keep its area', () => {
  const w = 200, h = 150, R = 40, m = mask(w, h, (x, y) => (x - 100) ** 2 + (y - 75) ** 2 <= R * R);
  const r = regionAt(m, w, h, 100, 75), poly = simplifyClosed(traceOutline(r.inside, w, h, r.box), 24);
  assert.ok(poly.length <= 24 && poly.length >= 8, `${poly.length} points`);
  const ratio = area(poly) / r.n;
  assert.ok(ratio > 0.9 && ratio < 1.05, `area ratio ${ratio.toFixed(3)}`);
});

test('simplify keeps the far point of a bent line and drops points on a straight one', () => {
  assert.deepEqual(simplify([[0, 0], [1, 0.1], [2, 0], [3, 0.05], [4, 0]], 0.5), [[0, 0], [4, 0]]);
  assert.deepEqual(simplify([[0, 0], [2, 5], [4, 0]], 0.5), [[0, 0], [2, 5], [4, 0]]);
});

test('a tap gives the box and outline in 0 to 1 coordinates, whichever value the model used for the object', () => {
  const w = 160, h = 90;
  for (const [fg, bg] of [[1, 0], [0, 255]]) {
    const m = mask(w, h, rect(40, 20, 79, 69), fg, bg), out = outlineAt(m, w, h, 60 / 159, 40 / 89);
    assert.ok(!out.why, out.why);
    assert.deepEqual(out.box, { x0: 40 / w, y0: 20 / h, x1: 80 / w, y1: 70 / h });
    assert.equal(out.outline.length, 4);
    assert.ok(out.outline.every(([u, v]) => u > 0.24 && u < 0.51 && v > 0.2 && v < 0.8));
  }
});

test('a tap that picks the wall or a speck is refused', () => {
  const w = 160, h = 90;
  const wall = mask(w, h, rect(0, 0, 159, 54)), big = outlineAt(wall, w, h, 0.5, 0.2);
  assert.equal(big.why, 'big');
  assert.ok(big.frac > OUTLINE.maxFrac);
  const speck = mask(w, h, rect(10, 10, 10, 10)), small = outlineAt(speck, w, h, 10 / 159, 10 / 89);
  assert.equal(small.why, 'small');
  // A socket plate a few metres away is tiny but real.
  const W = 640, H = 360, socket = mask(W, H, rect(300, 200, 308, 208)), ok = outlineAt(socket, W, H, 304 / 639, 204 / 359);
  assert.ok(!ok.why, `a 9 x 9 px socket is kept (${(ok.frac * 100).toFixed(3)} %)`);
});

test('a phone-sized mask is outlined quickly', () => {
  const w = 640, h = 360, m = mask(w, h, (x, y) => ((x - 300) / 180) ** 2 + ((y - 200) / 120) ** 2 <= 1);
  const t0 = performance.now(), out = outlineAt(m, w, h, 300 / 639, 200 / 359), ms = performance.now() - t0;
  assert.ok(!out.why && out.outline.length <= 24);
  assert.ok(ms < 300, `${ms.toFixed(0)} ms`);
});
