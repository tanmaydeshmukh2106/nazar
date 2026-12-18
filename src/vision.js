// Perception: people and 33-point body pose (MediaPipe Pose Landmarker), objects for the room scan
// (EfficientDet-Lite0). GPU first, CPU fallback. Everything runs on the device.
import { perf } from './perf.js';

export const VISION_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const M = 'https://storage.googleapis.com/mediapipe-models';
export const MODELS = {
  poseLite: `${M}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  poseFull: `${M}/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
  detector: `${M}/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite`,
  embedder: `${M}/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite`,
  magicTouch: `${M}/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite`,
};
const POSE = { lite: MODELS.poseLite, full: MODELS.poseFull };

// The library and its WebAssembly files load once and are shared by every model on the page.
let files = null;
export function visionFiles() {
  if (!files) {
    files = (async () => {
      const lib = await import(`${VISION_BASE}/vision_bundle.mjs`);
      const fs = await lib.FilesetResolver.forVisionTasks(`${VISION_BASE}/wasm`);
      return { lib, fs };
    })();
    files.catch(() => { files = null; });
  }
  return files;
}

// Creates a task on the GPU when it can, else on the CPU. Returns { task, delegate }.
export async function createTask(Task, fs, baseOptions, options) {
  try { return { task: await Task.createFromOptions(fs, { baseOptions: { ...baseOptions, delegate: 'GPU' }, ...options }), delegate: 'GPU' }; }
  catch { return { task: await Task.createFromOptions(fs, { baseOptions: { ...baseOptions, delegate: 'CPU' }, ...options }), delegate: 'CPU' }; }
}

export class Vision {
  constructor() { this.lib = null; this.fs = null; this.pose = null; this.kind = ''; this.delegate = ''; this.det = null; this.detDelegate = ''; this.lastTs = 0; this.ms = 0; this.samples = 0; }

  async init(kind) {
    const { lib, fs } = await visionFiles();
    this.lib = lib; this.fs = fs;
    await this.setModel(kind);
  }

  async setModel(kind) {
    const { PoseLandmarker } = this.lib;
    const make = delegate => PoseLandmarker.createFromOptions(this.fs, {
      baseOptions: { modelAssetPath: POSE[kind], delegate },
      runningMode: 'VIDEO', numPoses: 4,
      minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45,
    });
    let p, d = 'GPU';
    try { p = await make('GPU'); } catch { d = 'CPU'; p = await make('CPU'); }
    const old = this.pose;
    this.pose = p; this.kind = kind; this.delegate = d; this.ms = 0; this.samples = 0;
    perf.drop('pose');   // the timings shown are for the model now running
    try { old?.close(); } catch {}
  }

  ts() { const t = Math.max(this.lastTs + 1, Math.round(performance.now())); this.lastTs = t; return t; }

  detect(video) {
    const t0 = performance.now();
    const r = this.pose.detectForVideo(video, this.ts());
    const dt = performance.now() - t0;
    this.ms = this.samples ? this.ms * 0.9 + dt * 0.1 : dt;
    this.samples++;
    perf.add('pose', dt);
    const lists = r.landmarks || [], world = r.worldLandmarks || [];
    lists.forEach((l, i) => { if (world[i]) l.world = world[i]; });
    return lists;
  }

  async ensureDetector() {
    if (this.det) return;
    const { ObjectDetector } = this.lib;
    const make = delegate => ObjectDetector.createFromOptions(this.fs, {
      baseOptions: { modelAssetPath: MODELS.detector, delegate }, runningMode: 'VIDEO', maxResults: 10, scoreThreshold: 0.3,
    });
    try { this.det = await make('GPU'); this.detDelegate = 'GPU'; } catch { this.det = await make('CPU'); this.detDelegate = 'CPU'; }
  }

  // `src` is the live video or a still frame on a canvas.
  objects(src) {
    if (!this.det) return [];
    const t0 = performance.now();
    const r = this.det.detectForVideo(src, this.ts());
    perf.add('objects', performance.now() - t0);
    const W = src.videoWidth || src.width || 1, H = src.videoHeight || src.height || 1;
    return (r.detections || []).map(d => {
      const c = d.categories[0] || {}, b = d.boundingBox;
      return { label: c.categoryName, score: c.score, box: { x0: b.originX / W, y0: b.originY / H, x1: (b.originX + b.width) / W, y1: (b.originY + b.height) / H } };
    });
  }
}
