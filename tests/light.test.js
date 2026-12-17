import test from 'node:test';
import assert from 'node:assert/strict';
import { lumaStats, lightVerdict } from '../src/perception/light.js';
import { close } from './helpers.js';

const fill = (n, f) => { const a = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const [r, g, b] = f(i); a.set([r, g, b, 255], i * 4); } return a; };

test('a flat grey frame has its grey level as the mean and no contrast', () => {
  const s = lumaStats(fill(768, () => [120, 120, 120]));
  close(s.mean, 120, 1e-9); close(s.std, 0, 1e-6);
});

test('luma weights green most and blue least', () => {
  close(lumaStats(fill(4, () => [0, 255, 0])).mean, 0.587 * 255, 1e-9);
  close(lumaStats(fill(4, () => [0, 0, 255])).mean, 0.114 * 255, 1e-9);
});

test('half black, half white has mean 127.5 and contrast 127.5', () => {
  const s = lumaStats(fill(100, i => (i % 2 ? [255, 255, 255] : [0, 0, 0])));
  close(s.mean, 127.5, 1e-9); close(s.std, 127.5, 1e-9);
});

test('verdicts follow the setup and camera health thresholds', () => {
  assert.equal(lightVerdict({ mean: 90, std: 40 }), 'ok');
  assert.equal(lightVerdict({ mean: 30, std: 20 }), 'dim');
  assert.equal(lightVerdict({ mean: 12, std: 9 }), 'dark');
  assert.equal(lightVerdict({ mean: 25, std: 3 }), 'covered');
  assert.equal(lightVerdict({ mean: 0, std: 0 }), 'covered');
});

test('an empty frame does not divide by zero', () => {
  assert.deepEqual(lumaStats(new Uint8ClampedArray(0)), { mean: 0, std: 0 });
});
