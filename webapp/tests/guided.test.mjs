// Guided scroll and the lighter scenes (0.28.0): paced moments, the stage
// holding still through a jump, layers cropped to their bands, and the CSS
// that stops a flick at each section.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { paceStep, holdStage, mountScrollFx, span, mix, clamp, ease, park } from '../js/scrollfx.js';
import { SCENES, moment, mvBand, AH } from '../js/views/statsart.js';
import { HOME_SCENES } from '../js/views/homeart.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('guided: a paced moment takes at least its time, and unwinds twice as fast', () => {
  // The page arrived in one go (its target jumped to 1): it still takes the moment's time.
  let v = 0, t = 0;
  while (v < 1) { v = paceStep(v, 1, 16, 1000); t += 16; }
  assert.ok(t >= 1000 && t < 1032, `took ${t} ms`);
  // It follows a target that moves slower than its pace, and never passes it.
  near(paceStep(0.5, 0.52, 16, 1000), 0.516);
  assert.equal(paceStep(0.5, 0.505, 16, 1000), 0.505);
  // Scrolled back up past it, it unwinds twice as fast.
  near(paceStep(1, 0, 16, 1000), 1 - 0.032);
  // Nothing to pace from, or no pace: the target as it is.
  assert.equal(paceStep(null, 0.7, 16, 1000), 0.7);
  assert.equal(paceStep(0.2, 0.7, 16, 0), 0.7);
});

test('guided: the stage holds still only for a jump, not a flick', () => {
  // A flick (a few screens a second) doesn't; a jump (a tap on the status bar, the category bar) does…
  assert.equal(holdStage(false, 6), false);
  assert.equal(holdStage(false, 13), true);
  // …and it lets go only once the page has nearly stopped (no flutter in between).
  assert.equal(holdStage(true, 8), true);
  assert.equal(holdStage(true, 5), false);
});

test('guided: a moment is timed to finish as a flick stops at its section', () => {
  // Without pacing (Reduce Motion, tests) it's where the scroll puts it:
  // done a little before the stop, not started a third of a screen before.
  assert.equal(moment({ p: 0.05 - 0.06, stop: 0.05 }, 'k', -0.4, -0.06, 1000), 1);
  assert.equal(moment({ p: 0.05 - 0.4, stop: 0.05 }, 'k', -0.4, -0.06, 1000), 0);
  // With Safari's bars showing the stop comes earlier (a shorter screen), and so does the moment.
  assert.equal(moment({ p: -0.09, stop: -0.03 }, 'k', -0.4, -0.06, 1000), 1);
  // With pacing, the scroll's value goes through pace, with the moment's own key and time.
  const calls = [];
  const v = moment({ p: 0.2, stop: 0.05, pace: (k, f, ms) => { calls.push([k, f, ms]); return 0.25; } }, 'drive', -0.42, -0.06, 1300);
  assert.equal(v, 0.25);
  assert.deepEqual(calls, [['drive', 1, 1300]]);
});

test('guided: a band crops a moving layer to its strip of the board without moving its drawing', () => {
  const pct = (s, prop) => Number(s.match(new RegExp(`${prop}:(-?[\\d.]+)%`))[1]);
  const html = mvBand('l-x', 200, 622, '<svg></svg>');
  const [outer, inner] = [...html.matchAll(/style="([^"]+)"/g)].map((m) => m[1]);
  // The band: board units 200 to 622 (of 844).
  near(pct(outer, 'top'), (200 / AH) * 100, 1e-3);
  near(pct(outer, 'height'), (422 / AH) * 100, 1e-3);
  // Inside, the whole board sits where it always did: its top at the board's top…
  near(200 + (pct(inner, 'top') / 100) * 422, 0, 0.01);
  near((pct(inner, 'height') / 100) * 422, AH, 0.01);
  // …and the band turns and scales about the board's middle, as a whole-board layer does.
  const [, ox, oy] = outer.match(/transform-origin:(-?[\d.]+)% (-?[\d.]+)%/).map(Number);
  assert.equal(ox, 50);
  near(200 + (oy / 100) * 422, AH / 2, 0.01);
  // Or about a point of its own (the tee shot's zoom), in board units.
  const zoom = mvBand('l-y', 100, 500, '', [404, 440]).match(/transform-origin:(-?[\d.]+)% (-?[\d.]+)%/).map(Number);
  near((zoom[1] / 100) * 600, 404, 0.01);
  near(100 + (zoom[2] / 100) * 400, 440, 0.01);
});

// ---------- the scenes' moments, played at the stop ----------
function fakeEl(data = {}) {
  const el = {
    style: {}, dataset: { o: '0.3', ...data }, attrs: {}, classes: new Set(),
    classList: { toggle: (c, on) => (on ? el.classes.add(c) : el.classes.delete(c)), add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c) },
    setAttribute: (k, v) => { el.attrs[k] = v; },
    querySelector: (sel) => (el.kids[sel] ??= fakeEl()),
    querySelectorAll: (sel) => (el.lists[sel] ??= [fakeEl(), fakeEl(), fakeEl()]),
    getTotalLength: () => 100,
    getPointAtLength: (d) => ({ x: d, y: 0 }),
    kids: {}, lists: {},
  };
  return el;
}
const fx = {
  put: (el, prop, v) => { el.style[prop] = v; },
  putVar: (el, name, v) => { el.style[name] = v; },
  mix, span, clamp, ease,
  draw: (path, f) => { if (path) path.style.strokeDashoffset = String(100 * (1 - clamp(f))); },
  attr: (el, name, v) => el?.setAttribute(name, v),
  point: () => ({ x: 0, y: 0 }),
  follow: () => null,
  parkT: (p, rate) => `translate3d(0, ${(-park(p, rate) * 812).toFixed(1)}px, 0)`,
  boardY: (f) => `${(f * 812).toFixed(1)}px`,
};
// A scene played for ms at one spot on the page (16 ms frames), as the engine
// paces it (the paced values live with the scene, so a second call carries on).
function play(scene, el, p, ms, stop = 0.05) {
  const m = (el.paced ??= new Map()), dt = 16;
  const pace = (k, target, dur) => { const v = paceStep(m.has(k) ? m.get(k) : 0, target, dt, dur); m.set(k, v); return v; };
  for (let t = 0; t < ms; t += dt) scene.update(el, fx, { p, stop, q: 0.4, scroll: p + 1, intro: 1, since: 5000, arrive: 1, leave: 0, lite: false, mark: () => p, pace });
  return el;
}
const clubsEl = () => {
  const el = fakeEl();
  el.lists['.club'] = [0, 1, 2].map((r) => fakeEl({ r: String(r), a: String(-30 + r * 30) }));
  return el;
};

test('guided: arriving in one go, each Stats moment still plays out, and is done soon after the stop', () => {
  // A flick that lands right on the section: a fifth of a second in, the moment is under way…
  const early = {
    tee: play(SCENES.tee, fakeEl(), 0.05, 200),
    approach: play(SCENES.approach, fakeEl(), 0.05, 200),
    short: play(SCENES.short, fakeEl(), 0.05, 200),
    putting: play(SCENES.putting, fakeEl(), 0.05, 200),
    clubs: play(SCENES.clubs, clubsEl(), 0.05, 200),
  };
  assert.equal(early.tee.kids['.tr-land'].style.opacity, '0.000');
  assert.ok(!early.approach.lists['.ap-land'][0].classes.has('in'));
  assert.notEqual(early.short.kids['.sp-roll'].style.strokeDashoffset, '0');
  assert.ok(!early.putting.kids['.pt-drop'].classes.has('in'));
  assert.notEqual(early.clubs.lists['.club'][0].style.transform, 'rotate(-30deg)');
  // …and two and a half seconds in, it's done: the drive's distance shows, all three
  // approaches are down, the bunker shot has rolled out, the putt has dropped, the bag is open.
  const done = {
    tee: play(SCENES.tee, fakeEl(), 0.05, 2500),
    approach: play(SCENES.approach, fakeEl(), 0.05, 2500),
    short: play(SCENES.short, fakeEl(), 0.05, 2500),
    putting: play(SCENES.putting, fakeEl(), 0.05, 2500),
    clubs: play(SCENES.clubs, clubsEl(), 0.05, 2500),
  };
  assert.equal(done.tee.kids['.tr-land'].style.opacity, '1.000');
  for (const land of done.approach.lists['.ap-land']) assert.ok(land.classes.has('in'));
  assert.equal(done.short.kids['.sp-roll'].style.strokeDashoffset, '0');
  assert.ok(done.putting.kids['.pt-drop'].classes.has('in'));
  assert.deepEqual(done.clubs.lists['.club'].map((c) => c.style.transform), ['rotate(-30deg)', 'rotate(0deg)', 'rotate(30deg)']);
});

test('guided: arriving in one go, each Home moment still plays out, and is done soon after the stop', () => {
  // The honour board's names go up one at a time, then the star.
  const board = play(HOME_SCENES.scoring, fakeEl(), 0.05, 300);
  assert.ok(Number(board.lists['.hb-row'][2].style.opacity) < 1);
  assert.ok(!board.kids['.hb-star'].classes.has('in'));
  play(HOME_SCENES.scoring, board, 0.05, 1200);
  for (const r of board.lists['.hb-row']) assert.equal(r.style.opacity, '1.000');
  assert.ok(board.kids['.hb-star'].classes.has('in'));
  // The yardage book waits a moment on your best hole, then turns to your worst.
  const book = play(HOME_SCENES.holes, fakeEl(), 0.05, 500);
  assert.match(book.kids['.yb-top'].style.transform, /rotateX\(0(\.0)?deg\)/);
  play(HOME_SCENES.holes, book, 0.05, 1300);
  assert.match(book.kids['.yb-top'].style.transform, /rotateX\(178(\.0)?deg\)/);
  // The putt rolls in and drops.
  const cup = play(HOME_SCENES.highlights, fakeEl(), 0.05, 400);
  assert.ok(!cup.kids['.cu-sparks'].classes.has('in'));
  play(HOME_SCENES.highlights, cup, 0.05, 1500);
  assert.ok(cup.kids['.cu-sparks'].classes.has('in'));
});

// ---------- the engine: a jump holds the stage, then fades to where it lands ----------
function fakeNode(cls = '', data = {}) {
  const n = {
    className: cls, dataset: data, style: {}, box: null, kids: [],
    classList: {
      contains: (c) => n.className.split(/\s+/).includes(c),
      add: (c) => { if (!n.classList.contains(c)) n.className = `${n.className} ${c}`.trim(); },
      remove: (c) => { n.className = n.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      toggle: (c, on) => { const v = on ?? !n.classList.contains(c); if (v) n.classList.add(c); else n.classList.remove(c); return v; },
    },
    getBoundingClientRect: () => ({ top: (n.box?.top ?? 0) - globalThis.scrollY, height: n.box?.h ?? 0, left: 0, width: 375 }),
    matches: () => false,
    animate: () => ({}),
    clientHeight: 800,
    querySelector: (sel) => n.querySelectorAll(sel)[0] ?? null,
    querySelectorAll: (sel) => {
      const all = (x) => x.kids.flatMap((k) => [k, ...all(k)]);
      const scene = sel.match(/^\[data-scene="(\w+)"\]$/), grp = sel === '[data-grp]', cl = sel.match(/^\.([\w-]+)$/);
      return all(n).filter((k) => (scene ? k.dataset.scene === scene[1] : grp ? 'grp' in k.dataset : cl ? k.classList.contains(cl[1]) : false));
    },
  };
  return n;
}

test('guided: a jump across the page holds the stage, then fades from where it was to where it lands', () => {
  const keys = ['innerHeight', 'scrollY', 'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener', 'document', 'Element'];
  const saved = Object.fromEntries(keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const queue = [];
  const html = fakeNode();
  for (const [k, v] of Object.entries({
    innerHeight: 800, scrollY: 0,
    requestAnimationFrame: (f) => { queue.push(f); return queue.length; }, cancelAnimationFrame: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
    document: { addEventListener() {}, removeEventListener() {}, hidden: false, documentElement: html },
    Element: class { animate() { return {}; } },
  })) Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true });
  let fx = null;
  try {
    const root = fakeNode(), stage = fakeNode('fx-stage'), page = fakeNode('pg');
    const ids = ['a', 'b', 'c', 'd'];
    stage.kids = ids.map((id) => fakeNode('scn', { scene: id }));
    page.kids = ids.map((id, i) => Object.assign(fakeNode('grp', { grp: id }), { box: { top: i * 1600, h: 1600 } }));
    root.kids = [stage, page];
    const seen = new Map(ids.map((id) => [id, []]));
    const scenes = Object.fromEntries(ids.map((id) => [id, { update(el, k, info) { seen.get(id).push(info.pace('m', 1, 1000)); } }]));
    fx = mountScrollFx(root, { page: '.pg', scenes, head: null, nav: null, guided: true });
    assert.ok(html.classList.contains('fx-guided'), 'the page snaps');
    const [sa, sb, sc] = stage.kids;
    let t = performance.now();
    const step = () => { t += 16; const f = queue.shift(); assert.ok(f, 'a frame was asked for'); f(t); };
    step();
    assert.equal(sa.style.visibility, 'visible');
    // Jump from the top to the third section in one go (a tap on the category bar).
    globalThis.scrollY = 4000;
    const passed = [];
    for (let i = 0; i < 40 && sc.style.visibility !== 'visible'; i++) { step(); passed.push(sb.style.visibility); }
    // The section in between was never woken.
    assert.ok(!passed.includes('visible'), 'the scene passed over stays asleep');
    // Where it landed fades in over the one the stage held, which stays beneath till it's covered.
    assert.equal(sc.style.visibility, 'visible');
    assert.ok(Number(sc.style.opacity) < 1);
    assert.equal(sc.style.zIndex, '1');
    assert.equal(sa.style.visibility, 'visible');
    assert.equal(sa.style.zIndex, '0');
    // The moment there starts from the beginning, at its own pace.
    near(seen.get('c')[0], 0.016, 1e-6);
    for (let i = 0; i < 40; i++) step();
    assert.equal(sc.style.opacity, '1.000');
    assert.equal(sc.style.zIndex, '');
    assert.equal(sa.style.visibility, 'hidden');
    // An ordinary scroll moves the stage as before, with no hold.
    globalThis.scrollY = 4300;
    fx.refresh();
    step();
    assert.equal(sc.style.visibility, 'visible');
    fx.destroy();
    fx = null;
    assert.ok(!html.classList.contains('fx-guided'), 'other pages scroll freely');
  } finally {
    fx?.destroy();
    for (const k of keys) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; }
  }
});

test('guided: Home and Stats stop a flick at each section, a third of the way down the screen', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(css, /html\.fx-guided \{ scroll-snap-type: y proximity; \}/);
  assert.match(css, /\.fx-guided :is\(\.home-page, \.stats-page\) \.grp\[data-grp\] \{ scroll-snap-align: start; scroll-snap-stop: always; \}/);
  // The same place a jump from the category bar lands.
  const margin = css.match(/\.fx :is\(\.home-page, \.stats-page\) \.grp\[data-grp\] \{ scroll-margin-top: ([^;]+); \}/)[1];
  assert.equal(margin, css.match(/\.fx \.grp-anchor \{ scroll-margin-top: ([^;]+); \}/)[1]);
  for (const f of ['homefx.js', 'statsfx.js']) {
    assert.match(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), /guided: true, band: true/);
  }
});
