// The putt tray: the putts on a green, numbered in order, with a line from
// each to the next and on to the pin, drawn on the green preview. Drag a putt
// or the pin; tap the empty green to add a putt, tap a putt to remove it.
// Used in round review (inline) and on the hole screen (in a sheet).
import { distance } from '../geo.js';
import { greenRadius, emptyHoleStat, holeLabel } from '../stats.js';
import { esc, vibrate } from '../ui.js';
import { greenSvg, viewPoint } from './green.js';
import { trayFor, displaySpots, puttLengths, firstPuttLength, firstPuttLeave, movePutt, movePin, removePutt, addPutt, addEstimate, applyTrayEdit, greenCentre } from '../puttline.js';
import { CREDITS } from '../greens.js';

const HIT_PX = 28;      // a putt or the pin answers to a touch this close (thumb-sized)
const MOVE_PX = 6;      // more than this and a touch is a drag, not a tap

// The hole's green to draw on: its own shape, or for a green with only a
// point (Virginia), a plain circle of the green's size round it.
function drawable(ch) {
  if (ch?.shape?.polygon?.length > 2) return { h: ch, circle: false };
  const c = greenCentre(ch);
  if (!c) return null;
  const r = greenRadius(ch);
  const k = 111320, kl = k * Math.cos((c.lat * Math.PI) / 180);
  const polygon = Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * 2 * Math.PI;
    return [c.lat + (r * Math.cos(a)) / k, c.lon + (r * Math.sin(a)) / kl];
  });
  return { h: { n: ch.n, par: ch.par, green: ch.green, shape: { polygon, source: 'circle' } }, circle: true };
}

// Where to look at the green from: the hole's last shot from outside the
// green, else the fairway or the tee.
export function trayView(ch, shots = []) {
  const c = greenCentre(ch);
  const last = [...shots].reverse().find((s) => s.start && (!c || distance(s.start, c) > 15));
  return viewPoint({ lastShot: last?.start, shape: ch?.shape, tee: ch?.tee, green: ch?.green });
}

const fmt = (l) => (l ? `${l.approx ? '~' : ''}${l.m < 10 ? l.m.toFixed(1) : Math.round(l.m)} m` : '–');
const SOURCE = { tracker: 'from the tracker', player: 'yours', estimate: 'estimate' };

// A one-line summary for the hole screen: "2 putts · first 6.2 m".
export function traySummary(hs, ch) {
  const t = trayFor(hs, ch);
  if (!t.putts.length) return 'No putts recorded';
  const fp = firstPuttLength(t), lv = firstPuttLeave(t);
  const mm = (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} m`;
  return `${t.putts.length} putt${t.putts.length === 1 ? '' : 's'}${fp != null ? ` · first ${mm(fp)}` : ''}${lv ? `, left ${mm(lv)}` : lv === 0 && fp != null ? ', holed' : ''}${t.edited ? '' : t.saved ? ' · from the tracker' : ' · estimate'}`;
}

// Draws the tray into el and handles editing. round.holes[hole] is changed in
// place; save() is called after each edit (store the round, refresh the page).
export function mountPuttTray(el, { round, hole, ch, shots = [], save }) {
  const g0 = drawable(ch);
  if (!g0) {
    el.innerHTML = '<p class="pt-empty">No green marked for this hole, so there\'s nothing to draw the putts on. Mark it on the hole screen.</p>';
    return { destroy() {} };
  }
  const hs = () => (round.holes[hole] ??= emptyHoleStat());
  const vp = trayView(ch, shots);
  const from = vp?.p ?? null;
  let tray = trayFor(hs(), ch);
  const undo = [];
  let drag = null;   // { kind: 'putt'|'pin'|'empty', i, x0, y0, moved, at }

  // The green is drawn once, framed round the putts and pin as they start.
  const spots0 = displaySpots(tray, from);
  const g = greenSvg(g0.h, { from, include: [...spots0, tray.pin], overlay: true, id: `pt${hole}` });
  const vb = g.viewBox;
  const u = Math.max(vb.w, vb.h);            // sizes in drawing metres, relative to the frame
  const R = u * 0.032, FS = u * 0.042;
  const f = (n) => n.toFixed(2);

  el.innerHTML = `
    <div class="pt-head"><h3>Putts on the green</h3><span class="pt-sum"></span></div>
    <div class="pt-wrap gp-wrap">${g.svg}</div>
    <p class="pt-msg"></p>
    <ol class="pt-list"></ol>
    <div class="pt-bar">
      <button class="btn ghost small" data-pt="add">Add a putt</button>
      <button class="btn ghost small" data-pt="undo" disabled>Undo</button>
    </div>
    <p class="pt-key"><span><i class="pt-k trk"></i>from the tracker</span><span><i class="pt-k est"></i>estimate</span><span><i class="pt-k nopos"></i>no position (near the pin)</span><span><i class="pt-k you"></i>yours</span><span><i class="pt-k pin"></i>pin</span></p>
    <p class="sheet-note">Drag a putt or the pin. Tap the green to add a putt where you putted from; tap a putt to remove it. Lengths are approximate: GPS is good to about 2–3 m.${g0.circle ? ' No outline on the map for this green, so it\'s drawn as a circle round its point.' : ''} ${g0.circle ? '' : esc(CREDITS)}</p>`;
  const svg = el.querySelector('svg');
  const layer = el.querySelector('.pt-layer');
  svg.classList.add('pt-svg');
  svg.setAttribute('aria-label', `Putts on green ${holeLabel(hole)}`);

  function draw(live = tray) {
    const spots = displaySpots(live, from);
    const lens = puttLengths(live, spots);
    const xy = spots.map((s) => (s ? g.toXY(s) : null));
    const pin = live.pin ? g.toXY(live.pin) : null;
    const chain = [...xy, pin].filter(Boolean);
    let out = '';
    if (chain.length > 1) out += `<path class="pt-line" d="M${chain.map((p) => `${f(p[0])},${f(p[1])}`).join('L')}"/>`;
    // Lengths beside each line, half-way along.
    xy.forEach((p, i) => {
      const q = i + 1 < xy.length ? xy[i + 1] : pin;
      if (!p || !q || !lens[i]) return;
      const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1;
      if (d < R * 2 + FS * 2.2) return;      // too short to label clear of the markers: it's in the list
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      const ox = (-dy / d) * FS * 1.5, oy = (dx / d) * FS * 1.5;
      out += `<text class="pt-len" x="${f(mx + ox)}" y="${f(my + oy + FS * 0.35)}" font-size="${f(FS)}" stroke-width="${f(FS * 0.28)}">${fmt(lens[i])}</text>`;
    });
    if (pin) {
      out += `<g class="pt-pin${drag?.kind === 'pin' ? ' drag' : ''}"><path d="M${f(pin[0])},${f(pin[1])}V${f(pin[1] - R * 2.6)}" class="pt-pole"/><path d="M${f(pin[0])},${f(pin[1] - R * 2.6)}l${f(R * 1.5)},${f(R * 0.55)}l${f(-R * 1.5)},${f(R * 0.55)}Z" class="pt-flag"/><circle cx="${f(pin[0])}" cy="${f(pin[1])}" r="${f(R * 0.45)}" class="pt-hole"/></g>`;
    }
    // Putts on top, numbered, the first last so it's never hidden.
    for (let i = xy.length - 1; i >= 0; i--) {
      const p = xy[i];
      if (!p) continue;
      const src = live.putts[i].source;
      const cls = !spots[i].placed ? 'est nopos' : src === 'tracker' ? 'trk' : src === 'estimate' ? 'est' : 'you';
      const r = spots[i].placed ? R : R * 0.85;
      out += `<g class="pt-putt ${cls}${drag?.kind === 'putt' && drag.i === i ? ' drag' : ''}"><circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(r)}"/><text x="${f(p[0])}" y="${f(p[1] + r * 0.42)}" font-size="${f(r * 1.2)}">${i + 1}</text></g>`;
    }
    layer.innerHTML = out;
    return { spots, lens };
  }

  function drawText() {
    const spots = displaySpots(tray, from);
    el.querySelector('.pt-sum').textContent = traySummary(hs(), ch);
    const lv = firstPuttLeave(tray);
    el.querySelector('.pt-msg').textContent = !tray.putts.length ? 'No putts recorded. Tap the green where you putted from to add one, or use Add a putt.'
      : tray.putts.length > 1 && lv == null ? 'Drag putt 2 to where your first putt finished to see how close it got.' : '';
    el.querySelector('.pt-list').innerHTML = tray.putts.map((p, i) => {
      // Each putt's distance from the hole (the lines on the green show how far each one went).
      const src = !spots[i]?.placed ? 'estimate, no position' : SOURCE[p.source] ?? p.source;
      const out = spots[i] && tray.pin ? { m: distance(spots[i], tray.pin), approx: !spots[i].placed } : null;
      return `<li><b>${i + 1}</b> ${fmt(out)} out <small>${src}</small></li>`;
    }).join('');
    el.querySelector('[data-pt="undo"]').disabled = !undo.length;
  }

  async function commit(next) {
    const h = hs();
    undo.push({ puttLine: h.puttLine ?? null, putts: h.putts, puttsAuto: h.puttsAuto, firstPutt: h.firstPutt, firstPuttLeave: h.firstPuttLeave });
    applyTrayEdit(h, next);
    tray = trayFor(h, ch);
    vibrate();
    draw(); drawText();
    await save?.();
  }

  async function back() {
    const s = undo.pop();
    if (!s) return;
    const h = hs();
    if (s.puttLine) h.puttLine = s.puttLine; else delete h.puttLine;
    h.putts = s.putts;
    if (s.puttsAuto) h.puttsAuto = true; else delete h.puttsAuto;
    h.firstPutt = s.firstPutt;
    h.firstPuttLeave = s.firstPuttLeave;
    tray = trayFor(h, ch);
    draw(); drawText();
    await save?.();
  }

  // ---------- touch ----------
  const toSvg = (e) => {
    const m = svg.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  const toScreen = ([x, y]) => { const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()); return [p.x, p.y]; };
  const clamp = ([x, y]) => [Math.min(vb.minX + vb.w, Math.max(vb.minX, x)), Math.min(vb.minY + vb.h, Math.max(vb.minY, y))];

  svg.addEventListener('pointerdown', (e) => {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const at = toSvg(e);
    if (!at) return;
    e.preventDefault();
    // The nearest putt or the pin within reach of a thumb.
    const spots = displaySpots(tray, from);
    const cands = spots.map((s, i) => (s ? { kind: 'putt', i, p: g.toXY(s) } : null)).filter(Boolean);
    if (tray.pin) {
      // The pin answers at its hole and at its flag, so it can be grabbed
      // clear of a putt sitting beside it.
      const [px, py] = g.toXY(tray.pin);
      cands.push({ kind: 'pin', p: [px, py] }, { kind: 'pin', p: [px + R * 0.7, py - R * 2.3] });
    }
    for (const c of cands) { const [sx, sy] = toScreen(c.p); c.d = Math.hypot(sx - e.clientX, sy - e.clientY); }
    const best = cands.filter((c) => c.d <= HIT_PX).sort((a, b) => a.d - b.d)[0] ?? null;
    drag = { kind: best?.kind ?? 'empty', i: best?.i, x0: e.clientX, y0: e.clientY, moved: false, at };
    svg.setPointerCapture?.(e.pointerId);
    if (best) draw();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    e.preventDefault();
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > MOVE_PX) drag.moved = true;
    if (!drag.moved || drag.kind === 'empty') return;
    const at = toSvg(e);
    if (!at) return;
    drag.at = clamp(at);
    const p = g.fromXY(...drag.at);
    draw(drag.kind === 'pin' ? movePin(tray, p) : movePutt(tray, drag.i, p));
  });
  const end = async (e, cancelled = false) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (cancelled) { draw(); return; }
    const p = g.fromXY(...clamp(d.at));
    if (d.kind === 'empty') { if (!d.moved) await commit(addPutt(tray, p, from)); else draw(); return; }
    if (d.moved) { await commit(d.kind === 'pin' ? movePin(tray, p) : movePutt(tray, d.i, p)); return; }
    if (d.kind === 'putt') { await commit(removePutt(tray, d.i)); return; }
    draw();
  };
  svg.addEventListener('pointerup', (e) => end(e));
  svg.addEventListener('pointercancel', (e) => end(e, true));
  // Safari: stop the page scrolling under a drag (touch-action covers the rest).
  svg.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pt]');
    if (!b) return;
    if (b.dataset.pt === 'add') commit(addEstimate(tray));
    if (b.dataset.pt === 'undo') back();
  });

  draw(); drawText();
  return { destroy() { drag = null; } };
}
