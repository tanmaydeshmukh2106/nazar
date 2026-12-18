// The child and the voice (FEATURES A6): the child's name and how the phone should say it, age and stage, the
// language, and the parent's own voice recorded as three short takes. One instance serves the Child step of room
// setup, another the settings card. host: { settings, save, voice, bank, setProfile, testVoice }.
import { STAGES, AGE, stageForAge } from '../config.js';
import { TAKES } from '../clip.js';
import { takeLine } from '../i18n.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Where the age stepper starts when no age is set yet, by the stage already chosen.
const START = { crawler: 9, walker: 18, climber: 30 };
const ICON = {
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
};
const WHY = {
  denied: 'The microphone is blocked. To record, allow the microphone for this site in Chrome.',
  nomic: 'No microphone was found.',
  quiet: 'Nothing was heard. Hold the phone closer and say it again.',
  short: 'That was very short. Say the whole line.',
  failed: 'Could not record that. Try again.',
};

export class ChildVoice {
  constructor(host) {
    this.h = host;
    this.el = null;
    this.mode = 'settings';   // 'setup', 'settings' or 'sim'
    this.ask = false;         // "Did it sound right?" is showing
    this.spell = false;       // the "Say it like" field is showing
    this.msg = null;          // { text, bad } under the takes
    host.bank.onChange(() => this.refresh());
  }

  mount(el, mode) {
    this.el = el; this.mode = mode;
    this.spell = this.spell || !!this.h.settings.sayName;
    this.render();
  }
  refresh() { if (this.el?.isConnected) this.render(); }
  name() { return (this.h.settings.name || '').trim() || 'Your child'; }

  render() {
    const el = this.el;
    if (!el) return;
    el.innerHTML = this.mode === 'sim' ? this.simHtml() : this.html();
    this.wire();
  }

  simHtml() {
    const S = this.h.settings;
    return `${this.langHtml()}
      <div class="row"><button class="btn sm" id="cvTest">Test the voice</button></div>
      <label class="toggle"><span>Play a rhyme if Aaru keeps going<small>“Twinkle, Twinkle” on tones, to draw Aaru away.</small></span><input type="checkbox" id="cvRhyme" ${S.rhyme ? 'checked' : ''}></label>
      <p class="muted sm" id="cvNote" style="margin:0"></p>`;
  }

  html() {
    const S = this.h.settings, bank = this.h.bank, name = this.name();
    const age = S.ageMonths, fromAge = age != null && stageForAge(age) === S.stage;
    return `<div class="field"><span>Child’s name</span>
        <div class="inline"><input id="cvName" maxlength="20" autocomplete="off" value="${esc(S.name)}"><button class="btn sm" id="cvSay">Say it</button></div></div>
      ${this.ask ? `<div class="ask"><span>Did it sound right?</span><button class="btn sm" id="cvYes">Yes</button><button class="btn sm" id="cvNo">No</button></div>` : ''}
      ${this.spell ? `<label class="field"><span>Say it like</span><input id="cvSayName" maxlength="24" autocomplete="off" value="${esc(S.sayName)}" placeholder="Spell it the way it sounds, like Aa-roo"></label>` : ''}
      <div class="field"><span>Age</span>
        <div class="stepper"><button id="cvAgeDn" aria-label="Younger">−</button>
          <label><input id="cvAge" type="number" inputmode="numeric" min="${AGE.min}" max="${AGE.max}" placeholder="Not set" value="${age ?? ''}"><span>months</span></label>
          <button id="cvAgeUp" aria-label="Older">+</button></div></div>
      <div class="field"><span>Stage</span><div class="seg" id="cvStage">${Object.entries(STAGES).map(([k, v]) => `<button data-v="${k}" class="${S.stage === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <p class="muted sm" id="cvStageNote" style="margin:0">${esc(this.stageNote(fromAge))}</p>
      ${this.langHtml()}
      <div class="field"><span>Your voice</span>
        <p class="sm t2" style="margin:0">Tap a button and say the line the way you would call ${esc(name)}. A familiar voice works best.</p>
        <div class="takes">${Object.keys(TAKES).map(id => this.takeHtml(id)).join('')}</div></div>
      ${this.msg ? `<p class="note ${this.msg.bad ? 'bad' : 'ok'}" id="cvMsg" style="margin:0">${esc(this.msg.text)}</p>` : ''}
      ${bank.has('stop') ? `<label class="toggle"><span>Use my voice<small>Off: the phone’s own voice says the words.</small></span><input type="checkbox" id="cvClip" ${S.useClip ? 'checked' : ''}></label>` : ''}
      <label class="toggle"><span>Play a rhyme if ${esc(name)} keeps going<small>${bank.has('rhyme') ? 'Your recorded rhyme, after the call.' : '“Twinkle, Twinkle” on tones, until you record a rhyme.'}</small></span><input type="checkbox" id="cvRhyme" ${S.rhyme ? 'checked' : ''}></label>
      <div class="row"><button class="btn sm" id="cvTest">Test the voice</button>${this.mode === 'settings' && bank.count ? '<button class="btn sm danger" id="cvDel">Delete my recordings</button>' : ''}</div>
      ${this.mode === 'settings' ? `<label class="field"><span>Words the phone says without a recording (use {name} for the name)</span><input id="cvPhrase" maxlength="60" value="${esc(S.lang === 'hi' ? S.phraseHi : S.phraseEn)}"></label>` : ''}
      <p class="muted sm" id="cvNote" style="margin:0"></p>`;
  }

  langHtml() {
    const S = this.h.settings;
    return `<div class="field"><span>Language</span><div class="seg" id="cvLang"><button data-v="hi" class="${S.lang === 'hi' ? 'on' : ''}">Hindi</button><button data-v="en" class="${S.lang === 'en' ? 'on' : ''}">English</button></div></div>`;
  }

  takeHtml(id) {
    const bank = this.h.bank, t = TAKES[id], c = bank.clips[id], rec = bank.busy?.id === id, other = !!bank.busy && !rec;
    const line = takeLine(this.h.settings.lang, id, this.name());
    return `<div class="take" data-take="${id}">
      <button class="recbtn ${rec ? 'on' : ''}" data-rec="${id}" aria-label="${rec ? 'Stop recording' : `Record: ${esc(t.label)}`}" ${other ? 'disabled' : ''}>${rec ? ICON.stop : ICON.mic}</button>
      <div class="take-t"><b>${esc(t.label)}</b><span data-line="${id}">${line ? `“${esc(line)}”` : `A line of a rhyme ${esc(this.name())} knows, or a hum`}</span>
        <small id="cvT-${id}">${rec ? 'Listening' : c ? `${(c.ms / 1000).toFixed(1)} s` : 'Not recorded'}</small></div>
      ${c && !rec ? `<button class="btn sm" data-play="${id}" ${bank.busy ? 'disabled' : ''}>Play</button>` : '<span></span>'}
    </div>`;
  }

  stageNote(fromAge) {
    const name = this.name();
    return `${fromAge ? 'Set from the age. ' : ''}Nazar uses the stage to judge what ${name} can reach. Reaching up always counts as climbing.`;
  }

  wire() {
    const H = this.h, S = H.settings, el = this.el, q = s => el.querySelector(s);
    const on = (s, ev, fn) => { const x = q(s); if (x) x[ev] = fn; };

    on('#cvName', 'oninput', e => {
      S.name = e.target.value.trim(); H.save(); H.setProfile({ name: this.name() });
      this.lines();
    });
    on('#cvSay', 'onclick', () => {
      H.voice.unlock(); H.voice.stop();
      H.voice.speak((S.sayName || '').trim() || this.name(), S.lang);
      if (!this.ask) { this.ask = true; this.render(); }
    });
    on('#cvYes', 'onclick', () => { this.ask = false; this.render(); });
    on('#cvNo', 'onclick', () => { this.ask = false; this.spell = true; this.render(); q('#cvSayName')?.focus(); });
    on('#cvSayName', 'oninput', e => { S.sayName = e.target.value.trim(); H.save(); });

    const setAge = m => {
      S.ageMonths = m == null ? null : clamp(Math.round(m), AGE.min, AGE.max);
      if (S.ageMonths != null) { S.stage = stageForAge(S.ageMonths); H.setProfile({ stage: S.stage }); }
      H.save();
      el.querySelectorAll('#cvStage [data-v]').forEach(x => x.classList.toggle('on', x.dataset.v === S.stage));
      const n = q('#cvStageNote'); if (n) n.textContent = this.stageNote(S.ageMonths != null);
    };
    const step = d => {
      const m = S.ageMonths == null ? START[S.stage] ?? 12 : S.ageMonths + d;
      setAge(m);
      const a = q('#cvAge'); if (a) a.value = S.ageMonths;
    };
    on('#cvAgeDn', 'onclick', () => step(-1));
    on('#cvAgeUp', 'onclick', () => step(1));
    on('#cvAge', 'oninput', e => { const v = Number(e.target.value); if (e.target.value !== '' && v >= AGE.min && v <= AGE.max) setAge(v); });
    on('#cvAge', 'onchange', e => {
      const v = e.target.value === '' ? null : Number(e.target.value);
      setAge(v == null || !isFinite(v) ? null : v);
      e.target.value = S.ageMonths ?? '';
    });
    el.querySelectorAll('#cvStage [data-v]').forEach(b => b.onclick = () => {
      S.stage = b.dataset.v; H.save(); H.setProfile({ stage: S.stage });
      el.querySelectorAll('#cvStage [data-v]').forEach(x => x.classList.toggle('on', x === b));
      const n = q('#cvStageNote'); if (n) n.textContent = this.stageNote(S.ageMonths != null && stageForAge(S.ageMonths) === S.stage);
    });
    el.querySelectorAll('#cvLang [data-v]').forEach(b => b.onclick = () => {
      S.lang = b.dataset.v; H.save();
      el.querySelectorAll('#cvLang [data-v]').forEach(x => x.classList.toggle('on', x === b));
      const p = q('#cvPhrase'); if (p) p.value = S.lang === 'hi' ? S.phraseHi : S.phraseEn;
      this.lines(); this.note();
    });
    on('#cvPhrase', 'oninput', e => { if (S.lang === 'hi') S.phraseHi = e.target.value; else S.phraseEn = e.target.value; H.save(); });

    el.querySelectorAll('[data-rec]').forEach(b => b.onclick = () => this.record(b.dataset.rec));
    el.querySelectorAll('[data-play]').forEach(b => b.onclick = () => { H.voice.unlock(); H.voice.stop(); H.voice.play(b.dataset.play); });
    on('#cvClip', 'onchange', e => { S.useClip = e.target.checked; H.save(); this.note(); });
    on('#cvRhyme', 'onchange', e => { S.rhyme = e.target.checked; H.save(); });
    on('#cvTest', 'onclick', () => H.testVoice());
    on('#cvDel', 'onclick', async () => {
      if (!confirm('Delete your recorded voice from this phone? The phone’s own voice will speak instead.')) return;
      await H.bank.clear();
      H.voice.setClips({});
      this.msg = { text: 'Your recordings are deleted.', bad: false };
      this.render();
    });
    this.note();
    setTimeout(() => this.note(), 800);
  }

  // Name and language changes update the take lines in place, so typing keeps its focus.
  lines() {
    const S = this.h.settings;
    for (const id of Object.keys(TAKES)) {
      const span = this.el?.querySelector(`[data-line="${id}"]`), line = takeLine(S.lang, id, this.name());
      if (span) span.textContent = line ? `“${line}”` : `A line of a rhyme ${this.name()} knows, or a hum`;
    }
  }

  note() {
    const n = this.el?.querySelector('#cvNote'), S = this.h.settings, v = this.h.voice;
    if (!n) return;
    const own = this.mode !== 'sim' && S.useClip && this.h.bank.has('stop');
    n.textContent = S.lang === 'hi' && !own && !v.hasHindi()
      ? 'This phone has no Hindi voice, so it may read the words in another voice. Record your voice, or add Google’s Hindi voice in Android text-to-speech settings.'
      : '';
  }

  async record(id) {
    const H = this.h, S = H.settings, bank = H.bank, voice = H.voice;
    if (bank.busy) { if (bank.busy.id === id) bank.stop(); return; }
    voice.unlock(); voice.stop();
    const ctx = voice.context();
    if (!ctx || !navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
      this.msg = { text: 'This browser cannot record sound, so the phone’s own voice will speak.', bad: true };
      this.render();
      return;
    }
    this.msg = null;
    const r = await bank.record(id, ctx, {
      onLevel: db => { const b = this.el?.querySelector(`[data-rec="${id}"]`); if (b) b.style.setProperty('--lvl', clamp((db + 60) / 45, 0, 1).toFixed(2)); },
      onTime: (t, max) => { const s = this.el?.querySelector(`#cvT-${id}`); if (s) s.textContent = `Recording, ${Math.max(0, Math.ceil(max - t))} s left`; },
    });
    if (r.clip) {
      voice.setClips(bank.clips);
      if (id === 'stop' && !S.useClip) { S.useClip = true; H.save(); }
      this.msg = bank.stored
        ? { text: `Saved, ${(r.clip.ms / 1000).toFixed(1)} s. This is how it will sound.`, bad: false }
        : { text: 'Saved for this session only: this browser would not keep it.', bad: true };
      this.render();
      voice.play(id);
    } else if (r.why !== 'busy') {
      const fallback = (r.why === 'denied' || r.why === 'nomic') && !bank.has('stop') ? ' Until then the phone’s own voice speaks.' : '';
      this.msg = { text: (WHY[r.why] || WHY.failed) + fallback, bad: true };
      this.render();
    }
  }
}
