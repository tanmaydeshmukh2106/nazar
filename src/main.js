// Nazar web prototype: app shell, guardian loop, simulation and family phone.
import { CFG, HAZARDS, STAGES, COCO_HAZARD, FAMILY_JOINTS, FAMILY_BONES } from './config.js';
import { Floor } from './floor.js';
import { toPerson, Tracker } from './scene.js';
import { Engine, Governor, labelOf } from './engine.js';
import { Recorder } from './recorder.js';
import { Advisor, fmtMin } from './advisor.js';
import { Voice } from './voice.js';
import { Vision } from './vision.js';
import { SoundCues } from './sound.js';
import { FamilyHost, FamilyClient, cleanCode } from './family.js';
import { Sim } from './sim.js';
import * as D from './draw.js';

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
  name: 'Aaru', stage: 'crawler', lang: 'hi', phraseHi: '{name}, रुको! इधर आओ!', phraseEn: '{name}, stop! Come here!',
  rhyme: true, useClip: false, sound: false, privacy: false, model: 'full', cameraId: '', zones: [], sheet: null, setupDone: false, famName: '',
};
const settings = { ...DEFAULTS, ...store.get('nazar.settings', {}) };
const save = () => store.set('nazar.settings', settings);
const voice = new Voice();
voice.clip = store.get('nazar.clip', null);

const A = {
  session: 0, mode: null, running: false, paused: false, raf: 0, clock: 0, lastTick: 0, lastDraw: 0, lastUi: 0,
  engine: null, tracker: null, floor: null, recorder: null, advisor: null, governor: null, sim: null,
  vision: null, sound: null, host: null, video: $('#video'), stream: null, videoReady: false, cams: [],
  snap: null, zones: [], aspect: 16 / 9, vp: { x: 0, y: 0, w: 1, h: 1 }, dpr: 1, cssW: 0, cssH: 0,
  tab: 'live', setupStep: 0, drawKind: null, drag: null, calib: [], calibMsg: null, proposals: [], scanMsg: '',
  famFeed: [], simPhone: null, latency: null, frameStart: 0, timings: { pose: 0, track: 0, risk: 0 },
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
  leaveMonitor(); leaveFamily(); lab?.unmountLab();
  if (path === '/sim') { show('monitor'); startSim(); }
  else if (path === '/lab') {
    show('lab');
    import('./ui/lab.js').then(m => { lab = m; if (session === A.session) m.mountLab($('#lab')); });
  }
  else if (path === '/guard') { show('monitor'); startGuard(); }
  else if (path === '/family') { show('family'); openFamily(q.get('code') || ''); }
  else { show('landing'); document.title = 'Nazar: a guardian for the seconds no one is watching'; window.scrollTo(0, 0); }
}
let lab = null;
window.addEventListener('hashchange', route);
$$('[data-go]').forEach(b => b.addEventListener('click', () => { voice.unlock(); location.hash = b.dataset.go; }));
$('#monBack').onclick = () => { location.hash = '#/'; };
$('#famBack').onclick = () => { location.hash = '#/'; };

// ---------------------------------------------------------------- pipeline
function initPipeline() {
  A.governor?.stop();
  A.floor = new Floor(); A.tracker = new Tracker(); A.recorder = new Recorder(); A.governor = new Governor();
  A.engine = new Engine(onEngine); A.engine.setFloor(A.floor);
  A.advisor = new Advisor({ events: () => A.recorder.events, stats: () => A.engine.stats, profile: () => A.engine.profile, zones: () => A.zones });
  Object.assign(A, { famFeed: [], simPhone: null, snap: null, latency: null, simEnded: false, evVersion: -1, clock: 0, acc: 0, lastTick: 0,
    proposals: [], calib: [], calibMsg: null, drag: null, drawKind: null, scanMsg: '', handHits: 0, downgraded: false, paused: false,
    lastFrameSend: -1e9, lastHand: -1e9, handAlertAt: -1e9, timings: { pose: 0, track: 0, risk: 0 } });
}

function setMode(mode) {
  A.mode = mode;
  $('#monMode').textContent = mode === 'sim' ? 'Simulation' : 'Guarding';
  $('#caption').hidden = mode !== 'sim';
  $('#summary').hidden = true; $('#gate').hidden = true; $('#hint').hidden = true;
  $('#toasts').innerHTML = ''; $('#flash').className = 'flash';
  $('#pane-setup').hidden = true; $('#tabs').hidden = false;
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
    if (A.governor.due(now)) { A.governor.mark(now); process(now); }
  }
  if (!A.running) return;
  if (t - A.lastDraw > 32) { A.lastDraw = t; draw(); }
  if (t - A.lastUi > 150) { A.lastUi = t; ui(); }
}

function process(now) {
  A.frameStart = performance.now();
  let lists = [];
  if (A.mode === 'sim') lists = A.sim.landmarks();
  else { try { lists = A.vision.detect(A.video); } catch (e) { console.warn(e); return; } }
  const t1 = performance.now();
  const people = [];
  for (const lm of lists) { const p = toPerson(lm); if (p) people.push(p); }
  A.tracker.update(people, now, A.floor, A.aspect);
  const t2 = performance.now();
  const snap = A.engine.step(now, A.tracker.tracks);
  const t3 = performance.now();
  A.recorder.push(now, A.tracker.tracks);
  A.governor.update(now, snap);
  A.snap = snap;
  const ema = (a, b) => (a ? a * 0.85 + b * 0.15 : b);
  A.timings.pose = A.mode === 'sim' ? 0 : A.vision.ms;
  A.timings.track = ema(A.timings.track, t2 - t1);
  A.timings.risk = ema(A.timings.risk, t3 - t2);
  if (A.host?.count && now - A.lastFrameSend > 200) { A.lastFrameSend = now; A.host.send(frameMsg(snap)); }
  if (A.mode === 'live') { handCheck(now, snap); autoModel(); }
}

// ---------------------------------------------------------------- engine actions
function onEngine(a) {
  const name = childName();
  switch (a.type) {
    case 'start': {
      const ev = A.recorder.begin({ kind: 'zone', zoneId: a.zone.id, zoneKind: a.zone.kind, label: a.label, level: 'notice', aspect: A.aspect }, a.now, A.zones);
      a.s.eventId = ev.id;
      sendFamily({ level: 'notice', title: `${name} is heading to the ${a.label}`, body: isFinite(a.eta) && a.eta > 0 ? `About ${a.eta.toFixed(1)} s away. Nobody in reach.` : 'Very close, and nobody in reach.', eventId: ev.id });
      break;
    }
    case 'voice': {
      A.recorder.patch(a.s.eventId, { level: 'voice', voice: true });
      speakAlert();
      flash('voice', `${name}, ruko!`, `About to reach the ${a.label}`);
      sendFamily({ level: 'voice', title: `Nazar spoke to ${name}`, body: `${name} is about to reach the ${a.label}.`, eventId: a.s.eventId });
      A.sim?.notify('voice', a.zone.kind);
      break;
    }
    case 'voice-skipped': {
      A.recorder.patch(a.s.eventId, { level: 'voice', skipped: true });
      flash('voice', `${name} at the ${a.label}`, 'Voice limit reached here, so phones were alerted');
      voice.chime('voice');
      sendFamily({ level: 'voice', title: `${name} is at the ${a.label}`, body: 'The voice limit for this hazard was reached, so only phones were alerted.', eventId: a.s.eventId });
      A.sim?.notify('voice', a.zone.kind);
      break;
    }
    case 'escalate': {
      A.recorder.patch(a.s.eventId, { level: 'escalate' });
      flash('escalate', 'No answer', `${name} is still near the ${a.label}`);
      voice.chime('escalate');
      sendFamily({ level: 'escalate', title: `Check on ${name} now`, body: `${name} has been near the ${a.label} for 15 s and nobody answered.`, eventId: a.s.eventId });
      break;
    }
    case 'turned-back': {
      A.recorder.patch(a.s.eventId, { outcome: `Turned back ${a.after.toFixed(1)} s after the voice` });
      feed('info', `${name} turned back ${a.after.toFixed(1)} s after the voice`);
      break;
    }
    case 'end': {
      const ev = A.recorder.get(a.s.eventId);
      if (ev) A.recorder.end(ev.id, a.now, { outcome: ev.outcome || a.outcome });
      sendFamily({ level: 'clear', eventId: a.s.eventId }, true);
      break;
    }
    case 'ack': {
      for (const s of A.zones.map(z => A.engine.state(z.id))) if (s && (s.state !== 'watch' || s.pendingEnd != null) && s.eventId) A.recorder.patch(s.eventId, { acked: a.by });
      sendFamily({ level: 'ack', title: `${a.by} is going`, body: 'The other phones will not be alerted.' });
      break;
    }
    case 'sos': {
      const ev = A.recorder.begin({ kind: 'sos', label: 'Possible fall', level: 'sos', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: 'Every family phone alerted' });
      flash('sos', 'SOS', `A thud, then no movement from ${name}`);
      voice.chime('sos');
      sendFamily({ level: 'sos', title: `SOS: check on ${name}`, body: 'The guardian heard a thud, then saw no movement.', eventId: ev.id });
      break;
    }
    case 'sound': {
      const ev = A.recorder.begin({ kind: 'sound', label: a.text, level: 'info', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: `Heard: ${a.label}` });
      toast(a.text, '', 'info');
      if (a.group === 'cry') sendFamily({ level: 'info', title: `${name} may be crying`, body: 'Heard by the guardian phone.' });
      else feed('info', a.text);
      break;
    }
    case 'alarm': {
      const ev = A.recorder.begin({ kind: 'sound', label: a.text, level: 'escalate', aspect: A.aspect }, a.now, A.zones);
      A.recorder.end(ev.id, a.now, { outcome: 'Every family phone alerted' });
      flash('escalate', a.text, 'Every family phone alerted');
      voice.chime('escalate');
      sendFamily({ level: 'escalate', title: a.text, body: 'Heard by the guardian phone. Please check now.' });
      break;
    }
  }
}

function speakAlert() {
  const name = childName(), lang = settings.lang;
  const text = (lang === 'hi' ? settings.phraseHi : settings.phraseEn).replaceAll('{name}', name);
  const t0 = A.frameStart || performance.now();
  voice.alert({ text, lang, rhyme: settings.rhyme, useClip: settings.useClip && A.mode === 'live' })
    .then(ts => { if (ts) A.latency = ts - t0 + (A.mode === 'live' ? A.timings.pose : 0); });
  voice.vibrate([250, 120, 250]);
}

// ---------------------------------------------------------------- family phones (guardian side)
function sendFamily(al, quiet = false) {
  al.at = Date.now();
  if (A.host?.count) A.host.send({ type: 'alert', ...al });
  if (al.level === 'clear') { if (A.simPhone && A.simPhone.eventId === al.eventId && A.simPhone.level !== 'ack') A.simPhone.active = false; renderFamilyCard(); return; }
  if (quiet) return;
  A.famFeed.unshift(al);
  A.famFeed = A.famFeed.slice(0, 20);
  const who = A.mode === 'sim' ? 'Mum’s phone' : A.host?.count ? `Sent to ${A.host.count} ${A.host.count === 1 ? 'phone' : 'phones'}` : 'Family alert';
  if (al.level !== 'info') toast(`${who}: ${al.title}`, al.body || '', al.level);
  if (A.mode === 'sim' && al.level !== 'info') A.simPhone = { ...al, active: al.level !== 'ack' };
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

$('#pairBtn').onclick = async () => {
  if (A.host?.ready) { $('#pairBox').hidden = !$('#pairBox').hidden; return; }
  const my = A.session;
  $('#pairBtn').disabled = true; $('#pairBtn').textContent = 'Starting';
  try {
    const host = new FamilyHost();
    A.host = host;
    const code = await host.start({
      onJoin: c => { toast('Family phone joined', c.name, 'ack'); feed('ack', `${c.name}’s phone joined`); host.send({ type: 'hello', child: childName(), mode: A.mode }); },
      onLeave: c => feed('info', `${c.name}’s phone left`),
      onMessage: (m, c) => { if (m.type === 'ack') A.engine.acknowledge(m.by || c?.name || 'Family', clockNow()); },
    });
    if (my !== A.session) { host.stop(); return; }
    await renderPairBox(code);
    $('#pairBtn').textContent = 'Hide code';
  } catch (e) {
    A.host = null;
    toast('Pairing is unavailable', String(e.message || e.type || e));
    $('#pairBtn').textContent = 'Pair a phone';
  }
  $('#pairBtn').disabled = false;
};

async function renderPairBox(code) {
  const link = `${location.origin}${location.pathname}#/family?code=${code}`;
  let qr = '';
  try { await loadScript(QR_LIB); const q = window.qrcode(0, 'M'); q.addData(link); q.make(); qr = `<img alt="QR code to join" src="${q.createDataURL(4, 0)}">`; } catch {}
  const box = $('#pairBox');
  box.innerHTML = `<div class="pair"><div class="qr">${qr}</div><div><div class="muted sm">Pairing code</div><div class="code">${esc(code)}</div><p>Scan with another phone, or open Nazar on it and choose “Join as a family phone”.</p><p class="mono">${esc(link)}</p></div></div>`;
  box.hidden = false;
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
}

// ---------------------------------------------------------------- simulation
const simHooks = {
  caption: text => { $('#capText').textContent = text.replaceAll('{name}', childName()); },
  ack: by => A.engine.acknowledge(by, clockNow()),
  end: () => endSim(),
};

function startSim() {
  initPipeline(); setMode('sim');
  document.title = 'Nazar: simulation';
  A.sim = new Sim(); A.aspect = A.sim.aspect;
  A.floor.setSheet(A.sim.sheetPoints(), A.aspect);
  A.zones = A.sim.zones(); A.engine.setZones(A.zones);
  A.engine.setProfile({ name: 'Aaru', stage: 'crawler' });
  buildSettings(); renderFamilyCard(); resize();
  $('#capText').textContent = 'Press start to begin.';
  const go = () => { $('#gate').hidden = true; A.sim.start(simHooks); run(); };
  if (voice.unlocked) go();
  else {
    run(); A.paused = true;
    gate('A home, simulated', 'Aaru is a crawling toddler. Watch Nazar decide when to stay quiet, when to alert Mum’s phone and when to speak. Turn your sound on.',
      [{ label: 'Start the simulation', primary: true, on: () => { voice.unlock(); A.paused = false; go(); } }]);
  }
}

function endSim() {
  A.simEnded = true;
  const ev = A.recorder.events.filter(e => e.kind === 'zone');
  const voiced = ev.filter(e => e.voice).length, stopped = ev.filter(e => /Stopped|Turned back/.test(e.outcome || '')).length;
  const stat = (v, l) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  $('#sumStats').innerHTML = stat(ev.length, 'near misses') + stat(voiced, 'voice prompts') + stat(`${stopped} of ${ev.length}`, 'stopped before harm') + stat(fmtMin(A.engine.stats.aloneMs / 60000), 'alone, no adult in reach');
  $('#sumText').textContent = 'Every alert came from the same tracker, floor map and risk engine that the camera mode uses. Nothing was scripted except the people’s movements.';
  $('#summary').hidden = false;
}
$('#sumReplay').onclick = () => { $('#summary').hidden = true; setTab('events'); const first = [...A.recorder.events].reverse().find(e => e.kind === 'zone'); if (first) openReplay(first.id); };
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
  A.engine.setProfile({ name: settings.name, stage: settings.stage });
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
  run(); keepAwake(); buildSettings();
  if (settings.sound) startSound();
  if (!settings.setupDone || !A.zones.length) openSetup(0);
  else toast('Guarding', `${A.zones.length} hazard ${A.zones.length === 1 ? 'zone' : 'zones'} loaded. Tap your child on screen to mark them.`);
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
function stopCamera() {
  A.videoReady = false;
  try { A.stream?.getTracks().forEach(t => t.stop()); } catch {}
  A.stream = null; A.video.srcObject = null;
}
function applyFloor() {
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
    toast('Sound cues on', 'Listening for water, thuds, crying and smoke alarms.');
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
    sendFamily({ level: 'notice', title: `${childName()} may be holding ${hit.label}`, body: 'Seen near the hand by the guardian phone.' });
  }
}

function autoModel() {
  const v = A.vision;
  if (A.downgraded || v.kind !== 'full' || v.samples < 40 || v.ms < 60) return;
  A.downgraded = true;
  v.setModel('lite').then(() => toast('Switched to the fast pose model', 'This phone was too slow for the high-accuracy model.')).catch(() => {});
}

// ---------------------------------------------------------------- setup wizard (camera mode)
function openSetup(step) {
  A.setupStep = step; A.drawKind = null; A.drag = null; A.calib = []; A.calibMsg = null;
  $('#tabs').hidden = true;
  for (const p of ['live', 'events', 'insights', 'settings']) $('#pane-' + p).hidden = true;
  $('#pane-setup').hidden = false;
  renderSetup();
}
function closeSetup() {
  $('#pane-setup').hidden = true; $('#tabs').hidden = false;
  A.drawKind = null; A.drag = null; A.calib = []; A.proposals = [];
  setTab('live');
}

function renderSetup() {
  const s = A.setupStep, el = $('#pane-setup');
  const stepper = `<ol class="stepper">${['Place', 'Hazards', 'Floor', 'Child'].map((n, i) => `<li class="${i === s ? 'on' : i < s ? 'done' : ''}">${i + 1}. ${n}</li>`).join('')}</ol>`;
  let body = '';
  if (s === 0) {
    body = `<h2>Place the phone</h2><p>Nazar watches one room from one spot.</p>
      <ul class="tips"><li>Prop the phone 1.5 to 2 m up, in landscape, looking down at the floor.</li><li>Keep the play area and its hazards in view.</li><li>Plug it in. The screen stays on while Nazar guards.</li></ul>
      <label class="field"><span>Camera</span><select id="camSel">${camOptions()}</select></label>
      <div class="foot-btns"><span></span><button class="btn primary" id="sNext">Next</button></div>`;
  } else if (s === 1) {
    body = `<h2>Mark the hazards</h2><p>Pick a hazard, then drag a box over it on the camera view. Include the spot where it meets the floor.</p>
      <div class="kinds">${Object.entries(HAZARDS).map(([k, h]) => `<button class="kind ${A.drawKind === k ? 'on' : ''}" data-k="${k}">${esc(h.label)}</button>`).join('')}</div>
      <div class="row" style="align-items:center;margin-bottom:10px"><button class="btn sm" id="scanBtn">Scan the room</button><span class="muted sm">${esc(A.scanMsg)}</span></div>
      ${A.proposals.length ? `<ul class="zlist">${A.proposals.map((p, i) => `<li><span>${i + 1}. ${esc(HAZARDS[p.kind].label)} <span class="muted sm">(${esc(p.label)}, ${Math.round(p.score * 100)}%)</span></span><button data-add="${i}" style="color:#5eead4">Add</button></li>`).join('')}</ul>` : ''}
      <ul class="zlist">${A.zones.map(z => `<li><span>${esc(labelOf(z))}</span><button data-del="${esc(z.id)}">Remove</button></li>`).join('') || '<li class="muted">No zones yet.</li>'}</ul>
      <div class="foot-btns"><button class="btn ghost" id="sBack">Back</button><button class="btn primary" id="sNext" ${A.zones.length ? '' : 'disabled'}>Next</button></div>`;
  } else if (s === 2) {
    const m = A.calibMsg;
    body = `<h2>Measure the floor</h2><p>Lay an A4 sheet flat on the floor near the middle of the view, long side pointing away from the phone. Then tap its four corners on the camera view.</p>
      <div class="note ${m ? (m.ok ? 'ok' : 'bad') : ''}">${m ? esc(m.text) : A.floor.mode === 'sheet' ? 'Floor measured. Tap four corners again to redo it.' : `${A.calib.length} of 4 corners tapped.`}</div>
      <div class="foot-btns"><button class="btn ghost" id="sBack">Back</button><div class="row"><button class="btn ghost" id="calReset">Clear taps</button>${A.floor.mode === 'sheet' ? '' : '<button class="btn" id="sSkip">Skip</button>'}<button class="btn primary" id="sNext" ${A.floor.mode === 'sheet' ? '' : 'disabled'}>Next</button></div></div>
      <p class="muted sm">Skipping works, but distances are then estimated from a typical shelf height and are less accurate.</p>`;
  } else {
    body = `<h2>Your child</h2><div class="set-group">${childVoiceHtml(false)}</div>
      <div class="foot-btns"><button class="btn ghost" id="sBack">Back</button><button class="btn primary" id="sDone">Start guarding</button></div>`;
  }
  el.innerHTML = `<div class="setup">${stepper}${body}</div>`;
  const on = (id, fn) => { const b = el.querySelector('#' + id); if (b) b.onclick = fn; };
  on('sNext', () => openSetupStep(s + 1));
  on('sBack', () => openSetupStep(s - 1));
  on('sSkip', () => { settings.sheet = null; save(); applyFloor(); openSetupStep(3); });
  on('calReset', () => { A.calib = []; A.calibMsg = null; renderSetup(); });
  on('scanBtn', scanRoom);
  on('sDone', () => { settings.setupDone = true; save(); closeSetup(); toast('Guarding', `Watching ${A.zones.length} hazard ${A.zones.length === 1 ? 'zone' : 'zones'}. Tap your child on screen to mark them.`); });
  el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { A.drawKind = A.drawKind === b.dataset.k ? null : b.dataset.k; renderSetup(); });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { A.zones = A.zones.filter(z => z.id !== b.dataset.del); persistZones(); renderSetup(); });
  el.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    const p = A.proposals[+b.dataset.add];
    if (!p) return;
    addZone({ id: 'z' + Date.now().toString(36), kind: p.kind, x0: p.box.x0, y0: p.box.y0, x1: p.box.x1, y1: Math.min(1, p.box.y1 + 0.02) });
    A.proposals.splice(+b.dataset.add, 1); renderSetup();
  });
  const cam = el.querySelector('#camSel');
  if (cam) cam.onchange = () => switchCamera(cam.value);
  if (s === 3) wireChildVoice(el, false);
}
function openSetupStep(n) { A.setupStep = Math.max(0, Math.min(3, n)); A.drawKind = null; A.calib = []; A.calibMsg = null; renderSetup(); }

function camOptions() {
  const cur = A.stream?.getVideoTracks()[0]?.getSettings?.().deviceId || settings.cameraId;
  if (!A.cams.length) return '<option value="">Back camera</option>';
  return A.cams.map((c, i) => `<option value="${esc(c.deviceId)}" ${c.deviceId === cur ? 'selected' : ''}>${esc(c.label || `Camera ${i + 1}`)}</option>`).join('');
}
async function switchCamera(id) {
  settings.cameraId = id; save();
  try { await startCamera(id); toast('Camera switched', ''); } catch { toast('Could not open that camera', ''); }
}

function addZone(z) { A.zones.push(z); persistZones(); A.drawKind = null; toast('Zone added', labelOf(z)); renderSetup(); }
function persistZones() { settings.zones = A.zones.map(z => ({ ...z })); save(); A.engine.setZones(A.zones); }

function finishCalib() {
  const r = A.floor.setSheet(A.calib, A.aspect);
  if (r.ok) { settings.sheet = A.calib.map(p => ({ u: p.u, v: p.v })); save(); A.calibMsg = { ok: true, text: 'Floor measured. Distances are now in metres.' }; }
  else A.calibMsg = { ok: false, text: r.error };
  A.calib = [];
}

async function scanRoom() {
  A.scanMsg = 'Loading the object model'; renderSetup();
  try { await A.vision.ensureDetector(); } catch { A.scanMsg = 'Could not load the object model.'; renderSetup(); return; }
  A.scanMsg = 'Looking around the room'; renderSetup();
  const found = new Map();
  for (let i = 0; i < 6; i++) {
    try {
      for (const o of A.vision.objects(A.video)) {
        const kind = COCO_HAZARD[o.label];
        if (!kind || o.score < 0.35) continue;
        const prev = found.get(o.label);
        if (!prev || prev.score < o.score) found.set(o.label, { ...o, kind });
      }
    } catch {}
    await sleep(150);
  }
  A.proposals = [...found.values()];
  A.scanMsg = A.proposals.length ? `Found ${A.proposals.length}. Add the ones that are real hazards.` : 'Nothing recognised. Draw the zones by hand.';
  renderSetup();
}

// ---------------------------------------------------------------- child and voice controls (setup and settings)
function childVoiceHtml(isSim) {
  const phrase = settings.lang === 'hi' ? settings.phraseHi : settings.phraseEn;
  return `${isSim ? '' : `<label class="field"><span>Child’s name</span><input id="cvName" maxlength="20" value="${esc(settings.name)}"></label>
    <div class="field"><span>Stage</span><div class="seg" id="cvStage">${Object.entries(STAGES).map(([k, v]) => `<button data-v="${k}" class="${settings.stage === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <p class="muted sm" style="margin:0">Nazar uses this to judge what your child can reach. Reaching up always counts as climbing.</p>`}
    <label class="field"><span>Voice language</span><select id="cvLang"><option value="hi" ${settings.lang === 'hi' ? 'selected' : ''}>Hindi</option><option value="en" ${settings.lang === 'en' ? 'selected' : ''}>English</option></select></label>
    <label class="field"><span>What Nazar says (use {name} for the name)</span><input id="cvPhrase" maxlength="60" value="${esc(phrase)}"></label>
    <div class="row"><button class="btn sm" id="cvTest">Test the voice</button>${isSim ? '' : `<button class="btn sm" id="cvRec">${voice.clip ? 'Record again' : 'Record your voice'}</button>${voice.clip ? '<button class="btn sm" id="cvPlay">Play recording</button>' : ''}`}</div>
    ${!isSim && voice.clip ? `<label class="toggle"><span>Use my recording<small>A familiar voice works best, and starts fastest.</small></span><input type="checkbox" id="cvClip" ${settings.useClip ? 'checked' : ''}></label>` : ''}
    <label class="toggle"><span>Play a rhyme after the call<small>“Twinkle, Twinkle”, to draw the child away.</small></span><input type="checkbox" id="cvRhyme" ${settings.rhyme ? 'checked' : ''}></label>
    <p class="muted sm" id="cvNote" style="margin:0"></p>`;
}

function wireChildVoice(root, isSim) {
  const q = s => root.querySelector(s);
  const note = () => { const n = q('#cvNote'); if (n) n.textContent = settings.lang === 'hi' && !voice.hasHindi() ? 'No Hindi voice was found on this device, so Chrome may read it in another voice. Install Google’s Hindi voice in Android text-to-speech settings.' : ''; };
  note(); setTimeout(note, 800);
  const name = q('#cvName');
  if (name) name.oninput = () => { settings.name = name.value.trim() || 'Your child'; save(); A.engine?.setProfile({ name: settings.name }); };
  root.querySelectorAll('#cvStage [data-v]').forEach(b => b.onclick = () => {
    settings.stage = b.dataset.v; save(); A.engine?.setProfile({ stage: settings.stage });
    root.querySelectorAll('#cvStage [data-v]').forEach(x => x.classList.toggle('on', x === b));
  });
  const lang = q('#cvLang'), phrase = q('#cvPhrase');
  if (lang) lang.onchange = () => { settings.lang = lang.value; save(); phrase.value = settings.lang === 'hi' ? settings.phraseHi : settings.phraseEn; note(); };
  if (phrase) phrase.oninput = () => { if (settings.lang === 'hi') settings.phraseHi = phrase.value; else settings.phraseEn = phrase.value; save(); };
  const test = q('#cvTest');
  if (test) test.onclick = () => { voice.unlock(); const text = (settings.lang === 'hi' ? settings.phraseHi : settings.phraseEn).replaceAll('{name}', isSim ? 'Aaru' : settings.name); voice.alert({ text, lang: settings.lang, rhyme: settings.rhyme, useClip: settings.useClip && !isSim }); };
  const rec = q('#cvRec');
  if (rec) rec.onclick = async () => {
    rec.disabled = true; rec.textContent = 'Recording for 3 s';
    try { const url = await voice.record(3); voice.clip = url; if (!store.set('nazar.clip', url)) toast('Saved for this session only', 'The recording was too large to keep.'); settings.useClip = true; save(); toast('Voice recorded', 'Nazar will use your recording.'); }
    catch (e) { toast('Could not record', String(e.message || e)); }
    rebuildChildVoice(root, isSim);
  };
  const play = q('#cvPlay');
  if (play) play.onclick = () => voice.playClip();
  const clip = q('#cvClip');
  if (clip) clip.onchange = () => { settings.useClip = clip.checked; save(); };
  const rhyme = q('#cvRhyme');
  if (rhyme) rhyme.onchange = () => { settings.rhyme = rhyme.checked; save(); };
}
function rebuildChildVoice(root, isSim) {
  if (root.id === 'pane-setup') renderSetup(); else buildSettings();
}

// ---------------------------------------------------------------- settings
function buildSettings() {
  const el = $('#pane-settings'), isSim = A.mode === 'sim';
  el.innerHTML = `<div class="card"><div class="card-h"><h3>${isSim ? 'Voice' : 'Child and voice'}</h3></div><div class="set-group">${childVoiceHtml(isSim)}</div></div>
  ${isSim ? `<div class="card"><div class="card-h"><h3>Simulation</h3></div><p class="muted sm">The simulated child, Aaru, is a crawler. The room has a balcony door, a stove and a water bucket, and its floor is measured with an A4 sheet.</p><div class="row"><button class="btn" id="stRestart">Restart the simulation</button><a class="btn ghost" href="#/guard">Guard a real room</a></div></div>`
    : `<div class="card"><div class="card-h"><h3>Sensing</h3></div><div class="set-group">
      <label class="toggle"><span>Sound cues<small>Running water, thuds, crying and smoke alarms. Uses the microphone; nothing is recorded.</small></span><input type="checkbox" id="stSound" ${A.sound?.on ? 'checked' : ''}></label>
      <label class="toggle"><span>Stick figures only<small>Hide the camera image on this screen too.</small></span><input type="checkbox" id="stPrivacy" ${settings.privacy ? 'checked' : ''}></label>
      <label class="field"><span>Pose model</span><select id="stModel"><option value="full" ${settings.model === 'full' ? 'selected' : ''}>High accuracy</option><option value="lite" ${settings.model === 'lite' ? 'selected' : ''}>Fast</option></select></label>
      <label class="field"><span>Camera</span><select id="stCam">${camOptions()}</select></label>
    </div></div>
    <div class="card"><div class="card-h"><h3>Room</h3></div><div class="row"><button class="btn" id="stZones">Edit hazard zones</button><button class="btn" id="stFloor">Measure the floor</button><button class="btn" id="stChild">Setup from the start</button></div></div>
    <div class="card"><div class="card-h"><h3>Data on this phone</h3></div><p class="muted sm">Settings, zones and your recorded voice stay in this browser. Events are kept in memory for this session only.</p><button class="btn danger" id="stReset">Erase everything</button></div>`}`;
  wireChildVoice(el, isSim);
  const on = (id, ev, fn) => { const x = el.querySelector('#' + id); if (x) x[ev] = fn; };
  on('stRestart', 'onclick', () => route());
  on('stSound', 'onchange', e => { if (e.target.checked) startSound(); else stopSound(); });
  on('stPrivacy', 'onchange', e => { settings.privacy = e.target.checked; save(); });
  on('stModel', 'onchange', async e => { settings.model = e.target.value; save(); A.downgraded = true; try { await A.vision?.setModel(settings.model); toast('Pose model changed', ''); } catch {} });
  on('stCam', 'onchange', e => switchCamera(e.target.value));
  on('stZones', 'onclick', () => openSetup(1));
  on('stFloor', 'onclick', () => openSetup(2));
  on('stChild', 'onclick', () => openSetup(0));
  on('stReset', 'onclick', () => {
    if (!confirm('Erase all settings, hazard zones, the floor measurement and your recorded voice from this browser?')) return;
    store.del('nazar.settings'); store.del('nazar.clip'); location.hash = '#/'; location.reload();
  });
}

// ---------------------------------------------------------------- tabs, events, insights
$$('#tabs button').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
function setTab(t) {
  A.tab = t;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  for (const p of ['live', 'events', 'insights', 'settings']) $('#pane-' + p).hidden = p !== t;
  if (t === 'events') renderEvents();
  if (t === 'insights') renderInsights();
  if (t === 'live') renderFamilyCard();
}

function evTitle(e) {
  if (e.kind === 'zone') return `${e.label}: ${e.level === 'escalate' ? 'escalated' : e.level === 'voice' ? (e.skipped ? 'phones alerted' : 'voice played') : 'notice'}`;
  if (e.kind === 'sos') return 'SOS: possible fall';
  return e.label;
}
function renderEvents() {
  const evs = A.recorder?.events || [];
  $('#evEmpty').hidden = evs.length > 0;
  $('#evList').innerHTML = evs.map(e => `<li><button class="ev" data-ev="${e.id}"><span class="lv l-${esc(e.level)}"></span><span class="bd"><b>${esc(evTitle(e))}</b><span>${new Date(e.wall).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}${e.outcome ? `, ${esc(e.outcome)}` : e.recording ? ', in progress' : ''}${e.acked ? `, ${esc(e.acked)} went` : ''}</span></span>${e.frames?.length ? '<span class="go">Replay</span>' : ''}</button></li>`).join('');
  $$('#evList [data-ev]').forEach(b => { b.onclick = () => openReplay(b.dataset.ev); });
}
function renderEventsCount() { const n = A.recorder.events.length; $('#evCount').hidden = !n; $('#evCount').textContent = String(n); }

function renderInsights() {
  if (!A.advisor) return;
  const ev = A.recorder.events.filter(e => e.kind === 'zone');
  const stopped = ev.filter(e => /Stopped|Turned back/.test(e.outcome || '')).length;
  $('#story').textContent = A.advisor.story();
  const stat = (v, l) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  $('#inStats').innerHTML = stat(ev.length, 'near misses') + stat(A.engine.stats.voicePrompts, 'voice prompts') + stat(stopped, 'stopped') + stat(fmtMin(A.engine.stats.aloneMs / 60000), 'alone');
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
  cancelAnimationFrame(rp?.raf);
  $('#replay').hidden = false;
  $('#rpTitle').textContent = evTitle(ev);
  const t0 = ev.frames[0].t, t1 = ev.frames[ev.frames.length - 1].t, dur = Math.max(500, t1 - t0);
  rp = { ev, t0, dur, pos: 0, playing: true, last: 0, raf: 0 };
  $('#rpMeta').textContent = `${new Date(ev.wall).toLocaleTimeString()}. ${ev.outcome ? ev.outcome + '. ' : ''}Stick figures only: Nazar never stores video. 0 s marks the alert.`;
  $('#rpPlay').textContent = 'Pause';
  const frameAt = tt => { const f = ev.frames; let lo = 0, hi = f.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f[mid].t <= tt) lo = mid; else hi = mid - 1; } return f[lo]; };
  const step = ts => {
    if ($('#replay').hidden) return;
    if (rp.playing && rp.last) { rp.pos += ts - rp.last; if (rp.pos > rp.dur) rp.pos = 0; }
    rp.last = ts;
    D.drawReplay($('#rpCanvas'), ev, frameAt(t0 + rp.pos), childName());
    $('#rpSeek').value = String(Math.round(rp.pos / rp.dur * 1000));
    const rel = (t0 + rp.pos - ev.t) / 1000;
    $('#rpTime').textContent = `${rel >= 0 ? '+' : ''}${rel.toFixed(1)} s`;
    rp.raf = requestAnimationFrame(step);
  };
  rp.raf = requestAnimationFrame(step);
}
$('#rpPlay').onclick = () => { if (!rp) return; rp.playing = !rp.playing; $('#rpPlay').textContent = rp.playing ? 'Pause' : 'Play'; };
$('#rpSeek').oninput = e => { if (rp) { rp.pos = (+e.target.value / 1000) * rp.dur; } };
$('#rpClose').onclick = () => { $('#replay').hidden = true; cancelAnimationFrame(rp?.raf); };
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
  if (A.mode === 'sim') { A.sim.drawRoom(ctx, vp); A.sim.drawActors(ctx, vp); }
  else if (A.videoReady && !settings.privacy) ctx.drawImage(A.video, vp.x, vp.y, vp.w, vp.h);
  else { ctx.fillStyle = '#0d1218'; ctx.fillRect(vp.x, vp.y, vp.w, vp.h); }
  const setup = A.mode === 'live' && !$('#pane-setup').hidden;
  D.drawZones(ctx, vp, A.zones, id => A.engine.state(id));
  if (A.drag) D.drawDrag(ctx, vp, A.drag, A.drawKind);
  if (setup && A.setupStep === 1 && A.proposals.length) D.drawProposals(ctx, vp, A.proposals);
  if ((setup && A.setupStep === 2) || A.mode === 'sim') D.drawCalib(ctx, vp, setup ? A.calib : [], A.floor);
  if (!setup) D.drawFloorAids(ctx, vp, A.floor, A.snap);
  if (A.snap) D.drawPeople(ctx, vp, A.tracker.tracks, childName());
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
  if (!p || A.mode !== 'live') return;
  if (!$('#pane-setup').hidden) {
    if (A.setupStep === 1 && A.drawKind) { A.drag = { x0: p.u, y0: p.v, x1: p.u, y1: p.v }; canvas.setPointerCapture(e.pointerId); }
    else if (A.setupStep === 2) { A.calibMsg = null; A.calib.push(p); if (A.calib.length === 4) finishCalib(); renderSetup(); }
    return;
  }
  const t = A.tracker.hit(p.u, p.v);
  if (t && A.tracker.markChild(t.id)) toast(`Marked as ${childName()}`, 'Nazar will follow this person as the child.');
});
canvas.addEventListener('pointermove', e => { if (A.drag) { const p = toNorm(e, true); A.drag.x1 = p.u; A.drag.y1 = p.v; } });
canvas.addEventListener('pointerup', () => {
  if (!A.drag) return;
  const r = A.drag; A.drag = null;
  const z = { id: 'z' + Date.now().toString(36), kind: A.drawKind, x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) };
  if (z.x1 - z.x0 > 0.02 && z.y1 - z.y0 > 0.02) addZone(z);
});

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
function toast(title, body = '', level = '') {
  if ($('#monitor').hidden) return;
  const box = $('#toasts'), el = document.createElement('div');
  el.className = 'toast' + (level ? ' l-' + level : '');
  el.innerHTML = `<b>${esc(title)}</b>${body ? esc(body) : ''}`;
  box.prepend(el);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => el.remove(), 4500);
}
function gate(title, text, buttons = [], busy = false) {
  $('#gate').hidden = false;
  $('#gateTitle').textContent = title; $('#gateText').textContent = text; $('#gateProg').hidden = !busy;
  const box = $('#gateBtns'); box.innerHTML = '';
  for (const b of buttons) { const el = document.createElement('button'); el.className = 'btn' + (b.primary ? ' primary' : ''); el.textContent = b.label; el.onclick = b.on; box.appendChild(el); }
}

function ui() {
  const snap = A.snap, g = A.governor;
  setStatus(snap?.status || { level: 'idle', title: A.mode === 'sim' ? 'Watching' : 'Starting', detail: A.mode === 'sim' ? 'The room is empty.' : '' });
  const tierText = { hazard: 'near a hazard', present: 'people in view', idle: 'room empty' }[g.tier];
  const chip = $('#chipFps');
  chip.textContent = `${g.fps} fps, ${tierText}`;
  chip.className = 'chip t-' + g.tier;
  const b = g.battery;
  if (b) { $('#chipBattery').hidden = false; $('#chipBattery').textContent = `Battery ${Math.round(b.level * 100)}%${b.charging ? ', charging' : ''}`; }
  $('#chipSound').hidden = !A.sound?.on;
  const n = A.host?.count || 0;
  $('#chipFamily').hidden = !n; $('#chipFamily').textContent = `${n} family ${n === 1 ? 'phone' : 'phones'}`;
  if (A.tab === 'live' && $('#pane-setup').hidden) renderLive();
  if (A.recorder.version !== A.evVersion) {
    A.evVersion = A.recorder.version; renderEventsCount();
    if (A.tab === 'events') renderEvents();
    if (A.tab === 'insights') renderInsights();
  }
  updateHint();
}

function updateHint() {
  const h = $('#hint');
  let text = '';
  if (A.mode === 'live') {
    if (!$('#pane-setup').hidden) {
      if (A.setupStep === 1) text = A.drawKind ? `Drag a box over the ${HAZARDS[A.drawKind].label.toLowerCase()}` : 'Pick a hazard type, then drag on the view';
      else if (A.setupStep === 2 && !(A.floor.mode === 'sheet' && !A.calib.length)) text = `Tap corner ${Math.min(4, A.calib.length + 1)} of the A4 sheet`;
    } else if (A.snap && A.snap.people && !A.snap.child) text = 'Tap your child on the view to mark them';
  }
  h.hidden = !text;
  if (text && h.textContent !== text) h.textContent = text;
}

function renderLive() {
  const snap = A.snap, eng = A.engine, name = childName(), now = clockNow();
  const c = snap?.child;
  const near = snap && isFinite(snap.nearD) ? (snap.nearD <= CFG.reach.adultReachM ? `adult ${snap.nearD.toFixed(1)} m away` : `nearest adult ${snap.nearD.toFixed(1)} m`) : 'no adult nearby';
  $('#who').innerHTML = c
    ? `<span class="avatar">${esc(name[0] || '?')}</span><div><div class="nm">${esc(name)}</div><div class="meta">${esc(STAGES[eng.profile.stage])}${snap.reaching ? ', reaching up' : ''}, ${c.speed > 0.08 ? `moving ${c.speed.toFixed(2)} m/s` : 'still'}, ${near}</div></div>`
    : `<span class="avatar" style="opacity:.4">?</span><div><div class="nm">No child in view</div><div class="meta">${snap?.people ? (A.mode === 'live' ? 'Tap a person on the view to mark the child.' : 'Waiting.') : 'Waiting for someone to come into view.'}</div></div>`;
  const top = snap?.top, lvl = snap?.status.level || 'idle';
  const pill = $('#riskState');
  const pillLvl = ['sos', 'escalate', 'voice', 'notice', 'calm'].includes(lvl) ? lvl : 'watch';
  pill.className = 'pill l-' + pillLvl;
  pill.textContent = { sos: 'SOS', escalate: 'Escalate', voice: 'Voice', notice: 'Notice', calm: 'Silent', watch: 'Watch' }[pillLvl];
  let body = '';
  if (!A.zones.length) body = '<p class="facts">Add hazard zones to start.</p>';
  else if (top) {
    const s = top.s;
    const fac = (k, v, t) => `<div class="fac" title="${t}"><span>${k}<b>${v.toFixed(2)}</b></span><div class="bar"><i style="width:${Math.round(Math.min(1, v) * 100)}%"></i></div></div>`;
    let facts = 'No child in view, so every hazard is quiet.';
    if (c) {
      const parts = [];
      if (isFinite(s.dFloor)) parts.push(`${s.dFloor.toFixed(1)} m from its edge`);
      parts.push(s.vToward > 0.05 ? `closing at ${s.vToward.toFixed(2)} m/s` : 'not approaching');
      if (s.eta === 0) parts.push('within reach now');
      else if (isFinite(s.eta)) parts.push(`could reach it in ${s.eta.toFixed(1)} s`);
      facts = `${parts.join(', ')}. ${s.supervised ? (s.supReason === 'reach' ? 'An adult is within reach.' : 'An adult can get there first.') : 'No adult can step in.'}`;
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
  $('#mapMode').textContent = A.floor.mode === 'sheet' ? 'Measured with an A4 sheet' : A.floor.mode === 'assumed' ? 'Estimated' : '';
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

// ---------------------------------------------------------------- leaving
function leaveMonitor() {
  A.running = false; cancelAnimationFrame(A.raf);
  stopCamera();
  A.sound?.stop();
  A.host?.stop(); A.host = null;
  try { A.wake?.release(); } catch {}
  A.wake = null;
  try { speechSynthesis.cancel(); } catch {}
  $('#replay').hidden = true; cancelAnimationFrame(rp?.raf);
  A.mode = null; A.snap = null;
}

// ---------------------------------------------------------------- family phone (receiving side)
let FC = null, fam = null;
function openFamily(code) {
  document.title = 'Nazar: family phone';
  $('#famJoin').hidden = false; $('#famLive').hidden = true; $('#famAlert').hidden = true; $('#famErr').textContent = '';
  $('#famCode').value = cleanCode(code); $('#famName').value = settings.famName || '';
  famConnState('idle');
}
function leaveFamily() {
  FC?.close(); FC = null;
  if (fam) { cancelAnimationFrame(fam.raf); clearTimeout(fam.slow); }
  fam = null;
  $('#famAlert').hidden = true;
}
function famConnState(s) {
  const t = { idle: 'Not connected', connecting: 'Connecting', open: 'Connected', missing: 'Guardian not found, retrying', closed: 'Reconnecting', error: 'Connection problem' }[s] || s;
  $('#famConn').textContent = t;
  $('#famConn').className = 'chip' + (s === 'open' ? ' on' : '');
  if (!fam) return;
  if (s === 'open') {
    fam.opened = true; clearTimeout(fam.slow);
    if (!fam.frame) { $('#famStTitle').textContent = 'Connected'; $('#famStDetail').textContent = 'Waiting for the guardian.'; }
  } else if (s === 'missing') {
    $('#famStTitle').textContent = 'Guardian not found';
    $('#famStDetail').textContent = 'Check the code, and keep Nazar open with “Pair a phone” on the guardian.';
  }
}
$('#famConnect').onclick = async () => {
  const code = cleanCode($('#famCode').value), name = ($('#famName').value || '').trim() || 'Family';
  if (code.length !== 6) { $('#famErr').textContent = 'The code has six letters and numbers.'; return; }
  settings.famName = name; save(); voice.unlock();
  $('#famErr').textContent = ''; $('#famConnect').disabled = true; famConnState('connecting');
  leaveFamily();
  FC = new FamilyClient();
  fam = { name, frame: null, active: null, alerts: [], raf: 0 };
  try {
    await FC.connect(code, name, { onStatus: famConnState, onMessage: famMessage });
    $('#famJoin').hidden = true; $('#famLive').hidden = false;
    $('#famAlerts').innerHTML = '<li class="l-info">Alerts from the guardian appear here.</li>';
    const f = fam;
    f.slow = setTimeout(() => {
      if (fam !== f || f.opened) return;
      $('#famStTitle').textContent = 'Still connecting';
      $('#famStDetail').textContent = 'Phones link directly to each other. Put both on the same Wi-Fi and keep Nazar open on the guardian.';
    }, 15000);
    famLoop();
  } catch (e) {
    $('#famErr').textContent = `Could not connect: ${e.message || e.type || e}`;
    famConnState('idle');
  }
  $('#famConnect').disabled = false;
};
function famMessage(m) {
  if (!fam) return;
  if (m.type === 'frame') {
    fam.frame = m;
    const st = m.st || {};
    $('#famStatus').className = 'status big lvl-' + (st.level || 'idle');
    $('#famStTitle').textContent = st.title || 'Watching'; $('#famStDetail').textContent = st.detail || '';
  } else if (m.type === 'hello') {
    famAdd({ level: 'info', title: `Linked to ${m.child}’s guardian`, at: Date.now() });
  } else if (m.type === 'alert') {
    if (m.level === 'clear') { if (fam.active && fam.active.eventId === m.eventId) famHide(); return; }
    famAdd(m);
    if (m.level === 'ack') { if (fam.active) famHide(); return; }
    if (['notice', 'voice', 'escalate', 'sos'].includes(m.level)) {
      fam.active = m;
      const el = $('#famAlert');
      el.hidden = false; el.className = 'fam-alert l-' + m.level;
      $('#faTitle').textContent = m.title; $('#faBody').textContent = m.body || '';
      voice.chime(m.level === 'notice' ? 'notice' : m.level === 'voice' ? 'voice' : 'sos');
      voice.vibrate(m.level === 'notice' ? [150] : m.level === 'voice' ? [300, 120, 300, 120, 300] : [800, 200, 800, 200, 800]);
    }
  }
}
function famAdd(m) {
  fam.alerts.unshift(m); fam.alerts = fam.alerts.slice(0, 15);
  $('#famAlerts').innerHTML = fam.alerts.map(a => `<li class="l-${esc(a.level)}"><span class="t">${new Date(a.at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span><b>${esc(a.title)}</b>${a.body ? esc(a.body) : ''}</li>`).join('');
}
function famHide() { $('#famAlert').hidden = true; if (fam) fam.active = null; }
$('#faGo').onclick = () => {
  if (!fam) return;
  FC?.send({ type: 'ack', by: fam.name, eventId: fam.active?.eventId });
  famAdd({ level: 'ack', title: 'You are going', body: 'The other phones were told.', at: Date.now() });
  famHide();
};
$('#faDismiss').onclick = famHide;
function famLoop() {
  const cv = $('#famView');
  const step = () => {
    if (!fam) return;
    fam.raf = requestAnimationFrame(step);
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#0b0f14'; c.fillRect(0, 0, W, H);
    const f = fam.frame;
    if (!f) { c.fillStyle = '#8592a0'; c.font = '14px Inter, system-ui, sans-serif'; c.fillText('Waiting for the guardian…', 14, 26); return; }
    const vp = D.viewport(W, H, f.a || 16 / 9);
    c.fillStyle = '#10161d'; c.fillRect(vp.x, vp.y, vp.w, vp.h);
    D.drawZones(c, vp, f.zs, id => ({ state: f.zs.find(z => z.id === id)?.s || 'watch', eta: Infinity }), { small: true });
    for (const p of f.people) {
      const col = p.r === 'c' ? D.COLORS.child : D.COLORS.adult, pts = [];
      for (let i = 0; i < FAMILY_JOINTS.length; i++) pts.push({ x: p.p[2 * i], y: p.p[2 * i + 1], ok: p.p[2 * i] >= 0 });
      c.strokeStyle = col; c.lineWidth = 3; c.lineCap = 'round';
      for (const [a, b] of FAMILY_BONES) {
        if (!pts[a].ok || !pts[b].ok) continue;
        c.beginPath(); c.moveTo(vp.x + pts[a].x * vp.w, vp.y + pts[a].y * vp.h); c.lineTo(vp.x + pts[b].x * vp.w, vp.y + pts[b].y * vp.h); c.stroke();
      }
      if (pts[0].ok) { c.beginPath(); c.arc(vp.x + pts[0].x * vp.w, vp.y + pts[0].y * vp.h, 6, 0, Math.PI * 2); c.stroke(); }
    }
  };
  step();
}

route();
