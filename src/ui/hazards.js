// The Hazards step of room setup (FEATURES A4). A still picture of the room: tap each danger once and the phone
// outlines it (src/perception/outline.js), then asks what it is. For things above the floor the parent drags a line
// to the floor below them, since that is where a child stands to reach them. Doors, gates and windows are then taught
// open and closed (src/ui/teach.js). "Draw instead" keeps box drawing for things a tap cannot outline.
import { HAZARDS, COCO_HAZARD } from '../config.js';
import { labelOf } from '../engine.js';
import { floorLineGuess } from '../floor.js';
import { Outliner } from '../perception/outline.js';
import { teachable } from './teach.js';
import * as D from '../draw.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r4 = x => Math.round(x * 1e4) / 1e4;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// The picker, most common first. A bed is marked with nap mode, not here.
export const PICK = ['balcony', 'window', 'stairs', 'stove', 'water', 'socket', 'sharp', 'poison', 'hot', 'exit', 'bed', 'other'];
// Severity of an Other danger.
export const LEVEL = { low: 0.3, medium: 0.6, high: 0.9 };
// Slower than this per tap, and the step suggests drawing instead (FEATURES A4).
const SLOW_MS = 1500;
// How near a finger must land to a floor line end to move just that end, in screen pixels.
const GRAB_PX = 28;

const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  balcony: svg('<path d="M4 21h16"/><path d="M6 21V3h12v18"/><path d="M6 13h12M9.5 13v8M14.5 13v8"/>'),
  window: svg('<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18M4 11h16"/>'),
  stairs: svg('<path d="M3 20h5v-4h4v-4h4V8h5"/>'),
  stove: svg('<path d="M12 3.5c2.2 2.6 3.5 4.4 3.5 6.6a3.5 3.5 0 0 1-7 0c0-2.2 1.3-4 3.5-6.6z"/><path d="M5 17h14M7 20.5h10"/>'),
  water: svg('<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/>'),
  socket: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="9" r="1.3"/><circle cx="8.8" cy="14.5" r="1.1"/><circle cx="15.2" cy="14.5" r="1.1"/>'),
  sharp: svg('<path d="M20 4c-1 6-5 10-10 11l-1.5-1.5L20 4z"/><path d="M8.5 13.5 4 18a1.4 1.4 0 0 0 2 2l4.5-4.5"/>'),
  poison: svg('<path d="M9 3h6v3l2 3v11.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V9l2-3z"/><path d="M12 12v5M9.5 14.5h5"/>'),
  hot: svg('<path d="M3 17h18c0-4.4-3.6-8-8-8H6.5L3 17z"/><path d="M7.5 9V6h7.5"/>'),
  bed: svg('<path d="M3 19v-9"/><path d="M3 16h18v3"/><path d="M21 16v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="12.5" r="1.6"/>'),
  exit: svg('<path d="M3 21h12"/><path d="M5 21V3h9v18"/><circle cx="11" cy="12" r=".9"/><path d="M17.5 9l3 3-3 3M20.5 12H16"/>'),
  other: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>'),
};

export class HazardStep {
  constructor(setup) { this.s = setup; this.out = new Outliner(); this.gen = 0; this.slow = false; this.reset(); }
  get h() { return this.s.h; }

  // phase: 'tap' (the picture and the list), 'kind' (what is it?), 'floor' (the floor line). mode: 'tap' or 'draw'.
  reset() {
    this.gen++;
    this.phase = 'tap'; this.mode = 'tap'; this.frozen = null; this.cand = null; this.line = null; this.grab = null;
    this.drag = null; this.busy = null; this.msg = ''; this.msgBad = false; this.proposals = []; this.level = 'medium'; this.name = '';
  }

  enter() { this.reset(); this.frozen = this.snapshot(); }
  leave() { this.reset(); this.out.close(); }
  // Still on this step, in the same visit: work started earlier may finish after the parent has moved on.
  live(gen) { return this.s.isOpen && this.s.id === 'hazards' && this.gen === gen; }
  child() { return this.h.settings.name?.trim() || 'your child'; }

  snapshot() {
    const v = this.h.video();
    if (!v?.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return c;
  }

  newPicture() { this.frozen = this.snapshot(); this.proposals = []; this.msg = ''; this.s.render(); }

  to(phase) { this.phase = phase; this.grab = null; this.s.render(); this.h.say?.(this.title()); }
  cancel() { Object.assign(this, { cand: null, line: null, name: '', level: 'medium' }); this.to('tap'); }
  setMode(m) { this.mode = m; this.drag = null; this.msg = ''; this.msgBad = false; this.to('tap'); }

  title() {
    if (this.phase === 'kind') return 'What is it?';
    if (this.phase === 'floor') return 'Drag the line to the floor right below it.';
    return this.mode === 'draw' ? 'Drag a box over each danger.' : 'Tap each danger once.';
  }

  // ---------------------------------------------------------------- buttons and text

  foot() {
    if (this.phase === 'kind') {
      const k = this.cand.kind, more = k && HAZARDS[k].above != null;
      return { main: more ? 'Next' : 'Add', disabled: !k, onMain: () => (more ? this.toFloor() : this.save()), onBack: () => this.cancel() };
    }
    if (this.phase === 'floor') return { main: 'Add', onMain: () => this.save(), onBack: () => this.to('kind') };
    return { main: this.busy ? 'Outlining' : 'Done', disabled: !!this.busy || !this.h.zones().length,
      alt: this.mode === 'tap' ? 'Draw instead' : 'Tap instead',
      onMain: () => this.s.next(), onAlt: () => this.setMode(this.mode === 'tap' ? 'draw' : 'tap') };
  }

  body() {
    if (this.phase === 'kind') return this.picker();
    if (this.phase === 'floor') return `<p class="t2">${esc(`Nazar measures how close ${this.child()} gets to this line. Drag the line, or the dots at its ends.`)}</p>`;
    const H = this.h, doors = H.doors();
    const item = z => {
      const can = teachable(z), taught = can && doors?.taught(z.id);
      return `<li><span>${esc(labelOf(z))}${taught ? ' <span class="muted sm">knows open and closed</span>' : ''}</span>
        <span class="zbtns">${can ? `<button data-teach="${esc(z.id)}">${taught ? 'Teach again' : 'Teach open and closed'}</button>` : ''}<button data-del="${esc(z.id)}">Remove</button></span></li>`;
    };
    const msg = this.msg || (this.slow && this.mode === 'tap' ? 'Outlining is slow on this phone. Draw instead may be quicker.' : '');
    return `${msg ? `<p class="note ${this.msgBad ? 'bad' : ''}" role="status">${esc(msg)}</p>` : ''}
      ${this.proposals.length ? `<ul class="zlist">${this.proposals.map((p, i) => `<li><span>${i + 1}. ${esc(HAZARDS[p.kind].label)}? <span class="muted sm">(${esc(p.label)}, ${Math.round(p.score * 100)} %)</span></span><button data-add="${i}">Add</button></li>`).join('')}</ul>` : ''}
      <ul class="zlist">${H.zones().map(item).join('') || '<li class="muted">No dangers marked yet.</li>'}</ul>
      ${this.frozen ? '<p class="muted sm">This is a still picture of the room, so each tap lands where you meant. Take it with nobody in front of the camera.</p>' : ''}
      <div class="row">${this.frozen ? '<button class="btn sm" id="hzNew">New picture</button>' : ''}<button class="btn sm" id="hzScan">Scan the room</button></div>`;
  }

  picker() {
    const k = this.cand.kind;
    const grid = `<div class="kgrid" role="radiogroup" aria-label="What is it?">${PICK.map(x =>
      `<button class="kpick ${k === x ? 'on' : ''}" data-pick="${x}" role="radio" aria-checked="${k === x}">${ICON[x]}<span>${esc(HAZARDS[x].label)}</span></button>`).join('')}</div>`;
    if (k !== 'other') return grid + (k ? `<p class="sm t2">${esc(HAZARDS[k].tip)}</p>` : '');
    return `${grid}<div class="field"><span>${esc(`How bad would it be if ${this.child()} reached it?`)}</span>
        <div class="seg" id="hzLevel">${Object.keys(LEVEL).map(l => `<button data-v="${l}" class="${this.level === l ? 'on' : ''}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div></div>
      <label class="field"><span>What is it?</span><input id="hzName" maxlength="24" value="${esc(this.name)}" placeholder="For example, fish tank"></label>`;
  }

  wire(el) {
    const H = this.h, q = s => el.querySelector(s);
    el.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => { this.cand.kind = b.dataset.pick; this.s.render(); }; });
    el.querySelectorAll('#hzLevel [data-v]').forEach(b => { b.onclick = () => { this.level = b.dataset.v; this.s.render(); }; });
    if (q('#hzName')) q('#hzName').oninput = e => { this.name = e.target.value; };
    el.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { H.removeZone(b.dataset.del); this.s.render(); }; });
    el.querySelectorAll('[data-teach]').forEach(b => { b.onclick = () => { const z = H.zones().find(z => z.id === b.dataset.teach); if (z) this.s.teach.start(z); }; });
    el.querySelectorAll('[data-add]').forEach(b => {
      b.onclick = () => { const p = this.proposals[+b.dataset.add]; if (p) { this.cand = { box: { ...p.box }, kind: p.kind, prop: p }; this.to('kind'); } };
    });
    if (q('#hzNew')) q('#hzNew').onclick = () => this.newPicture();
    if (q('#hzScan')) q('#hzScan').onclick = () => this.scan();
  }

  // ---------------------------------------------------------------- marking

  async tapAt(p) {
    if (this.busy) return;
    const gen = this.gen, src = this.frozen || this.h.video();
    if (!src) return;
    this.busy = { u: p.u, v: p.v }; this.msgBad = false;
    this.msg = this.out.ready ? '' : 'Getting the outline model ready.';
    this.s.render();
    await sleep(40); // lets the ring and the message show before the model holds the page
    let out;
    try { out = await this.out.outline(src, p.u, p.v); }
    catch {
      if (!this.live(gen)) return;
      this.busy = null; this.mode = 'draw'; this.msgBad = true;
      this.msg = 'The outline model could not load. Drag a box over each danger instead.';
      this.s.render();
      return;
    }
    if (!this.live(gen)) return;
    this.busy = null;
    this.slow = this.out.ms > SLOW_MS;
    if (out.why) {
      this.msgBad = true;
      this.msg = out.why === 'big' ? 'That picked too much. Tap nearer the middle of it.'
        : out.why === 'small' ? 'Too small. Tap again, or draw it instead.' : 'Nothing was outlined there. Tap again, or draw it instead.';
      this.s.render();
      return;
    }
    this.msg = '';
    this.cand = { box: out.box, outline: out.outline };
    this.to('kind');
  }

  toFloor() {
    this.line = floorLineGuess(this.h.floor(), this.cand.box, HAZARDS[this.cand.kind].above);
    this.to('floor');
  }

  save() {
    const c = this.cand;
    if (!c?.kind) return;
    const z = { id: 'z' + Date.now().toString(36), kind: c.kind, x0: r4(c.box.x0), y0: r4(c.box.y0), x1: r4(c.box.x1), y1: r4(c.box.y1) };
    if (c.outline) z.outline = c.outline;
    if (this.phase === 'floor' && this.line) { const L = this.line; z.floorLine = { x0: r4(L.x0), y0: r4(L.y0), x1: r4(L.x1), y1: r4(L.y1) }; }
    if (c.kind === 'other') { z.S = LEVEL[this.level] ?? LEVEL.medium; const n = this.name.trim(); if (n) z.label = n.slice(0, 24); }
    if (c.prop) this.proposals = this.proposals.filter(p => p !== c.prop);
    Object.assign(this, { cand: null, line: null, name: '', level: 'medium', phase: 'tap', msg: '', msgBad: false });
    this.h.addZone(z);
    if (teachable(z)) this.s.teach.start(z);
    else { this.s.render(); this.h.say?.(this.title()); }
  }

  async scan() {
    const H = this.h, gen = this.gen, src = this.frozen || H.video();
    this.msgBad = false; this.msg = 'Loading the object model.'; this.s.render();
    try { await H.vision().ensureDetector(); }
    catch { if (this.live(gen)) { this.msgBad = true; this.msg = 'Could not load the object model.'; this.s.render(); } return; }
    if (!this.live(gen)) return;
    this.msg = 'Looking around the room.'; this.s.render();
    // One look at a still picture; six at the live view, keeping each object's best score.
    const found = new Map(), runs = this.frozen ? 1 : 6;
    for (let i = 0; i < runs; i++) {
      try {
        for (const o of H.vision().objects(src)) {
          const kind = COCO_HAZARD[o.label];
          if (!kind || o.score < 0.35) continue;
          const prev = found.get(o.label);
          if (!prev || prev.score < o.score) found.set(o.label, { ...o, kind });
        }
      } catch {}
      if (i < runs - 1) await sleep(150);
    }
    if (!this.live(gen) || this.phase !== 'tap') return;
    this.proposals = [...found.values()];
    this.msg = this.proposals.length ? `Found ${this.proposals.length}. Add the ones that are real dangers.` : 'Nothing recognised. Tap each danger instead.';
    this.s.render();
  }

  // ---------------------------------------------------------------- the camera view

  // Returns 'capture' when the view should keep the pointer (dragging), true when the tap was used.
  pointerDown(p) {
    if (this.phase === 'floor') {
      const L = this.line, vp = this.vp;
      const px = (u, v) => (vp ? Math.hypot((p.u - u) * vp.w, (p.v - v) * vp.h) : Math.hypot(p.u - u, p.v - v) * 600);
      const da = px(L.x0, L.y0), db = px(L.x1, L.y1);
      this.grab = Math.min(da, db) < GRAB_PX ? (da <= db ? 'a' : 'b') : 'line';
      this.from = { u: p.u, v: p.v, L: { ...L } };
      return 'capture';
    }
    if (this.phase !== 'tap') return false;
    if (this.mode === 'draw') { this.drag = { x0: p.u, y0: p.v, x1: p.u, y1: p.v }; return 'capture'; }
    this.tapAt(p);
    return true;
  }

  pointerMove(p) {
    if (!p) return;
    if (this.grab && this.line) {
      const L = this.line, f = this.from;
      if (this.grab === 'a') { L.x0 = p.u; L.y0 = p.v; }
      else if (this.grab === 'b') { L.x1 = p.u; L.y1 = p.v; }
      else {
        // The whole line follows the finger, and stays inside the picture.
        const du = clamp(p.u - f.u, -Math.min(f.L.x0, f.L.x1), 1 - Math.max(f.L.x0, f.L.x1));
        const dv = clamp(p.v - f.v, -Math.min(f.L.y0, f.L.y1), 1 - Math.max(f.L.y0, f.L.y1));
        Object.assign(L, { x0: f.L.x0 + du, y0: f.L.y0 + dv, x1: f.L.x1 + du, y1: f.L.y1 + dv });
      }
      return;
    }
    if (this.drag) { this.drag.x1 = p.u; this.drag.y1 = p.v; }
  }

  pointerUp() {
    if (this.grab) { this.grab = null; return; }
    if (!this.drag) return;
    const r = this.drag; this.drag = null;
    const box = { x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) };
    if (box.x1 - box.x0 > 0.02 && box.y1 - box.y0 > 0.02) { this.cand = { box }; this.to('kind'); }
  }

  draw(ctx, vp) {
    this.vp = vp;
    if (!this.frozen) this.frozen = this.snapshot(); // the camera was not ready when the step opened
    if (this.cand && (this.phase === 'kind' || this.phase === 'floor')) {
      const k = this.cand.kind;
      D.drawCandidate(ctx, vp, this.cand, k ? labelOf({ kind: k, label: k === 'other' ? this.name.trim() : '' }) : '');
      if (this.phase === 'floor' && this.line) D.drawFloorLine(ctx, vp, this.line);
      return;
    }
    if (this.proposals.length) D.drawProposals(ctx, vp, this.proposals);
    if (this.drag) D.drawDrag(ctx, vp, this.drag);
    if (this.busy) D.drawBusy(ctx, vp, this.busy, performance.now());
  }

  // Says why nothing moves in the view; only before anything is marked, so it never covers a hazard's label.
  hint() { return this.phase === 'tap' && this.frozen && !this.h.zones().length && !this.proposals.length ? 'Still picture' : ''; }
}
