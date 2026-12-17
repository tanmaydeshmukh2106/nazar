import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCamera, observe, solveWalk, pickFrames, describe as sentence, BODY } from '../src/calib/walk.js';
import { projector, Floor } from '../src/floor.js';
import { horizon } from '../src/sensors.js';
import { joints } from '../src/sim.js';
import { CAM, ASPECT, close } from './helpers.js';

// Seeded random numbers so the noise tests are repeatable.
function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, gauss: () => Math.sqrt(-2 * Math.log(next() || 1e-12)) * Math.cos(2 * Math.PI * next()) };
}

// An adult walking away from the camera and back, drawn with the demo room's skeleton, as 33 landmarks a frame.
function walk(cam, { H = 1.62, noise = 0, seed = 7, x = 0.4, z0 = 1.5, z1 = 5.5, fps = 10, speed = 1.2, aspect = ASPECT, pose = 'walk' } = {}) {
  const P = projector(cam, aspect), R = rng(seed), frames = [];
  let dist = 0;
  for (const [za, zb, face] of [[z0, z1, 0], [z1, z0, Math.PI]]) {
    const n = Math.round(Math.abs(zb - za) / speed * fps);
    for (let i = 0; i <= n; i++) {
      const z = za + (zb - za) * i / n;
      const J = joints(pose, dist / 1.25 * Math.PI * 2);
      dist += speed / fps;
      const c = Math.cos(face), s = Math.sin(face);
      frames.push(J.map(([lx, ly, lz]) => {
        const p = P(x + (lx * c + lz * s) * H, ly * H, z + (-lx * s + lz * c) * H);
        if (!p) return { x: 0, y: 0, visibility: 0 };
        const u = p.u + noise * R.gauss() / aspect, v = p.v + noise * R.gauss();
        return { x: u, y: v, visibility: u >= 0 && u <= 1 && v >= 0 && v <= 1 ? 0.98 : 0 };
      }));
    }
  }
  return frames;
}

const observeAll = (frames, rollDeg = 0, aspect = ASPECT) => frames.map(lm => observe(lm, { rollDeg, aspect })).filter(o => o.pts);
const pct = (a, b) => Math.abs(a - b) / b * 100;

test('the solver camera and the floor projector agree, roll included', () => {
  for (const rollDeg of [0, 4, -7]) {
    const cam = { ...CAM, rollDeg }, P = projector(cam, ASPECT), C = makeCamera(cam, ASPECT);
    for (const [X, Y, Z] of [[0, 0, 2], [1.2, 0.9, 3.5], [-2, 1.6, 6]]) {
      const a = P(X, Y, Z), b = C.project(X, Y, Z);
      close(a.u, b.u, 1e-12); close(a.v, b.v, 1e-12);
      const back = C.toPlane(a.u, a.v, Y);
      close(back.x, X, 1e-9); close(back.z, Z, 1e-9);
    }
  }
});

test('the projector turns the horizon by the roll the sensors report', () => {
  for (const rollDeg of [-6, 0, 9]) {
    const P = projector({ ...CAM, rollDeg }, ASPECT), t = Math.tan(CAM.hfovDeg * Math.PI / 360);
    const far = 1e5, h = horizon(CAM.tiltDeg, rollDeg, CAM.hfovDeg, ASPECT), ct = Math.cos(CAM.tiltDeg * Math.PI / 180);
    // Far points at camera height, 3 half-widths left and right, land on the horizon the sensors module draws.
    for (const [i, side] of [[0, -3], [1, 3]]) {
      const p = P(side * t * far * ct, CAM.heightM, far);
      close(p.u, h[i].u, 1e-4); close(p.v, h[i].v, 1e-4);
    }
  }
});

test('a floor set from a known camera maps image points to the right place, roll included', () => {
  const cam = { ...CAM, rollDeg: 5 }, P = projector(cam, ASPECT), f = new Floor();
  f.setCamera(cam, ASPECT);
  assert.equal(f.mode, 'walk');
  for (const [x, z] of [[0, 2], [1.5, 4], [-1, 6]]) {
    const p = P(x, 0, z), g = f.toFloor(p.u, p.v);
    close(g.x, x, 1e-6); close(g.z, z, 1e-6);
  }
});

test('a walking adult is observed; crawling and feet cut off by the frame are not', () => {
  const ok = observeAll(walk(CAM));
  assert.ok(ok.length > 60, `only ${ok.length} frames observed`);
  assert.ok(ok.every(o => o.pts.length === 2 && o.feet.length === 2));
  // A child crawling away and back: everything coming back is rejected, and going away from 3 m on.
  const crawl = walk(CAM, { pose: 'crawl', H: 0.85 }), half = Math.ceil(crawl.length / 2);
  const back = crawl.slice(half).map(lm => observe(lm, { aspect: ASPECT }));
  assert.ok(back.every(o => !o.pts), 'crawling toward the phone must be rejected');
  const away = walk(CAM, { pose: 'crawl', H: 0.85, z0: 3, z1: 5.5 }).slice(0, half).map(lm => observe(lm, { aspect: ASPECT }));
  assert.ok(away.filter(o => o.pts).length <= away.length * 0.1, 'crawling away beyond 3 m must be rejected');
  const near = walk(CAM, { z0: 0.4, z1: 0.6 }).map(lm => observe(lm, { aspect: ASPECT }));
  assert.ok(near.every(o => !o.pts && (o.why === 'cut' || o.why === 'feet')), 'feet below the frame must be rejected');
});

test('frames that slip through from a crawling child do not throw the result off', () => {
  const adult = observeAll(walk(CAM));
  const child = observeAll(walk(CAM, { pose: 'crawl', H: 0.85, z0: 1.2, z1: 2.6, x: -0.5 }));
  assert.ok(child.length > 0, 'the test needs some crawling frames that pass the checks');
  const r = solveWalk([...adult, ...child], { statureM: 1.62, tiltDeg: CAM.tiltDeg, aspect: ASPECT });
  assert.ok(pct(r.cam.heightM, CAM.heightM) < 5, `height ${r.cam.heightM.toFixed(3)} m with ${child.length} crawling frames`);
  assert.ok(Math.abs(r.cam.hfovDeg - CAM.hfovDeg) < 4, `view ${r.cam.hfovDeg.toFixed(1)}`);
  assert.ok(r.quality.dropped > 0);
});

test('frames are spread over depth, nearest to farthest', () => {
  const all = observeAll(walk(CAM, { fps: 30 }));
  const use = pickFrames(all, 80);
  assert.equal(use.length, 80);
  assert.equal(use[0].size, Math.max(...all.map(o => o.size)));
  assert.equal(use[79].size, Math.min(...all.map(o => o.size)));
});

test('the demo room camera is recovered from a clean walk (height within 5 %, view within 4 degrees)', () => {
  for (const rollDeg of [0, 4]) {
    const cam = { ...CAM, rollDeg };
    const r = solveWalk(observeAll(walk(cam), rollDeg), { statureM: 1.62, tiltDeg: CAM.tiltDeg, rollDeg, aspect: ASPECT });
    assert.ok(r.ok);
    assert.ok(pct(r.cam.heightM, CAM.heightM) < 5, `height ${r.cam.heightM.toFixed(3)} m (roll ${rollDeg})`);
    assert.ok(Math.abs(r.cam.hfovDeg - CAM.hfovDeg) < 4, `view ${r.cam.hfovDeg.toFixed(1)} degrees (roll ${rollDeg})`);
    assert.equal(r.cam.rollDeg, rollDeg);
    assert.equal(r.quality.level, 'good', `quality ${JSON.stringify(r.quality)}`);
  }
});

test('with keypoint noise of 0.3 % of the image height, height stays within 8 % and floor distance at 4 m within 8 %', () => {
  for (const seed of [1, 2, 3]) {
    const r = solveWalk(observeAll(walk(CAM, { noise: 0.003, seed })), { statureM: 1.62, tiltDeg: CAM.tiltDeg, aspect: ASPECT });
    assert.ok(r.ok);
    assert.ok(pct(r.cam.heightM, CAM.heightM) < 8, `height ${r.cam.heightM.toFixed(3)} m (seed ${seed})`);
    const p = projector(CAM, ASPECT)(0.5, 0, 4), g = makeCamera(r.cam, ASPECT).toPlane(p.u, p.v, 0);
    assert.ok(pct(Math.hypot(g.x, g.z), Math.hypot(0.5, 4)) < 8, `distance ${Math.hypot(g.x, g.z).toFixed(2)} m (seed ${seed})`);
  }
});

test('when the phone reports the roll with the opposite sign, the solver still finds the right camera', () => {
  const cam = { ...CAM, rollDeg: 6 };
  const r = solveWalk(observeAll(walk(cam), -6), { statureM: 1.62, tiltDeg: CAM.tiltDeg, rollDeg: -6, aspect: ASPECT });
  assert.equal(r.cam.rollDeg, 6);
  assert.ok(pct(r.cam.heightM, CAM.heightM) < 5);
});

test('a wrong height scales the result, and the quality says so when the height was a guess', () => {
  const obs = observeAll(walk(CAM));
  const r = solveWalk(obs, { statureM: 1.62 * 1.1, tiltDeg: CAM.tiltDeg, aspect: ASPECT, unsure: true });
  close(r.cam.heightM / CAM.heightM, 1.1, 0.06);
  assert.notEqual(r.quality.level, 'good');
});

test('a short walk is not trusted', () => {
  const obs = observeAll(walk(CAM, { z0: 2.4, z1: 2.9 }));
  const r = solveWalk(obs, { statureM: 1.62, tiltDeg: CAM.tiltDeg, aspect: ASPECT });
  assert.ok(!r.ok || r.quality.level !== 'good', 'a 0.5 m walk cannot be good');
});

test('the result sentence states height, tilt and the far end of the walk', () => {
  const r = solveWalk(observeAll(walk(CAM)), { statureM: 1.62, tiltDeg: CAM.tiltDeg, aspect: ASPECT });
  const s = sentence(r.cam, r.quality);
  assert.match(s, /^The phone is 2\.\d m high and tilted 32° down\. The far end of your walk was 5\.\d m away\.$/);
  assert.ok(BODY.eye > BODY.shoulder);
});
