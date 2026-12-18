// The demo room in 3D, as the guardian phone on its shelf would film it: a furnished living room, and the family as
// soft mannequins posed each frame from the same joints the simulated camera hands the pose pipeline. The risk engine
// never sees this picture; it gets landmarks, as in camera mode. Without WebGL, or offline, the flat drawing stays.
import { ROOM } from '../scenarios.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/+esm';
// On a phone, a smaller shadow map and fewer pixels keep the room light on the GPU.
const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let T = null, renderer = null, failed = false;

// Resolves to a Room3D for this simulation, or null when 3D is not available.
// A failed download is tried again once after 2 s, and again at the next start; only a WebGL failure is final.
export async function loadRoom3D(sim) {
  if (failed) return null;
  try {
    T ??= await import(THREE_URL).catch(() => new Promise(r => setTimeout(r, 2000)).then(() => import(THREE_URL)));
  } catch (e) {
    console.warn('3D room could not load, using the flat drawing until the next start', e);
    return null;
  }
  try {
    renderer ??= makeRenderer();
    return new Room3D(sim);
  } catch (e) {
    failed = true;
    console.warn('3D room unavailable, using the flat drawing', e);
    return null;
  }
}

function makeRenderer() {
  const r = new T.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, powerPreference: 'low-power' });
  r.outputColorSpace = T.SRGBColorSpace;
  r.toneMapping = T.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.0;
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFShadowMap;
  return r;
}

// Room coordinates are the simulation's (X right, Y up, Z away from the camera); three.js looks down -z.
const V = (X, Y, Z) => new T.Vector3(X, Y, -Z);
const UP = () => new T.Vector3(0, 1, 0);

// A repeatable random sequence, so the room looks the same every time.
function rng(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

class Room3D {
  constructor(sim) {
    this.sim = sim;
    this.scene = new T.Scene();
    this.scene.background = new T.Color('#1a1c1f');
    this.owned = [];        // geometries, materials and textures to free
    this.people = new Map();
    this.size = '';
    // The guardian phone: 2.2 m up, tilted 32 degrees down, 95 degrees across, as in sim.js and floor.js.
    const c = sim.cam, fovY = 2 * Math.atan(Math.tan(c.hfovDeg * Math.PI / 360) / sim.aspect) * 180 / Math.PI;
    this.cam = new T.PerspectiveCamera(fovY, sim.aspect, 0.05, 60);
    this.cam.position.set(0, c.heightM, 0);
    this.cam.rotation.set(-c.tiltDeg * Math.PI / 180, 0, 0);
    this.build();
  }

  // ------------------------------------------------------------------ materials and meshes
  mat(color, o = {}) { const m = new T.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o }); this.owned.push(m); return m; }
  geo(g) { this.owned.push(g); return g; }
  add(geometry, material, { cast = true, receive = true } = {}) {
    const m = new T.Mesh(geometry, material);
    m.castShadow = cast; m.receiveShadow = receive;
    this.scene.add(m);
    return m;
  }
  // A box from room ranges X, Y, Z (metres).
  box([x0, x1], [y0, y1], [z0, z1], material, o) {
    const m = this.add(this.geo(new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)), material, o);
    m.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
    return m;
  }
  cyl(x, z, y0, h, rTop, rBottom, material, o, seg = 28) {
    const m = this.add(this.geo(new T.CylinderGeometry(rTop, rBottom, h, seg)), material, o);
    m.position.copy(V(x, y0 + h / 2, z));
    return m;
  }

  // ------------------------------------------------------------------ the room
  build() {
    const zones = new Set(this.sim.boxes.map(b => b.kind));
    const hasWindow = zones.has('window');
    this.lights();
    this.floor();
    this.walls(hasWindow);
    this.outside();
    this.balconyDoor();
    if (zones.has('exit')) this.mainDoor();
    if (hasWindow) this.windowFrame();
    this.kitchen();
    this.bucket();
    this.livingRoom(hasWindow);
    for (const p of this.sim.props) if (p.kind === 'chair') this.chair(p);
  }

  lights() {
    const s = this.scene;
    s.add(new T.HemisphereLight('#fff4e6', '#8a7a68', 1.15));
    const sun = new T.DirectionalLight('#fff1dc', 1.9);
    sun.position.copy(V(-2.4, 8.5, 6.6));
    sun.target.position.copy(V(0.2, 0, 3.4));
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    Object.assign(sc, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
    sun.shadow.mapSize.set(PHONE ? 1024 : 2048, PHONE ? 1024 : 2048);
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
    s.add(sun, sun.target);
    // A warm fill from the room side, so faces turned to the camera are not flat.
    const fill = new T.DirectionalLight('#ffe9d2', 0.45);
    fill.position.copy(V(2.5, 3, 0.5));
    s.add(fill);
  }

  floor() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
    const g = c.getContext('2d'), r = rng(11), planks = 4, pw = c.width / planks;
    for (let i = 0; i < planks; i++) {
      let y = -r() * 500;
      while (y < c.height) {
        const len = 320 + r() * 520;
        g.fillStyle = `hsl(${28 + r() * 7}, ${30 + r() * 10}%, ${57 + r() * 9}%)`;
        g.fillRect(i * pw, y, pw, len);
        for (let k = 0; k < 16; k++) {
          const x = i * pw + r() * pw;
          g.strokeStyle = `rgba(92,62,34,${0.035 + r() * 0.06})`; g.lineWidth = 0.8 + r() * 1.8;
          g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + r() * 8 - 4, y + len / 3, x + r() * 8 - 4, y + 2 * len / 3, x + r() * 6 - 3, y + len); g.stroke();
        }
        g.fillStyle = 'rgba(58,38,22,0.6)'; g.fillRect(i * pw, y + len - 2, pw, 2);
        y += len;
      }
      g.fillStyle = 'rgba(58,38,22,0.55)'; g.fillRect((i + 1) * pw - 2, 0, 2, c.height);
    }
    const tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    // Planks 0.18 m wide running away from the camera; the texture is 0.72 m by 1.44 m.
    const W = 10, D = 10;
    tex.repeat.set(W / 0.72, D / 1.44);
    this.owned.push(tex);
    const m = this.add(this.geo(new T.PlaneGeometry(W, D)), this.mat('#ffffff', { map: tex, roughness: 0.62 }), { cast: false });
    m.rotation.x = -Math.PI / 2;
    m.position.copy(V(1, 0, D / 2 - 0.5));
  }

  walls(hasWindow) {
    const wall = this.mat('#e9e3d9', { roughness: 0.95 }), skirt = this.mat('#d8cfc1', { roughness: 0.7 });
    const o = { cast: false };
    const H = 2.8, t = 0.14, back = [6.3, 6.3 + t];
    // Back wall around the balcony door (X -2.3..-1.2, up to 2.1 m) and the window (X 0.4..1.4, 0.9..2.0 m).
    this.box([-3.2, -2.3], [0, H], back, wall, o);
    this.box([-2.3, -1.2], [2.1, H], back, wall, o);
    if (hasWindow) {
      this.box([-1.2, 0.4], [0, H], back, wall, o);
      this.box([0.4, 1.4], [0, 0.9], back, wall, o);
      this.box([0.4, 1.4], [2.0, H], back, wall, o);
      this.box([1.4, 3.2], [0, H], back, wall, o);
    } else this.box([-1.2, 3.2], [0, H], back, wall, o);
    // Side walls; the right one has the doorway people come and go through (Z 1.7..2.9).
    this.box([-3.2 - t, -3.2 + 0.001], [0, H], [0, 6.3 + t], wall, o);
    this.box([3.0, 3.0 + t], [0, H], [0, 1.7], wall, o);
    this.box([3.0, 3.0 + t], [2.1, H], [1.7, 2.9], wall, o);
    this.box([3.0, 3.0 + t], [0, H], [2.9, 6.3 + t], wall, o);
    // Skirting boards.
    this.box([-3.2, -2.3], [0, 0.08], [6.28, 6.3], skirt, o);
    this.box([-1.2, 3.0], [0, 0.08], [6.28, 6.3], skirt, o);
    this.box([-3.2, -3.18], [0, 0.08], [0.8, 6.3], skirt, o);
    this.box([2.98, 3.0], [0, 0.08], [2.9, 6.3], skirt, o);
    this.box([2.98, 3.0], [0, 0.08], [0.8, 1.7], skirt, o);
    // The doorway's frame and the dim hallway beyond it.
    const frame = this.mat('#cfc5b6', { roughness: 0.6 });
    this.box([2.96, 3.06], [0, 2.1], [1.62, 1.7], frame);
    this.box([2.96, 3.06], [0, 2.1], [2.9, 2.98], frame);
    this.box([2.96, 3.06], [2.1, 2.18], [1.62, 2.98], frame);
    const hall = this.mat('#a39a8d', { roughness: 0.95 });
    this.box([5.6, 5.8], [0, H], [0.5, 4.0], hall, o);
    this.box([3.0, 5.8], [0, H], [3.6, 3.75], hall, o);
  }

  outside() {
    // Sky and the buildings across the road, unlit so they read as daylight.
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    const g = c.getContext('2d'), r = rng(5);
    const sky = g.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#a9c6de'); sky.addColorStop(0.7, '#dfe9ef'); sky.addColorStop(1, '#eef2f2');
    g.fillStyle = sky; g.fillRect(0, 0, 1024, 512);
    for (let x = 0; x < 1024;) {
      const w = 60 + r() * 110, h = 140 + r() * 230, shade = 170 + r() * 30;
      g.fillStyle = `rgb(${shade - 8},${shade - 2},${shade + 4})`;
      g.fillRect(x, 512 - h, w, h);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      for (let wy = 512 - h + 14; wy < 500; wy += 22) for (let wx = x + 8; wx < x + w - 12; wx += 18) if (r() > 0.25) g.fillRect(wx, wy, 8, 10);
      x += w + 6 + r() * 20;
    }
    const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; this.owned.push(tex);
    const m = new T.Mesh(this.geo(new T.PlaneGeometry(26, 13)), new T.MeshBasicMaterial({ map: tex, toneMapped: false }));
    this.owned.push(m.material);
    m.position.copy(V(0, 3.5, 13));
    this.scene.add(m);
    // The balcony: a concrete slab, a parapet and a steel railing.
    const conc = this.mat('#b8b2a8', { roughness: 1 }), steel = this.mat('#6d7378', { roughness: 0.4, metalness: 0.6 });
    this.box([-3.6, 0.6], [-0.05, 0], [6.44, 7.7], conc, { cast: false });
    this.box([-3.6, 0.6], [0, 0.35], [7.6, 7.75], conc);
    this.box([-3.6, 0.6], [1.0, 1.04], [7.62, 7.72], steel);
    const bars = new T.InstancedMesh(this.geo(new T.BoxGeometry(0.018, 0.65, 0.018)), steel, 36);
    const mx = new T.Matrix4();
    for (let i = 0; i < 36; i++) { mx.makeTranslation(V(-3.55 + i * 0.115, 0.675, 7.67)); bars.setMatrixAt(i, mx); }
    bars.castShadow = true; this.scene.add(bars);
    // A potted plant on the balcony.
    this.cyl(-0.1, 7.2, 0, 0.32, 0.17, 0.13, this.mat('#8d8780'));
    const leaf = this.mat('#5c7356', { roughness: 0.9 });
    for (const [dx, dy, dz, rr] of [[0, 0.5, 0, 0.2], [0.1, 0.62, 0.05, 0.14], [-0.09, 0.58, -0.04, 0.15]]) {
      const b = this.add(this.geo(new T.SphereGeometry(rr, 18, 12)), leaf); b.position.copy(V(-0.1 + dx, dy, 7.2 + dz));
    }
  }

  balconyDoor() {
    // A sliding glass door: across the opening when closed, slid in front of the wall when open.
    const alu = this.mat('#9aa0a5', { roughness: 0.35, metalness: 0.7 });
    const frame = this.mat('#9aa0a5', { roughness: 0.35, metalness: 0.7 });
    this.box([-2.36, -2.3], [0, 2.16], [6.26, 6.44], frame); this.box([-1.2, -1.14], [0, 2.16], [6.26, 6.44], frame);
    this.box([-2.36, -1.14], [2.1, 2.16], [6.26, 6.44], frame);
    this.box([-2.3, -1.2], [0, 0.02], [6.26, 6.44], frame, { cast: false });
    const glass = this.mat('#b7cbd3', { roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.4, depthWrite: false });
    const g = new T.Group();
    const pane = new T.Mesh(this.geo(new T.BoxGeometry(1.1, 2.08, 0.012)), glass);
    pane.position.set(0, 1.05, 0); g.add(pane);
    for (const [w, h, x, y] of [[1.1, 0.05, 0, 0.025], [1.1, 0.05, 0, 2.065], [0.05, 2.08, -0.525, 1.05], [0.05, 2.08, 0.525, 1.05]]) {
      const b = new T.Mesh(this.geo(new T.BoxGeometry(w, h, 0.04)), alu); b.position.set(x, y, 0); b.castShadow = true; g.add(b);
    }
    const handle = new T.Mesh(this.geo(new T.BoxGeometry(0.02, 0.22, 0.03)), alu); handle.position.set(-0.47, 1.0, 0.03); g.add(handle);
    this.scene.add(g);
    this.door = g;
    this.doorState = null;
  }

  mainDoor() {
    // A wooden door in the right-hand doorway, hinged at its near edge (Z 1.7). Closed: across the opening.
    // Open: swung 110 degrees into the room, clear of the way through.
    const wood = this.mat('#6b4a33', { roughness: 0.6 }), brass = this.mat('#b08d57', { roughness: 0.3, metalness: 0.8 });
    const g = new T.Group(), leaf = new T.Mesh(this.geo(new T.BoxGeometry(0.05, 2.06, 1.18)), wood);
    leaf.position.set(0, 1.03, -0.59); leaf.castShadow = true; leaf.receiveShadow = true; g.add(leaf);
    for (const [y, h] of [[0.55, 0.5], [1.45, 0.7]]) {
      const panel = new T.Mesh(this.geo(new T.BoxGeometry(0.012, h, 0.86)), this.mat('#5d3f2b', { roughness: 0.65 }));
      panel.position.set(-0.031, y, -0.59); g.add(panel);
    }
    const handle = new T.Mesh(this.geo(new T.BoxGeometry(0.06, 0.03, 0.14)), brass); handle.position.set(-0.05, 1.0, -1.04); g.add(handle);
    g.position.copy(V(2.99, 0, 1.71));
    this.scene.add(g);
    this.exitDoor = g;
    this.exitState = null;
  }

  windowFrame() {
    const white = this.mat('#f1eee8', { roughness: 0.5 }), fabric = this.mat('#b9ad9b', { roughness: 1 });
    this.box([0.36, 0.4], [0.86, 2.04], [6.24, 6.44], white); this.box([1.4, 1.44], [0.86, 2.04], [6.24, 6.44], white);
    this.box([0.36, 1.44], [2.0, 2.04], [6.24, 6.44], white); this.box([0.3, 1.5], [0.86, 0.9], [6.16, 6.44], white);
    this.box([0.88, 0.92], [0.9, 2.0], [6.36, 6.42], white);
    // An open casement and curtains drawn back.
    const glass = this.mat('#d7e6ea', { roughness: 0.08, transparent: true, opacity: 0.25, depthWrite: false });
    const cas = this.add(this.geo(new T.BoxGeometry(0.48, 1.08, 0.012)), glass, { cast: false });
    cas.position.copy(V(1.36, 1.45, 6.05)); cas.rotation.y = -1.1;
    for (const x of [0.12, 1.5]) {
      for (let k = 0; k < 4; k++) this.cyl(x + 0.07 * k, 6.22, 0.02, 2.3, 0.045, 0.05, fabric, undefined, 10);
    }
    this.box([0.0, 1.85], [2.32, 2.35], [6.2, 6.24], this.mat('#6d6a66', { metalness: 0.5, roughness: 0.4 }));
  }

  kitchen() {
    const b = ROOM.stove, [x0, x1] = b.X, [z0, z1] = b.Z;
    const body = this.mat('#ded8cd', { roughness: 0.55 }), top = this.mat('#55514c', { roughness: 0.35 });
    const groove = this.mat('#a89f92', { roughness: 0.8 }), black = this.mat('#151618', { roughness: 0.15, metalness: 0.2 });
    this.box([x0 + 0.02, x1 - 0.02], [0.08, 0.9], [z0 + 0.02, z1 - 0.02], body);
    this.box([x0 + 0.06, x1 - 0.06], [0, 0.08], [z0 + 0.06, z1 - 0.06], this.mat('#3f3b37'));
    this.box([x0 - 0.02, x1 + 0.02], [0.9, 0.95], [z0 - 0.03, z1 + 0.02], top);
    // Cabinet doors on the two faces the room sees.
    for (const z of [z0 + 0.36, z0 + 0.68]) this.box([x0 - 0.002, x0 + 0.004], [0.12, 0.86], [z - 0.004, z + 0.004], groove, { cast: false });
    for (const x of [x0 + 0.37, x0 + 0.74]) this.box([x - 0.004, x + 0.004], [0.12, 0.86], [z0 - 0.004, z0 + 0.003], groove, { cast: false });
    this.box([x0 + 0.04, x1 - 0.04], [0.82, 0.825], [z0 - 0.006, z0 + 0.002], groove, { cast: false });
    // Hob with two burners and a pressure cooker.
    this.box([1.6, 2.5], [0.95, 0.958], [3.27, 3.66], black);
    const ring = this.mat('#2d2f33', { roughness: 0.4, metalness: 0.5 });
    for (const x of [1.8, 2.3]) {
      const t = this.add(this.geo(new T.TorusGeometry(0.09, 0.012, 8, 28)), ring); t.rotation.x = Math.PI / 2; t.position.copy(V(x, 0.963, 3.45));
    }
    const steel = this.mat('#b3b8bd', { roughness: 0.25, metalness: 0.85 });
    this.cyl(2.3, 3.45, 0.958, 0.2, 0.12, 0.12, steel);
    this.cyl(2.3, 3.45, 1.158, 0.03, 0.05, 0.11, steel);
    this.cyl(2.3, 3.45, 1.188, 0.06, 0.012, 0.012, this.mat('#222428'));
    const h = this.box([2.42, 2.62], [1.12, 1.14], [3.43, 3.47], this.mat('#222428'));
    h.castShadow = true;
    // A cutting board and a bowl at the back.
    this.box([1.62, 1.98], [0.95, 0.968], [3.78, 4.02], this.mat('#b98f62', { roughness: 0.7 }));
    this.cyl(2.35, 3.9, 0.95, 0.07, 0.11, 0.07, this.mat('#e6e1d8', { roughness: 0.4 }));
  }

  bucket() {
    const b = ROOM.water, x = (b.X[0] + b.X[1]) / 2, z = (b.Z[0] + b.Z[1]) / 2;
    const blue = this.mat('#3f6f9e', { roughness: 0.5 });
    const outer = this.add(this.geo(new T.CylinderGeometry(0.2, 0.165, 0.38, 32, 1, true)), blue);
    outer.position.copy(V(x, 0.19, z)); outer.material.side = T.DoubleSide;
    this.cyl(x, z, 0, 0.012, 0.165, 0.165, blue);
    const rim = this.add(this.geo(new T.TorusGeometry(0.2, 0.012, 8, 36)), blue); rim.rotation.x = Math.PI / 2; rim.position.copy(V(x, 0.38, z));
    const water = this.add(this.geo(new T.CircleGeometry(0.19, 32)), this.mat('#7fa9c2', { roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85 }), { cast: false });
    water.rotation.x = -Math.PI / 2; water.position.copy(V(x, 0.32, z));
    const handle = this.add(this.geo(new T.TorusGeometry(0.2, 0.006, 6, 30, Math.PI)), this.mat('#2d5277'));
    handle.position.copy(V(x, 0.38, z)); handle.rotation.y = 0.5;
    // A mug beside it.
    this.cyl(x - 0.33, z - 0.1, 0, 0.11, 0.05, 0.045, this.mat('#4e8fb3', { roughness: 0.45 }));
  }

  livingRoom(hasWindow) {
    // Sofa along the left wall, facing the room.
    const fab = this.mat('#7d8084', { roughness: 1 }), fab2 = this.mat('#8a8d91', { roughness: 1 });
    const zs = [3.2, 5.3];
    this.box([-3.18, -2.2], [0.08, 0.42], zs, fab);
    this.box([-3.18, -2.92], [0.42, 0.92], zs, fab);
    this.box([-3.18, -2.2], [0.08, 0.64], [3.2, 3.38], fab); this.box([-3.18, -2.2], [0.08, 0.64], [5.12, 5.3], fab);
    for (let i = 0; i < 3; i++) this.box([-2.92, -2.24], [0.42, 0.53], [3.4 + i * 0.58, 3.96 + i * 0.58], fab2);
    const leg = this.mat('#3a2f26', { roughness: 0.6 });
    for (const [x, z] of [[-3.1, 3.26], [-2.26, 3.26], [-3.1, 5.24], [-2.26, 5.24]]) this.box([x - 0.025, x + 0.025], [0, 0.08], [z - 0.025, z + 0.025], leg);
    const pil = this.mat('#c9b8a5', { roughness: 1 });
    const p1 = this.box([-2.95, -2.8], [0.5, 0.82], [3.45, 3.85], pil); p1.rotation.z = -0.18;
    const p2 = this.box([-2.95, -2.8], [0.5, 0.82], [4.7, 5.1], this.mat('#9fa79a', { roughness: 1 })); p2.rotation.z = -0.18;
    // Rug.
    this.box([-1.55, 0.95], [0, 0.006], [3.45, 5.45], this.mat('#9b8b78', { roughness: 1 }), { cast: false });
    this.box([-1.45, 0.85], [0.006, 0.012], [3.55, 5.35], this.mat('#cfc2b0', { roughness: 1 }), { cast: false });
    // Coffee table in front of the sofa, with a book and a cup.
    const wood = this.mat('#7a5c42', { roughness: 0.55 });
    this.box([-2.02, -1.46], [0.36, 0.4], [3.85, 4.65], wood);
    for (const [x, z] of [[-1.98, 3.89], [-1.5, 3.89], [-1.98, 4.61], [-1.5, 4.61]]) this.box([x - 0.02, x + 0.02], [0, 0.36], [z - 0.02, z + 0.02], wood);
    this.box([-1.9, -1.7], [0.4, 0.43], [4.0, 4.28], this.mat('#4b5a66', { roughness: 0.8 }));
    this.cyl(-1.62, 4.45, 0.4, 0.09, 0.04, 0.035, this.mat('#e4ded3', { roughness: 0.4 }));
    // TV unit and TV on the back wall, right of the window.
    this.box([1.65, 2.95], [0, 0.48], [5.9, 6.3], wood);
    this.box([1.66, 2.94], [0.2, 0.205], [5.896, 5.9], this.mat('#5a4331'), { cast: false });
    this.box([1.75, 2.85], [0.85, 1.48], [6.25, 6.29], this.mat('#0f1012', { roughness: 0.2, metalness: 0.3 }));
    this.box([1.9, 2.1], [0.48, 0.58], [5.98, 6.1], this.mat('#d9d4cb', { roughness: 0.5 }));
    // Floor lamp in the corner by the balcony.
    const dark = this.mat('#2a2a2c', { roughness: 0.4, metalness: 0.6 });
    this.cyl(-2.75, 5.95, 0, 0.02, 0.16, 0.16, dark);
    this.cyl(-2.75, 5.95, 0.02, 1.45, 0.014, 0.014, dark, undefined, 10);
    this.cyl(-2.75, 5.95, 1.42, 0.3, 0.15, 0.21, this.mat('#efe7da', { roughness: 0.9, emissive: '#5a4630', emissiveIntensity: 0.6 }));
    // A plant between the kitchen and the TV unit, and a framed print over the sofa.
    this.cyl(2.7, 4.85, 0, 0.38, 0.15, 0.12, this.mat('#77726c'));
    const leaf = this.mat('#4f6649', { roughness: 0.9 });
    for (const [dx, dy, dz, r] of [[0, 0.62, 0, 0.22], [0.12, 0.8, 0.05, 0.16], [-0.1, 0.78, -0.06, 0.17], [0.02, 0.95, 0.02, 0.13]]) {
      const b = this.add(this.geo(new T.SphereGeometry(r, 18, 12)), leaf); b.position.copy(V(2.7 + dx, dy, 4.85 + dz));
    }
    this.box([-3.19, -3.16], [1.25, 1.85], [3.7, 4.8], this.mat('#3d3a36', { roughness: 0.6 }));
    this.box([-3.165, -3.15], [1.29, 1.81], [3.74, 4.76], this.mat('#c8bfb0', { roughness: 0.9 }));
    if (!hasWindow) this.box([0.2, 1.3], [1.15, 1.85], [6.27, 6.3], this.mat('#d2c9ba', { roughness: 0.9 }));
  }

  chair(p) {
    const wood = this.mat('#8b6a4c', { roughness: 0.6 }), [x0, x1] = p.X, [z0, z1] = p.Z, s = p.seat;
    this.box([x0, x1], [s - 0.04, s], [z0, z1], wood);
    for (const [x, z] of [[x0 + 0.03, z0 + 0.03], [x1 - 0.03, z0 + 0.03], [x0 + 0.03, z1 - 0.03], [x1 - 0.03, z1 - 0.03]]) this.box([x - 0.02, x + 0.02], [0, s - 0.04], [z - 0.02, z + 0.02], wood);
    this.box([x0, x0 + 0.04], [s, s + 0.45], [z1 - 0.04, z1], wood); this.box([x1 - 0.04, x1], [s, s + 0.45], [z1 - 0.04, z1], wood);
    this.box([x0, x1], [s + 0.3, s + 0.45], [z1 - 0.035, z1 - 0.005], wood);
  }

  // ------------------------------------------------------------------ people
  body(child) {
    const skin = this.mat(child ? '#c08d6b' : '#a9775a', { roughness: 0.6 });
    const top = this.mat(child ? '#e6dcc6' : '#6c7c88', { roughness: 0.95 });
    const legs = this.mat(child ? '#e6dcc6' : '#3e434b', { roughness: 0.95 });
    const hair = this.mat(child ? '#2e231d' : '#1d1917', { roughness: 0.7 });
    const R = child
      ? { ua: 0.034, fa: 0.029, hand: 0.031, th: 0.052, sh: 0.04, foot: 0.032, neck: 0.03, head: 0.088, depth: 0.09 }
      : { ua: 0.045, fa: 0.036, hand: 0.038, th: 0.072, sh: 0.05, foot: 0.04, neck: 0.042, head: 0.096, depth: 0.12 };
    const g = new T.Group(), cylG = this.geo(new T.CylinderGeometry(1, 0.88, 1, 18)), sphG = this.geo(new T.SphereGeometry(1, 20, 14));
    const capG = this.geo(new T.CapsuleGeometry(0.5, 1, 6, 18));
    const mesh = (geometry, material) => { const m = new T.Mesh(geometry, material); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    const b = { g, R, child, segs: [], balls: [] };
    // Limbs: [from, to, radius, material].
    for (const [i, j, r, m] of [[11, 13, R.ua, top], [12, 14, R.ua, top], [13, 15, R.fa, child ? top : skin], [14, 16, R.fa, child ? top : skin],
      [23, 25, R.th, legs], [24, 26, R.th, legs], [25, 27, R.sh, legs], [26, 28, R.sh, legs], [29, 31, R.foot, skin], [30, 32, R.foot, skin]]) b.segs.push({ i, j, r, m: mesh(cylG, m) });
    for (const [i, r, m] of [[11, R.ua * 1.05, top], [12, R.ua * 1.05, top], [13, R.fa * 1.05, child ? top : skin], [14, R.fa * 1.05, child ? top : skin],
      [15, R.hand, skin], [16, R.hand, skin], [25, R.sh * 1.1, legs], [26, R.sh * 1.1, legs], [27, R.foot * 1.05, skin], [28, R.foot * 1.05, skin]]) b.balls.push({ i, r, m: mesh(sphG, m) });
    b.torso = mesh(capG, top);
    b.pelvis = mesh(capG, legs);
    b.neck = mesh(cylG, skin);
    b.head = mesh(sphG, skin);
    b.hair = mesh(sphG, hair);
    if (!child) b.bun = mesh(sphG, hair);
    this.scene.add(g);
    return b;
  }

  pose(b, J) {
    const v = J.map(([X, Y, Z]) => V(X, Y, Z)), R = b.R;
    const tmp = new T.Vector3(), up = UP();
    const seg = (m, a, c, r, extra = 0) => {
      tmp.subVectors(c, a); const len = tmp.length();
      if (len < 1e-4) { m.visible = false; return; }
      m.visible = true;
      m.position.addVectors(a, c).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(up, tmp.divideScalar(len));
      m.scale.set(r, len + extra, r);
    };
    for (const s of b.segs) seg(s.m, v[s.i], v[s.j], s.r);
    for (const s of b.balls) { s.m.position.copy(v[s.i]); s.m.scale.setScalar(s.r); }
    const sh = v[11].clone().add(v[12]).multiplyScalar(0.5), hip = v[23].clone().add(v[24]).multiplyScalar(0.5);
    // Torso: a soft capsule from the hips to the shoulders, as wide as the shoulders.
    const yAxis = sh.clone().sub(hip), L = yAxis.length();
    yAxis.normalize();
    const xAxis = v[12].clone().sub(v[11]); const width = xAxis.length();
    xAxis.addScaledVector(yAxis, -xAxis.dot(yAxis)).normalize();
    const zAxis = new T.Vector3().crossVectors(xAxis, yAxis);
    const basis = new T.Matrix4().makeBasis(xAxis, yAxis, zAxis);
    b.torso.quaternion.setFromRotationMatrix(basis);
    b.torso.position.copy(hip).addScaledVector(yAxis, L * 0.5);
    b.torso.scale.set(width * 1.05, (L + width * 0.35) / 2, R.depth * 2);
    // Pelvis: across the hips.
    const hx = v[24].clone().sub(v[23]), hw = hx.length();
    b.pelvis.position.copy(hip).addScaledVector(yAxis, -R.th * 0.2);
    b.pelvis.quaternion.setFromRotationMatrix(basis);
    b.pelvis.scale.set(hw + R.th * 1.6, R.th * 2.4 / 2, R.depth * 1.9);
    // Head between the ears, facing the nose; neck from the shoulders to it.
    const head = v[7].clone().add(v[8]).multiplyScalar(0.5);
    const face = v[0].clone().sub(head); face.y = 0; if (face.lengthSq() < 1e-6) face.copy(zAxis); face.normalize();
    head.addScaledVector(yAxis, R.head * 0.15);
    b.head.position.copy(head); b.head.scale.setScalar(R.head);
    seg(b.neck, sh, head, R.neck, -R.head * 0.6);
    b.hair.position.copy(head).addScaledVector(face, -R.head * 0.22).addScaledVector(yAxis, R.head * 0.16);
    b.hair.scale.setScalar(R.head * 1.04);
    if (b.bun) { b.bun.position.copy(head).addScaledVector(face, -R.head * 1.05).addScaledVector(yAxis, R.head * 0.1); b.bun.scale.setScalar(R.head * 0.45); }
  }

  // ------------------------------------------------------------------ each frame
  render(vp, dpr) {
    const w = Math.max(1, Math.round(vp.w)), h = Math.max(1, Math.round(vp.h)), pr = Math.min(dpr || 1, PHONE ? 1.5 : 1.75);
    const key = `${w}x${h}@${pr}`;
    if (key !== this.size) { this.size = key; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); }
    const st = this.sim.door('sim-balcony');
    if (st !== this.doorState) {
      this.doorState = st;
      // Closed: across the opening. Open: slid right, in front of the wall.
      this.door.position.copy(st === 'closed' ? V(-1.75, 0, 6.34) : V(-0.66, 0, 6.24));
    }
    if (this.exitDoor) {
      const ex = this.sim.door('sim-exit');
      if (ex !== this.exitState) { this.exitState = ex; this.exitDoor.rotation.y = ex === 'closed' ? 0 : 1.92; }
    }
    const seen = new Set();
    for (const p of this.sim.bodies()) {
      let b = this.people.get(p.id);
      if (!b) { b = this.body(p.child); this.people.set(p.id, b); }
      b.g.visible = true; seen.add(p.id);
      this.pose(b, p.J);
    }
    for (const [id, b] of this.people) if (!seen.has(id)) b.g.visible = false;
    renderer.render(this.scene, this.cam);
    return renderer.domElement;
  }

  dispose() {
    for (const o of this.owned) o.dispose?.();
    this.owned = []; this.people.clear();
    this.scene.clear();
  }
}
