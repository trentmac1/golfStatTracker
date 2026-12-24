// Backup and tracker motion (0.26.0): what the shared scroll engine
// (scrollfx.js) moves on the Backup page, the Tracker screen and Training
// data. The pages float over their scenes (views/backupart.js,
// views/trackerart.js). Titles rise letter by letter out of a blur; glass
// cards rise in as they come on screen and catch the light; numbers count up;
// a card's rows ripple in; the bag's chips pop in by kind; the tracker's
// gauges sweep to their readings. Reduce Motion: the finished pages, still.

import { mountScrollFx, EASE_OUT } from './scrollfx.js';
import { reducedMotion } from './motion.js';

// Things that rise in as they come on screen.
const REVEAL = [
  '.backup-page .grp-hero', '.bk-card', '.bk-about',
  '.tk-card', '.tk-gauges', '.tk-g',
  '.td-card', '.td-sess',
].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.bk-card, .tk-card, .tk-g, .td-card, .td-sess';
// Numbers that count up when they arrive.
const COUNT = '.cnt';

// Inside a block as it arrives.
function inner(el, delay, { d0, grow, OUT }) {
  const rows = (sel, step = 70) => el.querySelectorAll(sel).forEach((r, j) => r.animate(
    [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }],
    { duration: 700, delay: d0 + j * step, easing: OUT, fill: 'backwards' },
  ));
  // Rows of a card, one after another; their icons settle.
  rows(':scope .bk-row, :scope .tk-row, :scope .td-row, :scope .td-step');
  grow(el.querySelectorAll('.bk-ic, .tk-ic, .td-ic'), 'scale(.4) rotate(-20deg)', null, 70, 700);
  // The three files for Claude drop in side by side.
  grow(el.querySelectorAll('.bk-file'), 'translate3d(0, -12px, 0) scale(.86)', null, 90, 760);
  // The bag's chips pop in group by group.
  el.querySelectorAll('.bag-grp').forEach((g, j) => grow(g.querySelectorAll('button'), 'scale(.6)', null, 28, 560 + j * 40));
  // A gauge sweeps to its reading.
  el.querySelectorAll('.gauge-arc').forEach((a) => a.animate(
    [{ strokeDashoffset: a.getAttribute('data-full') ?? '0' }, { strokeDashoffset: a.style.strokeDashoffset || '0' }],
    { duration: 1300, delay: d0 + 120, easing: OUT, fill: 'backwards' },
  ));
  // The storage ring and the backup ring.
  el.querySelectorAll('.ring-arc').forEach((a) => a.animate(
    [{ strokeDasharray: `0 ${a.getAttribute('data-c') ?? 400}` }, { strokeDasharray: a.style.strokeDasharray || a.getAttribute('stroke-dasharray') }],
    { duration: 1400, delay: d0 + 100, easing: OUT, fill: 'backwards' },
  ));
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
    { duration: 950, delay: 140 + Math.min(j * 34, 600), easing: EASE_OUT, fill: 'backwards' },
  ));
  const t = 260 + Math.min(letters.length * 34, 600);
  after.forEach((sel, j) => page.querySelectorAll(sel).forEach((n) => rise(n, t + j * 100)));
}
export const backupOpening = (page) => opening(page, { kicker: '.bk-kicker', title: '.bk-title', after: ['.bk-sub'] });
export const trackerOpening = (page) => opening(page, { back: '.tk-back', kicker: '.tk-kicker', title: '.tk-title', after: ['.tk-sub'] });
export const captureOpening = (page) => opening(page, { back: '.tk-back', kicker: '.tk-kicker', title: '.tk-title', after: ['.tk-sub'] });

// opts: page and head (each page has its own), scenes, onFrame, onMeasure, onLite.
export function mountBackupFx(root, { page = '.backup-page', head = '.bk-hero', scenes = {}, onFrame, onMeasure, onLite } = {}) {
  return mountScrollFx(root, {
    page, scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head, headDrift: 0.34, headFade: [30, 340], nav: null, onFrame, onMeasure,
  });
}
