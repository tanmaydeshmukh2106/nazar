// Room setup on the guardian phone: Place, Measure, Hazards, Child, Family, Test.
// One instruction and one main action per step, Back on every step after the first, and it resumes where the
// parent left off. The camera view sits beside (or above) the steps; this module draws its own aids on it and
// takes the taps meant for it. main.js passes a small host object with everything the steps need.
import { labelOf } from '../engine.js';
import { LightMeter, lightVerdict } from '../perception/light.js';
import { MeasureStep } from './measure.js';
import { HazardStep } from './hazards.js';
import { TeachDoor } from './teach.js';
import { phoneLine, TEST_WAIT_MS } from '../pairing.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const STEPS = [
  { id: 'place', name: 'Place', say: 'Put the phone high in a corner, charging, so it sees the floor and every danger.' },
  { id: 'measure', name: 'Measure', say: 'How tall are you? Then walk to the far side of the room and back.' },
  { id: 'hazards', name: 'Hazards', say: 'Tap each danger once.' },
  { id: 'child', name: 'Child', say: 'What is your child called? Then record your voice.' },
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
    this.hz = new HazardStep(this);
    this.teach = new TeachDoor(this);
    this.reset();
  }

  reset() { this.bigCode = false; this.teach.stop(true); }
  get id() { return STEPS[this.step].id; }
  // The still camera frame a step shows instead of the live view, if any: the walk result, or the room picture the
  // Hazards step is marked on (live while a door is taught, since the parent opens and closes it).
  get frozen() {
    if (!this.isOpen) return null;
    if (this.id === 'measure') return this.ms.frozen;
    if (this.id === 'hazards' && !this.teach.active) return this.hz.frozen;
    return null;
  }
  title() {
    if (this.id === 'measure') return this.ms.title();
    if (this.id === 'hazards') return this.teach.active ? this.teach.title() : this.hz.title();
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
    this.hz.leave();
    this.reset();
    this.h.showSetup(false);
  }

  go(n) {
    if (this.id === 'measure') this.ms.leave();
    if (this.id === 'hazards') this.hz.leave();
    this.step = Math.max(0, Math.min(STEPS.length - 1, n));
    this.reset();
    if (this.id === 'measure') this.ms.enter(this.only);
    if (this.id === 'hazards') this.hz.enter();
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
        <div class="setup-alt">${f.onBack || (this.step && !this.only) ? '<button class="btn text" id="suBack">Back</button>' : this.only ? '<button class="btn text" id="suCancel">Cancel</button>' : '<span></span>'}${f.alt ? `<button class="btn text" id="suAlt">${esc(f.alt)}</button>` : ''}</div>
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
    if (id === 'hazards') return this.teach.active ? this.teach.foot() : this.hz.foot();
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
    if (id === 'hazards') return this.teach.active ? this.teach.body() : this.hz.body();
    if (id === 'child') return '<div class="set-group" id="suChild"></div>';
    if (id === 'family') {
      return `<div id="suPair"><p class="sm t2">Getting a code...</p></div><ul class="checks" id="suFam"></ul>
        <div class="row"><button class="btn sm" id="suFamTest" disabled>Send a test alert</button></div>
        <p class="sm muted">Family phones get alerts with the reason, and can answer “I’m going”. You can add phones later from the Live tab.</p>`;
    }
    return `<ul class="checks" id="suTest"></ul>`;
  }

  wire(id, f) {
    const H = this.h, el = H.el, q = s => el.querySelector(s);
    q('#suMain').onclick = () => f.onMain?.();
    if (q('#suAlt')) q('#suAlt').onclick = () => f.onAlt();
    if (q('#suBack')) q('#suBack').onclick = () => (f.onBack ? f.onBack() : this.go(this.step - 1));
    if (q('#suCancel')) q('#suCancel').onclick = () => this.close();
    q('#suGuide').onclick = () => {
      H.settings.guide = !H.settings.guide; H.save();
      this.render();
      if (H.settings.guide) H.speak(STEPS[this.step].say);
    };
    if (q('#suCam')) q('#suCam').onchange = e => H.switchCamera(e.target.value).then(() => this.render());
    if (id === 'hazards' && !this.teach.active) this.hz.wire(el);
    if (id === 'measure') this.ms.wire(el);
    if (id === 'child') H.childVoice(q('#suChild'));
    if (id === 'family') {
      const box = q('#suPair'), big = this.bigCode;
      H.pairing(box, big).catch(e => { if (box.isConnected) box.innerHTML = `<p class="note bad">Pairing is unavailable: ${esc(e.message || e.type || e)}. You can add family phones later from the Live tab.</p>`; });
      q('#suFamTest').onclick = () => H.testFamily();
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
      // Redrawn when a phone joins, leaves, moves or answers, and once more when an unanswered test runs out.
      const fam = this.h.family(), t = Date.now();
      const waiting = fam.phones.some(p => p.rtt == null && p.testAt != null && t - p.testAt <= TEST_WAIT_MS);
      const seen = `${fam.version}:${waiting}`;
      if (seen !== this.famSeen) {
        this.famSeen = seen;
        const ul = el.querySelector('#suFam');
        if (ul) ul.innerHTML = fam.count ? fam.phones.map(p => { const l = phoneLine(p, t); return row(l.ok ? 'calm' : 'notice', l.title, l.detail); }).join('') : row('', 'No family phone yet');
        const b = el.querySelector('#suFamTest');
        if (b) b.disabled = !fam.count;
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
    const age = H.settings.ageMonths;
    out.push(row('calm', `${H.settings.name || 'Your child'}, ${H.stageName().toLowerCase()}${age != null ? `, ${age} months` : ''}`));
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

  // ---------------------------------------------------------------- the camera view

  // Returns 'capture' when the view should keep the pointer (dragging), true when the tap was used.
  pointerDown(p) {
    const id = STEPS[this.step].id;
    if (id === 'hazards' && !this.teach.active) return this.hz.pointerDown(p);
    if (id === 'measure') return this.ms.pointerDown(p);
    return false;
  }

  // Pose landmarks of every processed frame while setup is open.
  onPose(lists, now) { if (this.isOpen && this.id === 'measure') this.ms.onPose(lists, now); }

  pointerMove(p) { if (this.id === 'hazards' && !this.teach.active) this.hz.pointerMove(p); }

  pointerUp() { if (this.id === 'hazards' && !this.teach.active) this.hz.pointerUp(); }

  draw(ctx, vp) {
    const id = STEPS[this.step].id;
    if (id === 'measure') this.ms.draw(ctx, vp);
    if (id === 'hazards') { if (this.teach.active) this.teach.draw(ctx, vp); else this.hz.draw(ctx, vp); }
  }

  hint() {
    const id = STEPS[this.step].id;
    if (id === 'hazards') return this.teach.active ? this.teach.hint() : this.hz.hint();
    if (id === 'measure') return this.ms.hint();
    return '';
  }
}
