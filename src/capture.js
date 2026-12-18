// Event recordings on the guardian phone (FEATURES C8): small snapshots from 5 s before each alert until 5 s after
// it, plus a short video if the family chose it. Saved in this browser only (IndexedDB) and deleted after 7 days.
// The demo room keeps them in memory for the tour. Nothing here is ever sent to a server.
import { REC, Ring, Clip, toPrune } from './recordings.js';
import { idb } from './idb.js';

const VIDEO_TYPES = ['video/webm;codecs=vp8', 'video/webm'];
export const clearRecordings = () => idb.clear('rec').catch(() => {});

export class Capture {
  // mode: 'off' | 'snaps' | 'video'. stream(): a fresh MediaStream to record video from.
  constructor({ mode = 'off', persist = false, stream = null, onError = null } = {}) {
    Object.assign(this, { mode, persist, stream, onError });
    this.ring = new Ring(); this.clips = new Map(); this.saved = new Map(); this.last = -1e9; this.busy = false; this.gen = 0;
    this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d');
  }
  setMode(mode) {
    this.mode = mode;
    if (mode === 'off') { this.ring.clear(); for (const c of [...this.clips.values()]) this.finish(c); }
  }

  // Called for every drawn frame with the picture's region of `src` in its own pixels; keeps one every 500 ms.
  frame(now, src, sx, sy, sw, sh) {
    if (this.mode === 'off' || !(sw > 0 && sh > 0)) return;
    if (now < this.last) { this.ring.clear(); this.last = -1e9; }   // the demo clock restarted
    if (this.busy || now - this.last < 1000 / REC.fps) return;
    this.last = now; this.busy = true;
    const w = REC.width, h = Math.round(w * sh / sw);
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    try { this.cx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h); } catch { this.busy = false; return; }
    this.cv.toBlob(blob => {
      this.busy = false;
      if (!blob || this.mode === 'off') return;
      const f = { t: now, blob, size: blob.size };
      this.ring.push(f);
      for (const c of [...this.clips.values()]) { c.add(f); if (c.done) this.finish(c); }
    }, 'image/jpeg', REC.quality);
  }

  // An alert began (notice or higher, SOS, alarm): keep the last 5 s and what follows.
  start(id, now, meta = {}) {
    if (this.mode === 'off' || !id || this.clips.has(id) || this.saved.has(id)) return;
    const c = new Clip(id, now, this.ring, { ...meta, wall: Date.now() });
    this.clips.set(id, c);
    if (this.mode === 'video') this.startVideo(c);
  }
  end(id, now) { const c = this.clips.get(id); if (c) { c.end(now); if (c.check(now)) this.finish(c); } }
  // Called often: saves the clips whose 5 s after the alert have passed, even if no frame came since (privacy on,
  // setup open, camera lost).
  tick(now) { for (const c of [...this.clips.values()]) if (c.check(now)) this.finish(c); }
  // Saves every open clip as it is: the demo ended, or the screen is left.
  settle() { for (const c of [...this.clips.values()]) this.finish(c); }

  startVideo(c) {
    const type = VIDEO_TYPES.find(t => globalThis.MediaRecorder?.isTypeSupported?.(t));
    let stream = null;
    try { stream = type ? this.stream?.() : null; } catch {}
    if (!stream) return;
    try {
      const chunks = [], mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: REC.videoBps });
      mr.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      c.video = new Promise(res => {
        mr.onstop = () => { for (const t of stream.getTracks()) t.stop(); res(chunks.length ? new Blob(chunks, { type: 'video/webm' }) : null); };
      });
      c.mr = mr;
      mr.start(1000);
      c.mrT = setTimeout(() => this.stopRec(c), REC.videoMaxS * 1000);
    } catch { for (const t of stream.getTracks()) t.stop(); c.video = null; }
  }
  stopRec(c) { clearTimeout(c.mrT); try { if (c.mr && c.mr.state !== 'inactive') c.mr.stop(); } catch {} }
  // "Stick figures only" turned on: a video being recorded stops here; what came before is kept.
  stopVideo() { for (const c of this.clips.values()) this.stopRec(c); }

  async finish(c) {
    if (c.saving) return;
    c.saving = true; c.done = true;
    this.clips.delete(c.id);
    const gen = this.gen;
    let video = null;
    if (c.video) { this.stopRec(c); video = await Promise.race([c.video, new Promise(r => setTimeout(() => r(null), 3000))]); }
    if (gen !== this.gen || (!c.frames.length && !video)) return;   // deleted meanwhile, or nothing to keep
    const rec = {
      key: `${c.meta.wall}-${c.id}`, eid: c.id, at: c.meta.wall, t0: c.at, title: c.meta.title || '', level: c.meta.level || '',
      frames: c.frames.map(f => ({ t: f.t, blob: f.blob })), video, bytes: c.bytes + (video?.size || 0),
    };
    if (!this.persist) {
      this.saved.set(c.id, rec);
      while (this.saved.size > 12) this.saved.delete(this.saved.keys().next().value);
      return;
    }
    try {
      await idb.put('rec', rec.key, rec);
      if (gen !== this.gen) { await idb.del('rec', rec.key); return; }
      this.saved.set(c.id, rec.key); await this.prune();
    } catch (e) { this.onError?.(e); }
  }
  // Saves every clip still open, as it is (leaving the screen).
  async flush() { await Promise.all([...this.clips.values()].map(c => this.finish(c))); this.mode = 'off'; this.ring.clear(); }

  // The recording of this session's event, or null.
  async recording(eid) {
    const r = this.saved.get(eid);
    if (!r || typeof r !== 'string') return r || null;
    try { return (await idb.get('rec', r)) || null; } catch { return null; }
  }
  async list() {
    if (!this.persist) return [...this.saved.values()];
    try { return await idb.all('rec'); } catch { return []; }
  }
  async prune() {
    const list = (await idb.all('rec')).map(r => ({ id: r.key, at: r.at, bytes: r.bytes }));
    let cap = REC.capBytes;
    try { const e = await navigator.storage?.estimate?.(); if (e?.quota) cap = Math.min(cap, e.quota * 0.2); } catch {}
    for (const k of toPrune(list, Date.now(), cap)) await idb.del('rec', k);
  }
  // Deletes every recording, including clips still open or being saved: nothing from before reappears later.
  async clearAll() {
    this.gen++;
    for (const c of this.clips.values()) { c.saving = true; this.stopRec(c); }
    this.clips.clear(); this.ring.clear(); this.saved.clear();
    if (this.persist) await clearRecordings();
  }
}
