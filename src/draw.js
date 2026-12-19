// Drawing: camera overlay, floor map and keypoint replays.
import { BONES, HAZARDS, CFG } from './config.js';

// Colour means risk. People and hazards at rest are drawn in greys; only a rising risk adds colour.
export const COLORS = {
  ink: '#0B0C0E', ink1: '#111316', line: '#24282D', line2: '#2F343A',
  text: '#ECEEF0', text2: '#A3AAB2', text3: '#7A828B',
  calm: '#3FB950', notice: '#E3B341', voice: '#F0883E', escalate: '#F85149', sos: '#F85149',
  watch: '#7A828B', child: '#ECEEF0', adult: '#A3AAB2', zone: '#7A828B',
};
const STATE_RGB = { watch: '163,170,178', notice: '227,179,65', voice: '240,136,62', escalate: '248,81,73' };
const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

export function viewport(W, H, aspect) {
  let w = W, h = W / aspect;
  if (h > H) { h = H; w = H * aspect; }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

const X = (vp, u) => vp.x + u * vp.w;
const Y = (vp, v) => vp.y + v * vp.h;

function chip(ctx, x, y, text, bg, fg = COLORS.ink, size = 12) {
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  const w = ctx.measureText(text).width + 12, h = size + 9;
  ctx.fillStyle = bg;
  roundRect(ctx, x, y - h, w, h, 6); ctx.fill();
  ctx.fillStyle = fg; ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y - h / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
  return w;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function drawZones(ctx, vp, zones, stateOf, opts = {}) {
  for (const z of zones) {
    const st = stateOf ? stateOf(z.id) : null, state = st?.state || 'watch';
    const rgb = STATE_RGB[state] || STATE_RGB.watch;
    const x = X(vp, z.x0), y = Y(vp, z.y0), w = (z.x1 - z.x0) * vp.w, h = (z.y1 - z.y0) * vp.h;
    // The outline from tap to outline when there is one, else the box.
    if (!(opts.quiet && state === 'watch')) {
      ctx.beginPath();
      if (z.outline?.length > 2) { z.outline.forEach(([u, v], i) => (i ? ctx.lineTo(X(vp, u), Y(vp, v)) : ctx.moveTo(X(vp, u), Y(vp, v)))); ctx.closePath(); }
      else ctx.rect(x, y, w, h);
      ctx.fillStyle = `rgba(${rgb},${state === 'watch' ? 0.06 : state === 'notice' ? 0.16 : 0.24})`;
      ctx.fill();
      ctx.setLineDash(state === 'watch' ? [6, 5] : []);
      ctx.strokeStyle = `rgba(${rgb},${state === 'watch' ? 0.75 : 1})`; ctx.lineWidth = state === 'watch' ? 1.5 : 2.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // The floor edge the risk engine measures to: the floor line of a wall item, else the bottom of the box.
    // A dark keyline keeps it readable on a light floor.
    const L = z.floorLine || { x0: z.x0, y0: z.y1, x1: z.x1, y1: z.y1 };
    ctx.lineCap = 'round';
    for (const [style, lw] of [['rgba(11,12,14,0.55)', 7], [`rgba(${rgb},1)`, 4]]) {
      ctx.strokeStyle = style; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(X(vp, L.x0), Y(vp, L.y0)); ctx.lineTo(X(vp, L.x1), Y(vp, L.y1)); ctx.stroke();
    }
    ctx.lineCap = 'butt';
    const label = z.label || HAZARDS[z.kind]?.label || 'Zone';
    let text = label;
    // A taught door's state: open, closed, or not sure (counted as open).
    const note = opts.note?.(z);
    if (note) text += `, ${note === 'unknown' ? 'not sure' : note}`;
    if (st && state !== 'watch' && isFinite(st.eta) && st.eta > 0) text += `  ${st.eta.toFixed(1)} s`;
    chip(ctx, x, Math.max(vp.y + 22, y - 4), text, `rgba(${rgb},0.95)`, COLORS.ink, opts.small ? 11 : 12);
  }
}

// The thing a tap picked, before the parent says what it is.
export function drawCandidate(ctx, vp, c, label = '') {
  ctx.beginPath();
  if (c.outline?.length > 2) { c.outline.forEach(([u, v], i) => (i ? ctx.lineTo(X(vp, u), Y(vp, v)) : ctx.moveTo(X(vp, u), Y(vp, v)))); ctx.closePath(); }
  else ctx.rect(X(vp, c.box.x0), Y(vp, c.box.y0), (c.box.x1 - c.box.x0) * vp.w, (c.box.y1 - c.box.y0) * vp.h);
  ctx.fillStyle = 'rgba(236,238,240,0.18)'; ctx.fill();
  ctx.strokeStyle = COLORS.text; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
  if (label) chip(ctx, X(vp, c.box.x0), Math.max(vp.y + 22, Y(vp, c.box.y0) - 4), label, COLORS.text, COLORS.ink);
}

// The floor line of a wall item, with a handle at each end to drag.
export function drawFloorLine(ctx, vp, L) {
  const a = [X(vp, L.x0), Y(vp, L.y0)], b = [X(vp, L.x1), Y(vp, L.y1)];
  ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  ctx.strokeStyle = COLORS.text; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); ctx.lineCap = 'butt';
  for (const [x, y] of [a, b]) {
    ctx.fillStyle = COLORS.text; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 2; ctx.stroke();
  }
  // Below the line, so it never covers the hazard's own label above it.
  chip(ctx, Math.min(a[0], b[0]) - 9, Math.max(a[1], b[1]) + 34, 'Floor', COLORS.text, COLORS.ink, 11);
}

export function drawDrag(ctx, vp, r, kind) {
  const x = X(vp, Math.min(r.x0, r.x1)), y = Y(vp, Math.min(r.y0, r.y1));
  const w = Math.abs(r.x1 - r.x0) * vp.w, h = Math.abs(r.y1 - r.y0) * vp.h;
  ctx.fillStyle = 'rgba(236,238,240,0.10)'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.text; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
  if (HAZARDS[kind]) chip(ctx, x, Math.max(vp.y + 22, y - 4), HAZARDS[kind].label, COLORS.text, COLORS.ink);
}

// A turning ring where the parent tapped, while the outline is worked out.
export function drawBusy(ctx, vp, p, now) {
  const x = X(vp, p.u), y = Y(vp, p.v), a = (now / 180) % (Math.PI * 2);
  ctx.lineWidth = 5; ctx.strokeStyle = COLORS.ink;
  ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = COLORS.text;
  ctx.beginPath(); ctx.arc(x, y, 16, a, a + Math.PI * 1.4); ctx.stroke();
}

export function drawProposals(ctx, vp, props) {
  props.forEach((p, i) => {
    const x = X(vp, p.box.x0), y = Y(vp, p.box.y0), w = (p.box.x1 - p.box.x0) * vp.w, h = (p.box.y1 - p.box.y0) * vp.h;
    ctx.strokeStyle = COLORS.text; ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
    chip(ctx, x, Math.max(vp.y + 22, y - 4), `${i + 1}. ${HAZARDS[p.kind].label}?`, COLORS.text, COLORS.ink, 11);
  });
}

function pt(vp, p) { return [X(vp, p.x), Y(vp, p.y)]; }

// Thin bones and small joint dots, as a pose model's output is usually shown over a picture of the person.
export function drawPoseLight(ctx, vp, pts, color) {
  const ok = i => pts[i] && pts[i].v > 0.5;
  const bones = (style, lw) => {
    ctx.strokeStyle = style; ctx.lineWidth = lw;
    for (const [a, b] of BONES) {
      if (!ok(a) || !ok(b)) continue;
      const A = pt(vp, pts[a]), B = pt(vp, pts[b]);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
    }
  };
  ctx.lineCap = 'round';
  bones('rgba(11,12,14,0.35)', 3);
  bones(color, 1.4);
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    if (!ok(i)) continue;
    const p = pt(vp, pts[i]);
    ctx.beginPath(); ctx.arc(p[0], p[1], 2.6, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = 'rgba(11,12,14,0.55)'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

export function drawSkeleton(ctx, vp, pts, color, lw = 3, keyline = false) {
  const ok = i => pts[i] && pts[i].v > 0.5;
  // A dark keyline under the bones keeps a light skeleton readable on a bright camera frame.
  if (keyline) drawSkeleton(ctx, vp, pts, 'rgba(11,12,14,0.55)', lw + 3, false);
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round';
  for (const [a, b] of BONES) {
    if (!ok(a) || !ok(b)) continue;
    const A = pt(vp, pts[a]), B = pt(vp, pts[b]);
    ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
  }
  // Neck and head.
  if (ok(11) && ok(12) && ok(0)) {
    const n = pt(vp, pts[0]), s = [(X(vp, pts[11].x) + X(vp, pts[12].x)) / 2, (Y(vp, pts[11].y) + Y(vp, pts[12].y)) / 2];
    ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(n[0], n[1]); ctx.stroke();
    const r = Math.max(4, Math.hypot(X(vp, pts[11].x) - X(vp, pts[12].x), Y(vp, pts[11].y) - Y(vp, pts[12].y)) * 0.42);
    ctx.beginPath(); ctx.arc(n[0], n[1], r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = color;
  for (const i of [15, 16, 27, 28]) if (ok(i)) { const p = pt(vp, pts[i]); ctx.beginPath(); ctx.arc(p[0], p[1], lw * 1.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.lineCap = 'butt';
}

// light: a thin overlay, for when the people underneath are drawn (the 3D demo room).
export function drawPeople(ctx, vp, tracks, childName, light = false) {
  for (const t of tracks) {
    if (!t.visible) continue;
    const child = t.role === 'child', col = child ? COLORS.child : COLORS.adult;
    if (light) drawPoseLight(ctx, vp, t.person.pts, child ? 'rgba(255,255,255,0.95)' : 'rgba(214,220,226,0.9)');
    else drawSkeleton(ctx, vp, t.person.pts, col, Math.max(child ? 3 : 2.5, vp.w / (child ? 340 : 400)), true);
    const b = t.person.box;
    chip(ctx, X(vp, b.x0), Math.max(vp.y + 22, Y(vp, b.y0) - 6), child ? childName : 'Adult', child ? COLORS.text : COLORS.line2, child ? COLORS.ink : COLORS.text, 11);
  }
}

// Predicted path on the floor (1.5 s ahead) and adults' reach circles, drawn back into the image.
export function drawFloorAids(ctx, vp, floor, snap) {
  if (!floor || !floor.ready || !snap) return;
  const toImg = (x, z) => { const p = floor.toImage(x, z); return p ? [X(vp, p.u), Y(vp, p.v)] : null; };
  if (snap.child) {
    for (const a of snap.adults) {
      if (!a.floor) continue;
      const pts = [];
      for (let i = 0; i <= 40; i++) { const t = i / 40 * Math.PI * 2; pts.push(toImg(a.floor.x + CFG.reach.adultReachM * Math.cos(t), a.floor.z + CFG.reach.adultReachM * Math.sin(t))); }
      if (pts.every(Boolean)) {
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.fillStyle = 'rgba(163,170,178,0.06)'; ctx.fill();
        // Light dashes on a dark keyline read on a dark camera frame and on a light floor alike.
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = 'rgba(11,12,14,0.45)'; ctx.lineWidth = 3.5; ctx.stroke();
        ctx.strokeStyle = 'rgba(214,220,226,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    const c = snap.child;
    if (c.floor && c.speed > 0.08) {
      const a = toImg(c.floor.x, c.floor.z), b = toImg(c.floor.x + c.vel.x * 1.5, c.floor.z + c.vel.z * 1.5);
      if (a && b) {
        ctx.setLineDash([2, 6]); ctx.lineCap = 'round';
        for (const [style, lw] of [['rgba(11,12,14,0.5)', 5], ['rgba(236,238,240,0.95)', 2.5]]) {
          ctx.strokeStyle = style; ctx.lineWidth = lw;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        ctx.setLineDash([]); ctx.lineCap = 'butt';
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        ctx.beginPath();
        ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] - 11 * Math.cos(ang - 0.45), b[1] - 11 * Math.sin(ang - 0.45));
        ctx.lineTo(b[0] - 11 * Math.cos(ang + 0.45), b[1] - 11 * Math.sin(ang + 0.45)); ctx.closePath();
        ctx.strokeStyle = 'rgba(11,12,14,0.5)'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineJoin = 'miter';
        ctx.fillStyle = COLORS.text; ctx.fill();
      }
      if (a) {
        ctx.beginPath(); ctx.ellipse(a[0], a[1], 7, 3.5, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(11,12,14,0.5)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = COLORS.text; ctx.fill();
      }
    }
  }
}

export function drawCalib(ctx, vp, pts, floor) {
  if (floor?.mode === 'sheet' && floor.sheet && !pts.length) {
    const q = floor.sheet.img;
    ctx.beginPath(); q.forEach(([u, v], i) => (i ? ctx.lineTo(X(vp, u), Y(vp, v)) : ctx.moveTo(X(vp, u), Y(vp, v)))); ctx.closePath();
    ctx.fillStyle = 'rgba(236,238,240,0.18)'; ctx.fill(); ctx.strokeStyle = COLORS.text; ctx.lineWidth = 2; ctx.stroke();
  }
  pts.forEach((p, i) => {
    const x = X(vp, p.u), y = Y(vp, p.v);
    ctx.fillStyle = COLORS.text; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COLORS.ink; ctx.font = `500 10px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, y + 0.5); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  });
  if (pts.length > 1) {
    ctx.strokeStyle = 'rgba(236,238,240,0.8)'; ctx.lineWidth = 1.5; ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(vp, p.u), Y(vp, p.v)) : ctx.moveTo(X(vp, p.u), Y(vp, p.v))));
    if (pts.length === 4) ctx.closePath();
    ctx.stroke();
  }
}

// Top-down floor map in metres.
// today (optional): { cells, dots } from Today.view(), drawn as time spent (neutral shade) and near-miss starts.
export function drawFloorMap(cv, floor, zones, stateOf, snap, tracks, today = null) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = COLORS.ink1; ctx.fillRect(0, 0, W, H);
  if (!floor || !floor.ready) { ctx.fillStyle = COLORS.text3; ctx.font = '14px Inter, system-ui, sans-serif'; ctx.fillText('Floor map appears once the camera starts.', 12, 24); return; }
  // Visible floor (camera view) polygon.
  const view = [];
  for (const [u, v] of [[0, 0.995], [1, 0.995]]) { const f = floor.toFloor(u, v); if (f) view.push(f); }
  for (const vt of [0.35, 0.45, 0.55, 0.65, 0.75]) {
    const a = floor.toFloor(1, vt), b = floor.toFloor(0, vt);
    if (a && b && Math.hypot(a.x - b.x, a.z - b.z) < 14 && Math.abs(a.z) < 12) { view.push(a, b); break; }
  }
  const segs = zones.map(z => ({ z, seg: stateOf(z.id)?.seg })).filter(o => o.seg);
  // Fit the map to what matters: the near edge of the view, the hazards and the people.
  const pts = [...view.slice(0, 2), ...segs.flatMap(o => o.seg)];
  for (const t of tracks) if (t.visible && t.floor) pts.push(t.floor);
  for (const c of today?.cells || []) pts.push({ x: c.x, z: c.z }, { x: c.x + c.w, z: c.z + c.w });
  if (pts.length < 3) pts.push(...view.slice(2));
  if (floor.mode === 'sheet') pts.push({ x: 0, z: 0 }, { x: 0.21, z: 0.297 });
  if (!pts.length) return;
  let minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
  let minZ = Math.min(...pts.map(p => p.z)), maxZ = Math.max(...pts.map(p => p.z));
  const pad = 0.6; minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const s = Math.min(W / (maxX - minX), H / (maxZ - minZ));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxZ - minZ) * s) / 2;
  const M = (x, z) => [ox + (x - minX) * s, H - oy - (z - minZ) * s];
  // 1 m grid.
  ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1;
  for (let x = Math.ceil(minX); x <= maxX; x++) { const a = M(x, minZ), b = M(x, maxZ); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  for (let z = Math.ceil(minZ); z <= maxZ; z++) { const a = M(minX, z), b = M(maxX, z); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  if (view.length >= 4) {
    ctx.beginPath(); [view[0], view[1], view[2], view[3]].forEach((p, i) => { const m = M(p.x, p.z); i ? ctx.lineTo(m[0], m[1]) : ctx.moveTo(m[0], m[1]); }); ctx.closePath();
    ctx.fillStyle = 'rgba(163,170,178,0.04)'; ctx.fill(); ctx.strokeStyle = COLORS.line2; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
  }
  if (floor.mode === 'sheet') {
    ctx.beginPath(); [[0, 0], [0.21, 0], [0.21, 0.297], [0, 0.297]].forEach(([x, z], i) => { const m = M(x, z); i ? ctx.lineTo(m[0], m[1]) : ctx.moveTo(m[0], m[1]); });
    ctx.closePath(); ctx.fillStyle = 'rgba(236,238,240,0.8)'; ctx.fill();
  }
  for (const c of today?.cells || []) {
    const a = M(c.x, c.z + c.w), b = M(c.x + c.w, c.z);
    ctx.fillStyle = `rgba(236,238,240,${(0.08 + 0.55 * Math.sqrt(c.f)).toFixed(3)})`;
    ctx.fillRect(a[0] + 0.5, a[1] + 0.5, b[0] - a[0] - 1, b[1] - a[1] - 1);
  }
  ctx.font = '600 11px Inter, system-ui, sans-serif';
  for (const { z, seg } of segs) {
    const st = stateOf(z.id)?.state || 'watch', col = `rgb(${STATE_RGB[st] || STATE_RGB.watch})`;
    const a = M(seg[0].x, seg[0].z), b = M(seg[1].x, seg[1].z);
    ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = col; ctx.fillText(z.label || HAZARDS[z.kind].short, Math.min(a[0], b[0]), Math.min(a[1], b[1]) - 7);
  }
  for (const t of tracks) {
    if (!t.visible || !t.floor) continue;
    const m = M(t.floor.x, t.floor.z);
    if (t.role === 'child') {
      if (t.speed > 0.08) {
        const e = M(t.floor.x + t.vel.x * 1.5, t.floor.z + t.vel.z * 1.5);
        ctx.strokeStyle = 'rgba(236,238,240,0.9)'; ctx.lineWidth = 2; ctx.setLineDash([2, 5]); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(m[0], m[1]); ctx.lineTo(e[0], e[1]); ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt';
      }
      ctx.fillStyle = COLORS.child; ctx.beginPath(); ctx.arc(m[0], m[1], 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = COLORS.child; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(m[0], m[1], 10, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(163,170,178,0.55)'; ctx.setLineDash([3, 4]); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(m[0], m[1], CFG.reach.adultReachM * s, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = COLORS.adult; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(m[0], m[1], 6, 0, Math.PI * 2); ctx.stroke();
    }
  }
  for (const d of today?.dots || []) {
    const m = M(d.x, d.z);
    ctx.fillStyle = `rgb(${STATE_RGB.notice})`; ctx.strokeStyle = COLORS.ink1; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(m[0], m[1], 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // Scale bar.
  const sb = M(minX + 0.2, minZ + 0.25), sb2 = [sb[0] + s, sb[1]];
  ctx.strokeStyle = COLORS.text2; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sb[0], sb[1]); ctx.lineTo(sb2[0], sb2[1]); ctx.stroke();
  ctx.fillStyle = COLORS.text2; ctx.font = `500 11px ${MONO}`; ctx.fillText('1 m', sb[0], sb[1] - 6);
  if (snap?.child && floor.mode === 'assumed') { ctx.fillStyle = COLORS.text3; ctx.font = '12px Inter, system-ui, sans-serif'; ctx.fillText('Approximate: floor not measured', 10, 16); }
}

// The top risk of the last 2 minutes as a line, with the phone alert (0.30) and voice (0.60) levels drawn.
// trace: [{ t, R }] from Today; now on the same clock.
export function drawTrace(cv, trace, now, spanMs = 120000) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = COLORS.ink1; ctx.fillRect(0, 0, W, H);
  const top = 8, bot = H - 18, X = t => W * (1 - (now - t) / spanMs), Y = R => bot - Math.min(1, Math.max(0, R)) * (bot - top);
  ctx.font = `500 10px ${MONO}`;
  for (const [R, st, label] of [[0.3, 'notice', '0.30 phone'], [0.6, 'voice', '0.60 voice']]) {
    ctx.strokeStyle = `rgba(${STATE_RGB[st]},0.6)`; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, Y(R)); ctx.lineTo(W, Y(R)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = `rgb(${STATE_RGB[st]})`; ctx.fillText(label, 6, Y(R) - 4);
  }
  ctx.fillStyle = COLORS.text3; ctx.fillText('2 min ago', 6, H - 5); ctx.fillText('now', W - 26, H - 5);
  const pts = trace.filter(p => p.t >= now - spanMs);
  if (pts.length < 2) return;
  ctx.strokeStyle = COLORS.text; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p.R)) : ctx.moveTo(X(p.t), Y(p.R)))); ctx.stroke();
}

// One frame of a keypoint replay.
export function drawReplay(cv, ev, frame, childName) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.ink; ctx.fillRect(0, 0, W, H);
  const vp = viewport(W, H, ev.aspect || 16 / 9);
  ctx.fillStyle = COLORS.ink1; ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
  drawZones(ctx, vp, ev.zones, id => ({ state: id === ev.zoneId ? (ev.level === 'notice' ? 'notice' : 'voice') : 'watch', eta: Infinity }), { small: true });
  if (!frame) return;
  for (const p of frame.people) {
    const pts = [];
    for (let i = 0; i < 33; i++) { const x = p.pts[2 * i], y = p.pts[2 * i + 1]; pts.push({ x, y, v: isNaN(x) ? 0 : 1 }); }
    const col = p.role === 'child' ? COLORS.child : COLORS.adult;
    drawSkeleton(ctx, vp, pts, col, Math.max(2.5, vp.w / 360));
  }
}
