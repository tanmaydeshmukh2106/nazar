# Nazar

**A spare Android phone that steps in before a toddler reaches danger, and stays quiet while an adult is close enough to.**

[![Tests](https://github.com/tanmaydeshmukh2106/nazar/actions/workflows/ci.yml/badge.svg)](https://github.com/tanmaydeshmukh2106/nazar/actions/workflows/ci.yml)

Track: Smart Living. iQOO Builders Cup, India Edition. Team lmaoxd.

- **Live app: https://tanmaydeshmukh2106.github.io/nazar/** (Chrome on an Android phone or a computer)
- **Demo room: https://tanmaydeshmukh2106.github.io/nazar/#/sim** (a simulated home, no camera needed)
- **Pitch deck (PDF): https://tanmaydeshmukh2106.github.io/nazar/docs/Nazar-deck.pdf**

## Verify it in two minutes

| Claim | Where to check |
|---|---|
| Runs in Chrome on a phone, nothing to install | Open the live link |
| Speaks before the child reaches the hazard | Demo room, "Alone at the open balcony door" |
| Stays silent while an adult is in reach | Demo room, "Mum within reach" and "Carried past the balcony door" |
| Knows when a door is closed | Demo room, "The same walk, door closed" |
| Counts less on an adult who may be distracted | Demo room, "The doorbell rings" |
| Sees a climb, a fall and a child leaving the room | Demo room, "Climbing a chair by the window", "A fall from a chair" and "Out of the open main door" |
| Says why it acted | "Why Nazar is acting" during any scenario; the Events tab replays each alert as stick figures |
| Decides on the phone; no video goes to a server | The Health screen shows each model and where it runs; the browser's network panel shows no uploads. Live view is a direct phone-to-phone call and is refused when the only route is a relay server |
| Decisions are tested | The Tests badge above: `npm test` runs every demo room scenario through the real engine |

## The problem

Young children in India are hurt most often at home, in the seconds when no adult is within reach.

- An ICMR multisite study of 31,020 children found that more than half of injuries happened at home, and falls made up 54.8% of them [1].
- An estimated 82,000 children under five died of unintentional injuries in India in 2005. Drowning led in rural areas and falls in urban ones [2].
- Drowning is the fourth leading cause of death worldwide for children aged one to four, and WHO notes that the risk rises "outside of active adult supervision" [3].

No parent can watch every second, least of all while cooking, working from home or caring for an elder. A camera that streams to a parent needs someone looking at the screen, and most alarms sound after the event. Nazar watches for the approach, checks whether an adult can get there first, and acts in the room only when nobody can.

## What Nazar does

A day with Nazar for Aaru, a crawling toddler, and the family:

1. **Set up once.** The spare phone goes on a shelf facing the room. The parent taps each danger to outline it (the room scan suggests stoves, sinks and knives), shows each door, gate or window once open and once closed, and walks across the room so Nazar can measure the floor. An A4 sheet on the floor works too.
2. **Quiet while an adult is close.** Nazar follows every person on a floor map in metres. While Mum can step in, it stays silent, even next to the stove.
3. **The phone first.** When Aaru heads alone for the open balcony door, Mum's phone gets an alert while Aaru is still on the way.
4. **Then the voice in the room.** If Aaru keeps going, the guardian phone calls "Aaru, ruko!" in Hindi or English, or in the parent's own recorded voice, then plays a rhyme, and every family phone rings. "I'm going" on any phone tells the others. An alert nobody answers escalates after 15 seconds.
5. **When something has happened.** A fall followed by stillness raises an SOS on every family phone, with Call 112 and first-aid steps on screen. A child who goes out of the main door and is not seen again alerts every phone 10 seconds after the last sighting. Nap mode keeps the voice off while Aaru sleeps and tells the family when Aaru wakes and gets down.
6. **Afterwards.** Each alert is kept as a stick-figure replay with the reason Nazar acted. The Insights tab sums up the near misses and suggests stricter rules for hotspots, which change nothing without a parent's yes.

## Everything it does

**Setup**
- Installs from Chrome on the phone, with no account; opens offline once installed.
- Checks the phone's tilt and the light, then measures the floor in metres from a short walk or an A4 sheet.
- A room scan suggests stoves, sinks and knives; a tap outlines each danger.
- Doors and windows are taught once open and once closed.
- The child's age stage and language, and the call-back recorded in a parent's own voice.
- Family phones join with a QR code; a last self-test runs before guarding.

**In the room**
- Silent while an adult can step in; stricter after a doorbell or a cooker whistle.
- Family phones first, with the reason; then "Aaru, ruko!" in Hindi or English and a rhyme.
- The voice at once for a climb. A fall followed by stillness raises an SOS with Call 112 and first aid.
- Nap mode keeps the voice off and tells the family when the child wakes. The main door alerts every phone 10 seconds after the last sighting.
- An alert nobody answers escalates after 15 seconds.

**Family phones**
- "I'm going" tells the others; holding "It's fine" quiets the phones while the voice stays on.
- Hindi or English on each phone, live stick figures of the room, and live view on request (60 seconds, phone to phone).
- Every alert is replayed as stick figures with its reason. Today maps where the child spent time; Insights finds near-miss hotspots and suggests stricter rules, which apply only with a parent's yes.
- Recordings by choice, kept on the guardian for 7 days.

**The guardian phone**
- A calm, dim screen that the alert fills, with "I'm here" on every alert; a hold stops guarding.
- Notices when it is moved and asks for the floor to be measured again.
- The frame rate follows risk (2, 5 or 30 a second) and eases off when the battery runs low.
- The Health screen and a session report; "Erase everything" deletes all of it in one step.

## Why it is new

- **Prediction, not detection.** Risk is scored on the time the child needs to reach a hazard on a calibrated floor map, so the warning comes while the child is still on the way.
- **Alerts that respect supervision.** Nazar stays silent while an adult can step in and acts only in the gaps, so families can leave it on.
- **Intervention in the room.** A familiar voice and a rhyme redirect the child at once, before any adult could arrive. Paediatricians describe redirection as working well with toddlers [4].
- **Every alert explains itself** in one sentence and four numbers, from fixed, tested code.

## How it works

```mermaid
flowchart LR
    CAM[Camera] --> POSE[Body pose, 33 points<br/>MediaPipe, GPU or CPU]
    CAL[Walk or A4 calibration] --> MAP
    POSE --> MAP[Tracker on a floor map<br/>position, speed, posture]
    MAP --> RISK[Risk engine<br/>R = S x P x A x G]
    DOOR[Door state<br/>taught pictures] --> RISK
    MIC[Microphone] --> SND[Sounds<br/>YAMNet] --> RISK
    RISK -->|notice| FAM[Family phones<br/>phone to phone]
    RISK -->|voice| SPK[Speaker<br/>name, ruko, rhyme]
    RISK -->|escalate, SOS| FAM
    RISK --> REP[Stick-figure replay]
    REP --> ADV[Insights<br/>stricter rules only]
    ADV -. parent approves .-> RISK
```

Only the risk engine can raise an alarm. It is fixed, tested code; the models only feed it evidence. For every hazard, on every frame, it multiplies four numbers between 0 and 1:

- **S, severity:** how bad the hazard is, from 1.0 for an open balcony door to 0.8 for a socket. A taught door that is closed counts for a tenth.
- **P, reach:** how soon the child could get there, from the distance on the floor map and the speed toward it: exp(-seconds to reach / 3 s).
- **A, access:** whether the child can get at it at their stage. A crawler near a stove counts 0.25, because the hob is out of reach; a climber counts 1.0.
- **G, gap in supervision:** 1 when no adult can step in, 0.15 when an adult can reach the child first.

The result moves Nazar up a fixed ladder: a phone alert at 0.30 held for a second, the voice at 0.60, and an escalation after 15 seconds without an answer.

**Worked example, from the demo room.** Aaru crawls toward the open balcony door, alone. At 1.2 m and 2.4 s away, R = 1.0 × 0.45 × 0.9 × 1 = 0.41, so Mum's phone gets an alert. At 0.7 m and 1.1 s away, R = 1.0 × 0.70 × 0.9 × 1 = 0.63, so the guardian phone speaks. With Mum in reach, G = 0.15 and the same walk gives R = 0.09: silence.

- **Floor in metres.** The phone's tilt comes from gravity. A person of known height walking across the room fixes the camera's height and field of view, so every foot lands on the floor map in metres. An A4 sheet on the floor is the other way.
- **Doors, gates and windows.** The parent shows each one open and closed once. Every 2 seconds Nazar compares the hazard's picture with those two, kept as embeddings, never as images.
- **Supervision and distraction.** For 90 seconds after a doorbell, a knock, a ringing phone or a cooker whistle, an adult must be nearer to count, because injuries follow lapses in supervision, not only an empty room. "I'm here" on the guardian phone counts as an adult in reach for a minute.
- **Climbs, falls, naps and the main door.** Watchers on the same tracks see a child climbing near a window, balcony or stairs, a fall followed by stillness (with or without a thud), a child waking from a nap, and a child leaving through the main door.
- **Sounds for what the camera cannot see.** YAMNet hears running water, a filling bathtub, a splash, a thud, crying, breaking glass and a smoke alarm.
- **Compute follows risk.** Two frames a second in an empty room, five with people in view, 30 near a hazard, capped on low battery.

## What the phone does

| Phone part | Role in Nazar |
|---|---|
| Camera | The room, for body pose and door state |
| GPU | Body pose through MediaPipe, with a CPU fallback |
| CPU | Tracking, the floor map and the risk engine |
| Microphone | Sound classes from YAMNet |
| Speaker | The child's name, "ruko" and a rhyme |
| Accelerometer | Notices a bumped or moved phone and asks for the floor to be measured again |
| Battery | Lowers the frame rate when the battery runs low |
| Screen | A dim guarding screen that fills with the alert and an "I'm here" button |
| Wi-Fi | Alerts, live stick figures and "I'm going" between the phones |

## Measured

The demo room runs the real tracker and risk engine on scripted people, so its numbers are exact and repeat on every run. `npm test` checks them on every push (203 tests). Frames analysed at 15 a second; the phone uses 30 near a hazard.

| Measure | Result | How |
|---|---|---|
| Spoke before the child reached the hazard | 5 of 5 approaches by a child alone | Balcony door twice, the window by a chair, the main door, the balcony after a nap |
| First phone alert | 0.9 to 1.6 m, 1.0 to 2.4 s before the hazard | The engine's distance and time to reach at the alert |
| Voice | 0.5 to 0.9 m, 0.6 to 1.3 s before the hazard | The same, at the first word |
| Voices with an adult in reach | 0 | "Mum within reach", "Carried past the balcony door", the stove walk without a doorbell |
| Closed door | No alert, even at the door | "The same walk, door closed" |

On the team's Android phone, during setup and guarding:

| Measure | Result | How |
|---|---|---|
| Setup | Six steps, from install to guarding | Installed from Chrome, no account |
| Camera | 720 × 1280 | The guardian phone's self-test |
| Frame rate | 2 a second while the room is empty, 5 with people in view | The guarding screen |

The Health screen measures a real session on the phone: frame rate per tier, the time from decision to voice, battery use per hour and voices per hour. "Export session report" saves them as a table.

## Where it works

- One guardian phone per room, placed high so its camera sees the floor near each hazard.
- Ordinary room light. When the room is too dark or the camera is covered, the guardian phone says so instead of guessing.
- Alongside the family: Nazar covers the seconds when no adult is close enough.

## Privacy

- Every decision is made on the guardian phone. No video ever goes to a server.
- Stick-figure events stay in memory for the session only.
- Settings, hazard zones, the floor measurement, taught doors (as embeddings) and the parent's recorded voice stay in the browser on the phone.
- **Live view** is off by default. Once the family turns it on, a paired phone can see the room for 60 seconds as a direct phone-to-phone call, and everyone in the room sees who is viewing. A call that could only go through a relay server is refused.
- **Recordings** are off by default. Once turned on, each alert keeps snapshots, two a second from 5 seconds before to 5 seconds after (30 seconds at most), and a short video if chosen, on the guardian phone only. They are deleted after 7 days, or oldest first beyond 200 MB. A family phone can play one over a direct connection.
- "Erase everything" in Settings deletes all of it from the phone in one step.

## Impact and business model

Nazar protects children with a phone the family already owns, so cost is not the barrier. Indian households hold an estimated 206 million unused phones and laptops [5].

| Plan | For | Price | Includes |
|---|---|---|---|
| Free | Any family | ₹0 | One room, early warnings, the voice and family alerts |
| Family | Homes with several rooms | ₹99 a month | Several rooms on spare phones, insights and history |
| Creche | Creches and day-care centres | Per room, per month | Every room covered, staff phones, incident logs for parents |
| Licence | Phone makers | Per device | A built-in guardian mode that gives old phones a second life |

Every establishment in India with 50 or more employees must provide a creche [6], which gives the creche plan a ready market.

## Run it yourself

Serve this folder over HTTP and open it in Chrome:

```
python -m http.server 8000
```

Then open http://localhost:8000/#/sim for the demo room. The camera needs HTTPS or localhost. `npm test` runs the unit and scenario tests on Node 22 or later.

## Models and libraries

All models run on the device.

| Job | Model | Licence |
|---|---|---|
| Body pose | MediaPipe Pose Landmarker, lite or full | Apache 2.0 |
| Room scan suggestions | EfficientDet-Lite0 (COCO) through MediaPipe | Apache 2.0 |
| Door, gate and window state | MediaPipe Image Embedder (MobileNet V3 small) | Apache 2.0 |
| Tap to outline a hazard | MediaPipe Interactive Segmenter (MagicTouch) | Apache 2.0 |
| Sounds | YAMNet through MediaPipe | Apache 2.0 |

Libraries: MediaPipe Tasks 0.10.14 (Apache 2.0); PeerJS 1.5.4 for pairing (MIT); three.js for the demo room (MIT); qrcode-generator by Kazuhiko Arase (MIT); the Inter and JetBrains Mono typefaces (SIL Open Font License 1.1). The first-aid steps on the SOS card link to the health bodies they come from.

## References

1. Nooyi SC, et al. [Descriptive epidemiology of unintentional childhood injuries in India: an ICMR Taskforce multisite study](https://www.indianpediatrics.net/June2021/517.pdf). *Indian Pediatrics*. 2021;58:517.
2. Jagnoor J, et al. [Unintentional injury deaths among children younger than 5 years of age in India: a nationally representative study](https://doi.org/10.1136/ip.2010.029934). *Injury Prevention*. 2011;17(3):151–155.
3. World Health Organization. [Drowning](https://www.who.int/news-room/fact-sheets/detail/drowning). Fact sheet, 1 May 2026.
4. Canadian Paediatric Society. [Positive discipline for young children](https://caringforkids.cps.ca/handouts/behavior-and-development/positive-discipline-for-young-children). *Caring for Kids*.
5. Business Standard. [206 million obsolete devices lying with households](https://www.business-standard.com/industry/news/from-smart-phones-to-laptops-206-mn-obsolete-devices-lying-with-households-123090101058_1.html). 1 September 2023.
6. Government of India. *Maternity Benefit (Amendment) Act, 2017*, section 11A.
