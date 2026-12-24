// The Courses pages' scenes (views/coursesart.js, views/coursemap.js): what a
// course has, its plate (holes, ground, grid and scale), its card's small map,
// the compass chart with your courses and a search's finds, the scenes'
// motion, and the pages loading without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { span, mix, clamp, ease, park } from '../js/scrollfx.js';
import { pack } from '../js/terrain.js';
import { mappedHoles, canDraw, fitCourse, courseMap } from '../js/views/coursemap.js';
import {
  courseFacts, shortName, coarseGrid, contourStep, isolines, reliefData, graticule, scaleBar,
  LIST_FRAME, COURSE_FRAME, frameHome, plateData, plateHtml, addGround, thumbSvg,
  CHART, CHART_MINI, chartRange, chartRadius, chartXY, chartRings, chartLayout, chartHtml, pinSpots, showFinds, setSearch,
  coursesStageHtml, courseStageHtml, addStageHtml, COURSES_SCENES,
} from '../js/views/coursesart.js';
import { coursesView, addCourseView, courseEditView, courseMapView } from '../js/views/courses.js';
import { mountCoursesFx, coursesOpening, courseOpening, addOpening, titleIn } from '../js/coursesfx.js';

// ---------- a small course, nine holes in three rows ----------
const O = { lat: -27.45, lon: 152.97 };
const at = (east, north) => ({ lat: O.lat + north / 111195, lon: O.lon + east / (111195 * Math.cos((O.lat * Math.PI) / 180)) });
const pair = (east, north) => { const p = at(east, north); return [p.lat, p.lon]; };
const box = (e, n, w, h) => [pair(e - w / 2, n - h / 2), pair(e + w / 2, n - h / 2), pair(e + w / 2, n + h / 2), pair(e - w / 2, n + h / 2)];
function course({ id = 'c1', features = true, positions = true, metres = true, terrain = null } = {}) {
  const holes = [];
  for (let i = 0; i < 9; i++) {
    const col = i % 3, row = Math.floor(i / 3);
    const x = col * 90, y0 = row * 420, up = col % 2 === 0;
    const tee = at(x, up ? y0 : y0 + 360), green = at(x + 10, up ? y0 + 360 : y0);
    const h = { n: i + 1, par: i === 4 ? 5 : i === 7 ? 3 : 4, ...(metres ? { metres: 360 } : {}) };
    if (positions) Object.assign(h, { tee, green });
    if (features && positions) {
      h.features = { line: [[tee.lat, tee.lon], [green.lat, green.lon]], fairways: [box(x + 5, y0 + 180, 30, 220)], bunkers: [box(x + 25, y0 + (up ? 330 : 30), 8, 6)], tees: [box(x, up ? y0 - 4 : y0 + 364, 12, 10)] };
      h.shape = { polygon: box(x + 10, up ? y0 + 360 : y0, 26, 30), source: 'osm' };
    }
    holes.push(h);
  }
  return { id, name: 'Testvale Golf Club', holes, centre: at(90, 600), rating: 70.5, slope: 128, ...(terrain ? { terrain } : {}), updatedAt: '2026-12-20T00:00:00Z' };
}
// Heights over the course: a hill in the middle, 4 m cells, row 0 the north edge.
function hill({ W = 120, H = 300, rise = 14, gap = false } = {}) {
  const dx = 4, dy = 4, x0 = -120, y0 = -120;
  const z = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const e = x0 + (c + 0.5) * dx, n = y0 + (H - r - 0.5) * dy;
    if (gap && c < 10 && r < 10) { z.push(null); continue; }
    z.push(20 + rise * Math.exp(-(((e - 90) / 160) ** 2) - (((n - 600) / 380) ** 2)));
  }
  return { origin: O, x0, y0, dx, dy, W, H, ...pack(z), fetchedAt: '2026-12-02T00:00:00Z' };
}
const finite = (s) => !/NaN|Infinity|undefined/.test(s);

// ---------- what a course has ----------
test('course facts: par, holes, length, rating, what is mapped, and the rounds played', () => {
  const c = course({ terrain: hill() });
  c.holes[0].shape.grid = { z: 'x' };
  const rounds = [
    { courseId: 'c1', status: 'done', date: '2026-11-25T01:00:00Z' },
    { courseId: 'c1', status: 'done', date: '2026-12-09T01:00:00Z' },
    { courseId: 'c1', status: 'active', date: '2026-12-23T01:00:00Z' },
  ];
  const f = courseFacts(c, rounds);
  assert.equal(f.par, 36);
  assert.equal(f.holes, 9);
  assert.equal(f.metres, 3240);
  assert.equal(f.rating, 70.5);
  assert.equal(f.slope, 128);
  assert.equal(f.greens, 9);
  assert.equal(f.mapped, 9);
  assert.equal(f.fairways, 9);
  assert.equal(f.slopes, 1);
  assert.equal(f.heights, true);
  assert.equal(f.rounds, 2, 'only finished rounds count');
  assert.equal(f.lastPlayed, '2026-12-09T01:00:00Z');
  // No lengths saved: worked out from each hole's line; one hole with neither: no length.
  const lined = courseFacts(course({ metres: false }));
  assert.ok(Math.abs(lined.metres - 9 * 360) < 15, `${lined.metres} m from the lines`);
  const gap = course({ metres: false });
  delete gap.holes[3].features;
  delete gap.holes[3].tee;
  assert.equal(courseFacts(gap).metres, null);
  const bare = courseFacts({ name: 'x', holes: [] });
  assert.equal(bare.metres, null);
  assert.equal(bare.rounds, 0);
  assert.equal(bare.lastPlayed, null);
});

test('short names for the chart\'s flags drop the words every club has', () => {
  assert.equal(shortName('Ashgrove Golf Club'), 'Ashgrove');
  assert.equal(shortName('Pine Rivers Golf Course'), 'Pine Rivers');
  assert.equal(shortName('Virginia Golf Club Inc.'), 'Virginia');
  assert.equal(shortName('The Brisbane Golf Club'), 'Brisbane');
  assert.equal(shortName('Royal Queensland Golf Club'), 'Royal Queensland');
  assert.equal(shortName('Golf Club'), 'Golf Club', 'nothing left: the name as it was');
  assert.equal(shortName(''), '');
});

// ---------- the ground ----------
test('contour step: a round interval with no more than the lines asked for', () => {
  assert.equal(contourStep(10, 16), 0.5);
  assert.equal(contourStep(10, 40), 2);
  assert.equal(contourStep(0, 100), 10);
  assert.equal(contourStep(0, 30, 6), 5);
  assert.equal(contourStep(0, 9000), 100);
});

test('isolines: rings round a peak, nothing above it, and holes in the heights skipped', () => {
  const peak = { W: 5, H: 5, z: Float32Array.from({ length: 25 }, (_, k) => { const r = Math.floor(k / 5), c = k % 5; return 10 - Math.hypot(r - 2, c - 2) * 2; }) };
  const lines = isolines(peak, 7);
  assert.equal(lines.length, 1, 'one line');
  const l = lines[0];
  assert.ok(l.length >= 8, `${l.length} points`);
  assert.deepEqual(l[0].map((v) => v.toFixed(3)), l.at(-1).map((v) => v.toFixed(3)), 'it closes on itself');
  for (const [c, r] of l) assert.ok(Math.abs(Math.hypot(c - 2, r - 2) - 1.5) < 0.45, `(${c}, ${r}) is about 1.5 cells out`);
  assert.deepEqual(isolines(peak, 11), []);
  const holed = { ...peak, z: Float32Array.from(peak.z) };
  holed.z[2 * 5 + 2] = NaN;
  const around = isolines(holed, 9.5);
  for (const line of around) for (const [c, r] of line) assert.ok(Math.hypot(c - 2, r - 2) > 0.2);
});

test('coarse grid: at most 150 cells a side, the mean of each block, smoothed, read once', () => {
  const t = hill({ gap: true });
  const g = coarseGrid(t);
  assert.equal(g.W, 60);
  assert.equal(g.H, 150);
  assert.equal(g.dx, 8);
  assert.equal(g.dy, 8);
  assert.equal(g.y1, t.y0 + t.H * t.dy, 'row 0 is the north edge');
  assert.ok(Number.isNaN(g.z[0]), 'a block with no heights has none');
  let lo = Infinity, hi = -Infinity;
  for (const v of g.z) if (v > -1e9) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  assert.ok(lo >= 19.9 && hi <= 34.1, `${lo.toFixed(1)} to ${hi.toFixed(1)} m`);
  assert.ok(hi - lo > 10, 'the hill is there');
  assert.equal(coarseGrid(t), g, 'kept');
  assert.notEqual(coarseGrid(t, 50), g);
  assert.ok(coarseGrid(t, 50).W <= 50 && coarseGrid(t, 50).H <= 50);
});

test('relief: contour lines on the board, lowest first, every fifth an index line; none without heights or on the flat', () => {
  const c = course({ terrain: hill() });
  const fit = fitCourse(c, COURSE_FRAME);
  fit.key = 'test';
  const rel = reliefData(c, fit);
  assert.ok(rel, 'relief');
  assert.equal(rel.step, contourStep(rel.lo, rel.hi));
  assert.ok(rel.levels.length >= 4, `${rel.levels.length} levels`);
  for (let i = 1; i < rel.levels.length; i++) assert.ok(rel.levels[i].z > rel.levels[i - 1].z, 'lowest first');
  for (const lv of rel.levels) {
    assert.equal(lv.index, Math.abs(lv.z / (rel.step * 5) - Math.round(lv.z / (rel.step * 5))) < 1e-6);
    for (const line of lv.lines) for (const [x, y] of line) assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
  // The hill's top is over the middle of the course, so its highest ring is round the plate's middle.
  const top = rel.levels.at(-1).lines.flat();
  const mx = top.reduce((a, p) => a + p[0], 0) / top.length, my = top.reduce((a, p) => a + p[1], 0) / top.length;
  assert.ok(Math.abs(mx - (COURSE_FRAME.x + COURSE_FRAME.w / 2)) < 70 && Math.abs(my - (COURSE_FRAME.y + COURSE_FRAME.h / 2)) < 90, `top at ${mx.toFixed(0)}, ${my.toFixed(0)}`);
  assert.equal(rel.matrix.length, 6);
  assert.ok(rel.matrix.every(Number.isFinite));
  assert.equal(reliefData(c, fit), rel, 'kept');
  assert.equal(reliefData(course(), fit), null);
  assert.equal(reliefData(course({ terrain: hill({ rise: 0.6 }) }), fit), null, 'too flat to show');
});

// ---------- the plate ----------
test('plate: the course fitted to its frame, with the grid, the scale and the credit', () => {
  const c = course();
  const d = plateData(c, LIST_FRAME);
  assert.equal(d.kind, 'map');
  assert.equal(d.cm.holes.length, 9);
  assert.ok(d.osm, 'drawn from OpenStreetMap');
  assert.ok(d.grid.lines.length >= 2, `${d.grid.lines.length} grid lines`);
  for (const l of d.grid.lines) {
    for (const [x, y] of l.seg) assert.ok(x >= d.box.x - 0.01 && x <= d.box.x + d.box.w + 0.01 && y >= d.box.y - 0.01 && y <= d.box.y + d.box.h + 0.01, 'cut to the box');
    assert.match(l.label, /^\d+°\d\d′(\d\d″)?[NSEW]$/);
  }
  assert.ok(d.grid.lines.some((l) => /S$/.test(l.label)) && d.grid.lines.some((l) => /E$/.test(l.label)), 'latitude and longitude both');
  assert.ok(d.box.x >= 108 && d.box.x + d.box.w <= 492, 'inside what a phone shows of the board');
  assert.ok([25, 50, 100, 150, 200, 250, 300, 500, 1000, 2000].includes(d.scale.m));
  assert.ok(Math.abs(d.scale.len - d.scale.m * d.fit.k) < 1e-9);
  assert.ok(d.scale.len > LIST_FRAME.w / 8 && d.scale.len < LIST_FRAME.w / 2);
  const html = plateHtml(c, LIST_FRAME);
  assert.ok(finite(html), 'no NaN in the plate');
  assert.equal((html.match(/class="cp-h"/g) ?? []).length, 9);
  assert.match(html, /data-credit="© OpenStreetMap contributors \(ODbL\)"/);
  assert.doesNotMatch(html, /cp-glow/);
  assert.equal((plateHtml(c, COURSE_FRAME, { glows: true }).match(/class="cp-glow"/g) ?? []).length, 9, 'a light for each hole on its own screen');
  assert.equal(frameHome(LIST_FRAME), (LIST_FRAME.y + LIST_FRAME.h / 2) / 844);
});

test('plate: too little on the map draws a pin; heights come just after, then with it', () => {
  const none = course({ id: 'c-none', positions: false });
  assert.equal(canDraw(none), false);
  assert.equal(plateData(none, LIST_FRAME).kind, 'none');
  const blank = plateHtml(none, LIST_FRAME);
  assert.match(blank, /cp-plate drawing blank/);
  assert.match(blank, /cp-b-pin/);
  assert.match(blank, /data-credit=""/);
  // Heights: the first plate waits for its ground (worked out when the phone is idle)...
  const c = course({ id: 'c-hill', terrain: hill() });
  const first = plateHtml(c, LIST_FRAME);
  assert.match(first, /data-ground="later"/);
  assert.doesNotMatch(first, /cp-ground/);
  // ...which addGround puts under it, adding the Queensland credit.
  const el = {
    dataset: { cid: 'c-hill', credit: '© OpenStreetMap contributors (ODbL)' }, html: '', cls: new Set(),
    removeAttribute(a) { if (a === 'data-ground') this.gone = true; },
    closest: () => ({ classList: { contains: () => false } }),
    insertAdjacentHTML(_, h) { this.html = h + this.html; },
    get classList() { const cls = this.cls; return { add: (x) => cls.add(x) }; },
  };
  const stage = { querySelectorAll: (s) => (s === '.cp-plate[data-ground="later"]' ? [el] : []) };
  assert.equal(addGround(stage, (id) => (id === 'c-hill' ? c : null)), true);
  assert.ok(el.gone);
  assert.match(el.html, /class="ly cp-ground"/);
  assert.match(el.html, /class="cp-ct/);
  assert.ok(finite(el.html));
  assert.ok(el.cls.has('relief'));
  assert.equal(el.dataset.credit, '© OpenStreetMap contributors (ODbL) · Heights © State of Queensland');
  // From then on the plate comes with it.
  const again = plateHtml(c, LIST_FRAME);
  assert.match(again, /cp-ground/);
  assert.doesNotMatch(again, /data-ground="later"/);
  assert.match(again, /Heights © State of Queensland/);
});

test('card map: the course small, its greens on top; a pin when it is not on the map', () => {
  const s = thumbSvg(course({ id: 't1' }));
  assert.match(s, /^<svg class="cc-svg" viewBox="0 0 100 100"/);
  assert.equal((s.match(/class="ct-fw"/g) ?? []).length, 9);
  assert.match(s, /<g class="ct-greens">(<path d="[^"]+"\/>){9}<\/g>/);
  assert.ok(finite(s));
  for (const m of s.matchAll(/cx="([\d.-]+)" cy="([\d.-]+)"/g)) assert.ok(Number(m[1]) > 0 && Number(m[1]) < 100 && Number(m[2]) > 0 && Number(m[2]) < 100);
  assert.match(thumbSvg(course({ id: 't2', positions: false })), /cc-svg none/);
});

test('course map: holes in order with their route, fairways, bunkers and green, and a number by the tee', () => {
  const c = course();
  const geo = mappedHoles(c);
  assert.equal(geo.length, 9);
  const fit = fitCourse(c, LIST_FRAME, { geo });
  assert.ok(fit.k > 0 && Number.isFinite(fit.deg));
  const cm = courseMap(c, fit);
  assert.deepEqual(cm.holes.map((h) => h.n), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const h of cm.holes) {
    assert.ok(h.route.length >= 2);
    assert.equal(h.fairways.length, 1);
    assert.equal(h.bunkers.length, 1);
    assert.ok(h.green?.ring?.length >= 3);
    for (const [x, y] of [...h.route, h.number.at]) {
      assert.ok(x >= LIST_FRAME.x - 40 && x <= LIST_FRAME.x + LIST_FRAME.w + 40 && y >= LIST_FRAME.y - 40 && y <= LIST_FRAME.y + LIST_FRAME.h + 40, `hole ${h.n} inside its frame`);
    }
  }
});

// ---------- the chart ----------
const BNE = { lat: -27.4421, lon: 152.9902 };
const near = (km, deg) => {
  const t = (deg * Math.PI) / 180;
  return { lat: BNE.lat + (km * 1000 * Math.cos(t)) / 111195, lon: BNE.lon + (km * 1000 * Math.sin(t)) / (111195 * Math.cos((BNE.lat * Math.PI) / 180)) };
};
const mine = [
  { id: 'a', name: 'Ashgrove Golf Club', centre: near(3, 250) },
  { id: 'b', name: 'Pine Rivers Golf Club', centre: near(19, 350) },
  { id: 'c', name: 'Virginia Golf Club', centre: near(12, 30) },
  { id: 'd', name: 'Minnippi Golf Course', centre: near(15, 120) },
  { id: 'e', name: 'Noosa Springs Golf Club', centre: near(120, 5) },
].map((x) => ({ ...x, holes: [{ n: 1, par: 4, green: x.centre }] }));

test('chart scale: true to scale out to a round number past your farthest course, then squeezed to the rim', () => {
  assert.equal(chartRange(0), 3);
  assert.equal(chartRange(16), 20);
  assert.equal(chartRange(19), 30);
  assert.equal(chartRange(400), 300);
  assert.equal(chartRadius(0, 20), 0);
  assert.equal(chartRadius(20, 20), 0.56);
  assert.ok(Math.abs(chartRadius(10, 20) - 0.28) < 1e-9);
  let last = 0;
  for (const km of [1, 5, 20, 50, 200, 1000, 3000, 9000]) { const r = chartRadius(km, 20); assert.ok(r >= last && r <= 0.97, `${km} km`); last = r; }
  // North up, east right.
  const [nx, ny] = chartXY(BNE, near(10, 0), 20), [ex, ey] = chartXY(BNE, near(10, 90), 20);
  assert.ok(Math.abs(nx - CHART.cx) < 0.5 && ny < CHART.cy);
  assert.ok(ex > CHART.cx && Math.abs(ey - CHART.cy) < 0.5);
  assert.ok(Math.abs(CHART.cy - ny - 0.28 * CHART.R) < 0.5);
  const rings = chartRings(30);
  assert.deepEqual(rings.map((r) => r.label), ['10 km', '20 km', '30 km', '100 km', '1,000 km']);
  assert.deepEqual(chartRings(20).map((r) => r.label), ['10 km', '20 km', '100 km', '1,000 km']);
  assert.deepEqual(chartRings(100).map((r) => r.label), ['50 km', '100 km', '1,000 km']);
});

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const labelBox = (f) => ({ x: f.label.anchor === 'start' ? f.label.x - 1 : f.label.x + 1 - (f.short.length * 5.6 + 6), y: f.label.y - 10, w: f.short.length * 5.6 + 6, h: 12 });
const ringBox = (g) => ({ x: g.at[0], y: g.at[1] - 7, w: g.label.length * 4.3 + 2, h: 9 });

test('chart layout: a flag on each course with its name clear of the others, the home flag marked, ring labels clear', () => {
  for (const geo of [CHART, CHART_MINI]) {
    const lay = chartLayout({ centre: BNE, courses: mine, homeId: 'a', geo });
    assert.equal(lay.L, 30);
    assert.equal(lay.geo, geo);
    assert.equal(lay.flags.length, 5);
    assert.deepEqual(lay.flags.filter((f) => f.home).map((f) => f.id), ['a']);
    assert.equal(lay.flags.find((f) => f.id === 'b').short, 'Pine Rivers');
    for (const f of lay.flags) assert.ok(Math.hypot(f.at[0] - geo.cx, f.at[1] - geo.cy) <= geo.R * 0.97 + 0.01, `${f.short} inside the chart`);
    const labelled = lay.flags.filter((f) => f.label);
    assert.ok(labelled.length >= 4, `${labelled.length} of 5 labelled`);
    assert.ok(labelled.some((f) => f.home), 'the home course always gets its name');
    const boxes = labelled.map(labelBox);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), 'names clear of each other');
    for (const b of boxes) assert.ok(b.x > geo.cx - geo.R && b.x + b.w < geo.cx + geo.R, 'names inside the chart');
    const placed = lay.rings.filter((g) => g.at);
    assert.ok(placed.length >= lay.rings.length - 1, 'rings labelled');
    for (const g of placed) {
      const rb = ringBox(g);
      for (const b of boxes) assert.ok(!overlap(rb, b), `${g.label} clear of the names`);
      for (const h of placed) if (h !== g) assert.ok(!overlap(rb, ringBox(h)), `${g.label} clear of ${h.label}`);
      // ...and of the compass's points round the rim.
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4;
        assert.ok(!overlap(rb, { x: geo.cx + (geo.R - 19) * Math.sin(t) - 8, y: geo.cy - (geo.R - 19) * Math.cos(t) - 5, w: 16, h: 11 }), `${g.label} clear of the compass`);
      }
    }
    const html = chartHtml(lay);
    assert.ok(finite(html));
    assert.equal((html.match(/class="ch-flag( home)?"/g) ?? []).length, 5);
    assert.equal((html.match(/class="ch-flag home"/g) ?? []).length, 1);
    assert.match(html, new RegExp(`data-r="${geo.R}"`));
    assert.doesNotMatch(html, /ch-you/);
  }
  // With nothing yet, the chart still draws, and shows you at the middle once it knows where you are.
  const empty = chartLayout({ centre: BNE, courses: [], you: true });
  assert.equal(empty.L, 3);
  assert.match(chartHtml(empty), /class="ch-you"/);
  assert.ok(finite(chartHtml(chartLayout())));
  // The smaller chart for Add it yourself.
  assert.match(addStageHtml(chartLayout({ centre: BNE, courses: mine, geo: CHART_MINI })), /class="scn chart mini"/);
  assert.match(addStageHtml(chartLayout({ centre: BNE, courses: mine })), /class="scn chart"/);
});

// A chart on a stage, enough of it for the pins.
function fakeChart(lay) {
  const chartCls = new Set(['chart']);
  const pins = [];
  const box = {
    added: '',
    querySelectorAll: (s) => (s === '.ch-pin' ? pins : []),
    insertAdjacentHTML(_, h) { this.added += h; },
  };
  const wrap = {
    dataset: { lat: String(lay.centre.lat), lon: String(lay.centre.lon), range: String(lay.L), r: String(lay.geo.R) },
    querySelector: (s) => (s === '.ch-pins' ? box : null),
    closest: (s) => (s === '.chart' ? chart : null),
  };
  const chart = { classList: { toggle: (c, on) => (on ? chartCls.add(c) : chartCls.delete(c)), contains: (c) => chartCls.has(c) } };
  const stage = { querySelector: (s) => (s === '.ch-wrap' ? wrap : s === '.chart' ? chart : null) };
  return { stage, box, chartCls };
}

test('chart finds: a numbered pin where each result is, none for one with no place, and your courses step back', () => {
  const lay = chartLayout({ centre: BNE, courses: mine });
  const results = [{ name: 'One', centre: near(5, 90) }, { name: 'Two' }, { name: 'Three', centre: near(25, 200) }];
  const spots = pinSpots(BNE, lay.L, results);
  assert.equal(spots[1], null);
  assert.deepEqual(spots[0], chartXY(BNE, results[0].centre, lay.L));
  const { stage, box, chartCls } = fakeChart(lay);
  showFinds(stage, results);
  const pins = [...box.added.matchAll(/class="ch-pin" style="left:([\d.]+)%;top:([\d.]+)%;--d:(\d+)ms"><b>(\d+)<\/b>/g)];
  assert.deepEqual(pins.map((m) => m[4]), ['1', '3'], 'numbered as the list is');
  for (const m of pins) assert.ok(Number(m[1]) > 0 && Number(m[1]) < 100 && Number(m[2]) > 0 && Number(m[2]) < 100);
  assert.ok(Number(pins[1][3]) > Number(pins[0][3]), 'they drop one after another');
  assert.ok(chartCls.has('finds'));
  showFinds(stage, []);
  assert.ok(!chartCls.has('finds'));
  // The mini chart's pins sit on its smaller disc.
  const mini = chartLayout({ centre: BNE, courses: mine, geo: CHART_MINI });
  const m = fakeChart(mini);
  showFinds(m.stage, [results[2]]);
  const [, left, top] = m.box.added.match(/left:([\d.]+)%;top:([\d.]+)%/);
  const [x, y] = chartXY(BNE, results[2].centre, mini.L, CHART_MINI);
  assert.ok(Math.abs(Number(left) - (x / 600) * 100) < 0.1 && Math.abs(Number(top) - (y / 844) * 100) < 0.1);
  // Searching sweeps the beam faster; finding where you are sends out rings.
  const cls = new Set();
  const st = { querySelector: () => ({ classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } }) };
  setSearch(st, 'locate');
  assert.deepEqual([...cls].sort(), ['locating', 'searching']);
  setSearch(st, 'idle');
  assert.equal(cls.size, 0);
});

// ---------- the stages and their motion ----------
test('stages: the atlas opens on the first course and ends on the chart; a course\'s screen has its plate with lights', () => {
  const c = course();
  const list = coursesStageHtml({ first: c, chart: chartLayout({ centre: BNE, courses: [c] }) });
  assert.match(list, /data-scene="atlas"[\s\S]*data-scene="find"/);
  assert.match(list, /class="hx-credit cp-credit" hidden/);
  assert.ok(finite(list));
  assert.doesNotMatch(coursesStageHtml({ chart: chartLayout() }), /data-scene="atlas"/, 'no courses: only the chart');
  const own = courseStageHtml(c);
  assert.match(own, /data-scene="plate"/);
  assert.match(own, /class="cp-glow"/);
  assert.ok(finite(own));
  // Every scene the stages use has its motion.
  for (const s of [list, own, addStageHtml(chartLayout())]) {
    for (const m of s.matchAll(/data-scene="([a-z]+)"/g)) assert.equal(typeof COURSES_SCENES[m[1]]?.update, 'function', m[1]);
  }
});

function fakeScene({ mini = false } = {}) {
  const cls = new Set(mini ? ['mini'] : []);
  const one = { '.cp-wrap, .ch-wrap': { style: {} }, '.cp-veil': { style: {} } };
  return { cls, one, classList: { add: (c) => cls.add(c), contains: (c) => cls.has(c) }, querySelector: (s) => one[s] ?? null };
}
const fx = { put: (el, prop, v) => { if (el) el.style[prop] = v; }, span, mix, clamp, ease, park, liftT: (s) => `lift(${s.toFixed(3)})` };
const markAt = (m) => (name) => m[name] ?? 0;

test('scenes: the plate and the chart ride in with their opening, the chart opens as it arrives; Reduce Motion places them still', () => {
  const chart = fakeScene();
  COURSES_SCENES.find.update(chart, fx, { p: -0.4, arrive: 0.1, mark: markAt({}) });
  assert.ok(!chart.cls.has('open'), 'not yet');
  assert.match(chart.one['.cp-wrap, .ch-wrap'].style.transform, /^lift\(/);
  COURSES_SCENES.find.update(chart, fx, { p: 0.1, arrive: 0.6, mark: markAt({ 'gap-top': -0.2, 'gap-end': -0.6 }) });
  assert.ok(chart.cls.has('open'));
  const lift = (s) => Number(s.match(/lift\(([-\d.]+)\)/)[1]);
  // Further down the page (its opening higher on the screen), the chart has gone further up with it.
  const a = fakeScene(), b = fakeScene();
  COURSES_SCENES.find.update(a, fx, { p: 0.3, arrive: 1, mark: markAt({ 'gap-top': -0.2, 'gap-end': -0.6 }) });
  COURSES_SCENES.find.update(b, fx, { p: 0.6, arrive: 1, mark: markAt({ 'gap-top': 0.1, 'gap-end': -0.3 }) });
  const la = lift(a.one['.cp-wrap, .ch-wrap'].style.transform), lb = lift(b.one['.cp-wrap, .ch-wrap'].style.transform);
  assert.ok(lb > la, `${lb} above ${la}`);
  // Nearly with the page: its middle stays close to the opening's.
  const home = CHART.cy / 844;
  for (const [l, G] of [[la, 0.4], [lb, 0.1]]) assert.ok(Math.abs(home - l - G) < 0.15 * Math.abs(home - G) + 0.02, `middle ${(home - l).toFixed(3)} near ${G}`);
  // Still: opened, its middle where the opening is (a little higher on Add it yourself).
  const still = fakeScene(), stillMini = fakeScene({ mini: true });
  COURSES_SCENES.find.update(still, fx, { p: 0.2, still: true, mark: () => 0 });
  COURSES_SCENES.find.update(stillMini, fx, { p: 0.2, still: true, mark: () => 0 });
  assert.ok(still.cls.has('open'));
  assert.equal(still.one['.cp-wrap, .ch-wrap'].style.transform, `lift(${(home - 0.41).toFixed(3)})`);
  assert.equal(stillMini.one['.cp-wrap, .ch-wrap'].style.transform, `lift(${(home - 0.4).toFixed(3)})`);
  // A course's plate fades back once the cards from 'veil' on are up; not at all with Reduce Motion.
  const plate = fakeScene();
  COURSES_SCENES.plate.update(plate, fx, { p: 1, mark: markAt({ veil: 0.9 }) });
  assert.ok(Number(plate.one['.cp-veil'].style.opacity) > 0.5);
  COURSES_SCENES.plate.update(plate, fx, { p: 1, mark: markAt({ veil: -0.3 }) });
  assert.equal(plate.one['.cp-veil'].style.opacity, '0.000');
  const plateStill = fakeScene();
  COURSES_SCENES.plate.update(plateStill, fx, { p: 0.2, still: true, mark: () => 0 });
  assert.equal(plateStill.one['.cp-veil'].style.opacity, '0.000');
  assert.equal(plateStill.one['.cp-wrap, .ch-wrap'].style.transform, undefined, 'the plate stays at home');
});

test('styles: the scenes\' cloth flag is scoped, so the maps\' flag marker keeps its place', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  // A bare .flag rule also matched Leaflet's .pin.flag marker and replaced its position with the wave (0.21.0 to 0.24.0).
  assert.doesNotMatch(css, /(^|[},]\s*)\.flag\s*[{,]/m);
  assert.match(css, /^i\.flag \{[^}]*animation: flag-wave/m);
  assert.match(css, /^\.pin\.flag \{/m);
});

test('courses: the pages and their motion load without a browser, and the service worker keeps their files', () => {
  for (const f of [coursesView, addCourseView, courseEditView, courseMapView, mountCoursesFx, coursesOpening, courseOpening, addOpening, titleIn]) assert.equal(typeof f, 'function');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/coursesfx.js', './js/views/coursemap.js', './js/views/coursesart.js', './js/views/courses.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
});
