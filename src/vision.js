// Perception: people and 33-point body pose (MediaPipe Pose Landmarker), objects for the room scan
// (EfficientDet-Lite0). GPU first, CPU fallback. Everything runs on the device.

const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const POSE = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};
const DETECTOR = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

export class Vision {
  constructor() { this.lib = null; this.fs = null; this.pose = null; this.kind = ''; this.delegate = ''; this.det = null; this.detDelegate = ''; this.lastTs = 0; this.ms = 0; this.samples = 0; }

  async init(kind) {
    this.lib = await import(`${BASE}/vision_bundle.mjs`);
    this.fs = await this.lib.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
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
    try { old?.close(); } catch {}
  }

  ts() { const t = Math.max(this.lastTs + 1, Math.round(performance.now())); this.lastTs = t; return t; }

  detect(video) {
    const t0 = performance.now();
    const r = this.pose.detectForVideo(video, this.ts());
    const dt = performance.now() - t0;
    this.ms = this.samples ? this.ms * 0.9 + dt * 0.1 : dt;
    this.samples++;
    return r.landmarks || [];
  }

  async ensureDetector() {
    if (this.det) return;
    const { ObjectDetector } = this.lib;
    const make = delegate => ObjectDetector.createFromOptions(this.fs, {
      baseOptions: { modelAssetPath: DETECTOR, delegate }, runningMode: 'VIDEO', maxResults: 10, scoreThreshold: 0.3,
    });
    try { this.det = await make('GPU'); this.detDelegate = 'GPU'; } catch { this.det = await make('CPU'); this.detDelegate = 'CPU'; }
  }

  objects(video) {
    if (!this.det) return [];
    const r = this.det.detectForVideo(video, this.ts());
    const W = video.videoWidth || 1, H = video.videoHeight || 1;
    return (r.detections || []).map(d => {
      const c = d.categories[0] || {}, b = d.boundingBox;
      return { label: c.categoryName, score: c.score, box: { x0: b.originX / W, y0: b.originY / H, x1: (b.originX + b.width) / W, y1: (b.originY + b.height) / H } };
    });
  }
}
