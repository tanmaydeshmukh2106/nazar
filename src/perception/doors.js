// Watches taught doors, gates and windows. Every 2 s per hazard the hazard's picture is compared with the open and
// closed pictures the parent showed; the result scales the hazard's severity in the risk engine (closed 0.1, open
// or unknown 1). With someone in front of it, only a reading of open, or of a closed door still closed, counts.
// Taught pictures are kept on this phone only, as embeddings (lists of numbers), never as images.
import { DOOR, TEACHABLE, DoorState, classify, simTo, meanVec, separable, cropBox, overlaps, toB64, fromB64 } from '../hazardstate.js';
import { Embedder } from './embed.js';

const KEY = 'nazar.doors';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class DoorWatch {
  // `camId()` gives the id of the camera in use; pictures taught with another camera are not compared.
  constructor(camId = () => '') {
    this.camId = camId;
    this.emb = new Embedder();
    this.refs = {};          // zoneId -> { open: [session], closed: [session], cameraId, promptedAt }
    this.means = new Map();  // zoneId -> { open: [Float32Array], closed: [Float32Array] }
    this.states = new Map(); // zoneId -> DoorState
    this.last = new Map();   // zoneId -> time of the last check
    this.cam = camId();
    try { this.refs = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
    for (const id of Object.keys(this.refs)) this.decode(id);
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.refs)); } catch {} }
  decode(id) {
    const r = this.refs[id];
    if (r?.open?.length && r?.closed?.length) this.means.set(id, { open: r.open.map(s => fromB64(s.mean)), closed: r.closed.map(s => fromB64(s.mean)) });
    else this.means.delete(id);
  }

  teachable(z) { return TEACHABLE.has(z.kind); }
  taught(id) { return this.means.has(id); }
  // Taught with this camera, so its checks mean something.
  usable(id) { const c = this.refs[id]?.cameraId; return this.taught(id) && (!c || !this.cam || c === this.cam); }
  // 'open', 'closed' or 'unknown' for a taught hazard, else null.
  stateOf(id, now) {
    if (!this.taught(id)) return null;
    const s = this.states.get(id);
    return this.usable(id) && s ? s.current(now) : 'unknown';
  }
  factor(id, now) { return this.stateOf(id, now) === 'closed' ? DOOR.factor.closed : 1; }

  // Pictures for teaching, about 0.4 s apart, skipping moments when someone is in front of the hazard.
  async capture(video, z, blocked, n = 3, timeoutMs = 6000) {
    await this.emb.load();
    const box = cropBox(z), out = [], t0 = performance.now();
    while (out.length < n && performance.now() - t0 < timeoutMs) {
      if (!blocked(box)) { const v = this.emb.embed(video, box); if (v) out.push(v); }
      if (out.length < n) await sleep(400);
    }
    return out;
  }

  // Keeps one teach session (pictures of both states). False when the two states look the same from here.
  teach(id, open, closed, cameraId = '') {
    if (open.length < 2 || closed.length < 2 || !separable(open, closed)) return false;
    let r = this.refs[id];
    if (!r || (r.cameraId || '') !== cameraId) r = this.refs[id] = { open: [], closed: [], cameraId };
    const at = Date.now();
    for (const [k, vs] of [['open', open], ['closed', closed]]) {
      r[k].push({ mean: toB64(meanVec(vs)), raw: vs.map(toB64), at });
      while (r[k].length > DOOR.sessions) r[k].shift();
    }
    this.save(); this.decode(id);
    this.states.set(id, new DoorState()); this.last.delete(id);
    return true;
  }

  forget(id) { delete this.refs[id]; this.save(); this.means.delete(id); this.states.delete(id); this.last.delete(id); }
  keep(zones) { for (const id of Object.keys(this.refs)) if (!zones.some(z => z.id === id)) this.forget(id); }

  // Called with each processed frame: at most one picture is checked per call. Then hands the factors to the engine.
  update(now, video, zones, tracks, engine) {
    this.cam = this.camId();
    if (zones.some(z => this.usable(z.id))) {
      if (!this.emb.ready) this.emb.load().catch(() => {});
      else this.check(now, video, zones, tracks);
    }
    for (const z of zones) engine.setFactor(z.id, this.factor(z.id, now), this.stateOf(z.id, now));
  }

  check(now, video, zones, tracks) {
    const people = tracks.filter(t => t.visible && t.person?.box).map(t => t.person.box);
    for (const z of zones) {
      if (!this.usable(z.id) || now - (this.last.get(z.id) ?? -1e9) < DOOR.everyMs) continue;
      this.last.set(z.id, now);
      let st = this.states.get(z.id);
      if (!st) this.states.set(z.id, st = new DoorState());
      const box = cropBox(z), v = this.emb.embed(video, box), m = this.means.get(z.id);
      if (!v) continue;
      const label = classify(simTo(v, m.open), simTo(v, m.closed));
      if (people.some(b => overlaps(b, box))) st.pushBlocked(label, now);
      else st.push(label, now);
      return;
    }
  }

  // A taught hazard to show again, at most once a day each: taught with another camera, or unknown for 10 minutes.
  // Returns { z, why: 'camera' | 'light' } once, else null.
  promptDue(now, zones) {
    for (const z of zones) {
      const r = this.refs[z.id], st = this.states.get(z.id);
      if (!this.taught(z.id) || Date.now() - (r.promptedAt || 0) < DOOR.promptEveryMs) continue;
      const why = !this.usable(z.id) ? 'camera' : st && st.unknownFor(now) >= DOOR.promptAfterMs ? 'light' : '';
      if (!why) continue;
      r.promptedAt = Date.now(); this.save();
      return { z, why };
    }
    return null;
  }

  stop() { this.emb.close(); this.states.clear(); this.last.clear(); }
}
