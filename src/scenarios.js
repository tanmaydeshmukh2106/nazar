// Demo room scenarios (FEATURES B11). Each one scripts only the people's movements, the doors and the sounds; every
// decision comes from the real tracker and risk engine. The same scenarios run headless in tests/scenarios.test.js,
// and `judge` checks a run against what each scenario should show, both there and on the end card.
import { SOUND_GROUPS } from './config.js';

// The simulated room: hazards as boxes in floor metres (X right, Y up, Z away from the camera).
export const ROOM = {
  balcony: { id: 'sim-balcony', kind: 'balcony', X: [-2.3, -1.2], Y: [0, 2.1], Z: [6.2, 6.3] },
  stove: { id: 'sim-stove', kind: 'stove', X: [1.5, 2.6], Y: [0, 0.95], Z: [3.1, 4.1] },
  water: { id: 'sim-water', kind: 'water', label: 'Water bucket', X: [-1.45, -1.05], Y: [0, 0.4], Z: [2.2, 2.6] },
  window: { id: 'sim-window', kind: 'window', X: [0.4, 1.4], Y: [0.9, 2.0], Z: [6.2, 6.3] },
  // The doorway in the right-hand wall; `line` is where it meets the floor (X, Z), as setup marks a wall item.
  // The sofa as the nap spot (a `bed` zone), seat 0.45 m high; it meets the floor along its front.
  bed: { id: 'sim-bed', kind: 'bed', label: 'Sofa', X: [-3.1, -2.25], Y: [0, 0.7], Z: [3.38, 5.12], line: [[-2.25, 3.38], [-2.25, 5.12]] },
  exit: { id: 'sim-exit', kind: 'exit', label: 'Main door', X: [2.95, 3.05], Y: [0, 2.1], Z: [1.7, 2.9], line: [[2.98, 1.7], [2.98, 2.9]] },
};
// Furniture that is not a hazard by itself.
const CHAIR_WINDOW = { kind: 'chair', X: [0.65, 1.15], Z: [5.6, 6.05], seat: 0.45 };
const CHAIR_MIDDLE = { kind: 'chair', X: [-0.25, 0.25], Z: [4.4, 4.85], seat: 0.45 };

// Phase format: { id, cap, dur | until + max (+ exp, the usual length, for the progress bar), child, mum (step
// lists for the actors), ack, sounds: [{ at, label }], doors: { zoneId: state }, mark }.
const TOUR = [
  { id: 'empty', dur: 3.0, cap: 'An empty room. Nazar looks twice a second to save power.' },
  { id: 'enter', dur: 3.8, cap: '{name} and Mum come in. With people in view, Nazar speeds up and places both on the floor map.',
    child: [{ show: [1.1, 1.45], pose: 'crawl', face: [-0.6, 0.8] }, { to: [0.0, 2.3], speed: 0.4 }, { wait: 99 }],
    mum: [{ show: [3.7, 2.4], pose: 'walk', face: [-1, 0.1] }, { to: [0.15, 2.95], speed: 1.3 }, { pose: 'stand', face: [-0.8, -0.6] }, { wait: 99 }] },
  { id: 'bucket', dur: 3.8, cap: '{name} crawls to the water bucket. Mum is within reach, so Nazar stays silent.',
    child: [{ to: [-0.92, 2.45], speed: 0.35 }, { wait: 99 }] },
  { id: 'leave', dur: 4.2, cap: 'Mum steps out of the room.',
    child: [{ to: [-0.1, 3.35], speed: 0.45 }, { wait: 99 }],
    mum: [{ wait: 0.9 }, { pose: 'walk', to: [4.6, 2.7], speed: 1.45 }, { hide: true }] },
  { id: 'balcony', until: 'voice:balcony', max: 12, exp: 5.6, cap: '{name} heads for the open balcony door. Nazar predicts the approach and alerts Mum’s phone before {name} gets there.',
    child: [{ to: [-1.6, 5.95], speed: 0.42 }, { wait: 99 }] },
  { id: 'redirect', dur: 3.6, cap: '“{name}, ruko!” The voice and a rhyme turn {name} back from the door.',
    child: [{ wait: 0.8 }, { to: [-0.6, 4.4], speed: 0.45 }, { wait: 99 }] },
  { id: 'stove', dur: 7.0, cap: 'Close to the stove while crawling: the hob is out of reach, so Nazar stays quiet.',
    child: [{ to: [0.8, 2.85], speed: 0.5 }, { to: [1.85, 2.72], speed: 0.45 }, { wait: 99 }] },
  { id: 'reach', until: 'voice:stove', max: 5, exp: 1.6, cap: '{name} stands up at the stove. Standing, {name} can reach the hob, so Nazar speaks.',
    child: [{ pose: 'stand', face: [0.15, 1], wait: 1.1 }, { pose: 'reach', wait: 99 }] },
  { id: 'back', dur: 5.0, ack: { at: 1.2, by: 'Mum' }, cap: 'Mum tapped “I’m going” on her phone and comes back. With an adult in reach, Nazar goes quiet.',
    child: [{ wait: 0.9 }, { pose: 'stand', wait: 0.7 }, { pose: 'crawl', to: [1.5, 2.45], speed: 0.3 }, { wait: 99 }],
    mum: [{ wait: 1.3 }, { show: [4.9, 2.0], pose: 'walk', face: [-1, 0] }, { to: [1.05, 2.3], speed: 1.5 }, { pose: 'stand', face: [1, 0.4] }, { wait: 99 }] },
  { id: 'end', dur: 2.6, cap: 'Two near misses, both stopped before harm. Open Events to replay them as stick figures.' },
];

// Crawling alone from the middle of the room to the balcony door.
const TO_DOOR = { to: [-1.6, 5.95], speed: 0.42 };
const ALONE = { show: [-0.1, 3.35], pose: 'crawl', face: [-0.4, 1] };

// Mum stands 1.34 m from where Aaru will stand at the stove: inside the 1.5 m an adult can cover, outside the 1.0 m
// that still counts after a distraction.
const DOORBELL = sounds => [
  { id: 'together', dur: 2.5, cap: 'Mum is close to {name}. An adult who can step in means Nazar stays quiet.',
    child: [{ show: [0.3, 2.25], pose: 'stand', face: [1, 0.3] }, { wait: 99 }],
    mum: [{ show: [0.55, 2.4], pose: 'stand', face: [-0.3, -1] }, { wait: 99 }] },
  { id: 'bell', dur: 1.5, sounds, cap: sounds.length ? 'The doorbell rings. Mum may look away, so for 90 s Nazar counts less on her.' : 'No doorbell this time.',
    mum: [{ face: [-1, 0.2], wait: 99 }] },
  { id: 'stove', until: 'voice:stove', max: 7, exp: 4, cap: '{name} walks to the stove. Mum is 1.3 m away, and Nazar weighs whether she can still step in.',
    child: [{ pose: 'walk', to: [1.85, 2.72], speed: 0.6 }, { pose: 'stand', face: [0.15, 1], wait: 1.1 }, { pose: 'reach', wait: 99 }] },
  { id: 'after', dur: 3.0, cap: sounds.length ? 'After a doorbell an adult 1.3 m away may not react in time, so Nazar spoke. Without the doorbell the same walk stays silent.' : 'Mum is within reach, so Nazar stays silent.' },
];

export const SCENARIOS = [
  { id: 'tour', title: 'Full tour', line: 'About 40 seconds: staying quiet, alerting a phone, speaking, and going quiet again.',
    stage: 'crawler', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'open' }, phases: TOUR,
    expect: [
      { has: 'voice', kind: 'balcony', text: 'Spoke before {name} reached the balcony door' },
      { has: 'voice', kind: 'stove', text: 'Spoke when {name} could reach the hob' },
      { none: ['start', 'voice'], kind: 'water', text: 'Stayed silent at the bucket while Mum was in reach' },
    ] },
  { id: 'balcony-open', title: 'Alone at the open balcony door', line: 'A phone alert first, then the voice before the door.',
    stage: 'crawler', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'open' },
    phases: [
      { id: 'alone', dur: 2.0, cap: '{name} is alone and crawling. The balcony door is open.', child: [ALONE, { wait: 99 }] },
      { id: 'approach', until: 'voice:balcony', max: 12, exp: 5.6, cap: '{name} heads for the door. Nazar predicts the approach: Mum’s phone first, then the voice before {name} gets there.',
        child: [TO_DOOR, { wait: 99 }] },
      { id: 'redirect', dur: 3.6, cap: '“{name}, ruko!” The voice turns {name} back from the door.',
        child: [{ wait: 0.8 }, { to: [-0.6, 4.4], speed: 0.45 }, { wait: 99 }] },
      { id: 'done', dur: 2.0, cap: 'Stopped before the door. Events shows why Nazar acted.' },
    ],
    expect: [
      { has: 'start', kind: 'balcony', text: 'Alerted Mum’s phone first' },
      { has: 'voice', kind: 'balcony', minDistM: 0.2, text: 'Spoke while {name} was still short of the door' },
      { has: 'turned-back', text: '{name} turned back' },
    ] },
  { id: 'balcony-closed', title: 'The same walk, door closed', line: 'A closed door counts for a tenth, so no alert.',
    stage: 'crawler', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'closed' },
    phases: [
      { id: 'alone', dur: 2.0, cap: 'The same walk, but the balcony door is closed.', child: [ALONE, { wait: 99 }] },
      { id: 'approach', dur: 9.0, cap: 'A closed door counts for a tenth of the danger, so Nazar stays quiet, even at the door.', child: [TO_DOOR, { wait: 99 }] },
      { id: 'done', dur: 2.5, cap: 'No alert. The card says why: the door is closed.' },
    ],
    expect: [{ none: ['start', 'voice'], kind: 'balcony', text: 'No alert at the closed door' }] },
  { id: 'bucket-mum', title: 'Mum within reach', line: 'At the water bucket with Mum close by: silent.',
    stage: 'crawler', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'open' },
    phases: [TOUR[1], { ...TOUR[2], dur: 4.5 }, { id: 'done', dur: 2.5, cap: 'No alert: an adult could step in the whole time.' }],
    expect: [
      { none: ['start', 'voice'], kind: 'water', text: 'No alert at the bucket' },
      { status: 'Adult in reach', text: 'Said why: an adult in reach' },
    ] },
  { id: 'doorbell', title: 'The doorbell rings', line: 'Mum is near, but may be distracted, so Nazar speaks at the stove.',
    stage: 'walker', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'open' }, phases: DOORBELL([{ at: 0.3, label: 'Doorbell' }]),
    expect: [
      { status: 'Watching more closely', text: 'Watched more closely after the doorbell' },
      { has: 'voice', kind: 'stove', text: 'Spoke at the stove, though Mum was 1.3 m away' },
    ] },
  { id: 'window-chair', title: 'Climbing a chair by the window', line: 'Climbing next to a window: the voice at once.',
    stage: 'walker', zones: ['balcony', 'stove', 'water', 'window'], doors: { 'sim-balcony': 'open' }, props: [CHAIR_WINDOW],
    phases: [
      { id: 'walk', dur: 4.6, cap: '{name} walks to a chair under the window. Near a window, Nazar alerts Mum’s phone.',
        child: [{ show: [0.2, 3.2], pose: 'walk', face: [0.3, 1] }, { to: [0.9, 5.35], speed: 0.6 }, { pose: 'stand', face: [0, 1], wait: 99 }] },
      { id: 'climb', until: 'voice:window', max: 5, exp: 1.2, mark: 'climb', cap: '{name} climbs onto the chair. Next to a window, climbing is the danger itself, so Nazar speaks at once.',
        child: [{ lift: CHAIR_WINDOW.seat, to: [0.9, 5.8], speed: 0.5 }, { wait: 99 }] },
      { id: 'down', dur: 3.0, cap: 'The voice brings {name} down.', child: [{ wait: 0.6 }, { lift: 0, to: [0.9, 5.3], speed: 0.4 }, { wait: 99 }] },
      { id: 'done', dur: 2.0, cap: 'Back on the floor. The event says what happened: climbed down.' },
    ],
    expect: [
      { has: 'voice', kind: 'window', withinS: { mark: 'climb', s: 1.2 }, text: 'Spoke within about a second of the climb' },
      { has: 'end', kind: 'window', text: 'The alert ended when {name} came down' },
    ] },
  { id: 'carried', title: 'Carried past the balcony door', line: 'In Mum’s arms, nothing to warn about.',
    stage: 'walker', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'open' },
    phases: [
      { id: 'together', dur: 2.0, cap: 'Mum and {name} are together.',
        child: [{ show: [0.2, 3.09], pose: 'stand', face: [0, -1] }, { wait: 99 }],
        mum: [{ show: [0.2, 3.25], pose: 'stand', face: [0, -1] }, { wait: 99 }] },
      { id: 'pickup', dur: 1.5, cap: 'Mum picks {name} up.', child: [{ carry: 'mum', lift: 0.65, wait: 99 }] },
      { id: 'past', dur: 7.5, cap: 'She carries {name} past the open balcony door. In an adult’s arms, {name} is safe, so Nazar stays silent.',
        mum: [{ pose: 'walk', to: [-1.0, 5.5], speed: 0.9 }, { to: [0.5, 4.0], speed: 0.9 }, { pose: 'stand', face: [0, -1], wait: 99 }] },
      { id: 'down', dur: 2.5, cap: 'Mum puts {name} down beside her.', child: [{ lift: 0, wait: 0.6 }, { carry: null, wait: 99 }] },
      { id: 'done', dur: 1.5, cap: 'No alert at any point.' },
    ],
    expect: [{ none: ['start', 'voice', 'climb', 'sos'], text: 'No alert at any point' }] },
  { id: 'main-door', title: 'Out of the open main door', line: 'The voice first; then, out of sight at the door for 10 s, every phone rings.',
    stage: 'walker', zones: ['balcony', 'stove', 'water', 'exit'], doors: { 'sim-balcony': 'closed', 'sim-exit': 'open' },
    phases: [
      { id: 'alone', dur: 2.0, cap: '{name} is alone. The main door was left open.', child: [{ show: [0.0, 1.7], pose: 'stand', face: [1, 0.2] }, { wait: 99 }] },
      { id: 'approach', until: 'voice:exit', max: 12, exp: 4, cap: '{name} walks toward the open main door. Nazar alerts Mum’s phone, then speaks.',
        child: [{ pose: 'walk', to: [2.6, 2.35], speed: 0.6 }, { wait: 99 }] },
      { id: 'out', dur: 3.0, cap: 'This time {name} keeps going, out through the door.',
        child: [{ to: [4.1, 2.3], speed: 0.7 }, { hide: true }] },
      { id: 'gone', until: 'gone-out:exit', max: 14, exp: 9, cap: 'Out of sight at the open main door. If {name} is not seen again within 10 s, every phone rings.' },
      { id: 'done', dur: 2.5, cap: '“{name} may have gone out of the main door” went to every family phone.' },
    ],
    expect: [
      { has: 'voice', kind: 'exit', text: 'Spoke before {name} reached the main door' },
      { has: 'gone-out', kind: 'exit', text: 'Rang every phone after 10 s out of sight at the open door' },
    ] },
  { id: 'nap', title: 'Nap on the sofa', line: 'Voice off while Aaru sleeps; phones hear when Aaru wakes and nears the edge.',
    stage: 'walker', nap: true, zones: ['balcony', 'stove', 'water', 'bed'], doors: { 'sim-balcony': 'open' },
    phases: [
      { id: 'asleep', dur: 3.0, cap: 'Nap mode is on. {name} is asleep on the sofa, so Nazar keeps its voice off.',
        child: [{ show: [-2.7, 4.25], pose: 'lying', lift: 0.42, face: [0, 1] }, { wait: 99 }] },
      { id: 'wake', until: 'nap-waking:bed', max: 7, exp: 3.5, cap: '{name} sits up. After 3 s the phones at home hear that {name} is waking up.',
        child: [{ pose: 'sit', wait: 99 }] },
      { id: 'stand', until: 'nap-edge:bed', max: 6, exp: 1.5, cap: '{name} stands up on the sofa: the phones at home are told, still without the voice.',
        child: [{ pose: 'stand', to: [-2.5, 4.25], speed: 0.3 }, { wait: 99 }] },
      { id: 'down', until: 'voice:balcony', max: 12, exp: 6, cap: '{name} climbs down with nobody in view, so the voice is back on for the open balcony door.',
        child: [{ lift: 0, to: [-2.0, 4.6], speed: 0.4 }, { pose: 'walk', to: [-1.6, 5.95], speed: 0.5 }, { wait: 99 }] },
      { id: 'done', dur: 2.5, cap: 'Quiet while {name} slept; the voice only once {name} was up and heading for the door.' },
    ],
    expect: [
      { has: 'nap-waking', text: 'Told the phones that {name} was waking up' },
      { has: 'nap-edge', text: 'Alerted the phones when {name} stood on the sofa' },
      { has: 'nap-left', text: 'Turned the voice back on once {name} was off the sofa' },
      { has: 'voice', kind: 'balcony', text: 'Spoke at the open balcony door' },
    ] },
  { id: 'fall', title: 'A fall from a chair', line: 'A thud, then no movement: SOS to every phone.',
    stage: 'walker', zones: ['balcony', 'stove', 'water'], doors: { 'sim-balcony': 'open' }, props: [CHAIR_MIDDLE],
    phases: [
      { id: 'walk', dur: 3.2, cap: '{name} walks to a chair in the middle of the room.',
        child: [{ show: [-0.9, 3.0], pose: 'walk', face: [0.6, 1] }, { to: [0, 4.25], speed: 0.6 }, { pose: 'stand', face: [0, -1], wait: 99 }] },
      { id: 'climb', dur: 3.0, cap: '{name} climbs onto it. Away from windows and doors, Nazar alerts Mum’s phone without speaking.',
        child: [{ lift: CHAIR_MIDDLE.seat, to: [0, 4.62], speed: 0.5 }, { wait: 99 }] },
      { id: 'fall', dur: 6.5, sounds: [{ at: 0.3, label: 'Thump, thud' }], cap: '{name} falls and lies still. A thud, then no movement: Nazar raises an SOS on every family phone.',
        child: [{ pose: 'lying', lift: 0, to: [0.1, 4.0], speed: 2.0 }, { wait: 99 }] },
      { id: 'done', dur: 2.0, cap: 'Every family phone rang with the SOS.' },
    ],
    expect: [
      { has: 'climb', text: 'Alerted Mum’s phone about the climbing' },
      { has: 'sos', text: 'Raised an SOS after the thud and stillness' },
    ] },
];

export const scenarioById = id => SCENARIOS.find(s => s.id === id) || SCENARIOS[0];

// The sound group a scripted sound belongs to, as the microphone path would report it.
export const groupOf = label => Object.keys(SOUND_GROUPS).find(g => SOUND_GROUPS[g].names.includes(label)) || null;

// What a run showed against what the scenario should show. `log`: { events: [{ type, kind, at, dFloor }],
// statuses: Set of status titles, marks: { name: at } } with times in ms. Returns [{ ok, text }].
export function judge(sc, log, name = 'Aaru') {
  const evs = log.events || [], say = t => t.replaceAll('{name}', name);
  return (sc.expect || []).map(x => {
    let ok;
    if (x.status) ok = log.statuses?.has(x.status);
    else if (x.none) ok = !evs.some(e => x.none.includes(e.type) && (!x.kind || e.kind === x.kind));
    else {
      const e = evs.find(e => e.type === x.has && (!x.kind || e.kind === x.kind));
      ok = !!e;
      if (e && x.minDistM != null) ok = e.dFloor > x.minDistM;
      if (e && x.withinS) { const m = log.marks?.[x.withinS.mark]; ok = m != null && e.at >= m && e.at - m <= x.withinS.s * 1000; }
    }
    return { ok: !!ok, text: say(x.text) };
  });
}
