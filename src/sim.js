// A simulated living room for trying Nazar without a camera. It produces the same 33-point
// landmarks the camera path produces, so the real tracker, floor map and risk engine run on it.
import { projector } from './floor.js';

const CAM = { heightM: 2.2, tiltDeg: 32, hfovDeg: 95 };
const ASPECT = 16 / 9;

const BOXES = [
  { id: 'sim-balcony', kind: 'balcony', X: [-2.3, -1.2], Y: [0, 2.1], Z: [6.2, 6.3] },
  { id: 'sim-stove', kind: 'stove', X: [1.5, 2.6], Y: [0, 0.95], Z: [3.1, 4.1] },
  { id: 'sim-water', kind: 'water', label: 'Water bucket', X: [-1.45, -1.05], Y: [0, 0.4], Z: [2.2, 2.6] },
];
const SHEET = [[-0.105, 3.4], [0.105, 3.4], [0.105, 3.697], [-0.105, 3.697]];

const PHASES = [
  { id: 'empty', dur: 3.0, cap: 'An empty room. Nazar looks twice a second to save power.' },
  { id: 'enter', dur: 3.8, cap: '{name} and Mum come in. With people in view, Nazar speeds up and places both on the floor map.',
    child: [{ show: [1.1, 1.45], pose: 'crawl', face: [-0.6, 0.8] }, { to: [0.0, 2.3], speed: 0.4 }, { wait: 99 }],
    mum: [{ show: [3.7, 2.4], pose: 'walk', face: [-1, 0.1] }, { to: [0.15, 2.95], speed: 1.3 }, { pose: 'stand', face: [-0.8, -0.6] }, { wait: 99 }] },
  { id: 'bucket', dur: 3.8, cap: '{name} crawls to the water bucket. Mum is within reach, so Nazar stays silent.',
    child: [{ to: [-0.92, 2.45], speed: 0.35 }, { wait: 99 }] },
  { id: 'leave', dur: 4.2, cap: 'Mum steps out of the room.',
    child: [{ to: [-0.1, 3.35], speed: 0.45 }, { wait: 99 }],
    mum: [{ wait: 0.9 }, { pose: 'walk', to: [4.6, 2.7], speed: 1.45 }, { hide: true }] },
  { id: 'balcony', until: 'voice:balcony', max: 12, cap: '{name} heads for the balcony door. Nazar predicts the approach and alerts Mum’s phone before {name} gets there.',
    child: [{ to: [-1.6, 5.95], speed: 0.42 }, { wait: 99 }] },
  { id: 'redirect', dur: 3.6, cap: '“{name}, ruko!” The voice and a rhyme turn {name} back from the door.',
    child: [{ wait: 0.8 }, { to: [-0.6, 4.4], speed: 0.45 }, { wait: 99 }] },
  { id: 'stove', dur: 7.0, cap: 'Close to the stove while crawling: the hob is out of reach, so Nazar stays quiet.',
    child: [{ to: [0.8, 2.85], speed: 0.5 }, { to: [1.85, 2.72], speed: 0.45 }, { wait: 99 }] },
  { id: 'reach', until: 'voice:stove', max: 5, cap: '{name} stands up at the stove. Standing, {name} can reach the hob, so Nazar speaks.',
    child: [{ pose: 'stand', face: [0.15, 1], wait: 1.1 }, { pose: 'reach', wait: 99 }] },
  { id: 'back', dur: 5.0, ack: { at: 1.2, by: 'Mum' }, cap: 'Mum tapped “I’m going” on her phone and comes back. With an adult in reach, Nazar goes quiet.',
    child: [{ wait: 0.9 }, { pose: 'stand', wait: 0.7 }, { pose: 'crawl', to: [1.5, 2.45], speed: 0.3 }, { wait: 99 }],
    mum: [{ wait: 1.3 }, { show: [4.9, 2.0], pose: 'walk', face: [-1, 0] }, { to: [1.05, 2.3], speed: 1.5 }, { pose: 'stand', face: [1, 0.4] }, { wait: 99 }] },
  { id: 'end', dur: 2.6, cap: 'Two near misses, both stopped before harm. Open Events to replay them as stick figures.' },
];
const EXPECT = [3, 3.8, 3.8, 4.2, 5.6, 3.6, 7, 1.6, 5.0, 2.6];
export const SIM_LENGTH = EXPECT.reduce((a, b) => a + b, 0);

export function joints(pose, ph) {
  const J = Array.from({ length: 33 }, () => [0, 0, 0]);
  const S = (i, x, y, z) => { J[i][0] = x; J[i][1] = y; J[i][2] = z; };
  const s = Math.sin(ph);
  if (pose === 'crawl') {
    const w = 0.05 * s;
    S(0, 0, 0.47, 0.37);
    S(1, -0.015, 0.49, 0.355); S(2, -0.03, 0.49, 0.35); S(3, -0.045, 0.49, 0.34);
    S(4, 0.015, 0.49, 0.355); S(5, 0.03, 0.49, 0.35); S(6, 0.045, 0.49, 0.34);
    S(7, -0.065, 0.48, 0.3); S(8, 0.065, 0.48, 0.3); S(9, -0.02, 0.45, 0.36); S(10, 0.02, 0.45, 0.36);
    S(11, -0.11, 0.40, 0.19); S(12, 0.11, 0.40, 0.19);
    S(13, -0.125, 0.21, 0.21 + w * 0.5); S(14, 0.125, 0.21, 0.21 - w * 0.5);
    S(15, -0.125, 0.02, 0.23 + w); S(16, 0.125, 0.02, 0.23 - w);
    S(17, -0.14, 0.01, 0.27 + w); S(18, 0.14, 0.01, 0.27 - w); S(19, -0.125, 0.01, 0.29 + w); S(20, 0.125, 0.01, 0.29 - w);
    S(21, -0.105, 0.015, 0.26 + w); S(22, 0.105, 0.015, 0.26 - w);
    S(23, -0.08, 0.38, -0.15); S(24, 0.08, 0.38, -0.15);
    S(25, -0.085, 0.03, -0.12 - w); S(26, 0.085, 0.03, -0.12 + w);
    S(27, -0.085, 0.07, -0.40 - w * 0.6); S(28, 0.085, 0.07, -0.40 + w * 0.6);
    S(29, -0.085, 0.09, -0.42 - w * 0.6); S(30, 0.085, 0.09, -0.42 + w * 0.6);
    S(31, -0.085, 0.02, -0.47 - w * 0.6); S(32, 0.085, 0.02, -0.47 + w * 0.6);
    return J;
  }
  if (pose === 'sit') {
    // On the floor, legs forward, torso upright.
    S(0, 0, 0.535, 0.06);
    S(1, -0.012, 0.55, 0.055); S(2, -0.025, 0.552, 0.05); S(3, -0.037, 0.55, 0.045);
    S(4, 0.012, 0.55, 0.055); S(5, 0.025, 0.552, 0.05); S(6, 0.037, 0.55, 0.045);
    S(7, -0.06, 0.54, 0.01); S(8, 0.06, 0.54, 0.01); S(9, -0.017, 0.51, 0.055); S(10, 0.017, 0.51, 0.055);
    S(11, -0.11, 0.42, 0); S(12, 0.11, 0.42, 0);
    S(13, -0.13, 0.28, 0.05); S(14, 0.13, 0.28, 0.05); S(15, -0.12, 0.16, 0.14 + 0.02 * s); S(16, 0.12, 0.16, 0.14 - 0.02 * s);
    S(17, -0.13, 0.15, 0.16); S(18, 0.13, 0.15, 0.16); S(19, -0.12, 0.15, 0.17); S(20, 0.12, 0.15, 0.17); S(21, -0.11, 0.16, 0.16); S(22, 0.11, 0.16, 0.16);
    S(23, -0.08, 0.10, 0); S(24, 0.08, 0.10, 0);
    S(25, -0.09, 0.12, 0.22); S(26, 0.09, 0.12, 0.22);
    S(27, -0.09, 0.04, 0.42); S(28, 0.09, 0.04, 0.42); S(29, -0.09, 0.02, 0.40); S(30, 0.09, 0.02, 0.40); S(31, -0.09, 0.05, 0.48); S(32, 0.09, 0.05, 0.48);
    return J;
  }
  if (pose === 'lying') {
    // On the back, head toward +z.
    S(0, 0, 0.09, 0.45);
    S(1, -0.012, 0.1, 0.46); S(2, -0.025, 0.1, 0.46); S(3, -0.037, 0.1, 0.455);
    S(4, 0.012, 0.1, 0.46); S(5, 0.025, 0.1, 0.46); S(6, 0.037, 0.1, 0.455);
    S(7, -0.06, 0.07, 0.44); S(8, 0.06, 0.07, 0.44); S(9, -0.017, 0.1, 0.43); S(10, 0.017, 0.1, 0.43);
    S(11, -0.12, 0.06, 0.32); S(12, 0.12, 0.06, 0.32);
    S(13, -0.18, 0.04, 0.18); S(14, 0.18, 0.04, 0.18); S(15, -0.2, 0.03, 0.06); S(16, 0.2, 0.03, 0.06);
    S(17, -0.21, 0.03, 0.03); S(18, 0.21, 0.03, 0.03); S(19, -0.2, 0.03, 0.02); S(20, 0.2, 0.03, 0.02); S(21, -0.19, 0.04, 0.04); S(22, 0.19, 0.04, 0.04);
    S(23, -0.08, 0.06, 0); S(24, 0.08, 0.06, 0);
    S(25, -0.08, 0.05, -0.25); S(26, 0.08, 0.05, -0.25);
    S(27, -0.08, 0.04, -0.47); S(28, 0.08, 0.04, -0.47); S(29, -0.08, 0.03, -0.49); S(30, 0.08, 0.03, -0.49); S(31, -0.08, 0.08, -0.5); S(32, 0.08, 0.08, -0.5);
    return J;
  }
  const walk = pose === 'walk', reach = pose === 'reach';
  const sw = walk ? 0.16 * s : 0, lL = walk ? 0.04 * Math.max(0, s) : 0, lR = walk ? 0.04 * Math.max(0, -s) : 0;
  S(0, 0, 0.935, 0.045);
  S(1, -0.012, 0.95, 0.04); S(2, -0.025, 0.952, 0.036); S(3, -0.037, 0.95, 0.03);
  S(4, 0.012, 0.95, 0.04); S(5, 0.025, 0.952, 0.036); S(6, 0.037, 0.95, 0.03);
  S(7, -0.06, 0.94, 0); S(8, 0.06, 0.94, 0); S(9, -0.017, 0.91, 0.04); S(10, 0.017, 0.91, 0.04);
  S(11, -0.12, 0.81, 0); S(12, 0.12, 0.81, 0);
  if (reach) {
    S(13, -0.13, 0.98, 0.07); S(14, 0.13, 0.98, 0.07); S(15, -0.10, 1.12, 0.14); S(16, 0.10, 1.12, 0.14);
    S(17, -0.11, 1.17, 0.15); S(18, 0.11, 1.17, 0.15); S(19, -0.095, 1.18, 0.16); S(20, 0.095, 1.18, 0.16);
    S(21, -0.08, 1.15, 0.15); S(22, 0.08, 1.15, 0.15);
  } else {
    S(13, -0.145, 0.645, -sw * 0.35); S(14, 0.145, 0.645, sw * 0.35);
    S(15, -0.15, 0.49, 0.02 - sw * 0.6); S(16, 0.15, 0.49, 0.02 + sw * 0.6);
    S(17, -0.16, 0.45, 0.03 - sw * 0.6); S(18, 0.16, 0.45, 0.03 + sw * 0.6);
    S(19, -0.15, 0.44, 0.04 - sw * 0.6); S(20, 0.15, 0.44, 0.04 + sw * 0.6);
    S(21, -0.135, 0.46, 0.04 - sw * 0.6); S(22, 0.135, 0.46, 0.04 + sw * 0.6);
  }
  S(23, -0.085, 0.52, 0); S(24, 0.085, 0.52, 0);
  S(25, -0.085, 0.285 + lL, sw * 0.5); S(26, 0.085, 0.285 + lR, -sw * 0.5);
  S(27, -0.085, 0.045 + lL, sw); S(28, 0.085, 0.045 + lR, -sw);
  S(29, -0.085, 0.025 + lL, sw - 0.035); S(30, 0.085, 0.025 + lR, -sw - 0.035);
  S(31, -0.085, 0.012 + lL, sw + 0.075); S(32, 0.085, 0.012 + lR, -sw + 0.075);
  return J;
}

const SPEED = { crawl: 0.42, walk: 1.3, stand: 0, reach: 0, sit: 0, lying: 0 };
const STRIDE = { crawl: 0.32, walk: 1.25 };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

class Actor {
  constructor(id, H) { Object.assign(this, { id, H, x: 0, z: 0, face: 0, targetFace: null, pose: 'stand', prevPose: 'stand', blend: 1, gait: 0, visible: false, queue: [], step: null, stepT: 0, lift: 0, liftTo: 0, carrier: null }); }
  setQueue(steps) { this.queue = steps.map(s => ({ ...s })); this._next(); }
  _next() {
    for (;;) {
      this.step = this.queue.shift() || null; this.stepT = 0;
      const s = this.step;
      if (!s) return;
      if (s.show) { this.x = s.show[0]; this.z = s.show[1]; this.visible = true; }
      if (s.hide) this.visible = false;
      if (s.pose && s.pose !== this.pose) { this.prevPose = this.pose; this.pose = s.pose; this.blend = 0; }
      if (s.face) { this.targetFace = Math.atan2(s.face[0], s.face[1]); if (s.show) this.face = this.targetFace; }
      // `lift`: metres above the floor (a chair seat, an adult's arms); `carry`: the actor who holds this one.
      if (s.lift != null) this.liftTo = s.lift;
      if (s.carry !== undefined) this.carrier = s.carry;
      if (s.to || s.wait != null) return;
    }
  }
  update(dt) {
    this.blend = Math.min(1, this.blend + dt / 0.45);
    const dl = this.liftTo - this.lift, ml = dt * 1.2;
    this.lift += Math.abs(dl) <= ml ? dl : Math.sign(dl) * ml;
    if (this.targetFace != null) {
      const d = wrap(this.targetFace - this.face), m = dt * 4.5;
      this.face += Math.abs(d) <= m ? d : Math.sign(d) * m;
    }
    const s = this.step;
    if (!s) return;
    this.stepT += dt;
    if (s.to) {
      const dx = s.to[0] - this.x, dz = s.to[1] - this.z, d = Math.hypot(dx, dz);
      const len = (s.speed || SPEED[this.pose] || 0.4) * dt;
      if (d <= len || d < 1e-3) { this.x = s.to[0]; this.z = s.to[1]; this._next(); }
      else { this.x += dx / d * len; this.z += dz / d * len; this.targetFace = Math.atan2(dx, dz); this.gait += len; }
    } else if (s.wait != null && this.stepT >= s.wait) this._next();
  }
}

export class Sim {
  constructor() {
    this.aspect = ASPECT; this.cam = CAM; this.proj = projector(CAM, ASPECT);
    this.reset();
  }

  reset() {
    this.t = 0; this.phaseIdx = -1; this.phaseT = 0; this.flags = {}; this.ackDone = false; this.done = false;
    this.actors = { child: new Actor('child', 0.85), mum: new Actor('mum', 1.62) };
  }

  start(hooks) { this._enter(0, hooks); }

  zones() {
    return BOXES.map(b => {
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (const X of b.X) for (const Y of b.Y) for (const Z of b.Z) {
        const p = this.proj(X, Y, Z);
        x0 = Math.min(x0, p.u); x1 = Math.max(x1, p.u); y0 = Math.min(y0, p.v); y1 = Math.max(y1, p.v);
      }
      const z = { id: b.id, kind: b.kind, x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(1, x1), y1: Math.min(1, y1) };
      if (b.label) z.label = b.label;
      return z;
    });
  }

  sheetPoints() { return SHEET.map(([x, z]) => { const p = this.proj(x, 0, z); return { u: p.u, v: p.v }; }); }

  notify(type, kind) { this.flags[`${type}:${kind}`] = true; }

  progress() {
    if (this.phaseIdx < 0) return 0;
    const before = EXPECT.slice(0, this.phaseIdx).reduce((a, b) => a + b, 0);
    return Math.min(1, (before + Math.min(this.phaseT, EXPECT[this.phaseIdx])) / SIM_LENGTH);
  }

  tick(dt, hooks) {
    if (this.done || this.phaseIdx < 0) return;
    this.t += dt; this.phaseT += dt;
    for (const a of Object.values(this.actors)) a.update(dt);
    // A carried actor rides in front of the carrier's chest.
    for (const a of Object.values(this.actors)) {
      const c = a.carrier && this.actors[a.carrier];
      if (c) { a.x = c.x + Math.sin(c.face) * 0.16; a.z = c.z + Math.cos(c.face) * 0.16; a.face = c.face; a.targetFace = null; }
    }
    const ph = PHASES[this.phaseIdx];
    if (ph.ack && !this.ackDone && this.phaseT >= ph.ack.at) { this.ackDone = true; hooks.ack?.(ph.ack.by); }
    const flagged = ph.until && this.flags[ph.until];
    const timeUp = this.phaseT >= (ph.dur ?? ph.max ?? 10);
    if (flagged || timeUp) this._enter(this.phaseIdx + 1, hooks);
  }

  _enter(i, hooks) {
    if (i >= PHASES.length) { this.done = true; hooks?.end?.(); return; }
    this.phaseIdx = i; this.phaseT = 0; this.ackDone = false; this.flags = {};
    const ph = PHASES[i];
    for (const [id, a] of Object.entries(this.actors)) if (ph[id]) a.setQueue(ph[id]);
    hooks?.caption?.(ph.cap, ph.id);
  }

  // Projected joints of one actor: {u, v, d} per landmark (d = depth), or null behind the camera.
  _points(a) {
    const ph = a.gait / (STRIDE[a.pose] || 1) * Math.PI * 2;
    const k = a.blend * a.blend * (3 - 2 * a.blend);
    const J1 = joints(a.pose, ph), J0 = k < 1 ? joints(a.prevPose, ph) : null;
    const c = Math.cos(a.face), s = Math.sin(a.face), H = a.H, out = [];
    for (let i = 0; i < 33; i++) {
      let [lx, ly, lz] = J1[i];
      if (J0) { lx = J0[i][0] + (lx - J0[i][0]) * k; ly = J0[i][1] + (ly - J0[i][1]) * k; lz = J0[i][2] + (lz - J0[i][2]) * k; }
      const p = this.proj(a.x + (lx * c + lz * s) * H, ly * H + a.lift, a.z + (-lx * s + lz * c) * H);
      out.push(p ? { u: p.u, v: p.v, d: p.depth } : null);
    }
    return out;
  }

  // 3D landmarks as the pose model reports them: metres in the camera's frame (x right, y down, z away), centred
  // on the hips.
  _world(a) {
    const ph = a.gait / (STRIDE[a.pose] || 1) * Math.PI * 2;
    const k = a.blend * a.blend * (3 - 2 * a.blend);
    const J1 = joints(a.pose, ph), J0 = k < 1 ? joints(a.prevPose, ph) : null;
    const c = Math.cos(a.face), s = Math.sin(a.face), H = a.H;
    const t = this.cam.tiltDeg * Math.PI / 180, ct = Math.cos(t), st = Math.sin(t), out = [];
    for (let i = 0; i < 33; i++) {
      let [lx, ly, lz] = J1[i];
      if (J0) { lx = J0[i][0] + (lx - J0[i][0]) * k; ly = J0[i][1] + (ly - J0[i][1]) * k; lz = J0[i][2] + (lz - J0[i][2]) * k; }
      const X = (lx * c + lz * s) * H, Y = ly * H, Z = (-lx * s + lz * c) * H;
      out.push({ x: X, y: -(Y * ct + Z * st), z: -Y * st + Z * ct });
    }
    const hx = (out[23].x + out[24].x) / 2, hy = (out[23].y + out[24].y) / 2, hz = (out[23].z + out[24].z) / 2;
    return out.map(p => ({ x: p.x - hx + (Math.random() - 0.5) * 0.01, y: p.y - hy + (Math.random() - 0.5) * 0.01, z: p.z - hz + (Math.random() - 0.5) * 0.01 }));
  }

  // 33 landmarks per visible person, like the camera path, with a little detector-like jitter, and the 3D landmarks
  // as `world`.
  landmarks() {
    const out = [];
    for (const a of Object.values(this.actors)) {
      if (!a.visible) continue;
      const lm = []; let inside = 0;
      for (const p of this._points(a)) {
        if (!p) { lm.push({ x: 0, y: 0, z: 0, visibility: 0 }); continue; }
        const u = p.u + (Math.random() - 0.5) * 0.003, v = p.v + (Math.random() - 0.5) * 0.003;
        const vis = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? 0.98 : 0;
        if (vis) inside++;
        lm.push({ x: u, y: v, z: 0, visibility: vis });
      }
      lm.world = this._world(a);
      if (inside >= 8) out.push(lm);
    }
    return out;
  }

  // The people as the camera would see them, drawn every display frame. The pose overlay on top
  // only updates when the compute governor lets a frame through.
  drawActors(ctx, vp) {
    const f = (this.aspect / 2) / Math.tan(this.cam.hfovDeg * Math.PI / 360);
    const list = Object.values(this.actors).filter(a => a.visible).map(a => ({ a, pts: this._points(a), d: this.proj(a.x, 0, a.z)?.depth || 1 }));
    list.sort((p, q) => q.d - p.d);
    ctx.save();
    ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const { a, pts, d } of list) {
      const child = a.id === 'child';
      const px = w => Math.max(1.5, w * a.H * f / d * vp.h);
      const P = i => (pts[i] ? [vp.x + pts[i].u * vp.w, vp.y + pts[i].v * vp.h] : null);
      const seg = (ids, w, col) => {
        const q = ids.map(P);
        if (q.some(p => !p)) return;
        ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.strokeStyle = col; ctx.lineWidth = px(w); ctx.stroke();
      };
      // Contact shadow.
      const sh = this.proj(a.x, 0, a.z);
      if (sh) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath();
        ctx.ellipse(vp.x + sh.u * vp.w, vp.y + sh.v * vp.h, px(0.2), px(0.2) * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      }
      const skin = child ? '#9c8a63' : '#6b7686', cloth = child ? '#7d6c49' : '#46536a', legs = child ? '#6c5d3f' : '#394456';
      seg([23, 25, 27, 31], 0.075, legs); seg([24, 26, 28, 32], 0.075, legs);
      const t = [11, 12, 24, 23].map(P);
      if (t.every(Boolean)) {
        ctx.beginPath(); t.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
        ctx.fillStyle = cloth; ctx.fill(); ctx.strokeStyle = cloth; ctx.lineWidth = px(0.08); ctx.stroke();
      }
      seg([11, 13, 15], 0.052, cloth); seg([12, 14, 16], 0.052, cloth);
      seg([15, 19], 0.045, skin); seg([16, 20], 0.045, skin);
      const head = [7, 8].map(P), n = P(0);
      if (head.every(Boolean) && n) {
        const cx = (head[0][0] + head[1][0] + n[0]) / 3, cy = (head[0][1] + head[1][1] + n[1]) / 3;
        ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(cx, cy, px(child ? 0.085 : 0.068), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  drawRoom(ctx, vp) {
    const P = (X, Y, Z) => { const p = this.proj(X, Y, Z); return p ? [vp.x + p.u * vp.w, vp.y + p.v * vp.h] : null; };
    const poly = (pts, fill, stroke, lw = 1) => {
      if (pts.some(p => !p)) return;
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    };
    const line = (a, b, col, lw = 1) => { if (!a || !b) return; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); };
    const circle = (cx, cy, cz, r, fill, stroke) => { const pts = []; for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; pts.push(P(cx + r * Math.cos(a), cy, cz + r * Math.sin(a))); } poly(pts, fill, stroke); };
    const box = (X, Y, Z, side, top, edge) => {
      const [x0, x1] = X, [y0, y1] = Y, [z0, z1] = Z;
      poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], top, edge);
      poly([P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], side, edge);
      if (x1 < 0) poly([P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0)], side, edge);
      else poly([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], side, edge);
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
    ctx.fillStyle = '#0E0F11'; ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
    poly([P(-3, 0, 6.3), P(3, 0, 6.3), P(3, 2.7, 6.3), P(-3, 2.7, 6.3)], '#16181B');
    poly([P(-3, 0, 0.9), P(-3, 0, 6.3), P(-3, 2.7, 6.3), P(-3, 2.7, 0.9)], '#131518');
    poly([P(3, 0, 0.9), P(3, 0, 6.3), P(3, 2.7, 6.3), P(3, 2.7, 0.9)], '#131518');
    const g = ctx.createLinearGradient(0, vp.y + vp.h * 0.3, 0, vp.y + vp.h);
    g.addColorStop(0, '#1B1D21'); g.addColorStop(1, '#101214');
    poly([P(-3, 0, 0.9), P(3, 0, 0.9), P(3, 0, 6.3), P(-3, 0, 6.3)], g);
    for (let X = -3; X <= 3.001; X += 0.5) line(P(X, 0, 0.9), P(X, 0, 6.3), 'rgba(163,170,178,0.09)');
    for (let Z = 1; Z <= 6.301; Z += 0.5) line(P(-3, 0, Z), P(3, 0, Z), 'rgba(163,170,178,0.09)');
    // Balcony door: glass with a railing beyond.
    poly([P(-2.3, 0, 6.29), P(-1.2, 0, 6.29), P(-1.2, 2.1, 6.29), P(-2.3, 2.1, 6.29)], 'rgba(163,170,178,0.12)', 'rgba(163,170,178,0.55)', 1.5);
    for (let k = 1; k < 6; k++) { const X = -2.3 + k * 0.183; line(P(X, 0, 6.29), P(X, 0.95, 6.29), 'rgba(148,163,184,0.35)'); }
    line(P(-2.3, 0.95, 6.29), P(-1.2, 0.95, 6.29), 'rgba(148,163,184,0.5)', 1.5);
    // Kitchen counter with two burners.
    box([1.5, 2.6], [0, 0.95], [3.1, 4.1], '#26292D', '#303338', 'rgba(163,170,178,0.45)');
    circle(1.8, 0.951, 3.45, 0.13, '#1A1C1F', 'rgba(163,170,178,0.6)');
    circle(2.3, 0.951, 3.45, 0.13, '#1A1C1F', 'rgba(163,170,178,0.6)');
    // Water bucket.
    box([-1.45, -1.05], [0, 0.4], [2.2, 2.6], '#2A2E33', '#353A40', 'rgba(163,170,178,0.5)');
    circle(-1.25, 0.401, 2.4, 0.17, 'rgba(163,170,178,0.35)');
    // A4 sheet used to measure the floor.
    poly(SHEET.map(([x, z]) => P(x, 0.002, z)), 'rgba(236,238,240,0.85)');
    ctx.restore();
  }
}
