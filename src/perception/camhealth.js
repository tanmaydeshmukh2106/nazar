// Camera health on the phone (FEATURES B9): once a second, and whenever the page is hidden or shown, it samples the
// light, reads the phone's gravity, knocks and battery, and hands them to the pure checker in health.js. The guardian
// decides what to show and whom to tell.
import { Health } from '../health.js';
import { LightMeter } from './light.js';

export class CamHealth {
  // h: { video(), sensors(), governor(), refUp(), lastFrameAt(), onChange({ started, ended }, health) }
  constructor(h) {
    this.h = h; this.health = new Health(); this.meter = null; this.iv = null;
    this.onVis = () => this.check();
  }

  start() {
    if (this.iv) return;
    this.health.reset();
    this.iv = setInterval(() => this.check(), 1000);
    document.addEventListener('visibilitychange', this.onVis);
  }

  stop() {
    clearInterval(this.iv); this.iv = null;
    document.removeEventListener('visibilitychange', this.onVis);
  }

  check() {
    const h = this.h, now = performance.now(), S = h.sensors?.(), g = h.governor?.();
    let light = null;
    if (!document.hidden) { try { this.meter ??= new LightMeter(); light = this.meter.sample(h.video()); } catch { light = null; } }
    const ref = h.refUp?.();
    const driftDeg = S?.available && ref ? S.driftDeg(ref, 1000) : null;
    // Sensors keeps the last knock (over 3 m/s2); it counts for 1.5 s, so a check a second apart cannot miss it.
    const knockAt = S?.lastSpike && now - S.lastSpike.t < 1500 ? now : null;
    const gb = g?.battery;
    const battery = S?.battery?.known ? S.battery : gb ? { known: true, level: gb.level, charging: gb.charging } : null;
    const ch = this.health.update({ now, light, driftDeg, knockAt, hidden: document.hidden, lastFrameAt: h.lastFrameAt(), battery, pressure: g?.pressure || null });
    if (ch.started.length || ch.ended.length) h.onChange(ch, this.health);
    return ch;
  }
}
