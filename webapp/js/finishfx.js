// The round's finish (0.29.0): its motion. The ceremony on the card, then
// the page's scroll motion (the shared engine, scrollfx.js).
//
// The ceremony, about six seconds, all of it worked out from one clock so a
// tap can skip to the end or play it again:
//   the card swings up out of the table to face you; the scores are written
//   in hole by hole and ringed (circles under par, boxes over); the golf
//   pencil comes in and totals the nines, writes the total as it counts up
//   and underlines it, signs the card in the player's own hand (at the speed
//   it was signed) and goes; the club's stamp comes down on the card with a
//   thud. With no signature saved, the pencil waits at the line with "Sign
//   your card". A round's finish opened again later shows the card already
//   signed and stamped. Reduce Motion: the finished card, no motion.
import { mountScrollFx, EASE_OUT, clamp, span, ease, mix, numberParts, countText } from './scrollfx.js';
import { reducedMotion } from './motion.js';
import { replayPlan, strokeAt } from './signature.js';
import { vibrate } from './ui.js';
import { C, PENCIL_LEN } from './views/finishart.js';

// ---------- timing (ms) ----------
export const T0 = {
  wait: 140, enter: 1100,      // the card swings up (once the screen is in)
  ink: 560, step: 34, nine: 120, inkDur: 420,   // each score written in
  ring: 250, ring2: 150, ringDur: 420,           // and ringed
  putt: 170, puttDur: 380,
  penIn: 1040, travel: 380, hop: 250,            // the pencil's moves
  nineDur: 360, totalDur: 640, toPar: 380,       // what it writes
  ul: 150, ulHop: 50, toSig: 320,
  leave: 440, lag: 230, drop: 270, settle: 600,  // the stamp
};
const WRITE_A = -48;
const springy = (u) => (u >= 1 ? 1 : 1 - Math.exp(-6.2 * u) * Math.cos(7.4 * u));
// The card's swing up: past upright a little, and back.
const swing = (u) => (u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(6 * u));

// The pencil's point writing a number centred at (x, y), w wide and h high
// (card units): along the digits with a loop for each.
export function scribble(x, y, w, h, digits = 2) {
  return (u) => ({
    x: x - w / 2 + w * u + 1.4 * Math.sin(u * Math.PI * 2 * digits * 1.5),
    y: y - h * 0.08 + h * 0.34 * Math.sin(u * Math.PI * 2 * digits * 1.15 + 0.6),
  });
}
const angleAt = (x) => WRITE_A + ((x - C.W / 2) / C.W) * 10;
const pose = (p, lift = 0, op = 1) => ({ x: p.x, y: p.y, a: angleAt(p.x), lift, op });

// The ceremony's plan: when each score is written in and ringed, and the
// pencil's path as a list of segments (move, write, line, sign, wait,
// leave) with their times. geo: { cells: [{ i }], nines: [{ k, x, y, w }],
// total: { x, y, w }, uls: [path], sigs: [path], sigBox }, plan: the
// signature's replayPlan (null for none); ask: no signature yet (the pencil
// waits at the line).
export function buildTimeline(geo, plan, { ask = false, H = 300 } = {}) {
  const t = T0;
  const ink = new Map(geo.cells.map((c) => [c.i, t.ink + c.i * t.step + Math.floor(c.i / 9) * t.nine]));
  const segs = [];
  const OFF = { x: C.W + 80, y: -70, a: -24, lift: 1, op: 0 };
  let now = t.penIn, cur = OFF;
  const move = (to, dur, liftMax = 0.75) => { segs.push({ kind: 'move', t0: now, t1: now + dur, a: cur, b: to, liftMax }); now += dur; cur = to; };
  const write = (f, dur, key) => { move(pose(f(0)), segs.length ? t.hop : t.travel); segs.push({ kind: 'write', t0: now, t1: now + dur, f, key }); now += dur; cur = pose(f(1)); };
  const nines = {};
  for (const n of geo.nines) {
    write(scribble(n.x, n.y, n.w, 14, 2), t.nineDur, `nine${n.k}`);
    nines[n.k] = { t0: segs.at(-1).t0, t1: segs.at(-1).t1 };
  }
  write(scribble(geo.total.x, geo.total.y, geo.total.w, 24, 2), t.totalDur, 'total');
  const total = { t0: segs.at(-1).t0, t1: segs.at(-1).t1 };
  const toPar = { t0: total.t1, t1: total.t1 + t.toPar };
  // Two strokes under the total.
  const uls = [];
  geo.uls.forEach((p, i) => {
    move(pose(p.at(0)), i ? t.ulHop : t.hop * 0.6, 0.3);
    segs.push({ kind: 'line', t0: now, t1: now + t.ul, path: p, i });
    uls.push({ t0: now, t1: now + t.ul });
    now += t.ul;
    cur = pose(p.at(1));
  });
  // The signature: to its first stroke, then written; or the pencil waits.
  const sb = geo.sigBox;
  let sign = null, wait = null;
  if (plan && geo.sigs.length) {
    move(pose(geo.sigs[0].at(0)), t.toSig, 0.6);
    sign = { t0: now, t1: now + plan.total };
    segs.push({ kind: 'sign', t0: now, t1: now + plan.total, plan, paths: geo.sigs });
    now += plan.total;
    cur = pose(geo.sigs.at(-1).at(1));
  } else if (ask) {
    const hover = pose({ x: sb.x + 10, y: sb.y + sb.h * 0.62 }, 0.55);
    move(hover, t.toSig, 0.6);
    wait = now;
    segs.push({ kind: 'wait', t0: now, t1: now + 1, at: hover });
    now += 1;
  }
  // Off up to the right, the way it came, clear of where the stamp comes down.
  const away = { x: C.W + 90, y: Math.max(-40, sb.y - 150), a: angleAt(C.W) - 6, lift: 1, op: 0 };
  segs.push({ kind: 'leave', t0: now, t1: now + t.leave, a: cur, b: away });
  const leave = { t0: now, t1: now + t.leave };
  const stamp0 = now + t.lag, impact = stamp0 + t.drop;
  return { ink, segs, nines, total, toPar, uls, sign, wait, leave, stamp0, impact, end: impact + t.settle };
}

// Where the pencil is at time t: { x, y, a (degrees), lift (0 on the card,
// 1 high off it), op }, or null when it's away.
export function pencilAt(tl, t, now = 0) {
  const { segs } = tl;
  if (!segs.length || t < segs[0].t0 || t >= segs.at(-1).t1) return null;
  const s = segs.find((x) => t < x.t1) ?? segs.at(-1);
  const u = clamp((t - s.t0) / Math.max(1, s.t1 - s.t0));
  if (s.kind === 'move' || s.kind === 'leave') {
    const e = s.kind === 'leave' ? ease.inOut3(u) : ease.inOut3(u);
    const lift = s.kind === 'leave' ? mix(s.a.lift, 1, ease.out3(u)) : Math.max(mix(s.a.lift, s.b.lift, e), Math.sin(Math.PI * u) * s.liftMax);
    const op = s.kind === 'leave' ? 1 - span(u, 0.55, 1) : mix(s.a.op ?? 1, s.b.op ?? 1, span(u, 0, 0.35));
    return { x: mix(s.a.x, s.b.x, e), y: mix(s.a.y, s.b.y, e), a: mix(s.a.a, s.b.a, e), lift, op };
  }
  if (s.kind === 'write') return pose(s.f(u));
  if (s.kind === 'line') return pose(s.path.at(ease.inOut3(u)));
  if (s.kind === 'wait') {
    // Hovering over the line: a slow bob.
    const b = Math.sin(now / 520);
    return { ...s.at, y: s.at.y - 2 + b * 1.6, lift: 0.5 + b * 0.08 };
  }
  if (s.kind === 'sign') {
    const tt = t - s.t0, { plan, paths } = s;
    for (let i = 0; i < plan.strokes.length; i++) {
      const k = plan.strokes[i], next = plan.strokes[i + 1];
      if (tt <= k.end || !next) return pose(paths[i].at(strokeAt(plan, i, tt)));
      if (tt < next.start) {
        // Between strokes: lifted a little, across to the next one.
        const v = (tt - k.end) / Math.max(1, next.start - k.end);
        const a = paths[i].at(1), b = paths[i + 1].at(0), e = ease.inOut3(v);
        return pose({ x: mix(a.x, b.x, e), y: mix(a.y, b.y, e) }, Math.sin(Math.PI * v) * 0.32);
      }
    }
  }
  return null;
}

// A path's points by how far along it (0 to 1), in its drawing's units.
function along(el) {
  let len = 0;
  try { len = el.getTotalLength(); } catch { len = 0; }
  return {
    el,
    at(f) {
      try { const p = el.getPointAtLength(len * clamp(f)); return { x: p.x, y: p.y }; } catch { return { x: 0, y: 0 }; }
    },
  };
}

// ---------- the ceremony ----------
// stage: the .fin-stage (the card, the pencil); L: the card's layout
// (finishart.js cardLayout); sig: the saved signature or null.
// mode: 'fresh' (just finished: the whole ceremony), 'again' (opened later:
// the card settles, already written, signed and stamped).
// onWait(on): the pencil is waiting for a signature (show Sign your card);
// onEnd(): the ceremony is over (the verdict rises).
export function mountCeremony(stage, { L, sig = null, mode = 'fresh', best = false, onWait, onEnd } = {}) {
  const motion = !reducedMotion() && typeof Element !== 'undefined' && 'animate' in Element.prototype;
  const card = stage.querySelector('.fin-card');
  const pencil = stage.querySelector('.fin-pencil'), shade = stage.querySelector('.fin-pencil-sh');
  const stamp = card.querySelector('.fin-stamp');
  const stInk = stamp?.querySelector('.fin-st-ink'), stSh = stamp?.querySelector('.fin-st-sh'), stRing = stamp?.querySelector('.fin-st-ring');
  const turn = parseFloat(stamp?.style.getPropertyValue('--turn')) || -16;
  const q = (sel) => [...card.querySelectorAll(sel)];
  const scores = q('.fin-sc').map((g) => ({ i: Number(g.dataset.i), el: g.querySelector('text') }));
  const marks = q('.fin-mk').map((el) => ({ i: Number(el.dataset.i), j: Number(el.dataset.j), el }));
  const putts = q('.fin-pt[data-i]').map((el) => ({ i: Number(el.dataset.i), el }));
  const bputts = q('.fin-pt[data-bp]').map((el) => ({ k: Number(el.dataset.bp), el }));
  const nineEls = q('.fin-bt').map((g) => { const el = g.querySelector('text'); return { k: Number(g.dataset.b), el, parts: numberParts(el.textContent) }; });
  const totalEl = card.querySelector('.fin-total text');
  const totalParts = numberParts(totalEl?.textContent ?? '');
  const toParEl = card.querySelector('.fin-tp');
  const ulEls = q('.fin-ul');
  let sigEls = q('.fin-sig path');

  // Style writes, skipped when unchanged.
  const put = (el, prop, v) => {
    if (!el) return;
    const c = el._fin ?? (el._fin = {});
    if (c[prop] === v) return;
    c[prop] = v;
    el.style[prop] = v;
  };
  const text = (el, v) => { if (el && el._finText !== v) { el._finText = v; el.textContent = v; } };

  let declined = false, tl = null, plan = null, t = 0, last = 0, raf = 0, entry = 0, state = 'playing', only = null, waitedAt = 0;
  let thudDone = false, ended = false;
  const geo = () => {
    const nines = L.one ? [] : L.blocks.filter((b) => b.any).map((b) => ({ k: b.k, x: C.x0 + C.lab + C.col * 9 + C.tot / 2, y: b.rows.score + C.score / 2, w: 17 }));
    return {
      cells: L.blocks.flatMap((b) => b.cells.map((c) => ({ i: c.i }))),
      nines,
      total: { x: L.total.x, y: L.total.y, w: 30 },
      uls: ulEls.map(along),
      sigs: sigEls.map(along),
      sigBox: L.sigBox,
    };
  };
  const build = () => {
    plan = sig ? replayPlan(sig) : null;
    tl = buildTimeline(geo(), plan, { ask: !sig && !declined, H: L.H });
  };
  build();

  // ---- drawing one moment ----
  function draw(now) {
    const tAll = only ? tl.end : t;   // everything but the pencil and the signature
    // The card: up out of the table, then (as the stamp lands) a thud.
    if (motion) {
      const u = clamp((entry - T0.wait) / T0.enter);
      if (u < 1) {
        const s = swing(u), o = ease.out3(u);
        put(card, 'transform', `perspective(1000px) translate3d(0, ${((1 - s) * 120).toFixed(2)}px, 0) rotateX(${((1 - s) * 62).toFixed(2)}deg) scale(${(0.88 + 0.12 * o).toFixed(4)})`);
        put(card, 'opacity', clamp((entry - T0.wait) / 240).toFixed(3));
      } else if (!only && tAll >= tl.impact && tAll < tl.impact + 520 && !thudDone) {
        const v = (tAll - tl.impact) / 520, d = Math.exp(-v * 6) * Math.cos(v * 10);
        put(card, 'transform', `translate3d(0, ${(2.4 * d).toFixed(2)}px, 0) scale(${(1 - 0.009 * d).toFixed(4)})`);
        put(card, 'opacity', '1');
      } else {
        put(card, 'transform', 'none');
        put(card, 'opacity', '1');
      }
    }
    // The scores, written in one by one, then ringed; the putts under them.
    for (const s of scores) {
      const a = tl.ink.get(s.i) ?? 0, e = ease.out3(span(tAll, a, a + T0.inkDur));
      put(s.el, 'opacity', clamp(e * 1.7).toFixed(3));
      put(s.el, 'transform', e >= 1 ? 'none' : `translate(0px, ${((1 - e) * 4).toFixed(2)}px) scale(${(0.74 + 0.26 * e).toFixed(3)})`);
    }
    for (const m of marks) {
      const a = (tl.ink.get(m.i) ?? 0) + T0.ring + m.j * T0.ring2, f = ease.inOut3(span(tAll, a, a + T0.ringDur));
      put(m.el, 'strokeDashoffset', (1 - f).toFixed(4));
      put(m.el, 'opacity', f > 0 ? '1' : '0');
    }
    for (const p of putts) {
      const a = (tl.ink.get(p.i) ?? 0) + T0.putt;
      put(p.el, 'opacity', ease.out3(span(tAll, a, a + T0.puttDur)).toFixed(3));
    }
    // The nines' totals and the round's, counting up as the pencil writes them.
    for (const n of nineEls) {
      const w = tl.nines[n.k];
      const f = w ? span(tAll, w.t0, w.t0 + (w.t1 - w.t0) * 0.9) : span(tAll, tl.total.t0, tl.total.t1);
      put(n.el, 'opacity', (w ? tAll >= w.t0 : tAll >= tl.total.t0) ? '1' : '0');
      text(n.el, countText(n.parts, f >= 1 ? 1 : ease.out3(f)));
    }
    for (const p of bputts) {
      const w = tl.nines[p.k] ?? tl.total;
      put(p.el, 'opacity', ease.out3(span(tAll, w.t1 - 120, w.t1 + 260)).toFixed(3));
    }
    if (totalEl) {
      const f = span(tAll, tl.total.t0, tl.total.t0 + (tl.total.t1 - tl.total.t0) * 0.92);
      put(totalEl, 'opacity', tAll >= tl.total.t0 ? '1' : '0');
      text(totalEl, countText(totalParts, f >= 1 ? 1 : ease.out3(f)));
    }
    if (toParEl) {
      const u = span(tAll, tl.toPar.t0, tl.toPar.t1);
      put(toParEl, 'opacity', clamp(u * 2.5).toFixed(3));
      put(toParEl, 'transform', u >= 1 ? 'none' : `scale(${(0.4 + 0.6 * springy(u)).toFixed(3)})`);
    }
    ulEls.forEach((el, i) => {
      const w = tl.uls[i], f = w ? ease.inOut3(span(tAll, w.t0, w.t1)) : 1;
      put(el, 'strokeDashoffset', (1 - f).toFixed(4));
      put(el, 'opacity', f > 0 ? '1' : '0');
    });
    // The signature, stroke by stroke as it was signed.
    sigEls.forEach((el, i) => {
      const f = tl.sign && plan ? strokeAt(plan, i, t - tl.sign.t0) : sig ? 1 : 0;
      put(el, 'strokeDashoffset', (1 - f).toFixed(4));
      put(el, 'opacity', f > 0 ? '1' : '0');
    });
    // The pencil and its shadow (further off as it lifts).
    const p = motion ? pencilAt(tl, t, now) : null;
    const k = card.clientWidth / C.W;
    if (p && pencil) {
      const s = 1 + p.lift * 0.07;
      put(pencil, 'transform', `translate3d(${(p.x * k).toFixed(1)}px, ${((p.y - p.lift * 7) * k).toFixed(1)}px, 0) rotate(${p.a.toFixed(2)}deg) scale(${s.toFixed(4)}) translateY(-50%)`);
      put(pencil, 'opacity', p.op.toFixed(3));
      put(shade, 'transform', `translate3d(${((p.x + 2.5 + p.lift * 9) * k).toFixed(1)}px, ${((p.y + 3 + p.lift * 11) * k).toFixed(1)}px, 0) rotate(${p.a.toFixed(2)}deg) translateY(-50%)`);
      put(shade, 'opacity', (p.op * (0.75 - p.lift * 0.45)).toFixed(3));
    } else {
      put(pencil, 'opacity', '0');
      put(shade, 'opacity', '0');
    }
    // The stamp: down onto the card, a thud, the ink settles.
    if (stamp) {
      if (only || !motion || tAll >= tl.end) {
        put(stamp, 'opacity', '1');
        put(stInk, 'transform', `rotate(${turn}deg)`);
        put(stInk, 'opacity', '');
        put(stSh, 'opacity', '0');
        put(stRing, 'opacity', '0');
      } else {
        // Down out of the air, faster as it falls; a squash as it meets
        // the card, the ink a touch heavier for a moment, a ring of air.
        const u = span(tAll, tl.stamp0, tl.impact), v = span(tAll, tl.impact, tl.impact + 340);
        put(stamp, 'opacity', tAll >= tl.stamp0 ? '1' : '0');
        const sc = u < 1 ? mix(1.95, 1, u * u) : 1 - 0.04 * Math.sin(Math.PI * v) * (1 - v);
        put(stInk, 'transform', `rotate(${(turn - 8 * (1 - u * u)).toFixed(2)}deg) scale(${sc.toFixed(4)})`);
        put(stInk, 'opacity', u < 1 ? (0.3 + 0.62 * ease.out3(u)).toFixed(3) : mix(1, 0.9, ease.out3(v)).toFixed(3));
        const w = span(tAll, tl.impact, tl.impact + 200);
        put(stSh, 'opacity', u < 1 ? (0.42 * u).toFixed(3) : (0.42 * (1 - w)).toFixed(3));
        put(stSh, 'transform', `translate3d(${(10 * (1 - u)).toFixed(2)}%, ${(16 * (1 - u)).toFixed(2)}%, 0) scale(${mix(1.6, 1.02, u * u).toFixed(4)})`);
        const g = span(tAll, tl.impact, tl.impact + 460);
        put(stRing, 'opacity', g > 0 && g < 1 ? (0.34 * (1 - ease.out3(g))).toFixed(3) : '0');
        put(stRing, 'transform', `scale(${mix(0.98, 1.34, ease.out3(g)).toFixed(4)})`);
      }
    }
  }

  // ---- the clock ----
  const kick = () => { if (!raf && motion) { last = 0; raf = requestAnimationFrame(frame); } };
  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    entry += dt;
    if (state === 'playing') {
      t += dt;
      if (tl.wait != null && t >= tl.wait) {
        t = tl.wait;
        state = 'waiting';
        waitedAt = now;
        onWait?.(true);
      }
      // The stamp lands: a buzz, and gold sparks for a best round.
      if (!only && !thudDone && t >= tl.impact) {
        thudDone = t < tl.impact + 200;
        if (thudDone) { vibrate(18); if (best) sparks(stamp); }
        thudDone = true;
      }
    }
    draw(now);
    if (state === 'playing' && t >= (only ? tl.leave.t1 : tl.end)) done();
    else if (state === 'playing' || entry < T0.wait + T0.enter + 40 || (state === 'waiting' && now - waitedAt < 6000)) raf = requestAnimationFrame(frame);
  }
  function done() {
    state = 'done';
    only = null;
    t = tl.end;
    stage.classList.remove('fin-playing');
    draw(0);
    if (!ended) { ended = true; onEnd?.(); }
  }
  function start(from = 0) {
    t = from;
    state = 'playing';
    stage.classList.add('fin-playing');
    kick();
  }

  // Begin: just finished, the whole thing; opened again, settled; Reduce Motion, still.
  if (!motion) {
    entry = T0.wait + T0.enter;
    if (!sig && !declined) { t = tl.wait ?? tl.end; state = 'waiting'; draw(0); onWait?.(true); }
    else done();
  } else if (mode === 'fresh') {
    start(0);
  } else {
    t = tl.end;
    thudDone = true;
    state = 'done';
    ended = true;
    kick();
    draw(0);
    if (!sig) onWait?.(true);
    onEnd?.();
  }

  return {
    get state() { return state; },
    // A tap while it plays: straight to the end (the pencil waits, if it must).
    skip() {
      if (state !== 'playing') return;
      entry = Math.max(entry, T0.wait + T0.enter);
      thudDone = true;
      if (tl.wait != null && t < tl.wait) { t = tl.wait; state = 'waiting'; onWait?.(true); draw(performance.now()); kick(); return; }
      done();
    },
    // A tap once it's over: all of it again.
    replay() {
      if (!motion || state === 'playing') return;
      onWait?.(false);
      entry = 0; thudDone = false; ended = false; only = null;
      build();
      start(0);
    },
    // A new signature. Waiting at the line: it's signed and the ceremony goes
    // on. Otherwise the pencil comes back and signs it.
    sign(next, html) {
      sig = next;
      declined = false;
      if (html != null) { card.querySelector('.fin-sig').innerHTML = html; sigEls = q('.fin-sig path'); }
      onWait?.(false);
      const was = state;
      build();
      if (!motion) { done(); return; }
      if (was === 'waiting') { t = tl.sign ? tl.sign.t0 - T0.toSig : t; start(t); return; }
      // Already over: the pencil only.
      only = 'sign';
      start(tl.sign ? tl.sign.t0 - T0.toSig - T0.travel : tl.leave.t0);
    },
    // "Not now": no signature; the stamp still comes down.
    decline() {
      declined = true;
      onWait?.(false);
      if (state !== 'waiting') return;
      const at = t;
      build();
      if (!motion) { done(); return; }
      start(Math.min(at, tl.leave.t0));
    },
    destroy() { cancelAnimationFrame(raf); raf = 0; state = 'done'; },
  };
}

// Gold sparks out from under the stamp of a best round.
function sparks(at) {
  if (!at || !('animate' in Element.prototype)) return;
  const box = document.createElement('span');
  box.className = 'fin-spks';
  box.setAttribute('aria-hidden', 'true');
  at.append(box);
  const S = at.clientWidth || 70, n = 12;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    box.append(s);
    const a = (i / n) * Math.PI * 2 + 0.26 + (i % 2) * 0.18;
    const r0 = S * 0.42, r1 = S * (0.66 + (i % 3) * 0.1), r2 = r1 * 1.22;
    const p = (r, k = 1, dy = 0) => `translate(calc(-50% + ${(Math.cos(a) * r).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * r + dy).toFixed(1)}px)) scale(${k}) rotate(${(i * 37) % 90}deg)`;
    s.animate([
      { transform: p(r0, 0.3), opacity: 0 },
      { transform: p(r1, 1), opacity: 1, offset: 0.4 },
      { transform: p(r2, 0.2, 6), opacity: 0 },
    ], { duration: 760 + (i % 4) * 80, delay: (i % 3) * 30, easing: 'cubic-bezier(.12,.75,.3,1)', fill: 'both' });
  }
  setTimeout(() => box.remove(), 1400);
}

// The verdict under the card rises and its numbers count up (after the stamp).
export function riseVerdict(el, delay = 0) {
  if (!el) return;
  el.classList.remove('fin-hold');
  if (reducedMotion() || !('animate' in Element.prototype)) return;
  el.animate([{ opacity: 0, transform: 'translate3d(0, 22px, 0) scale(.97)' }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: 'cubic-bezier(.2,.85,.25,1.04)', fill: 'backwards' });
  for (const [j, b] of [...el.querySelectorAll('.fin-mini b')].entries()) {
    // Only the first number counts ("6/14": the 14 stays).
    let seen = false;
    const parts = numberParts(b.textContent).map((x) => {
      if (typeof x !== 'object') return x;
      if (seen) return countText([x], 1);
      seen = true;
      return x;
    });
    if (!seen) continue;
    const t0 = performance.now() + delay + 160 + j * 70, dur = 900;
    b.textContent = countText(parts, 0);
    const step = (now) => {
      const f = clamp((now - t0) / dur);
      b.textContent = countText(parts, f >= 1 ? 1 : ease.outExpo(f));
      if (f < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// ---------- the page's scroll motion ----------
const REVEAL = ['.fin-page .grp-hero', '.fin-best', '.fin-where', '.fin-lines > li', '.fin-drill', '.fin-actions > .btn'].join(', ');
const SHEEN = '.fin-verdict, .fin-best, .fin-where, .fin-drill';
const COUNT = '.fin-sgv';

function inner(el, delay, { d0, grow, OUT }) {
  // A medal turns to face you, catching the light.
  if (el.matches('.fin-best')) {
    el.querySelectorAll('.fin-coin').forEach((c) => {
      c.animate([
        { transform: 'perspective(400px) rotateY(-100deg) scale(.55)', opacity: 0 },
        { transform: 'perspective(400px) rotateY(12deg) scale(1.06)', opacity: 1, offset: 0.62 },
        { transform: 'none', opacity: 1 },
      ], { duration: 1050, delay: d0 + 40, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'backwards' });
    });
    el.querySelectorAll('.fin-glint').forEach((g) => g.animate(
      [{ transform: 'translate3d(-130%, 0, 0) rotate(20deg)' }, { transform: 'translate3d(130%, 0, 0) rotate(20deg)' }],
      { duration: 900, delay: d0 + 620, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' },
    ));
  }
  // Where the shots went: each bar grows out from the middle line.
  if (el.matches('.fin-where')) {
    el.querySelectorAll('.fin-bar > i').forEach((b, j) => b.animate(
      [{ transform: 'scaleX(0)' }, { transform: 'none' }],
      { duration: 900, delay: d0 + 120 + j * 90, easing: OUT, fill: 'backwards' },
    ));
  }
  if (el.matches('.fin-drill')) grow(el.querySelectorAll('.fin-drill-ic'), 'scale(.4) rotate(-30deg)', null, 0, 900);
}

// The top of the page as it opens: the back button, the course and date,
// "Round complete" letter by letter out of a blur, then the line under it.
export function finishOpening(page) {
  if (!page || reducedMotion() || !('animate' in Element.prototype)) return;
  const rise = (n, delay, dist = 14) => n?.animate(
    [{ opacity: 0, transform: `translate3d(0, ${dist}px, 0)` }, { opacity: 1, transform: 'none' }],
    { duration: 900, delay, easing: EASE_OUT, fill: 'backwards' },
  );
  page.querySelectorAll('.fin-top > *').forEach((n, j) => rise(n, j * 40, 8));
  rise(page.querySelector('.fin-kicker'), 70, 8);
  const letters = page.querySelectorAll('.fin-title .ltr');
  letters.forEach((s, j) => s.animate(
    [{ opacity: 0, transform: 'translate3d(0, .5em, 0) rotate(5deg)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
    { duration: 950, delay: 120 + Math.min(j * 30, 520), easing: EASE_OUT, fill: 'backwards' },
  ));
  rise(page.querySelector('.fin-sub'), 260 + Math.min(letters.length * 30, 520));
}

export function mountFinishFx(root, { scenes = {}, onLite } = {}) {
  return mountScrollFx(root, {
    page: '.fin-page', scenes, reveal: REVEAL, sheen: SHEEN, count: COUNT, inner, onLite,
    head: '.fin-head', headDrift: 0.3, headFade: [30, 360], nav: null,
    guided: true, band: true,
  });
}
