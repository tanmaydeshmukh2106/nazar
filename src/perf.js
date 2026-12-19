// Timings for the health screen (DESIGN 4.6): each model and stage keeps its latest few hundred times, with the
// median and the 95th percentile. Pure, so it is tested in Node; vision.js and sound.js add to the shared `perf`.
export class Samples {
  constructor(n = 300) { this.n = n; this.v = []; this.i = 0; }
  add(x) {
    if (!Number.isFinite(x) || x < 0) return;
    if (this.v.length < this.n) this.v.push(x); else this.v[this.i] = x;
    this.i = (this.i + 1) % this.n;
  }
  get count() { return this.v.length; }
  // Nearest-rank quantile, so a reported p95 is a time that really happened.
  q(p) {
    if (!this.v.length) return null;
    const s = [...this.v].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  }
  get median() { return this.q(0.5); }
  get p95() { return this.q(0.95); }
}

export class Perf {
  constructor(n = 300) { this.n = n; this.s = new Map(); }
  add(name, ms) { let s = this.s.get(name); if (!s) this.s.set(name, s = new Samples(this.n)); s.add(ms); }
  get(name) { return this.s.get(name) || null; }
  // keep: stages whose samples survive, such as rare voice calls during a short benchmark.
  clear(keep = []) { for (const k of [...this.s.keys()]) if (!keep.includes(k)) this.s.delete(k); }
  drop(name) { this.s.delete(name); }
  // { name: { median, p95, count } } for every stage with at least one sample.
  summary() {
    const out = {};
    for (const [k, s] of this.s) if (s.count) out[k] = { median: s.median, p95: s.p95, count: s.count };
    return out;
  }
}
export const perf = new Perf();

// "35 s", "4 min", "2 h 05 min".
export function uptimeText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// A benchmark measures the next `ms` of guarding with fresh samples, then keeps the result.
export class Bench {
  constructor(ms = 10000) { this.ms = ms; this.at = null; this.result = null; this.done = false; }
  start(now) { this.at = now; this.result = null; this.done = false; }
  running(now) { return this.at != null && !this.done && now - this.at < this.ms; }
  left(now) { return this.running(now) ? Math.ceil((this.ms - (now - this.at)) / 1000) : 0; }
  // Call every tick; returns true once, when the run has just finished. `take()` is stored only if `ok` accepts it,
  // so a run that saw no frames (paused, tab hidden) leaves result null instead of an empty table.
  tick(now, take, ok = r => r != null) {
    if (this.at == null || this.done || now - this.at < this.ms) return false;
    const r = take();
    this.done = true; this.result = ok(r) ? r : null; return true;
  }
}

// Frames actually processed per second over the last `ms` (the governor only sets a target rate).
export class Rate {
  constructor(ms = 1500) { this.ms = ms; this.t = []; }
  add(now) { if (now < this.t[this.t.length - 1]) this.t = []; this.t.push(now); this.trim(now); }   // a clock that restarted
  trim(now) { while (this.t.length && now - this.t[0] > this.ms) this.t.shift(); }
  per(now) {
    this.trim(now);
    const n = this.t.length;
    return n < 2 ? 0 : (n - 1) * 1000 / Math.max(1, this.t[n - 1] - this.t[0]);
  }
}

// Frames and time per governor tier (idle, present, hazard), for "fps per tier" in the session report. Each frame
// counts with the wait before it, under the tier it was taken at (the tier set that wait). A gap over 2 s (a pause,
// a hidden tab) counts as 2 s.
export class Tiers {
  constructor() { this.t = {}; this.at = null; }
  frame(tier, now) {
    if (this.at != null && now >= this.at) { const x = this.t[tier] ??= { frames: 0, ms: 0 }; x.frames++; x.ms += Math.min(now - this.at, 2000); }
    this.at = now;
  }
  summary() {
    const out = {};
    for (const [k, x] of Object.entries(this.t)) out[k] = { frames: x.frames, secs: Math.round(x.ms / 100) / 10, fps: x.ms > 0 ? Math.round(x.frames / (x.ms / 1000) * 10) / 10 : 0 };
    return out;
  }
}

// Battery use from two readings { level (0 to 1), at (ms) } while not charging: % per hour, or null if too short.
export function batteryPerHour(a, b) {
  if (!a || !b || b.at - a.at < 10 * 60000) return null;
  return Math.round((a.level - b.level) * 100 / ((b.at - a.at) / 3600000) * 10) / 10;
}

const ms = s => (s ? `${s.median < 10 ? s.median.toFixed(1) : Math.round(s.median)} ms median, ${s.p95 < 10 ? s.p95.toFixed(1) : Math.round(s.p95)} ms p95` : 'Not measured');
// The session report as a Markdown table for the README (SUBMISSION section 7). r: { at, device, mode, minutes,
// timings (Perf.summary), tiers (Tiers.summary), battery: { perHour, minutes } | null, stats (engine stats) }.
export function reportTable(r) {
  const t = r.timings || {}, st = r.stats || {}, hours = r.minutes / 60;
  const tiers = ['hazard', 'present', 'idle'].filter(k => r.tiers?.[k]?.secs > 0).map(k => `${k} ${r.tiers[k].fps} fps`).join(', ');
  const rows = [
    ['Decision to voice', ms(t.speak), `${t.speak?.count || 0} voice events, timing marks in the app`],
    ['Frame to voice', ms(t.voice), 'From the start of the frame that raised the alert'],
    ['Frame to decision', ms(t.decide), 'Pose, tracking and risk for that frame'],
    ['Pose model', ms(t.pose), `${t.pose?.count || 0} frames`],
    ['Tracking and risk', ms(t.track && t.risk ? { median: t.track.median + t.risk.median, p95: t.track.p95 + t.risk.p95 } : null), 'Per frame, on the CPU'],
    ['Frame rate by tier', tiers || 'Not measured', `${Math.round(r.minutes)} min session`],
    ['Battery', r.battery ? `${r.battery.perHour} % per hour` : 'Not measured', r.battery ? `Not charging, ${Math.round(r.battery.minutes)} min` : 'Needs 10 min unplugged'],
    ['Voices', `${st.voicePrompts || 0}${hours >= 0.1 ? `, ${Math.round((st.voicePrompts || 0) / hours * 10) / 10} per hour` : ''}`, `${st.notices || 0} notices in the same time`],
    ['Voice with an adult in reach', String(st.voiceSupervised || 0), 'Target 0'],
  ];
  return [`Nazar session report, ${r.at}, ${r.mode === 'sim' ? 'demo room' : 'camera'}`, '', `Device: ${r.device}`, '',
    '| Measure | Result | How |', '|---|---|---|', ...rows.map(x => `| ${x.join(' | ')} |`)].join('\n');
}
