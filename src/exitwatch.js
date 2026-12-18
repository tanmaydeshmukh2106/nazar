// Main door watch (FEATURES B13). Losing sight of the child is itself the alarm when they were last seen within 1 m
// of an open main door with no adult in reach, and stay out of view for 10 s. A main door taught and seen open for
// 2 minutes, with the child in view and no adult, gets a nudge at most every 30 minutes. Pure.
export const EXIT = { nearM: 1.0, goneMs: 10000, openNudgeMs: 120000, nudgeEveryMs: 30 * 60000 };

export class ExitWatch {
  constructor() { this.last = null; this.gone = null; this.openSince = new Map(); this.nudged = new Map(); }

  // exits: [{ id, open (not known to be closed), known (seen open), d (the child's floor distance in m) }].
  // Returns events: gone-out, back-in-view, exit-open.
  step(now, { childSeen, exits, adultInReach, adultsInView }) {
    const out = [];
    if (childSeen) {
      if (this.gone) { out.push({ type: 'back-in-view', exit: this.gone.exit, afterS: Math.round((now - this.gone.lastSeen) / 1000) }); this.gone = null; }
      const at = exits.find(e => e.open && e.d <= EXIT.nearM);
      this.last = { t: now, exit: at && !adultInReach ? at : null };
    } else if (this.last?.exit && !this.gone && now - this.last.t >= EXIT.goneMs) {
      this.gone = { lastSeen: this.last.t, exit: this.last.exit };
      out.push({ type: 'gone-out', exit: this.last.exit });
    }
    for (const e of exits) {
      if (!e.known) { this.openSince.delete(e.id); continue; }
      if (!this.openSince.has(e.id)) this.openSince.set(e.id, now);
      if (childSeen && !adultsInView && now - this.openSince.get(e.id) >= EXIT.openNudgeMs
        && now - (this.nudged.get(e.id) ?? -Infinity) >= EXIT.nudgeEveryMs) {
        this.nudged.set(e.id, now);
        out.push({ type: 'exit-open', exit: e });
      }
    }
    return out;
  }
  // Seconds since the child was last seen at the open main door, while that is the alarm; else null.
  goneS(now) { return this.gone ? Math.round((now - this.gone.lastSeen) / 1000) : null; }
}
