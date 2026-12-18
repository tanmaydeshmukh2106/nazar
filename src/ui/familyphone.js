// The family phone (FEATURES A8). Join a guardian from its QR link or its code; then the guardian's heartbeat, the
// stick-figure view, alerts with the reason, and "I'm going" so two people do not run. Where the person is (at
// home or away) decides who gets notices. host: { settings, save, voice }.
import { FamilyClient, cleanCode } from '../family.js';
import { guardianState, guardianLine, alertUi, agoText, ringDue, VIEW_DENIED, homeLine } from '../pairing.js';
import { FAMILY_JOINTS, FAMILY_BONES } from '../config.js';
import * as D from '../draw.js';
import { showSosHelp } from './sos.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CONN = { idle: 'Not connected', connecting: 'Connecting', open: 'Connected', missing: 'Guardian not found, retrying', closed: 'Reconnecting', error: 'Connection problem' };

export class FamilyPhone {
  constructor(host) {
    this.h = host;
    this.fc = null;    // the link to the guardian
    this.f = null;     // this visit: { name, frame, hb, active, alerts, raf, tick, slow, opened, offline }
    this.key = '';     // the relay key from the QR link, kept for the relay
    this.where = 'home';
    $('#famConnect').onclick = () => this.connect();
    $('#faGo').onclick = () => this.going();
    $('#faHelp').onclick = () => this.help();
    $('#faDismiss').onclick = () => this.hide();
    $('#famNap').querySelectorAll('[data-v]').forEach(b => { b.onclick = () => this.fc?.send({ type: 'nap', on: b.dataset.v === 'on' }); });
    $('#famWatch').onclick = () => this.fc?.send({ type: 'watching', on: !this.watchingMe });
    $('#faSee').onclick = () => { this.hide(); this.see(); };
    $('#famSee').onclick = () => this.see();
    $('#fvClose').onclick = () => this.closeView(true);
    $('#fvMore').onclick = () => { if (this.fc?.send({ type: 'view-more' })) $('#fvMore').hidden = true; };
    for (const id of ['#famWhere', '#famWhereLive']) {
      $(id).addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) this.setWhere(b.dataset.v); });
    }
  }

  // pair: { code, key } from the link, or null to offer the guardian this phone joined last.
  open(pair) {
    const S = this.h.settings, last = S.join?.code ? S.join : null;
    const use = pair || last;
    document.title = 'Nazar: family phone';
    $('#famJoin').hidden = false; $('#famLive').hidden = true; $('#famAlert').hidden = true; $('#famErr').textContent = '';
    $('#famCode').value = use?.code || '';
    this.key = use?.key || (last && use?.code === last.code ? last.key : '') || '';
    $('#famName').value = S.famName || '';
    this.where = S.famWhere === 'away' ? 'away' : 'home';
    this.showWhere();
    this.conn('idle');
  }

  leave() {
    this.fc?.close(); this.fc = null;
    const f = this.f;
    if (f) { cancelAnimationFrame(f.raf); clearInterval(f.tick); clearTimeout(f.slow); clearInterval(f.ringT); clearTimeout(f.doneT); }
    this.closeView(false); this.seeMsg('');
    this.f = null;
    $('#famAlert').hidden = true;
  }

  showWhere() {
    for (const id of ['#famWhere', '#famWhereLive']) $(id).querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === this.where));
  }
  setWhere(v) {
    this.where = v === 'away' ? 'away' : 'home';
    this.h.settings.famWhere = this.where; this.h.save();
    this.showWhere();
    this.fc?.setPresence(this.where);
  }

  conn(s) {
    $('#famConn').textContent = CONN[s] || s;
    $('#famConn').className = 'chip' + (s === 'open' ? ' on' : '');
    const f = this.f;
    if (!f) return;
    if (s === 'open') {
      f.opened = true; clearTimeout(f.slow);
      if (!f.frame) this.status('idle', 'Connected', 'Waiting for the guardian.');
    } else if (s === 'connecting') {
      // A redial: the card keeps its message until the link opens or fails.
    } else if (f.opened) {
      // The link dropped, so the last status and stick figures are out of date and go.
      f.frame = null;
      this.status('idle', 'Reconnecting', s === 'missing' ? 'The guardian is not answering. Keep Nazar open on the guardian phone. This phone keeps trying.' : 'The link to the guardian dropped. This phone keeps trying.');
    } else if (s === 'missing') {
      this.status('idle', 'Guardian not found', 'Check the code, and keep Nazar open on the guardian phone.');
    }
  }
  status(level, title, detail) {
    $('#famStatus').className = 'status big lvl-' + level;
    $('#famStTitle').textContent = title; $('#famStDetail').textContent = detail;
  }

  async connect() {
    const S = this.h.settings, code = cleanCode($('#famCode').value), name = ($('#famName').value || '').trim() || 'Family';
    if (code.length !== 6) { $('#famErr').textContent = 'The code has six letters and numbers.'; return; }
    if (S.join?.code === code && !this.key) this.key = S.join.key || '';
    S.famName = name; this.h.save(); this.h.voice.unlock();
    $('#famErr').textContent = ''; $('#famConnect').disabled = true; this.conn('connecting');
    this.leave();
    const fc = new FamilyClient(), f = { name, frame: null, hb: null, active: null, alerts: [], raf: 0, tick: 0, slow: 0, opened: false, offline: false, linked: false, seen: new Set(), going: null };
    this.fc = fc; this.f = f;
    try {
      await fc.connect(code, name, { onStatus: s => this.conn(s), onMessage: m => this.message(m), onView: s => this.onView(s), onViewEnd: r => this.onViewEnd(r) }, this.where);
      S.join = { code, key: this.key }; this.h.save();
      $('#famJoin').hidden = true; $('#famLive').hidden = false;
      $('#famAlerts').innerHTML = '<li class="l-info">Alerts from the guardian appear here.</li>';
      f.slow = setTimeout(() => {
        if (this.f !== f || f.opened) return;
        $('#famStTitle').textContent = 'Still connecting';
        $('#famStDetail').textContent = 'Keep Nazar open on the guardian phone. Phones on the same Wi-Fi link fastest.';
      }, 15000);
      f.tick = setInterval(() => this.guard(), 1000);
      this.guard();
      this.loop();
    } catch (e) {
      $('#famErr').textContent = `Could not connect: ${e.message || e.type || e}`;
      this.conn('idle');
    }
    $('#famConnect').disabled = false;
  }

  // The heartbeat line: OK with the battery, late, or offline (with one buzz when it goes offline).
  guard() {
    const f = this.f;
    if (!f || !this.fc) return;
    const st = guardianState(f.hb ? this.fc.lastAt : null, Date.now()), line = guardianLine(f.hb, st);
    const el = $('#famGuard');
    el.className = `fam-guard lvl-${line.level}`;
    $('#famGuardText').textContent = line.text + (line.detail ? `. ${line.detail}` : '');
    if (st.state === 'offline' && !f.offline) { f.offline = true; this.h.voice.vibrate([400]); this.add({ level: 'escalate', title: 'Guardian offline', body: 'Nothing heard from it for 40 s. Still trying.', at: Date.now() }); }
    if (st.state !== 'offline' && f.offline) { f.offline = false; this.add({ level: 'info', title: 'Guardian back online', at: Date.now() }); }
  }

  message(m) {
    const f = this.f;
    if (!f || !m || typeof m !== 'object') return;
    if (m.type === 'hb') {
      f.hb = m; this.setLive(m.live); this.setRec(m.rec); this.guard();
      // No frames come while guarding is paused, so the last headline ("Aaru is safe") would stay up.
      if (m.health === 'held') this.status('notice', 'Guarding is paused', 'An adult paused the guardian phone for 10 minutes. It starts again by itself.');
      $('#famNapRow').hidden = !m.napAvail;
      // By link, not by name: two phones can share a name.
      this.watchingMe = !!m.watcherId && m.watcherId === this.fc?.peer?.id;
      $('#famWatch').textContent = this.watchingMe ? 'Stop watching' : 'I’m watching';
      $('#famWatchMsg').textContent = this.watchingMe ? 'You are watching. Alone notices come to you first, for up to 20 minutes.'
        : m.watcher ? `${m.watcher} is watching.` : 'Say you are keeping an eye on the child. Alone notices come to you first.';
      $('#famNap').querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', (b.dataset.v === 'on') === !!m.nap));
      return;
    }
    if (m.type === 'rec-frame') { this.recFrame(m); return; }
    if (m.type === 'rec-end') { this.recPlay(m); return; }
    if (m.type === 'rec-none') { this.recNone(m); return; }
    if (m.type === 'view-start') { f.viewEnd = Date.now() + (m.secs || 60) * 1000; return; }
    if (m.type === 'view-denied') { this.closeView(false); this.seeMsg(VIEW_DENIED[m.reason] || VIEW_DENIED.direct); return; }
    if (m.type === 'frame') {
      f.frame = m;
      const h = homeLine(m.st, m.people, m.child || 'Your child');
      this.status(h.level, h.title, h.detail);
      return;
    }
    if (m.type === 'hello') {
      // Said on the first link of a visit, and again when the guardian switches between guarding and the simulation.
      if (!f.linked || m.mode !== f.mode) this.add({ level: 'info', title: m.mode === 'sim' ? 'Linked to the simulated home' : `Linked to ${m.child}’s guardian`, body: m.mode === 'sim' ? 'Alerts here come from the simulation.' : '', at: Date.now() });
      f.linked = true; f.mode = m.mode; f.child = m.child; this.setLive(m.live); this.setRec(m.rec);
      return;
    }
    if (m.type === 'test') {
      this.add({ level: 'info', title: 'Test from Nazar', body: 'Alerts reach this phone.', at: Date.now() });
      this.show({ level: 'info', title: 'Test from Nazar', body: 'Alerts from the guardian reach this phone.' }, false);
      this.h.voice.chime('notice'); this.h.voice.vibrate([150]);
      return;
    }
    if (m.type !== 'alert') return;
    if (m.level === 'clear') {
      if (f.active && f.active.eventId === m.eventId) this.hide();
      if (m.title && f.seen.delete(m.eventId)) this.add({ level: 'calm', title: m.title, body: m.body, at: m.at });
      return;
    }
    if (m.level === 'ack') {
      // The guardian's echo of this phone's own answer confirms it rather than adding a second line.
      if (f.going && m.by === f.name) { f.going.body = 'The other phones were told.'; f.going = null; this.list(); }
      else this.add(m);
      if (f.active) this.hide();
      return;
    }
    if (m.eventId) f.seen.add(m.eventId);
    m.rx = Date.now();
    this.add(m);
    if (alertUi(m.level) && m.ring !== false) this.show(m, true);
  }

  // Sound and vibration for the alert on screen; escalate and SOS repeat until someone answers.
  ring(first) {
    const f = this.f, m = f?.active, ui = m && alertUi(m.level);
    if (!ui) return;
    const now = Date.now();
    $('#faAgo').textContent = agoText(m.rx, now);
    if (!first && !ringDue(ui, m.rx, f.rangAt, now)) return;
    f.rangAt = now;
    this.h.voice.chime(ui.chime);
    this.h.voice.vibrate(ui.buzz);
  }

  // An alert (act: with "I'm going"), or a message with OK. Notices are a banner; the rest take the whole screen.
  show(m, act) {
    const f = this.f, ui = alertUi(m.level);
    if (f) { f.active = act ? m : null; clearInterval(f.ringT); clearTimeout(f.doneT); }
    const el = $('#famAlert');
    el.hidden = false; el.className = 'fam-alert l-' + m.level + (act && ui && !ui.takeover ? ' banner' : '');
    $('#faWord').textContent = ui?.word || 'Nazar';
    $('#faAgo').textContent = '';
    $('#faTitle').textContent = m.title; $('#faBody').textContent = m.body || '';
    // The moment of the alert as stick figures (DESIGN 4.5), on the full-screen alerts only.
    const still = $('#faSnap'), fr = f?.frame;
    still.hidden = !(act && ui?.takeover && fr);
    if (!still.hidden) paint(still, fr);   // at once: a phone in the background runs no animation frames
    $('#faGo').hidden = !act;
    $('#faHelp').hidden = !(act && m.level === 'sos');
    $('#faSee').hidden = !act || !f?.live;
    $('#faDismiss').hidden = false;
    $('#faDismiss').textContent = act ? 'Dismiss' : 'OK';
    $('#faDismiss').className = act ? 'btn ghost' : 'btn primary big';
    if (act && f) { this.ring(true); f.ringT = setInterval(() => this.ring(false), 1000); }
  }
  hide() {
    $('#famAlert').hidden = true;
    const f = this.f;
    if (f) { f.active = null; clearInterval(f.ringT); clearTimeout(f.doneT); }
  }

  // First aid and a short report for the SOS on screen (T3.15). SOS comes from a fall, or a thud and stillness.
  help() {
    const m = this.f?.active;
    if (!m) return;
    showSosHelp({ kind: 'fall', hazard: 'Possible fall', at: m.at || m.rx, sentence: m.body, childName: this.f.child || '' });
  }

  going() {
    const f = this.f;
    if (!f) return;
    const sent = !!this.fc?.send({ type: 'ack', by: f.name, eventId: f.active?.eventId });
    f.going = sent ? { level: 'ack', title: 'You are going', body: 'Telling the other phones.', at: Date.now() } : null;
    this.add(f.going || { level: 'escalate', title: 'Not sent', body: 'This phone has lost its link to the guardian, so the other phones may still be alerted.', at: Date.now() });
    if (!sent) { this.hide(); return; }
    // The ringing stops; the card says so for a moment, then goes.
    clearInterval(f.ringT); f.active = null;
    const el = $('#famAlert');
    el.className = 'fam-alert l-ack';
    $('#faWord').textContent = 'Going'; $('#faAgo').textContent = '';
    $('#faTitle').textContent = 'You’re going'; $('#faBody').textContent = 'The other phones were told.';
    $('#faGo').hidden = true; $('#faDismiss').hidden = true; $('#faSee').hidden = true; $('#faHelp').hidden = true;
    f.doneT = setTimeout(() => this.hide(), 2500);
  }

  add(m) {
    const f = this.f;
    if (!f) return;
    f.alerts.unshift(m); f.alerts = f.alerts.slice(0, 15);
    this.list();
  }
  list() {
    const f = this.f;
    if (!f) return;
    // One "View recording" per event, on its newest line.
    const seen = new Set(), canRec = a => f.rec && a.eventId && alertUi(a.level) && !seen.has(a.eventId) && seen.add(a.eventId);
    $('#famAlerts').innerHTML = f.alerts.map(a => `<li class="l-${esc(a.level)}"><span class="t">${new Date(a.at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span><b>${esc(a.title)}</b>${a.body ? esc(a.body) : ''}${canRec(a) ? `<button class="btn sm rec-btn" data-rec="${esc(a.eventId)}">View recording</button>` : ''}</li>`).join('');
    $('#famAlerts').querySelectorAll('[data-rec]').forEach(b => { b.onclick = () => this.viewRec(b.dataset.rec); });
  }

  // ---- live view (FEATURES C7): only when the guardian allows it; 60 s, "+60 s" once, phone to phone.
  setLive(on) {
    const f = this.f;
    if (!f) return;
    f.live = !!on;
    $('#famSee').hidden = !f.live;
    $('#faSee').hidden = !f.live || $('#faGo').hidden;
    // Live view turned off: close a live view, but not a recording being watched.
    if (!f.live && !f.recv) this.closeView(false);
  }
  // ---- event recordings (FEATURES C8): the guardian sends an alert's snapshots; shown from memory, never saved.
  setRec(on) {
    const f = this.f;
    if (!f || f.rec === !!on) return;
    f.rec = !!on; this.list();
  }
  viewRec(eventId) {
    const f = this.f;
    if (!f) return;
    this.closeView(true);
    if (!this.fc?.send({ type: 'rec-req', eventId })) { this.seeMsg('This phone has lost its link to the guardian.'); return; }
    f.recv = { eventId, frames: [], done: false };
    const al = f.alerts.find(a => a.eventId === eventId && alertUi(a.level));
    $('#fvCap').innerHTML = `${esc(al?.title || 'Recording')}<small>Snapshots from the guardian phone. Nothing is saved on this phone.</small>`;
    $('#famViewer').hidden = false; $('#fvVideo').hidden = true; $('#fvMore').hidden = true;
    $('#fvMsg').hidden = false; $('#fvMsg').textContent = 'Getting the recording'; $('#fvLeft').textContent = '';
    f.viewWait = setTimeout(() => { if (this.f === f && f.recv?.eventId === eventId && !f.recv.done) $('#fvMsg').textContent = 'The guardian did not send it. It may be out of reach.'; }, 10000);
  }
  recFrame(m) {
    const r = this.f?.recv;
    if (!r || r.eventId !== m.eventId || r.done || !m.data) return;
    r.frames[m.i] = { t: m.t, url: URL.createObjectURL(new Blob([m.data], { type: 'image/jpeg' })) };
    $('#fvMsg').textContent = `Getting the recording, ${r.frames.filter(Boolean).length} of ${m.n}`;
  }
  recPlay(m) {
    const f = this.f, r = f?.recv;
    if (!r || r.eventId !== m.eventId) return;
    r.done = true; clearTimeout(f.viewWait);
    const fr = r.frames.filter(Boolean);
    if (!fr.length) { this.recNone(m); return; }
    const img = $('#fvImg');
    img.hidden = false; $('#fvMsg').hidden = true;
    let k = 0;
    const show = () => {
      const x = fr[k]; img.src = x.url;
      $('#fvLeft').textContent = `${x.t >= 0 ? '+' : '-'}${Math.abs(x.t / 1000).toFixed(1)} s`;
      k = (k + 1) % fr.length;
    };
    clearInterval(f.recT); show(); f.recT = setInterval(show, 500);
  }
  recNone(m) {
    const f = this.f, r = f?.recv;
    if (!r || r.eventId !== m.eventId) return;
    r.done = true; clearTimeout(f.viewWait);
    $('#fvMsg').hidden = false;
    $('#fvMsg').textContent = m.reason === 'direct' ? 'Recordings need a direct connection between the phones. Alerts still work.'
      : 'No recording of this alert. Recordings may be off on the guardian, or it is still being saved.';
  }
  seeMsg(text) { const el = $('#famSeeMsg'); el.textContent = text; el.hidden = !text; }
  see() {
    const f = this.f;
    if (!f?.live) return;
    if (f.recv) this.closeView(false);
    this.seeMsg('');
    if (!this.fc?.send({ type: 'view-req' })) { this.seeMsg('This phone has lost its link to the guardian.'); return; }
    $('#famViewer').hidden = false; $('#fvMsg').hidden = false; $('#fvMsg').textContent = 'Connecting to the room';
    $('#fvCap').innerHTML = 'Live from the guardian phone<small>Everyone in the room can see that you are viewing.</small>';
    $('#fvMore').hidden = false; $('#fvLeft').textContent = '';
    f.viewEnd = null;
    clearTimeout(f.viewWait); clearInterval(f.viewT);
    // No picture in 12 s: most likely no direct route between the phones.
    f.viewWait = setTimeout(() => { if (this.f === f && !f.viewing) { this.closeView(true); this.seeMsg(VIEW_DENIED.direct); } }, 12000);
  }
  onView(stream) {
    const f = this.f;
    if (!f) return;
    f.viewing = true; clearTimeout(f.viewWait);
    const v = $('#fvVideo');
    v.srcObject = stream; v.play().catch(() => {});
    $('#famViewer').hidden = false; $('#fvMsg').hidden = true;
    f.viewEnd ??= Date.now() + 60000;
    clearInterval(f.viewT);
    const tick = () => { const s = Math.max(0, Math.ceil((f.viewEnd - Date.now()) / 1000)); $('#fvLeft').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    tick(); f.viewT = setInterval(tick, 500);
  }
  onViewEnd(reason) { this.closeView(false); if (reason) this.seeMsg(VIEW_DENIED[reason] || ''); }
  closeView(tell) {
    const f = this.f;
    if (tell && !f?.recv) this.fc?.endView();
    if (f) {
      f.viewing = false; clearTimeout(f.viewWait); clearInterval(f.viewT); clearInterval(f.recT);
      for (const x of f.recv?.frames || []) if (x) URL.revokeObjectURL(x.url);
      f.recv = null;
    }
    const v = $('#fvVideo'); v.srcObject = null; v.hidden = false;
    const img = $('#fvImg'); img.hidden = true; img.removeAttribute('src');
    $('#famViewer').hidden = true;
  }

  // The stick-figure view, drawn from the guardian's frames.
  loop() {
    const cv = $('#famView');
    const step = () => {
      const f = this.f;
      if (!f) return;
      f.raf = requestAnimationFrame(step);
      paint(cv, f.frame);
    };
    step();
  }
}

// One frame of stick figures and hazards onto a canvas: the live view, and the still in an alert.
function paint(cv, fr) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#0b0f14'; c.fillRect(0, 0, W, H);
  if (!fr) { c.fillStyle = '#8592a0'; c.font = '14px Inter, system-ui, sans-serif'; c.fillText('Waiting for the guardian…', 14, 26); return; }
  const vp = D.viewport(W, H, fr.a || 16 / 9);
  c.fillStyle = '#10161d'; c.fillRect(vp.x, vp.y, vp.w, vp.h);
  D.drawZones(c, vp, fr.zs, id => ({ state: fr.zs.find(z => z.id === id)?.s || 'watch', eta: Infinity }), { small: true });
  for (const p of fr.people) {
    const col = p.r === 'c' ? D.COLORS.child : D.COLORS.adult, pts = [];
    for (let i = 0; i < FAMILY_JOINTS.length; i++) pts.push({ x: p.p[2 * i], y: p.p[2 * i + 1], ok: p.p[2 * i] >= 0 });
    c.strokeStyle = col; c.lineWidth = 3; c.lineCap = 'round';
    for (const [a, b] of FAMILY_BONES) {
      if (!pts[a].ok || !pts[b].ok) continue;
      c.beginPath(); c.moveTo(vp.x + pts[a].x * vp.w, vp.y + pts[a].y * vp.h); c.lineTo(vp.x + pts[b].x * vp.w, vp.y + pts[b].y * vp.h); c.stroke();
    }
    if (pts[0].ok) { c.beginPath(); c.arc(vp.x + pts[0].x * vp.w, vp.y + pts[0].y * vp.h, 6, 0, Math.PI * 2); c.stroke(); }
  }
}
