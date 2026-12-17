// Lab: checks that a phone can run Nazar. Sensors, cameras, model speed, sound labels, the crawl counter and the
// family link, with one button that copies every result as Markdown for the test log.
// The camera image stays on this phone; only the family link and relay tests send anything (test messages).
import { Sensors, horizon } from '../sensors.js';
import { visionFiles, createTask, MODELS } from '../vision.js';
import { SoundCues } from '../sound.js';
import { FamilyHost, FamilyClient, cleanCode, newCode } from '../family.js';
import { Relay, sha256Hex, toB64url } from '../relay.js';
import { BONES } from '../config.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const RUNS = 50, HFOV_GUESS = 70;
const BENCH = [
  { key: 'poseLite', label: 'Pose, lite' },
  { key: 'poseFull', label: 'Pose, full' },
  { key: 'detector', label: 'Object detector' },
  { key: 'embedder', label: 'Image embedder' },
  { key: 'magicTouch', label: 'MagicTouch outline' },
];

let L = null;

function fresh() {
  return {
    root: null, alive: true, raf: 0, me: newCode(),
    device: {}, webgpu: null,
    sensors: null, sensOk: null, readings: [],
    stream: null, video: null, canvas: null, cams: [], camId: '', camLabel: '', fps: 0, frames: 0, fpsT0: 0,
    bench: {}, busy: false, test: null, magic: null, mask: null,
    sound: null, top: [], heard: new Map(), cues: [],
    counter: { on: false, kind: 'lite', task: null, ts: 0, frames: 0, hit: 0, t0: 0, ms: 0, last: 0, people: [] },
    p2p: { host: null, client: null, code: '', status: '', connectMs: null, rtts: [] },
    relay: { r: null, code: '', status: 'off', loop: [], round: [], got: 0, pending: new Map(), note: '' },
  };
}

// ---------------------------------------------------------------- mount and unmount

export function mountLab(root) {
  unmountLab();
  L = fresh();
  L.root = root;
  document.title = 'Nazar: lab';
  root.innerHTML = template();
  L.video = root.querySelector('#lbVideo');
  L.canvas = root.querySelector('#lbOverlay');
  wire();
  deviceInfo().then(render);
  render();
  loop();
}

export function unmountLab() {
  if (!L) return;
  L.alive = false;
  cancelAnimationFrame(L.raf);
  stopCamera();
  try { L.sensors?.stop(); } catch {}
  try { L.sound?.stop(); } catch {}
  try { L.counter.task?.close(); } catch {}
  try { L.magic?.task.close(); } catch {}
  stopP2P();
  try { L.relay.r?.stop(); } catch {}
  L.root.innerHTML = '';
  L = null;
}

function template() {
  const benchBtns = BENCH.map(b => `<button class="btn sm" data-bench="${b.key}">${b.label}</button>`).join('');
  return `
  <header class="mon-head">
    <button class="icon-btn" id="lbBack" aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
    <div class="mon-title"><span class="logo sm" aria-hidden="true"></span><b>Nazar</b><span class="mode">Lab</span></div>
    <div class="chips"><button class="btn primary sm" id="lbCopy">Copy results</button></div>
  </header>
  <div class="lab"><div class="lab-in">
    <p class="t2 lab-lead">Checks that this phone can run Nazar. The camera image stays on this phone. Run each part, then copy the results into the test log.</p>

    <section class="panel"><div class="micro">Device</div><dl class="kv" id="lbDev"></dl></section>

    <section class="panel">
      <div class="micro">Camera</div>
      <div class="row"><button class="btn" id="lbCam">Start camera</button><select class="inp sel" id="lbCamSel" hidden aria-label="Camera"></select></div>
      <div class="lab-stage" id="lbStage" hidden><video id="lbVideo" playsinline muted autoplay></video><canvas id="lbOverlay"></canvas></div>
      <p class="sm t2" id="lbCamInfo"></p>
    </section>

    <section class="panel">
      <div class="micro">Tilt and roll</div>
      <div class="row"><button class="btn" id="lbSens">Start sensors</button></div>
      <div class="stats" id="lbSensStats" hidden></div>
      <p class="sm t2" id="lbSensNote"></p>
      <div class="row" id="lbReadBtns" hidden>
        <button class="btn sm" data-read="Flat on a table">Save: flat</button>
        <button class="btn sm" data-read="Upright">Save: upright</button>
        <button class="btn sm" data-read="Tilted back 30°">Save: tilted back 30°</button>
      </div>
      <div id="lbReadings"></div>
    </section>

    <section class="panel">
      <div class="micro">Models</div>
      <p class="sm t2" id="lbGpu"></p>
      <div class="row">${benchBtns}<button class="btn sm" id="lbBenchAll">Run all</button></div>
      <p class="sm t2" id="lbBenchNote">Each model runs ${RUNS} times on the camera frame (a test picture if the camera is off). With the camera on, tap an object in the view to outline it with MagicTouch.</p>
      <div id="lbBench"></div>
    </section>

    <section class="panel">
      <div class="micro">Sound</div>
      <div class="row"><button class="btn" id="lbSound">Start listening</button></div>
      <ol class="bars3" id="lbTop"></ol>
      <div id="lbHeard"></div>
    </section>

    <section class="panel">
      <div class="micro">Person counter</div>
      <p class="sm t2">For the crawl test: someone crawls across the room for a minute, then walks. The counter shows how many camera frames found a person.</p>
      <div class="row">
        <div class="seg" id="lbCountKind" role="group" aria-label="Pose model"><button data-k="lite" class="on">Lite</button><button data-k="full">Full</button></div>
        <button class="btn" id="lbCount">Start counting</button><button class="btn ghost" id="lbCountReset">Reset</button>
      </div>
      <div class="stats" id="lbCountStats"></div>
    </section>

    <section class="panel">
      <div class="micro">Family link</div>
      <p class="sm t2">Phone A shows a code, phone B types it. Then each phone measures the time for a message to go there and back.</p>
      <div class="row">
        <button class="btn" id="lbHost">Show a code</button>
        <input class="inp" id="lbJoinCode" maxlength="6" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="code" aria-label="Code from the other phone">
        <button class="btn" id="lbJoin">Join</button>
      </div>
      <div id="lbP2p"></div>
      <div class="micro lab-sub">Relay</div>
      <p class="sm t2">Both phones use the same code. Listen on both, then send from one. A single phone also works: it times its own message coming back.</p>
      <div class="row">
        <input class="inp" id="lbRelayCode" maxlength="6" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="code" aria-label="Relay code">
        <button class="btn" id="lbRelayListen">Listen</button>
        <button class="btn" id="lbRelaySend" disabled>Send a test</button>
      </div>
      <div id="lbRelay"></div>
    </section>

    <section class="panel"><div class="micro">Results</div><pre id="lbMd"></pre></section>
  </div></div>`;
}

function wire() {
  const $ = s => L.root.querySelector(s);
  $('#lbBack').onclick = () => { location.hash = '#/'; };
  $('#lbCopy').onclick = copyResults;
  $('#lbCam').onclick = () => startCamera().catch(e => note('#lbCamInfo', `Camera: ${e.message || e}`));
  $('#lbCamSel').onchange = e => startCamera(e.target.value).catch(err => note('#lbCamInfo', `Camera: ${err.message || err}`));
  $('#lbSens').onclick = startSensors;
  L.root.querySelectorAll('[data-read]').forEach(b => { b.onclick = () => saveReading(b.dataset.read); });
  L.root.querySelectorAll('[data-bench]').forEach(b => { b.onclick = () => runBench([b.dataset.bench]); });
  $('#lbBenchAll').onclick = () => runBench(BENCH.map(b => b.key));
  $('#lbSound').onclick = toggleSound;
  L.root.querySelectorAll('#lbCountKind button').forEach(b => { b.onclick = () => setCountKind(b.dataset.k); });
  $('#lbCount').onclick = toggleCounter;
  $('#lbCountReset').onclick = () => { Object.assign(L.counter, { frames: 0, hit: 0, t0: performance.now() }); render(); };
  $('#lbHost').onclick = hostP2P;
  $('#lbJoin').onclick = () => joinP2P(cleanCode($('#lbJoinCode').value));
  $('#lbRelayListen').onclick = listenRelay;
  $('#lbRelaySend').onclick = sendRelay;
  L.canvas.addEventListener('pointerdown', tapOutline);
}

function note(sel, text) { const el = L?.root.querySelector(sel); if (el) el.textContent = text; }

// ---------------------------------------------------------------- device

async function deviceInfo() {
  const ua = navigator.userAgent;
  const d = {
    android: (ua.match(/Android ([\d.]+)/) || [])[1] || '',
    chrome: (ua.match(/Chrome\/(\d+)/) || [])[1] || '',
    model: '',
    screen: `${screen.width} x ${screen.height}`,
    dpr: Math.round(devicePixelRatio * 100) / 100,
    cores: navigator.hardwareConcurrency || '',
    memGB: navigator.deviceMemory || '',
    secure: isSecureContext,
  };
  try { d.model = (await navigator.userAgentData?.getHighEntropyValues?.(['model']))?.model || ''; } catch {}
  let gpu = { ok: false, info: '' };
  try {
    const ad = await navigator.gpu?.requestAdapter();
    if (ad) gpu = { ok: true, info: [ad.info?.vendor, ad.info?.architecture].filter(Boolean).join(' ') };
  } catch {}
  if (!L) return;
  L.device = d; L.webgpu = gpu;
}

// ---------------------------------------------------------------- camera

async function startCamera(deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('not available here. Open the page over HTTPS in Chrome.');
  stopCamera();
  const video = { width: { ideal: 1280 }, height: { ideal: 720 } };
  if (deviceId) video.deviceId = { exact: deviceId }; else video.facingMode = { ideal: 'environment' };
  L.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  L.video.srcObject = L.stream;
  await L.video.play().catch(() => {});
  const track = L.stream.getVideoTracks()[0], st = track.getSettings();
  L.camId = st.deviceId || ''; L.camLabel = track.label || '';
  const devs = await navigator.mediaDevices.enumerateDevices();
  L.cams = devs.filter(x => x.kind === 'videoinput').map((x, i) => ({ id: x.deviceId, label: x.label || `Camera ${i + 1}` }));
  const sel = L.root.querySelector('#lbCamSel');
  sel.innerHTML = L.cams.map(c => `<option value="${esc(c.id)}" ${c.id === L.camId ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  sel.hidden = L.cams.length < 2;
  L.root.querySelector('#lbStage').hidden = false;
  L.root.querySelector('#lbCam').textContent = 'Restart camera';
  L.frames = 0; L.fpsT0 = performance.now();
  const count = () => { if (!L?.stream) return; L.frames++; L.video.requestVideoFrameCallback?.(count); };
  L.video.requestVideoFrameCallback?.(count);
  render();
}

function stopCamera() {
  try { L?.stream?.getTracks().forEach(t => t.stop()); } catch {}
  if (L) { L.stream = null; L.fps = 0; }
}

const camReady = () => L.stream && L.video.readyState >= 2 && L.video.videoWidth > 0;

// ---------------------------------------------------------------- sensors

async function startSensors() {
  if (L.sensors) return;
  L.sensors = new Sensors();
  await L.sensors.start();
  note('#lbSensNote', 'Waiting for motion data...');
  L.sensOk = await L.sensors.waitForData(2000);
  if (!L) return;
  L.root.querySelector('#lbSens').hidden = true;
  if (!L.sensOk) {
    note('#lbSensNote', 'No motion sensor data on this device. Walk calibration needs it; the A4 sheet works without it.');
  } else {
    L.root.querySelector('#lbSensStats').hidden = false;
    L.root.querySelector('#lbReadBtns').hidden = false;
    note('#lbSensNote', `With the camera on, the line across the view marks the phone's own height on the far wall (a ${HFOV_GUESS}° lens is assumed). Tilt the phone down: the line must go up. Turn it clockwise: the line must stay level with the room, turning anticlockwise on screen.`);
  }
  L.sensors.keepAwake();
  render();
}

function saveReading(label) {
  const p = L.sensors?.pose(1000);
  if (!p) return;
  L.readings.push({ label, tilt: p.tiltDeg, roll: p.rollDeg, spread: p.spreadDeg, up: p.up, angle: p.angle });
  render();
}

// ---------------------------------------------------------------- benchmarks

let testPic = null;
function frameSource() {
  if (camReady()) return { src: L.video, what: `camera ${L.video.videoWidth} x ${L.video.videoHeight}` };
  if (!testPic) {
    testPic = document.createElement('canvas'); testPic.width = 640; testPic.height = 480;
    const g = testPic.getContext('2d');
    g.fillStyle = '#5a5d63'; g.fillRect(0, 0, 640, 480);
    for (let i = 0; i < 30; i++) { g.fillStyle = `hsl(${i * 37}, 35%, ${30 + (i % 5) * 10}%)`; g.fillRect((i * 97) % 600, (i * 53) % 440, 40 + (i % 4) * 20, 30 + (i % 3) * 25); }
  }
  return { src: testPic, what: 'test picture 640 x 480' };
}

function stats(ms) {
  const a = [...ms].sort((x, y) => x - y), n = a.length;
  const med = n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  return { med, p95: a[Math.min(n - 1, Math.ceil(0.95 * n) - 1)] };
}

async function makeTask(key, delegate) {
  const { lib, fs } = await visionFiles();
  const base = { modelAssetPath: MODELS[key] };
  const opts = {
    poseLite: [lib.PoseLandmarker, { runningMode: 'VIDEO', numPoses: 4 }],
    poseFull: [lib.PoseLandmarker, { runningMode: 'VIDEO', numPoses: 4 }],
    detector: [lib.ObjectDetector, { runningMode: 'VIDEO', maxResults: 10, scoreThreshold: 0.3 }],
    embedder: [lib.ImageEmbedder, { runningMode: 'IMAGE', l2Normalize: true }],
    magicTouch: [lib.InteractiveSegmenter, { outputCategoryMask: true, outputConfidenceMasks: false }],
  }[key];
  if (delegate) return { task: await opts[0].createFromOptions(fs, { baseOptions: { ...base, delegate }, ...opts[1] }), delegate };
  return createTask(opts[0], fs, base, opts[1]);
}

function runner(key, task, src) {
  let ts = Math.round(performance.now());
  if (key === 'poseLite' || key === 'poseFull' || key === 'detector') return () => { ts += 33; task.detectForVideo(src, ts); };
  if (key === 'embedder') return () => task.embed(src);
  return () => new Promise((res, rej) => {
    try { task.segment(src, { keypoint: { x: 0.5, y: 0.5 } }, () => res()); } catch (e) { rej(e); }
  });
}

async function benchOne(key) {
  const row = L.bench[key] = { status: 'Loading', delegate: '', loadMs: null, med: null, p95: null, runs: 0, input: '' };
  render();
  const t0 = performance.now();
  let made = await makeTask(key);
  row.loadMs = performance.now() - t0; row.delegate = made.delegate;
  const { src, what } = frameSource();
  row.input = what;
  let run = runner(key, made.task, src);
  try { for (let i = 0; i < 3; i++) await run(); }
  catch (e) {
    if (made.delegate !== 'GPU') throw e;
    try { made.task.close(); } catch {}
    made = await makeTask(key, 'CPU'); row.delegate = 'CPU (GPU failed)';
    run = runner(key, made.task, src);
    for (let i = 0; i < 3; i++) await run();
  }
  const ms = [];
  for (let i = 0; i < RUNS && L?.alive; i++) {
    const t = performance.now();
    await run();
    ms.push(performance.now() - t);
    if (i % 5 === 4) { row.status = `${i + 1} of ${RUNS}`; render(); await sleep(0); }
  }
  Object.assign(row, stats(ms), { runs: ms.length, status: 'Done' });
  if (key === 'magicTouch') { try { L.magic?.task.close(); } catch {} L.magic = made; }
  else { try { made.task.close(); } catch {} }
}

async function runBench(keys) {
  if (L.busy) return;
  L.busy = true; render();
  for (const key of keys) {
    if (!L?.alive) break;
    try { await benchOne(key); }
    catch (e) { if (L) L.bench[key] = { ...(L.bench[key] || {}), status: `Failed: ${e.message || e}` }; }
    render();
    await sleep(50);
  }
  if (L) { L.busy = false; render(); }
}

// MagicTouch on a tap: outline the object under the finger and time it.
async function tapOutline(e) {
  if (!camReady() || L.busy) return;
  const r = L.canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  try {
    if (!L.magic) { note('#lbBenchNote', 'Loading MagicTouch...'); L.magic = await makeTask('magicTouch'); }
    const t = performance.now();
    await new Promise((res, rej) => {
      try {
        L.magic.task.segment(L.video, { keypoint: { x, y } }, result => {
          const m = result.categoryMask;
          if (m) {
            const w = m.width, h = m.height, data = m.getAsUint8Array();
            const at = data[Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w))];
            let area = 0;
            const img = new ImageData(w, h);
            for (let i = 0; i < data.length; i++) if (data[i] === at) { area++; img.data[i * 4] = 236; img.data[i * 4 + 1] = 238; img.data[i * 4 + 2] = 240; img.data[i * 4 + 3] = 110; }
            const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(img, 0, 0);
            L.mask = { canvas: c, x, y, ms: performance.now() - t, frac: area / data.length, at: Date.now() };
          }
          res();
        });
      } catch (err) { rej(err); }
    });
    note('#lbBenchNote', `MagicTouch outlined ${num(L.mask.frac * 100, 1)} % of the frame in ${num(L.mask.ms)} ms (${L.magic.delegate}). Tap another object, or run the benchmarks.`);
    render();
  } catch (err) { note('#lbBenchNote', `MagicTouch failed: ${err.message || err}`); }
}

// ---------------------------------------------------------------- sound

async function toggleSound() {
  const btn = L.root.querySelector('#lbSound');
  if (L.sound?.on) { L.sound.stop(); btn.textContent = 'Start listening'; render(); return; }
  btn.disabled = true; btn.textContent = 'Loading the sound model...';
  try {
    L.sound = L.sound || new SoundCues();
    await L.sound.start(
      (group, label, score) => { L.cues.unshift({ group, label, score, at: new Date() }); L.cues.length = Math.min(L.cues.length, 20); },
      cats => {
        if (!L) return;
        L.top = cats.slice(0, 3);
        cats.forEach((c, i) => {
          const h = L.heard.get(c.categoryName) || { best: 0, top1: 0 };
          h.best = Math.max(h.best, c.score);
          if (i === 0 && c.score >= 0.2) h.top1++;
          L.heard.set(c.categoryName, h);
        });
        renderSound();
      });
    btn.textContent = 'Stop listening';
  } catch (e) { btn.textContent = 'Start listening'; note('#lbHeard', `Microphone: ${e.message || e}`); }
  btn.disabled = false;
}

function renderSound() {
  const top = L.root.querySelector('#lbTop');
  top.innerHTML = L.top.map(c => `<li><span>${esc(c.categoryName)}</span><span class="num">${num(c.score * 100)} %</span><span class="b"><i style="width:${Math.round(c.score * 100)}%"></i></span></li>`).join('');
  const rows = [...L.heard.entries()].sort((a, b) => b[1].best - a[1].best).slice(0, 15);
  const cues = L.cues.slice(0, 5).map(c => `<li>${esc(c.group)}: ${esc(c.label)}, ${num(c.score * 100)} %</li>`).join('');
  L.root.querySelector('#lbHeard').innerHTML = rows.length ? `
    <table class="tbl"><thead><tr><th>Heard so far</th><th class="n">Best</th><th class="n">Times on top</th></tr></thead>
    <tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${num(v.best * 100)} %</td><td class="n">${v.top1}</td></tr>`).join('')}</tbody></table>
    ${cues ? `<div class="micro lab-sub">Cues Nazar would act on</div><ul class="plain">${cues}</ul>` : ''}` : '';
}

// ---------------------------------------------------------------- person counter

function setCountKind(k) {
  if (L.counter.kind === k) return;
  L.counter.kind = k;
  L.root.querySelectorAll('#lbCountKind button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  try { L.counter.task?.close(); } catch {}
  Object.assign(L.counter, { task: null, frames: 0, hit: 0, t0: performance.now() });
  render();
}

async function toggleCounter() {
  const c = L.counter, btn = L.root.querySelector('#lbCount');
  if (c.on) { c.on = false; btn.textContent = 'Start counting'; render(); return; }
  if (!camReady()) { await startCamera().catch(e => note('#lbCamInfo', `Camera: ${e.message || e}`)); if (!camReady()) return; }
  btn.disabled = true; btn.textContent = 'Loading...';
  try {
    if (!c.task) { const m = await makeTask(c.kind === 'full' ? 'poseFull' : 'poseLite'); c.task = m.task; c.delegate = m.delegate; c.ts = Math.round(performance.now()); }
    if (!c.frames) c.t0 = performance.now();
    c.on = true; btn.textContent = 'Stop counting';
  } catch (e) { btn.textContent = 'Start counting'; note('#lbCamInfo', `Pose model: ${e.message || e}`); }
  btn.disabled = false;
  render();
}

function countFrame(now) {
  const c = L.counter;
  if (!c.on || !c.task || !camReady() || now - c.last < 100) return;
  c.last = now;
  c.ts = Math.max(c.ts + 1, Math.round(now));
  const t = performance.now();
  let r;
  try { r = c.task.detectForVideo(L.video, c.ts); } catch { return; }
  c.ms = c.ms ? c.ms * 0.9 + (performance.now() - t) * 0.1 : performance.now() - t;
  c.people = r.landmarks || [];
  c.frames++;
  if (c.people.length) c.hit++;
}

// ---------------------------------------------------------------- family link (P2P)

function stopP2P() {
  try { L?.p2p.host?.stop(); } catch {}
  try { L?.p2p.client?.close(); } catch {}
  if (L) Object.assign(L.p2p, { host: null, client: null, status: '', connectMs: null, rtts: [] });
}

function onP2P(m, send) {
  if (!L || !m) return;
  if (m.type === 'ping') send({ type: 'pong', id: m.id, t: m.t });
  else if (m.type === 'pong' && Number.isFinite(m.t)) { L.p2p.rtts.push(performance.now() - m.t); render(); }
}

function pings(send) {
  let i = 0;
  const tick = () => { if (!L?.alive || i >= 10) return; send({ type: 'ping', id: i++, t: performance.now() }); setTimeout(tick, 500); };
  setTimeout(tick, 300);
}

async function hostP2P() {
  stopP2P();
  const p = L.p2p, host = new FamilyHost();
  p.host = host; p.status = 'Getting a code...'; render();
  try {
    p.code = await host.start({
      onJoin: e => { p.status = `Connected to ${e.name}. Measuring...`; render(); pings(m => host.send(m)); },
      onMessage: m => onP2P(m, msg => host.send(msg)),
      onLeave: () => { p.status = 'The other phone left.'; render(); },
      onError: err => { p.status = `Error: ${err.type || err.message || err}`; render(); },
    });
    p.status = 'Type this code on the other phone.';
    L.root.querySelector('#lbRelayCode').value ||= p.code;
  } catch (e) { p.status = `Could not get a code: ${e.type || e.message || e}`; }
  render();
}

async function joinP2P(code) {
  if (code.length !== 6) { L.p2p.status = 'Type the 6-character code from the other phone.'; render(); return; }
  stopP2P();
  const p = L.p2p, client = new FamilyClient(), t0 = performance.now();
  p.client = client; p.code = code; p.status = 'Connecting...'; render();
  L.root.querySelector('#lbRelayCode').value ||= code;
  try {
    await client.connect(code, 'Lab phone', {
      onStatus: s => {
        if (s === 'open' && p.connectMs == null) { p.connectMs = performance.now() - t0; pings(m => client.send(m)); }
        p.status = { open: 'Connected. Measuring...', connecting: 'Connecting...', missing: 'No phone with that code yet. Retrying...', closed: 'Connection closed. Retrying...', error: 'Connection error.' }[s] || s;
        render();
      },
      onMessage: m => onP2P(m, msg => client.send(msg)),
    });
  } catch (e) { p.status = `Could not connect: ${e.type || e.message || e}`; render(); }
}

// ---------------------------------------------------------------- relay

// The lab derives a test key from the code so two phones only need to share 6 characters.
// The real pairing puts a random key in the QR code instead.
async function labKey(code) { return toB64url(new Uint8Array((await sha256Hex('nazar-lab:' + code)).match(/../g).slice(0, 16).map(h => parseInt(h, 16)))); }

async function listenRelay() {
  const code = cleanCode(L.root.querySelector('#lbRelayCode').value) || newCode();
  L.root.querySelector('#lbRelayCode').value = code;
  const R = L.relay;
  try { R.r?.stop(); } catch {}
  R.code = code; R.note = '';
  R.r = new Relay(code, await labKey(code));
  await R.r.listen(onRelay, { echo: true, onStatus: s => { R.status = s; render(); } });
  L.root.querySelector('#lbRelaySend').disabled = false;
  render();
}

function onRelay(m) {
  if (!L) return;
  const R = L.relay;
  if (m.type === 'test' && m.from === L.me) { R.loop.push(Date.now() - m.at); }
  else if (m.type === 'test') {
    R.got++; R.note = `Received a test from the other phone. Sent back an answer.`;
    R.r.send({ type: 'test-ack', id: m.id + '-ack', of: m.id, from: L.me, at: Date.now() }).catch(e => { R.note = `Could not answer: ${e.message || e}`; });
  } else if (m.type === 'test-ack' && m.from !== L.me && R.pending.has(m.of)) {
    R.round.push(Date.now() - R.pending.get(m.of)); R.pending.delete(m.of);
  }
  render();
}

async function sendRelay() {
  const R = L.relay;
  if (!R.r) return;
  const id = newCode() + Date.now().toString(36), at = Date.now();
  R.pending.set(id, at);
  try { await R.r.send({ type: 'test', id, from: L.me, at }); R.note = 'Sent. Waiting for it to come back...'; }
  catch (e) { R.pending.delete(id); R.fails = (R.fails || 0) + 1; R.note = `Could not send (${e.message || e}). The relay service refuses messages published from web pages; receiving still works.`; }
  render();
}

// ---------------------------------------------------------------- drawing loop

function loop() {
  if (!L?.alive) return;
  L.raf = requestAnimationFrame(loop);
  const now = performance.now();
  if (L.stream && now - L.fpsT0 >= 1000) { L.fps = L.frames * 1000 / (now - L.fpsT0); L.frames = 0; L.fpsT0 = now; }
  countFrame(now);
  if (now - (L.lastUi || 0) > 120) { L.lastUi = now; renderLive(); }
  drawOverlay();
}

function drawOverlay() {
  const cv = L.canvas;
  if (!camReady() || L.root.querySelector('#lbStage').hidden) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (L.mask && Date.now() - L.mask.at < 8000) {
    g.drawImage(L.mask.canvas, 0, 0, W, H);
    g.fillStyle = '#ECEEF0'; g.beginPath(); g.arc(L.mask.x * W, L.mask.y * H, 6, 0, Math.PI * 2); g.fill();
  }
  const p = L.sensOk ? L.sensors.pose(400) : null;
  if (p) {
    const aspect = L.video.videoWidth / L.video.videoHeight;
    const [a, b] = horizon(p.tiltDeg, p.rollDeg, HFOV_GUESS, aspect);
    g.strokeStyle = 'rgba(11,12,14,0.6)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(a.u * W, a.v * H); g.lineTo(b.u * W, b.v * H); g.stroke();
    g.strokeStyle = '#ECEEF0'; g.lineWidth = 2; g.setLineDash([10, 8]);
    g.beginPath(); g.moveTo(a.u * W, a.v * H); g.lineTo(b.u * W, b.v * H); g.stroke(); g.setLineDash([]);
  }
  if (L.counter.on) {
    for (const lm of L.counter.people) {
      g.strokeStyle = 'rgba(11,12,14,0.55)'; g.lineWidth = 6; g.lineCap = 'round'; bones(g, lm, W, H);
      g.strokeStyle = '#ECEEF0'; g.lineWidth = 3; bones(g, lm, W, H);
    }
  }
}

function bones(g, lm, W, H) {
  g.beginPath();
  for (const [i, j] of BONES) {
    const a = lm[i], b = lm[j];
    if (!a || !b || (a.visibility ?? 1) < 0.5 || (b.visibility ?? 1) < 0.5) continue;
    g.moveTo(a.x * W, a.y * H); g.lineTo(b.x * W, b.y * H);
  }
  g.stroke();
}

// ---------------------------------------------------------------- rendering

const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`;

function renderLive() {
  if (L.sensOk) {
    const p = L.sensors.pose(500), s = L.sensors.pose(1500);
    L.root.querySelector('#lbSensStats').innerHTML = p
      ? stat(`${num(p.tiltDeg, 1)}°`, 'Tilt down') + stat(`${num(p.rollDeg, 1)}°`, 'Roll') + stat(`${num(s?.spreadDeg, 2)}°`, L.sensors.steady() ? 'Steady' : 'Moving') + stat(`${p.angle}°`, 'Screen')
      : '';
  }
  if (L.stream) note('#lbCamInfo', `${L.camLabel || 'Camera'}: ${L.video.videoWidth} x ${L.video.videoHeight}, ${num(L.fps)} frames per second. ${L.cams.length} camera${L.cams.length === 1 ? '' : 's'} on this phone.`);
  const c = L.counter;
  if (c.frames || c.on) {
    const secs = (performance.now() - c.t0) / 1000;
    L.root.querySelector('#lbCountStats').innerHTML = stat(`${c.hit}`, 'With a person') + stat(`${c.frames}`, 'Frames') + stat(`${num(c.frames ? c.hit / c.frames * 100 : NaN)} %`, 'Found') + stat(`${num(secs)} s`, `${c.kind}, ${num(c.ms)} ms`);
  }
}

function render() {
  if (!L) return;
  const $ = s => L.root.querySelector(s), d = L.device;
  const kv = (k, v) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
  $('#lbDev').innerHTML = kv('Phone', d.model || '-') + kv('Android', d.android || '-') + kv('Chrome', d.chrome || '-')
    + kv('Screen', d.screen ? `${d.screen}, ${d.dpr}x` : '-') + kv('Cores, memory', `${d.cores || '-'}, ${d.memGB ? d.memGB + ' GB' : '-'}`)
    + kv('HTTPS', d.secure ? 'yes' : 'no') + kv('WebGPU', L.webgpu ? (L.webgpu.ok ? `yes ${L.webgpu.info}`.trim() : 'no') : '...');
  $('#lbGpu').textContent = L.webgpu ? `WebGPU: ${L.webgpu.ok ? 'yes' : 'no'}. Models use the GPU through WebGL when they can, else the CPU.` : '';
  $('#lbReadings').innerHTML = L.readings.length ? `<table class="tbl"><thead><tr><th>Reading</th><th class="n">Tilt</th><th class="n">Roll</th><th class="n">Spread</th></tr></thead><tbody>${
    L.readings.map(r => `<tr><td>${esc(r.label)}</td><td class="n">${num(r.tilt, 1)}°</td><td class="n">${num(r.roll, 1)}°</td><td class="n">${num(r.spread, 2)}°</td></tr>`).join('')}</tbody></table>` : '';
  const rows = BENCH.filter(b => L.bench[b.key]);
  $('#lbBench').innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>Model</th><th>Runs on</th><th class="n">Load</th><th class="n">Median</th><th class="n">p95</th></tr></thead><tbody>${
    rows.map(b => { const r = L.bench[b.key]; return r.status === 'Done'
      ? `<tr><td>${esc(b.label)}</td><td>${esc(r.delegate)}</td><td class="n">${num(r.loadMs)} ms</td><td class="n">${num(r.med, 1)} ms</td><td class="n">${num(r.p95, 1)} ms</td></tr>`
      : `<tr><td>${esc(b.label)}</td><td colspan="4">${esc(r.status)}</td></tr>`; }).join('')}</tbody></table>` : '';
  L.root.querySelectorAll('[data-bench], #lbBenchAll').forEach(b => { b.disabled = L.busy; });
  const p = L.p2p, rt = p.rtts.length ? stats(p.rtts) : null;
  $('#lbP2p').innerHTML = (p.host && p.code ? `<p class="bigcode">${esc(p.code)}</p>` : '')
    + (p.status ? `<p class="sm t2">${esc(p.status)}</p>` : '')
    + (p.connectMs != null || rt ? `<div class="stats">${p.connectMs != null ? stat(`${num(p.connectMs)} ms`, 'Connected in') : ''}${rt ? stat(`${num(rt.med)} ms`, `There and back, ${p.rtts.length}`) : ''}</div>` : '');
  const R = L.relay, lp = R.loop.length ? stats(R.loop) : null, rd = R.round.length ? stats(R.round) : null;
  $('#lbRelay').innerHTML = (R.r ? `<p class="sm t2">Relay ${esc({ open: 'connected', connecting: 'connecting...', retrying: 'reconnecting...', closed: 'closed', off: 'off' }[R.status] || R.status)}, code ${esc(R.code)}. ${esc(R.note)}</p>` : '')
    + (lp || rd ? `<div class="stats">${lp ? stat(`${num(lp.med)} ms`, `Own message back, ${R.loop.length}`) : ''}${rd ? stat(`${num(rd.med)} ms`, `Answer from the other phone, ${R.round.length}`) : ''}</div>` : '');
  $('#lbMd').textContent = markdown();
}

// ---------------------------------------------------------------- results

function markdown() {
  const d = L.device, out = [];
  const when = new Date().toLocaleString('en-IN', { hour12: false });
  out.push(`### Lab results, ${when}`, '');
  out.push(`Device: ${[d.model, d.android && `Android ${d.android}`, d.chrome && `Chrome ${d.chrome}`].filter(Boolean).join(', ') || 'unknown'}; screen ${d.screen || '-'} at ${d.dpr || '-'}x; ${d.cores || '-'} cores; ${d.memGB ? d.memGB + ' GB' : 'memory unknown'}; WebGPU ${L.webgpu ? (L.webgpu.ok ? 'yes' : 'no') : 'unknown'}.`);
  if (L.stream || L.cams.length) out.push(`Camera: ${L.camLabel || '-'}, ${L.video?.videoWidth || '-'} x ${L.video?.videoHeight || '-'}, ${num(L.fps)} fps. All cameras: ${L.cams.map(c => c.label).join('; ') || '-'}.`);
  if (L.sensOk === false) out.push('Motion sensors: no data.');
  if (L.readings.length) {
    out.push('', '| Reading | Tilt | Roll | Spread | Screen |', '|---|---|---|---|---|');
    for (const r of L.readings) out.push(`| ${r.label} | ${num(r.tilt, 1)}° | ${num(r.roll, 1)}° | ${num(r.spread, 2)}° | ${r.angle}° |`);
  }
  const done = BENCH.filter(b => L.bench[b.key]?.status === 'Done');
  if (done.length) {
    out.push('', `| Model | Runs on | Load ms | Median ms | p95 ms | Input |`, '|---|---|---|---|---|---|');
    for (const b of done) { const r = L.bench[b.key]; out.push(`| ${b.label} | ${r.delegate} | ${num(r.loadMs)} | ${num(r.med, 1)} | ${num(r.p95, 1)} | ${r.input}, ${r.runs} runs |`); }
  }
  if (L.mask) out.push(`MagicTouch tap: ${num(L.mask.ms)} ms on ${L.magic?.delegate || '-'}, object ${num(L.mask.frac * 100, 1)} % of the frame.`);
  if (L.heard.size) {
    out.push('', '| Sound label | Best score | Times on top |', '|---|---|---|');
    for (const [k, v] of [...L.heard.entries()].sort((a, b) => b[1].best - a[1].best).slice(0, 15)) out.push(`| ${k} | ${num(v.best * 100)} % | ${v.top1} |`);
    if (L.cues.length) out.push(`Cues fired: ${L.cues.map(c => `${c.group} (${c.label}, ${num(c.score * 100)} %)`).join('; ')}.`);
  }
  const c = L.counter;
  if (c.frames) out.push('', `Person counter (${c.kind}): ${c.hit} of ${c.frames} frames (${num(c.hit / c.frames * 100)} %) over ${num((performance.now() - c.t0) / 1000)} s, pose ${num(c.ms)} ms on ${c.delegate || '-'}.`);
  const p = L.p2p;
  if (p.connectMs != null || p.rtts.length) out.push('', `Family link: ${p.host ? 'showed the code' : 'joined'}; connected in ${num(p.connectMs)} ms; there and back median ${p.rtts.length ? num(stats(p.rtts).med) : '-'} ms over ${p.rtts.length}.`);
  const R = L.relay;
  if (R.fails) out.push(`Relay: ${R.fails} send${R.fails === 1 ? '' : 's'} refused from this page (status ${R.status}).`);
  if (R.loop.length || R.round.length || R.got) out.push(`Relay: own message back median ${R.loop.length ? num(stats(R.loop).med) : '-'} ms (${R.loop.length}); answer from the other phone median ${R.round.length ? num(stats(R.round).med) : '-'} ms (${R.round.length}); tests received ${R.got}.`);
  return out.join('\n');
}

async function copyResults() {
  const md = markdown(), btn = L.root.querySelector('#lbCopy');
  let ok = false;
  try { await navigator.clipboard.writeText(md); ok = true; } catch {}
  if (!ok) {
    const pre = L.root.querySelector('#lbMd'), sel = getSelection(), range = document.createRange();
    range.selectNodeContents(pre); sel.removeAllRanges(); sel.addRange(range);
    try { ok = document.execCommand('copy'); } catch {}
  }
  btn.textContent = ok ? 'Copied' : 'Select the text below';
  setTimeout(() => { if (L) btn.textContent = 'Copy results'; }, 2000);
}
