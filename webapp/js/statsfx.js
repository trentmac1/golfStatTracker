// Stats page motion (0.21.0): what the shared scroll engine (scrollfx.js)
// moves on the Stats page. Each category is a section with its own scene
// (views/statsart.js); tiles, charts and tables rise in, numbers count up,
// bars and dots grow, and the category bar's highlight slides with the scroll.

import { mountScrollFx } from './scrollfx.js';

export * from './scrollfx.js';

// Things that rise in as they come on screen.
const REVEAL = [
  '.page-head > h1', '.page-head > .seg', '.page-head > .sub',
  '.grp-hero', '.hc-card', '.trend', '.tiles > .tile', '.score-mix', '.sg-chart',
  '.putt-table', '.miss-grid', '.putt-sum > span', '.sl-wrap', '.work-list > li', '.club-key', '.club-list > li', '.spr-card',
  '.stats-page h3', '.stats-page p.note', '.miss-note', '.stats-page p.empty',
].join(', ');
// Glass that catches the light as it moves.
const SHEEN = '.tile, .hc-card, .trend, .sg-chart, .miss-grid, .spr-card, .score-mix > span, .putt-sum > span, .work-list > li';
// Numbers that count up when they arrive.
const COUNT = '.tile > b, .hc-num > b, .score-mix b, .putt-sum b, .sg-val, .cr-avg > b, .sl-bar > i';

// Inside a block as it arrives: bars grow, dots land, rows slide in.
function inner(el, delay, { d0, grow, OUT }) {
  if (el.matches('.trend')) grow(el.querySelectorAll('rect'), 'scaleY(0)', (r) => (r.classList.contains('dn') ? '50% 0%' : '50% 100%'), 40, 800);
  if (el.matches('.sg-chart')) grow(el.querySelectorAll('.sg-bar'), 'scaleX(0)', (b) => (b.classList.contains('loss') ? '100% 50%' : '0% 50%'), 70, 900);
  if (el.matches('.club-list > li')) {
    grow(el.querySelectorAll('.cr-iqr'), 'scaleX(0)', () => '50% 50%', 0, 800);
    grow(el.querySelectorAll('.cr-mean'), 'scaleY(0)', () => '50% 50%', 0, 700);
  }
  if (el.matches('.sl-wrap')) {
    // Short and long grow out from where they meet (clipped, so the figures aren't squashed).
    const clip = (n, from) => n.animate([{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }], { duration: 1000, delay: d0, easing: OUT, fill: 'backwards' });
    el.querySelectorAll('.sl-bar > i.s').forEach((n) => clip(n, 'inset(0 0 0 100%)'));
    el.querySelectorAll('.sl-bar > i.l').forEach((n) => clip(n, 'inset(0 100% 0 0)'));
  }
  if (el.matches('.miss-grid')) {
    const dots = el.querySelectorAll('.mp-dot');
    const step = Math.min(18, 700 / Math.max(1, dots.length));
    grow(dots, 'scale(0)', null, step, 600);
    grow(el.querySelectorAll('.mp-ring, .mp-fringe, .mp-green'), 'scale(.6)', null, 90, 900);
  }
  if (el.matches('.spr-card')) {
    // Shot spread (0.33.0): the ovals open out from the tee, the shortest
    // club first, each club's name arriving as its oval settles.
    const ovals = [...el.querySelectorAll('.spr-ovals > [data-club]')].reverse();
    const tags = new Map([...el.querySelectorAll('.spr-tags > [data-club]')].map((t) => [t.dataset.club, t]));
    const step = Math.min(80, 900 / Math.max(1, ovals.length));
    ovals.forEach((g, j) => {
      const t0 = d0 + 120 + j * step;
      g.querySelector('.spr-ov')?.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'none' }], { duration: 900, delay: t0, easing: OUT, fill: 'backwards' });
      g.querySelector('.spr-mid')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: t0 + 300, easing: OUT, fill: 'backwards' });
      tags.get(g.dataset.club)?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: t0 + 380, easing: OUT, fill: 'backwards' });
    });
  }
  if (el.matches('.putt-table')) {
    [...el.querySelectorAll('tbody tr, tfoot tr')].forEach((tr, j) => tr.animate(
      [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }],
      { duration: 600, delay: d0 + j * 55, easing: OUT, fill: 'backwards' },
    ));
  }
}

// Guided scroll (0.28.0): a flick stops at each category, where its scene's
// moment plays; the glass's light is a band of its own (scrollfx.js).
export function mountStatsFx(root, { scenes = {}, onLite } = {}) {
  return mountScrollFx(root, { page: '.stats-page', scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite, guided: true, band: true });
}
