// Slow path: summaries, answers and stricter-only rule suggestions, built from the event log.
// It never raises or silences an alarm, and nothing changes without the parent's yes.
import { CFG, HAZARDS } from './config.js';

const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const fmtMin = m => (m < 1 ? `${Math.round(m * 60)} s` : `${m.toFixed(m < 10 ? 1 : 0)} min`);

export class Advisor {
  constructor(ctx) { this.ctx = ctx; this.applied = []; this.dismissed = new Set(); }

  _events() { const since = startOfDay(); return this.ctx.events().filter(e => e.wall >= since); }
  _nearMisses() { return this._events().filter(e => e.kind === 'zone'); }

  tools() {
    return {
      count_near_misses: () => {
        const ev = this._nearMisses(), by = {};
        for (const e of ev) by[e.label] = (by[e.label] || 0) + 1;
        return { total: ev.length, by_zone: by };
      },
      hotspot: () => {
        const ev = this._nearMisses(), by = {};
        for (const e of ev) by[e.label] = (by[e.label] || 0) + 1;
        const [zone, count] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] || [null, 0];
        const kind = zone ? ev.find(e => e.label === zone)?.zoneKind : null;
        return { zone, kind, count, of: ev.length };
      },
      time_alone: () => {
        const s = this.ctx.stats();
        return { minutes_alone: +(s.aloneMs / 60000).toFixed(2), longest_minutes: +(s.longestAlone / 60000).toFixed(2), minutes_in_view: +(s.childMs / 60000).toFixed(2) };
      },
      voice_effect: () => {
        const ev = this._nearMisses().filter(e => e.voice);
        return { prompts: ev.length, stopped: ev.filter(e => /Stopped|Turned back/.test(e.outcome || '')).length, turned_back: ev.filter(e => /Turned back/.test(e.outcome || '')).length };
      },
      safety_tip: ({ zone_kind }) => ({ tip: HAZARDS[zone_kind]?.tip || '' }),
    };
  }

  questions() {
    const n = this.ctx.profile().name || 'your child';
    return [
      { id: 'count', q: 'How many near misses today?' },
      { id: 'where', q: `Where does ${n} go most?` },
      { id: 'alone', q: `How long was ${n} alone?` },
      { id: 'voice', q: 'Did the voice work?' },
      { id: 'fix', q: 'What should we fix first?' },
    ];
  }

  ask(id) {
    const name = this.ctx.profile().name || 'Your child', T = this.tools(), calls = [];
    const call = (tool, args = {}) => { const result = T[tool](args); calls.push({ tool, args, result }); return result; };
    const q = (this.questions().find(x => x.id === id) || {}).q || '';
    let a = '';
    if (id === 'count') {
      const r = call('count_near_misses', { since: 'today' });
      const parts = Object.entries(r.by_zone).map(([z, c]) => `${c} at the ${z}`);
      a = r.total ? `${plural(r.total, 'near miss', 'near misses')} today: ${parts.join(', ')}.` : 'No near misses yet today.';
    } else if (id === 'where') {
      const r = call('hotspot', { since: 'today' });
      a = r.zone ? `The ${r.zone}: ${r.count} of ${r.of} near misses.` : 'No pattern yet.';
    } else if (id === 'alone') {
      const r = call('time_alone', { since: 'today' });
      a = `${name} spent ${fmtMin(r.minutes_alone)} with no adult in reach, out of ${fmtMin(r.minutes_in_view)} in view. Longest stretch: ${fmtMin(r.longest_minutes)}.`;
    } else if (id === 'voice') {
      const r = call('voice_effect', { since: 'today' });
      a = r.prompts ? `Nazar spoke ${plural(r.prompts, 'time', 'times')}. ${name} stopped ${r.stopped === r.prompts ? (r.prompts > 1 ? 'every time' : 'that time') : `${r.stopped} of ${r.prompts} times`}${r.turned_back ? ` and turned back ${plural(r.turned_back, 'time', 'times')}` : ''}.` : 'Nazar has not needed to speak yet.';
    } else if (id === 'fix') {
      const h = call('hotspot', { since: 'today' });
      if (h.zone) { const t = call('safety_tip', { zone_kind: h.kind }); a = `Start with the ${h.zone}. ${t.tip}`; }
      else a = 'Nothing stands out yet.';
    }
    return { q, calls, a };
  }

  story() {
    const name = this.ctx.profile().name || 'Your child', T = this.tools();
    const c = T.count_near_misses(), h = T.hotspot(), v = T.voice_effect(), al = T.time_alone();
    if (!c.total) return `No near misses so far today. Nazar is watching ${plural(this.ctx.zones().length, 'hazard zone', 'hazard zones')}.`;
    const out = [`${name} had ${plural(c.total, 'near miss', 'near misses')} today${h.count > 1 ? `, most at the ${h.zone} (${h.count})` : c.total === 1 ? `, at the ${h.zone}` : ''}.`];
    if (v.prompts) out.push(`Nazar spoke ${plural(v.prompts, 'time', 'times')}, and ${name} stopped ${v.stopped === v.prompts ? (v.prompts > 1 ? 'every time' : 'that time') : `${v.stopped} of ${v.prompts} times`}.`);
    out.push(`${name} spent ${fmtMin(al.minutes_alone)} with no adult in reach.`);
    if (h.kind) out.push(`Worth a look: ${T.safety_tip({ zone_kind: h.kind }).tip.charAt(0).toLowerCase()}${T.safety_tip({ zone_kind: h.kind }).tip.slice(1)}`);
    return out.join(' ');
  }

  suggestions() {
    const out = [], ev = this._nearMisses();
    for (const z of this.ctx.zones()) {
      const mine = ev.filter(e => e.zoneId === z.id);
      if (!mine.length) continue;
      const label = z.label || HAZARDS[z.kind].label, tau = z.tauS || CFG.pReach.tauS;
      const id1 = `earlier-${z.id}-${tau}`;
      if ((mine.length >= 2 || mine.some(e => e.voice)) && tau < 6 && !this.dismissed.has(id1))
        out.push({ id: id1, zoneId: z.id, title: `Warn earlier at the ${label}`, detail: `${plural(mine.length, 'near miss', 'near misses')} here. Start warning about a second sooner.`, change: { tauS: tau + 1 } });
      const id2 = `hold-${z.id}`;
      if (mine.some(e => e.skipped) && (z.holdMs ?? CFG.ladder.noticeHoldMs) > 0 && !this.dismissed.has(id2))
        out.push({ id: id2, zoneId: z.id, title: `Alert phones at once for the ${label}`, detail: 'The voice limit was reached here. Skip the one-second wait before phones are alerted.', change: { holdMs: 0 } });
    }
    return out;
  }

  // Stricter only: a longer warning horizon or a shorter wait. Anything else is refused.
  apply(sug, zones) {
    const z = zones.find(x => x.id === sug.zoneId);
    if (!z) return false;
    let changed = false;
    if (sug.change.tauS != null && sug.change.tauS > (z.tauS || CFG.pReach.tauS)) { z.tauS = sug.change.tauS; changed = true; }
    if (sug.change.holdMs != null && sug.change.holdMs < (z.holdMs ?? CFG.ladder.noticeHoldMs)) { z.holdMs = sug.change.holdMs; changed = true; }
    if (changed) { this.applied.unshift({ at: Date.now(), title: sug.title }); this.dismissed.add(sug.id); }
    return changed;
  }
  dismiss(id) { this.dismissed.add(id); }
}
