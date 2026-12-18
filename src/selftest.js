// The self-test (FEATURES A9): each link of the chain once, from a plain snapshot of the guardian. Pure, so the
// rows and the verdict are tested in Node; src/ui/selftest.js gathers the snapshot, runs the checks and draws them.
// A row is ok, fix (works, with something to fix), block (Nazar cannot guard), wait (a check still to do) or off.
import { TEST_WAIT_MS } from './pairing.js';

const TIER = { idle: 'the room is empty, so it saves power', present: 'people in view', hazard: 'someone near a danger' };
const SIM = ' (simulated)';
const DOOR = { open: 'open now', closed: 'closed now', unknown: 'unclear now, so it counts as open' };

// "a", "a and b", "a, b and c"
export const listing = items => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export function selfTest(s) {
  const rows = [], add = r => rows.push(r);

  const cam = s.camera || {}, fps = cam.fps ? `${cam.fps} fps now, ${TIER[cam.tier] || 'running'}.` : '';
  if (s.sim) add({ id: 'camera', state: 'ok', title: 'Simulated camera', detail: fps });
  else if (!cam.running) add({ id: 'camera', state: 'block', title: 'Camera not running', detail: 'Allow the camera for this site in Chrome, then reload the page.', fix: 'Turn the camera on.' });
  else add({ id: 'camera', state: 'ok', title: `Camera on, ${cam.size}`, detail: fps });

  const per = s.person || {};
  if (per.seen) add({ id: 'person', state: 'ok', title: s.sim ? 'Saw people in the room' : 'Saw a person', detail: per.now ? 'In view now.' : 'Seen during this test.' });
  else if (s.sim) add({ id: 'person', state: 'wait', title: 'Waiting for someone to come in', detail: 'The simulated family walks in soon.', short: 'someone to come in' });
  else add({ id: 'person', state: 'wait', title: 'Wave at the phone', detail: 'Stand where it can see you, then wave.', short: 'wave at the phone' });

  const fl = s.floor || {}, near = (fl.dist || []).slice(0, 3);
  const dist = near.length ? `${fl.who || 'You are'} ${listing(near.map(d => `${d.m.toFixed(1)} m from the ${d.label}`))}.` : '';
  const stand = s.sim ? '' : 'Stand in the room to see your distance to each danger.';
  if (s.sim) add({ id: 'floor', state: 'ok', title: `Floor measured${SIM}`, detail: dist });
  else if (fl.mode === 'walk' && fl.quality === 'poor') add({ id: 'floor', state: 'fix', title: 'Floor measured, roughly', detail: dist || stand, fix: 'Measure the floor again: walk to the far side and back.', go: 'measure' });
  else if (fl.mode === 'walk') add({ id: 'floor', state: 'ok', title: 'Floor measured by walking', detail: dist || stand });
  else if (fl.mode === 'sheet') add({ id: 'floor', state: 'ok', title: 'Floor measured with an A4 sheet', detail: dist || stand });
  else add({ id: 'floor', state: 'fix', title: 'Floor estimated', detail: `Distances are rough until the floor is measured. ${dist}`.trim(), fix: 'Measure the floor: walk once across the room.', go: 'measure' });

  const ch = s.child || {};
  add({ id: 'child', state: 'ok', title: `${ch.name || 'Your child'}, ${String(ch.stage || '').toLowerCase()}${ch.ageMonths != null ? `, ${ch.ageMonths} months` : ''}${s.sim ? SIM : ''}`, detail: 'The rules for each danger follow this stage.' });

  const zs = s.zones || [];
  if (!zs.length) add({ id: 'hazards', state: 'block', title: 'No dangers marked', detail: 'Nazar has nothing to watch yet.', fix: 'Mark the dangers: tap each one.', go: 'hazards' });
  else add({ id: 'hazards', state: 'ok', title: `${zs.length} ${zs.length === 1 ? 'danger' : 'dangers'} marked`, detail: `${listing(zs.map(z => z.label))}.` });

  // Doors, gates and windows that can be taught open and closed. The demo room has no door watch.
  const doors = s.sim ? [] : zs.filter(z => z.teachable);
  const untaught = doors.filter(d => !d.taught);
  if (untaught.length) {
    const names = listing(untaught.map(d => d.label));
    add({ id: 'doors', state: 'fix', title: untaught.length <= 2 ? `${names} not taught` : `${untaught.length} doors not taught`, detail: 'Until it is taught, a door counts as open, so Nazar alerts even when it is shut.', fix: `Teach the ${names} open and closed.`, go: 'hazards' });
  } else if (doors.length) {
    add({ id: 'doors', state: 'ok', title: doors.length === 1 ? `${doors[0].label} taught` : 'Doors taught', detail: doors.map(d => `${d.label}: ${DOOR[d.state] || 'not checked yet'}.`).join(' ') });
  }

  const v = s.voice || {};
  const how = v.source === 'recording' ? 'your recorded call' : `“${v.call}” in the phone’s ${v.lang === 'hi' ? 'Hindi' : 'English'} voice`;
  const bt = 'With a Bluetooth speaker or earphones connected, the call plays there instead.';
  if (!v.played) add({ id: 'voice', state: 'wait', title: v.ready ? 'Play the call' : 'Sound is off', detail: v.ready ? `Plays ${how}. Listen from the far side of the room.` : 'Chrome plays sound only after a tap on the page. Tap Play the call.', action: 'play', short: 'play the call' });
  else if (v.heard == null) add({ id: 'voice', state: 'wait', title: 'Could you hear it from the far side?', detail: `Stand where your child plays. ${bt}`, action: 'heard', short: 'say if you heard the call' });
  else if (v.heard) add({ id: 'voice', state: 'ok', title: 'Call heard from the far side', detail: `Nazar plays ${how}.` });
  else add({ id: 'voice', state: 'fix', title: 'Call too quiet', detail: `Turn the media volume to maximum. ${bt}`, fix: 'Turn the media volume up, and disconnect Bluetooth speakers.', action: 'play' });
  if (v.noHindi) add({ id: 'hindi', state: 'fix', title: 'No Hindi voice on this phone', detail: 'The phone may read the call badly. Record your own voice, or install Google’s Hindi voice in Android text-to-speech settings.', fix: 'Record your voice for the call.', go: 'child' });

  const so = s.sound || {};
  if (s.sim) add({ id: 'sound', state: 'ok', title: `Heard a clap${SIM}`, detail: 'In a real room this checks the microphone and the sound cues.' });
  else if (!so.enabled) add({ id: 'sound', state: 'off', title: 'Sound cues off', detail: 'Optional. With sound cues on, Nazar also hears thuds, crying, smoke alarms, doorbells and phones.' });
  else if (!so.running) add({ id: 'sound', state: 'fix', title: 'Sound cues not running', detail: 'The microphone did not start.', fix: 'Turn sound cues off and on again in Settings.' });
  else if (so.clap) add({ id: 'sound', state: 'ok', title: 'Heard a clap', detail: 'The microphone and the sound cues work.' });
  else add({ id: 'sound', state: 'wait', title: 'Clap twice', detail: 'Nazar listens for it.', short: 'clap twice' });

  const fam = s.family || {}, phones = fam.phones || [];
  if (fam.simPhone) add({ id: 'family', state: 'ok', title: `Mum’s phone answered${SIM}`, detail: 'Pair a real phone from the Live tab to test it.' });
  else if (!phones.length) add({ id: 'family', state: 'fix', title: 'No family phone', detail: 'Alerts sound only in this room.', fix: 'Pair a family phone.', go: 'family' });
  else {
    const tested = phones.filter(p => p.testAt != null && p.testAt >= (fam.since ?? 0));
    const times = tested.filter(p => p.rtt != null).map(p => `${p.name} ${p.rtt} ms`);
    const lost = tested.filter(p => p.rtt == null && fam.now - p.testAt > TEST_WAIT_MS);
    if (!tested.length) add({ id: 'family', state: 'wait', title: 'Send a test alert', detail: `${listing(phones.map(p => p.name))} ${phones.length === 1 ? 'is' : 'are'} linked.`, action: 'test', short: 'send a test alert' });
    else if (tested.some(p => p.rtt == null && fam.now - p.testAt <= TEST_WAIT_MS)) add({ id: 'family', state: 'wait', title: 'Waiting for the phones to answer', detail: times.length ? `${listing(times)}.` : '', short: 'the phones to answer' });
    else if (lost.length) {
      const names = listing(lost.map(p => p.name));
      add({ id: 'family', state: 'fix', title: `${names} did not answer`, detail: `Nazar may be closed or asleep on that phone.${times.length ? ` Answered: ${listing(times)}.` : ''}`, fix: `Keep Nazar open on ${listing(lost.map(p => `${p.name}’s phone`))}.`, action: 'test' });
    } else add({ id: 'family', state: 'ok', title: tested.length === 1 ? `${tested[0].name}’s phone answered` : `${tested.length} family phones answered`, detail: `Round trip: ${listing(times)}.` });
  }

  const pw = s.power || {};
  if (s.sim) add({ id: 'power', state: 'ok', title: `Charging, screen kept on${SIM}`, detail: 'A real guardian phone stays plugged in.' });
  else {
    const pct = pw.known ? `${Math.round(pw.level * 100)}%` : '';
    const awake = pw.awake ? 'The screen stays on while Nazar guards.' : 'The screen may turn off, and guarding stops with it.';
    if (pw.known && !pw.charging) add({ id: 'power', state: 'fix', title: `Not charging, ${pct}`, detail: `Guarding keeps the camera on all the time. ${awake}`, fix: 'Plug the phone in.' });
    else if (!pw.awake) add({ id: 'power', state: 'fix', title: pw.known ? `Charging, ${pct}` : 'The screen may turn off', detail: awake, fix: 'Keep Nazar open in front, with the phone plugged in.' });
    else if (pw.known) add({ id: 'power', state: 'ok', title: `Charging, ${pct}`, detail: awake });
    else add({ id: 'power', state: 'off', title: 'Battery not reported', detail: `Keep the phone plugged in. ${awake}` });
  }

  const by = st => rows.filter(r => r.state === st);
  const blocks = by('block'), fixes = by('fix'), waits = by('wait');
  const todo = [...blocks, ...fixes].map(r => ({ id: r.id, text: r.fix, go: r.go || null }));
  let summary;
  if (blocks.length) summary = { level: 'escalate', title: 'Not ready', detail: blocks.map(r => r.fix).join(' ') };
  else if (waits.length) summary = { level: 'idle', title: waits.length === 1 ? 'One check to go' : `${waits.length} checks to go`, detail: `Still to do: ${listing(waits.map(r => r.short))}.` };
  else if (fixes.length) summary = { level: 'notice', title: `Ready, with ${fixes.length} ${fixes.length === 1 ? 'thing' : 'things'} to fix`, detail: '' };
  else summary = { level: 'calm', title: 'Ready', detail: s.sim ? 'Every check passed, some with simulated answers.' : 'Every check passed.' };
  return { rows, summary, todo };
}
