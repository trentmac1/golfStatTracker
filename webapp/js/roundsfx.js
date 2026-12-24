// Rounds page motion (0.23.0): what the shared scroll engine (scrollfx.js)
// moves on the Rounds list and Add a past round. The page floats over one
// scene, a fairway under a jacaranda (views/roundsart.js), which drifts with
// the scroll and turns to the season of the round you're reading. The title
// rises letter by letter, the glass cards rise in as they come on screen,
// each card's hole-by-hole strip ripples in, numbers count up (and move to
// their new values when you filter), and the sort and filter bar sticks
// under the top of the screen. Sorting and filtering glides each card from
// where it was to where it goes (flip(), below).

import { mountScrollFx, EASE_OUT } from './scrollfx.js';
import { reducedMotion } from './motion.js';

// Things that rise in as they come on screen.
const REVEAL = [
  '.rounds-sum', '.rl-head', '.round-card', '.rounds-empty', '.rh-resume',
  '.pr-card', '.pr-course', '.pr-step',
].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.rounds-sum, .round-card, .rh-resume, .pr-card, .pr-course';
// Numbers that count up when they arrive.
const COUNT = '.rounds-sum .cnt';

// Inside a block as it arrives.
function inner(el, delay, { d0, grow, OUT }) {
  // A round's holes ripple in along its strip, its score settles.
  if (el.matches('.round-card')) {
    el.querySelectorAll('.rc-strip i').forEach((c, j) => c.animate(
      [{ opacity: 0, transform: 'scaleY(.2)' }, { opacity: 1, transform: 'none' }],
      { duration: 520, delay: d0 + j * 22, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.rc-score b'), 'translate3d(0, 10px, 0) scale(.9)', null, 0, 700);
    grow(el.querySelectorAll('.rc-rank'), 'scale(0) rotate(-30deg)', null, 0, 800);
  }
  // The summary's trend line draws in from the left.
  if (el.matches('.rounds-sum')) {
    el.querySelectorAll('.rsum-line').forEach((p) => p.animate(
      [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 1400, delay: d0 + 120, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.rsum-dot'), 'scale(0)', null, 80, 600);
  }
}

// The title as the page opens: the letters rise out of a blur, then the
// line under it and the button.
function opening(page) {
  if (reducedMotion() || !('animate' in Element.prototype)) return;
  const rise = (n, delay, dist = 14) => n?.animate(
    [{ opacity: 0, transform: `translate3d(0, ${dist}px, 0)` }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: EASE_OUT, fill: 'backwards' },
  );
  rise(page.querySelector('.rh-kicker'), 60, 8);
  const letters = page.querySelectorAll('.rh-title .ltr');
  letters.forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 950, delay: 140 + Math.min(j * 34, 600), easing: EASE_OUT, fill: 'backwards' },
  ));
  const after = 260 + Math.min(letters.length * 34, 600);
  rise(page.querySelector('.rh-sub'), after);
  page.querySelectorAll('.rh-actions > *').forEach((b, j) => rise(b, after + 110 + j * 90, 16));
}

// Cards glide from where they were to where they now go. first: what
// snapshot() saw before the redraw. Cards that left fade out where they were
// (ghosts, copies made before the redraw); new ones fade in.
export function snapshot(page) {
  const vh = innerHeight, m = new Map();
  for (const el of page.querySelectorAll('[data-fx-id]')) {
    const r = el.getBoundingClientRect();
    if (r.bottom < -vh * 0.25 || r.top > vh * 1.25) continue;
    m.set(el.dataset.fxId, { r, el });
  }
  return m;
}
// A copy of a card, fixed where it was on the screen (the page may scroll
// back to the top of the list), to fade out there.
function ghost({ r, el }) {
  const g = el.cloneNode(true);
  g.removeAttribute('data-fx-id');
  g.removeAttribute('href');
  g.setAttribute('aria-hidden', 'true');
  g.classList.add('rl-ghost');
  Object.assign(g.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
  return g;
}
const onScreen = (r, vh) => r.bottom > 0 && r.top < vh;
// Copies of the cards that are about to go.
export function ghosts(page, first, keep) {
  const out = [];
  for (const [id, was] of first) if (!keep.has(id) && onScreen(was.r, innerHeight)) out.push(ghost(was));
  return out;
}
export function flip(page, first, gone = []) {
  if (reducedMotion() || !('animate' in Element.prototype)) return;
  const vh = innerHeight;
  const leaving = [...gone];
  let n = 0;
  for (const el of page.querySelectorAll('[data-fx-id]')) {
    if (el.classList.contains('fx-wait')) continue;
    const was = first.get(el.dataset.fxId);
    const r = el.getBoundingClientRect();
    const here = onScreen(r, vh);
    if (was) {
      const dx = was.r.left - r.left, dy = was.r.top - r.top;
      const before = onScreen(was.r, vh);
      // Moving off the screen: it fades where it was rather than racing
      // away (which would leave the screen empty for a moment).
      if (before && !here) leaving.push(ghost(was));
      else if ((here || before) && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
        el.animate([{ transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` }, { transform: 'none' }],
          { duration: 620, easing: 'cubic-bezier(.2,.9,.25,1)' });
      }
    } else if (here) {
      el.animate([{ opacity: 0, transform: 'translate3d(0, 16px, 0) scale(.96)' }, { opacity: 1, transform: 'none' }],
        { duration: 520, delay: 60 + Math.min(n++ * 36, 260), easing: EASE_OUT, fill: 'backwards' });
    }
  }
  for (const g of leaving) {
    page.appendChild(g);
    const a = g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    const done = () => g.remove();
    a.finished.then(done, done);
  }
}

// opts: page and head (the Rounds list's by default; Add a past round has
// its own), scenes, onFrame, onMeasure (the page's own: the season the scene
// shows follows the list), onLite.
export function mountRoundsFx(root, { page = '.rounds-page', head = '.rounds-hero', nav = '.rl-bar', scenes = {}, onFrame, onMeasure, onLite } = {}) {
  return mountScrollFx(root, {
    page, scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head, headDrift: 0.36, headFade: [30, 360],
    nav, onFrame, onMeasure,
  });
}
export { opening as roundsOpening };
