// The scorecard's scenes (0.24.0). A round's own page floats over two, on the
// same 600 × 844 board as the other pages' scenes (statsart.js):
//
//   Day      the fairway from the Rounds page (roundsart.js) in the season the
//            round was played, in its weather: rain slanting in on the wind
//            under a lid of cloud, a hot day's glare, a cold day's haze; the
//            wind sets how hard the flag flies and the trees sway, and a round
//            that started early or late gets that light. Setting a condition
//            changes the scene there and then.
//   Course   the course from above, drawn from its map, with the round played
//            across it as you scroll: hole by hole the shots draw in and the
//            score lands on the green. Reading on down the page, evening
//            comes. A course with no map gets a plain loop of its holes.
//
// The weather and wind are classes on the scene (weatherClasses), so a change
// is a crossfade in the CSS, never a redraw.
import { AW, f1, svg, smoothPath, rng, at, $ } from './statsart.js';
import { roundsSceneHtml, cloud, ROUNDS_SCENES } from './roundsart.js';
import { SEASONS } from '../roundlist.js';
import { toLocal } from '../geo.js';
import { holeLine, estimateFairway, ringPts } from '../holemap.js';
import { greenRadius, holeFor } from '../stats.js';

// ---------- weather ----------
const WEATHERS = ['hot', 'cold', 'rain'];
const WINDS = ['calm', 'light', 'breezy', 'strong'];

// The classes for a round's weather, wind and time of day: wx-hot, wx-cold
// or wx-rain (none for normal or not set); w-calm … w-strong (light when not
// set); tod-early before 8 am, tod-late from 3 pm (rounds typed in from a
// scorecard are at midday, so neither).
export function weatherClasses(round) {
  const c = round?.conditions ?? {};
  const out = [];
  if (WEATHERS.includes(c.weather)) out.push(`wx-${c.weather}`);
  out.push(`w-${WINDS.includes(c.wind) ? c.wind : 'light'}`);
  const d = round?.date ? new Date(round.date) : null;
  const h = d && !Number.isNaN(d.getTime()) ? d.getHours() + d.getMinutes() / 60 : 12;
  if (h >= 4 && h < 8) out.push('tod-early');
  else if (h >= 15 && h < 21) out.push('tod-late');
  return out;
}

// Puts the round's weather on the scene (after a condition is set). True if it changed.
export function setWeather(stage, round) {
  const el = stage?.querySelector('.cscn');
  if (!el) return false;
  const want = weatherClasses(round);
  let changed = false;
  for (const c of [...el.classList]) if (/^(wx|w|tod)-/.test(c) && !want.includes(c)) { el.classList.remove(c); changed = true; }
  for (const c of want) if (!el.classList.contains(c)) { el.classList.add(c); changed = true; }
  return changed;
}

// A tile of rain: short streaks at random, to repeat down the screen.
function rainTile(seed, w, h, n, [l0, l1], [o0, o1], sw) {
  const R = rng(seed);
  let d = '';
  for (let i = 0; i < n; i++) {
    const l = l0 + R() * (l1 - l0), x = 2 + R() * (w - 4), y = 2 + R() * (h - l - 4);
    d += `<path d="M${f1(x)} ${f1(y)}v${f1(l)}" stroke-opacity="${(o0 + R() * (o1 - o0)).toFixed(2)}"/>`;
  }
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g stroke="#fff" stroke-width="${sw}" stroke-linecap="round">${d}</g></svg>`;
  return `url('data:image/svg+xml,${encodeURIComponent(s)}')`;
}

// A lid of cloud across the sky for a wet day: three rows of puffs.
function deckSvg() {
  const R = rng(91);
  const row = (y, r0, r1, step) => {
    const out = [];
    for (let x = -70; x < AW + 70; x += step * (0.8 + R() * 0.45)) out.push([x, y + (R() - 0.5) * 18, r0 + R() * (r1 - r0)]);
    return out;
  };
  return svg(cloud(92, row(58, 38, 56, 62)) + cloud(93, row(142, 28, 42, 52)) + cloud(94, row(214, 18, 28, 44)));
}

// The layers the weather adds to the Rounds scene: in the sky (a grey veil
// and the cloud), a haze along the far side of the course, and over it all
// the rain, the day's colour and the time of day's light.
function weatherLayers() {
  return {
    sky: `<i class="cw cw-veil"></i><div class="ly mv cw cw-deck">${deckSvg()}</div>`,
    haze: `<i class="cw cw-haze" style="${at(-120, 236, 840, 200)}"></i>`,
    top: `<div class="ly cw cw-rain"><i class="r2" style="background-image:${rainTile(7, 110, 170, 34, [9, 16], [0.25, 0.5], 1)}"></i><i class="r1" style="background-image:${rainTile(5, 150, 240, 22, [18, 30], [0.4, 0.8], 1.4)}"></i></div>
      <i class="cw cw-glare" style="${at(-65, -123, 600, 600)}"></i><i class="cw cw-grade"></i><i class="cw cw-tod"></i>`,
  };
}

// ---------- the course from above ----------
// The frame the map is fitted into, on the board: under the section's title,
// in the gap before the hole tiles come up (and inside what a phone shows of
// the board's width).
export const FRAME = { x: 128, y: 432, w: 344, h: 318 };
const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const ll = (p) => (Array.isArray(p) ? { lat: p[0], lon: p[1] } : p);
const okRing = (r) => Array.isArray(r) && r.length >= 3;
const scoreCls = (v) => (v == null ? '' : v <= -2 ? 'b-u2' : v < 0 ? 'b-u' : v === 0 ? 'b-e' : v === 1 ? 'b-o' : 'b-o2');

// Where each shot of a hole was played from, then where the last one finished.
function shotPath(dh) {
  const pts = (dh.shots ?? []).map((s) => s.start);
  const last = dh.shots?.at(-1);
  if (last?.end) pts.push(last.end);
  return pts.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

// Lengths along a polyline, as fractions of the whole (for timing the shots).
function along(pts) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = d.at(-1) || 1;
  return d.map((v) => v / L);
}

// What the map shows for a round: the course's holes from their map, turned
// to fit the frame (north up if that fits nearly as well), and the round's
// holes in the order played, each with its path (shots, or tee to green), its
// score and where it lands. kind 'loop' (a plain ring of the round's holes)
// when too few holes have a tee and green on the map.
// current: the hole being played (a round in progress), marked on the map.
export function routing(course, r, { current = null } = {}) {
  const holes = course?.holes ?? [];
  const geo = holes.map((h) => ({ h, line: holeLine(h) })).filter((x) => x.line?.length >= 2);
  const played = (r?.holes ?? []).filter((dh) => dh.complete || dh.started || dh.hole === current);
  if (geo.length < Math.max(3, Math.ceil(holes.length / 2))) return loopRouting(r?.holes ?? [], current);

  const all = geo.flatMap((x) => x.line);
  const O = { lat: avg(all.map((p) => p.lat)), lon: avg(all.map((p) => p.lon)) };
  const local = (p) => { const q = toLocal(O, ll(p)); return [q.x, -q.y]; };
  // What has to fit: the lines of play and the round's shots.
  const pts = geo.flatMap((x) => x.line.map(local));
  for (const dh of played) for (const p of shotPath(dh)) pts.push(local(p));
  const fitAt = (deg) => {
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) {
      const u = x * c - y * s, v = x * s + y * c;
      if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
    }
    return { deg, c, s, k: Math.min(FRAME.w / Math.max(1, x1 - x0), FRAME.h / Math.max(1, y1 - y0)), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  const north = fitAt(0);
  let best = north;
  for (let d = 3; d < 180; d += 3) { const f = fitAt(d); if (f.k > best.k) best = f; }
  if (north.k >= best.k * 0.9) best = north;
  // A small course isn't blown up past about 0.6 board units a metre.
  const k = Math.min(best.k, 0.6);
  const P = (p) => {
    const [x, y] = local(p);
    const u = x * best.c - y * best.s, v = x * best.s + y * best.c;
    return [FRAME.x + FRAME.w / 2 + (u - best.cx) * k, FRAME.y + FRAME.h / 2 + (v - best.cy) * k];
  };
  const ring = (r) => ringPts(r).map(P);

  const map = { land: [], woods: [], trees: [], fairways: [], water: [], tees: [], bunkers: [], greens: [], routes: [], numbers: [] };
  let osm = false;
  for (const { h, line } of geo) {
    const fe = h.features ?? {};
    const lp = line.map(P);
    map.land.push(lp);
    map.routes.push(lp);
    if (['fairways', 'trees', 'treeRows', 'tees', 'bunkers', 'water', 'woods', 'clearings'].some((key) => fe[key]?.length > 0)
      || (okRing(h.shape?.polygon) && h.shape.source !== 'estimate')) osm = true;
    if (fe.woods?.length) map.woods.push({ rings: fe.woods.filter(okRing).map(ring), holes: (fe.clearings ?? []).filter(okRing).map(ring) });
    for (const t of fe.trees ?? []) map.trees.push(P(ll(t)));
    for (const row of fe.treeRows ?? []) {
      const p = ringPts(row).map(P);
      for (let i = 0; i + 1 < p.length; i++) {
        const n = Math.max(1, Math.round(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / Math.max(1.5, 7 * k)));
        for (let j = 0; j < n; j++) map.trees.push([p[i][0] + ((p[i + 1][0] - p[i][0]) * j) / n, p[i][1] + ((p[i + 1][1] - p[i][1]) * j) / n]);
      }
    }
    const fws = (fe.fairways ?? []).filter(okRing);
    if (fws.length) map.fairways.push(...fws.map(ring));
    else { const est = estimateFairway(h); if (okRing(est)) map.fairways.push(ring(est)); }
    for (const w of (fe.water ?? []).filter(okRing)) map.water.push(ring(w));
    const tees = (fe.tees ?? []).filter(okRing);
    if (tees.length) map.tees.push(...tees.map((t) => ({ ring: ring(t) })));
    else map.tees.push({ at: lp[0] });
    for (const b of (fe.bunkers ?? h.shape?.bunkers ?? []).filter(okRing)) map.bunkers.push(ring(b));
    if (okRing(h.shape?.polygon)) map.greens.push({ ring: ring(h.shape.polygon) });
    else if (h.green) map.greens.push({ at: P(h.green), r: Math.max(2.2, greenRadius(h) * k) });
    // The hole's number, just behind its tee.
    const [tx, ty] = lp[0], [nx, ny] = lp[1];
    const d = Math.hypot(nx - tx, ny - ty) || 1;
    map.numbers.push({ n: h.n, at: [tx - ((nx - tx) / d) * 9, ty - ((ny - ty) / d) * 9 + 3] });
  }
  // Too many trees to draw: keep an even spread of them.
  if (map.trees.length > 700) { const step = map.trees.length / 700; map.trees = Array.from({ length: 700 }, (_, i) => map.trees[Math.floor(i * step)]); }

  const plays = [];
  r?.holes?.forEach((dh, i) => {
    const ch = holeFor(course, dh.hole);
    const shots = shotPath(dh);
    const line = holeLine(ch);
    const isNow = dh.hole === current;
    let pts = null;
    if (shots.length >= 2) pts = shots.map(P);
    else if (dh.complete && line) pts = line.map(P);
    else if (shots.length === 1 && line) pts = [P(shots[0]), P(ch.green ?? line.at(-1))];
    if (!pts && !isNow) return;
    const green = ch?.green ? P(ch.green) : pts?.at(-1) ?? null;
    plays.push({
      i, n: dh.hole, pts, at: pts ? along(pts) : null,
      shots: shots.length >= 2 ? shots.length : 0,
      badge: dh.complete && green ? { at: green, score: dh.score, cls: scoreCls(dh.toPar) } : null,
      now: isNow ? (shots.length ? P(shots.at(-1)) : line ? P(line[0]) : null) : null,
    });
  });
  return { kind: 'map', deg: best.deg, k, osm, map, plays };
}

// A round on a course with no map: its holes round a plain loop, out up the
// left and home down the right, each with its score.
export function loopRouting(holes, current = null) {
  const n = Math.max(1, holes.length);
  const cx = FRAME.x + FRAME.w / 2, cy = FRAME.y + FRAME.h / 2, rx = FRAME.w * 0.43, ry = FRAME.h * 0.41;
  // A rounded square (a superellipse), from the bottom middle, clockwise on screen.
  const pt = (t) => {
    const a = Math.PI / 2 + t * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    return [cx + rx * Math.sign(c) * Math.abs(c) ** 0.5, cy + ry * Math.sign(s) * Math.abs(s) ** 0.5];
  };
  const guide = Array.from({ length: 72 }, (_, j) => pt(j / 72));
  const plays = [];
  holes.forEach((dh, i) => {
    const t0 = (i + 0.12) / n, t1 = (i + 0.88) / n;
    const pts = Array.from({ length: 9 }, (_, j) => pt(t0 + ((t1 - t0) * j) / 8));
    const done = dh.complete || dh.started;
    plays.push({
      i, n: dh.hole, pts: done ? pts : null, at: done ? along(pts) : null, shots: 0,
      badge: dh.complete ? { at: pts.at(-1), score: dh.score, cls: scoreCls(dh.toPar) } : null,
      now: dh.hole === current ? pts[0] : null, tee: pts[0], first: pts[1],
    });
  });
  return { kind: 'loop', deg: 0, k: 1, osm: false, guide, plays };
}

const pathD = (pts) => `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}`;
const closed = (pts) => smoothPath(pts, true);

// Faint contour lines behind the map, for the look of a survey sheet.
let topoMemo = null;
function topoSvg() {
  return (topoMemo ??= topoDraw());
}
function topoDraw() {
  const R = rng(57);
  let d = '';
  for (const [cx, cy, s] of [[130, 250, 1], [480, 540, 1.15], [210, 800, 0.95], [520, 90, 0.8]]) {
    const ph = R() * 6, ph2 = R() * 6;
    for (let k = 1; k <= 7; k++) {
      const r = 30 * k * s;
      const pts = Array.from({ length: 30 }, (_, j) => {
        const a = (j / 30) * Math.PI * 2, w = 1 + 0.16 * Math.sin(3 * a + ph + k * 0.3) + 0.08 * Math.sin(5 * a + ph2 - k * 0.2);
        return [cx + Math.cos(a) * r * w * 1.3, cy + Math.sin(a) * r * w * 0.82];
      });
      d += `<path d="${closed(pts)}"/>`;
    }
  }
  return svg(`<g class="cm-topo-l">${d}</g>`);
}

// The SVG for routing(): the course underneath, then the round on top. Each
// hole played is a path (data-i: its place in the round) with its shots and
// its score, which the scene draws in as you scroll.
export function routingSvg(rt) {
  let base = '';
  if (rt.kind === 'map') {
    const m = rt.map, k = rt.k;
    base += `<g class="cm-land">${m.land.map((p) => `<path d="${pathD(p)}" stroke-width="${f1(Math.max(9, 64 * k))}"/>`).join('')}</g>`;
    base += m.woods.map((w) => `<path class="cm-wood" fill-rule="evenodd" d="${[...w.rings, ...w.holes].map(closed).join('')}"/>`).join('');
    if (m.trees.length) base += `<g class="cm-trees">${m.trees.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(Math.max(1.1, 4.4 * k))}"/>`).join('')}</g>`;
    base += m.fairways.map((p) => `<path class="cm-fw" d="${closed(p)}"/>`).join('');
    base += m.water.map((p) => `<path class="cm-water" d="${closed(p)}"/>`).join('');
    base += m.tees.map((t) => (t.ring ? `<path class="cm-tee" d="${closed(t.ring)}"/>` : `<circle class="cm-tee" cx="${f1(t.at[0])}" cy="${f1(t.at[1])}" r="${f1(Math.max(1.6, 5 * k))}"/>`)).join('');
    base += m.bunkers.map((p) => `<path class="cm-sand" d="${closed(p)}"/>`).join('');
    base += m.greens.map((g) => (g.ring ? `<path class="cm-green" d="${closed(g.ring)}"/>` : `<circle class="cm-green" cx="${f1(g.at[0])}" cy="${f1(g.at[1])}" r="${f1(g.r)}"/>`)).join('');
    base += `<g class="cm-route">${m.routes.map((p) => `<path d="${pathD(p)}"/>`).join('')}</g>`;
    base += `<g class="cm-n">${m.numbers.map((x) => `<text x="${f1(x.at[0])}" y="${f1(x.at[1])}">${x.n}</text>`).join('')}</g>`;
    // North: the arrow turns with the map; its N stays upright at the tip.
    const th = (rt.deg * Math.PI) / 180;
    base += `<g class="cm-north" transform="translate(${FRAME.x + FRAME.w - 10} ${FRAME.y - 22})"><path transform="rotate(${rt.deg})" d="M0 -10L4.6 4L0 1.4L-4.6 4Z"/>`
      + `<text x="${f1(17 * Math.sin(th))}" y="${f1(-17 * Math.cos(th) + 3)}">N</text></g>`;
  } else {
    base += `<path class="cm-loop" d="${closed(rt.guide)}"/>`;
    base += `<g class="cm-n">${rt.plays.filter((p) => p.tee).map((p) => {
      const [x, y] = p.tee, [cx, cy] = [FRAME.x + FRAME.w / 2, FRAME.y + FRAME.h / 2];
      const d = Math.hypot(x - cx, y - cy) || 1;
      return `<text x="${f1(x + ((x - cx) / d) * 13)}" y="${f1(y + ((y - cy) / d) * 13 + 3)}">${p.n}</text>`;
    }).join('')}</g>`;
  }
  let play = '';
  for (const p of rt.plays) {
    if (p.pts) {
      const d = pathD(p.pts);
      play += `<path class="cm-play-u" pathLength="1" data-i="${p.i}" d="${d}"/><path class="cm-play" pathLength="1" data-i="${p.i}" d="${d}"/>`;
      if (p.shots) play += p.pts.slice(0, p.shots).map((q, j) => `<circle class="cm-shot" data-i="${p.i}" data-at="${p.at[j].toFixed(3)}" cx="${f1(q[0])}" cy="${f1(q[1])}" r="1.9"/>`).join('');
    }
    if (p.badge) {
      const [x, y] = p.badge.at;
      play += `<g class="cm-badge ${p.badge.cls}" data-i="${p.i}" transform="translate(${f1(x)} ${f1(y)})"><g><circle class="sh" cy="1.3" r="8.6"/><circle r="8.4"/><text y="3.5">${p.badge.score}</text></g></g>`;
    }
    if (p.now) play += `<g class="cm-now" transform="translate(${f1(p.now[0])} ${f1(p.now[1])})"><circle class="cn-ring" r="5"/><circle r="3"/></g>`;
  }
  return svg(`<g class="cm-base">${base}</g><g class="cm-round">${play}</g>`);
}

// ---------- the stage ----------
// The day's drawing is the same every time (the weather is classes), so it's drawn once.
let dayMemo = null;
// data: { season, round, course, r } (r: deriveRound).
export function cardStageHtml({ season = 'summer', round = null, course = null, r = null } = {}) {
  const s = SEASONS.includes(season) ? season : 'summer';
  const rt = course && r ? routing(course, r, { current: round?.status !== 'done' ? round?.currentHole ?? null : null }) : loopRouting([]);
  dayMemo ??= roundsSceneHtml(weatherLayers());
  return `<div class="scn rscn cscn rs-closed ${weatherClasses(round).join(' ')}" data-scene="day" data-season="${s}"><div class="scn-art">${dayMemo}</div></div>
    <div class="scn cmap ${rt.kind}" data-scene="course"><div class="scn-art">
      <div class="ly mv cm-topo">${topoSvg()}</div>
      <div class="ly mv cm-map">${routingSvg(rt)}</div>
    </div><i class="cm-dusk"></i>${rt.osm ? '<p class="hx-credit cm-credit">© OpenStreetMap contributors (ODbL)</p>' : ''}</div>
    <div class="stage-grain"></div>`;
}

// ---------- what the scenes do with the scroll ----------
// When each hole of the round draws in: hole i over p from a to b (screen
// heights since the course came in), one after another from just before the
// map arrives until the hole tiles come up over it.
export function playTimes(n, from = -0.12, to = 0.3, overlap = 1.8) {
  const step = (to - from) / Math.max(1, n - 1 + overlap);
  return Array.from({ length: n }, (_, i) => ({ a: from + i * step, b: from + (i + overlap) * step }));
}

function plays(el) {
  if (el._plays) return el._plays;
  const paths = [...el.querySelectorAll('.cm-play')];
  const badges = [...el.querySelectorAll('.cm-badge')];
  const order = [...new Set([...paths, ...badges].map((x) => Number(x.dataset.i)))].sort((a, b) => a - b);
  const times = playTimes(order.length);
  const unders = [...el.querySelectorAll('.cm-play-u')];
  el._plays = order.map((i, j) => ({
    path: paths.find((p) => Number(p.dataset.i) === i) ?? null,
    under: unders.find((p) => Number(p.dataset.i) === i) ?? null,
    dots: [...el.querySelectorAll(`.cm-shot[data-i="${i}"]`)].map((d) => ({ d, at: Number(d.dataset.at) })),
    badge: badges.find((b) => Number(b.dataset.i) === i) ?? null,
    ...times[j],
  }));
  return el._plays;
}
// How far (in screen heights) the map has risen at p: with the page until it
// arrives, at 0.8 of its speed while the round draws (so it stays in the
// opening under the title, a little behind it), then easing to a crawl from
// p 0.45 to 0.85.
export function mapLift(park, p) {
  const a = 0.45, b = 0.85;
  const ramp = p <= a ? 0 : p >= b ? (b - a) / 2 + (p - b) : (p - a) ** 2 / (2 * (b - a));
  return park(p, 0.8) - 0.74 * ramp;
}
const show = (node, on) => { if (node && node._out !== !on) { node._out = !on; node.classList.toggle('out', !on); } };

export const CARD_SCENES = {
  day: {
    // The Rounds scene's drift with the scroll; the glare follows the sun.
    update(el, fx, info) {
      ROUNDS_SCENES.rounds.update(el, fx, info);
      const k = info.still ? 0 : fx.ease.out3(fx.span(info.scroll ?? 0, 0, 1.3));
      fx.put($(el, '.cw-glare'), 'transform', `translate3d(0, ${f1(k * 5)}%, 0)`);
    },
  },
  course: {
    update(el, fx, { p, q, still = false }) {
      const { put, span, ease } = fx;
      // The map rides in with its title and drifts up with the opening under
      // it while the round draws in, then all but stops, high on the screen,
      // so the hole tiles and the stats slide over it. The contours barely move.
      put($(el, '.cm-map'), 'transform', fx.liftT(mapLift(fx.park, p)));
      put($(el, '.cm-topo'), 'transform', fx.parkT(p, 0.07));
      // The round, hole by hole: the path draws from the tee, each shot's dot
      // lands as the line passes it, then the score drops onto the green.
      for (const h of plays(el)) {
        const f = still ? 1 : ease.inOut3(span(p, h.a, h.b));
        const off = (1 - f).toFixed(4);
        if (h.path) put(h.path, 'strokeDashoffset', off);
        if (h.under) put(h.under, 'strokeDashoffset', off);
        for (const d of h.dots) show(d.d, f >= d.at - 0.001 && f > 0);
        show(h.badge, f >= 0.98);
      }
      // Evening comes on as you read down the page.
      put($(el, '.cm-dusk'), 'opacity', (still ? 0 : ease.smooth(span(q, 0.3, 1)) * 0.92).toFixed(3));
    },
  },
};

