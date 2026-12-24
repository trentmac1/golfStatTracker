// Home page motion (0.22.0): what the shared scroll engine (scrollfx.js)
// moves on Home. The opening screen is the course's first hole in
// perspective (views/homeart.js); below it each part of the page (scoring,
// holes, highlights, more stats) has a scene of its own. The course name
// rises letter by letter, the hero lags and fades as the page moves, glass
// tiles and cards rise in, numbers count up, the hole-by-hole strip ripples
// in, and a slim glass bar with Start round slides down once the big button
// has scrolled away.

import { mountScrollFx, EASE_OUT } from './scrollfx.js';

// Things that rise in as they come on screen.
const REVEAL = [
  '.grp-hero', '.home-page .tiles > .tile', '.home-page h3', '.hm-card', '.hole-strip',
  '.home-page .score-mix', '.home-note', '.backup-nag',
].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.home-page .tile, .hm-card, .hole-strip, .home-page .score-mix > span, .home-note';
// Numbers that count up when they arrive.
const COUNT = '.cnt, .home-page .score-mix b, .hs-cell b';

// Inside a block as it arrives.
function inner(el, delay, { d0, grow, OUT }) {
  // Best and worst holes: the drawings settle from a little closer.
  if (el.matches('.hm-card')) {
    el.querySelectorAll('.ht').forEach((t, j) => t.animate(
      [{ clipPath: 'inset(12% 12% 12% 12% round 12px)', transform: 'scale(1.1)' }, { clipPath: 'inset(0 0 0 0 round 12px)', transform: 'none' }],
      { duration: 1000, delay: d0 + j * 90, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.ht-score'), 'scale(0)', null, 0, 700);
  }
  // Hole by hole: the cells ripple in across and down.
  if (el.matches('.hole-strip')) {
    el.querySelectorAll('.hs-cell').forEach((c, j) => c.animate(
      [{ opacity: 0, transform: 'translate3d(0, 12px, 0) scale(.8)' }, { opacity: 1, transform: 'none' }],
      { duration: 650, delay: d0 + (j % 9) * 38 + Math.floor(j / 9) * 120, easing: OUT, fill: 'backwards' },
    ));
  }
  if (el.matches('.score-mix')) grow(el.querySelectorAll(':scope > span'), 'translate3d(0, 14px, 0) scale(.86)', null, 60, 700);
}

// The opening screen as the page opens: the course name rises letter by
// letter out of a blur, then the line under it, the buttons and the hole.
function opening(page) {
  const OUTE = EASE_OUT;
  const rise = (n, delay, dist = 14) => n?.animate(
    [{ opacity: 0, transform: `translate3d(0, ${dist}px, 0)` }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: OUTE, fill: 'backwards' },
  );
  rise(page.querySelector('.hero-brand'), 0, 8);
  rise(page.querySelector('.hero-resume'), 60);
  rise(page.querySelector('.hero-eyebrow'), 120);
  const letters = page.querySelectorAll('.hero-name .ltr');
  letters.forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 950, delay: 180 + Math.min(j * 30, 600), easing: OUTE, fill: 'backwards' },
  ));
  const after = 300 + Math.min(letters.length * 30, 600);
  rise(page.querySelector('.hero-sub'), after);
  page.querySelectorAll('.hero-actions > *').forEach((b, j) => rise(b, after + 120 + j * 90, 18));
  page.querySelector('.home-empty-hero')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: after + 200, fill: 'backwards' });
}

// opts: scenes, onLite. The page has a .home-mini bar (Start round) that
// shows once the hero's buttons have gone off the top.
export function mountHomeFx(root, { scenes = {}, onLite } = {}) {
  const mini = root.querySelector('.home-mini');
  let ctaEnd = Infinity, showing = null;
  const fx = mountScrollFx(root, {
    page: '.home-page', scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head: '.hero-copy', headDrift: 0.42, headFade: [24, 420],
    // Guided scroll (0.28.0): a flick stops at each section, where its
    // scene's moment plays; the glass's light is a band of its own.
    guided: true, band: true,
    // The opening hole stays in full view for the first third of a screen of
    // scrolling, so its flight towards the green is seen before the honour
    // board fades in over it.
    firstFrom: 0.62,
    onMeasure({ page, sy }) {
      const a = page.querySelector('.hero-actions');
      ctaEnd = a ? a.getBoundingClientRect().bottom + sy : Infinity;
    },
    onFrame({ raw }) {
      // The bar comes down once the big buttons have scrolled under the top of the screen.
      const show = raw > ctaEnd - 40;
      if (show === showing || !mini) return;
      showing = show;
      mini.classList.toggle('on', show);
      mini.toggleAttribute('inert', !show);
      mini.setAttribute('aria-hidden', String(!show));
    },
  });
  return fx;
}
export { opening as homeOpening };
