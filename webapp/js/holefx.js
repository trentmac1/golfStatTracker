// In-round motion (0.24.0): the small moves on the hole screen
// (views/hole.js). Nothing moves by itself: each move answers something the
// player did or a new GPS reading. The distances roll to their new values,
// the hole number rolls over to the next hole's, Mark ball fills as the GPS
// readings come in and ticks when the shot is saved, new shots rise into the
// list, counts flip, and a birdie or better sparkles once. Reduce Motion turns
// it all off (the fill still shows, in steps).
import { reducedMotion } from './motion.js';

const OUT = 'cubic-bezier(.2,.8,.25,1)';
const can = () => !reducedMotion() && typeof Element !== 'undefined' && 'animate' in Element.prototype;

// A number that rolls to its new value over ms (a distance as GPS readings
// come in). The first value, a jump of under half a unit or Reduce Motion
// just sets it.
export function tweenNumber(el, to, { ms = 450, fmt = (v) => String(Math.round(v)) } = {}) {
  if (!el) return;
  const from = el._num;
  el._num = to;
  if (el._raf) cancelAnimationFrame(el._raf);
  el._raf = 0;
  const ok = (v) => v != null && Number.isFinite(v);
  if (!ok(to)) { el.textContent = '–'; return; }
  if (!ok(from) || Math.abs(to - from) < 0.5 || !can() || typeof requestAnimationFrame === 'undefined') { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms));
    el.textContent = fmt(from + (to - from) * (1 - (1 - k) ** 3));
    el._raf = k < 1 ? requestAnimationFrame(step) : 0;
  };
  el._raf = requestAnimationFrame(step);
}

// The hole number in the header rolls over from the last hole shown in this
// round: up going forward, down going back. The header itself stays put while
// the map and the sheet slide (motion.js, .fx-slide).
let shown = null; // { round, n, label, at }
export function rollHoleNumber(box, roundId, n, label, dir) {
  const was = shown?.round === roundId && Date.now() - shown.at < 60 * 60e3 ? shown : null;
  shown = { round: roundId, n, label, at: Date.now() };
  if (!box || !was || was.n === n || !can()) return;
  const cur = box.querySelector('b');
  const old = document.createElement('b');
  old.className = 'hn-old';
  old.setAttribute('aria-hidden', 'true');
  old.textContent = was.label;
  box.append(old);
  const d = dir < 0 ? -1 : 1;
  const opts = { duration: 560, easing: OUT };
  cur?.animate([{ transform: `translate3d(0, ${d * 72}%, 0)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { ...opts, fill: 'backwards' });
  const a = old.animate([{ transform: 'none', opacity: 1 }, { transform: `translate3d(0, ${-d * 72}%, 0)`, opacity: 0 }], { ...opts, fill: 'forwards' });
  a.finished.then(() => old.remove(), () => old.remove());
}

// Mark ball and On green: a lighter fill sweeps across the button as GPS
// readings come in (k of want), creeping on with time so it never looks
// stuck; on success it fills and a tick pops in. Returns { fix(k), end(ok) }.
export function progress(btn, { want = 4, maxMs = 6000 } = {}) {
  if (!btn) return { fix() {}, end() {} };
  const t0 = performance.now();
  let k = 0, raf = 0, over = false;
  const set = (v) => btn.style.setProperty('--prog', Math.max(0, Math.min(1, v)).toFixed(3));
  const moving = can() && typeof requestAnimationFrame !== 'undefined';
  const tick = () => {
    set(Math.max(Math.min(0.9, (performance.now() - t0) / maxMs), Math.min(0.96, k / want)));
    raf = over ? 0 : requestAnimationFrame(tick);
  };
  btn.classList.remove('done');
  btn.classList.add('prog');
  set(0);
  if (moving) raf = requestAnimationFrame(tick);
  return {
    fix(n) { k = n; if (!moving) set(Math.min(0.96, k / want)); },
    end(ok) {
      over = true;
      if (raf) cancelAnimationFrame(raf);
      if (!ok) { btn.classList.remove('prog'); set(0); return; }
      set(1);
      btn.classList.add('done');
      setTimeout(() => { btn.classList.remove('prog'); set(0); }, 700);
      setTimeout(() => btn.classList.remove('done'), 1300);
    },
  };
}

// New rows rise into a list, one after another.
export function riseIn(els, delay = 0) {
  if (!can()) return;
  [...els].forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translate3d(0, 16px, 0) scale(.97)' }, { opacity: 1, transform: 'none' }],
    { duration: 460, delay: delay + i * 60, easing: OUT, fill: 'backwards' },
  ));
}

// A count that went up rolls in from below; one that went down, from above.
export function flip(el, dir) {
  if (!el || !dir || !can()) return;
  el.animate([{ transform: `translate3d(0, ${dir > 0 ? 55 : -55}%, 0)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: OUT });
}

// A score that changed lands with a little spring.
export function pop(el) {
  if (!el || !can()) return;
  el.animate([
    { transform: 'scale(.55)', opacity: 0 },
    { transform: 'scale(1.16)', opacity: 1, offset: 0.55 },
    { transform: 'none', opacity: 1 },
  ], { duration: 560, easing: 'cubic-bezier(.25,.8,.3,1)' });
}

// A birdie or better: a burst of sparks from the score, once.
export function sparkle(el, n = 12) {
  if (!el || !can()) return;
  const box = document.createElement('span');
  box.className = 'sparkle';
  box.setAttribute('aria-hidden', 'true');
  el.append(box);
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    if (i % 3 === 0) s.className = 'big';
    box.append(s);
    const a = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const r = 24 + Math.random() * 22;
    s.animate([
      { transform: 'translate3d(0, 0, 0) scale(.2)', opacity: 1 },
      { transform: `translate3d(${(Math.cos(a) * r).toFixed(1)}px, ${(Math.sin(a) * r).toFixed(1)}px, 0) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate3d(${(Math.cos(a) * r * 1.25).toFixed(1)}px, ${(Math.sin(a) * r * 1.25 + 6).toFixed(1)}px, 0) scale(.4)`, opacity: 0 },
    ], { duration: 820 + Math.random() * 260, delay: 80, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'both' });
  }
  setTimeout(() => box.remove(), 1400);
}

// The header's height (it holds the tracker line on a tracker round) as
// --hh on the hole, so the map can run up under the header, and whether the
// sheet has covered the map (then the header shows the distance).
export function mountHoleChrome(hole, { onHeight, onCovered, showAt = 120 } = {}) {
  const head = hole.querySelector('.hole-head');
  const sheet = hole.querySelector('.hole-sheet');
  let hh = head?.offsetHeight || 0;
  if (hh) hole.style.setProperty('--hh', `${hh}px`);
  const ro = head && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
    const h = head.offsetHeight;
    if (!h || Math.abs(h - hh) < 1) return;
    hh = h;
    hole.style.setProperty('--hh', `${h}px`);
    onHeight?.(h);
  }) : null;
  ro?.observe(head);
  let covered = null, raf = 0;
  const set = (v) => {
    if (v === covered) return;
    covered = v;
    hole.classList.toggle('covered', v);
    onCovered?.(v);
  };
  const check = () => {
    raf = 0;
    if (!sheet || hole.classList.contains('map-full')) { set(false); return; }
    set(sheet.getBoundingClientRect().top - hh < showAt);
  };
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
  addEventListener('scroll', onScroll, { passive: true });
  check();
  return {
    hh: () => hh,
    check,
    destroy() { ro?.disconnect(); removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); },
  };
}
