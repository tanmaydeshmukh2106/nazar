// Walk calibration. The phone's tilt and roll come from gravity; a person of known height walking across the room
// fixes the two numbers left, the camera's height above the floor and its field of view. Pure: no DOM.
// Image points are u, v in 0..1 (v down). Image errors are in image heights. Lengths are metres.
// Camera model: the floor projector in floor.js (X right, Y up, Z forward; tilt about X, then roll about the
// optical axis, which turns the image counter-clockwise by the roll angle).

const DEG = Math.PI / 180;

// Heights of pose landmarks above the floor as a fraction of standing height. Shoulders, eyes and ankles after
// Drillis and Contini as tabulated in Winter, Biomechanics and Motor Control of Human Movement; heel and toe are
// landmark centres just above the floor.
export const BODY = { shoulder: 0.818, eye: 0.936, ear: 0.93, ankle: 0.039, heel: 0.02, toe: 0.01 };

export const LIMITS = { fov: [45, 125], height: [0.3, 3.0] };
const DELTA = 0.01;          // Huber loss knee: 1 % of the image height
const PENALTY = 0.002;       // a point that cannot be placed counts like a 20 % miss

export function makeCamera({ heightM, hfovDeg, tiltDeg, rollDeg = 0 }, aspect) {
  const f = (aspect / 2) / Math.tan(hfovDeg * DEG / 2);
  const st = Math.sin(tiltDeg * DEG), ct = Math.cos(tiltDeg * DEG);
  const sr = Math.sin(rollDeg * DEG), cr = Math.cos(rollDeg * DEG);
  const h = heightM, a2 = aspect / 2;
  return {
    f,
    project(X, Y, Z) {
      const ry = Y - h, yc = ry * ct + Z * st, zc = -ry * st + Z * ct;
      if (zc <= 0.05) return null;
      const xn = X / zc, yn = yc / zc;
      return { u: (a2 + f * (xn * cr - yn * sr)) / aspect, v: 0.5 - f * (xn * sr + yn * cr) };
    },
    // Where the ray through an image point meets the horizontal plane at height y0 (below the camera).
    toPlane(u, v, y0 = 0) {
      const xr = (u * aspect - a2) / f, yr = (0.5 - v) / f;
      const x = xr * cr + yr * sr, y = -xr * sr + yr * cr;
      const dy = y * ct - st;
      if (dy > -1e-6 || y0 >= h) return null;
      const s = (y0 - h) / dy;
      return { x: s * x, z: s * (y * st + ct) };
    },
  };
}

const mid = (a, b) => ({ u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 });

// One frame of a person walking, from 33 pose landmarks ({x, y, visibility}). Returns the floor contacts (each foot:
// heel, else ankle), shoulders and head (eyes, else ears) with their body heights, or a reason it cannot be used.
export function observe(lm, { rollDeg = 0, aspect, minVis = 0.6, margin = 0.075 } = {}) {
  if (!lm || lm.length < 33) return { why: 'none' };
  const P = i => ({ u: lm[i].x, v: lm[i].y, ok: (lm[i].visibility ?? 1) > minVis });
  // Each foot is the mean of its ankle, heel and toe, the point the tracker uses too: in walking it sits close
  // under the body, where the heel alone is a hand's width behind.
  const feet = [];
  for (const ids of [[27, 29, 31], [28, 30, 32]]) {
    const seen = ids.map(i => ({ ...P(i), k: i < 29 ? BODY.ankle : i < 31 ? BODY.heel : BODY.toe })).filter(p => p.ok);
    if (!seen.length) continue;
    const n = seen.length;
    feet.push({ u: seen.reduce((a, p) => a + p.u, 0) / n, v: seen.reduce((a, p) => a + p.v, 0) / n, k: seen.reduce((a, p) => a + p.k, 0) / n });
  }
  if (!feet.length) return { why: 'feet' };
  if (feet.some(f => f.v > 0.985)) return { why: 'cut' };
  if (feet.some(f => f.u < margin || f.u > 1 - margin)) return { why: 'side' };
  const ls = P(11), rs = P(12), lh = P(23), rh = P(24);
  if (!ls.ok || !rs.ok || !lh.ok || !rh.ok) return { why: 'body' };
  const sh = mid(ls, rs), hip = mid(lh, rh);
  let head = null;
  const le = P(2), re = P(5), lr = P(7), rr = P(8);
  if (le.ok && re.ok) head = { ...mid(le, re), k: BODY.eye };
  else if (lr.ok && rr.ok) head = { ...mid(lr, rr), k: BODY.ear };
  // Upright: hips to shoulders within 35 degrees of the image vertical once the roll is taken out (perspective
  // leans a standing person by up to about 30 degrees at the sides of a wide view), and feet below the hips.
  const r = rollDeg * DEG, c = Math.cos(r), s = Math.sin(r);
  const up = (a, b) => { const dx = (b.u - a.u) * aspect, dy = a.v - b.v; return { x: dx * c + dy * s, y: -dx * s + dy * c }; };
  const torso = up(hip, sh);
  if (torso.y <= 0 || Math.atan2(Math.abs(torso.x), torso.y) > 35 * DEG) return { why: 'upright' };
  const foot = feet.length === 2 ? mid(feet[0], feet[1]) : feet[0];
  const legs = up(foot, hip);
  if (legs.y < 0.8 * Math.hypot(torso.x, torso.y)) return { why: 'upright' };
  // Knees well above the feet (a crawler's knees are on the floor). Crawling straight away from the phone can
  // still look upright near the phone; the solver's second pass drops those frames as misfits.
  const lk = P(25), rk = P(26);
  if (lk.ok && rk.ok && up(foot, mid(lk, rk)).y < 0.38 * legs.y) return { why: 'upright' };
  const top = head || sh;
  if (top.v < 0.01) return { why: 'cut' };
  const pts = [{ u: sh.u, v: sh.v, k: BODY.shoulder }];
  if (head) pts.push({ u: head.u, v: head.v, k: head.k });
  const size = Math.hypot((top.u - foot.u) * aspect, top.v - foot.v);
  return { feet, pts, foot, size };
}

// Sum of Huber losses of every shoulder and head point for one camera; stops early past `cap`.
function loss(obs, hM, fovDeg, tiltDeg, rollDeg, H, aspect, cap = Infinity) {
  const f = (aspect / 2) / Math.tan(fovDeg * DEG / 2), a2 = aspect / 2;
  const st = Math.sin(tiltDeg * DEG), ct = Math.cos(tiltDeg * DEG);
  const sr = Math.sin(rollDeg * DEG), cr = Math.cos(rollDeg * DEG);
  let L = 0;
  for (const o of obs) {
    let X = 0, Z = 0, n = 0;
    for (const p of o.feet) {
      const xr = (p.u * aspect - a2) / f, yr = (0.5 - p.v) / f;
      const x = xr * cr + yr * sr, y = -xr * sr + yr * cr;
      const dy = y * ct - st;
      if (dy > -1e-6) { n = 0; break; }
      const s = (p.k * H - hM) / dy;
      if (s <= 0) { n = 0; break; }
      X += s * x; Z += s * (y * st + ct); n++;
    }
    if (!n) { L += PENALTY * o.pts.length; }
    else {
      X /= n; Z /= n;
      for (const p of o.pts) {
        const ry = p.k * H - hM, yc = ry * ct + Z * st, zc = -ry * st + Z * ct;
        if (zc <= 0.05) { L += PENALTY; continue; }
        const xn = X / zc, yn = yc / zc;
        const du = a2 + f * (xn * cr - yn * sr) - p.u * aspect, dv = 0.5 - f * (xn * sr + yn * cr) - p.v;
        const r = Math.sqrt(du * du + dv * dv);
        L += r <= DELTA ? r * r / 2 : DELTA * (r - DELTA / 2);
      }
    }
    if (L > cap) return L;
  }
  return L;
}

// Up to `max` frames spread evenly from the nearest (largest in the image) to the farthest.
export function pickFrames(obs, max = 80) {
  const s = obs.filter(o => o && o.pts).slice().sort((a, b) => b.size - a.size);
  if (s.length <= max) return s;
  return Array.from({ length: max }, (_, i) => s[Math.round(i * (s.length - 1) / (max - 1))]);
}

function grid(obs, H, tiltDeg, rollDeg, aspect, fovs, heights, best) {
  for (const fov of fovs) {
    for (const h of heights) {
      const L = loss(obs, h, fov, tiltDeg, rollDeg, H, aspect, best ? best.L : Infinity);
      if (!best || L < best.L) best = { L, h, fov, roll: rollDeg };
    }
  }
  return best;
}
const range = (a, b, step) => { const n = Math.round((b - a) / step), out = []; for (let i = 0; i <= n; i++) out.push(a + i * step); return out; };

// Finds camera height and field of view. `obs` are results of observe() with feet. Returns
// { ok, cam: { heightM, hfovDeg, tiltDeg, rollDeg, aspect }, quality } or { ok: false, why }.
export function solveWalk(obs, { statureM, tiltDeg, rollDeg = 0, aspect, unsure = false, maxFrames = 80 } = {}) {
  const use = pickFrames(obs, maxFrames);
  if (use.length < 12) return { ok: false, why: 'few' };
  const H = statureM;
  const [f0, f1] = LIMITS.fov, [h0, h1] = LIMITS.height;
  let best = null;
  // Phones disagree on axis signs, so the opposite roll is tried too and the better fit kept.
  for (const r of Math.abs(rollDeg) > 0.5 ? [rollDeg, -rollDeg] : [rollDeg]) {
    best = grid(use, H, tiltDeg, r, aspect, range(f0, f1, 1), range(h0, h1, 0.02), best);
  }
  best = refine(use, H, tiltDeg, aspect, best);
  // Second pass: drop frames that do not fit a standing person of this height (a crawler, a bad detection),
  // then solve again from the start.
  let cam = { heightM: best.h, hfovDeg: best.fov, tiltDeg, rollDeg: best.roll, aspect };
  const miss = use.map(o => frameMiss(o, cam, H));
  const med = [...miss].sort((a, b) => a - b)[Math.floor(miss.length / 2)];
  const keep = use.filter((o, i) => miss[i] <= Math.max(0.03, 3 * med));
  if (keep.length >= 12 && keep.length < use.length) {
    let b2 = null;
    for (const r of Math.abs(rollDeg) > 0.5 ? [rollDeg, -rollDeg] : [rollDeg]) {
      b2 = grid(keep, H, tiltDeg, r, aspect, range(f0, f1, 1), range(h0, h1, 0.02), b2);
    }
    best = refine(keep, H, tiltDeg, aspect, b2);
    cam = { heightM: best.h, hfovDeg: best.fov, tiltDeg, rollDeg: best.roll, aspect };
    return { ok: true, cam, quality: quality(keep, cam, H, { unsure, total: obs.length, dropped: use.length - keep.length }) };
  }
  return { ok: true, cam, quality: quality(use, cam, H, { unsure, total: obs.length }) };
}

function refine(use, H, tiltDeg, aspect, best) {
  const [f0, f1] = LIMITS.fov, [h0, h1] = LIMITS.height;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  for (const [df, dh] of [[0.1, 0.002], [0.01, 0.0002]]) {
    const fovs = range(clamp(best.fov - 10 * df, f0, f1), clamp(best.fov + 10 * df, f0, f1), df);
    const hs = range(clamp(best.h - 10 * dh, h0, h1), clamp(best.h + 10 * dh, h0, h1), dh);
    best = grid(use, H, tiltDeg, best.roll, aspect, fovs, hs, best);
  }
  return best;
}

// The largest miss among a frame's body points for one camera (Infinity when the feet do not meet the floor).
function frameMiss(o, cam, H) {
  const C = makeCamera(cam, cam.aspect);
  const fl = o.feet.map(p => C.toPlane(p.u, p.v, p.k * H));
  if (fl.some(p => !p)) return Infinity;
  const X = fl.reduce((s, p) => s + p.x, 0) / fl.length, Z = fl.reduce((s, p) => s + p.z, 0) / fl.length;
  let m = 0;
  for (const p of o.pts) {
    const q = C.project(X, p.k * H, Z);
    m = Math.max(m, q ? Math.hypot((q.u - p.u) * cam.aspect, q.v - p.v) : Infinity);
  }
  return m;
}

// Median miss of the body points, and where the walk went on the floor.
export function quality(use, cam, H, { unsure = false, total = use.length, dropped = 0 } = {}) {
  const C = makeCamera(cam, cam.aspect), misses = [], dist = [];
  for (const o of use) {
    const fl = o.feet.map(p => C.toPlane(p.u, p.v, p.k * H));
    if (fl.some(p => !p)) continue;
    const X = fl.reduce((s, p) => s + p.x, 0) / fl.length, Z = fl.reduce((s, p) => s + p.z, 0) / fl.length;
    dist.push(Math.hypot(X, Z));
    for (const p of o.pts) {
      const q = C.project(X, p.k * H, Z);
      if (q) misses.push(Math.hypot((q.u - p.u) * cam.aspect, q.v - p.v));
    }
  }
  misses.sort((a, b) => a - b);
  const medianPct = misses.length ? 100 * misses[Math.floor(misses.length / 2)] : Infinity;
  const nearM = dist.length ? Math.min(...dist) : 0, farM = dist.length ? Math.max(...dist) : 0, spanM = farM - nearM;
  const edge = cam.heightM <= LIMITS.height[0] + 0.01 || cam.heightM >= LIMITS.height[1] - 0.01 ||
    cam.hfovDeg <= LIMITS.fov[0] + 0.5 || cam.hfovDeg >= LIMITS.fov[1] - 0.5;
  let level = medianPct < 1.2 && spanM >= 1.5 ? 'good' : medianPct < 2.5 && spanM >= 1 ? 'ok' : 'poor';
  if (edge || use.length < 20) level = 'poor';
  if (unsure && level === 'good') level = 'ok';
  return { level, medianPct, nearM, farM, spanM, frames: use.length, seen: total, dropped, edge };
}

// The sentence shown after a walk.
export function describe(cam, q) {
  return `The phone is ${cam.heightM.toFixed(1)} m high and tilted ${Math.round(cam.tiltDeg)}° down. The far end of your walk was ${q.farM.toFixed(1)} m away.`;
}
