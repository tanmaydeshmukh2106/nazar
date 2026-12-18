// Tunables for the guardian. Values follow the Nazar system design.

// Hazard kinds. S: how serious; A: how reachable at each stage. `above`: usually this many metres above the floor
// (on a wall, counter or table), so setup asks for the floor line below it and starts that line there. `other` takes
// S from the parent's Low, Medium or High.
export const HAZARDS = {
  balcony: { label: 'Balcony door', short: 'Balcony', S: 1.0, A: { crawler: 0.9, walker: 1.0, climber: 1.0 },
    tip: 'Keep the balcony door latched, with the latch above child height.' },
  stairs: { label: 'Stairs', short: 'Stairs', S: 0.9, A: { crawler: 1.0, walker: 1.0, climber: 1.0 },
    tip: 'Fit a gate at the top and the bottom of the stairs.' },
  water: { label: 'Water', short: 'Water', S: 1.0, A: { crawler: 1.0, walker: 1.0, climber: 1.0 },
    tip: 'Empty buckets and tubs straight after use, and keep the bathroom door shut.' },
  stove: { label: 'Stove', short: 'Stove', S: 1.0, A: { crawler: 0.25, walker: 0.6, climber: 1.0 }, above: 0.8,
    tip: 'Cook on the back burners and turn pan handles inward.' },
  socket: { label: 'Socket', short: 'Socket', S: 0.8, A: { crawler: 1.0, walker: 0.8, climber: 0.7 }, above: 0.3,
    tip: 'Fit covers on low sockets and tidy loose wires.' },
  sharp: { label: 'Sharp things', short: 'Sharp', S: 0.8, A: { crawler: 0.4, walker: 0.8, climber: 1.0 }, above: 0.75,
    tip: 'Move knives and scissors to a high drawer.' },
  window: { label: 'Window', short: 'Window', S: 1.0, A: { crawler: 0.2, walker: 0.6, climber: 1.0 }, above: 0.9,
    tip: 'Fit window locks or guards, and keep furniture away from windows.' },
  poison: { label: 'Medicines and cleaners', short: 'Medicines', S: 0.9, A: { crawler: 1.0, walker: 1.0, climber: 1.0 }, above: 0.5,
    tip: 'Keep medicines and cleaners locked up, out of reach and out of sight.' },
  hot: { label: 'Iron or heater', short: 'Heater', S: 0.8, A: { crawler: 0.8, walker: 0.9, climber: 1.0 }, above: 0.5,
    tip: 'Unplug the iron after use and keep its cord out of reach.' },
  exit: { label: 'Main door', short: 'Main door', S: 0.9, A: { crawler: 0.6, walker: 1.0, climber: 1.0 },
    tip: 'Keep a latch high on the main door.' },
  // Not a danger in itself: where the child naps (FEATURES B14). S 0, so it never alerts on its own.
  bed: { label: 'Bed', short: 'Bed', S: 0, A: { crawler: 1, walker: 1, climber: 1 },
    tip: 'For naps, push the bed against the wall and put a mat on the floor beside it.' },
  other: { label: 'Other danger', short: 'Other', S: 0.6, A: { crawler: 1.0, walker: 1.0, climber: 1.0 }, above: 0,
    tip: 'Move it out of reach, or block the way to it.' },
};

export const STAGES = { crawler: 'Crawler', walker: 'Walker', climber: 'Climber' };

// Age in months sets the default stage (FEATURES A6): under 12 a crawler, 12 to 24 a walker, over 24 a climber.
export const AGE = { min: 6, max: 48 };
export const stageForAge = m => (m < 12 ? 'crawler' : m <= 24 ? 'walker' : 'climber');

export const CFG = {
  // Ladder: Watch < 0.3; Notice at 0.3 held 1 s; Voice at 0.6 for 3 frames (off below 0.4); Escalate after 15 s.
  // An event closes 3 s after the risk clears, so a quick relapse is the same event; the voice never repeats within 6 s.
  ladder: { notice: 0.30, noticeHoldMs: 1000, voiceOn: 0.60, voiceOff: 0.40, voiceFrames: 3, quiet: 0.20, escalateMs: 15000, endHoldMs: 3000, revoiceMs: 6000 },
  // At most 3 voice prompts per zone per 10 minutes, so the voice keeps its effect.
  voiceBudget: { max: 3, windowMs: 10 * 60 * 1000 },
  // A stove with no cooking heard for cookingMs counts for idleFactor (hobs stay hot); only while sound cues listen.
  stove: { cookingMs: 10 * 60000, idleFactor: 0.6 },
  // Climbing within nearM of these hazards plays the voice at once and escalates sooner; elsewhere it is a notice.
  climb: { nearM: 1.0, kinds: ['balcony', 'window', 'stairs'], escalateMs: 5000 },
  reach: { childArmM: 0.30, adultReachM: 1.5, adultSpeed: 1.4, adultReactS: 0.8, supervisedG: 0.15, contactM: 0.5 },
  // P(reach) = exp(-ETA / tau), or closeness when lingering within lingerM (not when moving away).
  pReach: { tauS: 3.0, lingerM: 0.6, minApproach: 0.05 },
  // Compute follows risk: 2 fps empty room, 5 fps with people, 30 fps near a hazard.
  governor: { idle: 2, present: 5, hazard: 30, idleAfterMs: 3000, nearM: 1.2, nearEtaS: 3 },
  sound: { waterBoost: 0.3, waterHoldMs: 4000, gapMs: 1500 },
  sos: { watchMs: 8000, stillMs: 3000, stillM: 0.15, settleMs: 1000 },
  replay: { preMs: 5000, postMs: 2500, maxMs: 20000 },
  track: { matchDist: 0.22, lostMs: 1500, smooth: 0.45, velWindowMs: 800, sizeWeight: 0.15 },
};

// YAMNet class names (each checked against the model's own label list) and when each group counts: the lowest
// score, and for cooking two hits within 10 s. Sound alone never plays the voice (a TV plays these sounds too);
// only the smoke alarm alerts every phone.
export const SOUND_GROUPS = {
  water: { names: ['Water tap, faucet', 'Bathtub (filling or washing)', 'Splash, splatter', 'Sink (filling or washing)', 'Fill (with liquid)'], min: 0.25 },
  thud: { names: ['Thump, thud'], min: 0.25 },
  cry: { names: ['Baby cry, infant cry', 'Crying, sobbing', 'Screaming'], min: 0.25 },
  smoke: { names: ['Smoke detector, smoke alarm', 'Fire alarm'], min: 0.25 },
  distraction: { names: ['Doorbell', 'Ding-dong', 'Knock', 'Telephone bell ringing', 'Ringtone', 'Alarm clock'], min: 0.30 },
  cooking: { names: ['Frying (food)', 'Sizzle', 'Boiling', 'Steam whistle', 'Whistle'], min: 0.20, times: 2, withinMs: 10000 },
  breaking: { names: ['Shatter', 'Smash, crash', 'Breaking', 'Glass'], min: 0.35 },
};
// What a distraction sound is called in status lines and alerts. A whistle while cooking counts as one too.
export const DISTRACTION_CAUSE = {
  Doorbell: 'Doorbell', 'Ding-dong': 'Doorbell', Knock: 'Knock at the door', 'Telephone bell ringing': 'Phone ringing',
  Ringtone: 'Phone ringing', 'Alarm clock': 'Alarm clock', 'Steam whistle': 'Cooker whistle', Whistle: 'Whistle',
};

// Objects the room scan can turn into hazard zones (COCO labels from EfficientDet-Lite).
export const COCO_HAZARD = {
  oven: 'stove', microwave: 'stove', toaster: 'stove',
  sink: 'water', toilet: 'water',
  knife: 'sharp', scissors: 'sharp',
};

export const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
];

// Joints sent to family phones (keypoints only, never video).
export const FAMILY_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
export const FAMILY_BONES = [[1, 2], [1, 3], [3, 5], [2, 4], [4, 6], [1, 7], [2, 8], [7, 8], [7, 9], [9, 11], [8, 10], [10, 12]];
