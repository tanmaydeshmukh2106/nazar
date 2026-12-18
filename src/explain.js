// One plain sentence for every alert (FEATURES B10), built only from the risk engine's factors: the hazard's state,
// where the child is and what the child is doing, and whether an adult can step in. Shown on the guardian, on the
// family phones and in the event log. Pure, so it is tested in Node.

// Alert v2 `why` (PLAN §3) for one hazard, from the engine's per-hazard state `s`.
// ctx: { label, kind, state ('open' | 'closed' | 'unknown' | null), cooking, posture }
export function whyOf(s, ctx) {
  return {
    hazard: ctx.label, kind: ctx.kind, state: ctx.state ?? null, cooking: !!ctx.cooking,
    etaS: isFinite(s.eta) ? s.eta : null, distM: isFinite(s.dFloor) ? s.dFloor : null,
    approaching: s.vToward > 0.05, climb: !!s.climbNear, posture: ctx.posture || null,
    adult: isFinite(s.adultD) ? { name: null, distM: s.adultD, attentive: !s.distraction } : null,
    distraction: s.distraction || null, supervised: !!s.supervised, supReason: s.supReason || '',
  };
}

const OPENS = { balcony: 'balcony door', stairs: 'stair gate', window: 'window', exit: 'main door' };
// "Water bucket" reads "the water bucket"; a name someone typed with capitals ("TV unit") stays as typed.
export function theName(label) {
  const l = String(label || 'danger');
  return 'the ' + (/^[A-Z][a-z]+(\s|$)/.test(l) ? l[0].toLowerCase() + l.slice(1) : l);
}
const m = d => `${d < 10 ? d.toFixed(1) : Math.round(d)} m`;
const sec = t => `${t < 10 ? t.toFixed(1) : Math.round(t)} s`;
const DOING = { crawl: 'crawling', walk: 'walking', stand: 'standing', sit: 'sitting', lying: 'lying', climb: 'climbing' };

export function sentence(why, name = 'Your child') {
  if (!why) return '';
  const out = [], thing = OPENS[why.kind];
  // The hazard's state, when Nazar knows it.
  if (thing && why.state === 'open') out.push(`The ${thing} is open.`);
  else if (thing && why.state === 'closed') out.push(`The ${thing} is closed.`);
  else if (thing && why.state === 'unknown') out.push(`Nazar cannot tell whether the ${thing} is closed.`);
  else if (why.kind === 'stove' && why.cooking) out.push('Cooking was heard.');
  const ref = out.length && thing ? 'it' : theName(why.hazard);

  // The child.
  if (why.climb) out.push(`${name} is climbing next to ${ref}.`);
  else if (why.etaS === 0) out.push(`${name} can reach ${ref} now.`);
  else if (why.approaching) {
    // Seconds while they matter (10 s or less), else metres.
    const verb = why.posture === 'crawl' ? 'crawling' : why.posture === 'walk' || why.posture === 'stand' ? 'walking' : 'heading';
    const away = why.etaS != null && why.etaS <= 10 ? `, ${sec(why.etaS)} away` : why.distM != null ? `, ${m(why.distM)} away` : '';
    out.push(`${name} is ${verb} toward ${ref}${away}.`);
  } else if (why.distM != null) {
    const doing = DOING[why.posture];
    out.push(`${name} is ${doing ? doing + ' ' : ''}${m(why.distM)} from ${ref}.`);
  } else out.push(`${name} is near ${ref}.`);

  // The adults.
  const a = why.adult;
  if (why.supReason === 'carried') out.push(`${name} is in an adult's arms.`);
  else if (why.supReason === 'here') out.push('An adult said they are here, on this phone.');
  else if (a && why.distraction) out.push(`An adult is ${m(a.distM)} away, but may be distracted (${why.distraction.toLowerCase()} heard).`);
  else if (a && why.supReason === 'reach') out.push(`An adult is ${m(a.distM)} away and can step in.`);
  else if (a && why.supReason === 'intercept') out.push(`An adult ${m(a.distM)} away can get there first.`);
  else if (a) out.push(`The nearest adult is ${m(a.distM)} away, too far to step in.`);
  else out.push('No adult is in view.');
  return out.join(' ');
}
