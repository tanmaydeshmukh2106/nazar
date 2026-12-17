// Room setup on the guardian phone: Place, Measure, Hazards, Child, Family, Test.
// One instruction and one main action per step, Back on every step after the first, and it resumes where the
// parent left off. The camera view sits beside (or above) the steps; this module draws its own aids on it and
// takes the taps meant for it. main.js passes a small host object with everything the steps need.
import { HAZARDS, COCO_HAZARD } from '../config.js';
import { labelOf } from '../engine.js';
import { LightMeter, lightVerdict } from '../perception/light.js';
import { MeasureStep } from './measure.js';
import { TeachDoor, teachable } from './teach.js';
import * as D from '../draw.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const STEPS = [
  { id: 'place', name: 'Place', say: 'Put the phone high in a corner, charging, so it sees the floor and every danger.' },
  { id: 'measure', name: 'Measure', say: 'How tall are you? Then walk to the far side of the room and back.' },
  { id: 'hazards', name: 'Hazards', say: 'Mark each danger: choose what it is, then drag a box over it.' },
  { id: 'child', name: 'Child', say: 'What is your child called? Then choose the voice Nazar uses.' },
  { id: 'family', name: 'Family', say: 'Scan this code with each family phone.' },
  { id: 'test', name: 'Test', say: 'Let’s check everything once.' },
];
export const TILT_OK = [15, 50];

const ICON = {
  on: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/></svg>',
};

const row = (state, title, detail = '') =>
  `<li><span class="shape ${state ? 's-' + state : ''}" aria-hidden="true"></span><div><b>${esc(title)}</b>${detail ? `<span>${esc(detail)}</span>` : ''}</div></li>`;

export class Setup {
  constructor(host) {
    this.h = host;
    this.isOpen = false;
    this.step = 0;
    this.light = null;
    this.lastTick = 0;
    this.famSeen = -1;
    this.ms = new MeasureStep(this);
    this.teach = new TeachDoor(this);
    this.reset();
  }

  reset() { this.drawKind = null; this.drag = null; this.proposals = []; this.scanMsg = ''; this.bigCode = false; this.teach.stop(true); }
  get id() { return STEPS[this.step].id; }
  // The frozen camera frame the Measure step shows its result on, if any.
  get frozen() { return this.isOpen && this.id === 'measure' ? this.ms.frozen : null; }
  title() {
    if (this.id === 'measure') return this.ms.title();
    if (this.id === 'hazards' && this.teach.active) return this.teach.title();
    return STEPS[this.step].say;
  }

  // Opens at a step, or where the parent left off. `only` edits one step and then returns to guarding.
  open(step, { only = false } = {}) {
    const s = this.h.settings;
    if (step == null) step = s.setupDone ? 0 : (s.setupStep || 0);
    this.only = only && s.setupDone;
    this.isOpen = true;
    this.h.showSetup(true);
    this.go(step);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.ms.leave();
    this.reset();
    this.h.showSetup(false);
  }

  go(n) {
    if (this.id === 'measure') this.ms.leave();
    this.step = Math.max(0, Math.min(STEPS.length - 1, n));
    this.reset();
    if (this.id === 'measure') this.ms.enter(this.only);
    if (!this.h.settings.setupDone) { this.h.settings.setupStep = this.step; this.h.save(); }
    this.render();
    if (this.h.settings.guide) this.h.speak(this.title());
  }

  next() { if (this.only) this.finish(); else this.go(this.step + 1); }

  finish() {
    const s = this.h.settings;
    s.setupDone = true; s.setupStep = 0; this.h.save();
    this.close();
    this.h.done();
  }

  // ---------------------------------------------------------------- rendering

  render() {
    if (!this.isOpen) return;
    const H = this.h, s = STEPS[this.step], guide = !!H.settings.guide;
    const bars = this.only ? '' : `<div class="bars">${STEPS.map((_, i) => `<i class="${i < this.step ? 'done' : i === this.step ? 'on' : ''}"></i>`).join('')}</div>`;
    const f = this.foot();
    H.el.innerHTML = `<div class="setup">
      <div class="setup-top">
        <div class="steps"><span class="micro">${this.only ? esc(s.name) : `Step ${this.step + 1} of ${STEPS.length}`}</span>${bars}</div>
        <button class="icon-btn" id="suGuide" aria-pressed="${guide}" aria-label="Read the steps aloud" title="${guide ? 'Reading the steps aloud' : 'Read the steps aloud'}">${guide ? ICON.on : ICON.off}</button>
      </div>
      <h2>${esc(this.title())}</h2>
      <div class="setup-body">${this.body(s.id)}</div>
      <div class="setup-foot">
        <button class="btn primary big" id="suMain" ${f.disabled ? 'disabled' : ''}>${esc(f.main)}</button>
        <div class="setup-alt">${this.only ? '<button class="btn text" id="suCancel">Cancel</button>' : this.step ? '<button class="btn text" id="suBack">Back</button>' : '<span></span>'}${f.alt ? `<button class="btn text" id="suAlt">${esc(f.alt)}</button>` : ''}</div>
      </div>
    </div>`;
    this.wire(s.id, f);
    this.famSeen = -1;
    this.tick(performance.now(), true);
  }

  foot() {
    const id = STEPS[this.step].id, H = this.h;
    if (id === 'place') return { main: this.only ? 'Done' : 'It’s in place', alt: this.backCams().length > 1 ? 'Wider view' : '', onMain: () => this.next(), onAlt: () => this.widerView() };
    if (id === 'measure') return this.ms.foot();
    if (id === 'hazards') {
      if (this.teach.active) return this.teach.foot();
      return { main: 'Done', disabled: !H.zones().length, alt: 'Scan the room', onMain: () => this.next(), onAlt: () => this.scanRoom() };
    }
    if (id === 'child') return { main: this.only ? 'Done' : 'Next', onMain: () => this.next() };
    if (id === 'family') return { main: this.only ? 'Done' : 'Next', alt: this.bigCode ? 'Show the QR code' : 'Show the code', onMain: () => this.next(), onAlt: () => { this.bigCode = !this.bigCode; this.render(); } };
    return { main: 'Start guarding', alt: 'Test the voice', onMain: () => this.finish(), onAlt: () => H.testVoice() };
  }

  body(id) {
    const H = this.h;
    if (id === 'place') {
      return `<ul class="checks" id="suChecks"></ul>
        <p class="sm t2">Plug it in. The screen stays on while Nazar guards.</p>
        ${H.cams().length > 1 ? `<label class="field"><span>Camera</span><select id="suCam">${this.camOptions()}</select></label>` : ''}`;
    }
    if (id === 'measure') return this.ms.body();
    if (id === 'hazards') {
      if (this.teach.active) return this.teach.body();
      const zones = H.zones(), doors = H.doors();
      const item = z => {
        const can = teachable(z), taught = can && doors?.taught(z.id);
        return `<li><span>${esc(labelOf(z))}${taught ? ' <span class="muted sm">knows open and closed</span>' : ''}</span>
          <span class="zbtns">${can ? `<button data-teach="${esc(z.id)}">${taught ? 'Teach again' : 'Teach open and closed'}</button>` : ''}<button data-del="${esc(z.id)}">Remove</button></span></li>`;
      };
      return `<div class="kinds">${Object.entries(HAZARDS).map(([k, h]) => `<button class="kind ${this.drawKind === k ? 'on' : ''}" data-k="${k}" aria-pressed="${this.drawKind === k}">${esc(h.label)}</button>`).join('')}</div>
        ${this.scanMsg ? `<p class="sm t2">${esc(this.scanMsg)}</p>` : ''}
        ${this.proposals.length ? `<ul class="zlist">${this.proposals.map((p, i) => `<li><span>${i + 1}. ${esc(HAZARDS[p.kind].label)} <span class="muted sm">(${esc(p.label)}, ${Math.round(p.score * 100)} %)</span></span><button data-add="${i}">Add</button></li>`).join('')}</ul>` : ''}
        <ul class="zlist">${zones.map(item).join('') || '<li class="muted">No dangers marked yet.</li>'}</ul>`;
    }
    if (id === 'child') return '<div class="set-group" id="suChild"></div>';
    if (id === 'family') {
      return `<div id="suPair"><p class="sm t2">Getting a code...</p></div><ul class="checks" id="suFam"></ul>
        <p class="sm muted">Family phones get alerts with the reason, and can answer “I’m going”. You can add phones later from the Live tab.</p>`;
    }
    return `<ul class="checks" id="suTest"></ul>`;
  }

  wire(id, f) {
    const H = this.h, el = H.el, q = s => el.querySelector(s);
    q('#suMain').onclick = () => f.onMain?.();
    if (q('#suAlt')) q('#suAlt').onclick = () => f.onAlt();
    if (q('#suBack')) q('#suBack').onclick = () => this.go(this.step - 1);
    if (q('#suCancel')) q('#suCancel').onclick = () => this.close();
    q('#suGuide').onclick = () => {
      H.settings.guide = !H.settings.guide; H.save();
      this.render();
      if (H.settings.guide) H.speak(STEPS[this.step].say);
    };
    if (q('#suCam')) q('#suCam').onchange = e => H.switchCamera(e.target.value).then(() => this.render());
    el.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => { this.drawKind = this.drawKind === b.dataset.k ? null : b.dataset.k; this.render(); }; });
    el.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { H.removeZone(b.dataset.del); this.render(); }; });
    el.querySelectorAll('[data-teach]').forEach(b => { b.onclick = () => { const z = H.zones().find(z => z.id === b.dataset.teach); if (z) this.teach.start(z); }; });
    el.querySelectorAll('[data-add]').forEach(b => {
      b.onclick = () => {
        const p = this.proposals[+b.dataset.add];
        if (!p) return;
        const z = { id: 'z' + Date.now().toString(36), kind: p.kind, x0: p.box.x0, y0: p.box.y0, x1: p.box.x1, y1: Math.min(1, p.box.y1 + 0.02) };
        H.addZone(z);
        this.proposals.splice(+b.dataset.add, 1);
        if (teachable(z)) this.teach.start(z); else this.render();
      };
    });
    if (id === 'measure') this.ms.wire(el);
    if (id === 'child') H.childVoice(q('#suChild'));
    if (id === 'family') {
      const box = q('#suPair'), big = this.bigCode;
      H.pairing(box, big).catch(e => { if (box.isConnected) box.innerHTML = `<p class="note bad">Pairing is unavailable: ${esc(e.message || e.type || e)}. You can add family phones later from the Live tab.</p>`; });
    }
  }

  // Live parts of a step, called from the app's UI loop.
  tick(now, force = false) {
    if (!this.isOpen || (!force && now - this.lastTick < 400)) return;
    this.lastTick = now;
    const id = STEPS[this.step].id, el = this.h.el;
    if (id === 'place') { const ul = el.querySelector('#suChecks'); if (ul) ul.innerHTML = this.placeChecks().join(''); }
    else if (id === 'measure') this.ms.tick(now);
    else if (id === 'family') {
      const fam = this.h.family();
      if (fam.count !== this.famSeen) {
        this.famSeen = fam.count;
        const ul = el.querySelector('#suFam');
        if (ul) ul.innerHTML = fam.count ? fam.names.map(n => row('calm', `${n} is connected`)).join('') : row('', 'No family phone yet');
      }
    } else if (id === 'test') { const ul = el.querySelector('#suTest'); if (ul) ul.innerHTML = this.testRows().join(''); }
  }

  placeChecks() {
    const H = this.h, out = [], sen = H.sensors(), p = sen?.available ? sen.pose(800) : null;
    if (p) {
      const t = p.tiltDeg, ok = t >= TILT_OK[0] && t <= TILT_OK[1];
      out.push(row(ok ? 'calm' : 'notice', `Tilted ${Math.round(t)}° down`, ok ? 'A good angle for the floor.' : t < TILT_OK[0] ? 'Tilt it further down so it sees the floor near you.' : 'Tilt it up a little so it sees the far side.'));
      const steady = sen.steady(2000, 0.6);
      out.push(row(steady ? 'calm' : 'notice', steady ? 'Steady' : 'Moving', steady ? 'The phone is not moving.' : 'Fix the phone so it does not move.'));
    } else {
      out.push(row('', 'No tilt sensor', 'Check by eye that the view shows the floor near every danger.'));
    }
    if (!this.light) { try { this.light = new LightMeter(); } catch { this.light = null; } }
    let l = null;
    try { l = this.light?.sample(H.video()); } catch {}
    if (l) {
      const v = lightVerdict(l);
      out.push(row(v === 'ok' ? 'calm' : 'notice', { ok: 'Light is good', dim: 'A bit dark', dark: 'Too dark', covered: 'Camera covered' }[v],
        v === 'ok' ? '' : v === 'covered' ? 'Something is in front of the camera.' : 'Turn on a light. Nazar works in normal room light.'));
    }
    return out;
  }

  testRows() {
    const H = this.h, f = H.floor(), zones = H.zones(), fam = H.family(), v = H.voiceState();
    const out = [];
    out.push(row(H.cameraOk() ? 'calm' : 'notice', H.cameraOk() ? `Camera on, ${H.videoSize()}` : 'Camera not running'));
    out.push(f.mode === 'walk' ? row('calm', 'Floor measured by walking') : f.mode === 'sheet' ? row('calm', 'Floor measured with an A4 sheet') : row('notice', 'Floor estimated', 'Measuring makes distances accurate. Go back to step 2 to measure.'));
    out.push(zones.length ? row('calm', `${zones.length} ${zones.length === 1 ? 'danger' : 'dangers'} marked`, zones.map(z => labelOf(z)).join(', ')) : row('notice', 'No dangers marked'));
    out.push(row('calm', `${H.settings.name || 'Your child'}, ${H.stageName()}`));
    out.push(v.ok ? row('calm', v.text) : row('notice', v.text, v.detail));
    out.push(fam.count ? row('calm', `${fam.count} family ${fam.count === 1 ? 'phone' : 'phones'} connected`) : row('notice', 'No family phone yet', 'Alerts will only sound in the room.'));
    return out;
  }

  // ---------------------------------------------------------------- cameras

  backCams() {
    const cams = this.h.cams();
    const back = cams.filter(c => /back|rear|environment/i.test(c.label || ''));
    return back.length ? back : cams;
  }

  camOptions() {
    const cur = this.h.camId();
    return this.h.cams().map((c, i) => `<option value="${esc(c.deviceId)}" ${c.deviceId === cur ? 'selected' : ''}>${esc(c.label || `Camera ${i + 1}`)}</option>`).join('');
  }

  async widerView() {
    const list = this.backCams();
    if (list.length < 2) return;
    const i = list.findIndex(c => c.deviceId === this.h.camId());
    await this.h.switchCamera(list[(i + 1) % list.length].deviceId);
    this.render();
  }

  // ---------------------------------------------------------------- hazards

  async scanRoom() {
    const H = this.h;
    this.scanMsg = 'Loading the object model...'; this.render();
    try { await H.vision().ensureDetector(); } catch { this.scanMsg = 'Could not load the object model.'; this.render(); return; }
    this.scanMsg = 'Looking around the room...'; this.render();
    const found = new Map();
    for (let i = 0; i < 6; i++) {
      try {
        for (const o of H.vision().objects(H.video())) {
          const kind = COCO_HAZARD[o.label];
          if (!kind || o.score < 0.35) continue;
          const prev = found.get(o.label);
          if (!prev || prev.score < o.score) found.set(o.label, { ...o, kind });
        }
      } catch {}
      await sleep(150);
    }
    if (!this.isOpen || STEPS[this.step].id !== 'hazards') return;
    this.proposals = [...found.values()];
    this.scanMsg = this.proposals.length ? `Found ${this.proposals.length}. Add the ones that are real dangers.` : 'Nothing recognised. Mark the dangers by hand.';
    this.render();
  }

  // ---------------------------------------------------------------- the camera view

  // Returns 'capture' when the view should keep the pointer (dragging), true when the tap was used.
  pointerDown(p) {
    const id = STEPS[this.step].id;
    if (id === 'hazards' && this.drawKind && !this.teach.active) { this.drag = { x0: p.u, y0: p.v, x1: p.u, y1: p.v }; return 'capture'; }
    if (id === 'measure') return this.ms.pointerDown(p);
    return false;
  }

  // Pose landmarks of every processed frame while setup is open.
  onPose(lists, now) { if (this.isOpen && this.id === 'measure') this.ms.onPose(lists, now); }

  pointerMove(p) { if (this.drag && p) { this.drag.x1 = p.u; this.drag.y1 = p.v; } }

  pointerUp() {
    if (!this.drag) return;
    const r = this.drag; this.drag = null;
    const z = { id: 'z' + Date.now().toString(36), kind: this.drawKind, x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) };
    if (z.x1 - z.x0 > 0.02 && z.y1 - z.y0 > 0.02) {
      this.h.addZone(z); this.drawKind = null;
      if (teachable(z)) this.teach.start(z); else this.render();
    }
  }

  draw(ctx, vp) {
    const id = STEPS[this.step].id;
    if (id === 'measure') this.ms.draw(ctx, vp);
    if (id === 'hazards') {
      if (this.teach.active) { this.teach.draw(ctx, vp); return; }
      if (this.proposals.length) D.drawProposals(ctx, vp, this.proposals);
      if (this.drag) D.drawDrag(ctx, vp, this.drag, this.drawKind);
    }
  }

  hint() {
    const id = STEPS[this.step].id;
    if (id === 'hazards') {
      if (this.teach.active) return this.teach.hint();
      return this.drawKind ? `Drag a box over the ${HAZARDS[this.drawKind].label.toLowerCase()}` : 'Choose what the danger is, then drag over it';
    }
    if (id === 'measure') return this.ms.hint();
    return '';
  }
}
