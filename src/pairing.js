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
  moved: 'Guardian phone moved', batteryLow: 'Guardian battery low', batteryCritical: 'Guardian battery very low', hot: 'Guardian phone is hot',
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
  return { level, text: `${health}, ${st.agoS} s ago`, detail: battery };
}
