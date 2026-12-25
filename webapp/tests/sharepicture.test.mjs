// Sharing a round as a picture (0.30.0): the words as outlines of the app's
// font (views/sharetext.js, views/sharefont.js), the picture's drawings
// (views/shareart.js), the build that plays over it (sharefx.js), turning it
// into a file and sharing it (roundshare.js), and the sheet's wiring and
// styles (views/sharesheet.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deriveRound } from '../js/stats.js';
import { personalBests } from '../js/bests.js';
import { packSignature } from '../js/signature.js';
import { FACES, UPM } from '../js/views/sharefont.js';
import { glyph, layout, measure, fitSize, clip, textSvg, textD, arcTextSvg, capHeight } from '../js/views/sharetext.js';
import { FORMATS, STYLES, PALETTES, shareData, shareSvg, spreadBadges, placeNumbers, stripHeight } from '../js/views/shareart.js';
import { springAt, springEasing, inOutAt, EASE, playBuild } from '../js/sharefx.js';
import { pictureName, canSharePicture, sharePicture } from '../js/roundshare.js';
import { holesFromOsm, buildCourseGreens } from '../js/greens.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const finite = (s) => !/NaN|Infinity|undefined|null/.test(s);

// ---------- a course and rounds ----------
const O = { lat: -27.45, lon: 152.97 };
const at = (east, north) => ({ lat: O.lat + north / 111195, lon: O.lon + east / (111195 * Math.cos((O.lat * Math.PI) / 180)) });
const PARS = [4, 4, 3, 4, 5, 4, 3, 4, 4, 4, 4, 3, 4, 5, 4, 3, 4, 4];
const LEN = [362, 341, 148, 385, 471, 330, 162, 402, 356, 371, 344, 139, 395, 488, 352, 171, 318, 379];
const spot = (i) => (i < 9 ? { x: i * 70, y0: 0, dir: 1 } : { x: (17 - i) * 70 + 35, y0: -120, dir: -1 });
const COURSE = {
  id: 'c1', name: 'Test Golf Club',
  holes: PARS.map((par, i) => { const p = spot(i); return { n: i + 1, par, metres: LEN[i], tee: at(p.x, p.y0), green: at(p.x, p.y0 + p.dir * LEN[i]) }; }),
};
const NOMAP = { id: 'c2', name: 'Paper Course', holes: PARS.map((par, i) => ({ n: i + 1, par })) };
let sid = 0;
// scores: per hole [score, putts]; shots up the middle of each hole.
function makeRound(id, date, scores, { course = COURSE, n = scores.length, tee = 'White' } = {}) {
  const rh = {}, shots = [];
  let time = Date.parse(date);
  scores.slice(0, n).forEach(([score, putts], i) => {
    const h = i + 1, L = LEN[i], p = spot(i), k = score - putts;
    if (course === COURSE) {
      for (let j = 0; j < k; j++) {
        const y = j === 0 ? 0 : (L - 15) * (j / Math.max(1, k - 1)) ** 0.8;
        time += 240000;
        shots.push({ id: `${id}-${++sid}`, roundId: id, hole: h, seq: j + 1, ...at(p.x + (j % 2 ? 8 : -6), p.y0 + p.dir * y), time, club: j ? '8i' : 'Dr', source: 'manual', penalty: false });
      }
      rh[h] = { putts, chips: 0, bunker: 0, penalties: 0, fairway: PARS[i] >= 4 ? (i % 3 ? 'hit' : 'left') : null, score: null, greenPos: null, firstPutt: putts === 1 ? 2 : 6 };
    } else rh[h] = { putts, score };
  });
  const round = { id, courseId: course.id, date, status: 'done', tee: { name: tee }, holes: rh, ...(n < 18 ? { holeList: Array.from({ length: n }, (_, i) => i + 1) } : {}) };
  return { round, r: deriveRound(course, round, shots), course };
}
const TPS = [0, 1, 1, 1, -1, 1, 0, 1, 2, 2, 0, 2, 1, 1, 0, -1, 1, 1];
const SCORES = TPS.map((tp, i) => [PARS[i] + tp, tp < 0 ? 1 : 2]);
const SIG = packSignature([[[10, 120, 0], [60, 40, 20], [120, 140, 40], [200, 60, 60], [300, 130, 80], [420, 70, 100]]]);
const earlier = Array.from({ length: 4 }, (_, k) => makeRound(`e${k}`, `2026-0${k + 5}-10T22:00:00Z`, SCORES.map(([s, p]) => [s + 1, p])));
const today = makeRound('t1', '2026-12-20T21:42:00Z', SCORES);
const D = shareData({ ...today, sig: SIG, bests: personalBests(today, earlier) });

// Every picture: [look, format, theme].
const ALL = Object.keys(STYLES).flatMap((look) => Object.keys(FORMATS).flatMap((format) => Object.keys(PALETTES).map((theme) => [look, format, theme])));

// Ids a drawing defines, and the ones it points to.
const ids = (svg) => [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const refs = (svg) => [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
// Tags open and close in order (a small check that the SVG is well formed).
function balanced(svg) {
  const stack = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g)) {
    const [, close, name, , self] = m;
    if (self) continue;
    if (close) { if (stack.pop() !== name) return false; } else stack.push(name);
  }
  return stack.length === 0;
}

// ---------- the font ----------
test('font: both weights hold the characters the picture writes, as outlines', () => {
  assert.equal(UPM, 1000);
  for (const w of [600, 700]) {
    const F = FACES[w];
    assert.ok(F && F.cap > 600 && F.cap < 800, `cap height of ${w}`);
    for (const ch of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz·–—…’©°+−×/') assert.ok(glyph(ch, w), `${ch} in ${w}`);
    // Outlines are plain path data: an absolute start, then relative moves.
    for (const ch of 'AQ8&g') assert.match(glyph(ch, w).d, /^M-?\d+[ ,]?-?\d+[mlhvcqsaz\d\s.,-]*$/i);
  }
  // Accented letters come from their parts; ones the table lacks fall back to the plain letter.
  assert.ok(glyph('é', 700).d.length > glyph('e', 700).d.length);
  assert.ok(glyph('ő', 700));
  assert.equal(glyph('🏌', 700), null);
});

test('text: lines are laid out with kerning, measured, fitted and cut short', () => {
  const plainW = measure('A', { size: 100 }) + measure('V', { size: 100 });
  assert.ok(measure('AV', { size: 100 }) < plainW, 'AV is kerned');
  assert.ok(Math.abs(measure('85', { size: 200 }) - 2 * measure('85', { size: 100 })) < 0.01);
  assert.ok(measure('GOLF', { size: 40, spacing: 8 }) > measure('GOLF', { size: 40 }) + 23);
  assert.equal(layout('a🏌b').glyphs.length, 2);
  const long = 'The Royal Queensland Golf Club Championship Course';
  const cut = clip(long, 300, { size: 34 });
  assert.ok(cut.endsWith('…') && measure(cut, { size: 34 }) <= 300);
  assert.equal(clip('Keperra', 300, { size: 34 }), 'Keperra');
  const s = fitSize(long, 300, { size: 34, min: 10 });
  assert.ok(s < 34 && measure(long, { size: s }) <= 300.5);
  // One path per line, placed by its anchor.
  const a = textSvg('85', { x: 100, y: 200, size: 50, attrs: 'fill="#fff"' });
  assert.match(a, /^<path fill="#fff" transform="translate\(100 200\) scale\(0\.05\)" d="M/);
  const w = measure('85', { size: 50 });
  assert.match(textSvg('85', { x: 100, y: 0, size: 50, anchor: 'end' }), new RegExp(`translate\\(${Math.round((100 - w) * 10) / 10} 0\\)`));
  assert.equal(textSvg('', { size: 50 }), '');
  // The counter's outline is the line's own.
  assert.equal(/ d="([^"]+)"/.exec(textSvg('123', { size: 80 }))[1], textD('123', { size: 80 }));
  // Round a stamp: one path a letter.
  assert.equal((arcTextSvg('KEPERRA', { r: 30, size: 8 }).match(/<path/g) ?? []).length, 7);
  assert.ok(finite(arcTextSvg('ROUND COMPLETE', { r: 30, size: 8, at: 'bottom' })));
  assert.equal(capHeight(100), FACES[700].cap / 10);
});

// ---------- what the picture shows ----------
test('data: the round\'s numbers for the picture', () => {
  assert.equal(D.club, 'Test Golf Club');
  assert.equal(D.score, today.r.score);
  assert.equal(D.toPar, today.r.toPar);
  assert.equal(D.played, 18);
  assert.equal(D.n, 18);
  assert.equal(D.birdies, TPS.filter((t) => t < 0).length);
  assert.equal(D.putts, today.r.putts);
  assert.deepEqual(D.greens, [today.r.gir, today.r.girChances]);
  assert.match(D.day, /20 December 2026/);
  assert.equal(D.tee, 'White tees');
  assert.ok(D.best && D.best.title, 'a personal best');
  // No bests, no ribbon or gold stamp.
  const plain = shareData({ ...today, bests: [] });
  assert.equal(plain.best, null);
  assert.equal(plain.stampBest, false);
});

// ---------- the pictures ----------
test('pictures: every look, shape and theme is one self-contained, well-formed SVG', () => {
  for (const [look, format, theme] of ALL) {
    const name = `${look} ${format} ${theme}`;
    const pic = shareSvg(D, { look, format, theme, id: 'p' });
    assert.equal(pic.w, 1080, name);
    assert.equal(pic.h, format === 'story' ? 1920 : 1350, name);
    for (const part of ['svg', 'base', 'overlay']) {
      const s = pic[part];
      assert.match(s, new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${pic.h}" viewBox="0 0 1080 ${pic.h}">`), `${name} ${part}`);
      assert.ok(finite(s), `${name} ${part} has no NaN`);
      assert.ok(balanced(s), `${name} ${part} is well formed`);
      // Nothing to load: no text (so no fonts), no pictures, no links out, no styles.
      assert.doesNotMatch(s, /<text|<image|<foreignObject|@font-face|<style|href=|url\(['"]?http/, `${name} ${part} is self-contained`);
      // Every id once, and every reference to one that's there.
      const own = ids(s);
      assert.equal(new Set(own).size, own.length, `${name} ${part}: ids unique`);
      for (const r of refs(s)) assert.ok(own.includes(r), `${name} ${part}: #${r} is defined`);
    }
    // The whole picture is the base with the overlay on top.
    assert.ok(pic.svg.length >= pic.base.length + pic.overlay.length - 400, name);
    assert.ok(pic.svg.length < 600000, `${name} stays small (${pic.svg.length})`);
  }
});

test('pictures: two in the page at once share no ids', () => {
  const a = shareSvg(D, { look: 'card', id: 'a1' }), b = shareSvg(D, { look: 'card', id: 'b2' });
  const ia = new Set(ids(a.overlay)), ib = ids(b.overlay);
  assert.ok(ia.size > 2);
  for (const i of ib) assert.ok(!ia.has(i), i);
  assert.ok(ids(a.svg).every((i) => i.startsWith('a1')));
});

test('pictures: the parts that build in are in the overlay, and only there', () => {
  const course = shareSvg(D, { look: 'course', id: 'c' });
  const n = (s, k) => (s.match(new RegExp(`data-sx="${k}"`, 'g')) ?? []).length;
  assert.equal(n(course.overlay, 'hole'), 18);
  assert.equal(n(course.overlay, 'badge'), 18);
  assert.equal(n(course.overlay, 'cell'), 18);
  assert.equal(n(course.overlay, 'tot'), 2);
  assert.ok(n(course.overlay, 'dot') > 18 * 2);
  for (const k of ['count', 'topar', 'best', 'glint']) assert.equal(n(course.overlay, k), 1, k);
  for (const k of ['hole', 'cell', 'count', 'topar', 'best']) assert.equal(n(course.base, k), 0, `${k} not in the base`);
  // The count knows its number, size and place; each cell its score.
  assert.match(course.overlay, new RegExp(`data-sx="count" data-v="${D.score}" data-size="\\d+"`));
  const cells = [...course.overlay.matchAll(/data-sx="cell" data-i="\d+" data-score="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(cells.reduce((a, b) => a + b, 0), D.score);
  const card = shareSvg(D, { look: 'card', id: 'k' });
  for (const k of ['stamp', 'pencil', 'ripple', 'count', 'topar', 'best']) assert.equal(n(card.overlay, k), 1, k);
  assert.equal(n(card.base, 'stamp'), 0);
  // The signature is on the card (in the base), in the pencil's lead.
  assert.ok(card.base.length > shareSvg(shareData({ ...today, sig: null, bests: [] }), { look: 'card', id: 'k' }).base.length);
});

test('pictures: in a Story, what matters stays clear of Instagram\'s bars', () => {
  for (const look of Object.keys(STYLES)) {
    const pic = shareSvg(D, { look, format: 'story', id: 's' });
    const { top, bottom } = FORMATS.story;
    const y = Number(/data-sx="count"[^>]*data-y="([\d.]+)"/.exec(pic.overlay)[1]);
    const size = Number(/data-sx="count"[^>]*data-size="([\d.]+)"/.exec(pic.overlay)[1]);
    assert.ok(y - capHeight(size) >= top && y <= bottom, `${look}: the score at ${y}`);
    for (const m of pic.overlay.matchAll(/data-sx="cell"[^>]*data-cy="([\d.]+)"/g)) assert.ok(Number(m[1]) <= bottom, `${look}: a cell at ${m[1]}`);
  }
});

test('pictures: nine holes, a round cut short, one with no holes, a course with no map', () => {
  const nine = makeRound('n9', '2026-12-21T21:00:00Z', SCORES, { n: 9 });
  const D9 = shareData(nine);
  assert.equal(D9.n, 9);
  const p9 = shareSvg(D9, { look: 'course', format: 'post', id: 'n' });
  assert.equal((p9.overlay.match(/data-sx="cell"/g) ?? []).length, 9);
  assert.equal((p9.overlay.match(/data-sx="tot"/g) ?? []).length, 1);
  assert.equal(stripHeight(9) < stripHeight(18), true);
  // Fourteen holes of eighteen: the picture says so, and draws only those.
  const cut = makeRound('c14', '2026-12-22T21:00:00Z', SCORES.slice(0, 14).concat([[0, 0], [0, 0], [0, 0], [0, 0]]).slice(0, 18), {});
  cut.round.holes = Object.fromEntries(Object.entries(cut.round.holes).filter(([h]) => Number(h) <= 14));
  const Dc = shareData({ ...cut, r: deriveRound(COURSE, cut.round, []) });
  assert.equal(Dc.played, 14);
  assert.ok(finite(shareSvg(Dc, { look: 'card', id: 'q' }).svg));
  // No holes finished: a dash for the score, nothing counts up.
  const none = { round: { id: 'z', courseId: 'c1', date: '2026-12-23T21:00:00Z', status: 'done', holes: {} }, course: COURSE };
  const D0 = shareData({ ...none, r: deriveRound(COURSE, none.round, []) });
  for (const look of Object.keys(STYLES)) {
    const p = shareSvg(D0, { look, id: 'z' });
    assert.ok(finite(p.svg) && balanced(p.svg));
    assert.doesNotMatch(p.overlay, /data-sx="count"/);
  }
  // A course with no map: the holes round a loop, with no OpenStreetMap credit needed.
  const paper = makeRound('pp', '2026-12-24T21:00:00Z', SCORES, { course: NOMAP });
  const Dp = shareData(paper);
  const pp = shareSvg(Dp, { look: 'course', id: 'l' });
  assert.ok(finite(pp.svg) && balanced(pp.svg));
  assert.equal((pp.overlay.match(/data-sx="badge"/g) ?? []).length, 18);
});

test('pictures: a long club name is cut short to fit', () => {
  const long = shareData({ ...today, course: { ...COURSE, name: 'The Grand Old Royal Queensland Championship Golf and Country Club' } });
  for (const [look, format] of [['course', 'story'], ['card', 'post']]) {
    const p = shareSvg(long, { look, format, id: 'g' });
    assert.ok(finite(p.svg) && balanced(p.svg));
  }
});

// ---------- placing labels ----------
test('labels: hole numbers keep off the round, the scores and each other, inside the frame', () => {
  const frame = { x: 0, y: 0, w: 400, h: 300 };
  // Three tees in a cluster, a line of play running past them, a score beside.
  const items = [[100, 100], [112, 104], [106, 112]].map((tee) => ({ tee, dir: [1, 0], w: 20, h: 16, back: 20 }));
  const avoid = { segs: [[[60, 100], [300, 100], 6]], dots: [[[80, 130], 22]] };
  const spots = placeNumbers(items, avoid, frame);
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) assert.ok(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]) >= 16, `numbers ${i} and ${j} apart`);
  for (const [x, y] of spots) {
    assert.ok(Math.abs(y - 100) > 10, 'off the line');
    assert.ok(x >= 10 && x <= 390 && y >= 8 && y <= 292, 'inside the frame');
  }
  // One at the frame's edge is pulled in.
  const [edge] = placeNumbers([{ tee: [2, 150], dir: [1, 0], w: 20, h: 16, back: 20 }], { segs: [], dots: [] }, frame);
  assert.ok(edge[0] >= 10);
  // Scores on close greens pushed apart.
  const b = spreadBadges([{ at: [200, 150] }, { at: [205, 152] }], 19, frame);
  assert.ok(Math.hypot(b[0][0] - b[1][0], b[0][1] - b[1][1]) >= 38);
});

test('labels: on a real course (Keperra), no two hole numbers overlap', async () => {
  const osm = JSON.parse(read('./fixtures/keperra-osm.json'));
  const course = { id: 'kep', name: 'Keperra Golf Club', centre: { lat: -27.4066, lon: 152.9487 }, source: 'osm',
    holes: holesFromOsm(osm).map((h) => ({ n: h.n, par: h.par, tee: h.tee, green: h.green ? { ...h.green, estimated: true, fromHoleLine: true } : null })) };
  await buildCourseGreens(course, { osmData: osm, fetchFn: async () => { throw new Error('offline'); } });
  course.holes = course.holes.slice(0, 18);
  const holes = Object.fromEntries(course.holes.map((h) => [h.n, { score: h.par + 1, putts: 2 }]));
  const round = { id: 'k1', courseId: 'kep', date: '2026-12-20T21:00:00Z', status: 'done', holes };
  const Dk = shareData({ round, course, r: deriveRound(course, round, []) });
  for (const format of Object.keys(FORMATS)) {
    const pic = shareSvg(Dk, { look: 'course', format, id: 'k' });
    assert.ok(finite(pic.svg) && balanced(pic.svg));
    assert.match(pic.svg, /fill-rule="evenodd"/, 'its woods are drawn');
    // The numbers: halo-stroked paths in the course group; their boxes don't overlap.
    const base = pic.base.slice(pic.base.indexOf('data-sx="course"'));
    const boxes = [...base.matchAll(/<path fill="[^"]+" stroke="[^"]+" stroke-width="[\d.]+" stroke-linejoin="round" paint-order="stroke" transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)" d="([^"]+)"/g)]
      .map((m) => ({ x: Number(m[1]), y: Number(m[2]), w: (m[4].match(/M/g).length > 1 ? 2 : 1) * 480 * Number(m[3]), h: 700 * Number(m[3]) }));
    assert.equal(boxes.length, 18, `${format}: 18 numbers`);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      const apart = A.x + A.w <= B.x || B.x + B.w <= A.x || A.y <= B.y - B.h || B.y <= A.y - A.h;
      assert.ok(apart, `${format}: numbers ${i + 1} and ${j + 1} overlap`);
    }
  }
});

// ---------- the build ----------
// A tiny stand-in for the page's SVG: elements with attributes, children,
// dataset, and [data-sx="…"] lookups (all the build uses).
function parseSvg(src) {
  const root = { tag: '#root', attrs: new Map(), children: [] };
  const stack = [root];
  for (const m of src.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g)) {
    const [, close, tag, attrs, self] = m;
    if (close) { stack.pop(); continue; }
    const el = makeEl(tag, [...attrs.matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
    stack.at(-1).children.push(el);
    if (!self) stack.push(el);
  }
  return wrap(root);
}
function makeEl(tag, list) {
  return { tag, attrs: new Map(list), children: [] };
}
function wrap(node) {
  const all = (n, out = []) => { for (const c of n.children) { out.push(c); all(c, out); } return out; };
  const matches = (n, sel) => [...sel.matchAll(/\[([\w-]+)="([^"]*)"\]/g)].every(([, k, v]) => n.attrs.get(k) === v);
  const api = (n) => (n.api ??= {
    get dataset() { return new Proxy({}, { get: (_, k) => n.attrs.get(`data-${String(k).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`) }); },
    getAttribute: (k) => (n.attrs.has(k) ? n.attrs.get(k) : null),
    setAttribute: (k, v) => { n.attrs.set(k, String(v)); },
    removeAttribute: (k) => { n.attrs.delete(k); },
    querySelector: (sel) => { const f = all(n).find((c) => matches(c, sel)); return f ? api(f) : null; },
    querySelectorAll: (sel) => all(n).filter((c) => matches(c, sel)).map(api),
  });
  const out = api(node);
  out.serialize = () => all(node).map((c) => `${c.tag}${[...c.attrs].map(([k, v]) => ` ${k}=${v}`).join('')}`).join('\n');
  return out;
}

test('build: springs and easings', () => {
  assert.equal(springAt(0), 0);
  assert.ok(springAt(2000) > 0.999 && springAt(2000) < 1.001);
  assert.ok(Math.max(...Array.from({ length: 100 }, (_, i) => springAt(i * 10))) > 1.05, 'it overshoots');
  for (const y of [0, 0.1, 0.3, 0.5, 0.7, 0.95, 1]) assert.ok(Math.abs(EASE.inOut(inOutAt(y)) - y) < 1e-9, `inOutAt(${y})`);
  const e = springEasing({ f: 1.5, z: 0.6 });
  assert.ok(e.duration > 300 && e.duration < 3000);
  assert.match(e.easing, /^(linear\(0, [\d., ]+, 1\)|cubic-bezier\()/);
});

test('build: the Course build starts with its parts hidden, brings them in, and leaves the picture exactly as drawn', async () => {
  globalThis.requestAnimationFrame ??= (f) => setTimeout(() => f(performance.now()), 16);
  globalThis.cancelAnimationFrame ??= (h) => clearTimeout(h);
  const pic = shareSvg(D, { look: 'course', id: 'b' });
  const svg = parseSvg(pic.overlay);
  const before = svg.serialize();
  let impact = 0;
  const b = playBuild(svg, 'course', { onImpact: () => { impact++; } });
  // The first frame is set at once: lines hidden, scores not landed, the count at 0.
  const line = svg.querySelector('[data-sx="line"]');
  assert.equal(line.getAttribute('opacity'), '0');
  assert.match(svg.querySelector('[data-sx="badge"]').getAttribute('transform'), /scale\(0\.001\)/);
  assert.equal(svg.querySelector('[data-sx="cell"]').getAttribute('opacity'), '0');
  const count = svg.querySelector('[data-sx="count"]');
  assert.equal(count.getAttribute('d'), textD('0', { size: Number(count.dataset.size), spacing: Number(count.dataset.spacing) }));
  assert.equal(svg.querySelector('[data-sx="topar"]').getAttribute('opacity'), '0');
  // Part way: the first holes are drawn and counted.
  b.at(900);
  assert.equal(line.getAttribute('opacity'), null);
  assert.notEqual(count.getAttribute('d'), textD('0', { size: Number(count.dataset.size), spacing: Number(count.dataset.spacing) }));
  assert.ok(b.end > 1800 && b.end < 4500, `it takes ${b.end} ms`);
  // Skipped: everything back as drawn, ready to be swapped for the file.
  b.skip();
  await b.done;
  assert.equal(svg.serialize(), before);
  assert.equal(b.playing, false);
  assert.equal(impact, 0, 'a skip doesn\'t buzz');
});

test('build: the Card build brings the pencil and the stamp in, with a beat as it lands', async () => {
  const pic = shareSvg(D, { look: 'card', id: 'b' });
  const svg = parseSvg(pic.overlay);
  const before = svg.serialize();
  let impact = 0;
  const b = playBuild(svg, 'card', { onImpact: () => { impact++; } });
  const stamp = svg.querySelector('[data-sx="stamp"]'), pencil = svg.querySelector('[data-sx="pencil"]');
  assert.equal(stamp.getAttribute('opacity'), '0');
  assert.equal(pencil.getAttribute('opacity'), '0');
  b.at(1000);
  assert.ok(Number(/scale\(([\d.]+)\)/.exec(stamp.getAttribute('transform'))[1]) > 1.2, 'still coming down');
  await b.done;
  assert.equal(impact, 1);
  assert.equal(svg.serialize(), before);
});

// ---------- the file ----------
test('file: named after the course and the day', () => {
  assert.equal(pictureName('Keperra Golf Club', '2026-12-20T21:42:00.000Z', 'jpg'), 'Keperra-Golf-Club-2026-12-20.jpg');
  assert.equal(pictureName('Café de Golf', '2026-01-02'), 'Cafe-de-Golf-2026-01-02.png');
  assert.equal(pictureName('', 'bad'), 'Round.png');
  assert.equal(pictureName('!!!', null, 'jpg'), 'Round.jpg');
  assert.ok(pictureName('x'.repeat(90), '2026-12-20').length <= 40 + 15);
});

test('file: shared through the share sheet, or saved where there is none', async () => {
  assert.equal(canSharePicture({}), false);
  const saved = globalThis.navigator;
  const calls = [];
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { canShare: () => true, share: async (d) => { calls.push(d); } } });
    assert.equal(await sharePicture({ name: 'a.jpg' }), 'shared');
    assert.deepEqual(Object.keys(calls[0]), ['files'], 'the file only, no title or text');
    for (const [name, want] of [['AbortError', 'cancelled'], ['NotAllowedError', 'again'], ['TypeError', 'failed']]) {
      globalThis.navigator.share = async () => { const e = new Error(name); e.name = name; throw e; };
      assert.equal(await sharePicture({ name: 'a.jpg' }), want);
    }
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: saved });
  }
});

// ---------- wiring and styles ----------
test('wiring: the buttons, the sheet, offline files and versions', () => {
  const card = read('../js/views/card.js'), finish = read('../js/views/finish.js'), sheet = read('../js/views/sharesheet.js');
  // On a finished round's scorecard (not one in play), and on its finish.
  assert.match(card, /\$\{active \? '' : `<button class="cd-share" type="button" data-a="share"/);
  assert.match(card, /import\('\.\/sharesheet\.js'\)/);
  assert.match(finish, /class="fin-share" type="button" data-a="share"/);
  assert.match(finish, /data-a="share">\$\{ICON\.up\}Share a picture/);
  assert.match(finish, /import\('\.\/sharesheet\.js'\)\.then\(\(m\) => m\.openShareSheet\(roundId\)\)/);
  // The sheet shares the very file it made, and remembers the choices.
  assert.match(sheet, /sharePicture\(e\.file\)/);
  assert.match(sheet, /type: 'image\/jpeg', quality: 0\.95/);
  for (const k of ['shareLook', 'shareFormat', 'shareTheme']) assert.match(sheet, new RegExp(`'${k}'`));
  // Only transport.js talks Bluetooth.
  for (const f of ['../js/views/sharesheet.js', '../js/views/shareart.js', '../js/roundshare.js', '../js/sharefx.js']) assert.doesNotMatch(read(f), /navigator\.bluetooth/);
  // Offline, and versions that match.
  const sw = read('../sw.js'), config = read('../js/config.js');
  for (const f of ['./js/roundshare.js', './js/sharefx.js', './js/views/sharesheet.js', './js/views/shareart.js', './js/views/sharetext.js', './js/views/sharefont.js']) assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  assert.equal(sw.match(/VERSION = 'v([\d.]+)'/)[1], config.match(/APP_VERSION = '([\d.]+)'/)[1]);
  // The font's licence travels with it.
  assert.match(read('../js/views/sharefont.js'), /SIL Open Font License/);
});

test('styles: the share sheet\'s classes are its own, not ones other pages style bare', () => {
  const css = read('../css/app.css');
  const start = css.indexOf('---------- share a round as a picture (0.30.0)');
  assert.ok(start > 0);
  const block = css.slice(start), before = css.slice(0, start);
  assert.ok(block.length > 3000);
  const src = read('../js/views/sharesheet.js');
  const used = new Set();
  for (const m of src.matchAll(/class="([^"]*)"/g)) for (const t of m[1].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^[a-z][\w-]*[a-z0-9]$/.test(t)) used.add(t);
  assert.ok(used.size > 15);
  for (const t of used) {
    if (t.includes('-')) assert.match(t, /^shr-/, `.${t} has the sheet's prefix`);
    else assert.match(block, new RegExp(`\\.shr-[\\w-]+(\\.[\\w-]+)*\\.${t}\\b`), `.${t} is styled only as a modifier`);
    assert.doesNotMatch(before, new RegExp(`(^|[},]\\s*)\\.${t}(?![\\w.-])`, 'm'), `.${t} is styled bare elsewhere`);
  }
  for (const k of block.matchAll(/@keyframes ([\w-]+)/g)) assert.match(k[1], /^shr-/);
  for (const bare of ['cp-[\\w-]+', 'tr-[\\w-]+', 'fc-[\\w-]+', 'fin-[\\w-]+', 'shaft', 'blade', 'map', 'flag', 'pt', 'ring', 'tile', 'meter', 'cup', 'dot', 'ic', 'hb', 'note', 'hd']) {
    assert.doesNotMatch(block, new RegExp(`(^|[},]\\s*)\\.${bare}\\s*[{,:]`, 'm'), `.${bare} reused`);
  }
});
