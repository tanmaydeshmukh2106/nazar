// Shared test fixtures: the demo room camera, hazard boxes built from floor geometry, and synthetic tracks.
import assert from 'node:assert/strict';
import { Floor, projector } from '../src/floor.js';

export const CAM = { heightM: 2.2, tiltDeg: 32, hfovDeg: 95 };
export const ASPECT = 16 / 9;
export const proj = projector(CAM, ASPECT);

export function assumedFloor(cam = CAM, aspect = ASPECT) {
  const f = new Floor();
  f.setAssumed(cam, aspect);
  return f;
}

// Image box of a hazard standing on the floor edge from (x0, z) to (x1, z), heightM tall.
export function zoneAt(id, kind, x0, x1, z, heightM = 0.9) {
  const pts = [proj(x0, 0, z), proj(x1, 0, z), proj(x0, heightM, z), proj(x1, heightM, z)];
  return {
    id, kind,
    x0: Math.min(...pts.map(p => p.u)), x1: Math.max(...pts.map(p => p.u)),
    y0: Math.min(...pts.map(p => p.v)), y1: Math.max(...pts.map(p => p.v)),
  };
}

// A visible person on the floor at (x, z) moving with (vx, vz) m/s, as the tracker would hand it to the engine.
export function track(id, role, x, z, vx = 0, vz = 0) {
  const p = proj(x, 0, z);
  return {
    id, role, visible: true, floor: { x, z }, vel: { x: vx, z: vz }, speed: Math.hypot(vx, vz),
    person: { foot: { x: p.u, y: p.v }, ext: [{ x: p.u, y: p.v }], reachingUp: false },
  };
}

// Repeatable random numbers in [0, 1) (mulberry32), for the simulation's jitter in tests that check precise numbers.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Asserts that a is within tol of b (and returns true, so `assert.ok(close(...))` also works).
export const close = (a, b, tol, msg) => {
  assert.ok(Math.abs(a - b) <= tol, msg || `${a} is not within ${tol} of ${b}`);
  return true;
};
