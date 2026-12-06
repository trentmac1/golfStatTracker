// Green shapes and slopes.
//
// Outlines come from OpenStreetMap (golf=green, matched to golf=hole by its
// ref number). Heights come from the Queensland Government's bare-ground
// LiDAR terrain model (QldDem, 0.5–1 m), fetched as one small float32 TIFF per
// green. Both are fetched once from the phone and saved with the course, so
// the preview works offline.
import { toLocal, fromLocal, distance } from './geo.js';
import { matchFeatures, holeLinesFromOsm, osmIssues, readOsm } from './holemap.js';

export const DEM_URL = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer';
// Mirrors. Queries go as GET, which needs no CORS preflight. The main
// server goes first: on 6 Dec 2026 overpass.private.coffee answered quickly
// but with data from 31 May 2026, so Keperra's newly mapped holes never
// arrived. Every answer's data date is checked (see raceMirrors).
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
// An answer whose data is older than this counts as a failure while another
// mirror might do better; it's used only if nothing fresher comes.
export const MAX_DATA_AGE_MS = 3 * 24 * 3600 * 1000;

// The mirror that answered last (with fresh data) goes first next time.
let preferred = 0;

// When a mirror's data was last updated from OpenStreetMap (null if it doesn't say).
export const dataDate = (json) => {
  const t = Date.parse(json?.osm3s?.timestamp_osm_base ?? '');
  return Number.isFinite(t) ? t : null;
};

// One query to the mirrors, hedged: the first mirror gets `hedgeMs` to
// answer before the next is tried alongside it (or straight away if it
// fails), and the first good answer wins; the others are cancelled. An
// answer with stale data (a mirror that has stopped updating) doesn't win:
// the others still get their chance, and the stale one is used only if none
// of them answers. At most one request per mirror. Returns the parsed JSON;
// `json.stale` is the data date when only stale data came back.
function raceMirrors(q, { fetchFn, signal, timeoutMs, hedgeMs, now = Date.now() }) {
  const order = OVERPASS.map((_, i) => (i + preferred) % OVERPASS.length);
  return new Promise((resolve, reject) => {
    const ctls = [];
    let next = 0, failed = 0, done = false, last, hedge, staleBest = null;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(hedge); ctls.forEach((c) => c.abort()); signal?.removeEventListener('abort', onAbort); fn(v); };
    const onAbort = () => finish(reject, signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', onAbort);
    const fail = (err) => {
      last = err;
      if (++failed >= order.length) {
        if (staleBest) finish(resolve, Object.assign(staleBest.json, { stale: new Date(staleBest.date).toISOString() }));
        else finish(reject, last);
      } else if (next === failed) start(); // nothing else running: try the next now
    };
    const start = () => {
      clearTimeout(hedge);
      if (done || next >= order.length) return;
      const i = order[next++];
      const ctl = new AbortController();
      ctls.push(ctl);
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      fetchFn(`${OVERPASS[i]}?${new URLSearchParams({ data: q })}`, { signal: ctl.signal })
        .then(async (res) => { if (!res.ok) throw new Error(`server said ${res.status}`); return res.json(); })
        .then((json) => {
          const date = dataDate(json);
          if (date != null && now - date > MAX_DATA_AGE_MS) {
            if (!staleBest || date > staleBest.date) staleBest = { json, date };
            throw new Error(`map data from ${new Date(date).toISOString().slice(0, 10)}`);
          }
          preferred = i;
          finish(resolve, json);
        })
        .catch(fail)
        .finally(() => clearTimeout(timer));
      hedge = setTimeout(start, hedgeMs);
    };
    start();
  });
}

async function overpass(q, { fetchFn = fetch, signal, timeoutMs = 25000, once = false, hedgeMs = 8000, now } = {}) {
  let last;
  for (let round = 0; round < (once ? 1 : 2); round++) { // a second round: these servers are busy, not down
    if (round) await new Promise((r) => setTimeout(r, 1500));
    try {
      const json = await raceMirrors(q, { fetchFn, signal, timeoutMs, hedgeMs, now });
      // Only stale data: one more round may reach a fresh mirror; keep it in case not.
      if (json.stale && !once && round === 0) { last = Object.assign(new Error(`map data from ${json.stale.slice(0, 10)}`), { json }); continue; }
      return json;
    } catch (err) {
      if (!last?.json) last = err;
      if (signal?.aborted) throw err;
    }
  }
  if (last?.json) return last.json;
  throw new Error(`Couldn't reach OpenStreetMap's map servers (${last?.name === 'AbortError' ? 'timed out' : last?.message ?? 'no response'}). Try again in a minute.`);
}
export const CREDITS = 'Course outlines © OpenStreetMap contributors (ODbL). Heights © State of Queensland (QldDem LiDAR).';

// ---------- geometry helpers ----------
const centroidOf = (poly) => ({
  lat: poly.reduce((a, p) => a + p.lat, 0) / poly.length,
  lon: poly.reduce((a, p) => a + p.lon, 0) / poly.length,
});

export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > pt.lat) !== (b.lat > pt.lat) &&
        pt.lon < ((b.lon - a.lon) * (pt.lat - a.lat)) / (b.lat - a.lat) + a.lon) inside = !inside;
  }
  return inside;
}

function polyDistance(pt, poly) {
  if (pointInPolygon(pt, poly)) return 0;
  return Math.min(...poly.map((p) => distance(pt, p)));
}

// Where the line from `from` through the green centre enters and leaves the
// polygon: the green's front and back along the line of play.
export function frontBack(poly, from, centre) {
  const c = centre ?? centroidOf(poly);
  const v = toLocal(c, from);
  const len = Math.hypot(v.x, v.y) || 1;
  const u = { x: -v.x / len, y: -v.y / len }; // direction of play
  let tmin = Infinity, tmax = -Infinity;
  const pts = poly.map((p) => toLocal(c, p));
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    // intersect ray c + t*u with segment a-b
    const ex = b.x - a.x, ey = b.y - a.y;
    const den = u.x * ey - u.y * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (a.x * ey - a.y * ex) / den;
    const s = (a.x * u.y - a.y * u.x) / den;
    if (s < 0 || s > 1) continue;
    tmin = Math.min(tmin, t); tmax = Math.max(tmax, t);
  }
  if (!Number.isFinite(tmin) || tmin > 0 || tmax < 0) return null;
  return { front: fromLocal(c, { x: u.x * tmin, y: u.y * tmin }), back: fromLocal(c, { x: u.x * tmax, y: u.y * tmax }) };
}

// ---------- OpenStreetMap ----------
const wayPts = (e) => (e.geometry ?? []).map((g) => ({ lat: g.lat, lon: g.lon }));

// Everything the hole maps use. Keep in step with analysis/greens/update_osm.py.
export const OSM_KINDS = 'green|hole|bunker|fairway|tee|water_hazard|lateral_water_hazard';

// The Overpass query for a course: every golf feature in the box (nodes,
// ways and multipolygon relations, with geometry), plus everything inside
// the golf course that contains `centre`, so holes away from the points the
// course already has (holes added to the map later) aren't cut off.
export function osmQuery(bbox, centre) {
  const [south, west, north, east] = bbox;
  const sel = `nwr["golf"~"^(${OSM_KINDS})$"]`;
  const inCourse = centre ? `is_in(${centre.lat},${centre.lon})->.ar;area.ar["leisure"="golf_course"]->.a;` : '';
  return `[out:json][timeout:90];${inCourse}(${sel}(${south},${west},${north},${east});${centre ? `${sel}(area.a);` : ''});out geom;`;
}

export async function fetchOsm(bbox, { fetchFn = fetch, signal, centre, hedgeMs = 10000, now } = {}) {
  return overpass(osmQuery(bbox, centre), { fetchFn, signal, timeoutMs: 45000, hedgeMs, now });
}

// Trees for the hole maps (drawing only): woods and forest (ways and
// multipolygon relations), tree rows and single trees. Relations come cut to
// the box: a forest kilometres across would otherwise be a huge download, and
// one that doesn't fit is left undrawn rather than drawn wrong.
export function treesQuery(bbox, centre) {
  const [south, west, north, east] = bbox;
  const box = `(${south},${west},${north},${east})`;
  const ways = ['way["natural"~"^(wood|tree_row)$"]', 'way["landuse"="forest"]', 'node["natural"="tree"]'];
  const inCourse = centre ? `is_in(${centre.lat},${centre.lon})->.ar;area.ar["leisure"="golf_course"]->.a;` : '';
  return `[out:json][timeout:60];${inCourse}(${ways.map((w) => `${w}${box};${centre ? `${w}(area.a);` : ''}`).join('')});out geom;`
    + `(relation["natural"="wood"]${box};relation["landuse"="forest"]${box};);out geom${box};`;
}

// The box around everything a course's golf features cover, plus `pad` degrees.
export function osmExtent(osm, pad = 0.0008) {
  const pts = (osm?.elements ?? []).flatMap((e) => e.geometry ?? e.members?.flatMap((m) => m.geometry ?? []) ?? (Number.isFinite(e.lat) ? [e] : []))
    .filter((g) => g && Number.isFinite(g.lat));
  if (!pts.length) return null;
  const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
  return [Math.min(...lats) - pad, Math.min(...lons) - pad, Math.max(...lats) + pad, Math.max(...lons) + pad];
}

// Elements from several responses, each once.
const mergeOsm = (...rs) => {
  const seen = new Set();
  return { elements: rs.flatMap((r) => r?.elements ?? []).filter((e) => { const k = `${e.type}/${e.id}`; if (seen.has(k)) return false; seen.add(k); return true; }) };
};

// Match OSM greens (and nearby bunkers) to the course's holes, through each
// hole's line of play (holeLinesFromOsm in holemap.js).
// Returns { [holeNumber]: { polygon, point, bunkers, playFrom, fromOsmHole, mistagged } }:
// `polygon` is null for a green mapped only as a point.
export function matchGreens(course, osm, matched = holeLinesFromOsm(course, osm)) {
  const { data, lines, greens } = matched;
  const out = {};
  for (const h of course.holes) {
    const g = greens.get(h.n);
    if (!g) continue;
    const way = lines.get(h.n);
    const polygon = g.ring;
    const c = polygon ? centroidOf(polygon) : g.point;
    const ends = way && way.length >= 2 && (polygon ? polyDistance(way.at(-1), polygon) < 25 : distance(way.at(-1), c) < 25);
    out[h.n] = {
      polygon, point: polygon ? null : g.point,
      bunkers: polygon ? data.bunkers.filter((b) => polyDistance(c, b) < 45 && b.some((p) => polyDistance(p, polygon) < 12)) : [],
      // Line of play: the map's hole line, if it actually ends at this green.
      playFrom: ends ? way.at(-2) : h.tee ?? null,
      fromOsmHole: !!ends,
      ...(g.mistagged ? { mistagged: g.mistagged } : {}),
    };
  }
  return out;
}

// ---------- heights ----------
// Minimal reader for the uncompressed float32 TIFF ArcGIS returns (strips or tiles).
export function readTiff(buf) {
  const dv = new DataView(buf);
  const le = dv.getUint16(0) === 0x4949;
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
  const ifd = u32(4);
  const n = u16(ifd);
  const tags = {};
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8 };
  for (let k = 0; k < n; k++) {
    const o = ifd + 2 + 12 * k;
    const tag = u16(o), type = u16(o + 2), count = u32(o + 4);
    const bytes = (SIZE[type] ?? 1) * count;
    const at = bytes <= 4 ? o + 8 : u32(o + 8);
    const vals = [];
    for (let i = 0; i < Math.min(count, 4096); i++) {
      if (type === 3) vals.push(u16(at + 2 * i));
      else if (type === 4) vals.push(u32(at + 4 * i));
      else if (type === 16) vals.push(Number(dv.getBigUint64(at + 8 * i, le)));
    }
    tags[tag] = vals;
  }
  const W = tags[256][0], H = tags[257][0];
  if ((tags[259]?.[0] ?? 1) !== 1) throw new Error('Compressed height data is not supported');
  if ((tags[258]?.[0] ?? 32) !== 32) throw new Error('Unexpected height data format');
  const z = new Float32Array(W * H);
  const f32 = (o) => dv.getFloat32(o, le);
  if (tags[322]) { // tiled
    const tw = tags[322][0], th = tags[323][0];
    const across = Math.ceil(W / tw);
    tags[324].forEach((off, t) => {
      const tx = (t % across) * tw, ty = Math.floor(t / across) * th;
      for (let r = 0; r < th && ty + r < H; r++)
        for (let c = 0; c < tw && tx + c < W; c++) z[(ty + r) * W + tx + c] = f32(off + 4 * (r * tw + c));
    });
  } else { // strips
    const rps = tags[278]?.[0] ?? H;
    tags[273].forEach((off, s) => {
      for (let r = 0; r < rps && s * rps + r < H; r++)
        for (let c = 0; c < W; c++) z[(s * rps + r) * W + c] = f32(off + 4 * (r * W + c));
    });
  }
  return { W, H, z };
}

// Height grid covering the polygon plus a margin, at about 1 m per cell.
export async function fetchHeights(polygon, { fetchFn = fetch, margin = 5, signal } = {}) {
  const c = centroidOf(polygon);
  const loc = polygon.map((p) => toLocal(c, p));
  const xs = loc.map((p) => p.x), ys = loc.map((p) => p.y);
  const x0 = Math.min(...xs) - margin, x1 = Math.max(...xs) + margin;
  const y0 = Math.min(...ys) - margin, y1 = Math.max(...ys) + margin;
  const W = Math.min(150, Math.max(8, Math.round(x1 - x0)));
  const H = Math.min(150, Math.max(8, Math.round(y1 - y0)));
  const sw = fromLocal(c, { x: x0, y: y0 }), ne = fromLocal(c, { x: x1, y: y1 });
  const p = new URLSearchParams({
    bbox: `${sw.lon},${sw.lat},${ne.lon},${ne.lat}`, bboxSR: '4326', imageSR: '4326', size: `${W},${H}`,
    format: 'tiff', compression: 'None', pixelType: 'F32', noData: '-9999',
    interpolation: 'RSP_BilinearInterpolation', f: 'image',
  });
  const res = await fetchFn(`${DEM_URL}/exportImage?${p}`, { signal });
  if (!res.ok) throw new Error(`Height service said ${res.status}`);
  const t = readTiff(await res.arrayBuffer());
  const z = Array.from(t.z, (v) => (v < -1000 || !Number.isFinite(v) ? null : Math.round(v * 100) / 100));
  if (z.every((v) => v == null)) throw new Error('No LiDAR heights here (outside Queensland coverage?)');
  // Row 0 is the north edge. Cell centres span the box.
  return { origin: c, x0, y0, dx: (x1 - x0) / t.W, dy: (y1 - y0) / t.H, W: t.W, H: t.H, z };
}

// Which LiDAR survey covers a point (name like "Moreton_Bay_2018_LGA").
export async function fetchSurvey(pt, { fetchFn = fetch } = {}) {
  try {
    const p = new URLSearchParams({
      geometry: JSON.stringify({ points: [[pt.lon, pt.lat]], spatialReference: { wkid: 4326 } }),
      geometryType: 'esriGeometryMultipoint', returnFirstValueOnly: 'true', outFields: 'name', f: 'json',
    });
    const res = await fetchFn(`${DEM_URL}/getSamples`, { method: 'POST', body: p });
    const d = await res.json();
    const name = d.samples?.[0]?.attributes?.name ?? null;
    return { name, year: name?.match(/(19|20)\d\d/)?.[0] ?? null };
  } catch { return { name: null, year: null }; }
}

// ---------- analysis ----------
// Height at local metres (x east, y north) by bilinear interpolation.
export function heightAt(grid, x, y) {
  const fx = (x - grid.x0) / grid.dx - 0.5;
  const fy = (grid.y0 + grid.H * grid.dy - y) / grid.dy - 0.5; // row 0 = north
  const c0 = Math.floor(fx), r0 = Math.floor(fy);
  const v = (r, c) => (r < 0 || c < 0 || r >= grid.H || c >= grid.W ? null : grid.z[r * grid.W + c]);
  const a = v(r0, c0), b = v(r0, c0 + 1), cc = v(r0 + 1, c0), d = v(r0 + 1, c0 + 1);
  if ([a, b, cc, d].some((q) => q == null)) return v(Math.round(fy), Math.round(fx));
  const tx = fx - c0, ty = fy - r0;
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + cc * (1 - tx) * ty + d * tx * ty;
}

// Slope analysis inside the green. Local gradients span 5 m, which keeps the
// LiDAR's few-centimetre noise from showing as false breaks but keeps tiers.
export function analyse(grid, polygon, { step = 3.2, window = 2.5 } = {}) {
  const c = grid.origin;
  const loc = polygon.map((p) => toLocal(c, p));
  const inside = (x, y) => {
    let ins = false;
    for (let i = 0, j = loc.length - 1; i < loc.length; j = i++) {
      const a = loc[i], b = loc[j];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) ins = !ins;
    }
    return ins;
  };
  // Plane fit z = a x + b y + k over the green.
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  let zmin = Infinity, zmax = -Infinity;
  const xs = loc.map((p) => p.x), ys = loc.map((p) => p.y);
  const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  for (let y = by0; y <= by1; y += 0.75) for (let x = bx0; x <= bx1; x += 0.75) {
    if (!inside(x, y)) continue;
    const z = heightAt(grid, x, y);
    if (z == null) continue;
    n++; sx += x; sy += y; sz += z; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z;
    zmin = Math.min(zmin, z); zmax = Math.max(zmax, z);
  }
  if (n < 10) return null;
  const mx = sx / n, my = sy / n, mz = sz / n;
  const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
  const cxz = sxz / n - mx * mz, cyz = syz / n - my * mz;
  const det = cxx * cyy - cxy * cxy;
  const ga = (cxz * cyy - cyz * cxy) / det; // dz/dx (east)
  const gb = (cyz * cxx - cxz * cxy) / det; // dz/dy (north)
  const plane = { pct: 100 * Math.hypot(ga, gb), downhill: { x: -ga, y: -gb } };

  // Local gradients on a lattice for arrows.
  const arrows = [];
  for (let y = by0 + step / 2; y <= by1; y += step) for (let x = bx0 + step / 2; x <= bx1; x += step) {
    if (!inside(x, y)) continue;
    const zx1 = heightAt(grid, x + window, y), zx0 = heightAt(grid, x - window, y);
    const zy1 = heightAt(grid, x, y + window), zy0 = heightAt(grid, x, y - window);
    if ([zx1, zx0, zy1, zy0].some((q) => q == null)) continue;
    const gx = (zx1 - zx0) / (2 * window), gy = (zy1 - zy0) / (2 * window);
    arrows.push({ x, y, dx: -gx, dy: -gy, pct: 100 * Math.hypot(gx, gy) });
  }
  const steep = arrows.filter((a) => a.pct > 4).length / Math.max(1, arrows.length);
  return { plane, relief: zmax - zmin, zmin, zmax, arrows, steepShare: steep };
}

// Describe the fall relative to the player: `play` is the direction of play
// (local x/y), `downhill` the fall direction.
export function describeFall(plane, play) {
  if (!plane || plane.pct < 0.6) return 'Nearly flat';
  const pl = Math.hypot(play.x, play.y) || 1, dl = Math.hypot(plane.downhill.x, plane.downhill.y) || 1;
  const ux = play.x / pl, uy = play.y / pl;
  const fx = plane.downhill.x / dl, fy = plane.downhill.y / dl;
  const along = fx * ux + fy * uy;   // + = away from you
  const across = fx * uy - fy * ux;  // + = to your right
  const parts = [];
  if (Math.abs(along) > 0.38) parts.push(along > 0 ? 'away from you' : 'towards you');
  if (Math.abs(across) > 0.38) parts.push(across > 0 ? 'to the right' : 'to the left');
  const strength = plane.pct >= 3 ? 'Steep' : plane.pct >= 1.5 ? 'Moderate' : 'Gentle';
  return `${strength} fall ${parts.join(' and ')}`;
}

// ---------- whole course ----------
// A tee nobody placed: none yet, one taken from the map (a tee box, or the
// start of a hole line, which is how courses from the map got their tees
// before tee boxes were used), or older ones sitting on a hole line's start.
// Placed tees have had edit times since 0.8.x (Oct 2026), so on a course
// added from the map a tee without one came from a hole line, maybe one
// that has since been redrawn (Keperra 21, Dec 2026).
function teeFromMapOrNone(h, holeStarts, course) {
  if (h.edits?.tee) return false;
  if (!h.tee || h.tee.fromMap || course.source === 'osm') return true;
  return holeStarts.some((p) => distance(p, h.tee) < 3);
}

// Fetch outlines (OSM, or `osmData` if bundled) and heights for every hole.
// Mutates and returns `course`. `onProgress(done, total, label)`.
// Greens and tees the player placed (or another player shared) are never
// replaced; estimated ones and ones from an earlier map download are.
const fmtDay = (t) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

export async function buildCourseGreens(course, { osmData, fetchFn = fetch, onProgress, signal, trees = true, concurrency = 4, now } = {}) {
  const pts = course.holes.flatMap((h) => [h.green, h.tee]).filter(Boolean);
  const ctr = course.centre ?? pts[0];
  if (!ctr) throw new Error('Set the course location first (place one green on the map).');
  const all = [...pts, ctr];
  const lats = all.map((p) => p.lat), lons = all.map((p) => p.lon);
  const pad = pts.length > 1 ? 0.004 : 0.012; // ~400 m around known points, ~1.2 km around a bare centre
  const box = [Math.min(...lats) - pad, Math.min(...lons) - pad, Math.max(...lats) + pad, Math.max(...lons) + pad];
  // Everything that doesn't depend on anything else starts at once: the
  // golf features, the trees (a separate request that may fail without
  // stopping the rest, and has until the heights are done to answer) and
  // which LiDAR survey covers the course.
  const surveyP = fetchSurvey(ctr, { fetchFn });
  const hasTrees = (o) => (o?.elements ?? []).some((e) => e.tags?.natural === 'wood' || e.tags?.landuse === 'forest' || e.tags?.natural === 'tree');
  const treesP = trees && !hasTrees(osmData)
    ? overpass(treesQuery(osmData ? osmExtent(osmData) ?? box : box, ctr), { fetchFn, signal, timeoutMs: 60000, once: true, hedgeMs: 12000, now }).catch((err) => err)
    : Promise.resolve(null);
  let osm = osmData;
  if (!osm) {
    onProgress?.(0, course.holes.length, 'Getting green outlines');
    osm = await fetchOsm(box, { fetchFn, signal, centre: ctr, now });
  }
  // Every mirror that answered had old data. Don't let it replace hole maps
  // saved from newer data (they'd lose holes mapped since); otherwise use it,
  // and say so.
  const staleDate = osm.stale ? Date.parse(osm.stale) : null;
  if (staleDate) {
    // dataAt: the map data's own date; saves from before 0.10.1 only have the fetch time.
    const saved = Math.max(0, ...course.holes.flatMap((h) => [h.features, h.shape]).map((x) => Date.parse(x?.dataAt ?? x?.fetchedAt ?? '') || 0));
    if (saved > staleDate) {
      throw new Error(`OpenStreetMap's map servers only have data up to ${fmtDay(staleDate)} right now, older than the hole maps already saved, so nothing was changed. Try again later.`);
    }
  }
  const dataAt = dataDate(osm) ? new Date(dataDate(osm)).toISOString() : undefined;
  const lineMatch = holeLinesFromOsm(course, osm);
  const matched = matchGreens(course, osm, lineMatch);
  const issues = osmIssues(course, lineMatch);
  const holeStarts = lineMatch.data.holes.map((w) => w.pts[0]);
  const survey = await surveyP;
  let done = 0, ok = 0, slopes = 0, noHeights = 0, reused = 0;
  const problems = [];
  const r7 = (p) => [Math.round(p.lat * 1e7) / 1e7, Math.round(p.lon * 1e7) / 1e7];
  const placed = (h) => !!(h.green && !h.green.estimated && !h.green.fromMap);
  const needHeights = [];
  for (const h of course.holes) {
    const m = matched[h.n];
    // A green mapped as a point: its position, and an oval for the outline.
    if (m?.point && !placed(h)) h.green = { lat: m.point.lat, lon: m.point.lon, estimated: false, fromMap: true };
    let polygon = m?.polygon ?? null;
    let source = 'osm';
    if (!polygon && h.green && !h.green.estimated) { polygon = ellipseFromPoints(h); source = 'estimate'; }
    if (!polygon) { problems.push(h.n); continue; }
    const playFrom = m?.playFrom ?? h.tee ?? null;
    // Outline and positions first: these work anywhere OpenStreetMap does.
    const cen = centroidOf(polygon);
    if (m?.polygon && !placed(h)) {
      const moved = !h.green || distance(h.green, cen) > 1;
      h.green = { ...cen, estimated: false, fromMap: true };
      // Front and back worked out from an earlier green go with it.
      if (moved && !h.edits?.front) delete h.front;
      if (moved && !h.edits?.back) delete h.back;
    }
    if (!h.front || !h.back) {
      const fb = playFrom ? frontBack(polygon, playFrom, h.green) : null;
      if (fb) { h.front ??= fb.front; h.back ??= fb.back; }
    }
    const stored = polygon.map(r7);
    // The same outline as last time keeps its heights: no need to fetch them again.
    const same = h.shape?.grid && JSON.stringify(h.shape.polygon) === JSON.stringify(stored);
    h.shape = {
      polygon: stored, bunkers: (m?.bunkers ?? []).map((b) => b.map(r7)),
      source, playFrom, grid: same ? h.shape.grid : null,
      survey: same ? h.shape.survey ?? survey : survey, fetchedAt: new Date().toISOString(), dataAt,
    };
    ok++;
    if (same) { slopes++; reused++; } else needHeights.push({ h, polygon });
  }
  done = course.holes.length - needHeights.length;
  onProgress?.(done, course.holes.length, 'Getting green slopes');
  // Heights: Queensland only, a few greens at a time. After two greens with
  // no coverage, stop asking.
  const queue = [...needHeights];
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      if (noHeights < 2) {
        try {
          job.h.shape.grid = await fetchHeights(job.polygon, { fetchFn, signal });
          slopes++;
        } catch (err) {
          if (signal?.aborted) throw err;
          noHeights++;
        }
      }
      onProgress?.(++done, course.holes.length, `Green slopes: hole ${job.h.n}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  const treeData = await treesP;
  const treesFailed = treeData instanceof Error;
  if (treesFailed && signal?.aborted) throw treeData;
  if (treeData && !treesFailed) {
    const t = readOsm(treeData);
    Object.assign(lineMatch.data, { woods: t.woods, clearings: t.clearings, treeRows: t.treeRows, trees: t.trees });
  }
  // Fairways, tees, bunkers, water and trees for the hole maps, matched once
  // the greens above are placed. Holes with no line of play yet are left alone.
  const features = matchFeatures(course, osm, lineMatch);
  const fetchedAt = new Date().toISOString();
  let tees = 0;
  for (const h of course.holes) {
    const f = features[h.n];
    if (!f) continue;
    const { teeFromMap, ...rest } = f;
    h.features = { ...rest, fetchedAt, dataAt };
    // The hole's tee from the map's tee box, unless the player placed one.
    if (teeFromMap && teeFromMapOrNone(h, holeStarts, course)) { h.tee = { ...teeFromMap, fromMap: true }; tees++; }
  }
  if (!course.centre && ctr) course.centre = ctr;
  course.osmIssues = issues;
  const fairways = course.holes.filter((h) => h.features?.fairways?.length).length;
  return { course, ok, slopes, problems, fairways, tees, issues, treesFailed, reused, staleData: staleDate ? fmtDay(staleDate) : null };
}

// ---------- finding a course ----------
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

const placeFromNominatim = (r) => ({
  name: r.name || r.display_name.split(',')[0],
  where: r.display_name.split(',').slice(1, 4).join(',').trim(),
  centre: { lat: Number(r.lat), lon: Number(r.lon) },
  // Nominatim: [south, north, west, east] -> [south, west, north, east]
  bbox: [Number(r.boundingbox[0]), Number(r.boundingbox[2]), Number(r.boundingbox[1]), Number(r.boundingbox[3])],
  source: 'osm',
});
const isCourse = (r) => r.category === 'leisure' && r.type === 'golf_course';

async function nominatim(params, fetchFn) {
  const res = await fetchFn(`${NOMINATIM}?${new URLSearchParams({ format: 'jsonv2', ...params })}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Course search failed (${res.status}). Try again in a moment.`);
  return res.json();
}

const overpassCourse = (pt) => (e) => ({
  name: e.tags.name,
  where: [e.tags['addr:suburb'], e.tags['addr:city']].filter(Boolean).join(', '),
  centre: { lat: e.center.lat, lon: e.center.lon },
  bbox: [e.bounds.minlat, e.bounds.minlon, e.bounds.maxlat, e.bounds.maxlon],
  km: distance(pt, { lat: e.center.lat, lon: e.center.lon }) / 1000,
  source: 'osm',
});

// Every mapped golf course within `km` of `pt`, nearest first.
// Nominatim (reliable, fast) pages past its 40-result limit with
// exclude_place_ids; the Overpass mirrors are the fallback.
const areaCache = new Map();
export async function coursesAround(pt, { km = 30, fetchFn = fetch, maxPages = 4 } = {}) {
  const key = `${pt.lat.toFixed(2)},${pt.lon.toFixed(2)},${km}`;
  if (areaCache.has(key)) return areaCache.get(key);
  let out = [];
  try {
    const deg = km / 111, dlon = deg / Math.cos((pt.lat * Math.PI) / 180);
    const ids = [];
    for (let page = 0; page < maxPages; page++) {
      if (page) await pause(1100); // Nominatim allows one request a second
      const list = await nominatim({
        q: 'golf course', limit: '40', bounded: '1',
        viewbox: `${pt.lon - dlon},${pt.lat + deg},${pt.lon + dlon},${pt.lat - deg}`,
        ...(ids.length ? { exclude_place_ids: ids.join(',') } : {}),
      }, fetchFn);
      ids.push(...list.map((r) => r.place_id));
      out.push(...list.filter(isCourse).map(placeFromNominatim));
      if (list.length < 40) break;
    }
    if (!out.length) throw new Error('empty');
  } catch {
    const r = km * 1000;
    const d = await overpass(`[out:json][timeout:25];(way["leisure"="golf_course"](around:${r},${pt.lat},${pt.lon});relation["leisure"="golf_course"](around:${r},${pt.lat},${pt.lon}););out tags center bb;`, { fetchFn, timeoutMs: 15000 });
    out = d.elements.filter((e) => e.tags?.name && e.center && e.bounds).map(overpassCourse(pt));
  }
  out = out.map((c) => ({ ...c, km: distance(pt, c.centre) / 1000 }))
    .filter((c) => c.km <= km * 1.45) // the box's corners reach a little further than km
    .sort((a, b) => a.km - b.km);
  areaCache.set(key, out);
  return out;
}

// Edit distance, for forgiving spellings ("kaperra" -> Keperra).
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
// Words that say what kind of place it is, not which one ("Minnippi Golf &
// Range" is "Minnippi Golf Course" on the map).
const COMMON = new Set(['golf', 'club', 'course', 'country', 'links', 'the', 'and', 'resort',
  'range', 'driving', 'public', 'centre', 'center', 'complex', 'inc', 'ltd', 'association', 'assoc']);
const words = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !COMMON.has(w));

// How well a course name matches what was typed: 0 = not at all.
// Every typed word should match, but an extra word (a suburb, "brisbane")
// is forgiven when the name's first word matched, at a cost of 1 each.
export function nameScore(query, name) {
  const qs = words(query), ns = words(name);
  if (!qs.length || !ns.length) return 0;
  let score = 0, missed = 0, leadHit = false;
  for (const q of qs) {
    let best = 0, hit = null;
    for (const n of ns) {
      let s = 0;
      if (n === q) s = 3;
      else if (n.startsWith(q) || q.startsWith(n) && n.length >= 4) s = 2;
      else if (q.length >= 4 && editDistance(q, n.slice(0, q.length + 1)) <= (q.length >= 7 ? 2 : 1)) s = 1.5;
      else if (q.length >= 4 && editDistance(q, n) <= (q.length >= 7 ? 2 : 1)) s = 1.5;
      if (s > best) { best = s; hit = n; }
    }
    if (!best) { missed++; continue; }
    score += best;
    if (hit === ns[0]) leadHit = true;
  }
  if (!score || (missed && !leadHit)) return 0;
  return Math.max(0.5, score - missed);
}

// Search by name: OpenStreetMap's place search with the name as typed (and
// again without words like "golf club"), then forgiving matching against
// every course around `near` (you, or your other courses).
export async function searchCourses(q, { near, fetchFn = fetch } = {}) {
  const found = [];
  const seen = (c) => found.some((f) => distance(f.centre, c.centre) < 400);
  const add = (c) => { if (!seen(c)) found.push({ ...c, km: c.km ?? (near ? distance(near, c.centre) / 1000 : null) }); };
  const core = words(q).join(' ');
  const queries = [...new Set([q.trim(), core, `${core || q.trim()} golf`].filter(Boolean))];
  let failed = null;
  // Prefer results around `near`, but still find courses further away.
  const bias = near ? { viewbox: `${near.lon - 1},${near.lat + 1},${near.lon + 1},${near.lat - 1}` } : {};
  for (const [i, text] of queries.entries()) {
    if (i) await pause(1100); // Nominatim allows one request a second
    try {
      (await nominatim({ q: text, limit: '10', ...bias }, fetchFn)).filter(isCourse).map(placeFromNominatim)
        .filter((c) => nameScore(q, c.name) > 0) // drop loose matches like "Rowville Lakes" for "north lakes"
        .forEach(add);
    } catch (err) { failed = err; }
    if (found.length) break;
  }
  if (near && !found.length) {
    const around = await coursesAround(near, { km: 60, fetchFn }).catch(() => []);
    around.map((c) => ({ ...c, score: nameScore(q, c.name) }))
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score || a.km - b.km)
      .forEach(add);
  }
  if (!found.length && failed) throw failed;
  return found;
}

// One list from several sources, best source first: a course found again
// within `metres` of one already listed is the same course and is dropped.
// Results without a centre are kept (nothing to compare).
export function mergeCourseResults(lists, { metres = 1200 } = {}) {
  const out = [];
  for (const list of lists) {
    for (const c of list ?? []) {
      if (c.centre && out.some((o) => o.centre && distance(o.centre, c.centre) < metres)) continue;
      out.push(c);
    }
  }
  return out;
}

// Where to draw a missing course in OpenStreetMap's editor.
export const osmEditUrl = (pt, zoom = 17) => `https://www.openstreetmap.org/edit?editor=id#map=${zoom}/${pt.lat.toFixed(5)}/${pt.lon.toFixed(5)}`;

// Golf courses near a point.
export async function nearbyCourses(pt, { fetchFn = fetch } = {}) {
  return coursesAround(pt, { km: 25, fetchFn });
}

// A par from the hole's length along its map line (tee to green centre).
// Cut-offs fitted to Pine Rivers and Ashgrove, where they get all 36 holes
// right (longest par 3 164 m, par 4s 236-389 m, shortest par 5 415 m).
export function parFromLength(m) {
  if (m < 225) return 3;
  if (m < 400) return 4;
  return 5;
}

// Holes from the map's numbered hole lines: pars, stroke index (if tagged),
// tee (start of the line). Returns null when the holes aren't numbered.
export function holesFromOsm(osm) {
  const ways = (osm?.elements ?? []).filter((e) => e.tags?.golf === 'hole' && /^\d+$/.test(e.tags.ref ?? ''));
  if (!ways.length) return null;
  const byRef = new Map(ways.map((w) => [Number(w.tags.ref), w]));
  const count = Math.max(...byRef.keys());
  if (count > 27 || count < 1) return null;
  return Array.from({ length: count }, (_, i) => {
    const w = byRef.get(i + 1);
    const pts = w ? wayPts(w) : [];
    const par = Number(w?.tags.par);
    const si = Number(w?.tags.handicap);
    const mappedPar = par >= 3 && par <= 6;
    const length = pts.slice(1).reduce((a, p, k) => a + distance(pts[k], p), 0);
    return {
      n: i + 1, par: mappedPar ? par : length ? parFromLength(length) : 4, parMapped: mappedPar,
      parEstimated: !mappedPar && length > 0, length: Math.round(length),
      si: si >= 1 && si <= 18 ? si : null, tee: pts[0] ?? null, mapped: !!w,
      // OSM hole lines run from the tee to the middle of the green
      green: pts.length >= 2 ? pts.at(-1) : null,
    };
  });
}

// Download a found course's map data (bounding box plus a margin).
export async function loadCourseOsm(place, { fetchFn = fetch } = {}) {
  const pad = 0.0015; // ~150 m
  const [s, w, n, e] = place.bbox;
  return fetchOsm([s - pad, w - pad, n + pad, e + pad], { fetchFn, centre: place.centre });
}

// When OSM has no outline: an oval from the front/back points (or a 14 m circle).
export function ellipseFromPoints(h) {
  const c = h.green;
  let len = 28, ang = 0;
  if (h.front && h.back) {
    const f = toLocal(c, h.front), b = toLocal(c, h.back);
    len = Math.max(12, Math.hypot(b.x - f.x, b.y - f.y));
    ang = Math.atan2(b.y - f.y, b.x - f.x);
  }
  const a = len / 2, w = Math.max(8, a * 0.8);
  const out = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * 2 * Math.PI;
    const x = a * Math.cos(t), y = w * Math.sin(t);
    out.push(fromLocal(c, { x: x * Math.cos(ang) - y * Math.sin(ang), y: x * Math.sin(ang) + y * Math.cos(ang) }));
  }
  return out;
}

export const shapePolygon = (shape) => shape.polygon.map(([lat, lon]) => ({ lat, lon }));
