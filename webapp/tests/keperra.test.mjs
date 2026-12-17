// Keperra's front nine, from Trent's OpenStreetMap mapping (Dec 2026).
// The fixture is a trimmed copy of the Overpass response saved by the
// "OSM course dump" workflow (osm-dump branch); see
// analysis/probe/trim_osm_fixture.py. One test per hole checks that its
// green, fairways and tees are matched to it, on a course built fresh from
// the map and on one saved before holes 1-9 were mapped (refreshed later).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { holesFromOsm, buildCourseGreens, matchGreens, osmQuery, pointInPolygon } from '../js/greens.js';
import { matchFeatures, estimateFairway, holeLine, lieAt, readOsm, inside, ringPts } from '../js/holemap.js';
import { holePreview } from '../js/views/holeart.js';
import { distance } from '../js/geo.js';

const osm = JSON.parse(fs.readFileSync(new URL('./fixtures/keperra-osm.json', import.meta.url)));
const byId = new Map(osm.elements.map((e) => [e.id, e]));
const CENTRE = { lat: -27.4066, lon: 152.9487 };
const offline = async () => { throw new Error('offline'); };
// The trees request: woods from the fixture (the bundled-data path, where the
// golf features come with the course and trees are fetched on their own).
const treesOnly = async (url) => {
  const q = new URL(url).searchParams.get('data');
  if (!q?.includes('natural')) throw new Error('offline');
  return { ok: true, json: async () => ({ elements: osm.elements.filter((x) => x.tags.natural || x.tags.landuse) }) };
};
const golfOnly = { elements: osm.elements.filter((e) => e.tags.golf) };

// What Trent mapped, by OSM way id: green, fairways, tee boxes.
const FRONT9 = {
  1: { par: 5, green: 1587416688, fairways: [1587416700, 1587416701], tees: [1587416689, 1587416690, 1587416691] },
  2: { par: 4, green: 1587416706, fairways: [1587416702], tees: [1587416693, 1587416694] },
  3: { par: 4, green: 1411750171, fairways: [1587416710], tees: [1587416708], dogleg: true },
  4: { par: 3, green: 1587416717, fairways: [1587416714], tees: [1587416712, 1587416713] },
  5: { par: 5, green: 1587416724, fairways: [1587416720], tees: [1587416718, 1587416719], dogleg: true },
  // The green is tagged golf=tee in OSM (401 m², bunkers either side, the hole line ends in it).
  6: { par: 3, green: 1587416730, fairways: [], tees: [1587416709, 1587416727] },
  7: { par: 4, green: 1587416734, fairways: [1587416740], tees: [1587416732, 1587416733] },
  8: { par: 3, green: 1587416737, fairways: [], tees: [1587416738, 1587416739] },
  9: { par: 5, green: 1587416697, fairways: [1587416746], tees: [1587416742, 1587416743, 1587416744] },
};

const wayRing = (id) => byId.get(id).geometry.map((g) => ({ lat: g.lat, lon: g.lon }));
const centre = (ring) => ({ lat: ring.reduce((a, p) => a + p.lat, 0) / ring.length, lon: ring.reduce((a, p) => a + p.lon, 0) / ring.length });
// Which of `ids` a stored ring ([[lat, lon]]) is: the one whose outline it matches.
const sameRing = (stored, id) => {
  const w = wayRing(id);
  return stored.length >= w.length - 1 && stored.every(([lat, lon]) => w.some((p) => Math.abs(p.lat - lat) < 2e-7 && Math.abs(p.lon - lon) < 2e-7));
};
const ids = (rings, candidates) => rings.map((r) => candidates.find((id) => sameRing(r, id)) ?? 'other').sort();
const ALL = (kind) => osm.elements.filter((e) => e.type === 'way' && e.tags.golf === kind).map((e) => e.id);

// A course added from the map today: tees and estimated greens from the hole lines.
function freshCourse() {
  return {
    id: 'kep', name: 'Keperra', centre: CENTRE, source: 'osm',
    holes: holesFromOsm(osm).map((h) => ({ n: h.n, par: h.par, tee: h.tee, green: h.green ? { ...h.green, estimated: true, fromHoleLine: true } : null })),
  };
}

// A course added before holes 1-9 were mapped: only the older lines (10-27)
// gave it positions, so holes 1-9 have none.
function staleCourse() {
  const old = { elements: osm.elements.filter((e) => !(e.tags.golf === 'hole' && Number(e.tags.ref) <= 9)) };
  const c = freshCourse();
  const oldHoles = holesFromOsm(old);
  c.holes.forEach((h, i) => { h.tee = oldHoles[i].tee; h.green = oldHoles[i].green ? { ...oldHoles[i].green, estimated: true, fromHoleLine: true } : null; });
  return c;
}

// A stand-in for Overpass: everything with a point in the query's box, plus
// (when the query asks for the golf course around the centre) everything with
// a point inside the course boundary.
const boundary = wayRing(osm.elements.find((e) => e.tags.leisure === 'golf_course').id);
function fakeOverpass(log = []) {
  return async (url) => {
    const q = new URL(url).searchParams.get('data');
    if (!q) throw new Error('offline'); // heights, survey
    log.push(q);
    const [s, w, n, e] = q.match(/\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)/).slice(1).map(Number);
    const inBox = (g) => g.lat >= s && g.lat <= n && g.lon >= w && g.lon <= e;
    const inCourse = (g) => q.includes('area.a') && pointInPolygon(g, boundary);
    const pts = (x) => (x.geometry ?? x.members?.flatMap((m) => m.geometry ?? []) ?? (x.lat ? [x] : [])).filter(Boolean);
    const asked = q.includes('nwr["golf"') ? (x) => x.tags.golf : (x) => x.tags.natural || x.tags.landuse;
    return { ok: true, json: async () => ({ elements: osm.elements.filter((x) => asked(x) && pts(x).some((g) => inBox(g) || inCourse(g))) }) };
  };
}

const fresh = freshCourse();
await buildCourseGreens(fresh, { osmData: osm, fetchFn: offline });
const stale = staleCourse();
await buildCourseGreens(stale, { fetchFn: fakeOverpass() });

for (const [n, want] of Object.entries(FRONT9)) {
  test(`Keperra hole ${n}: green, fairways and tees from OSM`, () => {
    for (const [label, course] of [['fresh', fresh], ['refreshed', stale]]) {
      const h = course.holes[n - 1];
      const f = h.features;
      assert.ok(h.shape?.polygon, `${label}: hole ${n} has a green outline`);
      assert.equal(h.shape.source, 'osm');
      assert.ok(sameRing(h.shape.polygon, want.green), `${label}: hole ${n} green is way ${want.green}`);
      assert.ok(distance(h.green, centre(wayRing(want.green))) < 2, `${label}: green centre`);
      assert.ok(h.green.fromMap && !h.green.estimated);
      assert.equal(f.fromHoleWay, true, `${label}: follows the OSM hole line`);
      assert.deepEqual(ids(f.fairways, ALL('fairway')), [...want.fairways].sort(), `${label}: hole ${n} fairways`);
      assert.deepEqual(ids(f.tees, ALL('tee')), [...want.tees].sort(), `${label}: hole ${n} tees`);
      // The hole's tee is a tee box from the map, not something made up.
      assert.ok(h.tee?.fromMap, `${label}: tee from the map`);
      assert.ok(want.tees.some((id) => pointInPolygon(h.tee, wayRing(id))), `${label}: tee inside a tee box`);
      // Nothing estimated where the fairway is mapped; par 3s without one get none either.
      assert.equal(estimateFairway(h), want.fairways.length || h.par === 3 ? null : estimateFairway(h));
      if (want.fairways.length) assert.equal(estimateFairway(h), null);
      // The tile draws the green and the mapped fairway.
      const svg = holePreview(h).svg;
      assert.match(svg, /class="ht-green"/);
      if (want.fairways.length) assert.match(svg, /class="ht-fairway"/);
      assert.doesNotMatch(svg, /ht-fairway est/);
      if (want.dogleg) assert.equal(holeLine(h).length, 3, `${label}: dogleg keeps its bend`);
    }
  });
}

test('Keperra: the green tagged as a tee is reported, and not drawn as a tee', () => {
  assert.ok(fresh.osmIssues.some((s) => /Hole 6: the green is tagged golf=tee/.test(s)), fresh.osmIssues.join('\n'));
  for (const h of fresh.holes) assert.ok(!(h.features?.tees ?? []).some((r) => sameRing(r, 1587416730)), `hole ${h.n}`);
});

test('Keperra: woods from OSM are drawn but never change a lie', () => {
  const withWoods = fresh.holes.slice(0, 9).filter((h) => h.features.woods.length);
  assert.ok(withWoods.length >= 5, `${withWoods.length} holes with woods`);
  assert.match(holePreview(fresh.holes[4]).svg, /class="ht-wood"/);
  // A point in the trees beside hole 5 is rough, as before trees were mapped.
  const h = fresh.holes[4];
  const wood = ringPts(h.features.woods.find((r) => r.length > 10));
  const p = wood.find((q) => !h.features.fairways.some((fw) => inside(q, ringPts(fw)))) ?? wood[0];
  assert.equal(lieAt(p, h), 'rough');
});

test('Keperra: refreshing fetches the whole course, not just around known points', async () => {
  const log = [];
  const c = staleCourse();
  await buildCourseGreens(c, { fetchFn: fakeOverpass(log) });
  const golf = log.find((q) => q.includes('nwr["golf"'));   // ways, relations and points
  const trees = log.find((q) => q.includes('natural'));     // trees: their own request
  assert.equal(log.length, 2);
  assert.match(golf, /is_in\(-27\.4066,152\.9487\)/);
  assert.match(golf, /out geom;$/);                        // relation members with geometry
  assert.match(trees, /way\["natural"~"\^\(wood\|tree_row\)\$"\]\(area\.a\)/); // woods anywhere in the course
  assert.match(trees, /relation\["landuse"="forest"\].*out geom\(/); // forests cut to the box
  // The trees found that way reach the hole maps (holes 2-6 lie outside the old box).
  assert.ok(c.holes[3].features.woods.length, 'hole 4 has woods');
  assert.match(osmQuery([1, 2, 3, 4]), /^\[out:json\]\[timeout:90\];\(nwr/); // no centre, box only
});

test('Keperra: refreshing replaces estimated and old map greens and tees, never placed ones', async () => {
  const c = freshCourse();
  // Hole 2: a rough green from the first ball on the green, 60 m off.
  c.holes[1].green = { lat: c.holes[1].green.lat + 0.00055, lon: c.holes[1].green.lon, estimated: true };
  // Hole 3: a green and tee saved from an earlier, wrong match.
  c.holes[2].green = { ...wayRing(1587416706)[0], estimated: false, fromMap: true };
  c.holes[2].front = { ...wayRing(1587416706)[1] };
  // Hole 4: green and tee the player placed.
  const myGreen = { lat: -27.40483, lon: 152.94040, estimated: false };
  const myTee = { lat: -27.40607, lon: 152.94163 };
  c.holes[3].green = { ...myGreen }; c.holes[3].tee = { ...myTee };
  c.holes[3].edits = { green: 1, tee: 1 };
  await buildCourseGreens(c, { osmData: osm, fetchFn: offline });
  assert.ok(sameRing(c.holes[1].shape.polygon, 1587416706) && c.holes[1].green.fromMap);
  assert.ok(sameRing(c.holes[2].shape.polygon, 1411750171));
  assert.ok(distance(c.holes[2].green, centre(wayRing(1411750171))) < 2);
  assert.ok(distance(c.holes[2].front, c.holes[2].green) < 20, 'front worked out again for the new green');
  assert.deepEqual(c.holes[3].green, myGreen);
  assert.deepEqual(c.holes[3].tee, myTee);
  assert.ok(sameRing(c.holes[3].shape.polygon, 1587416717));
  // Running it again changes nothing.
  const before = JSON.stringify(c.holes.map((h) => [h.green, h.tee, h.front, h.back]));
  await buildCourseGreens(c, { osmData: osm, fetchFn: offline });
  assert.equal(JSON.stringify(c.holes.map((h) => [h.green, h.tee, h.front, h.back])), before);
});

test('a placed green still finds its line when the map numbers holes differently', () => {
  // Hole 7's green placed by the player, with the map's hole 7 line renumbered 17.
  const renum = { elements: osm.elements.map((e) => (e.id === 1587416736 ? { ...e, tags: { ...e.tags, ref: '17' } } : e.tags.ref === '17' ? { ...e, tags: { ...e.tags, ref: '99' } } : e)) };
  const c = freshCourse();
  c.holes[6].green = { ...centre(wayRing(1587416734)), estimated: false };
  const m = matchGreens(c, renum);
  assert.ok(m[7].fromOsmHole);
  assert.ok(pointInPolygon(c.holes[6].green, m[7].polygon));
});

test('hole lines drawn green to tee, unnumbered lines and greens mapped as points', () => {
  // Hole 2's line reversed and without its number; hole 8's green only a point.
  const g8 = centre(wayRing(1587416737));
  const edited = { elements: [
    ...osm.elements.filter((e) => e.id !== 1587416737).map((e) => (e.id === 1587416707
      ? { ...e, tags: { golf: 'hole' }, geometry: [...e.geometry].reverse() } : e)),
    { type: 'node', id: 1, tags: { golf: 'green' }, lat: g8.lat, lon: g8.lon },
  ] };
  const c = freshCourse();
  const f = matchFeatures(c, edited);
  const m = matchGreens(c, edited);
  assert.ok(sameRing(m[2].polygon.map((p) => [p.lat, p.lon]), 1587416706), 'reversed, unnumbered line still finds hole 2 green');
  assert.ok(distance(ringPts(f[2].line)[0], centre(wayRing(1587416693))) < 15, 'line turned round: starts at the tee');
  assert.equal(m[8].polygon, null);
  assert.ok(distance(m[8].point, g8) < 0.5);
});

test('woods mapped as multipolygon relations, with clearings', () => {
  const sq = (lat, lon, d) => [{ lat, lon }, { lat, lon: lon + d }, { lat: lat + d, lon: lon + d }, { lat: lat + d, lon }, { lat, lon }];
  // An outer ring in two member ways, one drawn backwards, and a clearing.
  const outer = sq(-27.41, 152.94, 0.004);
  const rel = { type: 'relation', id: 9, tags: { type: 'multipolygon', natural: 'wood' }, members: [
    { type: 'way', role: 'outer', geometry: outer.slice(0, 3) },
    { type: 'way', role: 'outer', geometry: outer.slice(2).reverse() },
    { type: 'way', role: 'inner', geometry: sq(-27.409, 152.941, 0.001) },
  ] };
  const d = readOsm({ elements: [rel, { type: 'node', id: 2, tags: { natural: 'tree' }, lat: -27.4, lon: 152.9 },
    { type: 'way', id: 3, tags: { natural: 'tree_row' }, geometry: outer.slice(0, 2) }, { type: 'way', id: 4, tags: { landuse: 'forest' }, geometry: sq(-27.42, 152.95, 0.001) }] });
  assert.equal(d.woods.length, 2);
  assert.equal(d.woods[0].length, 4);
  assert.equal(d.clearings.length, 1);
  assert.equal(d.trees.length, 1);
  assert.equal(d.treeRows.length, 1);
  // A green mapped as a multipolygon relation is read like a closed way.
  const g = readOsm({ elements: [{ type: 'relation', id: 5, tags: { golf: 'green', type: 'multipolygon' }, members: [{ type: 'way', role: 'outer', geometry: sq(-27.41, 152.94, 0.0002) }] }] });
  assert.equal(g.greens.length, 1);
});

test('an estimated fairway follows a bent hole line, not a straight one', () => {
  // A dogleg left: 250 m north, then 150 m west. No fairway mapped.
  const h = freshCourse().holes[2];
  const O = { lat: -27.40, lon: 152.94 };
  const m = (x, y) => ({ lat: O.lat + y / 111195, lon: O.lon + x / (111195 * Math.cos(O.lat * Math.PI / 180)) });
  h.features = { line: [m(0, 0), m(0, 250), m(-150, 250)].map((p) => [p.lat, p.lon]), fairways: [] };
  h.par = 4;
  const est = ringPts(estimateFairway(h));
  // Every point of the strip is within 20 m of the bent line, and some lie
  // near the corner, where a straight tee-to-green strip would never go.
  const line = holeLine(h);
  const toLine = (p) => Math.min(...[[line[0], line[1]], [line[1], line[2]]].map(([a, b]) => {
    const t = Math.max(0, Math.min(1, ((p.lat - a.lat) * (b.lat - a.lat) + (p.lon - a.lon) * (b.lon - a.lon)) / ((b.lat - a.lat) ** 2 + (b.lon - a.lon) ** 2)));
    return distance(p, { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
  }));
  assert.ok(est.every((p) => toLine(p) < 20));
  assert.ok(est.some((p) => distance(p, m(0, 250)) < 25));
});

test('trees come from their own request, and the hole maps still work when it fails', async () => {
  const a = freshCourse();
  const ra = await buildCourseGreens(a, { osmData: golfOnly, fetchFn: treesOnly });
  assert.equal(ra.treesFailed, false);
  assert.ok(a.holes[4].features.woods.length);
  const b = freshCourse();
  const rb = await buildCourseGreens(b, { osmData: golfOnly, fetchFn: offline });
  assert.equal(rb.treesFailed, true);
  assert.equal(rb.ok, 9);
  assert.deepEqual(b.holes[4].features.woods, []);
  assert.ok(b.holes[4].features.fairways.length);
});

test('a forest relation Overpass cut to the box is left undrawn, not closed with a straight edge', () => {
  const rel = osm.elements.find((e) => e.type === 'relation');
  assert.ok(rel.members.some((m) => m.geometry.includes(null)), 'the fixture has the clipped relation');
  const d = readOsm({ elements: [rel] });
  assert.deepEqual(d.woods, []);
  assert.equal(d.clearings, undefined);
});

test('refreshing again keeps the slopes of greens whose outline is unchanged', async () => {
  const heightCalls = [];
  const tiff = (() => { // an 8 x 8 float32 TIFF, flat at 30 m
    const W = 8, H = 8, n = 9, ifd = 8, data = ifd + 2 + n * 12 + 4;
    const buf = new ArrayBuffer(data + W * H * 4), dv = new DataView(buf);
    dv.setUint16(0, 0x4949); dv.setUint16(2, 42, true); dv.setUint32(4, ifd, true); dv.setUint16(ifd, n, true);
    [[256, 3, W], [257, 3, H], [258, 3, 32], [259, 3, 1], [273, 4, data], [277, 3, 1], [278, 3, H], [279, 4, W * H * 4], [339, 3, 3]]
      .forEach(([tag, type, v], k) => { const o = ifd + 2 + k * 12; dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, 1, true); type === 3 ? dv.setUint16(o + 8, v, true) : dv.setUint32(o + 8, v, true); });
    for (let i = 0; i < W * H; i++) dv.setFloat32(data + i * 4, 30, true);
    return buf;
  })();
  let running = 0, most = 0;
  const fetchFn = async (url) => {
    if (!String(url).includes('exportImage')) throw new Error('offline');
    heightCalls.push(url); running++; most = Math.max(most, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    return { ok: true, arrayBuffer: async () => tiff };
  };
  const c = freshCourse();
  const r1 = await buildCourseGreens(c, { osmData: osm, fetchFn, trees: false });
  assert.equal(r1.slopes, 9);
  assert.equal(heightCalls.length, 9);
  assert.ok(most > 1 && most <= 4, `${most} at once`);
  // Hole 2's outline changes in OSM; the rest are the same.
  const edited = { elements: osm.elements.map((e) => (e.id === 1587416706 ? { ...e, geometry: e.geometry.map((g) => ({ lat: g.lat + 0.00001, lon: g.lon })) } : e)) };
  const r2 = await buildCourseGreens(c, { osmData: edited, fetchFn, trees: false });
  assert.equal(heightCalls.length, 10, 'only hole 2 fetched again');
  assert.equal(r2.reused, 8);
  assert.equal(r2.slopes, 9);
  assert.ok(c.holes.slice(0, 9).every((h) => h.shape.grid));
});

test('Overpass: a slow mirror gets help from the next, and the fastest answer wins', async () => {
  const { fetchOsm } = await import('../js/greens.js');
  const asked = [];
  const fetchFn = (url, { signal }) => {
    const host = new URL(url).host;
    asked.push(host);
    const slow = asked.length === 1; // whichever mirror goes first hangs
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve({ ok: true, json: async () => ({ elements: [], host }) }), slow ? 10000 : 20);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); });
    });
  };
  const t0 = Date.now();
  const r = await fetchOsm([1, 2, 3, 4], { fetchFn, hedgeMs: 100 });
  assert.ok(Date.now() - t0 < 2000, 'did not wait for the slow mirror');
  assert.equal(asked.length, 2);
  assert.equal(r.host, asked[1]);
  // The mirror that answered goes first next time.
  asked.length = 0;
  await fetchOsm([1, 2, 3, 4], { fetchFn: (url) => { asked.push(new URL(url).host); return Promise.resolve({ ok: true, json: async () => ({ elements: [] }) }); } });
  assert.equal(asked[0], r.host);
});

// 6 Dec 2026: overpass.private.coffee answered first with data from 31 May,
// so Keperra's holes 19-27 (mapped 1-2 Dec) never arrived.
const NOW = Date.parse('2026-12-06T10:00:00Z');
const stamp = (iso) => ({ osm3s: { timestamp_osm_base: iso } });
const mirrorFn = (answers, asked = []) => (url, { signal }) => {
  const host = new URL(url).host;
  asked.push(host);
  const a = answers[host];
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => (a ? resolve({ ok: true, json: async () => ({ elements: [], host, ...a.body }) }) : resolve({ ok: false, status: 502 })), a?.ms ?? 5);
    signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); });
  });
};

test('Overpass: a mirror with months-old data loses to a slower one with current data', async () => {
  const { fetchOsm } = await import('../js/greens.js');
  const answers = {
    'overpass.private.coffee': { ms: 5, body: stamp('2026-05-31T22:37:44Z') },
    'overpass-api.de': { ms: 150, body: stamp('2026-12-06T09:50:00Z') },
    'overpass.kumi.systems': null, // error page
  };
  const r = await fetchOsm([1, 2, 3, 4], { fetchFn: mirrorFn(answers), hedgeMs: 20, now: NOW });
  assert.equal(r.host, 'overpass-api.de');
  assert.equal(r.stale, undefined);
  // and the stale mirror doesn't become the preferred one
  const asked = [];
  await fetchOsm([1, 2, 3, 4], { fetchFn: mirrorFn(answers, asked), hedgeMs: 20, now: NOW });
  assert.equal(asked[0], 'overpass-api.de');
});

test('Overpass: stale data is used only when no mirror has current data, and is flagged', async () => {
  const { fetchOsm } = await import('../js/greens.js');
  const answers = { 'overpass.private.coffee': { ms: 5, body: stamp('2026-05-31T22:37:44Z') } };
  const r = await fetchOsm([1, 2, 3, 4], { fetchFn: mirrorFn(answers), hedgeMs: 20, now: NOW });
  assert.equal(r.host, 'overpass.private.coffee');
  assert.equal(r.stale.slice(0, 10), '2026-05-31');
});

test('Refresh: stale map data never replaces hole maps saved from newer data', async () => {
  const c = staleCourse();
  for (const h of c.holes) h.features = { fairway: [], fetchedAt: '2026-12-03T00:00:00Z' };
  const before = JSON.stringify(c);
  const stale = { ...osm, osm3s: { timestamp_osm_base: '2026-05-31T22:37:44Z' } };
  const fetchFn = (url, opts) => {
    if (url.includes('overpass')) {
      return Promise.resolve({ ok: true, json: async () => (decodeURIComponent(url).includes('natural') ? stamp('2026-05-31T22:37:44Z') : structuredClone(stale)) });
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  };
  await assert.rejects(buildCourseGreens(c, { fetchFn, now: NOW }), /only have data up to (31 May|1 June) 2026.*nothing was changed/);
  assert.equal(JSON.stringify(c), before);
  // A course with no saved maps takes it, and the result says how old it is.
  const fresh = staleCourse();
  for (const h of fresh.holes) { delete h.features; delete h.shape; }
  const r = await buildCourseGreens(fresh, { fetchFn, now: NOW });
  assert.match(r.staleData, /^(31 May|1 June) 2026$/);   // the day in the phone's time zone
  assert.equal(fresh.holes[0].features.dataAt, '2026-05-31T22:37:44.000Z');
});

test('Holes 19-27 (mapped 1-2 Dec 2026): a refresh with current data replaces the old estimates', async () => {
  const dec6 = JSON.parse(fs.readFileSync(new URL('./fixtures/keperra-osm-dec6.json', import.meta.url)));
  const lines = readOsm(dec6).holes;
  const c = staleCourse(); // positions from the 1 Dec data
  const r = await buildCourseGreens(c, { osmData: dec6, fetchFn: offline, trees: false });
  assert.deepEqual(r.problems, []);
  for (let n = 19; n <= 27; n++) {
    const h = c.holes[n - 1];
    const line = lines.filter((l) => Number(l.ref) === n);
    assert.equal(line.length, 1, `one line for hole ${n}`);
    const end = line[0].pts.at(-1);
    assert.ok(h.shape?.polygon.length > 3, `hole ${n} green outline`);
    const ring = h.shape.polygon.map(([lat, lon]) => ({ lat, lon }));
    assert.ok(distance(centre(ring), end) < 40, `hole ${n} green at the end of its line`);
    assert.ok(h.features.tees.length >= 1, `hole ${n} tee boxes`);
    assert.ok(h.tee?.fromMap, `hole ${n} tee from the map`);
    assert.equal(h.features.dataAt, '2026-12-06T00:00:00.000Z');
  }
});
