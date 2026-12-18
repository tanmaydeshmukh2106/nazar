// People from pose landmarks, tracked over time on the floor map.
import { CFG } from './config.js';

const VIS = 0.5;
const avg = ps => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });

export function toPerson(lm) {
  const pts = lm.map(p => ({ x: p.x, y: p.y, v: p.visibility ?? 1 }));
  const seen = pts.filter(p => p.v > VIS);
  if (seen.length < 6) return null;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of seen) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  const hip = avg([pts[23], pts[24]]), sh = avg([pts[11], pts[12]]);
  // One point per foot (ankle, heel, toe averaged), so a crawler's position is not pulled toward the feet.
  const feet = [[27, 29, 31], [28, 30, 32]].map(ids => ids.filter(i => pts[i].v > VIS).map(i => pts[i])).filter(f => f.length).map(avg);
  const knees = [25, 26].filter(i => pts[i].v > VIS).map(i => pts[i]);
  const h = y1 - y0;
  // Floor contact points: feet, plus hands when they are low (crawling).
  let contacts = feet.length ? feet.slice() : knees.length ? knees.slice() : [{ x: (x0 + x1) / 2, y: y1 }];
  for (const i of [15, 16]) if (pts[i].v > VIS && pts[i].y > y0 + 0.78 * h) contacts.push(pts[i]);
  const foot = avg(contacts);
  const ext = [15, 16, 19, 20, 0, 31, 32].filter(i => pts[i].v > VIS).map(i => pts[i]);
  const nose = pts[0];
  const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
  const reachingUp = nose.v > VIS && sh.y < hip.y &&
    [15, 16].some(i => pts[i].v > VIS && pts[i].y < nose.y - 0.25 * torso);
  // Cut off by the frame edge: the height in the image is not the person's height.
  const edge = x0 < 0.015 || x1 > 0.985 || y0 < 0.015 || y1 > 0.985;
  return { pts, hip, sh, foot, contacts, box: { x0, y0, x1, y1 }, h, ext: ext.length ? ext : seen, reachingUp, feetSeen: feet.length > 0, edge, world: lm.world || null };
}

function velocity(hist) {
  if (hist.length < 3) return { x: 0, z: 0 };
  const t0 = hist[0].t, span = hist[hist.length - 1].t - t0;
  if (span < 180) return { x: 0, z: 0 };
  let st = 0, sx = 0, sz = 0, stt = 0, stx = 0, stz = 0;
  for (const h of hist) { const t = (h.t - t0) / 1000; st += t; sx += h.x; sz += h.z; stt += t * t; stx += t * h.x; stz += t * h.z; }
  const n = hist.length, den = n * stt - st * st;
  if (Math.abs(den) < 1e-9) return { x: 0, z: 0 };
  return { x: (n * stx - st * sx) / den, z: (n * stz - st * sz) / den };
}

function floorPoint(p, floor) {
  if (!floor || !floor.ready) return null;
  const fs = p.contacts.map(c => floor.toFloor(c.x, c.y)).filter(Boolean);
  if (!fs.length) return null;
  return { x: fs.reduce((s, f) => s + f.x, 0) / fs.length, z: fs.reduce((s, f) => s + f.z, 0) / fs.length };
}

// Rough standing height in metres from image height and the floor scale at the person's feet.
function heightM(t, floor) {
  if (t.floor && floor && floor.ready) {
    const s = floor.scaleAt(t.floor.x, t.floor.z);
    if (s) return t.person.h / s;
  }
  return t.person.h * 3;
}

export class Tracker {
  // place(track, person, floorPoint): an optional hook that moves a floor point, used to put a child whose feet are
  // off the floor (on a chair, in someone's arms) straight below them.
  constructor() { this.tracks = []; this.nextId = 1; this.childId = null; this.manual = false; this.place = null; }

  reset() { this.tracks = []; this.childId = null; this.manual = false; }

  update(people, now, floor, aspect) {
    const tracks = this.tracks, pairs = [];
    // Nearest hips first. When two people are close (a child lifted into an adult's arms), a big change in body size
    // also counts against a pairing, so the child's track keeps the child's skeleton.
    const size = p => Math.hypot((p.box.x1 - p.box.x0) * aspect, p.box.y1 - p.box.y0) || 1e-3;
    people.forEach((p, i) => tracks.forEach((t, j) => {
      const d = Math.hypot((p.hip.x - t.person.hip.x) * aspect, p.hip.y - t.person.hip.y);
      if (d < CFG.track.matchDist) pairs.push({ i, j, d, c: d + CFG.track.sizeWeight * Math.abs(Math.log(size(p) / size(t.person))) });
    }));
    pairs.sort((a, b) => a.c - b.c);
    const usedP = new Set(), usedT = new Set();
    for (const { i, j } of pairs) {
      if (usedP.has(i) || usedT.has(j)) continue;
      usedP.add(i); usedT.add(j);
      this._feed(tracks[j], people[i], now, floor);
    }
    people.forEach((p, i) => {
      if (usedP.has(i)) return;
      const t = { id: this.nextId++, role: 'adult', person: p, hist: [], firstSeen: now, lastSeen: now, frames: 0,
        floor: null, vel: { x: 0, z: 0 }, speed: 0, hM: null };
      this._feed(t, p, now, floor);
      tracks.push(t);
    });
    this.tracks = tracks.filter(t => now - t.lastSeen < CFG.track.lostMs);
    for (const t of this.tracks) {
      t.visible = t.lastSeen === now;
      if (!t.visible) { t.vel = { x: 0, z: 0 }; t.speed = 0; }
    }
    this._roles(floor);
    return this.tracks;
  }

  _feed(t, p, now, floor) {
    t.person = p; t.lastSeen = now; t.frames++;
    let fp = floorPoint(p, floor);
    if (fp && this.place) fp = this.place(t, p, fp) || fp;
    if (fp) {
      const a = CFG.track.smooth;
      t.floor = t.floor ? { x: t.floor.x + a * (fp.x - t.floor.x), z: t.floor.z + a * (fp.z - t.floor.z) } : fp;
      t.hist.push({ t: now, x: t.floor.x, z: t.floor.z });
      while (t.hist.length && now - t.hist[0].t > CFG.track.velWindowMs) t.hist.shift();
      t.vel = velocity(t.hist);
      t.speed = Math.hypot(t.vel.x, t.vel.z);
    }
    if (!p.edge) {
      const h = heightM(t, floor);
      t.hM = t.hM == null ? h : t.hM + 0.3 * (h - t.hM);
    }
  }

  _roles(floor) {
    const ts = this.tracks;
    if (this.childId != null && !ts.some(t => t.id === this.childId)) { this.childId = null; this.manual = false; }
    const cands = ts.filter(t => t.visible && t.frames >= 3 && t.person.feetSeen && t.hM != null && t.hM < 1.25);
    if (this.childId == null) {
      if (cands.length) this.childId = cands.reduce((a, b) => (a.hM <= b.hM ? a : b)).id;
    } else if (!this.manual && cands.length) {
      const cur = ts.find(t => t.id === this.childId), best = cands.reduce((a, b) => (a.hM <= b.hM ? a : b));
      if (cur && best.id !== cur.id && cur.hM > best.hM + 0.35) this.childId = best.id;
    }
    for (const t of ts) t.role = t.id === this.childId ? 'child' : 'adult';
  }

  markChild(id) {
    if (!this.tracks.some(t => t.id === id)) return false;
    this.childId = id; this.manual = true;
    for (const t of this.tracks) t.role = t.id === id ? 'child' : 'adult';
    return true;
  }

  // Track at a tapped image point.
  hit(u, v) {
    let best = null, bd = 1e9;
    for (const t of this.tracks) {
      if (!t.visible) continue;
      const b = t.person.box, pad = 0.03;
      if (u >= b.x0 - pad && u <= b.x1 + pad && v >= b.y0 - pad && v <= b.y1 + pad) {
        const d = Math.hypot(u - t.person.hip.x, v - t.person.hip.y);
        if (d < bd) { bd = d; best = t; }
      }
    }
    return best;
  }
}
