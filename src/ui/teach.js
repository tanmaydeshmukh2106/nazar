// Teaching a door, gate or window open and closed, inside the Hazards step of setup (FEATURES A5):
// "Does it open and close?", then "Close it, then tap Closed", then "Now open it, then tap Open". Three pictures of
// each state, taken while nobody stands in front of it. Untaught, or whenever Nazar cannot tell, it counts as open.
import { TEACHABLE } from '../hazardstate.js';
import { labelOf } from '../engine.js';
import * as D from '../draw.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const THING = { balcony: 'balcony door', stairs: 'stair gate', window: 'window', exit: 'main door' };

export const thingOf = z => THING[z.kind] || 'door';
export const teachable = z => TEACHABLE.has(z.kind);

export class TeachDoor {
  constructor(setup) { this.s = setup; this.h = setup.h; this.z = null; this.phase = ''; this.closed = null; this.busy = false; this.msg = ''; this.msgBad = false; }
  get active() { return !!this.z; }

  start(z) { Object.assign(this, { z, phase: 'ask', closed: null, busy: false, msg: '', msgBad: false }); this.s.render(); this.say(); }
  // Leaves teaching without saving anything; `quiet` when the step itself is being left.
  stop(quiet) { this.z = null; this.phase = ''; this.closed = null; this.busy = false; this.msg = ''; if (!quiet) this.s.render(); }
  go(phase) { this.phase = phase; this.msg = ''; this.s.render(); this.say(); }
  say() { this.h.say?.(this.title()); }

  title() {
    const t = thingOf(this.z);
    if (this.phase === 'ask') return `Does the ${t} open and close?`;
    if (this.phase === 'closed') return `Close the ${t}, then tap Closed.`;
    return `Now open the ${t}, then tap Open.`;
  }

  // Back steps back inside teaching; from the first question it returns to the list of dangers.
  foot() {
    if (this.phase === 'ask') return { main: 'Yes', alt: 'No', onMain: () => this.go('closed'), onAlt: () => this.stop(), onBack: () => this.stop() };
    const label = this.phase === 'closed' ? 'Closed' : 'Open';
    return { main: this.busy ? 'Looking' : label, disabled: this.busy, alt: 'Not now', onMain: () => this.shoot(), onAlt: () => this.stop(),
      onBack: () => { this.busy = false; if (this.phase === 'open') { this.closed = null; this.go('closed'); } else this.go('ask'); } };
  }

  body() {
    const t = thingOf(this.z);
    const text = this.phase === 'ask'
      ? `Then Nazar stays quiet about the ${t} while it is closed, and treats it as open whenever it cannot tell.`
      : `Stand clear of the ${t} when you tap, so the phone can see it.${this.phase === 'open' ? ' Open it fully.' : ''}`;
    return `<p class="t2">${esc(text)}</p>${this.msg ? `<p class="note ${this.msgBad ? 'bad' : ''}" role="status">${esc(this.msg)}</p>` : ''}`;
  }

  async shoot() {
    const H = this.h, doors = H.doors(), z = this.z, t = thingOf(z), phase = this.phase;
    this.busy = true; this.msgBad = false;
    this.msg = doors.emb.ready ? 'Hold still.' : 'Getting the picture model ready.';
    this.s.render();
    let shots;
    try { shots = await doors.capture(H.video(), z, box => H.blocked(box)); }
    catch { if (this.z === z && this.phase === phase) { this.msgBad = true; this.msg = `The picture model could not load. The ${t} counts as open.`; this.busy = false; this.s.render(); } return; }
    if (this.z !== z || this.phase !== phase) return; // the parent went back or left meanwhile
    this.busy = false;
    if (shots.length < 3) { this.msgBad = true; this.msg = `Someone is in front of the ${t}. Step aside, then tap again.`; this.s.render(); return; }
    if (this.phase === 'closed') { this.closed = shots; this.go('open'); return; }
    if (doors.teach(z.id, shots, this.closed, H.camId())) {
      H.toast?.('Taught', `Nazar can now tell when the ${t} is open.`);
      this.stop();
      return;
    }
    this.closed = null; this.phase = 'closed'; this.msgBad = true;
    this.msg = `Open and closed look almost the same from here. Try again with it fully open, or leave it: then it counts as open.`;
    this.s.render();
  }

  draw(ctx, vp) { if (this.z) D.drawCandidate(ctx, vp, { box: this.z, outline: this.z.outline }, labelOf(this.z)); }
  // No pill over the view while teaching: the step text says it, and the pill would hide the hazard's label.
  hint() { return ''; }
}
