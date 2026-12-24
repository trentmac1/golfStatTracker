// Small drawings of a hole from its map: trees (treetops, underneath), fairways
// (mapped, or a rough estimate), tees, water, bunkers and the green, all
// with rounded outlines.
// Used by the course screen's hole previews and the round's hole tiles.
import { toLocal } from '../geo.js';
import { previewRing, smoothPathD, holeLine, estimateFairway, ringPts } from '../holemap.js';
import { greenRadius } from '../stats.js';

const f = (n) => n.toFixed(1);

// SVG for a hole's surfaces. `S` maps {lat, lon} to screen [x, y].
// Returns { under, green, estimated } so callers can stack shots in between.
export function holeLayers(courseHole, S) {
  const fe = courseHole?.features;
  const ring = (r) => previewRing(r).map(S);
  const shapes = (rings, cls) => (rings ?? []).map((r) => `<path d="${smoothPathD(ring(r), f)}" class="${cls}"/>`).join('');
  const est = estimateFairway(courseHole);
  let under = treeLayer(fe, S);
  if (est) under += shapes([est], 'ht-fairway est');
  if (fe) under += shapes(fe.fairways, 'ht-fairway') + shapes(fe.tees, 'ht-tee') + shapes(fe.water, 'ht-water');
  under += shapes(fe?.bunkers ?? courseHole?.shape?.bunkers, 'ht-bunker');
  const green = courseHole?.shape?.polygon ? `<path d="${smoothPathD(ring(courseHole.shape.polygon), f)}" class="ht-green"/>` : '';
  return { under, green, estimated: !!est };
}

// Trees, drawn as treetops seen from above (Trent's pick, 2 Dec 2026, "D"):
// each one a shadow, a crown and a highlight. Sizes are in metres (tile
// units), so a treetop is about 6-8 m across at any tile size.
export const crown = (x, y, r) =>
  `<circle cx="${f(x + r * 0.35)}" cy="${f(y + r * 0.35)}" r="${f(r)}" class="tt-shadow"/>`
  + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" class="tt-crown"/>`
  + `<circle cx="${f(x - r * 0.3)}" cy="${f(y - r * 0.3)}" r="${f(r * 0.45)}" class="tt-light"/>`;
// One 28 x 32 m patch of scattered treetops of different sizes, repeated
// across a wood. Hand placed so the repeat isn't obvious.
const FOREST = [[3, 4, 3.2], [11, 2, 3.8], [19, 5, 3], [6, 11, 3.6], [15, 10, 3.3], [22, 13, 3.7], [2, 18, 3.4], [10, 19, 3],
  [18, 20, 3.9], [7, 25, 2.8], [14, 27, 3.5], [23, 24, 3.1], [26, 4, 2.9], [25, 30, 3.3], [1, 29, 3.6]];
// A pattern cuts off whatever runs over the edge of its patch, which shows as
// straight seams through the treetops once a wood is drawn big (the hole
// review's green). So a treetop that runs over an edge comes back in at the
// opposite one (its crown spans x - r to x + 1.35r with its shadow).
export function wrapTrees(list, w, h) {
  return list.flatMap(([x, y, r]) => {
    const xs = [0, ...(x - r < 0 ? [w] : []), ...(x + r * 1.35 > w ? [-w] : [])];
    const ys = [0, ...(y - r < 0 ? [h] : []), ...(y + r * 1.35 > h ? [-h] : [])];
    return xs.flatMap((dx) => ys.map((dy) => [x + dx, y + dy, r]));
  });
}
const forestTile = wrapTrees(FOREST, 28, 32).map(([x, y, r]) => crown(x, y, r)).join('');
// Each drawing gets its own pattern id: many tiles share one page.
let patternN = 0;

// Twice the area a ring of [x, y] points encloses, signed by which way it winds.
const winding = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return a; };

// Woods (with clearings cut out), tree rows and single trees. Drawing only.
// union: woods gathered from several holes, drawn as one (the hole review
// draws a hole's neighbours too). Each hole keeps only the woods in a box
// round its line of play, so drawn hole by hole the edge where one hole's box
// cut a wood would run as a line through the next hole's trees. Instead
// every wood winds one way and every clearing the other, so overlapping
// woods join (nonzero fill) and clearings still cut out, and the edge goes
// under the fill, which hides it wherever it runs inside a wood.
export function treeLayer(fe, S, { union = false } = {}) {
  if (!fe) return '';
  let out = '';
  if (fe.woods?.length) {
    const id = `ttf${++patternN}`;
    const path = (r, way) => {
      const p = previewRing(r).map(S);
      if (union && Math.sign(winding(p)) !== way) p.reverse();
      return smoothPathD(p, f);
    };
    const d = [...fe.woods.map((r) => path(r, 1)), ...(fe.clearings ?? []).map((r) => path(r, -1))].join('');
    out += `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="28" height="32">${forestTile}</pattern></defs>`;
    out += union
      ? `<path d="${d}" class="ht-wood-edge ht-edge-under"/>`
        + `<path d="${d}" class="ht-wood"/>`
        + `<path d="${d}" fill="url(#${id})"/>`
      : `<path d="${d}" class="ht-wood" fill-rule="evenodd"/>`
        + `<path d="${d}" fill="url(#${id})" fill-rule="evenodd"/>`
        + `<path d="${d}" class="ht-wood-edge" fill-rule="evenodd"/>`;
  }
  // Tree rows: a treetop every 6 m along the row.
  for (const l of fe.treeRows ?? []) {
    const p = ringPts(l).map(S);
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 6));
      for (let k = 0; k < n; k++) out += crown(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, 2.8);
    }
    out += crown(...p.at(-1), 2.8);
  }
  for (const [lat, lon] of fe.trees ?? []) { const [x, y] = S({ lat, lon }); out += crown(x, y, 3.2); }
  return out;
}

// A preview of a whole hole, tee at the bottom and green at the top.
// Returns '' when the hole has no tee and green to draw between.
export function holePreview(courseHole) {
  const line = holeLine(courseHole);
  if (!line) return { svg: '', estimated: false, length: null };
  const O = courseHole.green ?? line.at(-1);
  const v = toLocal(line[0], line.at(-1));
  const th = Math.atan2(v.x, v.y);
  const cos = Math.cos(th), sin = Math.sin(th);
  const S = (p) => { const q = toLocal(O, p); return [q.x * cos - q.y * sin, -(q.x * sin + q.y * cos)]; };
  const lp = line.map(S);
  const { under, green, estimated } = holeLayers(courseHole, S);
  // Frame the line of play, the green and the tee boxes, plus a margin for the fairway.
  const pts = [...lp, ...(courseHole.shape?.polygon ? previewRing(courseHole.shape.polygon).map(S) : []),
    ...(courseHole.features?.tees ?? []).flatMap((r) => previewRing(r).map(S))];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs) - 30, x1 = Math.max(...xs) + 30, y0 = Math.min(...ys) - 18, y1 = Math.max(...ys) + 30; // room for the par label under the tees
  const w = x1 - x0, h = y1 - y0;
  if (w / h > 0.75) { const nh = w / 0.75; y0 -= (nh - h) / 2; y1 = y0 + nh; } else { const nw = h * 0.75; x0 -= (nw - w) / 2; x1 = x0 + nw; }
  const r = greenRadius(courseHole);
  const greenMark = green || (courseHole.green ? `<circle cx="0" cy="0" r="${f(r)}" class="ht-green"/>` : '');
  const playLine = `<path d="M${lp.map((p) => `${f(p[0])},${f(p[1])}`).join('L')}" class="ht-line"/>`;
  const len = lp.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - lp[i][0], p[1] - lp[i][1]), 0);
  return {
    svg: `<svg viewBox="${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)}" class="ht-svg" aria-hidden="true">${under}${greenMark}${playLine}</svg>`,
    estimated, length: Math.round(len),
  };
}
