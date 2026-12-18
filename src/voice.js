// In-room intervention: the child's name, a short call and a familiar rhyme. Plus alert tones and vibration.
// The call is the parent's own recorded voice when there is one (src/voicebank.js), else the phone's voice.

const none = () => ({ started: Promise.resolve(null), ended: Promise.resolve() });

export class Voice {
  constructor() { this.ctx = null; this.voices = []; this.unlocked = false; this.buffers = {}; this.playing = []; }

  context() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} }
    return this.ctx;
  }
  // Sound can play now: a tap has unlocked it on this page.
  get ready() { return this.ctx?.state === 'running'; }

  unlock() {
    try { this.context()?.resume(); } catch {}
    if ('speechSynthesis' in window) {
      const load = () => { this.voices = speechSynthesis.getVoices(); };
      load();
      speechSynthesis.onvoiceschanged = load;
      try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
    }
    this.unlocked = true;
  }

  hasHindi() { return this.voices.some(v => /^hi/i.test(v.lang)); }

  pick(lang) {
    if (lang === 'hi') return this.voices.find(v => /^hi/i.test(v.lang)) || null;
    return this.voices.find(v => /^en[-_]IN/i.test(v.lang)) || this.voices.find(v => /^en/i.test(v.lang)) || null;
  }

  speak(text, lang) {
    if (!('speechSynthesis' in window)) return { started: Promise.resolve(null), ended: Promise.resolve() };
    const u = new SpeechSynthesisUtterance(text), v = this.pick(lang);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    u.rate = lang === 'hi' ? 0.95 : 1; u.pitch = 1.1; u.volume = 1;
    let rs, re;
    const started = new Promise(r => { rs = r; }), ended = new Promise(r => { re = r; });
    u.onstart = () => rs(performance.now());
    u.onend = () => { rs(null); re(); };
    u.onerror = () => { rs(null); re(); };
    try { speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { rs(null); re(); }
    setTimeout(() => rs(null), 2500);
    setTimeout(re, 6000);
    return { started, ended };
  }

  // Recorded takes ({ id: { pcm, rate } }) as audio buffers, built once so playback starts at once.
  setClips(clips) {
    this.buffers = {};
    for (const [id, c] of Object.entries(clips || {})) {
      try {
        const b = new AudioBuffer({ length: c.pcm.length, sampleRate: c.rate, numberOfChannels: 1 });
        b.copyToChannel(c.pcm, 0);
        this.buffers[id] = b;
      } catch {}
    }
  }
  has(id) { return !!this.buffers[id]; }

  // Plays takes back to back with `gap` seconds between them. `started` resolves with the time sound leaves the
  // speaker (null if sound is locked), `ended` when the last take ends.
  playClips(ids, gap = 0.6) {
    const ctx = this.ctx, bufs = ids.map(id => this.buffers[id]).filter(Boolean);
    if (!bufs.length || !ctx || ctx.state !== 'running') return none();
    this.stopClips();
    const t0 = ctx.currentTime + 0.01;
    let t = t0;
    for (const b of bufs) {
      const src = ctx.createBufferSource();
      src.buffer = b; src.connect(ctx.destination); src.start(t);
      src.onended = () => { this.playing = this.playing.filter(x => x !== src); };
      this.playing.push(src);
      t += b.duration + gap;
    }
    const lag = 10 + ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000, total = (t - gap - t0) * 1000;
    return { started: Promise.resolve(performance.now() + lag), ended: new Promise(r => setTimeout(r, total + 20)) };
  }
  play(id) { return this.playClips([id]); }
  stopClips() { for (const s of this.playing) { try { s.stop(); } catch {} } this.playing = []; }
  stop() { this.stopClips(); try { speechSynthesis.cancel(); } catch {} }

  // The call: the parent's stop and come-here takes 0.6 s apart, else the phone speaks `text`.
  call({ text, lang, clips = true }) {
    if (clips && this.buffers.stop) return this.playClips(['stop', 'come'], 0.6);
    return this.speak(text, lang);
  }

  // Draws the child away: the parent's rhyme or hum, else "Twinkle, Twinkle" on tones.
  rhyme(clips = true) {
    if (clips && this.buffers.rhyme) return this.playClips(['rhyme']);
    this.tune();
    return none();
  }

  // "Twinkle, Twinkle, Little Star" (traditional melody, public domain).
  tune() {
    const ctx = this.ctx;
    if (!ctx) return;
    const N = { C: 523.25, D: 587.33, E: 659.25, F: 698.46, G: 783.99, A: 880.0 };
    const seq = 'CCGGAAG FFEEDDC';
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < seq.length; i++) {
      const n = seq[i];
      const len = n === ' ' ? 0.18 : (i === seq.length - 1 || seq[i + 1] === ' ' ? 0.6 : 0.3);
      if (n !== ' ') this._tone(N[n], t, len, 0.28, 'triangle');
      t += len;
    }
  }

  chime(kind) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    if (kind === 'notice') { this._tone(659.25, t, 0.16, 0.2); this._tone(783.99, t + 0.18, 0.22, 0.2); }
    else if (kind === 'voice') { for (let i = 0; i < 3; i++) this._tone(880, t + i * 0.2, 0.14, 0.3, 'square'); }
    else { for (let i = 0; i < 6; i++) this._tone(i % 2 ? 660 : 880, t + i * 0.28, 0.26, 0.32, 'sawtooth'); }
  }

  _tone(freq, t, len, vol = 0.25, type = 'sine') {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + len * 0.95);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + len);
  }

  // Chrome allows vibration only after a tap on the page (and logs an error otherwise).
  vibrate(p) { try { if (navigator.userActivation?.hasBeenActive === false) return; navigator.vibrate?.(p); } catch {} }
}
