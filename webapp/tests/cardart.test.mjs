// The scorecard's scenes (views/cardart.js): the round's weather on the day
// scene, the course from above with the round drawn across it, and the page
// and its motion loading without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { span, mix, clamp, ease, park } from '../js/scrollfx.js';
import { weatherClasses, setWeather, routing, loopRouting, routingSvg, cardStageHtml, playTimes, mapLift, FRAME, CARD_SCENES } from '../js/views/cardart.js';
import { cardView } from '../js/views/card.js';
import { mountCardFx, cardOpening } from '../js/cardfx.js';

// ---------- a small course, nine holes in three rows ----------
const O = { lat: -27.45, lon: 152.97 };
const at = (east, north) => ({ lat: O.lat + north / 111195, lon: O.lon + east / (111195 * Math.cos((O.lat * Math.PI) / 180)) });
const pair = (east, north) => { const p = at(east, north); return [p.lat, p.lon]; };
const box = (e, n, w, h) => [pair(e - w / 2, n - h / 2), pair(e + w / 2, n - h / 2), pair(e + w / 2, n + h / 2), pair(e - w / 2, n + h / 2)];
function course({ features = true, positions = true } = {}) {
  const holes = [];
  for (let i = 0; i < 9; i++) {
    const col = i % 3, row = Math.floor(i / 3);
    const x = col * 90, y0 = row * 420, up = col % 2 === 0;
    const tee = at(x, up ? y0 : y0 + 360), green = at(x + 10, up ? y0 + 360 : y0);
    const h = { n: i + 1, par: 4, metres: 360 };
    if (positions) Object.assign(h, { tee, green });
    if (features && positions) {
      h.features = { line: [[tee.lat, tee.lon], [green.lat, green.lon]], fairways: [box(x + 5, y0 + 180, 30, 220)], bunkers: [box(x + 25, y0 + (up ? 330 : 30), 8, 6)], tees: [box(x, up ? y0 - 4 : y0 + 364, 12, 10)] };
      h.shape = { polygon: box(x + 10, up ? y0 + 360 : y0, 26, 30), source: 'osm' };
    }
    holes.push(h);
  }
  return { id: 'c', name: 'Test', holes };
}
// A round as deriveRound gives it: per hole its shots (start, end), score and to par.
function derived(c, { played = 9, current = null } = {}) {
  return {
    holes: c.holes.map((h, i) => {
      const done = i < played;
      const mid = { lat: (h.tee?.lat + h.green?.lat) / 2, lon: (h.tee?.lon + h.green?.lon) / 2 };
      const shots = done && h.tee ? [{ start: h.tee, end: mid }, { start: mid, end: h.green }] : [];
      const score = done ? 4 + ((i % 4) - 1) : null;
      return { hole: h.n, par: 4, complete: done, started: done || h.n === current, score, toPar: done ? score - 4 : null, shots };
    }),
  };
}
const inFrame = ([x, y], pad = 1) => x >= FRAME.x - pad && x <= FRAME.x + FRAME.w + pad && y >= FRAME.y - pad && y <= FRAME.y + FRAME.h + pad;

test('scorecard day: the round\'s weather, wind and time of day as classes', () => {
  assert.deepEqual(weatherClasses({ conditions: { weather: 'rain', wind: 'strong' }, date: '2026-12-01T06:30:00' }), ['wx-rain', 'w-strong', 'tod-early']);
  assert.deepEqual(weatherClasses({ conditions: { weather: 'hot', wind: 'calm' }, date: '2026-12-01T16:10:00' }), ['wx-hot', 'w-calm', 'tod-late']);
  // Normal weather and no wind set: the light breeze, no weather layer.
  assert.deepEqual(weatherClasses({ conditions: { weather: 'normal' }, date: '2026-12-01T12:00:00' }), ['w-light']);
  assert.deepEqual(weatherClasses({ conditions: { weather: 'cold', wind: 'breezy' }, date: '2026-07-01T21:30:00' }), ['wx-cold', 'w-breezy']);
  // No round, no date, a date it can't read: midday, light breeze.
  assert.deepEqual(weatherClasses(null), ['w-light']);
  assert.deepEqual(weatherClasses({ date: 'not a date' }), ['w-light']);
});

test('scorecard day: setting a condition changes the scene\'s classes, and only those', () => {
  const cls = new Set(['scn', 'cscn', 'w-light', 'rs-closed']);
  const el = { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), [Symbol.iterator]: () => cls.values() } };
  const stage = { querySelector: (s) => (s === '.cscn' ? el : null) };
  const round = { conditions: { weather: 'rain', wind: 'strong' }, date: '2026-12-01T12:00:00' };
  assert.equal(setWeather(stage, round), true);
  assert.deepEqual([...cls].sort(), ['cscn', 'rs-closed', 'scn', 'w-strong', 'wx-rain']);
  assert.equal(setWeather(stage, round), false);
  round.conditions = { weather: 'normal', wind: 'calm' };
  assert.equal(setWeather(stage, round), true);
  assert.deepEqual([...cls].sort(), ['cscn', 'rs-closed', 'scn', 'w-calm']);
  assert.equal(setWeather({ querySelector: () => null }, round), false);
});

test('scorecard course: the map fits its frame, turned if that fits better, with the round on it', () => {
  const c = course();
  const rt = routing(c, derived(c));
  assert.equal(rt.kind, 'map');
  assert.equal(rt.osm, true);
  assert.ok(rt.k > 0 && rt.k <= 0.6, `scale ${rt.k}`);
  assert.ok(rt.deg >= 0 && rt.deg < 180);
  assert.equal(rt.plays.length, 9);
  for (const p of rt.plays) {
    for (const q of p.pts) assert.ok(inFrame(q), `hole ${p.n} point ${q} in the frame`);
    assert.equal(p.pts.length, 3); // tee, the second shot, where it finished
    assert.deepEqual(p.at.map((v) => Math.round(v * 100) / 100), [0, 0.5, 1]);
    assert.ok(p.badge && inFrame(p.badge.at));
  }
  // The badge's colour follows the score: birdie, par, bogey, double.
  assert.deepEqual(rt.plays.slice(0, 4).map((p) => p.badge.cls), ['b-u', 'b-e', 'b-o', 'b-o2']);
  for (const key of ['land', 'fairways', 'tees', 'bunkers', 'greens', 'routes', 'numbers']) assert.equal(rt.map[key].length, 9, key);
  const s = routingSvg(rt);
  assert.doesNotMatch(s, /NaN|undefined|Infinity/);
  assert.equal(s.match(/class="cm-play"/g).length, 9);
  assert.equal(s.match(/class="cm-badge /g).length, 9);
  // A dot where each shot was played from and where the last one finished.
  assert.equal(s.match(/class="cm-shot"/g).length, 27);
  assert.match(s, /class="cm-north"/);
});

test('scorecard course: a round in progress marks the hole being played; tees and greens alone draw without the credit', () => {
  const c = course({ features: false });
  const rt = routing(c, derived(c, { played: 4, current: 5 }), { current: 5 });
  assert.equal(rt.kind, 'map');
  assert.equal(rt.osm, false); // nothing from OpenStreetMap: no credit
  assert.equal(rt.map.fairways.length, 9); // estimated from tee to green
  assert.equal(rt.plays.length, 5);
  assert.ok(rt.plays.at(-1).now && inFrame(rt.plays.at(-1).now));
  assert.equal(rt.plays.at(-1).badge, null);
  const html = cardStageHtml({ season: 'winter', round: { status: 'active', currentHole: 5 }, course: c, r: derived(c, { played: 4, current: 5 }) });
  assert.doesNotMatch(html, /cm-credit/);
  assert.match(html, /class="cm-now"/);
});

test('scorecard course: a course with no positions gets a loop of its holes', () => {
  const c = course({ positions: false });
  const r = derived(course(), { played: 9 });
  const rt = routing(c, r);
  assert.equal(rt.kind, 'loop');
  assert.equal(rt.plays.length, 9);
  for (const p of rt.plays) for (const q of p.pts) assert.ok(inFrame(q, 0), `${q} in the frame`);
  assert.equal(loopRouting([]).plays.length, 0);
  assert.doesNotMatch(routingSvg(rt), /NaN|undefined|Infinity/);
  assert.doesNotMatch(routingSvg(loopRouting([])), /NaN|undefined|Infinity/);
});

test('scorecard stage: both scenes, the weather on the day, unique ids, the credit with the map', () => {
  const c = course();
  const html = cardStageHtml({ season: 'autumn', round: { status: 'done', conditions: { weather: 'rain', wind: 'breezy' }, date: '2026-04-11T07:00:00' }, course: c, r: derived(c) });
  assert.match(html, /data-scene="day" data-season="autumn"/);
  assert.match(html, /class="scn rscn cscn rs-closed wx-rain w-breezy tod-early"/);
  assert.match(html, /data-scene="course"/);
  assert.match(html, /© OpenStreetMap contributors \(ODbL\)/);
  for (const part of ['cw-rain', 'cw-deck', 'cw-veil', 'cw-glare', 'cw-haze', 'jt-sway', 'pn-sway', 'cm-topo', 'cm-dusk']) assert.match(html, new RegExp(part), part);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of html.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id), `#${id} is defined`);
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  // A season it doesn't know: summer. No course: an empty loop.
  assert.match(cardStageHtml({ season: 'wet' }), /data-season="summer"/);
  assert.match(cardStageHtml(), /cmap loop/);
});

test('scorecard course: the holes draw in one after another while the map is in the opening', () => {
  const t = playTimes(18);
  assert.equal(t.length, 18);
  assert.ok(Math.abs(t[0].a + 0.12) < 1e-9 && Math.abs(t.at(-1).b - 0.3) < 1e-9);
  for (let i = 0; i < t.length; i++) {
    assert.ok(t[i].a < t[i].b);
    if (i) assert.ok(t[i].a > t[i - 1].a);
  }
  assert.equal(playTimes(1).length, 1);
  // The map rides in with the page, keeps with the opening, then all but stops.
  const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
  near(mapLift(park, -0.5), -0.5);
  near(mapLift(park, 0.3) - mapLift(park, 0.2), 0.08, 1e-9);
  near(mapLift(park, 3) - mapLift(park, 2), 0.06, 1e-9);
  for (const p of [0.15, 0.45, 0.85]) near(mapLift(park, p - 1e-6), mapLift(park, p + 1e-6), 1e-5);
});

// A stand-in for the course scene, so its update runs without a browser.
function fakeScene(svgText) {
  const node = (attrs) => {
    const cls = new Set();
    return { ...attrs, style: {}, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) }, cls };
  };
  const make = (re, cls) => [...svgText.matchAll(re)].map((m) => node({ cls, dataset: { i: m[1], at: m[2] } }));
  const paths = make(/class="cm-play" pathLength="1" data-i="(\d+)"/g);
  const unders = make(/class="cm-play-u" pathLength="1" data-i="(\d+)"/g);
  const shots = make(/class="cm-shot" data-i="(\d+)" data-at="([\d.]+)"/g);
  const badges = make(/class="cm-badge [^"]*" data-i="(\d+)"/g);
  const one = { '.cm-map': node({}), '.cm-topo': node({}), '.cm-dusk': node({}) };
  return {
    paths, unders, shots, badges, one,
    querySelector: (s) => one[s] ?? null,
    querySelectorAll: (s) => {
      if (s === '.cm-play') return paths;
      if (s === '.cm-play-u') return unders;
      if (s === '.cm-badge') return badges;
      const m = s.match(/^\.cm-shot\[data-i="(\d+)"\]$/);
      return m ? shots.filter((x) => x.dataset.i === m[1]) : [];
    },
  };
}
const fx = { put: (el, prop, v) => { if (el) el.style[prop] = v; }, span, mix, clamp, ease, park, liftT: (s) => `lift(${s.toFixed(3)})`, parkT: (p, r) => `park(${p.toFixed(2)},${r})` };

test('scorecard course: scrolling draws the round in, hole by hole; Reduce Motion shows it all', () => {
  const c = course();
  const svgText = routingSvg(routing(c, derived(c)));
  const run = (info, el = fakeScene(svgText)) => { CARD_SCENES.course.update(el, fx, { q: 0.5, ...info }); return el; };
  const before = run({ p: -0.5 });
  assert.ok(before.paths.every((x) => x.style.strokeDashoffset === '1.0000'));
  assert.ok(before.badges.every((x) => x.cls.has('out')));
  assert.ok(before.shots.every((x) => x.cls.has('out')));
  const midway = run({ p: 0.09 });
  const drawn = midway.paths.filter((x) => x.style.strokeDashoffset === '0.0000').length;
  assert.ok(drawn > 0 && drawn < 9, `${drawn} of 9 drawn halfway`);
  const after = run({ p: 0.5 });
  assert.ok(after.paths.every((x) => x.style.strokeDashoffset === '0.0000'));
  assert.ok(after.unders.every((x) => x.style.strokeDashoffset === '0.0000'));
  assert.ok(after.badges.every((x) => !x.cls.has('out')));
  assert.ok(after.shots.every((x) => !x.cls.has('out')));
  assert.match(after.one['.cm-map'].style.transform, /^lift\(/);
  const still = run({ p: -2, still: true, q: 0.9 });
  assert.ok(still.paths.every((x) => x.style.strokeDashoffset === '0.0000'));
  assert.ok(still.badges.every((x) => !x.cls.has('out')));
  assert.equal(still.one['.cm-dusk'].style.opacity, '0.000');
  // Evening comes on as you read down.
  assert.ok(Number(run({ p: 1, q: 0.95 }).one['.cm-dusk'].style.opacity) > 0.8);
});

test('scorecard: the page and its motion load without a browser, and the service worker keeps their files', () => {
  for (const f of [cardView, mountCardFx, cardOpening]) assert.equal(typeof f, 'function');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/cardfx.js', './js/views/cardart.js', './js/holefx.js', './js/views/card.js', './js/views/hole.js']) {
    assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  }
});
