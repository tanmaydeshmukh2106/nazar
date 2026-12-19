// The static and third-party resources that can safely be cached by the worker.
export const VERSION = '1.4.0';

export const SHELL = Object.freeze([
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-180.png',
  'img/demo-room.webp',
  'img/family-phone.webp',
  'img/room-phone.webp',
  'src/advisor.js',
  'src/alone.js',
  'src/calib/walk.js',
  'src/capture.js',
  'src/clip.js',
  'src/config.js',
  'src/draw.js',
  'src/engine.js',
  'src/exitwatch.js',
  'src/explain.js',
  'src/fall.js',
  'src/family.js',
  'src/firstaid.js',
  'src/fixes.js',
  'src/floor.js',
  'src/hazardstate.js',
  'src/health.js',
  'src/i18n.js',
  'src/idb.js',
  'src/main.js',
  'src/mask.js',
  'src/nap.js',
  'src/pairing.js',
  'src/perception/camhealth.js',
  'src/perception/doors.js',
  'src/perception/embed.js',
  'src/perception/light.js',
  'src/perception/outline.js',
  'src/perf.js',
  'src/posture.js',
  'src/recorder.js',
  'src/recordings.js',
  'src/relay.js',
  'src/scenarios.js',
  'src/scene.js',
  'src/shell.js',
  'src/selftest.js',
  'src/sensors.js',
  'src/sim.js',
  'src/sound.js',
  'src/supervision.js',
  'src/today.js',
  'src/ui/child.js',
  'src/ui/familyphone.js',
  'src/ui/fixes.js',
  'src/ui/guardview.js',
  'src/ui/hazards.js',
  'src/ui/healthview.js',
  'src/ui/install.js',
  'src/ui/lab.js',
  'src/ui/measure.js',
  'src/ui/motion.js',
  'src/ui/projector.js',
  'src/ui/room3d.js',
  'src/ui/selftest.js',
  'src/ui/sos.js',
  'src/ui/setup.js',
  'src/ui/teach.js',
  'src/vision.js',
  'src/voice.js',
  'src/voicebank.js',
]);

const PINNED_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'storage.googleapis.com',
  'fonts.gstatic.com',
]);

function headerPresent(headers, name) {
  if (!headers) return false;
  if (typeof headers.has === 'function') return headers.has(name);
  return Object.keys(headers).some(key => key.toLowerCase() === name.toLowerCase());
}

function scopePath(scope) {
  const path = new URL(scope).pathname;
  return path.endsWith('/') ? path : `${path}/`;
}

function underScope(url, scope) {
  const target = new URL(url, scope);
  const base = new URL(scope);
  return target.origin === base.origin && target.pathname.startsWith(scopePath(scope));
}

function isPeerOrNtfy(host) {
  return host === 'ntfy.sh' || host.endsWith('.ntfy.sh') || host === 'peerjs.com' || host.endsWith('.peerjs.com');
}

export function ruleFor(url, scope, method = 'GET', headers = {}) {
  if (String(method).toUpperCase() !== 'GET' || headerPresent(headers, 'range')) return null;

  const target = new URL(url, scope);
  const host = target.hostname.toLowerCase();
  if (isPeerOrNtfy(host)) return null;

  if (underScope(target, scope)) return 'fresh';
  if (host === 'fonts.googleapis.com' && target.pathname.startsWith('/css')) return 'fresh';
  if (PINNED_HOSTS.has(host)) return 'pinned';
  return null;
}
