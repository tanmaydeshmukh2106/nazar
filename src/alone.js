// Child alone, and who is watching (FEATURES B7). Pure.
export const ALONE = { choices: [30, 60, 120], defaultS: 60, everyMs: 10 * 60000, watchMs: 20 * 60000 };

// A child in view with no adult in view for `afterS`: one notice, then at most one every 10 minutes.
export class AloneWatch {
  constructor(afterS = ALONE.defaultS) { this.afterS = afterS; this.since = null; this.lastAt = -Infinity; }
  step(now, { childSeen, adultInView, paused = false }) {
    if (!childSeen || adultInView || paused) { this.since = null; return null; }
    this.since ??= now;
    const secs = (now - this.since) / 1000;
    if (secs < this.afterS || now - this.lastAt < ALONE.everyMs) return null;
    this.lastAt = now;
    return { type: 'alone', secs: Math.round(secs) };
  }
  reset() { this.since = null; }
}

export const aloneFor = secs => secs < 90 ? `${Math.round(secs)} s` : `${Math.round(secs / 60)} min`;

// One family phone at a time can say "I'm watching". It lapses after 20 minutes, when that phone leaves,
// or when it switches to Away. `phone` is that phone's entry now (or null).
export function watching(w, phone, now) {
  return !!w && !!phone && phone.presence !== 'away' && now - w.at < ALONE.watchMs;
}
export const watchLeft = (w, now) => Math.max(0, Math.ceil((w.at + ALONE.watchMs - now) / 60000));
