// "Fixes that help most" on the Insights tab (FEATURES C4): the hazards with the most near misses this week, each
// with its tip, and after "Mark as done" the week before against the days since.
import { rankFixes, fixLine } from '../fixes.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// store: { tally, done }; onDone(zoneId) marks a fix as done.
export function renderFixes(el, { tally, done, zones, now, onDone }) {
  const list = rankFixes(tally, zones, now, done);
  el.innerHTML = list.length
    ? list.map(f => `<div class="sug"><b>${esc(f.label)}</b><p>${esc(f.done ? fixLine(f) : `${f.tip} ${fixLine(f)}`)}</p>${
      f.done ? '' : `<div class="row"><button class="btn sm" data-fix="${esc(f.id)}">Mark as done</button></div>`}</div>`).join('')
    : '<p class="muted sm" style="margin:0">No near misses yet.</p>';
  el.querySelectorAll('[data-fix]').forEach(b => { b.onclick = () => onDone(b.dataset.fix); });
}
