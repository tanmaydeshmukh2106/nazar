// The parent's recorded voice (FEATURES A6). Records one take at a time, trims and levels it (src/clip.js) and keeps
// it in IndexedDB on this phone. Recordings never leave the phone.
import { TAKES, processClip, toMono, toDb } from './clip.js';
import { idb } from './idb.js';

const STORE = 'voice';
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export class VoiceBank {
  constructor() {
    this.clips = {};          // id -> { id, pcm: Float32Array, rate, ms, at }
    this.stored = true;       // false when the browser would not keep them (they last for this session only)
    this.busy = null;         // the take being recorded: { id, stop }
    this.subs = new Set();
  }

  onChange(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
  changed() { for (const fn of this.subs) { try { fn(); } catch {} } }
  has(id) { return !!this.clips[id]; }
  get count() { return Object.keys(this.clips).length; }

  async load() {
    try {
      const all = await idb.all(STORE);
      this.clips = {};
      for (const c of all) if (TAKES[c?.id] && c.pcm?.length && c.rate) this.clips[c.id] = c;
    } catch { this.stored = false; }
    this.changed();
    return this.clips;
  }

  // Records one take with the given (running) AudioContext. Resolves { clip } or { why }: 'denied', 'nomic', 'busy',
  // 'quiet', 'short' or 'failed'. onLevel(dB) and onTime(seconds, max) are called about 20 times a second.
  async record(id, ctx, { onLevel, onTime } = {}) {
    if (this.busy) return { why: 'busy' };
    const take = TAKES[id];
    if (!take || !ctx) return { why: 'failed' };
    this.busy = { id, stop: null };
    this.changed();
    try {
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (e) { return { why: /NotAllowed|Security/.test(e?.name || '') ? 'denied' : 'nomic' }; }
      const blob = await this.capture(stream, take, ctx, onLevel, onTime);
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const x = toMono(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)));
      const r = processClip(x, buf.sampleRate);
      if (r.why) return { why: r.why };
      const clip = { id, pcm: r.pcm, rate: r.rate, ms: r.ms, at: Date.now() };
      this.clips[id] = clip;
      try { await idb.put(STORE, id, clip); this.stored = true; } catch { this.stored = false; }
      return { clip };
    } catch (e) {
      return { why: 'failed', detail: String(e?.message || e) };
    } finally {
      this.busy = null;
      this.changed();
    }
  }

  // Ends the take being recorded now (a second tap on its button).
  stop() { this.busy?.stop?.(); }

  capture(stream, take, ctx, onLevel, onTime) {
    return new Promise((resolve, reject) => {
      const type = TYPES.find(t => globalThis.MediaRecorder?.isTypeSupported?.(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks = [];
      const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      const buf = new Float32Array(an.fftSize), t0 = performance.now();
      let heard = false, quietSince = null, ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(timer);
        try { if (rec.state !== 'inactive') rec.stop(); } catch {}
      };
      const cleanup = () => {
        clearInterval(timer);
        try { src.disconnect(); } catch {}
        stream.getTracks().forEach(t => t.stop());
      };
      // Stops at the time limit, or once the voice has been heard and then paused.
      const timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        const db = toDb(Math.sqrt(s / buf.length)), t = performance.now() - t0;
        onLevel?.(db);
        onTime?.(t / 1000, take.maxS);
        if (db > -35) { heard = true; quietSince = null; }
        else if (heard && db < -45) { quietSince ??= t; if (t - quietSince >= take.pauseMs) end(); }
        else quietSince = null;
        if (t >= take.maxS * 1000) end();
      }, 50);
      this.busy.stop = end;
      rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      rec.onstop = () => { cleanup(); resolve(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })); };
      rec.onerror = e => { cleanup(); reject(e?.error || new Error('Recording failed')); };
      rec.start();
    });
  }

  async remove(id) {
    delete this.clips[id];
    try { await idb.del(STORE, id); } catch {}
    this.changed();
  }

  async clear() {
    this.clips = {};
    try { await idb.clear(STORE); } catch {}
    this.changed();
  }
}
