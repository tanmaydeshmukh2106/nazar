// What Nazar says in the room, in Hindi and English. Recorded clips work in any language; these are the
// text-to-speech fallback and the prompts shown when a parent records. `say` is how the prompt reads in Latin script.
import { HAZARDS } from './config.js';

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

// ---------------------------------------------------------------- the family phone in Hindi (DESIGN 6)
// Hindi verbs change with gender, and Nazar does not ask whether the child is a boy or a girl. So no line puts a
// gendered verb on the child: lines say what was seen ("... देखा गया"), where the child is ("... के पास है"), or use
// a noun ("... की नींद खुल रही है"). An unnamed adult is "घर का कोई बड़ा". The guardian sends every alert and status
// in both languages; each family phone shows the one its owner picked. Numbers stay in Latin digits.

// Hazard names: [direct, oblique (before के पास, की ओर, से)]. A name the parent typed stays as typed.
const HZ = {
  balcony: ['बालकनी का दरवाज़ा', 'बालकनी के दरवाज़े'], stairs: ['सीढ़ियाँ', 'सीढ़ियों'], water: ['पानी', 'पानी'],
  stove: ['चूल्हा', 'चूल्हे'], socket: ['बिजली का सॉकेट', 'बिजली के सॉकेट'], sharp: ['नुकीली चीज़ें', 'नुकीली चीज़ों'],
  window: ['खिड़की', 'खिड़की'], poison: ['दवाइयाँ और सफ़ाई का सामान', 'दवाइयों और सफ़ाई के सामान'],
  hot: ['इस्त्री या हीटर', 'इस्त्री या हीटर'], exit: ['मुख्य दरवाज़ा', 'मुख्य दरवाज़े'], bed: ['बिस्तर', 'बिस्तर'],
  other: ['ख़तरे की जगह', 'ख़तरे की जगह'],
};
const LABEL_HZ = { 'Water bucket': ['पानी की बाल्टी', 'पानी की बाल्टी'], Sofa: ['सोफ़ा', 'सोफ़े'], Bed: HZ.bed };
export function hazardHi(kind, label) {
  const l = String(label || '').trim(), k = HZ[kind];
  const n = LABEL_HZ[l] || (k && (!l || l === HAZARDS[kind]?.label || l === HAZARDS[kind]?.short) ? k : null) || [l || k?.[0] || 'ख़तरे की जगह', l || k?.[1] || 'ख़तरे की जगह'];
  return { d: n[0], o: n[1] };
}
// The child: a name does not change before को, की, से; "बच्चा" does.
const kid = name => (String(name || '').trim() ? { d: name, o: name } : { d: 'बच्चा', o: 'बच्चे' });
const mHi = d => `${d < 10 ? d.toFixed(1) : Math.round(d)} मीटर`;
const sHi = t => `${t < 10 ? t.toFixed(1) : Math.round(t)} सेकंड`;
export const durHi = secs => (secs < 90 ? `${Math.round(secs)} सेकंड` : `${Math.round(secs / 60)} मिनट`);

// What took an adult's attention, as a whole clause.
const CAUSE_HI = {
  Doorbell: 'दरवाज़े की घंटी बजी', 'Knock at the door': 'दरवाज़े पर दस्तक हुई', 'Phone ringing': 'फ़ोन की घंटी बजी',
  'Alarm clock': 'अलार्म बजा', 'Cooker whistle': 'कुकर की सीटी बजी', Whistle: 'सीटी बजी',
};
export const causeHi = c => CAUSE_HI[c] || 'कोई आवाज़ आई';

// The doors and gates whose state Nazar can see, with "open" in the right gender.
const OPENS_HI = { balcony: ['बालकनी का दरवाज़ा', 'खुला'], stairs: ['सीढ़ी का गेट', 'खुला'], window: ['खिड़की', 'खुली'], exit: ['मुख्य दरवाज़ा', 'खुला'] };
const SEEN = { crawl: 'रेंगते', walk: 'चलते', stand: 'खड़े', sit: 'बैठे', lying: 'लेटे', climb: 'चढ़ते' };

// explain.js sentence() in Hindi, from the same `why`.
export function sentenceHi(why, name) {
  if (!why) return '';
  const c = kid(name), out = [], o = OPENS_HI[why.kind];
  if (o && why.state === 'open') out.push(`${o[0]} ${o[1]} है।`);
  else if (o && why.state === 'closed') out.push(`${o[0]} बंद है।`);
  else if (o && why.state === 'unknown') out.push(`पता नहीं चल रहा कि ${o[0]} बंद है या नहीं।`);
  else if (why.kind === 'stove' && why.cooking) out.push('खाना बनने की आवाज़ सुनाई दी।');
  const it = !!(out.length && o), h = hazardHi(why.kind, why.hazard);
  const near = it ? 'उसके पास' : `${h.o} के पास`, toward = it ? 'उसकी ओर' : `${h.o} की ओर`, from = it ? 'उससे' : `${h.o} से`;
  if (why.climb) out.push(`${c.o} को ${near} चढ़ते देखा गया।`);
  else if (why.etaS === 0) out.push(`${it ? 'वह' : h.d} अब ${c.o} की पहुँच में है।`);
  else if (why.approaching) {
    const verb = why.posture === 'crawl' ? 'रेंगते' : why.posture === 'walk' || why.posture === 'stand' ? 'चलते' : 'जाते';
    const away = why.etaS != null && why.etaS <= 10 ? `, ${sHi(why.etaS)} दूर` : why.distM != null ? `, ${mHi(why.distM)} दूर` : '';
    out.push(`${c.o} को ${toward} ${verb} देखा गया${away}।`);
  } else if (why.distM != null) {
    const doing = SEEN[why.posture];
    out.push(doing ? `${c.o} को ${from} ${mHi(why.distM)} दूर ${doing} देखा गया।` : `${c.d} ${from} ${mHi(why.distM)} दूर है।`);
  } else out.push(`${c.d} ${near} है।`);
  const a = why.adult;
  if (why.supReason === 'carried') out.push(`${c.d} किसी बड़े की गोद में है।`);
  else if (why.supReason === 'here') out.push('किसी बड़े ने इस फ़ोन पर बताया कि वे यहीं हैं।');
  else if (a && why.distraction) out.push(`घर का कोई बड़ा ${mHi(a.distM)} दूर है, पर शायद उनका ध्यान बँटा है (${causeHi(why.distraction)})।`);
  else if (a && why.supReason === 'reach') out.push(`घर का कोई बड़ा ${mHi(a.distM)} दूर है और संभाल सकता है।`);
  else if (a && why.supReason === 'intercept') out.push(`${mHi(a.distM)} दूर घर का कोई बड़ा पहले पहुँच सकता है।`);
  else if (a) out.push(`सबसे पास वाला बड़ा ${mHi(a.distM)} दूर है, संभालने के लिए बहुत दूर।`);
  else out.push('कैमरे में कोई बड़ा नहीं दिख रहा।');
  return out.join(' ');
}

// How an event ended (engine and recorder outcomes). Unknown text stays as it is.
const OUT_HI = {
  'Guarding paused by an adult': 'किसी बड़े ने निगरानी रोकी', 'Out of view at the door': 'दरवाज़े पर कैमरे से बाहर',
  'Stopped after the voice': 'आवाज़ के बाद रुकते देखा गया', 'Left the view after the voice': 'आवाज़ के बाद कैमरे से बाहर',
  'An adult stepped in': 'घर के किसी बड़े ने संभाला', 'Moved away': 'दूर हटते देखा गया', 'Left the view': 'कैमरे से बाहर',
  'Picked up by an adult': 'किसी बड़े ने गोद में उठाया', 'Climbed down': 'नीचे उतरते देखा गया',
  'Climbed next to a window or balcony door': 'खिड़की या बालकनी के दरवाज़े के पास चढ़ते देखा गया',
  'Every family phone alerted': 'परिवार के हर फ़ोन पर अलर्ट गया', 'Phones alerted, voice kept off': 'फ़ोन पर अलर्ट गया, आवाज़ बंद रखी गई',
};
export function outcomeHi(text) {
  const t = String(text || '');
  if (OUT_HI[t]) return OUT_HI[t];
  let m = t.match(/^Turned back ([\d.]+) s after the voice$/);
  if (m) return `आवाज़ के ${m[1]} सेकंड बाद मुड़ते देखा गया`;
  m = t.match(/^(.+) went to help$/);
  return m ? `${m[1]} ने ज़िम्मा लिया` : t;
}

// What the guardian heard (engine sound texts).
const SOUND_HI = {
  'Running water heard': 'पानी बहने की आवाज़', 'Thud heard. Checking for movement.': 'गिरने जैसी आवाज़। हलचल देखी जा रही है।',
  'Thud heard': 'गिरने जैसी आवाज़', 'Crying heard': 'रोने की आवाज़', 'Smoke alarm heard': 'धुएँ का अलार्म बजा',
  'Cooking heard': 'खाना बनने की आवाज़', 'Something broke': 'कुछ टूटा',
};
export function soundHi(text) {
  const t = String(text || ''), m = t.match(/^(.+) heard\. Watching more closely for (\d+) s\.$/);
  return SOUND_HI[t] || (m ? `${causeHi(m[1])}। ${m[2]} सेकंड तक ज़्यादा ध्यान से निगरानी।` : t);
}

const SOS_HOW = { thud: 'गिरने जैसी आवाज़ सुनी', fall: 'गिरते हुए देखा', both: 'गिरने जैसी आवाज़ सुनी और गिरते हुए देखा' };
const SOS_WHY_HI = { thud: 'गिरने जैसी आवाज़, फिर कोई हलचल नहीं', fall: 'गिरना दिखा, फिर कोई हलचल नहीं', both: 'गिरने जैसी आवाज़ और गिरना दिखा, फिर कोई हलचल नहीं' };
const OBJ_HI = { knife: 'चाकू', scissors: 'कैंची' };
const HEALTH_HI = {
  covered: ['कैमरा ढका हुआ है', 'कैमरे के सामने कुछ है, इसलिए कुछ दिख नहीं रहा।'],
  dark: ['देखने के लिए बहुत अँधेरा है', 'कमरे की लाइट जलाइए; अँधेरे में कुछ नहीं दिखता।'],
  paused: ['कमरे वाला फ़ोन रुका हुआ है', 'उसकी स्क्रीन पर नज़र ऐप खुला नहीं है, इसलिए निगरानी बंद है। ऐप फिर से खोलिए।'],
  stalled: ['कैमरा अटक गया', '3 सेकंड से कोई नई तस्वीर नहीं। कैमरा फिर से शुरू हो रहा है।'],
  moved: ['कमरे वाला फ़ोन हिल गया', 'फ़र्श फिर से नापने तक दूरियाँ अंदाज़न रहेंगी।'],
  batteryCritical: ['बैटरी बहुत कम है', 'बैटरी बचाने के लिए धीमी निगरानी। फ़ोन चार्ज पर लगाइए।'],
  batteryLow: ['बैटरी कम है', 'फ़ोन चार्ज पर लगाइए।'],
  hot: ['फ़ोन गरम है', 'ठंडा होने तक धीमी निगरानी।'],
};

// Every alert the guardian sends to family phones, in Hindi: v => [title, body]. v always has `name` (the child);
// hazard alerts have kind and label; the rest are listed per alert.
const hz = v => hazardHi(v.kind, v.label);
export const ALERT_HI = {
  start: v => [`${kid(v.name).d} ${hz(v).o} ${v.climb ? 'के पास, चढ़ने की कोशिश में' : v.toward ? 'की ओर' : 'के पास'}`, sentenceHi(v.why, v.name)],
  voice: v => [`नज़र ने ${kid(v.name).o} को टोका`, sentenceHi(v.why, v.name)],
  skipped: v => [`${kid(v.name).d} ${hz(v).o} के पास है`, `${sentenceHi(v.why, v.name)} इस ख़तरे पर आवाज़ की सीमा पूरी हो चुकी थी, इसलिए सिर्फ़ फ़ोन पर अलर्ट भेजा गया।`],
  escalate: v => [`${kid(v.name).o} को अभी देखिए`, `${kid(v.name).d} ${v.afterS} सेकंड से ${hz(v).o} के पास है और किसी ने जवाब नहीं दिया। ${sentenceHi(v.why, v.name)}`],
  climb: v => [`${kid(v.name).d} चढ़ने की कोशिश में`, 'खिड़की, बालकनी के दरवाज़े या सीढ़ियों के पास नहीं। पहुँच में कोई बड़ा नहीं।'],
  climbEnd: v => ['चढ़ने का अलर्ट ख़त्म', `${outcomeHi(v.outcome)}।`],
  end: v => [`${hz(v).o} का अलर्ट ख़त्म`, `${outcomeHi(v.outcome)}।`],
  ack: v => [`${v.by} ने ज़िम्मा लिया`, 'बाकी फ़ोनों पर अलर्ट नहीं जाएगा।'],
  sos: v => [`SOS: ${kid(v.name).o} को देखिए`, `कमरे वाले फ़ोन ने ${SOS_HOW[v.cause] || SOS_HOW.thud}, फिर कोई हलचल नहीं दिखी।`],
  cry: v => [`${kid(v.name).o} के रोने की आवाज़`, 'कमरे वाले फ़ोन ने सुना।'],
  sound: v => [soundHi(v.text), `${kid(v.name).d} कमरे में है। कमरे वाले फ़ोन ने सुना।`],
  gone: v => [`${kid(v.name).d} शायद ${hz(v).o} से बाहर`, `${kid(v.name).o} को आख़िरी बार खुले ${hz(v).o} के पास देखा गया, फिर 10 सेकंड तक कैमरे में नहीं। अभी देखिए।`],
  back: v => [`${kid(v.name).d} फिर से कैमरे में`, `${v.afterS} सेकंड बाद कमरे में फिर देखा गया।`],
  exitOpen: v => [`${hz(v).d} खुला है`, `2 मिनट से खुला है, ${kid(v.name).d} कमरे में है और कोई बड़ा नहीं दिख रहा।`],
  napWaking: v => [`${kid(v.name).o} की नींद खुल रही है`, `${kid(v.name).o} को झपकी मोड में ${hz(v).o} पर उठकर बैठते देखा गया।`],
  napEdge: v => [`${kid(v.name).d} ${hz(v).o} के किनारे पर`, `${kid(v.name).d} ${hz(v).o} के किनारे के पास है। झपकी मोड में आवाज़ बंद रहती है ताकि ${kid(v.name).d} डरे नहीं।`],
  napLeft: v => [`${kid(v.name).d} अब ${hz(v).o} पर नहीं है`, 'कोई बड़ा नहीं दिख रहा, इसलिए आवाज़ फिर से चालू है।'],
  alone: v => [`${v.sim ? 'बैठक' : 'कमरे'} में ${kid(v.name).o} के साथ कोई बड़ा नहीं (${durHi(v.secs)})`,
    v.watcher ? `कोई बड़ा नहीं दिख रहा। यह सिर्फ़ ${v.watcher} को भेजा गया, जिन्होंने नज़र रखने को कहा है।` : 'कोई बड़ा नहीं दिख रहा।'],
  fallCheck: v => [`${kid(v.name).o} को देखिए`, `${kid(v.name).o} को चढ़ाई से तेज़ी से नीचे आते देखा गया।`],
  alarm: v => [soundHi(v.text), 'कमरे वाले फ़ोन ने सुना। अभी देखिए।'],
  holding: v => [`शायद ${kid(v.name).o} के हाथ में ${OBJ_HI[v.obj] || v.obj}`, 'कमरे वाले फ़ोन ने हाथ के पास देखा।'],
  here: v => [`${kid(v.name).o} के साथ घर का कोई बड़ा है`, 'किसी ने कमरे वाले फ़ोन पर “I’m here” दबाया।'],
  pausedEnd: () => ['किसी बड़े ने निगरानी रोकी', 'किसी बड़े ने कमरे वाले फ़ोन को रोका।'],
  fine: v => [`${v.by} ने देखा: सब ठीक है`, `${hz(v).o} के बारे में फ़ोन 2 मिनट तक चुप रहेंगे। कमरे में आवाज़ चालू रहेगी।`],
  fineOther: v => [`${v.by} ने देखा: सब ठीक है`, ''],
  pause: v => (v.on ? ['निगरानी 10 मिनट के लिए रुकी', 'किसी बड़े ने कमरे वाले फ़ोन को रोका। यह अपने आप फिर शुरू होगा।'] : ['निगरानी फिर से चालू', '']),
  health: v => { const h = HEALTH_HI[v.id] || ['कमरे वाले फ़ोन में दिक़्क़त', '']; return [v.pct != null ? `${h[0]}, ${v.pct}%` : h[0], h[1]]; },
  seeAgain: () => ['कमरे वाला फ़ोन फिर से देख पा रहा है', ''],
};

// The guardian's status line (engine _status) in Hindi, for the family home screen: v => [title, detail].
export const STATUS_HI = {
  sos: v => ['SOS: गिरने की आशंका', `${kid(v.name).d}: ${SOS_WHY_HI[v.cause] || SOS_WHY_HI.thud}। परिवार के हर फ़ोन पर अलर्ट गया।`],
  napEdge: v => [`${hz(v).o} के किनारे के पास`, `${kid(v.name).d} किनारे के पास है। घर के फ़ोनों पर अलर्ट गया; आवाज़ बंद रहेगी।`],
  napWaking: v => [`${kid(v.name).o} की नींद खुल रही है`, `झपकी मोड। घर के फ़ोनों को बता दिया गया। जब तक ${kid(v.name).d} ${hz(v).o} से नीचे न आए, आवाज़ बंद रहेगी।`],
  asleep: v => [`${kid(v.name).o} की झपकी चल रही है`, `झपकी मोड, ${v.min} मिनट। आवाज़ बंद है ताकि ${kid(v.name).o} की नींद न टूटे।`],
  gone: v => [`${kid(v.name).d} शायद बाहर है`, `आख़िरी बार ${v.goneS} सेकंड पहले खुले ${hz(v).o} के पास देखा गया। परिवार के हर फ़ोन पर अलर्ट गया।`],
  noAnswer: v => [`कोई जवाब नहीं: ${hz(v).d}`, `${v.escS} सेकंड से किसी ने जवाब नहीं दिया। परिवार के हर फ़ोन पर घंटी बज रही है।`],
  voice: v => [`${kid(v.name).d}, रुको!`, `${sentenceHi(v.why, v.name)} ${v.skipped ? 'इस ख़तरे पर आवाज़ की सीमा पूरी हो चुकी है, इसलिए सिर्फ़ फ़ोन पर अलर्ट गया।' : 'कमरे में आवाज़ चल रही है।'} ${v.acked ? `${v.acked} ने ज़िम्मा लिया है।` : 'परिवार के हर फ़ोन पर अलर्ट गया।'}`],
  notice: v => [v.climb ? `${hz(v).o} के पास, चढ़ने की कोशिश` : v.toward ? `${hz(v).o} की ओर` : `${hz(v).o} के पास`,
    `${sentenceHi(v.why, v.name)} ${v.acked ? `${v.acked} ने ज़िम्मा लिया है।` : 'सबसे पास वाले फ़ोन पर अलर्ट गया।'}`],
  climbAdult: v => ['पास में कोई बड़ा है', `${kid(v.name).d} चढ़ने की कोशिश में है, पर पास में कोई बड़ा है जो संभाल सकता है। नज़र चुप है।`],
  climb: v => [`${kid(v.name).d} चढ़ने की कोशिश में`, 'खिड़की, बालकनी के दरवाज़े या सीढ़ियों के पास नहीं। सबसे पास वाले फ़ोन पर अलर्ट गया।'],
  water: v => ['पानी बहने की आवाज़', `${kid(v.name).d} कमरे में है और पहुँच में कोई बड़ा नहीं है।`],
  shadow: v => ['पास में कोई बड़ा है', `${kid(v.name).d} किसी ख़तरे के पास है, पर पास में कोई बड़ा है जो संभाल सकता है। नज़र चुप है।`],
  distracted: v => ['ज़्यादा ध्यान से निगरानी', `${causeHi(v.cause)}। ${v.leftS} सेकंड तक ज़्यादा ध्यान से निगरानी।`],
  watching: v => ['निगरानी चालू', v.withAdult ? `${kid(v.name).d} किसी बड़े के साथ है।` : v.here ? `किसी बड़े ने बताया कि वे यहीं हैं। ${kid(v.name).d} कैमरे में है।`
    : v.nearD != null ? `${kid(v.name).d} कैमरे में है। सबसे पास वाला बड़ा ${v.nearD} मीटर दूर है।` : `${kid(v.name).d} कैमरे में है, पास में कोई बड़ा नहीं।`],
  fine: v => [`${v.by} ने देखा: सब ठीक है`, `${hz(v).o} के बारे में फ़ोन ${v.leftS} सेकंड तक चुप रहेंगे। कमरे में आवाज़ चालू रहेगी।`],
  looking: () => ['निगरानी चालू', 'कैमरे में दिख रहे लोगों में बच्चे को ढूँढा जा रहा है।'],
  empty: () => ['निगरानी चालू', 'कमरा ख़ाली है।'],
};

// ---------------------------------------------------------------- family phone screens in Hindi
// Keys used by src/ui/familyphone.js (tx) and by data-hi attributes in index.html. {x} is filled from vars.
export const FAM_HI = {
  mode: 'परिवार का फ़ोन', lang: 'भाषा', joinH: 'कमरे वाले फ़ोन से जुड़िए',
  joinP: 'कमरे वाले फ़ोन पर दिख रहा QR कोड स्कैन कीजिए, या उसका छह अक्षरों वाला कोड यहाँ लिखिए।',
  code: 'कोड', yourName: 'आपका नाम', namePh: 'मम्मी, पापा, दादी', where: 'आप कहाँ हैं', home: 'घर पर', away: 'बाहर',
  route: 'सूचनाएँ घर पर मौजूद फ़ोनों को जाती हैं। ज़रूरी अलर्ट हर फ़ोन पर जाते हैं।', connect: 'जोड़िए',
  privacy: 'फ़ोन इंटरनेट से सीधे एक-दूसरे से जुड़ते हैं। हर अलर्ट में वजह लिखी होती है, और व्यू में सिर्फ़ लकीरों से बने पुतले दिखते हैं।',
  viewNote: 'जब तक आप कमरा देखने को न कहें, सिर्फ़ लकीरों से बने पुतले। कोई भी वीडियो कभी सर्वर पर नहीं जाता।',
  see: 'कमरा देखिए', nap: 'झपकी मोड', on: 'चालू', off: 'बंद', alerts: 'अलर्ट',
  more: '+60 सेकंड', close: 'बंद करें', roomConnecting: 'कमरे से जुड़ रहा है',
  go: 'मुझ पर छोड़ो', help: 'आपातकालीन मदद', dismiss: 'हटाइए', ok: 'ठीक है',
  watchMe: 'मेरी नज़र है', watchStop: 'नज़र रखना बंद', watchMsg: 'बताइए कि बच्चे पर आपकी नज़र है। अकेले होने की सूचनाएँ पहले आपको आएँगी।',
  watchMine: 'नज़र आपकी है। अगले 20 मिनट तक अकेले होने की सूचनाएँ पहले आपको आएँगी।', watchOther: 'अभी नज़र {who} की है।',
  connected: 'जुड़ गया', connecting: 'जुड़ रहा है', waiting: 'कमरे वाले फ़ोन का इंतज़ार', waitingDot: 'कमरे वाले फ़ोन का इंतज़ार।',
  reconnecting: 'फिर से जुड़ रहा है', noAnswer: 'कमरे वाला फ़ोन जवाब नहीं दे रहा। उस पर नज़र ऐप खुला रखिए। यह फ़ोन कोशिश करता रहेगा।',
  dropped: 'कमरे वाले फ़ोन से कनेक्शन टूट गया। यह फ़ोन कोशिश करता रहेगा।', notFound: 'कमरे वाला फ़ोन नहीं मिला',
  checkCode: 'कोड जाँचिए, और कमरे वाले फ़ोन पर नज़र ऐप खुला रखिए।', errCode: 'कोड में छह अक्षर और अंक होते हैं।',
  family: 'परिवार', feedEmpty: 'कमरे वाले फ़ोन के अलर्ट यहाँ दिखेंगे।', still: 'अभी जुड़ रहा है',
  stillDetail: 'कमरे वाले फ़ोन पर नज़र ऐप खुला रखिए। एक ही Wi-Fi पर फ़ोन सबसे जल्दी जुड़ते हैं।', errConnect: 'जुड़ नहीं पाया: {e}',
  offTitle: 'कमरे वाले फ़ोन से संपर्क टूटा', offBody: '40 सेकंड से उससे कुछ नहीं आया। कोशिश जारी है।', backTitle: 'कमरे वाला फ़ोन फिर से जुड़ गया',
  heldTitle: 'निगरानी रुकी हुई है', heldDetail: 'किसी बड़े ने कमरे वाले फ़ोन को 10 मिनट के लिए रोका है। यह अपने आप फिर शुरू होगा।',
  helloSim: 'सिमुलेशन वाले घर से जुड़ा', helloLive: '{child} के कमरे वाले फ़ोन से जुड़ा', helloSimBody: 'यहाँ के अलर्ट सिमुलेशन से आते हैं।',
  testTitle: 'नज़र से टेस्ट', testBody: 'अलर्ट इस फ़ोन तक पहुँचते हैं।', testCard: 'कमरे वाले फ़ोन के अलर्ट इस फ़ोन तक पहुँचते हैं।',
  goingWord: 'ज़िम्मा लिया', goingTitle: 'आपने ज़िम्मा लिया', goingDone: 'बाकी फ़ोनों को बता दिया गया।', goingTelling: 'बाकी फ़ोनों को बताया जा रहा है।',
  notSent: 'नहीं भेजा जा सका', notSentBody: 'इस फ़ोन का कमरे वाले फ़ोन से कनेक्शन टूट गया है, इसलिए बाकी फ़ोनों पर भी अलर्ट जा सकता है।',
  recView: 'रिकॉर्डिंग देखिए', recLost: 'इस फ़ोन का कमरे वाले फ़ोन से कनेक्शन टूट गया है।', recTitle: 'रिकॉर्डिंग',
  recNote: 'कमरे वाले फ़ोन से आई तस्वीरें। इस फ़ोन पर कुछ सेव नहीं होता।', recGetting: 'रिकॉर्डिंग आ रही है',
  recNotSent: 'कमरे वाले फ़ोन ने इसे नहीं भेजा। शायद वह पहुँच से बाहर है।', recProgress: 'रिकॉर्डिंग आ रही है, {n} में से {k}',
  recDirect: 'रिकॉर्डिंग के लिए फ़ोनों के बीच सीधा कनेक्शन चाहिए। अलर्ट फिर भी आते रहेंगे।',
  recNone: 'इस अलर्ट की कोई रिकॉर्डिंग नहीं है। हो सकता है कमरे वाले फ़ोन पर रिकॉर्डिंग बंद हो, या वह अभी सेव हो रही हो।',
  liveCap: 'कमरे वाले फ़ोन से लाइव', liveNote: 'कमरे में सबको दिखता है कि कमरा अभी देखा जा रहा है।', paintWaiting: 'कमरे वाले फ़ोन का इंतज़ार…',
  safe: '{child} सुरक्षित है।',
  nazar: 'नज़र',
  fine: 'सब ठीक है', fineHold: 'दबाए रखिए', fineWord: 'ठीक है', fineTitle: 'आपने कहा: सब ठीक है',
  fineDone: 'बाकी फ़ोनों को बता दिया गया। कमरे में आवाज़ चालू रहेगी।',
};
export const fill2 = (text, vars = {}) => String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));

// The connection chip, the alert band words, "4 s ago", and why live view is not available.
export const CONN_HI = { idle: 'जुड़ा नहीं', connecting: 'जुड़ रहा है', open: 'जुड़ गया', missing: 'कमरे वाला फ़ोन नहीं मिला, फिर कोशिश', closed: 'फिर से जुड़ रहा है', error: 'कनेक्शन में दिक़्क़त' };
export const WORD_HI = { notice: 'सूचना', voice: 'नज़र ने टोका', escalate: 'अभी देखिए', sos: 'SOS' };
export const agoHi = (rx, now) => { const s = Math.max(0, Math.round((now - rx) / 1000)); return s < 60 ? `${s} सेकंड पहले` : `${Math.floor(s / 60)} मिनट पहले`; };
export const VIEW_DENIED_HI = {
  off: 'कमरे वाले फ़ोन पर लाइव व्यू बंद है।', novideo: 'कमरे वाले फ़ोन के पास अभी दिखाने को कोई तस्वीर नहीं है।',
  busy: 'दो फ़ोन पहले से देख रहे हैं। एक मिनट बाद फिर कोशिश कीजिए।', direct: 'लाइव व्यू के लिए फ़ोनों के बीच सीधा कनेक्शन चाहिए। अलर्ट फिर भी आते रहेंगे।',
};

// pairing.js guardianLine in Hindi: the same states, from the same heartbeat.
const HB_HI = {
  ok: 'कमरे वाला फ़ोन ठीक है', sim: 'सिमुलेशन चल रहा है', setup: 'कमरे वाला फ़ोन सेट हो रहा है', nocamera: 'कमरे वाले फ़ोन का कैमरा बंद है',
  paused: 'कमरे वाला फ़ोन रुका हुआ है', covered: 'कमरे वाले फ़ोन का कैमरा ढका है', dark: 'कमरे में देखने के लिए बहुत अँधेरा है',
  stalled: 'कैमरा फिर से शुरू हो रहा है', moved: 'कमरे वाला फ़ोन हिल गया', held: 'निगरानी 10 मिनट के लिए रुकी है',
  batteryLow: 'कमरे वाले फ़ोन की बैटरी कम है', batteryCritical: 'कमरे वाले फ़ोन की बैटरी बहुत कम है', hot: 'कमरे वाला फ़ोन गरम है',
};
export function guardianLineHi(line, hb, st) {
  if (st.state === 'waiting') return { ...line, text: 'कमरे वाले फ़ोन का इंतज़ार', detail: '' };
  if (st.state === 'offline') return { ...line, text: 'कमरे वाले फ़ोन से संपर्क टूटा', detail: `${st.agoS} सेकंड से कुछ नहीं आया। संपर्क की कोशिश जारी है।` };
  if (st.state === 'late') return { ...line, text: `${st.agoS} सेकंड से कमरे वाले फ़ोन से कोई ख़बर नहीं`, detail: 'कनेक्शन जाँचा जा रहा है।' };
  const known = hb && typeof hb.battery === 'number';
  const battery = known ? `बैटरी ${Math.round(hb.battery * 100)}%${hb.charging ? ', चार्ज हो रही है' : hb.charging === false ? ', चार्ज नहीं हो रही' : ''}।` : '';
  const fps = typeof hb?.fps === 'number' && hb.fps > 0 ? `${Math.round(hb.fps)} fps।` : '';
  return { ...line, text: `${HB_HI[hb?.health] || HB_HI.ok}, ${st.agoS} सेकंड पहले`, detail: [fps, battery].filter(Boolean).join(' ') };
}
