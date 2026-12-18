// Nap mode (FEATURES B14). While the child sleeps on a bed (or the nap spot), the voice in the room stays off so it
// does not wake them. Sitting up for 3 s: "waking up" to the phones at home. Standing on the bed, or sitting within
// 0.25 m of its edge: "near the edge" (at most once a minute). Off the bed with no adult in reach (one who is only in
// view cannot step in): the voice comes back on and the normal ladder runs. Off the bed with an adult in reach for
// 2 minutes: nap mode ends. Pure.
export const NAP = { wakeMs: 3000, edgeM: 0.25, edgeEveryMs: 60000, offAfterMs: 120000, leftMs: 1500 };

export class Nap {
  constructor() { this.set(false, 0); }
  set(on, now) {
    Object.assign(this, { on: !!on, since: on ? now : null, phase: on ? 'asleep' : 'off', sitSince: null, woke: false, edgeAt: -Infinity, withAdultSince: null, outSince: null });
  }
  // The voice stays off from the start of the nap until the child has left the bed.
  get voiceOff() { return this.on && this.phase !== 'up'; }
  minutes(now) { return this.since == null ? 0 : Math.floor((now - this.since) / 60000); }

  // posture: the posture label; inBed: the child is on the bed; standing: upright on it; edgeD: metres to its edge.
  step(now, { seen, posture, inBed, standing, edgeD = Infinity, adultInReach }) {
    const out = [];
    if (!this.on || !seen) return out;
    if (inBed) {
      this.withAdultSince = null; this.outSince = null;
      if (this.phase === 'up') this.phase = 'asleep';
      // Lying is asleep. On a bed, lying reads much like crawling (both low over the mattress), so only sitting
      // up or standing counts as waking.
      if (posture === 'lying') { this.sitSince = null; this.woke = false; this.phase = 'asleep'; }
      else if (posture === 'sit' || standing) {
        this.sitSince ??= now;
        if (!this.woke && now - this.sitSince >= NAP.wakeMs) { this.woke = true; this.phase = 'waking'; out.push({ type: 'nap-waking' }); }
      }
      if ((standing || (posture === 'sit' && edgeD <= NAP.edgeM)) && now - this.edgeAt >= NAP.edgeEveryMs) {
        this.edgeAt = now; this.phase = 'edge'; out.push({ type: 'nap-edge' });
      }
      return out;
    }
    // Off the bed only after 1.5 s, so a change of posture on the bed is not read as leaving it.
    this.outSince ??= now;
    if (this.phase !== 'up' && !adultInReach && now - this.outSince >= NAP.leftMs) { this.phase = 'up'; out.push({ type: 'nap-left' }); }
    if (adultInReach) {
      this.withAdultSince ??= now;
      if (now - this.withAdultSince >= NAP.offAfterMs) { this.set(false, now); out.push({ type: 'nap-off' }); }
    } else this.withAdultSince = null;
    return out;
  }
}
