// In-room intervention: the child's name, a short call and a familiar rhyme. Plus alert tones and vibration.

export class Voice {
  constructor() { this.ctx = null; this.voices = []; this.unlocked = false; this.clip = null; }

  unlock() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.ctx.resume();
    } catch {}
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

  playClip() {
    if (!this.clip) return { started: Promise.resolve(null), ended: Promise.resolve() };
    const a = new Audio(this.clip);
    let rs, re;
    const started = new Promise(r => { rs = r; }), ended = new Promise(r => { re = r; });
    a.onplaying = () => rs(performance.now());
    a.onended = () => { rs(null); re(); };
    a.onerror = () => { rs(null); re(); };
    a.play().catch(() => { rs(null); re(); });
    setTimeout(re, 8000);
    return { started, ended };
  }

  // Returns a promise for the moment sound starts (for frame-to-voice latency).
  alert({ text, lang, rhyme = true, useClip = false }) {
    const r = useClip && this.clip ? this.playClip() : this.speak(text, lang);
    let done = false;
    const go = () => { if (!done) { done = true; if (rhyme) this.rhyme(); } };
    r.ended.then(go);
    return r.started;
  }

  // "Twinkle, Twinkle, Little Star" (traditional melody, public domain).
  rhyme() {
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

  vibrate(p) { try { navigator.vibrate?.(p); } catch {} }

  async record(seconds = 3) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream), chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise(r => { rec.onstop = r; });
    rec.start();
    await new Promise(r => setTimeout(r, seconds * 1000));
    rec.stop();
    await stopped;
    stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  }
}
