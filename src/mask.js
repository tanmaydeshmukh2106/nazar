// Pure helpers for a segmentation mask (one value per pixel, row by row): the connected region under a tap, its
// outer boundary, and that boundary simplified to a short polygon. Used by tap to outline (FEATURES A4).

// minFrac: a socket plate 3 m away is about 0.05 % of the frame, so the floor is 0.02 % (about 7 x 7 px of a 640 px
// mask); below that the model has picked a speck.
export const OUTLINE = { maxPts: 24, minFrac: 0.0002, maxFrac: 0.45 };

// The 4-connected region of pixels with the same value as pixel (x, y).
export function regionAt(mask, w, h, x, y) {
  const i0 = y * w + x, val = mask[i0], inside = new Uint8Array(w * h), stack = [i0];
  inside[i0] = 1;
  let n = 0, x0 = x, x1 = x, y0 = y, y1 = y;
  while (stack.length) {
    const i = stack.pop(), px = i % w, py = (i - px) / w;
    n++;
    if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
    if (px > 0 && !inside[i - 1] && mask[i - 1] === val) { inside[i - 1] = 1; stack.push(i - 1); }
    if (px < w - 1 && !inside[i + 1] && mask[i + 1] === val) { inside[i + 1] = 1; stack.push(i + 1); }
    if (py > 0 && !inside[i - w] && mask[i - w] === val) { inside[i - w] = 1; stack.push(i - w); }
    if (py < h - 1 && !inside[i + w] && mask[i + w] === val) { inside[i + w] = 1; stack.push(i + w); }
  }
  return { n, inside, box: { x0, y0, x1, y1 } };
}

// Directions clockwise on screen (y down), starting west.
const DX = [-1, -1, 0, 1, 1, 1, 0, -1], DY = [0, -1, -1, -1, 0, 1, 1, 1];

// The outer boundary of a region (Moore-neighbour tracing), as pixel points in clockwise order.
export function traceOutline(inside, w, h, box) {
  let sx = -1, sy = -1;
  for (let y = box.y0; y <= box.y1 && sx < 0; y++) for (let x = box.x0; x <= box.x1; x++) if (inside[y * w + x]) { sx = x; sy = y; break; }
  if (sx < 0) return [];
  const isIn = (x, y) => x >= 0 && y >= 0 && x < w && y < h && inside[y * w + x] === 1;
  const pts = [[sx, sy]];
  let cx = sx, cy = sy, look = 0, first = -1;
  const cap = 4 * w * h;
  for (let it = 0; it < cap; it++) {
    let d = -1;
    for (let k = 0; k < 8; k++) { const e = (look + k) % 8; if (isIn(cx + DX[e], cy + DY[e])) { d = e; break; } }
    if (d < 0) break; // a single pixel
    if (cx === sx && cy === sy) { if (first < 0) first = d; else if (d === first) break; }
    cx += DX[d]; cy += DY[d];
    look = (d + 6) % 8;
    if (!(cx === sx && cy === sy)) pts.push([cx, cy]);
  }
  return pts;
}

function perpDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  return L ? Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
}

// Douglas-Peucker on an open polyline (with a stack, so long boundaries cannot overflow the call stack).
export function simplify(pts, eps) {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n), stack = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, at = -1;
    for (let i = a + 1; i < b; i++) { const d = perpDist(pts[i], pts[a], pts[b]); if (d > best) { best = d; at = i; } }
    if (best > eps) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// A closed boundary simplified to at most `maxPts` points: split at the point farthest from the first, simplify both
// halves, and raise the tolerance until it fits.
export function simplifyClosed(pts, maxPts = OUTLINE.maxPts) {
  if (pts.length <= 3) return pts.slice();
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  const ring = pts.concat([pts[0]]);
  for (let eps = 0.75; ; eps *= 1.4) {
    const a = simplify(ring.slice(0, far + 1), eps), b = simplify(ring.slice(far), eps);
    const out = a.slice(0, -1).concat(b.slice(0, -1));
    if (out.length <= maxPts || eps > 1e6) return out;
  }
}

// The thing under a tap at (u, v) (0 to 1): its box and outline in 0 to 1 coordinates, or { why } when the region is
// too big (the model picked the wall or the floor) or too small to be a hazard.
export function outlineAt(mask, w, h, u, v, opt = OUTLINE) {
  const x = Math.min(w - 1, Math.max(0, Math.round(u * (w - 1)))), y = Math.min(h - 1, Math.max(0, Math.round(v * (h - 1))));
  const r = regionAt(mask, w, h, x, y), frac = r.n / (w * h);
  if (frac > opt.maxFrac) return { why: 'big', frac };
  if (frac < opt.minFrac) return { why: 'small', frac };
  const poly = simplifyClosed(traceOutline(r.inside, w, h, r.box), opt.maxPts);
  return {
    frac,
    box: { x0: r.box.x0 / w, y0: r.box.y0 / h, x1: (r.box.x1 + 1) / w, y1: (r.box.y1 + 1) / h },
    outline: poly.map(([px, py]) => [+((px + 0.5) / w).toFixed(4), +((py + 0.5) / h).toFixed(4)]),
  };
}
