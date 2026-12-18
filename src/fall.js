// Fall from posture (FEATURES B8): the hips drop by more than a quarter of the child's height in the picture within
// 0.5 s, then the child stays low (lying, or crawl-like on the floor) and still for 5 s: SOS, even without a thud.
// After a climb, low and still for 1.5 s first asks the phones to check (climbing down and standing up is not a
// fall). A drop while an adult holds the child or is within reach is an adult putting the child down, not a fall.
// Image y grows downward. Pure.
export const FALL = { dropFrac: 0.25, dropMs: 500, settleMs: 1000, checkMs: 1500, stillMs: 5000, stillM: 0.15, watchMs: 12000 };
const LOW = new Set(['lying', 'crawl']);

export class FallWatch {
  constructor() { this.hist = []; this.fall = null; this.lastFallAt = -Infinity; }
  // hipY, bodyH: image units; at: floor point { x, z } in metres; climbed: the child was climbing just before;
  // held: the child was in an adult's arms, or an adult was within reach, just before.
  step(now, { seen, hipY, bodyH, at, posture, climbed, held }) {
    const out = [];
    if (!seen || hipY == null || !(bodyH > 0)) return out;
    this.hist.push({ t: now, y: hipY, h: bodyH });
    while (now - this.hist[0].t > FALL.dropMs) this.hist.shift();
    const f = this.fall;
    if (!f) {
      if (held) { this.hist = [this.hist[this.hist.length - 1]]; return out; }   // the drop starts after the adult lets go
      let top = this.hist[0];
      for (const p of this.hist) if (p.y < top.y) top = p;
      if (hipY - top.y > FALL.dropFrac * top.h) {
        this.fall = { at: now, path: [], climbed: !!climbed, checked: false }; this.lastFallAt = now; this.hist = [];
      }
      return out;
    }
    if (now - f.at > FALL.watchMs) { this.fall = null; return out; }
    if (now - f.at < FALL.settleMs) return out;
    if (!LOW.has(posture) || !at) { f.path = []; return out; }
    f.path.push({ t: now, x: at.x, z: at.z });
    while (now - f.path[0].t > FALL.stillMs) f.path.shift();
    const moved = Math.max(...f.path.map(p => Math.hypot(p.x - f.path[0].x, p.z - f.path[0].z)));
    if (moved >= FALL.stillM) { f.path = [f.path[f.path.length - 1]]; return out; }   // moving: stillness starts again
    const span = now - f.path[0].t;
    if (f.climbed && !f.checked && span >= FALL.checkMs) { f.checked = true; out.push({ type: 'fall-check' }); }
    if (span >= FALL.stillMs - 150) { this.fall = null; out.push({ type: 'fall-sos' }); }
    return out;
  }
  clear() { this.fall = null; }
}
