// The self-test screen (FEATURES A9): the checks in src/selftest.js, run against the guardian as it is now and drawn
// as a checklist with at most one action per row. The setup's last step and the Settings tab both show it.
// main.js passes a host: mode(), snapshot(run), playCall(), testFamily(), canGo(), go(step, inSetup).
import { selfTest } from '../selftest.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHAPE = { ok: 'calm', fix: 'notice', block: 'escalate', wait: 'wait', off: 'off' };
const GO = { floor: 'Measure the floor', hazards: 'Mark the dangers', doors: 'Teach the doors', family: 'Pair a phone', hindi: 'Record your voice' };
const KEEP_MS = 10 * 60e3; // a run this recent keeps its answers when the screen is shown again

export class SelfTest {
  constructor(host) { this.h = host; this.run = null; this.el = null; this.key = ''; this.last = 0; this.result = null; this.inSetup = false; }

  // Draws into `el`. A run started under 10 minutes ago is kept, with its answers, unless `fresh` is set.
  mount(el, { fresh = false, inSetup = false } = {}) {
    const now = performance.now(), mode = this.h.mode();
    if (fresh || !this.run || this.run.mode !== mode || now - this.run.startedAt > KEEP_MS)
      this.run = { mode, startedAt: now, since: Date.now(), seen: false, played: false, heard: null };
    this.el = el; this.inSetup = inSetup; this.key = '';
    el.onclick = e => { const b = e.target.closest('button[data-act]'); if (b && el.contains(b)) this.act(b.dataset.act, b.dataset.arg); };
    this.tick(now, true);
  }

  get active() { return !!this.el?.isConnected && !this.el.closest('[hidden]'); }

  // Called from the app's UI loop: checks again at most every 400 ms while the screen is showing.
  tick(now, force = false) {
    if (!this.active || (!force && now - this.last < 400)) return;
    this.last = now;
    const run = this.run, s = this.h.snapshot(run);
    run.seen ||= !!s.person?.now;
    s.person = { ...s.person, seen: run.seen };
    s.voice = { ...s.voice, played: run.played, heard: run.heard };
    s.family = { ...s.family, since: run.since, now: Date.now() };
    this.result = selfTest(s);
    this.draw(this.result);
  }

  act(what, arg) {
    const run = this.run;
    if (what === 'play') { this.h.playCall(); run.played = true; run.heard = null; }
    else if (what === 'heard') run.heard = arg === 'yes';
    else if (what === 'test') this.h.testFamily();
    else if (what === 'go') { this.h.go(arg, this.inSetup); return; }
    this.tick(performance.now(), true);
  }

  draw(r) {
    const canGo = this.h.canGo();
    const key = `${r.summary.level}|${canGo}|${r.rows.map(x => `${x.id}:${x.state}:${x.action || ''}`).join('|')}`;
    if (key !== this.key) { this.key = key; this.el.innerHTML = this.html(r, canGo); return; }
    // The same rows and buttons: only the words change, so a tap in progress is never lost to a redraw.
    const set = (sel, text) => { const n = this.el.querySelector(sel); if (n && n.textContent !== text) n.textContent = text; };
    set('.st-sum b', r.summary.title);
    set('.st-sum span', r.summary.detail);
    for (const x of r.rows) { set(`[data-row="${x.id}"] b`, x.title); set(`[data-row="${x.id}"] .st-d`, x.detail || ''); }
  }

  html(r, canGo) {
    const sum = r.summary;
    return `<div class="st-sum l-${sum.level}" role="status"><b>${esc(sum.title)}</b><span>${esc(sum.detail)}</span></div>
      <ul class="checks st-rows">${r.rows.map(x => this.rowHtml(x, canGo)).join('')}</ul>`;
  }

  rowHtml(x, canGo) {
    const go = x.go && canGo ? `<button class="btn sm" data-act="go" data-arg="${esc(x.go)}">${esc(GO[x.id] || 'Fix this')}</button>` : '';
    const acts = this.buttons(x) + go;
    const fix = (x.state === 'fix' || x.state === 'block') && x.fix && !go ? `<span class="st-fix">${esc(x.fix)}</span>` : '';
    return `<li data-row="${x.id}" class="st-${x.state}"><span class="shape s-${SHAPE[x.state]}" aria-hidden="true"></span><div><b>${esc(x.title)}</b><span class="st-d">${esc(x.detail || '')}</span>${fix}${acts ? `<div class="st-acts">${acts}</div>` : ''}</div></li>`;
  }

  buttons(x) {
    if (x.action === 'play') return `<button class="btn sm${x.state === 'wait' ? ' primary' : ''}" data-act="play">${this.run.played ? 'Play again' : 'Play the call'}</button>`;
    if (x.action === 'heard') return '<button class="btn sm primary" data-act="heard" data-arg="yes">Yes, I heard it</button><button class="btn sm" data-act="heard" data-arg="no">No</button><button class="btn sm ghost" data-act="play">Play again</button>';
    if (x.action === 'test') return `<button class="btn sm${x.state === 'wait' ? ' primary' : ''}" data-act="test">${x.state === 'wait' ? 'Send a test alert' : 'Test again'}</button>`;
    return '';
  }
}
