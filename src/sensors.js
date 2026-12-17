// Phone sensors: gravity (tilt and roll of the camera), steadiness, motion spikes, battery and wake lock.
// The maths at the top is pure and tested in Node; the Sensors class below wraps the browser APIs.

const DEG = 180 / Math.PI;
export const G0 = 9.80665;

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = v => Math.hypot(v[0], v[1], v[2]);
export function normalize(v) { const n = norm(v); return n > 1e-9 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0]; }
export function angleDeg(a, b) {
  const c = dot(normalize(a), normalize(b));
  return Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
}
export function meanVec(list) {
  const m = [0, 0, 0];
  for (const v of list) { m[0] += v[0]; m[1] += v[1]; m[2] += v[2]; }
  const n = list.length || 1;
  return [m[0] / n, m[1] / n, m[2] / n];
}

// Screen orientation angle (0, 90, 180, 270) from any number.
export function normAngle(a) {
  const n = Math.round((Number(a) || 0) / 90) * 90;
  return ((n % 360) + 360) % 360;
}

// Device axes: x right, y up, z out of the screen (portrait). Chrome hands the page camera frames already turned
// to match the screen, so the image's right and up are these device axes for each screen angle.
// The back camera looks along -z whatever the angle.
const AXES = {
  0: { right: [1, 0, 0], up: [0, 1, 0] },
  90: { right: [0, -1, 0], up: [1, 0, 0] },
  180: { right: [-1, 0, 0], up: [0, -1, 0] },
  270: { right: [0, 1, 0], up: [-1, 0, 0] },
};
export function imageAxes(angle) { return AXES[normAngle(angle)]; }

// Camera pose from the "up" vector, which is what accelerationIncludingGravity measures when the phone is still.
// tiltDeg: how far the back camera looks below the horizon (positive = down).
// rollDeg: the image is the level camera's image turned counter-clockwise by this angle, so a horizontal line
// in the room appears turned counter-clockwise by rollDeg. Turning the phone clockwise gives a positive roll.
export function tiltRoll(up, angle = 0) {
  const a = normalize(up), { right, up: u } = imageAxes(angle);
  const tiltDeg = Math.asin(Math.max(-1, Math.min(1, a[2]))) * DEG;
  const rollDeg = Math.atan2(-dot(a, right), dot(a, u)) * DEG;
  return { tiltDeg, rollDeg };
}

// The inverse, for tests and the demo room: the up vector a phone in this pose would measure.
export function upFromPose(tiltDeg, rollDeg, angle = 0) {
  const t = tiltDeg / DEG, r = rollDeg / DEG, { right, up } = imageAxes(angle);
  const cR = -Math.sin(r) * Math.cos(t), cU = Math.cos(r) * Math.cos(t), cZ = Math.sin(t);
  return [0, 1, 2].map(i => cR * right[i] + cU * up[i] + (i === 2 ? cZ : 0));
}

// The horizon as two image points (u, v in 0..1 of width and height, v down), far outside the frame on both sides,
// for a camera with this tilt, roll and horizontal field of view. Same pinhole model as floor.js `projector`.
export function horizon(tiltDeg, rollDeg, hfovDeg, aspect) {
  const tn = Math.tan(hfovDeg / 2 / DEG), f = (aspect / 2) / tn;
  const y0 = Math.tan(tiltDeg / DEG), r = rollDeg / DEG, c = Math.cos(r), s = Math.sin(r);
  return [-3 * tn, 3 * tn].map(x => {
    const xr = x * c - y0 * s, yr = x * s + y0 * c;
    return { u: (aspect / 2 + f * xr) / aspect, v: 0.5 - f * yr };
  });
}

// Root-mean-square angle in degrees between each sample and their mean direction: 0 for a phone on a shelf.
export function spreadDeg(samples) {
  if (samples.length < 2) return Infinity;
  const m = meanVec(samples.map(normalize));
  let sum = 0;
  for (const v of samples) { const d = angleDeg(v, m); sum += d * d; }
  return Math.sqrt(sum / samples.length);
}

// Linear acceleration magnitude in m/s2: from `acceleration` when the phone gives it, else from how far the
// measured magnitude is from 1 g (catches knocks and drops, not slow turns).
export function linearMag(linear, withGravity) {
  if (linear && linear.every(Number.isFinite)) return norm(linear);
  if (withGravity && withGravity.every(Number.isFinite)) return Math.abs(norm(withGravity) - G0);
  return 0;
}

// True once a condition has held for `ms` without a break; any false resets it.
export class Hold {
  constructor(ms) { this.ms = ms; this.since = null; }
  update(cond, now) {
    if (!cond) { this.since = null; return false; }
    if (this.since === null) this.since = now;
    return now - this.since >= this.ms;
  }
  get active() { return this.since !== null; }
}

// ---------------------------------------------------------------- browser side

export class Sensors {
  constructor({ keepMs = 4000 } = {}) {
    this.keepMs = keepMs;
    this.samples = [];          // { t, g: [x, y, z] (up, m/s2), lin: magnitude m/s2 }
    this.available = false;     // a motion event with real numbers has arrived
    this.lastSpike = null;      // { t, mag }
    this.battery = { known: false, level: null, charging: null };
    this.awake = false;
    this._wake = null;
    this._onMotion = e => this._motion(e);
    this._onVisible = () => { if (!document.hidden && this._wantAwake) this._requestWake(); };
  }

  // Starts listening. On iPhones motion needs a permission asked from a tap; Android Chrome needs only HTTPS.
  async start() {
    if (this.started) return this;
    this.started = true;
    try {
      const DM = globalThis.DeviceMotionEvent;
      if (DM && typeof DM.requestPermission === 'function') await DM.requestPermission();
    } catch { /* refused: stays unavailable */ }
    addEventListener('devicemotion', this._onMotion);
    try {
      const b = await navigator.getBattery?.();
      if (b) {
        const read = () => { this.battery = { known: true, level: b.level, charging: b.charging }; };
        read(); b.addEventListener('levelchange', read); b.addEventListener('chargingchange', read);
      }
    } catch { /* no battery API */ }
    return this;
  }

  stop() {
    removeEventListener('devicemotion', this._onMotion);
    document.removeEventListener('visibilitychange', this._onVisible);
    this._wantAwake = false;
    this._wake?.release?.().catch(() => {});
    this.started = false;
  }

  // Resolves true as soon as real motion data arrives, false after `ms` without any (desktop, or blocked).
  waitForData(ms = 1500) {
    if (this.available) return Promise.resolve(true);
    return new Promise(res => {
      const t0 = performance.now();
      const tick = () => {
        if (this.available) return res(true);
        if (performance.now() - t0 > ms) return res(false);
        setTimeout(tick, 100);
      };
      tick();
    });
  }

  _motion(e) {
    const g = e.accelerationIncludingGravity, l = e.acceleration;
    const gv = g ? [g.x, g.y, g.z] : null;
    if (!gv || !gv.every(Number.isFinite) || norm(gv) < 1) return;
    this.available = true;
    const t = performance.now();
    const lin = linearMag(l ? [l.x, l.y, l.z] : null, gv);
    this.samples.push({ t, g: gv, lin });
    if (lin > 3) this.lastSpike = { t, mag: lin };
    while (this.samples.length && t - this.samples[0].t > this.keepMs) this.samples.shift();
  }

  window(ms) {
    const now = performance.now();
    return this.samples.filter(s => now - s.t <= ms);
  }

  orientationAngle() {
    return normAngle(globalThis.screen?.orientation?.angle ?? globalThis.orientation ?? 0);
  }

  // Averaged pose over the last `ms`: { up, tiltDeg, rollDeg, spreadDeg, n, angle } or null without data.
  pose(ms = 1500) {
    const w = this.window(ms);
    if (w.length < 5) return null;
    const vs = w.map(s => s.g), up = normalize(meanVec(vs)), angle = this.orientationAngle();
    return { up, ...tiltRoll(up, angle), spreadDeg: spreadDeg(vs), n: w.length, angle };
  }

  // Still enough to measure: little spread and no knock in the window.
  steady(ms = 1500, maxDeg = 0.6) {
    const p = this.pose(ms);
    if (!p) return false;
    const knocked = this.lastSpike && performance.now() - this.lastSpike.t < ms;
    return p.spreadDeg <= maxDeg && !knocked;
  }

  // Angle between a stored reference up vector and the up vector now (averaged over `ms`).
  driftDeg(refUp, ms = 500) {
    const p = this.pose(ms);
    return p && refUp ? angleDeg(refUp, p.up) : null;
  }

  // Keeps the screen on while guarding; asks again whenever the page becomes visible.
  async keepAwake() {
    this._wantAwake = true;
    document.addEventListener('visibilitychange', this._onVisible);
    await this._requestWake();
    return this.awake;
  }

  async _requestWake() {
    try {
      this._wake = await navigator.wakeLock?.request('screen');
      this.awake = !!this._wake;
      this._wake?.addEventListener?.('release', () => { this.awake = false; });
    } catch { this.awake = false; }
  }
}
