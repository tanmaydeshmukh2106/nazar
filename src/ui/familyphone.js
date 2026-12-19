// The family phone (FEATURES A8). Join a guardian from its QR link or its code; then the guardian's heartbeat, the
// stick-figure view, alerts with the reason, and "I'm going" so two people do not run. Where the person is (at
// home or away) decides who gets notices. Each phone picks English or Hindi; alerts arrive in both.
// host: { settings, save, voice }.
import { FamilyClient, cleanCode } from '../family.js';
import { guardianState, guardianLine, alertUi, agoText, ringDue, VIEW_DENIED, homeLine } from '../pairing.js';
import { FAM_HI, fill2, CONN_HI, WORD_HI, agoHi, VIEW_DENIED_HI, guardianLineHi, hazardHi } from '../i18n.js';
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
    this.lang = host.settings.famLang === 'hi' ? 'hi' : 'en';
    $('#famLang').onclick = () => this.setLang(this.lang === 'hi' ? 'en' : 'hi');
    $('#famConnect').onclick = () => this.connect();
    $('#faGo').onclick = () => this.going();
    $('#faHelp').onclick = () => this.help();
    $('#faDismiss').onclick = () => this.hide();
    $('#famNap').querySelectorAll('[data-v]').forEach(b => { b.onclick = () => this.fc?.send({ type: 'nap', on: b.dataset.v === 'on' }); });
    $('#famWatch').onclick = () => this.fc?.send({ type: 'watching', on: !this.watchingMe });
    // From an alert, the live view keeps the alert so "It's fine" can answer it there.
    $('#faSee').onclick = () => { const m = this.f?.active; this.hide(); this.see(this.canFine(m) ? m : null); };
    $('#faFine').onclick = () => this.fine(this.f?.active);
    $('#fvFine').onclick = () => { const m = this.f?.fineFrom; this.closeView(true); if (m) this.fine(m); };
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
    this.applyLang();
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

  // ---- language (DESIGN 6): this phone only. Alerts and the guardian's status carry Hindi text (i18n.js).
  tx(en, key, vars) { return this.lang === 'hi' && FAM_HI[key] ? fill2(FAM_HI[key], vars) : en; }
  al(m) { return this.lang === 'hi' && Array.isArray(m?.hi) ? { ...m, title: m.hi[0], body: m.hi[1] } : m; }
  denied(reason, fallback = 'direct') { const T = this.lang === 'hi' ? VIEW_DENIED_HI : VIEW_DENIED; return T[reason] || (fallback ? T[fallback] : ''); }
  setLang(l) {
    this.lang = l === 'hi' ? 'hi' : 'en';
    this.h.settings.famLang = this.lang; this.h.save();
    this.applyLang();
    const f = this.f;
    if (!f) { this.conn(this.connState || 'idle'); return; }
    this.conn(this.connState || 'idle');
    if (f.frame) this.message(f.frame);
    else if (f.opened) this.status('idle', this.tx('Connected', 'connected'), this.tx('Waiting for the guardian.', 'waitingDot'));
    if (f.hb?.health === 'held') this.message(f.hb);
    this.guard(); this.list();
  }
  applyLang() {
    const hi = this.lang === 'hi';
    document.querySelectorAll('#family [data-hi]').forEach(el => { el.dataset.en ??= el.textContent; el.textContent = hi ? FAM_HI[el.dataset.hi] : el.dataset.en; });
    document.querySelectorAll('#family [data-hi-ph]').forEach(el => { el.dataset.enPh ??= el.placeholder; el.placeholder = hi ? FAM_HI[el.dataset.hiPh] : el.dataset.enPh; });
    for (const id of ['#faFine', '#fvFine']) $(id).dataset.holdLabel = hi ? FAM_HI.fineHold : 'Keep holding';
    const b = $('#famLang');
    b.textContent = hi ? 'English' : 'हिन्दी'; b.lang = hi ? 'en' : 'hi';
    $('#family').lang = hi ? 'hi' : 'en';
    this.watchUi(this.f?.hb || {});
  }
  watchUi(m) {
    this.watchingMe = !!m.watcherId && m.watcherId === this.fc?.peer?.id;
    $('#famWatch').textContent = this.watchingMe ? this.tx('Stop watching', 'watchStop') : this.tx('I’m watching', 'watchMe');
    $('#famWatchMsg').textContent = this.watchingMe ? this.tx('You are watching. Alone notices come to you first, for up to 20 minutes.', 'watchMine')
      : m.watcher ? this.tx(`${m.watcher} is watching.`, 'watchOther', { who: m.watcher }) : this.tx('Say you are keeping an eye on the child. Alone notices come to you first.', 'watchMsg');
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
    this.connState = s;
    $('#famConn').textContent = (this.lang === 'hi' ? CONN_HI[s] : CONN[s]) || s;
    $('#famConn').className = 'chip' + (s === 'open' ? ' on' : '');
    const f = this.f;
    if (!f) return;
    if (s === 'open') {
      f.opened = true; clearTimeout(f.slow);
      if (!f.frame) this.status('idle', this.tx('Connected', 'connected'), this.tx('Waiting for the guardian.', 'waitingDot'));
    } else if (s === 'connecting') {
      // A redial: the card keeps its message until the link opens or fails.
    } else if (f.opened) {
      // The link dropped, so the last status and stick figures are out of date and go.
      f.frame = null;
      this.status('idle', this.tx('Reconnecting', 'reconnecting'), s === 'missing' ? this.tx('The guardian is not answering. Keep Nazar open on the guardian phone. This phone keeps trying.', 'noAnswer') : this.tx('The link to the guardian dropped. This phone keeps trying.', 'dropped'));
    } else if (s === 'missing') {
      this.status('idle', this.tx('Guardian not found', 'notFound'), this.tx('Check the code, and keep Nazar open on the guardian phone.', 'checkCode'));
    }
  }
  status(level, title, detail) {
    $('#famStatus').className = 'status big lvl-' + level;
    $('#famStTitle').textContent = title; $('#famStDetail').textContent = detail;
  }

  async connect() {
    const S = this.h.settings, code = cleanCode($('#famCode').value), name = ($('#famName').value || '').trim() || 'Family';
    if (code.length !== 6) { $('#famErr').textContent = this.tx('The code has six letters and numbers.', 'errCode'); return; }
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
      if (!f.opened) this.status('idle', this.tx('Connecting', 'connecting'), '');
      this.list();
      f.slow = setTimeout(() => {
        if (this.f !== f || f.opened) return;
        $('#famStTitle').textContent = this.tx('Still connecting', 'still');
        $('#famStDetail').textContent = this.tx('Keep Nazar open on the guardian phone. Phones on the same Wi-Fi link fastest.', 'stillDetail');
      }, 15000);
      f.tick = setInterval(() => this.guard(), 1000);
      this.guard();
      this.loop();
    } catch (e) {
      const why = e.message || e.type || e;
      $('#famErr').textContent = this.tx(`Could not connect: ${why}`, 'errConnect', { e: why });
      this.conn('idle');
    }
    $('#famConnect').disabled = false;
  }

  // The heartbeat line: OK with the battery, late, or offline (with one buzz when it goes offline).
  guard() {
    const f = this.f;
    if (!f || !this.fc) return;
    const st = guardianState(f.hb ? this.fc.lastAt : null, Date.now());
    let line = guardianLine(f.hb, st);
    if (this.lang === 'hi') line = guardianLineHi(line, f.hb, st);
    const el = $('#famGuard');
    el.className = `fam-guard lvl-${line.level}`;
    $('#famGuardText').textContent = line.text + (line.detail ? `${this.lang === 'hi' ? '।' : '.'} ${line.detail}` : '');
    if (st.state === 'offline' && !f.offline) { f.offline = true; this.h.voice.vibrate([400]); this.add({ level: 'escalate', title: this.tx('Guardian offline', 'offTitle'), body: this.tx('Nothing heard from it for 40 s. Still trying.', 'offBody'), at: Date.now() }); }
    if (st.state !== 'offline' && f.offline) { f.offline = false; this.add({ level: 'info', title: this.tx('Guardian back online', 'backTitle'), at: Date.now() }); }
  }

  message(m) {
    const f = this.f;
    if (!f || !m || typeof m !== 'object') return;
    if (m.type === 'hb') {
      f.hb = m; this.setLive(m.live); this.setRec(m.rec); this.guard();
      // No frames come while guarding is paused, so the last headline ("Aaru is safe") would stay up.
      if (m.health === 'held') this.status('notice', this.tx('Guarding is paused', 'heldTitle'), this.tx('An adult paused the guardian phone for 10 minutes. It starts again by itself.', 'heldDetail'));
      $('#famNapRow').hidden = !m.napAvail;
      // By link, not by name: two phones can share a name.
      this.watchUi(m);
      $('#famNap').querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', (b.dataset.v === 'on') === !!m.nap));
      return;
    }
    if (m.type === 'rec-frame') { this.recFrame(m); return; }
    if (m.type === 'rec-end') { this.recPlay(m); return; }
    if (m.type === 'rec-none') { this.recNone(m); return; }
    if (m.type === 'view-start') { f.viewEnd = Date.now() + (m.secs || 60) * 1000; return; }
    if (m.type === 'view-denied') { this.closeView(false); this.seeMsg(this.denied(m.reason)); return; }
    if (m.type === 'frame') {
      f.frame = m;
      const h = homeLine(m.st, m.people, m.child || 'Your child');
      if (this.lang === 'hi') {
        const safe = h.title === `${m.child || 'Your child'} is safe.`;
        h.title = safe ? fill2(FAM_HI.safe, { child: m.child || 'बच्चा' }) : m.st?.hi?.[0] || h.title;
        h.detail = m.st?.hi?.[1] ?? h.detail;
      }
      this.status(h.level, h.title, h.detail);
      return;
    }
    if (m.type === 'hello') {
      // Said on the first link of a visit, and again when the guardian switches between guarding and the simulation.
      if (!f.linked || m.mode !== f.mode) this.add({ level: 'info', title: m.mode === 'sim' ? this.tx('Linked to the simulated home', 'helloSim') : this.tx(`Linked to ${m.child}’s guardian`, 'helloLive', { child: m.child }), body: m.mode === 'sim' ? this.tx('Alerts here come from the simulation.', 'helloSimBody') : '', at: Date.now() });
      f.linked = true; f.mode = m.mode; f.child = m.child; this.setLive(m.live); this.setRec(m.rec);
      return;
    }
    if (m.type === 'test') {
      this.add({ level: 'info', title: this.tx('Test from Nazar', 'testTitle'), body: this.tx('Alerts reach this phone.', 'testBody'), at: Date.now() });
      this.show({ level: 'info', title: this.tx('Test from Nazar', 'testTitle'), body: this.tx('Alerts from the guardian reach this phone.', 'testCard') }, false);
      this.h.voice.chime('notice'); this.h.voice.vibrate([150]);
      return;
    }
    if (m.type !== 'alert') return;
    if (m.level === 'clear') {
      if (f.active && f.active.eventId === m.eventId) this.hide();
      if (m.title && f.seen.delete(m.eventId)) this.add({ level: 'calm', title: m.title, body: m.body, hi: m.hi, at: m.at });
      return;
    }
    if (m.level === 'ack') {
      // The guardian's echo of this phone's own answer confirms it rather than adding a second line.
      if (f.going && m.by === f.name) { f.going.body = this.tx('The other phones were told.', 'goingDone'); f.going = null; this.list(); }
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
    $('#faAgo').textContent = this.lang === 'hi' ? agoHi(m.rx, now) : agoText(m.rx, now);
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
    const t = this.al(m);
    $('#faWord').textContent = (this.lang === 'hi' ? WORD_HI[m.level] : ui?.word) || this.tx('Nazar', 'nazar');
    $('#faAgo').textContent = '';
    $('#faTitle').textContent = t.title; $('#faBody').textContent = t.body || '';
    // The moment of the alert as stick figures (DESIGN 4.5), on the full-screen alerts only.
    const still = $('#faSnap'), fr = f?.frame;
    still.hidden = !(act && ui?.takeover && fr);
    if (!still.hidden) paint(still, fr, '', this.lang === 'hi');   // at once: a phone in the background runs no animation frames
    $('#faGo').hidden = !act;
    $('#faHelp').hidden = !(act && m.level === 'sos');
    $('#faFine').hidden = !(act && this.canFine(m));
    $('#faSee').hidden = !act || !f?.live;
    $('#faDismiss').hidden = false;
    $('#faDismiss').textContent = act ? this.tx('Dismiss', 'dismiss') : this.tx('OK', 'ok');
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
    f.going = sent ? { level: 'ack', title: this.tx('You are going', 'goingTitle'), body: this.tx('Telling the other phones.', 'goingTelling'), at: Date.now() } : null;
    this.add(f.going || { level: 'escalate', title: this.tx('Not sent', 'notSent'), body: this.tx('This phone has lost its link to the guardian, so the other phones may still be alerted.', 'notSentBody'), at: Date.now() });
    if (!sent) { this.hide(); return; }
    // The ringing stops; the card says so for a moment, then goes.
    clearInterval(f.ringT); f.active = null;
    const el = $('#famAlert');
    el.className = 'fam-alert l-ack';
    $('#faWord').textContent = this.tx('Going', 'goingWord'); $('#faAgo').textContent = '';
    $('#faTitle').textContent = this.tx('You’re going', 'goingTitle'); $('#faBody').textContent = this.tx('The other phones were told.', 'goingDone');
    $('#faGo').hidden = true; $('#faDismiss').hidden = true; $('#faSee').hidden = true; $('#faHelp').hidden = true; $('#faFine').hidden = true;
    f.doneT = setTimeout(() => this.hide(), 2500);
  }

  // "It's fine" (held for a second) after a look: the guardian closes this alert on every phone, and a hazard stays
  // quiet on phones for 2 minutes. The voice in the room stays armed. Not for SOS or "gone out".
  canFine(m) { return !!m?.eventId && m.level !== 'sos' && m.fine !== false; }
  fine(m) {
    const f = this.f;
    if (!f || !this.canFine(m)) return;
    if (!this.fc?.send({ type: 'fine', by: f.name, eventId: m.eventId })) {
      this.add({ level: 'escalate', title: this.tx('Not sent', 'notSent'), body: this.tx('This phone has lost its link to the guardian, so the other phones may still be alerted.', 'notSentBody'), at: Date.now() });
      return;
    }
    clearInterval(f.ringT); clearTimeout(f.doneT); f.active = null; f.fineFrom = null;
    const el = $('#famAlert');
    el.hidden = false; el.className = 'fam-alert l-ack';
    $('#faWord').textContent = this.tx('Fine', 'fineWord'); $('#faAgo').textContent = '';
    $('#faTitle').textContent = this.tx('You said it’s fine', 'fineTitle'); $('#faBody').textContent = this.tx('The other phones were told. The voice in the room stays on.', 'fineDone');
    $('#faSnap').hidden = true;
    for (const id of ['#faGo', '#faDismiss', '#faSee', '#faHelp', '#faFine']) $(id).hidden = true;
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
    const row = a => { const t = this.al(a); return `<li class="l-${esc(a.level)}"><span class="t">${new Date(a.at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span><b>${esc(t.title)}</b>${t.body ? esc(t.body) : ''}${canRec(a) ? `<button class="btn sm rec-btn" data-rec="${esc(a.eventId)}">${esc(this.tx('View recording', 'recView'))}</button>` : ''}</li>`; };
    $('#famAlerts').innerHTML = f.alerts.length ? f.alerts.map(row).join('') : `<li class="l-info">${esc(this.tx('Alerts from the guardian appear here.', 'feedEmpty'))}</li>`;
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
    if (!this.fc?.send({ type: 'rec-req', eventId })) { this.seeMsg(this.tx('This phone has lost its link to the guardian.', 'recLost')); return; }
    f.recv = { eventId, frames: [], done: false };
    const al = f.alerts.find(a => a.eventId === eventId && alertUi(a.level));
    $('#fvCap').innerHTML = `${esc((al && this.al(al).title) || this.tx('Recording', 'recTitle'))}<small>${esc(this.tx('Snapshots from the guardian phone. Nothing is saved on this phone.', 'recNote'))}</small>`;
    $('#famViewer').hidden = false; $('#fvVideo').hidden = true; $('#fvMore').hidden = true; $('#fvFine').hidden = true;
    $('#fvMsg').hidden = false; $('#fvMsg').textContent = this.tx('Getting the recording', 'recGetting'); $('#fvLeft').textContent = '';
    f.viewWait = setTimeout(() => { if (this.f === f && f.recv?.eventId === eventId && !f.recv.done) $('#fvMsg').textContent = this.tx('The guardian did not send it. It may be out of reach.', 'recNotSent'); }, 10000);
  }
  recFrame(m) {
    const r = this.f?.recv;
    if (!r || r.eventId !== m.eventId || r.done || !m.data) return;
    r.frames[m.i] = { t: m.t, url: URL.createObjectURL(new Blob([m.data], { type: 'image/jpeg' })) };
    const k = r.frames.filter(Boolean).length;
    $('#fvMsg').textContent = this.tx(`Getting the recording, ${k} of ${m.n}`, 'recProgress', { k, n: m.n });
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
    $('#fvMsg').textContent = m.reason === 'direct' ? this.tx('Recordings need a direct connection between the phones. Alerts still work.', 'recDirect')
      : this.tx('No recording of this alert. Recordings may be off on the guardian, or it is still being saved.', 'recNone');
  }
  seeMsg(text) { const el = $('#famSeeMsg'); el.textContent = text; el.hidden = !text; }
  see(from = null) {
    const f = this.f;
    if (!f?.live) return;
    f.fineFrom = from;
    $('#fvFine').hidden = !from;
    if (f.recv) this.closeView(false);
    this.seeMsg('');
    if (!this.fc?.send({ type: 'view-req' })) { this.seeMsg(this.tx('This phone has lost its link to the guardian.', 'recLost')); return; }
    $('#famViewer').hidden = false; $('#fvMsg').hidden = false; $('#fvMsg').textContent = this.tx('Connecting to the room', 'roomConnecting');
    $('#fvCap').innerHTML = `${esc(this.tx('Live from the guardian phone', 'liveCap'))}<small>${esc(this.tx('Everyone in the room can see that you are viewing.', 'liveNote'))}</small>`;
    $('#fvMore').hidden = false; $('#fvLeft').textContent = '';
    f.viewEnd = null;
    clearTimeout(f.viewWait); clearInterval(f.viewT);
    // No picture in 12 s: most likely no direct route between the phones.
    f.viewWait = setTimeout(() => { if (this.f === f && !f.viewing) { this.closeView(true); this.seeMsg(this.denied('direct')); } }, 12000);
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
  onViewEnd(reason) { this.closeView(false); if (reason) this.seeMsg(this.denied(reason, '')); }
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
      paint(cv, f.frame, this.tx('Waiting for the guardian…', 'paintWaiting'), this.lang === 'hi');
    };
    step();
  }
}

// One frame of stick figures and hazards onto a canvas: the live view, and the still in an alert.
function paint(cv, fr, waiting = 'Waiting for the guardian…', hi = false) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#0b0f14'; c.fillRect(0, 0, W, H);
  if (!fr) { c.fillStyle = '#8592a0'; c.font = '14px Inter, system-ui, sans-serif'; c.fillText(waiting, 14, 26); return; }
  const vp = D.viewport(W, H, fr.a || 16 / 9);
  c.fillStyle = '#10161d'; c.fillRect(vp.x, vp.y, vp.w, vp.h);
  const zs = hi ? fr.zs.map(z => ({ ...z, label: hazardHi(z.kind, z.label).d })) : fr.zs;
  D.drawZones(c, vp, zs, id => ({ state: fr.zs.find(z => z.id === id)?.s || 'watch', eta: Infinity }), { small: true });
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
