// Floor map: image (u, v in 0..1) <-> floor plane in metres, through a homography.
// Calibrated from an A4 sheet on the floor, from a camera measured by walking (src/calib/walk.js), or from an
// assumed camera pose when not calibrated.

export const A4 = { w: 0.210, l: 0.297 };

export function solveHomography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error('degenerate points');
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) throw new Error('singular');
  const D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
  const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d;
  return [A / det, D / det, G / det, B / det, E / det, H / det, C / det, F / det, I / det];
}

function apply(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return { a: (H[0] * x + H[1] * y + H[2]) / w, b: (H[3] * x + H[4] * y + H[5]) / w, w };
}

// Pinhole camera looking down at the floor. Returns (X, Y, Z) metres -> {u, v}.
// Roll turns the image counter-clockwise by the roll angle (the phone turned clockwise), as in sensors.js.
export function projector({ heightM, tiltDeg, hfovDeg, rollDeg = 0 }, aspect) {
  const th = tiltDeg * Math.PI / 180, ro = rollDeg * Math.PI / 180;
  const f = (aspect / 2) / Math.tan(hfovDeg * Math.PI / 360);
  const s = Math.sin(th), c = Math.cos(th), sr = Math.sin(ro), cr = Math.cos(ro);
  return (X, Y, Z) => {
    const ry = Y - heightM;
    const yc = ry * c + Z * s, zc = -ry * s + Z * c;
    if (zc <= 0.05) return null;
    const xn = X / zc, yn = yc / zc;
    return { u: (aspect / 2 + f * (xn * cr - yn * sr)) / aspect, v: 0.5 - f * (xn * sr + yn * cr), depth: zc };
  };
}

function convex(pts) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % 4], [x3, y3] = pts[(i + 2) % 4];
    const cr = (x2 - x1) * (y3 - y2) - (y2 - y1) * (x3 - x2);
    if (Math.abs(cr) < 1e-7) return false;
    const s = Math.sign(cr);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

export class Floor {
  constructor() {
    this.mode = 'none'; this.H = null; this.Hi = null; this.sign = 1; this.signI = 1;
    this.sheet = null; this.cam = null; this.aspect = 16 / 9;
  }
  get ready() { return !!this.H; }

  setAssumed(cam, aspect) { this.setCamera(cam, aspect, 'assumed'); }

  // A known camera (height, tilt, roll, field of view): the homography through four projected floor points is exact.
  setCamera(cam, aspect, mode = 'walk') {
    const proj = projector(cam, aspect);
    const fl = [[-1, 2.5], [1, 2.5], [1, 4.5], [-1, 4.5]];
    const img = fl.map(([x, z]) => { const p = proj(x, 0, z); return p ? [p.u, p.v] : null; });
    if (img.some(p => !p)) throw new Error('floor not in front of the camera');
    this.aspect = aspect;
    this._set(img, fl);
    this.mode = mode; this.cam = cam; this.sheet = null;
  }

  // points: four {u, v} taps on the corners of an A4 sheet, long side pointing away from the phone.
  setSheet(points, aspect) {
    if (!points || points.length !== 4) return { ok: false, error: 'Tap all four corners of the sheet.' };
    const pts = points.map(p => ({ u: p.u, v: p.v })).sort((a, b) => b.v - a.v);
    const near = pts.slice(0, 2).sort((a, b) => a.u - b.u);
    const far = pts.slice(2).sort((a, b) => a.u - b.u);
    const img = [[near[0].u, near[0].v], [near[1].u, near[1].v], [far[1].u, far[1].v], [far[0].u, far[0].v]];
    if (!convex(img)) return { ok: false, error: 'Those corners do not make a sheet shape. Tap them again.' };
    const fl = [[0, 0], [A4.w, 0], [A4.w, A4.l], [0, A4.l]];
    const backup = { H: this.H, Hi: this.Hi, sign: this.sign, signI: this.signI, mode: this.mode, sheet: this.sheet, aspect: this.aspect };
    try { this.aspect = aspect; this._set(img, fl); }
    catch { Object.assign(this, backup); return { ok: false, error: 'Could not measure the floor from those corners.' }; }
    const nearest = this.toFloor(0.5, 0.99);
    if (!nearest || nearest.z > 0.3 || nearest.z < -12) {
      Object.assign(this, backup);
      return { ok: false, error: 'The floor did not come out right. Lay the sheet flat, long side pointing away, and tap again.' };
    }
    this.mode = 'sheet'; this.sheet = { img, fl };
    return { ok: true };
  }

  _set(img, fl) {
    const H = solveHomography(img, fl), Hi = invert3(H);
    const ci = img.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]);
    const cf = fl.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]);
    this.sign = Math.sign(apply(H, ci[0], ci[1]).w) || 1;
    this.signI = Math.sign(apply(Hi, cf[0], cf[1]).w) || 1;
    this.H = H; this.Hi = Hi;
  }

  toFloor(u, v) {
    if (!this.H) return null;
    const r = apply(this.H, u, v);
    if (Math.sign(r.w) !== this.sign || !isFinite(r.a) || !isFinite(r.b)) return null;
    if (Math.abs(r.a) > 60 || Math.abs(r.b) > 60) return null;
    return { x: r.a, z: r.b };
  }

  toImage(x, z) {
    if (!this.Hi) return null;
    const r = apply(this.Hi, x, z);
    if (Math.sign(r.w) !== this.signI || !isFinite(r.a) || !isFinite(r.b)) return null;
    return { u: r.a, v: r.b };
  }

  // The image point on the floor straight below an image point that is heightM above the floor. Needs the camera
  // model (walk or assumed; not the A4 sheet): the ray through (u, v) meets the floor at P, and the point heightM up
  // on the same ray lies at (H - h) / H of the way from the camera to P.
  below(u, v, heightM) {
    const Hc = this.cam?.heightM;
    if (!Hc || heightM >= Hc) return null;
    const P = this.toFloor(u, v);
    if (!P) return null;
    const k = (Hc - Math.max(0, heightM)) / Hc;
    return this.toImage(P.x * k, P.z * k);
  }

  // Image-height units per metre, measured sideways at a floor point.
  scaleAt(x, z) {
    const a = this.toImage(x - 0.25, z), b = this.toImage(x + 0.25, z);
    if (!a || !b) return null;
    return Math.hypot((b.u - a.u) * this.aspect, b.v - a.v) / 0.5;
  }
}

// A first guess at the floor line of a thing that is usually aboveM above the floor (FEATURES A4): straight below its
// box when the camera model is known, else half the box height below it. At least minW wide (a socket is tiny), so
// both ends can be dragged. The parent drags it into place.
export function floorLineGuess(floor, box, aboveM, minW = 0.08) {
  const c = x => Math.min(1, Math.max(0, x));
  let a = floor?.below?.(box.x0, box.y1, aboveM), b = floor?.below?.(box.x1, box.y1, aboveM);
  if (!(a && b && a.v >= box.y1 - 1e-3 && b.v >= box.y1 - 1e-3)) {
    const v = box.y1 + (aboveM > 0 ? 0.5 * (box.y1 - box.y0) : 0);
    a = { u: box.x0, v }; b = { u: box.x1, v };
  }
  if (b.u - a.u < minW) {
    const m = Math.min(1 - minW / 2, Math.max(minW / 2, (a.u + b.u) / 2));
    a = { u: m - minW / 2, v: a.v }; b = { u: m + minW / 2, v: b.v };
  }
  return { x0: c(a.u), y0: c(a.v), x1: c(b.u), y1: c(b.v) };
}
