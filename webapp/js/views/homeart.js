// The home page's backgrounds (0.22.0): one scene per part of the page, drawn
// in the theme's colours on the same 600 × 844 board as the Stats page's
// scenes (statsart.js). scrollfx.js fades from one to the next and calls each
// scene's update as the page scrolls.
//
//   Course       the course's opening hole in perspective, drawn from its
//                map: the line of play dots in, yardages pop up, and the view
//                flies on towards the green as you scroll
//   Scoring      an honour board with your best rounds here in gold leaf
//   Holes        a yardage book that turns from your best hole to your worst
//   Highlights   a ball dropping into the cup in the last of the light
//   More stats   dusk over the clubhouse: the sun sets and the lights come on
//
// As on the Stats page, a scene's main subject sits in the gap under its
// section's title, rides up with it, then moves slower than the page so the
// glass slides over it. Parts that move are layers of their own (class mv).

import { toLocal } from '../geo.js';
import { holeLine, estimateFairway } from '../holemap.js';
import { greenRadius } from '../stats.js';
import { AW, AH, X, Y, f1, esc, svg, orb, at, stops, tint, vgrad, ballGrad, flagEl, rng, treeLine, smoothPath, $, $$, memo, mvBand, moment } from './statsart.js';

export const HOME_SCENE_IDS = ['course', 'scoring', 'holes', 'highlights', 'more'];

// ---------- a hole in its own frame ----------
// Local metres with the tee at 0, 0 and the green straight up the y axis
// (x to the right), so it can be drawn from behind the tee. Null without a
// tee and green to draw between.
const ringOf = (r) => r.map(([lat, lon]) => ({ lat, lon }));
export function holeFrame(h) {
  const line = h && holeLine(h);
  if (!line) return null;
  const T = line[0], G = h.green ?? line.at(-1);
  const v = toLocal(T, G);
  const L = Math.hypot(v.x, v.y);
  if (!(L >= 60 && L <= 800)) return null;
  const th = Math.atan2(v.x, v.y), c = Math.cos(th), s = Math.sin(th);
  const P = (p) => { const q = toLocal(T, p); return [q.x * c - q.y * s, q.x * s + q.y * c]; };
  const rings = (list) => (list ?? []).filter((r) => r?.length >= 3).map((r) => ringOf(r).map(P));
  const fe = h.features ?? {};
  let fairways = rings(fe.fairways);
  if (!fairways.length) { const est = estimateFairway(h); if (est) fairways = rings([est]); }
  let green = h.shape?.polygon?.length >= 3 ? rings([h.shape.polygon])[0] : null;
  if (!green) {
    const r = greenRadius(h), [gx, gy] = P(G);
    green = Array.from({ length: 24 }, (_, k) => { const a = (k / 24) * Math.PI * 2; return [gx + Math.cos(a) * r * 0.9, gy + Math.sin(a) * r * 1.1]; });
  }
  const trees = (fe.trees ?? []).map(([lat, lon]) => P({ lat, lon }));
  for (const row of fe.treeRows ?? []) {
    const p = ringOf(row).map(P);
    for (let i = 0; i < p.length - 1; i++) {
      const n = Math.max(1, Math.round(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / 8));
      for (let k = 0; k < n; k++) trees.push([p[i][0] + ((p[i + 1][0] - p[i][0]) * k) / n, p[i][1] + ((p[i + 1][1] - p[i][1]) * k) / n]);
    }
  }
  // Whether any of it came from OpenStreetMap (then it carries the credit).
  const osm = ['fairways', 'trees', 'treeRows', 'tees', 'bunkers', 'water', 'woods', 'clearings'].some((k) => fe[k]?.length > 0)
    || (h.shape?.polygon?.length >= 3 && h.shape.source !== 'estimate');
  return {
    n: h.n, par: h.par, L, metres: h.metres ?? Math.round(L), osm,
    line: line.map(P), pin: P(G), green, fairways, trees,
    tees: rings(fe.tees), bunkers: rings(fe.bunkers ?? h.shape?.bunkers), water: rings(fe.water),
    woods: rings(fe.woods), clearings: rings(fe.clearings),
  };
}

// A made-up par 4 for a course with no map yet: a fairway bending right
// past bunkers, water short left, trees down both sides.
export function sampleHole() {
  const R = rng(4), L = 352;
  const bend = (y) => 16 * Math.sin(Math.PI * Math.min(1, (y / L) * 1.15));
  const band = (y0, y1, w, k = 0) => {
    const l = [], r = [];
    for (let y = y0; y <= y1; y += 10) {
      const ww = w(y);
      l.push([bend(y) - ww - k, y]); r.push([bend(y) + ww + 2 * Math.sin(y / 23), y]);
    }
    return [...l, ...r.reverse()];
  };
  const blob = (cx, cy, rx, ry, rot = 0, n = 18) => Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2, w = 1 + 0.16 * Math.sin(2 * a + rot);
    const x = Math.cos(a) * rx * w, y = Math.sin(a) * ry * w;
    return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
  });
  const woodsL = band(-20, L + 60, (y) => 14 + 6 * Math.sin(y / 40)).map(([x, y]) => [x - 62, y]);
  const woodsR = band(-20, L + 60, (y) => 12 + 7 * Math.sin(y / 33 + 1)).map(([x, y]) => [x + 70, y]);
  const trees = Array.from({ length: 9 }, () => [(R() < 0.5 ? -1 : 1) * (40 + R() * 16), 60 + R() * (L - 80)]);
  return {
    n: 1, par: 4, L, metres: L, sample: true,
    line: [[0, 0], [bend(L * 0.55), L * 0.55], [0, L]], pin: [0, L],
    green: blob(0, L, 13, 16, 0.2, 24),
    fairways: [band(92, L - 24, (y) => 15 + 4 * Math.sin(y / 37))],
    tees: [[[-7, -11], [7, -11], [7, 11], [-7, 11]], [[-6, -44], [6, -44], [6, -28], [-6, -28]]],
    bunkers: [blob(bend(236) + 26, 236, 12, 6, 0.4), blob(20, L - 6, 9, 5, 0.9), blob(-19, L + 9, 8, 4.5, 1.3)],
    water: [blob(-48, L * 0.45, 30, 16, 1.2)],
    woods: [woodsL, woodsR], clearings: [], trees,
  };
}

// ---------- seeing it from behind the tee ----------
// A camera high behind the tee, looking down the hole: the tee lands at
// TEE_Y on the board, the green at GREEN_Y and the horizon at HZ, whatever
// the hole's length. Returns project([x, y]) for a point on the ground (null
// behind the camera), size(m, y) for a length in metres at that point, and
// the depth of the near cut.
export const HZ = 400, TEE_Y = 735, GREEN_Y = 548, F = 980;
export function camera(L) {
  const B = ((GREEN_Y - HZ) * L) / (TEE_Y - GREEN_Y);
  const FH = (TEE_Y - HZ) * B;
  const near = Math.max(8, B * 0.3);
  return {
    B, FH, near,
    project: ([x, y], lift = 0) => {
      const d = y + B;
      if (d < near * 0.999) return null;
      return [AW / 2 + (F * x) / d, HZ + (FH - F * lift) / d];
    },
    size: (m, y) => (F * m) / Math.max(near, y + B),
  };
}

// Cuts a ring where it passes too close to the camera (Sutherland–Hodgman
// against the plane y = yMin), so the rest still projects.
export function clipNear(ring, yMin) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length], b = ring[i];
    const ina = a[1] >= yMin, inb = b[1] >= yMin;
    if (inb) {
      if (!ina) out.push([a[0] + ((b[0] - a[0]) * (yMin - a[1])) / (b[1] - a[1]), yMin]);
      out.push(b);
    } else if (ina) out.push([a[0] + ((b[0] - a[0]) * (yMin - a[1])) / (b[1] - a[1]), yMin]);
  }
  return out.length >= 3 ? out : null;
}

const inRing = ([x, y], ring) => {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
};
// The point d metres along a line.
export function along(line, d) {
  let run = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [x0, y0] = line[i], [x1, y1] = line[i + 1];
    const l = Math.hypot(x1 - x0, y1 - y0);
    if (run + l >= d || i === line.length - 2) {
      const t = l ? Math.max(0, Math.min(1, (d - run) / l)) : 0;
      return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    }
    run += l;
  }
  return line.at(-1);
}
export const lineLength = (line) => line.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

// Trees standing in the woods, on a loose grid (seeded, so the same every
// time), plus the single trees, furthest first so near ones overlap them.
export function standingTrees(f, cam, max = 200) {
  const R = rng(11 + (f.n ?? 0));
  const out = [];
  const yMin = cam.near - cam.B + 4, yMax = f.L * 2.2;
  for (const w of f.woods) {
    const xs = w.map((p) => p[0]), ys = w.map((p) => p[1]);
    const step = 10;
    for (let y = Math.max(yMin, Math.min(...ys)); y <= Math.min(yMax, Math.max(...ys)); y += step) {
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
        const p = [x + (R() - 0.5) * step * 0.9, y + (R() - 0.5) * step * 0.9];
        if (inRing(p, w) && !f.clearings.some((c) => inRing(p, c))) out.push([p[0], p[1], 4.4 + R() * 2.8, R()]);
      }
    }
  }
  for (const [x, y] of f.trees) if (y >= yMin && y <= yMax) out.push([x, y, 4.8 + R() * 2.2, R()]);
  // Keep the count down on big woods: thin them evenly.
  out.sort((a, b) => a[1] - b[1]);
  const keep = out.length > max ? out.filter((_, i) => i % Math.ceil(out.length / max) === 0) : out;
  return keep.sort((a, b) => b[1] - a[1]);
}

// ---------- Course: the opening hole from behind the tee ----------
function courseScene(data) {
  const f = data.hole ?? sampleHole();
  const cam = camera(f.L);
  const yNear = cam.near - cam.B;
  const P = (p, lift = 0) => cam.project(p, lift);
  const ring = (r) => {
    const c = clipNear(r, yNear);
    if (!c) return '';
    const pts = c.map((p) => P(p)).filter(Boolean);
    return pts.length >= 3 ? smoothPath(pts, true) : '';
  };
  const shapes = (list, cls, extra = '') => list.map((r) => { const d = ring(r); return d ? `<path class="${cls}" d="${d}"${extra}/>` : ''; }).join('');
  // Mowing stripes: bands across the hole every 12 m.
  const stripes = Array.from({ length: Math.ceil(f.L / 12) + 6 }, (_, k) => {
    if (k % 2) return '';
    const y0 = k * 12 - 24, y1 = y0 + 12;
    const q = [[-120, Math.max(yNear, y0)], [120, Math.max(yNear, y0)], [120, y1], [-120, y1]].map((p) => P(p));
    return y1 > yNear && q.every(Boolean) ? `<path d="M${q.map((p) => `${f1(p[0])} ${f1(p[1])}`).join('L')}Z"/>` : '';
  }).join('');
  const fwClip = f.fairways.map((r) => ring(r)).filter(Boolean).join('');
  // The rough is mown in wide bands too, fainter, which helps the eye read the distance.
  const bands = Array.from({ length: Math.ceil((f.L * 1.6) / 34) }, (_, k) => {
    const y0 = k * 34 - 20, y1 = y0 + 17;
    if (y1 <= yNear) return '';
    const q = [[-400, Math.max(yNear, y0)], [400, Math.max(yNear, y0)], [400, y1], [-400, y1]].map((p) => P(p));
    return q.every(Boolean) ? `<path d="M${q.map((p) => `${f1(p[0])} ${f1(p[1])}`).join('L')}Z"/>` : '';
  }).join('');
  // Green: a fringe (a wide stroke of the same shape), then the surface.
  const gd = ring(f.green);
  const fringeW = f1(Math.max(2, cam.size(2.4, f.pin[1])));
  // Trees: a shadow on the ground, then a crown of three puffs standing on it.
  const trees = standingTrees(f, cam).map(([x, y, r, v]) => {
    const base = P([x, y]);
    if (!base) return '';
    const s = cam.size(r, y), lift = cam.size(r * 1.2 + 2.4, y);
    const cx = base[0], cy = base[1] - lift;
    const k = (v - 0.5) * 0.3;
    return `<ellipse class="hx-tsh" cx="${f1(cx - s * 0.55)}" cy="${f1(base[1] + s * 0.08)}" rx="${f1(s * 1.2)}" ry="${f1(s * 0.3)}"/>`
      + `<path class="hx-trunk" d="M${f1(cx)} ${f1(base[1])}V${f1(cy + s * 0.5)}" stroke-width="${f1(Math.max(0.8, s * 0.16))}"/>`
      + `<circle class="hx-tc" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(s)}"/>`
      + `<circle class="hx-tc2" cx="${f1(cx - s * (0.34 + k))}" cy="${f1(cy - s * 0.38)}" r="${f1(s * 0.68)}"/>`
      + `<circle class="hx-tc2" cx="${f1(cx + s * (0.4 - k))}" cy="${f1(cy - s * 0.18)}" r="${f1(s * 0.6)}"/>`
      + `<circle class="hx-tl" cx="${f1(cx - s * 0.42)}" cy="${f1(cy - s * 0.52)}" r="${f1(s * 0.34)}"/>`;
  }).join('');
  // The pin, drawn bigger than life so it reads from the tee.
  const pin = P(f.pin);
  const stick = Math.max(30, cam.size(10, f.pin[1]));
  // The line of play: dots every 10 m from the tee to the pin (they appear
  // one after another as the page opens).
  const play = [...f.line.slice(0, -1), f.pin];
  const len = lineLength(play);
  const dots = [];
  for (let d = 7; d < len - 5; d += 10) {
    const p = along(play, d), q = P(p);
    if (!q) continue;
    const r = Math.max(1.4, Math.min(4.2, cam.size(0.75, p[1])));
    // Each dot with its glow: a soft disc of the flag's colour behind it,
    // fading out a little way past the dot (it was a drop-shadow filter on
    // them all, which made the phone blur the whole line each time a dot
    // came on).
    dots.push(`<g class="hx-dot"><circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(2 * r + 1.2)}" fill="url(#hx-halo)"/><circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(r)}"/></g>`);
  }
  // Yardages to the pin: 200, 150 and 100 m, those that fit, labelled on
  // alternate sides.
  const marks = [200, 150, 100].filter((m) => m < len - 50).map((m, k) => {
    const p = along(play, len - m), q = P(p);
    if (!q) return '';
    const rx = Math.max(4.5, cam.size(2.6, p[1])), ry = Math.max(1.6, cam.size(0.9, p[1]));
    const side = k % 2 ? -1 : 1, tx = side * (rx + 26);
    return `<g class="hx-yd" transform="translate(${f1(q[0])} ${f1(q[1])})"><ellipse class="hx-yd-ring" rx="${f1(rx)}" ry="${f1(ry)}"/>`
      + `<path class="hx-yd-lead" d="M${f1(side * (rx + 2))} 0H${f1(tx - side * 14)}"/>`
      + `<g class="hx-yd-tag"><rect x="${f1(tx - 15)}" y="-9" width="30" height="18" rx="9"/><text x="${f1(tx)}" y="4.6">${m}</text></g></g>`;
  }).join('');
  // The tee: markers either side and a ball on a peg.
  const mk = [P([-6, 3]), P([6, 3])].filter(Boolean).map(([x, y]) => `<ellipse class="shade" cx="${f1(x + 3)}" cy="${f1(y + 2)}" rx="9" ry="2.6"/><circle cx="${f1(x)}" cy="${f1(y - 4.5)}" r="5.6" fill="url(#hx-mk)"/>`).join('');
  const ball = P([0.6, 0]);
  const sun = [AW / 2 + 92, HZ - 34];
  const label = `${f.sample ? '' : `Hole ${f.n} · `}Par ${f.par} · ${Math.round(f.metres)} m`;
  return `
    <div class="ly">${svg(`
      <defs>${vgrad('hx-sky', -240, HZ + 8, [[0, 'var(--hx-sky-1)'], [0.55, 'var(--hx-sky-2)'], [0.86, 'var(--hx-sky-3)'], [1, 'var(--hx-sky-4)']])}</defs>
      <rect x="-60" y="-240" width="${AW + 120}" height="${HZ + 250}" fill="url(#hx-sky)"/>`)}</div>
    <i class="hx-stars"></i>
    <div class="ly mv l-sun"><i class="hx-sun" style="${at(sun[0] - 150, sun[1] - 150, 300, 300)}"></i></div>
    <i class="cloud c1" style="${at(20, 150, 300, 66)}"></i><i class="cloud c2" style="${at(340, 236, 250, 52)}"></i><i class="cloud c3" style="${at(-70, 300, 240, 44)}"></i>
    <div class="ly hx-birds" style="${at(140, 250, 80, 34)}"><svg viewBox="0 0 90 40" aria-hidden="true"><path class="hx-bird b1" d="M10 20q6 -6 12 0q6 -6 12 0"/><path class="hx-bird b2" d="M40 8q5 -5 10 0q5 -5 10 0"/><path class="hx-bird b3" d="M58 26q4 -4 8 0q4 -4 8 0"/></svg></div>
    ${mvBand('l-far', HZ - 78, HZ + 52, svg(`
      <defs>${vgrad('hx-haze', HZ - 46, HZ + 26, [[0, 'var(--hx-haze)', 0], [0.62, 'var(--hx-haze)', 0.85], [1, 'var(--hx-haze)', 0]])}</defs>
      <path class="hx-hill" d="M-60 ${HZ - 2}C40 ${HZ - 44} 120 ${HZ - 60} 210 ${HZ - 34}S380 ${HZ - 66} 470 ${HZ - 40}S600 ${HZ - 34} 660 ${HZ - 46}V${HZ + 20}H-60Z"/>
      ${treeLine(HZ + 4, 15, 3)}
      <rect x="-60" y="${HZ - 46}" width="${AW + 120}" height="72" fill="url(#hx-haze)"/>`))}
    ${mvBand('l-hole', HZ - 34, AH + 20, `${svg(`
      <defs>
        ${vgrad('hx-ground', HZ, AH + 40, [[0, 'var(--hx-ground-1)'], [0.4, 'var(--hx-ground-2)'], [1, 'var(--hx-ground-3)']])}
        ${vgrad('hx-fw', HZ, AH, [[0, 'var(--hx-fw-1)'], [1, 'var(--hx-fw-2)']])}
        ${vgrad('hx-sand', HZ, AH, [[0, 'var(--scn-sand-hi)'], [1, 'var(--scn-sand)']])}
        ${vgrad('hx-water', HZ, AH, [[0, 'var(--hx-water-1)'], [1, 'var(--hx-water-2)']])}
        ${vgrad('hx-mist', HZ, GREEN_Y + 40, [[0, 'var(--hx-haze)', 0.75], [1, 'var(--hx-haze)', 0]])}
        <radialGradient id="hx-green" cx=".5" cy=".42" r=".7">${stops([[0, 'var(--hx-green-1)'], [1, 'var(--hx-green-2)']])}</radialGradient>
        <radialGradient id="hx-mk" cx=".35" cy=".3" r=".8">${stops([[0, '#fff'], [0.35, tint('var(--flag)', 45, '#fff')], [0.75, 'var(--flag)'], [1, tint('var(--flag)', 70, '#000')]])}</radialGradient>
        <radialGradient id="hx-halo">${stops([[0.35, 'var(--flag)', 0.3], [0.45, 'var(--flag)', 0.22], [0.58, 'var(--flag)', 0.12], [0.72, 'var(--flag)', 0.05], [0.86, 'var(--flag)', 0.015], [1, 'var(--flag)', 0]])}</radialGradient>
        ${ballGrad('hx-ball')}
        <clipPath id="hx-fwclip"><path d="${fwClip}"/></clipPath>
      </defs>
      <rect x="-60" y="${HZ - 1}" width="${AW + 120}" height="${AH - HZ + 200}" fill="url(#hx-ground)"/>
      <g class="hx-bands">${bands}</g>
      ${shapes(f.woods, 'hx-wood')}
      ${shapes(f.water, 'hx-water', ' fill="url(#hx-water)"')}
      ${shapes(f.fairways, 'hx-fw', ' fill="url(#hx-fw)"')}
      ${fwClip ? `<g class="hx-stripe" clip-path="url(#hx-fwclip)">${stripes}</g>` : ''}
      ${shapes(f.tees, 'hx-tee')}
      ${shapes(f.bunkers, 'hx-bunker', ' fill="url(#hx-sand)"')}
      ${gd ? `<path class="hx-fringe" d="${gd}" stroke-width="${fringeW}"/><path class="hx-green" d="${gd}" fill="url(#hx-green)"/>` : ''}
      <rect x="-60" y="${HZ - 1}" width="${AW + 120}" height="${GREEN_Y + 41 - HZ}" fill="url(#hx-mist)"/>
      ${trees}
      ${mk}
      ${ball ? `<ellipse class="shade" cx="${f1(ball[0] + 3)}" cy="${f1(ball[1] + 2)}" rx="8" ry="2.4"/><path class="peg" d="M${f1(ball[0] - 2.6)} ${f1(ball[1] - 7)}H${f1(ball[0] + 2.6)}L${f1(ball[0] + 1.1)} ${f1(ball[1])}H${f1(ball[0] - 1.1)}Z"/><circle cx="${f1(ball[0])}" cy="${f1(ball[1] - 12.5)}" r="6.4" fill="url(#hx-ball)"/>` : ''}
      ${pin ? `<ellipse class="cup" cx="${f1(pin[0])}" cy="${f1(pin[1])}" rx="3" ry="1.1"/><path class="stick-shadow" d="M${f1(pin[0])} ${f1(pin[1])}l${f1(stick * 0.8)} ${f1(stick * 0.12)}"/><path class="stick" d="M${f1(pin[0])} ${f1(pin[1])}V${f1(pin[1] - stick)}"/>` : ''}`)}
      ${pin ? flagEl(pin[0] + 1, pin[1] - stick, Math.max(18, stick * 0.62)) : ''}`, pin)}
    ${mvBand('l-play', (pin ? Math.min(GREEN_Y, pin[1]) : GREEN_Y) - stick - 66, TEE_Y + 26, `${svg(`<g class="hx-dots">${dots.join('')}</g>${marks}`)}
      ${pin ? `<span class="hx-chip" style="left:${X(pin[0])};top:${Y(pin[1] - stick - 14)}">${esc(label)}</span>` : ''}`, pin)}`;
}

// ---------- Scoring: an honour board ----------
// Your lowest rounds here in gold leaf (silver in Dark) on a lacquered
// board, the way clubs list their champions.
const toParText = (v) => (v == null ? '' : v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);
function boardScene(data) {
  const rows = (data.board ?? []).slice(0, 5);
  const W = 330, H = 372, y0 = 186, step = 33;
  const name = String(data.name ?? 'Your course').toUpperCase();
  const club = name.length > 24 ? `${name.slice(0, 23).trim()}…` : name;
  // Gold leaf: a dark copy a little lower so the letters look cut in.
  const leaf = (txt, x, y, cls, anchor = 'start') => `<text class="hb-t ${cls} cut" x="${x}" y="${f1(y + 1.3)}" text-anchor="${anchor}">${txt}</text><text class="hb-t ${cls}" x="${x}" y="${f1(y)}" text-anchor="${anchor}" fill="url(#hb-leaf)">${txt}</text>`;
  // Each name is a strip of its own laid over the board (its baseline at y),
  // so it can go up without the board being drawn again (0.28.0).
  const row = (y, body) => `<div class="hb-row" style="top:${f1(((y - 24) / H) * 100)}%;height:${f1((34 / H) * 100)}%"><svg viewBox="0 ${f1(y - 24)} ${W} 34" aria-hidden="true" focusable="false">${body}</svg></div>`;
  const list = rows.length
    ? rows.map((r, i) => row(y0 + i * step, `${leaf(esc(`${r.date.toUpperCase()}${r.holes === 9 ? ' · 9' : ''}`), 34, y0 + i * step, 'd')}${leaf(String(r.score), 250, y0 + i * step, 's', 'end')}${leaf(toParText(r.toPar), 296, y0 + i * step, 'p', 'end')}`)).join('')
    : `${row(y0 + 24, leaf('YOUR FIRST FULL ROUND', W / 2, y0 + 24, 'd', 'middle'))}${row(y0 + 56, leaf('GOES HERE', W / 2, y0 + 56, 'd', 'middle'))}`;
  // A laurel round a little flag.
  const leaves = (side) => Array.from({ length: 5 }, (_, i) => {
    const a = (-100 - i * 26) * (Math.PI / 180);
    const x = W / 2 + side * Math.cos(a) * 26, y = 62 + Math.sin(a) * 24;
    return `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="6.4" ry="2.6" transform="rotate(${f1(side * (i * 26 + 10))} ${f1(x)} ${f1(y)})"/>`;
  }).join('');
  const grain = Array.from({ length: 9 }, (_, i) => {
    const x = 30 + i * 34 + (i % 3) * 4;
    return `M${x} 16C${x + 6} 90 ${x - 6} 190 ${x + 4} 260S${x - 2} 340 ${x + 3} 356`;
  }).join('');
  return `
    ${orb('o1', 300, 380, 300)}${orb('o2', 70, 700, 240)}${orb('o3', 560, 640, 200)}
    <i class="hb-spot" style="${at(60, 250, 480, 420)}"></i>
    <div class="ly mv l-board">
      <div class="hb" style="${at(135, 400, W, H)}">
        <svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="hb-leaf" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--leaf-1)'], [0.48, 'var(--leaf-2)'], [0.52, 'var(--leaf-3)'], [1, 'var(--leaf-2)']])}</linearGradient>
            <linearGradient id="hb-wood" x1="0" y1="0" x2="1" y2="1">${stops([[0, 'var(--hb-wood-1)'], [0.5, 'var(--hb-wood-2)'], [1, 'var(--hb-wood-3)']])}</linearGradient>
            <linearGradient id="hb-frame" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--hb-frame-1)'], [1, 'var(--hb-frame-2)']])}</linearGradient>
          </defs>
          <rect width="${W}" height="${H}" rx="10" fill="url(#hb-frame)"/>
          <rect class="hb-edge" x="1" y="1" width="${W - 2}" height="${H - 2}" rx="9.5"/>
          <rect x="13" y="13" width="${W - 26}" height="${H - 26}" rx="4" fill="url(#hb-wood)"/>
          <path class="hb-grain" d="${grain}"/>
          <rect class="hb-bevel" x="13" y="13" width="${W - 26}" height="${H - 26}" rx="4"/>
          <g class="hb-crest" fill="url(#hb-leaf)">${leaves(1)}${leaves(-1)}
            <path d="M${W / 2 - 1} 46V74h2V46Z"/><path d="M${W / 2 + 1} 46l13 4.5l-13 4.5Z"/><ellipse cx="${W / 2}" cy="75" rx="9" ry="2.4"/></g>
          ${leaf(esc(club), W / 2, 106, 'club', 'middle')}
          ${leaf('BEST ROUNDS', W / 2, 140, 'title', 'middle')}
          <g class="hb-orn" stroke="url(#hb-leaf)"><path d="M52 157H${W / 2 - 14}M${W / 2 + 14} 157H${W - 52}"/></g>
          <path class="hb-diamond" d="M${W / 2} 151l6 6l-6 6l-6 -6Z" fill="url(#hb-leaf)"/>
          <g class="hb-orn" stroke="url(#hb-leaf)"><path d="M${W / 2 - 40} ${H - 30}H${W / 2 + 40}"/></g>
        </svg>
        ${list}
        <i class="hb-gloss"></i>
        <i class="hb-star" style="left:${f1((262 / W) * 100)}%;top:${f1(((y0 - 30) / H) * 100)}%"></i>
      </div>
    </div>`;
}

// ---------- Holes: a yardage book ----------
// A top-bound yardage book: the page for your best hole, drawn from its map,
// turns over to the one for your worst as you read down to it.
function sketch(pg, id) {
  const f = pg?.frame ?? sampleHole();
  const L = f.L;
  const sy = 214 / (L + 24);
  const near = [...f.fairways.flat(), ...f.green, ...f.bunkers.flat(), ...f.line].map((p) => Math.abs(p[0]));
  const sx = Math.min(sy * 2.7, 112 / Math.max(24, ...near.filter((v) => v < 90)));
  const T = ([x, y]) => [150 + x * sx, 322 - y * sy];
  const ring = (r) => smoothPath(r.map(T), true);
  const shapes = (list, cls) => list.map((r) => `<path class="${cls}" d="${ring(r)}"/>`).join('');
  const play = [...f.line.slice(0, -1), f.pin];
  const len = lineLength(play);
  const ticks = [200, 150, 100].filter((m) => m < len - 40).map((m, k) => {
    const [x, y] = T(along(play, len - m)), side = k % 2 ? -1 : 1;
    return `<g class="yb-tick"><path d="M${f1(x - 5)} ${f1(y)}H${f1(x + 5)}"/><text x="${f1(x + side * 9)}" y="${f1(y + 4)}" text-anchor="${side > 0 ? 'start' : 'end'}">${m}</text></g>`;
  }).join('');
  const [gx, gy] = T(f.pin);
  const trees = f.trees.map(T).filter(([x, y]) => x > 24 && x < 276 && y > 98 && y < 336).map(([x, y]) => `<circle class="yb-tree" cx="${f1(x)}" cy="${f1(y)}" r="3.6"/>`).join('');
  return `<defs><clipPath id="${id}-clip"><rect x="20" y="96" width="260" height="242" rx="4"/></clipPath></defs>
    <g clip-path="url(#${id}-clip)">
      ${shapes(f.woods, 'yb-wood')}${trees}
      ${shapes(f.water, 'yb-water')}
      ${shapes(f.fairways, 'yb-fw')}
      ${shapes(f.tees, 'yb-tee')}
      ${shapes(f.bunkers, 'yb-sand')}
      <path class="yb-green" d="${ring(f.green)}"/>
      <path class="yb-line" d="M${play.map(T).map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}"/>
      <g class="yb-ticks">${ticks}</g>
      <path class="yb-pin" d="M${f1(gx)} ${f1(gy)}V${f1(gy - 16)}"/><path class="yb-flag" d="M${f1(gx)} ${f1(gy - 16)}l9 3l-9 3Z"/>
    </g>`;
}
function bookPage(pg, which) {
  const W = 300, H = 380;
  const grid = [
    ...Array.from({ length: 20 }, (_, i) => `M${12 + i * 14.5} 12V${H - 10}`),
    ...Array.from({ length: 25 }, (_, i) => `M12 ${12 + i * 14.5}H${W - 12}`),
  ].join('');
  const head = pg ? `
    <text class="yb-lab" x="22" y="36">HOLE</text>
    <text class="yb-n" x="19" y="84">${pg.n}</text>
    <text class="yb-par" x="${W - 22}" y="38" text-anchor="end">PAR ${pg.par}</text>
    ${pg.metres ? `<text class="yb-m" x="${W - 22}" y="58" text-anchor="end">${Math.round(pg.metres)} m</text>` : ''}
    <g transform="rotate(-8 ${W - 66} 80)"><g class="yb-stamp ${which}"><rect x="${W - 108}" y="68" width="84" height="24" rx="5"/><text x="${W - 66}" y="85" text-anchor="middle">${which === 'best' ? 'BEST' : 'WORST'}</text></g></g>
    ${sketch(pg, `yb-${which}`)}
    <text class="yb-note" x="26" y="${H - 22}" transform="rotate(-1.4 26 ${H - 22})">Avg ${pg.avg == null ? '–' : `${pg.avg > 0 ? '+' : pg.avg < 0 ? '−' : ''}${Math.abs(pg.avg).toFixed(1)}`}${pg.score != null ? ` · ${which === 'best' ? 'best' : 'worst'} ${pg.score}` : ''}</text>`
    : `<text class="yb-lab" x="22" y="36">NOTES</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><rect class="yb-paper" width="${W}" height="${H}" rx="6"/><path class="yb-grid" d="${grid}"/>${head}</svg>`;
}
function bookScene(data) {
  const [a, b] = data.book ?? [];
  const top = a ?? { which: 'best', n: 1, par: 4, metres: 352, avg: null, score: null, frame: null };
  const rings = Array.from({ length: 9 }, (_, i) => `<g transform="translate(${18 + i * 33} 0)"><rect class="yb-hole" x="-3.2" y="9" width="6.4" height="7" rx="3"/><path class="yb-ring" d="M-5 13C-6 2 6 -5 7 6"/></g>`).join('');
  return `
    ${orb('o1', 460, 330, 280)}${orb('o2', 90, 560, 250)}${orb('o3', 520, 760, 200)}
    <div class="ly mv l-book">
      <div class="yb" style="${at(168, 404, 264, 334)}">
        <div class="yb-stack"></div>
        <div class="yb-pg yb-under">${bookPage(b ?? null, b?.which ?? 'worst')}<i class="yb-shade"></i></div>
        <div class="yb-pg yb-top"><div class="yb-face">${bookPage(top, top.which)}</div><div class="yb-face yb-back">${bookPage(null, 'back')}</div></div>
        <svg class="yb-rings" viewBox="0 -8 300 26" aria-hidden="true" focusable="false">${rings}</svg>
      </div>
    </div>`;
}

// ---------- Highlights: the cup at golden hour ----------
// Down at the hole as the light goes gold: a putt rolls in and drops.
const CUP = { x: 318, y: 588, rx: 40, ry: 13 }, BALL_R = 14;
// The pin is drawn in two: above here behind the ball (with the turf), below
// in front of it (the ball never rolls higher than this on the board).
const STICK_SPLIT = 512;
const ROLL = { p0: [104, 530], c: [226, 540], p1: [309, 581] };
function cupScene() {
  const { x: cx, y: cy, rx, ry } = CUP;
  const G = 446;
  const ground = `M-60 ${G}C120 ${G - 6} 460 ${G - 8} 660 ${G + 2}V${AH + 260}H-60Z`;
  // The green in front of the cup, drawn again over the ball so it can drop out of sight.
  const front = `M-60 ${cy}H${cx - rx}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}H660V${AH + 260}H-60Z`;
  const R = rng(9);
  const bokeh = Array.from({ length: 11 }, (_, i) => {
    const r = 16 + R() * 46, x = R() * 600, y = 120 + R() * 330;
    return `<i class="bk b${i % 3}" style="${at(x - r, y - r, 2 * r, 2 * r)};animation-delay:${f1(-R() * 20)}s;animation-duration:${f1(16 + R() * 14)}s"></i>`;
  }).join('');
  const blades = Array.from({ length: 26 }, (_, i) => {
    const x = -20 + i * 25 + R() * 14, h = 26 + R() * 48, lean = (R() - 0.4) * 18;
    return `<path class="blade" d="M${f1(x - 2.4)} ${AH + 4}Q${f1(x + lean * 0.4)} ${f1(AH - h * 0.6)} ${f1(x + lean)} ${f1(AH - h)}Q${f1(x + lean * 0.3 + 2)} ${f1(AH - h * 0.55)} ${f1(x + 2.4)} ${AH + 4}Z"/>`;
  }).join('');
  const sparks = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + 0.3, d = 52 + (i % 3) * 16;
    const x = cx + Math.cos(a) * d * 1.25, y = cy - 26 + Math.sin(a) * d * 0.6;
    return `<i class="spk" style="${at(x - 9, y - 9, 18, 18)};animation-delay:${i * 45}ms"></i>`;
  }).join('');
  const stickTop = 206;
  return `
    ${orb('o1', 500, 250, 330)}${orb('o2', 60, 360, 220)}${orb('o3', 300, 470, 260)}
    <div class="ly cu-bokeh">${bokeh}</div>
    ${mvBand('l-turf', stickTop - 14, AH + 266, `${svg(`
      <defs>
        <linearGradient id="cu-stick" x1="0" x2="1" y1="0" y2="0">${stops([[0, '#b9c2bc'], [0.45, '#ffffff'], [1, '#9aa49d']])}</linearGradient>
        ${vgrad('cu-g', G, AH, [[0, 'var(--cu-g1)'], [0.3, 'var(--cu-g2)'], [1, 'var(--cu-g3)']])}
        ${vgrad('cu-haze', G - 4, G + 90, [[0, 'var(--cu-haze)', 0.95], [1, 'var(--cu-haze)', 0]])}
        ${vgrad('cu-tg', G - 124, G + 6, [[0, 'var(--cu-tree)', 0], [0.45, 'var(--cu-tree)', 0.55], [1, 'var(--cu-tree)', 0.8]])}
        <radialGradient id="cu-hole" cx=".5" cy=".18" r=".9">${stops([[0, 'var(--cu-wall)'], [0.55, '#0b0f0c'], [1, '#000']])}</radialGradient>
      </defs>
      <path class="cu-trees" d="M-60 ${G + 6}C-10 ${G - 70} 40 ${G - 92} 96 ${G - 78}S170 ${G - 118} 236 ${G - 96}S330 ${G - 74} 390 ${G - 104}S500 ${G - 120} 560 ${G - 86}S640 ${G - 70} 660 ${G - 76}V${G + 6}Z" fill="url(#cu-tg)"/>
      <path d="${ground}" fill="url(#cu-g)"/>
      <rect x="-60" y="${G - 8}" width="720" height="100" fill="url(#cu-haze)"/>
      <path class="cu-sh-stick" d="M${cx + 2} ${cy}L${cx - 250} ${cy + 112}L${cx - 238} ${cy + 118}Z"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#cu-hole)"/>
      <path class="cu-liner" d="M${cx - rx + 3} ${cy - 1}A${rx - 3} ${ry - 3} 0 0 1 ${cx + rx - 3} ${cy - 1}"/>
      <rect x="${cx - 3.5}" y="${stickTop}" width="7" height="${STICK_SPLIT + 8 - stickTop}" rx="3" fill="url(#cu-stick)"/>`)}
      ${flagEl(cx + 3, stickTop + 2, 70)}`)}
    <div class="ly mv l-ballw"><i class="cu-bsh" style="${at(0, 0, 40, 12)}"></i><i class="cu-ball" style="${at(0, 0, BALL_R * 2, BALL_R * 2)}"></i></div>
    ${mvBand('l-front', STICK_SPLIT - 6, AH + 266, svg(`
      <path d="${front}" fill="url(#cu-g)"/>
      <path class="cu-lip" d="M${cx - rx} ${cy}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}"/>
      <rect x="${cx - 3.5}" y="${STICK_SPLIT}" width="7" height="${cy - STICK_SPLIT + 4}" rx="3" fill="url(#cu-stick)"/>
      <g class="blades">${blades}</g>`))}
    <div class="ly cu-sparks">${sparks}</div>`;
}

// ---------- More stats: dusk at the clubhouse ----------
// The sun goes down behind the clubhouse as you read on; its windows light
// one by one and the stars come out over the last green.
function duskScene() {
  const H0 = 604;
  const R = rng(21);
  // The clubhouse: a main block with a hipped roof, a veranda, a wing and a
  // small tower with a flagpole.
  const house = `
    <path class="dk-house" d="M150 ${H0}V536L166 516H314L330 536V${H0}Z"/>
    <path class="dk-house" d="M138 538L174 500H306L342 538Z"/>
    <path class="dk-house" d="M322 ${H0}V556L334 546H382L392 556V${H0}Z"/>
    <path class="dk-house" d="M226 504V470H254V504Z"/><path class="dk-house" d="M220 472L240 452L260 472Z"/>
    <path class="dk-pole" d="M240 452V404"/>
    <path class="dk-house" d="M140 574H340V580H140Z"/>
    ${[148, 186, 224, 262, 300, 334].map((x) => `<rect class="dk-house" x="${x}" y="578" width="3" height="${H0 - 578}"/>`).join('')}`;
  const wins = [
    ...[166, 196, 226, 256, 286].map((x) => [x, 544, 16, 14]),
    ...[160, 194, 228, 262, 296].map((x) => [x, 584, 22, 18]),
    [338, 566, 14, 14], [362, 566, 14, 14], [234, 478, 12, 14],
  ].map(([x, y, w, h], i) => `<rect class="dk-win" data-o="${(0.18 + R() * 0.3).toFixed(3)}" x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5"/>`).join('');
  const lamps = [[392, 628], [424, 646], [458, 666]].map(([x, y], i) => `<path class="dk-post" d="M${x} ${y}V${y - 24}"/><circle class="dk-lamp" data-o="${(0.22 + i * 0.07).toFixed(2)}" cx="${x}" cy="${y - 26}" r="3.4"/>`).join('');
  const flies = Array.from({ length: 9 }, (_, i) => `<i class="ffly" style="${at(60 + R() * 480, 560 + R() * 200, 6, 6)};animation-delay:${f1(-R() * 9)}s;animation-duration:${f1(7 + R() * 6)}s"></i>`).join('');
  // The sky stays put while the clubhouse and its land ride up with the page,
  // so the sky layer carries on down to the foot of the screen (glow, then
  // ground) to show behind them as they come up; the land runs on past the
  // foot so it never lifts clear of it.
  return `
    <div class="ly">${svg(`
      <defs>
        ${vgrad('dk-sky', 0, H0, [[0, 'var(--dk-sky-1)'], [0.45, 'var(--dk-sky-2)'], [0.78, 'var(--dk-sky-3)'], [1, 'var(--dk-sky-4)']])}
        ${vgrad('dk-below', H0 + 20, AH, [[0, 'var(--dk-sky-4)'], [0.4, 'var(--dk-land-1)'], [1, 'var(--dk-land-2)']])}
      </defs>
      <rect x="-60" y="-10" width="720" height="${H0 + 40}" fill="url(#dk-sky)"/>
      <rect x="-60" y="${H0 + 20}" width="720" height="${AH - H0 + 240}" fill="url(#dk-below)"/>`)}</div>
    <i class="dk-night"></i>
    <i class="dk-stars"></i>
    <div class="ly mv l-sky"><i class="dk-sun" style="${at(400, 440, 130, 130)}"></i></div>
    <i class="dk-glow" style="${at(90, 420, 110, 260 / 3)}"></i>
    ${mvBand('l-house', 396, AH + 266, `${svg(`
      ${treeLine(H0 - 2, 22, 8).replaceAll('class="trees', 'class="dk-trees')}
      <path class="dk-hill" d="M-60 ${H0 + 4}C80 ${H0 - 10} 200 ${H0 - 8} 300 ${H0 - 2}S520 ${H0 + 8} 660 ${H0 - 6}V${AH + 260}H-60Z"/>
      ${house}${wins}`)}
      ${flagEl(241, 405, 26)}`)}
    ${mvBand('l-land', H0 - 10, AH + 266, `${svg(`
      <defs>${vgrad('dk-land', H0, AH, [[0, 'var(--dk-land-1)'], [1, 'var(--dk-land-2)']])}</defs>
      <path d="M-60 ${H0 + 30}C120 ${H0 + 18} 380 ${H0 + 26} 660 ${H0 + 14}V${AH + 260}H-60Z" fill="url(#dk-land)"/>
      <path class="dk-path" d="M300 ${H0 + 26}C340 ${H0 + 60} 420 ${H0 + 70} 470 ${AH + 10}"/>
      <ellipse class="dk-green" cx="452" cy="708" rx="118" ry="28"/>
      <path class="dk-shadow" d="M462 708L250 760L258 765Z"/>
      <ellipse class="cup" cx="462" cy="708" rx="4" ry="1.4"/>
      <path class="stick" d="M462 708V612"/>
      ${lamps}`)}
      ${flagEl(463, 612, 44)}`)}
    <div class="ly dk-flies">${flies}</div>`;
}

// ---------- the stage ----------
// data: { name, hole: holeFrame(…) or null, board: [{ date, score, toPar, holes }],
// book: [{ which, n, par, metres, avg, score, toPar, frame }] }
export function homeStageHtml(data = {}) {
  const scenes = {
    course: courseScene(data),
    scoring: boardScene(data),
    holes: bookScene(data),
    highlights: cupScene(),
    more: duskScene(),
  };
  // The opening hole drawn from OpenStreetMap carries its credit, small in
  // the corner like a map's, coming and going with the scene.
  const extra = { course: data.hole?.osm ? '<p class="hx-credit">© OpenStreetMap contributors (ODbL)</p>' : '' };
  return `${HOME_SCENE_IDS.map((id) => `<div class="scn hscn-${id}" data-scene="${id}"><div class="scn-art">${scenes[id]}</div>${extra[id] ?? ''}</div>`).join('')}
    <div class="stage-grain"></div>`;
}

// ---------- what each scene does with the scroll ----------
// Like the Stats page's scenes: update(el, fx, info) with info.p (screen
// heights since the scene came in), info.scroll, info.since (ms since the
// page opened), info.mark(name) and info.still (Reduce Motion: the finished
// picture). Returns true while it's still playing by itself. Each moment
// finishes as a guided flick stops at the section, and is paced so it takes
// at least so long however fast the page arrives (moment() in statsart.js).
const DOT = { start: 700, per: 22 };
export const HOME_SCENES = {
  course: {
    // It isn't pushed back as the honour board covers it: the flight carries on.
    sinks: false,
    update(el, fx, { scroll = 0, since = 1e9, still = false }) {
      const { put, span } = fx;
      // Down the page the view flies on towards the green; the far hills and
      // the sun move less, so it has depth. It moves from the first touch and
      // eases off as the honour board fades in (a third to two thirds of a
      // screen down; see firstFrom in homefx.js).
      const k = 1 - (1 - span(scroll, 0, 0.62)) ** 2;
      // (Slides are in px of the board's height: the layers are bands of it.)
      const by = fx.boardY ?? ((f) => `${f1(f * 100)}%`);
      const fly = `translate3d(0, ${by(k * 0.05)}, 0) scale(${(1 + 0.95 * k).toFixed(4)})`;
      put($(el, '.l-hole'), 'transform', fly);
      put($(el, '.l-play'), 'transform', fly);
      put($(el, '.l-far'), 'transform', `translate3d(0, ${by(k * 0.04)}, 0) scale(${(1 + 0.18 * k).toFixed(4)})`);
      put($(el, '.l-sun'), 'transform', `translate3d(0, ${f1(-k * 7)}%, 0)`);
      // The line of play dots in from the tee, then the yardages pop up.
      const t = still ? 1e9 : since;
      const dots = $$(el, '.hx-dot');
      dots.forEach((d, i) => put(d, 'opacity', t > DOT.start + i * DOT.per ? '1' : '0'));
      const done = DOT.start + dots.length * DOT.per;
      $$(el, '.hx-yd').forEach((g, i) => g.classList.toggle('in', t > done + 100 + i * 180));
      $(el, '.hx-chip')?.classList.toggle('in', t > 420);
      // The yardages fly past, then fade before the board comes in.
      put($(el, '.l-play'), 'opacity', (1 - span(scroll, 0.16, 0.42)).toFixed(3));
      return t < done + 900;
    },
  },
  scoring: {
    update(el, fx, info) {
      const { p } = info;
      const { put, span, mix, ease } = fx;
      put($(el, '.l-board'), 'transform', fx.parkT(p, 0.24));
      // The board swings up to face you as the section arrives, then leans
      // back a little as you read on; the light slides across its lacquer.
      const e = ease.out3(span(p, -0.55, 0.06)), k = ease.inOut3(span(p, 0.1, 1.2));
      put($(el, '.hb'), 'transform', `perspective(1100px) rotateX(${f1(mix(38, 9, e) + 8 * k)}deg) rotateZ(${f1(mix(-8, -2.5, e))}deg) scale(${(mix(0.82, 1, e) * mix(1, 0.94, k)).toFixed(4)})`);
      // The names go up one at a time, as if just lettered (at least 1.1 s
      // for them all). Each is a strip of its own, so the board isn't drawn
      // again as they move; 16 of the board's 330 across is 4.85%.
      const rows = $$(el, '.hb-row'), names = moment(info, 'rows', -0.36, -0.06, 1100);
      const gap = rows.length > 1 ? 0.56 / (rows.length - 1) : 0;
      rows.forEach((r, i) => {
        const f = ease.out3(span(names, i * gap, i * gap + 0.44));
        put(r, 'opacity', f.toFixed(3));
        put(r, 'transform', `translate3d(${f1((1 - f) * -4.85)}%, 0, 0)`);
      });
      // (A narrow strip of light, stretched to the board's height and more.)
      put($(el, '.hb-gloss'), 'transform', `translate3d(${f1(mix(-160, 330, span(p, -0.5, 1.1)))}%, 0, 0) skewX(-16deg) scaleY(18)`);
      $(el, '.hb-star')?.classList.toggle('in', names >= 1);
    },
  },
  holes: {
    update(el, fx, info) {
      const { p, still = false } = info;
      const { put, draw, span, mix, ease } = fx;
      put($(el, '.l-book'), 'transform', fx.parkT(p, 0.24));
      const e = ease.out3(span(p, -0.55, 0));
      put($(el, '.yb'), 'transform', `perspective(1300px) rotateX(${f1(mix(42, 20, e))}deg) rotateZ(${f1(mix(-12, -4, e))}deg) scale(${mix(0.84, 1, e).toFixed(4)})`);
      // The best hole's line of play draws in as the book arrives and the
      // BEST stamp lands (at least 0.7 s)…
      const top = $(el, '.yb-top'), under = $(el, '.yb-under');
      const d1 = ease.out3(moment(info, 'best', -0.34, -0.06, 700));
      draw($(top, '.yb-line'), d1);
      put($(top, '.yb-ticks'), 'opacity', span(d1, 0.6, 1).toFixed(3));
      $(top, '.yb-stamp')?.classList.toggle('in', d1 >= 1);
      // …then, once the section has stopped and you've had a moment to see
      // it, its page turns over to your worst hole (a 0.65 s wait, then a
      // 1.1 s turn), while the book is still in the open under the title.
      // The finished picture keeps the best page.
      if (!$(under, '.yb-line')) return;
      const turn = moment(info, 'turn', -0.07, -0.06, 1750);
      const flip = still ? 0 : ease.inOut3(span(turn, 0.37, 1));
      put(top, 'transform', `rotateX(${f1(178 * flip)}deg)`);
      // The turned page fades as it goes over. (On its back face: opacity on
      // the page itself would flatten it, showing the front through the back.)
      put($(top, '.yb-back'), 'opacity', (1 - span(flip, 0.72, 1)).toFixed(3));
      put($(el, '.yb-shade'), 'opacity', (Math.sin(Math.PI * flip) * 0.8 + (1 - flip) * 0.25).toFixed(3));
      const d2 = ease.out3(span(flip, 0.55, 1));
      draw($(under, '.yb-line'), d2);
      put($(under, '.yb-ticks'), 'opacity', span(d2, 0.6, 1).toFixed(3));
      $(under, '.yb-stamp')?.classList.toggle('in', d2 >= 1);
    },
  },
  highlights: {
    update(el, fx, info) {
      const { p, still = false } = info;
      const { put, span, mix, ease } = fx;
      const push = `${fx.parkT(p, 0.22)} scale(${mix(1, 1.07, ease.inOut3(span(p, -0.4, 1.2))).toFixed(4)})`;
      for (const sel of ['.l-turf', '.l-ballw', '.l-front']) put($(el, sel), 'transform', push);
      // The putt dies into the hole: it slows along its line, then drops,
      // just as the section settles (before the cards come up over the cup),
      // taking at least 1.7 s. (The finished picture has it on the lip,
      // about to drop.)
      const roll = moment(info, 'putt', -0.42, -0.06, 1700);
      const f = still ? 0.96 : 1 - (1 - span(roll, 0, 0.857)) ** 2.4;
      const drop = still ? 0 : span(roll, 0.857, 1);
      const u = 1 - f, { p0, c, p1 } = ROLL;
      const x = u * u * p0[0] + 2 * u * f * c[0] + f * f * p1[0];
      // It falls (gathering speed) until it's gone below the cup's front lip.
      const y = u * u * p0[1] + 2 * u * f * c[1] + f * f * p1[1] + drop * drop * 46;
      const sc = mix(0.7, 1, f) * mix(1, 0.9, drop);
      const D = BALL_R * 2;
      put($(el, '.cu-ball'), 'transform', `translate3d(${f1(((x - BALL_R) / D) * 100)}%, ${f1(((y - BALL_R) / D) * 100)}%, 0) scale(${sc.toFixed(3)})`);
      // Its shadow stretches away from the low sun and fades as it drops.
      put($(el, '.cu-bsh'), 'transform', `translate3d(${f1(((x - 34) / 40) * 100)}%, ${f1(((y + 6 * sc) / 12) * 100)}%, 0) scale(${sc.toFixed(3)})`);
      put($(el, '.cu-bsh'), 'opacity', (1 - drop).toFixed(3));
      $(el, '.cu-sparks')?.classList.toggle('in', drop >= 1);
    },
  },
  more: {
    update(el, fx, { p, q }) {
      const { put, span, mix, ease } = fx;
      put($(el, '.l-land'), 'transform', fx.parkT(p, 0.24));
      put($(el, '.l-house'), 'transform', fx.parkT(p, 0.18));
      put($(el, '.l-sky'), 'transform', fx.parkT(p, 0.08));
      // Sunset to night as you read down the section (q: how far through it
      // you are), so the page ends under the stars. The clubhouse lights come
      // on as it arrives, while it's still in the open above the tiles.
      const dusk = span(q, 0, 0.9);
      put($(el, '.dk-sun'), 'transform', `translate3d(0, ${f1(mix(-12, 128, ease.inOut3(dusk)))}%, 0)`);
      put($(el, '.dk-night'), 'opacity', (ease.smooth(dusk) * 0.9).toFixed(3));
      put($(el, '.dk-stars'), 'opacity', (Math.round(span(dusk, 0.3, 0.95) * 12) / 12).toFixed(3));
      put($(el, '.dk-flies'), 'opacity', span(dusk, 0.4, 0.9).toFixed(3));
      // The windows and path lights come on one by one.
      let lit = 0;
      const wins = $$(el, '.dk-win');
      for (const w of wins) { const on = dusk > Number(w.dataset.o); if (on) lit += 1; fx.attr(w, 'class', on ? 'dk-win on' : 'dk-win'); }
      for (const l of $$(el, '.dk-lamp')) fx.attr(l, 'class', dusk > Number(l.dataset.o) ? 'dk-lamp on' : 'dk-lamp');
      put($(el, '.dk-glow'), 'opacity', (wins.length ? (0.25 + 0.75 * lit / wins.length) * span(dusk, 0.1, 0.5) : 0).toFixed(3));
    },
  },
};
export { memo };
