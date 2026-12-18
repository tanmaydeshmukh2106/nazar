// The child's posture each moment (FEATURES B1): crawl, sit, lying, stand, walk, climb or carried.
// Two measurements do the work. The torso's angle from vertical comes from the pose model's 3D landmarks (metres,
// centred on the hips, x right, y down, z away from the camera) turned upright with the camera's tilt and roll; a
// flat image cannot tell a toddler crawling away from the phone from one standing. The feet's height above the floor
// comes from the measured floor camera: for an upright body whose shoulders stand a known height above its feet, the
// rays through the feet and the shoulders meet the floor at distances that fix the lift in closed form. That known
// height is learned from frames where the child walks, so the guess from age is used only at first. Pure, so it is
// tested in Node.

export const POSTURE = {
  uprightDeg: 35,       // torso within this angle of vertical: upright
  flatDeg: 55,          // torso beyond this angle: flat (crawling or lying); in between keeps the last label
  crawlRise: 0.8,       // flat: shoulders above the lowest body point, in torso lengths; crawl above, lying below
  sitRise: 0.9,         // upright: hips above the lowest body point, in torso lengths; sitting below
  walkSpeed: 0.2,       // m/s on the floor
  climbLiftM: 0.25,     // feet this high above the floor once the child's height is learned ...
  climbLiftPriorM: 0.4, // ... or this high while it is still the guess from age
  holdMs: 500,          // the feet stay up this long before it counts as climbing; the same hold for carried
  carryLiftM: 0.3,      // feet this high, or out of view, while over an adult's torso: carried
  carryOverlap: 0.3,    // share of the child's box over the adult's torso
  lyingSpeed: 0.05,     // m/s
  lyingMs: 3000,
  shoulderFrac: 0.78,   // shoulders above the feet, as a share of standing height
  learnN: 10,           // walking frames before the learned height replaces the guess
  learnWalkMs: 1000,    // learn only after walking this long (a climb makes the floor point jump for a moment)
  learnBand: 0.25,      // and only from readings within this share of the guess
};

const FEET = [27, 28, 29, 30, 31, 32];
const VIS = 0.5;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const median = xs => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

// Median standing height by age (WHO Child Growth Standards, boys and girls averaged), metres. The guess used until
// the child's own height is learned.
const WHO = [[6, 0.667], [9, 0.711], [12, 0.749], [18, 0.815], [24, 0.864], [36, 0.956], [48, 1.030]];
export function heightForAge(months) {
  if (months == null || !isFinite(months)) return 0.85;
  if (months <= WHO[0][0]) return WHO[0][1];
  for (let i = 1; i < WHO.length; i++) {
    const [m1, h1] = WHO[i], [m0, h0] = WHO[i - 1];
    if (months <= m1) return h0 + (h1 - h0) * (months - m0) / (m1 - m0);
  }
  return WHO[WHO.length - 1][1];
}

// "Up" in the pose model's camera frame (x right, y down, z away) for a camera tilted down by tiltDeg and rolled
// by rollDeg, the same convention as `projector()` in floor.js.
export function upVector(tiltDeg = 0, rollDeg = 0) {
  const t = tiltDeg * Math.PI / 180, r = rollDeg * Math.PI / 180, c = Math.cos(t);
  return { x: -c * Math.sin(r), y: -c * Math.cos(r), z: -Math.sin(t) };
}

// Torso angle from vertical (degrees) and how far the hips and shoulders sit above the lowest body point, in torso
// lengths, from 3D landmarks. Null when the torso is not seen.
export function bodyShape(world, up) {
  if (!world || world.length < 33 || !up) return null;
  const hip = mid(world[23], world[24]), sh = mid(world[11], world[12]), T = sub(sh, hip), L = Math.hypot(T.x, T.y, T.z);
  if (!(L > 0.05)) return null;
  const deg = Math.acos(Math.max(-1, Math.min(1, dot(T, up) / L))) * 180 / Math.PI;
  let low = Infinity;
  for (const i of [15, 16, 25, 26, ...FEET]) { const h = dot(world[i], up); if (h < low) low = h; }
  return { deg, hipRise: (dot(hip, up) - low) / L, shoulderRise: (dot(sh, up) - low) / L };
}

// Image point of the feet: the mean of the visible ankles, heels and toes.
export function feetPoint(pts) {
  if (!pts) return null;
  const fs = FEET.map(i => pts[i]).filter(p => p && (p.v ?? 1) > VIS);
  if (fs.length < 2) return null;
  return { x: fs.reduce((s, p) => s + p.x, 0) / fs.length, y: fs.reduce((s, p) => s + p.y, 0) / fs.length };
}

// Where the feet ray and the shoulder ray meet the floor, and their distances from the point below the camera.
// Needs a measured floor camera (walk calibration); the camera stands over the floor point (0, 0).
function rays(person, floor) {
  const Hcam = floor?.mode === 'walk' ? floor.cam?.heightM : null, f = person && feetPoint(person.pts);
  if (!Hcam || !f || !person.sh) return null;
  const F = floor.toFloor(f.x, f.y), S = floor.toFloor(person.sh.x, person.sh.y);
  if (!F || !S) return null;
  const rF = Math.hypot(F.x, F.z), rS = Math.hypot(S.x, S.z);
  return rS > rF + 1e-3 ? { F, rF, rS, Hcam } : null;
}

// Shoulder height above the feet if the feet are on the floor: d = Hcam (1 - rF / rS).
export function shoulderOnFloor(person, floor) {
  const r = rays(person, floor);
  return r ? r.Hcam * (1 - r.rF / r.rS) : null;
}

// Height of the feet above the floor, in metres, for an upright body whose shoulders stand `shoulderM` above its
// feet. The point `lift` up the feet ray and the point `lift + shoulderM` up the shoulder ray lie on one vertical
// line, which gives lift = Hcam (1 - shoulderM / d) with d the shoulder height read as if the feet were on the floor.
export function liftOf(person, floor, shoulderM) {
  const d = shoulderOnFloor(person, floor);
  return d ? floor.cam.heightM * (1 - shoulderM / d) : null;
}

// The floor point straight below feet that are liftM above the floor, from the point where the feet ray meets the
// floor (Hcam / (Hcam - lift) times further out from the camera). Lifts under 5 cm change nothing and the correction
// fades in up to 10 cm, so a walking child is placed exactly as before and a climbing one does not seem to rush away.
export function placeLifted(fp, floor, liftM) {
  const Hcam = floor?.mode === 'walk' ? floor.cam?.heightM : null;
  if (!fp || !Hcam || liftM == null || liftM <= 0.05) return fp;
  const L = liftM >= 0.1 ? liftM : (liftM - 0.05) * 2, k = Math.max(0, Hcam - L) / Hcam;
  return { x: fp.x * k, z: fp.z * k };
}

// Share of box `a` covered by box `b`.
export function overlap(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  const area = (a.x1 - a.x0) * (a.y1 - a.y0);
  return w > 0 && h > 0 && area > 0 ? (w * h) / area : 0;
}

// An adult's torso box (shoulders and hips), widened by a quarter on each side.
export function torsoBox(person) {
  if (!person?.pts) return null;
  const ps = [11, 12, 23, 24].map(i => person.pts[i]).filter(p => p && (p.v ?? 1) > VIS);
  if (ps.length < 3) return null;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of ps) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const w = (x1 - x0) * 0.25;
  return { x0: x0 - w, y0, x1: x1 + w, y1 };
}

// The stage the risk engine uses this moment. Climbing or reaching up: climber. Low (crawl, sit, lying): crawler.
// Upright: a walker, or a climber when the parent says the child climbs. Unknown or carried: the parent's choice.
export function stageFor(posture, profileStage, reaching = false) {
  if (posture === 'climb' || reaching) return 'climber';
  if (posture === 'crawl' || posture === 'sit' || posture === 'lying') return 'crawler';
  if (posture === 'stand' || posture === 'walk') return profileStage === 'climber' ? 'climber' : 'walker';
  return profileStage || 'walker';
}

// Words for status lines: "Aaru is crawling".
export const POSTURE_WORDS = { crawl: 'crawling', sit: 'sitting', lying: 'lying down', stand: 'standing', walk: 'walking', climb: 'climbing', carried: 'being carried' };

// One child's posture over time.
export class Posture {
  constructor(heightM = 0.85) { this.prior = heightM; this.samples = []; this.reset(); }

  // Forgets the moment-to-moment state; the learned height stays.
  reset() {
    Object.assign(this, { label: 'unknown', liftM: null, shape: null, trackId: null,
      climbSince: null, carrySince: null, stillSince: null, walkSince: null });
  }
  // The guess from age. A guess more than a tenth away drops what was learned (a different child, or a wrong age).
  setPrior(heightM) {
    if (!(heightM > 0.4 && heightM < 1.4)) return;
    if (Math.abs(heightM - this.prior) > 0.1 * this.prior) this.samples = [];
    this.prior = heightM;
  }
  get learned() { return this.samples.length >= POSTURE.learnN; }
  get shoulderM() { return this.learned ? median(this.samples) : POSTURE.shoulderFrac * this.prior; }
  get heightM() { return this.shoulderM / POSTURE.shoulderFrac; }

  // The feet height of an upright person this frame, with this child's shoulder height; null otherwise.
  liftFor(person, floor, up) {
    const shape = bodyShape(person.world, up);
    return shape && shape.deg <= POSTURE.uprightDeg ? liftOf(person, floor, this.shoulderM) : null;
  }

  // { person, speed (m/s), floor, up, adults: [person], now (ms), trackId } -> label
  update(o) {
    const P = POSTURE, now = o.now, person = o.person;
    if (o.trackId !== this.trackId) { this.reset(); this.trackId = o.trackId; }
    const shape = bodyShape(person.world, o.up);
    this.shape = shape;
    const upright = !!shape && shape.deg <= P.uprightDeg, flat = !!shape && shape.deg >= P.flatDeg;
    this.liftM = upright ? liftOf(person, o.floor, this.shoulderM) : null;

    // Carried: over an adult's torso with the feet raised, or out of view, for half a second.
    const over = !!person.box && (o.adults || []).some(a => { const b = torsoBox(a); return b && overlap(person.box, b) >= P.carryOverlap; });
    const raised = this.liftM != null ? this.liftM >= P.carryLiftM : !person.feetSeen;
    if (over && raised && !flat) this.carrySince ??= now; else this.carrySince = null;
    if (this.carrySince != null && now - this.carrySince >= P.holdMs) {
      this.climbSince = null; this.walkSince = null;
      return (this.label = 'carried');
    }

    if ((o.speed ?? 0) < P.lyingSpeed) this.stillSince ??= now; else this.stillSince = null;
    let label = this.label === 'carried' ? 'unknown' : this.label;
    if (upright) {
      // Climbing needs the feet up for a moment, and no adult's torso behind the child (that is being lifted).
      const need = this.learned ? P.climbLiftM : P.climbLiftPriorM;
      if (!over && this.liftM != null && this.liftM >= need) this.climbSince ??= now; else this.climbSince = null;
      if (this.climbSince != null && now - this.climbSince >= P.holdMs) label = 'climb';
      else if (shape.hipRise < P.sitRise) label = 'sit';
      else label = o.speed > P.walkSpeed ? 'walk' : 'stand';
      if (label === 'walk') {
        this.walkSince ??= now;
        const d = now - this.walkSince >= P.learnWalkMs ? shoulderOnFloor(person, o.floor) : null, guess = P.shoulderFrac * this.prior;
        if (d != null && Math.abs(d - guess) <= P.learnBand * guess) { this.samples.push(d); if (this.samples.length > 90) this.samples.shift(); }
      } else this.walkSince = null;
    } else {
      this.climbSince = null; this.walkSince = null;
      if (flat) {
        const still = this.stillSince != null && now - this.stillSince >= P.lyingMs;
        label = shape.shoulderRise >= P.crawlRise ? 'crawl' : still || this.label === 'lying' ? 'lying' : 'crawl';
      } else if (!shape) label = 'unknown';
      // Between upright and flat the last label stays: getting up or down takes a moment.
    }
    return (this.label = label);
  }
}
