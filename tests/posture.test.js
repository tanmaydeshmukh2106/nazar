import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { Floor } from '../src/floor.js';
import { toPerson } from '../src/scene.js';
import { upVector, bodyShape, liftOf, shoulderOnFloor, placeLifted, feetPoint, stageFor, heightForAge, Posture, POSTURE, overlap } from '../src/posture.js';
import { seeded } from './helpers.js';

// The demo room's camera, with its floor known exactly, as after a walk calibration. The jitter is repeatable, so the
// tolerances below hold on every run.
const sim = new Sim(), floor = new Floor();
sim.rand = seeded(20261218);
floor.setCamera(sim.cam, sim.aspect, 'walk');
const UP = upVector(sim.cam.tiltDeg, 0);
const FACES = { toward: Math.PI, away: 0, side: Math.PI / 2 };

// Places the child (and optionally Mum) and returns the people as the tracker would see them.
function frame(child, mum = null) {
  const c = sim.actors.child, m = sim.actors.mum;
  Object.assign(c, { visible: true, pose: 'stand', prevPose: child.pose || 'stand', blend: 1, lift: 0, liftTo: 0, carrier: null, x: 0.3, z: 3.5, face: 0 }, child);
  c.prevPose = c.pose;
  m.visible = !!mum;
  if (mum) Object.assign(m, { pose: 'stand', prevPose: 'stand', blend: 1, lift: 0, liftTo: 0, carrier: null, x: 0.3, z: 3.5, face: Math.PI }, mum);
  if (child.carrier) { const k = sim.actors[child.carrier]; Object.assign(c, { x: k.x + Math.sin(k.face) * 0.16, z: k.z + Math.cos(k.face) * 0.16, face: k.face }); }
  const people = sim.landmarks().map(toPerson);
  return { child: people[0], adults: people.slice(1) };
}

test('up in the camera frame follows the tilt and roll', () => {
  const u0 = upVector(0, 0);
  assert.ok(Math.abs(u0.x) < 1e-9 && Math.abs(u0.y + 1) < 1e-9 && Math.abs(u0.z) < 1e-9);
  const u = upVector(30, 0);
  assert.ok(Math.abs(u.y + Math.cos(Math.PI / 6)) < 1e-9 && Math.abs(u.z + 0.5) < 1e-9);
  const r = upVector(0, 90);
  assert.ok(Math.abs(r.x + 1) < 1e-9 && Math.abs(r.y) < 1e-9);
});

test('the torso angle tells crawling from standing whichever way the child faces', () => {
  for (const [name, face] of Object.entries(FACES)) for (const z of [2, 3.5, 5]) {
    const at = `${name} at ${z} m`;
    for (const pose of ['stand', 'walk', 'reach']) {
      const s = bodyShape(frame({ pose, face, z }).child.world, UP);
      assert.ok(s.deg < POSTURE.uprightDeg && s.hipRise > POSTURE.sitRise, `${pose} ${at}: ${s.deg.toFixed(0)} deg, hips ${s.hipRise.toFixed(2)}`);
    }
    const c = bodyShape(frame({ pose: 'crawl', face, z }).child.world, UP);
    assert.ok(c.deg > POSTURE.flatDeg && c.shoulderRise > POSTURE.crawlRise, `crawl ${at}: ${c.deg.toFixed(0)} deg, shoulders ${c.shoulderRise.toFixed(2)}`);
    const s = bodyShape(frame({ pose: 'sit', face, z }).child.world, UP);
    assert.ok(s.deg < POSTURE.uprightDeg && s.hipRise < POSTURE.sitRise, `sit ${at}: ${s.deg.toFixed(0)} deg, hips ${s.hipRise.toFixed(2)}`);
    const l = bodyShape(frame({ pose: 'lying', face, z }).child.world, UP);
    assert.ok(l.deg > POSTURE.flatDeg && l.shoulderRise < POSTURE.crawlRise, `lying ${at}: ${l.deg.toFixed(0)} deg, shoulders ${l.shoulderRise.toFixed(2)}`);
  }
});

test('the feet height above the floor is solved from the floor camera', () => {
  // The shoulder height is read with the feet on the floor, as when the child walks, then used for every lift.
  for (const z of [2, 3.5, 5]) {
    const d = shoulderOnFloor(frame({ pose: 'stand', z }).child, floor);
    assert.ok(Math.abs(d - 0.78 * sim.actors.child.H) < 0.03, `shoulders ${d.toFixed(3)} m at ${z} m`);
    // Lifted feet are placed back on the floor where the same feet stand unlifted (a raised foot reads further away).
    const onFloor = f => { const p = feetPoint(f.pts); return floor.toFloor(p.x, p.y); };
    const base = onFloor(frame({ pose: 'stand', z }).child);
    for (const lift of [0, 0.3, 0.45, 0.7]) {
      const f = frame({ pose: 'stand', z, lift }).child, L = liftOf(f, floor, d);
      assert.ok(Math.abs(L - lift) < 0.05, `lift ${lift} at ${z} m read as ${L.toFixed(3)}`);
      const below = placeLifted(onFloor(f), floor, L);
      assert.ok(Math.hypot(below.x - base.x, below.z - base.z) < 0.15, `lift ${lift} at ${z} m placed at ${below.x.toFixed(2)}, ${below.z.toFixed(2)}`);
    }
  }
  const sheet = new Floor();
  sheet.setSheet(sim.sheetPoints(), sim.aspect);
  assert.equal(liftOf(frame({ pose: 'stand' }).child, sheet, 0.66), null);
  // Small lifts change nothing; the correction fades in between 5 and 10 cm.
  const p = { x: 1, z: 4 };
  assert.equal(placeLifted(p, floor, 0.04), p);
  assert.ok(Math.abs(placeLifted(p, floor, 0.075).z - 4 * (2.2 - 0.05) / 2.2) < 1e-9);
  assert.ok(Math.abs(placeLifted(p, floor, 0.44).z - 4 * 0.8) < 1e-9);
  assert.equal(placeLifted(p, sheet, 0.44), p);
});

// Runs a posture over `secs` seconds at 15 frames a second; `at(t)` sets the scene.
function run(p, secs, at, speed = 0) {
  const out = [];
  for (let i = 0; i <= secs * 15; i++) {
    const t = i / 15, f = frame(at(t));
    out.push({ t, label: p.update({ person: f.child, world: f.child.world, speed, floor, up: UP, adults: f.adults, now: t * 1000, trackId: 1 }) });
  }
  return out;
}

test('climbing needs the feet raised for half a second, then reads as climbing', () => {
  const p = new Posture(0.85);
  const out = run(p, 1.5, t => ({ pose: 'stand', lift: t < 0.3 ? 0 : 0.45 }));
  const first = out.find(o => o.label === 'climb');
  assert.ok(first, 'never read as climbing');
  assert.ok(first.t >= 0.3 + 0.5 && first.t <= 0.3 + 0.7, `climbing from ${first.t.toFixed(2)} s`);
  assert.ok(out.filter(o => o.t < 0.8).every(o => o.label === 'stand'));
  assert.ok(Math.abs(p.liftM - 0.45) < 0.06);
});

test('a child in an adult\'s arms reads as carried, never as climbing', () => {
  const mum = { pose: 'stand', x: 0.3, z: 3.0, face: Math.PI };
  const p2 = new Posture(0.85), labels = [];
  for (let i = 0; i <= 18; i++) {
    const f = frame({ pose: 'stand', lift: 0.65, carrier: 'mum' }, mum);
    labels.push(p2.update({ person: f.child, world: f.child.world, speed: 0, floor, up: UP, adults: f.adults, now: i * 66.7, trackId: 1 }));
  }
  assert.equal(labels.at(-1), 'carried');
  assert.ok(!labels.includes('climb'));
  const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  assert.equal(overlap(box, { x0: 0.5, y0: 0, x1: 1.5, y1: 1 }), 0.5);
});

test('crawling, sitting, walking and lying are read from the shape and the speed', () => {
  const crawl = new Posture(0.85);
  assert.equal(run(crawl, 0.4, () => ({ pose: 'crawl', face: 0 }), 0.35).at(-1).label, 'crawl');
  const sit = new Posture(0.85);
  assert.equal(run(sit, 0.4, () => ({ pose: 'sit' })).at(-1).label, 'sit');
  const walk = new Posture(0.85);
  assert.equal(run(walk, 0.4, () => ({ pose: 'walk', face: 0 }), 0.6).at(-1).label, 'walk');
  const lie = new Posture(0.85), out = run(lie, 3.6, () => ({ pose: 'lying' }));
  assert.equal(out.find(o => o.t > 1).label, 'crawl');
  assert.equal(out.at(-1).label, 'lying');
});

test('the standing height is learned from walking frames', () => {
  const H0 = sim.actors.child.H;
  sim.actors.child.H = 0.95;
  try {
    const p = new Posture(0.85);
    run(p, 2.5, t => ({ pose: 'walk', z: 2.2 + t, face: 0 }), 0.8);
    assert.ok(p.learned);
    assert.ok(Math.abs(p.heightM - 0.95) < 0.04, `learned ${p.heightM.toFixed(3)} m`);
  } finally { sim.actors.child.H = H0; }
});

test('the guess from age follows the WHO medians until the height is learned', () => {
  assert.ok(Math.abs(heightForAge(12) - 0.749) < 1e-9);
  assert.ok(Math.abs(heightForAge(30) - 0.91) < 0.01);
  assert.equal(heightForAge(null), 0.85);
  assert.equal(heightForAge(60), 1.03);
  const p = new Posture(0.85);
  p.samples = Array(12).fill(0.7);
  p.setPrior(0.86);
  assert.equal(p.learned, true);
  p.setPrior(0.95);
  assert.equal(p.learned, false);
  assert.ok(Math.abs(p.heightM - 0.95) < 1e-9);
});

test('the stage follows the posture, and the parent\'s choice fills the gaps', () => {
  assert.equal(stageFor('climb', 'crawler'), 'climber');
  assert.equal(stageFor('stand', 'crawler', true), 'climber');
  assert.equal(stageFor('crawl', 'climber'), 'crawler');
  assert.equal(stageFor('sit', 'walker'), 'crawler');
  assert.equal(stageFor('walk', 'crawler'), 'walker');
  assert.equal(stageFor('stand', 'climber'), 'climber');
  assert.equal(stageFor('unknown', 'walker'), 'walker');
  assert.equal(stageFor('carried', 'crawler'), 'crawler');
});
