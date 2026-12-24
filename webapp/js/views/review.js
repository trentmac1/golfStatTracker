// Looking back at a round: small shot-path previews for every hole (the
// scorecard's grid), and one hole at a time (0.27.0): the hole drawn as a
// model with your shots flying up it, a dive onto the green for the putts,
// and glass over it all (scenes in views/reviewart.js, motion in reviewfx.js).
import * as db from '../db.js';
import { toLocal } from '../geo.js';
import { deriveRound, holeFor, holeLabel } from '../stats.js';
import { previewRing, smoothed, LIE_LABEL } from '../holemap.js';
import { holeLayers, holePreview } from './holeart.js';
import { createMap, pin, line, circle, polygon, frame, fit, hasMap, drawHoleMap } from '../map.js';
import { esc, signed, info, scoreClass } from '../ui.js';
import { holeSG, CATEGORIES } from '../sg.js';
import { mountPuttTray, trayView, traySummary } from './putttray.js';
import { reviewStage } from './reviewart.js';
import { mountReviewFx, reviewOpening } from '../reviewfx.js';
import { reducedMotion } from '../motion.js';
import { letters, chev } from './pagebits.js';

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
const thenPutts = (p) => (p ? `Then ${p} putt${p === 1 ? '' : 's'}` : '');
const FAIRWAY = { hit: 'Hit', left: 'Left', right: 'Right', short: 'Short' };
// A strokes gained number as it's written: +0.4, −1.2, 0.0.
const sgText = (v) => (Math.abs(v) < 0.05 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`);
const sgCls = (v) => (v >= 0.05 ? 'pos' : v <= -0.05 ? 'neg' : 'even');
const NAMES = { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' };
const nameOf = (x) => (x.complete ? NAMES[x.toPar] ?? signed(x.toPar) : 'Not finished');
// The score as a medallion: the number ringed as on the scorecard (circles
// under par, squares over), its name under it.
const scoreBadge = (x) => `<span class="rv-sc${x.complete ? ` sc-mark ${scoreClass(x.toPar)}` : ' open'}"><b>${x.complete ? x.score : '–'}</b></span><span class="rv-sn">${esc(nameOf(x))}</span>`;
const IC = (d) => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
const REPLAY_IC = IC('<path d="M4.4 10.6a5.7 5.7 0 1 0 1.8-4.8"/><path d="M5.8 2.6v3.6h3.6"/>');
const EXPAND_IC = IC('<path d="M11.8 3.6h4.6v4.6M8.2 16.4H3.6v-4.6M16.4 3.6l-5 5M3.6 16.4l5-5"/>');
const PUTT_IC = IC('<ellipse cx="10" cy="15.6" rx="6.6" ry="1.9"/><path d="M8.2 15.6V3.6l5.8 2.4-5.8 2.4"/>');

// One hole of a round: the hole drawn with your shots flying up it as the
// page opens, the hole's numbers in glass, the shots one by one, the map, and
// the putts on the green.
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
  const hs = round.holes?.[dh.hole] ?? null;
  const sg = holeSG(dh, hs ?? {});
  const motion = !reducedMotion();
  const stage = reviewStage({ course, ch, dh, hs, from: trayView(ch, dh.shots)?.p ?? null });
  const cardHref = `#/round/${roundId}/card`;
  const go = (n) => `#/round/${roundId}/review/${n}${q}`;
  const day = new Date(round.date);
  const when = Number.isNaN(day.getTime()) ? '' : day.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', ...(day.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  const credits = [stage.osm ? '© OpenStreetMap contributors (ODbL)' : '', stage.qld ? 'Heights © State of Queensland' : ''].filter(Boolean).join(' · ');

  // The hole's numbers.
  const tiles = [
    `<div class="rv-st"><b class="cnt" id="rvPutts">${dh.putts ?? '–'}</b><span>Putts</span></div>`,
    dh.par >= 4 ? `<div class="rv-st${dh.fairway === 'hit' ? ' good' : ''}"><b>${FAIRWAY[dh.fairway] ?? '–'}</b><span>Fairway</span></div>` : '',
    `<div class="rv-st${dh.gir ? ' good' : ''}" id="rvGirT"><b id="rvGir">${girText(dh)}</b><span>Green in reg.</span></div>`,
    `<div class="rv-st${dh.penalties ? ' bad' : ''}"><b class="cnt">${dh.penalties || 0}</b><span>Penalties</span></div>`,
  ].filter(Boolean);

  // Strokes gained, by the kinds of shot this hole had.
  let sgHtml = '';
  if (sg) {
    const cats = CATEGORIES.filter(([k]) => (k === 'putting' ? (dh.putts ?? 0) > 0 : sg.shots.some((s) => s.category === k)));
    const top = Math.max(0.5, ...cats.map(([k]) => Math.abs(sg.by[k])));
    const help = info('rv-sg', 'How each shot compares with a tour player\'s from the same spot, in strokes: plus is better than tour, minus worse. Off the tee is the tee shot on a par 4 or 5; around the green, shots from within 45 m. Counted when the hole is finished, has a green set and has shots marked.');
    sgHtml = `<div class="rv-card rv-sg" data-fx-id="sg">
      <div class="rv-cap-row"><h2 class="rv-cap">Strokes gained vs tour${help.btn}</h2><p class="rv-sg-tot ${sgCls(sg.total)}"><b class="cnt">${sgText(sg.total)}</b><span>this hole</span></p></div>
      ${help.body}
      <div class="rv-sg-rows">${cats.map(([k, name]) => {
        const v = sg.by[k];
        return `<div class="rv-sgr ${sgCls(v)}"><span class="rv-sgl">${name}</span><i class="rv-sgb" aria-hidden="true"><b style="--v:${Math.min(1, Math.abs(v) / top).toFixed(3)}"></b></i><em class="cnt">${sgText(v)}</em></div>`;
      }).join('')}</div>
    </div>`;
  }

  // The shots, one by one: club, distance (a bar against the hole's longest),
  // where it finished, and its strokes gained.
  const maxD = Math.max(1, ...dh.shots.map((s) => s.dist ?? 0));
  const shotRows = dh.shots.map((s, j) => {
    const lieName = s.endLie ? LIE_LABEL[s.endLie] : '';
    const res = s.result && s.result.toLowerCase() !== lieName.toLowerCase() ? `<span class="rv-r">${esc(s.result)}</span>` : '';
    const rise = s.rise != null && Math.abs(s.rise) >= 2 ? `<span class="rv-r">${Math.round(Math.abs(s.rise))} m ${s.rise > 0 ? 'uphill' : 'downhill'}</span>` : '';
    const g = sg?.shots?.[j]?.sg;
    return `<li class="rv-shot">
      <span class="rv-n${s.penalty ? ' pen' : ''}">${s.index + 1}</span>
      <span class="rv-l1"><span class="rv-club${s.club ? '' : ' unset'}">${esc(s.club ?? '–')}</span><span class="rv-dist">${s.dist ? `<b>${Math.round(s.dist)}</b> m` : '<b>–</b>'}</span></span>
      ${g == null ? '<span></span>' : `<span class="rv-sgc ${sgCls(g)}" aria-label="Strokes gained ${sgText(g)}">${sgText(g)}</span>`}
      <i class="rv-bar" aria-hidden="true"><b style="--w:${((s.dist ?? 0) / maxD).toFixed(3)}"></b></i>
      <span class="rv-res">${s.endLie ? `<em class="rv-lie lie-${s.endLie}">${lieName}</em>` : ''}${res}${s.penalty ? '<em class="rv-tagc pen">Penalty</em>' : ''}${s.mishit ? '<em class="rv-tagc">Mishit</em>' : ''}${rise}</span>
    </li>`;
  }).join('');

  // What comes after: the next hole, or back to the scorecard after the last.
  const nch = next ? holeFor(course, next.hole) : null;
  const upNext = next
    ? `<a class="rv-up" href="${go(next.hole)}" data-a="next">
        <span class="rv-up-art" aria-hidden="true">${holeThumb(next, nch)}</span>
        <span class="rv-up-txt"><small>Up next</small><b>Hole ${holeLabel(next.hole)}</b><span>Par ${next.par}${nch?.metres ? ` · ${nch.metres} m` : ''}${next.complete ? ` · ${esc(nameOf(next))}` : ''}</span></span>
        ${next.complete ? `<span class="rv-up-sc sc-mark ${scoreClass(next.toPar)}">${next.score}</span>` : ''}${chev}
      </a>`
    : `<a class="rv-up end" href="${cardHref}" data-back="grid">
        <span class="rv-up-txt"><small>That's the round</small><b>Back to the scorecard</b><span>${r.holesPlayed ? `${r.score} over ${r.holesPlayed} hole${r.holesPlayed === 1 ? '' : 's'}${r.toPar ? ` · ${signed(r.toPar)}` : ' · level par'}` : 'No scores yet'}</span></span>${chev}
      </a>`;

  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${stage.html}</div><div class="fx-cap" aria-hidden="true"></div>
  <section class="page rv-page fx-slide${stage.blank ? ' no-scene' : ''}">
    <div class="rv-grp" data-grp="hole">
      <header class="rv-head">
        <div class="rv-top">
          <div class="rv-backs">${fromHome
            ? `<a class="pr-back rv-back" href="#/" data-back="home">${chev}Home</a><a class="pr-back rv-back alt" href="${cardHref}" data-back="grid">Round</a>`
            : `<a class="pr-back rv-back" href="${cardHref}" data-back="grid">${chev}Round</a>`}</div>
          <nav class="rv-step" aria-label="Holes">
            <a class="rv-nav" data-a="prev" href="${go(prev?.hole ?? dh.hole)}" aria-label="Previous hole"${prev ? '' : ' aria-disabled="true" tabindex="-1"'}>${chev}</a>
            <a class="rv-nav nx" data-a="next" href="${go(next?.hole ?? dh.hole)}" aria-label="Next hole"${next ? '' : ' aria-disabled="true" tabindex="-1"'}>${chev}</a>
          </nav>
        </div>
        <p class="rv-kicker">${esc(course?.name ?? 'Course')}${when ? `<span> · ${esc(when)}</span>` : ''}</p>
        <div class="rv-tl">
          <h1 class="rv-title">${letters(`Hole ${holeLabel(dh.hole)}`)}</h1>
          <div class="rv-score" id="rvScore" aria-live="polite">${scoreBadge(dh)}</div>
        </div>
        <p class="rv-sub">Par ${dh.par}${ch?.metres ? ` · ${ch.metres} m` : ''}${ch?.si ? ` · Index ${ch.si}` : ''}</p>
      </header>
      <div class="rv-gap" aria-hidden="true"></div>
      <div class="rv-gapfoot">
        ${motion && stage.shots ? `<button type="button" class="rv-pill rv-replay" data-a="replay">${REPLAY_IC}Replay</button>` : '<span></span>'}
        ${credits ? `<p class="rv-credit">${credits}</p>` : ''}
      </div>
      <div class="rv-stats" style="--n:${tiles.length}">${tiles.join('')}</div>
      ${sgHtml}
      <div class="rv-card rv-shots" data-fx-id="shots">
        <h2 class="rv-cap">Shot by shot</h2>
        ${dh.shots.length ? `<ol class="rv-list">${shotRows}</ol>` : '<p class="rv-none">No shots marked on this hole.</p>'}
        <button type="button" class="rv-then" id="rvThen" data-a="green"${dh.putts ? '' : ' hidden'}><span class="rv-n rv-np">${PUTT_IC}</span><span class="rv-then-t">${thenPutts(dh.putts)}</span>${chev}</button>
      </div>
      <div class="rv-card rv-mapcard" data-fx-id="map">
        <div class="rv-cap-row"><h2 class="rv-cap">On the map</h2><button type="button" class="rv-round rv-expand" data-a="map" aria-label="Show the map full screen" aria-expanded="false">${EXPAND_IC}</button></div>
        <div class="rv-map"><div id="map" class="map"></div><button type="button" class="rv-pill rv-done" data-a="map" hidden>Done</button></div>
      </div>
    </div>
    <div class="rv-grp" data-grp="green">
      <div class="grp-hero rv-sec">
        <h2 class="grp-title" id="rvGreen">${letters('On the green')}</h2>
        <p class="grp-tag" id="rvTraySum">${esc(traySummary(hs, ch))}</p>
      </div>
      <div class="rv-ggap" aria-hidden="true"></div>
      <div class="rv-card rv-tray" id="ptray" data-fx-id="tray"></div>
      <div class="rv-next">${upNext}</div>
      <div class="rv-foot">
        <a class="rv-btn" href="${cardHref}" data-back="grid">Scorecard</a>
        <a class="rv-btn" href="#/round/${roundId}/hole/${dh.hole}">Edit hole</a>
      </div>
      ${credits ? `<p class="rv-credits">Course drawing ${credits}</p>` : ''}
    </div>
  </section>`;
  document.body.classList.add('fx-body');

  // The putt tray: edits save the round and update the numbers above and the green behind.
  let shownBadge = scoreBadge(dh);
  const tray = mountPuttTray(root.querySelector('#ptray'), {
    round, hole: dh.hole, ch, shots: dh.shots,
    save: async () => {
      await db.put('rounds', round);
      const hsNow = round.holes[dh.hole];
      const p = hsNow?.putts;
      const pe = root.querySelector('#rvPutts');
      pe.textContent = p ?? '–';
      pe._fxText = pe.textContent;
      const then = root.querySelector('#rvThen');
      then.hidden = !p;
      then.querySelector('.rv-then-t').textContent = thenPutts(p);
      const now = deriveRound(course, round, shots).holes.find((x) => x.hole === dh.hole);
      if (now) {
        // Redrawn (and ringed again) only when the score changed.
        const badge = scoreBadge(now);
        if (badge !== shownBadge) { root.querySelector('#rvScore').innerHTML = badge; shownBadge = badge; }
        root.querySelector('#rvGir').textContent = girText(now);
        root.querySelector('#rvGirT').classList.toggle('good', !!now.gir);
      }
      root.querySelector('#rvTraySum').textContent = traySummary(hsNow, ch);
      stage.setPutts(hsNow);
      fx.refresh();
    },
  });

  // The map: still in its card (the page scrolls past it), full screen to look round.
  let map = null, big = false;
  const pts = holePath(dh);
  const green = dh.green ?? pts.at(-1) ?? course?.centre ?? null;
  const placeMap = () => {
    if (!map) return;
    map.invalidateSize();
    const from = pts[0] ?? ch?.tee;
    const top = big ? 70 : 22, bottom = big ? 40 : 22;
    if (from && green && pts.length) frame(map, from, green, { padTop: top, padBottom: bottom });
    else fit(map, [...pts, green], 18, { top, bottom });
  };
  const HANDLERS = ['dragging', 'touchZoom', 'doubleClickZoom', 'scrollWheelZoom', 'boxZoom', 'keyboard'];
  if (hasMap()) {
    map = createMap(root.querySelector('#map'), green ?? { lat: -27.45, lon: 153 }, 17, { rotate: true });
    for (const h of HANDLERS) map[h]?.disable();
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
    requestAnimationFrame(placeMap);
  } else {
    root.querySelector('#map').innerHTML = '<p class="map-off">The map needs signal the first time.</p>';
    root.querySelector('.rv-expand').hidden = true;
  }
  const toggleMap = () => {
    const card = root.querySelector('.rv-mapcard');
    if (!map || !card) return;
    big = !big;
    card.classList.toggle('big', big);
    document.documentElement.classList.toggle('rv-lock', big);
    card.querySelector('.rv-expand').setAttribute('aria-expanded', String(big));
    card.querySelector('.rv-done').hidden = !big;
    for (const h of HANDLERS) map[h]?.[big ? 'enable' : 'disable']();
    requestAnimationFrame(placeMap);
  };

  const fx = mountReviewFx(root, { scenes: stage.scenes });
  reviewOpening(root.querySelector('.rv-page'));

  const onClick = (e) => {
    // Coming back from a hole: land on the hole grid, not the top of the page.
    const back = e.target.closest('[data-back]')?.dataset.back;
    const to = back === 'grid' ? 'holeGrid' : back === 'home' && home ? home : null;
    if (to) { try { sessionStorage.setItem('scrollTo', to); } catch { /* fine */ } }
    const btn = e.target.closest('button[data-a]');
    const a = btn?.dataset.a;
    if (a === 'replay') {
      stage.replay();
      fx.refresh();
      btn.querySelector('.ic')?.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-360deg)' }], { duration: 700, easing: 'cubic-bezier(.3,.7,.2,1)' });
    } else if (a === 'green') {
      root.querySelector('#rvGreen')?.scrollIntoView({ behavior: motion ? 'smooth' : 'auto', block: 'start' });
    } else if (a === 'map') toggleMap();
  };
  root.addEventListener('click', onClick);
  return {
    destroy() {
      root.removeEventListener('click', onClick);
      document.documentElement.classList.remove('rv-lock');
      map?.remove();
      tray.destroy();
      fx?.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}
