// Ground heights over the whole course, for uphill and downhill "plays like"
// distances.
//
// One coarse grid (about 4-5 m a cell) of the Queensland Government's
// bare-ground LiDAR terrain model (QldDem, the same service the green slopes
// use), fetched with the hole maps (or on its own) and saved on the course
// as `course.terrain`, so it works offline. It's fetched in tiles of at most
// 150 x 150 cells (the size the green requests use), a few at a time, each
// with a time limit and a second try, so a big 27-hole course doesn't fail
// as one large request. Tiles that still fail are left empty and the grid is
// marked `partial`, so it's tried again later. Heights are kept as whole
// decimetres above the grid's lowest point, packed into a base64 string of
// 16-bit numbers (a 450 x 450 grid is about 540 KB). Only on the phone and in
// backups: never sent to the course server.
//
// How much a rise or drop changes a shot is here too (elevationAdjust): the
// aim circle's plays-like distances (aim.js) and club distances on the flat
// (stats.js) both use it.
import { toLocal, fromLocal, distance, median } from './geo.js';
import { DEM_URL, readTiff, heightAt } from './greens.js';

// Elevation rules of thumb (TrackMan's "1 to 1": a yard per yard of rise or
// drop; a little less going down).
export const UP_PER_M = 1.0;    // plays 1 m longer per metre the target is above you
export const DOWN_PER_M = 0.8;  // plays 0.8 m shorter per metre it's below you
export const MAX_RISE_M = 40;   // anything bigger is bad data

// Metres to add to a shot's distance for a rise (target above the player,
// positive) or a drop (negative). The same figure turns a shot's distance
// into what it would have gone on the flat: 150 m up a 10 m rise is 160 m.
export function elevationAdjust(rise) {
  if (!Number.isFinite(rise)) return 0;
  const r = Math.max(-MAX_RISE_M, Math.min(MAX_RISE_M, rise));
  return r >= 0 ? UP_PER_M * r : DOWN_PER_M * r;
}

export const PAD_M = 60;       // around the course's tees, greens and mapped features
export const MAX_CELLS = 450;  // per side, so one request covers the course
export const MIN_CELL_M = 4;
export const TILE = 150;          // cells per side of one request
export const TILE_TIMEOUT_MS = 30000;
export const FAR_M = 4000;       // points this far from the course's middle are mistakes
const NONE = -32768;           // no height for this cell

// Every point that says where the course is: tees, greens, fronts, backs, the
// line of play and the mapped fairways, tees, bunkers and water (not trees,
// which can run far off the course).
export function coursePoints(course) {
  const pts = [];
  const ring = (r) => { for (const [lat, lon] of r ?? []) pts.push({ lat, lon }); };
  for (const h of course?.holes ?? []) {
    for (const p of [h.tee, h.green, h.front, h.back]) if (p) pts.push(p);
    const f = h.features;
    ring(f?.line);
    for (const k of ['fairways', 'tees', 'bunkers', 'water']) for (const r of f?.[k] ?? []) ring(r);
    ring(h.shape?.polygon);
  }
  const ok = pts.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
  if (ok.length < 3) return ok;
  // A stray point (a mistaken tee, a green dropped far away) would stretch
  // the grid over kilometres of nothing: leave out anything far from the middle.
  const mid = { lat: median(ok.map((p) => p.lat)), lon: median(ok.map((p) => p.lon)) };
  return ok.filter((p) => distance(mid, p) <= FAR_M);
}

// Roughly Queensland (QldDem's coverage), so other states don't ask for heights.
export function inQueensland(p) {
  return !!p && p.lat >= -29.2 && p.lat <= -9 && p.lon >= 137.9 && p.lon <= 153.6;
}
export const courseMiddle = (course) => {
  const pts = coursePoints(course);
  return pts.length ? { lat: median(pts.map((p) => p.lat)), lon: median(pts.map((p) => p.lon)) } : course?.centre ?? null;
};

// The box to fetch, in local metres around its centre, or null with fewer
// than two points (nothing to cover yet).
export function terrainBox(course, pad = PAD_M) {
  const pts = coursePoints(course);
  if (pts.length < 2) return null;
  let lat0 = Infinity, lat1 = -Infinity, lon0 = Infinity, lon1 = -Infinity;
  for (const p of pts) { lat0 = Math.min(lat0, p.lat); lat1 = Math.max(lat1, p.lat); lon0 = Math.min(lon0, p.lon); lon1 = Math.max(lon1, p.lon); }
  const origin = { lat: Math.round(((lat0 + lat1) / 2) * 1e6) / 1e6, lon: Math.round(((lon0 + lon1) / 2) * 1e6) / 1e6 };
  const sw = toLocal(origin, { lat: lat0, lon: lon0 }), ne = toLocal(origin, { lat: lat1, lon: lon1 });
  return { origin, x0: sw.x - pad, y0: sw.y - pad, x1: ne.x + pad, y1: ne.y + pad };
}

// Whether a saved grid already covers this box (so a refresh needn't fetch it again).
export function covers(terrain, box) {
  if (!terrain?.z || !box) return false;
  const o = toLocal(terrain.origin, box.origin);
  const tx1 = terrain.x0 + terrain.W * terrain.dx, ty1 = terrain.y0 + terrain.H * terrain.dy;
  return terrain.x0 <= box.x0 + o.x + 1 && terrain.y0 <= box.y0 + o.y + 1 && tx1 >= box.x1 + o.x - 1 && ty1 >= box.y1 + o.y - 1;
}

// ---------- packing ----------
const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

// Heights (metres, null for none) -> { base, z } with z a base64 string.
export function pack(heights) {
  // A loop, not Math.min(...heights): a big course has more cells than a
  // function call can take arguments (Safari stops at about 65,000).
  let lo = Infinity;
  for (const v of heights) if (v != null && Number.isFinite(v) && v < lo) lo = v;
  const base = Number.isFinite(lo) ? Math.floor(lo) : 0;
  const a = new Int16Array(heights.length);
  heights.forEach((v, i) => { a[i] = v == null || !Number.isFinite(v) ? NONE : Math.max(-32767, Math.min(32767, Math.round((v - base) * 10))); });
  // Int16Array is little-endian on every phone and PC this runs on.
  return { base, z: toB64(new Uint8Array(a.buffer)) };
}

export function unpack({ base, z }) {
  const b = fromB64(z);
  const a = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
  return Array.from(a, (v) => (v === NONE ? null : base + v / 10));
}

// ---------- fetching ----------
// One tile: a W x H float32 grid over local box [x0, x1] x [y0, y1], row 0 north.
async function fetchTile(origin, x0, y0, x1, y1, W, H, { fetchFn, signal, timeoutMs }) {
  const sw = fromLocal(origin, { x: x0, y: y0 }), ne = fromLocal(origin, { x: x1, y: y1 });
  const p = new URLSearchParams({
    bbox: `${sw.lon},${sw.lat},${ne.lon},${ne.lat}`, bboxSR: '4326', imageSR: '4326', size: `${W},${H}`,
    format: 'tiff', compression: 'None', pixelType: 'F32', noData: '-9999',
    interpolation: 'RSP_BilinearInterpolation', f: 'image',
  });
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, timeoutMs);
  try {
    const res = await fetchFn(`${DEM_URL}/exportImage?${p}`, { signal: ctl.signal });
    if (!res.ok) throw new Error(`Height service said ${res.status}`);
    const t = readTiff(await res.arrayBuffer());
    if (t.W !== W || t.H !== H) throw new Error(`Height service sent ${t.W} x ${t.H}, not ${W} x ${H}`);
    return t.z;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

// The course's terrain grid, ready to save as `course.terrain`. Throws when
// no tile came back or none has heights (outside Queensland).
export async function fetchTerrain(course, { fetchFn = fetch, signal, box = terrainBox(course), concurrency = 3, timeoutMs = TILE_TIMEOUT_MS, tries = 2, onProgress } = {}) {
  if (!box) throw new Error('No holes on the map yet');
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  const cell = Math.max(MIN_CELL_M, Math.max(w, h) / MAX_CELLS);
  const W = Math.max(2, Math.round(w / cell)), H = Math.max(2, Math.round(h / cell));
  const dx = w / W, dy = h / H;
  const z = new Array(W * H).fill(null);
  const jobs = [];
  for (let r0 = 0; r0 < H; r0 += TILE) for (let c0 = 0; c0 < W; c0 += TILE) jobs.push({ r0, c0, r1: Math.min(H, r0 + TILE), c1: Math.min(W, c0 + TILE) });
  const total = jobs.length;
  let done = 0, failed = 0, last = null;
  const queue = [...jobs];
  const worker = async () => {
    for (let j; (j = queue.shift());) {
      const tw = j.c1 - j.c0, th = j.r1 - j.r0;
      // Row 0 is the north edge: rows r0..r1 run from y1 - r0·dy down to y1 - r1·dy.
      const args = [box.origin, box.x0 + j.c0 * dx, box.y1 - j.r1 * dy, box.x0 + j.c1 * dx, box.y1 - j.r0 * dy, tw, th];
      let tile = null;
      for (let k = 0; k < tries && !tile; k++) {
        try { tile = await fetchTile(...args, { fetchFn, signal, timeoutMs }); } catch (err) { last = err; if (signal?.aborted) throw err; }
      }
      if (tile) {
        for (let r = 0; r < th; r++) for (let c = 0; c < tw; c++) {
          const v = tile[r * tw + c];
          z[(j.r0 + r) * W + j.c0 + c] = v < -1000 || !Number.isFinite(v) ? null : v;
        }
      } else failed++;
      onProgress?.(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  if (failed === total) throw new Error(`Couldn't get heights (${last?.name === 'AbortError' ? 'timed out' : last?.message ?? 'no answer'})`);
  if (z.every((v) => v == null)) throw new Error('No LiDAR heights here (outside Queensland coverage?)');
  return {
    origin: box.origin, x0: box.x0, y0: box.y0, dx, dy, W, H,
    ...pack(z), ...(failed ? { partial: true } : {}), fetchedAt: new Date().toISOString(),
  };
}

// Fetch the terrain unless the saved grid already covers the course. Sets
// `course.terrain`; returns 'fetched', 'kept' or 'none' (nothing to cover).
export async function updateTerrain(course, opts = {}) {
  const box = terrainBox(course);
  if (!box) return 'none';
  if (!course.terrain?.partial && covers(course.terrain, box)) return 'kept';
  const t = await fetchTerrain(course, { ...opts, box });
  // A partial grid doesn't replace a whole one.
  if (t.partial && course.terrain?.z && !course.terrain.partial && covers(course.terrain, box)) return 'kept';
  course.terrain = t;
  return t.partial ? 'partial' : 'fetched';
}

// ---------- reading ----------
const grids = new WeakMap(); // course.terrain -> unpacked grid

function gridOf(terrain) {
  if (!terrain?.z) return null;
  let g = grids.get(terrain);
  if (!g) {
    try { g = { ...terrain, z: unpack(terrain) }; } catch { g = null; }
    if (g) grids.set(terrain, g);
  }
  return g;
}

// Ground height (metres) at p, or null off the grid or without one.
export function heightOf(course, p) {
  const g = gridOf(course?.terrain);
  if (!g || !p) return null;
  const v = toLocal(g.origin, p);
  if (v.x < g.x0 || v.y < g.y0 || v.x > g.x0 + g.W * g.dx || v.y > g.y0 + g.H * g.dy) return null;
  const z = heightAt(g, v.x, v.y);
  return Number.isFinite(z) ? z : null;
}

// A height function for aim.js, or null when the course has no terrain.
export function heightFn(course) {
  return course?.terrain?.z ? (p) => heightOf(course, p) : null;
}

// Courses mapped before 0.18.0 have no terrain yet, and a download can fail
// (no signal, a slow server). The hole screen gets it in the background for
// a Queensland course with no terrain, or only part of it; after a failure
// it waits RETRY_MS before trying again.
export const RETRY_MS = 2 * 60 * 1000;
const tried = new Map(); // course id -> last try (ms)
export function needsTerrain(course, now = Date.now()) {
  if (!course?.id || (course.terrain?.z && !course.terrain.partial)) return false;
  if (!terrainBox(course) || !inQueensland(courseMiddle(course))) return false;
  const t = tried.get(course.id);
  return t == null || now - t >= RETRY_MS;
}
export function backfillTerrain(course, opts = {}) {
  tried.set(course.id, opts.now ?? Date.now());
  return updateTerrain(course, opts);
}

// One line for the course screen.
export function terrainStatus(course) {
  const t = course?.terrain;
  if (t?.z) {
    const day = t.fetchedAt ? new Date(t.fetchedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : '';
    return t.partial ? 'Heights for uphill and downhill: only part of the course came through. Tap Get heights to try again.'
      : `Heights for uphill and downhill saved${day ? ` (${day})` : ''}.`;
  }
  if (!terrainBox(course)) return '';
  return inQueensland(courseMiddle(course)) ? 'No heights for uphill and downhill yet. Tap Get heights.' : '';
}
