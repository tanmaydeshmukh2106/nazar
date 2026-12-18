// The health screen (DESIGN 4.6), for parents who want detail and for judges: how fast this phone sees, decides and
// speaks, which models run where, and whether the family link is alive. Opened from the guarding menu.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class HealthView {
  // h: { onBench(), onExport(), onClose() }
  constructor(h) {
    this.h = h; this.on = false; this.key = '';
    const el = this.el = document.createElement('div');
    el.className = 'hv'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Health');
    el.innerHTML = `<div class="hv-in">
      <div class="hv-top"><h2>Health</h2><button class="icon-btn hv-close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <dl class="hv-tiles"></dl>
      <table class="hv-models"><caption>Models on this phone</caption><thead><tr><th scope="col">Stage</th><th scope="col">Runs on</th><th scope="col">Median</th><th scope="col">p95</th></tr></thead><tbody></tbody></table>
      <dl class="hv-rows"></dl>
      <p class="hv-bench" aria-live="polite"></p>
      <div class="hv-acts"><button class="btn hv-run">Run benchmark</button><button class="btn ghost hv-export">Export session report</button></div>
      <p class="hv-note">Times are measured on this phone while it guards. The report holds numbers only, no pictures, and stays on this phone until you share it.</p>
    </div>`;
    document.body.appendChild(el);
    const $ = s => el.querySelector(s);
    this.$ = $;
    $('.hv-close').onclick = () => { this.show(false); this.h.onClose?.(); };
    $('.hv-run').onclick = () => this.h.onBench();
    $('.hv-export').onclick = () => this.h.onExport();
  }
  show(on) { this.on = on; this.el.hidden = !on; this.key = ''; if (on) this.$('.hv-close').focus(); }

  // d: { tiles: [[label, value, sub]], models: [[stage, runsOn, median, p95]], rows: [[label, value]], bench, busy }
  render(d) {
    if (!this.on) return;
    const key = JSON.stringify(d);
    if (key === this.key) return;
    this.key = key;
    this.$('.hv-tiles').innerHTML = d.tiles.map(([k, v, sub]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}${sub ? `<small>${esc(sub)}</small>` : ''}</dd></div>`).join('');
    this.$('.hv-models tbody').innerHTML = d.models.length
      ? d.models.map(r => `<tr>${r.map((c, i) => `<td${i > 1 ? ' class="hv-t"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')
      : '<tr><td colspan="4">No timings yet. They appear once frames are processed.</td></tr>';
    this.$('.hv-rows').innerHTML = d.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    this.$('.hv-bench').textContent = d.bench || '';
    const run = this.$('.hv-run');
    run.disabled = !!d.busy;
    run.textContent = d.busy ? 'Measuring' : 'Run benchmark';
  }
}
