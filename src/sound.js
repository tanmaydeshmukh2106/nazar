// Sound cues with YAMNet: running water, a thud, crying, a smoke alarm. On-device, nothing recorded.
import { CFG, SOUND_GROUPS } from './config.js';

export const AUDIO_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@0.10.14';
export const YAMNET = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';

export class SoundCues {
  constructor() { this.on = false; this.clf = null; this.ctx = null; this.stream = null; this.proc = null; this.top = ''; this.last = {}; this.recent = []; }

  // onCue(group, label, score) for the sound groups Nazar acts on; onScores(categories) for every second of audio.
  async start(onCue, onScores) {
    if (!this.clf) {
      const lib = await import(`${AUDIO_BASE}/audio_bundle.mjs`);
      const fs = await lib.FilesetResolver.forAudioTasks(`${AUDIO_BASE}/wasm`);
      this.clf = await lib.AudioClassifier.createFromOptions(fs, { baseOptions: { modelAssetPath: YAMNET }, maxResults: 5 });
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    this.ctx = new AudioContext({ sampleRate: 16000 });
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.proc = this.ctx.createScriptProcessor(16384, 1, 1);
    this.proc.onaudioprocess = e => {
      let res;
      try { res = this.clf.classify(e.inputBuffer.getChannelData(0), this.ctx.sampleRate); } catch { return; }
      const cats = res?.[res.length - 1]?.classifications?.[0]?.categories || [];
      this.top = cats[0] ? `${cats[0].categoryName} (${Math.round(cats[0].score * 100)}%)` : '';
      onScores?.(cats);
      const now = performance.now();
      // The last 30 s of results, for the self-test's clap.
      this.recent.push({ at: now, cats: cats.map(c => ({ name: c.categoryName, score: c.score })) });
      while (this.recent.length && now - this.recent[0].at > 30000) this.recent.shift();
      for (const [group, names] of Object.entries(SOUND_GROUPS)) {
        const hit = cats.find(c => names.includes(c.categoryName) && c.score >= CFG.sound.minScore);
        if (hit && now - (this.last[group] || -1e9) > 1500) { this.last[group] = now; onCue(group, hit.categoryName, hit.score); }
      }
    };
    src.connect(this.proc);
    this.proc.connect(this.ctx.destination);
    this.on = true;
  }

  // Whether any of the named sounds scored at least `min` since `since` (a performance.now() time).
  heardSince(names, since, min = 0.2) {
    return this.recent.some(r => r.at >= since && r.cats.some(c => names.includes(c.name) && c.score >= min));
  }

  stop() {
    this.recent = [];
    try { this.proc?.disconnect(); } catch {}
    try { this.stream?.getTracks().forEach(t => t.stop()); } catch {}
    try { this.ctx?.close(); } catch {}
    this.proc = null; this.stream = null; this.ctx = null; this.on = false; this.top = '';
  }
}
