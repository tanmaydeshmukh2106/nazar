// Family pairing (FEATURES A8), the parts with no network or page: the join link, who gets which alert, and how the
// family phone reads the guardian's heartbeat.

// The guardian sends a heartbeat every 10 s; a family phone calls it late after 25 s and offline after 40 s.
export const HEARTBEAT = { everyMs: 10000, lateMs: 25000, offlineMs: 40000 };

// The link in the QR code. Everything after # stays on the phone; the key is for the encrypted relay.
export const pairLink = (base, code, key) => `${base}#/family/${code}${key ? `~${key}` : ''}`;

// A pairing code and key from a family link, its hash, or a typed code. Older links used "#/family?code=".
// A damaged key is dropped: the direct link needs only the code.
export function parsePair(text) {
  const s = String(text || '').trim();
  let m = s.match(/#?\/family\/([A-Za-z0-9]{6})(?=$|[~?&#/\s])(?:~([A-Za-z0-9_-]+))?/);
  if (m) return { code: m[1].toLowerCase(), key: /^[A-Za-z0-9_-]{22}$/.test(m[2] || '') ? m[2] : '' };
  m = s.match(/#?\/family\?(?:[^#]*&)?code=([A-Za-z0-9]{6})(?![A-Za-z0-9])/);
  if (m) return { code: m[1].toLowerCase(), key: '' };
  m = s.match(/^([A-Za-z0-9]{6})$/);
  return m ? { code: m[1].toLowerCase(), key: '' } : null;
}

// Voice, escalate and SOS reach every phone. Notices and other news go to phones at home, or to every phone when
// nobody is at home. Acknowledgements, clears and tests go to everyone.
export const URGENT = new Set(['voice', 'escalate', 'sos']);
const EVERYONE = new Set([...URGENT, 'ack', 'clear', 'test']);
export function recipients(level, phones) {
  if (EVERYONE.has(level)) return phones;
  const home = phones.filter(p => p.presence !== 'away');
  return home.length ? home : phones;
}

// The guardian as the family phone sees it, from the time of its last message.
export function guardianState(lastAt, now, hb = HEARTBEAT) {
  if (lastAt == null) return { state: 'waiting', agoS: null };
  const ago = Math.max(0, now - lastAt);
  return { state: ago >= hb.offlineMs ? 'offline' : ago >= hb.lateMs ? 'late' : 'ok', agoS: Math.round(ago / 1000) };
}

// How the guardian lists a linked phone after a test alert: answered (with the round trip), waiting, or no answer
// after 5 s.
export const TEST_WAIT_MS = 5000;
export function phoneLine(p, now) {
  const where = p.presence === 'away' ? 'Away' : 'At home';
  if (p.rtt == null && p.testAt != null && now - p.testAt > TEST_WAIT_MS) {
    return { title: `${p.name} did not answer the test`, detail: `${where}. Nazar may be closed or asleep on that phone.`, ok: false };
  }
  const test = p.rtt != null ? ` Test answered in ${p.rtt} ms.` : p.testAt == null ? '' : ' Test sent.';
  return { title: `${p.name} is connected`, detail: `${where}.${test}`, ok: true };
}

// sim: the guardian is running the demo room, so alerts here come from the simulated home.
const HEALTH = {
  ok: 'Guardian OK', sim: 'Simulation running', setup: 'Guardian is being set up', nocamera: 'Guardian camera is off', paused: 'Guardian is paused',
  covered: 'Guardian camera is covered', dark: 'Too dark for the guardian to see', stalled: 'Guardian camera is restarting',
  moved: 'Guardian phone moved', held: 'Guarding paused for 10 minutes', batteryLow: 'Guardian battery low', batteryCritical: 'Guardian battery very low', hot: 'Guardian phone is hot',
};
const CALM = new Set(['ok', 'sim']);

// One status line for the family phone: { level, text, detail }. Level is calm, notice or escalate.
export function guardianLine(hb, st) {
  if (st.state === 'waiting') return { level: 'idle', text: 'Waiting for the guardian', detail: '' };
  if (st.state === 'offline') return { level: 'escalate', text: 'Guardian offline', detail: `Nothing for ${st.agoS} s. Still trying to reach it.` };
  if (st.state === 'late') return { level: 'notice', text: `No word from the guardian for ${st.agoS} s`, detail: 'Checking the link.' };
  const health = HEALTH[hb?.health] || HEALTH.ok;
  const known = hb && typeof hb.battery === 'number';
  const low = known && hb.battery < 0.2 && hb.charging === false;
  const battery = known ? `Battery ${Math.round(hb.battery * 100)}%${hb.charging ? ', charging' : hb.charging === false ? ', not charging' : ''}.` : '';
  const level = low || (hb?.health && !CALM.has(hb.health)) ? 'notice' : 'calm';
  const fps = typeof hb?.fps === 'number' && hb.fps > 0 ? `${Math.round(hb.fps)} fps.` : '';
  return { level, text: `${health}, ${st.agoS} s ago`, detail: [fps, battery].filter(Boolean).join(' ') };
}

// How a family phone shows an alert (FEATURES C1): a banner for a notice, the whole screen for the rest. Escalate
// and SOS ring again every 5 s until someone answers, for at most 5 minutes.
export const ALERT_UI = {
  notice: { word: 'Notice', takeover: false, buzz: [200], chime: 'notice', repeatMs: 0 },
  voice: { word: 'Nazar spoke', takeover: true, buzz: [300, 100, 300], chime: 'voice', repeatMs: 0 },
  escalate: { word: 'Check now', takeover: true, buzz: [600, 200, 600, 200, 600], chime: 'sos', repeatMs: 5000 },
  sos: { word: 'SOS', takeover: true, buzz: [600, 200, 600, 200, 600], chime: 'sos', repeatMs: 5000 },
};
export const RING_MAX_MS = 5 * 60 * 1000;
export const alertUi = level => ALERT_UI[level] || null;
// "4 s ago", "2 min ago", from this phone's own clock (the guardian's clock may differ).
export function agoText(rx, now) {
  const s = Math.max(0, Math.round((now - rx) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`;
}
// Whether a takeover should ring again now.
export function ringDue(ui, rx, lastRing, now) {
  return !!ui?.repeatMs && now - rx < RING_MAX_MS && now - lastRing >= ui.repeatMs;
}

// Live view (FEATURES C7): off by default, phone to phone only, 60 s with one "+60 s", at most two viewers.
export const VIEW = { secs: 60, extendS: 60, maxViewers: 2, width: 640, height: 360, fps: 15 };
// Whether the guardian can show the room to one more phone now.
export function viewDecision({ enabled, viewers = 0, hasVideo }) {
  if (!enabled) return { ok: false, reason: 'off' };
  if (!hasVideo) return { ok: false, reason: 'novideo' };
  if (viewers >= VIEW.maxViewers) return { ok: false, reason: 'busy' };
  return { ok: true, reason: '' };
}
// The path a WebRTC link settled on, from its getStats() reports: 'direct' (phone to phone, through the home router
// at most), 'relay' (through a relay server, which WebRTC falls back to when the phones cannot reach each other) or
// 'unknown' (not connected yet). Camera pictures go only on 'direct': no video ever goes to a server.
export function routeOf(reports) {
  const byId = new Map(reports.map(r => [r.id, r]));
  let pair = null;
  for (const r of reports) if (r.type === 'transport' && r.selectedCandidatePairId) pair = byId.get(r.selectedCandidatePairId) || pair;
  pair ||= reports.find(r => r.type === 'candidate-pair' && r.state === 'succeeded' && (r.selected || r.nominated)) || null;
  const l = pair && byId.get(pair.localCandidateId), rm = pair && byId.get(pair.remoteCandidateId);
  if (!l || !rm) return 'unknown';
  return l.candidateType === 'relay' || rm.candidateType === 'relay' ? 'relay' : 'direct';
}
export const VIEW_DENIED = {
  off: 'Live view is off on the guardian phone.',
  novideo: 'The guardian has no picture to show right now.',
  busy: 'Two phones are already viewing. Try again in a minute.',
  direct: 'Live view needs a direct connection. Alerts still work.',
};
// The line shown in the room while anyone is viewing: "Papa is viewing", "Papa and Mum are viewing".
export function viewerLine(names) {
  const n = [...new Set(names.filter(Boolean))];
  if (!n.length) return '';
  return n.length === 1 ? `${n[0]} is viewing` : `${n.slice(0, -1).join(', ')} and ${n.at(-1)} are viewing`;
}
// Seconds left in a view that started at `at` (ms), with the extension if it was asked for.
export const viewLeft = (at, extended, now) => Math.max(0, Math.ceil((at + (VIEW.secs + (extended ? VIEW.extendS : 0)) * 1000 - now) / 1000));

// The family home headline (DESIGN 4.5): while the guardian is only watching and the child is in its view, "Aaru is
// safe." over the guardian's own sentence; anything else shows the guardian's status as it is. people: frame people.
export function homeLine(st = {}, people = [], child = 'Your child') {
  const quiet = (st.level === 'calm' || st.level === 'watch') && st.title === 'Watching';
  if (quiet && people.some(p => p.r === 'c')) return { level: st.level, title: `${child} is safe.`, detail: st.detail || '' };
  return { level: st.level || 'idle', title: st.title || 'Watching', detail: st.detail || '' };
}
