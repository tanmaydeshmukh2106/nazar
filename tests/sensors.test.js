import test from 'node:test';
import assert from 'node:assert/strict';
import { imageAxes, normAngle, tiltRoll, upFromPose, horizon, spreadDeg, linearMag, Hold, angleDeg, G0 } from '../src/sensors.js';
import { projector } from '../src/floor.js';
import { close } from './helpers.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rad = d => d * Math.PI / 180;

test('screen angles normalise to 0, 90, 180 or 270', () => {
  assert.equal(normAngle(-90), 270);
  assert.equal(normAngle(450), 90);
  assert.equal(normAngle(undefined), 0);
  assert.equal(normAngle(180), 180);
});

test('for every screen angle the image axes are a right-handed frame facing the viewer', () => {
  for (const a of [0, 90, 180, 270]) {
    const { right, up } = imageAxes(a);
    assert.deepEqual(cross(right, up).map(x => x + 0), [0, 0, 1]);
  }
});

test('a level phone standing upright has no tilt and no roll', () => {
  const p = tiltRoll([0, G0, 0], 0);
  close(p.tiltDeg, 0, 1e-9); close(p.rollDeg, 0, 1e-9);
});

test('pitching the camera 30 degrees down reads as a 30 degree tilt', () => {
  // World up seen from the phone after it leans its top back by 30 degrees.
  const p = tiltRoll([0, Math.cos(rad(30)), Math.sin(rad(30))], 0);
  close(p.tiltDeg, 30, 1e-9); close(p.rollDeg, 0, 1e-9);
});

test('turning the phone clockwise by 10 degrees gives a roll of +10 degrees', () => {
  const p = tiltRoll([-Math.sin(rad(10)), Math.cos(rad(10)), 0], 0);
  close(p.rollDeg, 10, 1e-9);
});

test('a phone on its side (landscape) reads the same tilt and roll as upright', () => {
  // Landscape-primary: the phone's +x points up. Tilted 20 degrees down.
  const p = tiltRoll([Math.cos(rad(20)), 0, Math.sin(rad(20))], 90);
  close(p.tiltDeg, 20, 1e-9); close(p.rollDeg, 0, 1e-9);
});

test('pose to up vector and back is exact at every screen angle', () => {
  for (const a of [0, 90, 180, 270]) for (const [t, r] of [[0, 0], [32, 4], [15, -12], [55, 30]]) {
    const p = tiltRoll(upFromPose(t, r, a), a);
    close(p.tiltDeg, t, 1e-9); close(p.rollDeg, r, 1e-9);
  }
});

test('the horizon matches where the floor projector sends far-away points', () => {
  const cam = { heightM: 2.2, tiltDeg: 32, hfovDeg: 95 }, aspect = 16 / 9;
  const P = projector(cam, aspect), far = P(0, 0, 5000);
  const [a, b] = horizon(cam.tiltDeg, 0, cam.hfovDeg, aspect);
  close(a.v, far.v, 1e-3); close(b.v, far.v, 1e-3);
});

test('with roll, the horizon in the image turns counter-clockwise by the roll angle', () => {
  const aspect = 4 / 3;
  for (const r of [-12, 5, 20]) {
    const [a, b] = horizon(25, r, 70, aspect);
    const ang = Math.atan2(-(b.v - a.v), (b.u - a.u) * aspect) * 180 / Math.PI;
    close(ang, r, 1e-9);
  }
});

test('a phone on a shelf is steady; a hand-held one is not', () => {
  const still = [], shaky = [];
  for (let i = 0; i < 90; i++) {
    const j = 0.15 * Math.sin(i * 1.7);
    still.push(upFromPose(30 + j, j, 0));
    shaky.push(upFromPose(30 + 4 * Math.sin(i / 5), 3 * Math.cos(i / 4), 0));
  }
  assert.ok(spreadDeg(still) < 0.6, `still spread ${spreadDeg(still)}`);
  assert.ok(spreadDeg(shaky) > 2, `shaky spread ${spreadDeg(shaky)}`);
});

test('a knock shows as linear acceleration, with or without the phone giving it directly', () => {
  close(linearMag([3, 4, 0], null), 5, 1e-9);
  close(linearMag(null, [0, G0 + 4, 0]), 4, 1e-9);
  assert.equal(linearMag(null, null), 0);
});

test('a condition must hold without a break before it counts', () => {
  const h = new Hold(2000);
  assert.equal(h.update(true, 0), false);
  assert.equal(h.update(true, 1900), false);
  assert.equal(h.update(true, 2000), true);
  assert.equal(h.update(false, 2100), false);
  assert.equal(h.update(true, 2200), false);
  assert.equal(h.update(true, 4200), true);
});

test('moving the phone 3 degrees is measurable from the up vectors', () => {
  close(angleDeg(upFromPose(30, 0, 0), upFromPose(33, 0, 0)), 3, 1e-9);
  close(angleDeg(upFromPose(30, 0, 0), upFromPose(30, 3, 0)), 3 * Math.cos(rad(30)), 0.02);
});
