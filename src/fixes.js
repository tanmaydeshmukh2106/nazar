// Fixes ranked by near misses (FEATURES C4): per hazard, the near misses of the last 7 days times its severity; the
// top three come with the hazard's tip. "Done" keeps the day, and the line then compares the 7 days before it with
// the days since. Only counts per hazard per day are kept. Pure: no DOM, tested in Node.
import { HAZARDS } from './config.js';

const DAY = 864e5;
export const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const atDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };   // local midnight
const sum = (t, from, to) => Object.entries(t || {}).reduce((a, [k, n]) => (k >= from && k < to ? a + n : a), 0);

// One near miss at a hazard (tally: { [zoneId]: { [day]: n } }). Days older than 60 are dropped.
export function countNearMiss(tally, id, now) {
  const t = tally[id] || (tally[id] = {}), k = dayOf(now), keep = dayOf(now - 60 * DAY);
  t[k] = (t[k] || 0) + 1;
  for (const d of Object.keys(t)) if (d < keep) delete t[d];
  return tally;
}

// zones: [{ id, kind, label }]; done: { [zoneId]: day }. Up to three { id, label, tip, week, done, before, since },
// most near misses times severity first. A hazard marked done stays listed with its before and since numbers.
export function rankFixes(tally, zones, now, done = {}) {
  const from = dayOf(now - 6 * DAY), to = dayOf(now + DAY), out = [];
  for (const z of zones) {
    const h = HAZARDS[z.kind];
    if (!h?.tip || !h.S) continue;
    const week = sum(tally[z.id], from, to), d = done[z.id] || null;
    if (!week && !d) continue;
    out.push({ id: z.id, label: z.label || h.label, tip: h.tip, week, S: h.S, done: d,
      before: d ? sum(tally[z.id], dayOf(atDay(d) - 7 * DAY), d) : null, since: d ? sum(tally[z.id], d, to) : null });
  }
  return out.sort((a, b) => b.week * b.S - a.week * a.S || b.S - a.S).slice(0, 3);
}

// The line for one fix, plain English.
export function fixLine(f) {
  const n = (x, one) => `${x} ${x === 1 ? one : `${one}es`}`;
  if (f.done) return `Done on ${new Date(atDay(f.done)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Near misses here: ${f.before} in the week before, ${f.since} since.`;
  return `${n(f.week, 'near miss')} here in the last 7 days.`;
}
