// Hole maps: fairways, tees, bunkers and water from OpenStreetMap, matched to
// each hole, plus the lie at any point (green, bunker, water, tee, fairway or
// rough). Outlines are smoothed before they are drawn or tested, so a shape a
// mapper traced with few points still shows as a soft, rounded outline.
// Pure functions, no DOM, so they can be unit tested in Node.
import { toLocal, fromLocal, distance } from './geo.js';

// ---------- smoothing ----------
// Drop a repeated closing point and points closer than ~0.3 m to the last kept.
function clean(ring) {
  const out = [];
  for (const p of ring) {
    const q = out.at(-1);
    if (!q || Math.abs(p.lat - q.lat) > 3e-6 || Math.abs(p.lon - q.lon) > 3e-6) out.push(p);
  }
  while (out.length > 3 && Math.abs(out[0].lat - out.at(-1).lat) <= 3e-6 && Math.abs(out[0].lon - out.at(-1).lon) <= 3e-6) out.pop();
  return out;
}

// Long straight edges are split first, so smoothing rounds each corner over
// up to 15 m either side (like a real fairway end) without pulling a long
// edge inwards. Shapes traced with closer points keep their detail.
const SPLIT_M = 30;
function densify(ring, maxM) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    out.push(a);
    const n = Math.floor((distance(a, b) ?? 0) / maxM);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      out.push({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
    }
  }
  return out;
}

// Chaikin corner cutting on a closed ring of {lat, lon}. It works directly on
// degrees because it only takes weighted averages of neighbouring points.
// Four rounds turn every corner into a smooth curve.
export function smoothRing(ring, { rounds = 4, maxEdgeM = SPLIT_M } = {}) {
  let pts = clean(ring ?? []);
  if (pts.length < 3) return pts;
  pts = densify(pts, maxEdgeM);
  for (let r = 0; r < rounds; r++) {
    const next = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      next.push({ lat: 0.75 * a.lat + 0.25 * b.lat, lon: 0.75 * a.lon + 0.25 * b.lon });
      next.push({ lat: 0.25 * a.lat + 0.75 * b.lat, lon: 0.25 * a.lon + 0.75 * b.lon });
    }
    pts = next;
  }
  return pts;
}

// SVG path through screen points [[x, y], ...] as a smooth closed curve:
// quadratic curves through the midpoints of each edge (no sharp corners).
export function smoothPathD(pts, f = (n) => n.toFixed(2)) {
  if (!pts || pts.length < 3) return '';
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  const m0 = mid(pts[n - 1], pts[0]);
  let d = `M${f(m0[0])},${f(m0[1])}`;
  for (let i = 0; i < n; i++) {
    const c = pts[i], m = mid(c, pts[(i + 1) % n]);
    d += `Q${f(c[0])},${f(c[1])} ${f(m[0])},${f(m[1])}`;
  }
  return `${d}Z`;
}

// Stored rings are [[lat, lon], ...]; drawing and lie tests use smoothed {lat, lon}.
export const ringPts = (ring) => ring.map(([lat, lon]) => ({ lat, lon }));
const cache = new WeakMap();
export function smoothed(ring) {
  if (!ring) return [];
  let s = cache.get(ring);
  if (!s) { s = smoothRing(ringPts(ring)); cache.set(ring, s); }
  return s;
}

// For SVG previews: the cleaned ring with long edges split, ready to project
// and draw with smoothPathD (which gives the same curve Chaikin converges to).
const pcache = new WeakMap();
export function previewRing(ring) {
  if (!ring) return [];
  let s = pcache.get(ring);
  if (!s) { s = densify(clean(ringPts(ring)), SPLIT_M); pcache.set(ring, s); }
  return s;
}

// ---------- geometry ----------
export function inside(pt, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > pt.lat) !== (b.lat > pt.lat) &&
        pt.lon < ((b.lon - a.lon) * (pt.lat - a.lat)) / (b.lat - a.lat) + a.lon) ins = !ins;
  }
  return ins;
}

// Distance in metres from p to a polyline of {lat, lon}, and how far along it.
function toLine(p, line) {
  let best = { d: Infinity, along: 0 };
  let run = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = toLocal(p, line[i]), b = toLocal(p, line[i + 1]);
    const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    const t = L2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / L2)) : 0;
    const d = Math.hypot(a.x + ex * t, a.y + ey * t);
    if (d < best.d) best = { d, along: run + t * Math.sqrt(L2) };
    run += Math.sqrt(L2);
  }
  return best;
}
const lineLength = (line) => line.slice(1).reduce((a, p, i) => a + distance(line[i], p), 0);

// Points every `step` metres along a polyline.
function sampleLine(line, step = 4) {
  const out = [];
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const n = Math.max(1, Math.round(distance(a, b) / step));
    for (let k = 0; k < n; k++) out.push({ lat: a.lat + ((b.lat - a.lat) * k) / n, lon: a.lon + ((b.lon - a.lon) * k) / n });
  }
  if (line.length) out.push(line.at(-1));
  return out;
}

const geomPts = (g) => (g ?? []).filter((q) => q && Number.isFinite(q.lat) && Number.isFinite(q.lon)).map((q) => ({ lat: q.lat, lon: q.lon }));
const wayPts = (e) => clean(geomPts(e.geometry));
const minDist = (line, poly) => Math.min(...poly.map((p) => toLine(p, line).d));
const r7 = (p) => [Math.round(p.lat * 1e7) / 1e7, Math.round(p.lon * 1e7) / 1e7];
const centroid = (ring) => ({ lat: ring.reduce((a, p) => a + p.lat, 0) / ring.length, lon: ring.reduce((a, p) => a + p.lon, 0) / ring.length });

// Area in square metres of a ring of {lat, lon}.
export function ringArea(ring) {
  if (!ring?.length) return 0;
  const p = ring.map((q) => toLocal(ring[0], q));
  let a = 0;
  for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; a += p[i].x * p[j].y - p[j].x * p[i].y; }
  return Math.abs(a / 2);
}

// ---------- reading OpenStreetMap ----------
// A multipolygon relation's member ways joined end to end into rings.
// Pieces that don't close up (members missing from the download) are
// dropped: closing them with a straight edge could cover the wrong ground.
const samePt = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;
export function joinRings(parts) {
  // A member cut short at the edge of the download (null points) can't be trusted.
  const pool = parts.filter((g) => g && !g.some((q) => q == null)).map(geomPts).filter((p) => p.length >= 2);
  const rings = [];
  while (pool.length) {
    let ring = pool.shift();
    for (let grew = true; grew && !samePt(ring[0], ring.at(-1));) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i], end = ring.at(-1);
        if (samePt(p[0], end)) ring = ring.concat(p.slice(1));
        else if (samePt(p.at(-1), end)) ring = ring.concat(p.slice(0, -1).reverse());
        else continue;
        pool.splice(i, 1); grew = true; break;
      }
    }
    if (!samePt(ring[0], ring.at(-1))) continue;
    ring = clean(ring);
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

// The outer rings of an area: a closed way, or a multipolygon relation's
// outer members. Inner rings (clearings) are returned separately.
export function osmRings(e) {
  if (e.type === 'relation') {
    const m = e.members ?? [];
    return {
      outer: joinRings(m.filter((x) => x.type === 'way' && x.role !== 'inner').map((x) => x.geometry)),
      inner: joinRings(m.filter((x) => x.type === 'way' && x.role === 'inner').map((x) => x.geometry)),
    };
  }
  const p = wayPts(e);
  return { outer: p.length >= 3 ? [p] : [], inner: [] };
}

const WOOD = (t) => t.natural === 'wood' || t.landuse === 'forest';

// Everything the hole maps use from an Overpass response, whatever way it
// was mapped: areas as closed ways or multipolygon relations, greens and
// tees also as single points, hole lines as ways.
export function readOsm(osm) {
  const out = { greens: [], greenPoints: [], tees: [], teePoints: [], fairways: [], bunkers: [], water: [], holes: [], woods: [], treeRows: [], trees: [] };
  for (const e of osm?.elements ?? []) {
    const t = e.tags ?? {};
    const g = t.golf;
    const pt = e.type === 'node' && Number.isFinite(e.lat) ? { lat: e.lat, lon: e.lon } : null;
    if (pt) {
      if (g === 'green') out.greenPoints.push(pt);
      else if (g === 'tee') out.teePoints.push(pt);
      else if (t.natural === 'tree') out.trees.push(pt);
      continue;
    }
    if (g === 'hole') {
      const pts = e.type === 'way' ? wayPts(e) : [];
      if (pts.length >= 2) out.holes.push({ id: e.id, ref: /^\d+$/.test(t.ref ?? '') ? Number(t.ref) : null, par: Number(t.par) || null, pts });
      continue;
    }
    if (t.natural === 'tree_row' && e.type === 'way') {
      const pts = wayPts(e);
      if (pts.length >= 2) out.treeRows.push(pts);
      continue;
    }
    const kind = g === 'water_hazard' || g === 'lateral_water_hazard' ? 'water'
      : g === 'green' ? 'greens' : g === 'tee' ? 'tees' : g === 'fairway' ? 'fairways' : g === 'bunker' ? 'bunkers'
        : WOOD(t) ? 'woods' : null;
    if (!kind) continue;
    const { outer, inner } = osmRings(e);
    // Clearings only alongside their wood (a forest cut to the box may lose its outer ring).
    if (kind === 'woods') { for (const r of outer) out.woods.push(r); if (outer.length) for (const r of inner) (out.clearings ??= []).push(r); continue; }
    for (const r of outer) out[kind].push(r);
  }
  return out;
}

// ---------- lines of play ----------
// Distance from a point to the nearest ring (0 inside).
const ringDist = (pt, ring) => (inside(pt, ring) ? 0 : Math.min(...ring.map((q) => distance(pt, q))));
const nearestRing = (pt, rings) => rings.reduce((b, r, i) => { const d = ringDist(pt, r); return d < b.d ? { d, i } : b; }, { d: Infinity, i: -1 });

// Hole lines should run tee to green. One drawn the other way (it starts on
// a green and ends well away from any) is turned round.
export function orientHoleLines(lines, greens, greenPoints = []) {
  const toGreen = (p) => Math.min(nearestRing(p, greens).d, ...greenPoints.map((g) => distance(p, g)));
  return lines.map((w) => {
    const s = toGreen(w.pts[0]), e = toGreen(w.pts.at(-1));
    return s < 12 && e > 30 ? { ...w, pts: [...w.pts].reverse(), reversed: true } : w;
  });
}

// A green placed by the player (or shared by another player), as opposed to
// one estimated from a hole line or the first ball on the green, or taken
// from the map.
export const greenPlaced = (h) => !!(h?.green && !h.green.estimated && !h.green.fromMap);

// Each course hole's OSM hole line (golf=hole, drawn tee to green).
// - A hole whose green the player placed takes the line ending nearest that
//   green (within 50 m), since mappers sometimes number holes differently
//   from the card; a matching number counts as 10 m closer.
// - Every other hole takes the line with its number. A green saved from an
//   earlier, rougher map (or estimated) doesn't count against it.
// - Lines with no number go to holes still without one whose green is
//   within 50 m of the line's end.
export function assignHoleLines(course, ways) {
  const out = new Map();
  const used = new Set();
  const take = (h, w) => { out.set(h.n, w); used.add(w); };
  const pairs = [];
  for (const h of course.holes) {
    if (!greenPlaced(h)) continue;
    for (const w of ways) {
      const d = distance(w.pts.at(-1), h.green);
      if (d < 50) pairs.push({ h, w, cost: d - (w.ref === h.n ? 10 : 0) });
    }
  }
  pairs.sort((a, b) => a.cost - b.cost);
  for (const { h, w } of pairs) if (!out.has(h.n) && !used.has(w)) take(h, w);
  for (const h of course.holes) {
    if (out.has(h.n)) continue;
    const same = ways.filter((x) => x.ref === h.n && !used.has(x));
    // Two lines with one number (a 27-hole course numbered per nine): the
    // one ending nearest the hole's green, if it has one.
    if (h.green) same.sort((a, b) => distance(a.pts.at(-1), h.green) - distance(b.pts.at(-1), h.green));
    if (same.length && !(greenPlaced(h) && distance(same[0].pts.at(-1), h.green) > 120)) take(h, same[0]);
  }
  for (const h of course.holes) {
    if (out.has(h.n) || !h.green) continue;
    const free = ways.filter((x) => x.ref == null && !used.has(x))
      .map((w) => ({ w, d: distance(w.pts.at(-1), h.green) })).filter((x) => x.d < 50).sort((a, b) => a.d - b.d);
    if (free.length) take(h, free[0].w);
  }
  return out;
}

// Greens for holes, from their lines of play. A line that ends inside an
// outline tagged as a tee with no green near is taken as a green mistagged
// as a tee (the outline is then not drawn as a tee).
// Returns Map hole -> { ring | null, point, mistagged }.
export function greensForLines(course, lines, osmData) {
  const { greens, greenPoints, tees } = osmData;
  const used = new Set();
  const out = new Map();
  // Holes with a green the player placed claim their green first.
  const order = [...course.holes].sort((a, b) => greenPlaced(b) - greenPlaced(a));
  for (const h of order) {
    const line = lines.get(h.n);
    const end = greenPlaced(h) ? h.green : line?.at(-1) ?? h.green;
    if (!end) continue;
    let best = -1, bestD = Infinity;
    greens.forEach((r, i) => {
      if (used.has(r)) return;
      const d = ringDist(end, r);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0 && bestD <= 40) { used.add(greens[best]); out.set(h.n, { ring: greens[best] }); continue; }
    const tee = line && tees.find((r) => !used.has(r) && inside(line.at(-1), r) && ringArea(r) >= 150);
    if (tee) { used.add(tee); out.set(h.n, { ring: tee, mistagged: 'tee' }); continue; }
    const gp = greenPoints.filter((p) => !used.has(p)).map((p) => ({ p, d: distance(end, p) })).sort((a, b) => a.d - b.d)[0];
    if (gp && gp.d <= 40) { used.add(gp.p); out.set(h.n, { ring: null, point: gp.p }); }
  }
  return out;
}

// Lines of play for every hole from an Overpass response, with the greens
// they end at. Shared by the green outlines (greens.js) and the hole maps.
export function holeLinesFromOsm(course, osm) {
  const data = osm?.greens ? osm : readOsm(osm);
  const ways = orientHoleLines(data.holes, data.greens, data.greenPoints);
  const wayOf = assignHoleLines(course, ways);
  const lines = new Map([...wayOf].map(([n, w]) => [n, w.pts]));
  return { data, wayOf, lines, greens: greensForLines(course, lines, data) };
}

// Clip a ring to a box (local metres around O): Sutherland–Hodgman. Woods
// can be kilometres across; each hole keeps only the part near it.
function clipRing(ring, O, x0, y0, x1, y1) {
  let pts = ring.map((p) => toLocal(O, p));
  const edges = [
    [(p) => p.x >= x0, (a, b) => ({ x: x0, y: a.y + ((b.y - a.y) * (x0 - a.x)) / (b.x - a.x) })],
    [(p) => p.x <= x1, (a, b) => ({ x: x1, y: a.y + ((b.y - a.y) * (x1 - a.x)) / (b.x - a.x) })],
    [(p) => p.y >= y0, (a, b) => ({ x: a.x + ((b.x - a.x) * (y0 - a.y)) / (b.y - a.y), y: y0 })],
    [(p) => p.y <= y1, (a, b) => ({ x: a.x + ((b.x - a.x) * (y1 - a.y)) / (b.y - a.y), y: y1 })],
  ];
  for (const [ins, cut] of edges) {
    const next = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i];
      if (ins(b)) { if (!ins(a)) next.push(cut(a, b)); next.push(b); } else if (ins(a)) next.push(cut(a, b));
    }
    pts = next;
    if (pts.length < 3) return null;
  }
  return pts.map((q) => fromLocal(O, q));
}

// Keep the clipped ring's detail down to about one point per 2 m.
function thin(ring, m = 2) {
  const out = [];
  for (const p of ring) if (!out.length || distance(out.at(-1), p) >= m) out.push(p);
  return out.length >= 3 ? out : null;
}

// Woods, tree rows and single trees near a hole's line of play, for drawing.
function treesNear(line, data, margin = 70) {
  const O = line[0];
  const xy = line.map((p) => toLocal(O, p));
  const x0 = Math.min(...xy.map((p) => p.x)) - margin, x1 = Math.max(...xy.map((p) => p.x)) + margin;
  const y0 = Math.min(...xy.map((p) => p.y)) - margin, y1 = Math.max(...xy.map((p) => p.y)) + margin;
  const inBox = (p) => { const q = toLocal(O, p); return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1; };
  const woods = [], clearings = [];
  for (const [src, dst] of [[data.woods, woods], [data.clearings ?? [], clearings]]) {
    for (const r of src) {
      const c = clipRing(r, O, x0, y0, x1, y1);
      const t = c && thin(c);
      if (t && ringArea(t) >= 30) dst.push(t.map(r7));
    }
  }
  return {
    woods, clearings,
    treeRows: data.treeRows.filter((l) => l.some(inBox)).map((l) => l.map(r7)),
    trees: data.trees.filter((p) => inBox(p) && toLine(p, line).d < margin).map(r7),
  };
}

// How strongly a fairway belongs to a line of play: metres of the line that
// run through it, plus, for a fairway the line only skirts (a dogleg the line
// cuts across), the share of its edge lying close beside the line between
// the landing area and the green.
function fairwayScore(poly, line, samples, len) {
  const through = samples.filter((s) => inside(s, poly)).length * 2;
  const near = poly.map((q) => toLine(q, line));
  const beside = near.filter((n) => n.d <= 30 && n.along > 30 && n.along < len - 5).length / near.length;
  return { through, beside, score: through + beside * 60 };
}

// Tee boxes: each goes to the hole whose line starts nearest it, within
// 80 m, and only if it sits near the line (or just behind its start), so a
// tee by the previous green isn't taken for the next hole's. A tee box two
// hole lines both start in (a shared tee) goes to both.
function teesFor(lines, tees) {
  const out = new Map([...lines.keys()].map((n) => [n, []]));
  for (const r of tees) {
    const c = centroid(r);
    const fits = [];
    for (const [n, L] of lines) {
      const ds = ringDist(L.line[0], r);
      if (ds > 80) continue;
      const near = toLine(c, L.line);
      if (ds > 35 && (near.d > 25 || near.along > Math.max(120, L.len * 0.4))) continue;
      fits.push({ n, ds });
    }
    fits.sort((a, b) => a.ds - b.ds);
    fits.forEach((f, i) => { if (i === 0 || f.ds < 5) out.get(f.n).push(r); });
  }
  return out;
}

// The tee to measure the hole from: the tee box the hole line starts in (or
// the nearest one to its start), else the start of the line.
export function teeFromMap(line, tees) {
  if (!line?.length) return null;
  const start = line[0];
  const box = tees.map((r) => ({ r, d: ringDist(start, r) })).sort((a, b) => a.d - b.d)[0];
  const p = box && box.d < 25 ? centroid(box.r) : start;
  return { lat: Math.round(p.lat * 1e7) / 1e7, lon: Math.round(p.lon * 1e7) / 1e7 };
}

// Match OSM fairways, tees, bunkers, water and trees to holes.
// Returns { [holeNumber]: { line, fromHoleWay, fairways, tees, bunkers,
// water, woods, clearings, treeRows, trees, teeFromMap } } with rings (and
// the line of play) as [[lat, lon]], plus `issues`: things in the map that
// look mistagged, for telling the mapper.
export function matchFeatures(course, osm, matched = holeLinesFromOsm(course, osm)) {
  const { data, wayOf, greens } = matched;
  const mistaggedTees = new Set([...greens.values()].filter((g) => g.mistagged === 'tee').map((g) => g.ring));
  const tees = data.tees.filter((r) => !mistaggedTees.has(r));

  // Lines of play: the hole's OSM line, else straight from tee to green.
  const lines = new Map();
  for (const h of course.holes) {
    const w = wayOf.get(h.n);
    const line = w?.pts ?? (h.tee && h.green ? [h.tee, h.green] : null);
    if (!line) continue;
    lines.set(h.n, { line, fromHoleWay: !!w, len: lineLength(line), samples: sampleLine(line, 2) });
  }

  // Each fairway goes to the hole whose line it suits best. A fairway two
  // holes really share (both lines run 40 m or more through it) goes to both.
  const fwFor = new Map([...lines.keys()].map((n) => [n, []]));
  for (const poly of data.fairways) {
    const scored = [...lines].map(([n, L]) => ({ n, ...fairwayScore(poly, L.line, L.samples, L.len) }))
      .filter((s) => s.through >= 10 || s.beside >= 0.4)
      .sort((a, b) => b.score - a.score);
    if (!scored.length) continue;
    fwFor.get(scored[0].n).push(poly);
    for (const s of scored.slice(1)) if (s.through >= 40 && scored[0].through >= 40) fwFor.get(s.n).push(poly);
  }
  const teeFor = teesFor(lines, tees);

  const out = {};
  for (const h of course.holes) {
    const L = lines.get(h.n);
    if (!L) continue;
    const { line } = L;
    const g = greens.get(h.n);
    const greenAt = g?.ring ? centroid(g.ring) : g?.point ?? h.green;
    const myTees = teeFor.get(h.n);
    out[h.n] = {
      line: line.map(r7),
      fromHoleWay: L.fromHoleWay,
      fairways: fwFor.get(h.n).map((p) => p.map(r7)),
      tees: myTees.map((p) => p.map(r7)),
      bunkers: data.bunkers.filter((p) => minDist(line, p) < 32 || (greenAt && p.some((q) => distance(q, greenAt) < 35))).map((p) => p.map(r7)),
      water: data.water.filter((p) => minDist(line, p) < 45).map((p) => p.map(r7)),
      ...treesNear(line, data),
      ...(L.fromHoleWay ? { teeFromMap: teeFromMap(line, myTees) } : {}),
    };
  }
  return out;
}

// Things in the map that look wrong, in words a mapper can act on. The same
// problem on several holes is listed once.
export function osmIssues(course, matched) {
  const { data, wayOf, greens } = matched;
  const by = new Map();
  const add = (msg, n) => { if (!by.has(msg)) by.set(msg, []); by.get(msg).push(n); };
  for (const h of course.holes) {
    const w = wayOf.get(h.n), g = greens.get(h.n);
    if (w?.reversed) add('the hole line runs from the green to the tee (reverse it: in iD select it and press V)', h.n);
    if (g?.mistagged === 'tee') add('the green is tagged golf=tee (change it to golf=green)', h.n);
    if (g?.point) add('the green is a single point (trace its outline as an area tagged golf=green)', h.n);
    if (w && !g) add('no green outline where the hole line ends', h.n);
    if (w && w.ref == null) add('the hole line has no number (add ref with the hole number)', h.n);
  }
  const issues = [...by].map(([msg, ns]) => `Hole${ns.length > 1 ? 's' : ''} ${listHoles(ns)}: ${msg}.`);
  const spare = data.holes.filter((w) => w.ref == null && ![...wayOf.values()].includes(w)).length;
  if (spare) issues.push(`${spare} hole line${spare === 1 ? ' has' : 's have'} no number (ref) and couldn't be matched to a hole.`);
  return issues;
}

// 1, 2, 3, 5 -> "1–3, 5"
function listHoles(ns) {
  const out = [];
  for (let i = 0; i < ns.length; i++) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    out.push(j - i >= 2 ? `${ns[i]}–${ns[j]}` : j > i ? `${ns[i]}, ${ns[j]}` : `${ns[i]}`);
    i = j;
  }
  return out.join(', ');
}

// The line of play as {lat, lon}: the saved map line, else tee to green.
export function holeLine(courseHole) {
  if (courseHole?.features?.line?.length >= 2) return ringPts(courseHole.features.line);
  if (courseHole?.tee && courseHole?.green) return [courseHole.tee, courseHole.green];
  return null;
}

// A rough fairway for a par 4 or 5 with none mapped: a 30 m wide strip
// along the line of play, from where a typical drive lands to just short of
// the green. Only for drawing; lies never use it.
export function estimateFairway(courseHole) {
  if (!courseHole || courseHole.par < 4 || courseHole.features?.fairways?.length) return null;
  const line = holeLine(courseHole);
  if (!line) return null;
  const len = lineLength(line);
  const from = Math.min(150, Math.max(70, len * 0.33));
  const to = len - 22;
  if (to - from < 40) return null;
  const O = line[0];
  const xy = line.map((p) => toLocal(O, p));
  // point and unit direction at distance d along the line
  const at = (d) => {
    let run = 0;
    for (let i = 0; i < xy.length - 1; i++) {
      const a = xy[i], b = xy[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (run + L >= d || i === xy.length - 2) {
        const t = L ? Math.min(1, Math.max(0, (d - run) / L)) : 0;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, ux: (b.x - a.x) / (L || 1), uy: (b.y - a.y) / (L || 1) };
      }
      run += L;
    }
    return null;
  };
  const HALF = 15;
  const n = Math.max(2, Math.round((to - from) / 20));
  const left = [], right = [];
  for (let k = 0; k <= n; k++) {
    const p = at(from + ((to - from) * k) / n);
    // narrower at the ends, so they round off once smoothed
    const w = k === 0 || k === n ? HALF * 0.6 : HALF;
    left.push({ x: p.x - p.uy * w, y: p.y + p.ux * w });
    right.push({ x: p.x + p.uy * w, y: p.y - p.ux * w });
  }
  const ring = [...left, ...right.reverse()];
  return ring.map((q) => r7(fromLocal(O, q)));
}

// ---------- lies ----------
export const LIE_LABEL = { green: 'Green', bunker: 'Bunker', water: 'Water', tee: 'Tee', fairway: 'Fairway', rough: 'Rough' };

// What the ball is sitting in at point p, from the hole's map.
// Returns null when the hole has no map to tell (then nothing is guessed).
export function lieAt(p, courseHole) {
  if (!p || !courseHole) return null;
  const shape = courseHole.shape, f = courseHole.features;
  if (shape?.polygon && inside(p, smoothed(shape.polygon))) return 'green';
  const any = (rings) => (rings ?? []).some((r) => inside(p, smoothed(r)));
  if (any(f?.bunkers) || any(shape?.bunkers)) return 'bunker';
  if (!f) return null;
  if (any(f.water)) return 'water';
  if (any(f.fairways)) return 'fairway';
  if (any(f.tees)) return 'tee';
  // Off every mapped surface. Only call it rough when the hole's fairway is
  // mapped (or it's a par 3, which has none), otherwise we can't know.
  return f.fairways?.length || courseHole.par === 3 ? 'rough' : null;
}

// A hole is mapped well enough to mark lies when it has its own fairway
// outline (or is a par 3) and a green outline.
export function holeMapped(courseHole) {
  return !!(courseHole?.shape?.polygon && courseHole.features && (courseHole.features.fairways?.length || courseHole.par === 3));
}

// The lie to mark on a shot played from point p, from the hole map: fairway,
// rough or bunker. Null when the map can't say (unmapped hole, or a ball on
// the green, a tee or in water, which the player sorts out).
export function autoLie(p, courseHole) {
  if (!holeMapped(courseHole)) return null;
  const lie = lieAt(p, courseHole);
  return lie === 'fairway' || lie === 'rough' || lie === 'bunker' ? lie : null;
}

// Mark (or re-mark) a shot's lie from the map unless the player chose it.
// Returns true when the shot changed. The tee shot is left as 'tee'.
export function applyAutoLie(shot, courseHole, isTee) {
  // Any lie the map didn't set is the player's (older rounds have no flag).
  if (shot.lieByHand || (shot.lie && !shot.lieAuto)) return false;
  // A shot that became the hole's first (an earlier one was deleted, such as
  // a practice swing by the tee) is the tee shot: the map's lie gives way.
  if (isTee) {
    if (shot.lie === 'tee') return false;
    shot.lie = 'tee';
    delete shot.lieAuto;
    return true;
  }
  const lie = autoLie({ lat: shot.lat, lon: shot.lon }, courseHole);
  if (lie === (shot.lie ?? null) && !!shot.lieAuto === !!lie) return false;
  if (!lie && !shot.lieAuto) return false; // nothing to say, and nothing of ours to clear
  shot.lie = lie;
  shot.lieAuto = !!lie;
  return true;
}

