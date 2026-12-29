// Scorecard motion (0.24.0): what the shared scroll engine (scrollfx.js)
// moves on a round's own page (views/card.js). The page floats over the
// round's day and then the course from above (views/cardart.js). The course
// name rises letter by letter; the score counts up as its bar for each hole
// grows from par; the scorecard's scores are written in one after another and
// their circles and squares drawn round them; each hole tile traces its hole
// from the tee to the green; the stats count up. Reduce Motion: the finished
// page, no motion.

import { mountScrollFx, EASE_OUT } from './scrollfx.js';
import { reducedMotion } from './motion.js';

// Things that rise in as they come on screen.
const REVEAL = [
  '.cd-score', '.cd-game', '.cd-cond', '.cd-card', '.card-page .grp-hero', '.card-page .ht',
  '.card-page .cd-h', '.card-page .cmp-seg', '.card-page .tiles > .tile', '.card-page .cd-h3',
  '#roundStats > p', '.cd-notes', '.cd-actions > .btn',
].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.cd-score, .cd-game, .cd-cond, .cd-card, .card-page .tile, .cd-notes';
// Numbers that count up when they arrive.
const COUNT = '.cs-num, .cs-meta .cnt, .cs-mix b, .card-table .tot:not(.cg-t), .card-page .tile > b';

// Inside a block as it arrives.
function inner(el, delay, { d0, grow, OUT }) {
  // The score: each hole's bar grows out of the par line, in the order played.
  if (el.matches('.cd-score')) {
    el.querySelectorAll('.cs-wave b').forEach((b, j) => b.animate(
      [{ transform: 'scaleY(0)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 620, delay: d0 + 160 + j * 34, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.cs-side .tp'), 'translate3d(0, 8px, 0) scale(.6)', null, 0, 800);
    grow(el.querySelectorAll('.cs-mix > span'), 'translate3d(0, 10px, 0) scale(.88)', null, 70, 700);
  }
  // The game: the players come in one after another and their bars run out;
  // a match's holes light up along the strip.
  if (el.matches('.cd-game')) {
    grow(el.querySelectorAll('.cg-row'), 'translate3d(0, 12px, 0)', null, 90, 700);
    el.querySelectorAll('.cg-bar').forEach((b, j) => b.animate(
      [{ transform: 'scaleX(0)' }, { transform: 'none' }],
      { duration: 900, delay: d0 + 260 + j * 90, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.cg-score'), 'scale(.7)', null, 0, 800);
    el.querySelectorAll('.cg-m').forEach((m, j) => m.animate(
      [{ opacity: 0, transform: 'scaleY(.2)' }, { opacity: 1, transform: 'none' }],
      { duration: 400, delay: d0 + 300 + j * 30, easing: OUT, fill: 'backwards' },
    ));
  }
  // The scorecard: scores written in one by one, then ringed (the CSS, keyed
  // to each score's place); the rows below fade in after them.
  if (el.matches('.cd-card')) {
    el.classList.add('writing');
    el.querySelectorAll('tbody tr:not(.sc)').forEach((tr, j) => tr.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 700, delay: d0 + 200 + j * 90, easing: 'ease-out', fill: 'backwards' },
    ));
  }
  // A hole tile: its drawing wipes up from the tee to the green, then the score lands.
  if (el.matches('.ht')) {
    el.querySelectorAll('.ht-svg').forEach((s) => s.animate(
      [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
      { duration: 1100, delay: d0 + 60, easing: OUT, fill: 'backwards' },
    ));
    el.querySelectorAll('.ht-score').forEach((s) => s.animate(
      [{ opacity: 0, transform: 'scale(.2) rotate(-25deg)' }, { opacity: 1, transform: 'none' }],
      { duration: 700, delay: d0 + 620, easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'backwards' },
    ));
    el.querySelectorAll('.ht-putts, .ht-n').forEach((s) => s.animate(
      [{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: d0 + 300, easing: 'ease-out', fill: 'backwards' },
    ));
  }
}

// The top of the page as it opens: the back button, the date, the course name
// letter by letter out of a blur, then the line under it.
function opening(page) {
  if (!page || reducedMotion() || !('animate' in Element.prototype)) return;
  const rise = (n, delay, dist = 14) => n?.animate(
    [{ opacity: 0, transform: `translate3d(0, ${dist}px, 0)` }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: EASE_OUT, fill: 'backwards' },
  );
  rise(page.querySelector('.cd-back'), 0, 8);
  rise(page.querySelector('.cd-share'), 40, 8);
  rise(page.querySelector('.cd-kicker'), 70, 8);
  const letters = page.querySelectorAll('.cd-title .ltr');
  letters.forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 950, delay: 150 + Math.min(j * 28, 560), easing: EASE_OUT, fill: 'backwards' },
  ));
  const after = 280 + Math.min(letters.length * 28, 560);
  rise(page.querySelector('.cd-sub'), after);
  page.querySelectorAll('.cd-head > .note').forEach((n, j) => rise(n, after + 90 + j * 70));
}

export function mountCardFx(root, { scenes = {}, onLite } = {}) {
  return mountScrollFx(root, {
    page: '.card-page', scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head: '.cd-head', headDrift: 0.32, headFade: [30, 340], nav: null,
  });
}
export { opening as cardOpening };
