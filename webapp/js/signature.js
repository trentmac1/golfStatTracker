// The player's signature (0.29.0): signed once with a finger, kept with its
// timing, and written on each finished round's card by the pencil, at the
// speed it was signed (views/finish.js, finishfx.js).
//
// Saved as the setting 'signature', so it goes in the JSON backup with the
// other settings: { v: 1, w, h, strokes: [[[x, y, t], ...], ...] } in the
// pad's units (w × h) with t in ms from the first touch.
export const SIG_KEY = 'signature';
export const PAD = { w: 600, h: 200 };

const r1 = (v) => Math.round(v * 10) / 10;

// Fewer points, the same line (Douglas-Peucker on x, y; each kept point
// keeps its time).
export function simplify(points, tol = 0.6) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let far = -1, worst = tol;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const d = len ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / len : Math.hypot(px - ax, py - ay);
      if (d > worst) { worst = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

// What the pad hands back (strokes of [x, y, t] in its units) as a signature
// to save, or null when there's nothing on it. A tap is a dot.
export function packSignature(strokes, w = PAD.w, h = PAD.h) {
  const list = (strokes ?? []).filter((s) => s?.length);
  if (!list.length) return null;
  const t0 = Math.min(...list.map((s) => s[0][2] ?? 0));
  const out = list.map((s) => {
    const pts = s.map(([x, y, t]) => [r1(Math.max(0, Math.min(w, x))), r1(Math.max(0, Math.min(h, y))), Math.max(0, Math.round((t ?? 0) - t0))]);
    if (pts.length === 1) pts.push([r1(pts[0][0] + 0.6), pts[0][1], pts[0][2] + 16]);
    return simplify(pts);
  });
  return { v: 1, w, h, strokes: out };
}

// Whether a saved value is a signature this version can draw.
export function validSignature(sig) {
  return !!sig && sig.v === 1 && sig.w > 0 && sig.h > 0 && Array.isArray(sig.strokes) && sig.strokes.length > 0
    && sig.strokes.every((s) => Array.isArray(s) && s.length >= 2 && s.every((p) => Array.isArray(p) && p.length >= 3 && p.every(Number.isFinite)));
}

// The ink's extent: { x0, y0, x1, y1 }.
export function sigBounds(sig) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of sig.strokes) for (const [x, y] of s) {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

// Where the signature goes in a box { x, y, w, h }: scaled to fit and keep
// its shape, from the box's left, sitting on its foot when it's wide and
// centred up and down otherwise. { s, dx, dy }: a point (x, y) goes to
// (dx + s·x, dy + s·y).
export function fitBox(sig, box) {
  const b = sigBounds(sig);
  const bw = Math.max(1, b.x1 - b.x0), bh = Math.max(1, b.y1 - b.y0);
  const s = Math.min(box.w / bw, box.h / bh);
  const dx = box.x - b.x0 * s;
  const dy = box.y + (box.h - bh * s) * (bh * s < box.h * 0.7 ? 0.72 : 0.5) - b.y0 * s;
  return { s, dx, dy };
}

// A smooth line through the points (Catmull-Rom as cubic Béziers), as an
// SVG path, moved by fit { s, dx, dy }.
export function strokePath(pts, fit = { s: 1, dx: 0, dy: 0 }) {
  const P = pts.map(([x, y]) => [fit.dx + fit.s * x, fit.dy + fit.s * y]);
  const f = (v) => r1(v).toString();
  if (P.length === 1) return `M${f(P[0][0])} ${f(P[0][1])}h.1`;
  let d = `M${f(P[0][0])} ${f(P[0][1])}`;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] ?? P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

// The signature written out again: when each stroke starts and ends (ms)
// and how far along it the pencil is at each of its points, so it can follow
// the speed it was signed at. Pauses between strokes are kept short (gap at
// most), and the whole is fitted between min and max ms.
export function replayPlan(sig, { min = 700, max = 1500, gap = 140 } = {}) {
  const raw = sig.strokes.map((s) => {
    const lens = [0];
    for (let i = 1; i < s.length; i++) lens.push(lens[i - 1] + Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]));
    const total = lens.at(-1) || 1;
    const t0 = s[0][2], dur = Math.max(30, s.at(-1)[2] - t0);
    return { at: lens.map((l) => l / total), times: s.map((p) => Math.min(1, (p[2] - t0) / dur)), dur, t0, t1: s.at(-1)[2] };
  });
  let t = 0;
  const list = raw.map((x, i) => {
    if (i) t += Math.max(40, Math.min(gap, x.t0 - raw[i - 1].t1));
    const out = { ...x, start: t };
    t += x.dur;
    return out;
  });
  const k = t < min ? min / t : t > max ? max / t : 1;
  return {
    total: t * k,
    strokes: list.map((x) => ({ start: x.start * k, end: (x.start + x.dur) * k, at: x.at, times: x.times })),
  };
}

// How much of stroke i is drawn at time t of the plan (0 to 1 of its length).
export function strokeAt(plan, i, t) {
  const s = plan.strokes[i];
  if (!s || t <= s.start) return 0;
  if (t >= s.end) return 1;
  const u = (t - s.start) / (s.end - s.start);
  const { times, at } = s;
  let j = 1;
  while (j < times.length - 1 && times[j] < u) j++;
  const a = times[j - 1], b = times[j];
  return b > a ? at[j - 1] + (at[j] - at[j - 1]) * ((u - a) / (b - a)) : at[j];
}

// ---------- the pad ----------
// A canvas to sign on. Its drawing follows the finger (thinner when quick);
// strokes come back in the pad's units (PAD). onChange(empty) after each stroke
// and on clear.
export function signaturePad(canvas, { onChange } = {}) {
  const ctx = canvas.getContext('2d');
  let strokes = [], cur = null, scale = 1, ink = '#111', width = 0, height = 0;
  const size = () => {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    width = r.width; height = r.height;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = r.width / PAD.w;
    ink = getComputedStyle(canvas).color || ink;
    redraw();
  };
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale, e.timeStamp || performance.now()];
  };
  // One piece of line, from the midpoint of the last two points to the
  // midpoint of the next two, its width from the speed.
  const seg = (s, i) => {
    const p0 = s[i - 2] ?? s[i - 1], p1 = s[i - 1], p2 = s[i];
    const m0 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], m1 = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    const v = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / Math.max(1, p2[2] - p1[2]);
    ctx.lineWidth = Math.max(1.6, Math.min(3.6, 3.8 - v * 0.9)) * (width / 340);
    ctx.beginPath();
    ctx.moveTo(m0[0] * scale, m0[1] * scale);
    ctx.quadraticCurveTo(p1[0] * scale, p1[1] * scale, m1[0] * scale, m1[1] * scale);
    ctx.stroke();
  };
  const dot = (p) => { ctx.beginPath(); ctx.arc(p[0] * scale, p[1] * scale, 1.6 * (width / 340), 0, Math.PI * 2); ctx.fill(); };
  function redraw() {
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of strokes) {
      if (s.length === 1) dot(s[0]);
      for (let i = 1; i < s.length; i++) seg(s, i);
    }
  }
  const down = (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
    cur = [at(e)];
    strokes.push(cur);
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineCap = ctx.lineJoin = 'round';
    dot(cur[0]);
  };
  const move = (e) => {
    if (!cur) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents?.() ?? [e];
    for (const ev of evs.length ? evs : [e]) {
      const p = at(ev);
      const last = cur.at(-1);
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.8) continue;
      cur.push(p);
      seg(cur, cur.length - 1);
    }
  };
  const up = (e) => {
    if (!cur) return;
    e?.preventDefault?.();
    cur = null;
    onChange?.(false);
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(size) : null;
  ro?.observe(canvas);
  size();
  return {
    clear() { strokes = []; cur = null; redraw(); onChange?.(true); },
    isEmpty: () => !strokes.length,
    strokes: () => strokes.map((s) => s.map((p) => p.slice())),
    destroy() {
      ro?.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    },
  };
}
