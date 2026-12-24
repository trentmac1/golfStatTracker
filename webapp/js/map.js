// Leaflet map with satellite imagery. Leaflet is loaded from a CDN in
// index.html and cached by the service worker, so it works offline after the
// first visit. Imagery tiles you've viewed are cached too.
// Rotation comes from the leaflet-rotate plugin; without it the map stays
// north-up and everything else still works.
import { bearing, distance, fromLocal, toLocal } from './geo.js';
import { smoothed, ringPts } from './holemap.js';

const L = () => window.L;

export const hasMap = () => !!window.L;
export const canRotate = () => !!window.L?.Map?.prototype?.setBearing;

// Treetop fills for woods and single trees on the hole map, the same look
// as the hole tiles. Leaflet draws paths in its own SVG, so the patterns
// live in a small hidden SVG of their own (not display:none, which stops
// Safari and Firefox using them). Sizes in screen pixels: about 1.6 px per
// metre, close to the hole map's usual zoom.
const FOREST = [[3, 4, 3.2], [11, 2, 3.8], [19, 5, 3], [6, 11, 3.6], [15, 10, 3.3], [22, 13, 3.7], [2, 18, 3.4], [10, 19, 3],
  [18, 20, 3.9], [7, 25, 2.8], [14, 27, 3.5], [23, 24, 3.1], [26, 4, 2.9], [25, 30, 3.3], [1, 29, 3.6]];
// Treetops that run over the patch's edge come back in at the other side, so
// the repeat has no seams (as views/holeart.js wrapTrees, kept here so the map
// doesn't load the drawings).
const wrapTrees = (list, w, h) => list.flatMap(([x, y, r]) => {
  const xs = [0, ...(x - r < 0 ? [w] : []), ...(x + r * 1.35 > w ? [-w] : [])];
  const ys = [0, ...(y - r < 0 ? [h] : []), ...(y + r * 1.35 > h ? [-h] : [])];
  return xs.flatMap((dx) => ys.map((dy) => [x + dx, y + dy, r]));
});
function ensureTreeDefs() {
  if (typeof document === 'undefined' || document.getElementById('hmForest')) return;
  const k = 1.6;
  const crown = (x, y, r) => `<circle cx="${(x + r * 0.35) * k}" cy="${(y + r * 0.35) * k}" r="${r * k}" fill="#132e19" fill-opacity=".55"/>`
    + `<circle cx="${x * k}" cy="${y * k}" r="${r * k}" fill="#386f37"/>`
    + `<circle cx="${(x - r * 0.3) * k}" cy="${(y - r * 0.3) * k}" r="${r * 0.45 * k}" fill="#5a9150" fill-opacity=".8"/>`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  svg.innerHTML = `<defs>
    <pattern id="hmForest" patternUnits="userSpaceOnUse" width="${28 * k}" height="${32 * k}"><rect width="${28 * k}" height="${32 * k}" fill="#1c4424"/>${wrapTrees(FOREST, 28, 32).map(([x, y, r]) => crown(x, y, r)).join('')}</pattern>
    <radialGradient id="hmCrown" cx=".38" cy=".38" r=".7"><stop offset="0" stop-color="#6ea562"/><stop offset=".45" stop-color="#386f37"/><stop offset="1" stop-color="#1c4424"/></radialGradient>
  </defs>`;
  document.body.appendChild(svg);
}

export function createMap(el, centre, zoom = 17, { rotate = false } = {}) {
  ensureTreeDefs();
  const map = L().map(el, {
    zoomControl: false,
    attributionControl: true,
    tap: true,
    zoomSnap: 0.25,
    rotate: rotate && canRotate(),
    rotateControl: false,
    touchRotate: false,
    shiftKeyRotate: false,
    bearing: 0,
  }).setView([centre.lat, centre.lon], zoom);
  L().tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxNativeZoom: 19, maxZoom: 21, attribution: '© Esri, Maxar' },
  ).addTo(map);
  map.attributionControl.setPrefix(false);
  return map;
}

export const ll = (p) => [p.lat, p.lon];

export function pin(p, cls, html = '', opts = {}) {
  return L().marker(ll(p), {
    icon: L().divIcon({ className: `pin ${cls}`, html, iconSize: null }),
    keyboard: false,
    ...opts,
  });
}

export function line(points, cls) {
  return L().polyline(points.map(ll), { className: cls, interactive: false });
}

export function polygon(points, cls) {
  return L().polygon(points.map(ll), { className: cls, interactive: false });
}

// A hole's trees, fairways, tees, water and bunkers from the map, smoothed.
// Trees are treetops underneath everything: drawing only, they don't affect lies.
export function drawHoleMap(courseHole, layer) {
  const f = courseHole?.features;
  const add = (rings, cls) => (rings ?? []).forEach((r) => polygon(smoothed(r), cls).addTo(layer));
  if (f?.woods?.length) {
    // One shape, so clearings inside a wood are cut out.
    L().polygon([...f.woods, ...(f.clearings ?? [])].map((r) => smoothed(r).map(ll)), { className: 'hm-wood', interactive: false, fillRule: 'evenodd' }).addTo(layer);
  }
  for (const l of f?.treeRows ?? []) line(ringPts(l), 'hm-treerow').addTo(layer);
  for (const [lat, lon] of f?.trees ?? []) circle({ lat, lon }, 3.5, 'hm-tree').addTo(layer);
  if (f) { add(f.fairways, 'hm-fairway'); add(f.tees, 'hm-tee'); add(f.water, 'hm-water'); }
  add(f?.bunkers ?? courseHole?.shape?.bunkers, 'hm-bunker');
}

export function circle(p, radius, cls) {
  return L().circle(ll(p), { radius, className: cls, interactive: false });
}

// top / bottom: room (px) covered by bars over the map's top and foot.
export function fit(map, points, maxZoom = 18, { top = 0, bottom = 0 } = {}) {
  const pts = points.filter(Boolean);
  if (!pts.length) return false;
  if (pts.length === 1) { map.setView(ll(pts[0]), Math.min(maxZoom, 18)); return true; }
  map.fitBounds(L().latLngBounds(pts.map(ll)), { paddingTopLeft: [36, 36 + top], paddingBottomRight: [36, 36 + bottom], maxZoom });
  return true;
}

// Point the map so the line from `from` to `to` runs straight up the screen,
// and zoom so both fit between the overlays (yardage box on top).
export function frame(map, from, to, { rotate = true, padTop = 120, padBottom = 44, pad = 24 } = {}) {
  const el = map.getContainer();
  const h = el.clientHeight || 300;
  const w = el.clientWidth || 300;
  const d = Math.max(distance(from, to), 20);
  const lat = (from.lat + to.lat) / 2;
  const avail = Math.max(120, h - padTop - padBottom);
  // metres per pixel at zoom z: 40075016.686 * cos(lat) / (256 * 2^z)
  const k = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 256;
  const zH = Math.log2((k * avail) / (d * 1.1));
  const zW = rotate ? Infinity : Math.log2((k * (w - 2 * pad)) / (d * 1.1));
  const z = Math.max(15, Math.min(19, Math.floor(Math.min(zH, zW) * 4) / 4));
  // Centre the pair in the space between the overlays, not the whole map.
  const mpp = k / 2 ** z;
  const shift = ((padTop - padBottom) / 2) * mpp;
  const v = toLocal(from, to);
  const len = Math.hypot(v.x, v.y) || 1;
  const mid = fromLocal(from, { x: v.x / 2 + (v.x / len) * shift, y: v.y / 2 + (v.y / len) * shift });
  if (rotate && canRotate() && map.options.rotate) map.setBearing(-bearing(from, to));
  map.setView([mid.lat, mid.lon], z, { animate: false });
}

export function northUp(map) {
  if (canRotate() && map.options.rotate) map.setBearing(0);
}
