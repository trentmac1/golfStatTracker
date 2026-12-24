// The Rounds pages' scene (views/roundsart.js), the pages themselves load
// without a browser, and the service worker keeps their files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { span, mix, clamp, ease } from '../js/scrollfx.js';
import { roundsStageHtml, roundsSceneHtml, setSeason, bloom, limb, ROUNDS_SCENES } from '../js/views/roundsart.js';
import { SEASONS } from '../js/roundlist.js';
import { roundsView } from '../js/views/rounds.js';
import { pastRoundView } from '../js/views/pastround.js';
import { mountRoundsFx, snapshot, ghosts, flip } from '../js/roundsfx.js';

test('rounds scene: one stage holds every season, ready to cross-fade', () => {
  const html = roundsStageHtml('winter');
  assert.match(html, /data-scene="rounds"/);
  assert.match(html, /data-season="winter"/);
  // The blossom is closed until the page has opened.
  assert.match(html, /rs-closed/);
  for (const s of SEASONS) assert.match(html, new RegExp(`rs-sk ss ${s}`));
  for (const part of ['jt-leaf', 'jt-thin', 'jt-gold', 'jt-bloom', 'pn-leaf', 'pn-thin', 'pn-bloom', 'pn-pods', 'rs-petals', 'rs-bolt', 'rs-mist', 'rs-dry']) {
    assert.match(html, new RegExp(part), part);
  }
  // Ids are unique, and everything pointed at is there.
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 0);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of html.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id), `#${id} is defined`);
  // Every number drawn is a number.
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  // A season it doesn't know: summer.
  assert.match(roundsStageHtml('monsoon'), /data-season="summer"/);
  // Drawn from seeds, so the same scene every time.
  assert.equal(roundsSceneHtml(), roundsSceneHtml());
});

test('rounds scene: turning the season and opening the blossom', () => {
  const scn = { dataset: { season: 'summer' }, classes: new Set(['rs-closed']) };
  scn.classList = { remove: (c) => scn.classes.delete(c) };
  const stage = { querySelector: (sel) => (sel === '.rscn' ? scn : null) };
  assert.equal(setSeason(stage, 'winter'), true);
  assert.equal(scn.dataset.season, 'winter');
  assert.equal(setSeason(stage, 'winter'), false);
  assert.equal(setSeason(stage, 'monsoon'), false);
  assert.equal(scn.dataset.season, 'winter');
  assert.equal(setSeason(null, 'spring'), false);
  bloom(stage);
  assert.ok(!scn.classes.has('rs-closed'));
  bloom(null);
});

test('rounds scene: a limb is one closed outline, tapering to its tip', () => {
  const d = limb([0, 100], [20, 40], [80, 0], 12, 2);
  assert.match(d, /^M/);
  assert.match(d, /Z$/);
  assert.doesNotMatch(d, /NaN/);
  const nums = d.match(/-?\d+(\.\d+)?/g).map(Number);
  assert.ok(nums.every(Number.isFinite));
});

// A stand-in for the page, so the scene's update runs without a browser.
function fakeEl() {
  const el = { style: {}, kids: {}, querySelector: (sel) => (el.kids[sel] ??= fakeEl()), querySelectorAll: () => [] };
  return el;
}
const fx = { put: (el, prop, v) => { el.style[prop] = v; }, span, mix, clamp, ease };

test('rounds scene: the course and the tree drift up with the scroll, and keep still for Reduce Motion', () => {
  const { update, sinks } = ROUNDS_SCENES.rounds;
  assert.equal(sinks, false);
  const el = fakeEl();
  const tree = (info) => { update(el, fx, { p: 0, q: 0.5, intro: 1, since: 5000, arrive: 1, leave: 0, lite: false, mark: () => 0, ...info }); return el.kids['.l-tree'].style.transform; };
  assert.equal(tree({ scroll: 0 }), 'translate3d(0%, 0%, 0) scale(1.0000)');
  const half = tree({ scroll: 0.5 });
  assert.match(half, /translate3d\([\d.]+%, -[\d.]+%, 0\)/);
  // Nearer moves more: the tree further than the course, the course than the hills.
  const rise = (sel) => Math.abs(Number(el.kids[sel].style.transform.match(/, (-?[\d.]+)%, 0\)/)[1]));
  assert.ok(rise('.l-tree') > rise('.l-mid') && rise('.l-mid') > rise('.l-back'));
  assert.equal(tree({ scroll: 1.3 }), 'translate3d(5%, -12%, 0) scale(1.1000)');
  assert.equal(tree({ scroll: 4 }), 'translate3d(5%, -12%, 0) scale(1.1000)');
  assert.equal(tree({ scroll: 0.8, still: true }), 'translate3d(0%, 0%, 0) scale(1.0000)');
  for (const scroll of [-1, 0, 0.3, 2]) tree({ scroll, lite: true });
});

test('rounds: the pages load without a browser, and the service worker keeps their files', () => {
  for (const f of [roundsView, pastRoundView, mountRoundsFx, snapshot, ghosts, flip]) assert.equal(typeof f, 'function');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/roundlist.js', './js/roundsfx.js', './js/views/rounds.js', './js/views/roundsart.js', './js/views/pastround.js']) {
    assert.ok(sw.includes(`'${f}'`), `${f} is cached`);
  }
});
