// Family phones: alerts, "I'm going" and a live stick-figure view.
// The prototype pairs browsers with WebRTC (PeerJS); the Android design uses Bluetooth and Wi-Fi Direct.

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

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => ALPH[b % ALPH.length]).join('');
export const cleanCode = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6);

export class FamilyHost {
  constructor() { this.peer = null; this.conns = new Map(); this.code = null; this.h = {}; this.ready = false; }

  async start(h, tries = 0) {
    this.h = h;
    const Peer = await loadPeer();
    this.code = newCode();
    return new Promise((resolve, reject) => {
      const peer = new Peer(PREFIX + this.code, { debug: 0 });
      this.peer = peer;
      peer.on('open', () => { this.ready = true; resolve(this.code); });
      peer.on('connection', conn => this._accept(conn));
      peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch {} });
      peer.on('error', err => {
        if (err.type === 'unavailable-id' && tries < 3) { try { peer.destroy(); } catch {} this.start(h, tries + 1).then(resolve, reject); }
        else if (!this.ready) reject(err);
        else h.onError?.(err);
      });
    });
  }

  // One link per family phone: a phone that dials again replaces its old link, so nothing arrives twice,
  // and the old link closing later does not remove the new one.
  _accept(conn) {
    conn.on('open', () => {
      const old = this.conns.get(conn.peer);
      const entry = { conn, name: (conn.metadata && conn.metadata.name) || 'Family phone' };
      this.conns.set(conn.peer, entry);
      if (old && old.conn !== conn) { try { old.conn.close(); } catch {} }
      else this.h.onJoin?.(entry);
    });
    conn.on('data', msg => { const e = this.conns.get(conn.peer); if (e?.conn === conn) this.h.onMessage?.(msg, e); });
    conn.on('close', () => {
      const e = this.conns.get(conn.peer);
      if (e?.conn !== conn) return;
      this.conns.delete(conn.peer);
      this.h.onLeave?.(e);
    });
    conn.on('error', () => {});
  }

  send(msg) { for (const { conn } of this.conns.values()) if (conn.open) { try { conn.send(msg); } catch {} } }
  get count() { return this.conns.size; }
  names() { return [...this.conns.values()].map(c => c.name); }
  stop() { try { this.peer?.destroy(); } catch {} this.peer = null; this.conns.clear(); this.ready = false; }
}

export class FamilyClient {
  constructor() { this.peer = null; this.conn = null; this.code = ''; this.name = ''; this.h = {}; this.closed = false; this.retry = null; }

  async connect(code, name, h) {
    this.code = code; this.name = name; this.h = h; this.closed = false;
    const Peer = await loadPeer();
    await new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      this.peer = peer;
      peer.on('open', () => resolve());
      peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch {} });
      peer.on('error', e => {
        if (e.type === 'peer-unavailable') { h.onStatus?.('missing'); this._later(); }
        else if (!this.conn) reject(e);
        else h.onStatus?.('error');
      });
    });
    this._dial();
  }

  // Only the newest link counts: an older one that opens late is closed and its messages are ignored.
  _dial() {
    if (this.closed || !this.peer) return;
    clearTimeout(this.retry);
    const prev = this.conn;
    this.conn = null;
    try { prev?.close(); } catch {}
    this.h.onStatus?.('connecting');
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true, metadata: { name: this.name } });
    this.conn = conn;
    const live = () => this.conn === conn;
    const timer = setTimeout(() => { if (live() && !conn.open) this._later(); }, 9000);
    conn.on('open', () => {
      clearTimeout(timer);
      if (!live()) { try { conn.close(); } catch {} return; }
      this.h.onStatus?.('open');
      try { conn.send({ type: 'join', name: this.name }); } catch {}
    });
    conn.on('data', m => { if (live()) this.h.onMessage?.(m); });
    conn.on('close', () => { clearTimeout(timer); if (live()) { this.h.onStatus?.('closed'); this._later(); } });
    conn.on('error', () => {});
  }

  _later() { if (this.closed) return; clearTimeout(this.retry); this.retry = setTimeout(() => this._dial(), 3000); }
  send(m) { try { if (this.conn?.open) this.conn.send(m); } catch {} }
  close() { this.closed = true; clearTimeout(this.retry); try { this.peer?.destroy(); } catch {} this.peer = null; }
}
