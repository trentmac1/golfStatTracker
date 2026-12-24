// The Courses pages' scenes (0.25.0), on the same 600 × 844 board as the
// other pages' (statsart.js):
//
//   Atlas  your courses as plates in a survey atlas, one at a time: the
//          course from above (coursemap.js), its ground in relief with
//          contour lines where its heights are saved (Queensland LiDAR,
//          terrain.js), lines of latitude and longitude, a north arrow and a
//          scale. The Courses list shows the plate of the course whose card
//          is in the middle of the screen; a new plate draws itself in hole
//          by hole. A course's own screen opens on its plate, larger, and a
//          light follows the holes you're reading.
//   Chart  for finding a course: a compass chart centred on you (or the
//          middle of your courses), your courses flagged at their real
//          bearing and distance (true to scale out past the farthest one,
//          then squeezed so the rest of the country fits inside the rim). A
//          beam sweeps it; searching, the beam speeds up; what it finds drops
//          onto the chart as numbered pins, numbered like the results.
//
// The drawing-in is CSS (classes and delays set here), so it runs on its own
// whatever the scroll does; the scroll only moves the layers (COURSES_SCENES).
import { AH, f1, svg, smoothPath, at, esc, $, memo } from './statsart.js';
import { mappedHoles, canDraw, fitCourse, courseMap, lineMetres, simplify } from './coursemap.js';
import { toLocal, fromLocal, distance, bearing } from '../geo.js';
import { courseCentre } from '../coursestats.js';

const closed = (pts) => smoothPath(pts, true);
const pathD = (pts) => `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}`;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------- what a course has ----------
// For its card and its screen: par, holes, length (when every hole has one),
// rating and slope, how much of it is mapped, and its rounds.
export function courseFacts(course, rounds = []) {
  const holes = course?.holes ?? [];
  const lens = holes.map((h) => {
    if (h.metres) return h.metres;
    const geo = mappedHoles({ holes: [h] })[0];
    return geo ? lineMetres(geo.line) : null;
  });
  const done = rounds.filter((r) => r.status === 'done');
  return {
    par: holes.reduce((a, h) => a + (h.par || 0), 0),
    holes: holes.length,
    metres: holes.length && lens.every((m) => m > 0) ? Math.round(lens.reduce((a, m) => a + m, 0)) : null,
    rating: course?.rating ?? null,
    slope: course?.slope ?? null,
    greens: holes.filter((h) => h.green).length,
    mapped: holes.filter((h) => h.shape || h.features).length,
    fairways: holes.filter((h) => h.features?.fairways?.length).length,
    slopes: holes.filter((h) => h.shape?.grid).length,
    heights: !!(course?.terrain?.z && !course.terrain.partial),
    rounds: done.length,
    lastPlayed: done.reduce((a, r) => (!a || r.date > a ? r.date : a), null),
  };
}

// A course's name without the words every club has, for the chart's flags.
const FILLER = /\b(golf|country|club|course|links|resort|public|the|and|inc|ltd|association|assoc)\b\.?|&/gi;
export function shortName(name) {
  const s = String(name ?? '').replace(FILLER, ' ').replace(/[\s,–-]+$/g, '').replace(/^\s*[,–-]+/, '').replace(/\s+/g, ' ').trim();
  return s || String(name ?? '').trim();
}

// ---------- the ground: relief and contour lines from the course's heights ----------
// The saved grid (terrain.js) coarsened to at most `max` cells a side (each
// cell the mean of a block), then smoothed once: { z, W, H, dx, dy, x0, y1 },
// z heights in metres (NaN for none) in metres from the grid's origin, row 0
// the north edge. Kept per grid, as reading it takes a moment.
const NONE = -32768;
const coarseMemo = new WeakMap();
export function coarseGrid(t, max = 150) {
  const hit = coarseMemo.get(t);
  if (hit && hit.max === max) return hit.g;
  const bin = atob(t.z);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const fine = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
  const f = Math.max(1, Math.ceil(Math.max(t.W, t.H) / max));
  const W = Math.ceil(t.W / f), H = Math.ceil(t.H / f);
  const sum = new Float64Array(W * H), cnt = new Uint16Array(W * H);
  for (let i = 0; i < t.H; i++) {
    const row = ((i / f) | 0) * W;
    for (let j = 0; j < t.W; j++) {
      const v = fine[i * t.W + j];
      if (v === NONE) continue;
      const k = row + ((j / f) | 0);
      sum[k] += v; cnt[k]++;
    }
  }
  const raw = new Float32Array(W * H);
  for (let k = 0; k < raw.length; k++) raw[k] = cnt[k] ? t.base + sum[k] / cnt[k] / 10 : NaN;
  const z = new Float32Array(W * H);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const k = r * W + c;
    if (Number.isNaN(raw[k])) { z[k] = NaN; continue; }
    let s = 0, n = 0;
    for (let a = Math.max(0, r - 1); a <= Math.min(H - 1, r + 1); a++) for (let b = Math.max(0, c - 1); b <= Math.min(W - 1, c + 1); b++) {
      const u = raw[a * W + b];
      if (!Number.isNaN(u)) { s += u; n++; }
    }
    z[k] = s / n;
  }
  const g = { z, W, H, dx: t.dx * f, dy: t.dy * f, x0: t.x0, y1: t.y0 + t.H * t.dy };
  coarseMemo.set(t, { max, g });
  return g;
}

// A round contour interval for heights from lo to hi: no more than `most` lines.
export function contourStep(lo, hi, most = 16) {
  for (const s of [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50]) if ((hi - lo) / s <= most) return s;
  return 100;
}

// The contour lines at `level` through grid g (marching squares), as
// polylines in cell units [c, r] (cell centres at whole numbers). Cells with
// a corner missing are skipped.
export function isolines(g, level) {
  const { z, W, H } = g;
  const segs = [];
  const v = (c, r) => z[r * W + c];
  // Edge ids: the top edge of cell (c, r) is horizontal edge (c, r); its left edge vertical edge (c, r).
  const hId = (c, r) => (r * W + c) * 2, vId = (c, r) => (r * W + c) * 2 + 1;
  for (let r = 0; r < H - 1; r++) for (let c = 0; c < W - 1; c++) {
    const tl = v(c, r), tr = v(c + 1, r), br = v(c + 1, r + 1), bl = v(c, r + 1);
    // A corner with no height (NaN or null): no line through this cell.
    if (!(tl > -1e9 && tr > -1e9 && br > -1e9 && bl > -1e9)) continue;
    const k = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
    if (k === 0 || k === 15) continue;
    const t = (a, b) => (b === a ? 0.5 : (level - a) / (b - a));
    const E = {
      T: [hId(c, r), [c + t(tl, tr), r]],
      R: [vId(c + 1, r), [c + 1, r + t(tr, br)]],
      B: [hId(c, r + 1), [c + t(bl, br), r + 1]],
      L: [vId(c, r), [c, r + t(tl, bl)]],
    };
    const add = (a, b) => segs.push([E[a], E[b]]);
    const mid = (tl + tr + br + bl) / 4 >= level;
    switch (k) {
      case 1: case 14: add('L', 'B'); break;
      case 2: case 13: add('B', 'R'); break;
      case 3: case 12: add('L', 'R'); break;
      case 4: case 11: add('T', 'R'); break;
      case 6: case 9: add('T', 'B'); break;
      case 7: case 8: add('L', 'T'); break;
      case 5: if (mid) { add('L', 'T'); add('B', 'R'); } else { add('L', 'B'); add('T', 'R'); } break;
      case 10: if (mid) { add('L', 'B'); add('T', 'R'); } else { add('L', 'T'); add('B', 'R'); } break;
      default: break;
    }
  }
  // Join the pieces end to end through the edges they share.
  const byEdge = new Map();
  segs.forEach((s, i) => { for (const [id] of s) { const l = byEdge.get(id); if (l) l.push(i); else byEdge.set(id, [i]); } });
  const used = new Uint8Array(segs.length);
  const lines = [];
  const walk = (i, from) => {
    const out = [];
    let cur = i, enter = from;
    for (;;) {
      used[cur] = 1;
      const [a, b] = segs[cur];
      const exit = a[0] === enter ? b : a;
      out.push(exit[1]);
      const next = (byEdge.get(exit[0]) ?? []).find((j) => !used[j]);
      if (next == null) break;
      cur = next; enter = exit[0];
    }
    return out;
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const [a, b] = segs[i];
    used[i] = 1;
    // Forward from b, then back from a.
    const fwdStart = (byEdge.get(b[0]) ?? []).find((j) => !used[j]);
    const fwd = fwdStart != null ? walk(fwdStart, b[0]) : [];
    const backStart = (byEdge.get(a[0]) ?? []).find((j) => !used[j]);
    const back = backStart != null ? walk(backStart, a[0]) : [];
    lines.push([...back.reverse(), a[1], b[1], ...fwd]);
  }
  return lines;
}

const lengthOf = (pts) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

// The course's ground for a plate: contour lines on the board, lowest first
// (every fifth an index line), and what the shaded relief needs. Null with
// no heights saved, or ground too flat to show.
const reliefMemo = new WeakMap();
export function reliefData(course, fit, { max = 150, most = 16 } = {}) {
  const t = course?.terrain;
  if (!t?.z || !fit) return null;
  const memo = reliefMemo.get(t)?.get(fit.key ?? '');
  if (memo !== undefined) return memo;
  let out = null;
  try {
    const g = coarseGrid(t, max);
    let lo = Infinity, hi = -Infinity;
    for (const v of g.z) if (v > -1e9) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (Number.isFinite(lo) && hi - lo >= 1.5) {
      const step = contourStep(lo, hi, most);
      const off = toLocal(fit.O, t.origin);
      const B = (c, r) => fit.E(off.x + g.x0 + (c + 0.5) * g.dx, off.y + g.y1 - (r + 0.5) * g.dy);
      const levels = [];
      let i = 0;
      for (let z = Math.ceil(lo / step) * step; z <= hi; z += step, i++) {
        const lines = isolines(g, z).map((l) => simplify(l.map(([c, r]) => B(c, r)), 0.6)).filter((l) => l.length >= 2 && lengthOf(l) > 8);
        const five = z / (step * 5);
        if (lines.length) levels.push({ z, i, index: Math.abs(five - Math.round(five)) < 1e-6, lines });
      }
      // Grid pixels (u, v) onto the board, for the shaded relief image.
      const [a, b, c, d, mx, my] = fit.matrix;
      const e0 = off.x + g.x0, n0 = off.y + g.y1;
      const matrix = [a * g.dx, b * g.dx, -c * g.dy, -d * g.dy, a * e0 + c * n0 + mx, b * e0 + d * n0 + my];
      out = { lo, hi, step, levels, g, matrix };
    }
  } catch { out = null; }
  if (!reliefMemo.has(t)) reliefMemo.set(t, new Map());
  reliefMemo.get(t).set(fit.key ?? '', out);
  return out;
}

// The shaded relief as an image (light from the north-west, the rise
// exaggerated a little so a parkland course shows its hills): shadow in
// black and light in white, by transparency, fading out at the edges, so
// the theme sets how strong it looks. Needs a canvas (null without one).
const shadeMemo = new WeakMap();
export function reliefImage(rel) {
  if (!rel || typeof document === 'undefined') return null;
  if (shadeMemo.has(rel)) return shadeMemo.get(rel);
  let href = null;
  try {
    const { z, W, H, dx, dy } = rel.g;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(W, H);
    const Z = 2.6, L = [-0.5, 0.5, Math.SQRT1_2], flat = L[2];
    const at = (c, r) => z[clamp(r, 0, H - 1) * W + clamp(c, 0, W - 1)];
    const edge = Math.max(3, Math.round(Math.min(W, H) * 0.1));
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const v = z[r * W + c];
      if (!(v > -1e9)) continue;
      const or = (u) => (u > -1e9 ? u : v);
      const e = or(at(c + 1, r)), w = or(at(c - 1, r)), n = or(at(c, r - 1)), s = or(at(c, r + 1));
      const zx = ((e - w) / (2 * dx)) * Z, zy = ((n - s) / (2 * dy)) * Z;
      const len = Math.hypot(zx, zy, 1);
      const shade = (-zx * L[0] - zy * L[1] + L[2]) / len;
      const fade = Math.min(1, Math.min(c, r, W - 1 - c, H - 1 - r) / edge);
      const k = (r * W + c) * 4;
      if (shade < flat) { img.data[k + 3] = Math.round(clamp((flat - shade) / flat, 0, 1) * 255 * fade); }
      else { img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.round(clamp((shade - flat) / (1 - flat), 0, 1) * 255 * fade); }
    }
    ctx.putImageData(img, 0, 0);
    href = cv.toDataURL('image/png');
  } catch { href = null; }
  shadeMemo.set(rel, href);
  return href;
}

// ---------- lines of latitude and longitude ----------
const latSecM = 30.87; // metres in a second of latitude
const dms = (v, step, pos, neg) => {
  const a = Math.abs(v), d = Math.floor(a + 1e-9), m = Math.floor((a - d) * 60 + 1e-7), s = Math.round(((a - d) * 60 - m) * 60);
  const mm = s === 60 ? m + 1 : m, ss = s === 60 ? 0 : s;
  return `${d}°${String(mm).padStart(2, '0')}′${step < 60 ? `${String(ss).padStart(2, '0')}″` : ''}${v < 0 ? neg : pos}`;
};
// Cuts the line a-b to the box (Liang–Barsky); null if it misses.
function clipLine([x0, y0], [x1, y1], { x, y, w, h }) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - x], [dx, x + w - x0], [-dy, y0 - y], [dy, y + h - y0]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[x0 + dx * t0, y0 + dy * t0], [x0 + dx * t1, y0 + dy * t1]];
}
// Lines a round number of seconds apart (about four across the box), cut to
// the box, each labelled where it leaves the box on the left or at the foot.
export function graticule(fit, box) {
  const across = Math.max(box.w, box.h) / fit.k;
  const step = [5, 10, 15, 20, 30, 60, 120, 300, 600].find((s) => s * latSecM >= across / 4.5) ?? 600;
  const [a, b, c, d, mx, my] = fit.matrix;
  const det = a * d - b * c;
  const back = ([X, Y]) => { const u = X - mx, v = Y - my; return fromLocal(fit.O, { x: (d * u - c * v) / det, y: (-b * u + a * v) / det }); };
  const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(back);
  const lats = corners.map((p) => p.lat), lons = corners.map((p) => p.lon);
  const sd = step / 3600;
  const lines = [];
  const add = (p0, p1, label) => {
    const seg = clipLine(fit.P(p0), fit.P(p1), box);
    if (!seg) return;
    // Label it at the end nearer the left or the foot of the box.
    const [s, e] = seg;
    const end = Math.abs(s[0] - e[0]) > Math.abs(s[1] - e[1]) ? (s[0] < e[0] ? s : e) : (s[1] > e[1] ? s : e);
    lines.push({ seg, label, at: end });
  };
  const pad = 0.05;
  for (let v = Math.ceil(Math.min(...lats) / sd) * sd; v <= Math.max(...lats); v += sd) {
    add({ lat: v, lon: Math.min(...lons) - pad }, { lat: v, lon: Math.max(...lons) + pad }, dms(v, step, 'N', 'S'));
  }
  for (let v = Math.ceil(Math.min(...lons) / sd) * sd; v <= Math.max(...lons); v += sd) {
    add({ lat: Math.min(...lats) - pad, lon: v }, { lat: Math.max(...lats) + pad, lon: v }, dms(v, step, 'E', 'W'));
  }
  return { step, lines };
}

// A scale bar about a quarter of the plate's width: a round number of metres.
export function scaleBar(fit, frame) {
  const want = frame.w / fit.k / 4;
  const m = [25, 50, 100, 150, 200, 250, 300, 500, 1000, 2000].reduce((best, v) => (Math.abs(v - want) < Math.abs(best - want) ? v : best), 100);
  return { m, len: m * fit.k };
}

// ---------- a plate ----------
// Where the plates go on the board: the Courses list's (in the opening under
// its title) and a course's own screen's (bigger, under the course's name).
export const LIST_FRAME = { x: 122, y: 240, w: 356, h: 316 };
export const COURSE_FRAME = { x: 114, y: 238, w: 372, h: 368 };
// The share of the screen's height the plate's middle sits at.
export const frameHome = (f) => (f.y + f.h / 2) / AH;

// What a plate shows (pure, for the tests): the course fitted to the frame,
// its holes, its ground, the grid and the scale; kind 'none' when too little
// of the course is on the map to draw.
export function plateData(course, frame, { relief = true } = {}) {
  const geo = mappedHoles(course);
  if (!canDraw(course, geo)) return { kind: 'none', frame, centre: courseCentre(course) };
  const fit = fitCourse(course, frame, { geo });
  fit.key = `${frame.x},${frame.y},${frame.w},${frame.h}`;
  const cm = courseMap(course, fit, { trees: 900, eps: 0.25 });
  // The grid runs a little past the frame, inside what a phone shows of the board.
  const x0 = Math.max(108, frame.x - 34), x1 = Math.min(492, frame.x + frame.w + 34);
  const box = { x: x0, y: frame.y - 30, w: x1 - x0, h: frame.h + 60 };
  return { kind: 'map', frame, fit, cm, box, grid: graticule(fit, box), scale: scaleBar(fit, frame), relief: relief ? reliefData(course, fit) : null, osm: cm.osm };
}

const holeStep = (n) => Math.min(95, 1700 / Math.max(1, n));

function plateParts(d) {
  const { fit, cm, frame, box, grid, scale, relief } = d;
  const k = fit.k;
  const ring = (p, cls) => `<path class="${cls}" d="${closed(p)}"/>`;
  // The grid, the ground the holes are played over, woods and trees.
  let base = `<g class="cp-grat">${grid.lines.map((l) => `<path d="${pathD(l.seg)}"/>`).join('')}</g>`;
  base += `<g class="cp-grat-l">${grid.lines.map((l) => {
    const [x, y] = l.at, left = Math.abs(x - box.x) < 1;
    return `<text x="${f1(left ? x + 3 : x + 2)}" y="${f1(left ? y - 3 : y - 4)}">${l.label}</text>`;
  }).join('')}</g>`;
  base += `<g class="cm-land">${cm.holes.map((h) => `<path d="${pathD(h.land)}" stroke-width="${f1(Math.max(9, 64 * k))}"/>`).join('')}</g>`;
  base += cm.woods.map((w) => `<path class="cm-wood" fill-rule="evenodd" d="${[...w.rings, ...w.holes].map(closed).join('')}"/>`).join('');
  if (cm.trees.length) base += `<g class="cm-trees">${cm.trees.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(Math.max(1.1, 4.4 * k))}"/>`).join('')}</g>`;
  // Each hole on its own, to draw in one after another.
  const step = holeStep(cm.holes.length);
  const holes = cm.holes.map((h, i) => {
    let s = h.fairways.map((p) => ring(p, `cm-fw${h.estimated ? ' est' : ''}`)).join('');
    s += h.water.map((p) => ring(p, 'cm-water')).join('');
    s += h.tees.map((t) => (t.ring ? ring(t.ring, 'cm-tee') : `<circle class="cm-tee" cx="${f1(t.at[0])}" cy="${f1(t.at[1])}" r="${f1(Math.max(1.6, 5 * k))}"/>`)).join('');
    s += h.bunkers.map((p) => ring(p, 'cm-sand')).join('');
    s += `<path class="cp-r" pathLength="1" d="${pathD(h.route)}"/>`;
    if (h.green) s += h.green.ring ? `<path class="cm-green cp-g" d="${closed(h.green.ring)}"/>` : `<circle class="cm-green cp-g" cx="${f1(h.green.at[0])}" cy="${f1(h.green.at[1])}" r="${f1(h.green.r)}"/>`;
    s += `<text class="cp-n" x="${f1(h.number.at[0])}" y="${f1(h.number.at[1])}">${h.n}</text>`;
    return `<g class="cp-h" data-n="${h.n}" style="--d:${Math.round(i * step)}ms">${s}</g>`;
  }).join('');
  // North (the arrow turns with the plate; its N stays upright) and the scale, in the frame's corners.
  const th = (fit.deg * Math.PI) / 180;
  const nx = frame.x + frame.w - 12, ny = frame.y + 16;
  let furn = `<g class="cp-north" transform="translate(${f1(nx)} ${f1(ny)})"><circle r="11"/><path transform="rotate(${fit.deg})" d="M0 -8.5L3.6 3.5L0 1.4L-3.6 3.5Z"/>`
    + `<text x="${f1(19 * Math.sin(th))}" y="${f1(-19 * Math.cos(th) + 3)}">N</text></g>`;
  const sx = frame.x + 4, sy = frame.y + frame.h - 8, half = scale.len / 2;
  furn += `<g class="cp-scale" transform="translate(${f1(sx)} ${f1(sy)})"><rect class="a" width="${f1(half)}" height="3"/><rect class="b" x="${f1(half)}" width="${f1(half)}" height="3"/>`
    + `<rect class="o" width="${f1(scale.len)}" height="3"/><text y="-4">0</text><text x="${f1(scale.len)}" y="-4" class="e">${scale.m} m</text></g>`;
  return { base, holes, furn };
}

// The ground under a plate: the shaded relief, then contour lines (drawn in
// rising from the lowest). '' with no heights, or ground too flat to show.
function groundSvg(relief) {
  if (!relief) return '';
  const href = reliefImage(relief);
  let g = href ? `<image class="cp-shade" href="${href}" x="0" y="0" width="${relief.g.W}" height="${relief.g.H}" preserveAspectRatio="none" transform="matrix(${relief.matrix.map((v) => v.toFixed(4)).join(' ')})"/>` : '';
  const n = relief.levels.length;
  g += relief.levels.map((lv, j) => `<g class="cp-ct${lv.index ? ' ix' : ''}" style="--lv:${(j / Math.max(1, n - 1)).toFixed(3)}">${lv.lines.map((l) => `<path d="${pathD(l)}"/>`).join('')}</g>`).join('');
  return g;
}

// The plate for a course with too little on the map: the grid where it is
// (when that's known), a pin at its middle and a ring 500 m out.
function blankParts(course, frame) {
  const cx = frame.x + frame.w / 2, cy = frame.y + frame.h / 2;
  return {
    base: '', furn: '',
    holes: `<g class="cp-blank"><circle class="cp-b-ring" cx="${cx}" cy="${cy}" r="${f1(Math.min(frame.w, frame.h) * 0.36)}"/><circle class="cp-b-ring two" cx="${cx}" cy="${cy}" r="${f1(Math.min(frame.w, frame.h) * 0.2)}"/>`
      + `<g transform="translate(${cx} ${cy})"><path class="cp-b-pin" d="M0 0C-3 -9 -11 -14 -11 -23A11 11 0 1 1 11 -23C11 -14 3 -9 0 0Z"/><circle class="cp-b-dot" cy="-23" r="4"/></g></g>`,
  };
}

// The HTML for a course's plate. glows: a light for each hole (a course's own
// screen lights the holes you're reading). Drawn once per course and frame.
// Its ground (relief and contours) takes a moment to work out, so the first
// time it comes just after the plate (addGround); after that, with it.
const plateMemo = new Map(), groundMemo = new Map();
const OSM_CREDIT = '© OpenStreetMap contributors (ODbL)', QLD_CREDIT = 'Heights © State of Queensland';
const plateKey = (course, frame) => [course?.id, course?.updatedAt ?? '', course?.terrain?.fetchedAt ?? '', frame.x, frame.y, frame.w, frame.h].join('|');
const groundMask = (frame) => {
  const g = `radial-gradient(ellipse ${f1(((frame.w / 2 + 26) / 600) * 100)}% ${f1(((frame.h / 2 + 30) / 844) * 100)}% at 50% ${f1(((frame.y + frame.h / 2) / 844) * 100)}%, #000 62%, transparent)`;
  return `-webkit-mask-image:${g};mask-image:${g}`;
};
const groundDiv = (svgBody, frame) => (svgBody ? `<div class="ly cp-ground" style="${groundMask(frame)}">${svg(svgBody)}</div>` : '');
export function plateHtml(course, frame = LIST_FRAME, { glows = false, quick = false, ground = false } = {}) {
  const key = plateKey(course, frame);
  let p = plateMemo.get(`${key}|${glows}`);
  if (!p) {
    const d = plateData(course, frame, { relief: false });
    const parts = d.kind === 'map' ? plateParts(d) : blankParts(course, frame);
    const lights = glows && d.kind === 'map'
      ? d.cm.holes.map((h) => `<i class="cp-glow" data-n="${h.n}" style="left:${f1((h.greenAt[0] / 600) * 100)}%;top:${f1((h.greenAt[1] / 844) * 100)}%"></i>`).join('') : '';
    p = {
      kind: d.kind, osm: !!d.osm, heights: d.kind === 'map' && !!course?.terrain?.z,
      body: (parts.base ? `<div class="ly cp-base">${svg(parts.base)}</div>` : '')
        + `<div class="ly cp-holes">${svg(parts.holes)}</div>${lights}`
        + (parts.furn ? `<div class="ly cp-furn">${svg(parts.furn)}</div>` : ''),
    };
    plateMemo.set(`${key}|${glows}`, p);
    if (plateMemo.size > 24) plateMemo.delete(plateMemo.keys().next().value);
  }
  // The ground: from before, or now if asked (no canvas: no shading).
  let g = groundMemo.get(key);
  if (g == null && ground && p.heights) g = groundFor(course, frame);
  const later = g == null && p.heights;
  const credit = [p.osm ? OSM_CREDIT : '', g ? QLD_CREDIT : ''].filter(Boolean).join(' · ');
  // Each plate draws itself in as it arrives; a later one, more quickly.
  return `<div class="cp-plate drawing${quick ? ' quick' : ''}${p.kind === 'none' ? ' blank' : ''}${g ? ' relief' : ''}" data-cid="${esc(course?.id ?? '')}" data-key="${esc(key)}"${later ? ' data-ground="later"' : ''} data-credit="${esc(credit)}">`
    + groundDiv(g, frame) + p.body + '</div>';
}
function groundFor(course, frame) {
  const key = plateKey(course, frame);
  if (groundMemo.has(key)) return groundMemo.get(key);
  const d = plateData(course, frame);
  const g = d.kind === 'map' ? groundSvg(d.relief) : '';
  groundMemo.set(key, g);
  if (groundMemo.size > 24) groundMemo.delete(groundMemo.keys().next().value);
  return g;
}
// Puts the ground under each plate on the stage still waiting for it.
// byId: the course for an id. Returns true if any arrived.
export function addGround(stage, byId) {
  let any = false;
  for (const el of stage?.querySelectorAll('.cp-plate[data-ground="later"]') ?? []) {
    const course = byId(el.dataset.cid);
    el.removeAttribute('data-ground');
    if (!course) continue;
    const frame = el.closest('.cplate')?.classList.contains('big') ? COURSE_FRAME : LIST_FRAME;
    const g = groundFor(course, frame);
    if (!g) continue;
    el.insertAdjacentHTML('afterbegin', groundDiv(g, frame));
    el.classList.add('relief');
    el.dataset.credit = [el.dataset.credit, QLD_CREDIT].filter(Boolean).join(' · ');
    any = true;
  }
  return any;
}

// The credit line for the plate showing (OpenStreetMap, Queensland heights).
export const plateCredit = (stage) => stage?.querySelector('.cp-plate:not(.cp-out)')?.dataset.credit ?? '';

// Shows another course on the atlas (or the same course redrawn, once its
// map has changed): its plate fades in over the last one and draws itself
// in. glows: a course's own screen. True if it changed.
export function showPlate(stage, course, frame = LIST_FRAME, { glows = false } = {}) {
  const wrap = stage?.querySelector('.cp-wrap');
  const key = course ? plateKey(course, frame) : '';
  if (!wrap || !course || wrap.dataset.key === key) return false;
  wrap.dataset.cid = course.id;
  wrap.dataset.key = key;
  const going = [...wrap.querySelectorAll('.cp-plate:not(.cp-out)')];
  for (const p of going) { p.classList.add('cp-out'); setTimeout(() => p.remove(), 900); }
  // A quick run of changes: no more than one plate leaving at a time.
  const out = [...wrap.querySelectorAll('.cp-plate.cp-out')];
  out.slice(0, -1).forEach((p) => p.remove());
  wrap.insertAdjacentHTML('beforeend', plateHtml(course, frame, { quick: true, glows }));
  return true;
}

// A course's own screen: light the holes whose tiles are in the middle of the screen.
export function lightHoles(stage, ns = []) {
  const want = new Set(ns.map(String));
  stage?.querySelectorAll('.cp-glow, .cp-h').forEach((el) => el.classList.toggle('lit', want.has(el.dataset.n)));
}

// ---------- a course's card: the course from above, small ----------
// A ring's middle and the radius of a circle of the same area.
function blob(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length], c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-9) { const m = pts.reduce((q, p) => [q[0] + p[0] / pts.length, q[1] + p[1] / pts.length], [0, 0]); return [m[0], m[1], 0]; }
  return [cx / (3 * a), cy / (3 * a), Math.sqrt(Math.abs(a / 2) / Math.PI)];
}
const thumbMemo = new Map();
export function thumbSvg(course) {
  const key = `${course?.id}|${course?.updatedAt ?? ''}`;
  if (thumbMemo.has(key)) return thumbMemo.get(key);
  const geo = mappedHoles(course);
  let out;
  if (!canDraw(course, geo)) {
    out = '<svg class="cc-svg none" viewBox="0 0 100 100" aria-hidden="true"><circle class="ct-ring" cx="50" cy="54" r="30"/><path class="ct-pin" d="M50 62C47 53 39 48 39 39A11 11 0 1 1 61 39C61 48 53 53 50 62Z"/><circle class="ct-dot" cx="50" cy="39" r="4"/></svg>';
  } else {
    const fit = fitCourse(course, { x: 9, y: 9, w: 82, h: 82 }, { geo, maxK: 0.2 });
    const cm = courseMap(course, fit, { trees: 0, eps: 0.45 });
    const k = fit.k;
    let s = `<g class="ct-land">${cm.holes.map((h) => `<path d="${pathD(h.land)}" stroke-width="${f1(Math.max(4.5, 60 * k))}"/>`).join('')}</g>`;
    s += cm.woods.map((w) => `<path class="ct-wood" fill-rule="evenodd" d="${[...w.rings, ...w.holes].map(closed).join('')}"/>`).join('');
    for (const h of cm.holes) {
      s += h.fairways.map((p) => `<path class="ct-fw" d="${closed(p)}"/>`).join('');
      s += h.water.map((p) => `<path class="ct-water" d="${closed(p)}"/>`).join('');
      // Bunkers are specks this small: a dot each, as big as the bunker.
      s += h.bunkers.map((p) => { const [x, y, r] = blob(p); return `<circle class="ct-sand" cx="${f1(x)}" cy="${f1(y)}" r="${f1(Math.max(0.6, r))}"/>`; }).join('');
    }
    s += `<g class="ct-greens">${cm.holes.filter((h) => h.green).map((h) => (h.green.ring ? `<path d="${closed(h.green.ring)}"/>` : `<circle cx="${f1(h.green.at[0])}" cy="${f1(h.green.at[1])}" r="${f1(Math.max(1.4, h.green.r))}"/>`)).join('')}</g>`;
    out = `<svg class="cc-svg" viewBox="0 0 100 100" aria-hidden="true">${s}</svg>`;
  }
  thumbMemo.set(key, out);
  if (thumbMemo.size > 60) thumbMemo.delete(thumbMemo.keys().next().value);
  return out;
}

// ---------- the compass chart ----------
export const CHART = { cx: 300, cy: 520, R: 172 };
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// A smaller one for Add it yourself, so it fits the opening under the title.
export const CHART_MINI = { cx: 300, cy: 520, R: 118 };
const IN = 0.56;     // the share of the radius that's true to scale
const RIM_KM = 3000; // what reaches the rim
const LOCAL_KM = 60; // courses this near set the scale
// The range drawn true to scale: a round number of km past your farthest course.
export function chartRange(farKm) {
  return [3, 5, 10, 15, 20, 30, 40, 60, 100, 150, 200, 300].find((v) => v >= farKm * 1.2) ?? 300;
}
// How far out (0 to 1 of the radius) something km away sits.
export function chartRadius(km, L) {
  if (!(km > 0)) return 0;
  if (km <= L) return (IN * km) / L;
  return Math.min(0.97, IN + (0.94 - IN) * (Math.log(km / L) / Math.log(RIM_KM / L)));
}
// Where p sits on the chart centred on c, with L km true to scale.
export function chartXY(c, p, L, { cx, cy, R } = CHART) {
  const km = distance(c, p) / 1000;
  const r = chartRadius(km, L) * R;
  const b = (bearing(c, p) * Math.PI) / 180;
  return [cx + r * Math.sin(b), cy - r * Math.cos(b)];
}
// Rings: the true-to-scale ones, then 100 and 1,000 km when they're beyond.
export function chartRings(L) {
  const n = [3, 15, 30, 60, 150, 300].includes(L) ? 3 : 2;
  const inner = Array.from({ length: n }, (_, i) => (L * (i + 1)) / n);
  const outer = [100, 1000].filter((v) => v > L * 1.6);
  return [...inner, ...outer].map((km) => ({ km, r: chartRadius(km, L), label: `${km >= 1000 ? km.toLocaleString('en-AU') : km % 1 ? km.toFixed(1) : km} km` }));
}
// Labels beside the flags, on whichever side has room.
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// Returns the boxes it filled (flags and their labels), for the ring labels to keep clear of.
function placeLabels(flags, geo = CHART) {
  const boxes = flags.map((f) => ({ x: f.at[0] - 4, y: f.at[1] - 16, w: 8, h: 18 }));
  for (const f of [...flags].sort((a, b) => (b.home - a.home) || a.km - b.km)) {
    const w = f.short.length * 5.6 + 6, [x, y] = f.at;
    const tries = [[x + 7, y - 15, 'start'], [x - 7 - w, y - 15, 'end'], [x + 7, y - 2, 'start'], [x - 7 - w, y - 2, 'end']];
    const spot = tries.find(([bx, by]) => {
      const box = { x: bx, y: by - 1, w, h: 12 };
      return box.x > geo.cx - geo.R + 8 && box.x + box.w < geo.cx + geo.R - 8 && !boxes.some((b) => hit(box, b));
    });
    if (!spot) { f.label = null; continue; }
    const [bx, by, anchor] = spot;
    boxes.push({ x: bx, y: by - 1, w, h: 12 });
    f.label = { x: anchor === 'start' ? bx + 1 : bx + w - 1, y: by + 9, anchor };
  }
  return boxes;
}
// Each ring's label goes up on its right (38°), or round to the first bearing
// clear of the flags, the compass points, the rose and the other labels; a ring
// with no room anywhere goes unlabelled.
const RING_TRIES = [38, 24, 52, 12, 66, 140, 320, 220];
function placeRingLabels(rings, boxes, { cx, cy, R } = CHART) {
  const taken = [...boxes,
    { x: cx - 6, y: cy - 41, w: 12, h: 82 }, { x: cx - 34, y: cy - 6, w: 68, h: 12 }, { x: cx - 20, y: cy - 20, w: 40, h: 40 }];
  POINTS.forEach((_, i) => {
    const t = (i * 45 * Math.PI) / 180;
    taken.push({ x: cx + (R - 19) * Math.sin(t) - 8, y: cy - (R - 19) * Math.cos(t) - 5, w: 16, h: 11 });
  });
  return rings.map((g) => {
    const w = g.label.length * 4.3 + 2, r = g.r * R;
    for (const deg of RING_TRIES) {
      const t = (deg * Math.PI) / 180, x = cx + r * Math.sin(t) + 3, y = cy - r * Math.cos(t) - 2;
      const box = { x, y: y - 7, w, h: 9 };
      if (box.x < cx - R + 10 || box.x + box.w > cx + R - 10 || taken.some((b) => hit(box, b))) continue;
      taken.push(box);
      return { ...g, at: [x, y] };
    }
    return { ...g, at: null };
  });
}
// Everything the chart shows (pure): centre c, your courses as flags, the rings.
export function chartLayout({ centre, courses = [], homeId = null, you = false, geo = CHART } = {}) {
  const items = [];
  for (const x of courses) {
    const p = courseCentre(x);
    if (!p || !centre) continue;
    items.push({ id: x.id, name: x.name, short: shortName(x.name), p, km: distance(centre, p) / 1000, home: x.id === homeId });
  }
  // To scale: the courses round about (within 60 km), so one far away (a
  // holiday course) doesn't crowd the rest into the middle; it goes out on the
  // squeezed band. With none near, the nearest group sets it.
  const kms = items.map((x) => x.km).filter((k) => k < RIM_KM);
  const local = kms.filter((k) => k <= LOCAL_KM);
  const L = chartRange(Math.max(0, ...(local.length ? local : kms)));
  const flags = items.map((x) => ({ ...x, at: chartXY(centre, x.p, L, geo) }));
  const boxes = placeLabels(flags, geo);
  return { centre, L, rings: placeRingLabels(chartRings(L), boxes, geo), flags, you, geo };
}

function chartSvg(lay) {
  const { cx, cy, R } = lay.geo ?? CHART;
  const pt = (deg, r) => { const t = (deg * Math.PI) / 180; return [cx + r * Math.sin(t), cy - r * Math.cos(t)]; };
  // The sea of the chart and its rings, each labelled up on its right.
  let rings = `<circle class="ch-disc" cx="${cx}" cy="${cy}" r="${R}"/>`;
  for (let i = 0; i < 32; i++) {
    const [x, y] = pt(i * 11.25, R - 9);
    rings += `<path class="ch-rh${i % 8 === 0 ? ' c' : i % 2 ? ' m' : ''}" d="M${cx} ${cy}L${f1(x)} ${f1(y)}"/>`;
  }
  rings += lay.rings.map((g) => `<circle class="ch-ring${g.km > lay.L ? ' far' : ''}" cx="${cx}" cy="${cy}" r="${f1(g.r * R)}"/>`
    + (g.at ? `<text class="ch-rl" x="${f1(g.at[0])}" y="${f1(g.at[1])}">${g.label}</text>` : '')).join('');
  // The compass card round the rim: a tick every 5°, longer every 45°.
  let card = `<circle class="ch-rim" cx="${cx}" cy="${cy}" r="${R}"/><circle class="ch-rim in" cx="${cx}" cy="${cy}" r="${R - 9}"/>`;
  let ticks = '';
  for (let d = 0; d < 360; d += 5) {
    const long = d % 45 === 0, mid = d % 15 === 0;
    const [x0, y0] = pt(d, R), [x1, y1] = pt(d, R - (long ? 9 : mid ? 6 : 3.5));
    ticks += `M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}`;
  }
  card += `<path class="ch-tick" d="${ticks}"/>`;
  card += POINTS.map((p, i) => { const [x, y] = pt(i * 45, R - 19); return `<text class="ch-pt${i % 2 ? '' : ' c'}" x="${f1(x)}" y="${f1(y + 3.5)}">${p}</text>`; }).join('');
  // The rose: four long points and four short, each half light and half dark.
  const half = (deg, len, w, cls) => {
    const tip = pt(deg, len), l = pt(deg - 90, w), r = pt(deg + 90, w);
    return `<path class="${cls} lt" d="M${cx} ${cy}L${f1(tip[0])} ${f1(tip[1])}L${f1(l[0])} ${f1(l[1])}Z"/><path class="${cls} dk" d="M${cx} ${cy}L${f1(tip[0])} ${f1(tip[1])}L${f1(r[0])} ${f1(r[1])}Z"/>`;
  };
  let rose = '';
  for (let i = 0; i < 4; i++) rose += half(45 + i * 90, 19, 4.2, 'ch-rs');
  for (let i = 0; i < 4; i++) rose += half(i * 90, i === 0 ? 40 : 33, 6.2, i === 0 ? 'ch-rn' : 'ch-rl4');
  rose += `<circle class="ch-hub" cx="${cx}" cy="${cy}" r="3.4"/>`;
  if (lay.you) rose += `<circle class="ch-you-h" cx="${cx}" cy="${cy}" r="11"/><circle class="ch-you" cx="${cx}" cy="${cy}" r="5.2"/>`;
  // Your courses: a flag on each, the home course's in the flag colour.
  const flags = lay.flags.map((f, i) => `<g class="ch-flag${f.home ? ' home' : ''}" style="--d:${i * 110}ms" transform="translate(${f1(f.at[0])} ${f1(f.at[1])})">`
    + '<circle class="ch-f-foot" r="2.3"/><path class="ch-f-pole" d="M0 0V-15"/><path class="ch-f-flag" d="M0 -15L9 -12L0 -9Z"/>'
    + (f.label ? `<text class="ch-f-l" x="${f1(f.label.x - f.at[0])}" y="${f1(f.label.y - f.at[1])}" text-anchor="${f.label.anchor}">${esc(f.short)}</text>` : '')
    + '</g>').join('');
  return { rings, card, rose, flags };
}

// The chart's stage parts (the find scene, and Add a course's own).
export function chartHtml(lay) {
  const { cx, cy, R } = lay.geo ?? CHART;
  const p = chartSvg(lay);
  const disc = at(cx - R, cy - R, R * 2, R * 2);
  const ping = R * 0.35;
  return `<div class="ly mv ch-wrap" data-lat="${lay.centre?.lat ?? ''}" data-lon="${lay.centre?.lon ?? ''}" data-range="${lay.L}" data-r="${R}">
      <div class="ly ch-rings">${svg(p.rings)}</div>
      <i class="ch-beam" style="${disc}"></i><i class="ch-beam fast" style="${disc}"></i>
      <div class="ly ch-card">${svg(p.card)}</div>
      <div class="ch-pings" style="${at(cx - ping, cy - ping, ping * 2, ping * 2)}"><i></i><i></i><i></i></div>
      <div class="ly ch-rose">${svg(p.rose)}</div>
      <div class="ly ch-flags">${svg(p.flags)}</div>
      <div class="ly ch-pins"></div>
    </div>`;
}

// While a search runs the beam speeds up ('search'); finding where you are,
// rings ping out from the middle ('locate'); 'idle' when it's done.
export function setSearch(stage, state = 'idle') {
  const el = stage?.querySelector('.chart');
  if (!el) return;
  el.classList.toggle('searching', state === 'search' || state === 'locate');
  el.classList.toggle('locating', state === 'locate');
}

// Draws the chart again around a new centre (you, once the phone knows where
// you are). The scene's remembered elements go with the old drawing.
export function redrawChart(stage, lay) {
  const scene = stage?.querySelector('.chart');
  const art = scene?.querySelector('.scn-art');
  if (!art) return false;
  art.innerHTML = chartHtml(lay);
  memo(scene).clear();
  return true;
}

// Where results go on the chart (pure): [x, y] on the board, or null for one with no place.
export const pinSpots = (centre, L, results, geo = CHART) => results.map((r) => (centre && r?.centre && Number.isFinite(r.centre.lat) ? chartXY(centre, r.centre, L, geo) : null));

// The search's results drop onto the chart as numbered pins (the old ones go).
export function showFinds(stage, results = []) {
  const wrap = stage?.querySelector('.ch-wrap');
  const box = wrap?.querySelector('.ch-pins');
  if (!box) return;
  for (const old of box.querySelectorAll('.ch-pin')) { old.classList.add('gone'); setTimeout(() => old.remove(), 400); }
  const c = wrap.dataset.lat ? { lat: Number(wrap.dataset.lat), lon: Number(wrap.dataset.lon) } : null;
  const spots = pinSpots(c, Number(wrap.dataset.range) || 25, results, { ...CHART, R: Number(wrap.dataset.r) || CHART.R });
  // Your own courses step back while results are pinned.
  wrap.closest('.chart')?.classList.toggle('finds', spots.some(Boolean));
  box.insertAdjacentHTML('beforeend', spots.map((s, i) => (s
    ? `<i class="ch-pin" style="left:${f1((s[0] / 600) * 100)}%;top:${f1((s[1] / 844) * 100)}%;--d:${Math.min(i, 12) * 70}ms"><b>${i + 1}</b></i>` : '')).join(''));
}

// ---------- the stages ----------
// The plates carry their credit (OpenStreetMap, Queensland heights), small in
// the corner above the tab bar like a map's; the view fills it in (plateCredit).
const CREDIT = '<p class="hx-credit cp-credit" hidden></p>';
// Shows the credit for the plate showing, or hides it when there's none.
export function setCredit(stage) {
  const el = stage?.querySelector('.cp-credit');
  if (!el) return;
  const text = plateCredit(stage);
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}
// Your courses (the list): the atlas, opening on `first`, then the chart.
export function coursesStageHtml({ first = null, chart = null } = {}) {
  const atlas = first ? `<div class="scn cmap cplate" data-scene="atlas"><div class="scn-art"><div class="ly mv cp-wrap" data-cid="${esc(first.id)}" data-key="${esc(plateKey(first, LIST_FRAME))}">${plateHtml(first, LIST_FRAME)}</div></div><i class="cp-veil"></i>${CREDIT}</div>` : '';
  return `${atlas}<div class="scn chart" data-scene="find"><div class="scn-art">${chartHtml(chart ?? chartLayout())}</div></div><div class="stage-grain"></div>`;
}
// A course's own screen: its plate, with a light for each hole.
export function courseStageHtml(course) {
  return `<div class="scn cmap cplate big" data-scene="plate"><div class="scn-art"><div class="ly mv cp-wrap" data-cid="${esc(course.id)}" data-key="${esc(plateKey(course, COURSE_FRAME))}">${plateHtml(course, COURSE_FRAME, { glows: true })}</div></div><i class="cp-veil"></i>${CREDIT}</div><div class="stage-grain"></div>`;
}
// Add a course: the chart (made with CHART_MINI), centred where the map starts.
export function addStageHtml(chart) {
  return `<div class="scn chart${chart?.geo?.R < CHART.R ? ' mini' : ''}" data-scene="find"><div class="scn-art">${chartHtml(chart ?? chartLayout())}</div></div><div class="stage-grain"></div>`;
}

// ---------- what the scenes do with the scroll ----------
// How far (screen heights) the opening a scene shows in sits above where it
// should be (home): from the marks at its top and foot (data-fx-mark).
const offHome = (mark, home) => home + (mark('gap-top', 0) + mark('gap-end', 0)) / 2;
// With Reduce Motion a layer stays put: at home, or with `still` its middle at
// that share of the screen (the chart, where its opening is once you're there).
const follow = (rate) => (el, fx, info, home, still = null) => {
  const wrap = $(el, '.cp-wrap, .ch-wrap');
  if (info.still) { if (still != null) fx.put(wrap, 'transform', fx.liftT(home - still)); return; }
  fx.put(wrap, 'transform', fx.liftT(fx.park(offHome(info.mark, home), rate)));
};
// The plate all but stops once it has arrived, so the cards slide up over it;
// the chart keeps nearly with the page, so it sits in the opening over the
// search however far the page has gone (the search is at the foot of the page).
const plateFollow = follow(0.12), chartFollow = follow(0.85);

export const COURSES_SCENES = {
  // The list: the plate rides in with the opening under the title, then all
  // but stops, so the cards slide up over it.
  atlas: {
    update(el, fx, info) { plateFollow(el, fx, info, frameHome(LIST_FRAME)); },
  },
  // A course's own screen: the same, and once the hole tiles have gone by
  // (the cards from the mark 'veil' on) the plate fades back into the paper,
  // so the pars and the card read clearly.
  plate: {
    sinks: false,
    update(el, fx, info) {
      plateFollow(el, fx, info, frameHome(COURSE_FRAME));
      fx.put($(el, '.cp-veil'), 'opacity', (info.still ? 0 : fx.ease.smooth(fx.span(info.mark('veil', 0.9), 0, 0.7)) * 0.62).toFixed(3));
    },
  },
  // The chart: it comes in with its opening and opens (rings out, the card
  // turning to north, the flags going up) as it arrives.
  find: {
    sinks: false,
    update(el, fx, info) {
      // Still: the search's opening when you've scrolled to it (the list), or under the title (Add it yourself).
      chartFollow(el, fx, info, CHART.cy / AH, el.classList.contains('mini') ? 0.4 : 0.41);
      if (!el._open && (info.still || (info.arrive ?? 1) > 0.25)) { el._open = true; el.classList.add('open'); }
    },
  },
};
