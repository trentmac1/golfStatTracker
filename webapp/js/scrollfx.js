// Scroll motion: the engine behind the pages that float over moving scenes,
// the Stats page (0.21.0, statsfx.js) and Home (0.22.0, views/home.js).
//
// - Each part of the page is a section (data-grp) with a scene of its own
//   behind the page (views/statsart.js, views/homeart.js). As one section
//   gives way to the next, the next scene fades in over the last. Its main
//   subject rides up in the gap under the section's title, then slows (park),
//   so the glass slides over it; its shots fly and its lines draw in as it
//   arrives. The backgrounds follow a smoothed copy of the scroll, so they
//   glide.
// - Tiles, charts and cards rise into place as they come on screen; their
//   numbers count up and their bars grow.
// - A category bar's highlight (the Stats page's) slides with the scroll.
// - The glass catches the light: a sheen moves across each tile as it travels
//   up the screen.
// - Guided scroll (0.28.0, Home and Stats): a flick that would carry past the
//   next section stops at it, with its title a third of the way down the
//   screen (CSS scroll snap), and a scene's big moment can't play faster
//   than its own pace however fast the page arrives (pace), so it's seen.
//   A jump across the page (the category bar, a tap on the status bar)
//   holds the stage still and fades straight to where it lands, rather than
//   waking every scene in between.
// Everything here is decoration: the page is complete without it. Reduce
// Motion leaves only the fades between backgrounds; the ambient drift pauses
// when the page sits still for a while or the app is in the background.

import { reducedMotion } from './motion.js';

// ---------- maths (pure, tested) ----------
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
// Progress of t through [a, b], clamped to 0..1.
export const span = (t, a, b) => clamp((t - a) / (b - a));
export const ease = {
  out3: (t) => 1 - (1 - t) ** 3,
  out4: (t) => 1 - (1 - t) ** 4,
  inOut3: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  smooth: (t) => t * t * (3 - 2 * t),
};

// How each scene shows with the page scrolled to y (vh: screen height;
// tops: where each section starts on the page). A scene fades in over the
// one before as its section's top rises from 90% to 35% of the way down the
// screen; the one before stays underneath until it's covered. For each
// scene: in (how far it has arrived, 0..1) and out (how far the next one has).
// firstFrom: where the second scene starts coming in instead, so a page can
// hold its opening scene for longer (the home page's flight down the hole).
export function sceneMix(tops, y, vh, from = 0.9, to = 0.35, firstFrom = from) {
  const k = tops.map((t, i) => {
    if (i === 0) return 1;
    const f = i === 1 ? firstFrom : from;
    return clamp((f * vh - (t - y)) / (f * vh - to * vh));
  });
  return tops.map((_, i) => ({ in: k[i], out: k[i + 1] ?? 0 }));
}

// How far through its section the reader is: 0 when the section's top is
// three quarters of the way down the screen, 1 when its bottom is.
export const focusProgress = (top, height, y, vh, at = 0.75) => clamp((y + at * vh - top) / Math.max(1, height));

// How far (in screen heights) a scene's main layer has moved up when the page
// has scrolled p screen heights since the scene came in: with the page while
// it comes in (p < 0), then at rate once it has arrived, so the page slides
// over it. The change of speed is eased over p from -w to w.
export function park(p, rate = 0.3, w = 0.15) {
  const s = p <= -w ? p : p >= w ? 0 : -((p - w) ** 2) / (4 * w);
  return rate * p + (1 - rate) * s;
}

// Where the category bar's highlight sits: on chip i, t of the way to i + 1.
export function navSpot(mixes) {
  let i = 0;
  for (let j = 1; j < mixes.length; j++) if (mixes[j].in >= 1) i = j;
  const t = mixes[i + 1] ? ease.smooth(mixes[i + 1].in) : 0;
  return { i, t };
}

// The numbers in a stat's text, so it can count up: "33 · 39 · 60%" →
// ['', {v:33,d:0}, ' · ', {v:39,d:0}, ' · ', {v:60,d:0}, '%']. Signs stay
// with their number ("−2.6", "+8"); decimals are kept as written.
// A number written with thousands separators ("6,012 m") counts as one,
// and keeps its separators on the way up.
const NUM = /([+−-]?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g;
export function numberParts(text) {
  const parts = [];
  let at = 0;
  for (const m of String(text).matchAll(NUM)) {
    parts.push(text.slice(at, m.index));
    const neg = m[1] === '−' || m[1] === '-';
    const grouped = m[2].includes(',');
    const digits = m[2].replace(/,/g, '');
    parts.push({ v: Number(digits) * (neg ? -1 : 1), d: (digits.split('.')[1] ?? '').length, sign: m[1], ...(grouped ? { g: true } : {}) });
    at = m.index + m[0].length;
  }
  parts.push(String(text).slice(at));
  return parts;
}
export const hasNumbers = (parts) => parts.some((p) => typeof p === 'object');

// The text f of the way (0..1) from `from` (same shape as parts, or 0s) to parts.
export function countText(parts, f, from = null) {
  const fromVals = from && sameShape(from, parts) ? from.filter((p) => typeof p === 'object').map((p) => p.v) : null;
  let n = 0;
  return parts.map((p) => {
    if (typeof p === 'string') return p;
    const a = fromVals ? fromVals[n] : 0;
    n += 1;
    const v = f >= 1 ? p.v : a + (p.v - a) * f;
    const fixed = Math.abs(v).toFixed(p.d);
    const abs = p.g ? fixed.replace(/^\d+/, (w) => w.replace(/\B(?=(\d{3})+$)/g, ',')) : fixed;
    // Keep the sign as written; a value counting through zero shows its final sign.
    const sign = p.sign === '+' ? '+' : p.v < 0 || (p.sign && v < 0) ? (p.sign === '-' ? '-' : '−') : '';
    return `${sign}${abs}`;
  }).join('');
}
export const sameShape = (a, b) => a.length === b.length && a.every((p, i) => (typeof p === 'string') === (typeof b[i] === 'string') && (typeof p !== 'string' || p === b[i]));

// Delay for the i-th thing to rise in together, so a row ripples in.
export const stagger = (i, step = 60, max = 420) => Math.min(i * step, max);

// One frame (dt ms) of a paced value: it follows target, but moves no more
// than the whole way (0 to 1) in ms, so a moment tied to the scroll can't
// play faster than ms however fast the page arrives. Going back (scrolling
// up past it) it unwinds twice as fast.
export function paceStep(v, target, dt, ms) {
  if (!(ms > 0) || v == null) return target;
  const step = Math.max(0, dt) / ms;
  return target > v ? Math.min(target, v + step) : Math.max(target, v - step * 2);
}

// Whether the stage holds still this frame: once the page travels faster
// than `on` screens a second (a jump, not a flick) until it's back under
// `off`.
export const holdStage = (held, speed, on = 12, off = 6) => (held ? speed > off : speed > on);

// ---------- the controller ----------
const canMove = () => !reducedMotion() && typeof Element !== 'undefined' && 'animate' in Element.prototype;
const now = () => performance.now();

const RISE = 'cubic-bezier(.2,.85,.25,1.04)';
const OUT = 'cubic-bezier(.16,1,.3,1)';
export const EASE_RISE = RISE, EASE_OUT = OUT;

// opts:
//   page     the page's content (found again after each redraw), e.g. '.stats-page'
//   scenes   { id: { update(el, fx, info), sinks, settles } }, one per section's data-grp;
//            a scene with sinks: false isn't pushed back as the next one covers it,
//            and one with settles: false doesn't settle from closer as it arrives
//            (the hole review's scenes do their own moves)
//   firstFrom where the second section's scene starts to come in (see sceneMix)
//   reveal   what rises in as it comes on screen
//   sheen    glass that catches the light as it moves
//   count    numbers that count up when they arrive
//   inner    (el, delay, kit): what else moves inside a block as it rises in
//   head     the page's heading, which lags and fades as the page moves
//   nav      the bar that sticks under the top of the screen (the Stats page's
//            category bar; the Rounds page's sort and filter bar)
//   onFrame  (kit): called each frame after the scenes, for page-specific motion
//   onMeasure (kit): called when the page is measured (the only time to read layout)
//   onLite   called if frames run slow and the lighter effects take over
//   guided   (Home, Stats) a flick stops at each section (scroll snap, see
//            app.css), and a jump across the page holds the stage still,
//            then fades to where it lands
//   band     the sheen is a band of light of its own on each piece of glass,
//            moved by the phone's compositor (rather than repainting the
//            glass every frame)
export function mountScrollFx(root, {
  page: pageSel, scenes = {}, reveal: revealSel = '', sheen: sheenSel = '', count = '', inner: innerFx = null,
  head: headSel = '.page-head', headDrift = 0.28, headFade = [40, 260], onFrame = null, onMeasure = null, onLite,
  firstFrom = 0.9, nav: navSel = '.stat-nav', guided = false, band = false,
} = {}) {
  const motion = canMove();
  const stage = root.querySelector('.fx-stage');
  let page = root.querySelector(pageSel);
  if (!page) return { refresh() {}, destroy() {}, before() {} };
  const st = {
    vh: innerHeight, y: scrollY, raf: 0, last: 0, t0: now(), busyUntil: now() + 20000, intro: motion ? 0 : 1,
    sections: [], sceneEls: [], heroes: [], sheen: [], visible: new Set(),
    nav: null, pill: null, chips: [], counters: [], lastScroll: now(),
    navTop: Infinity, navStick: 0, navX: 0, navW: 0, navMax: 0, navChase: true, navBusy: false,
    stuck: null, scrolled: null,
    seen: new Set(), prior: new Map(), frames: [], lite: false, dead: false,
    // Guided: how fast the page is moving (screens a second), whether the
    // stage is holding still, when it last cut to where a jump landed and
    // which scenes it faded from; which way the page last moved; whether a
    // paced moment is still catching up.
    lastRaw: scrollY, speed: 0, held: false, cutAt: -1e9, under: [], dir: 0, paceBusy: false, mounted: false,
  };
  root.classList.add('fx');
  if (motion) root.classList.add('fx-motion');
  // Scroll snap for the guided pages, on the page's scroller (the document).
  const snapRoot = guided && motion ? document.documentElement : null;
  snapRoot?.classList.add('fx-guided');

  const lengthOf = (path) => {
    if (path._len == null) { try { path._len = path.getTotalLength(); } catch { path._len = 0; } }
    return path._len;
  };
  // ---- style writes, skipped when unchanged ----
  const put = (el, prop, v) => {
    const c = el._fx ?? (el._fx = {});
    if (c[prop] === v) return;
    c[prop] = v;
    el.style[prop] = v;
  };
  const putVar = (el, name, v) => {
    const c = el._fx ?? (el._fx = {});
    if (c[name] === v) return;
    c[name] = v;
    el.style.setProperty(name, v);
  };
  const helpers = {
    put, putVar, mix, span, clamp, ease,
    // Draws a path in, f of the way (0..1).
    draw(path, f) {
      if (!path) return;
      const len = lengthOf(path);
      if (!path._dash) { path._dash = true; path.style.strokeDasharray = `${len} ${len}`; }
      put(path, 'strokeDashoffset', (len * (1 - clamp(f))).toFixed(1));
    },
    // An attribute, written only when it changes.
    attr(el, name, v) {
      if (!el) return;
      const c = el._fxA ?? (el._fxA = {});
      if (c[name] === v) return;
      c[name] = v;
      el.setAttribute(name, v);
    },
    // The point f of the way along path, in the path's own units.
    point(path, f) {
      if (!path) return null;
      try { const p = path.getPointAtLength(lengthOf(path) * clamp(f)); return { x: p.x, y: p.y }; } catch { return null; }
    },
    // Puts el at f of the way along path, optionally scaled.
    follow(el, path, f, scale = 1) {
      if (!el) return null;
      const p = helpers.point(path, f);
      if (!p) return null;
      helpers.attr(el, 'transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})${scale !== 1 ? ` scale(${scale.toFixed(3)})` : ''}`);
      return p;
    },
    // A scene layer's move for park(p, rate), as a transform.
    parkT: (p, rate) => `translate3d(0, ${(-park(p, rate) * st.vh).toFixed(1)}px, 0)`,
    // A scene layer lifted by s screen heights, as a transform.
    liftT: (s) => `translate3d(0, ${(-s * st.vh).toFixed(1)}px, 0)`,
    // f of the board's height (the stage's), in px: a scene layer cropped to
    // the band it draws in moves as far as a whole-board layer would.
    boardY: (f) => `${(f * st.bh).toFixed(1)}px`,
    park,
    // Keeps frames coming for ms more while a scene plays by itself (a
    // replay asked for after the page's first 20 seconds).
    hold(ms) { st.busyUntil = Math.max(st.busyUntil, now() + ms); },
  };

  // The sheen's band of light on a piece of glass (band: true): an element
  // of its own under the glass's words, a quarter size and scaled up (it's a
  // soft gradient), moved by transform, so the glass itself never repaints.
  // An SVG (a trend) can't hold one and keeps its light where it is.
  function bandOf(el) {
    if (!(el instanceof HTMLElement)) return null;
    let w = el.querySelector(':scope > .fx-sheen');
    if (!w) {
      w = document.createElement('i');
      w.className = 'fx-sheen';
      w.setAttribute('aria-hidden', 'true');
      w.appendChild(document.createElement('i'));
      el.classList.add('fx-shine');
      el.appendChild(w);
    }
    return { wrap: w, light: w.firstElementChild };
  }

  // ---- measuring (layout reads, only here) ----
  function measure() {
    st.vh = innerHeight;
    // The scenes' board is the stage's height (the large viewport, lvh).
    st.bh = stage?.clientHeight || innerHeight;
    const sy = scrollY;
    // A page with one scene can be its own section (the Rounds pages).
    const grps = [...(page.matches('[data-grp]') ? [page] : []), ...page.querySelectorAll('[data-grp]')];
    st.sections = grps.map((el) => {
      const r = el.getBoundingClientRect();
      // Places in the section a scene can time itself by (data-fx-mark).
      const marks = Object.fromEntries([...el.querySelectorAll('[data-fx-mark]')].map((m) => [m.dataset.fxMark, m.getBoundingClientRect().top + sy]));
      // Where a guided flick stops: the section's top its scroll margin down
      // the screen (a third of the way), as p. With Safari's bars showing the
      // screen is shorter than the margin's 30vh, so the stop comes a little
      // earlier; scenes time their moments to finish by it (info.stop).
      const margin = (typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).scrollMarginTop) : 0) || 0.3 * st.bh;
      return { el, id: el.dataset.grp, top: r.top + sy, h: r.height, marks, stop: 0.35 - margin / st.vh };
    });
    st.sceneEls = st.sections.map((s) => stage?.querySelector(`[data-scene="${s.id}"]`) ?? null);
    st.heroes = [...page.querySelectorAll('.grp-hero')].map((el) => {
      const r = el.getBoundingClientRect();
      return { el: el.querySelector('.grp-hero-in') ?? el, top: r.top + sy, h: r.height };
    });
    st.head = headSel ? page.querySelector(headSel) : null;
    st.sheen = (sheenSel ? [...page.querySelectorAll(sheenSel)] : []).map((el) => {
      const r = el.getBoundingClientRect();
      return { el, top: r.top + sy, h: r.height, band: band && motion ? bandOf(el) : null };
    });
    const nav = navSel ? page.querySelector(navSel) : null;
    if (nav !== st.nav) {
      st.nav = nav;
      nav?.addEventListener('scroll', () => { st.navX = nav.scrollLeft; }, { passive: true });
      // A swipe along the bar is the reader's: stop steering it until the page moves.
      nav?.addEventListener('touchstart', () => { st.navChase = false; }, { passive: true });
    }
    st.pill = nav?.querySelector('.nav-pill') ?? null;
    st.chips = nav ? [...nav.querySelectorAll('[data-jump]')].map((b) => ({ b, x: b.offsetLeft, w: b.offsetWidth, id: b.dataset.jump })) : [];
    if (nav) {
      // Where the bar sits before it sticks, and where it sticks.
      const pos = nav.style.position;
      nav.style.position = 'relative';
      st.navTop = nav.getBoundingClientRect().top + sy;
      nav.style.position = pos;
      st.navStick = parseFloat(getComputedStyle(nav).top) || 0;
      st.navW = nav.clientWidth;
      st.navMax = nav.scrollWidth - nav.clientWidth;
      st.navX = nav.scrollLeft;
    }
    try { onMeasure?.({ page, sy, vh: st.vh }); } catch (e) { console.warn('measure', e); }
  }

  // ---- the frame ----
  function frame(t) {
    st.raf = 0;
    if (st.dead) return;
    const dt = st.last ? Math.min(64, t - st.last) : 16;
    st.last = t;
    const raw = scrollY;
    const y0 = st.y;
    if (motion && guided) travel(raw, dt, t);
    // The backgrounds glide after the page, catching up in about a fifth of
    // a second (unless the stage is holding still through a jump).
    if (!st.held) st.y = motion ? mix(st.y, raw, 1 - Math.exp(-dt / 85)) : raw;
    if (Math.abs(st.y - raw) < 0.15 && !st.held) st.y = raw;
    if (st.y !== y0) st.dir = Math.sign(st.y - y0);
    if (motion && st.intro < 1) st.intro = clamp((t - st.t0) / 1500);
    apply(st.y, raw, t, dt);
    tickCounters(t);
    watchFps(dt, raw);
    // Keep going while the backgrounds catch up, numbers count, the page
    // opens, a scene plays on its own (the scorecard's pencil), a paced
    // moment catches up, the stage fades to where a jump landed, or the
    // category bar slides.
    const playing = (st.sceneBusy || st.pageBusy) && t < st.busyUntil;
    st.pageBusy = false;
    if (st.y !== raw || st.counters.length || st.intro < 1 || st.navBusy || playing || st.paceBusy || st.held || t - st.cutAt < CUT_MS + 40) {
      st.raf = requestAnimationFrame(frame);
    }
  }

  // Guided pages: how fast the page is travelling. A jump across the page
  // (faster than a flick) holds the stage still, so the scenes it passes
  // aren't woken for a frame each (each scene is several big layers for the
  // phone to draw); where it lands, the stage cuts to it and fades the
  // scene there in over the one it held (cutAt, under).
  const CUT_MS = 420;
  function travel(raw, dt, t) {
    const v = (Math.abs(raw - st.lastRaw) / Math.max(1, dt)) * (1000 / st.vh);
    st.lastRaw = raw;
    st.speed = mix(st.speed, v, 1 - Math.exp(-dt / 60));
    const held = holdStage(st.held, st.speed);
    // A jump in one go (an anchor, a scroll set from code) is as far, as fast.
    const leap = Math.abs(raw - st.y) > 1.2 * st.vh;
    if ((st.held && !held) || (!held && leap)) {
      st.held = false;
      if (Math.abs(raw - st.y) > 0.6 * st.vh) {
        st.under = st.sceneEls.map((el, i) => (el?.classList.contains('on') ? i : -1)).filter((i) => i >= 0);
        st.y = raw;
        st.cutAt = t;
      }
      return;
    }
    st.held = held;
  }
  const kick = () => { if (!st.raf && !st.dead) { st.last = 0; st.raf = requestAnimationFrame(frame); } };

  // A scene's moment, paced (info.pace): key names the value within the
  // scene, target is where the scroll puts it (0 to 1), ms the least time
  // it takes from 0 to 1. A scene coming into view as the page moves down
  // starts its moments from the beginning; one met scrolling back up shows
  // them done.
  let paceEl = null, paceDt = 0;
  function pace(key, target, ms) {
    const el = paceEl;
    if (!el) return target;
    const m = el._pace ?? (el._pace = new Map());
    const from = m.has(key) ? m.get(key) : el._paceFrom === 'end' ? target : 0;
    const v = paceStep(from, target, paceDt, ms);
    m.set(key, v);
    if (v !== target) st.paceBusy = true;
    return v;
  }
  const instant = (key, target) => target;

  function apply(y, raw, t, dt = 0) {
    const { vh } = st;
    const mixes = sceneMix(st.sections.map((s) => s.top), y, vh, 0.9, 0.35, firstFrom);
    const intro = ease.out3(st.intro);
    let busy = false;
    st.paceBusy = false;
    // Just after a jump: the scenes where it landed fade in over the ones the
    // stage held (which stay underneath until they're covered).
    const cut = t - st.cutAt < CUT_MS ? ease.smooth(clamp((t - st.cutAt) / CUT_MS)) : 1;
    if (cut >= 1) st.under = [];
    st.sections.forEach((s, i) => {
      const el = st.sceneEls[i];
      if (!el) return;
      const m = mixes[i];
      const on = m.in > 0 && m.out < 1;
      const beneath = !on && st.under.includes(i);
      if (beneath) { put(el, 'zIndex', '0'); return; }
      const was = el.classList.contains('on');
      put(el, 'visibility', on ? 'visible' : 'hidden');
      el.classList.toggle('on', on);
      put(el, 'zIndex', on && cut < 1 ? '1' : '');
      if (!on) return;
      if (!was) {
        // Coming into view: its paced moments start again (from the start
        // on the way down, done on the way back up).
        el._pace = null;
        el._paceFrom = st.mounted && st.dir < 0 ? 'end' : 'start';
      }
      const a = ease.smooth(m.in), o = ease.smooth(m.out);
      // Arriving: fades in over the last scene, settling from a little closer.
      // Leaving: sinks back and dims as the next one covers it.
      const fadeIn = (i === 0 ? intro : a) * (st.under.includes(i) ? 1 : cut);
      put(el, 'opacity', fadeIn.toFixed(3));
      // p: screen heights scrolled since this scene came in (its section's
      // top at 35% of the way down the screen).
      const p = (0.35 * vh - (s.top - y)) / vh;
      // mark(name): screen heights since the marked element's top passed
      // `at` of the way down the screen (negative before).
      const mark = motion
        ? (name, at = 0.6) => (s.marks[name] == null ? 0 : (at * vh - (s.marks[name] - y)) / vh)
        : () => 0;
      const info = motion
        ? { p, stop: s.stop, q: focusProgress(s.top, s.h, y, vh), scroll: y / vh, intro: i === 0 ? intro : 1, since: t - st.t0, arrive: a, leave: o, lite: st.lite, mark, pace }
        : { p: 0.2, stop: 0.05, q: 0.62, scroll: 0.3, intro: 1, since: 1e9, arrive: 1, leave: 0, still: true, mark, pace: instant };
      if (motion) {
        const sinks = scenes[s.id]?.sinks !== false, settles = scenes[s.id]?.settles !== false;
        const sc = (i === 0 ? mix(1.08, 1, intro) : settles ? mix(1.07, 1, a) : 1) * (sinks ? mix(1, 0.94, o) : 1);
        put(el, 'transform', `translate3d(0, ${(sinks ? o * -2.5 : 0).toFixed(2)}%, 0) scale(${sc.toFixed(4)})`);
      }
      paceEl = el; paceDt = dt;
      // A scene returns true while it's still playing by itself.
      try { if (scenes[s.id]?.update?.(el, helpers, info) === true) busy = true; } catch (e) { console.warn('scene', s.id, e); }
      paceEl = null;
    });
    st.mounted = true;
    st.sceneBusy = busy;

    // The category bar: its highlight slides between categories as they come
    // in, and the bar scrolls to keep it in view.
    if (st.pill && st.chips.length) {
      // (While the stage holds still through a jump, the highlight follows the page.)
      const spot = navSpot(st.held ? sceneMix(st.sections.map((s) => s.top), raw, vh, 0.9, 0.35, firstFrom) : mixes);
      // With Reduce Motion the highlight jumps from one category to the next.
      const i = spot.i, k = motion ? spot.t : Math.round(spot.t);
      const a = st.chips[i], b = st.chips[Math.min(i + 1, st.chips.length - 1)];
      const x = mix(a.x, b.x, k), w = mix(a.w, b.w, k);
      put(st.pill, 'transform', `translate3d(${x.toFixed(1)}px, 0, 0)`);
      put(st.pill, 'width', `${w.toFixed(1)}px`);
      const active = k > 0.5 ? Math.min(i + 1, st.chips.length - 1) : i;
      st.chips.forEach((c, j) => c.b.classList.toggle('on', j === active));
      st.navBusy = false;
      if (st.navChase && st.navMax > 0) {
        const want = clamp(x + w / 2 - st.navW / 2, 0, st.navMax);
        const d = want - st.navX;
        if (Math.abs(d) > 0.5) {
          st.navX += motion ? d * 0.2 : d;
          st.nav.scrollLeft = st.navX;
          st.navBusy = true;
        }
      }
    }
    // Once the bar sticks at the top, its glass carries on up under the status bar.
    const stuck = raw + st.navStick >= st.navTop - 0.5, scrolled = raw > 2;
    if (stuck !== st.stuck) { st.stuck = stuck; root.classList.toggle('fx-stuck', stuck); }
    if (scrolled !== st.scrolled) { st.scrolled = scrolled; root.classList.toggle('fx-scrolled', scrolled); }
    try { if (onFrame?.({ raw, y, vh, t, motion, intro: st.intro, put, putVar, page }) === true) st.pageBusy = true; } catch (e) { console.warn('frame', e); }

    if (!motion) return;
    // Headings drift a little slower than the page: a category's title lags
    // as it comes up the screen and catches up as its scene settles; the
    // page title lags and fades.
    for (const h of st.heroes) {
      const vy = h.top - raw;
      if (vy > vh + 40 || vy + h.h < -80) continue;
      const lag = clamp((vy - vh * 0.35) * 0.08, -12, 34);
      put(h.el, 'transform', `translate3d(0, ${lag.toFixed(1)}px, 0)`);
    }
    if (st.head) {
      const d = clamp(raw, 0, headFade[1] * 1.6);
      put(st.head, 'transform', d ? `translate3d(0, ${(d * headDrift).toFixed(1)}px, 0)` : 'none');
      put(st.head, 'opacity', (1 - span(d, headFade[0], headFade[1]) * 0.85).toFixed(3));
    }
    // The sheen: a light band that slides across the glass as it moves up the
    // screen. As a band of its own (band: true) it's moved, not repainted:
    // the same as the glass background's light, a gradient 260% the glass's
    // height whose top sits 160% × f above the glass's.
    if (!st.lite) {
      for (const g of st.sheen) {
        if (!st.visible.has(g.el)) continue;
        const f = clamp((g.top + g.h / 2 - raw) / vh, -0.2, 1.2);
        // (A flat translate: the light is a layer of its own only while its
        // glass is on screen, .fx-sheen.on.)
        if (g.band) put(g.band.light, 'transform', `translate(0, ${(-1.6 * g.h * f).toFixed(1)}px) scale(4)`);
        else putVar(g.el, '--sheen', f.toFixed(3));
      }
    }
  }

  // ---- counting up ----
  function countUp(el, from = null, dur = 1100, delay = 0) {
    const text = el._fxText ?? el.textContent;
    el._fxText = text;
    const parts = numberParts(text);
    if (!hasNumbers(parts) || el.children.length || from === text) return;
    const fromParts = from != null ? numberParts(from) : null;
    // A value that changed shape ("–" to "64%") just shows; only like for like moves.
    if (fromParts && !sameShape(fromParts, parts)) return;
    el.style.fontVariantNumeric = 'tabular-nums';
    st.counters = st.counters.filter((c) => c.el !== el);
    st.counters.push({ el, parts, fromParts, start: now() + delay, dur });
    el.textContent = countText(parts, 0, fromParts);
    kick();
  }
  function tickCounters(t) {
    if (!st.counters.length) return;
    st.counters = st.counters.filter((c) => {
      const f = clamp((t - c.start) / c.dur);
      c.el.textContent = countText(c.parts, f >= 1 ? 1 : ease.outExpo(f), c.fromParts);
      return f < 1;
    });
  }

  // ---- rising in ----
  const keyOf = (el) => el.dataset.fxKey;
  // A key that finds the same block after a redraw: its own (data-fx-id, a
  // round's card), its stat, or its kind and place in its category.
  function keyAll(targets) {
    const count = new Map();
    for (const el of targets) {
      if (el.dataset.fxId) { el.dataset.fxKey = el.dataset.fxId; continue; }
      if (el.dataset.metric) { el.dataset.fxKey = `m:${el.dataset.metric}`; continue; }
      const kind = `${el.closest('[data-grp]')?.dataset.grp ?? 'top'}:${el.tagName}.${el.classList[0] ?? ''}`;
      const n = count.get(kind) ?? 0;
      count.set(kind, n + 1);
      el.dataset.fxKey = `${kind}:${n}`;
    }
  }
  function reveal(el, delay) {
    el.classList.remove('fx-wait');
    st.seen.add(keyOf(el));
    if (!motion) return;
    el.animate([
      { opacity: 0, transform: 'translate3d(0, 26px, 0) scale(.965)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 900, delay, easing: RISE, fill: 'backwards' });
    inner(el, delay);
  }
  // What happens inside a block as it arrives: numbers count, a section's
  // title rises letter by letter, and whatever the page adds (opts.inner:
  // bars grow, dots land).
  const counted = (el) => (count ? (el.matches(count) ? [el] : [...el.querySelectorAll(count)]) : []);
  // grow(nodes, from, origin, step, dur): each node grows from the transform `from`.
  const grow = (d0) => (nodes, from, origin, step = 45, dur = 750) => [...nodes].forEach((n, j) => {
    if (origin) n.style.transformOrigin = origin(n);
    n.animate([{ transform: from }, { transform: 'none' }], { duration: dur, delay: d0 + Math.min(j * step, 500), easing: OUT, fill: 'backwards' });
  });
  function inner(el, delay) {
    const d0 = delay + 120;
    for (const n of counted(el)) countUp(n, null, 1150, d0);
    if (el.matches('.grp-hero')) {
      el.querySelectorAll('.ltr').forEach((s, j) => s.animate(
        [{ opacity: 0, transform: 'translate3d(0, .55em, 0) rotate(4deg)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
        { duration: 780, delay: delay + 80 + j * 32, easing: OUT, fill: 'backwards' },
      ));
      el.querySelectorAll('.grp-rule').forEach((r) => r.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 1100, delay: delay + 140, easing: OUT, fill: 'backwards' }));
      el.querySelectorAll('.grp-tag, .grp-num').forEach((n, j) => n.animate(
        [{ opacity: 0, transform: 'translate3d(0, 8px, 0)' }, { opacity: 1, transform: 'none' }],
        { duration: 700, delay: delay + 260 + j * 90, easing: OUT, fill: 'backwards' },
      ));
    }
    innerFx?.(el, delay, { d0, grow: grow(d0), countUp, OUT, RISE });
  }

  let io = null, seenIo = null;
  function watch() {
    io?.disconnect(); seenIo?.disconnect();
    const targets = revealSel ? [...page.querySelectorAll(revealSel)] : [];
    keyAll(targets);
    if (!motion || typeof IntersectionObserver === 'undefined') { targets.forEach((el) => el.classList.remove('fx-wait')); return; }
    for (const el of targets) {
      // Redrawn (Last 5 / Last 10 / All): what was on screen stays, its numbers move to the new values.
      if (st.seen.has(keyOf(el))) {
        el.classList.remove('fx-wait');
        const was = st.prior.get(keyOf(el));
        if (was) counted(el).forEach((n, j) => countUp(n, was[j] ?? null, 700, 0));
        continue;
      }
      el.classList.add('fx-wait');
    }
    io = new IntersectionObserver((entries) => {
      const arriving = entries.filter((e) => e.isIntersecting && e.target.classList.contains('fx-wait'))
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
      // Rows ripple in: the delay grows with each item arriving together.
      arriving.forEach((e, i) => { io.unobserve(e.target); reveal(e.target, stagger(i)); });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    targets.filter((el) => el.classList.contains('fx-wait')).forEach((el) => io.observe(el));
    // Which glass is on screen (for the sheen). A band of light is a layer of
    // its own only while its glass is on screen.
    st.visible.clear();
    seenIo = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) st.visible.add(e.target); else st.visible.delete(e.target);
        e.target.querySelector(':scope > .fx-sheen')?.classList.toggle('on', e.isIntersecting && !st.lite);
      }
      kick();
    }, { rootMargin: '10% 0px 10% 0px' });
    if (sheenSel) page.querySelectorAll(sheenSel).forEach((el) => seenIo.observe(el));
  }

  // ---- keeping smooth: lighter effects when the phone can't keep up ----
  function watchFps(dt, raw) {
    if (!motion || st.lite || st.intro < 1) return;
    if (Math.abs(raw - (st.fpsY ?? raw)) < 1) { st.fpsY = raw; return; }
    st.fpsY = raw;
    st.frames.push(dt);
    if (st.frames.length < 90) return;
    const sorted = [...st.frames].sort((a, b) => a - b);
    st.frames = [];
    if (sorted[Math.floor(sorted.length / 2)] > 30) {
      st.lite = true;
      root.classList.add('fx-lite');
      root.querySelectorAll('.fx-sheen.on').forEach((w) => w.classList.remove('on'));
      onLite?.();
    }
  }

  // ---- idle: the ambient drift pauses after a while with nothing moving ----
  let idleTimer = 0;
  const wake = () => {
    st.lastScroll = now();
    stage?.classList.remove('fx-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => stage?.classList.add('fx-idle'), 14000);
  };
  const onScroll = () => { st.navChase = true; wake(); kick(); };
  let resizeRaf = 0;
  const onResize = () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; measure(); kick(); });
  };
  const onVis = () => stage?.classList.toggle('fx-hidden', document.hidden);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onResize);
  addEventListener('touchstart', wake, { passive: true });
  document.addEventListener('visibilitychange', onVis);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  ro?.observe(page);
  document.fonts?.ready?.then(() => { if (!st.dead) onResize(); });

  function refresh() {
    const p = root.querySelector(pageSel);
    if (p && p !== page) { page = p; ro?.disconnect(); ro?.observe(page); }
    measure();
    watch();
    st.y = scrollY;
    st.lastRaw = scrollY;
    // Set the scenes straight away, so a redrawn stage never shows a blank frame.
    apply(st.y, st.y, now());
    wake();
    kick();
  }
  refresh();
  if (stage && motion) stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });

  return {
    refresh,
    // Before the page is redrawn: note the numbers on screen, to move them to the new ones.
    before() {
      st.prior.clear();
      for (const el of page.querySelectorAll('[data-fx-key]')) {
        st.prior.set(el.dataset.fxKey, counted(el).map((n) => n._fxText ?? n.textContent));
      }
      st.counters = [];
    },
    destroy() {
      st.dead = true;
      snapRoot?.classList.remove('fx-guided');
      cancelAnimationFrame(st.raf);
      clearTimeout(idleTimer);
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onResize);
      removeEventListener('touchstart', wake);
      document.removeEventListener('visibilitychange', onVis);
      ro?.disconnect(); io?.disconnect(); seenIo?.disconnect();
    },
  };
}
