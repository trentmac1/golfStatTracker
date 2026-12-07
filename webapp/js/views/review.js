// Looking back at a round: small shot-path previews for every hole, and a
// full map of one hole at a time with the shots you played.
import * as db from '../db.js';
import { toLocal } from '../geo.js';
import { deriveRound, holeFor, holeLabel } from '../stats.js';
import { previewRing, smoothed, LIE_LABEL } from '../holemap.js';
import { holeLayers, holePreview } from './holeart.js';
import { createMap, pin, line, circle, polygon, frame, fit, hasMap, drawHoleMap } from '../map.js';
import { esc, signed } from '../ui.js';
import { scoreClass } from './card.js';
import { mountPuttTray } from './putttray.js';

const f = (n) => n.toFixed(1);

// Points for a hole: where each shot started, then where the last one ended.
function holePath(dh) {
  const pts = dh.shots.map((s) => s.start);
  const last = dh.shots.at(-1);
  if (last?.end) pts.push(last.end);
  return pts;
}

// A small SVG of one hole's shots, turned so it plays up the tile.
export function holeThumb(dh, courseHole) {
  const pts = holePath(dh);
  const green = dh.green ?? pts.at(-1);
  // No shots marked (a typed-in scorecard, say): draw the hole from its map.
  if (!green || !pts.length) return holePreview(courseHole).svg || '<div class="ht-empty">No shots</div>';
  const o = green;
  const from = pts[0] ?? courseHole?.tee;
  const v = from ? toLocal(from, green) : { x: 0, y: 1 };
  const th = Math.atan2(v.x, v.y);
  const cos = Math.cos(th), sin = Math.sin(th);
  const S = (p) => { const q = toLocal(o, p); return [q.x * cos - q.y * sin, -(q.x * sin + q.y * cos)]; };
  const sp = pts.map(S);
  const ring = (r) => previewRing(r).map(S);
  const outline = courseHole?.shape?.polygon ? ring(courseHole.shape.polygon) : null;
  const all = [...sp, ...(outline ?? [[-dh.radius, -dh.radius], [dh.radius, dh.radius]])];
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  // keep a 3:4 tile shape with some margin
  const pad = Math.max(12, (y1 - y0) * 0.08);
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  // Room at the top for the hole number and score, and at the bottom for the putts,
  // so the green, tee and club labels sit clear of them.
  { const h0 = y1 - y0; y0 -= h0 * 0.18; y1 += h0 * 0.14; }
  const w = x1 - x0, h = y1 - y0;
  if (w / h > 0.75) { const nh = w / 0.75; y0 -= (nh - h) / 2; y1 = y0 + nh; } else { const nw = h * 0.75; x0 -= (nw - w) / 2; x1 = x0 + nw; }
  // Hole map underneath: fairways (mapped or estimated), tees, water, bunkers.
  const layers = holeLayers(courseHole, S);
  const greenShape = layers.green || `<circle cx="0" cy="0" r="${f(dh.radius)}" class="ht-green"/>`;
  const path = sp.length > 1 ? `<path d="M${sp.map((p) => `${f(p[0])},${f(p[1])}`).join('L')}" class="ht-path"/>` : '';
  const r = ((x1 - x0) * 0.028).toFixed(2); // about 3 px on a phone tile
  // Each dot is where a shot was played from, coloured by its lie.
  const dots = sp.slice(0, dh.shots.length).map((p, i) => `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${r}" class="ht-dot${dh.shots[i].penalty ? ' pen' : ''}${dh.shots[i].startLie && i ? ` lie-${dh.shots[i].startLie}` : ''}"/>`).join('');
  // Club beside each dot: to the right, or the left near the right edge, and
  // flipped when it would sit on top of the previous shot's label.
  const fs = (x1 - x0) * 0.1; // about 11 px on a phone tile
  let prev = null;
  const labels = sp.slice(0, dh.shots.length).map((p, i) => {
    const club = dh.shots[i].club;
    if (!club) return '';
    let right = p[0] < x0 + (x1 - x0) * 0.6;
    if (prev && Math.abs(prev.y - p[1]) < fs * 1.3 && prev.right === right && Math.abs(prev.x - p[0]) < fs * 3) right = !right;
    prev = { x: p[0], y: p[1], right };
    const dx = (right ? 1 : -1) * r * 1.9;
    return `<text x="${f(p[0] + dx)}" y="${f(p[1] + fs * 0.36)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.24)}" class="ht-club${right ? '' : ' end'}">${esc(club)}</text>`;
  }).join('');
  return `<svg viewBox="${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)}" class="ht-svg" aria-hidden="true">${layers.under}${greenShape}${path}${dots}${labels}</svg>`;
}

// Grid of every hole in the round, for the round summary.
export function holeGrid(roundId, r, course) {
  return `<div class="hole-grid">${r.holes.map((dh) => `
    <a class="ht" href="#/round/${roundId}/review/${dh.hole}" aria-label="Hole ${holeLabel(dh.hole)}${dh.complete ? `, ${dh.score} on a par ${dh.par}` : ''}">
      ${holeThumb(dh, holeFor(course, dh.hole))}
      <span class="ht-n">${holeLabel(dh.hole)}</span>
      ${dh.complete ? `<span class="ht-score sc-mark ${scoreClass(dh.toPar)}">${dh.score}</span>` : ''}
      ${dh.putts != null ? `<span class="ht-putts">${dh.putts} putt${dh.putts === 1 ? '' : 's'}</span>` : ''}
    </a>`).join('')}</div>`;
}

const girText = (x) => (x.gir == null ? '–' : x.gir ? 'Yes' : 'No');
const thenPutts = (p) => (p ? `Then ${p} putt${p === 1 ? '' : 's'}.` : '');

// Full-screen look at one hole of a finished (or in-progress) round.
export async function reviewView(root, { roundId, hole, home }) {
  // Opened from the home screen (home = the section to land back on): the
  // back button goes home, and stepping through the holes keeps it.
  const fromHome = home != null;
  const q = fromHome ? `?home=${home}` : '';
  const round = await db.get('rounds', roundId);
  if (!round) { root.innerHTML = '<p class="empty">That round isn\'t on this phone.</p>'; return {}; }
  const course = await db.get('courses', round.courseId);
  const shots = await db.shotsForRound(roundId);
  const r = deriveRound(course, round, shots);
  const i = Math.max(0, r.holes.findIndex((h) => h.hole === hole));
  const dh = r.holes[i];
  const ch = holeFor(course, dh.hole);
  const prev = r.holes[i - 1], next = r.holes[i + 1];
  const nameOf = (x) => (x.complete ? (x.toPar === 0 ? 'Par' : x.toPar === -1 ? 'Birdie' : x.toPar === -2 ? 'Eagle' : x.toPar === 1 ? 'Bogey' : x.toPar === 2 ? 'Double bogey' : signed(x.toPar)) : 'Not finished');
  const scoreText = (x) => (x.complete ? `${x.score} · ${nameOf(x)}` : nameOf(x));

  root.innerHTML = `
  <section class="review">
    <header class="hole-head">
      <a class="nav-btn" href="#/round/${roundId}/review/${prev?.hole ?? dh.hole}${q}" aria-label="Previous hole" ${prev ? '' : 'aria-disabled="true"'}>‹</a>
      <div class="hole-title">
        <span class="hole-no">${holeLabel(dh.hole)}</span>
        <span class="hole-meta"><b>Par ${dh.par}${ch?.metres ? ` <small>· ${ch.metres} m</small>` : ''}</b><span id="rvScore">${scoreText(dh)}</span></span>
      </div>
      <a class="nav-btn" href="#/round/${roundId}/review/${next?.hole ?? dh.hole}${q}" aria-label="Next hole" ${next ? '' : 'aria-disabled="true"'}>›</a>
    </header>
    <div class="map-wrap review-map"><div id="map" class="map"></div>
      ${fromHome ? `<a class="back-chip" href="#/" data-back="home">‹ Home</a>
      <a class="back-chip second" href="#/round/${roundId}/card" data-back="grid">Round</a>`
      : `<a class="back-chip" href="#/round/${roundId}/card" data-back="grid">‹ Round</a>`}</div>
    <div class="review-body">
      <div class="review-stats">
        <span><b id="rvPutts">${dh.putts ?? '–'}</b>Putts</span>
        ${dh.par >= 4 ? `<span><b>${{ hit: 'Hit', left: 'Left', right: 'Right', short: 'Short' }[dh.fairway] ?? '–'}</b>Fairway</span>` : ''}
        <span><b id="rvGir">${girText(dh)}</b>Green in reg.</span>
        <span><b>${dh.penalties || 0}</b>Penalties</span>
      </div>
      <ol class="shot-list">${dh.shots.length ? dh.shots.map((s) => `
        <li class="shot-row static">
          <span class="shot-n">${s.index + 1}</span>
          <span class="shot-club ${s.club ? '' : 'unset'}">${esc(s.club ?? '–')}</span>
          <span class="shot-dist">${s.dist ? `${Math.round(s.dist)} m` : '–'}</span>
          <span class="shot-res ${s.onGreen && s.approach ? 'good' : ''}">${s.endLie ? `<em class="lie lie-${s.endLie}">${LIE_LABEL[s.endLie]}</em> ` : ''}${esc(s.result || '')}${s.penalty ? ' <em class="pen">Penalty</em>' : ''}${s.mishit ? ' <em>Mishit</em>' : ''}</span>
        </li>`).join('') : '<li class="shot-empty">No shots marked on this hole.</li>'}
        <li class="shot-empty" id="rvThen" ${dh.putts ? '' : 'hidden'}>${thenPutts(dh.putts)}</li>
      </ol>
      <div class="putt-tray" id="ptray"></div>
      <div class="hole-foot">
        <a class="btn ghost" href="#/round/${roundId}/card">Scorecard</a>
        <a class="btn ghost" href="#/round/${roundId}/hole/${dh.hole}">Edit hole</a>
      </div>
    </div>
  </section>`;

  // The putt tray: edits save the round and update the putt count above.
  const tray = mountPuttTray(root.querySelector('#ptray'), {
    round, hole: dh.hole, ch, shots: dh.shots,
    save: async () => {
      await db.put('rounds', round);
      const p = round.holes[dh.hole]?.putts;
      root.querySelector('#rvPutts').textContent = p ?? '–';
      const then = root.querySelector('#rvThen');
      then.hidden = !p; then.textContent = thenPutts(p);
      const now = deriveRound(course, round, shots).holes.find((x) => x.hole === dh.hole);
      if (now) { root.querySelector('#rvScore').textContent = scoreText(now); root.querySelector('#rvGir').textContent = girText(now); }
    },
  });

  let map = null;
  if (hasMap()) {
    const pts = holePath(dh);
    const green = dh.green ?? pts.at(-1) ?? course.centre;
    map = createMap(root.querySelector('#map'), green ?? { lat: -27.45, lon: 153 }, 17, { rotate: true });
    const layer = window.L.layerGroup().addTo(map);
    drawHoleMap(ch, layer);
    if (ch?.shape?.polygon) polygon(smoothed(ch.shape.polygon), 'green-outline').addTo(layer);
    else if (dh.green) circle(dh.green, dh.radius, 'green-ring').addTo(layer);
    if (dh.green) pin(dh.green, 'flag', '<span></span>', { interactive: false }).addTo(layer);
    if (pts.length > 1) line(pts, 'shot-line').addTo(layer);
    for (const s of dh.shots) {
      if (s.end && s.dist) {
        const mid = { lat: (s.start.lat + s.end.lat) / 2, lon: (s.start.lon + s.end.lon) / 2 };
        pin(mid, 'seg-label', `<span>${Math.round(s.dist)}</span>`, { interactive: false }).addTo(layer);
      }
      pin(s.start, `shot ${s.source}${s.index && s.startLie ? ` lie-${s.startLie}` : ''}`, `${s.index + 1}`, { interactive: false }).addTo(layer);
    }
    if (dh.greenPos) pin(dh.greenPos, 'ball', '', { interactive: false }).addTo(layer);
    // Face down the hole, from the first shot (or tee) to the green.
    const from = pts[0] ?? ch?.tee;
    requestAnimationFrame(() => {
      map.invalidateSize();
      if (from && green && pts.length) frame(map, from, green, { padTop: 30, padBottom: 30 });
      else fit(map, [...pts, green]);
    });
  } else {
    root.querySelector('#map').innerHTML = '<p class="map-off">The map needs signal the first time.</p>';
  }
  // Coming back from a hole: land on the hole grid, not the top of the page.
  root.addEventListener('click', (e) => {
    const back = e.target.closest('[data-back]')?.dataset.back;
    const to = back === 'grid' ? 'holeGrid' : back === 'home' && home ? home : null;
    if (to) { try { sessionStorage.setItem('scrollTo', to); } catch { /* fine */ } }
  });
  return { destroy() { map?.remove(); tray.destroy(); } };
}
