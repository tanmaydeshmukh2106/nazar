// Light check: brightness and contrast of a tiny downscale of the camera frame.
// Used by setup ("too dark") and by camera health (dark, covered). Nothing is kept.

// Mean and standard deviation of luma (0 to 255) over RGBA pixels.
export function lumaStats(rgba) {
  const n = Math.floor(rgba.length / 4);
  if (!n) return { mean: 0, std: 0 };
  let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) {
    const y = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    s += y; s2 += y * y;
  }
  const mean = s / n;
  return { mean, std: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}

// FEATURES §A2 and §B9 thresholds.
export const LIGHT = { okMean: 40, darkMean: 20, coveredStd: 6, coveredMean: 40 };

export function lightVerdict({ mean, std }) {
  if (std < LIGHT.coveredStd && mean < LIGHT.coveredMean) return 'covered';
  if (mean < LIGHT.darkMean) return 'dark';
  if (mean < LIGHT.okMean) return 'dim';
  return 'ok';
}

export class LightMeter {
  constructor(w = 32, h = 24) {
    this.w = w; this.h = h;
    this.cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true });
  }
  sample(video) {
    if (!video || !video.videoWidth) return null;
    this.ctx.drawImage(video, 0, 0, this.w, this.h);
    return lumaStats(this.ctx.getImageData(0, 0, this.w, this.h).data);
  }
}
