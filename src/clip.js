// Pure helpers for the parent's recorded voice (FEATURES A6): mix to mono, trim the silence at both ends and set the
// peak level, so every clip starts at once and plays equally loud. Samples are floats from -1 to 1.

// Frames of 20 ms count as sound at -45 dBFS or louder. In a noisy room the bar rises to 12 dB over the quietest
// tenth of the frames, but stays at least 15 dB under the loudest frame. 50 ms is kept on each side of the sound,
// with a 10 ms fade at each cut; the peak is set to -3 dBFS. Under 0.3 s of sound is too short to be a call, and a
// recording whose loudest frame is under 10 dB above its quiet frames (a fan, no voice) has no sound in it.
export const CLIP = { frameMs: 20, floorDb: -45, overNoiseDb: 12, underPeakDb: 15, minRangeDb: 10, keepMs: 50, fadeMs: 10, peakDb: -3, minMs: 300 };

// The three takes. The call is stop, then come here; the rhyme or hum draws the child away if they keep going.
// Recording stops at maxS, or once the voice has paused for pauseMs.
export const TAKES = {
  stop: { label: 'Stop', maxS: 4, pauseMs: 900 },
  come: { label: 'Come here', maxS: 4, pauseMs: 900 },
  rhyme: { label: 'Rhyme or hum', maxS: 8, pauseMs: 2000 },
};

export const toDb = x => (x > 0 ? 20 * Math.log10(x) : -Infinity);

export function toMono(channels) {
  if (channels.length === 1) return Float32Array.from(channels[0]);
  const n = channels[0].length, out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i] / channels.length;
  return out;
}

export function peak(x) {
  let p = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; }
  return p;
}

// RMS level of each frame in dBFS.
export function frameLevels(x, rate, frameMs = CLIP.frameMs) {
  const n = Math.max(1, Math.round(rate * frameMs / 1000)), db = [];
  for (let i = 0; i < x.length; i += n) {
    const end = Math.min(x.length, i + n);
    let s = 0;
    for (let j = i; j < end; j++) s += x[j] * x[j];
    db.push(toDb(Math.sqrt(s / (end - i))));
  }
  return { n, db };
}

// The level that counts as sound for these frame levels, or null when nothing stands out.
export function soundBar(db, opt = CLIP) {
  const f = db.filter(Number.isFinite).sort((a, b) => a - b);
  if (!f.length) return null;
  const quiet = f[Math.floor(f.length * 0.1)], loud = f[f.length - 1];
  if (loud - quiet < opt.minRangeDb) return null;
  return Math.max(opt.floorDb, Math.min(quiet + opt.overNoiseDb, loud - opt.underPeakDb));
}

// The sample range [start, end) from the first to the last frame with sound, widened by keepMs; null if none.
export function soundSpan(x, rate, opt = CLIP) {
  const { n, db } = frameLevels(x, rate, opt.frameMs), bar = soundBar(db, opt), keep = Math.round(rate * opt.keepMs / 1000);
  const first = bar == null ? -1 : db.findIndex(d => d >= bar);
  if (first < 0) return null;
  let last = db.length - 1;
  while (db[last] < bar) last--;
  return { start: Math.max(0, first * n - keep), end: Math.min(x.length, (last + 1) * n + keep), barDb: bar };
}

// Trimmed and levelled samples, or { why: 'quiet' } (no sound at all) or { why: 'short' }.
export function processClip(x, rate, opt = CLIP) {
  const span = soundSpan(x, rate, opt);
  if (!span) return { why: 'quiet' };
  const out = x.slice(span.start, span.end), ms = out.length / rate * 1000;
  if (ms < opt.minMs) return { why: 'short', ms };
  const p = peak(out), g = p > 0 ? Math.pow(10, opt.peakDb / 20) / p : 1;
  const fade = Math.min(Math.round(rate * opt.fadeMs / 1000), out.length >> 1);
  for (let i = 0; i < out.length; i++) {
    const e = Math.min(1, (i + 1) / (fade + 1), (out.length - i) / (fade + 1));
    out[i] *= g * e;
  }
  return { pcm: out, rate, ms: Math.round(ms), gainDb: +toDb(g).toFixed(1) };
}
