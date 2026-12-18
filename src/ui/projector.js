// Projector view (DESIGN 4.7) for demos, the finale and the video: landscape, readable from across a room. Left: the
// status, the floor map and the last minute of risk. Right: a QR code to join as a family phone, three numbers and
// the live event feed. Footer: what this phone is doing, in numbers.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const COLOR = { calm: '#3FB950', watch: '#3FB950', notice: '#E3B341', voice: '#F0883E', escalate: '#F85149', sos: '#F85149' };
const TRACE_MS = 60000;
// The ladder's thresholds, drawn as faint lines on the trace.
const LINES = [[0.3, 'notice'], [0.6, 'voice']];

export class ProjectorView {
  // h: { onClose() }
  constructor(h) {
    this.h = h; this.on = false; this.trace = []; this.key = '';
    const el = this.el = document.createElement('div');
    el.className = 'pj'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Projector view');
    el.innerHTML = `<div class="pj-main">
        <div class="pj-status" aria-live="polite"><div class="pj-word"></div><p class="pj-line"></p></div>
        <canvas class="pj-map" aria-label="Floor map"></canvas>
        <div class="pj-tr"><span class="micro">Risk, last minute</span><canvas class="pj-trace" aria-hidden="true"></canvas></div>
      </div>
      <aside class="pj-side">
        <div class="pj-join"><div class="pj-qr"></div><div><p class="pj-jt">Scan to join as a family phone</p><p class="pj-code mono"></p></div></div>
        <dl class="pj-tiles"></dl>
        <ol class="pj-feed" aria-label="Events"></ol>
      </aside>
      <footer class="pj-foot mono"></footer>
      <button class="icon-btn pj-close" aria-label="Close projector view"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
    document.body.appendChild(el);
    this.$ = s => el.querySelector(s);
    this.$('.pj-close').onclick = () => this.show(false);
    addEventListener('keydown', e => { if (this.on && e.key === 'Escape') this.show(false); });
  }
  get map() { return this.$('.pj-map'); }
  show(on) {
    this.on = on; this.el.hidden = !on; this.key = '';
    if (on) { this.trace = []; this.$('.pj-close').focus(); } else this.h.onClose?.();
  }
  // join: { qr (html), code } or { note }.
  join(j) {
    this.$('.pj-qr').innerHTML = j.qr || '';
    this.$('.pj-code').textContent = j.code ? `Code ${j.code}` : j.note || '';
  }

  // d: { st: { level, title, detail }, R, now, tiles: [[value, label]], feed: [{ level, title, at }], foot }
  update(d) {
    if (!this.on) return;
    this.trace.push({ t: d.now, R: d.R, level: d.st.level });
    while (this.trace.length && d.now - this.trace[0].t > TRACE_MS) this.trace.shift();
    this.drawTrace(d.now);
    const key = JSON.stringify([d.st, d.tiles, d.feed.slice(0, 6).map(f => f.title + f.at), d.foot]);
    if (key === this.key) return;
    this.key = key;
    this.el.className = 'pj lvl-' + (d.st.level || 'idle');
    this.$('.pj-word').textContent = d.st.title || 'Watching';
    this.$('.pj-line').textContent = d.st.detail || '';
    this.$('.pj-tiles').innerHTML = d.tiles.map(([v, l]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('');
    const time = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    this.$('.pj-feed').innerHTML = d.feed.slice(0, 6).map(f => `<li class="lv-${esc(f.level)}"><span class="mono">${time(f.at)}</span>${esc(f.title)}</li>`).join('')
      || '<li class="pj-empty">Events appear here as they happen.</li>';
    this.$('.pj-foot').textContent = d.foot;
  }

  drawTrace(now) {
    const cv = this.$('.pj-trace');
    const dpr = Math.min(devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const x = t => W - ((now - t) / TRACE_MS) * W, y = R => H - 2 - Math.min(1, Math.max(0, R)) * (H - 4);
    c.lineWidth = 1; c.setLineDash([4, 4]);
    for (const [r, lvl] of LINES) { c.strokeStyle = COLOR[lvl] + '66'; c.beginPath(); c.moveTo(0, y(r)); c.lineTo(W, y(r)); c.stroke(); }
    c.setLineDash([]); c.lineWidth = 2;
    for (let i = 1; i < this.trace.length; i++) {
      const a = this.trace[i - 1], b = this.trace[i];
      c.strokeStyle = COLOR[b.level] || '#A3AAB2';
      c.beginPath(); c.moveTo(x(a.t), y(a.R)); c.lineTo(x(b.t), y(b.R)); c.stroke();
    }
  }
}
