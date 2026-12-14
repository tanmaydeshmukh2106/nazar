# Nazar

**An on-device guardian that stops a toddler seconds before danger, whenever no adult is in reach.**

Track: Smart Living. iQOO Builders Cup, India Edition.

## Try it

**Live prototype: https://tanmaydeshmukh2106.github.io/nazar/** (Chrome on a computer or an Android phone)

- **Watch the simulation.** About 40 seconds of a simulated home, no camera needed. The people move on a script; every alert comes from the same tracker, floor map and risk engine that guard a real room.
- **Guard a room.** Uses the phone's camera. Box the hazards on screen, lay an A4 sheet on the floor to measure distances, and Nazar guards the room.
- **Join as a family phone.** Scan the guardian's pairing code with a second phone to get alerts, a live stick-figure view and the "I'm going" button.

## The problem

Young children in India are hurt most often at home, in the seconds when no adult is within reach.

- An ICMR multisite study of 31,020 children in 25,751 households found that more than half of injuries happened at home. Falls made up 54.8% of them [1].
- An estimated 82,000 children under five died of unintentional injuries in India in 2005. Drowning led in rural areas and falls in urban ones [2].
- Drowning is the fourth leading cause of death worldwide for children aged one to four, and WHO notes that the risk rises "outside of active adult supervision" [3].
- India counted 158.8 million children aged six or under in the 2011 Census [4].

No parent can watch every second, least of all while cooking, working from home or caring for an elder. Baby monitors stream video to a parent who must be looking, or alert after the event. Gates cover some hazards but not every doorway, window grill or bucket. What is missing is something that sees the approach, knows whether an adult can step in, and acts within those seconds.

## What Nazar does

Nazar is an Android app that turns a spare phone into a guardian for one room.

1. **Setup in about a minute.** The phone goes on a shelf facing the room. An on-device model proposes hazard zones (balcony door, stove, stairs, bucket, socket) and the parent confirms each one. An A4 sheet on the floor calibrates distances in metres, and one tap marks the child.
2. **Quiet guarding.** The phone tracks each person's position, speed and body pose many times a second. For every hazard it weighs how serious it is, how soon the child could reach it, whether the child can get at it as a crawler, walker or climber, and whether an adult is within reach.
3. **Action before harm.** When risk rises and no adult is close, the nearest family phone is alerted. If the child keeps going, the guardian phone says "ruko!" in the room and plays a familiar rhyme to draw the child away, and every family phone buzzes. A parent taps "I'm going" to stop the alerts to others; unanswered alerts escalate after 15 seconds.
4. **Learning from near misses.** Each event is kept as a stick-figure replay, never as video. Each evening the phone writes a short safety story, answers questions such as "How often did she go near the balcony this week?" and suggests stricter rules for hotspots. Nothing changes without a parent's yes.

Sound covers what the camera cannot see. Running water or a filling bathtub while the child heads for the bathroom raises a water alert, and a thud followed by stillness raises an SOS on every family phone.

## How it works

```mermaid
flowchart LR
    CAM[Ultra-wide camera] --> DET[Person and object detection<br/>EfficientDet-Lite on NPU]
    DET --> POSE[33-point body pose<br/>MediaPipe on NPU]
    POSE --> MAP[Floor map in metres<br/>A4 calibration]
    MAP --> RISK[Risk engine<br/>severity, time to reach,<br/>child stage, supervision]
    MIC[Microphones] --> SND[Sound cues<br/>YAMNet]
    SND --> RISK
    RISK -->|notice| FAM[Family phones<br/>Bluetooth and Wi-Fi Direct]
    RISK -->|voice| SPK[Speaker<br/>ruko and a rhyme]
    RISK --> LOG[Stick-figure replay<br/>no video stored]
    LOG --> LLM[Gemma 4 E2B on GPU<br/>room audit, daily story, questions]
    LLM -. suggests stricter rules,<br/>parent approves .-> RISK
```

Only the fast path can raise an alarm. The risk score is the product of four factors: hazard severity, the chance the child reaches the hazard within a few seconds on the floor map, whether the hazard is reachable at the child's stage, and whether any adult is within reach. Fixed thresholds with hysteresis move the guardian from watching, to a silent notice, to the voice, to an escalation. The language model advises and explains; it never sounds an alarm.

## What the phone does

| Phone part | Role in Nazar |
|---|---|
| Ultra-wide camera | Covers a room from one corner; a full-resolution still checks what is in a child's hand |
| NPU | Person and object detection (EfficientDet-Lite) and 33-point body pose (MediaPipe) through LiteRT |
| GPU | Gemma 4 E2B, an on-device language and vision model, for the room audit, daily story and questions |
| Microphones | Sound classes from YAMNet: running tap, bathtub, splash, thud, crying, smoke alarm |
| Speakers | The voice and rhyme that stop the child |
| Bluetooth and Wi-Fi Direct | Alerts and a live stick-figure view on family phones, without internet |
| Accelerometer and gyroscope | Detect a bumped phone and prompt recalibration |
| Battery and thermal sensors | Guarding through power cuts; frame rate and model work scaled to risk and heat |

Compute follows risk: two frames a second in an empty room, five with people present, and up to 30 when a child nears a hazard. On the iQOO 16, the Snapdragon NPU carries the vision models, the large battery covers power cuts, and bypass charging spares the battery during all-day use.

## Why it is new

- **Prediction, not detection.** Risk is scored on the time a child needs to reach a hazard on a calibrated floor map, so the warning comes while the child is still on the way.
- **Alerts that respect supervision.** Nazar stays silent while an adult is within reach and acts only in the gaps, which keeps false alarms rare enough that families leave it on.
- **Intervention in the room.** A voice and a rhyme redirect the child at once, before any adult could arrive. Paediatricians describe redirection as working well with toddlers [5].
- **A guardian that explains itself.** An on-device language model turns near misses into a daily story and proposes safer rules, while a fixed, testable risk engine alone decides alarms.

## Feasibility

Every part uses published, openly licensed models and standard Android interfaces. EfficientDet-Lite, MediaPipe Pose, YAMNet and Gemma 4 are Apache 2.0 licensed and run on LiteRT. Google reports over 56 of 72 benchmark models running in under 5 ms on the NPU of the Snapdragon 8 Elite Gen 5 [6], and Gemma 4 E2B returns its first token in 0.3 s on a current flagship phone's GPU [7]. Every model also runs on GPU or CPU, so the app works on any recent Android phone.

Pass marks: a warning before the child enters a zone in 27 of 30 approaches, no voice alerts with an adult in reach, under 0.3 s from frame to voice, and at most one voice alert an hour during normal family movement.

## Privacy

All models run on the phone. No video is stored or sent; events are kept as body keypoints only. Family phones connect directly over Bluetooth and Wi-Fi Direct, with no cloud account.

## Impact and business model

Nazar protects children with a phone the family already owns, so cost is not the barrier. Indian households hold an estimated 206 million unused phones and laptops [8].

| Plan | For | Price | Includes |
|---|---|---|---|
| Free | Any family | ₹0 | One room, early warnings, the voice and family alerts |
| Family | Homes with several rooms | ₹99 a month | Several rooms on spare phones, daily stories, questions and history |
| Creche | Creches and day-care centres | Per room, per month | Every room covered, staff phones, incident logs for parents |
| Licence | Phone makers | Per device | A built-in guardian mode that gives old phones a second life |

Every establishment in India with 50 or more employees must provide a creche [9], which gives the creche plan a ready market.

## Web prototype

The prototype runs the fast path of the design in Chrome, with the same pose, object and sound models.

| Part of the design | In the prototype | Code |
|---|---|---|
| People and 33-point pose | MediaPipe Pose Landmarker, high-accuracy or fast model, GPU with CPU fallback | `src/vision.js` |
| Room scan | EfficientDet-Lite0 proposes stoves, sinks and knives as hazard zones | `src/vision.js` |
| Floor map in metres | Homography from the four corners of an A4 sheet on the floor | `src/floor.js` |
| Tracking | Floor position, speed and height for each person; the smallest is the child, or a tap chooses | `src/scene.js` |
| Risk engine | R = S × P × A × G with the Watch, Notice, Voice, Escalate and SOS ladder and the voice budget | `src/engine.js` |
| Compute governor | 2, 5 or 30 frames a second by risk, capped by battery level and device pressure | `src/engine.js` |
| Sound cues | YAMNet: running water, a thud followed by stillness, crying, a smoke alarm | `src/sound.js` |
| Voice in the room | The child's name in Hindi or English, or the parent's recorded voice, then a rhyme | `src/voice.js` |
| Stick-figure replays | Body keypoints only, from five seconds before each event | `src/recorder.js` |
| Family phones | Alerts, live stick figures and "I'm going" | `src/family.js` |
| Slow path | Daily story, answers from the event log through tool calls, stricter-only rule suggestions | `src/advisor.js` |
| Simulation | A scripted home that feeds 33-point poses into the same pipeline | `src/sim.js` |

In the browser, family phones pair over WebRTC through a public signalling server, while the Android design links them over Bluetooth and Wi-Fi Direct. The browser has no on-device language model, so the slow path answers a fixed set of questions from the event log through the same tools the model calls in the Android design.

To run it locally, serve this folder over HTTP, for example with `python -m http.server`, and open it in Chrome. The camera needs HTTPS or localhost.

## Third-party software

Pose, object and sound models and their runtimes: Google MediaPipe, Apache License 2.0. Pairing: PeerJS, MIT License. QR codes: qrcode-generator by Kazuhiko Arase, MIT License. Typeface: Inter, SIL Open Font License 1.1.

## References

1. Nooyi SC, et al. [Descriptive epidemiology of unintentional childhood injuries in India: an ICMR Taskforce multisite study](https://www.indianpediatrics.net/June2021/517.pdf). *Indian Pediatrics*. 2021;58:517.
2. Jagnoor J, et al. [Unintentional injury deaths among children younger than 5 years of age in India: a nationally representative study](https://doi.org/10.1136/ip.2010.029934). *Injury Prevention*. 2011;17(3):151–155.
3. World Health Organization. [Drowning](https://www.who.int/news-room/fact-sheets/detail/drowning). Fact sheet, 1 May 2026.
4. Office of the Registrar General and Census Commissioner, India. *Census of India 2011: Primary Census Abstract*.
5. Canadian Paediatric Society. [Positive discipline for young children](https://caringforkids.cps.ca/handouts/behavior-and-development/positive-discipline-for-young-children). *Caring for Kids*.
6. Google. [Unlocking peak performance on Qualcomm NPU with LiteRT](https://developers.googleblog.com/en/unlocking-peak-performance-on-qualcomm-npu-with-litert/). *Google Developers Blog*.
7. Google AI Edge. [Gemma 4 on LiteRT-LM](https://developers.google.com/edge/litert-lm/models/gemma-4).
8. Business Standard. [206 million obsolete devices lying with households](https://www.business-standard.com/industry/news/from-smart-phones-to-laptops-206-mn-obsolete-devices-lying-with-households-123090101058_1.html). 1 September 2023.
9. Government of India. *Maternity Benefit (Amendment) Act, 2017*, section 11A.
