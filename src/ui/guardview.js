// The guarding screen (DESIGN 4.3) and the room alert (4.4): what the guardian phone shows while it guards, usually
// with nobody looking. One status word, one sentence and a row of facts; the camera picture stays hidden unless
// asked for. Voice, escalate and SOS flood the screen in the state colour with one button, "I'm here".
const SHAPES = {
  watch: '<circle cx="12" cy="12" r="8"/>',
  notice: '<path d="M12 3.5 21 19.5H3z"/>',
  voice: '<path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z"/>',
};
const MOON = '<path d="M20 14.6A8.2 8.2 0 0 1 9.4 4 8.2 8.2 0 1 0 20 14.6z"/>';
const shapeOf = lvl => SHAPES[lvl === 'notice' ? 'notice' : ['voice', 'escalate', 'sos'].includes(lvl) ? 'voice' : 'watch'];
const FLOOD = { voice: 'Ruko!', escalate: 'Nobody has answered', sos: 'SOS' };
const DIM_MS = 30000, PRESS_MS = 600;
// Text changes only when it differs: the flood is an alert region and the middle a live one, so rewriting the same
// words (the facts row changes every second) would make a screen reader say them again.
const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
const setHtml = (el, v) => { if (el._html !== v) { el._html = v; el.innerHTML = v; } };

export class GuardView {
  // h: { onHere(), onHelp(), onCamera(), onHealth(), onProjector(), onPause(), onSetup(), onStop() }
  constructor(h) {
    this.h = h; this.on = false; this.lastAlertAt = 0; this.hereAt = 0; this.key = '';
    const el = this.el = document.createElement('div');
    el.className = 'gv'; el.hidden = true;
    el.innerHTML = `<div class="gv-top"><span class="gv-label">Guarding</span><button class="icon-btn gv-menu-btn" aria-label="Menu" aria-haspopup="menu"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button></div>
      <div class="gv-mid" aria-live="polite"><svg class="gv-shape" viewBox="0 0 24 24" aria-hidden="true"></svg><div class="gv-word"></div><p class="gv-line"></p></div>
      <ul class="gv-facts"></ul>
      <div class="gv-flood" hidden role="alert"><svg class="gv-shape" viewBox="0 0 24 24" aria-hidden="true"></svg><div class="gv-fword"></div><div class="gv-hz"></div><p class="gv-fline"></p><button class="btn gv-here">I’m here</button><button class="btn gv-help" hidden>Emergency help</button></div>
      <div class="gv-sheet" hidden role="menu"><button role="menuitem" data-a="camera">Show camera</button><button role="menuitem" data-a="health">Health</button><button role="menuitem" data-a="projector">Projector view</button><button role="menuitem" data-a="pause" hidden>Pause for 10 minutes</button><button role="menuitem" data-a="setup">Setup</button><button role="menuitem" data-a="stop" data-hold="1200">Stop guarding</button><button role="menuitem" data-a="close">Close</button></div>`;
    document.body.appendChild(el);
    const $ = s => el.querySelector(s);
    this.$ = $;
    $('.gv-menu-btn').onclick = e => { e.stopPropagation(); this.menu(true); };
    $('.gv-here').onclick = e => { e.stopPropagation(); this.hereAt = Date.now(); this.h.onHere(); this.flood(null); };
    $('.gv-help').onclick = e => { e.stopPropagation(); this.h.onHelp?.(); };
    $('.gv-sheet').onclick = e => {
      const a = e.target.dataset?.a; if (!a) return;
      this.menu(false);
      if (a === 'camera') this.h.onCamera(); else if (a === 'health') this.h.onHealth(); else if (a === 'projector') this.h.onProjector(); else if (a === 'pause') this.h.onPause(); else if (a === 'setup') this.h.onSetup(); else if (a === 'stop') this.h.onStop();
    };
    // Any touch wakes the screen; a long press anywhere opens the menu.
    el.addEventListener('pointerdown', () => { this.wake(); clearTimeout(this.pressT); this.pressT = setTimeout(() => this.menu(true), PRESS_MS); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => clearTimeout(this.pressT));
  }
  show(on) { this.on = on; this.el.hidden = !on; if (on) this.wake(); else this.menu(false); }
  menu(open) { this.$('.gv-sheet').hidden = !open; }
  // A real room can pause guarding for 10 minutes (bath time, a parent playing on the floor); the demo room has its own.
  pauseItem(shown, paused) { const b = this.$('[data-a="pause"]'); b.hidden = !shown; b.textContent = paused ? 'Resume guarding' : 'Pause for 10 minutes'; }
  wake() { this.lastAlertAt = Date.now(); this.el.classList.remove('dim'); }
  // While a family phone sees the room live, the top line says who, and the screen does not dim.
  viewing(text) {
    const l = this.$('.gv-label');
    if (l.textContent !== (text || 'Guarding')) l.textContent = text || 'Guarding';
    this.el.classList.toggle('viewing', !!text);
    if (text) this.wake();
  }

  // st: { level, title, detail, cam }; facts: short strings; hazard: the hazard's name during an alert; napMin:
  // minutes asleep in nap mode (DESIGN 4.5: the word becomes "Asleep", a moon replaces the shape, the screen dims to
  // 15 %). A camera problem (st.cam: too dark, covered) shows in the state colour but neither floods nor keeps the
  // screen bright: nobody in the room can answer it with "I'm here".
  update(st, facts, hazard, napMin = null) {
    if (!this.on) return;
    const now = Date.now(), lvl = st.level || 'idle', alert = !st.cam;
    if (alert && (FLOOD[lvl] || lvl === 'notice')) this.lastAlertAt = now;
    this.el.classList.toggle('dim', now - this.lastAlertAt > DIM_MS);
    const asleep = napMin != null && (lvl === 'calm' || lvl === 'watch');
    this.el.classList.toggle('asleep', asleep);
    const key = lvl + st.title + st.detail + facts.join('|') + hazard + napMin;
    if (key === this.key) return;
    this.key = key;
    this.el.className = this.el.className.replace(/\blvl-\S+/g, '').trim() + ' lvl-' + lvl;
    setHtml(this.$('.gv-mid .gv-shape'), asleep ? MOON : shapeOf(lvl));
    setText(this.$('.gv-word'), asleep ? `Asleep, ${napMin} min` : st.title || 'Watching');
    setText(this.$('.gv-line'), st.detail || '');
    this.$('.gv-facts').innerHTML = facts.map(f => `<li>${f.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])}</li>`).join('');
    this.flood(alert && FLOOD[lvl] && now - this.hereAt > 10000 ? { lvl, hazard, line: st.detail } : null);
  }
  flood(f) {
    const el = this.$('.gv-flood');
    this.el.classList.toggle('flooding', !!f);
    if (!f) { el.hidden = true; return; }
    el.hidden = false;
    setHtml(el.querySelector('.gv-shape'), shapeOf(f.lvl));
    setText(this.$('.gv-fword'), FLOOD[f.lvl]);
    setText(this.$('.gv-hz'), f.hazard || '');
    setText(this.$('.gv-fline'), f.line || '');
    this.$('.gv-help').hidden = f.lvl !== 'sos';
  }
}
