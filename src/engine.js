// Risk engine (fast path). R = S x P(reach) x A(stage) x G(supervision), with a hysteresis ladder:
// Watch -> Notice -> Voice -> Escalate, plus SOS from sound. Only this path can raise an alarm.
import { CFG, HAZARDS, DISTRACTION_CAUSE } from './config.js';
import { Posture, stageFor, heightForAge, placeLifted } from './posture.js';
import { Supervision } from './supervision.js';
import { whyOf, sentence, theName } from './explain.js';
import { STATUS_HI } from './i18n.js';
import { ExitWatch } from './exitwatch.js';
import { Nap } from './nap.js';
import { FallWatch } from './fall.js';
import { AloneWatch } from './alone.js';

const FINE_MS = 2 * 60 * 1000;   // phones stay quiet about a hazard after "It's fine"
const SOS_WHY = { thud: 'A thud, then no movement', fall: 'A fall, then no movement', both: 'A thud and a fall, then no movement' };

const RANK = { watch: 0, notice: 1, voice: 2 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function nearestOnSeg(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
  const t = L2 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / L2, 0, 1) : 0;
  return { x: a.x + t * dx, z: a.z + t * dz };
}

function fresh() {
  return {
    state: 'watch', overVoice: 0, aboveSince: null, activeSince: null, pendingEnd: null, escalated: false, acked: null,
    fineUntil: -Infinity, fineBy: null, fineAt: null,
    voiceTimes: [], eventId: null, voiced: false, voiceAt: null, dAtVoice: null, turnedBack: false, skipped: false,
    S: 0, P: 0, A: 0, G: 1, R: 0, Rraw: 0, dFloor: Infinity, dEff: Infinity, eta: Infinity, vToward: 0,
    contact: false, supervised: false, supReason: '', seg: null, near: null, climbNear: false, escMs: null,
    adultD: Infinity, distraction: null, why: null,
  };
}


export const labelOf = z => z.label || (HAZARDS[z.kind] || HAZARDS.stove).label;

export class Engine {
  constructor(emit) {
    this.emit = emit || (() => {});
    this.zones = []; this.zs = new Map();
    this.factors = new Map();
    this.states = new Map();
    this.profile = { name: 'Aaru', stage: 'crawler' };
    this.floor = null;
    this.up = null;
    this.listenSince = null;
    this.now = 0;
    this.posture = new Posture();
    this.sup = new Supervision();
    this.nap = new Nap();
    this.alone = new AloneWatch();
    this.reset();
  }

  reset() {
    this.zs = new Map();
    for (const z of this.zones) this.zs.set(z.id, fresh());
    this.snd = { waterAt: -1e9, thudAt: -1e9, armed: false, sosAt: -1e9, smokeAt: -1e9, cryAt: -1e9, cookAt: -1e9, breakAt: -1e9 };
    this.childLog = [];
    this.stats = { childMs: 0, aloneMs: 0, aloneRun: 0, longestAlone: 0, voicePrompts: 0, voiceSupervised: 0, voiceSkipped: 0, notices: 0, last: null };
    this.ack = null;
    this.climbEv = null;
    this.exits = new ExitWatch();
    this.falls = new FallWatch(); this.climbSeen = -1e9; this.heldSeen = -1e9;
    this.alone?.reset();
    this.posture?.reset();
    this.sup?.reset();
  }

  setProfile(p) {
    this.profile = { ...this.profile, ...p };
    if ('ageMonths' in p) this.posture.setPrior(heightForAge(p.ageMonths));
  }
  setFloor(f) { this.floor = f; }
  // Up in the camera's frame (posture.js upVector), from the phone's gravity or the measured camera.
  setUp(up) { this.up = up; }
  // A distraction sound (doorbell, phone, cooker whistle): adults count for less for the next 90 s.
  distract(now, cause) { this.sup.distract(now, cause); }
  // Tracker hook (Tracker.place): the child's floor point straight below the feet, when they are off the floor.
  place(track, person, fp) { return track.role === 'child' ? placeLifted(fp, this.floor, this.posture.liftFor(person, this.floor, this.up)) : fp; }
  setZones(zones) {
    this.zones = zones;
    for (const z of zones) if (!this.zs.has(z.id)) this.zs.set(z.id, fresh());
    for (const id of [...this.zs.keys()]) if (!zones.some(z => z.id === id)) { this.zs.delete(id); this.factors.delete(id); this.states.delete(id); }
  }
  // Scales a hazard's severity, for example 0.1 while a taught door is seen closed. Unset means 1. `state` (open,
  // closed, unknown) is kept for explaining alerts.
  setFactor(id, f, state = null) { this.factors.set(id, f); this.states.set(id, state); }
  // S(t): the hazard's severity times its door factor. A stove counts for 0.6 once sound cues have listened for 10
  // minutes without hearing cooking (hobs stay hot); in full while cooking is heard, and always when nothing listens.
  severity(z, hz) {
    let f = this.factors.get(z.id) ?? 1;
    if (z.kind === 'stove' && this.stoveIdle(this.now)) f *= CFG.stove.idleFactor;
    return (z.S ?? hz.S) * f;
  }
  // Sound cues are on, so silence means something once they have listened long enough.
  setListening(on) { this.listenSince = on ? this.listenSince ?? this.now : null; }
  get listening() { return this.listenSince != null; }
  cooking(now) { return now - this.snd.cookAt <= CFG.stove.cookingMs; }
  stoveIdle(now) { return this.listening && now - this.listenSince > CFG.stove.cookingMs && !this.cooking(now); }
  state(id) { return this.zs.get(id); }
  setNap(on, now = this.now) { this.nap.set(on, now); }
  here(now) { this.sup.here(now); }
  // An adult paused guarding (a live room, 10 minutes, nothing is processed meanwhile). Every open alert ends now,
  // with that as its outcome, and nothing seen before the pause counts after it: no "gone out" from a stale
  // sighting at the main door, no SOS from an old thud, no alone notice carried over.
  pause(now) {
    for (const z of this.zones) {
      const s = this.zs.get(z.id);
      if (!s) continue;
      if (s.state !== 'watch' || s.pendingEnd != null) this.emit({ type: 'end', zone: z, s, label: labelOf(z), now, outcome: 'Guarding paused by an adult' });
      Object.assign(s, { state: 'watch', pendingEnd: null, activeSince: null, aboveSince: null, overVoice: 0 });
    }
    if (this.climbEv) { const ev = this.climbEv; this.climbEv = null; this.emit({ type: 'climb-end', now, ev, outcome: 'Guarding paused by an adult' }); }
    this.exits = new ExitWatch(); this.falls = new FallWatch(); this.alone.reset();
    this.snd.armed = false;
    this.stats.aloneRun = 0; this.stats.last = null;
  }
  // After the voice: true while the child has not turned back and the hazard is still at the voice level.
  stillGoing(id) { const s = this.zs.get(id); return !!s && s.voiced && !s.turnedBack && s.state === 'voice'; }

  // Where the hazard meets the floor: its floor line when set (wall items), else the bottom edge of its box.
  segment(z) {
    const f = this.floor;
    if (!f || !f.ready) return null;
    const L = z.floorLine;
    const a = L ? f.toFloor(L.x0, L.y0) : f.toFloor(z.x0, z.y1), b = L ? f.toFloor(L.x1, L.y1) : f.toFloor(z.x1, z.y1);
    return a && b ? [a, b] : null;
  }

  // Floor distance in metres from a floor point to where the hazard meets the floor; null without a floor model.
  distanceTo(z, p) {
    const seg = p ? this.segment(z) : null;
    return seg ? dist(p, nearestOnSeg(p, seg[0], seg[1])) : null;
  }

  step(now, tracks) {
    this.now = now;
    const vis = tracks.filter(t => t.visible);
    const child = vis.find(t => t.role === 'child') || null;
    const adults = vis.filter(t => t.role !== 'child');
    const reaching = !!(child && child.person.reachingUp);
    // The stage follows the child's posture each moment; the parent's choice fills in when it is unclear.
    const posture = child ? this.posture.update({ person: child.person, speed: child.speed, floor: this.floor, up: this.up,
      adults: adults.map(a => a.person), now, trackId: child.id }) : null;
    const stage = stageFor(posture, this.profile.stage, reaching);

    const at = child?.floor || null;
    let nearAdult = null, nearD = Infinity;
    if (at) {
      for (const a of adults) if (a.floor) { const d = dist(a.floor, at); if (d < nearD) { nearD = d; nearAdult = a; } }
      this.childLog.push({ t: now, x: at.x, z: at.z });
    }
    while (this.childLog.length && now - this.childLog[0].t > 8000) this.childLog.shift();

    const waterLive = now - this.snd.waterAt < CFG.sound.waterHoldMs;
    let top = null, near = false, shadow = false;
    for (const z of this.zones) {
      const s = this.zs.get(z.id), hz = HAZARDS[z.kind] || HAZARDS.stove;
      s.seg = this.segment(z);
      if (child) this._geometry(z, s, hz, child, at, stage, posture, nearD, waterLive, now);
      else Object.assign(s, { S: this.severity(z, hz), P: 0, A: 0, G: 1, R: 0, Rraw: 0, dFloor: Infinity, dEff: Infinity, eta: Infinity, vToward: 0, contact: false, supervised: false, supReason: '', near: null, climbNear: false });
      if (z.kind === 'bed') continue;   // the nap spot only feeds nap mode
      // In bed during a nap, the dangers elsewhere are out of reach: the ladder rests until the child is up.
      if (this.nap.voiceOff) Object.assign(s, { P: 0, R: 0, Rraw: 0, climbNear: false });
      this._ladder(z, s, now, child);
      if (child && (s.dEff < CFG.governor.nearM || s.eta < CFG.governor.nearEtaS)) near = true;
      if (s.state !== 'watch') near = true;
      if (child && s.supervised && s.Rraw >= CFG.ladder.voiceOn) shadow = true;
      if (!top || RANK[s.state] > RANK[top.s.state] || (RANK[s.state] === RANK[top.s.state] && s.R > top.s.R)) top = { z, s };
    }
    this._sos(now, child);
    this._fall(now, child, posture, nearD);
    this._exit(now, child, adults, posture, nearD);
    this._nap(now, child, posture, nearD);
    const al = this.alone.step(now, { childSeen: !!child, adultInView: adults.length > 0 || now < this.sup.hereUntil, paused: this.nap.voiceOff });
    if (al) this.emit({ ...al, now });
    this._climb(now, child, posture, nearD);
    this._accumulate(now, child, nearD);
    const status = this._status(now, child, adults, top, nearD, shadow, waterLive, vis.length, posture);
    return { now, child, adults, people: vis.length, nearAdult, nearD, stage, posture, liftM: child ? this.posture.liftM : null, reaching, top, near, status, waterLive };
  }

  _geometry(z, s, hz, child, cf, stage, posture, nearD, waterLive, now) {
    const R = CFG.reach, PR = CFG.pReach;
    let dFloor, nearPt = null;
    if (cf && s.seg) { nearPt = nearestOnSeg(cf, s.seg[0], s.seg[1]); dFloor = dist(cf, nearPt); }
    else {
      const p = child.person.foot, asp = this.floor?.aspect || 16 / 9;
      const dx = Math.max(z.x0 - p.x, 0, p.x - z.x1) * asp, dy = Math.max(z.y0 - p.y, 0, p.y - z.y1);
      const scale = (cf && this.floor?.scaleAt(cf.x, cf.z)) || 0.25;
      dFloor = Math.hypot(dx, dy) / scale;
    }
    const inside = child.person.ext.some(p => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1);
    const contact = inside && dFloor < R.contactM;
    const dEff = contact ? 0 : Math.max(0, dFloor - R.childArmM);
    let vToward = 0;
    if (nearPt && dFloor > 1e-3) vToward = (child.vel.x * (nearPt.x - cf.x) + child.vel.z * (nearPt.z - cf.z)) / dFloor;
    const eta = dEff <= 0 ? 0 : (vToward > PR.minApproach ? dEff / vToward : Infinity);
    const tau = z.tauS || PR.tauS;
    const linger = vToward < -PR.minApproach ? 0 : clamp(1 - dEff / PR.lingerM, 0, 1);
    let P = dEff <= 0 ? 1 : Math.max(isFinite(eta) ? Math.exp(-eta / tau) : 0, linger);
    if (z.kind === 'water' && waterLive && vToward > 0) P = Math.min(1, P + CFG.sound.waterBoost);
    // Climbing next to a window, balcony door or stairs: the child is already there.
    const climbNear = posture === 'climb' && CFG.climb.kinds.includes(z.kind) && dFloor <= CFG.climb.nearM;
    if (climbNear) P = 1;
    const A = hz.A[stage] ?? 1;
    // An adult counts if within reach, or able to get to the child before the child reaches the hazard; less so
    // just after a distraction sound. A child in an adult's arms is with that adult: never an alarm.
    const sup = this.sup.judge(now, nearD, eta, posture), G = sup.G, S = this.severity(z, hz);
    // Name the distraction when it changed the answer: the adult would have counted fully without it.
    const distraction = sup.distracted && this.sup.judge(now, nearD, eta, posture, true).supervised ? this.sup.cause : null;
    Object.assign(s, { S, P, A, G, Rraw: S * P * A, R: S * P * A * G, dFloor, dEff, eta, vToward, contact,
      supervised: sup.supervised, supReason: sup.reason, near: nearPt, climbNear, adultD: nearD, distraction });
    s.why = whyOf(s, { label: labelOf(z), kind: z.kind, state: this.states.get(z.id), cooking: z.kind === 'stove' && this.listening && this.cooking(now), posture });
  }

  _ladder(z, s, now, child) {
    const L = CFG.ladder, R = s.R, prev = s.state, label = labelOf(z);
    s.overVoice = R >= L.voiceOn ? s.overVoice + 1 : 0;
    s.aboveSince = R >= L.notice ? (s.aboveSince ?? now) : null;
    const hold = z.holdMs ?? L.noticeHoldMs;
    let next = 'watch';
    if (s.overVoice >= L.voiceFrames || (s.climbNear && R >= L.voiceOn)) next = 'voice';
    else if (prev === 'voice' && R >= L.voiceOff) next = 'voice';
    else if (s.aboveSince != null && now - s.aboveSince >= hold) next = 'notice';
    else if (prev !== 'watch' && R >= L.quiet) next = 'notice';

    if (prev === 'watch' && next !== 'watch') {
      if (s.pendingEnd != null) s.pendingEnd = null; // A relapse within the hold: the same event continues.
      else {
        Object.assign(s, { activeSince: now, escalated: false, acked: null, voiced: false, voiceAt: null, dAtVoice: null, turnedBack: false, skipped: false });
        this.stats.notices++;
        s.escMs = s.climbNear ? CFG.climb.escalateMs : L.escalateMs;
        this.emit({ type: 'start', zone: z, s, label, now, eta: s.eta, dEff: s.dEff, climb: s.climbNear, distraction: s.distraction });
      }
    }
    const lastVoice = s.voiceTimes.length ? s.voiceTimes[s.voiceTimes.length - 1] : -Infinity;
    if (next === 'voice' && prev !== 'voice' && now - lastVoice >= L.revoiceMs) {
      s.voiceTimes = s.voiceTimes.filter(t => now - t < CFG.voiceBudget.windowMs);
      if (s.voiceTimes.length < CFG.voiceBudget.max) {
        s.voiceTimes.push(now);
        Object.assign(s, { voiced: true, voiceAt: now, dAtVoice: s.dEff });
        this.stats.voicePrompts++;
        if (s.G < 1) this.stats.voiceSupervised++;
        this.emit({ type: 'voice', zone: z, s, label, now, left: CFG.voiceBudget.max - s.voiceTimes.length, climb: s.climbNear });
      } else if (!s.skipped) {
        s.skipped = true; this.stats.voiceSkipped++;
        this.emit({ type: 'voice-skipped', zone: z, s, label, now });
      }
    }
    if (s.climbNear) s.escMs = Math.min(s.escMs ?? L.escalateMs, CFG.climb.escalateMs);
    if (next !== 'watch' && !s.acked && !(s.fineUntil > now) && !s.escalated && s.activeSince != null && now - s.activeSince >= (s.escMs ?? L.escalateMs)) {
      s.escalated = true;
      this.emit({ type: 'escalate', zone: z, s, label, now, afterS: Math.round((s.escMs ?? L.escalateMs) / 1000) });
    }
    if (prev !== 'watch' && next === 'watch') s.pendingEnd = now;
    if (next === 'watch' && s.pendingEnd != null && now - s.pendingEnd >= (L.endHoldMs ?? 0)) {
      // Out of view, Nazar cannot say the child stopped: it says what it saw.
      const outcome = !child && z.kind === 'exit' ? 'Out of view at the door' : s.voiced ? (child ? 'Stopped after the voice' : 'Left the view after the voice')
        : s.supervised ? 'An adult stepped in' : s.acked ? `${s.acked} went to help` : child ? 'Moved away' : 'Left the view';
      s.pendingEnd = null; s.activeSince = null;
      this.emit({ type: 'end', zone: z, s, label, now, outcome });
    }
    // Did the voice turn the child back? Checked for 5 s after it plays.
    if (s.voiced && !s.turnedBack && s.voiceAt != null && now - s.voiceAt < 5000 && isFinite(s.dEff) && s.dEff > s.dAtVoice + 0.25) {
      s.turnedBack = true;
      this.emit({ type: 'turned-back', zone: z, s, label, now, after: (now - s.voiceAt) / 1000 });
    }
    s.state = next;
  }

  // The main door (FEATURES B13): out of view after an open main door is itself the alarm.
  _exit(now, child, adults, posture, nearD) {
    const exits = this.zones.filter(z => z.kind === 'exit').map(z => {
      const st = this.states.get(z.id);
      return { id: z.id, z, label: labelOf(z), open: st !== 'closed', known: st === 'open', d: child ? this.zs.get(z.id)?.dFloor ?? Infinity : Infinity };
    });
    if (!exits.length && !this.exits.gone) return;
    const ins = { childSeen: !!child, exits, adultInReach: nearD <= CFG.reach.adultReachM || posture === 'carried', adultsInView: adults.length > 0 };
    for (const e of this.exits.step(now, ins)) this.emit({ ...e, zone: e.exit.z, label: e.exit.label, now });
  }

  // Nap mode (FEATURES B14): in bed when the hips are over the bed and the child is lying, sitting or raised on it.
  _nap(now, child, posture, nearD) {
    if (!this.nap.on) return;
    const beds = this.zones.filter(z => z.kind === 'bed'), hip = child?.person.hip;
    const bed = hip && beds.find(z => hip.x >= z.x0 && hip.x <= z.x1 && hip.y >= z.y0 && hip.y <= z.y1);
    const raised = (this.posture.liftM ?? 0) >= 0.2;
    const inBed = !!bed && (posture === 'lying' || posture === 'sit' || posture === 'crawl' || raised);
    const ins = { seen: !!child, posture, inBed, standing: inBed && raised && posture !== 'sit' && posture !== 'lying',
      edgeD: bed ? this.zs.get(bed.id)?.dFloor ?? Infinity : Infinity, adultInReach: nearD <= CFG.reach.adultReachM };
    const z = bed || beds[0] || null;
    for (const e of this.nap.step(now, ins)) this.emit({ ...e, zone: z, label: z ? labelOf(z) : 'Bed', now });
  }

  // A fall seen in the pose (FEATURES B8): SOS without a thud; with a thud as well, the reason says both.
  _fall(now, child, posture, nearD) {
    if (posture === 'climb') this.climbSeen = now;
    if (posture === 'carried' || nearD <= CFG.reach.adultReachM) this.heldSeen = now;
    const p = child?.person;
    const ins = { seen: !!child, hipY: p?.hip?.y, bodyH: p?.h, at: child?.floor || null, posture, climbed: now - this.climbSeen < 2000, held: now - this.heldSeen < 1500 };
    for (const e of this.falls.step(now, ins)) {
      if (e.type === 'fall-check') { this.emit({ type: 'fall-check', now }); continue; }
      if (now - this.snd.sosAt < 15000) continue;
      const cause = now - this.snd.thudAt < 10000 ? 'both' : 'fall';
      Object.assign(this.snd, { armed: false, sosAt: now, sosCause: cause });
      this.emit({ type: 'sos', now, cause });
    }
  }

  _sos(now, child) {
    const so = this.snd;
    if (!so.armed) return;
    const since = now - so.thudAt;
    if (since > CFG.sos.watchMs) { so.armed = false; return; }
    // The first second after the thud is the fall itself settling. After that, any 3 s without movement within the
    // watch window raise the SOS.
    if (since < CFG.sos.settleMs + CFG.sos.stillMs) return;
    const recent = this.childLog.filter(p => p.t >= Math.max(so.thudAt + CFG.sos.settleMs, now - CFG.sos.stillMs));
    let still = true;
    if (recent.length >= 3) {
      let m = 0;
      for (const p of recent) m = Math.max(m, Math.hypot(p.x - recent[0].x, p.z - recent[0].z));
      still = m < CFG.sos.stillM;
    }
    if (still) {
      const cause = now - this.falls.lastFallAt < 10000 ? 'both' : 'thud';
      Object.assign(so, { armed: false, sosAt: now, sosCause: cause });
      this.falls.clear();
      this.emit({ type: 'sos', now, cause });
    }
  }

  soundCue(group, label, now) {
    const so = this.snd;
    const last = this.childLog[this.childLog.length - 1];
    const childRecent = !!last && now - last.t < 5000;
    if (group === 'water') {
      const first = now - so.waterAt > 15000; so.waterAt = now;
      if (first) this.emit({ type: 'sound', group, label, now, text: 'Running water heard' });
    } else if (group === 'thud') {
      if (now - so.thudAt > 4000) {
        so.thudAt = now; so.armed = childRecent;
        this.emit({ type: 'sound', group, label, now, text: childRecent ? 'Thud heard. Checking for movement.' : 'Thud heard' });
      }
    } else if (group === 'cry') {
      if (now - so.cryAt > 30000) { so.cryAt = now; this.emit({ type: 'sound', group, label, now, text: 'Crying heard' }); }
    } else if (group === 'smoke') {
      if (now - so.smokeAt > 30000) { so.smokeAt = now; this.emit({ type: 'alarm', group, label, now, text: 'Smoke alarm heard' }); }
    } else if (group === 'cooking') {
      if (now - so.cookAt > 10 * 60000) this.emit({ type: 'sound', group, label, now, text: 'Cooking heard' });
      so.cookAt = now;
    } else if (group === 'breaking') {
      // A notice only with the child in view: glass breaking near a toddler needs a look.
      if (now - so.breakAt > 30000) { so.breakAt = now; this.emit({ type: 'sound', group, label, now, text: 'Something broke', notice: childRecent }); }
    }
    // A doorbell, a phone or a cooker whistle: adults count for less for 90 s (supervision.js). One message per window.
    if (group === 'distraction' || (group === 'cooking' && /whistle/i.test(label))) {
      const cause = DISTRACTION_CAUSE[label] || 'A distraction', fresh = !this.sup.distracted(now);
      this.sup.distract(now, cause);
      if (fresh) this.emit({ type: 'sound', group: 'distraction', label, now, text: `${cause} heard. Watching more closely for 90 s.` });
    }
  }

  // "It's fine" from a family phone that looked (FEATURES C9): the alert's hazard stays quiet on phones for 2 minutes
  // and does not escalate. The voice in the room stays armed. Returns the hazard, or null if the event is not one.
  fine(by, now, eventId) {
    for (const z of this.zones) {
      const s = this.zs.get(z.id);
      if (s && eventId && s.eventId === eventId) { s.acked ||= by; Object.assign(s, { fineUntil: now + FINE_MS, fineBy: by, fineAt: now }); return z; }
    }
    return null;
  }
  quiet(zoneId, now) { return this.zs.get(zoneId)?.fineUntil > now; }

  acknowledge(by, now) {
    let any = false;
    for (const s of this.zs.values()) if ((s.state !== 'watch' || s.pendingEnd != null) && !s.acked) { s.acked = by; any = true; }
    this.ack = { by, at: now };
    this.emit({ type: 'ack', by, now, any });
  }

  _accumulate(now, child, nearD) {
    const st = this.stats, dt = st.last != null ? Math.min(1000, now - st.last) : 0;
    st.last = now;
    if (!child) { st.aloneRun = 0; return; }
    st.childMs += dt;
    if (nearD <= CFG.reach.adultReachM) st.aloneRun = 0;
    else { st.aloneMs += dt; st.aloneRun += dt; st.longestAlone = Math.max(st.longestAlone, st.aloneRun); }
  }

  // Climbing away from the climb hazards with no adult in reach: one notice per climb, over once the child has been
  // down, picked up or out of view for the end hold.
  _climb(now, child, posture, nearD) {
    const nearHaz = this.zones.some(z => this.zs.get(z.id)?.climbNear);
    const on = posture === 'climb' && !nearHaz && !(nearD <= CFG.reach.adultReachM);
    const ev = this.climbEv;
    if (on) {
      if (!ev) { this.climbEv = { since: now, offSince: null, eventId: null }; this.stats.notices++; this.emit({ type: 'climb', now, ev: this.climbEv }); }
      else ev.offSince = null;
    } else if (ev) {
      ev.offSince ??= now;
      if (now - ev.offSince >= CFG.ladder.endHoldMs) {
        const outcome = !child ? 'Left the view' : posture === 'carried' ? 'Picked up by an adult'
          : posture !== 'climb' ? 'Climbed down' : nearHaz ? 'Climbed next to a window or balcony door' : 'An adult stepped in';
        this.climbEv = null;
        this.emit({ type: 'climb-end', now, ev, outcome });
      }
    }
  }

  _status(now, child, adults, top, nearD, shadow, waterLive, people, posture) {
    const st = this._statusEn(now, child, adults, top, nearD, shadow, waterLive, people, posture);
    st.hi = st.hi ? STATUS_HI[st.hi[0]]({ name: this.profile.name, ...st.hi[1] }) : null;
    return st;
  }

  // The status in English, with st.hi = [key, vars] for STATUS_HI (i18n.js).
  _statusEn(now, child, adults, top, nearD, shadow, waterLive, people, posture) {
    const name = this.profile.name || 'Your child';
    if (now - this.snd.sosAt < 15000) return { level: 'sos', title: 'SOS: possible fall', detail: `${SOS_WHY[this.snd.sosCause] || SOS_WHY.thud} from ${name}. Every family phone alerted.`, hi: ['sos', { cause: this.snd.sosCause }] };
    if (this.nap.voiceOff && child) {
      const bed = this.zones.find(z => z.kind === 'bed'), where = theName(bed ? labelOf(bed) : 'Bed'), b = { kind: 'bed', label: bed ? labelOf(bed) : 'Bed' };
      if (this.nap.phase === 'edge' && now - this.nap.edgeAt < 10000) return { level: 'notice', title: `Near the edge of ${where}`, detail: `${name} is up at the edge. Phones at home alerted; the voice stays off.`, zoneId: bed?.id, hi: ['napEdge', b] };
      if (this.nap.phase !== 'asleep') return { level: 'watch', title: `${name} is waking up`, detail: `Nap mode. Phones at home were told. The voice stays off until ${name} is off ${where}.`, hi: ['napWaking', b] };
      return { level: 'calm', title: `${name} is asleep`, detail: `Nap mode, ${this.nap.minutes(now)} min. The voice is off so it does not wake ${name}.`, hi: ['asleep', { min: this.nap.minutes(now) }] };
    }
    const gone = this.exits.goneS(now);
    if (gone != null) return { level: 'escalate', title: `${name} may have gone out`, detail: `Last seen at the open ${theName(this.exits.gone.exit.label).replace(/^the /, '')} ${gone} s ago. Every family phone alerted.`, zoneId: this.exits.gone.exit.id, hi: ['gone', { kind: this.exits.gone.exit.kind, label: this.exits.gone.exit.label, goneS: gone }] };
    const esc = this.zones.find(z => { const s = this.zs.get(z.id); return s && s.escalated && s.state !== 'watch'; });
    if (esc) {
      const escS = Math.round((this.zs.get(esc.id).escMs ?? CFG.ladder.escalateMs) / 1000);
      return { level: 'escalate', title: `No answer: ${labelOf(esc)}`, detail: `Nobody answered for ${escS} s. Every family phone is ringing.`, zoneId: esc.id, hi: ['noAnswer', { kind: esc.kind, label: labelOf(esc), escS }] };
    }
    // Quiet after "It's fine", until the voice speaks again.
    if (top && top.s.state !== 'watch' && top.s.fineUntil > now && !(top.s.voiceAt > top.s.fineAt)) {
      const leftS = Math.ceil((top.s.fineUntil - now) / 1000);
      return { level: 'watch', title: `${top.s.fineBy} checked: it’s fine`, detail: `Phones stay quiet about ${theName(labelOf(top.z))} for ${leftS} s. The voice in the room stays on.`, zoneId: top.z.id,
        hi: ['fine', { kind: top.z.kind, label: labelOf(top.z), by: top.s.fineBy, leftS }] };
    }
    if (top && top.s.state === 'voice') return {
      level: 'voice', title: `${name}, ruko!`, zoneId: top.z.id,
      detail: `${sentence(top.s.why, name)} ${top.s.skipped ? 'Voice limit reached here, so only phones were alerted.' : 'Voice playing in the room.'}${top.s.acked ? ` ${top.s.acked} is going.` : ' Every family phone alerted.'}`,
      hi: ['voice', { why: top.s.why, skipped: !!top.s.skipped, acked: top.s.acked || '' }],
    };
    if (top && top.s.state === 'notice') return {
      level: 'notice', title: `${top.s.climbNear ? 'Climbing next to' : top.s.vToward > 0.05 ? 'Heading to' : 'Near'} ${theName(labelOf(top.z))}`, zoneId: top.z.id,
      detail: `${sentence(top.s.why, name)} ${top.s.acked ? `${top.s.acked} is going.` : 'Nearest family phone alerted.'}`,
      hi: ['notice', { kind: top.z.kind, label: labelOf(top.z), climb: !!top.s.climbNear, toward: top.s.vToward > 0.05, why: top.s.why, acked: top.s.acked || '' }],
    };
    if (posture === 'climb') return nearD <= CFG.reach.adultReachM
      ? { level: 'calm', title: 'Adult in reach', detail: `${name} is climbing, and an adult can step in. Staying silent.`, hi: ['climbAdult', {}] }
      : { level: 'notice', title: `${name} is climbing`, detail: 'Not next to a window, balcony door or stairs. Nearest family phone alerted.', hi: ['climb', {}] };
    if (waterLive && child && !(nearD <= CFG.reach.adultReachM)) return { level: 'notice', title: 'Running water heard', detail: `${name} is in the room with no adult in reach.`, hi: ['water', {}] };
    if (shadow) return { level: 'calm', title: 'Adult in reach', detail: `${name} is close to a hazard, but an adult can step in. Staying silent.`, hi: ['shadow', {}] };
    if (child && this.sup.distracted(now)) return { level: 'watch', title: 'Watching more closely', detail: `${this.sup.cause} heard. Watching more closely for ${this.sup.leftS(now)} s.`, hi: ['distracted', { cause: this.sup.cause, leftS: this.sup.leftS(now) }] };
    if (child) {
      const withAdult = nearD <= CFG.reach.adultReachM;
      const here = now < this.sup.hereUntil, far = adults.length && isFinite(nearD) ? nearD.toFixed(1) : null;
      return { level: 'watch', title: 'Watching', detail: withAdult ? `${name} is with an adult.` : here ? `An adult said they are here. ${name} is in view.` : far ? `${name} is in view. Nearest adult ${far} m away.` : `${name} is in view, with no adult nearby.`,
        hi: ['watching', { withAdult, here, nearD: far }] };
    }
    if (people) return { level: 'watch', title: 'Watching', detail: 'Looking for the child among the people in view.', hi: ['looking', {}] };
    return { level: 'idle', title: 'Watching', detail: 'The room is empty.', hi: ['empty', {}] };
  }
}

// Compute governor: frame rate follows risk, trimmed by battery and device pressure.
export class Governor {
  constructor() {
    this.tier = 'idle'; this.fps = CFG.governor.idle; this.last = -1e9; this.lastPeople = -1e9; this.why = '';
    this.battery = null; this.pressure = null; this.minFps = 0;
    try { navigator.getBattery?.().then(b => { this.battery = b; }).catch(() => {}); } catch {}
    try {
      if ('PressureObserver' in window) {
        this.po = new window.PressureObserver(recs => { const r = recs[recs.length - 1]; if (r) this.pressure = r.state; });
        this.po.observe('cpu', { sampleInterval: 10000 }).catch(() => {});
      }
    } catch {}
  }
  update(now, snap) {
    if (snap.people > 0) this.lastPeople = now;
    let tier = now - this.lastPeople < CFG.governor.idleAfterMs ? 'present' : 'idle';
    if (snap.near && snap.child) tier = 'hazard';
    let fps = CFG.governor[tier], why = '';
    if (this.pressure === 'critical') { fps = Math.min(fps, 5); why = 'device under heavy load'; }
    else if (this.pressure === 'serious' && tier === 'hazard') { fps = 15; why = 'device warm'; }
    const b = this.battery;
    if (b && !b.charging && b.level < 0.15 && fps > CFG.governor.present) { fps = CFG.governor.present; why = 'battery very low'; }
    else if (b && !b.charging && b.level < 0.2 && fps > 15) { fps = 15; why = 'battery low'; }
    if (this.minFps > fps && this.pressure !== 'critical') { fps = this.minFps; why = why || 'measuring the room'; }
    this.tier = tier; this.fps = fps; this.why = why;
  }
  // A floor on the frame rate while setup measures the room; 0 removes it.
  setMin(fps) { this.minFps = fps; if (fps > this.fps) this.fps = fps; }
  due(now) { return now - this.last >= 1000 / this.fps - 4; }
  mark(now) { this.last = now; }
  stop() { try { this.po?.disconnect(); } catch {} }
}
