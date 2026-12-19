// Nazar web prototype: app shell, guardian loop, simulation and family phone.
import { CFG, HAZARDS, STAGES, COCO_HAZARD, FAMILY_JOINTS } from './config.js';
import { Floor } from './floor.js';
import { toPerson, Tracker } from './scene.js';
import { upVector, POSTURE_WORDS } from './posture.js';
import { CamHealth } from './perception/camhealth.js';
import { Engine, Governor, labelOf } from './engine.js';
import { sentence, theName } from './explain.js';
import { Recorder } from './recorder.js';
import { Advisor, fmtMin } from './advisor.js';
import { Voice } from './voice.js';
import { VoiceBank } from './voicebank.js';
import { callText, spokenCall, ALERT_HI } from './i18n.js';
import { Vision } from './vision.js';
import { SoundCues } from './sound.js';
import { FamilyHost, newCode } from './family.js';
import { newKey } from './relay.js';
import { pairLink, parsePair, phoneLine, VIEW, viewDecision, viewerLine, viewLeft } from './pairing.js';
import { FamilyPhone } from './ui/familyphone.js';
import { Sim } from './sim.js';
import * as D from './draw.js';
import { Sensors } from './sensors.js';
import { Setup, STEPS as SETUP_STEPS } from './ui/setup.js';
import { SelfTest } from './ui/selftest.js';
import { ChildVoice } from './ui/child.js';
import { thingOf } from './ui/teach.js';
import { DoorWatch } from './perception/doors.js';
import { overlaps, DOOR } from './hazardstate.js';
import { SCENARIOS, scenarioById, judge, groupOf } from './scenarios.js';
import { loadRoom3D } from './ui/room3d.js';
import { GuardView } from './ui/guardview.js';
import { HealthView } from './ui/healthview.js';
import { ProjectorView } from './ui/projector.js';
import { perf, Bench, Rate, Tiers, batteryPerHour, reportTable, uptimeText } from './perf.js';
import { Today } from './today.js';
import { countNearMiss, dayOf } from './fixes.js';
import { renderFixes } from './ui/fixes.js';
import { Capture, clearRecordings } from './capture.js';
import { REC, storageLine, frameAt as snapAt } from './recordings.js';
import { aloneFor, watching, watchLeft } from './alone.js';
// Install and offline
import { setupInstall } from './ui/install.js';
import { showSosHelp } from './ui/sos.js';
import { enhance } from './ui/motion.js';

const QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const DEFAULTS = {
  name: 'Aaru', sayName: '', ageMonths: null, stage: 'crawler', lang: 'hi', phraseHi: callText('hi'), phraseEn: callText('en'),
  rhyme: true, useClip: false, sound: false, privacy: false, model: 'full', cameraId: '', zones: [], sheet: null, walk: null, statureCm: 165, statureUnsure: false, setupDone: false, setupStep: 0, guide: false, famName: '', famWhere: 'home', pair: null, demoPair: null, join: null, liveView: false, recordings: 'off', simRec: 'snaps', aloneS: 60,
};
const settings = { ...DEFAULTS, ...store.get('nazar.settings', {}) };
const save = () => store.set('nazar.settings', settings);
const voice = new Voice();
// The parent's recorded takes, from this phone's storage, ready to play. (nazar.clip held an older single recording.)
const bank = new VoiceBank();
bank.load().then(c => voice.setClips(c));
store.del('nazar.clip');

const A = {
  session: 0, mode: null, running: false, paused: false, raf: 0, clock: 0, lastTick: 0, lastDraw: 0, lastUi: 0,
  engine: null, tracker: null, floor: null, recorder: null, advisor: null, governor: null, sim: null,
  vision: null, sound: null, host: null, video: $('#video'), stream: null, videoReady: false, cams: [],
  snap: null, zones: [], aspect: 16 / 9, vp: { x: 0, y: 0, w: 1, h: 1 }, dpr: 1, cssW: 0, cssH: 0,
  tab: 'live', sensors: null, hostStarting: null,
  famFeed: [], simPhone: null, latency: null, frameStart: 0, timings: { pose: 0, track: 0, risk: 0 },
  startedAt: 0, restarts: 0, holdUntil: 0, bench: new Bench(), rate: new Rate(), tiers: new Tiers(), today: new Today(), fix: { tally: {}, done: {} }, batt0: null, batt1: null,
  lastFrameSend: 0, lastHand: 0, handHits: 0, handAlertAt: -1e9, downgraded: false, wake: null, flashT: 0, evVersion: -1, simEnded: false,
};
const canvas = $('#view'), ctx = canvas.getContext('2d');
const clockNow = () => (A.mode === 'sim' ? A.clock : performance.now());
const childName = () => A.engine?.profile.name || settings.name || 'Your child';

// ---------------------------------------------------------------- routing
function show(id) { for (const s of ['landing', 'monitor', 'family', 'lab']) $('#' + s).hidden = s !== id; }
function parseHash() {
  const [path, q] = location.hash.replace(/^#/, '').split('?');
  return { path: path || '/', q: new URLSearchParams(q || '') };
}
function route() {
  const { path, q } = parseHash();
  const session = ++A.session;
  voice.stop(); leaveMonitor(); leaveFamily(); lab?.unmountLab();
  if (path === '/sim' || path.startsWith('/sim/')) { show('monitor'); startSim(path.slice(5)); }
  else if (path === '/lab') {
    show('lab');
    import('./ui/lab.js').then(m => { lab = m; if (session === A.session) m.mountLab($('#lab')); });
  }
  else if (path === '/guard') { show('monitor'); startGuard(); }
  else if (path === '/family' || path.startsWith('/family/')) { show('family'); famPhone.open(parsePair(location.hash)); }
  else { show('landing'); document.title = 'Nazar: stops toddlers before danger'; window.scrollTo(0, 0); }
}
let lab = null;
window.addEventListener('hashchange', route);
$$('[data-go]').forEach(b => b.addEventListener('click', () => { voice.unlock(); location.hash = b.dataset.go; }));
// In-page links on the landing page scroll; changing the hash would send them through the router.
$$('[data-to]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); $('#' + a.dataset.to)?.scrollIntoView({ behavior: 'smooth' }); }));
// Chrome plays sound only after a tap on the page; the first tap anywhere unlocks it.
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { if (!voice.ready) voice.unlock(); }, true);
$('#monBack').onclick = () => { location.hash = '#/'; };
$('#famBack').onclick = () => { location.hash = '#/'; };

// ---------------------------------------------------------------- pipeline
function initPipeline() {
  A.governor?.stop();
  A.floor = new Floor(); A.tracker = new Tracker(); A.recorder = new Recorder(); A.governor = new Governor();
  A.engine = new Engine(onEngine); A.engine.setFloor(A.floor); A.engine.alone.afterS = settings.aloneS;
  A.tracker.place = (t, p, fp) => A.engine.place(t, p, fp);
  A.advisor = new Advisor({ events: () => A.recorder.events, stats: () => A.engine.stats, profile: () => A.engine.profile, zones: () => A.zones });
  Object.assign(A, { famFeed: [], simPhone: null, snap: null, latency: null, simEnded: false, evVersion: -1, clock: 0, acc: 0, lastTick: 0,
    handHits: 0, downgraded: false, paused: false,
    lastFrameSend: -1e9, lastHand: -1e9, handAlertAt: -1e9, timings: { pose: 0, track: 0, risk: 0 },
    startedAt: performance.now(), restarts: 0, holdUntil: 0, bench: new Bench(), rate: new Rate(), tiers: new Tiers(), today: new Today(), fix: { tally: {}, done: {} }, batt0: null, batt1: null });
  perf.clear();
}

function setMode(mode) {
  A.mode = mode;
  A.capture?.flush();
  const cap = new Capture({ mode: recMode(), persist: mode === 'live', stream: () => pictureStream(REC.videoW, REC.videoH, 15), onError: () => recFailed(cap) });
  A.capture = cap;
  $('#viewWrap').classList.toggle('sim', mode === 'sim');
  $('#monMode').textContent = mode === 'sim' ? 'Simulation' : 'Guarding';
  $('#caption').hidden = mode !== 'sim';
  $('#gvLive').hidden = mode !== 'live';   // the way back to the guarding screen after "Show camera"
  $('#summary').hidden = true; $('#gate').hidden = true; $('#hint').hidden = true;
  $('#toasts').innerHTML = ''; $('#flash').className = 'flash';
  setup.close(); $('#pane-setup').hidden = true; $('#tabs').hidden = false;
  $('#simPause').textContent = 'Pause';
  $('#pairBox').hidden = true; $('#pairBtn').textContent = 'Pair a phone'; $('#pairBtn').disabled = false;
  setStatus({ level: 'idle', title: 'Starting', detail: '' });
  setTab('live');
}

function run() {
  A.running = true; A.lastTick = 0;
  cancelAnimationFrame(A.raf);
  A.raf = requestAnimationFrame(loop);
}

const STEP = 1 / 60;
function loop(t) {
  if (!A.running) return;
  A.raf = requestAnimationFrame(loop);
  const elapsed = A.lastTick ? Math.min(0.25, (t - A.lastTick) / 1000) : 0;
  A.lastTick = t;
  if (A.mode === 'sim') {
    // Fixed steps on the simulation clock, so the pipeline sees the same frames at any display rate.
    if (!A.paused && !A.simEnded) {
      A.acc += elapsed;
      while (A.acc >= STEP && !A.simEnded && A.mode === 'sim') {
        A.acc -= STEP;
        A.clock += STEP * 1000;
        A.sim.tick(STEP, simHooks);
        if (!A.simEnded && A.governor.due(A.clock)) { A.governor.mark(A.clock); process(A.clock); }
      }
      $('#capProg').style.width = (A.sim.progress() * 100).toFixed(1) + '%';
    }
  } else if (A.videoReady) {
    const now = performance.now();
    // Paused by an adult: no frames are processed, and the watchdog is told the camera is fine. Setup opened during
    // a pause still gets its poses (the engine sees an empty room while setup is open, so nothing can alert).
    if (A.governor.due(now)) { A.governor.mark(now); if (held() && !setup.isOpen) A.lastFrameAt = now; else process(now); }
  }
  if (!A.running) return;
  if (t - A.lastDraw > 32) { A.lastDraw = t; draw(); }
  if (t - A.lastUi > 150) { A.lastUi = t; ui(); }
}

function process(now) {
  A.frameStart = performance.now();
  A.rate.add(now);   // the demo room's own clock there, so a catch-up after a stall is not counted as speed
  A.tiers.frame(A.governor.tier, now);
  let lists = [];
  if (A.mode === 'sim') lists = A.sim.landmarks();
  else { try { lists = A.vision.detect(A.video); A.lastFrameAt = performance.now(); } catch (e) { console.warn(e); return; } }
  const t1 = performance.now();
  const people = [];
  for (const lm of lists) { const p = toPerson(lm); if (p) people.push(p); }
  A.tracker.update(people, now, A.floor, A.aspect);
  if (A.mode === 'live') {
    if (now - (A.upAt || -1e9) > 1000) { A.upAt = now; A.engine.setUp(upNow()); A.engine.setListening(!!A.sound?.on); }
    if (setup.isOpen) setup.onPose(lists, now);
    A.doors?.update(now, A.video, A.zones, A.tracker.tracks, A.engine);
  }
  // The demo room's doors are known, as taught doors would be.
  if (A.mode === 'sim') for (const z of A.zones) { const st = A.sim.door(z.id); A.engine.setFactor(z.id, st ? DOOR.factor[st] : 1, st); }
  const t2 = performance.now();
  // Guarding starts when setup is done: while it is open the engine sees an empty room and cannot alert.
  const snap = A.engine.step(now, A.mode === 'live' && setup.isOpen ? [] : A.tracker.tracks);
  const t3 = performance.now();
  A.recorder.push(now, A.tracker.tracks);
  if (A.mode === 'sim') A.simLog.statuses.add(snap.status.title);
  A.governor.update(now, snap);
  A.snap = snap;
  A.today.frame(now, snap.child?.floor || null, snap.top?.s.R || 0);
  const ema = (a, b) => (a ? a * 0.85 + b * 0.15 : b);
  A.timings.pose = A.mode === 'sim' ? 0 : A.vision.ms;
  A.timings.track = ema(A.timings.track, t2 - t1);
  perf.add('track', t2 - t1); perf.add('risk', t3 - t2);
  A.timings.risk = ema(A.timings.risk, t3 - t2);
  if (A.host?.count && now - A.lastFrameSend > 200) { A.lastFrameSend = now; A.host.send(frameMsg(snap)); }
  if (A.mode === 'live') { handCheck(now, snap); autoModel(); }
}

// ---------------------------------------------------------------- engine actions
function onEngine(a) {
  const name = childName();
  if (A.mode === 'sim' && A.simLog) A.simLog.events.push({ type: a.type, kind: a.zone?.kind, at: a.now, dFloor: a.s?.dFloor });
  if (a.type.startsWith('nap-')) A.sim?.notify(a.type, a.zone?.kind);
  switch (a.type) {
    // Every alert carries the engine's reasons (Alert v2 `why`) and one plain explanation built from them.
    case 'start': {
      const why = sentence(a.s.why, name), the = theName(a.label);
      const ev = A.recorder.begin({ kind: 'zone', zoneId: a.zone.id, zoneKind: a.zone.kind, label: a.label, level: 'notice', aspect: A.aspect, why }, a.now, A.zones);
      a.s.eventId = ev.id;
      const title = `${name} is ${a.climb ? 'climbing next to' : a.s.vToward > 0.05 ? 'heading to' : 'near'} ${the}`;
      if (!A.engine.quiet(a.zone.id, a.now)) sendFamily({ v: 2, level: 'notice', title, body: why, why: a.s.why, eventId: ev.id, hi: hiA('start', { kind: a.zone.kind, label: a.label, climb: !!a.climb, toward: a.s.vToward > 0.05, why: a.s.why }) });
      A.today.mark(A.snap?.child?.floor, a.zone.kind);
      countNearMiss(fixStore().tally, a.zone.id, Date.now());
      if (A.mode === 'live') save();
      A.capture?.start(ev.id, a.now, { title, level: 'notice' });
      break;
    }
    case 'voice': {
      const why = sentence(a.s.why, name), the = theName(a.label);
      A.recorder.patch(a.s.eventId, { level: 'voice', voice: true, why });
      speakAlert(a.zone.id);
      flash('voice', `${name}, ruko!`, a.climb ? `Climbing next to ${the}` : `About to reach ${the}`);
      // Once someone said "I'm going", later steps of the event reach the phones without ringing them.
      if (!A.engine.quiet(a.zone.id, a.now)) sendFamily({ v: 2, level: 'voice', title: `Nazar spoke to ${name}`, body: why, why: a.s.why, eventId: a.s.eventId, ring: !a.s.acked, hi: hiA('voice', { why: a.s.why }) });
      A.sim?.notify('voice', a.zone.kind);
      break;
    }
    case 'voice-skipped': {
      const why = sentence(a.s.why, name), the = theName(a.label);
      A.recorder.patch(a.s.eventId, { level: 'voice', skipped: true, why });
      flash('voice', `${name} at ${the}`, 'Voice limit reached here, so phones were alerted');
      voice.chime('voice');
      if (!A.engine.quiet(a.zone.id, a.now)) sendFamily({ v: 2, level: 'voice', title: `${name} is at ${the}`, body: `${why} The voice limit for this hazard was reached, so only phones were alerted.`, why: a.s.why, eventId: a.s.eventId, ring: !a.s.acked, hi: hiA('skipped', { kind: a.zone.kind, label: a.label, why: a.s.why }) });
      A.sim?.notify('voice', a.zone.kind);
      break;
    }
    case 'escalate': {
      const the = theName(a.label);
      A.recorder.patch(a.s.eventId, { level: 'escalate' });
      flash('escalate', 'No answer', `${name} is still near ${the}`);
      voice.chime('escalate');
      sendFamily({ v: 2, level: 'escalate', title: `Check on ${name} now`, body: `${name} has been near ${the} for ${a.afterS ?? 15} s and nobody answered. ${sentence(a.s.why, name)}`, why: a.s.why, eventId: a.s.eventId, hi: hiA('escalate', { kind: a.zone.kind, label: a.label, afterS: a.afterS ?? 15, why: a.s.why }) });
      break;
    }
    case 'climb': {
      const ev = A.recorder.begin({ kind: 'climb', label: 'Climbing', level: 'notice', aspect: A.aspect }, a.now, A.zones);
      a.ev.eventId = ev.id;
      A.capture?.start(ev.id, a.now, { title: `${name} is climbing`, level: 'notice' });
      sendFamily({ level: 'notice', title: `${name} is climbing`, body: 'Not next to a window, balcony door or stairs. Nobody in reach.', eventId: ev.id, hi: hiA('climb') });
      break;
    }
    case 'climb-end': {
      if (!a.ev.eventId) break;
      A.recorder.end(a.ev.eventId, a.now, { outcome: a.outcome });
      A.capture?.end(a.ev.eventId, a.now);
      sendFamily({ level: 'clear', eventId: a.ev.eventId, title: 'The climbing alert is over', body: `${a.outcome}.`, hi: hiA('climbEnd', { outcome: a.outcome }) }, true);
      break;
    }
    case 'turned-back': {
      A.recorder.patch(a.s.eventId, { outcome: `Turned back ${a.after.toFixed(1)} s after the voice` });
      feed('info', `${name} turned back ${a.after.toFixed(1)} s after the voice`);
      break;
    }
    case 'end': {
      const ev = A.recorder.get(a.s.eventId), outcome = ev?.outcome || a.outcome;
      if (ev) A.recorder.end(ev.id, a.now, { outcome });
      A.capture?.end(a.s.eventId, a.now);
      // Phones that were alerted about this event learn how it ended.
      sendFamily({ level: 'clear', eventId: a.s.eventId, title: `The ${theName(a.label).slice(4)} alert is over`, body: `${outcome}.`, hi: hiA('end', { kind: a.zone.kind, label: a.label, outcome }) }, true);
      break;
    }
    case 'ack': {
      for (const s of A.zones.map(z => A.engine.state(z.id))) if (s && (s.state !== 'watch' || s.pendingEnd != null) && s.eventId) A.recorder.patch(s.eventId, { acked: a.by });
      sendFamily({ level: 'ack', by: a.by, title: `${a.by} is going`, body: 'The other phones will not be alerted.', hi: hiA('ack', { by: a.by }) });
      break;
    }
    case 'sos': {
      const ev = A.recorder.begin({ kind: 'sos', label: 'Possible fall', level: 'sos', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: 'Every family phone alerted' });
      A.capture?.start(ev.id, a.now, { title: `SOS: check on ${name}`, level: 'sos' }); A.capture?.end(ev.id, a.now);
      const how = { fall: 'saw a fall', both: 'heard a thud and saw a fall' }[a.cause] || 'heard a thud';
      flash('sos', 'SOS', `${{ fall: 'A fall', both: 'A thud and a fall' }[a.cause] || 'A thud'}, then no movement from ${name}`);
      voice.chime('sos');
      sendFamily({ level: 'sos', title: `SOS: check on ${name}`, body: `The guardian ${how}, then saw no movement.`, eventId: ev.id, fine: false, hi: hiA('sos', { cause: a.cause }) });
      break;
    }
    case 'sound': {
      const ev = A.recorder.begin({ kind: 'sound', label: a.text, level: 'info', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: `Heard: ${a.label}` });
      toast(a.text, '', 'info');
      if (a.group === 'cry') sendFamily({ level: 'info', title: `${name} may be crying`, body: 'Heard by the guardian phone.', hi: hiA('cry') });
      else if (a.notice) sendFamily({ level: 'notice', title: a.text, body: `${name} is in the room. Heard by the guardian phone.`, eventId: ev.id, hi: hiA('sound', { text: a.text }) });
      else feed('info', a.text);
      break;
    }
    // Last seen at the open main door, then 10 s out of view: every phone at once (FEATURES B13).
    case 'gone-out': {
      A.sim?.notify('gone-out', a.zone.kind);
      const ev = A.recorder.begin({ kind: 'gone', zoneId: a.zone.id, label: a.label, level: 'escalate', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: 'Every family phone alerted' });
      A.goneEv = ev.id;
      A.capture?.start(ev.id, a.now, { title: `${name} may have gone out`, level: 'escalate' }); A.capture?.end(ev.id, a.now);
      flash('escalate', `${name} may have gone out`, `Last seen at ${theName(a.label)}, open. Every family phone alerted.`);
      voice.chime('escalate');
      sendFamily({ level: 'escalate', title: `${name} may have gone out of ${theName(a.label)}`, body: `Last seen at ${theName(a.label)}, which is open, then out of view for 10 s. Please check now.`, eventId: ev.id, fine: false, hi: hiA('gone', { kind: a.zone.kind, label: a.label }) });
      break;
    }
    case 'back-in-view': {
      feed('ack', `${name} is back in view after ${a.afterS} s`);
      sendFamily({ level: 'clear', eventId: A.goneEv, title: `${name} is back in view`, body: `Seen again in the room after ${a.afterS} s.`, hi: hiA('back', { afterS: a.afterS }) }, true);
      A.goneEv = null;
      break;
    }
    case 'exit-open': {
      const title = `${theName(a.label).replace(/^t/, 'T')} is open`, line = `Open for 2 minutes, with ${name} in the room and no adult in view.`;
      feed('info', title); toast(title, line, 'notice');
      sendFamily({ level: 'info', title, body: line, hi: hiA('exitOpen', { kind: a.exit?.kind || 'exit', label: a.label }) });
      break;
    }
    // Nap mode (FEATURES B14): the voice stays off while the child is on the bed.
    case 'nap-waking':
      feed('info', `${name} is waking up`);
      sendFamily({ level: 'info', title: `${name} is waking up`, body: `Sitting up on ${theName(a.label)} during nap mode.`, hi: hiA('napWaking', { kind: 'bed', label: a.label }) });
      break;
    case 'nap-edge': {
      const where = theName(a.label), ev = A.recorder.begin({ kind: 'nap', zoneId: a.zone?.id, label: `Near the edge of ${where}`, level: 'notice', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: 'Phones alerted, voice kept off' });
      A.capture?.start(ev.id, a.now, { title: `${name} is near the edge of ${where}`, level: 'notice' }); A.capture?.end(ev.id, a.now);
      sendFamily({ level: 'notice', title: `${name} is near the edge of ${where}`, body: `${name} is up on ${where} during nap mode. The voice stays off so it does not startle ${name}.`, eventId: ev.id, hi: hiA('napEdge', { kind: 'bed', label: a.label }) });
      break;
    }
    case 'nap-left':
      feed('info', `${name} is off ${theName(a.label)}. The voice is back on.`);
      sendFamily({ level: 'info', title: `${name} is up and off ${theName(a.label)}`, body: 'No adult in view, so the voice is back on.', hi: hiA('napLeft', { kind: 'bed', label: a.label }) });
      break;
    case 'nap-off':
      feed('info', 'Nap mode ended: up with an adult for 2 minutes');
      A.host?.send(A.host.heartbeat());
      break;
    case 'alone': {
      const w = watcher(), title = `${name} is alone in ${A.mode === 'sim' ? 'the living room' : 'the room'} (${aloneFor(a.secs)})`;
      feed('notice', title);
      sendFamily({ level: 'notice', title, body: w ? `No adult in view. Sent to ${w.name}, who is watching.` : 'No adult in view.', to: w?.peer, hi: hiA('alone', { sim: A.mode === 'sim', secs: a.secs, watcher: w?.name }) });
      break;
    }
    case 'fall-check':
      feed('notice', `${name} came down fast from climbing`);
      sendFamily({ level: 'notice', title: `Check on ${name}`, body: `${name} came down fast from climbing.`, hi: hiA('fallCheck') });
      break;
    case 'alarm': {
      const ev = A.recorder.begin({ kind: 'sound', label: a.text, level: 'escalate', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: 'Every family phone alerted' });
      A.capture?.start(ev.id, a.now, { title: a.text, level: 'escalate' }); A.capture?.end(ev.id, a.now);
      flash('escalate', a.text, 'Every family phone alerted');
      voice.chime('escalate');
      sendFamily({ level: 'escalate', title: a.text, body: 'Heard by the guardian phone. Please check now.', eventId: ev.id, hi: hiA('alarm', { text: a.text }) });
      break;
    }
  }
}

// The call in the parent's voice (live mode, when recorded) or the phone's. If the child is still going 2 s after the
// call starts, once it has ended, the rhyme follows.
function speakAlert(zoneId) {
  const live = A.mode === 'live', clips = live && settings.useClip, session = A.session;
  const text = spokenCall(live ? settings : { ...settings, name: childName(), sayName: '' });
  const t0 = A.frameStart || performance.now(), at = performance.now();
  perf.add('decide', at - t0);   // timing marks (SUBMISSION M1): frame start, decision, first sound
  const r = voice.call({ text, lang: settings.lang, clips });
  // From the start of the frame that raised the alert (before the pose model ran) to the first sound.
  r.started.then(ts => { if (ts) { A.latency = ts - t0; perf.add('voice', A.latency); perf.add('speak', ts - at); } });
  voice.vibrate([250, 120, 250]);
  if (!settings.rhyme) return;
  r.ended.then(() => sleep(Math.max(0, 2000 - (performance.now() - at)))).then(() => {
    if (session === A.session && !A.paused && A.engine?.stillGoing(zoneId)) voice.rhyme(clips);
  });
}

// ---------------------------------------------------------------- family phones (guardian side)
// Every family alert also carries its Hindi text (i18n.js); each family phone shows the language its owner picked.
const hiA = (k, v = {}) => ALERT_HI[k]({ name: childName(), ...v });

// "It's fine" from a family phone that looked (FEATURES C9): every phone closes that alert, and a hazard alert keeps
// the phones quiet about that hazard for 2 minutes. The voice in the room stays armed. SOS and "gone out" stay on.
function fineFrom(by, eventId) {
  const ev = eventId && A.recorder.get(eventId);
  if (!ev || ev.kind === 'sos' || ev.kind === 'gone') return;
  const z = A.engine.fine(by, clockNow(), eventId), label = z ? z.label || HAZARDS[z.kind].label : '';
  A.recorder.patch(eventId, { fine: by });
  sendFamily({ level: 'clear', eventId, title: `${by} checked: it’s fine`, body: z ? `Phones stay quiet about ${theName(label)} for 2 minutes. The voice in the room stays on.` : '',
    hi: hiA(z ? 'fine' : 'fineOther', { by, kind: z?.kind, label }) }, true);
  feed('ack', `${by} checked: it’s fine`);
}

function sendFamily(al, quiet = false) {
  al.at = Date.now();
  if (A.host?.count) A.host.sendAlert(al);
  if (al.level === 'clear') { if (A.simPhone && A.simPhone.eventId === al.eventId && A.simPhone.level !== 'ack') A.simPhone.active = false; renderFamilyCard(); return; }
  if (quiet) return;
  A.famFeed.unshift(al);
  A.famFeed = A.famFeed.slice(0, 20);
  const who = A.mode === 'sim' ? 'Mum’s phone' : A.host?.count ? `Sent to ${A.host.count} ${A.host.count === 1 ? 'phone' : 'phones'}` : 'Family alert';
  if (al.level !== 'info') toast(`${who}: ${al.title}`, al.body || '', al.level);
  if (A.mode === 'sim' && al.level !== 'info') A.simPhone = { ...al, active: al.level !== 'ack' && al.ring !== false };
  renderFamilyCard();
}

function feed(level, title) { A.famFeed.unshift({ level, title, at: Date.now() }); A.famFeed = A.famFeed.slice(0, 20); renderFamilyCard(); }

function frameMsg(snap) {
  const r3 = v => Math.round(v * 1000) / 1000;
  const people = [];
  for (const t of A.tracker.tracks) {
    if (!t.visible) continue;
    people.push({ r: t.role === 'child' ? 'c' : 'a', p: FAMILY_JOINTS.flatMap(i => { const q = t.person.pts[i]; return q.v > 0.5 ? [r3(q.x), r3(q.y)] : [-1, -1]; }) });
  }
  const zs = A.zones.map(z => ({ id: z.id, kind: z.kind, label: z.label || HAZARDS[z.kind].label, x0: r3(z.x0), y0: r3(z.y0), x1: r3(z.x1), y1: r3(z.y1), s: A.engine.state(z.id)?.state || 'watch' }));
  return { type: 'frame', st: snap.status, people, zs, a: r3(A.aspect), child: childName() };
}

async function loadScript(src) {
  if ([...document.scripts].some(s => s.src === src)) return;
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load failed')); document.head.appendChild(s); });
}

// The guardian's pairing code and relay key, made once and kept, so paired phones find it again after a restart.
// The demo room has its own, so a code shown on a projector or filmed for a video never opens the home's guardian.
const pairKey = () => (A.mode === 'sim' ? 'demoPair' : 'pair');
function pairing() {
  const k = pairKey();
  if (!settings[k]?.code || !settings[k]?.key) { settings[k] = { code: newCode(), key: newKey() }; save(); }
  return settings[k];
}
// What the heartbeat tells family phones every 10 s.
function heartbeat() {
  const b = A.sensors?.battery?.known ? A.sensors.battery : A.governor?.battery, w = watcher();
  return {
    health: A.mode === 'sim' ? (A.paused ? 'paused' : 'sim') : !A.videoReady ? 'nocamera' : setup.isOpen ? 'setup' : held() ? 'held' : A.camHealth?.health.word || 'ok',
    fps: Math.round(A.rate.per(clockNow())), tier: A.governor?.tier ?? null, live: !!settings.liveView, rec: !!A.capture && A.capture.mode !== 'off',
    nap: !!A.engine?.nap.on, napAvail: !!A.zones?.some(z => z.kind === 'bed'), watcher: w?.name ?? null, watcherId: w?.peer ?? null,
    battery: typeof b?.level === 'number' ? Math.round(b.level * 100) / 100 : null, charging: typeof b?.charging === 'boolean' ? b.charging : null,
  };
}

// Starts the family link once per session; setup and the Live tab share it.
function ensureHost() {
  if (A.host?.ready) return Promise.resolve(A.host.code);
  if (A.hostStarting) return A.hostStarting;
  const my = A.session, host = new FamilyHost();
  A.host = host;
  const starting = host.start({
    onJoin: c => { toast('Family phone joined', c.name, 'ack'); feed('ack', `${c.name}’s phone joined`); host.send({ type: 'hello', child: childName(), mode: A.mode, live: !!settings.liveView, rec: !!A.capture && A.capture.mode !== 'off' }); },
    onLeave: c => feed('info', `${c.name}’s phone left`),
    onMessage: (m, c) => {
      if (m.type === 'ack') A.engine.acknowledge(m.by || c?.name || 'Family', clockNow());
      else if (m.type === 'fine') fineFrom(m.by || c?.name || 'Family', m.eventId);
      else if (m.type === 'view-req') startView(c);
      else if (m.type === 'view-more') moreView(c);
      else if (m.type === 'view-end') stopView(c?.conn?.peer);
      else if (m.type === 'rec-req') sendRecording(c, m.eventId);
      else if (m.type === 'nap') setNap(!!m.on, c?.name);
      else if (m.type === 'watching') setWatching(c, !!m.on);
    },
    onChange: () => renderPhones(),
    onWait: n => { if (n === 1) toast('Getting the pairing code back', 'The last link is still closing. This can take a minute.'); },
    heartbeat,
  }, pairing().code).then(code => {
    if (my !== A.session) { host.stop(); throw new Error('The guardian was closed.'); }
    return code;
  }).catch(e => { if (A.host === host) A.host = null; throw e; })
    .finally(() => { if (A.hostStarting === starting) A.hostStarting = null; });
  A.hostStarting = starting;
  return starting;
}

$('#pairBtn').onclick = async () => {
  if (A.host?.ready && !$('#pairBox').hidden) { $('#pairBox').hidden = true; $('#pairBtn').textContent = 'Show code'; return; }
  $('#pairBtn').disabled = true;
  if (!A.host?.ready) $('#pairBtn').textContent = 'Starting';
  try { await renderPairBox(await ensureHost()); $('#pairBtn').textContent = 'Hide code'; }
  catch (e) { toast('Pairing is unavailable', String(e.message || e.type || e)); $('#pairBtn').textContent = 'Pair a phone'; }
  $('#pairBtn').disabled = false;
};

async function qrImg(link, cell = 4) {
  try { await loadScript(QR_LIB); const q = window.qrcode(0, 'M'); q.addData(link); q.make(); return `<img alt="QR code to join" src="${q.createDataURL(cell, 0)}">`; } catch { return ''; }
}
async function renderPairBox(code, box = $('#pairBox'), big = false) {
  const link = pairLink(`${location.origin}${location.pathname}`, code, pairing().key);
  const qr = await qrImg(link);
  box.innerHTML = big
    ? `<p class="micro">Pairing code</p><p class="bigcode">${esc(code)}</p><p class="sm t2">On the family phone, open Nazar, choose “Join as a family phone” and type this code.</p>`
    : `<div class="pair"><div class="qr">${qr}</div><div><div class="micro">Pairing code</div><div class="code">${esc(code)}</div><p>Scan with another phone, or open Nazar on it and choose “Join as a family phone”.</p><p class="mono">${esc(link)}</p><button class="btn text" data-newcode>New code</button></div></div>`;
  box.hidden = false;
  const nc = box.querySelector('[data-newcode]');
  if (nc) nc.onclick = () => newPairCode(box, big);
}
// A new code and key: phones paired with the old code can no longer join (for a lost phone).
async function newPairCode(box, big) {
  if (!confirm('Make a new pairing code? Phones paired now are unlinked and need the new code.')) return;
  // A link still starting belongs to the old code: forget it, so the next start uses the new one.
  A.host?.stop(); A.host = null; A.hostStarting = null;
  settings[pairKey()] = null; pairing();
  renderPhones();
  try { await renderPairBox(await ensureHost(), box, big); } catch (e) { toast('Pairing is unavailable', String(e.message || e.type || e)); }
}

// The phones linked to this guardian, with where they are and how the last test went.
function renderPhones() {
  const el = $('#famPhones'), host = A.host;
  if (!el) return;
  const phones = host?.ready ? host.phones() : [];
  el.hidden = !phones.length;
  if (!phones.length) { el.innerHTML = ''; return; }
  const now = Date.now();
  el.innerHTML = `<ul class="phones">${phones.map(p => { const l = phoneLine(p, now); return `<li class="${l.ok ? '' : 'bad'}">${esc(l.title)}<small>${esc(l.detail)}</small></li>`; }).join('')}</ul>
    ${A.watcher ? `<p class="muted sm">${esc(A.watcher.name)} is watching, ${watchLeft(A.watcher, now)} min left. Alone notices go to ${esc(A.watcher.name)}.</p>` : ''}
    <div class="row" style="margin-bottom:var(--s3)"><button class="btn sm" id="famTest">Send a test alert</button></div>`;
  $('#famTest').onclick = () => { host.test(); setTimeout(renderPhones, 5200); };
}

function renderFamilyCard() {
  const sim = A.mode === 'sim';
  const ph = $('#simPhone');
  ph.hidden = !sim;
  if (sim) {
    const p = A.simPhone;
    ph.innerHTML = `<div class="phone"><div class="ph-top"><span>Mum’s phone (simulated)</span><span>${p ? new Date(p.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span></div>${p
      ? `<div class="ph-card l-${esc(p.level)}"><b>${esc(p.title)}</b><p>${esc(p.body || '')}</p>${p.active && p.level !== 'ack' ? '<button class="btn primary sm" id="simGo">I’m going</button>' : ''}</div>`
      : `<div class="ph-empty">No alerts. Nazar stays quiet while ${esc(childName())} is safe.</div>`}</div>`;
    const go = $('#simGo');
    if (go) go.onclick = () => A.engine.acknowledge('Mum', clockNow());
  }
  const list = $('#famFeedList');
  list.innerHTML = A.famFeed.slice(0, 6).map(f => `<li class="l-${esc(f.level)}"><span class="t">${new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span><b>${esc(f.title)}</b>${f.body ? esc(f.body) : ''}</li>`).join('') ||
    `<li class="l-info">${sim ? 'Alerts sent to the family appear here.' : 'Pair a family phone to send alerts and the stick-figure view to it.'}</li>`;
  renderPhones();
}

// ---------------------------------------------------------------- simulation
const simHooks = {
  caption: text => { $('#capText').textContent = text.replaceAll('{name}', childName()); },
  ack: by => A.engine.acknowledge(by, clockNow()),
  // Scripted sounds take the microphone's path into the engine.
  sound: label => A.engine.soundCue(groupOf(label), label, clockNow()),
  mark: m => { A.simLog.marks[m] = clockNow(); },
  end: () => endSim(),
};

function startSim(id = '') {
  initPipeline(); setMode('sim');
  document.title = 'Nazar: simulation';
  const sc = scenarioById(id || 'tour'), tour = sc.id === 'tour';
  A.scenario = sc; A.simLog = { events: [], statuses: new Set(), marks: {} };
  A.engine.setNap(!!sc.nap, 0);
  A.sim = new Sim(sc); A.aspect = A.sim.aspect;
  // The furnished 3D room replaces the flat drawing once it has loaded.
  A.room3d?.dispose(); A.room3d = null;
  const my = A.session, sim = A.sim;
  loadRoom3D(sim).then(r => { if (r && my === A.session && A.sim === sim) A.room3d = r; else r?.dispose(); });
  A.floor.setCamera(A.sim.cam, A.aspect, 'walk');
  A.engine.setUp(upVector(A.sim.cam.tiltDeg, A.sim.cam.rollDeg || 0));
  A.zones = A.sim.zones(); A.engine.setZones(A.zones);
  A.engine.setProfile({ name: 'Aaru', stage: sc.stage || 'crawler', ageMonths: null });
  buildSettings(); renderFamilyCard(); resize();
  $('#capText').textContent = 'Press start to begin.';
  // A phone paired with the demo room stays linked when the tour restarts.
  if (A.relink && settings.demoPair?.code) ensureHost().catch(() => {});
  A.relink = false;
  const go = () => { $('#gate').hidden = true; A.sim.start(simHooks); run(); };
  if (voice.unlocked) go();
  else {
    run(); A.paused = true;
    gate(tour ? 'A home, simulated' : sc.title, tour ? 'Aaru is a crawling toddler. Watch Nazar decide when to stay quiet, when to alert Mum’s phone and when to speak. Turn your sound on.' : `${sc.line} Turn your sound on.`,
      [{ label: tour ? 'Start the simulation' : 'Start', primary: true, on: () => { voice.unlock(); A.paused = false; go(); } }, { label: 'Other scenarios', on: pickScenario }]);
  }
}

// Every scenario is also an automatic test (tests/scenarios.test.js), checked the same way on the end card.
function pickScenario() {
  const started = A.sim?.phaseIdx >= 0;
  A.paused = true; $('#summary').hidden = true;
  gate('Pick a scenario', 'Each one runs the real tracker and risk engine. Only the people, doors and sounds are scripted.',
    [{ label: 'Back', on: () => { if (A.simEnded) { $('#gate').hidden = true; $('#summary').hidden = false; } else if (started) { $('#gate').hidden = true; A.paused = false; $('#simPause').textContent = 'Pause'; } else route(); } }]);
  const list = $('#gateList'); list.hidden = false; list.innerHTML = '';
  for (const sc of SCENARIOS) {
    const b = document.createElement('button');
    b.className = 'scn' + (sc.id === A.scenario?.id ? ' on' : '');
    b.innerHTML = `<b>${esc(sc.title)}</b><span>${esc(sc.line)}</span>`;
    b.onclick = () => { voice.unlock(); const h = '#/sim/' + sc.id; if (location.hash === h) route(); else location.hash = h; };
    list.appendChild(b);
  }
}

function endSim() {
  A.simEnded = true;
  A.capture?.settle();   // the demo clock stops here, so clips waiting for their last 5 s are saved as they are
  const sc = A.scenario, tour = sc.id === 'tour';
  const ev = A.recorder.events.filter(e => e.kind === 'zone');
  const voiced = ev.filter(e => e.voice).length, stopped = ev.filter(e => /Stopped|Turned back/.test(e.outcome || '')).length;
  const stat = (v, l) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  $('#sumTitle').textContent = tour ? 'Simulation complete' : sc.title;
  $('#sumStats').hidden = !tour;
  $('#sumStats').innerHTML = tour ? stat(ev.length, 'near misses') + stat(voiced, 'voice prompts') + stat(`${stopped} of ${ev.length}`, 'stopped before harm') + stat(fmtMin(A.engine.stats.aloneMs / 60000), 'alone, no adult in reach') : '';
  // The same checks the scenario tests run, read from what the engine actually did in this run.
  $('#sumChecks').innerHTML = judge(sc, A.simLog, childName()).map(c => `<li class="${c.ok ? 'ok' : 'no'}"><i></i><span>${esc(c.text)}${c.ok ? '' : ' (not in this run)'}</span></li>`).join('');
  $('#sumText').textContent = 'Every alert came from the same tracker, floor map and risk engine that the camera mode uses. Only the people’s movements, the doors and the sounds were scripted.';
  $('#sumReplay').hidden = !A.recorder.events.length;
  $('#sumReplay').textContent = tour ? 'Replay the near misses' : 'Replay it';
  $('#summary').hidden = false;
}
$('#sumPick').onclick = pickScenario;
$('#simPick').onclick = pickScenario;
$('#sumReplay').onclick = () => { $('#summary').hidden = true; setTab('events'); const first = [...A.recorder.events].reverse().find(e => e.kind === 'zone') || A.recorder.events[A.recorder.events.length - 1]; if (first) openReplay(first.id); };
$('#sumInsights').onclick = () => { $('#summary').hidden = true; setTab('insights'); };
$('#sumAgain').onclick = () => route();
$('#simRestart').onclick = () => route();
$('#simPause').onclick = () => {
  A.paused = !A.paused;
  $('#simPause').textContent = A.paused ? 'Resume' : 'Pause';
  try { A.paused ? speechSynthesis.pause() : speechSynthesis.resume(); } catch {}
};

// ---------------------------------------------------------------- guardian (camera)
async function startGuard() {
  const my = A.session;
  initPipeline(); setMode('live');
  document.title = 'Nazar: guarding';
  A.zones = (settings.zones || []).map(z => ({ ...z }));
  A.engine.setZones(A.zones);
  A.engine.setProfile({ name: settings.name, stage: settings.stage, ageMonths: settings.ageMonths ?? null });
  resize(); buildSettings(); renderFamilyCard();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    gate('Camera not available', 'Open this page over HTTPS in Chrome to use the camera.', [{ label: 'Watch the simulation', primary: true, on: () => { location.hash = '#/sim'; } }]);
    return;
  }
  gate('Starting the guardian', 'Loading the pose model. The first time, this downloads about 15 MB.', [], true);
  try {
    if (!A.vision) { const v = new Vision(); await v.init(settings.model); A.vision = v; }
    else if (A.vision.kind !== settings.model) await A.vision.setModel(settings.model);
  } catch (e) {
    if (my !== A.session) return;
    gate('Could not load the pose model', `${e.message || e}. Check the connection and try again.`, [{ label: 'Try again', primary: true, on: route }, { label: 'Watch the simulation', on: () => { location.hash = '#/sim'; } }]);
    return;
  }
  if (my !== A.session) return;
  gate('Starting the camera', 'Allow camera access when Chrome asks.', [], true);
  try { await startCamera(); }
  catch (e) {
    if (my !== A.session) return;
    gate('Camera blocked', 'Allow camera access for this site in Chrome, then try again.', [{ label: 'Try again', primary: true, on: route }, { label: 'Watch the simulation', on: () => { location.hash = '#/sim'; } }]);
    return;
  }
  if (my !== A.session) { stopCamera(); return; }
  $('#gate').hidden = true;
  if (!A.doors) { A.doors = new DoorWatch(camNow); A.doors.keep(A.zones); }
  run(); keepAwake(); buildSettings();
  // After a reload nothing has been tapped yet, and Chrome keeps sound off until a tap on the page.
  if (!voice.ready) toast('Sound is off', 'Chrome plays sound only after a tap on this page.', 'notice', { label: 'Turn on sound', on: () => voice.unlock() });
  // Phones paired before look for this guardian under its kept code, so the link starts with guarding.
  if (settings.pair?.code) ensureHost().catch(() => { if (my === A.session) toast('Family link offline', 'Alerts will sound in this room only.', 'notice'); });
  if (!A.sensors) A.sensors = new Sensors();
  A.sensors.start().catch(() => {});
  startHealth();
  if (settings.sound) startSound();
  if (!settings.setupDone) setup.open();
  else if (!A.zones.length) setup.open(2);
  else toast('Guarding', `Watching ${A.zones.length} ${A.zones.length === 1 ? 'danger' : 'dangers'}. Tap your child on screen to mark them.`);
}

async function startCamera(deviceId) {
  stopCamera();
  const base = { width: { ideal: 1280 }, height: { ideal: 720 } };
  const id = deviceId ?? settings.cameraId;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: id ? { ...base, deviceId: { exact: id } } : { ...base, facingMode: { ideal: 'environment' } }, audio: false }); }
  catch (e) { if (!id) throw e; stream = await navigator.mediaDevices.getUserMedia({ video: { ...base, facingMode: { ideal: 'environment' } }, audio: false }); }
  A.stream = stream; A.video.srcObject = stream;
  await A.video.play();
  if (!A.video.videoWidth) await new Promise(r => A.video.addEventListener('loadedmetadata', r, { once: true }));
  A.aspect = A.video.videoWidth / A.video.videoHeight;
  applyFloor(); resize();
  A.videoReady = true;
  try { A.cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { A.cams = []; }
}
// The camera in use: its device id when the browser reports one, else the one chosen in settings.
function camNow() { return A.stream?.getVideoTracks()[0]?.getSettings?.().deviceId || settings.cameraId || ''; }
function stopCamera() {
  A.videoReady = false;
  try { A.stream?.getTracks().forEach(t => t.stop()); } catch {}
  A.stream = null; A.video.srcObject = null;
}
// Up in the camera's frame for reading posture: the phone's gravity now, else the measured camera, else a usual tilt.
function upNow() {
  const p = A.sensors?.pose?.(1500), c = A.floor.cam;
  return p ? upVector(p.tiltDeg, p.rollDeg) : upVector(c?.tiltDeg ?? 25, c?.rollDeg ?? 0);
}
// Measured by walking (same camera and picture shape only), else an A4 sheet, else an assumed camera.
function applyFloor() {
  A.camHealth?.health.clearMoved(); A.upOverride = null; A.healthRef = null;
  const w = settings.walk, camId = A.stream?.getVideoTracks()[0]?.getSettings?.().deviceId || '';
  if (w && Math.abs(w.aspect - A.aspect) < 0.02 && (!w.cameraId || !camId || w.cameraId === camId)) {
    try { A.floor.setCamera(w.cam, A.aspect); return; } catch {}
  }
  if (settings.sheet && A.floor.setSheet(settings.sheet, A.aspect).ok) return;
  A.floor.setAssumed({ heightM: 1.6, tiltDeg: 28, hfovDeg: 68 }, A.aspect);
}
async function keepAwake() { try { A.wake = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && A.mode === 'live' && A.running) keepAwake(); });

async function startSound() {
  if (!A.sound) A.sound = new SoundCues();
  if (A.sound.on) return;
  try {
    await A.sound.start((group, label) => { if (A.engine && A.mode === 'live') A.engine.soundCue(group, label, clockNow()); });
    settings.sound = true; save();
    toast('Sound cues on', 'Listening for water, thuds, crying, smoke alarms, doorbells and phones.');
  } catch (e) { settings.sound = false; save(); toast('Sound cues unavailable', String(e.message || e)); }
  const el = $('#stSound'); if (el) el.checked = !!A.sound?.on;
}
function stopSound() { A.sound?.stop(); settings.sound = false; save(); }

function handCheck(now, snap) {
  if (!A.vision?.det || !snap.child || now - A.lastHand < 1000) return;
  A.lastHand = now;
  let objs = [];
  try { objs = A.vision.objects(A.video); } catch { return; }
  const wrists = [15, 16, 19, 20].map(i => snap.child.person.pts[i]).filter(p => p.v > 0.5);
  const hit = objs.find(o => (o.label === 'knife' || o.label === 'scissors') && o.score >= 0.5 &&
    wrists.some(w => w.x > o.box.x0 - 0.04 && w.x < o.box.x1 + 0.04 && w.y > o.box.y0 - 0.04 && w.y < o.box.y1 + 0.04));
  if (!hit) { A.handHits = 0; return; }
  if (++A.handHits >= 2 && now - A.handAlertAt > 30000) {
    A.handAlertAt = now;
    const ev = A.recorder.begin({ kind: 'sound', label: `Possibly holding ${hit.label}`, level: 'notice', aspect: A.aspect }, now, A.zones);
    A.recorder.end(ev.id, now, { outcome: 'Family phones alerted' });
    sendFamily({ level: 'notice', title: `${childName()} may be holding ${hit.label}`, body: 'Seen near the hand by the guardian phone.', hi: hiA('holding', { obj: hit.label }) });
  }
}

function autoModel() {
  const v = A.vision;
  if (A.downgraded || v.kind !== 'full' || v.samples < 40 || v.ms < 60) return;
  A.downgraded = true;
  v.setModel('lite').then(() => toast('Switched to the fast pose model', 'This phone was too slow for the high-accuracy model.')).catch(() => {});
}

// ---------------------------------------------------------------- room setup (camera mode), see src/ui/setup.js
const setup = new Setup({
  el: $('#pane-setup'),
  settings, save,
  floor: () => A.floor,
  aspect: () => A.aspect,
  applyFloor,
  zones: () => A.zones,
  addZone, removeZone,
  cams: () => A.cams,
  camId: camNow,
  doors: () => A.doors,
  // Whether anyone in view overlaps a box (0 to 1 coordinates).
  blocked: box => A.tracker.tracks.some(t => t.visible && t.person?.box && overlaps(t.person.box, box)),
  toast: (title, body) => toast(title, body),
  switchCamera,
  video: () => A.video,
  vision: () => A.vision,
  sensors: () => A.sensors,
  childVoice: el => childSetup.mount(el, 'setup'),
  pairing: async (el, big) => { const code = await ensureHost(); if (el.isConnected) await renderPairBox(code, el, big); },
  family: () => ({ count: A.host?.count || 0, phones: A.host?.ready ? A.host.phones() : [], version: A.host?.version || 0 }),
  testFamily: () => { A.host?.test(); },
  selfTest: el => selfTestUi.mount(el, { inSetup: true }),
  speak: text => { voice.unlock(); voice.speak(text, 'en'); },
  say: text => { if (settings.guide) { voice.unlock(); voice.speak(text, 'en'); } },
  setMinFps: fps => A.governor?.setMin(fps),
  showSetup: open => {
    $('#tabs').hidden = open;
    for (const p of ['live', 'events', 'insights', 'settings']) $('#pane-' + p).hidden = open || A.tab !== p;
    $('#pane-setup').hidden = !open;
    // Setup's own panel says where you are; the guarding screen button does nothing until setup is done.
    $('#monitor').classList.toggle('in-setup', open);
    $('#gvLive').hidden = open || A.mode !== 'live';
    if (!open) setTab('live');
  },
  done: () => toast('Guarding', `Watching ${A.zones.length} ${A.zones.length === 1 ? 'danger' : 'dangers'}. Tap your child on screen to mark them.`),
});

// ---------------------------------------------------------------- self-test (setup's last step and Settings), see src/ui/selftest.js
const selfTestUi = new SelfTest({
  mode: () => A.mode,
  snapshot: selfTestSnapshot,
  playCall: testVoice,
  testFamily: () => { A.host?.test(); },
  canGo: () => A.mode === 'live',
  go: (step, inSetup) => {
    const i = SETUP_STEPS.findIndex(s => s.id === step);
    if (i < 0) return;
    if (inSetup) setup.go(i); else setup.open(i, { only: true });
  },
});

// The guardian as it is now, in the plain terms src/selftest.js checks.
function selfTestSnapshot(run) {
  const sim = A.mode === 'sim', g = A.governor, tr = A.tracker, now = performance.now();
  const vis = (tr?.tracks || []).filter(t => t.visible);
  // Distances from the child in the demo room, and from the parent doing the test in a real room.
  const who = sim ? vis.find(t => t.id === tr.childId) : vis.find(t => t.id !== tr.childId) || vis[0];
  const dist = who?.floor ? A.zones.map(z => ({ label: labelOf(z), m: A.engine.distanceTo(z, who.floor) }))
    .filter(d => d.m != null).sort((a, b) => a.m - b.m) : [];
  const b = A.sensors?.battery?.known ? A.sensors.battery : g?.battery;
  const clip = !sim && settings.useClip && voice.has('stop');
  return {
    sim,
    camera: { running: !!A.videoReady, size: A.video ? `${A.video.videoWidth} x ${A.video.videoHeight}` : '', fps: g?.fps, tier: g?.tier },
    person: { now: vis.length > 0 },
    floor: { mode: A.floor?.mode, quality: settings.walk?.quality?.level, who: sim ? `${childName()} is` : 'You are', dist },
    zones: A.zones.map(z => ({ label: labelOf(z), teachable: !!A.doors?.teachable(z), taught: !!A.doors?.taught(z.id), state: A.doors?.stateOf(z.id, now) })),
    child: { name: childName(), stage: STAGES[A.engine?.profile.stage || settings.stage], ageMonths: sim ? null : settings.ageMonths },
    voice: { ready: voice.ready, source: clip ? 'recording' : 'tts', lang: settings.lang,
      call: spokenCall(sim ? { ...settings, name: 'Aaru', sayName: '' } : settings), noHindi: !sim && !clip && settings.lang === 'hi' && !voice.hasHindi() },
    sound: { enabled: !!settings.sound, running: !!A.sound?.on, clap: !!A.sound?.heardSince(['Clapping', 'Hands'], run.startedAt) },
    family: { phones: A.host?.ready ? A.host.phones() : [], simPhone: sim && !A.host?.count },
    power: { known: typeof b?.level === 'number', level: b?.level, charging: !!b?.charging, awake: !!A.wake && !A.wake.released },
  };
}

function camOptions() {
  const cur = A.stream?.getVideoTracks()[0]?.getSettings?.().deviceId || settings.cameraId;
  if (!A.cams.length) return '<option value="">Back camera</option>';
  return A.cams.map((c, i) => `<option value="${esc(c.deviceId)}" ${c.deviceId === cur ? 'selected' : ''}>${esc(c.label || `Camera ${i + 1}`)}</option>`).join('');
}
async function switchCamera(id) {
  settings.cameraId = id; save();
  try { await startCamera(id); toast('Camera switched', ''); } catch { toast('Could not open that camera', ''); }
}

function addZone(z) { A.zones.push(z); persistZones(); toast('Danger marked', labelOf(z)); }
function removeZone(id) { A.zones = A.zones.filter(z => z.id !== id); A.doors?.forget(id); persistZones(); }
function persistZones() { settings.zones = A.zones.map(z => ({ ...z })); save(); A.engine.setZones(A.zones); }

// ---------------------------------------------------------------- child and voice (setup and settings), see src/ui/child.js
const cvHost = { settings, save, voice, bank, setProfile: p => A.engine?.setProfile(p), testVoice };
const childSetup = new ChildVoice(cvHost), childSettings = new ChildVoice(cvHost);
function testVoice() {
  voice.unlock(); voice.stop();
  const sim = A.mode === 'sim';
  voice.call({ text: spokenCall(sim ? { ...settings, name: 'Aaru', sayName: '' } : settings), lang: settings.lang, clips: !sim && settings.useClip });
}

// ---------------------------------------------------------------- settings
function buildSettings() {
  const el = $('#pane-settings'), isSim = A.mode === 'sim';
  el.innerHTML = `<div class="card"><div class="card-h"><h3>Self-test</h3></div><p class="muted sm">${isSim ? 'Checks each part once. The demo room answers for the camera, the microphone and the family phone.' : 'Checks the camera, floor, dangers, voice, microphone, family phones and power once.'}</p><div class="selftest" id="stSelf" hidden></div><button class="btn primary" id="stSelfRun">Run the self-test</button></div>
  <div class="card"><div class="card-h"><h3>${isSim ? 'Voice' : 'Child and voice'}</h3></div><div class="set-group" id="stCv"></div></div>
  <div class="card"><div class="card-h"><h3>Live view</h3></div><div class="set-group"><label class="toggle"><span>Let family phones see the room live<small>Off unless you turn it on. A paired phone can ask to see ${isSim ? 'the demo room' : 'this view'} for 60 seconds, phone to phone. Everyone here sees who is viewing. No video ever goes to a server.</small></span><input type="checkbox" id="stLive" ${settings.liveView ? 'checked' : ''}></label></div></div>
  <div class="card"><div class="card-h"><h3>Child alone</h3></div><p class="muted sm">When ${isSim ? 'Aaru' : 'the child'} is in view with no adult for this long, the phones at home get one notice, at most every 10 minutes. Not during a nap.</p>
    <div class="seg" id="stAlone">${[[30, '30 s'], [60, '1 min'], [120, '2 min']].map(([v, l]) => `<button data-v="${v}" class="${settings.aloneS === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  <div class="card"><div class="card-h"><h3>Recordings</h3><span class="muted sm mono" id="stRecSize"></span></div>
    <p class="muted sm">${isSim ? 'Snapshots of the demo room from 5 seconds before each alert until 5 seconds after it, kept in memory for this tour.' : 'Snapshots from 5 seconds before each alert until 5 seconds after it, to see how it happened. Kept on this phone for 7 days and never sent to a server. Off unless you choose. None while Stick figures only is on.'}</p>
    <div class="seg" id="stRec">${[['off', 'Off'], ['snaps', 'Snapshots'], ['video', 'Snapshots and video']].map(([v, l]) => `<button data-v="${v}" class="${recMode() === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${isSim ? '' : '<div class="row"><button class="btn danger" id="stRecDel" data-hold="1200">Delete all recordings</button></div>'}</div>
  ${isSim ? `<div class="card"><div class="card-h"><h3>Simulation</h3></div><p class="muted sm">The simulated child, Aaru, is a crawler who can stand. The room has a balcony door, a stove and a water bucket, and its floor is already measured.</p><div class="row"><button class="btn" id="stRestart">Restart the simulation</button><a class="btn ghost" href="#/guard">Guard a real room</a></div></div>`
    : `<div class="card"><div class="card-h"><h3>Sensing</h3></div><div class="set-group">
      <label class="toggle"><span>Sound cues<small>Running water, thuds, crying, smoke alarms, doorbells, phone rings, cooking and breaking glass. Uses the microphone; nothing is recorded.</small></span><input type="checkbox" id="stSound" ${A.sound?.on ? 'checked' : ''}></label>
      <label class="toggle"><span>Stick figures only<small>Hide the camera image on this screen too.</small></span><input type="checkbox" id="stPrivacy" ${settings.privacy ? 'checked' : ''}></label>
      <label class="field"><span>Pose model</span><select id="stModel"><option value="full" ${settings.model === 'full' ? 'selected' : ''}>High accuracy</option><option value="lite" ${settings.model === 'lite' ? 'selected' : ''}>Fast</option></select></label>
      <label class="field"><span>Camera</span><select id="stCam">${camOptions()}</select></label>
    </div></div>
    <div class="card"><div class="card-h"><h3>Room</h3></div><div class="row"><button class="btn" id="stZones">Edit the dangers</button><button class="btn" id="stFloor">Measure the floor</button><button class="btn" id="stFamily">Add a family phone</button><button class="btn" id="stChild">Set up again</button></div></div>
    <div class="card"><div class="card-h"><h3>Data on this phone</h3></div><p class="muted sm">Settings, zones, taught doors, your recorded voice and any recordings stay in this browser. Events are kept in memory for this session only.</p><button class="btn danger" id="stReset" data-hold="1200">Erase everything</button></div>`}`;
  childSettings.mount(el.querySelector('#stCv'), isSim ? 'sim' : 'settings');
  const on = (id, ev, fn) => { const x = el.querySelector('#' + id); if (x) x[ev] = fn; };
  on('stSelfRun', 'onclick', e => {
    const box = el.querySelector('#stSelf');
    box.hidden = false; e.target.textContent = 'Run again';
    selfTestUi.mount(box, { fresh: true });
  });
  on('stRestart', 'onclick', () => route());
  on('stLive', 'onchange', e => {
    settings.liveView = e.target.checked; save();
    if (!settings.liveView) for (const id of [...views.keys()]) stopView(id);
    A.host?.send(A.host.heartbeat());
  });
  showRecSize();
  el.querySelectorAll('#stRec [data-v]').forEach(b => {
    b.onclick = () => {
      settings[A.mode === 'sim' ? 'simRec' : 'recordings'] = b.dataset.v; save();
      A.capture?.setMode(b.dataset.v);
      A.host?.send(A.host.heartbeat());
      el.querySelectorAll('#stRec [data-v]').forEach(x => x.classList.toggle('on', x === b));
    };
  });
  el.querySelectorAll('#stAlone [data-v]').forEach(b => {
    b.onclick = () => {
      settings.aloneS = +b.dataset.v; save();
      if (A.engine) A.engine.alone.afterS = settings.aloneS;
      el.querySelectorAll('#stAlone [data-v]').forEach(x => x.classList.toggle('on', x === b));
    };
  });
  on('stRecDel', 'onclick', async () => {
    if (!confirm('Delete every recording on this phone? This cannot be undone.')) return;
    await A.capture?.clearAll(); await clearRecordings(); showRecSize(); toast('Recordings deleted', '');
  });
  on('stSound', 'onchange', e => { if (e.target.checked) startSound(); else stopSound(); });
  on('stPrivacy', 'onchange', e => {
    settings.privacy = e.target.checked; save();
    // No camera picture from now on: live views end and a video being recorded stops.
    if (settings.privacy && A.mode === 'live') {
      for (const id of [...views.keys()]) { stopView(id); A.host?.toPeer(id, { type: 'view-denied', reason: 'novideo' }); }
      A.capture?.stopVideo();
    }
  });
  on('stModel', 'onchange', async e => { settings.model = e.target.value; save(); A.downgraded = true; try { await A.vision?.setModel(settings.model); toast('Pose model changed', ''); } catch {} });
  on('stCam', 'onchange', e => switchCamera(e.target.value));
  on('stZones', 'onclick', () => setup.open(2, { only: true }));
  on('stFloor', 'onclick', () => setup.open(1, { only: true }));
  on('stFamily', 'onclick', () => setup.open(4, { only: true }));
  on('stChild', 'onclick', () => setup.open(0));
  on('stReset', 'onclick', async () => {
    if (!confirm('Erase all settings, hazard zones, the floor measurement, taught doors, recordings and your recorded voice from this browser?')) return;
    store.del('nazar.settings'); store.del('nazar.doors'); await bank.clear(); await clearRecordings();
    location.hash = '#/'; location.reload();
  });
}

// ---------------------------------------------------------------- tabs, events, insights
$$('#tabs button').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
function setTab(t) {
  A.tab = t;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  for (const p of ['live', 'events', 'insights', 'settings']) $('#pane-' + p).hidden = p !== t;
  if (t === 'events') renderEvents();
  if (t === 'settings') showRecSize();
  if (t === 'insights') renderInsights();
  if (t === 'live') renderFamilyCard();
}

function evTitle(e) {
  if (e.kind === 'zone') return `${e.label}: ${e.level === 'escalate' ? 'escalated' : e.level === 'voice' ? (e.skipped ? 'phones alerted' : 'voice played') : 'notice'}`;
  if (e.kind === 'sos') return 'SOS: possible fall';
  if (e.kind === 'gone') return `May have gone out: ${e.label}`;
  return e.label;
}
function renderEvents() {
  const evs = A.recorder?.events || [];
  $('#evEmpty').hidden = evs.length > 0;
  $('#evList').innerHTML = evs.map(e => `<li><button class="ev" data-ev="${e.id}"><span class="lv l-${esc(e.level)}"></span><span class="bd"><b>${esc(evTitle(e))}</b><span>${new Date(e.wall).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}${e.outcome ? `, ${esc(e.outcome)}` : e.recording ? ', in progress' : ''}${e.acked ? `, ${esc(e.acked)} went` : ''}</span>${e.why ? `<span class="why">${esc(e.why)}</span>` : ''}</span>${e.frames?.length ? '<span class="go">Replay</span>' : ''}</button></li>`).join('');
  $$('#evList [data-ev]').forEach(b => { b.onclick = () => openReplay(b.dataset.ev); });
}
function renderEventsCount() { const n = A.recorder.events.length; $('#evCount').hidden = !n; $('#evCount').textContent = String(n); }

// Near-miss counts per hazard per day: kept with the settings when guarding, for the session in the demo room.
const fixStore = () => (A.mode === 'live' ? { tally: settings.fixTally ||= {}, done: settings.fixDone ||= {} } : A.fix);

// Today on the Insights tab (FEATURES C3): time spent and near-miss starts on the floor map, and the risk trace.
function drawToday() {
  if (!A.engine || !A.today) return;
  const calm = id => { const st = A.engine.state(id); return st && { seg: st.seg, state: 'watch' }; };
  D.drawFloorMap($('#todayMap'), A.floor, A.zones, calm, null, [], A.today.view());
  D.drawTrace($('#todayTrace'), A.today.trace, clockNow());
}

function renderInsights() {
  if (!A.advisor) return;
  const ev = A.recorder.events.filter(e => e.kind === 'zone');
  const stopped = ev.filter(e => /Stopped|Turned back/.test(e.outcome || '')).length;
  $('#story').textContent = A.advisor.story();
  const stat = (v, l) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  $('#inStats').innerHTML = stat(ev.length, 'near misses') + stat(A.engine.stats.voicePrompts, 'voice prompts') + stat(stopped, 'stopped') + stat(fmtMin(A.engine.stats.aloneMs / 60000), 'alone');
  renderFixes($('#fixList'), { ...fixStore(), zones: A.zones, now: Date.now(), onDone: id => {
    fixStore().done[id] = dayOf(Date.now()); if (A.mode === 'live') save(); renderInsights();
  } });
  const sugs = A.advisor.suggestions();
  $('#sugList').innerHTML = sugs.map(s => `<div class="sug"><b>${esc(s.title)}</b><p>${esc(s.detail)}</p><div class="row"><button class="btn primary sm" data-ok="${esc(s.id)}">Approve</button><button class="btn ghost sm" data-no="${esc(s.id)}">Not now</button></div></div>`).join('')
    + (A.advisor.applied.length ? `<p class="muted sm">Approved: ${A.advisor.applied.map(a => esc(a.title)).join('; ')}.</p>` : '')
    + (!sugs.length && !A.advisor.applied.length ? '<p class="muted sm" style="margin:0">No suggestions yet.</p>' : '');
  $$('#sugList [data-ok]').forEach(b => { b.onclick = () => { const s = sugs.find(x => x.id === b.dataset.ok); if (s && A.advisor.apply(s, A.zones)) { if (A.mode === 'live') persistZones(); else A.engine.setZones(A.zones); toast('Rule approved', s.title); } renderInsights(); }; });
  $$('#sugList [data-no]').forEach(b => { b.onclick = () => { A.advisor.dismiss(b.dataset.no); renderInsights(); }; });
  $('#asks').innerHTML = A.advisor.questions().map(q => `<button class="ask" data-q="${q.id}">${esc(q.q)}</button>`).join('');
  $$('#asks [data-q]').forEach(b => { b.onclick = () => {
    $$('#asks .ask').forEach(x => x.classList.toggle('on', x === b));
    const r = A.advisor.ask(b.dataset.q);
    const ans = $('#answer'); ans.hidden = false;
    ans.innerHTML = `<p class="a">${esc(r.a)}</p><pre>${esc(r.calls.map(c => `${c.tool}(${JSON.stringify(c.args)}) -> ${JSON.stringify(c.result)}`).join('\n'))}</pre>`;
  }; });
}

// ---------------------------------------------------------------- replay
let rp = null;
function openReplay(id) {
  const ev = A.recorder.get(id);
  if (!ev || !ev.frames.length) { toast('Nothing to replay yet', ''); return; }
  cancelAnimationFrame(rp?.raf); releaseReplay();
  $('#replay').hidden = false;
  $('#rpTitle').textContent = evTitle(ev);
  const t0 = ev.frames[0].t, t1 = ev.frames[ev.frames.length - 1].t, dur = Math.max(500, t1 - t0);
  rp = { ev, t0, dur, pos: 0, playing: true, last: 0, raf: 0, snaps: null, shown: -1 };
  replayMedia(null);
  $('#rpMeta').textContent = replayMeta(ev, null);
  // The snapshots of this alert, if recordings were on: shown beside the stick figures, in step with them.
  A.capture?.recording(id).then(rec => {
    if (!rec || rp?.ev !== ev || $('#replay').hidden) return;
    rp.snaps = { frames: rec.frames, urls: rec.frames.map(f => URL.createObjectURL(f.blob)), video: rec.video ? URL.createObjectURL(rec.video) : null };
    replayMedia(rp.snaps);
    $('#rpMeta').textContent = replayMeta(ev, rec);
  });
  $('#rpPlay').textContent = 'Pause';
  const frameAt = tt => { const f = ev.frames; let lo = 0, hi = f.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f[mid].t <= tt) lo = mid; else hi = mid - 1; } return f[lo]; };
  const step = ts => {
    if ($('#replay').hidden) return;
    if (rp.playing && rp.last) { rp.pos += ts - rp.last; if (rp.pos > rp.dur) rp.pos = 0; }
    rp.last = ts;
    D.drawReplay($('#rpCanvas'), ev, frameAt(t0 + rp.pos), childName());
    if (rp.snaps) { const k = snapAt(rp.snaps.frames, t0 + rp.pos); if (k >= 0 && k !== rp.shown) { rp.shown = k; $('#rpSnap').src = rp.snaps.urls[k]; } }
    $('#rpSeek').value = String(Math.round(rp.pos / rp.dur * 1000));
    const rel = (t0 + rp.pos - ev.t) / 1000;
    $('#rpTime').textContent = `${rel >= 0 ? '+' : ''}${rel.toFixed(1)} s`;
    rp.raf = requestAnimationFrame(step);
  };
  rp.raf = requestAnimationFrame(step);
}
$('#rpPlay').onclick = () => { if (!rp) return; rp.playing = !rp.playing; $('#rpPlay').textContent = rp.playing ? 'Pause' : 'Play'; };
$('#rpSeek').oninput = e => { if (rp) { rp.pos = (+e.target.value / 1000) * rp.dur; } };
$('#rpClose').onclick = () => { $('#replay').hidden = true; cancelAnimationFrame(rp?.raf); releaseReplay(); };
$('#rpVid').onclick = () => {
  const v = $('#rpVideo'), show = v.hidden;
  v.hidden = !show; $('#rpSnap').hidden = show; $('#rpVid').textContent = show ? 'Snapshots' : 'Video';
  if (show) v.play().catch(() => {}); else v.pause();
};
function replayMeta(ev, rec) {
  const kept = rec ? (A.mode === 'sim' ? 'Snapshots of the demo room, kept for this tour only.' : 'Snapshots kept on this phone for 7 days, never sent to a server.')
    : A.capture?.mode === 'off' ? 'Stick figures only: recordings are off.' : 'Stick figures only.';
  return `${new Date(ev.wall).toLocaleTimeString()}. ${ev.why ? ev.why + ' ' : ''}${ev.outcome ? ev.outcome + '. ' : ''}${kept} 0 s marks the alert.`;
}
function replayMedia(s) {
  $('#rpMedia').classList.toggle('two', !!s);
  $('#rpSnap').hidden = !s; $('#rpVideo').hidden = true;
  $('#rpVid').hidden = !s?.video; $('#rpVid').textContent = 'Video';
  if (s?.video) $('#rpVideo').src = s.video;
}
function releaseReplay() {
  const s = rp?.snaps;
  if (!s) return;
  rp.snaps = null;
  const v = $('#rpVideo'); v.pause(); v.removeAttribute('src'); v.load();
  $('#rpSnap').removeAttribute('src');
  for (const u of s.urls) URL.revokeObjectURL(u);
  if (s.video) URL.revokeObjectURL(s.video);
}
$('#replay').onclick = e => { if (e.target.id === 'replay') $('#rpClose').onclick(); };

// ---------------------------------------------------------------- stage drawing and UI
function resize() {
  const wrap = $('#viewWrap');
  const ar = String(Math.round(A.aspect * 1000) / 1000);
  if (wrap.style.getPropertyValue('--ar') !== ar) wrap.style.setProperty('--ar', ar);
  const r = wrap.getBoundingClientRect();
  A.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(r.width * A.dpr)); canvas.height = Math.max(1, Math.round(r.height * A.dpr));
  A.cssW = r.width; A.cssH = r.height;
  A.vp = D.viewport(r.width, r.height, A.aspect);
}
new ResizeObserver(() => { if (A.mode) resize(); }).observe($('#viewWrap'));

function draw() {
  if (!A.cssW) resize();
  ctx.setTransform(A.dpr, 0, 0, A.dpr, 0, 0);
  ctx.fillStyle = '#05070a'; ctx.fillRect(0, 0, A.cssW, A.cssH);
  const vp = A.vp;
  if (A.mode === 'sim') {
    if (A.room3d) ctx.drawImage(A.room3d.render(vp, A.dpr), vp.x, vp.y, vp.w, vp.h);
    else { A.sim.drawRoom(ctx, vp); A.sim.drawActors(ctx, vp); }
  }
  else if (A.videoReady && !settings.privacy) ctx.drawImage(setup.frozen || A.video, vp.x, vp.y, vp.w, vp.h);
  else { ctx.fillStyle = '#0d1218'; ctx.fillRect(vp.x, vp.y, vp.w, vp.h); }
  if (A.capture && (A.mode === 'sim' || (A.videoReady && !settings.privacy && !setup.isOpen))) A.capture.frame(clockNow(), canvas, vp.x * A.dpr, vp.y * A.dpr, vp.w * A.dpr, vp.h * A.dpr);
  const inSetup = A.mode === 'live' && setup.isOpen;
  // A taught door's state, or "cooking" on the stove while cooking is heard.
  // Over the 3D room a calm hazard shows only its floor edge and name; colour and outline come with risk.
  D.drawZones(ctx, vp, A.zones, id => A.engine.state(id), { note: zoneNote, quiet: A.mode === 'sim' && !!A.room3d });
  if (inSetup) setup.draw(ctx, vp);
  else {
    if (A.mode === 'sim') D.drawCalib(ctx, vp, [], A.floor);
    D.drawFloorAids(ctx, vp, A.floor, A.snap);
  }
  // Live people are not drawn over a still picture in setup: they would not line up with it, and the moving figure
  // over a still frame looks like a frozen camera.
  if (A.snap && !(inSetup && setup.frozen)) D.drawPeople(ctx, vp, A.tracker.tracks, childName(), A.mode === 'sim' && !!A.room3d);
}

function toNorm(e, clampIt) {
  const r = canvas.getBoundingClientRect();
  let u = (e.clientX - r.left - A.vp.x) / A.vp.w, v = (e.clientY - r.top - A.vp.y) / A.vp.h;
  if (clampIt) { u = Math.min(1, Math.max(0, u)); v = Math.min(1, Math.max(0, v)); }
  else if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  return { u, v };
}
canvas.addEventListener('pointerdown', e => {
  const p = toNorm(e, false);
  if (!p || A.mode !== 'live' || !setup.isOpen) return;
  if (setup.pointerDown(p) === 'capture') canvas.setPointerCapture(e.pointerId);
});
// Marking the child is a tap, not a press: on a phone a swipe that starts on the view scrolls the page.
canvas.addEventListener('click', e => {
  const p = toNorm(e, false);
  if (!p || A.mode !== 'live' || setup.isOpen) return;
  const t = A.tracker.hit(p.u, p.v);
  if (t && A.tracker.markChild(t.id)) toast(`Marked as ${childName()}`, 'Nazar will follow this person as the child.');
});
canvas.addEventListener('pointermove', e => { if (setup.isOpen) setup.pointerMove(toNorm(e, true)); });
canvas.addEventListener('pointerup', () => { if (setup.isOpen) setup.pointerUp(); });

// A hazard's state for its label: a door open or closed, the stove cooking.
function zoneNote(z) {
  if (A.mode !== 'live') return A.sim?.door(z.id) || null;
  return z.kind === 'stove' ? (A.engine.listening && A.engine.cooking(clockNow()) ? 'cooking' : null) : A.doors?.stateOf(z.id, performance.now());
}

// The guarding screen (DESIGN 4.3, 4.4): shown once guarding starts on a real room; the demo room can open it.
const guardView = new GuardView({
  onHere: () => {
    A.engine?.here(clockNow());
    feed('ack', 'An adult in the room said they are here');
    sendFamily({ level: 'ack', title: `An adult is with ${childName()}`, body: 'Someone tapped “I’m here” on the guardian phone.', hi: hiA('here') });
  },
  onHelp: () => showSosHelp({ kind: 'fall', hazard: 'Possible fall', at: Date.now(), sentence: A.snap?.status?.detail || '', childName: childName() }),
  onCamera: () => guardView.show(false),
  onHealth: () => { guardView.menu(false); healthView.show(true); },
  onProjector: () => { guardView.menu(false); openProjector(); },
  onPause: () => holdGuard(!held()),
  onSetup: () => { guardView.show(false); if (A.mode === 'live') setup.open(); },
  onStop: () => { guardView.show(false); location.hash = '#/'; },
});
$('#gvBtn').onclick = () => guardView.show(true);
$('#gvLive').onclick = () => { if (!setup.isOpen) guardView.show(true); };
// Pause for 10 minutes (bath time, a parent playing on the floor): live rooms only. The family is told both ways,
// and guarding starts again by itself.
const HOLD_MS = 10 * 60000;
const held = () => A.mode === 'live' && performance.now() < A.holdUntil;
function holdGuard(on) {
  if (on) {
    A.engine?.pause(clockNow());
    if (A.goneEv) { sendFamily({ level: 'clear', eventId: A.goneEv, title: 'Guarding paused by an adult', body: 'An adult paused the guardian phone.', hi: hiA('pausedEnd') }, true); A.goneEv = null; }
  }
  A.holdUntil = on ? performance.now() + HOLD_MS : 0;
  clearTimeout(A.holdT);
  if (on) A.holdT = setTimeout(() => { if (A.mode === 'live' && A.holdUntil) holdGuard(false); }, HOLD_MS);
  feed('info', on ? 'Guarding paused for 10 minutes' : 'Guarding again');
  sendFamily({ level: 'info', title: on ? 'Guarding paused for 10 minutes' : 'Guarding again', body: on ? 'An adult paused the guardian phone. It starts again by itself.' : '', hi: hiA('pause', { on }) }, true);
  A.host?.send(A.host.heartbeat());
}

// The health screen (DESIGN 4.6): live timings, or a 10 s benchmark once one has run.
const healthView = new HealthView({
  onBench: () => { perf.clear(['voice']); A.bench.start(performance.now()); healthTick(true); },
  onExport: exportReport,
});
$('#hvBtn').onclick = () => healthView.show(true);
const TIER_TEXT = { hazard: 'near a hazard', present: 'people in view', idle: 'room empty' };
const msText = x => (x == null ? '' : x < 10 ? `${x.toFixed(1)} ms` : `${Math.round(x)} ms`);
function healthData() {
  const now = performance.now(), g = A.governor, b = g?.battery, v = A.vision, sim = A.mode === 'sim';
  const now0 = perf.summary(), res = A.bench.result, src = res || now0, voiceS = now0.voice;
  const tiles = [
    ['Frame rate', `${Math.round(A.rate.per(clockNow()))} fps`, g ? `Target ${Math.round(g.fps)}, ${TIER_TEXT[g.tier] || ''}` : ''],
    ['Seen to voice', voiceS ? msText(voiceS.median) : 'No voice yet', voiceS ? `Median of ${voiceS.count}, p95 ${msText(voiceS.p95)}` : 'Measured each time Nazar speaks'],
    ['Uptime', uptimeText(now - A.startedAt), sim ? 'This demo run' : 'Since guarding started'],
    ['Restarts', String(A.restarts), 'Camera restarted by the watchdog'],
    ['Battery', b ? `${Math.round(b.level * 100)}%` : 'Not reported', b ? (b.charging ? 'Charging' : 'Not charging') : ''],
    ['CPU pressure', g?.pressure || 'Not reported', g?.pressure ? '' : 'This browser does not expose it'],
  ];
  const models = [];
  if (sim) models.push(['Pose', 'Simulated people', '', '']);
  const row = (k, name, on) => { if (src[k]) models.push([name, on, msText(src[k].median), msText(src[k].p95)]); };
  row('pose', `Pose, ${v?.kind === 'full' ? 'high accuracy' : 'fast'}`, v?.delegate || '');
  row('objects', 'Objects, room scan', v?.detDelegate || '');
  row('sound', 'Sounds', 'CPU');
  row('track', 'Tracking', 'CPU');
  row('risk', 'Risk engine', 'CPU');
  row('decide', 'Frame to decision', 'CPU');
  row('speak', 'Decision to voice', 'Speech');
  const phones = A.host?.phones() || [];
  const ago = A.host?.beatAt ? Math.round((Date.now() - A.host.beatAt) / 1000) : null;
  const rows = [
    ['Floor', { sheet: 'Measured with an A4 sheet', walk: 'Measured by walking', assumed: 'Estimated, not measured' }[A.floor?.mode] || 'Not measured'],
    ['Family link', sim ? 'Mum’s phone, simulated' : phones.length ? phones.map(p => p.rtt != null ? `${p.name} (test ${p.rtt} ms)` : p.name).join(', ') : 'No family phone yet'],
    ['Last heartbeat', sim ? 'Not used in the demo room' : ago != null ? `${ago} s ago` : 'Not sent yet'],
    ['Voice with an adult in reach', `${A.engine?.stats.voiceSupervised ?? 0} times (target 0)`],
  ];
  const busy = A.bench.running(now);
  const bench = busy ? `Measuring the next 10 s of guarding, ${A.bench.left(now)} s left.`
    : res ? `Showing the 10 s benchmark that ended at ${new Date(A.bench.endedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
    : A.bench.done ? 'The benchmark saw no frames. Run it while Nazar is watching the room.' : 'Showing the latest frames.';
  return { tiles, models, rows, bench, busy };
}
function healthTick(force) {
  const now = performance.now();
  // Two battery readings while unplugged give % per hour for the session report; plugging in starts again.
  const b = A.sensors?.battery?.known ? A.sensors.battery : A.governor?.battery;
  if (typeof b?.level === 'number') {
    if (b.charging) A.batt0 = null;
    else { A.batt1 = { level: b.level, at: Date.now() }; A.batt0 ??= A.batt1; }
  }
  if (A.bench.tick(now, () => perf.summary(), r => !!r.track?.count)) A.bench.endedAt = Date.now();
  if (!healthView.on || (!force && now - (A.hvAt || 0) < 1000)) return;
  A.hvAt = now;
  healthView.render(healthData());
}
// Projector view (DESIGN 4.7): the room's state for a screen across the room, with a QR code to join.
const projector = new ProjectorView({});
$('#pjBtn').onclick = openProjector;
function openProjector() {
  projector.show(true);
  projector.join({ note: 'Getting a code' });
  ensureHost()
    .then(async code => projector.join({ qr: await qrImg(pairLink(`${location.origin}${location.pathname}`, code, pairing().key), 6), code }))
    .catch(() => projector.join({ note: 'Pairing is unavailable here' }));
}
function projectorTick(st, snap) {
  if (!projector.on) return;
  D.drawFloorMap(projector.map, A.floor, A.zones, id => A.engine.state(id), snap, A.tracker.tracks);
  const ev = A.recorder.events.filter(e => e.kind === 'zone');
  const back = ev.filter(e => e.voice && /Stopped|Turned back/.test(e.outcome || '')).length;
  const s = perf.summary(), med = k => s[k]?.median || 0, ms = med('pose') + med('track') + med('risk');
  const msText = ms >= 1 ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`;
  const fps = Math.round(A.rate.per(clockNow()));
  projector.update({
    st, R: snap?.top?.s?.R ?? 0, now: performance.now(),
    tiles: [[ev.length, 'near misses today'], [back, 'turned back by the voice'], [fmtMin(A.engine.stats.aloneMs / 60000), 'alone, no adult in reach']],
    feed: A.famFeed,
    foot: A.mode === 'sim'
      ? `Demo room on this computer: ${fps} fps, ${msText} per frame for tracking and risk. No server sees video.`
      : `On this phone: ${fps} fps, ${msText} per frame. No server sees video.`,
  });
}

// Numbers only: no pictures, no names. A file on this phone, shared only if the parent chooses to.
// One Markdown file: the table for the README (SUBMISSION section 7), then the raw numbers as JSON.
function exportReport() {
  const d = healthData(), at = new Date(), per = batteryPerHour(A.batt0, A.batt1);
  const rep = {
    app: 'Nazar', at: at.toISOString(), mode: A.mode, device: navigator.userAgent,
    minutes: Math.round((performance.now() - A.startedAt) / 6000) / 10,
    tiles: Object.fromEntries(d.tiles.map(([k, val, sub]) => [k, sub ? `${val} (${sub})` : val])),
    models: d.models.map(([stage, on, median, p95]) => ({ stage, on, median, p95 })),
    timings: perf.summary(), tiers: A.tiers.summary(), battery: per == null ? null : { perHour: per, minutes: (A.batt1.at - A.batt0.at) / 60000 },
    benchmarkMs: A.bench.result, familyPhones: A.host?.count || 0, stats: A.engine?.stats ?? null,
  };
  const md = `${reportTable(rep)}\n\n\`\`\`json\n${JSON.stringify(rep, null, 2)}\n\`\`\`\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = `nazar-session-${at.toISOString().slice(0, 16).replace(/[-:T]/g, '')}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function guardScreen(st, snap) {
  if (A.mode === 'live' && !setup.isOpen && !A.gvShown) { A.gvShown = true; guardView.show(true); }
  if (!guardView.on) return;
  guardView.pauseItem(A.mode === 'live', held());
  const facts = [];
  const fr = A.rate.per(clockNow());
  if (fr) facts.push(`${Math.round(fr)} fps`);
  if (!$('#chipBattery').hidden) facts.push($('#chipBattery').textContent);
  const n = A.host?.count || 0;
  facts.push(A.mode === 'sim' ? 'Mum’s phone linked' : n ? `${n} family ${n === 1 ? 'phone' : 'phones'}` : 'No family phone yet');
  for (const z of A.zones) { const note = zoneNote(z); if (note) facts.push(`${labelOf(z)} ${note}`); }
  const nap = A.engine?.nap, napMin = nap?.on && nap.phase === 'asleep' ? nap.minutes(clockNow()) : null;
  const line = napMin != null ? { ...st, detail: `Nap mode. The voice is off so it does not wake ${childName()}.` } : st;
  // Live view: everyone in the room sees who is looking, on the screen they see (FEATURES C7).
  guardView.viewing(viewerLine([...views.values()].map(v => v.name)));
  // The flood names the hazard the status is about (none for an SOS), not whichever zone ranks first now.
  const hz = st.zoneId != null ? A.zones.find(z => z.id === st.zoneId) : null;
  guardView.update(line, facts, hz ? labelOf(hz) : '', napMin);
}

let lastStatusKey = '';
function setStatus(st) {
  const key = st.level + st.title + st.detail;
  if (key === lastStatusKey) return;
  lastStatusKey = key;
  $('#status').className = 'status lvl-' + st.level;
  $('#stTitle').textContent = st.title; $('#stDetail').textContent = st.detail || '';
}
function flash(level, title, sub) {
  const el = $('#flash');
  el.className = 'flash show lvl-' + level;
  $('#flashTitle').textContent = title; $('#flashSub').textContent = sub || '';
  clearTimeout(A.flashT);
  A.flashT = setTimeout(() => el.classList.remove('show'), 2600);
}
// A short message over the view. With `action` ({ label, on }) it carries one button and stays longer.
function toast(title, body = '', level = '', action = null) {
  if ($('#monitor').hidden) return;
  const box = $('#toasts'), el = document.createElement('div');
  el.className = 'toast' + (level ? ' l-' + level : '') + (action ? ' act' : '');
  el.innerHTML = `<b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}`;
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn sm'; b.textContent = action.label;
    b.onclick = () => { el.remove(); action.on(); };
    el.appendChild(b);
  }
  box.prepend(el);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => el.remove(), action ? 20000 : 4500);
}
function gate(title, text, buttons = [], busy = false) {
  $('#gate').hidden = false; $('#gateList').hidden = true;
  $('#gateTitle').textContent = title; $('#gateText').textContent = text; $('#gateProg').hidden = !busy;
  const box = $('#gateBtns'); box.innerHTML = '';
  for (const b of buttons) { const el = document.createElement('button'); el.className = 'btn' + (b.primary ? ' primary' : ''); el.textContent = b.label; el.onclick = b.on; box.appendChild(el); }
}

function ui() {
  const snap = A.snap, g = A.governor;
  let st;
  if (A.mode === 'live' && setup.isOpen) st = { level: 'idle', title: 'Setting up', detail: 'Guarding starts when setup is done.' };
  else if (held()) st = { level: 'notice', title: 'Paused', detail: `Guarding is off for ${Math.ceil((A.holdUntil - performance.now()) / 60000)} more min. It starts again by itself.` };
  else if (A.mode === 'live' && A.camHealth && !A.camHealth.health.seeing) { const c = A.camHealth.health.list()[0]; st = { level: 'escalate', title: c.title, detail: c.detail, cam: true }; }
  else st = snap?.status || { level: 'idle', title: A.mode === 'sim' ? 'Watching' : 'Starting', detail: A.mode === 'sim' ? 'The room is empty.' : '' };
  setStatus(st);
  guardScreen(st, snap);
  A.capture?.tick(clockNow());
  healthTick();
  projectorTick(st, snap);
  const hc = A.mode === 'live' ? A.camHealth?.health.list().find(c => c.level === 'notice') : null;
  $('#chipHealth').hidden = !hc;
  if (hc) { $('#chipHealth').textContent = hc.title; $('#chipHealth').className = 'chip st-notice'; }
  const tierText = { hazard: 'near a hazard', present: 'people in view', idle: 'room empty' }[g.tier];
  const chip = $('#chipFps');
  chip.textContent = `${g.fps} fps, ${tierText}`;
  chip.className = 'chip t-' + g.tier;
  const b = g.battery;
  if (b) { $('#chipBattery').hidden = false; $('#chipBattery').textContent = `Battery ${Math.round(b.level * 100)}%${b.charging ? ', charging' : ''}`; }
  $('#chipSound').hidden = !A.sound?.on;
  const n = A.host?.count || 0;
  $('#chipFamily').hidden = !n; $('#chipFamily').textContent = `${n} family ${n === 1 ? 'phone' : 'phones'}`;
  if (A.tab === 'live' && !setup.isOpen) renderLive();
  setup.tick(performance.now());
  selfTestUi.tick(performance.now());
  if (A.mode === 'live' && !setup.isOpen) doorPrompt();
  if (A.recorder.version !== A.evVersion) {
    A.evVersion = A.recorder.version; renderEventsCount();
    if (A.tab === 'events') renderEvents();
    if (A.tab === 'insights') renderInsights();
  }
  if (A.tab === 'insights' && performance.now() - (A.todayAt || 0) > 500) { A.todayAt = performance.now(); drawToday(); }
  updateHint();
}

// A taught door Nazar cannot read (another camera, or unknown for 10 minutes): ask, at most once a day, to see it again.
function doorPrompt() {
  const p = A.doors?.promptDue(performance.now(), A.zones);
  if (!p) return;
  toast(p.why === 'camera' ? 'The camera changed' : 'The light has changed', `Show me the ${thingOf(p.z)} again?`, '',
    { label: 'Show me', on: () => { setup.open(2, { only: true }); setup.teach.start(p.z); } });
}

function updateHint() {
  const h = $('#hint');
  let text = '';
  if (A.mode === 'live') {
    if (setup.isOpen) text = setup.hint();
    else if (A.snap && A.snap.people && !A.snap.child) text = 'Tap your child on the view to mark them';
  }
  h.hidden = !text;
  if (text && h.textContent !== text) h.textContent = text;
}

// "Crawling", "Climbing, 0.4 m up", or the stage while the posture is unclear.
function postureLine(snap) {
  const w = POSTURE_WORDS[snap.posture];
  const head = w ? w[0].toUpperCase() + w.slice(1) : STAGES[snap.stage] || '';
  const lift = snap.posture === 'climb' && snap.liftM != null ? `, ${snap.liftM.toFixed(1)} m up` : '';
  return head + lift + (snap.reaching ? ', reaching up' : '');
}

// The hazard the card explains. It changes only when another one ranks higher, leads by 0.05, or has led for a
// second, so the card does not flicker between hazards that are all near zero.
const CARD_RANK = { watch: 0, notice: 1, voice: 2 };
function cardTop(snap, now) {
  const top = snap?.top;
  if (!top) { A.cardTop = null; return null; }
  const held = A.cardTop && A.cardTop.id !== top.z.id ? A.zones.find(z => z.id === A.cardTop.id) : null;
  const hs = held && A.engine.state(held.id);
  if (hs) {
    const up = (CARD_RANK[top.s.state] || 0) - (CARD_RANK[hs.state] || 0);
    const lead = top.s.R - hs.R;
    if (up < 0 || (up === 0 && lead < 0.05 && !(lead > 0 && now - (A.cardTop.lead ??= now) >= 1000))) {
      if (!(lead > 0)) A.cardTop.lead = null;
      return { z: held, s: hs };
    }
  }
  A.cardTop = { id: top.z.id, lead: null };
  return top;
}

function renderLive() {
  const snap = A.snap, eng = A.engine, name = childName(), now = clockNow();
  const c = snap?.child;
  const near = snap && isFinite(snap.nearD) ? (snap.nearD <= CFG.reach.adultReachM ? `adult ${snap.nearD.toFixed(1)} m away` : `nearest adult ${snap.nearD.toFixed(1)} m`) : 'no adult nearby';
  $('#who').innerHTML = c
    ? `<span class="avatar">${esc(name[0] || '?')}</span><div><div class="nm">${esc(name)}</div><div class="meta">${esc(postureLine(snap))}, ${c.speed > 0.08 ? `moving ${c.speed.toFixed(2)} m/s` : 'still'}, ${near}</div></div>`
    : `<span class="avatar" style="opacity:.4">?</span><div><div class="nm">No child in view</div><div class="meta">${snap?.people ? (A.mode === 'live' ? 'Tap a person on the view to mark the child.' : 'Waiting.') : 'Waiting for someone to come into view.'}</div></div>`;
  const hasBed = A.zones.some(z => z.kind === 'bed');
  $('#napCard').hidden = !hasBed;
  if (hasBed) $('#napSwitch').checked = eng.nap.on;
  const top = cardTop(snap, now), lvl = snap?.status.level || 'idle';
  const pill = $('#riskState');
  const pillLvl = ['sos', 'escalate', 'voice', 'notice', 'calm'].includes(lvl) ? lvl : 'watch';
  pill.className = 'pill l-' + pillLvl;
  pill.textContent = { sos: 'SOS', escalate: 'Escalate', voice: 'Voice', notice: 'Notice', calm: 'Silent', watch: 'Watch' }[pillLvl];
  let body = '';
  if (!A.zones.length) body = '<p class="facts">Add hazard zones to start.</p>';
  else if (top) {
    const s = top.s;
    const fac = (k, v, t) => `<div class="fac" title="${t}"><span>${k}<b>${v.toFixed(2)}</b></span><div class="bar"><i style="width:${Math.round(Math.min(1, v) * 100)}%"></i></div></div>`;
    // Out of view can itself be the alarm (the main door): then the card says so.
    let facts = !c && snap?.status.level === 'escalate' ? snap.status.detail : 'No child in view, so every hazard is quiet.';
    const napHold = c && eng.nap.voiceOff;
    // During an SOS the card gives its reason (a thud, a fall or both) instead of the nearest hazard.
    if (snap?.status.level === 'sos') facts = snap.status.detail;
    else if (napHold) facts = `${snap.status.detail} Dangers elsewhere count once ${name} is off the bed.`;
    else if (c) {
      // The same explanation the alerts carry, then what the severity was weighted by.
      facts = sentence(s.why, name);
      const door = s.why?.state;
      if (door === 'closed') facts += ' Closed, it counts for a tenth.';
      else if (door === 'unknown') facts += ' Until Nazar can tell, it counts as open.';
      if (top.z.kind === 'stove' && eng.stoveIdle(now)) facts += ' No cooking heard for 10 minutes, so the stove counts for 0.6.';
    }
    const left = CFG.voiceBudget.max - s.voiceTimes.filter(t => now - t < CFG.voiceBudget.windowMs).length;
    body = `<div class="nm" style="font-weight:700">${esc(labelOf(top.z))}</div>
      <div class="formula-row"><span class="fr-r">R ${s.R.toFixed(2)}</span>${fac('S', s.S, 'How serious the hazard is')}${fac('P', s.P, 'Chance of reaching it soon')}${fac('A', s.A, 'Can a child at this stage get at it')}${fac('G', s.G, '0.15 when an adult can step in')}</div>
      <p class="facts">${esc(facts)}</p>
      <p class="budget">Voice prompts left for this hazard: ${left} of ${CFG.voiceBudget.max} in 10 minutes.</p>`;
  }
  $('#riskBody').innerHTML = body;
  const ladder = lvl === 'sos' ? 'sos' : lvl === 'escalate' ? 'escalate' : lvl === 'voice' ? 'voice' : lvl === 'notice' ? 'notice' : 'watch';
  $$('#ladder li').forEach(li => li.classList.toggle('on', li.dataset.l === ladder));
  D.drawFloorMap($('#map'), A.floor, A.zones, id => eng.state(id), snap, A.tracker.tracks);
  $('#mapMode').textContent = { sheet: 'Measured with an A4 sheet', walk: 'Measured by walking', assumed: 'Estimated' }[A.floor.mode] || '';
  const g = A.governor, b = g.battery;
  const rows = [
    ['Pose', A.mode === 'sim' ? 'Simulated people, same 33 points' : A.vision ? `${A.vision.kind === 'full' ? 'High accuracy' : 'Fast'}, ${A.vision.delegate}, ${A.timings.pose.toFixed(0)} ms` : 'Loading'],
    ['Tracking and risk', `${(A.timings.track + A.timings.risk).toFixed(2)} ms a frame`],
    ['Compute', `${g.fps} fps, ${{ hazard: 'near a hazard', present: 'people in view', idle: 'room empty' }[g.tier]}${g.why ? `, ${g.why}` : ''}`],
    ['Battery', b ? `${Math.round(b.level * 100)}%${b.charging ? ', charging' : ''}` : 'Not reported'],
    ['Thermal', g.pressure ? g.pressure : 'Not exposed to web pages'],
    ['Frame to voice', A.latency != null ? `<span class="${A.latency < 300 ? 'ok' : 'warn'}">${(A.latency / 1000).toFixed(2)} s</span> (target under 0.3 s)` : 'No voice yet'],
    ['Voice with an adult in reach', `<span class="${eng.stats.voiceSupervised ? 'warn' : 'ok'}">${eng.stats.voiceSupervised}</span> (target 0)`],
    ['Sound cues', A.mode === 'sim' ? 'Not used in the simulation' : A.sound?.on ? (A.sound.top || 'Listening') : 'Off'],
  ];
  $('#engineKv').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v.startsWith('<span') ? v : esc(v)}</dd>`).join('');
}

// ---------------------------------------------------------------- camera health
// FEATURES B9: dark, covered, paused, stalled, moved, battery and heat, checked once a second while guarding.
function startHealth() {
  A.lastFrameAt = performance.now();
  A.camHealth ??= new CamHealth({
    video: () => A.video, sensors: () => A.sensors, governor: () => A.governor,
    // Gravity when the floor was measured by walking, else when guarding started (or "It did not move").
    refUp: () => A.upOverride || settings.walk?.up || (A.healthRef ??= A.sensors?.pose?.(1500)?.up || null),
    lastFrameAt: () => A.videoReady && A.running && A.mode === 'live' ? A.lastFrameAt : null,
    onChange: onHealth,
  });
  A.camHealth.start();
}
function onHealth({ started, ended }, health) {
  const b = A.sensors?.battery?.known ? A.sensors.battery : A.governor?.battery;
  for (const c of health.list().filter(c => started.includes(c.id))) {
    const title = c.id.startsWith('battery') && typeof b?.level === 'number' ? `${c.title}, ${Math.round(b.level * 100)}%` : c.title;
    const action = c.id === 'moved' ? { label: 'Measure again', on: () => setup.open(SETUP_STEPS.findIndex(s => s.id === 'measure'), { only: true }) } : null;
    toast(title, c.detail, c.level, action);
    if (c.family) sendFamily({ level: 'notice', title: c.id === 'moved' ? 'The guardian phone moved' : title, body: c.detail,
      hi: hiA('health', { id: c.id, pct: c.id.startsWith('battery') && typeof b?.level === 'number' ? Math.round(b.level * 100) : null }) }, true);
    if (c.family && A.host?.count) feed('notice', title);
  }
  // The family hears when the guardian can see again.
  if (ended.some(id => ['covered', 'dark', 'paused'].includes(id)) && health.seeing) sendFamily({ level: 'info', title: 'The guardian can see again', body: '', hi: hiA('seeAgain') }, true);
  if (started.includes('stalled')) restartPipeline();
}
// Watchdog: no processed frame for 3 s while on screen. Rebuild the pose model and start the camera again.
async function restartPipeline() {
  if (A.restarting || A.mode !== 'live') return;
  A.restarting = true; A.restarts++;
  try { await A.vision?.setModel(settings.model); await startCamera(); A.lastFrameAt = performance.now(); }
  catch (e) { console.warn('restart failed', e); }
  A.restarting = false;
}

// ---------------------------------------------------------------- live view (FEATURES C7), off by default
// A family phone asks; the guardian calls it with a small copy of the picture, phone to phone, for 60 s (+60 s once).
// Everyone in the room sees who is viewing for the whole view.
const views = new Map();   // peer id -> { name, at, extended, stream, t }
// A small copy of the picture for live view or a video recording: the demo room's view, or a clone of the camera
// track (the original keeps feeding the analysis). None while "Stick figures only" is on.
function pictureStream(width, height, fps) {
  if (A.mode === 'sim') return canvas.captureStream?.(fps) || null;
  const tr = A.videoReady && !settings.privacy ? A.stream?.getVideoTracks()[0] : null;
  if (!tr) return null;
  const c = tr.clone();
  c.applyConstraints({ width: { ideal: width }, height: { ideal: height }, frameRate: { max: fps } }).catch(() => {});
  return new MediaStream([c]);
}
// ---------------------------------------------------------------- event recordings (FEATURES C8)
const recMode = () => (A.mode === 'sim' ? settings.simRec : settings.recordings) || 'off';
// A family phone asked to see an alert's snapshots: send them only over a phone-to-phone link (never the alert relay,
// never a relay server), one message per picture; the phone shows them from memory and keeps nothing.
async function sendRecording(c, eventId) {
  const id = c?.conn?.peer, host = A.host;
  if (!id || !host) return;
  const rec = await A.capture?.recording(eventId);
  if (!rec?.frames?.length) { host.toPeer(id, { type: 'rec-none', eventId }); return; }
  if (!(await host.direct(id))) { host.toPeer(id, { type: 'rec-none', eventId, reason: 'direct' }); return; }
  const n = rec.frames.length;
  for (let i = 0; i < n; i++) {
    const f = rec.frames[i];
    host.toPeer(id, { type: 'rec-frame', eventId, i, n, t: f.t - rec.t0, data: await f.blob.arrayBuffer() });
  }
  host.toPeer(id, { type: 'rec-end', eventId, n });
}
// Who is watching (FEATURES B7): one family phone at a time; it lapses after 20 minutes, on leaving or on Away.
function watcher() {
  const w = A.watcher;
  if (w && !watching(w, A.host?.phone(w.peer), Date.now())) { A.watcher = null; feed('info', `${w.name} stopped watching`); renderPhones(); }
  return A.watcher;
}
function setWatching(c, on) {
  if (!c?.conn) return;
  if (on) { A.watcher = { peer: c.conn.peer, name: c.name, at: Date.now() }; feed('ack', `${c.name} is watching`); toast(`${c.name} is watching`, 'Alone notices go to them first.', 'ack'); }
  else if (A.watcher?.peer === c.conn.peer) { A.watcher = null; feed('info', `${c.name} stopped watching`); }
  A.host?.send(A.host.heartbeat()); renderPhones();
}
// Nap mode from this phone or a family phone; every phone hears the change with the next heartbeat.
function setNap(on, by) {
  if (!A.engine || A.engine.nap.on === on) return;
  A.engine.setNap(on, clockNow());
  feed('info', `Nap mode ${on ? 'on' : 'off'}${by ? `, by ${by}` : ''}`);
  A.host?.send(A.host.heartbeat());
}
$('#napSwitch').onchange = e => setNap(e.target.checked, '');
// "3 recordings, 1.2 MB" on the Settings card.
function showRecSize() { A.capture?.list().then(l => { const x = $('#stRecSize'); if (x) x.textContent = storageLine(l); }); }
function recFailed(cap) {
  cap.setMode('off');
  if (cap !== A.capture) return;
  A.host?.send(A.host.heartbeat());
  if (!A.recWarned) { A.recWarned = true; toast('Recordings are off', 'This browser is not keeping data, so recordings cannot be saved.'); }
}
function startView(c) {
  const id = c?.conn?.peer, host = A.host;
  if (!id || !host) return;
  if (views.has(id)) stopView(id);
  const d = viewDecision({ enabled: settings.liveView, viewers: views.size, hasVideo: A.mode === 'sim' || (A.videoReady && !settings.privacy) });
  const stream = d.ok ? pictureStream(VIEW.width, VIEW.height, VIEW.fps) : null;
  if (!stream) { host.toPeer(id, { type: 'view-denied', reason: d.ok ? 'novideo' : d.reason }); return; }
  const v = { name: c.name, at: Date.now(), extended: false, stream };
  views.set(id, v);
  const ended = why => { stopView(id); if (why) host.toPeer(id, { type: 'view-denied', reason: why }); };
  if (!host.call(id, stream, ended)) { ended('direct'); return; }
  host.toPeer(id, { type: 'view-start', secs: VIEW.secs });
  v.t = setInterval(() => { if (!viewLeft(v.at, v.extended, Date.now())) stopView(id); }, 1000);
  feed('info', `${c.name} is viewing the room`);
  showViewing();
}
function moreView(c) {
  const v = views.get(c?.conn?.peer);
  if (v && !v.extended) { v.extended = true; A.host?.toPeer(c.conn.peer, { type: 'view-start', secs: viewLeft(v.at, true, Date.now()) }); }
}
function stopView(id) {
  const v = views.get(id);
  if (!v) return;
  views.delete(id);
  clearInterval(v.t);
  for (const t of v.stream.getTracks()) t.stop();
  A.host?.endCall(id);
  showViewing();
}
function showViewing() {
  const el = $('#viewing'), line = viewerLine([...views.values()].map(v => v.name));
  el.hidden = !line; el.textContent = line;
}

// ---------------------------------------------------------------- leaving
function leaveMonitor() {
  guardView.show(false); A.gvShown = false; healthView.show(false); projector.show(false);
  A.running = false; cancelAnimationFrame(A.raf);
  for (const id of [...views.keys()]) stopView(id);
  A.capture?.flush(); A.capture = null;
  setup.close();
  stopCamera();
  A.room3d?.dispose(); A.room3d = null;
  A.camHealth?.stop();
  A.sensors?.stop();
  A.doors?.stop();
  A.sound?.stop();
  A.relink = !!A.host && A.mode === 'sim';   // only a demo room relinks by itself; real guarding never hands its phones to it
  A.host?.stop(); A.host = null;
  try { A.wake?.release(); } catch {}
  A.wake = null;
  try { speechSynthesis.cancel(); } catch {}
  $('#replay').hidden = true; cancelAnimationFrame(rp?.raf);
  A.mode = null; A.snap = null;
}

// ---------------------------------------------------------------- family phone (receiving side), see src/ui/familyphone.js
const famPhone = new FamilyPhone({ settings, save, voice });
function leaveFamily() { famPhone.leave(); }

// Install and offline
setupInstall();
enhance();   // pill glide, hold to confirm, toggle squash
route();
