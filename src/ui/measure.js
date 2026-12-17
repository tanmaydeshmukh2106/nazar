// The Measure step of room setup: walk once across the room (src/calib/walk.js), or tap an A4 sheet.
// Setup (src/ui/setup.js) hands this step its title, body, buttons, taps, pose frames and drawing.
import { observe, solveWalk, makeCamera, describe } from '../calib/walk.js';
import * as D from '../draw.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Stop once there are enough frames, the walk went far (the person looked half as tall) and came back part of the
// way (60 % taller again), so walking away and walking back both count; or after 25 s.
export const WALK = { minFrames: 60, sizeRatio: 2, backRatio: 1.6, maxMs: 25000, minToSolve: 20, manualAfter: 30, fps: 10, driftDeg: 2 };

const TITLE = {
  walk: 'How tall are you? Then walk to the far side of the room and back.',
  result: 'Check that the grid lies flat on your floor.',
  sheet: 'Lay a sheet of A4 paper flat on the floor, then tap its four corners.',
  done: 'The floor is measured.',
};
const WHY = {
  many: 'Only one person in view, please.',
  none: 'Walk into the view.',
  feet: 'Start a little further from the phone, so your feet are in view.',
  cut: 'Start a little further from the phone, so your feet are in view.',
  side: 'Stay nearer the middle of the view.',
  body: 'Keep your whole body in view.',
  upright: 'Walk upright.',
  ok: 'Keep walking: to the far side, then back.',
};

export class MeasureStep {
  constructor(setup) { this.s = setup; this.reset(); }
  get h() { return this.s.h; }

  reset() {
    this.phase = 'intro'; this.obs = []; this.t0 = 0; this.ref = null; this.result = null; this.frozen = null;
    this.why = ''; this.whyAt = 0; this.msg = ''; this.calib = []; this.calibMsg = null; this.stillSince = 0;
    this.s.h?.setMinFps?.(0);
  }

  canWalk() { return !!this.h.sensors()?.available; }

  // Fresh entry into the step: show what is measured, or start the walk (A4 when the phone gives no tilt).
  enter(fresh) {
    this.reset();
    const mode = this.h.floor().mode;
    this.phase = !fresh && (mode === 'walk' || mode === 'sheet') ? 'done' : this.canWalk() ? 'intro' : 'sheet';
  }

  leave() { this.reset(); }

  stature() {
    const s = this.h.settings;
    return { cm: Math.round(s.statureCm || 165), unsure: !!s.statureUnsure };
  }

  title() {
    const p = this.phase;
    return p === 'result' ? TITLE.result : p === 'sheet' ? TITLE.sheet : p === 'done' ? TITLE.done : TITLE.walk;
  }

  // ---------------------------------------------------------------- buttons and text

  foot() {
    const H = this.h, s = this.s, p = this.phase, next = s.only ? 'Done' : 'Next';
    if (p === 'intro') return { main: 'Start walking', alt: 'Use a sheet of paper instead', onMain: () => this.startStill(), onAlt: () => this.to('sheet') };
    if (p === 'still') return { main: 'Hold the phone still', disabled: true, alt: 'Cancel', onAlt: () => this.to('intro') };
    if (p === 'walk') {
      const n = this.obs.length;
      return { main: n >= WALK.manualAfter ? 'Done walking' : 'Walking', disabled: n < WALK.manualAfter, alt: 'Cancel',
        onMain: () => this.solve(), onAlt: () => this.to('intro') };
    }
    if (p === 'solve') return { main: 'Measuring', disabled: true };
    if (p === 'result') {
      if (this.result?.quality.level === 'poor' || !this.result?.ok) return { main: 'Walk again', alt: 'Use a sheet of paper instead', onMain: () => this.to('intro'), onAlt: () => this.to('sheet') };
      return { main: 'Looks right', alt: 'Walk again', onMain: () => { this.accept(); s.next(); }, onAlt: () => this.to('intro') };
    }
    if (p === 'sheet') {
      const done = H.floor().mode === 'sheet' && !this.calib.length;
      return { main: next, disabled: !done, alt: this.canWalk() ? 'Measure by walking' : 'Skip and estimate',
        onMain: () => s.next(),
        onAlt: () => { if (this.canWalk()) this.to('intro'); else { this.forget(); s.next(); } } };
    }
    return { main: next, alt: 'Measure again', onMain: () => s.next(), onAlt: () => this.to(this.canWalk() ? 'intro' : 'sheet') };
  }

  body() {
    const H = this.h, p = this.phase;
    if (p === 'intro') {
      const { cm, unsure } = this.stature();
      return `<div class="stature">
          <span class="micro">Your height</span>
          <div class="num-step"><button class="icon-btn" id="msLess" aria-label="Shorter by 1 cm">&minus;</button>
            <label class="num"><input id="msCm" type="number" inputmode="numeric" min="120" max="210" value="${cm}" aria-label="Your height in centimetres"><span>cm</span></label>
            <button class="icon-btn" id="msMore" aria-label="Taller by 1 cm">+</button></div>
          <label class="toggle"><span>Not sure of my height<small>Nazar uses 165 cm and is less sure of the result.</small></span><input type="checkbox" id="msUnsure" ${unsure ? 'checked' : ''}></label>
        </div>
        <p class="sm t2">Stand one step in front of the phone. Walk slowly to the far side of the room, where your child plays, and come back. Only you in view.</p>
        ${this.msg ? `<p class="note bad">${esc(this.msg)}</p>` : ''}`;
    }
    if (p === 'still') return `<p class="note">Checking that the phone is not moving. Do not touch it.</p>${this.msg ? `<p class="note bad">${esc(this.msg)}</p>` : ''}`;
    if (p === 'walk') {
      return `<div class="walk-live"><div class="stat"><b id="msN">${this.obs.length}</b><span>good frames</span></div><div class="stat"><b id="msT">0 s</b><span>of 25 s</span></div></div>
        <div class="bar-line"><i id="msBar" style="width:0%"></i></div>
        <p class="t2" id="msWhy">${esc(WHY.none)}</p>`;
    }
    if (p === 'solve') return '<p class="note">Measuring the floor from your walk.</p>';
    if (p === 'result') {
      const r = this.result;
      if (!r?.ok) return `<p class="note bad">${esc(this.failText(r))}</p>`;
      const q = r.quality;
      const sure = q.level === 'good' ? '' : q.level === 'ok' ? '<p class="sm t2">Measured, but less sure than it could be. Walking again, slowly and further, gives a better result.</p>' : `<p class="note bad">${esc(this.failText(r))}</p>`;
      return `<p class="note ${q.level === 'poor' ? '' : 'ok'}">${esc(describe(r.cam, q))}</p>${sure}
        ${q.level === 'poor' ? '' : '<button class="btn text" id="msPaper">Use a sheet of paper instead</button>'}`;
    }
    if (p === 'sheet') {
      const m = this.calibMsg, f = H.floor(), measured = f.mode === 'sheet' && !this.calib.length;
      const text = m ? m.text : measured ? 'Floor measured. Distances are in metres.' : `${this.calib.length} of 4 corners tapped.`;
      return `<p class="sm t2">Put it near the middle of the view, long side pointing away from the phone.</p>
        <div class="note ${m ? (m.ok ? 'ok' : 'bad') : measured ? 'ok' : ''}">${esc(text)}</div>
        ${this.calib.length ? '<div class="row"><button class="btn sm" id="msClear">Clear taps</button></div>' : ''}
        ${this.canWalk() ? '' : '<p class="sm muted">This phone does not report its tilt to the browser, so measuring by walking is not available. Skipping works, but distances are then estimated and less accurate.</p>'}`;
    }
    const w = H.settings.walk, f = H.floor();
    return `<p class="note ok">${f.mode === 'walk' && w ? esc(describe(w.cam, w.quality)) : 'Measured with an A4 sheet. Distances are in metres.'}</p>`;
  }

  failText(r) {
    if (!r || r.why === 'few') return 'Not enough of the walk was seen. Walk again, slowly, with your whole body in view.';
    const q = r.quality;
    if (q.spanM < 1.5) return 'The walk was too short to measure from. Walk again, all the way to the far side.';
    if (q.edge) return 'The result does not look like a real room. Check your height and walk again, or use a sheet of paper.';
    return 'The walk did not fit one person walking upright. Walk again, alone in view, or use a sheet of paper.';
  }

  wire(el) {
    const q = s => el.querySelector(s), H = this.h;
    const setCm = cm => { H.settings.statureCm = Math.max(120, Math.min(210, Math.round(cm))); H.save(); const i = q('#msCm'); if (i) i.value = H.settings.statureCm; };
    if (q('#msLess')) q('#msLess').onclick = () => setCm(this.stature().cm - 1);
    if (q('#msMore')) q('#msMore').onclick = () => setCm(this.stature().cm + 1);
    if (q('#msCm')) q('#msCm').onchange = e => setCm(+e.target.value || 165);
    if (q('#msUnsure')) q('#msUnsure').onchange = e => { H.settings.statureUnsure = e.target.checked; if (e.target.checked) setCm(165); H.save(); };
    if (q('#msPaper')) q('#msPaper').onclick = () => this.to('sheet');
    if (q('#msClear')) q('#msClear').onclick = () => { this.calib = []; this.calibMsg = null; this.s.render(); };
  }

  to(phase) {
    const keepMsg = phase === 'intro' && this.phase === 'walk' && this.msg;
    this.reset();
    if (keepMsg) this.msg = keepMsg;
    this.phase = phase;
    this.s.render();
  }

  // ---------------------------------------------------------------- the walk

  startStill() {
    this.reset();
    this.phase = 'still'; this.stillSince = performance.now();
    this.s.render();
  }

  tick(now) {
    const sen = this.h.sensors();
    if (this.phase === 'still') {
      if (sen?.steady(1500, 0.6)) {
        const p = sen.pose(1500);
        this.ref = { up: p.up, tiltDeg: p.tiltDeg, rollDeg: p.rollDeg };
        if (p.tiltDeg < 5) { this.phase = 'intro'; this.msg = 'The phone is not tilted down. Tilt it so it looks at the floor, then try again.'; this.s.render(); return; }
        this.phase = 'walk'; this.t0 = now; this.obs = [];
        this.h.setMinFps(WALK.fps);
        this.s.render();
        this.h.say('Walk now. Slowly to the far side of the room, then back.');
      } else if (now - this.stillSince > 8000 && !this.msg) {
        this.msg = 'The phone is moving. Fix it so it cannot move, then wait a moment.'; this.s.render();
      }
      return;
    }
    if (this.phase !== 'walk') return;
    const el = this.h.el, set = (sel, text) => { const x = el.querySelector(sel); if (x && x.textContent !== text) x.textContent = text; };
    const secs = Math.min(25, Math.floor((now - this.t0) / 1000));
    set('#msN', String(this.obs.length)); set('#msT', `${secs} s`);
    set('#msWhy', WHY[this.why] || WHY.none);
    const bar = el.querySelector('#msBar');
    if (bar) bar.style.width = `${Math.round(100 * Math.min(1, this.progress()))}%`;
    const main = el.querySelector('#suMain');
    if (main && main.disabled && this.obs.length >= WALK.manualAfter) { main.disabled = false; main.textContent = 'Done walking'; }
    // The phone must not move while the walk is measured.
    if (sen?.available && this.ref && sen.driftDeg(this.ref.up, 800) > WALK.driftDeg) {
      this.to('intro'); this.msg = 'The phone moved during the walk. Fix it in place and walk again.'; this.s.render();
    }
  }

  progress() {
    const n = this.obs.length;
    if (!n) return 0;
    const sizes = this.obs.map(o => o.size), small = Math.min(...sizes), iFar = sizes.indexOf(small);
    const out = Math.min(1, (Math.max(...sizes) / small - 1) / (WALK.sizeRatio - 1));
    const last = sizes.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, n);
    const back = iFar < n - 1 ? Math.min(1, (last / small - 1) / (WALK.backRatio - 1)) : 0;
    return Math.min(n / WALK.minFrames, 0.6 * out + 0.4 * back);
  }

  // Pose landmarks for every processed camera frame while setup is open.
  onPose(lists, now) {
    if (this.phase !== 'walk') return;
    if (lists.length > 1) this.note('many', now);
    else if (!lists.length) this.note('none', now);
    else {
      const o = observe(lists[0], { rollDeg: this.ref.rollDeg, aspect: this.h.aspect() });
      if (o.pts) { this.obs.push(o); this.note('ok', now); }
      else this.note(o.why, now);
    }
    if (this.progress() >= 1) this.solve();
    else if (now - this.t0 > WALK.maxMs) {
      if (this.obs.length >= WALK.minToSolve) this.solve();
      else { this.to('intro'); this.msg = 'Nobody was seen walking. Stand in view of the phone and try again.'; this.s.render(); }
    }
  }

  // Keeps a reason on screen for a moment so it does not flicker.
  note(why, now) {
    if (why === 'ok' || why !== this.why && now - this.whyAt > 1200) { this.why = why; this.whyAt = now; }
  }

  solve() {
    if (this.phase !== 'walk') return;
    this.h.setMinFps(0);
    this.frozen = this.snapshot();
    this.phase = 'solve'; this.s.render();
    const { cm, unsure } = this.stature();
    setTimeout(() => {
      if (this.phase !== 'solve') return;
      this.result = solveWalk(this.obs, { statureM: cm / 100, tiltDeg: this.ref.tiltDeg, rollDeg: this.ref.rollDeg, aspect: this.h.aspect(), unsure });
      this.phase = 'result';
      this.s.render();
      if (this.result.ok && this.result.quality.level !== 'poor') this.h.say(describe(this.result.cam, this.result.quality));
    }, 30);
  }

  snapshot() {
    const v = this.h.video();
    if (!v?.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return c;
  }

  accept() {
    const H = this.h, r = this.result, { cm, unsure } = this.stature();
    if (!r?.ok) return;
    const q = r.quality;
    H.settings.walk = {
      cam: { heightM: r.cam.heightM, hfovDeg: r.cam.hfovDeg, tiltDeg: r.cam.tiltDeg, rollDeg: r.cam.rollDeg },
      aspect: r.cam.aspect, up: this.ref.up, cameraId: H.camId() || '', statureCm: cm, unsure,
      quality: { level: q.level, medianPct: q.medianPct, nearM: q.nearM, farM: q.farM, spanM: q.spanM, frames: q.frames },
      at: Date.now(),
    };
    H.settings.sheet = null;
    H.save(); H.applyFloor();
    this.frozen = null;
  }

  forget() { const H = this.h; H.settings.sheet = null; H.settings.walk = null; H.save(); H.applyFloor(); }

  // ---------------------------------------------------------------- the A4 sheet

  pointerDown(p) {
    if (this.phase !== 'sheet') return false;
    this.calibMsg = null;
    this.calib.push(p);
    if (this.calib.length === 4) {
      const H = this.h, r = H.floor().setSheet(this.calib, H.aspect());
      if (r.ok) {
        H.settings.sheet = this.calib.map(c => ({ u: c.u, v: c.v })); H.settings.walk = null; H.save();
        this.calibMsg = { ok: true, text: 'Floor measured. Distances are now in metres.' };
      } else { this.calibMsg = { ok: false, text: r.error }; H.applyFloor(); }
      this.calib = [];
    }
    this.s.render();
    return true;
  }

  hint() {
    if (this.phase === 'sheet' && !(this.h.floor().mode === 'sheet' && !this.calib.length)) return `Tap corner ${Math.min(4, this.calib.length + 1)} of the A4 sheet`;
    if (this.phase === 'still') return 'Hold the phone still';
    if (this.phase === 'walk') return 'Walk to the far side and back';
    return '';
  }

  // ---------------------------------------------------------------- drawing on the camera view

  draw(ctx, vp) {
    const P = (u, v) => [vp.x + u * vp.w, vp.y + v * vp.h];
    if (this.phase === 'sheet') { D.drawCalib(ctx, vp, this.calib, this.h.floor()); return; }
    if (this.phase === 'walk' || this.phase === 'solve') {
      const n = this.obs.length;
      this.obs.forEach((o, i) => {
        const [x, y] = P(o.foot.u, o.foot.v);
        ctx.fillStyle = `rgba(236,238,240,${(0.25 + 0.75 * (i + 1) / n).toFixed(2)})`;
        ctx.beginPath(); ctx.ellipse(x, y, 5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
      });
      return;
    }
    if (this.phase === 'result' && this.result?.ok) drawGrid(ctx, vp, this.result.cam, this.result.quality);
    else if (this.phase === 'done' && this.h.floor().mode === 'walk' && this.h.settings.walk) drawGrid(ctx, vp, { ...this.h.settings.walk.cam, aspect: this.h.aspect() }, this.h.settings.walk.quality);
  }
}

// A 1 m floor grid seen through a camera, with the far end of the walk marked.
export function drawGrid(ctx, vp, cam, q) {
  const C = makeCamera(cam, cam.aspect);
  const P = (x, z) => { const p = C.project(x, 0, z); return p ? [vp.x + p.u * vp.w, vp.y + p.v * vp.h] : null; };
  ctx.save();
  ctx.beginPath(); ctx.rect(vp.x, vp.y, vp.w, vp.h); ctx.clip();
  ctx.strokeStyle = 'rgba(236,238,240,0.6)'; ctx.lineWidth = 1.25;
  const line = (x0, z0, x1, z1) => {
    ctx.beginPath(); let pen = false;
    for (let i = 0; i <= 40; i++) {
      const p = P(x0 + (x1 - x0) * i / 40, z0 + (z1 - z0) * i / 40);
      if (!p) { pen = false; continue; }
      if (pen) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); pen = true; }
    }
    ctx.stroke();
  };
  const far = Math.max(6, Math.ceil((q?.farM || 5) + 2));
  for (let x = -6; x <= 6; x++) line(x, 0.2, x, far);
  for (let z = 1; z <= far; z++) line(-6, z, 6, z);
  ctx.restore();
}
