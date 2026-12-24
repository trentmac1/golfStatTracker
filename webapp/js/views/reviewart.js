// The hole review's scenes (0.27.0): what floats behind one hole of a round
// (views/review.js). Drawn on the 600 × 844 board the other pages use;
// scrollfx.js moves them with the page (js/reviewfx.js).
//
//   hole   the hole from its map, with the course around it, tilted back like
//          a model on a table. As the page opens your shots fly up it one
//          after another: each ball climbs off its spot with its shadow
//          running along the ground under it, lands, runs out and leaves its
//          arc, and a tag with the club and distance where it stopped; then
//          it rolls into the cup. The view eases towards overhead as you read
//          down the shots.
//   green  the green close up, from the same angle: the approach drops in,
//          each putt rolls along its line from the putt tray, and the last
//          one drops. Edits in the tray redraw it.
//
// Scrolling from the shots to the putts dives from one to the other: the hole
// grows about its green while the green scene comes in shrunk to match, so
// the two greens meet. Reduce Motion: both still, every shot and putt drawn.
//
// The ground is a flat drawing from above, squashed by the tilt (a CSS scaleY,
// which is an exact tilt for a view from far away), so it stays sharp and
// costs nothing to move. What stands up off it (a ball in the air, the flag)
// is worked out for the tilt and drawn over it.
import { toLocal } from '../geo.js';
import { previewRing, smoothPathD, holeLine, estimateFairway } from '../holemap.js';
import { greenRadius } from '../stats.js';
import { trayFor, displaySpots, puttLengths, greenCentre } from '../puttline.js';
import { treeLayer } from './holeart.js';
import { reliefData, reliefImage } from './coursesart.js';
import { AH, X, Y, f1, esc, svg, stops, ballGrad, $, $$, memo } from './statsart.js';
import { park, mix, span, clamp, ease } from '../scrollfx.js';

const DEG = Math.PI / 180;
// The tilt as the page opens, and once you've read down the shots (the green's).
export const PHI0 = 42 * DEG, PHI1 = 27 * DEG;
// The model is turned a little (the tee to the left, the green to the right),
// so a ball's height and its run along the ground don't line up on screen and
// its arc shows. Heights are drawn HX times life, so the arcs read.
export const YAW = 22 * DEG, HX = 1.4;
// Where the hole sits on the board as the page opens (under the title, above
// the first card), and where the green sits once its scene is in.
export const HOLE_FRAME = { x: 150, y: 270, w: 300, h: 330 };
export const GREEN_FRAME = { x: 96, y: 330, w: 408, h: 290 };
// How the scenes park: the hole stays nearly put under the cards (it has a
// long way to go before the green comes); the green rides up with its title
// and parks under it.
// still: where each sits under Reduce Motion, as a p: the hole as it opens,
// the green as its putts would play.
export const HOLE_PARK = { rate: 0.12, lead: 0.3, still: 0.35 };
export const GREEN_PARK = { rate: 0.22, lead: 0.2, still: 0.07 };
// The hole eases from PHI0 to PHI1 as the page scrolls over this (screen heights).
export const TILT_AT = [0.5, 1.7];
// The shots' timing: the first goes this long after the page opens, and the
// whole replay is squeezed into max.
export const REPLAY = { start: 1000, max: 6000, gap: 200 };
// The green's putts roll once its section is this far in (p).
export const PUTTS_AT = 0.02;
const FLAG_UP = { hole: 34, green: 62 };   // the flagstick, board units (bigger than life, so it reads)
const CLOTH_W = { hole: 23, green: 38 };
const SUN = [0.36, 0.26];                  // a shadow falls this far right and towards the tee, per metre up
// The ground drawn round each scene, on the board: past what any phone shows
// and wherever the page moves it, so no edge ever shows. The green's fades out
// at its edges, so while it's small (the dive) it melts into the hole's.
const HOLE_BOX = { x0: -40, x1: 640, top: -180, bottom: 1100 };
const GREEN_BOX = { x0: 20, x1: 580, top: -170, bottom: 1120, feather: 44 };

// ---------- the hole's frame ----------
// Hole metres: u to the right, v down the board (towards the tee), the green
// at 0, 0 and play up the board, turned by yaw (straight up with 0, as on the
// hole tiles: review.js holeThumb). M takes metres east and north to u, v.
// Null with nothing to place the hole by.
export function holeAxes(ch, dh = null, { yaw = YAW } = {}) {
  const shots = dh?.shots ?? [];
  const O = dh?.green ?? ch?.green ?? greenCentre(ch) ?? shots.at(-1)?.end ?? shots.at(-1)?.start ?? ch?.tee ?? null;
  if (!O) return null;
  const line = holeLine(ch);
  const from = shots[0]?.start ?? ch?.tee ?? line?.[0] ?? null;
  const v = from ? toLocal(from, O) : { x: 0, y: 0 };
  const th = Math.hypot(v.x, v.y) > 2 ? Math.atan2(v.x, v.y) : 0;
  const c = Math.cos(th), s = Math.sin(th), cy = Math.cos(yaw), sy = Math.sin(yaw);
  // Turned so play runs up the board, then by yaw.
  const M = [cy * c + sy * s, -cy * s + sy * c, sy * c - cy * s, -sy * s - cy * c];
  const S = (p) => { const q = toLocal(O, p); return [M[0] * q.x + M[1] * q.y, M[2] * q.x + M[3] * q.y]; };
  return { O, th, yaw, M, S };
}

// The scale and place for points [u, v] (hole metres) to fill a frame on the
// board at tilt phi: k board units a metre, uc the middle across, and the
// nearest row (largest v, vT) on the board at oy. The flat drawing maps
// (u, v) to (300 + k(u - uc), oy + k(v - vT)); the tilt squashes it about oy.
export function fitHole(pts, frame, { phi = PHI0, kMax = 2.2, kMin = 0.2, padU = 20, padV = 10 } = {}) {
  const ok = pts.filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!ok.length) return null;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [u, v] of ok) { if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
  u0 -= padU; u1 += padU; v0 -= padV; v1 += padV;
  const c = Math.cos(phi);
  const k = clamp(Math.min(frame.w / Math.max(1, u1 - u0), frame.h / Math.max(1, (v1 - v0) * c)), kMin, kMax);
  const tall = k * (v1 - v0) * c;
  return { k, uc: (u0 + u1) / 2, vT: v1, oy: frame.y + frame.h / 2 + tall / 2, phi, box: [u0, u1, v0, v1] };
}

// Where hole metres (u, v), h metres up, land on the board at tilt phi.
export function camera(fit, phi = fit.phi) {
  const c = Math.cos(phi), s = Math.sin(phi), { k, uc, vT, oy } = fit;
  return { c, s, phi, k, at: (u, v, h = 0) => [300 + k * (u - uc), oy + k * ((v - vT) * c - h * s * HX)] };
}

// ---------- a shot in the air ----------
// How high (metres, a little more than life so it reads) and how far it
// carries before it runs out (share of the distance): chips stay low and run.
export function flight(d) {
  const H = d < 12 ? Math.max(0.5, d * 0.12) : Math.min(42, 2.5 + d * 0.19);
  const carry = d < 30 ? 0.5 : d < 90 ? 0.76 : 0.88;
  return { H, carry };
}
// The height through the carry (u 0..1), peaking late (at 0.6) and falling
// steeply, as a ball does.
export const loft = (u) => (u <= 0 || u >= 1 ? 0 : (u ** 1.5 * (1 - u)) / 0.185903);
// Through the air the ball slows a little; on the ground it slows to a stop.
export const airEase = (f) => 1 - (1 - clamp(f)) ** 1.35;
export const rollEase = (f) => 1 - (1 - clamp(f)) ** 2.2;

// The replay: each shot's ground points (g0 start, gL landing, g1 where it
// stopped), its height and timing (ms from the replay's start: ts launch, tl
// landing, te stopped), then the roll into the cup when the hole was putted
// out. Squeezed to fit `max`.
export function replayPlan(dh, axes, { max = REPLAY.max, gap = REPLAY.gap, pin = null } = {}) {
  const shots = [];
  for (const s of dh?.shots ?? []) {
    if (!s?.start || !axes) continue;
    const g0 = axes.S(s.start);
    const g1 = s.end ? axes.S(s.end) : null;
    const d = g1 ? Math.hypot(g1[0] - g0[0], g1[1] - g0[1]) : 0;
    const { H, carry } = flight(d);
    const gL = g1 ? [g0[0] + (g1[0] - g0[0]) * carry, g0[1] + (g1[1] - g0[1]) * carry] : g0;
    const rollM = d * (1 - carry);
    shots.push({
      n: (s.index ?? shots.length) + 1, g0, g1, gL, d, H,
      fly: g1 && d >= 1 ? 620 + 560 * Math.sqrt(Math.min(d, 240) / 240) : 0,
      roll: g1 && rollM >= 1 ? 220 + 320 * Math.sqrt(Math.min(rollM, 40) / 40) : 0,
      club: s.club ?? null, lie: s.endLie ?? null, penalty: !!s.penalty, dist: s.dist ?? (g1 ? d : null),
    });
  }
  let t = 0;
  for (const sh of shots) { sh.ts = t; sh.tl = t + sh.fly; sh.te = sh.tl + sh.roll; t = sh.te + gap; }
  // Putted out (or holed from off the green): the ball runs on into the cup.
  const last = shots.at(-1);
  let cup = null;
  if (last?.g1 && dh?.complete && dh.putts != null && pin) {
    const len = Math.hypot(pin[0] - last.g1[0], pin[1] - last.g1[1]);
    cup = { a: last.g1, b: pin, putts: dh.putts, ts: t + 80, te: t + 80 + (len > 0.5 ? 560 + 50 * Math.min(8, Math.sqrt(len)) : 160) };
    t = cup.te + 260;
  }
  const total = shots.length ? t : 0;
  const q = total > max ? max / total : 1;
  if (q < 1) {
    for (const sh of shots) { sh.ts *= q; sh.tl *= q; sh.te *= q; sh.fly *= q; sh.roll *= q; }
    if (cup) { cup.ts *= q; cup.te *= q; }
  }
  return { shots, cup, total: total * q };
}

// Tags beside each shot's finish: to the side asked for (pref +1 right, -1
// left), else the other, else left out, so none sit on another or run off
// the part of the board a phone shows, or on anything in avoid (boxes
// [x0, y0, x1, y1]: the flag). items: [{ x, y, text, pref, dys }]: dys, other
// heights to try (board units below the point; the putts' tag can sit under
// the cup). Each comes back as { show, side, x0, w, dy }.
export const tagWidth = (text) => 14 + text.length * 6.6;
export function tagLayout(items, { h = 20, lo = 104, hi = 496, gapX = 9, avoid = [] } = {}) {
  const placed = avoid.map((b) => [...b]);
  return items.map((it) => {
    if (!it) return { show: false };
    const w = tagWidth(it.text);
    for (const dy of it.dys ?? [0]) {
      for (const side of [it.pref || 1, -(it.pref || 1)]) {
        const x0 = side > 0 ? it.x + gapX : it.x - gapX - w, y = it.y + dy;
        const box = [x0, y - h / 2, x0 + w, y + h / 2];
        if (box[0] < lo || box[2] > hi) continue;
        if (placed.some((b) => !(box[2] + 3 < b[0] || box[0] - 3 > b[2] || box[3] + 2 < b[1] || box[1] - 2 > b[3]))) continue;
        placed.push(box);
        return { show: true, side, x0, w, dy };
      }
    }
    return { show: false };
  });
}

// The dive between the scenes, e (0..1) of the way: each scene's move
// (dx, dy, board units) and scale about its own green, so the two greens sit
// on each other all the way: the hole grows by z (the green's scale over the
// hole's) as the green comes in from 1/z.
export function dive(link, e) {
  const ok = link.aX != null && link.bX != null;
  const z = link.z || 1;
  return {
    a: { dx: ok ? (link.bX - link.aX) * e : 0, dy: ok ? (link.bY - link.aY) * e : 0, s: z ** e },
    b: { dx: ok ? (link.aX - link.bX) * (1 - e) : 0, dy: ok ? (link.aY - link.bY) * (1 - e) : 0, s: z ** (e - 1) },
  };
}

// ---------- the ground ----------
// The part of the ground (hole metres) under a box on the board: x across,
// top and bottom as they land at tilt phi (a flatter tilt shows more).
export function groundBox(fit, b, phi = PHI0) {
  const c = Math.cos(phi), k = fit.k;
  return {
    u0: fit.uc + (b.x0 - 300) / k, u1: fit.uc + (b.x1 - 300) / k,
    v0: fit.vT + (b.top - fit.oy) / (k * c), v1: fit.vT + (b.bottom - fit.oy) / (k * c),
  };
}
const ringBox = (pts) => {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const [u, v] of pts) { if (u < a) a = u; if (u > b) b = u; if (v < c) c = v; if (v > d) d = v; }
  return [a, b, c, d];
};
const meets = ([a, b, c, d], box) => b >= box.u0 && a <= box.u1 && d >= box.v0 && c <= box.v1;

// The flat drawing of the ground for a fit: the rough mown in bands, then
// every hole's woods, fairways (striped), tees, water, bunkers and greens that
// fall in the box, this hole's green with its fringe and mowing, and the
// course's heights in relief and contours where they're saved. feather (board
// units) fades its edges out. Returns { svg, osm, qld } (whether
// OpenStreetMap shapes and Queensland heights show).
export function groundSvg({ course, ch, axes, fit, id, box, phi = PHI0, relief = true, feather = 0 }) {
  const { S } = axes;
  const k = fit.k, tx = 300 - k * fit.uc, ty = fit.oy - k * fit.vT;
  const D = (pts) => smoothPathD(pts, f1);
  const holes = (course?.holes ?? []).filter(Boolean);
  if (ch && !holes.includes(ch)) holes.push(ch);
  const mine = (h) => h === ch || (!!ch && ((h.features && h.features === ch.features) || (h.shape && h.shape === ch.shape)));
  const out = { woods: '', fw: '', tee: '', water: '', sand: '', greens: '' };
  // Every hole's trees, drawn together once all are gathered (treeLayer's union).
  const forest = { woods: [], clearings: [], treeRows: [], trees: [] };
  const fwD = [];
  let osm = false, mineDone = false;
  const inBox = ([u, v]) => u > box.u0 && u < box.u1 && v > box.v0 && v < box.v1;
  for (const h of holes) {
    const isMe = mine(h);
    if (isMe && mineDone) continue;
    if (isMe) mineDone = true;
    const fe = h.features;
    const near = (r) => { const pts = previewRing(r).map(S); return pts.length > 2 && meets(ringBox(pts), box) ? pts : null; };
    if (fe) {
      const keep = (list) => (list ?? []).filter((r) => near(r));
      const woods = keep(fe.woods);
      // A clearing only with its own hole's woods (each hole's are cut to the
      // same box), or it would wind on its own and fill.
      if (woods.length) { forest.woods.push(...woods); forest.clearings.push(...keep(fe.clearings)); }
      forest.treeRows.push(...keep(fe.treeRows));
      forest.trees.push(...(fe.trees ?? []).filter(([lat, lon]) => inBox(S({ lat, lon }))));
      for (const r of fe.fairways ?? []) { const p = near(r); if (p) { const d = D(p); fwD.push(d); out.fw += `<path class="rw-fw" d="${d}"/>`; osm = true; } }
      for (const r of fe.tees ?? []) { const p = near(r); if (p) { out.tee += `<path class="rw-tee" d="${D(p)}"/>`; osm = true; } }
      for (const r of fe.water ?? []) { const p = near(r); if (p) { out.water += `<path class="rw-water" d="${D(p)}"/>`; osm = true; } }
    }
    if (isMe && !fe?.fairways?.length) {
      const est = estimateFairway(h);
      const p = est && near(est);
      if (p) { const d = D(p); fwD.push(d); out.fw += `<path class="rw-fw est" d="${d}"/>`; }
    }
    for (const r of fe?.bunkers ?? h.shape?.bunkers ?? []) { const p = near(r); if (p) { out.sand += `<path class="rw-sand" d="${D(p)}"/>`; if (fe) osm = true; } }
    if (!isMe) {
      if (h.shape?.polygon) { const p = near(h.shape.polygon); if (p) out.greens += `<path class="rw-green2" d="${D(p)}"/>`; }
      else if (h.green && inBox(S(h.green))) { const [u, v] = S(h.green); out.greens += `<circle class="rw-green2" cx="${f1(u)}" cy="${f1(v)}" r="${f1(greenRadius(h))}"/>`; }
    }
  }
  out.woods = treeLayer(forest, S, { union: true });
  if (out.woods) osm = true;
  // This hole's green: a fringe (a wide stroke of its shape), the surface, the
  // mowing across it and a light edge. A green with only a point is a circle.
  const gp = ch?.shape?.polygon ? previewRing(ch.shape.polygon).map(S) : null;
  const gd = gp?.length > 2 ? D(gp) : null;
  const r0 = greenRadius(ch);
  const gEl = (cls, extra = '') => (gd ? `<path class="${cls}" d="${gd}"${extra}/>` : `<circle class="${cls}" cx="0" cy="0" r="${f1(r0)}"${extra}/>`);
  const green = gEl('rw-fringe') + gEl('rw-green', ` fill="url(#${id}g)"`) + gEl('rw-mow', ` fill="url(#${id}m)"`) + gEl('rw-gedge');
  const W = box.u1 - box.u0, H = box.v1 - box.v0;
  const rect = (extra) => `<rect x="${f1(box.u0)}" y="${f1(box.v0)}" width="${f1(W)}" height="${f1(H)}"${extra}/>`;
  const sc = (Math.round(k * 1e4) / 1e4).toString();
  // Mown across the line of play.
  const across = `patternTransform="rotate(${f1((axes.yaw ?? 0) / DEG)})"`;
  let defs = `<pattern id="${id}b" patternUnits="userSpaceOnUse" width="60" height="34" ${across}><rect width="60" height="17" class="rw-band"/></pattern>
    <pattern id="${id}s" patternUnits="userSpaceOnUse" width="30" height="24" ${across}><rect width="30" height="12" class="rw-stripe"/></pattern>
    <pattern id="${id}m" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(38)"><rect width="2" height="4" class="rw-mown"/></pattern>
    <radialGradient id="${id}g" cx=".42" cy=".38" r=".75">${stops([[0, 'var(--rw-green-1)'], [1, 'var(--rw-green-2)']])}</radialGradient>
    ${fwD.length ? `<clipPath id="${id}f"><path d="${fwD.join('')}"/></clipPath>` : ''}`;
  const ground = `<g transform="matrix(${sc} 0 0 ${sc} ${f1(tx)} ${f1(ty)})">
    ${rect(' class="rw-rough"')}${rect(` fill="url(#${id}b)"`)}
    ${out.woods}${out.fw}${fwD.length ? rect(` fill="url(#${id}s)" clip-path="url(#${id}f)"`) : ''}
    ${out.tee}${out.water}${out.sand}${out.greens}${green}
  </g>`;
  // The course's heights: shaded relief over everything, then contour lines.
  let rel = '', qld = false;
  if (relief && course?.terrain?.z) {
    try {
      const { M } = axes;
      const a = k * M[0], c = k * M[1], b = k * M[2], d = k * M[3];
      const fitR = { O: axes.O, E: (x, y) => [a * x + c * y + tx, b * x + d * y + ty], matrix: [a, b, c, d, tx, ty], key: `rv:${id}:${ch?.n ?? ''}:${k.toFixed(4)}:${axes.th.toFixed(4)}:${axes.yaw.toFixed(4)}:${tx.toFixed(1)}:${ty.toFixed(1)}` };
      const R = reliefData(course, fitR, { max: 220, most: 18 });
      if (R) {
        const href = reliefImage(R);
        if (href) rel += `<image class="rw-relief" href="${href}" x="0" y="0" width="${R.g.W}" height="${R.g.H}" preserveAspectRatio="none" transform="matrix(${R.matrix.map((v) => v.toFixed(4)).join(' ')})"/>`;
        const X0 = 300 + k * (box.u0 - fit.uc), X1 = 300 + k * (box.u1 - fit.uc);
        const Y0 = fit.oy + k * (box.v0 - fit.vT), Y1 = fit.oy + k * (box.v1 - fit.vT);
        const inView = (l) => l.some(([x, y]) => x > X0 && x < X1 && y > Y0 && y < Y1);
        rel += R.levels.map((lv) => {
          const lines = lv.lines.filter(inView);
          return lines.length ? `<g class="rw-ct${lv.index ? ' ix' : ''}">${lines.map((l) => `<path d="M${l.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}"/>`).join('')}</g>` : '';
        }).join('');
        qld = !!rel;
      }
    } catch { rel = ''; }
  }
  let body = ground + rel;
  if (feather > 0) {
    // Fades the edges out: one mask across, one down (the tilt squashes it, so it's taller here).
    const X0 = 300 + k * (box.u0 - fit.uc), X1 = 300 + k * (box.u1 - fit.uc);
    const Y0 = fit.oy + k * (box.v0 - fit.vT), Y1 = fit.oy + k * (box.v1 - fit.vT);
    const fx = Math.min(0.45, feather / (X1 - X0)), fy = Math.min(0.45, feather / Math.cos(phi) / (Y1 - Y0));
    const edge = (f) => stops([[0, '#fff', 0], [f, '#fff', 1], [1 - f, '#fff', 1], [1, '#fff', 0]]);
    const area = `x="${f1(X0)}" y="${f1(Y0)}" width="${f1(X1 - X0)}" height="${f1(Y1 - Y0)}"`;
    defs += `<linearGradient id="${id}kx" gradientUnits="userSpaceOnUse" x1="${f1(X0)}" y1="0" x2="${f1(X1)}" y2="0">${edge(fx)}</linearGradient>
      <linearGradient id="${id}ky" gradientUnits="userSpaceOnUse" x1="0" y1="${f1(Y0)}" x2="0" y2="${f1(Y1)}">${edge(fy)}</linearGradient>
      <mask id="${id}mx" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="url(#${id}kx)"/></mask>
      <mask id="${id}my" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="url(#${id}ky)"/></mask>`;
    body = `<g mask="url(#${id}mx)"><g mask="url(#${id}my)">${body}</g></g>`;
  }
  return { svg: `<defs>${defs}</defs>${body}`, osm, qld };
}

// ---------- drawing bits ----------
const pathOf = (pts) => `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}`;
const ARC_N = 26;
const CLOTH = '<svg viewBox="0 0 46 28" aria-hidden="true"><path d="M0 1C10 -1 18 5 28 3S40 2 46 4L44 23C36 21 28 25 18 24S6 21 0 23Z"/></svg>';
const flagAt = (x, y, w) => `<i class="flag rw-flag" style="left:${X(x)};top:${Y(y)};width:${X(w)};height:${Y(w * 0.62)}">${CLOTH}</i>`;
const tagHtml = (text, x0, w, y, cls = '') => `<g class="rw-tag${cls}" transform="translate(${f1(x0)} ${f1(y)})"><rect x="0" y="-10" width="${f1(w)}" height="20" rx="10"/><text x="${f1(w / 2)}" y="4.4">${esc(text)}</text></g>`;
// A tag rises a little as it fades in (f 0..1), drawn at its place x0, y.
const tagMove = (fx, el, x0, y, f) => {
  if (!el) return;
  fx.put(el, 'opacity', f.toFixed(3));
  fx.attr(el, 'transform', `translate(${f1(x0)} ${f1(y + (1 - ease.out3(f)) * 7)})`);
};
// A pop: grows past full size and settles (f 0..1).
const pop = (f) => (f <= 0 ? 0 : f >= 1 ? 1 : ease.out3(f) * (1 + 0.35 * Math.sin(Math.PI * f)));

// The arc of a shot through the air, the ground under it, and its run out,
// on the board at camera C.
function shotGeometry(sh, C) {
  const air = [];
  for (let j = 0; j <= ARC_N; j++) {
    const u = j / ARC_N;
    air.push(C.at(sh.g0[0] + (sh.gL[0] - sh.g0[0]) * u, sh.g0[1] + (sh.gL[1] - sh.g0[1]) * u, sh.H * loft(u)));
  }
  const cum = [0];
  for (let j = 1; j < air.length; j++) cum.push(cum[j - 1] + Math.hypot(air[j][0] - air[j - 1][0], air[j][1] - air[j - 1][1]));
  const trk = [C.at(...sh.g0), C.at(...sh.gL)];
  const roll = sh.g1 ? [C.at(...sh.gL), C.at(...sh.g1)] : null;
  const len = (p) => Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) || 1;
  return { air, cum, L: cum.at(-1) || 1, trk, Lt: len(trk), roll, Lr: roll ? len(roll) : 1, end: sh.g1 ? C.at(...sh.g1) : C.at(...sh.g0) };
}
// The length of an arc drawn once the ball is u of the way along it.
const arcAt = (geo, u) => {
  const x = clamp(u) * ARC_N, j = Math.min(ARC_N - 1, Math.floor(x)), f = x - j;
  return geo.cum[j] + (geo.cum[j + 1] - geo.cum[j]) * f;
};

const LIE_CLS = { fairway: 'fw', green: 'gr', rough: 'ro', bunker: 'bk', water: 'wa', tee: 'fw' };
const lieCls = (sh) => `l-${LIE_CLS[sh.lie] ?? 'un'}${sh.penalty ? ' pen' : ''}`;
const tagText = (sh) => (sh.dist == null || sh.dist < 3 ? null : `${sh.club ? `${sh.club} · ` : ''}${Math.round(sh.dist)} m`);
export const puttWord = (n) => (n === 0 ? 'Holed' : `${n} putt${n === 1 ? '' : 's'}`);

// ---------- the hole scene ----------
function holeParts({ course, ch, dh, hs, axes, link }) {
  const id = 'rwa', S = axes.S;
  const keys = [];
  for (const s of dh?.shots ?? []) { if (s.start) keys.push(S(s.start)); if (s.end) keys.push(S(s.end)); }
  if (ch?.shape?.polygon) for (const p of previewRing(ch.shape.polygon)) keys.push(S(p));
  else { const r = greenRadius(ch); keys.push([-r, -r], [r, r]); }
  if (ch?.tee) keys.push(S(ch.tee));
  for (const p of holeLine(ch) ?? []) keys.push(S(p));
  const fit = fitHole(keys, HOLE_FRAME, { phi: PHI0 });
  const tray = trayFor(hs ?? {}, ch);
  const pin = tray.pin ? S(tray.pin) : [0, 0];
  const plan = replayPlan(dh, axes, { pin });
  const n = plan.shots.length;
  const G = groundSvg({ course, ch, axes, fit, id, box: groundBox(fit, HOLE_BOX, PHI0) });
  const C0 = camera(fit, PHI0);
  const geos = plan.shots.map((sh) => shotGeometry(sh, C0));
  const pin0 = C0.at(...pin);
  // Tags: placed once, at the opening tilt, so they don't swap sides as the view moves.
  const items = plan.shots.map((sh, i) => {
    const text = tagText(sh);
    if (!text) return null;
    const [x, y] = geos[i].end;
    const right = sh.g1 ? sh.g1[0] - sh.g0[0] : 0;
    return { x, y, text, pref: Math.abs(right) > 6 ? Math.sign(right) : x >= 300 ? 1 : -1 };
  });
  const cupText = plan.cup ? puttWord(plan.cup.putts) : null;
  items.push(cupText ? { x: pin0[0], y: pin0[1] - 7, text: cupText, pref: pin0[0] >= 300 ? 1 : -1, dys: [0, 24, 48] } : null);
  // Clear of the flag.
  const lay = tagLayout(items, { avoid: [[pin0[0] - 3, pin0[1] - FLAG_UP.hole - 2, pin0[0] + CLOTH_W.hole + 3, pin0[1] - FLAG_UP.hole + CLOTH_W.hole * 0.62 + 2]] });
  const tee = plan.shots[0]?.g0 ?? (ch?.tee ? S(ch.tee) : null);
  const teeMarks = tee ? [-5.5, 5.5].map((dx) => `<g transform="translate(${C0.at(tee[0] + dx, tee[1] + 2).map(f1).join(' ')})"><ellipse class="rw-msh" cx="2.4" cy="1.3" rx="4.6" ry="1.8"/><circle cy="-2.2" r="3" fill="url(#${id}-mk)"/></g>`).join('') : '';
  const shotEls = plan.shots.map((sh, i) => {
    const g = geos[i], d = pathOf(g.air);
    return `<g class="rw-sh ${lieCls(sh)}"><path class="rw-trk" d="${pathOf(g.trk)}"/>${g.roll ? `<path class="rw-roll" d="${pathOf(g.roll)}"/>` : ''}<path class="rw-arc-u" d="${d}"/><path class="rw-glow" d="${d}"/><path class="rw-arc" d="${d}"/></g>`;
  }).join('');
  const dotEls = plan.shots.map((sh, i) => `<g class="rw-dot ${lieCls(sh)}" transform="translate(${geos[i].end.map(f1).join(' ')})"><circle r="4.4"/></g>`).join('');
  const tagEls = items.map((it, i) => (it && lay[i].show ? tagHtml(it.text, lay[i].x0, lay[i].w, it.y + lay[i].dy, i === n ? ' putts' : '') : '<g class="rw-tag" hidden></g>')).join('');
  const t0 = tee ? C0.at(tee[0], tee[1], 0.5) : [-99, -99];
  const html = `<div class="scn rvs rvs-hole" data-scene="hole">
    <div class="scn-art">
      <div class="ly mv rw-cam">
        <div class="ly rw-ground" style="transform-origin:50% ${f1((fit.oy / AH) * 100)}%;transform:scaleY(${Math.cos(PHI0).toFixed(4)})">${svg(G.svg)}</div>
        <div class="ly rw-air">${svg(`<defs>${ballGrad(`${id}-ball`)}<radialGradient id="${id}-mk" cx=".35" cy=".3" r=".8">${stops([[0, '#fff'], [0.45, 'var(--rw-mark-1)'], [1, 'var(--rw-mark-2)']])}</radialGradient></defs>
          <g class="rw-teem">${teeMarks}</g>
          ${plan.cup ? `<path class="rw-cupline" d="${pathOf([C0.at(...plan.cup.a), pin0])}"/>` : ''}
          <g class="rw-shots">${shotEls}</g>
          <ellipse class="rw-cup" cx="${f1(pin0[0])}" cy="${f1(pin0[1])}" rx="2.8" ry="1.5"/>
          <path class="rw-pole" d="M${f1(pin0[0])} ${f1(pin0[1])}V${f1(pin0[1] - FLAG_UP.hole)}"/>
          <g class="rw-dots">${dotEls}</g>
          <circle class="rw-ring" r="0"/>
          <ellipse class="rw-bsh" rx="4" ry="1.7" cx="${f1(t0[0] + 1)}" cy="${f1(t0[1] + 1.5)}"/>
          <circle class="rw-ball" r="3.6" fill="url(#${id}-ball)" cx="${f1(t0[0])}" cy="${f1(t0[1])}"${n ? '' : ' hidden'}/>
          <g class="rw-tags">${tagEls}</g>`)}
          ${flagAt(pin0[0] + 0.6, pin0[1] - FLAG_UP.hole, CLOTH_W.hole)}
        </div>
      </div>
    </div>
  </div>`;

  // ---- moving it ----
  let replayFrom = 0, want = false, painted = null, phiNow = PHI0, geosNow = geos, C = C0;
  const geoAt = new Map([[PHI0.toFixed(4), geos]]);
  // Everything that stands off the ground, for this tilt.
  function place(el, fx, phi) {
    const key = phi.toFixed(4);
    if (!geoAt.has(key)) { if (geoAt.size > 32) geoAt.clear(); const Cx = camera(fit, phi); geoAt.set(key, plan.shots.map((sh) => shotGeometry(sh, Cx))); }
    C = camera(fit, phi); geosNow = geoAt.get(key); phiNow = phi;
    $$(el, '.rw-sh').forEach((q, i) => {
      const g = geosNow[i], d = pathOf(g.air);
      fx.attr($(q, '.rw-trk'), 'd', pathOf(g.trk));
      if (g.roll) fx.attr($(q, '.rw-roll'), 'd', pathOf(g.roll));
      fx.attr($(q, '.rw-arc-u'), 'd', d); fx.attr($(q, '.rw-glow'), 'd', d); fx.attr($(q, '.rw-arc'), 'd', d);
    });
    const p = C.at(...pin);
    fx.attr($(el, '.rw-pole'), 'd', `M${f1(p[0])} ${f1(p[1])}V${f1(p[1] - FLAG_UP.hole)}`);
    const cup = $(el, '.rw-cup');
    fx.attr(cup, 'cx', f1(p[0])); fx.attr(cup, 'cy', f1(p[1]));
    const flag = $(el, '.rw-flag');
    fx.put(flag, 'left', X(p[0] + 0.6)); fx.put(flag, 'top', Y(p[1] - FLAG_UP.hole));
    if (plan.cup) fx.attr($(el, '.rw-cupline'), 'd', pathOf([C.at(...plan.cup.a), p]));
    if (tee) $$(el, '.rw-teem > g').forEach((m, j) => fx.attr(m, 'transform', `translate(${C.at(tee[0] + (j ? 5.5 : -5.5), tee[1] + 2).map(f1).join(' ')})`));
  }
  // Where each tag sits now (its finish moves with the tilt; its side doesn't).
  const tagY = (i) => (i === n ? C.at(...pin)[1] - 7 : geosNow[i].end[1]) + (lay[i]?.dy ?? 0);

  // The replay at t ms (Infinity: all done).
  function paint(el, fx, t) {
    const dots = $$(el, '.rw-dot'), tags = $$(el, '.rw-tags > .rw-tag');
    const ball = $(el, '.rw-ball'), bsh = $(el, '.rw-bsh'), ring = $(el, '.rw-ring');
    let bx = null, by = 0, bh = 0, br = 3.6, sx = 0, sy = 0, ringAt = null, ringF = 1;
    $$(el, '.rw-sh').forEach((q, i) => {
      const s = plan.shots[i], g = geosNow[i];
      const fFly = s.fly ? clamp((t - s.ts) / s.fly) : t >= s.ts ? 1 : 0;
      const u = airEase(fFly), shown = arcAt(g, u);
      for (const k of ['.rw-arc', '.rw-glow', '.rw-arc-u']) {
        const p = $(q, k);
        fx.put(p, 'strokeDasharray', `${f1(g.L + 2)} ${f1(g.L + 12)}`);
        fx.put(p, 'strokeDashoffset', f1(g.L + 2 - shown));
      }
      fx.put($(q, '.rw-trk'), 'strokeDasharray', `${f1(g.Lt * u)} ${f1(g.Lt + 10)}`);
      fx.put($(q, '.rw-glow'), 'opacity', (t < s.ts ? 0 : t < s.tl ? 1 : clamp(1 - (t - s.tl) / 520)).toFixed(3));
      const fRoll = s.roll ? clamp((t - s.tl) / s.roll) : t >= s.tl ? 1 : 0;
      const r = rollEase(fRoll);
      if (g.roll) fx.put($(q, '.rw-roll'), 'strokeDasharray', `${f1(g.Lr * r)} ${f1(g.Lr + 10)}`);
      // The ball: in the air, then running out.
      if (t >= s.ts && t < s.te + 1) {
        if (t < s.tl) {
          const gu = s.g0[0] + (s.gL[0] - s.g0[0]) * u, gv = s.g0[1] + (s.gL[1] - s.g0[1]) * u;
          bh = s.H * loft(u);
          [bx, by] = C.at(gu, gv, bh);
          br = 3.6 + Math.min(3, bh * 0.07);
          [sx, sy] = C.at(gu + bh * SUN[0], gv + bh * SUN[1]);
        } else if (s.g1) {
          const gu = s.gL[0] + (s.g1[0] - s.gL[0]) * r, gv = s.gL[1] + (s.g1[1] - s.gL[1]) * r;
          [bx, by] = C.at(gu, gv); bh = 0; br = 3.6;
          [sx, sy] = C.at(gu + 0.5, gv + 0.4);
        }
      }
      if (s.fly && t >= s.tl && t < s.tl + 560) { ringAt = C.at(...s.gL); ringF = (t - s.tl) / 560; }
      // Where it stopped: a dot that pops up, and its tag.
      const sc = t < s.te ? 0 : pop((t - s.te) / 300);
      fx.attr(dots[i], 'transform', `translate(${g.end.map(f1).join(' ')})${sc < 1 ? ` scale(${sc.toFixed(3)})` : ''}`);
      if (lay[i]?.show) tagMove(fx, tags[i], lay[i].x0, tagY(i), clamp((t - s.te - 80) / 340));
    });
    // Into the cup.
    if (plan.cup) {
      const cu = plan.cup;
      const f = clamp((t - cu.ts) / (cu.te - cu.ts)), r = rollEase(f);
      const a = C.at(...cu.a), b = C.at(...cu.b), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      fx.put($(el, '.rw-cupline'), 'strokeDasharray', `${f1(L * r)} ${f1(L + 10)}`);
      if (t >= cu.ts && t < cu.te + 220) {
        const k2 = t < cu.te ? r : 1;
        bx = a[0] + (b[0] - a[0]) * k2; by = a[1] + (b[1] - a[1]) * k2; bh = 0;
        br = t < cu.te ? 3.6 : 3.6 * (1 - clamp((t - cu.te) / 220) * 0.7);
        sx = bx + 0.5; sy = by + 0.4;
      }
      if (t >= cu.te && t < cu.te + 600) { ringAt = b; ringF = (t - cu.te) / 600; }
      if (lay[n]?.show) tagMove(fx, tags[n], lay[n].x0, tagY(n), clamp((t - cu.te - 120) / 360));
    }
    // Before the first shot the ball waits on the tee.
    const first = plan.shots[0];
    if (bx == null && first && t < first.ts) { [bx, by] = C.at(first.g0[0], first.g0[1], 0.5); bh = 0.5; br = 3.6; [sx, sy] = C.at(first.g0[0] + 0.6, first.g0[1] + 0.5); }
    fx.put(ball, 'opacity', bx == null ? '0' : '1');
    fx.put(bsh, 'opacity', bx == null ? '0' : (0.55 * (1 - clamp(bh / 60))).toFixed(3));
    if (bx != null) {
      fx.attr(ball, 'cx', f1(bx)); fx.attr(ball, 'cy', f1(by)); fx.attr(ball, 'r', br.toFixed(2));
      const rr = 3.8 + bh * 0.05;
      fx.attr(bsh, 'cx', f1(sx)); fx.attr(bsh, 'cy', f1(sy)); fx.attr(bsh, 'rx', f1(rr)); fx.attr(bsh, 'ry', f1(rr * 0.42));
    }
    if (ringAt) { fx.attr(ring, 'cx', f1(ringAt[0])); fx.attr(ring, 'cy', f1(ringAt[1])); fx.attr(ring, 'r', f1(3 + 15 * ease.out3(clamp(ringF)))); }
    fx.put(ring, 'opacity', ringAt ? (0.85 * (1 - clamp(ringF))).toFixed(3) : '0');
  }

  let holeEl = null;
  const scene = {
    sinks: false,
    update(el, fx, info) {
      holeEl = el;
      const { p, since = 0, still, leave = 0 } = info;
      const e = still ? 0 : clamp(leave);
      // The tilt: eases towards overhead as you read down, and meets the green's for the dive.
      const phi = still ? PHI0 : mix(mix(PHI0, PHI1, ease.smooth(span(p, TILT_AT[0], TILT_AT[1]))), PHI1, e);
      const lift = -park((still ? HOLE_PARK.still : p) - HOLE_PARK.lead, HOLE_PARK.rate) * AH;
      // Where the green is on the board now, for the dive onto it.
      const Cn = camera(fit, phi), g = Cn.at(0, 0);
      link.aX = g[0]; link.aY = g[1] + lift;
      const m = dive(link, e).a;
      const cam = $(el, '.rw-cam');
      fx.put(cam, 'transformOrigin', `${f1((g[0] / 600) * 100)}% ${f1((g[1] / AH) * 100)}%`);
      fx.put(cam, 'transform', `translate3d(${f1((m.dx / 600) * 100)}%, ${f1(((lift + m.dy) / AH) * 100)}%, 0)${e > 0.001 ? ` scale(${m.s.toFixed(4)})` : ''}`);
      fx.put($(el, '.rw-ground'), 'transform', `scaleY(${Cn.c.toFixed(4)})`);
      // The shots and tags fade as the dive starts (the green's own come in as it ends).
      fx.put($(el, '.rw-air'), 'opacity', (1 - ease.smooth(span(e, 0, 0.45))).toFixed(3));
      // The replay.
      if (want) { want = false; replayFrom = since - REPLAY.start + 240; fx.hold?.(plan.total + 1600); }
      const t = still ? Infinity : since - REPLAY.start - replayFrom;
      const live = Number.isFinite(t) && t < plan.total + 700;
      const key = `${phi.toFixed(4)}|${live ? Math.round(t) : 'done'}`;
      if (key !== painted) {
        if (phi !== phiNow || painted == null) place(el, fx, phi);
        painted = key;
        paint(el, fx, live ? t : Infinity);
      }
      return live && n > 0;
    },
  };
  // The tray changed the putt count: the tag at the cup says so (it keeps the
  // side it was placed on).
  function setCount(count) {
    const tag = holeEl?.querySelector('.rw-tag.putts');
    if (!tag || !items[n]) return;
    tag.style.display = count > 0 ? '' : 'none';
    if (!(count > 0)) return;
    const text = puttWord(count), w = tagWidth(text), at = lay[n];
    const x0 = at.side < 0 ? at.x0 + at.w - w : at.x0;
    tag.setAttribute('transform', `translate(${f1(x0)} ${f1(tagY(n))})`);
    tag.querySelector('rect').setAttribute('width', f1(w));
    const tx = tag.querySelector('text');
    tx.setAttribute('x', f1(w / 2));
    tx.textContent = text;
    lay[n] = { ...at, x0, w };
    painted = null;
  }
  return { html, scene, fit, osm: G.osm, qld: G.qld, plan, replay: () => { want = true; }, setCount, replayMs: n ? REPLAY.start + plan.total : 0 };
}

// ---------- the green scene ----------
// The putts from the tray in hole metres: each from its spot to the next (the
// last to the pin), and their timing (ms from when they start): the approach
// drops in, each putt rolls (longer ones for longer), and the last drops.
export function puttPlan({ hs, ch, dh, axes, from = null }) {
  const S = axes.S;
  const tray = trayFor(hs ?? {}, ch);
  const spots = displaySpots(tray, from);
  const lens = puttLengths(tray, spots);
  const pin = tray.pin ? S(tray.pin) : null;
  const pts = spots.map((s) => (s ? S(s) : null));
  const putts = [];
  pts.forEach((a, i) => {
    const b = i + 1 < pts.length ? pts[i + 1] : pin;
    if (!a || !b) return;
    putts.push({ n: i + 1, a, b, len: lens[i], last: i === pts.length - 1 });
  });
  // Where the approach came down: the first putt, the ball marked on the
  // green, or (holed from off the green) the cup.
  const greenPos = hs?.greenPos ? S(hs.greenPos) : null;
  const land = pts[0] ?? greenPos ?? (dh?.complete && dh.putts === 0 ? pin : null);
  const lastStart = dh?.shots?.length && dh.shots.at(-1).start ? S(dh.shots.at(-1).start) : null;
  let back = lastStart && land ? [lastStart[0] - land[0], lastStart[1] - land[1]] : [0, 1];
  const bl = Math.hypot(back[0], back[1]) || 1;
  back = [back[0] / bl, back[1] / bl];
  let t = 0;
  const drop = land ? { at: land, from: [land[0] + back[0] * 7, land[1] + back[1] * 7], ts: 0, te: 640 } : null;
  if (drop) t = 980;
  for (const p of putts) {
    const m = p.len?.m ?? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
    p.ts = t; p.te = t + 680 + 230 * Math.sqrt(Math.min(m, 20)); t = p.te + 340;
  }
  const holed = !!(pin && ((putts.length && putts.at(-1).last) || (drop && !putts.length && dh?.complete && dh.putts === 0)));
  const sink = holed ? (putts.length ? putts.at(-1).te : drop.te) : null;
  return { pin, putts, spots: pts, drop, holed, sink, total: (sink ?? putts.at(-1)?.te ?? drop?.te ?? 0) + 700, count: tray.putts.length };
}

function greenParts({ course, ch, dh, hs, axes, link, from }) {
  const id = 'rwb', S = axes.S;
  let pp = puttPlan({ hs, ch, dh, axes, from });
  const keys = [];
  if (ch?.shape?.polygon) for (const p of previewRing(ch.shape.polygon)) keys.push(S(p));
  else { const r = greenRadius(ch); keys.push([-r, -r], [r, r]); }
  for (const p of pp.spots) if (p) keys.push(p);
  if (pp.pin) keys.push(pp.pin);
  const fit = fitHole(keys, GREEN_FRAME, { phi: PHI1, kMax: 13, kMin: 2.5, padU: 7, padV: 6 });
  const G = groundSvg({ course, ch, axes, fit, id, box: groundBox(fit, GREEN_BOX, PHI1), phi: PHI1, feather: GREEN_BOX.feather });
  const C = camera(fit, PHI1);
  const R0 = Math.max(4.2, fit.k * 0.42);            // the ball (bigger than life, so it reads)
  const cupR = Math.max(5.6, fit.k * 0.78);
  const airSvg = (P) => {
    const pin = P.pin ? C.at(...P.pin) : null;
    const lines = P.putts.map((p) => `<path class="rw-pl" d="${pathOf([C.at(...p.a), C.at(...p.b)])}"/>`).join('');
    // A putt that starts on top of an earlier one's marker gets a dot, not a
    // second number over the first.
    const seen = [];
    const marks = P.putts.map((p) => {
      const q = C.at(...p.a), near = seen.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 16);
      seen.push(q);
      return `<g class="rw-pm${near ? ' sm' : ''}" transform="translate(${q.map(f1).join(' ')})">${near ? '<circle r="3.2"/>' : `<circle r="7.4"/><text y="3.5">${p.n}</text>`}</g>`;
    }).join('');
    const items = P.putts.map((p) => {
      const a = C.at(...p.a), b = C.at(...p.b);
      const text = p.len ? `${p.len.approx ? '~' : ''}${p.len.m < 10 ? p.len.m.toFixed(1) : Math.round(p.len.m)} m` : null;
      if (!text || Math.hypot(b[0] - a[0], b[1] - a[1]) < 34) return null;
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, text, pref: b[0] >= a[0] ? -1 : 1 };
    });
    const lay = tagLayout(items, { lo: 100, hi: 500, gapX: 12, avoid: pin ? [[pin[0] - 3, pin[1] - FLAG_UP.green - 2, pin[0] + CLOTH_W.green + 3, pin[1] + 4]] : [] });
    const tags = items.map((it, i) => (it && lay[i].show ? tagHtml(it.text, lay[i].x0, lay[i].w, it.y) : '<g class="rw-tag" hidden></g>')).join('');
    const land = P.drop ? C.at(...P.drop.at) : null;
    return { lay, items, svg: svg(`<defs>${ballGrad(`${id}-ball`)}</defs>
      ${pin ? `<ellipse class="rw-cup" cx="${f1(pin[0])}" cy="${f1(pin[1])}" rx="${f1(cupR)}" ry="${f1(cupR * C.c * 0.62)}"/>` : ''}
      <g class="rw-pls">${lines}</g><g class="rw-pms">${marks}</g>
      <circle class="rw-ring" r="0"/>
      <ellipse class="rw-bsh" rx="${f1(R0 * 1.1)}" ry="${f1(R0 * 0.5)}" cx="${land ? f1(land[0] + 2) : -99}" cy="${land ? f1(land[1] + 1.5) : -99}"/>
      <circle class="rw-ball" r="${f1(R0)}" fill="url(#${id}-ball)" cx="${land ? f1(land[0]) : -99}" cy="${land ? f1(land[1]) : -99}"/>
      ${pin ? `<path class="rw-pole" d="M${f1(pin[0])} ${f1(pin[1])}V${f1(pin[1] - FLAG_UP.green)}"/>` : ''}
      <g class="rw-tags">${tags}</g>`) + (pin ? flagAt(pin[0] + 1, pin[1] - FLAG_UP.green, CLOTH_W.green) : '') };
  };
  let air = airSvg(pp);
  const html = `<div class="scn rvs rvs-green" data-scene="green">
    <div class="scn-art">
      <div class="ly mv rw-cam">
        <div class="ly rw-ground" style="transform-origin:50% ${f1((fit.oy / AH) * 100)}%;transform:scaleY(${Math.cos(PHI1).toFixed(4)})">${svg(G.svg)}</div>
        <div class="ly rw-air">${air.svg}</div>
      </div>
    </div>
  </div>`;

  let start = null, done = false, painted = null;
  function paint(el, fx, t) {
    const P = pp;
    const ball = $(el, '.rw-ball'), bsh = $(el, '.rw-bsh'), ring = $(el, '.rw-ring');
    const lines = $$(el, '.rw-pl'), marks = $$(el, '.rw-pm'), tags = $$(el, '.rw-tags > .rw-tag');
    let bx = null, by = 0, bh = 0, ringAt = null, ringF = 1, sunk = 0;
    if (P.drop && t >= 0) {
      const d = P.drop;
      // Falls in along the approach, hops once, then sits.
      if (t < (P.putts[0]?.ts ?? d.te + 400)) {
        const f = clamp((t - d.ts) / (d.te - d.ts)), m = ease.out3(f);
        const gu = d.from[0] + (d.at[0] - d.from[0]) * m, gv = d.from[1] + (d.at[1] - d.from[1]) * m;
        bh = f < 1 ? 9 * (1 - f * f) : 0.5 * Math.max(0, Math.sin(Math.PI * clamp((t - d.te) / 260)));
        [bx, by] = C.at(gu, gv, bh);
      }
      if (t >= d.te && t < d.te + 560) { ringAt = C.at(...d.at); ringF = (t - d.te) / 560; }
    }
    P.putts.forEach((p, i) => {
      const a = C.at(...p.a), b = C.at(...p.b), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const r = rollEase(clamp((t - p.ts) / (p.te - p.ts)));
      fx.put(lines[i], 'strokeDasharray', `${f1(L * r)} ${f1(L + 10)}`);
      const sc = pop((t - p.ts + 120) / 320);
      fx.attr(marks[i], 'transform', `translate(${a.map(f1).join(' ')})${sc < 1 ? ` scale(${sc.toFixed(3)})` : ''}`);
      if (t >= p.ts && t < p.te + (p.last ? 1 : 360)) { bx = a[0] + (b[0] - a[0]) * r; by = a[1] + (b[1] - a[1]) * r; bh = 0; }
      if (air.lay[i]?.show) tagMove(fx, tags[i], air.lay[i].x0, air.items[i].y, clamp((t - p.te - 60) / 340));
    });
    if (P.holed && t >= P.sink) {
      sunk = clamp((t - P.sink) / 240);
      const q = C.at(...P.pin);
      if (sunk < 1) { bx = q[0]; by = q[1]; bh = 0; } else bx = null;
      if (t < P.sink + 640) { ringAt = q; ringF = (t - P.sink) / 640; }
    }
    // Before it starts the ball isn't here; between putts and once it's done
    // (unless holed) it sits where it stopped.
    if (bx == null && t >= 0 && !(P.holed && t >= P.sink)) {
      const rest = P.putts.length ? P.putts.findLast((p) => t >= p.te)?.b ?? P.putts[0].a : P.drop?.at;
      if (rest) [bx, by] = C.at(...rest);
    }
    fx.put(ball, 'opacity', bx == null ? '0' : '1');
    fx.put(bsh, 'opacity', bx == null ? '0' : (0.5 * (1 - clamp(bh / 12)) * (1 - sunk)).toFixed(3));
    if (bx != null) {
      fx.attr(ball, 'cx', f1(bx)); fx.attr(ball, 'cy', f1(by));
      fx.attr(ball, 'r', f1(R0 * (1 - sunk * 0.6) * (1 + Math.min(0.4, bh * 0.04))));
      // Its shadow stays on the ground under it, off to one side.
      const gy = by + bh * fit.k * C.s;
      fx.attr(bsh, 'cx', f1(bx + 1.6 + bh * fit.k * SUN[0])); fx.attr(bsh, 'cy', f1(gy + 1.4 + bh * fit.k * SUN[1] * C.c));
    }
    if (ringAt) { fx.attr(ring, 'cx', f1(ringAt[0])); fx.attr(ring, 'cy', f1(ringAt[1])); fx.attr(ring, 'r', f1(6 + 24 * ease.out3(clamp(ringF)))); }
    fx.put(ring, 'opacity', ringAt ? (0.85 * (1 - clamp(ringF))).toFixed(3) : '0');
  }

  let sceneEl = null, stale = false;
  // The putts' layer, redrawn after a tray edit (now, or when next shown).
  const sync = (el) => {
    if (!stale) return;
    stale = false;
    const layer = el.querySelector('.rw-air');
    if (layer) layer.innerHTML = air.svg;
    memo(el).clear();
  };
  const scene = {
    settles: false,
    update(el, fx, info) {
      sceneEl = el;
      sync(el);
      const { p, since = 0, still, arrive = 1 } = info;
      const lift = -park((still ? GREEN_PARK.still : p) - GREEN_PARK.lead, GREEN_PARK.rate) * AH;
      const g = C.at(0, 0);
      link.bX = g[0]; link.bY = g[1] + lift;
      // Coming in: shrunk to the size and place of the hole scene's green, growing to its own.
      const e = still || link.aX == null ? 1 : clamp(arrive);
      const m = dive(link, e).b;
      const cam = $(el, '.rw-cam');
      fx.put(cam, 'transformOrigin', `${f1((g[0] / 600) * 100)}% ${f1((g[1] / AH) * 100)}%`);
      fx.put(cam, 'transform', `translate3d(${f1((m.dx / 600) * 100)}%, ${f1(((lift + m.dy) / AH) * 100)}%, 0)${e < 0.999 ? ` scale(${m.s.toFixed(4)})` : ''}`);
      fx.put($(el, '.rw-air'), 'opacity', ease.smooth(span(e, 0.55, 1)).toFixed(3));
      // The putts roll once the section is in.
      if (!still && !done && start == null && p >= PUTTS_AT) { start = since; fx.hold?.(pp.total + 1200); }
      const t = still || done ? Infinity : start == null ? -1 : since - start;
      const live = Number.isFinite(t) && t >= 0 && t < pp.total;
      const key = live ? Math.round(t) : t < 0 ? 'wait' : 'done';
      if (key !== painted) { painted = key; paint(el, fx, live ? t : t < 0 ? -1 : Infinity); }
      return live;
    },
  };
  // The tray changed: draw its putts, finished (the tray is over the scene by then).
  function setPutts(hs2) {
    pp = puttPlan({ hs: hs2, ch, dh, axes, from });
    air = airSvg(pp);
    done = true; painted = null; stale = true;
    if (sceneEl) sync(sceneEl);
  }
  return { html, scene, fit, osm: G.osm, qld: G.qld, plan: () => pp, setPutts };
}

// ---------- the stage ----------
// The scenes for one hole of a round, with the haze over the far side that
// both share: { html, scenes, replay(), setPutts(hs), replayMs (when the
// replay ends, ms after the page opens), shots, osm, qld, blank }.
// hs: the round's record for the hole (putts, the tray); from: where the
// putt tray looks at the green from.
export function reviewStage({ course, ch, dh, hs = null, from = null }) {
  const axes = holeAxes(ch, dh);
  const sky = '<div class="rw-sky"></div>';
  if (!axes) {
    const none = { update() {} };
    return { html: `<div class="scn rvs rvs-hole" data-scene="hole"></div><div class="scn rvs rvs-green" data-scene="green"></div>`, scenes: { hole: none, green: none }, replay() {}, setPutts() {}, replayMs: 0, shots: 0, osm: false, qld: false, blank: true };
  }
  const link = { aX: null, aY: null, bX: null, bY: null, z: 1 };
  const A = holeParts({ course, ch, dh, hs, axes, link });
  const B = greenParts({ course, ch, dh, hs, axes, link, from });
  link.z = B.fit.k / A.fit.k;
  return {
    html: A.html + B.html + sky, scenes: { hole: A.scene, green: B.scene }, link,
    replay: A.replay, setPutts: (hs2) => { B.setPutts(hs2); A.setCount(hs2?.putts ?? null); },
    replayMs: A.replayMs, shots: A.plan.shots.length, osm: A.osm || B.osm, qld: A.qld || B.qld, blank: false,
    fits: { hole: A.fit, green: B.fit }, plan: A.plan, puttPlan: B.plan,
  };
}
