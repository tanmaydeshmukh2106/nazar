// Tap to outline: MediaPipe Interactive Segmenter with the MagicTouch model, on a still frame, on the device. The
// model loads the first time it is needed (setup only). The mask maths is in src/mask.js.
import { MODELS, visionFiles, createTask } from '../vision.js';
import { outlineAt } from '../mask.js';

const MAX_W = 640; // the frame is scaled to this width first; the model works at its own size anyway

export class Outliner {
  constructor() { this.task = null; this.delegate = ''; this.loading = null; this.ms = 0; this.cv = null; this.gen = 0; }
  get ready() { return !!this.task; }

  load() {
    if (!this.loading) {
      const gen = this.gen;
      this.loading = (async () => {
        const { lib, fs } = await visionFiles();
        const { task, delegate } = await createTask(lib.InteractiveSegmenter, fs, { modelAssetPath: MODELS.magicTouch },
          { outputCategoryMask: true, outputConfidenceMasks: false });
        // Closed while loading: drop it rather than keep a model nobody will close.
        if (gen !== this.gen) { try { task.close(); } catch {} throw new Error('closed'); }
        this.task = task; this.delegate = delegate;
      })();
      this.loading.catch(() => { if (gen === this.gen) this.loading = null; });
    }
    return this.loading;
  }

  // The thing under (u, v) in `src` (a canvas or video): { box, outline, frac } or { why }.
  async outline(src, u, v) {
    await this.load();
    if (!this.task) return { why: 'none' };
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
    const k = Math.min(1, MAX_W / sw), w = Math.round(sw * k), h = Math.round(sh * k);
    if (!this.cv) this.cv = document.createElement('canvas');
    this.cv.width = w; this.cv.height = h;
    this.cv.getContext('2d').drawImage(src, 0, 0, w, h);
    const t0 = performance.now();
    let got = null;
    // The mask is only valid inside the callback, so it is copied out there.
    this.task.segment(this.cv, { keypoint: { x: u, y: v } }, r => {
      const m = r.categoryMask;
      if (!m) return;
      const data = m.getAsUint8Array ? m.getAsUint8Array() : Uint8Array.from(m.getAsFloat32Array(), f => Math.round(f * 255));
      got = { mask: Uint8Array.from(data), w: m.width, h: m.height };
    });
    const out = got ? outlineAt(got.mask, got.w, got.h, u, v) : { why: 'none' };
    this.ms = performance.now() - t0;
    return out;
  }

  close() { this.gen++; try { this.task?.close(); } catch {} this.task = null; this.loading = null; }
}
