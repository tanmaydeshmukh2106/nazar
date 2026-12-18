// Supervision (FEATURES B3): can an adult step in before the child reaches a hazard? The answer sets G in
// R = S x P x A x G. Injuries follow lapses in the quality of supervision, not only an empty room, so for 90 s after
// a distraction sound (a doorbell, a phone ringing, a cooker whistle) an adult must be nearer and gets less credit.
// A child in an adult's arms is with that adult. Pure, so it is tested in Node.
import { CFG } from './config.js';

export const SUP = {
  distractMs: 90000,   // how long a distraction sound weakens supervision
  distractReachM: 1.0, // an adult this close still counts while distracted (1.5 m otherwise)
  distractReactS: 1.5, // added to the adult's reaction time while distracted
  distractG: 0.4,      // G while supervised but distracted (0.15 otherwise)
  hereMs: 60000,       // an adult tapped "I'm here" on the guardian phone: supervised this long
};

export class Supervision {
  constructor() { this.reset(); }
  reset() { this.until = -Infinity; this.cause = null; this.hereUntil = -Infinity; }
  // An adult tapped "I'm here" on the guardian phone, which stands in the room with the child.
  here(now) { this.hereUntil = now + SUP.hereMs; }

  // A distraction sound was heard: `cause` is what to call it ("Doorbell").
  distract(now, cause) { this.until = now + SUP.distractMs; this.cause = cause || 'A distraction'; }
  distracted(now) { return now < this.until; }
  // Whole seconds left in the distraction window, or 0.
  leftS(now) { return this.distracted(now) ? Math.ceil((this.until - now) / 1000) : 0; }

  // nearD: floor distance to the nearest adult (Infinity without one); eta: seconds until the child reaches the
  // hazard (Infinity when not approaching); posture: the child's posture label.
  // Returns { supervised, reason: 'carried' | 'reach' | 'intercept' | '', G, distracted }. `calm` judges as if no
  // distraction had been heard.
  judge(now, nearD, eta, posture, calm = false) {
    const R = CFG.reach, distracted = !calm && this.distracted(now);
    if (posture === 'carried') return { supervised: true, reason: 'carried', G: 0, distracted };
    if (now < this.hereUntil) return { supervised: true, reason: 'here', G: R.supervisedG, distracted };
    const reach = distracted ? SUP.distractReachM : R.adultReachM;
    const react = R.adultReactS + (distracted ? SUP.distractReactS : 0);
    let reason = '';
    if (nearD <= reach) reason = 'reach';
    else if (isFinite(nearD) && isFinite(eta) && nearD / R.adultSpeed + react <= eta) reason = 'intercept';
    const supervised = !!reason;
    return { supervised, reason, G: supervised ? (distracted ? SUP.distractG : R.supervisedG) : 1, distracted };
  }
}
