// Course terrain (ground heights) and uphill/downhill plays-like distances.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLocal, toLocal, distance } from '../js/geo.js';
import { terrainBox, fetchTerrain, updateTerrain, heightOf, heightFn, pack, unpack, covers, needsTerrain, backfillTerrain, coursePoints, terrainStatus, RETRY_MS } from '../js/terrain.js';
import { clubModel, planTo, fullSpot, playsLikeTo, elevationAdjust, autoPlan } from '../js/aim.js';

const O = { lat: -27.44, lon: 152.96 };
const at = (x, y) => fromLocal(O, { x, y });
const local = (p) => toLocal(O, p);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const BAG = ['Dr', '3W', '5W', '4H', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];

// Uncompressed little-endian float32 TIFF with one strip, like ArcGIS sends.
function makeTiff(W, H, f) {
  const entries = [[256, 4, W], [257, 4, H], [258, 3, 32], [259, 3, 1], [273, 4, 0], [277, 3, 1], [278, 4, H], [279, 4, W * H * 4], [339, 3, 3]];
  const ifdLen = 2 + 12 * entries.length + 4;
  const buf = new ArrayBuffer(8 + ifdLen + W * H * 4);
  const dv = new DataView(buf);
  dv.setUint16(0, 0x4949); dv.setUint16(2, 42, true); dv.setUint32(4, 8, true); dv.setUint16(8, entries.length, true);
  entries.forEach(([tag, type, val], k) => {
    const o = 10 + 12 * k;
    dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, 1, true);
    if (tag === 273) val = 8 + ifdLen;
    if (type === 3) dv.setUint16(o + 8, val, true); else dv.setUint32(o + 8, val, true);
  });
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) dv.setFloat32(8 + ifdLen + 4 * (r * W + c), f(c, r), true);
  return buf;
}

// The height service for ground `z(p)`, answering exportImage for any box.
function fakeDem(z, log = []) {
  return async (url) => {
    const u = new URL(url);
    log.push(u.pathname);
    if (!u.pathname.endsWith('/exportImage')) throw new Error('offline');
    const [w, s, e, n] = u.searchParams.get('bbox').split(',').map(Number);
    const [W, H] = u.searchParams.get('size').split(',').map(Number);
    const p = (c, r) => ({ lon: w + ((c + 0.5) / W) * (e - w), lat: n - ((r + 0.5) / H) * (n - s) });
    return { ok: true, arrayBuffer: async () => makeTiff(W, H, (c, r) => z(p(c, r))) };
  };
}

// Two holes running north, the ground rising 5% to the north and 2% to the east.
const ground = (p) => { const v = local(p); return 30 + 0.05 * v.y + 0.02 * v.x; };
const course = () => ({
  id: 'c1',
  holes: [
    { n: 1, par: 4, tee: at(0, 0), green: at(0, 350), shape: { polygon: [[at(-10, 340).lat, at(-10, 340).lon], [at(10, 360).lat, at(10, 360).lon]], grid: {} } },
    { n: 2, par: 3, tee: at(60, 340), green: at(60, 180), features: { fairways: [[[at(50, 200).lat, at(50, 200).lon], [at(80, 300).lat, at(80, 300).lon]]] } },
  ],
});

test('terrain box covers every tee, green and mapped feature plus a margin', () => {
  const b = terrainBox(course());
  const o = toLocal(O, b.origin);
  assert.ok(b.x0 + o.x <= -59 && b.x1 + o.x >= 139, 'east-west');
  assert.ok(b.y0 + o.y <= -59 && b.y1 + o.y >= 419, 'north-south');
  assert.equal(terrainBox({ holes: [{ n: 1, tee: at(0, 0) }] }), null);
});

test('heights pack to whole decimetres and back', () => {
  const zs = [12.34, null, 55.06, 12.3];
  const back = unpack(pack(zs));
  assert.equal(back[1], null);
  [0, 2, 3].forEach((i) => near(back[i], zs[i], 0.051));
  assert.equal(typeof pack(zs).z, 'string');
});

test('fetches the course terrain and reads heights from it', async () => {
  const c = course();
  const log = [];
  assert.equal(await updateTerrain(c, { fetchFn: fakeDem(ground, log) }), 'fetched');
  assert.equal(log.length, 1);
  assert.ok(c.terrain.W <= 450 && c.terrain.H <= 450 && c.terrain.dx > 3.8);
  for (const [x, y] of [[0, 0], [0, 350], [60, 180], [30, 250], [-40, 100]]) near(heightOf(c, at(x, y)), ground(at(x, y)), 0.15, `(${x}, ${y})`);
  assert.equal(heightOf(c, at(0, 2000)), null, 'off the grid');
  assert.equal(heightOf({}, at(0, 0)), null, 'no terrain');
  // Saved grid still covers the course: not fetched again.
  assert.ok(covers(c.terrain, terrainBox(c)));
  assert.equal(await updateTerrain(c, { fetchFn: fakeDem(ground, log) }), 'kept');
  assert.equal(log.length, 1);
  // A hole further out: fetched again.
  c.holes.push({ n: 3, tee: at(0, 600), green: at(0, 800) });
  assert.equal(await updateTerrain(c, { fetchFn: fakeDem(ground, log) }), 'fetched');
  assert.equal(log.length, 3, 'two tiles now');
});

test('no heights outside Queensland is an error; Queensland courses are back-filled, and tried again after a failure', async () => {
  await assert.rejects(fetchTerrain(course(), { fetchFn: fakeDem(() => -9999) }), /No LiDAR/);
  const c = course();
  assert.ok(needsTerrain(c, 0), 'Queensland course with no terrain');
  assert.equal(terrainStatus(c), 'No heights for uphill and downhill yet. Tap Get heights.');
  const melb = (x, y) => fromLocal({ lat: -37.8, lon: 145 }, { x, y });
  const vic = { id: 'v', holes: [{ n: 1, tee: melb(0, 0), green: melb(0, 300) }] };
  assert.equal(needsTerrain(vic, 0), false, 'not in Queensland');
  assert.equal(terrainStatus(vic), '');
  // A failed try waits two minutes before the next.
  await assert.rejects(backfillTerrain(c, { fetchFn: async () => { throw new Error('no signal'); }, now: 1000, timeoutMs: 50 }));
  assert.equal(needsTerrain(c, 1000 + 60000), false, 'too soon');
  assert.ok(needsTerrain(c, 1000 + RETRY_MS), 'tried again later');
  await backfillTerrain(c, { fetchFn: fakeDem(ground), now: 1000 + RETRY_MS });
  assert.ok(c.terrain?.z);
  assert.equal(needsTerrain(c, 1e15), false, 'has it');
  assert.match(terrainStatus(c), /^Heights for uphill and downhill saved/);
});

test('a big course comes in tiles; a tile that fails is tried again, and a lost one leaves a partial grid', async () => {
  // 27 holes' worth: 1.9 x 1.2 km.
  const big = { id: 'big', holes: [{ n: 1, tee: at(0, 0), green: at(1800, 0) }, { n: 2, tee: at(0, 1100), green: at(1800, 1100) }] };
  const sizes = [];
  let calls = 0;
  const dem = fakeDem(ground);
  const flaky = async (url) => {
    calls++;
    const size = new URL(url).searchParams.get('size');
    sizes.push(size);
    if (calls === 2) throw new Error('timed out'); // the second request fails once
    return dem(url);
  };
  const t = await fetchTerrain(big, { fetchFn: flaky });
  assert.ok(sizes.every((z) => z.split(',').every((v) => Number(v) <= 150)), sizes.join(' '));
  assert.ok(sizes.length >= 7, `${sizes.length} requests`); // 6 tiles + one retry
  assert.ok(!t.partial);
  big.terrain = t;
  for (const [x, y] of [[0, 0], [900, 550], [1800, 1100], [1500, 200], [149 * 4.1, 600]]) near(heightOf(big, at(x, y)), ground(at(x, y)), 0.15, `(${x}, ${y})`);
  // One tile never answers: the rest are kept, marked partial, and tried again later.
  let first = null;
  const lost = async (url, opts) => ((first ??= url) === url ? new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(new DOMException('timed out', 'AbortError')))) : dem(url));
  const c2 = { ...big, terrain: null };
  assert.equal(await updateTerrain(c2, { fetchFn: lost, timeoutMs: 30 }), 'partial');
  assert.ok(c2.terrain.partial);
  assert.equal(heightOf(c2, at(0, 1100)), null, 'the lost tile (north-west corner)');
  near(heightOf(c2, at(1800, 0)), ground(at(1800, 0)), 0.15);
  assert.ok(needsTerrain(c2, 1e15), 'a partial grid is fetched again');
  assert.match(terrainStatus(c2), /only part/);
  // Nothing at all: an error.
  await assert.rejects(fetchTerrain(big, { fetchFn: async () => { throw new Error('down'); } }), /Couldn't get heights \(down\)/);
});

test('a stray point far from the course does not stretch the grid', () => {
  const c = course();
  c.holes.push({ n: 3, tee: { lat: 0, lon: 0 }, green: at(0, 100) });
  c.holes.push({ n: 4, tee: at(30000, 0) });
  const pts = coursePoints(c);
  assert.ok(pts.every((p) => distance(p, at(0, 200)) < 1000));
  const b = terrainBox(c);
  assert.ok(b.x1 - b.x0 < 400 && b.y1 - b.y0 < 600);
});

test('elevation: 1 m per metre uphill, 0.8 m per metre downhill', () => {
  assert.equal(elevationAdjust(10), 10);
  assert.equal(elevationAdjust(-10), -8);
  assert.equal(elevationAdjust(null), 0);
  assert.equal(elevationAdjust(500), 40, 'bad data capped');
  const h = (p) => 0.1 * local(p).y; // rises 10% to the north
  const up = playsLikeTo({ origin: at(0, 0), spot: at(0, 120), height: h });
  near(up.rise, 12, 0.01); near(up.playsLike, 132, 0.01);
  const down = playsLikeTo({ origin: at(0, 120), spot: at(0, 0), height: h });
  near(down.rise, -12, 0.01); near(down.playsLike, 120 - 9.6, 0.01);
  // Unknown heights: plays as flat.
  const flat = playsLikeTo({ origin: at(0, 0), spot: at(0, 120), height: () => null });
  assert.equal(flat.rise, null); near(flat.playsLike, 120, 0.01);
  // Wind and slope together: uphill first, then the wind on that.
  const both = playsLikeTo({ origin: at(0, 0), spot: at(0, 120), height: h, wind: { speed: 5, gust: 5, from: 0 } });
  near(both.playsLike, 132 * (1 + 0.022 * 5), 0.01);
});

test('uphill takes more club, downhill less, and the aim circle allows for it', () => {
  const model = clubModel([], BAG); // PW 103, 9i 114, 8i 124
  const h = (p) => 0.1 * local(p).y;
  assert.equal(planTo({ origin: at(0, 0), spot: at(0, 100), model }).club, 'PW');
  const up = planTo({ origin: at(0, 0), spot: at(0, 100), model, height: h });
  assert.equal(up.club, '9i');
  near(up.rise, 10, 0.01); near(up.elev, 10, 0.01);
  assert.equal(planTo({ origin: at(0, 0), spot: at(0, 110), model }).club, '9i');
  assert.equal(planTo({ origin: at(0, 110), spot: at(0, 0), model, height: h }).club, 'PW', '110 m down 11 m plays 101');
  // A full 7i downhill runs out further than on the flat, uphill shorter.
  const seven = model.find((c) => c.club === '7i');
  const flat = distance(at(0, 0), fullSpot(at(0, 0), seven, 0, null));
  const downhill = distance(at(0, 0), fullSpot(at(0, 0), seven, 180, null, 'fairway', h));
  const uphill = distance(at(0, 0), fullSpot(at(0, 0), seven, 0, null, 'fairway', h));
  assert.ok(downhill > flat + 8, `downhill ${downhill.toFixed(0)} vs ${flat.toFixed(0)}`);
  assert.ok(uphill < flat - 8, `uphill ${uphill.toFixed(0)} vs ${flat.toFixed(0)}`);
  // The full shot uphill plays the club's distance.
  const p = planTo({ origin: at(0, 0), spot: fullSpot(at(0, 0), seven, 0, null, 'fairway', h), model, height: h, club: '7i' });
  near(p.playsLike, seven.dist, 1);
});

test('a par 3 to an elevated green: one more club', () => {
  const model = clubModel([], BAG);
  const hole = { n: 1, par: 3, tee: at(0, 0), green: at(0, 140), shape: { polygon: [[at(-14, 126).lat, at(-14, 126).lon], [at(14, 126).lat, at(14, 126).lon], [at(14, 154).lat, at(14, 154).lon], [at(-14, 154).lat, at(-14, 154).lon]] } };
  const flat = autoPlan({ origin: at(0, 0), courseHole: hole, model, lie: 'tee' });
  const c = { terrain: null, holes: [hole], id: 'p3' };
  const raised = autoPlan({ origin: at(0, 0), courseHole: hole, model, lie: 'tee', height: (p) => (local(p).y > 100 ? 12 : 0) });
  assert.equal(flat.club, '6i');
  assert.equal(raised.goingFor, 'green');
  assert.equal(raised.club, '5i');
  assert.equal(heightFn(c), null, 'no terrain: no height function');
});

test('club distances count shots as they would have gone on the flat', async () => {
  const { deriveRound, clubDistances } = await import('../js/stats.js');
  const { clubShots } = await import('../js/aim.js');
  const c = course(); // ground rises 5% to the north
  await updateTerrain(c, { fetchFn: fakeDem(ground) });
  const round = { id: 'r', courseId: 'c1', holes: { 1: { putts: 2 } }, holeList: [1] };
  // Hole 1 runs north: a 7i uphill 150 m (7.5 m up), then a wedge to the green.
  const shots = [
    { id: 'a', roundId: 'r', hole: 1, lat: at(0, 0).lat, lon: at(0, 0).lon, time: 1, club: '7i' },
    { id: 'b', roundId: 'r', hole: 1, lat: at(0, 150).lat, lon: at(0, 150).lon, time: 2, club: 'SW' },
  ];
  const r = deriveRound(c, round, shots);
  const s = r.holes[0].shots[0];
  near(s.dist, 150, 0.01);
  near(s.rise, 7.5, 0.15);
  near(s.flatDist, 157.5, 0.2);
  near(clubDistances(r.holes).find((x) => x.club === '7i').median, 157.5, 0.2);
  near(clubShots([c], [round], shots).find((x) => x.club === '7i').dist, 157.5, 0.2);
  // The wedge finished at the green centre (a guess): no flat distance.
  assert.equal(r.holes[0].shots[1].flatDist, null);
  // No heights: as measured.
  const flat = deriveRound({ ...c, terrain: null }, round, shots);
  assert.equal(flat.holes[0].shots[0].flatDist, null);
  near(clubDistances(flat.holes).find((x) => x.club === '7i').median, 150, 0.01);
});
