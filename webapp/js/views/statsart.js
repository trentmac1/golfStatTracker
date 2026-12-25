// The Stats page's backgrounds (0.21.0): one scene per category, drawn in
// the theme's colours. statsfx.js fades from one to the next and calls each
// scene's update as the page scrolls.
//
//   Scoring      your latest scorecard; a pencil circles the birdies and boxes the bogeys
//   Off the tee  a tee box and a drive's tracer climbing away down the fairway
//   Approach     a green and flag, approach shots dropping in
//   Short game   a bunker shot: the sand bursts and the ball pops out to the flag
//   Putting      a green's slope lines from above, a putt breaking into the hole
//   Clubs        your clubs fanned out, each as long as its average distance
//
// Each scene is drawn on a 600 × 844 board (a phone screen with some to
// spare at the sides) kept the screen's height. Its main subject sits in the
// gap under the category's title (about y 430 to 640 on the board, once the
// scene is in): it rides up with the title, then moves slower than the page,
// so the glass tiles slide over it. Parts that never move are painted with
// the scene; parts that move are layers of their own (class mv). Things that
// move all the time (the flag, ripples, clouds, glows) are plain elements so
// the phone's compositor moves them; lines that draw in are SVG.

export const AW = 600, AH = 844;
export const SCENE_IDS = ['scoring', 'tee', 'approach', 'short', 'putting', 'clubs'];

const pc = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
export const X = (x) => pc(x, AW);
export const Y = (y) => pc(y, AH);
export const f1 = (v) => (Math.round(v * 10) / 10).toString();
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// A board-sized drawing.
export const svg = (body) => `<svg viewBox="0 0 ${AW} ${AH}" aria-hidden="true" focusable="false">${body}</svg>`;
// A soft glow (a radial gradient, not a blur): centre x, y and radius r on
// the board. It's drawn a quarter size and scaled up four times by its CSS
// (.orb), which the eye can't tell from full size in a gradient this soft.
export const orb = (cls, x, y, r) => `<i class="orb ${cls}" style="left:${X(x)};top:${Y(y)};width:${X(r / 2)};margin:${X(-r / 4)} 0 0 ${X(-r / 4)}"></i>`;
// A moving layer cropped to the band of the board between y0 and y1 (board
// units; the board runs 0 to AH, more below for ground that rides up). The
// phone keeps a layer's pixels for its whole box, so a layer that only draws
// a strip across the screen shouldn't be the whole screen. Inside, .band-in
// keeps the board's own coordinates, so what's drawn in it is unchanged.
// origin: the transform origin on the board, [x, y] in board units.
export const mvBand = (cls, y0, y1, body, origin = null, style = '') => {
  const h = y1 - y0, pc2 = (v) => `${((v / h) * 100).toFixed(3)}%`;
  const o = origin ? `transform-origin:${X(origin[0])} ${pc2(origin[1] - y0)};` : `transform-origin:50% ${pc2(AH / 2 - y0)};`;
  return `<div class="ly mv band ${cls}" style="top:${Y(y0)};height:${Y(h)};${o}${style}"><div class="band-in" style="top:${pc2(-y0)};height:${pc2(AH)}">${body}</div></div>`;
};
// Something placed on the board by its box.
export const at = (x, y, w, h) => `left:${X(x)};top:${Y(y)};width:${X(w)};height:${Y(h)}`;
// Gradient stops coloured from the theme: [offset, colour, opacity].
export const stops = (list) => list.map(([o, c, a = 1]) => `<stop offset="${o}" style="stop-color:${c};stop-opacity:${a}"/>`).join('');
export const tint = (v, pct, base = 'var(--paper)') => `color-mix(in srgb, ${v} ${pct}%, ${base})`;
// A vertical gradient between two heights on the board.
export const vgrad = (id, y1, y2, list) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}">${stops(list)}</linearGradient>`;
export const ballGrad = (id) => `<radialGradient id="${id}" cx=".36" cy=".32" r=".75">${stops([[0, '#fff'], [0.6, '#f1f3ee'], [1, '#c9cfc4']])}</radialGradient>`;
// A flag that waves (moved by the compositor), its pole's top at x, y.
export const flagEl = (x, y, w) => `<i class="flag" style="${at(x, y, w, w * 0.62)}"><svg viewBox="0 0 46 28" aria-hidden="true"><path d="M0 1C10 -1 18 5 28 3S40 2 46 4L44 23C36 21 28 25 18 24S6 21 0 23Z"/></svg></i>`;

// A smooth path through points (Catmull-Rom as cubic Béziers).
export function smoothPath(pts, closed = false) {
  if (pts.length < 2) return '';
  const n = pts.length;
  const p = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = p(i - 1), p1 = p(i), p2 = p(i + 1), p3 = p(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

// A ball's flight on screen from p0 to p1, rising h above the line between
// them. The peak comes late (k of the way along), so the fall is steeper
// than the climb, like a shot traced from behind.
export function flight(p0, p1, h, k = 0.6, n = 40) {
  const e = Math.log(0.5) / Math.log(k);
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n;
    return [p0[0] + (p1[0] - p0[0]) * s, p0[1] + (p1[1] - p0[1]) * s - h * Math.sin(Math.PI * s ** e)];
  });
}

// A small seeded random generator (mulberry32), so each scene draws the same
// every time; nearby seeds give unrelated numbers.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A hand-drawn ring round (x, y): a little more than one turn, wobbling.
// (Also the round's finish card, views/finishart.js.)
export function penCircle(x, y, r, seed) {
  const R = rng(seed), pts = [], a0 = -1.2 + R() * 0.5, turns = 1.12;
  for (let i = 0; i <= 28; i++) {
    const t = i / 28, a = a0 + t * Math.PI * 2 * turns;
    const rr = r * (1 + 0.06 * Math.sin(t * 9 + R() * 0.3) + (t - 0.5) * 0.07);
    pts.push([x + Math.cos(a) * rr * 1.08, y + Math.sin(a) * rr]);
  }
  return smoothPath(pts);
}
// A hand-drawn box round (x, y), its last side running on past the corner.
export function penBox(x, y, h, seed) {
  const R = rng(seed), j = () => (R() - 0.5) * 2.4;
  const l = x - h, r = x + h, t = y - h, b = y + h;
  return `M${f1(l + 4 + j())} ${f1(t + j())}L${f1(r + j())} ${f1(t + 1 + j())}L${f1(r + 1 + j())} ${f1(b + j())}L${f1(l + j())} ${f1(b - 1 + j())}L${f1(l - 1 + j())} ${f1(t - 3 + j())}`;
}

// Two rows of trees along the skyline at y.
export function treeLine(y, amp, seed) {
  const R = rng(seed);
  const row = (yy, a, cls) => {
    const pts = [[-30, yy + 30]];
    for (let x = -30; x <= AW + 30; x += 14 + R() * 16) pts.push([x, yy - a * (0.3 + R() * 0.7)]);
    pts.push([AW + 30, yy + 30]);
    return `<path class="${cls}" d="${smoothPath(pts)}V${yy + 40}H-30Z"/>`;
  };
  return row(y - 6, amp * 1.3, 'trees far') + row(y + 2, amp, 'trees');
}

// ---------- Scoring: the scorecard ----------
const SAMPLE_CARD = {
  course: 'Your course', date: '',
  holes: [[1, 4, 5, 2], [2, 4, 4, 2], [3, 3, 2, 1], [4, 5, 6, 2], [5, 4, 4, 2], [6, 3, 4, 2], [7, 4, 5, 3], [8, 4, 4, 2], [9, 5, 4, 1]],
};
// Where the pencil comes from and where it's put down (card units), and its
// angle while writing and once put down.
const PENCIL_OFF = { x: 720, y: 30 }, PENCIL_REST = { x: 404, y: 312 };
const PEN_WRITE = -48, PEN_DOWN = -12;

function scoringScene(card) {
  const c = card?.holes?.length ? card : SAMPLE_CARD;
  const holes = c.holes.slice(0, 9);
  // Card: 560 wide on a 600 × 300 drawing; label column, nine holes, then Out.
  const L = 20, col0 = 112, cw = 46, outX = col0 + cw * 9, R = 580;
  const rows = { title: [12, 54], head: [54, 96], par: [96, 136], score: [136, 206], putts: [206, 246], foot: [246, 288] };
  const cx = (i) => col0 + cw * i + cw / 2;
  const lines = [
    ...Object.values(rows).slice(1).map(([y]) => `M${L} ${y}H${R}`),
    ...Array.from({ length: 10 }, (_, i) => `M${col0 + cw * i} ${rows.head[0]}V${rows.putts[1]}`),
  ].join('');
  const parT = holes.reduce((a, h) => a + h[1], 0);
  const scT = holes.reduce((a, h) => a + (h[2] ?? h[1]), 0);
  const nums = holes.map(([n, par, score, putts], i) => {
    const R2 = rng(n * 7 + 3);
    const tilt = ((R2() - 0.5) * 7).toFixed(1);
    return `<text class="cd-n" x="${cx(i)}" y="${rows.head[0] + 29}">${n}</text>
      <text class="cd-par" x="${cx(i)}" y="${rows.par[0] + 27}">${par}</text>
      <text class="cd-sc" x="${cx(i)}" y="${rows.score[0] + 47}" transform="rotate(${tilt} ${cx(i)} ${rows.score[0] + 36})">${score ?? ''}</text>
      <text class="cd-pt" x="${cx(i)}" y="${rows.putts[0] + 27}">${putts ?? ''}</text>`;
  }).join('');
  // Pen marks: circles for under par, boxes for over (two for a double or worse).
  const marks = holes.map(([n, par, score], i) => {
    if (score == null || score === par) return '';
    const x = cx(i), y = rows.score[0] + 35, d = score - par;
    const cls = d < 0 ? 'under' : 'over';
    const one = d < 0 ? penCircle(x, y, 17, n * 13) : penBox(x, y, 16, n * 13);
    const two = Math.abs(d) >= 2 ? (d < 0 ? penCircle(x, y, 22, n * 17) : penBox(x, y, 21, n * 17)) : '';
    return `<path class="cd-mk ${cls}" data-i="${i}" d="${one}"/>${two ? `<path class="cd-mk ${cls}" data-i="${i}" d="${two}"/>` : ''}`;
  }).join('');
  const toPar = scT - parT;
  // A golf pencil, drawn along +x from its point at 0, 0.
  const pencilShape = 'M0 0L7 -2.4L22 -6.5H124V6.5H22L7 2.4Z';
  const rest = `translate(${PENCIL_REST.x} ${PENCIL_REST.y}) rotate(${PEN_DOWN})`;
  const front = `<svg viewBox="0 0 600 300" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="sx-card" x1="0" y1="0" x2="0" y2="1">${stops([[0, 'var(--card)', 0.97], [1, tint('var(--flag)', 8, 'var(--card)'), 0.94]])}</linearGradient>
      <linearGradient id="sx-pen" x1="0" y1="0" x2="0" y2="1">${stops([[0, tint('#fff', 30, 'var(--flag)')], [0.45, 'var(--flag)'], [1, tint('var(--ink)', 22, 'var(--flag)')]])}</linearGradient>
    </defs>
    <rect class="cd-shadow" x="${L + 8}" y="26" width="${R - L}" height="${rows.foot[1] - 6}" rx="20"/>
    <rect class="cd-body" x="${L}" y="${rows.title[0]}" width="${R - L}" height="${rows.foot[1] - rows.title[0]}" rx="18" fill="url(#sx-card)"/>
    <path class="cd-head" d="M${L} ${rows.head[0]}H${R}V${rows.head[1]}H${L}Z"/>
    <text class="cd-club" x="${L + 22}" y="${rows.title[0] + 28}">${esc(String(c.course ?? '').toUpperCase())}</text>
    <text class="cd-date" x="${R - 22}" y="${rows.title[0] + 28}">${esc(String(c.date ?? '').toUpperCase())}</text>
    <path class="cd-grid" d="${lines}"/>
    <text class="cd-lab hd" x="${L + 18}" y="${rows.head[0] + 27}">HOLE</text>
    <text class="cd-lab" x="${L + 18}" y="${rows.par[0] + 26}">PAR</text>
    <text class="cd-lab" x="${L + 18}" y="${rows.score[0] + 40}">SCORE</text>
    <text class="cd-lab" x="${L + 18}" y="${rows.putts[0] + 26}">PUTTS</text>
    <text class="cd-n" x="${(outX + R) / 2}" y="${rows.head[0] + 29}">OUT</text>
    <text class="cd-par" x="${(outX + R) / 2}" y="${rows.par[0] + 27}">${parT}</text>
    <text class="cd-sc tot" x="${(outX + R) / 2}" y="${rows.score[0] + 47}">${scT}</text>
    <text class="cd-pt" x="${(outX + R) / 2}" y="${rows.putts[0] + 27}">${toPar > 0 ? `+${toPar}` : toPar === 0 ? 'E' : `−${-toPar}`}</text>
    ${nums}
    <g class="cd-marks">${marks}</g>
    <path class="cd-mk tot" d="M${outX + 8} ${rows.score[0] + 58}q 18 -3 ${R - outX - 18} -1M${outX + 12} ${rows.score[0] + 64}q 16 -2 ${R - outX - 26} 0"/>
    <path class="cd-sig" d="M${L + 22} ${rows.foot[0] + 26}H${L + 210}M${R - 210} ${rows.foot[0] + 26}H${R - 22}"/>
    <text class="cd-lab sm" x="${L + 22}" y="${rows.foot[0] + 38}">PLAYER</text>
    <text class="cd-lab sm" x="${R - 210}" y="${rows.foot[0] + 38}">MARKER</text>
    <g class="cd-pencil-sh" transform="${rest}"><path d="${pencilShape}"/></g>
    <g class="cd-pencil" transform="${rest}">
      <path class="pc-wood" d="M6 -2.1L22 -6.5V6.5L6 2.1Z"/>
      <path class="pc-lead" d="M0 0L7 -2.4V2.4Z"/>
      <rect x="22" y="-6.5" width="98" height="13" rx="1" fill="url(#sx-pen)"/>
      <path class="pc-facet" d="M22 -2.2H120M22 2.2H120"/>
      <rect class="pc-end" x="119" y="-6.5" width="5" height="13" rx="1.4"/>
    </g>
  </svg>`;
  const back = `<svg viewBox="0 0 600 300" aria-hidden="true" focusable="false">
    <rect class="cd-body back" x="${L}" y="12" width="${R - L}" height="276" rx="18"/>
    <path class="cd-head back" d="M${L} 54H${R}V96H${L}Z"/>
    <path class="cd-grid" d="${lines}"/>
  </svg>`;
  return `
    ${orb('o1', 470, 170, 300)}${orb('o2', 80, 690, 270)}${orb('o3', 560, 620, 200)}
    <div class="pane mv l-card2" style="${at(150, 410, 600, 300)}">${back}</div>
    <div class="pane mv l-card" style="${at(0, 320, 600, 300)}">${front}</div>`;
}

// Where each zoom centres on the board: the drive's landing, the pin.
const ZOOM = { tee: [403.8, 439.7], approach: [348, 540.2] };

// ---------- Off the tee: the tee box and a tracer ----------
function teeScene(drive) {
  const H = 430; // the horizon
  const ball = [300, 572], land = [404, 440];
  const path = smoothPath(flight([ball[0], ball[1] - 5], land, 396, 0.6));
  // The fairway runs from the tee to the horizon, bending right; mowing stripes thin towards the horizon.
  const fw = `M396 ${H}C390 466 340 510 60 562L540 562C470 512 432 470 418 ${H}Z`;
  const stripes = Array.from({ length: 12 }, (_, k) => {
    const y0 = H + (562 - H) * (k / 12) ** 2, y1 = H + (562 - H) * ((k + 1) / 12) ** 2;
    return k % 2 ? `<rect class="fw-stripe" x="-60" y="${f1(y0)}" width="${AW + 120}" height="${f1(y1 - y0)}"/>` : '';
  }).join('');
  const box = 'M175 540L425 540L510 612L90 612Z';
  const label = drive ? `${Math.round(drive)} m` : '';
  return `
    <div class="ly">${svg(`
      <defs>
        ${vgrad('tx-sky', -200, H + 30, [[0, tint('var(--blue)', 40)], [0.45, tint('var(--blue)', 20)], [0.82, tint('var(--flag)', 24)], [1, 'var(--paper)']])}
        <radialGradient id="tx-sun">${stops([[0, tint('var(--flag)', 75), 0.95], [0.35, tint('var(--flag)', 40), 0.5], [1, 'var(--paper)', 0]])}</radialGradient>
      </defs>
      <rect x="-60" y="-200" width="${AW + 120}" height="${AH + 400}" fill="url(#tx-sky)"/>
      <circle cx="452" cy="${H - 8}" r="176" fill="url(#tx-sun)"/>`)}</div>
    <i class="cloud c1" style="${at(60, 120, 280, 74)}"></i><i class="cloud c2" style="${at(340, 214, 230, 58)}"></i><i class="cloud c3" style="${at(-40, 300, 220, 50)}"></i>
    ${mvBand('l-land', 388, 1280, svg(`
      <defs>
        ${vgrad('tx-ground', H, 900, [[0, tint('var(--turf)', 30)], [1, tint('var(--turf)', 50)]])}
        ${vgrad('tx-fw', H, 562, [[0, tint('var(--turf)', 40)], [1, tint('var(--turf)', 64)]])}
        ${vgrad('tx-haze', H - 34, H + 22, [[0, 'var(--paper)', 0], [0.55, 'var(--paper)', 0.6], [1, 'var(--paper)', 0]])}
        ${vgrad('tx-box', 540, 612, [[0, tint('var(--turf)', 50)], [1, tint('var(--turf)', 70)]])}
        <radialGradient id="tx-mk" cx=".35" cy=".3" r=".8">${stops([[0, tint('var(--flag)', 30, '#fff')], [0.55, 'var(--flag)'], [1, tint('var(--flag)', 70, '#000')]])}</radialGradient>
        ${ballGrad('tx-ball')}
        <clipPath id="tx-fwclip"><path d="${fw}"/></clipPath>
        <clipPath id="tx-boxclip"><path d="${box}"/></clipPath>
      </defs>
      ${treeLine(H, 22, 11)}
      <rect x="-60" y="${H}" width="${AW + 120}" height="${AH}" fill="url(#tx-ground)"/>
      <path d="${fw}" fill="url(#tx-fw)"/>
      <g clip-path="url(#tx-fwclip)">${stripes}</g>
      <ellipse class="far-green" cx="410" cy="${H + 3}" rx="14" ry="3.2"/>
      <path class="stick thin" d="M412 ${H + 3}V${H - 15}"/><path class="far-flag" d="M412 ${H - 15}l8 2.6l-8 2.6Z"/>
      <rect x="-60" y="${H - 34}" width="${AW + 120}" height="56" fill="url(#tx-haze)"/>
      <path class="tee-edge" d="M90 612L510 612L522 628L78 628Z"/>
      <path d="${box}" fill="url(#tx-box)"/>
      <g clip-path="url(#tx-boxclip)">${[0, 1, 2, 3, 4].map((k) => `<path class="tee-stripe" d="M${175 + k * 62.5} 540L${90 + k * 105} 612"/>`).join('')}</g>
      <path class="tee-cut" d="M175 540L425 540"/>
      <ellipse class="shade" cx="212" cy="559" rx="10" ry="2.6"/><circle cx="210" cy="552" r="6.5" fill="url(#tx-mk)"/>
      <ellipse class="shade" cx="392" cy="559" rx="10" ry="2.6"/><circle cx="390" cy="552" r="6.5" fill="url(#tx-mk)"/>
      <ellipse class="shade" cx="304" cy="593" rx="12" ry="3.2"/>
      <path class="peg" d="M296.5 580H303.5L301.8 592H298.2Z"/>
      <circle class="tee-ball" cx="${ball[0]}" cy="${ball[1]}" r="8.5" fill="url(#tx-ball)"/>`), ZOOM.tee)}
    ${mvBand('l-trace', 78, 592, svg(`
      <defs>${vgrad('tx-tr', ball[1], 110, [[0, 'var(--flag)'], [0.6, tint('var(--flag)', 55, '#fff')], [1, '#fff']])}</defs>
      <path class="tr-glow w" d="${path}"/>
      <path class="tr-glow" d="${path}"/>
      <path class="tr-core" d="${path}" stroke="url(#tx-tr)"/>
      <g class="tr-ball"><circle r="7" class="tr-halo"/><circle r="3.4" class="tr-dot"/></g>
      <g class="tr-land" transform="translate(${land[0]} ${land[1]})">
        <ellipse class="tr-ring" rx="18" ry="4.5"/>
        ${label ? `<text class="tr-lab" x="26" y="9">${label}</text>` : ''}
      </g>`), ZOOM.tee)}`;
}

// ---------- Approach: the green and approach shots ----------
const PIN = [348, 540];
function approachScene() {
  const [px, py] = PIN;
  const G = [330, 548]; // the green's middle
  const lands = [[318, 549], [366, 538], [294, 566]];
  const arcs = [
    flight([120, 900], lands[0], 449, 0.62),
    flight([236, 924], lands[1], 491, 0.6),
    flight([440, 920], lands[2], 428, 0.6),
  ].map((pts) => smoothPath(pts));
  const fairway = 'M206 590C150 660 60 760 -60 900L620 900C570 780 504 660 470 590Z';
  return `
    <div class="ly">${svg(`
      <defs>${vgrad('ax-sky', -200, 470, [[0, tint('var(--better)', 26)], [0.55, tint('var(--flag)', 16)], [1, 'var(--paper)']])}</defs>
      <rect x="-60" y="-200" width="${AW + 120}" height="${AH + 400}" fill="url(#ax-sky)"/>`)}</div>
    ${orb('o1', 400, 300, 300)}${orb('o2', 120, 160, 220)}${orb('o3', 520, 720, 240)}
    ${mvBand('l-green', 410, 1310, `
      ${svg(`
        <defs>
          ${vgrad('ax-ground', 458, 900, [[0, tint('var(--turf)', 26)], [1, tint('var(--turf)', 46)]])}
          <radialGradient id="ax-green" cx=".5" cy=".42" r=".62">${stops([[0, tint('var(--better)', 50)], [1, tint('var(--turf)', 56)]])}</radialGradient>
          ${vgrad('ax-sand', 500, 630, [[0, 'var(--scn-sand-hi)'], [1, 'var(--scn-sand)']])}
          <clipPath id="ax-gclip"><ellipse cx="${G[0]}" cy="${G[1]}" rx="160" ry="48"/></clipPath>
          <clipPath id="ax-fclip"><path d="${fairway}"/></clipPath>
        </defs>
        ${treeLine(452, 20, 21)}
        <rect x="-60" y="458" width="${AW + 120}" height="${AH}" fill="url(#ax-ground)"/>
        <path class="fw" d="${fairway}"/>
        <g clip-path="url(#ax-fclip)">${Array.from({ length: 6 }, (_, k) => `<rect class="fw-band" x="-60" y="${612 + k * 54}" width="${AW + 120}" height="${20 + k * 5}"/>`).join('')}</g>
        <ellipse class="ring r2" cx="${px}" cy="${py}" rx="252" ry="80"/>
        <ellipse class="ring r1" cx="${px}" cy="${py}" rx="210" ry="66"/>
        <ellipse class="fringe" cx="${G[0]}" cy="${G[1] + 2}" rx="172" ry="54"/>
        <ellipse cx="${G[0]}" cy="${G[1]}" rx="160" ry="48" fill="url(#ax-green)"/>
        <g clip-path="url(#ax-gclip)">${Array.from({ length: 9 }, (_, k) => `<path class="g-stripe" d="M${150 + k * 46} 490L${104 + k * 46} 610"/>`).join('')}</g>
        <path class="bunker" d="M150 600C166 584 230 586 252 594C270 602 262 620 236 624C206 628 178 622 162 616C148 610 144 606 150 600Z" fill="url(#ax-sand)"/>
        <path class="bunker-lip" d="M150 600C166 584 230 586 252 594"/>
        <path class="bunker" d="M440 506C454 496 504 498 514 508C522 518 500 524 474 522C452 520 432 514 440 506Z" fill="url(#ax-sand)"/>
        <path class="bunker-lip" d="M440 506C454 496 504 498 514 508"/>
        <ellipse class="cup" cx="${px}" cy="${py}" rx="6" ry="2.3"/>
        <path class="stick-shadow" d="M${px} ${py}L${px + 50} ${py + 13}"/>
        <path class="stick" d="M${px} ${py}V${py - 96}"/>`)}
      ${flagEl(px + 1, py - 96, 40)}
      ${[0, 1, 2].map((k) => `<i class="ripple d${k}" style="${at(px - 56, py - 20, 112, 40)}"></i>`).join('')}`, ZOOM.approach)}
    ${mvBand('l-arcs', 182, 938, svg(`
        ${arcs.map((d, k) => `<path class="ap-glow" data-k="${k}" d="${d}"/><path class="ap" data-k="${k}" d="${d}"/>`).join('')}
        ${arcs.map((d, k) => `<g class="ap-ball" data-k="${k}"><circle r="5.5" class="ap-halo"/><circle r="2.8" class="ap-dot"/></g>`).join('')}
        ${lands.map(([x, y], k) => `<g class="ap-land" data-k="${k}" transform="translate(${x} ${y})"><ellipse rx="10" ry="3.4"/></g>`).join('')}`), ZOOM.approach)}`;
}

// ---------- Short game: a bunker shot ----------
const BALL = [236, 582];
const SPRAY = (() => {
  const R = rng(42);
  return Array.from({ length: 54 }, () => {
    const a = -Math.PI / 2 + (R() - 0.5) * 2.2; // a cone pointing up
    const v = 0.35 + R() * 0.65;
    return { a, v, r: 1.2 + R() * 2.8, s: R() };
  });
})();
function shortScene() {
  const [bx, by] = BALL;
  const pin = [404, 478], drop = [388, 483];
  const arc = smoothPath(flight([bx, by - 6], drop, 128, 0.55));
  const lip = 'M-60 526C40 506 140 494 240 492C340 490 440 500 540 518C600 528 640 538 660 544L660 606L-60 606Z';
  const edge = 'M-60 552C40 532 130 518 240 516C340 514 430 524 530 542C590 552 640 562 660 568';
  const rake = Array.from({ length: 11 }, (_, k) => {
    const y = 566 + k * 30;
    return `<path class="rake" d="M-40 ${y + 10}C120 ${y - 16} 300 ${y - 20} 640 ${y + 12}"/>`;
  }).join('');
  return `
    <div class="ly">${svg(`
      <defs>${vgrad('bx-sky', -200, 460, [[0, tint('var(--flag)', 26)], [0.62, tint('var(--scn-sand)', 44)], [1, 'var(--paper)']])}</defs>
      <rect x="-60" y="-200" width="${AW + 120}" height="${AH + 400}" fill="url(#bx-sky)"/>`)}</div>
    ${orb('o1', 470, 220, 260)}${orb('o2', 120, 380, 240)}${orb('o3', 300, 760, 300)}
    ${mvBand('l-bunker', 384, 906, `
      ${svg(`
        <defs>
          ${vgrad('bx-ground', 428, 606, [[0, tint('var(--turf)', 26)], [1, tint('var(--turf)', 42)]])}
          <radialGradient id="bx-green" cx=".5" cy=".45" r=".6">${stops([[0, tint('var(--better)', 48)], [1, tint('var(--turf)', 54)]])}</radialGradient>
          ${vgrad('bx-sand', 516, 900, [[0, 'var(--scn-sand-hi)'], [0.25, 'var(--scn-sand)'], [1, 'var(--scn-sand-lo)']])}
          ${vgrad('bx-lip', 492, 566, [[0, tint('var(--turf)', 60)], [1, tint('var(--turf)', 76, 'var(--ink)')]])}
        </defs>
        ${treeLine(422, 18, 9)}
        <rect x="-60" y="428" width="${AW + 120}" height="200" fill="url(#bx-ground)"/>
        <ellipse class="fringe" cx="380" cy="484" rx="150" ry="32"/>
        <ellipse cx="380" cy="482" rx="138" ry="28" fill="url(#bx-green)"/>
        <ellipse class="cup" cx="${pin[0]}" cy="${pin[1]}" rx="4.5" ry="1.8"/>
        <path class="stick" d="M${pin[0]} ${pin[1]}V${pin[1] - 62}"/>
        <path d="${lip}" fill="url(#bx-lip)"/>
        <path d="${edge}L660 900L-60 900Z" fill="url(#bx-sand)"/>
        <path class="face" d="${edge}"/>
        ${rake}
        <ellipse class="shade" cx="${bx + 4}" cy="${by + 9}" rx="16" ry="4"/>`)}
      ${flagEl(pin[0] + 1, pin[1] - 62, 30)}
      ${[[150, 606], [430, 580], [210, 726], [500, 666], [80, 566], [360, 766]].map(([x, y], k) => `<i class="glint d${k % 3}" style="${at(x, y, 8, 8)}"></i>`).join('')}`)}
    ${mvBand('l-spray', 384, 632, svg(`
        <defs>${ballGrad('bx-ball')}</defs>
        <path class="sp-glow" d="${arc}"/>
        <path class="sp-arc" d="${arc}"/>
        <path class="sp-roll" d="M${drop[0]} ${drop[1]}L${pin[0] - 3} ${pin[1] + 0.8}"/>
        <g class="sp-sand">${SPRAY.map((p, k) => `<circle data-k="${k}" r="${f1(p.r)}" cx="${bx}" cy="${by}"/>`).join('')}</g>
        <g class="sp-ball"><circle r="9" fill="url(#bx-ball)"/></g>`))}`;
}

// ---------- Putting: a green from above and a breaking putt ----------
// Slope lines round a high point (off the top left), wobbling a little.
export function contours(cx, cy, n, step, seed) {
  const R = rng(seed), out = [];
  const ph = Array.from({ length: 4 }, () => R() * Math.PI * 2);
  for (let k = 0; k < n; k++) {
    const r0 = 60 + k * step, pts = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const w = 1 + 0.09 * Math.sin(3 * a + ph[0] + k * 0.22) + 0.05 * Math.sin(5 * a + ph[1] - k * 0.17) + 0.03 * Math.sin(2 * a + ph[2]);
      pts.push([cx + Math.cos(a) * r0 * w * 1.1, cy + Math.sin(a) * r0 * w]);
    }
    out.push(smoothPath(pts, true));
  }
  return out;
}
const CUP = [420, 462];
function puttScene() {
  const [hx, hy] = CUP;
  const ball = [200, 626];
  const lines = contours(70, 80, 16, 58, 5);
  const roll = `M${ball[0]} ${ball[1]}C176 520 310 430 ${hx} ${hy}`;
  // Arrows down the slope (away from the high point).
  const arrows = [[230, 300], [500, 330], [150, 520], [470, 640], [300, 760], [560, 170]].map(([x, y]) => {
    const a = Math.atan2(y - 80, x - 70);
    const dx = Math.cos(a), dy = Math.sin(a);
    return `<path class="slope-ar" d="M${f1(x - dx * 12 - dy * 6)} ${f1(y - dy * 12 + dx * 6)}L${f1(x)} ${f1(y)}L${f1(x - dx * 12 + dy * 6)} ${f1(y - dy * 12 - dx * 6)}"/>`;
  }).join('');
  // The green carries on well above the board (0.28.0): the layer rides in
  // from below as the scene comes in, and its top edge would otherwise show.
  // (The green's gradient keeps to the board, as it was.)
  return `
    ${mvBand('l-contours', -420, 930, svg(`
      <defs><linearGradient id="px-green" gradientUnits="userSpaceOnUse" gradientTransform="matrix(${AW + 160} 0 0 ${AH + 160} -80 -80)" x1="0" y1="0" x2="1" y2="1">${stops([[0, tint('var(--better)', 36)], [0.55, tint('var(--turf)', 42)], [1, tint('var(--turf-deep)', 42)]])}</linearGradient></defs>
      <rect x="-80" y="-420" width="${AW + 160}" height="${AH + 500}" fill="url(#px-green)"/>
      ${Array.from({ length: 10 }, (_, k) => `<path class="mow" d="M${-422 + k * 130} -420L${60 + k * 130} 924"/>`).join('')}
      ${lines.map((d, k) => `<path class="ct${k % 4 === 3 ? ' major' : ''}" d="${d}"/>`).join('')}
      ${arrows}`))}
    ${orb('o1', 330, 300, 240)}${orb('o2', 100, 720, 260)}
    ${mvBand('l-putt', 398, 652, svg(`
      <defs>
        ${ballGrad('px-ball')}
        <radialGradient id="px-cup" cx=".5" cy=".42" r=".6">${stops([[0, tint('var(--ink)', 92, '#000')], [0.8, tint('var(--ink)', 80, '#000')], [1, tint('var(--turf-deep)', 50, '#000')]])}</radialGradient>
      </defs>
      <path class="stick-shadow" d="M${hx} ${hy}L${hx + 56} ${hy + 140}"/>
      <path class="flag-shadow" d="M${hx + 56} ${hy + 140}l26 -6 l-14 -16Z"/>
      <circle class="cup-lip" cx="${hx}" cy="${hy}" r="16"/>
      <circle cx="${hx}" cy="${hy}" r="13" fill="url(#px-cup)"/>
      <path class="aim" d="M${ball[0]} ${ball[1]}L316 420"/>
      <path class="pt-glow" d="${roll}"/>
      <path class="pt-core" d="${roll}"/>
      <circle class="pt-drop" cx="${hx}" cy="${hy}" r="13"/>
      <g class="pt-ball"><ellipse class="pt-shade" cx="2.5" cy="3.5" rx="9" ry="6.5"/><circle r="9.5" fill="url(#px-ball)"/></g>`))}`;
}

// ---------- Clubs: the bag fanned out to its distances ----------
const PIVOT = [300, 960];
export const reach = (m) => 270 + m; // board units from the pivot for a distance in metres
const SAMPLE_CLUBS = [['Dr', 215], ['3W', 195], ['5i', 158], ['7i', 140], ['9i', 115], ['PW', 102], ['SW', 72]];
// Up to nine clubs spread across the bag, longest first.
export function fanClubs(clubs) {
  const list = (clubs?.length ? clubs : SAMPLE_CLUBS).filter(([, d]) => d > 0).sort((a, b) => b[1] - a[1]);
  if (list.length <= 9) return list;
  return Array.from({ length: 9 }, (_, i) => list[Math.round((i * (list.length - 1)) / 8)]);
}
// The fan's angle for the club ranked r (0 the longest): the longest in the
// middle, then out to either side, so the heads make a dome.
export function fanAngle(r, n) {
  const step = n > 1 ? Math.min(8, 56 / (n - 1)) : 0;
  return r === 0 ? 0 : (r % 2 ? 1 : -1) * Math.ceil(r / 2) * step;
}
function clubHead(name) {
  if (/^(Dr|\d+W)$/.test(name)) return '<path class="hd wood" d="M24 26C18 10 34 0 48 4C58 7 58 20 50 26C42 31 30 31 24 26Z"/><path class="hd-face" d="M26 25C34 29 44 28 50 25"/>';
  if (/H$/.test(name)) return '<path class="hd wood" d="M26 24C22 12 34 4 46 7C54 10 53 21 46 25C40 28 31 28 26 24Z"/>';
  return '<path class="hd iron" d="M27 28L29 6C35 2 50 4 54 10C56 16 50 24 42 27Z"/><path class="hd-groove" d="M33 12L49 13M32 17L48 18M32 22L45 23"/>';
}
function clubsScene(clubs) {
  const [cx, cy] = PIVOT;
  const fan = fanClubs(clubs);
  const n = fan.length;
  const arcs = [50, 100, 150, 200, 250].map((m) => {
    const r = reach(m), a = 0.72; // radians either side of straight up
    const x0 = cx - Math.sin(a) * r, y0 = cy - Math.cos(a) * r, x1 = cx + Math.sin(a) * r;
    return `<path class="dist" d="M${f1(x0)} ${f1(y0)}A${r} ${r} 0 0 1 ${f1(x1)} ${f1(y0)}"/>`;
  }).join('');
  const spokes = Array.from({ length: 11 }, (_, k) => {
    const a = -0.7 + (k * 1.4) / 10;
    return `<path class="spoke" d="M${cx} ${cy}L${f1(cx + Math.sin(a) * 760)} ${f1(cy - Math.cos(a) * 760)}"/>`;
  }).join('');
  const sticks = fan.map(([name, m], r) => {
    const len = reach(m), hgt = len + 52;
    return `<div class="club" data-a="${fanAngle(r, n).toFixed(1)}" data-r="${r}" style="${at(cx - 40, cy - hgt, 80, hgt)}">
      <svg viewBox="0 0 80 ${hgt}" aria-hidden="true" focusable="false">
        <path class="grip" d="M40 ${hgt}V${hgt - 96}"/>
        <path class="shaft" d="M40 ${hgt - 94}V56"/>
        <g transform="translate(-14 26) scale(1.35)">${clubHead(name)}</g>
        <text class="club-t" x="40" y="12">${esc(name)}</text>
        <text class="club-d" x="40" y="27">${Math.round(m)}</text>
      </svg></div>`;
  }).join('');
  return `
    ${orb('o1', 300, 330, 330)}${orb('o2', 40, 560, 240)}${orb('o3', 560, 700, 240)}
    ${mvBand('l-arcs', 188, 1062, svg(`<g class="spokes">${spokes}</g>${arcs}<circle class="pivot" cx="${cx}" cy="${cy}" r="90"/>`), [300, 962.16])}
    <div class="ly mv l-fan">${sticks}</div>`;
}

// ---------- the stage ----------
// One scene's drawing. The round's finish (0.29.0) stands one behind its
// "What to practise", the one for the part of the game it picks.
export function sceneArt(id, data = {}) {
  switch (id) {
    case 'scoring': return scoringScene(data.card);
    case 'tee': return teeScene(data.drive);
    case 'approach': return approachScene();
    case 'short': return shortScene();
    case 'putting': return puttScene();
    case 'clubs': return clubsScene(data.clubs);
    default: return '';
  }
}
// data: { card: { course, date, holes: [[n, par, score, putts]] }, drive, clubs: [[name, metres]] }
export function stageHtml(data = {}) {
  return `${SCENE_IDS.map((id) => `<div class="scn scn-${id}" data-scene="${id}"><div class="scn-art">${sceneArt(id, data)}</div></div>`).join('')}
    <div class="stage-grain"></div>`;
}

// ---------- what each scene does with the scroll ----------
// update(el, fx, info): fx holds statsfx's helpers; info.p is how far the page
// has scrolled since the scene came in, in screen heights (negative while it
// is still coming in); info.scroll is the page's scroll in screen heights;
// info.intro runs 0 to 1 as the page opens; info.since is the time since it
// opened (ms); info.still means Reduce Motion is on: draw the finished picture.
// update returns true while the scene is still playing by itself (the
// scorecard's pencil), so the page keeps drawing frames until it's done.
// Guided scroll (0.28.0): a flick stops with the section's title a third of
// the way down the screen, at p = info.stop (about 0.05). Each scene's moment
// runs over the last stretch before the stop (moment(), below), paced so it
// takes at least so long however fast the page arrives.
const cache = new WeakMap();
export const memo = (root) => {
  let m = cache.get(root);
  if (!m) { m = new Map(); cache.set(root, m); }
  return m;
};
export const $ = (root, sel) => {
  const m = memo(root);
  if (!m.has(sel)) m.set(sel, root.querySelector(sel));
  return m.get(sel);
};
export const $$ = (root, sel) => {
  const m = memo(root), k = `*${sel}`;
  if (!m.has(k)) m.set(k, [...root.querySelectorAll(sel)]);
  return m.get(k);
};

// The pencil's timing on the scorecard (ms after the page opens): it comes
// in, marks each hole that wasn't a par, underlines the total, then is put down.
const PEN = { start: 950, per: 400, draw: 300, tot: 420, away: 520 };
// The holes' marks, in order: [[path, path?], ...].
function markSlots(el) {
  const m = memo(el);
  if (!m.has('slots')) {
    const by = new Map();
    for (const p of el.querySelectorAll('.cd-mk:not(.tot)')) {
      const i = p.dataset.i;
      if (!by.has(i)) by.set(i, []);
      by.get(i).push(p);
    }
    m.set('slots', [...by.values()]);
  }
  return m.get('slots');
}

// How far through its moment a scene is (0 to 1): from `from` to `to` screen
// heights before the stop (negative: before), and taking at least ms however
// fast the page comes (info.pace). Without pace (tests), as the scroll puts it.
export function moment(info, key, from, to, ms) {
  const { p = 0, stop = 0.05, pace } = info;
  const f = span(p - stop, from, to);
  return pace ? pace(key, f, ms) : f;
}
const span = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));

export const SCENES = {
  scoring: {
    update(el, fx, { p, scroll = 0, intro = 1, since = 1e9, still = false }) {
      const { put, attr, draw, point, span, mix, ease } = fx;
      // The card floats in as the page opens, then flattens and grows as you read down.
      const k = ease.inOut3(span(scroll, 0, 1.4));
      const e = intro;
      const card = $(el, '.l-card'), back = $(el, '.l-card2');
      put(card, 'transform', `${fx.parkT(p)} translate3d(0, ${f1((1 - e) * 22)}%, 0) perspective(1200px) rotateX(${f1(mix(34, 10, k) + (1 - e) * 30)}deg) rotateZ(${f1(mix(-7, -3, k) - (1 - e) * 5)}deg) scale(${(mix(0.62, 0.8, k) * mix(0.84, 1, e)).toFixed(4)})`);
      put(back, 'transform', `${fx.parkT(p, 0.16)} translate3d(0, ${f1((1 - e) * 30)}%, 0) perspective(1200px) rotateX(${f1(mix(40, 18, k))}deg) rotateZ(${f1(mix(9, 4, k))}deg) scale(${mix(0.5, 0.68, k).toFixed(4)})`);
      // Further down, the cards fade back so the headings over them stay clear.
      const dim = span(scroll, 0.35, 1.3);
      put(card, 'opacity', (1 - 0.62 * dim).toFixed(3));
      put(back, 'opacity', (0.5 - 0.3 * dim).toFixed(3));
      if (memo(el).get('penDone')) return;
      // The pencil marks the card hole by hole.
      const t = still ? 1e9 : since;
      const slots = markSlots(el), tot = $(el, '.cd-mk.tot');
      let tip = null, lift = 0, turn = 0;
      slots.forEach((paths, j) => {
        const a = PEN.start + j * PEN.per, f = span(t, a, a + PEN.draw);
        paths.forEach((path, m) => {
          const fm = span(f, m / paths.length, (m + 1) / paths.length);
          draw(path, fm);
          if (fm > 0 && fm < 1) tip = point(path, fm);
        });
      });
      const ta = PEN.start + slots.length * PEN.per + 80;
      const ft = span(t, ta, ta + PEN.tot);
      draw(tot, ft);
      if (ft > 0 && ft < 1) tip = point(tot, ft);
      if (!tip) {
        // Between marks it lifts and moves on to the next.
        const hops = [];
        let from = PENCIL_OFF, t0 = PEN.start - 450;
        slots.forEach((paths, j) => {
          const a = PEN.start + j * PEN.per;
          hops.push([t0, a, from, point(paths[0], 0)]);
          from = point(paths.at(-1), 1); t0 = a + PEN.draw;
        });
        hops.push([t0, ta, from, point(tot, 0)]);
        hops.push([ta + PEN.tot, ta + PEN.tot + PEN.away, point(tot, 1), PENCIL_REST]);
        const h = hops.find(([a, b]) => t >= a && t <= b);
        if (h && h[2] && h[3]) {
          const u = ease.inOut3(span(t, h[0], h[1]));
          tip = { x: mix(h[2].x, h[3].x, u), y: mix(h[2].y, h[3].y, u) };
          lift = Math.sin(Math.PI * u);
          if (h === hops.at(-1)) turn = u; // put down: it lies flatter
        } else if (t < PEN.start) tip = PENCIL_OFF;
        else { tip = PENCIL_REST; turn = 1; }
      }
      const ang = f1(mix(PEN_WRITE, PEN_DOWN, turn));
      attr($(el, '.cd-pencil'), 'transform', `translate(${f1(tip.x)} ${f1(tip.y - lift * 8)}) rotate(${ang}) scale(${(1 + lift * 0.06).toFixed(3)})`);
      attr($(el, '.cd-pencil-sh'), 'transform', `translate(${f1(tip.x + 3 + lift * 8)} ${f1(tip.y + 4 + lift * 10)}) rotate(${ang})`);
      put($(el, '.cd-pencil-sh'), 'opacity', (0.9 - lift * 0.5).toFixed(2));
      if (t <= ta + PEN.tot + PEN.away) return true; // still writing
      memo(el).set('penDone', true);
      return false;
    },
  },
  tee: {
    update(el, fx, info) {
      const { p } = info;
      const { put, draw, follow, span, ease } = fx;
      // The land rides in with the title; once the drive lands, the view flies on down the fairway.
      const zoom = 1 + 0.3 * ease.inOut3(span(p, 0.12, 1.5));
      const move = `${fx.parkT(p)} scale(${zoom.toFixed(4)})`;
      put($(el, '.l-land'), 'transform', move);
      put($(el, '.l-trace'), 'transform', move);
      // The drive climbs away and lands, then its distance shows (at least 1.3 s).
      const m = moment(info, 'drive', -0.42, -0.06, 1300);
      const f = ease.out3(span(m, 0, 0.82));
      for (const g of $$(el, '.tr-glow, .tr-core')) draw(g, f);
      const ball = $(el, '.tr-ball');
      follow(ball, $(el, '.tr-core'), f);
      put(ball, 'opacity', f > 0 && f < 1 ? '1' : '0');
      put($(el, '.tee-ball'), 'opacity', f > 0 ? '0' : '1');
      put($(el, '.tr-land'), 'opacity', span(m, 0.86, 1).toFixed(3));
    },
  },
  approach: {
    update(el, fx, info) {
      const { p } = info;
      const { put, draw, follow, span, ease } = fx;
      const zoom = 1 + 0.22 * ease.inOut3(span(p, 0.25, 1.5));
      const move = `${fx.parkT(p)} scale(${zoom.toFixed(4)})`;
      put($(el, '.l-green'), 'transform', move);
      put($(el, '.l-arcs'), 'transform', move);
      // Three approaches drop in, one after another (at least 2 s for all three).
      const m = moment(info, 'arcs', -0.42, -0.06, 2000);
      const balls = $$(el, '.ap-ball'), lands = $$(el, '.ap-land'), glows = $$(el, '.ap-glow');
      $$(el, '.ap').forEach((path, k) => {
        const f = ease.out3(span(m, k * 0.3, k * 0.3 + 0.4));
        draw(path, f);
        draw(glows[k], f);
        follow(balls[k], path, f);
        put(balls[k], 'opacity', f > 0 && f < 1 ? '1' : '0');
        put(lands[k], 'opacity', f >= 1 ? '1' : '0');
        lands[k].classList.toggle('in', f >= 1);
      });
    },
  },
  short: {
    update(el, fx, info) {
      const { p } = info;
      const { put, attr, draw, follow, span, ease, clamp } = fx;
      const move = fx.parkT(p);
      put($(el, '.l-bunker'), 'transform', move);
      put($(el, '.l-spray'), 'transform', move);
      // The whole shot (at least 1.6 s): the splash, the flight, the roll.
      const u = moment(info, 'splash', -0.36, -0.06, 1600);
      // The splash: sand thrown up and out, falling back as it fades.
      const k = span(u, 0, 0.955);
      const [bx, by] = BALL;
      $$(el, '.sp-sand circle').forEach((c, i) => {
        const s = SPRAY[i];
        const t = ease.out3(clamp(k * (0.7 + s.s * 0.5)));
        const d = 210 * s.v * t;
        attr(c, 'cx', f1(bx + Math.cos(s.a) * d));
        attr(c, 'cy', f1(by - 6 + Math.sin(s.a) * d * 1.15 + 150 * s.v * t * t));
        put(c, 'opacity', k <= 0 ? '0' : (0.95 * (1 - span(t, 0.55, 1))).toFixed(2));
      });
      // The ball pops out and shrinks as it flies away to the flag, then trickles to the hole.
      const fly = ease.inOut3(span(u, 0.136, 0.773));
      draw($(el, '.sp-arc'), fly);
      draw($(el, '.sp-glow'), fly);
      draw($(el, '.sp-roll'), span(u, 0.773, 0.955));
      const ball = $(el, '.sp-ball'), size = 1 - 0.55 * fly;
      if (fly < 1) follow(ball, $(el, '.sp-arc'), fly, size);
      else follow(ball, $(el, '.sp-roll'), ease.out3(span(u, 0.773, 1)), size);
    },
  },
  putting: {
    update(el, fx, info) {
      const { p } = info;
      const { put, draw, follow, span, mix } = fx;
      put($(el, '.l-contours'), 'transform', `${fx.parkT(p, 0.08)} rotate(${f1(mix(-3, 5, span(p, -0.6, 1.6)))}deg) scale(1.12)`);
      put($(el, '.l-putt'), 'transform', fx.parkT(p));
      // The ball rolls along its line, slowing as it breaks in, then drops
      // (at least 1.5 s).
      const u = moment(info, 'putt', -0.4, -0.06, 1500);
      const f = 1 - (1 - span(u, 0, 0.898)) ** 2.2;
      draw($(el, '.pt-core'), f);
      draw($(el, '.pt-glow'), f);
      const drop = span(u, 0.898, 1);
      const ball = $(el, '.pt-ball');
      follow(ball, $(el, '.pt-core'), f, 1 - 0.5 * drop);
      put(ball, 'opacity', (1 - drop).toFixed(3));
      put($(el, '.aim'), 'opacity', (0.9 - span(u, 0.08, 0.898) * 0.6).toFixed(3));
      $(el, '.pt-drop').classList.toggle('in', drop >= 1);
    },
  },
  clubs: {
    update(el, fx, info) {
      const { p } = info;
      const { put, span, mix, ease } = fx;
      put($(el, '.l-fan'), 'transform', fx.parkT(p));
      // The clubs fan out from the middle as the category arrives (at least 1.3 s).
      const m = moment(info, 'fan', -0.44, -0.06, 1300);
      for (const c of $$(el, '.club')) {
        const r = Number(c.dataset.r);
        const open = ease.out4(span(m, r * 0.05, r * 0.05 + 0.6));
        put(c, 'transform', `rotate(${f1(Number(c.dataset.a) * open)}deg)`);
      }
      put($(el, '.l-arcs'), 'transform', `${fx.parkT(p, 0.12)} scale(${mix(0.9, 1.04, ease.inOut3(span(p, -0.5, 1.2))).toFixed(4)})`);
      put($(el, '.l-arcs'), 'opacity', (0.35 + 0.65 * span(p, -0.45, 0)).toFixed(3));
    },
  },
};
