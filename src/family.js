// Family phones: alerts, "I'm going" and a live stick-figure view, linked phone to phone with WebRTC (PeerJS).
// The guardian keeps its code, so paired phones find it again after a restart; it sends a heartbeat every 10 s.
import { HEARTBEAT, recipients, routeOf } from './pairing.js';

const PEERJS = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js';
const PREFIX = 'nazar-guard-';
const ALPH = 'abcdefghjkmnpqrstuvwxyz23456789';
let loading = null;

function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (!loading) {
    loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = PEERJS; s.async = true;
      s.onload = () => res(window.Peer);
      s.onerror = () => { loading = null; rej(new Error('Could not load the pairing library. Check the internet connection.')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

// The route of a WebRTC connection (see routeOf in pairing.js).
async function route(pc) { try { return pc ? routeOf([...(await pc.getStats()).values()]) : 'unknown'; } catch { return 'unknown'; } }

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => ALPH[b % ALPH.length]).join('');
export const cleanCode = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6);

export class FamilyHost {
  constructor() {
    this.peer = null; this.conns = new Map(); this.code = null; this.h = {}; this.ready = false; this.stopped = false;
    this.version = 0; this.beat = 0;
  }

  // Starts the link under `code`. After a reload or a dropped connection the old id can stay taken for a while,
  // so a taken id is tried again every 5 s for up to 2 minutes. h: onJoin, onLeave, onMessage, onChange, onWait,
  // onError, heartbeat() (the guardian's state for the heartbeat).
  async start(h, code = newCode(), tries = 0) {
    this.h = h; this.code = code;
    const Peer = await loadPeer();
    return new Promise((resolve, reject) => {
      const peer = new Peer(PREFIX + code, { debug: 0 });
      this.peer = peer;
      peer.on('open', () => {
        this.ready = true;
        clearInterval(this.beat);
        this.beat = setInterval(() => { this.beatAt = Date.now(); this.send(this.heartbeat()); }, HEARTBEAT.everyMs);
        resolve(code);
      });
      peer.on('connection', conn => this._accept(conn));
      peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch {} });
      peer.on('error', err => {
        if (err.type === 'unavailable-id' && !this.ready && tries < 24) {
          try { peer.destroy(); } catch {}
          h.onWait?.(tries + 1);
          setTimeout(() => { if (this.stopped) reject(new Error('stopped')); else this.start(h, code, tries + 1).then(resolve, reject); }, 5000);
        }
        else if (!this.ready) reject(err);
        else h.onError?.(err);
      });
    });
  }

  heartbeat() { return { type: 'hb', at: Date.now(), ...(this.h.heartbeat?.() || {}) }; }
  changed() { this.version++; this.h.onChange?.(); }

  // One link per family phone: a phone that dials again replaces its old link, so nothing arrives twice,
  // and the old link closing later does not remove the new one.
  _accept(conn) {
    conn.on('open', () => {
      const old = this.conns.get(conn.peer), meta = conn.metadata || {};
      const entry = { conn, name: String(meta.name || 'Family phone').slice(0, 24), presence: meta.presence === 'away' ? 'away' : 'home', rtt: null, testAt: null };
      this.conns.set(conn.peer, entry);
      if (old && old.conn !== conn) { try { old.conn.close(); } catch {} }
      else this.h.onJoin?.(entry);
      this.to(entry, this.heartbeat());
      this.changed();
    });
    conn.on('data', msg => {
      const e = this.conns.get(conn.peer);
      if (e?.conn !== conn || !msg || typeof msg !== 'object') return;
      if (msg.type === 'presence') { e.presence = msg.presence === 'away' ? 'away' : 'home'; this.changed(); return; }
      if (msg.type === 'test-ack') { if (msg.id === this.testId && e.testAt != null && e.rtt == null) { e.rtt = Date.now() - e.testAt; this.changed(); } return; }
      this.h.onMessage?.(msg, e);
    });
    conn.on('close', () => {
      const e = this.conns.get(conn.peer);
      if (e?.conn !== conn) return;
      this.conns.delete(conn.peer);
      this.h.onLeave?.(e);
      this.changed();
    });
    conn.on('error', () => {});
  }

  to(e, msg) { if (e.conn.open) { try { e.conn.send(msg); } catch {} } }
  send(msg) { for (const e of this.conns.values()) this.to(e, msg); }
  // Alerts go by presence: see recipients() in pairing.js.
  // `to`: one phone's peer id (the family member who said they are watching); otherwise by level and presence.
  sendAlert(al) {
    const only = al.to && this.conns.get(al.to);
    for (const e of only ? [only] : recipients(al.level, [...this.conns.values()])) this.to(e, { type: 'alert', ...al });
  }
  // A test alert to every phone; each answers at once, and phones() then holds its round trip in ms.
  test() {
    this.testId = 't' + Date.now().toString(36);
    const at = Date.now();
    for (const e of this.conns.values()) { e.rtt = null; e.testAt = at; }
    this.send({ type: 'test', id: this.testId, at });
    this.changed();
  }
  get count() { return this.conns.size; }
  names() { return [...this.conns.values()].map(c => c.name); }
  phones() { return [...this.conns.values()].map(({ name, presence, rtt, testAt }) => ({ name, presence, rtt, testAt })); }
  phone(peer) { return this.conns.get(peer) || null; }
  // True when the link to this phone runs phone to phone, with no relay server in between.
  async direct(peerId) { return (await route(this.conns.get(peerId)?.conn.peerConnection)) === 'direct'; }
  // Live view (FEATURES C7): a media call to one phone. The picture is held back until the call is known to run phone
  // to phone, and checked every second after; a call through a relay server ends with onEnd('direct'), so no video
  // ever goes to a server. Returns false if it could not start.
  call(peerId, stream, onEnd) {
    let c = null;
    try {
      c = this.peer?.call(peerId, stream);
      const pc = c?.peerConnection, senders = pc?.getSenders?.().filter(s => s.track) || [];
      if (!senders.length) { try { c?.close(); } catch {} return false; }
      const held = senders.map(s => [s, s.track]);
      for (const [s] of held) s.replaceTrack(null).catch(() => {});
      this.calls ??= new Map();
      this.calls.get(peerId)?.close?.();
      this.calls.set(peerId, c);
      const t0 = Date.now();
      let shown = false;
      const done = why => { clearInterval(t); if (this.calls.get(peerId) === c) { this.calls.delete(peerId); onEnd?.(why); } };
      const t = setInterval(async () => {
        const r = await route(pc);
        if (this.calls.get(peerId) !== c) { clearInterval(t); return; }
        if (r === 'relay' || (r === 'unknown' && !shown && Date.now() - t0 > 12000)) { done('direct'); try { c.close(); } catch {} return; }
        if (r === 'direct' && !shown) { shown = true; for (const [s, tr] of held) s.replaceTrack(tr).catch(() => {}); }
      }, 1000);
      c.on('close', () => done()); c.on('error', () => done());
      return true;
    } catch { try { c?.close(); } catch {} return false; }
  }
  endCall(peerId) { const c = this.calls?.get(peerId); if (c) { this.calls.delete(peerId); try { c.close(); } catch {} } }
  toPeer(peerId, msg) { const e = this.conns.get(peerId); if (e) this.to(e, msg); }

  stop() {
    for (const id of [...(this.calls?.keys() || [])]) this.endCall(id);
    this.stopped = true; clearInterval(this.beat);
    try { this.peer?.destroy(); } catch {}
    this.peer = null; this.conns.clear(); this.ready = false;
  }
}

export class FamilyClient {
  constructor() {
    this.peer = null; this.conn = null; this.code = ''; this.name = ''; this.presence = 'home'; this.h = {};
    this.closed = false; this.retry = null; this.watch = 0; this.lastAt = null;
  }

  async connect(code, name, h, presence = 'home') {
    this.code = code; this.name = name; this.h = h; this.presence = presence; this.closed = false;
    const Peer = await loadPeer();
    await new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      this.peer = peer;
      peer.on('open', () => resolve());
      // Live view: the guardian calls; this phone answers without sending anything back.
      peer.on('call', call => {
        try { this.view?.close(); } catch {}
        this.view = call;
        call.on('stream', s => this.h.onView?.(s, call));
        call.on('close', () => { if (this.view === call) { this.view = null; this.h.onViewEnd?.(); } });
        call.on('error', () => { if (this.view === call) { this.view = null; this.h.onViewEnd?.('direct'); } });
        call.answer();
      });
      peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch {} });
      peer.on('error', e => {
        if (e.type === 'peer-unavailable') { h.onStatus?.('missing'); this._later(); }
        else if (!this.conn) reject(e);
        else h.onStatus?.('error');
      });
    });
    this._dial();
    this.watchdog();
  }

  // Only the newest link counts: an older one that opens late is closed and its messages are ignored.
  _dial() {
    if (this.closed || !this.peer) return;
    clearTimeout(this.retry);
    const prev = this.conn;
    this.conn = null;
    try { prev?.close(); } catch {}
    this.h.onStatus?.('connecting');
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true, metadata: { name: this.name, presence: this.presence } });
    this.conn = conn;
    const live = () => this.conn === conn;
    const timer = setTimeout(() => { if (live() && !conn.open) this._later(); }, 9000);
    conn.on('open', () => {
      clearTimeout(timer);
      if (!live()) { try { conn.close(); } catch {} return; }
      this.lastAt = Date.now();
      this.h.onStatus?.('open');
      try { conn.send({ type: 'join', name: this.name }); } catch {}
    });
    conn.on('data', m => {
      if (!live()) return;
      this.lastAt = Date.now();
      if (m?.type === 'test') { try { conn.send({ type: 'test-ack', id: m.id }); } catch {} }
      this.h.onMessage?.(m);
    });
    conn.on('close', () => { clearTimeout(timer); if (live()) { this.h.onStatus?.('closed'); this._later(); } });
    conn.on('error', () => {});
  }

  _later() { if (this.closed) return; clearTimeout(this.retry); this.retry = setTimeout(() => this._dial(), 3000); }
  send(m) { try { if (this.conn?.open) { this.conn.send(m); return true; } } catch {} return false; }
  setPresence(p) { this.presence = p === 'away' ? 'away' : 'home'; this.send({ type: 'presence', presence: this.presence }); }
  // An open link that has gone quiet for 40 s (no heartbeat) is dialled again.
  watchdog() {
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (!this.closed && this.conn?.open && this.lastAt != null && Date.now() - this.lastAt > HEARTBEAT.offlineMs) this._dial();
    }, 5000);
  }
  endView() { this.send({ type: 'view-end' }); try { this.view?.close(); } catch {} this.view = null; }
  close() { try { this.view?.close(); } catch {} this.view = null; this.closed = true; clearTimeout(this.retry); clearInterval(this.watch); try { this.peer?.destroy(); } catch {} this.peer = null; }
}
