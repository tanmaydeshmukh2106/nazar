// What Nazar says in the room, in Hindi and English. Recorded clips work in any language; these are the
// text-to-speech fallback and the prompts shown when a parent records. `say` is how the prompt reads in Latin script.

export const PHRASES = {
  hi: { stop: '{name}, रुको!', come: '{name}, इधर आओ!', sayStop: '{name}, ruko!', sayCome: '{name}, idhar aao!' },
  en: { stop: '{name}, stop!', come: '{name}, come here!', sayStop: '{name}, stop!', sayCome: '{name}, come here!' },
};

export const fill = (text, name) => String(text || '').replaceAll('{name}', name);

// The line a parent reads out for a take, in Latin script; null for the rhyme, which is their own choice.
export function takeLine(lang, id, name) {
  const p = PHRASES[lang] || PHRASES.en;
  return id === 'stop' ? fill(p.sayStop, name) : id === 'come' ? fill(p.sayCome, name) : null;
}

// What the phone speaks when there is no recording: the chosen words, with the name spelt the way it sounds.
export function spokenCall(s) {
  const words = s.lang === 'hi' ? s.phraseHi : s.phraseEn;
  return fill(words || callText(s.lang), (s.sayName || s.name || '').trim());
}

// The whole call in one line, for text to speech: "{name}, stop! Come here!"
export function callText(lang) {
  const p = PHRASES[lang] || PHRASES.en, rest = p.come.replace('{name}, ', '');
  return `${p.stop} ${rest[0].toUpperCase()}${rest.slice(1)}`;
}
