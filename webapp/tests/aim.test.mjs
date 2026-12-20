// Club and aim recommendation: club model, wind, and where the circle goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromLocal, toLocal, distance } from '../js/geo.js';
import {
  trimOutliers, clubModel, clubShots, windEffect, clubFor, radiusFor, planTo, autoPlan,
  recordAim, aimFor, surfaces, DEFAULT_DIST,
} from '../js/aim.js';
import { parseWind, windForRound, logWind, needsRefresh, windUrl } from '../js/wind.js';

const O = { lat: -27.44, lon: 152.96 };
const at = (x, y) => fromLocal(O, { x, y });
const rect = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)];
const ring = (pts) => pts.map((p) => [p.lat, p.lon]);
const local = (p) => toLocal(O, p);
const BAG = ['Dr', '3W', '5W', '4H', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];

test('outliers are trimmed with Tukey fences', () => {
  assert.deepEqual(trimOutliers([130, 132, 128, 135, 131, 60]), [130, 132, 128, 135, 131]);
  assert.deepEqual(trimOutliers([10, 200]), [10, 200]); // too few to judge
});

test('club model: own distances, scaled defaults, miss radius without outliers', () => {
  const shots = [];
  // 7i: 120 m ± a few metres with one topped 60 m shot; sideways misses ±6 m plus one 40 m shank.
  [118, 122, 120, 119, 121, 123, 117, 60].forEach((d, i) => shots.push({ club: '7i', dist: d, lateral: [5, -6, 4, -3, 6, -5, 2, 40][i] }));
  const model = clubModel(shots, BAG);
  const seven = model.find((c) => c.club === '7i');
  assert.ok(Math.abs(seven.dist - 120) <= 3, `7i ${seven.dist}`);
  assert.equal(seven.n, 7, 'topped shot left out');
  assert.equal(seven.nLat, 7, 'shank left out');
  assert.ok(seven.radius > 4 && seven.radius < 15, `radius ${seven.radius}`);
  // Clubs without data are scaled to this player (120 vs the typical 133).
  const five = model.find((c) => c.club === '5i');
  assert.ok(Math.abs(five.dist - DEFAULT_DIST['5i'] * (120 / 133)) < 6, `5i ${five.dist}`);
  assert.equal(model[0].club, 'Dr');
  assert.ok(!model.some((c) => c.club === 'Putter'));
});

test('a wider miss gives a bigger circle', () => {
  const tight = clubModel(Array.from({ length: 10 }, (_, i) => ({ club: '7i', dist: 130 + (i % 3), lateral: (i % 2 ? 1 : -1) * 3 })), BAG);
  const wide = clubModel(Array.from({ length: 10 }, (_, i) => ({ club: '7i', dist: 130 + (i % 3), lateral: (i % 2 ? 1 : -1) * 20 })), BAG);
  const r = (m) => m.find((c) => c.club === '7i').radius;
  assert.ok(r(wide) > r(tight) + 6, `${r(wide)} vs ${r(tight)}`);
});

test('wind: into the wind plays longer, downwind shorter, crosswind drifts', () => {
  // Shot due north. Wind from the north (into the face) at 5 m/s.
  const head = windEffect(0, { speed: 5, gust: 5, from: 0 }, 150);
  assert.ok(head.factor > 1.1 && head.factor < 1.12, `head ${head.factor}`);
  assert.ok(Math.abs(head.drift) < 0.01);
  const tail = windEffect(0, { speed: 5, gust: 5, from: 180 }, 150);
  assert.ok(tail.factor < 0.95 && tail.factor > 0.94);
  // Wind from the west blows the ball east = right of a northward shot.
  const cross = windEffect(0, { speed: 5, gust: 5, from: 270 }, 150);
  assert.ok(cross.drift > 9 && cross.drift < 11, `drift ${cross.drift}`);
  assert.ok(Math.abs(cross.factor - 1) < 0.001);
  // No direction known (the round's Wind choice): no push, but the speed counts.
  assert.equal(windEffect(0, { speed: 6, from: null }, 150).factor, 1);
  assert.equal(windEffect(0, { speed: 6, from: null }, 150).speed, 6);
});

test('dragging the circle picks the club for its distance and sizes the circle', () => {
  const model = clubModel([], BAG);
  const origin = at(0, 0);
  const near = planTo({ origin, spot: at(0, 100), model });
  const far = planTo({ origin, spot: at(0, 160), model });
  assert.equal(near.club, 'PW');
  assert.equal(far.club, '4H');
  assert.ok(far.radius > near.radius);
  // Into a 6 m/s wind the same 100 m needs more club.
  const into = planTo({ origin, spot: at(0, 100), model, wind: { speed: 6, gust: 6, from: 0 } });
  assert.equal(into.club, '9i');
  // A crosswind from the left: aim left of the circle.
  const cross = planTo({ origin, spot: at(0, 150), model, wind: { speed: 6, gust: 6, from: 270 } });
  assert.ok(local(cross.aim).x < -8, `aim ${local(cross.aim).x}`);
  // A part shot with the shortest club has a smaller circle than the full one.
  const lw = model.find((c) => c.club === 'LW');
  assert.ok(radiusFor(lw, 30) < radiusFor(lw, lw.dist));
  // A club picked by hand sticks.
  assert.equal(planTo({ origin, spot: at(0, 100), model, club: '8i' }).club, '8i');
  // No driver off the fairway.
  assert.notEqual(clubFor(model, 230, 'fairway').club, 'Dr');
  assert.equal(clubFor(model, 230, 'tee').club, 'Dr');
});

test('par 3 in reach: aim at the green', () => {
  const model = clubModel([], BAG);
  const hole = { n: 1, par: 3, tee: at(0, 0), green: at(0, 140), shape: { polygon: ring(rect(-14, 126, 14, 154)) } };
  const p = autoPlan({ origin: at(0, 0), courseHole: hole, model, lie: 'tee' });
  assert.equal(p.goingFor, 'green');
  assert.equal(p.club, '6i');
  assert.ok(distance(p.spot, hole.green) < 1);
});

test('long hole: lay up short of water the player cannot carry', () => {
  const model = clubModel([], BAG); // driver 210 m
  const hole = {
    n: 1, par: 5, tee: at(0, 0), green: at(0, 470),
    shape: { polygon: ring(rect(-15, 455, 15, 485)) },
    features: {
      line: ring([at(0, 0), at(0, 470)]),
      fairways: [ring(rect(-25, 100, 25, 450))],
      water: [ring(rect(-60, 195, 60, 225))],
    },
  };
  const p = autoPlan({ origin: at(0, 0), courseHole: hole, model, lie: 'tee' });
  assert.equal(p.goingFor, 'layup');
  const y = local(p.spot).y;
  assert.ok(y + p.radius * 0.5 < 195, `lands at ${y.toFixed(0)} m with a ${p.radius.toFixed(0)} m circle`);
  assert.notEqual(p.club, 'Dr');
  assert.equal(surfaces(hole).lie(p.spot), 'fairway');
});

test('long hole: aim at the wide part of the fairway', () => {
  const model = clubModel([], BAG);
  // Fairway at driving distance is offset 25 m left of the line, wide; rough elsewhere.
  const hole = {
    n: 1, par: 5, tee: at(0, 0), green: at(0, 480),
    shape: { polygon: ring(rect(-15, 465, 15, 495)) },
    features: {
      line: ring([at(0, 0), at(0, 480)]),
      fairways: [ring(rect(-70, 150, 5, 260)), ring(rect(-12, 260, 12, 460))],
      bunkers: [ring(rect(8, 190, 40, 230))],
    },
  };
  const p = autoPlan({ origin: at(0, 0), courseHole: hole, model, lie: 'tee' });
  assert.equal(p.goingFor, 'layup');
  assert.ok(local(p.spot).x < -10, `aim x ${local(p.spot).x.toFixed(1)}`);
  assert.equal(surfaces(hole).lie(p.spot), 'fairway');
});

test('reachable green with water in front: still goes for it when the circle clears', () => {
  const model = clubModel([], BAG);
  const hole = {
    n: 1, par: 4, tee: at(0, -200), green: at(0, 120),
    shape: { polygon: ring(rect(-15, 105, 15, 135)) },
    features: { fairways: [ring(rect(-20, -150, 20, 80))], water: [ring(rect(-40, 82, 40, 98))] },
  };
  const p = autoPlan({ origin: at(0, 0), courseHole: hole, model, lie: 'fairway' });
  assert.equal(p.goingFor, 'green');
});

test('aims are saved per spot and matched to the shot hit from there', () => {
  const model = clubModel([], BAG);
  const hs = {};
  const plan = planTo({ origin: at(0, 0), spot: at(5, 150), model });
  assert.ok(recordAim(hs, plan, 1000));
  assert.ok(!recordAim(hs, plan, 2000), 'same aim not saved twice');
  const moved = planTo({ origin: at(1, 1), spot: at(-5, 140), model });
  assert.ok(recordAim(hs, moved, 3000, 'moved'));
  assert.equal(hs.aims.length, 1, 'same spot replaces');
  recordAim(hs, planTo({ origin: at(0, 150), spot: at(0, 280), model }), 400000);
  assert.equal(hs.aims.length, 2);
  assert.equal(aimFor(at(0, 2), 5000, hs.aims).club, moved.club);
  assert.equal(aimFor(at(0, 2), 0, hs.aims).club, moved.club); // up to a minute early
  assert.equal(aimFor(at(50, 50), 5000, hs.aims), null);
});

test('club shots: sideways miss from the saved aim', () => {
  const course = { id: 'c', holes: [{ n: 1, par: 4, tee: at(0, 0), green: at(0, 350) }] };
  const aim = { from: at(0, 0), spot: at(0, 200), club: 'Dr', time: 1000 };
  const round = { id: 'r', courseId: 'c', holes: { 1: { aims: [aim] } } };
  const shots = [
    { id: 'a', roundId: 'r', hole: 1, seq: 1, lat: at(0, 0).lat, lon: at(0, 0).lon, time: 2000, club: 'Dr' },
    { id: 'b', roundId: 'r', hole: 1, seq: 2, ...(({ lat, lon }) => ({ lat, lon }))(at(12, 210)), time: 60000, club: '9i' },
  ];
  const out = clubShots([course], [round], shots);
  const dr = out.find((s) => s.club === 'Dr');
  assert.ok(Math.abs(dr.lateral - 12) < 1, `lateral ${dr.lateral}`);
  assert.ok(Math.abs(dr.dist - 210.3) < 1);
});

test('wind readings: parse, reuse and fall back to the round\'s Wind choice', () => {
  const w = parseWind({ current: { time: 1766300000, wind_speed_10m: 4.2, wind_direction_10m: 370, wind_gusts_10m: 7.9, temperature_2m: 27 } }, 5);
  assert.deepEqual([w.speed, w.from, w.gust, w.temp, w.time], [4.2, 10, 7.9, 27, 1766300000000]);
  assert.equal(parseWind({}), null);
  assert.match(windUrl({ lat: -27.4433, lon: 152.9615 }), /latitude=-27\.443&longitude=152\.962.*wind_speed_unit=ms/);
  const r = { conditions: { wind: 'breezy' } };
  assert.equal(windForRound(r, 0).source, 'conditions');
  assert.equal(windForRound(r, 0).from, null);
  assert.ok(needsRefresh(r, 0));
  logWind(r, { ...w, fetchedAt: 1000 });
  assert.equal(windForRound(r, 2000).source, 'live');
  assert.ok(!needsRefresh(r, 2000));
  assert.equal(windForRound(r, 1000 + 2 * 3600 * 1000).source, 'conditions', 'old reading not used');
  assert.equal(windForRound({}, 0), null);
});
