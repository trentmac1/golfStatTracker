import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sceneMix, focusProgress, park, navSpot, numberParts, hasNumbers, countText, sameShape, stagger, span, ease } from '../js/statsfx.js';
import { SCENE_IDS, SCENES, stageHtml, smoothPath, flight, fanClubs, fanAngle, reach, contours } from '../js/views/statsart.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('statsfx: each scene fades in over the last as its section comes up the screen', () => {
  const vh = 800, tops = [0, 2000, 3500];
  // At the top only the first scene shows.
  assert.deepEqual(sceneMix(tops, 0, vh), [{ in: 1, out: 0 }, { in: 0, out: 0 }, { in: 0, out: 0 }]);
  // Second section's top at 90% of the screen: it starts to come in…
  const start = sceneMix(tops, 2000 - 0.9 * vh, vh);
  assert.equal(start[1].in, 0);
  // …halfway between 90% and 35% it is half in, and the first is half covered.
  const half = sceneMix(tops, 2000 - 0.625 * vh, vh);
  near(half[1].in, 0.5);
  near(half[0].out, 0.5);
  // At 35% it is fully in.
  assert.equal(sceneMix(tops, 2000 - 0.35 * vh, vh)[1].in, 1);
  // Never runs backwards as the page scrolls down.
  let last = -1;
  for (let y = 0; y < 4000; y += 50) {
    const v = sceneMix(tops, y, vh)[2].in;
    assert.ok(v >= last);
    last = v;
  }
});

test('statsfx: focus progress runs 0 to 1 through a section', () => {
  assert.equal(focusProgress(1000, 800, 0, 800), 0);
  near(focusProgress(1000, 800, 1000 - 600 + 400, 800), 0.5);
  assert.equal(focusProgress(1000, 800, 5000, 800), 1);
});

test('statsfx: a scene rides in with its title, then moves slower than the page', () => {
  // While it comes in it moves with the page…
  assert.equal(park(-0.6), -0.6);
  assert.equal(park(-0.15), -0.15);
  // …then at the parked rate.
  near(park(1), 0.3);
  near(park(0.5, 0.1), 0.05);
  // No jump where the speed changes, and it never moves back.
  near(park(-0.15 - 1e-9), park(-0.15), 1e-6);
  near(park(0.15 + 1e-9), park(0.15), 1e-6);
  let last = -Infinity;
  for (let p = -1; p <= 2; p += 0.01) {
    const v = park(p);
    assert.ok(v >= last - 1e-12, `park(${p})`);
    last = v;
  }
});

test('statsfx: the category highlight slides from one chip to the next', () => {
  const vh = 800, tops = [0, 2000, 3500];
  assert.deepEqual(navSpot(sceneMix(tops, 0, vh)), { i: 0, t: 0 });
  const mid = navSpot(sceneMix(tops, 2000 - 0.625 * vh, vh));
  assert.equal(mid.i, 0);
  near(mid.t, 0.5);
  assert.deepEqual(navSpot(sceneMix(tops, 2000, vh)), { i: 1, t: 0 });
  assert.equal(navSpot(sceneMix(tops, 9000, vh)).i, 2);
});

test('statsfx: numbers count up in the format they are shown in', () => {
  const cases = ['−2.6', '+8', '33 · 39 · 60%', '213 m', '5.4', '1.78', 'Par 3 · 4 · 5', '+0.6 · +0.5 · +0.1'];
  for (const text of cases) {
    const parts = numberParts(text);
    assert.ok(hasNumbers(parts), text);
    assert.equal(countText(parts, 1), text, `${text} ends as written`);
  }
  assert.equal(countText(numberParts('213 m'), 0), '0 m');
  assert.equal(countText(numberParts('5.4'), 0.5), '2.7');
  assert.equal(countText(numberParts('33 · 39 · 60%'), 0), '0 · 0 · 0%');
  // A negative keeps its minus sign on the way.
  assert.equal(countText(numberParts('−2.6'), 0.5), '−1.3');
  // Nothing to count in a dash.
  assert.equal(hasNumbers(numberParts('–')), false);
  // Thousands separators: one number, separators kept on the way (a course's length).
  for (const text of ['6,012 m', '12,345', '1,000,000', '6,012.5']) assert.equal(countText(numberParts(text), 1), text, `${text} ends as written`);
  assert.equal(countText(numberParts('6,012 m'), 0.5), '3,006 m');
  assert.equal(countText(numberParts('6,012 m'), 0), '0 m');
  assert.equal(countText(numberParts('6,012'), 1, numberParts('5,800')), '6,012');
  assert.equal(countText(numberParts('6,012'), 0, numberParts('5,800')), '5,800');
  // A list separated by commas without spaces still reads as a list ("1,2" is not a thousand).
  assert.equal(numberParts('1,2').filter((x) => typeof x === 'object').length, 2);
});

test('statsfx: a redrawn number moves from its old value to its new one', () => {
  const from = numberParts('5.4'), to = numberParts('6.0');
  assert.equal(countText(to, 0, from), '5.4');
  assert.equal(countText(to, 0.5, from), '5.7');
  assert.equal(countText(to, 1, from), '6.0');
  assert.ok(sameShape(numberParts('41%'), numberParts('47%')));
  assert.ok(!sameShape(numberParts('41%'), numberParts('41 m')));
  // Different shapes don't morph: it counts up from zero instead.
  assert.equal(countText(numberParts('41%'), 0, numberParts('3 · 4')), '0%');
});

test('statsfx: things arriving together ripple in, up to a limit', () => {
  assert.equal(stagger(0), 0);
  assert.equal(stagger(3), 180);
  assert.equal(stagger(50), 420);
  assert.equal(span(5, 0, 10), 0.5);
  assert.equal(span(-1, 0, 10), 0);
  assert.equal(ease.out3(1), 1);
  assert.equal(ease.inOut3(0.5), 0.5);
});

test('statsart: flights start and end where asked and peak late', () => {
  const pts = flight([300, 600], [400, 440], 400, 0.6);
  assert.deepEqual(pts[0], [300, 600]);
  near(pts.at(-1)[0], 400, 1e-9);
  near(pts.at(-1)[1], 440, 1e-6);
  const top = pts.reduce((a, p, i) => (p[1] < pts[a][1] ? i : a), 0);
  assert.ok(top / (pts.length - 1) > 0.5, 'the peak comes after halfway');
  const d = smoothPath(pts);
  assert.match(d, /^M300 600C/);
  assert.equal((d.match(/C/g) ?? []).length, pts.length - 1);
  assert.match(smoothPath([[0, 0], [10, 0], [10, 10]], true), /Z$/);
  assert.equal(contours(70, 80, 4, 50, 1).length, 4);
});

test('statsart: the clubs fan out longest in the middle', () => {
  const clubs = [['SW', 72], ['Dr', 215], ['7i', 140], ['PW', 102], ['3W', 195], ['5i', 158], ['9i', 115], ['4H', 175], ['6i', 150], ['8i', 128], ['LW', 55]];
  const fan = fanClubs(clubs);
  assert.equal(fan.length, 9);
  assert.equal(fan[0][0], 'Dr');
  assert.equal(fan.at(-1)[0], 'LW');
  for (let i = 1; i < fan.length; i++) assert.ok(fan[i - 1][1] >= fan[i][1]);
  // No clubs yet: a sample bag.
  assert.ok(fanClubs([]).length > 3);
  assert.equal(fanAngle(0, 9), 0);
  assert.equal(fanAngle(1, 9), -fanAngle(2, 9));
  assert.ok(Math.abs(fanAngle(8, 9)) <= 28);
  assert.ok(reach(215) > reach(72));
});

test('statsart: the stage has every scene, your card and drive, and escapes names', () => {
  const html = stageHtml({
    card: { course: 'Ashgrove <b>&</b>', date: '21 Nov 2026', holes: [[1, 4, 3, 1], [2, 4, 6, 2], [3, 3, 3, 2], [4, 5, 5, 2], [5, 4, 4, 2], [6, 3, 4, 2], [7, 4, 5, 3], [8, 4, 4, 2], [9, 5, 4, 1]] },
    drive: 212.6,
    clubs: [['Dr', 212], ['7i', 141]],
  });
  for (const id of SCENE_IDS) {
    assert.match(html, new RegExp(`data-scene="${id}"`));
    assert.equal(typeof SCENES[id].update, 'function');
  }
  assert.match(html, /ASHGROVE &lt;B&gt;&amp;&lt;\/B&gt;/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, />213 m</);
  // Birdies (holes 1 and 9) are circled, bogeys boxed, the double on 2 boxed twice.
  assert.equal((html.match(/class="cd-mk under"/g) ?? []).length, 2);
  assert.equal((html.match(/class="cd-mk over"/g) ?? []).length, 2 + 1 + 1);
  // Gradient ids are unique across the stage.
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('statsfx: the service worker caches the stats motion files', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'\.\/js\/statsfx\.js'/);
  assert.match(sw, /'\.\/js\/views\/statsart\.js'/);
});
