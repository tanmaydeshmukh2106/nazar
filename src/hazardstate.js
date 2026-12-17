// Open or closed: a door, gate or window is compared with pictures of it the parent showed Nazar, once closed and
// once open. Pure logic; the picture embeddings come from src/perception/embed.js.

export const DOOR = {
  margin: 0.04,              // one state must look more alike than the other by this much
  minSim: 0.6,               // and look at least this alike
  // Labels in a row before the state changes. Closed quietens alerts, so it needs the most proof, and a closed
  // hazard turns unknown when `away` of the last `window` checks were not closed (flicker counts as doubt).
  run: { closed: 3, open: 2, unknown: 2 },
  window: 4,
  away: 2,
  everyMs: 2000,             // check each taught hazard this often
  blockedMs: 8000,           // a closed door that cannot be read past a person counts as closed this long
  promptAfterMs: 600000,     // unknown this long: ask the parent to show it again
  promptEveryMs: 86400000,   // at most once a day for each hazard
  sameSim: 0.97,             // open and closed this alike cannot be told apart from where the phone is
  sessions: 3,               // teach sessions kept for each state (for example daylight and lamp light)
  grow: 0.15,                // the picture is the hazard's box made this much larger
  factor: { open: 1, closed: 0.1, unknown: 1 },
};

// Hazard kinds that open and close.
export const TEACHABLE = new Set(['balcony', 'stairs', 'exit', 'window']);

// The part of the frame Nazar checks: the hazard's box (0 to 1 coordinates) made `grow` larger, inside the frame.
export function cropBox(z, grow = DOOR.grow) {
  const gx = (z.x1 - z.x0) * grow / 2, gy = (z.y1 - z.y0) * grow / 2;
  return { x0: Math.max(0, z.x0 - gx), y0: Math.max(0, z.y0 - gy), x1: Math.min(1, z.x1 + gx), y1: Math.min(1, z.y1 + gy) };
}
export const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

export function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

// The mean of unit vectors, scaled back to unit length.
export function meanVec(vs) {
  const n = vs[0].length, m = new Float32Array(n);
  for (const v of vs) for (let i = 0; i < n; i++) m[i] += v[i];
  let s = 0;
  for (let i = 0; i < n; i++) s += m[i] * m[i];
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < n; i++) m[i] /= s;
  return m;
}

// One check: similarity to the open pictures (so) and to the closed pictures (sc).
export function classify(so, sc, cfg = DOOR) {
  if (Math.max(so, sc) < cfg.minSim) return 'unknown';
  if (so - sc > cfg.margin) return 'open';
  if (sc - so > cfg.margin) return 'closed';
  return 'unknown';
}

// Similarity to a state is the best match over its teach sessions (each session is the mean of its pictures).
export const simTo = (v, means) => means.reduce((best, m) => Math.max(best, cosine(v, m)), -1);

// Whether a teach session can tell the two states apart: every taught picture must be classified as its own state.
export function separable(open, closed, cfg = DOOR) {
  const mo = meanVec(open), mc = meanVec(closed);
  if (cosine(mo, mc) > cfg.sameSim) return false;
  return open.every(v => classify(cosine(v, mo), cosine(v, mc), cfg) === 'open') &&
    closed.every(v => classify(cosine(v, mo), cosine(v, mc), cfg) === 'closed');
}

// The state of one taught hazard over time. Starts unknown, which counts as open.
export class DoorState {
  constructor(cfg = DOOR) {
    this.cfg = cfg;
    this.state = 'unknown'; this.at = null;
    this.hist = [];
    this.unknownSince = null; this.blockedSince = null;
  }

  // A check that could see the hazard. Returns true when the state changed.
  push(label, now) {
    const c = this.cfg, h = this.hist;
    this.blockedSince = null;
    h.push(label);
    if (h.length > c.window) h.shift();
    const last = (k, l) => h.length >= k && h.slice(-k).every(x => x === l);
    let next = this.state;
    if (last(c.run.closed, 'closed')) next = 'closed';
    else if (last(c.run.open, 'open')) next = 'open';
    else if (last(c.run.unknown, 'unknown')) next = 'unknown';
    else if (this.state === 'closed' && h.filter(x => x !== 'closed').length >= c.away) next = 'unknown';
    const changed = next !== this.state;
    if (changed) { this.state = next; this.at = now; }
    if (this.state === 'unknown') this.unknownSince ??= now; else this.unknownSince = null;
    return changed;
  }

  // A check made while someone stands in front of the hazard. Only evidence toward open counts, or a closed door
  // still reading closed; a blocked view never makes a hazard closed. Unreadable: see `block`.
  pushBlocked(label, now) {
    if (label === 'open' || (label === 'closed' && this.state === 'closed')) return this.push(label, now);
    this.block(now);
    return false;
  }

  // The hazard could not be read; after `blockedMs` of that it counts as unknown.
  block(now) { this.blockedSince ??= now; }

  // What the risk engine should assume now.
  current(now) {
    if (this.blockedSince != null && now - this.blockedSince >= this.cfg.blockedMs) return 'unknown';
    return this.state;
  }
  factor(now) { return this.cfg.factor[this.current(now)]; }
  unknownFor(now) { return this.unknownSince == null ? 0 : now - this.unknownSince; }
}

// Float32Array <-> base64, for storing taught pictures' embeddings.
export function toB64(v) {
  const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s) {
  const bin = atob(s), b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return new Float32Array(b.buffer);
}
