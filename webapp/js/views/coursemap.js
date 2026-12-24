// A course drawn from above, fitted into any box on a 600 × 844 board (0.25.0).
// The scorecard's course scene (cardart.js) and the Courses pages' plates
// and thumbnails (coursesart.js) both draw from here: the course turned to
// fit its box best (north up if that fits nearly as well), every hole with
// its fairways, tees, bunkers, water and green, the woods and trees around
// them, the line of play and the hole's number.
import { toLocal } from '../geo.js';
import { holeLine, estimateFairway, ringPts } from '../holemap.js';
import { greenRadius } from '../stats.js';

const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
export const ll = (p) => (Array.isArray(p) ? { lat: p[0], lon: p[1] } : p);
export const okRing = (r) => Array.isArray(r) && r.length >= 3;

// The holes there's a line of play for (tee to green), with that line.
export function mappedHoles(course) {
  return (course?.holes ?? []).map((h) => ({ h, line: holeLine(h) })).filter((x) => x.line?.length >= 2);
}
// Enough of the course is on the map to draw it: at least three holes and
// at least half of them.
export const canDraw = (course, geo = mappedHoles(course)) => geo.length >= Math.max(3, Math.ceil((course?.holes?.length ?? 0) / 2));

// How the course sits in frame {x, y, w, h}: turned (deg, in steps of `step`)
// to fill it best, north up if that fills it within `north` (a fraction) of
// the best, and never drawn bigger than maxK board units a metre. extra:
// more points ({lat, lon}) that have to fit too (a round's shots).
// P(p) puts a point on the board; E(e, n) a point e metres east and n north
// of O, the course's middle.
export function fitCourse(course, frame, { extra = [], maxK = 0.6, north = 0.9, step = 3, turn = true, geo = mappedHoles(course) } = {}) {
  if (!geo.length) return null;
  const all = geo.flatMap((x) => x.line);
  const O = { lat: avg(all.map((p) => p.lat)), lon: avg(all.map((p) => p.lon)) };
  const local = (p) => { const q = toLocal(O, ll(p)); return [q.x, -q.y]; };
  const pts = geo.flatMap((x) => x.line.map(local));
  for (const p of extra) if (p && Number.isFinite(ll(p).lat)) pts.push(local(p));
  const fitAt = (deg) => {
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) {
      const u = x * c - y * s, v = x * s + y * c;
      if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
    }
    return { deg, c, s, k: Math.min(frame.w / Math.max(1, x1 - x0), frame.h / Math.max(1, y1 - y0)), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  const up = fitAt(0);
  let best = up;
  if (turn) for (let d = step; d < 180; d += step) { const f = fitAt(d); if (f.k > best.k) best = f; }
  if (up.k >= best.k * north) best = up;
  const k = Math.min(best.k, maxK);
  const { c, s, cx, cy } = best;
  const mx = frame.x + frame.w / 2 - cx * k, my = frame.y + frame.h / 2 - cy * k;
  // e east and n north of O: local (e, -n), turned, scaled and moved.
  const E = (e, n) => [mx + (e * c + n * s) * k, my + (e * s - n * c) * k];
  const P = (p) => { const q = toLocal(O, ll(p)); return E(q.x, q.y); };
  return { O, deg: best.deg, k, frame, P, E, geo, matrix: [c * k, s * k, s * k, -c * k, mx, my] };
}

// A hole's length along its line of play, in metres.
export function lineMetres(line) {
  let m = 0;
  for (let i = 1; i < line.length; i++) {
    const a = toLocal(line[i - 1], line[i]);
    m += Math.hypot(a.x, a.y);
  }
  return m;
}

// Fewer points along a line, none of them moving it more than eps
// (Ramer–Douglas–Peucker); closed: the line is a ring.
export function simplify(pts, eps = 0.7, closed = false) {
  if (pts.length < 3 || !(eps > 0)) return pts;
  const line = closed ? [...pts, pts[0]] : pts;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = line[i], [bx, by] = line[j];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    let far = -1, fd = eps;
    for (let k = i + 1; k < j; k++) {
      const d = L ? Math.abs((line[k][0] - ax) * dy - (line[k][1] - ay) * dx) / L : Math.hypot(line[k][0] - ax, line[k][1] - ay);
      if (d > fd) { fd = d; far = k; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([i, far], [far, j]); }
  }
  const out = line.filter((_, k) => keep[k]);
  if (closed) out.pop();
  return closed && out.length < 3 ? pts : out;
}

// Everything to draw, on the board, hole by hole: for each hole its land
// (the line of play, drawn wide as the ground it's played over), fairways
// (mapped, or estimated from tee to green), tees, bunkers, water, green, the
// line of play and its number; the woods and trees over the whole course
// (trees: at most this many, an even spread). osm: something came from
// OpenStreetMap (credit it). eps: outlines simplified to within this many
// board units (small drawings needn't carry every point).
export function courseMap(course, fit, { trees: maxTrees = 700, eps = 0 } = {}) {
  const { P, k, geo } = fit;
  const ring = (r) => simplify(ringPts(r).map(P), eps, true);
  const holes = [], woods = [];
  let trees = [], osm = false;
  for (const { h, line } of geo) {
    const fe = h.features ?? {};
    const lp = line.map(P);
    if (['fairways', 'trees', 'treeRows', 'tees', 'bunkers', 'water', 'woods', 'clearings'].some((key) => fe[key]?.length > 0)
      || (okRing(h.shape?.polygon) && h.shape.source !== 'estimate')) osm = true;
    if (fe.woods?.length) woods.push({ rings: fe.woods.filter(okRing).map(ring), holes: (fe.clearings ?? []).filter(okRing).map(ring) });
    if (maxTrees) {
      for (const t of fe.trees ?? []) trees.push(P(ll(t)));
      for (const row of fe.treeRows ?? []) {
        const p = ringPts(row).map(P);
        for (let i = 0; i + 1 < p.length; i++) {
          const n = Math.max(1, Math.round(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / Math.max(1.5, 7 * k)));
          for (let j = 0; j < n; j++) trees.push([p[i][0] + ((p[i + 1][0] - p[i][0]) * j) / n, p[i][1] + ((p[i + 1][1] - p[i][1]) * j) / n]);
        }
      }
    }
    const fws = (fe.fairways ?? []).filter(okRing).map(ring);
    let estimated = false;
    if (!fws.length) { const est = estimateFairway(h); if (okRing(est)) { fws.push(ring(est)); estimated = true; } }
    const tees = (fe.tees ?? []).filter(okRing).map((t) => ({ ring: ring(t) }));
    if (!tees.length) tees.push({ at: lp[0] });
    const green = okRing(h.shape?.polygon) ? { ring: ring(h.shape.polygon) }
      : h.green ? { at: P(h.green), r: Math.max(2.2, greenRadius(h) * k) } : null;
    // The hole's number, just behind its tee.
    const [tx, ty] = lp[0], [nx, ny] = lp[1];
    const d = Math.hypot(nx - tx, ny - ty) || 1;
    holes.push({
      n: h.n, par: h.par, land: lp, route: lp, fairways: fws, estimated, tees,
      bunkers: (fe.bunkers ?? h.shape?.bunkers ?? []).filter(okRing).map(ring),
      water: (fe.water ?? []).filter(okRing).map(ring),
      green, greenAt: h.green ? P(h.green) : lp.at(-1),
      number: { n: h.n, at: [tx - ((nx - tx) / d) * 9, ty - ((ny - ty) / d) * 9 + 3] },
    });
  }
  // Too many trees to draw: keep an even spread of them.
  if (trees.length > maxTrees) { const st = trees.length / maxTrees; trees = Array.from({ length: maxTrees }, (_, i) => trees[Math.floor(i * st)]); }
  return { holes, woods, trees, osm, k };
}

// The same, as one list per kind (the scorecard's course scene draws it so).
export function flatMap(cm) {
  const pick = (f) => cm.holes.flatMap(f);
  return {
    land: pick((h) => [h.land]), woods: cm.woods, trees: cm.trees,
    fairways: pick((h) => h.fairways), water: pick((h) => h.water), tees: pick((h) => h.tees),
    bunkers: pick((h) => h.bunkers), greens: pick((h) => (h.green ? [h.green] : [])),
    routes: pick((h) => [h.route]), numbers: pick((h) => [h.number]),
  };
}
