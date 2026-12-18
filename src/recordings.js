// Event recordings (FEATURES C8): a few small snapshots around each alert, kept on the guardian phone only.
// Pure: the ring of recent frames, one event's clip, and which saved recordings to delete. A frame is { t, blob, size }.
export const REC = { fps: 2, preS: 5, postS: 5, maxS: 30, width: 320, quality: 0.6, keepDays: 7, capBytes: 200 * 1024 * 1024,
  videoMaxS: 20, videoBps: 600000, videoW: 854, videoH: 480 };

// The last `seconds` of frames, so a clip can start before the alert did.
export class Ring {
  constructor(seconds = REC.preS) { this.ms = seconds * 1000; this.frames = []; }
  push(f) {
    this.frames.push(f);
    const cut = f.t - this.ms;
    while (this.frames.length && this.frames[0].t < cut) this.frames.shift();
  }
  since(t) { return this.frames.filter(f => f.t >= t); }
  clear() { this.frames = []; }
}

// One event: the frames from 5 s before it, until 5 s after it ends, at most 30 s in all.
export class Clip {
  constructor(id, at, ring, meta = {}) {
    this.id = id; this.at = at; this.meta = meta; this.endAt = null; this.done = false;
    this.frames = ring ? ring.since(at - REC.preS * 1000) : [];
  }
  add(f) { if (!this.done) { this.frames.push(f); this.check(f.t); } }
  end(t) { if (this.endAt == null) this.endAt = t; }
  // True once complete: postS after the end, or maxS after the first frame.
  check(now) {
    const first = this.frames[0]?.t ?? this.at;
    if ((this.endAt != null && now >= this.endAt + REC.postS * 1000) || now - first >= REC.maxS * 1000) this.done = true;
    return this.done;
  }
  get bytes() { return this.frames.reduce((n, f) => n + (f.size || 0), 0); }
}

// Saved recordings ({ id, at (wall clock ms), bytes }) to delete: older than 7 days, then the oldest until the rest
// fit in the cap.
export function toPrune(list, now, capBytes = REC.capBytes) {
  const out = new Set(list.filter(r => r.at < now - REC.keepDays * 864e5).map(r => r.id));
  const kept = list.filter(r => !out.has(r.id)).sort((a, b) => a.at - b.at);
  let total = kept.reduce((n, r) => n + (r.bytes || 0), 0);
  for (const r of kept) {
    if (total <= capBytes) break;
    out.add(r.id); total -= r.bytes || 0;
  }
  return [...out];
}

// "No recordings", "1 recording, 240 KB", "12 recordings, 3.4 MB".
export function storageLine(list) {
  if (!list.length) return 'No recordings';
  const b = list.reduce((n, r) => n + (r.bytes || 0), 0);
  const size = b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${list.length} ${list.length === 1 ? 'recording' : 'recordings'}, ${size}`;
}

// The snapshot to show at time `t` of a replay: the last one taken at or before it, else the first.
export function frameAt(frames, t) {
  let k = 0;
  for (let i = 0; i < frames.length; i++) if (frames[i].t <= t) k = i; else break;
  return frames.length ? k : -1;
}
