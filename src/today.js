// Today (FEATURES C3): where the child spent time on the floor map, where near misses started, and the top risk of
// the last 2 minutes, drawn like a seismograph. Pure: no DOM, tested in Node.
export const CELL_M = 0.25, TRACE_MS = 120000, TRACE_STEP_MS = 100;

export class Today {
  constructor() { this.reset(); }
  reset() { this.cells = new Map(); this.dots = []; this.trace = []; this.at = null; }
  // Every analysed frame: the child's floor point ({ x, z } in metres) or null, and the top risk R. The time since
  // the last frame goes to the child's cell; a gap over 1 s (a pause, a hidden tab) counts as 1 s.
  frame(now, p, R = 0) {
    if (this.at != null && now < this.at) this.reset();   // a new session or a restarted clock
    if (p && this.at != null) {
      const k = `${Math.floor(p.x / CELL_M)},${Math.floor(p.z / CELL_M)}`;
      this.cells.set(k, (this.cells.get(k) || 0) + Math.min(now - this.at, 1000));
    }
    this.at = now;
    const last = this.trace[this.trace.length - 1];
    if (!last || now - last.t >= TRACE_STEP_MS) this.trace.push({ t: now, R });
    else last.R = Math.max(last.R, R);   // one point per 100 ms keeps its highest risk
    while (this.trace.length && this.trace[0].t < now - TRACE_MS) this.trace.shift();
  }
  // Where a near miss started (its first notice).
  mark(p, kind) {
    if (!p) return;
    this.dots.push({ x: p.x, z: p.z, kind });
    if (this.dots.length > 200) this.dots.shift();
  }
  // For the map: cells { x, z, w, f } (corner, size, share of the longest stay, 0 to 1) and the near-miss dots.
  view() {
    let max = 0;
    for (const ms of this.cells.values()) max = Math.max(max, ms);
    const cells = [];
    for (const [k, ms] of this.cells) {
      if (ms < 200) continue;   // passing through is not a stay
      const [i, j] = k.split(',').map(Number);
      cells.push({ x: i * CELL_M, z: j * CELL_M, w: CELL_M, f: ms / max });
    }
    return { cells, dots: this.dots };
  }
}
