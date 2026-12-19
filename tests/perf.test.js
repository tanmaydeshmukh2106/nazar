import test from 'node:test';
import assert from 'node:assert/strict';
import { Samples, Perf, uptimeText, Bench, Rate } from '../src/perf.js';

test('median and p95 are nearest-rank times that happened', () => {
  const s = new Samples();
  for (let i = 1; i <= 100; i++) s.add(i);
  assert.equal(s.median, 50);
  assert.equal(s.p95, 95);
  assert.equal(new Samples().median, null);
});

test('samples keep only the latest n and skip bad values', () => {
  const s = new Samples(3);
  for (const x of [100, 1, 2, 3, NaN, -1]) s.add(x);
  assert.equal(s.count, 3);
  assert.equal(s.p95, 3);
});

test('perf summarises every stage it saw', () => {
  const p = new Perf();
  p.add('pose', 20); p.add('pose', 30); p.add('risk', 0.2);
  assert.deepEqual(Object.keys(p.summary()).sort(), ['pose', 'risk']);
  assert.equal(p.summary().pose.count, 2);
  p.clear(['risk']);
  assert.deepEqual(Object.keys(p.summary()), ['risk']);
  p.clear();
  assert.deepEqual(p.summary(), {});
});

test('uptime reads in seconds, minutes, then hours', () => {
  assert.equal(uptimeText(35000), '35 s');
  assert.equal(uptimeText(4 * 60000 + 5000), '4 min');
  assert.equal(uptimeText(125 * 60000), '2 h 05 min');
});

test('a benchmark runs for its time, then keeps its result once', () => {
  const b = new Bench(10000);
  b.start(1000);
  assert.ok(b.running(5000));
  assert.equal(b.left(5000), 6);
  assert.equal(b.tick(9000, () => 'x'), false);
  assert.equal(b.tick(11000, () => 'r'), true);
  assert.equal(b.result, 'r');
  assert.equal(b.tick(12000, () => 'z'), false);
  assert.ok(!b.running(12000));
});

test('a benchmark that saw no frames keeps no result', () => {
  const b = new Bench(10000);
  b.start(0);
  assert.equal(b.tick(10500, () => ({}), r => Object.keys(r).length > 0), true);
  assert.equal(b.result, null);
  assert.ok(!b.running(10600));
  assert.equal(b.tick(11000, () => ({ track: 1 })), false, 'once');
});

test('the frame rate is measured from processed frames, and falls to 0 when they stop', () => {
  const r = new Rate(3000);
  for (let t = 0; t <= 3000; t += 100) r.add(t);
  assert.ok(Math.abs(r.per(3000) - 10) < 0.01);
  assert.equal(r.per(7000), 0);
});

test('the session report: fps per tier, battery per hour, and a table with the measured values only', async () => {
  const { Tiers, batteryPerHour, reportTable } = await import('../src/perf.js');
  const t = new Tiers();
  for (let i = 0; i <= 30; i++) t.frame('hazard', i * 1000 / 30);
  for (let i = 1; i <= 10; i++) t.frame('idle', 1000 + i * 500);
  const s = t.summary();
  assert.ok(Math.abs(s.hazard.fps - 30) < 0.2 && Math.abs(s.idle.fps - 2) < 0.05, JSON.stringify(s));
  assert.equal(batteryPerHour({ level: 0.9, at: 0 }, { level: 0.85, at: 30 * 60000 }), 10);
  assert.equal(batteryPerHour({ level: 0.9, at: 0 }, { level: 0.89, at: 60000 }), null);
  const md = reportTable({ at: '2026-12-19T06:00', device: 'Test', mode: 'sim', minutes: 30, timings: { speak: { median: 41, p95: 88, count: 200 } }, tiers: s, battery: null, stats: { voicePrompts: 3, notices: 5, voiceSupervised: 0 } });
  assert.match(md, /\| Decision to voice \| 41 ms median, 88 ms p95 \| 200 voice events/);
  assert.match(md, /\| Battery \| Not measured \|/);
  assert.match(md, /\| Voices \| 3, 6 per hour \|/);
  assert.ok(!/·/.test(md));
});
