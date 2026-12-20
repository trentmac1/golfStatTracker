// Ground heights over the whole course, for uphill and downhill "plays like"
// distances.
//
// One coarse grid (about 4-5 m a cell) of the Queensland Government's
// bare-ground LiDAR terrain model (QldDem, the same service the green slopes
// use), fetched with the hole maps and saved on the course as
// `course.terrain`, so it works offline. Heights are kept as whole
// decimetres above the grid's lowest point, packed into a base64 string of
// 16-bit numbers (a 450 x 450 grid is about 540 KB). Only on the phone and in
// backups: never sent to the course server.
//
// The plays-like maths (how much a rise or drop changes a shot) is in aim.js.
import { toLocal, fromLocal } from './geo.js';
import { DEM_URL, readTiff, heightAt } from './greens.js';

export const PAD_M = 60;       // around the course's tees, greens and mapped features
export const MAX_CELLS = 450;  // per side, so one request covers the course
export const MIN_CELL_M = 4;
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
  return pts.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
}

// The box to fetch, in local metres around its centre, or null with fewer
// than two points (nothing to cover yet).
export function terrainBox(course, pad = PAD_M) {
  const pts = coursePoints(course);
  if (pts.length < 2) return null;
  const lat0 = Math.min(...pts.map((p) => p.lat)), lat1 = Math.max(...pts.map((p) => p.lat));
  const lon0 = Math.min(...pts.map((p) => p.lon)), lon1 = Math.max(...pts.map((p) => p.lon));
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
  const ok = heights.filter((v) => v != null && Number.isFinite(v));
  const base = ok.length ? Math.floor(Math.min(...ok)) : 0;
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
// The course's terrain grid, ready to save as `course.terrain`. Throws when
// the service can't be reached or has no heights here (outside Queensland).
export async function fetchTerrain(course, { fetchFn = fetch, signal, box = terrainBox(course) } = {}) {
  if (!box) throw new Error('No holes on the map yet');
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  const cell = Math.max(MIN_CELL_M, Math.max(w, h) / MAX_CELLS);
  const W = Math.max(2, Math.round(w / cell)), H = Math.max(2, Math.round(h / cell));
  const sw = fromLocal(box.origin, { x: box.x0, y: box.y0 }), ne = fromLocal(box.origin, { x: box.x1, y: box.y1 });
  const p = new URLSearchParams({
    bbox: `${sw.lon},${sw.lat},${ne.lon},${ne.lat}`, bboxSR: '4326', imageSR: '4326', size: `${W},${H}`,
    format: 'tiff', compression: 'None', pixelType: 'F32', noData: '-9999',
    interpolation: 'RSP_BilinearInterpolation', f: 'image',
  });
  const res = await fetchFn(`${DEM_URL}/exportImage?${p}`, { signal });
  if (!res.ok) throw new Error(`Height service said ${res.status}`);
  const t = readTiff(await res.arrayBuffer());
  const z = Array.from(t.z, (v) => (v < -1000 || !Number.isFinite(v) ? null : v));
  if (z.every((v) => v == null)) throw new Error('No LiDAR heights here (outside Queensland coverage?)');
  return {
    origin: box.origin, x0: box.x0, y0: box.y0, dx: w / t.W, dy: h / t.H, W: t.W, H: t.H,
    ...pack(z), fetchedAt: new Date().toISOString(),
  };
}

// Fetch the terrain unless the saved grid already covers the course. Sets
// `course.terrain`; returns 'fetched', 'kept' or 'none' (nothing to cover).
export async function updateTerrain(course, opts = {}) {
  const box = terrainBox(course);
  if (!box) return 'none';
  if (covers(course.terrain, box)) return 'kept';
  course.terrain = await fetchTerrain(course, { ...opts, box });
  return 'fetched';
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

// Courses whose green slopes came before 0.18.0 (so they're in Queensland)
// have no terrain yet. The hole screen fetches it once per app session in
// the background, so plays-like works without a Refresh hole maps.
const asked = new Set();
export function needsTerrain(course) {
  return !!course?.id && !course.terrain?.z && (course.holes ?? []).some((h) => h.shape?.grid) && !asked.has(course.id);
}
export function backfillTerrain(course, opts) {
  asked.add(course.id);
  return updateTerrain(course, opts);
}
