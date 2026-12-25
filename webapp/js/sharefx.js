// The share sheet's motion (0.30.0): the build that plays over the round's
// picture as it first shows (views/sharesheet.js), and the springs the
// sheet moves on.
//
// The picture comes in two layers (views/shareart.js): the base, which
// stays still and shows as an image, and the overlay, a small SVG laid over
// it with only the parts that move, drawn in their final places. The build
// starts those parts hidden and brings them in, writing their attributes
// each frame (never CSS transforms on SVG, whose origins differ between
// browsers), then puts every attribute back as it was, so what's left is
// exactly the picture that's shared.
//
//   Course     the round is drawn across the course hole by hole: each
//              hole's flights trace out, a dot pops where each shot was
//              played from, the score lands on the green and is written on
//              the strip below, ringed in pen, while the big score counts
//              up with it; then the score to par pops in, and the ribbon.
//   Card       the score counts up, the pencil slides in to rest where it
//              signed, the club's stamp comes down on the card with a thud
//              (onImpact: the sheet's jolt and haptic) and a ring of ink;
//              then the score to par and the ribbon.
import { textD } from './views/sharetext.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const span = (t, a, b) => clamp01((t - a) / (b - a));
const f2 = (v) => (Math.round(v * 100) / 100).toString();
const f3 = (v) => (Math.round(v * 1000) / 1000).toString();
export const EASE = {
  out3: (t) => 1 - (1 - t) ** 3,
  in3: (t) => t * t * t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  outBack: (t, k = 1.4) => 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2,
};
// Where inOut reaches y (for the moment a line drawn on it reaches a dot).
export const inOutAt = (y) => (y <= 0 ? 0 : y >= 1 ? 1 : y < 0.5 ? Math.cbrt(y / 4) : 1 - Math.cbrt(2 * (1 - y)) / 2);

// A damped spring's way from 0 to 1, t ms after it's let go: it overshoots
// and settles (f: how quick, in swings a second; z: how soon it settles).
export function springAt(t, { f = 2.2, z = 0.42 } = {}) {
  if (t <= 0) return 0;
  const w = 2 * Math.PI * f, s = t / 1000, wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
}

// A spring as an easing for element.animate(): its curve as linear() where
// the browser knows it (Safari 17.2+), else a cubic-bezier that overshoots
// a little. Returns { easing, duration } (ms, until it has settled).
export function springEasing(opts = {}, n = 40) {
  let last = 0;
  for (let t = 0; t <= 3000; t += 5) if (Math.abs(1 - springAt(t, opts)) > 0.002) last = t;
  const duration = Math.max(200, last + 5);
  let ok = false;
  try { ok = CSS.supports('transition-timing-function', 'linear(0, 1)'); } catch { ok = false; }
  if (!ok) return { easing: 'cubic-bezier(.2,1.25,.35,1)', duration: Math.min(duration, 900) };
  const pts = Array.from({ length: n + 1 }, (_, i) => f3(i === n ? 1 : springAt((duration * i) / n, opts)));
  return { easing: `linear(${pts.join(', ')})`, duration };
}

// Writes attributes, remembering each one's first value so restore() can
// put the drawing back exactly as it was; skips writes that change nothing.
function writer() {
  const orig = new Map();
  const now = new Map();
  const set = (el, name, v) => {
    if (!el) return;
    let o = orig.get(el);
    if (!o) { o = new Map(); orig.set(el, o); now.set(el, new Map()); }
    if (!o.has(name)) { o.set(name, el.getAttribute(name)); now.get(el).set(name, el.getAttribute(name)); }
    const cur = now.get(el);
    if (cur.get(name) === v) return;
    cur.set(name, v);
    if (v == null) el.removeAttribute(name); else el.setAttribute(name, v);
  };
  const first = (el, name) => (orig.get(el)?.has(name) ? orig.get(el).get(name) : el?.getAttribute(name) ?? null);
  const restore = () => {
    for (const [el, o] of orig) for (const [name, v] of o) { if (v == null) el.removeAttribute(name); else el.setAttribute(name, v); }
    orig.clear();
    now.clear();
  };
  return { set, first, restore };
}

// A line drawn f of the way along (its pathLength is 1); hidden at 0, where
// a round cap would leave a dot.
function dash(W, el, f) {
  if (!el) return;
  if (f >= 1) { W.set(el, 'stroke-dasharray', W.first(el, 'stroke-dasharray')); W.set(el, 'stroke-dashoffset', W.first(el, 'stroke-dashoffset')); W.set(el, 'opacity', W.first(el, 'opacity')); return; }
  W.set(el, 'opacity', f <= 0 ? '0' : W.first(el, 'opacity'));
  W.set(el, 'stroke-dasharray', '1 1');
  W.set(el, 'stroke-dashoffset', f3(1 - f));
}
// Scaled by s about (cx, cy), on top of the element's own transform.
function scaleAbout(W, el, s, cx, cy, extra = '') {
  if (!el) return;
  const own = W.first(el, 'transform');
  if (s === 1 && !extra) { W.set(el, 'transform', own); return; }
  W.set(el, 'transform', `translate(${f2(cx)} ${f2(cy)}) scale(${f3(s)}) translate(${f2(-cx)} ${f2(-cy)})${extra ? ` ${extra}` : ''}${own ? ` ${own}` : ''}`);
}
const fade = (W, el, o) => W.set(el, 'opacity', o >= 1 ? W.first(el, 'opacity') : f3(o * Number(W.first(el, 'opacity') ?? 1)));

// The big score, counting: its path's outline set to each number on the way.
function counter(W, el) {
  if (!el) return () => {};
  const size = Number(el.dataset.size) || 200, spacing = Number(el.dataset.spacing) || 0;
  let shown = null;
  return (v) => {
    const text = String(v);
    if (text === shown) return;
    shown = text;
    W.set(el, 'd', text === el.dataset.v ? W.first(el, 'd') : textD(text, { size, spacing }));
  };
}

// The score to par and the ribbon, which come in at the end in both looks.
function finale(W, svg, tPill, tBest) {
  const pill = svg.querySelector('[data-sx="topar"]');
  const best = svg.querySelector('[data-sx="best"]');
  const glint = best?.querySelector('[data-sx="glint"]');
  const count = svg.querySelector('[data-sx="count"]');
  const n = (el, k) => Number(el?.dataset[k] ?? 0);
  return (t) => {
    if (pill) {
      const s = springAt(t - tPill, { f: 2.5, z: 0.4 });
      fade(W, pill, span(t, tPill, tPill + 90));
      scaleAbout(W, pill, Math.max(0.001, 0.35 + 0.65 * s), n(pill, 'cx'), n(pill, 'cy'));
    }
    if (count) {
      // A little lift as the score to par lands beside it.
      const k = Math.sin(Math.PI * span(t, tPill - 40, tPill + 260));
      scaleAboutCount(W, count, k > 0 ? 1 + 0.045 * k : 1);
    }
    if (best) {
      const p = span(t, tBest, tBest + 520);
      fade(W, best, span(t, tBest, tBest + 140));
      const s = springAt(t - tBest, { f: 2.2, z: 0.5 });
      scaleAbout(W, best, Math.max(0.001, 0.8 + 0.2 * s), n(best, 'cx'), n(best, 'cy'), p < 1 ? `translate(${f2(-26 * (1 - EASE.out3(p)))} 0)` : '');
      if (glint) {
        const g = span(t, tBest + 240, tBest + 900);
        const w = n(best, 'w') || 300;
        W.set(glint, 'opacity', g > 0 && g < 1 ? f3(Math.sin(Math.PI * g) * 0.85) : W.first(glint, 'opacity'));
        W.set(glint, 'transform', g > 0 && g < 1 ? `translate(${f2(-w * 0.35 + w * 1.4 * EASE.inOut(g))} 0) ${W.first(glint, 'transform') ?? ''}` : W.first(glint, 'transform'));
      }
    }
  };
}
// The count's lift, about the middle of its digits' baseline (from its data).
function scaleAboutCount(W, el, s) {
  const x = Number(el.dataset.x ?? 0), y = Number(el.dataset.y ?? 0), size = Number(el.dataset.size) || 200;
  scaleAbout(W, el, s, x + size * 0.4, y - size * 0.35);
}

// ---------- the Course build ----------
function courseTimeline(svg, W) {
  const q = (s) => [...svg.querySelectorAll(s)];
  const holes = new Map();
  const get = (i) => { if (!holes.has(i)) holes.set(i, { i, dots: [], rings: [], score: 0 }); return holes.get(i); };
  for (const g of q('[data-sx="hole"]')) {
    const h = get(Number(g.dataset.i));
    h.line = g.querySelector('[data-sx="line"]');
    h.under = g.querySelector('[data-sx="under"]');
    h.dots = [...g.querySelectorAll('[data-sx="dot"]')].map((el) => ({ el, at: Number(el.dataset.at) || 0, r: Number(el.getAttribute('r')) || 5 }));
  }
  for (const b of q('[data-sx="badge"]')) get(Number(b.dataset.i)).badge = b;
  for (const c of q('[data-sx="cell"]')) {
    const h = get(Number(c.dataset.i));
    Object.assign(h, { cell: c, score: Number(c.dataset.score) || 0, cx: Number(c.dataset.cx), cy: Number(c.dataset.cy), rings: [...c.querySelectorAll('[data-sx="ring"]')] });
  }
  const order = [...holes.values()].sort((a, b) => a.i - b.i);
  const n = order.length;
  const step = Math.min(150, Math.max(55, 1250 / Math.max(1, n)));
  const LD = 460, T0 = 90;
  order.forEach((h, j) => { h.t = T0 + j * step; h.land = h.t + (h.line ? LD * 0.94 : 120); });
  const tots = q('[data-sx="tot"]').map((el) => ({ el, cx: Number(el.dataset.cx), cy: Number(el.dataset.cy), at: (order.find((h) => h.i === Number(el.dataset.last))?.land ?? T0) + 150 }));
  const lastLand = Math.max(T0, ...order.map((h) => h.land));
  const tPill = lastLand + 280, tBest = tPill + 230;
  const setCount = counter(W, svg.querySelector('[data-sx="count"]'));
  const end4 = finale(W, svg, tPill, tBest);
  return {
    impact: tPill,
    end: tBest + 940,
    frame(t) {
      let total = 0;
      for (const h of order) {
        if (h.line) {
          const f = EASE.inOut(span(t, h.t, h.t + LD));
          dash(W, h.line, f);
          dash(W, h.under, f);
        }
        for (const d of h.dots) {
          const td = h.t + LD * inOutAt(d.at);
          const s = springAt(t - td, { f: 3.4, z: 0.45 });
          W.set(d.el, 'r', t < td ? '0' : s >= 0.999 && t - td > 600 ? W.first(d.el, 'r') : f2(d.r * s));
        }
        if (h.badge) {
          fade(W, h.badge, span(t, h.land, h.land + 90));
          const s = springAt(t - h.land, { f: 2.4, z: 0.42 });
          W.set(h.badge, 'transform', t >= h.land + 900 ? W.first(h.badge, 'transform') : `scale(${f3(Math.max(0.001, s))})`);
        }
        if (h.cell) {
          const tw = h.land + 40;
          fade(W, h.cell, span(t, tw, tw + 120));
          scaleAbout(W, h.cell, 1 + 0.32 * (1 - EASE.out3(span(t, tw, tw + 300))), h.cx, h.cy);
          for (const r of h.rings) dash(W, r, EASE.out3(span(t, tw + 150, tw + 470)));
          if (t >= tw) total += h.score;
        }
      }
      for (const x of tots) {
        fade(W, x.el, span(t, x.at, x.at + 160));
        scaleAbout(W, x.el, 1 + 0.28 * (1 - EASE.out3(span(t, x.at, x.at + 320))), x.cx, x.cy);
      }
      setCount(total);
      end4(t);
    },
  };
}

// ---------- the Card build ----------
function cardTimeline(svg, W) {
  const count = svg.querySelector('[data-sx="count"]');
  const v = Number(count?.dataset.v ?? 0);
  const setCount = counter(W, count);
  const pencil = svg.querySelector('[data-sx="pencil"]');
  const stamp = svg.querySelector('[data-sx="stamp"]');
  const ripple = svg.querySelector('[data-sx="ripple"]');
  const turn = Number(stamp?.dataset.turn ?? 0);
  const T = { count: [60, 1050], pen: [160, 820], drop: 900, land: 1140 };
  const tPill = 1380, tBest = 1600;
  const end4 = finale(W, svg, tPill, tBest);
  return {
    impact: T.land,
    end: tBest + 940,
    frame(t) {
      setCount(Math.round(v * EASE.outExpo(span(t, ...T.count))));
      if (pencil) {
        const p = span(t, ...T.pen);
        fade(W, pencil, span(t, T.pen[0], T.pen[0] + 160));
        W.set(pencil, 'transform', p >= 1 ? W.first(pencil, 'transform') : `translate(${f2(190 * (1 - EASE.outBack(p, 0.9)))} 0) rotate(${f2(10 * (1 - EASE.out3(p)))})`);
      }
      if (stamp) {
        // Down from above, quicker as it falls; at the landing a squash, and
        // the ink spreads in a ring.
        const fall = span(t, T.drop, T.land);
        const s = t < T.land ? 1 + 1.15 * (1 - EASE.in3(fall)) : 1 - 0.05 * Math.sin(Math.PI * span(t, T.land, T.land + 170));
        fade(W, stamp, span(t, T.drop, T.drop + 120));
        W.set(stamp, 'transform', t >= T.land + 170 ? W.first(stamp, 'transform') : `rotate(${f2(turn + 16 * (1 - EASE.out3(fall)))}) scale(${f3(s)})`);
      }
      if (ripple) {
        const r = span(t, T.land, T.land + 560);
        W.set(ripple, 'r', r > 0 && r < 1 ? f2(46 + 26 * EASE.out3(r)) : W.first(ripple, 'r'));
        W.set(ripple, 'opacity', r > 0 && r < 1 ? f3(0.5 * (1 - r)) : W.first(ripple, 'opacity'));
        W.set(ripple, 'stroke-width', r > 0 && r < 1 ? f2(2.4 * (1 - r) + 0.4) : W.first(ripple, 'stroke-width'));
      }
      end4(t);
    },
  };
}

// Plays the build over an overlay SVG already in the page. opts: onImpact
// (the beat: the stamp landing, or the score to par popping in), onEnd.
// Returns { done (resolves when it has finished or was skipped), skip(),
// stop() (leaves it as it is, for a sheet being closed) }. The first frame
// is set straight away, so the parts never show before they come in.
export function playBuild(svg, look, { onImpact, onEnd } = {}) {
  const W = writer();
  const tl = look === 'card' ? cardTimeline(svg, W) : courseTimeline(svg, W);
  let raf = 0, t0 = null, hit = false, over = false, resolve;
  const done = new Promise((r) => { resolve = r; });
  const finish = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    tl.frame(tl.end);
    W.restore();
    onEnd?.();
    resolve();
  };
  const tick = (now) => {
    if (over) return;
    if (t0 == null) t0 = now;
    const t = now - t0;
    tl.frame(t);
    if (!hit && t >= tl.impact) { hit = true; onImpact?.(); }
    if (t >= tl.end) { finish(); return; }
    raf = requestAnimationFrame(tick);
  };
  tl.frame(0);
  raf = requestAnimationFrame(tick);
  return {
    done,
    get playing() { return !over; },
    skip: finish,
    stop() { if (over) return; over = true; cancelAnimationFrame(raf); resolve(); },
    // For tests and films: the timeline's length and its frame at t.
    end: tl.end,
    at(t) { tl.frame(t); },
  };
}
