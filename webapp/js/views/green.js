// Green preview: the green from above, turned so you're looking at it from
// where you'll play, with height shading, contour lines and downhill arrows.
import * as db from '../db.js';
import { toLocal, fromLocal, distance } from '../geo.js';
import { analyse, describeFall, shapePolygon, buildCourseGreens, CREDITS } from '../greens.js';
import { updateTerrain, inQueensland, courseMiddle } from '../terrain.js';
import { previewRing, smoothPathD } from '../holemap.js';
import { esc, sheet, toast, info } from '../ui.js';
import { buildGreenMesh, mountGreen3d, hasWebGL, HEAT_STOPS } from '../green3d.js';
import { holeFor, holeLabel } from '../stats.js';

const PAD = 4; // metres around the green in the drawing
const EXAGGERATIONS = [2, 4, 8];
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private mode */ } return null; };

// Where a view should be taken from: you, your last shot, the hole line, the tee.
export function viewPoint({ fix, lastShot, shape, tee, green }) {
  if (fix && green && distance(fix, green) < 700) return { p: fix, label: 'From where you are' };
  if (lastShot) return { p: lastShot, label: 'From your last shot' };
  if (shape?.playFrom) return { p: shape.playFrom, label: 'From the fairway' };
  if (tee) return { p: tee, label: 'From the tee' };
  return null;
}

// Marching squares over the height grid: line segments where height = level.
function contours(grid, levels, toXY) {
  const segs = [];
  const { W, H, z } = grid;
  const v = (r, c) => z[r * W + c];
  for (let r = 0; r < H - 1; r++) for (let c = 0; c < W - 1; c++) {
    const q = [v(r, c), v(r, c + 1), v(r + 1, c + 1), v(r + 1, c)];
    if (q.some((x) => x == null)) continue;
    const corners = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]];
    for (const L of levels) {
      const pts = [];
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4];
        if ((a < L) !== (b < L)) {
          const t = (L - a) / (b - a);
          const [ca, ra] = corners[i], [cb, rb] = corners[(i + 1) % 4];
          pts.push(toXY(ca + t * (cb - ca), ra + t * (rb - ra)));
        }
      }
      if (pts.length === 2) segs.push(pts);
      else if (pts.length === 4) segs.push([pts[0], pts[1]], [pts[2], pts[3]]);
    }
  }
  return segs;
}

// SVG of a hole's green. `from` = where the player views from (lat/lon).
// include: more points to keep in the frame (putts, the pin); overlay: an
// empty group on top for them; id: suffix for ids when more than one is on a page.
// Also returns toXY(p) and fromXY(x, y) between lat/lon and drawing metres.
export function greenSvg(h, { from, ball, include = [], overlay = false, id = '' } = {}) {
  const shape = h.shape;
  const grid = shape.grid;
  const polygon = shapePolygon(shape);
  const a = grid ? analyse(grid, polygon) : null;
  // Rotation so the direction of play points up the screen.
  const centre = { lat: polygon.reduce((s, p) => s + p.lat, 0) / polygon.length, lon: polygon.reduce((s, p) => s + p.lon, 0) / polygon.length };
  const o = grid?.origin ?? centre;
  const v = from ? toLocal(from, centre) : { x: 0, y: 1 };
  const theta = Math.atan2(v.x, v.y); // bearing of play from north, radians
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const oc = toLocal(o, centre);
  // local (east, north) metres -> screen (right, down) metres
  const S = (x, y) => {
    const dx = x - oc.x, dy = y - oc.y;
    return [dx * cos - dy * sin, -(dx * sin + dy * cos)];
  };
  const proj = (p) => { const q = toLocal(o, p); return S(q.x, q.y); };
  const sp = previewRing(shape.polygon).map(proj);
  const bunkers = (shape.bunkers ?? []).map((b) => previewRing(b).map(proj));
  const xs = sp.map((p) => p[0]), ys = sp.map((p) => p[1]);
  // Frame the green plus any bunker within about 10 m of it.
  const near = bunkers.flat().filter(([x, y]) => x > Math.min(...xs) - 10 && x < Math.max(...xs) + 10 && y > Math.min(...ys) - 10 && y < Math.max(...ys) + 10);
  const extra = include.filter(Boolean).map(proj);
  const ax = [...xs, ...near.map((p) => p[0]), ...extra.map((p) => p[0])], ay = [...ys, ...near.map((p) => p[1]), ...extra.map((p) => p[1])];
  const minX = Math.min(...ax) - PAD, maxX = Math.max(...ax) + PAD, minY = Math.min(...ay) - PAD, maxY = Math.max(...ay) + PAD + 3;
  const vbW = maxX - minX, vbH = maxY - minY;
  const f = (n) => n.toFixed(2);
  const path = (pts) => smoothPathD(pts, f); // rounded outlines, no sharp corners

  // Height shading, contours and arrows need the LiDAR grid.
  let cells = '', contourPath = '', arrows = '';
  if (a) {
  const top = grid.y0 + grid.H * grid.dy;
  const cellXY = (c, r) => S(grid.x0 + c * grid.dx, top - r * grid.dy);
  const zr = Math.max(0.05, a.zmax - a.zmin);
  for (let r = 0; r < grid.H; r++) for (let c = 0; c < grid.W; c++) {
    const z = grid.z[r * grid.W + c];
    if (z == null || z < a.zmin - 0.5 || z > a.zmax + 0.5) continue;
    const t = Math.min(1, Math.max(0, (z - a.zmin) / zr));
    const [x0, y0] = cellXY(c, r), [x1, y1] = cellXY(c + 1, r), [x2, y2] = cellXY(c + 1, r + 1), [x3, y3] = cellXY(c, r + 1);
    // light (high) to dark (low) in one hue
    const l = Math.round(30 + t * 42);
    cells += `<path d="M${f(x0)},${f(y0)}L${f(x1)},${f(y1)}L${f(x2)},${f(y2)}L${f(x3)},${f(y3)}Z" fill="hsl(128 42% ${l}%)"/>`;
  }
  // Contours every 10 or 20 cm, measured from the lowest point.
  const step = zr > 1.2 ? 0.2 : 0.1;
  const levels = [];
  for (let L = Math.ceil(a.zmin / step) * step; L < a.zmax; L += step) levels.push(L);
  const cXY = (c, r) => S(grid.x0 + (c + 0.5) * grid.dx, top - (r + 0.5) * grid.dy);
  const segs = contours(grid, levels, cXY);
  contourPath = segs.map(([p, q]) => `M${f(p[0])},${f(p[1])}L${f(q[0])},${f(q[1])}`).join('');

  // Downhill arrows, sized and weighted by steepness.
  arrows = a.arrows.filter((ar) => ar.pct >= 1).map((ar) => {
    const [x, y] = S(ar.x, ar.y);
    const d = Math.hypot(ar.dx, ar.dy) || 1;
    const [ex, ey] = (() => { const q = S(ar.x + ar.dx / d, ar.y + ar.dy / d); return [q[0] - x, q[1] - y]; })();
    const len = 0.7 + Math.min(1.6, ar.pct / 3);
    const tx = x + ex * len, ty = y + ey * len;
    const bx = x - ex * len * 0.6, by = y - ey * len * 0.6;
    const hx = -ey * 0.55, hy = ex * 0.55;
    const cls = ar.pct >= 3 ? 'steep' : ar.pct >= 1.5 ? 'mod' : 'gentle';
    return `<g class="ar ${cls}"><path d="M${f(bx)},${f(by)}L${f(tx)},${f(ty)}"/><path d="M${f(tx - ex * 0.7 + hx)},${f(ty - ey * 0.7 + hy)}L${f(tx)},${f(ty)}L${f(tx - ex * 0.7 - hx)},${f(ty - ey * 0.7 - hy)}"/></g>`;
  }).join('');
  }

  let ballMark = '';
  if (ball) { const q = toLocal(o, ball); const [x, y] = S(q.x, q.y); ballMark = `<circle cx="${f(x)}" cy="${f(y)}" r="0.9" class="gp-ball"/>`; }
  const depth = Math.max(...ys) - Math.min(...ys), width = Math.max(...xs) - Math.min(...xs);

  const svg = `<svg class="gp-svg" viewBox="${f(minX)} ${f(minY)} ${f(vbW)} ${f(vbH)}" role="img"
      aria-label="Green for hole ${holeLabel(h.n)}: ${esc(a ? describeFall(a.plane, v) : 'outline only')}">
    <defs><clipPath id="gclip${h.n}${id}"><path d="${path(sp)}"/></clipPath></defs>
    ${bunkers.map((b) => `<path d="${path(b)}" class="gp-bunker"/>`).join('')}
    <path d="${path(sp)}" class="gp-base"/>
    <g clip-path="url(#gclip${h.n}${id})">${cells}<path d="${contourPath}" class="gp-contour"/></g>
    <path d="${path(sp)}" class="gp-edge"/>
    ${arrows}${ballMark}${overlay ? '<g class="pt-layer"></g>' : ''}
    <path d="M${f((minX + maxX) / 2 - 1.4)},${f(maxY - 0.6)}L${f((minX + maxX) / 2)},${f(maxY - 2.6)}L${f((minX + maxX) / 2 + 1.4)},${f(maxY - 0.6)}Z" class="gp-you"/>
  </svg>`;
  // Drawing metres back to lat/lon (S turned round).
  const fromXY = (X, Y) => fromLocal(o, { x: X * cos - Y * sin + oc.x, y: -X * sin - Y * cos + oc.y });
  return { svg, a, fall: a ? describeFall(a.plane, v) : 'No slope data for this green', depth, width,
    toXY: proj, fromXY, viewBox: { minX, minY, w: vbW, h: vbH } };
}

// Bottom sheet with the preview, or a prompt to fetch the data.
export function openGreenSheet({ course, hole, from, fromLabel, ball, onUpdated }) {
  const h = holeFor(course, hole);
  if (!h.shape) {
    sheet(`
      <h3 class="sheet-title">Green ${holeLabel(hole)}</h3>
      <p class="sheet-sub">No green shape or slope saved for ${esc(course.name)} yet.</p>
      <p class="sheet-msg">Download outlines from OpenStreetMap and LiDAR heights from the Queensland Government for all 18 greens. Do it once on Wi-Fi; after that it works without signal.</p>
      <div class="sheet-row"><button class="btn ghost" data-g="close">Not now</button><button class="btn primary" data-g="get">Get green data</button></div>
      <p class="sheet-note" id="gprog"></p>`,
    (el, close) => {
      el.addEventListener('click', async (e) => {
        const g = e.target.closest('[data-g]')?.dataset.g;
        if (g === 'close') close();
        if (g === 'get') {
          e.target.disabled = true;
          const ok = await downloadGreens(course, (msg) => { el.querySelector('#gprog').textContent = msg; });
          if (ok) { close(); onUpdated?.(); openGreenSheet({ course, hole, from, fromLabel, ball, onUpdated }); }
          else e.target.disabled = false;
        }
      });
    });
    return;
  }
  let g;
  try { g = greenSvg(h, { from, ball }); } catch (err) { toast(`Couldn't draw this green: ${err.message}`, 'warn'); return; }
  const { a } = g;
  const year = h.shape.survey?.year;
  // 3D needs the height grid and WebGL; the last view chosen is remembered.
  const can3d = !!(a && h.shape.grid && hasWebGL());
  let mode = can3d && pref('gp-mode') === '3d' ? '3d' : 'top';
  let exag = Number(pref('gp-exag')) || 4;
  let heatGrid = pref('gp-grid') !== 'off';
  const heatCss = `linear-gradient(to right, ${HEAT_STOPS.map(([t, c]) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')}) ${Math.round(t * 100)}%`).join(', ')})`;
  if (!EXAGGERATIONS.includes(exag)) exag = 4;
  let view3d = null;
  const help = info('green-help', `${can3d ? `<p class="gp-3dnote"${mode === '3d' ? '' : ' hidden'}>Drag to turn, pinch to zoom, double-tap to reset. <span id="gpx"></span> Lines are ${a.zmax - a.zmin > 1.2 ? '20' : '10'} cm height steps${ball ? '; your ball is the white dot' : ''}.</p>` : ''}
    <p class="gp-topnote"${mode !== '3d' ? '' : ' hidden'}>${a ? `${esc(fromLabel ?? 'Looking from the front')}: arrows point downhill (none where it's under 1%); lines are 10 cm height steps${a.zmax - a.zmin > 1.2 ? ' (20 cm here)' : ''}.
      A guide to the main tilt, not every break: LiDAR${year ? ` from ${year}` : ''} at about 1 m, ` : ''}${h.shape.source === 'estimate' ? 'outline estimated from your front and back points' : 'outline from OpenStreetMap'}.</p>`, 'sheet-note');
  sheet(`
    <h3 class="sheet-title">Green ${holeLabel(hole)}${help.btn}</h3>
    ${help.body}
    <p class="gp-fall"><b>${esc(g.fall)}</b>${a && a.plane.pct >= 0.6 ? ` · ${a.plane.pct.toFixed(1)}%` : ''}</p>
    <p class="sheet-sub">${Math.round(g.depth)} m deep × ${Math.round(g.width)} m wide${a ? ` · ${a.relief.toFixed(1)} m between the high and low points${a.steepShare > 0.3 ? ' · tiers or steep sections' : ''}` : ''}</p>
    ${can3d ? `<div class="seg small gp-mode">
      <button data-g="top" class="${mode === 'top' ? 'on' : ''}">Top view</button>
      <button data-g="3d" class="${mode === '3d' ? 'on' : ''}">3D</button>
    </div>` : ''}
    <div class="gp-wrap" ${mode === '3d' ? 'hidden' : ''}>${g.svg}</div>
    ${can3d ? `<div class="gp-3d" ${mode === '3d' ? '' : 'hidden'}>
      <canvas class="gp-canvas" aria-label="3D view of green ${holeLabel(hole)}. Drag to turn, pinch to zoom, double-tap to reset."></canvas>
      <div class="gp-heat">
        <div class="gp-heat-key" ${heatGrid ? '' : 'hidden'}>
          <span class="gp-heat-bar" style="background:${heatCss}"></span>
          <span class="gp-heat-labels"><span>Low</span><span>High${a ? ` (+${(a.zmax - a.zmin).toFixed(1)} m)` : ''}</span></span>
        </div>
        <button class="btn ghost small gp-grid-btn${heatGrid ? ' on' : ''}" data-g="grid" aria-pressed="${heatGrid}">Colour grid ${heatGrid ? 'on' : 'off'}</button>
      </div>
      <div class="gp-3d-bar">
        <span>Height ×</span>
        <div class="seg small">${EXAGGERATIONS.map((x) => `<button data-x="${x}" class="${x === exag ? 'on' : ''}">${x}</button>`).join('')}</div>
        <button class="btn ghost small" data-g="reset">Reset</button>
      </div>
    </div>` : ''}
    ${a ? `<div class="gp-legend"${mode === '3d' ? ' hidden' : ''}>
      <span><i class="lg-ar gentle"></i>1–1.5%</span><span><i class="lg-ar mod"></i>1.5–3%</span><span><i class="lg-ar steep"></i>over 3%</span>
      <span><i class="lg-shade"></i>lighter is higher</span>
    </div>` : ''}
    ${a ? '' : `<p class="sheet-note">Slopes come from Queensland Government LiDAR, which doesn't cover this course. The outline and distances still work.</p>`}
    <p class="sheet-note">${CREDITS}</p>
    <div class="sheet-row"><button class="btn ghost" data-g="refresh">Refresh data</button><button class="btn primary" data-g="close">Done</button></div>
    <p class="sheet-note" id="gprog"></p>`,
  (el, close) => {
    const show3d = () => {
      if (view3d) return;
      try {
        const mesh = buildGreenMesh(h, { from, ball, exaggeration: exag, heatGrid });
        if (!mesh) throw new Error('no heights on this green');
        view3d = mountGreen3d(el.querySelector('.gp-canvas'), mesh);
        stretchNote(mesh);
      } catch (err) {
        setMode('top');
        toast(`Couldn't show 3D: ${err.message}`, 'warn');
      }
    };
    const stretchNote = (mesh) => {
      el.querySelector('#gpx').textContent = mesh.exaggeration < mesh.requested
        ? `Heights are stretched ×${mesh.exaggeration} (as far as this steep green allows).`
        : `Heights are stretched ×${mesh.exaggeration} so slopes show.`;
    };
    const setMode = (m) => {
      mode = m;
      pref('gp-mode', m);
      el.querySelectorAll('.gp-mode [data-g]').forEach((x) => x.classList.toggle('on', x.dataset.g === m));
      el.querySelector('.gp-wrap').hidden = m === '3d';
      el.querySelector('.gp-3d').hidden = m !== '3d';
      const lg = el.querySelector('.gp-legend');
      if (lg) lg.hidden = m === '3d';
      const tn = el.querySelector('.gp-topnote');
      if (tn) tn.hidden = m === '3d';
      const dn = el.querySelector('.gp-3dnote');
      if (dn) dn.hidden = m !== '3d';
      if (m === '3d') show3d();
    };
    if (mode === '3d') requestAnimationFrame(show3d);
    el.addEventListener('close', () => { view3d?.destroy(); view3d = null; });
    el.addEventListener('click', async (e) => {
      const x = e.target.closest('[data-x]');
      if (x) {
        exag = Number(x.dataset.x);
        pref('gp-exag', String(exag));
        el.querySelectorAll('[data-x]').forEach((y) => y.classList.toggle('on', y === x));
        const mesh = buildGreenMesh(h, { from, ball, exaggeration: exag, heatGrid });
        if (mesh && view3d) { view3d.setMesh(mesh); stretchNote(mesh); }
        return;
      }
      const b = e.target.closest('[data-g]');
      if (!b) return;
      if (b.dataset.g === 'top' || b.dataset.g === '3d') { setMode(b.dataset.g); return; }
      if (b.dataset.g === 'reset') { view3d?.reset(); return; }
      if (b.dataset.g === 'grid') {
        heatGrid = !heatGrid;
        pref('gp-grid', heatGrid ? 'on' : 'off');
        b.classList.toggle('on', heatGrid);
        b.setAttribute('aria-pressed', String(heatGrid));
        b.textContent = `Colour grid ${heatGrid ? 'on' : 'off'}`;
        el.querySelector('.gp-heat-key').hidden = !heatGrid;
        const mesh = buildGreenMesh(h, { from, ball, exaggeration: exag, heatGrid });
        if (mesh && view3d) view3d.setMesh(mesh);
        return;
      }
      if (b.dataset.g === 'close') close();
      if (b.dataset.g === 'refresh') {
        b.disabled = true;
        const ok = await downloadGreens(course, (msg) => { el.querySelector('#gprog').textContent = msg; });
        b.disabled = false;
        if (ok) { close(); onUpdated?.(); openGreenSheet({ course, hole, from, fromLabel, ball, onUpdated }); }
      }
    });
  });
}

// Fetch and save green data for a whole course. Returns true on success.
// `say(text, fraction)`: fraction 0-1 of the whole job, for a progress bar.
// The heights for uphill and downhill are fetched even if the map part
// fails (OpenStreetMap's servers are often slow on big courses).
export async function downloadGreens(course, say = () => {}, { osm } = {}) {
  let result = null, error = null;
  try {
    let osmData = osm ?? null;
    if (!osmData && course.seedKey) {
      try { const r = await fetch(`data/osm/${course.seedKey}.json`); if (r.ok) osmData = await r.json(); } catch { /* fall back to Overpass */ }
    }
    say(osmData ? 'Using saved outlines…' : 'Getting green outlines from OpenStreetMap…', 0.03);
    // The map part is the first 70% when heights follow, else all of it.
    const share = inQueensland(courseMiddle(course)) ? 0.7 : 1;
    result = await buildCourseGreens(course, {
      osmData, onProgress: (d, t, label) => say(`${label}: ${d} of ${t}`, share * (0.1 + 0.9 * (t ? d / t : 0))),
    });
    await db.put('courses', course);
  } catch (err) {
    error = err;
  }
  const terrain = await getHeights(course, (text, f) => say(text, f == null ? null : 0.7 + 0.3 * f), { quiet: true });
  if (error) {
    const msg = `${error.message}${terrain.saved ? ` ${terrain.text}` : ''}`;
    say(msg); toast(msg, 'warn');
    return false;
  }
  const { ok, slopes, problems, fairways, tees, issues, treesFailed, staleData } = result;
  const msg = ok
    ? `Saved ${ok} green${ok === 1 ? '' : 's'}${slopes === ok ? ' with slopes' : slopes ? `, ${slopes} with slopes` : ' (no slope data here)'}${fairways ? `, and fairways for ${fairways} hole${fairways === 1 ? '' : 's'}` : ''}${tees ? `; ${tees} tee${tees === 1 ? '' : 's'} from the map` : ''}.${problems.length ? ` Not on the map: hole${problems.length === 1 ? '' : 's'} ${problems.join(', ')}.` : ''}${issues?.length ? ` ${issues.length} thing${issues.length === 1 ? '' : 's'} to fix in OpenStreetMap (listed under the hole previews).` : ''}${treesFailed ? " Trees couldn't be fetched this time." : ''}${terrain.text ? ` ${terrain.text}` : ''}${staleData ? ` The map servers only had data up to ${staleData}: edits made in OpenStreetMap since then aren't in yet. Refresh again later.` : ''}`
    : 'No greens found on the map for this course.';
  say(msg); toast(msg, problems.length || staleData || terrain.failed ? 'warn' : '');
  return ok > 0;
}

// Heights over the whole course for uphill/downhill distances (Queensland
// only). Saves only the course's terrain. Returns { saved, failed, text }.
export async function getHeights(course, say = () => {}, { quiet = false } = {}) {
  if (!inQueensland(courseMiddle(course))) return { saved: false, failed: false, text: '' };
  say('Getting heights for uphill and downhill distances…', 0);
  try {
    const r = await updateTerrain(course, { onProgress: (d, t) => say(`Heights for uphill and downhill: ${d} of ${t}`, d / t) });
    if (r === 'none') return { saved: false, failed: false, text: '' };
    const t = course.terrain;
    if (r !== 'kept') await db.update('courses', course.id, (c) => { c.terrain = t; });
    const text = r === 'partial' ? 'Heights for uphill and downhill: only part of the course came through; try again later.'
      : r === 'kept' ? '' : 'Heights for uphill and downhill saved.';
    if (!quiet) { say(text || 'Heights for uphill and downhill already saved.'); toast(text || 'Heights already saved', r === 'partial' ? 'warn' : ''); }
    return { saved: true, failed: r === 'partial', text };
  } catch (err) {
    const text = `Heights for uphill and downhill couldn't be fetched (${err.message.replace(/^Couldn't get heights \((.*)\)$/, '$1')}). Try again in a minute.`;
    if (!quiet) { say(text); toast(text, 'warn'); }
    return { saved: false, failed: true, text };
  }
}
