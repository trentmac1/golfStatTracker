// Hole review motion (0.27.0): what the shared scroll engine (scrollfx.js)
// moves on one hole of a round (views/review.js), over its scenes
// (views/reviewart.js). The title rises letter by letter out of a blur and the
// score drops in and is ringed as on the scorecard; glass cards rise in as
// they come on screen and catch the light; numbers count up; the shots ripple
// in with their distance bars running out; strokes gained bars grow from the
// middle. Reduce Motion: the finished page, still.

import { mountScrollFx, EASE_OUT } from './scrollfx.js';
import { reducedMotion } from './motion.js';

// Things that rise in as they come on screen.
const REVEAL = ['.rv-stats > .rv-st', '.rv-card', '.rv-page .grp-hero', '.rv-next > *', '.rv-foot > *'].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.rv-st, .rv-card, .rv-up';
// Numbers that count up when they arrive.
const COUNT = '.cnt';

// Inside a block as it arrives.
function inner(el, delay, { d0, grow, OUT }) {
  const rows = (sel, step = 70, from = 'translate3d(0, 10px, 0)') => el.querySelectorAll(sel).forEach((r, j) => r.animate(
    [{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }],
    { duration: 700, delay: d0 + Math.min(j * step, 560), easing: OUT, fill: 'backwards' },
  ));
  // The shots one after another: each number pops, its distance runs out.
  rows(':scope .rv-shot, :scope .rv-sgr, :scope .rv-then');
  grow(el.querySelectorAll('.rv-shot .rv-n'), 'scale(.4)', null, 70, 650);
  grow(el.querySelectorAll('.rv-bar > b'), 'scaleX(0)', () => '0 50%', 70, 1000);
  // Strokes gained: each bar grows out from the middle line, the right way.
  grow(el.querySelectorAll('.rv-sgb > b'), 'scaleX(0)', (b) => (b.closest('.neg') ? '100% 50%' : '0 50%'), 80, 1100);
  // The putts' list on the tray.
  rows(':scope .pt-list > li', 60, 'translate3d(0, 6px, 0) scale(.92)');
  // Up next: the hole's tile slides in beside its name.
  grow(el.querySelectorAll('.rv-up-art'), 'translate3d(-14px, 0, 0) scale(.9)', null, 0, 900);
  grow(el.querySelectorAll('.rv-up-sc'), 'scale(.5)', null, 0, 700);
}

// The top of the page as it opens: the back button and the hole buttons, the
// line over the title, the title letter by letter out of a blur, the score
// dropping in and being ringed, then what's under it.
export function reviewOpening(page) {
  if (!page || reducedMotion() || !('animate' in Element.prototype)) return;
  const rise = (n, delay, dist = 14) => n?.animate(
    [{ opacity: 0, transform: `translate3d(0, ${dist}px, 0)` }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: EASE_OUT, fill: 'backwards' },
  );
  page.querySelectorAll('.rv-back, .rv-nav').forEach((n, j) => rise(n, j * 40, 8));
  rise(page.querySelector('.rv-kicker'), 70, 8);
  const letters = page.querySelectorAll('.rv-title .ltr');
  letters.forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 950, delay: 140 + Math.min(j * 34, 600), easing: EASE_OUT, fill: 'backwards' },
  ));
  const t = 260 + Math.min(letters.length * 34, 600);
  const score = page.querySelector('.rv-score');
  if (score) {
    score.querySelector('.rv-sc')?.animate(
      [{ opacity: 0, transform: 'translate3d(0, -18px, 0) scale(1.35)', filter: 'blur(6px)' }, { opacity: 1, transform: 'scale(.94)', filter: 'blur(0)', offset: 0.7 }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
      { duration: 760, delay: t, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' },
    );
    rise(score.querySelector('.rv-sn'), t + 180, 8);
    // The ring is drawn round it once it lands (CSS, as on the scorecard).
    score.style.setProperty('--rv-ring-at', `${t + 420}ms`);
    score.classList.add('writing');
  }
  rise(page.querySelector('.rv-sub'), t + 100);
  rise(page.querySelector('.rv-gapfoot'), t + 260, 10);
}

export function mountReviewFx(root, { scenes = {}, onFrame, onMeasure, onLite } = {}) {
  return mountScrollFx(root, {
    page: '.rv-page', scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head: '.rv-head', headDrift: 0.32, headFade: [30, 340], nav: null, onFrame, onMeasure,
  });
}
