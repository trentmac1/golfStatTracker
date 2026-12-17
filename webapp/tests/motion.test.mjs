import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transitionFor, genieShape } from '../js/motion.js';

test('motion: tabs slide the way the tab moved, a round opens its card with the genie', () => {
  assert.equal(transitionFor(null, '#/', null, 'home'), null);
  assert.equal(transitionFor('#/', '#/stats', 'home', 'stats'), 'left');
  assert.equal(transitionFor('#/settings', '#/rounds', 'settings', 'rounds'), 'right');
  assert.equal(transitionFor('#/round/a/hole/7', '#/round/a/card', null, 'rounds'), 'genie');
  assert.equal(transitionFor('#/round/a/hole/7', '#/round/b/card', null, 'rounds'), 'fade');
  assert.equal(transitionFor('#/rounds', '#/round/a/card', 'rounds', 'rounds'), 'fade');
});

test('motion: holes slide the way you moved; a tapped hole takes the screen in with a reverse genie', () => {
  assert.equal(transitionFor('#/round/a/hole/3', '#/round/a/hole/4', null, null), 'left');
  assert.equal(transitionFor('#/round/a/hole/4', '#/round/a/hole/3', null, null), 'right');
  // Back nine first: hole 18 to hole 1 is the next hole.
  assert.equal(transitionFor('#/round/a/hole/18', '#/round/a/hole/1', null, null, 1), 'left');
  assert.equal(transitionFor('#/round/a/review/2?home=x', '#/round/a/review/1?home=x', null, null, -1), 'right');
  assert.equal(transitionFor('#/round/a/card', '#/round/a/hole/1', 'rounds', null), 'ungenie');
  assert.equal(transitionFor('#/round/a/card', '#/round/a/review/5', 'rounds', null), 'ungenie');
  assert.equal(transitionFor('#/', '#/round/a/review/5?home=home-holes', 'home', null), 'ungenie');
  assert.equal(transitionFor('#/', '#/round/a/hole/5', 'home', null), 'fade');
  assert.equal(transitionFor('#/round/a/review/5', '#/round/a/hole/5', null, null), 'fade');
});

test('motion: genie starts inside the button and ends as the whole screen', () => {
  const pts = (s) => s.slice(8, -1).split(', ').map((p) => p.split(' ').map(parseFloat));
  const start = pts(genieShape(0, 375, 800, 100, 760, 120));
  for (const [x, y] of start) {
    assert.ok(x >= 100 - 60 - 0.5 && x <= 100 + 60 + 0.5, `x ${x}`);
    assert.ok(Math.abs(y - 760) < 0.5, `y ${y}`);
  }
  const end = pts(genieShape(1, 375, 800, 100, 760, 120));
  const xs = end.map((p) => p[0]), ys = end.map((p) => p[1]);
  assert.equal(Math.min(...xs), 0); assert.equal(Math.max(...xs), 375);
  assert.equal(Math.min(...ys), 0); assert.equal(Math.max(...ys), 800);
});

test('motion: the service worker caches motion.js', () => {
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'\.\/js\/motion\.js'/);
});
