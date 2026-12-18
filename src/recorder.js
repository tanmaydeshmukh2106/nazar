// Event log with ghost replays: keypoints only, never video.
import { CFG } from './config.js';

function pack(pts) {
  const a = new Float32Array(66);
  pts.forEach((p, i) => { a[2 * i] = p.v > 0.5 ? p.x : NaN; a[2 * i + 1] = p.v > 0.5 ? p.y : NaN; });
  return a;
}

export class Recorder {
  // Event ids carry a tag for this session, so a family phone asking for an older alert's recording after a restart
  // never gets a newer event that happens to have the same number.
  constructor() {
    this.buf = []; this.events = []; this.open = new Set(); this.last = -1e9; this.seq = 1; this.version = 0;
    this.tag = Math.random().toString(36).slice(2, 7);
  }

  push(now, tracks) {
    if (now - this.last < 60) return;
    this.last = now;
    const f = { t: now, people: [] };
    for (const t of tracks) if (t.visible) f.people.push({ role: t.role, pts: pack(t.person.pts) });
    this.buf.push(f);
    while (this.buf.length && now - this.buf[0].t > CFG.replay.preMs) this.buf.shift();
    for (const ev of this.open) {
      ev.frames.push(f);
      const until = ev.endT != null ? ev.endT + CFG.replay.postMs : ev.t + CFG.replay.maxMs;
      if (now >= until || now - ev.t >= CFG.replay.maxMs) { ev.recording = false; this.open.delete(ev); }
    }
  }

  begin(info, now, zones) {
    const ev = {
      id: `e${this.tag}-${this.seq++}`, t: now, wall: Date.now(), endT: null, outcome: '', level: 'notice', voice: false,
      acked: null, recording: true, zones: (zones || []).map(z => ({ ...z })), frames: this.buf.slice(), ...info,
    };
    this.events.unshift(ev);
    this.open.add(ev);
    this.version++;
    return ev;
  }

  end(id, now, patch = {}) {
    const ev = this.get(id);
    if (ev) { Object.assign(ev, patch); if (ev.endT == null) ev.endT = now; this.version++; }
    return ev;
  }

  patch(id, patch) {
    const ev = this.get(id);
    if (ev) { Object.assign(ev, patch); this.version++; }
    return ev;
  }

  get(id) { return this.events.find(e => e.id === id); }
}
