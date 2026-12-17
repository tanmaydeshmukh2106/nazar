// Picture embeddings for taught doors, gates and windows: MediaPipe Image Embedder (MobileNet V3 small), unit
// length, on the hazard's crop drawn to 224 x 224. On the device; the model loads the first time it is needed.
import { MODELS, visionFiles, createTask } from '../vision.js';

const SIZE = 224;

export class Embedder {
  constructor() { this.task = null; this.delegate = ''; this.loading = null; this.ms = 0; this.cv = null; this.ctx = null; }
  get ready() { return !!this.task; }

  load() {
    if (!this.loading) {
      this.loading = (async () => {
        const { lib, fs } = await visionFiles();
        const { task, delegate } = await createTask(lib.ImageEmbedder, fs, { modelAssetPath: MODELS.embedder }, { runningMode: 'IMAGE', l2Normalize: true });
        this.task = task; this.delegate = delegate;
      })();
      this.loading.catch(() => { this.loading = null; });
    }
    return this.loading;
  }

  // One embedding of `box` (0 to 1 coordinates) in the current video frame, or null.
  embed(video, box) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!this.task || !w || !h) return null;
    if (!this.cv) {
      this.cv = document.createElement('canvas'); this.cv.width = this.cv.height = SIZE;
      this.ctx = this.cv.getContext('2d');
    }
    this.ctx.drawImage(video, box.x0 * w, box.y0 * h, (box.x1 - box.x0) * w, (box.y1 - box.y0) * h, 0, 0, SIZE, SIZE);
    const t0 = performance.now();
    const e = this.task.embed(this.cv).embeddings?.[0];
    this.ms = performance.now() - t0;
    return e?.floatEmbedding?.length ? Float32Array.from(e.floatEmbedding) : null;
  }

  close() { try { this.task?.close(); } catch {} this.task = null; this.loading = null; }
}
