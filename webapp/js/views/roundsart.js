// The Rounds pages' scene (0.23.0): a fairway on a Brisbane course seen
// from under a big jacaranda, through the seasons. Reading back through your
// rounds, it follows the season of the round you're on: in spring the
// jacaranda is purple and drops its petals; in summer the poinciana across
// the fairway flowers scarlet and a storm builds over the range; autumn has
// golden light and turning leaves; winter bare branches, seed pods, dry grass
// and morning mist. Adding a past round shows the season of the date you pick.
//
// Like the Home and Stats scenes it's inline SVG on a 600 × 844 board,
// coloured from the theme (Light: daylight; Dark: moonlight), in a few layers
// the phone's compositor moves with the scroll (.mv). Each season's parts are
// layers of their own, so a change of season is a crossfade of opacities
// (in the CSS), never a redraw.
import { AW, AH, f1, svg, at, vgrad, smoothPath, rng, flagEl, $ } from './statsart.js';
import { SEASONS } from '../roundlist.js';

const ell = (cx, cy, rx, ry, cls) => `<ellipse class="${cls}" cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}"/>`;

// A limb tapering from w0 to w1 along the curve a → c → b (a closed outline).
export function limb(a, c, b, w0, w1, n = 14) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  const L = [], R = [];
  pts.forEach((p, i) => {
    const q = pts[Math.min(n, i + 1)], o = pts[Math.max(0, i - 1)];
    const d = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
    const nx = -(q[1] - o[1]) / d, ny = (q[0] - o[0]) / d;
    const w = (w0 + (w1 - w0) * (i / n)) / 2;
    L.push([p[0] + nx * w, p[1] + ny * w]);
    R.push([p[0] - nx * w, p[1] - ny * w]);
  });
  R.reverse();
  const back = smoothPath(R).replace(/^M[^C]*/, '');
  return `${smoothPath(L)}L${f1(R[0][0])} ${f1(R[0][1])}${back}Z`;
}

// A crown of foliage filling the ellipse (cx, cy, rx, ry) as one mass:
// clumps of radius about r on a jittered grid, the outline lobed, lit from
// the upper left. Drawn in three passes (shadow under each clump, the clumps
// in three tones, highlights on the lit side), nearer (lower) clumps on top.
// flat: where the underside is cut off below the centre (a fraction of ry,
// for an umbrella); keep: the share of clumps drawn (a thinner crown from
// the same seed); parts: split into sets, each its own layer.
function crown(seed, cx, cy, rx, ry, r, { flat = 1, keep = 1, parts = 1, lobes = 0.11, hi = 0.6 } = {}) {
  const R = rng(seed), clumps = [];
  const s = r * 1.1, a0 = R() * 6, a1 = R() * 6;
  const rows = Math.ceil((2 * ry) / (s * 0.866)) + 3, cols = Math.ceil((2 * rx) / s) + 3;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = cx - rx - s + i * s + (j % 2) * (s / 2) + (R() - 0.5) * s * 0.7;
    const y = cy - ry - s + j * s * 0.866 + (R() - 0.5) * s * 0.6;
    const rr = r * (0.72 + R() * 0.56), k = R(), h = R(), jit = (R() - 0.5) * 0.5;
    const dx = (x - cx) / rx, dy = (y - cy) / ry, d = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    if (d > 1 + lobes * Math.sin(3 * th + a0) + lobes * 0.6 * Math.sin(7 * th + a1)) continue;
    if (y > cy + ry * flat) continue;
    if (k > keep) continue;
    const lit = -(0.62 * dx + 0.78 * dy) + jit;
    clumps.push({ x, y, r: rr, tone: lit > 0.3 ? 'a' : lit < -0.3 ? 'c' : 'b', hi: lit > 0 && h < hi * Math.min(1, lit + 0.3) });
  }
  return clumpSets(clumps.sort((p, q) => p.y - q.y), parts);
}
// Clumps drawn in three passes: a shadow under each, the clump in its tone,
// a highlight on the lit ones.
function clumpSets(clumps, parts = 1) {
  const sets = Array.from({ length: parts }, () => ({ lo: '', md: '', hi: '' }));
  clumps.forEach((c, i) => {
    const o = sets[i % parts];
    o.lo += ell(c.x + c.r * 0.1, c.y + c.r * 0.18, c.r, c.r * 0.82, 'lo');
    o.md += ell(c.x, c.y, c.r * 0.92, c.r * 0.76, `md ${c.tone}`);
    if (c.hi) o.hi += ell(c.x - c.r * 0.26, c.y - c.r * 0.28, c.r * 0.36, c.r * 0.24, 'hi');
  });
  return sets.map((o) => o.lo + o.md + o.hi);
}
// Twigs branching from a limb's end: each forks in two or three, shorter and
// thinner, `depth` times (drawn as strokes). Returns the paths and the tips.
// up: how much each fork turns towards the sky.
function twigs(seed, from, angle, len, w, depth, up = 0.12, inside = null) {
  const R = rng(seed), paths = [], tips = [];
  const grow = (p, a, l, ww, d) => {
    const bend = (R() - 0.5) * 0.5;
    const end = [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l];
    // A twig that would reach out past the crown isn't drawn.
    if (inside && !inside(end[0], end[1])) { if (d < depth) tips.push(p); return; }
    const mid = [p[0] + Math.cos(a + bend) * l * 0.55, p[1] + Math.sin(a + bend) * l * 0.55];
    paths.push(`<path d="M${f1(p[0])} ${f1(p[1])}Q${f1(mid[0])} ${f1(mid[1])} ${f1(end[0])} ${f1(end[1])}" stroke-width="${f1(ww)}"/>`);
    if (d === 0) { tips.push(end); return; }
    const n = R() < 0.35 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const spread = (n === 2 ? (i ? 1 : -1) : i - 1) * (0.28 + R() * 0.3);
      grow(end, a + spread + (-Math.PI / 2 - a) * up, l * (0.66 + R() * 0.16), Math.max(0.7, ww * 0.62), d - 1);
    }
  };
  grow(from, angle, len, w, depth);
  return { paths: paths.join(''), tips };
}
// Whether a point is inside the ellipse (cx, cy, rx, ry), grown by k.
const within = (cx, cy, rx, ry, k = 1) => (x, y) => ((x - cx) / (rx * k)) ** 2 + ((y - cy) / (ry * k)) ** 2 <= 1;

// Little clusters of leaves (or blossom) at twig tips.
function tipClumps(seed, tips, r0, r1, keep = 1) {
  const R = rng(seed), out = [];
  for (const [x, y] of tips) {
    const r = r0 + R() * (r1 - r0), k = R(), t = R();
    if (k > keep) continue;
    out.push({ x: x + (R() - 0.5) * r, y: y + (R() - 0.5) * r * 0.6, r, tone: t < 0.4 ? 'a' : t < 0.75 ? 'b' : 'c', hi: t < 0.5 });
  }
  return clumpSets(out.sort((p, q) => p.y - q.y))[0];
}
// Leafy clumps hanging just under the lower rim of a crown (the arc from a0 to a1, radians).
function fronds(seed, cx, cy, rx, ry, n, r0, r1, a0 = 0.1, a1 = Math.PI - 0.1) {
  const R = rng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (a1 - a0) * (i / Math.max(1, n - 1)) + (R() - 0.5) * 0.1;
    const r = r0 + R() * (r1 - r0);
    const x = cx + Math.cos(a) * rx * (0.9 + R() * 0.08), y = cy + Math.sin(a) * ry * (0.92 + R() * 0.1) + r * 0.3;
    out.push({ x, y, r, tone: R() < 0.5 ? 'c' : 'b', hi: false });
  }
  return clumpSets(out)[0];
}
// Florets: small specks of lighter blossom over a crown, for texture.
function florets(seed, cx, cy, rx, ry, n, r0, r1, flat = 1) {
  const R = rng(seed);
  let out = '';
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()), r = r0 + R() * (r1 - r0);
    const x = cx + Math.cos(a) * rx * d, y = Math.min(cy + Math.sin(a) * ry * d, cy + ry * flat);
    out += ell(x, y, r, r * 0.8, 'fl');
  }
  return out;
}

// A ridge across the board at about y, filled down past the foot of the screen.
function ridge(y, amp, seed, step = 55) {
  const R = rng(seed), pts = [];
  for (let x = -80; x <= AW + 80; x += step) pts.push([x, y - amp * (0.45 + 0.55 * Math.sin(x / 118 + seed)) - R() * amp * 0.35]);
  return `${smoothPath(pts)}V${AH + 260}H-80Z`;
}

// The far side of the course: gums standing out of a low band of bush, pale
// trunks and open, clumpy crowns.
function gumLine(y, seed) {
  const R = rng(seed);
  let trunks = '', lo = '', md = '', hi = '';
  for (let x = -30; x < AW + 30; x += 26 + R() * 30) {
    const h = 28 + R() * 46, lean = (R() - 0.5) * 10, bx = x + (R() - 0.5) * 10;
    const top = [bx + lean, y - h], fork = [bx + lean * 0.5, y - h * 0.55];
    const side = [fork[0] + (R() < 0.5 ? -1 : 1) * h * 0.22, y - h * 0.82];
    trunks += `<path d="M${f1(bx)} ${f1(y + 4)}Q${f1(bx + lean * 0.2)} ${f1(y - h * 0.3)} ${f1(fork[0])} ${f1(fork[1])}T${f1(top[0])} ${f1(top[1] + 4)}M${f1(fork[0])} ${f1(fork[1])}Q${f1((fork[0] + side[0]) / 2)} ${f1(fork[1] - 4)} ${f1(side[0])} ${f1(side[1] + 3)}"/>`;
    const tips = [top, side, [(top[0] + side[0]) / 2, Math.min(top[1], side[1]) + 6]];
    const n = 4 + Math.floor(R() * 4);
    for (let k = 0; k < n; k++) {
      const t = tips[k % 3], w = 7 + R() * 7;
      const px = t[0] + (R() - 0.5) * h * 0.3, py = t[1] + (R() - 0.35) * 9;
      lo += ell(px + 1, py + w * 0.3, w, w * 0.62, '');
      md += ell(px, py, w * 0.84, w * 0.52, '');
      if (R() < 0.7) hi += ell(px - w * 0.25, py - w * 0.22, w * 0.42, w * 0.24, '');
    }
  }
  const pts = [[-40, y + 24]];
  for (let x = -40; x <= AW + 40; x += 8 + R() * 9) pts.push([x, y - 7 - R() * 9 - 4 * Math.sin(x / 37)]);
  pts.push([AW + 40, y + 24]);
  return `<g class="rs-trunks">${trunks}</g><g class="rs-gum lo">${lo}</g><g class="rs-gum md">${md}</g><g class="rs-gum hi">${hi}</g>
    <path class="rs-bush" d="${smoothPath(pts)}V${y + 30}H-40Z"/>`;
}

// Puffs of cloud: a shaded base, the body, lit tops.
export function cloud(seed, puffs) {
  const R = rng(seed);
  const base = puffs.map(([x, y, r]) => ell(x + r * 0.1, y + r * 0.3, r * 1.05, r * 0.78, 'lo')).join('');
  const body = puffs.map(([x, y, r]) => ell(x, y, r, r * 0.86, 'md')).join('');
  const lit = puffs.filter(() => R() < 0.8).map(([x, y, r]) => ell(x - r * 0.22, y - r * 0.3, r * 0.6, r * 0.46, 'hi')).join('');
  return base + body + lit;
}

// ---------- the drawing ----------
const H = 334;                                  // where the course meets the bush on the far side
const GREEN = [338, 377];                       // the green, at the end of the fairway
const JAC = { cx: 512, cy: 104, rx: 222, ry: 156 };  // the jacaranda's crown
const POIN = { cx: 198, cy: 346, rx: 102, ry: 26 };  // the poinciana's umbrella

// Each season's sky is its own layer (and the stars, for Dark), so seasons crossfade.
const skyHtml = () => `${SEASONS.map((s) => `<i class="rs-sk ss ${s}"></i>`).join('')}<i class="rs-stars"></i>`;

function backHtml() {
  // Summer: a storm building over the range in the afternoon heat, with
  // lightning in it: a tower of cloud, its top spreading into an anvil.
  const tower = cloud(31, [
    [150, 302, 30], [190, 297, 38], [236, 299, 40], [280, 302, 35], [318, 307, 27],
    [176, 263, 33], [216, 255, 39], [258, 260, 34], [292, 273, 26],
    [198, 222, 31], [234, 213, 35], [268, 225, 27],
    [212, 183, 27], [246, 177, 29], [228, 152, 23],
  ]);
  const RA = rng(34);
  const anvil = cloud(35, Array.from({ length: 16 }, (_, i) => {
    const t = i / 15, x = 132 + t * 280 + (RA() - 0.5) * 12;
    return [x, 128 + Math.sin(t * Math.PI) * -10 + (RA() - 0.5) * 6, 14 + RA() * 9];
  })).replace(/ry="([\d.]+)"/g, (m, v) => `ry="${f1(v * 0.45)}"`);
  // Spring and summer: fair-weather puffs.
  const puffs = cloud(32, [[72, 182, 16], [98, 175, 21], [124, 184, 15]]) + cloud(33, [[232, 76, 12], [252, 71, 15], [270, 78, 10]]);
  // Autumn: high wisps.
  const wisps = [[160, 58, 110, -5], [246, 98, 84, -3], [112, 126, 70, -7], [330, 44, 76, -4], [140, 192, 56, -2]]
    .map(([x, y, w, r]) => `<ellipse class="wisp" cx="${x}" cy="${y}" rx="${w}" ry="3.4" transform="rotate(${r} ${x} ${y})"/>`).join('');
  return `
    <div class="ly ss summer rs-storm">${svg(anvil + tower)}<i class="rs-bolt" style="${at(236, 236, 230, 200)}"></i></div>
    <div class="ly ss spring summer rs-puffs">${svg(puffs)}</div>
    <div class="ly ss autumn rs-wisps">${svg(wisps)}</div>
    <div class="ly rs-far">${svg(`
      <defs>${vgrad('rs-haze', 236, H + 8, [[0, 'var(--rs-haze)', 0], [1, 'var(--rs-haze)', 0.9]])}</defs>
      <path class="f1" d="${ridge(300, 34, 3, 62)}"/>
      <path class="f2" d="${ridge(320, 20, 7, 48)}"/>
      <rect x="-80" y="236" width="${AW + 160}" height="${H - 228}" fill="url(#rs-haze)"/>`)}</div>`;
}

// The course: bush on the far side, the green and its bunkers, the fairway
// coming up to you between mounds of rough.
function courseSvg() {
  const fwL = [[313, 385], [283, 410], [251, 456], [227, 516], [207, 596], [183, 694], [147, 812], [121, 900], [100, AH + 260]];
  const fwR = [[364, 385], [386, 410], [404, 458], [420, 528], [446, 616], [476, 716], [516, 836], [540, 900], [560, AH + 260]];
  const fairway = smoothPath([...fwL, ...[...fwR].reverse()], true);
  const ground = `M-80 ${H}C80 ${H - 4} 260 ${H + 4} 420 ${H - 2}S620 ${H + 2} ${AW + 80} ${H - 2}V${AH + 260}H-80Z`;
  // Mowing bands, closer together into the distance.
  const ys = [385, 397, 412, 431, 455, 485, 523, 571, 631, 707, 801, 921, AH + 260];
  let bands = '';
  for (let i = 0; i + 1 < ys.length; i += 2) bands += `<rect x="-80" y="${ys[i]}" width="${AW + 160}" height="${ys[i + 1] - ys[i]}"/>`;
  const [gx, gy] = GREEN;
  const R = rng(51);
  const tufts = Array.from({ length: 26 }, () => {
    const x = R() * 640 - 20, y = 610 + R() * 250, h = 6 + R() * 9;
    if (x > 150 && x < 520 && y < 860) return '';
    return `<path d="M${f1(x - 3)} ${f1(y)}Q${f1(x - 1)} ${f1(y - h)} ${f1(x + 1)} ${f1(y - h * 1.1)}Q${f1(x + 1)} ${f1(y - h * 0.4)} ${f1(x + 4)} ${f1(y)}Z"/>`;
  }).join('');
  return `
    <defs>
      <clipPath id="rs-fwc"><path d="${fairway}"/></clipPath>
      ${vgrad('rs-rough', H, AH, [[0, 'var(--rs-rough-1)'], [0.3, 'var(--rs-rough-2)'], [1, 'var(--rs-rough-3)']])}
      ${vgrad('rs-fw', 380, AH, [[0, 'var(--rs-fw-1)'], [1, 'var(--rs-fw-2)']])}
    </defs>
    ${gumLine(H + 2, 13)}
    <path d="${ground}" fill="url(#rs-rough)"/>
    <path class="rs-mound" d="M-80 470C20 440 120 452 196 500C236 528 214 640 150 760C120 830 40 ${AH + 60} -80 ${AH + 60}Z"/>
    <path class="rs-mound" d="M${AW + 80} 520C560 490 520 520 500 580C484 640 520 760 ${AW + 80} ${AH + 60}Z"/>
    <path d="${fairway}" fill="url(#rs-fw)"/>
    <g class="rs-bands" clip-path="url(#rs-fwc)">${bands}</g>
    ${ell(gx, gy + 1.2, 63, 13.5, 'rs-collar')}${ell(gx, gy, 54, 10.5, 'rs-green')}${ell(gx - 13, gy - 2.6, 27, 3.6, 'rs-green-hi')}
    ${ell(276, 384, 21, 4.8, 'rs-sand')}${ell(399, 388, 25, 5.4, 'rs-sand')}
    <path class="rs-lip" d="M256 383Q276 378 297 383M375 387Q399 381 424 387"/>
    ${ell(gx + 4, gy + 0.6, 1.8, 0.8, 'rs-cup')}
    <path class="rs-pole" d="M${gx + 4} ${gy}V${gy - 37}"/>
    <g class="rs-tufts">${tufts}</g>
    ${ell(POIN.cx + 8, POIN.cy + 88, 92, 7, 'rs-shade')}`;
}

// The poinciana across the fairway: a wide umbrella of feathery leaves,
// scarlet in summer, bare with long seed pods in winter.
function poincianaHtml() {
  const { cx, cy, rx, ry } = POIN;
  const fork = [cx + 2, cy + 40];
  const ends = [[cx - 88, cy + 8, 6.5, Math.PI + 0.2], [cx - 40, cy - 6, 5.5, -2.2], [cx + 36, cy - 10, 5.5, -0.9], [cx + 92, cy + 8, 6.5, -0.2]];
  let wood = limb([cx + 5, cy + 94], [cx + 6, cy + 66], fork, 12, 8);
  wood = `<path d="${wood}"/>` + ends.map(([x, y, w], i) => `<path d="${limb(fork, [(fork[0] + x) / 2 + (i < 2 ? 6 : -6), (fork[1] + y) / 2 + 10], [x, y], w, 1.8)}"/>`).join('');
  // Bare in winter: a spread of fine branches right across the umbrella,
  // from along each limb as well as its end.
  const inPn = within(cx, cy - 4, rx * 0.98, ry * 1.25);
  const tw = ends.flatMap(([x, y, , a], i) => {
    const mid = [(fork[0] + x) / 2 + (i < 2 ? 6 : -6), (fork[1] + y) / 2 + 6];
    return [twigs(66 + i, [x, y], a, 12, 1.8, 3, 0.25, inPn), twigs(70 + i, mid, -Math.PI / 2 + (i - 1.5) * 0.5, 13, 2, 3, 0.2, inPn)];
  });
  const tips = tw.flatMap((t) => t.tips);
  // Seed pods hang from about a third of the twig tips, curved, at all angles.
  const R = rng(61);
  const pods = tips.filter(() => R() < 0.34).map(([x, y]) => {
    const l = 10 + R() * 9, c = (R() - 0.5) * 10, lean = (R() - 0.5) * 6;
    return `<path d="M${f1(x)} ${f1(y)}Q${f1(x + c)} ${f1(y + l * 0.55)} ${f1(x + lean)} ${f1(y + l)}"/>`;
  }).join('');
  const [leaf] = crown(62, cx, cy, rx, ry, 10, { flat: 0.62, lobes: 0.08 });
  const [b1, b2] = crown(63, cx, cy - 6, rx * 0.97, ry * 0.84, 6.5, { flat: 0.3, keep: 0.82, parts: 2, lobes: 0.06, hi: 0.8 });
  return `
    <div class="ly pn-wood">${svg(`${wood}<g class="tw">${tw.map((t) => t.paths).join('')}</g>`)}</div>
    <div class="ly ss summer autumn spring fol pn-leaf">${svg(leaf)}</div>
    <div class="ly ss winter fol pn-thin">${svg(tipClumps(67, tips, 3.5, 6, 0.3))}</div>
    <div class="ly ss summer bq q1 fol pn-bloom">${svg(b1 + florets(64, cx, cy - 10, rx * 0.92, ry * 0.7, 40, 1.4, 2.4, 0.2))}</div>
    <div class="ly ss summer bq q2 fol pn-bloom">${svg(b2 + florets(65, cx, cy - 10, rx * 0.92, ry * 0.7, 40, 1.4, 2.4, 0.2))}</div>
    <div class="ly ss winter pn-pods">${svg(pods)}</div>`;
}

// The jacaranda you stand under: its trunk just off the right of the
// screen, a limb reaching in, its twigs and a crown across the top of the sky.
function jacarandaHtml() {
  const { cx, cy, rx, ry } = JAC;
  const limbs = [
    [[720, 1010], [610, 720], [566, 470], 70, 40],
    [[570, 488], [480, 366], [398, 262], 32, 9],
    [[566, 480], [560, 360], [520, 214], 30, 9],
    [[574, 470], [640, 390], [700, 270], 24, 8],
    [[452, 324], [404, 304], [356, 300], 9, 3],
  ];
  const wood = limbs.map(([a, c, b, w0, w1]) => `<path d="${limb(a, c, b, w0, w1)}"/>`).join('');
  const inJac = within(cx, cy, rx, ry, 1.06);
  const tw = [
    twigs(81, [398, 262], -2.15, 40, 8, 5, 0.16, inJac),
    twigs(82, [520, 214], -1.8, 38, 8, 5, 0.12, inJac),
    twigs(83, [700, 270], -1.15, 40, 7, 4, 0.12, inJac),
    twigs(84, [356, 300], -2.5, 22, 3, 3, 0.3),
  ];
  const tips = tw.flatMap((t) => t.tips);
  const twigSvg = `<g class="tw">${tw.map((t) => t.paths).join('')}</g>`;
  const rim = (seed, r0, r1) => fronds(seed, cx, cy + 2, rx * 0.95, ry * 0.95, 20, r0, r1, 0.3, 2.5);
  const [full] = crown(71, cx, cy, rx, ry, 17);
  // Autumn: patches of the crown turning gold, thickest on the sunny side.
  const gold = crown(75, cx - 92, cy - 24, rx * 0.5, ry * 0.5, 12, { keep: 0.8, hi: 0.5, lobes: 0.2 })[0]
    + crown(77, cx + 40, cy + 58, rx * 0.42, ry * 0.42, 11, { keep: 0.65, hi: 0.4, lobes: 0.2 })[0]
    + crown(78, cx - 150, cy + 96, rx * 0.22, ry * 0.3, 10, { keep: 0.7, lobes: 0.2 })[0];
  const blossom = crown(73, cx, cy, rx * 1.02, ry * 1.02, 15, { keep: 0.88, parts: 3, hi: 0.7 });
  const specks = [0, 1, 2].map((i) => florets(76 + i, cx, cy, rx * 0.98, ry * 0.98, 50, 2, 3.6));
  return `
    <div class="ly jt-wood">${svg(wood + twigSvg)}</div>
    <div class="ly ss summer autumn fol jt-leaf">${svg(full + rim(72, 10, 17) + tipClumps(79, tips, 8, 13))}</div>
    <div class="ly ss winter spring fol jt-thin">${svg(tipClumps(80, tips, 5, 9, 0.42))}</div>
    <div class="ly ss autumn fol jt-gold">${svg(gold)}</div>
    ${blossom.map((b, i) => `<div class="ly ss spring bq q${i + 1} fol jt-bloom">${svg(b + specks[i] + (i === 2 ? tipClumps(86, tips, 6, 10, 0.7) : ''))}</div>`).join('')}`;
}

// Petals (and in autumn and winter, leaves) drifting down from the crown.
function petalsHtml() {
  const R = rng(81);
  return Array.from({ length: 18 }, () => {
    const x = 300 + R() * 270, y = 40 + R() * 240, s = 7 + R() * 5;
    const dx = -(5 + R() * 16), dy = 46 + R() * 34, dur = 9 + R() * 8, sway = 2.4 + R() * 1.8;
    return `<i class="pt" style="${at(x, y, s, s)};--dx:${f1(dx)}vh;--dy:${f1(dy)}vh;animation-duration:${f1(dur)}s;animation-delay:${f1(-R() * dur)}s"><b style="animation-duration:${f1(sway)}s;animation-delay:${f1(-R() * sway)}s"></b></i>`;
  }).join('');
}

// extra: layers a page adds between the scene's own (the scorecard's
// weather, views/cardart.js): sky over the far hills, haze in front of the
// course, rain and light over everything.
export function roundsSceneHtml({ sky = '', haze = '', top = '' } = {}) {
  return `
    <div class="ly rs-sky">${skyHtml()}</div>
    <i class="mv rs-sun" style="${at(150, 92, 170, 170)}"></i>
    <div class="ly mv l-back">${backHtml()}</div>
    ${sky}
    <div class="ly mv l-mid">
      <div class="ly">${svg(courseSvg())}${flagEl(GREEN[0] + 4.5, GREEN[1] - 36, 17)}</div>
      <div class="ly ss winter autumn rs-dry">${svg(`<path d="M-80 ${H}C80 ${H - 4} 260 ${H + 4} 420 ${H - 2}S620 ${H + 2} ${AW + 80} ${H - 2}V${AH + 260}H-80Z"/>`)}</div>
      <div class="ly sway pn-sway">${poincianaHtml()}</div>
      <div class="ly ss winter autumn rs-mist"><i class="m1"></i><i class="m2"></i></div>
    </div>
    ${haze}
    <div class="ly mv l-tree"><div class="ly sway jt-sway">${jacarandaHtml()}</div></div>
    <div class="ly rs-petals">${petalsHtml()}</div>
    ${top}`;
}

// The stage for the Rounds pages: one scene, in the season given. It opens
// with the season's blossom closed; bloom() brings it out.
export function roundsStageHtml(season = 'summer') {
  const s = SEASONS.includes(season) ? season : 'summer';
  return `<div class="scn rscn rs-closed" data-scene="rounds" data-season="${s}"><div class="scn-art">${roundsSceneHtml()}</div></div><div class="stage-grain"></div>`;
}

// Turns the scene to another season (the crossfade is in the CSS). True if it changed.
export function setSeason(stage, season) {
  const el = stage?.querySelector('.rscn');
  if (!el || !SEASONS.includes(season) || el.dataset.season === season) return false;
  el.dataset.season = season;
  return true;
}
// The blossom comes out, cluster by cluster (once the page has opened).
export function bloom(stage) {
  stage?.querySelector('.rscn')?.classList.remove('rs-closed');
}

// What the scene does with the scroll: the list comes up over it and the
// course and the tree drift up at their own pace, nearer ones faster, for
// depth. With Reduce Motion it stays put.
export const ROUNDS_SCENES = {
  rounds: {
    sinks: false,
    update(el, fx, { scroll = 0, still = false }) {
      const { put, span, ease } = fx;
      const k = still ? 0 : ease.out3(span(scroll, 0, 1.3));
      put($(el, '.rs-sun'), 'transform', `translate3d(0, ${f1(k * 18)}%, 0)`);
      put($(el, '.l-back'), 'transform', `translate3d(0, ${f1(-k * 3)}%, 0)`);
      put($(el, '.l-mid'), 'transform', `translate3d(0, ${f1(-k * 7)}%, 0) scale(${(1 + 0.05 * k).toFixed(4)})`);
      put($(el, '.l-tree'), 'transform', `translate3d(${f1(k * 5)}%, ${f1(-k * 12)}%, 0) scale(${(1 + 0.1 * k).toFixed(4)})`);
    },
  },
};
