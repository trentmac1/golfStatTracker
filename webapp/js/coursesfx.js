// Courses motion (0.25.0): what the shared scroll engine (scrollfx.js) moves
// on the Courses list, a course's own screen and Add a course. The pages
// float over the atlas and the compass chart (views/coursesart.js). Titles
// rise letter by letter out of a blur; the glass cards rise in as they come
// on screen; each course card's map opens like a lens and its rounds count
// up; a course's facts count up and its tools ripple in; the hole tiles trace
// their holes from the tee to the green; results pop their numbers. Reduce
// Motion: the finished pages, no motion.

import { mountScrollFx, EASE_OUT } from './scrollfx.js';
import { reducedMotion } from './motion.js';

// Things that rise in as they come on screen.
const REVEAL = [
  '.course-card', '.cl-empty', '.courses-page .grp-hero', '.find-card', '.find-hit', '.find-own', '.find-gca',
  '.ce-facts', '.ce-warn', '.ce-h', '.ce-tools', '.ce-card', '.course-page .ht', '.ce-delete',
  '.ad-card', '.ad-map', '.ad-actions',
].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.course-card, .find-card, .find-hit, .find-own, .ce-facts, .ce-tools, .ce-card, .ad-card';
// Numbers that count up when they arrive.
const COUNT = '.cc-side .cnt, .ce-facts .cnt';

// Inside a block as it arrives.
function inner(el, delay, { d0, grow, OUT }) {
  // A course card: its map opens like a lens, its tags pop in after.
  if (el.matches('.course-card')) {
    el.querySelectorAll('.cc-svg').forEach((s) => s.animate(
      [{ clipPath: 'circle(0% at 50% 50%)', transform: 'scale(1.3) rotate(-10deg)' }, { clipPath: 'circle(75% at 50% 50%)', transform: 'none' }],
      { duration: 1150, delay: d0, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.cc-tags i'), 'translate3d(0, 6px, 0) scale(.82)', null, 70, 650);
  }
  // A course's facts, one after another; the home switch after them.
  if (el.matches('.ce-facts')) {
    el.querySelectorAll('.cf-cell').forEach((c, j) => c.animate(
      [{ opacity: 0, transform: 'translate3d(0, 12px, 0)' }, { opacity: 1, transform: 'none' }],
      { duration: 750, delay: d0 + j * 80, easing: OUT, fill: 'backwards' },
    ));
  }
  // The tools, row by row, each icon settling.
  if (el.matches('.ce-tools')) {
    el.querySelectorAll('.tl-row').forEach((r, j) => r.animate(
      [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }],
      { duration: 700, delay: d0 + j * 70, easing: OUT, fill: 'backwards' },
    ));
    grow(el.querySelectorAll('.tl-ic'), 'scale(.4) rotate(-20deg)', null, 70, 700);
  }
  // A hole tile: its drawing wipes up from the tee to the green, then its number.
  if (el.matches('.ht')) {
    el.querySelectorAll('.ht-svg').forEach((s) => s.animate(
      [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
      { duration: 1100, delay: d0 + 60, easing: OUT, fill: 'backwards' },
    ));
    el.querySelectorAll('.ht-n, .ht-par').forEach((s) => s.animate(
      [{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: d0 + 380, easing: 'ease-out', fill: 'backwards' },
    ));
  }
  // The par table: its rows one after another.
  if (el.matches('.ce-table')) {
    el.querySelectorAll('tbody tr').forEach((tr, j) => tr.animate(
      [{ opacity: 0, transform: 'translate3d(0, 6px, 0)' }, { opacity: 1, transform: 'none' }],
      { duration: 520, delay: d0 + Math.min(j * 28, 700), easing: OUT, fill: 'backwards' },
    ));
  }
  // A result: its number drops into its pin.
  if (el.matches('.find-hit')) grow(el.querySelectorAll('.fh-n'), 'translate3d(0, -10px, 0) scale(.3)', null, 0, 700);
}

// The top of a page as it opens: the back button, the line over the title,
// the title letter by letter out of a blur, then what's under it.
function opening(page, { back = null, kicker, title, after = [] }) {
  if (!page || reducedMotion() || !('animate' in Element.prototype)) return;
  const rise = (n, delay, dist = 14) => n?.animate(
    [{ opacity: 0, transform: `translate3d(0, ${dist}px, 0)` }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: EASE_OUT, fill: 'backwards' },
  );
  if (back) rise(page.querySelector(back), 0, 8);
  rise(page.querySelector(kicker), 60, 8);
  const letters = page.querySelectorAll(`${title} .ltr`);
  letters.forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 950, delay: 140 + Math.min(j * 30, 600), easing: EASE_OUT, fill: 'backwards' },
  ));
  const t = 260 + Math.min(letters.length * 30, 600);
  after.forEach((sel, j) => page.querySelectorAll(sel).forEach((n) => rise(n, t + j * 100)));
}
// A title written again (a course renamed): its letters rise in once more.
export function titleIn(el) {
  if (!el || reducedMotion() || !('animate' in Element.prototype)) return;
  el.querySelectorAll('.ltr').forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 800, delay: Math.min(j * 28, 560), easing: EASE_OUT, fill: 'backwards' },
  ));
}
export const coursesOpening = (page) => opening(page, { kicker: '.cl-kicker', title: '.cl-title', after: ['.cl-sub', '.cl-actions > *'] });
export const courseOpening = (page) => opening(page, { back: '.ce-back', kicker: '.ce-kicker', title: '.ce-title', after: ['.ce-sub', '.ce-rename'] });
export const addOpening = (page) => opening(page, { back: '.ad-back', kicker: '.ad-kicker', title: '.ad-title', after: ['.ad-sub'] });

// opts: page and head (each Courses page has its own), scenes, onFrame,
// onMeasure (the list's plate follows the card mid-screen; a course's lights
// follow its holes), onLite.
export function mountCoursesFx(root, { page = '.courses-page', head = '.cl-hero', scenes = {}, onFrame, onMeasure, onLite } = {}) {
  return mountScrollFx(root, {
    page, scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head, headDrift: 0.34, headFade: [30, 340], nav: null, onFrame, onMeasure,
  });
}
