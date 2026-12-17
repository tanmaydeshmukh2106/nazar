// Encrypted alert relay for when phones cannot connect directly.
// The message is sealed with AES-GCM using a key that only the paired phones have (it travels in the QR code,
// in the part of the link after #, which never reaches a server). The relay (ntfy.sh) only ever sees ciphertext
// on a topic named from a hash of the pair code. It carries alerts only: never video, recordings or heartbeats.

export const RELAY_HOST = 'https://ntfy.sh';
const enc = new TextEncoder(), dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
export function fromB64(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const toB64url = bytes => toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function fromB64url(s) {
  const b = String(s).replace(/-/g, '+').replace(/_/g, '/');
  return fromB64(b + '='.repeat((4 - (b.length % 4)) % 4));
}

// 16 random bytes, base64url (22 characters): the key that goes into the pairing QR.
export const newKey = () => toB64url(crypto.getRandomValues(new Uint8Array(16)));

export async function sha256Hex(text) {
  const h = new Uint8Array(await subtle().digest('SHA-256', enc.encode(text)));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

// Topic on the relay: 'nz-' + first 20 hex characters of SHA-256(pair code).
export const topicFor = async code => 'nz-' + (await sha256Hex(String(code))).slice(0, 20);

export async function importKey(keyB64url) {
  const raw = fromB64url(keyB64url);
  if (raw.length !== 16) throw new Error('relay key must be 16 bytes');
  return subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

// base64(iv ‖ AES-GCM(JSON)), with a fresh 12-byte iv for every message.
export async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return toB64(out);
}

// Returns the message, or null for anything that was not sealed with this key (or was changed on the way).
export async function unseal(key, b64) {
  try {
    const all = fromB64(String(b64).trim());
    if (all.length < 12 + 16) return null;
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12));
    return JSON.parse(dec.decode(pt));
  } catch { return null; }
}

// Remembers message ids for a while, so an alert that arrives both directly and through the relay shows once.
export class Seen {
  constructor(ttlMs = 10 * 60 * 1000) { this.ttl = ttlMs; this.ids = new Map(); }
  first(id, now = Date.now()) {
    for (const [k, t] of this.ids) if (now - t > this.ttl) this.ids.delete(k);
    if (id == null) return true;
    if (this.ids.has(id)) return false;
    this.ids.set(id, now);
    return true;
  }
}

export class Relay {
  constructor(code, keyB64url, { host = RELAY_HOST } = {}) {
    this.code = code; this.keyText = keyB64url; this.host = host;
    this.key = null; this.topic = null; this.es = null; this.status = 'off'; this.seen = new Seen();
    this.sent = 0; this.received = 0; this.lastError = '';
  }

  async _ready() {
    if (!this.key) this.key = await importKey(this.keyText);
    if (!this.topic) this.topic = await topicFor(this.code);
  }

  // A plain POST with a text body: no custom headers, so the browser sends no CORS preflight.
  async send(msg) {
    await this._ready();
    const body = await seal(this.key, msg);
    const r = await fetch(`${this.host}/${this.topic}`, { method: 'POST', body });
    if (!r.ok) { this.lastError = `relay answered ${r.status}`; throw new Error(this.lastError); }
    this.sent++;
    if (msg && msg.id != null) this.seen.first(msg.id);
    return r.status;
  }

  // Calls onMessage(msg, info) for every message sealed with our key. Our own messages are skipped unless
  // `echo` is set (the lab uses echo to time a round trip with a single phone).
  async listen(onMessage, { echo = false, onStatus } = {}) {
    await this._ready();
    this.stop();
    const es = new EventSource(`${this.host}/${this.topic}/sse`);
    this.es = es;
    const set = s => { this.status = s; onStatus?.(s); };
    set('connecting');
    es.onopen = () => set('open');
    es.onerror = () => set(es.readyState === 2 ? 'closed' : 'retrying');
    es.onmessage = async ev => {
      let outer;
      try { outer = JSON.parse(ev.data); } catch { return; }
      if (outer.event && outer.event !== 'message') return;
      const msg = await unseal(this.key, outer.message || '');
      if (!msg) return;
      const fresh = this.seen.first(msg.id);
      if (!fresh && !echo) return;
      this.received++;
      onMessage(msg, { relayTime: outer.time, receivedAt: Date.now() });
    };
    return this;
  }

  stop() { try { this.es?.close(); } catch {} this.es = null; this.status = 'off'; }
}
