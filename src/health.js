// Camera health (FEATURES B9): the guardian must never fail quietly. One pure checker turns light, gravity, page
// visibility, frame times, battery and device heat into named conditions, each settled after its hold time, and
// reports when each starts and ends so the guardian can tell the family once. Tested in Node.
import { LIGHT } from './perception/light.js';

export const HEALTH = {
  lightHoldMs: 10000,   // dark or covered for this long
  movedDeg: 3,          // gravity this far from the measured reference ...
  movedHoldMs: 2000,    // ... for this long, or one knock, means the phone moved
  knock: 3,             // m/s2 of motion without gravity
  stallMs: 3000,        // no processed frame for this long while on screen: restart the camera
  lowBattery: 0.30,
  criticalBattery: 0.15,
};

// What each condition says, most serious first. `family` marks the ones the family is told about.
export const CONDITIONS = {
  covered: { level: 'escalate', title: 'Camera covered', detail: 'Something is in front of the camera, so Nazar cannot see.', family: true },
  dark: { level: 'escalate', title: 'Too dark to watch', detail: 'Turn a light on in the room; Nazar cannot see in the dark.', family: true },
  paused: { level: 'escalate', title: 'Guardian paused', detail: 'Nazar is not on screen, so it is not watching. Open it again.', family: true },
  stalled: { level: 'notice', title: 'Camera stalled', detail: 'No new pictures for 3 s. Restarting the camera.', family: false },
  moved: { level: 'notice', title: 'The phone moved', detail: 'Distances are rough until the floor is measured again.', family: true },
  batteryCritical: { level: 'notice', title: 'Battery very low', detail: 'Watching slowly to save power. Plug the phone in.', family: true },
  batteryLow: { level: 'notice', title: 'Battery low', detail: 'Plug the phone in.', family: true },
  hot: { level: 'notice', title: 'Phone is hot', detail: 'Watching more slowly while it cools down.', family: false },
};
const ORDER = Object.keys(CONDITIONS);

export class Health {
  constructor() { this.reset(); }
  reset() { this.pending = {}; this.on = new Set(); this.restarts = 0; this.movedLatched = false; }

  // The floor was measured again (or the reference changed): forget that the phone moved.
  clearMoved() { this.movedLatched = false; this.pending.moved = null; }

  // o: { now, light: { mean, std } | null, driftDeg: number | null, knockAt: number | null, hidden: bool,
  //      lastFrameAt: number | null, battery: { known, level, charging } | null, pressure: string | null }
  // Returns { started: [id], ended: [id] }.
  update(o) {
    const H = HEALTH, now = o.now, raw = {};
    const l = o.light;
    raw.covered = !!l && l.std < LIGHT.coveredStd && l.mean < LIGHT.coveredMean;
    raw.dark = !!l && !raw.covered && l.mean < LIGHT.darkMean;
    raw.paused = !!o.hidden;
    raw.stalled = !o.hidden && o.lastFrameAt != null && now - o.lastFrameAt > H.stallMs;
    const tilted = o.driftDeg != null && o.driftDeg > H.movedDeg, knocked = o.knockAt != null && now - o.knockAt < 1000;
    const b = o.battery;
    const draining = !!b?.known && b.charging === false && typeof b.level === 'number';
    raw.batteryCritical = draining && b.level < H.criticalBattery;
    raw.batteryLow = draining && !raw.batteryCritical && b.level < H.lowBattery;
    raw.hot = o.pressure === 'serious' || o.pressure === 'critical';

    const hold = { covered: H.lightHoldMs, dark: H.lightHoldMs, moved: H.movedHoldMs };
    const want = new Set();
    for (const id of ORDER) {
      if (id === 'moved') continue;
      if (!raw[id]) { this.pending[id] = null; continue; }
      this.pending[id] ??= now;
      if (now - this.pending[id] >= (hold[id] || 0)) want.add(id);
    }
    // Moved stays until the floor is measured again: the floor model no longer fits the picture.
    if (knocked) this.movedLatched = true;
    else if (tilted) { this.pending.moved ??= now; if (now - this.pending.moved >= H.movedHoldMs) this.movedLatched = true; }
    else this.pending.moved = null;
    if (this.movedLatched) want.add('moved');

    const started = ORDER.filter(id => want.has(id) && !this.on.has(id));
    const ended = ORDER.filter(id => !want.has(id) && this.on.has(id));
    this.on = want;
    if (started.includes('stalled')) this.restarts++;
    return { started, ended };
  }

  has(id) { return this.on.has(id); }
  // Conditions now, most serious first: [{ id, level, title, detail, family }].
  list() { return ORDER.filter(id => this.on.has(id)).map(id => ({ id, ...CONDITIONS[id] })); }
  // The camera can see the room (not covered, not dark, on screen, not stalled).
  get seeing() { return !['covered', 'dark', 'paused', 'stalled'].some(id => this.on.has(id)); }
  // For the heartbeat: the worst condition, or 'ok'.
  get word() { return this.list()[0]?.id || 'ok'; }
}
