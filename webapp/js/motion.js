// Motion (0.15.0): screen changes, the tab bar's sliding marker, segmented
// selectors whose highlight slides to the new choice, and the genie that
// opens the scorecard from a round. Trays (sheets) slide up in ui.js and CSS.
// Everything here is decoration: if an animation can't run, the screen
// still shows straight away. Reduced motion (iOS Settings) turns it all off.

export const reducedMotion = () => {
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

const canAnimate = () => !reducedMotion() && typeof Element !== 'undefined' && 'animate' in Element.prototype;

// ---------- tab bar ----------
const TABS = ['home', 'rounds', 'stats', 'courses', 'settings'];

// Moves the marker under the tab bar to the open tab.
export function placeTabInk(tab) {
  const bar = document.querySelector('.tabbar');
  if (!bar) return;
  let ink = bar.querySelector('.tab-ink');
  if (!ink) {
    ink = document.createElement('span');
    ink.className = 'tab-ink';
    ink.setAttribute('aria-hidden', 'true');
    bar.appendChild(ink);
  }
  const i = TABS.indexOf(tab);
  ink.hidden = i < 0;
  if (i < 0) return;
  // The first placement (or one after the bar was hidden) doesn't slide in from 0.
  const fresh = !ink.dataset.at;
  if (fresh) ink.style.transition = 'none';
  ink.style.transform = `translateX(${i * 100}%)`;
  ink.dataset.at = String(i);
  if (fresh) { void ink.offsetWidth; ink.style.transition = ''; }
}

// ---------- screen changes ----------
let lastHash = null;
let lastTab = null;
let genieFrom = null; // where the tap that opened the scorecard was

const HOLE = /^#\/round\/([^/]+)\/hole\/(\d+)$/;
const CARD = /^#\/round\/([^/]+)\/card$/;
const REVIEW = /^#\/round\/([^/]+)\/review\/(\d+)(?:\?.*)?$/;
const HOME = /^#?\/?$/;
let holeStep = null; // +1 / -1 from the last next / previous hole tap

// Remember the button that leads to a scorecard, so the genie comes out of it.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const step = e.target.closest?.('[data-a="next"], [aria-label="Next hole"]') ? 1
      : e.target.closest?.('[data-a="prev"], [aria-label="Previous hole"]') ? -1 : 0;
    if (step) holeStep = { step, at: Date.now() };
    const a = e.target.closest?.('a[href*="/card"], a[href*="/hole/"], a[href*="/review/"], [data-a="next"]');
    if (!a) return;
    const r = a.getBoundingClientRect();
    genieFrom = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, at: Date.now() };
  }, true);
}

// How a screen change should look: 'left' / 'right' between tabs and
// between holes (step: +1 next, -1 previous, else by hole number), 'genie'
// from a round's hole to its scorecard, 'ungenie' (the screen shrinks into
// the tapped hole) from a scorecard or a home hole preview into a hole,
// otherwise 'fade'.
export function transitionFor(fromHash, toHash, fromTab, toTab, step = 0) {
  if (fromHash == null) return null;
  const h = fromHash.match(HOLE), c = toHash.match(CARD);
  if (h && c && h[1] === c[1]) return 'genie';
  const into = toHash.match(HOLE) ?? toHash.match(REVIEW);
  const fromCard = fromHash.match(CARD);
  if (into && fromCard && fromCard[1] === into[1]) return 'ungenie';
  if (into && HOME.test(fromHash) && toHash.match(REVIEW)) return 'ungenie';
  const was = fromHash.match(HOLE) ?? fromHash.match(REVIEW);
  if (was && into && was[1] === into[1] && (fromHash.match(HOLE) ? 'h' : 'r') === (toHash.match(HOLE) ? 'h' : 'r')) {
    const d = step || Math.sign(Number(into[2]) - Number(was[2]));
    if (d) return d > 0 ? 'left' : 'right';
  }
  const a = TABS.indexOf(fromTab), b = TABS.indexOf(toTab);
  if (a >= 0 && b >= 0 && a !== b) return b > a ? 'left' : 'right';
  return 'fade';
}

// Called by the router once the new screen has drawn.
const stepNow = () => (holeStep && Date.now() - holeStep.at < 3000 ? holeStep.step : 0);

// Called by the router before the old screen is taken away. For 'ungenie'
// the old screen is kept on top and shrinks into the hole that was tapped.
export function leaveView(oldEl, toHash, toTab) {
  if (!oldEl || !canAnimate()) return;
  if (transitionFor(lastHash, toHash, lastTab, toTab, stepNow()) !== 'ungenie') return;
  const W = innerWidth, H = innerHeight;
  const from = genieFrom && Date.now() - genieFrom.at < 5000 ? genieFrom : { x: W / 2, y: H / 2, w: 60 };
  genieFrom = null;
  const bx = Math.max(0, Math.min(W, from.x)), by = Math.max(0, Math.min(H, from.y));
  const bw = Math.max(30, Math.min(W, from.w));
  const box = document.createElement('div');
  box.className = 'genie-leave';
  box.setAttribute('aria-hidden', 'true');
  // A still copy: no ids (the new screen looks things up by id), no taps.
  for (const x of oldEl.querySelectorAll('[id]')) x.removeAttribute('id');
  oldEl.style.transform = `translateY(${-scrollY}px)`;
  box.appendChild(oldEl);
  document.body.appendChild(box);
  const frames = [];
  const N = 16;
  for (let i = 0; i <= N; i++) frames.push({ clipPath: genieShape(1 - i / N, W, H, bx, by, bw), offset: i / N });
  frames[0].clipPath = `polygon(0px 0px, ${W}px 0px, ${W}px ${H}px, 0px ${H}px)`;
  try {
    const a = box.animate(frames, { duration: 560, easing: 'cubic-bezier(.55,0,.6,1)' });
    box.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0.3 }], { duration: 560 });
    a.finished.catch(() => {}).then(() => box.remove());
  } catch { box.remove(); }
}

export function enterView(el, hash, tab) {
  let kind = transitionFor(lastHash, hash, lastTab, tab, stepNow());
  lastHash = hash; lastTab = tab; holeStep = null;
  if (!kind || !canAnimate()) return;
  if (kind === 'genie') { genie(el); return; }
  if (kind === 'ungenie') {
    // The hole screen only fades in (no transform under its map).
    const grow = el.querySelector('.hole') ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }];
    el.animate(grow, { duration: 420, delay: 120, easing: 'ease-out', fill: 'backwards' });
    return;
  }
  // The full-screen map only fades: a transform would move its fixed bars.
  if (el.querySelector('.map-full')) kind = 'fade';
  if (kind === 'fade') {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    return;
  }
  const dx = (kind === 'left' ? 1 : -1) * (tab ? 42 : 70);
  el.animate([
    { transform: `translateX(${dx}px)`, opacity: 0 },
    { transform: 'none', opacity: 1 },
  ], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
}

// ---------- genie ----------
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// The clip-path polygon for one frame of the genie, p from 0 (all inside
// the button at bx, by) to 1 (the whole screen, W × H). The sides curve in
// towards the button, like a cloth pulled out of it.
export function genieShape(p, W, H, bx, by, bw, rows = 14) {
  const top = by * (1 - smooth(Math.min(1, p / 0.75)));        // the top edge rises first
  const bottom = by + (H - by) * smooth((p - 0.25) / 0.75);     // the foot widens later
  const squeeze = 1 - smooth((p - 0.15) / 0.85);                // how tightly the sides pinch in
  const left = [], right = [];
  for (let i = 0; i <= rows; i++) {
    const f = i / rows;
    const y = top + (bottom - top) * f;
    // Rows nearer the button pinch in more.
    const pinch = squeeze * (squeeze + (1 - squeeze) * smooth(f));
    const half = W / 2 + (bw / 2 - W / 2) * pinch;
    const cx = W / 2 + (bx - W / 2) * pinch;
    left.push(`${(cx - half).toFixed(1)}px ${y.toFixed(1)}px`);
    right.push(`${(cx + half).toFixed(1)}px ${y.toFixed(1)}px`);
  }
  return `polygon(${[...left, ...right.reverse()].join(', ')})`;
}

function genie(el) {
  const W = innerWidth, H = innerHeight;
  const from = genieFrom && Date.now() - genieFrom.at < 5000 ? genieFrom : { x: W / 2, y: H - 40, w: 120 };
  genieFrom = null;
  const bx = Math.max(0, Math.min(W, from.x)), by = Math.max(0, Math.min(H, from.y));
  const bw = Math.max(40, Math.min(W, from.w));
  const frames = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const p = i / N;
    frames.push({ clipPath: genieShape(p, W, H, bx, by, bw), offset: p });
  }
  frames[N].clipPath = `polygon(0px 0px, ${W}px 0px, ${W}px ${H}px, 0px ${H}px)`;
  try {
    const a = el.animate(frames, { duration: 640, easing: 'cubic-bezier(.45,.05,.35,1)' });
    el.style.willChange = 'clip-path';
    a.finished.catch(() => {}).then(() => { el.style.willChange = ''; });
    el.animate([{ opacity: 0.4 }, { opacity: 1, offset: 0.35 }, { opacity: 1 }], { duration: 640 });
  } catch { /* no clip-path animation: the card just shows */ }
}

// ---------- segmented selectors ----------
// A tap on a .seg button notes where the highlight is. Views redraw after
// saving, so once the new choice shows (on the same row or a redrawn copy
// of it), a pill slides from the old place to the new one.
function segRoot(seg) { return seg.closest('dialog') ?? document.getElementById('main') ?? document.body; }

function findSeg(note) {
  if (note.seg.isConnected) return note.seg;
  let best = null, bestD = 40;
  for (const s of note.root.querySelectorAll('.seg')) {
    const r = s.getBoundingClientRect();
    const d = Math.abs(r.top - note.rect.top) + Math.abs(r.left - note.rect.left) + Math.abs(r.width - note.rect.width);
    if (d < bestD) { best = s; bestD = d; }
  }
  return best;
}

function slidePill(seg, from, to, color) {
  seg.querySelector(':scope > .seg-pill')?.remove();
  const pill = document.createElement('span');
  pill.className = 'seg-pill';
  pill.setAttribute('aria-hidden', 'true');
  Object.assign(pill.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`, background: color });
  seg.classList.add('seg-sliding');
  seg.prepend(pill);
  const a = pill.animate([
    { transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` },
    { transform: 'none' },
  ], { duration: 280, easing: 'cubic-bezier(.3,1.25,.5,1)' });
  const done = () => { pill.remove(); if (!seg.querySelector(':scope > .seg-pill')) seg.classList.remove('seg-sliding'); };
  a.finished.then(done, done);
}

function relRect(el, seg) {
  const a = el.getBoundingClientRect(), b = seg.getBoundingClientRect();
  return { left: a.left - b.left - seg.clientLeft, top: a.top - b.top - seg.clientTop, width: a.width, height: a.height };
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.seg button');
    if (!btn || !canAnimate()) return;
    const seg = btn.parentElement;
    const on = seg.querySelector(':scope > button.on');
    if (!on || on === btn) return;
    const note = { seg, root: segRoot(seg), rect: seg.getBoundingClientRect(), from: relRect(on, seg), index: [...seg.children].filter((c) => c.tagName === 'BUTTON').indexOf(on) };
    const t0 = performance.now();
    const look = () => {
      const s = findSeg(note);
      const now = s?.querySelector(':scope > button.on');
      const idx = now ? [...s.children].filter((c) => c.tagName === 'BUTTON').indexOf(now) : -1;
      if (now && idx !== note.index) {
        const color = getComputedStyle(now).backgroundColor;
        slidePill(s, note.from, relRect(now, s), color);
        return;
      }
      if (performance.now() - t0 < 600) requestAnimationFrame(look);
    };
    // After the view's own click handler has run (it may await a save).
    queueMicrotask(() => requestAnimationFrame(look));
  }, true);
}
