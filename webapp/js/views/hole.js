// Hole view: map, Mark ball, shot list and the hole's stats.
import * as db from '../db.js';
import * as gps from '../gps.js';
import { distance, bearing } from '../geo.js';
import { deriveHole, deriveRound, emptyHoleStat, playOrder, sortShots, reorderShots, holeFor, holeLabel, baseHoleN } from '../stats.js';
import { tracker, canRecord, canDetectStrokes } from '../transport.js';
import { prepareTracker, dismissTrackerShot, logHole, acceptPossible, dismissPossible, teeLies } from '../trackerround.js';
import { planPlay, holeFixed, entered, finishedWith, moveOnFrom, QUIET_MS } from '../holeplay.js';
import { noteFix, trail } from '../trail.js';
import { nth } from '../bests.js';
import { finishRound } from '../roundend.js';
import { session } from '../roundsession.js';
import { createMap, pin, line, circle, polygon, fit, ll, hasMap, frame, northUp, canRotate, drawHoleMap } from '../map.js';
import { openGreenSheet, viewPoint } from './green.js';
import { smoothed, LIE_LABEL, applyAutoLie, holeMapped } from '../holemap.js';
import { DEFAULT_BAG, LIES, DEFAULT_CENTRE, PUTTER } from '../config.js';
import { $, esc, m, signed, toast, vibrate, sheet, confirmSheet, info } from '../ui.js';
import { markEdited } from '../coursemerge.js';
import { mountPuttTray, traySummary } from './putttray.js';
import { keepTrayInStep, greenCentre } from '../puttline.js';
import { clubModel, clubShots, planTo, autoPlan, fullSpot, recordAim, surfaces, dest, playsLikeTo } from '../aim.js';
import { heightOf, needsTerrain, backfillTerrain } from '../terrain.js';
import { autoWind } from '../conditions.js';
import { windForRound, needsRefresh, fetchWind, logWind, compass, kmh, REFRESH_MS } from '../wind.js';
import { hasGame, scoreGame, ME } from '../games.js';
import { holeGameHtml, stepScore } from './gameui.js';
import { tweenNumber, rollHoleNumber, progress, riseIn, flip, pop, sparkle, mountHoleChrome } from '../holefx.js';

const FAIRWAY = [['hit', 'Hit'], ['left', 'Left'], ['right', 'Right'], ['short', 'Short']];
// How far the sheet's rounded top runs over the foot of the map (px; CSS --lap).
const SHEET_LAP = 22;
// Which way the player moved from the last hole shown in this round (for the
// hole number's roll): +1 forward, -1 back.
let lastHole = null;
function lastStep(roundId, n, order) {
  const was = lastHole?.round === roundId ? lastHole.n : null;
  lastHole = { round: roundId, n };
  if (was == null) return 1;
  return order.indexOf(n) >= order.indexOf(was) ? 1 : -1;
}
const SCORE_NAMES = { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double', 3: 'Triple' };

// Moving on by itself (0.32.0, docs/plan/hole-tracking.md). `nav` is set
// just before the app moves the screen on (the next hole says so and offers
// Back). When it may is moveOnFrom's (holeplay.js): it needs to know when the
// screen was last touched and when the app last came to the front.
let nav = null;
let touchedAt = 0, openedAt = Date.now();
globalThis.document?.addEventListener('pointerdown', () => { touchedAt = Date.now(); }, { capture: true, passive: true });
globalThis.document?.addEventListener('visibilitychange', () => { if (!document.hidden) openedAt = Date.now(); });
// A tap on › this soon after the screen moved on by itself was meant for the
// hole before: it would go two holes on.
const DOUBLE_MS = 2000;

export async function holeView(root, { roundId, hole }) {
  const round = await db.get('rounds', roundId);
  if (!round) { root.innerHTML = `<p class="empty">That round isn't on this phone.</p>`; return {}; }
  const course = await db.get('courses', round.courseId);
  // The tracker session's changes so far (read before the shots: a sync
  // that finishes while this screen opens is caught by onSession).
  let seenChanges = session.changes;
  let shots = await db.shotsForRound(roundId);
  const bag = await db.getSetting('bag', DEFAULT_BAG);
  const order = playOrder(course, round);
  const n = order.includes(hole) ? hole : order[0];
  // Ground height for uphill/downhill plays-like (null without terrain: Get hole maps).
  const height = (p) => heightOf(course, p);
  const pos = order.indexOf(n);

  // Which hole is on screen when, and who chose it, for the hole rules
  // (every round in play from 0.32.0; only tracker rounds before).
  const live = round.status !== 'done' && !round.finishedAt;
  const arrived = nav?.roundId === roundId ? nav : null;
  nav = null;
  if (round.currentHole !== n || (live && round.holeLog?.at(-1)?.hole !== n)) {
    round.currentHole = n;
    if (live && round.holeLog?.at(-1)?.hole !== n) {
      const by = arrived?.by ?? (round.holeLog?.length ? 'hand' : 'start');
      logHole(round, n, by);
    }
    await db.put('rounds', round);
  }

  const ch = () => holeFor(course, n);
  const hs = () => (round.holes[n] ??= emptyHoleStat());
  const holeShots = () => shots.filter((s) => s.hole === n);
  // Shots that could be this hole's but count on the one either side.
  const maybeHere = () => shots.filter((s) => s.maybeHole === n && s.hole !== n);
  const firstShotId = () => sortShots(holeShots())[0]?.id;
  const derived = () => deriveHole(ch(), hs(), holeShots());
  // The hole rules (holeplay.js) for this round as it stands, with the
  // phone's position now: for moving on by itself and for Mark ball.
  const autoOn = () => live && round.autoAdvance !== false;
  const modelShots = () => shots.filter((x) => x.shortGame !== 'chip' || holeFixed(x));
  const nowFix = () => { const f = gps.latest(); return f && Date.now() - f.time < 30000 && (f.accuracy ?? 99) <= 25 ? f : null; };
  const rules = (extra = {}) => planPlay({ course, round, shots: modelShots(), evidence: (session.roundId === roundId && session.evidence) || { events: [], trackTimes: [] },
    phone: trail(roundId), now: nowFix(), ...extra });
  const shownAt = Date.now();
  let checkedAt = 0, checkTimer = null, noteTimer = null;

  // Shots marked before the hole map was downloaded get their lie now, and
  // the hole's first shot is the tee shot even if an earlier one was deleted.
  {
    const tee = firstShotId();
    for (const s of holeShots()) {
      if ((s.id === tee || holeMapped(ch())) && applyAutoLie(s, ch(), s.id === tee)) await db.put('shots', s);
    }
  }

  // The hole screen (0.24.0): a smoked-glass header over a map that runs up
  // under it and stays put, and a frosted sheet with Mark ball, the shots and
  // the hole's stats that slides up over the map as you scroll. Motion in
  // holefx.js; design in docs/plan/round-screens.md.
  // Full-screen map stays on from hole to hole (read first, so the screen fades in rather than slides).
  const startFull = await db.getSetting('mapFull', false);
  const chev = (d) => `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  root.innerHTML = `
  <section class="hole hx${startFull ? ' map-full' : ''}">
    <header class="hole-head">
      <div class="hh-row">
        <button class="nav-btn" data-a="prev" aria-label="Previous hole" ${pos === 0 ? 'disabled' : ''}>${chev('M15 5l-7 7 7 7')}</button>
        <div class="hole-title">
          <span class="hole-no"><b>${holeLabel(n)}</b></span>
          <span class="hole-meta"><b>Par ${ch().par}${ch().metres ? ` <small>· ${ch().metres} m</small>` : ''}${order.length !== 18 || order[0] !== 1 ? ` <small>· ${pos + 1} of ${order.length}</small>` : ''}</b><span id="roundScore"></span></span>
        </div>
        <span class="hd-yd" id="hdYd" aria-hidden="true"></span>
        <button class="nav-btn" data-a="next" aria-label="Next hole">${chev('M9 5l7 7-7 7')}</button>
      </div>
      ${round.tracker ? '<div class="trk-strip" id="trk" aria-live="polite"></div>' : ''}
    </header>
    <div class="map-wrap fx-slide">
      <div id="map" class="map"></div>
      <div class="yardage" id="yardage" aria-live="polite"></div>
      <div class="map-tools">
        <button class="map-btn" data-a="locate" aria-label="Show my position"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M20.5 3.5L3.8 10.4l7 2.3 2.4 7z" fill="currentColor"/></svg></button>
        <button class="map-btn second" data-a="fullscreen" aria-label="Full-screen map" aria-pressed="false"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="map-btn third" data-a="rotate" aria-label="Map faces the hole" aria-pressed="true" hidden><span class="compass-n">N</span></button>
        <button class="map-btn fourth" data-a="greenview" aria-label="Green preview"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><ellipse cx="12" cy="16" rx="9" ry="5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 16V3l6 3-6 3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg></button>
        <button class="map-btn fifth" data-a="aim" aria-label="Club and aim" aria-pressed="false"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-dasharray="3.2 2.4"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg></button>
      </div>
      <div class="adv-note" id="advNote" role="status" hidden></div>
      <div class="map-hint" id="mapHint" hidden></div>
      <div class="crosshair" id="editCross" aria-hidden="true" hidden></div>
      <button class="map-chip" data-a="markedit" id="markChip" hidden></button>
      <div class="aim-card" id="aimCard" hidden></div>
      <div class="measure-card" id="measure" hidden></div>
      <div class="measure-tip" id="measureTip">Tap the map to measure</div>
    </div>
    <div class="hole-sheet fx-slide">
      <i class="sheet-grip" aria-hidden="true"></i>
      <div class="actions">
        <button class="btn mark" data-a="mark"><i class="mk-fill" aria-hidden="true"></i><span class="mark-label">Mark ball</span><small id="markSub">${round.tracker ? 'For a chip, or a shot the tracker missed' : 'Stand at your ball before you hit'}</small><i class="mk-done" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></i></button>
      </div>
      <ol class="shot-list" id="shots"></ol>
      <div class="hole-stats" id="hstats"></div>
      ${hasGame(round) ? '<div class="gm-wrap" id="hgame" aria-live="polite"></div>' : ''}
      <div class="hole-foot">
        <a class="btn ghost" href="#/round/${roundId}/card">Scorecard</a>
        ${pos === order.length - 1 && round.status !== 'done' ? '<button class="btn primary" data-a="finish">Finish round</button>' : `<button class="btn primary" data-a="next">${pos === order.length - 1 ? 'Scorecard' : `Hole ${holeLabel(order[pos + 1])}`}</button>`}
      </div>
    </div>
    <div class="mark-tools" id="markTools" hidden></div>
  </section>`;
  const holeEl = root.querySelector('.hole');
  document.body.classList.add('fx-body');
  // The header stays while the map and sheet slide in; its number rolls over.
  rollHoleNumber($('.hole-no', root), roundId, n, holeLabel(n), lastStep(roundId, n, order));
  // The map's room: the header over its top, the sheet's rounded edge over its foot.
  const chrome = mountHoleChrome(holeEl, {
    onHeight: () => { if (map) { map.invalidateSize(); if (lastFrom) orient(lastFrom); } },
    onCovered: () => drawHeaderYardage(),
  });
  const full = () => holeEl.classList.contains('map-full');
  const lap = () => (full() ? 0 : SHEET_LAP);
  const pads = () => ({ top: chrome.hh(), bottom: lap() });
  // What the sheet last showed, so a new shot rises in and a changed count flips.
  let shownRows = null;
  let shownStat = null;

  // ---------- map ----------
  let map = null;
  let layer = null;
  let me = null;
  let meAcc = null;
  let targetFor = null; // shot id waiting for a target tap
  let fittedToFix = false;
  let measure = null; // a tapped point: distance to it and on to the green
  let measureLayer = null;
  // Club and aim: the recommended (or dragged) circle from where the player is.
  let aimLayer = null;
  let model = null;        // the player's clubs: distance and miss (aim.js)
  let aimSpot = null;      // where the player dragged the circle (null: recommended)
  let aimClub = null;      // a club picked by hand
  let aimSetAt = null;     // where the player was when they moved it
  let aimPlan = null;
  let aimAuto = null;      // the last recommendation, kept while the player stands still
  let aimDragging = false;
  let aimSavedAt = 0;
  let wind = windForRound(round);
  let windTimer = null;
  let editing = false;      // marking the tee and green mid-round
  let fullBeforeEdit = false;

  let autoRotate = await db.getSetting('mapRotate', true);
  let aimOn = await db.getSetting('aimOn', true);
  let lastFrom = null;      // where the view was last aimed from
  let userMovedAt = 0;      // last time the player panned the map by hand

  if (hasMap()) {
    map = createMap($('#map', root), course.centre ?? DEFAULT_CENTRE, 17, { rotate: true });
    map.on('dragstart', () => { userMovedAt = Date.now(); });
    map.on('rotate', () => { drawCompass(); drawAimCard(); });
    if (canRotate()) $('[data-a="rotate"]', root).hidden = false;
    layer = window.L.layerGroup().addTo(map);
    measureLayer = window.L.layerGroup().addTo(map);
    aimLayer = window.L.layerGroup().addTo(map);
    map.on('click', onMapTap);
  } else {
    $('#map', root).innerHTML = `<p class="map-off">Map unavailable offline until the app has loaded once with signal. Marking still works.</p>`;
  }

  function drawMap() {
    if (!map) return;
    layer.clearLayers();
    const d = derived();
    const h = ch();
    drawHoleMap(h, layer);
    if (h.green) {
      if (h.shape?.polygon) polygon(smoothed(h.shape.polygon), 'green-outline').addTo(layer);
      else circle(h.green, d.radius, 'green-ring').addTo(layer);
      pin(h.green, 'flag', '<span></span>', { draggable: true, title: 'Green centre (drag to move)' })
        .on('dragend', (e) => moveGreen(e.target.getLatLng()))
        .addTo(layer);
    }
    if (h.front) pin(h.front, 'edge', '').addTo(layer);
    if (h.back) pin(h.back, 'edge', '').addTo(layer);
    if (h.tee && (!d.shots.length || editing)) pin(h.tee, 'tee', 'T').addTo(layer);

    const path = d.shots.map((s) => s.start);
    const last = d.shots[d.shots.length - 1];
    if (last?.end && last.endKind !== 'shot') path.push(last.end);
    if (path.length > 1) line(path, 'shot-line').addTo(layer);

    for (const s of d.shots) {
      if (s.target && s.targetKind === 'tapped') {
        line([s.start, s.target], 'target-line').addTo(layer);
        pin(s.target, 'target', '×').addTo(layer);
      }
      if (s.end && s.dist) {
        const mid = { lat: (s.start.lat + s.end.lat) / 2, lon: (s.start.lon + s.end.lon) / 2 };
        pin(mid, 'seg-label', `<span>${Math.round(s.dist)}</span>`, { interactive: false }).addTo(layer);
      }
      const other = shots.find((x) => x.id === s.id)?.maybeHole;
      pin(s.start, `shot ${s.source}${other != null ? ' maybe' : ''}`, `${s.index + 1}`, { draggable: true, title: other != null ? `Shot ${s.index + 1}, or hole ${holeLabel(other)}?` : `Shot ${s.index + 1}` })
        .on('click', () => (other != null ? openEither(s.id) : openShot(s.id)))
        .on('dragend', (e) => moveShot(s.id, e.target.getLatLng()))
        .addTo(layer);
    }
    // A shot that could be this hole's, counted on the hole either side.
    for (const s of maybeHere()) {
      if (s.lat == null) continue;
      pin(s, 'shot maybe-here', '?', { title: `Could be this hole's · counted on hole ${holeLabel(s.hole)}` })
        .on('click', () => openEither(s.id))
        .addTo(layer);
    }
    if (round.tracker) {
      for (const p of possibleHere()) {
        pin(p, 'shot possible', '?', { title: 'Possible shot from the tracker' })
          .on('click', () => openPossible(p.id))
          .addTo(layer);
      }
    }
    if (d.greenPos) {
      pin(d.greenPos, 'ball', '', { draggable: true, title: 'Ball on green' })
        .on('dragend', (e) => { const p = e.target.getLatLng(); hs().greenPos = { ...hs().greenPos, lat: p.lat, lon: p.lng }; save(); })
        .addTo(layer);
    }
    if (me) me.bringToFront?.();
  }

  // Aim the view from the player (or their last shot, or the tee) at the
  // green, so the hole plays up the screen like standing behind the ball.
  function aimPoint() {
    const fix = gps.latest();
    const g = ch().green;
    if (fix && g && distance(fix, g) < 700) return fix; // on this hole
    const last = derived().shots.at(-1);
    return last?.start ?? ch().tee ?? null;
  }

  function orient(from = aimPoint(), force = false) {
    if (!map || editing) return false;
    const g = ch().green;
    if (!from || !g) return false;
    if (!force && Date.now() - userMovedAt < 30000) return false; // don't fight a manual pan
    lastFrom = from;
    // With the aim circle up, a long hole is framed out to just past the
    // circle (still facing the green), so the circle is big enough to see
    // and drag; the card at the bottom gets room.
    let to = g;
    if (aimOn && !aimDragging) drawAim();
    const plan = aimPlan && distance(aimPlan.origin, from) < 10 ? aimPlan : null;
    if (plan) {
      const reach = distance(from, plan.spot) + plan.radius + 20;
      if (reach < distance(from, g)) to = dest(from, bearing(from, g), reach);
    }
    // Framed between the yardage under the header and the card (or the sheet) at the foot.
    const pad = pads();
    if (autoRotate && canRotate()) frame(map, from, to, { padTop: 120 + pad.top, padBottom: (plan ? 92 : 44) + pad.bottom });
    else { northUp(map); fit(map, [from, plan ? plan.spot : g, ...derived().shots.map((s) => s.start)], 18, pad); }
    return true;
  }

  function initialFit() {
    if (!map) return;
    if (orient(undefined, true)) { fittedToFix = !!gps.latest(); return; }
    const h = ch();
    const d = derived();
    const pts = [...d.shots.map((s) => s.start), d.greenPos, h.green, h.tee];
    if (!fit(map, pts, 18, pads())) {
      const prev = course.holes[baseHoleN(n) - 2]?.green;
      if (prev) map.setView(ll(prev), 17);
    } else fittedToFix = true;
  }

  function drawCompass() {
    const b = $('[data-a="rotate"]', root);
    if (!b || !map) return;
    const deg = map.getBearing?.() ?? 0;
    b.querySelector('.compass-n').style.transform = `rotate(${deg}deg)`;
    b.classList.toggle('on', autoRotate);
    b.setAttribute('aria-pressed', String(autoRotate));
    b.setAttribute('aria-label', autoRotate ? 'Map faces the hole. Tap for north up' : 'North up. Tap to face the hole');
  }

  function onMapTap(e) {
    if (editing) return;
    if (!targetFor) {
      measure = { lat: e.latlng.lat, lon: e.latlng.lng };
      vibrate(10);
      drawMeasure();
      showAimCard();
      return;
    }
    const s = shots.find((x) => x.id === targetFor);
    targetFor = null;
    $('#mapHint', root).hidden = true;
    if (!s) return;
    s.target = { lat: e.latlng.lat, lon: e.latlng.lng };
    db.put('shots', s);
    render();
    toast('Target set');
  }

  async function moveShot(id, p) {
    const s = shots.find((x) => x.id === id);
    if (!s) return;
    s.lat = p.lat; s.lon = p.lng; s.edited = true;
    applyAutoLie(s, ch(), firstShotId() === s.id);
    await db.put('shots', s);
    render();
    toast(`Shot ${derived().shots.find((x) => x.id === id).index + 1} moved`);
  }

  async function moveGreen(p) {
    const h = ch();
    h.green = { lat: p.lat, lon: p.lng, estimated: false };
    markEdited(h, 'green');
    await db.put('courses', course);
    render();
    toast('Green centre moved for this course');
  }

  // ---------- plays like ----------
  // Uphill/downhill (course terrain) and the wind. The rise or drop shows
  // from 1 m; the plays-like distance when it's 2 m or more off the real one.
  const riseText = (rise) => (rise == null || Math.abs(rise) < 1 ? '' : `${rise > 0 ? '↑' : '↓'}${Math.round(Math.abs(rise))} m`);
  function playsLine(origin, spot, cls) {
    if (!origin || !spot) return '';
    const r = playsLikeTo({ origin, spot, wind, height });
    const plays = Math.abs(r.playsLike - r.dist) >= 2;
    const rise = riseText(r.rise);
    if (!plays && !rise) return '';
    const label = `${plays ? `plays ${m(r.playsLike)}` : 'plays the same'}${rise ? ` · ${r.rise > 0 ? 'uphill' : 'downhill'} ${rise.slice(1)}` : ''}`;
    return `<em class="${cls}" aria-label="${label}">${plays ? `plays ${m(r.playsLike)}` : ''}${rise ? `${plays ? ' ' : ''}<small>${rise}</small>` : ''}</em>`;
  }

  // ---------- measure: me -> point -> green ----------
  // From the live GPS position, or from your last marked shot when there's no fix.
  function measureOrigin() {
    const fix = gps.latest();
    if (fix) return { p: fix, label: 'you' };
    const last = derived().shots.at(-1);
    return last ? { p: last.start, label: 'last shot' } : null;
  }

  function drawMeasure() {
    const card = $('#measure', root);
    const tip = $('#measureTip', root);
    if (tip) tip.hidden = !!measure || !map;
    if (!map) return;
    measureLayer.clearLayers();
    if (!measure) { card.hidden = true; return; }
    const o = measureOrigin();
    const g = ch().green;
    const toPt = o ? distance(o.p, measure) : null;
    const toGreen = g ? distance(measure, g) : null;
    const mid = (a, b) => ({ lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 });
    if (o) {
      line([o.p, measure], 'measure-line').addTo(measureLayer);
      pin(mid(o.p, measure), 'seg-label measure-label', `<span>${m(toPt)}</span>`, { interactive: false }).addTo(measureLayer);
    }
    if (g) {
      line([measure, g], 'measure-line second').addTo(measureLayer);
      pin(mid(measure, g), 'seg-label measure-label', `<span>${m(toGreen)}</span>`, { interactive: false }).addTo(measureLayer);
    }
    pin(measure, 'measure', '<span></span>', { draggable: true, title: 'Measure point (drag to move)' })
      .on('drag', (e) => { const p = e.target.getLatLng(); measure = { lat: p.lat, lon: p.lng }; drawMeasureCard(); })
      .on('dragend', () => drawMeasure())
      .addTo(measureLayer);
    drawMeasureCard();
  }

  function drawMeasureCard() {
    const card = $('#measure', root);
    const o = measureOrigin();
    const g = ch().green;
    const toPt = o ? distance(o.p, measure) : null;
    const toGreen = g ? distance(measure, g) : null;
    card.hidden = false;
    card.innerHTML = `
      <div class="mc-cell"><b>${o ? m(toPt) : '–'}</b><i>${o ? `From ${o.label}` : 'No GPS fix'}</i>${o ? playsLine(o.p, measure, 'mc-plays') : ''}</div>
      ${g ? `<div class="mc-cell"><b>${m(toGreen)}</b><i>Then to green</i>${playsLine(measure, g, 'mc-plays')}</div>` : ''}
      <button class="mc-close" data-a="clearmeasure" aria-label="Clear measure point">×</button>`;
  }

  // ---------- club and aim ----------
  // A circle as big as the player's usual miss with the recommended club,
  // where they should finish; a line to the aim point (upwind of the circle
  // in a crosswind). Drag the circle to choose another spot: the club and
  // the circle's size follow the distance. Logic in aim.js.
  function aimFrom() {
    const fix = gps.latest();
    const h = ch();
    if (!h.green) return null;
    const ds = derived().shots;
    if (fix && distance(fix, h.green) < 700) {
      const onTee = !ds.length && (!h.tee || distance(fix, h.tee) < 40);
      let lie = onTee ? 'tee' : surfaces(h, fix).lie(fix);
      if (lie === 'water') lie = 'rough';
      return { p: { lat: fix.lat, lon: fix.lon }, lie, live: true };
    }
    // No position on this hole yet: plan the tee shot from the tee.
    if (!ds.length && h.tee) return { p: h.tee, lie: 'tee', live: false };
    return null;
  }

  function currentPlan(from) {
    const base = { origin: from.p, model, wind, lie: from.lie, height };
    const g = ch().green;
    if (aimSpot) return planTo({ ...base, spot: aimSpot, club: aimClub });
    if (aimClub) {
      const c = model.find((x) => x.club === aimClub);
      if (c) {
        const full = fullSpot(from.p, c, bearing(from.p, g), wind, from.lie, height);
        return planTo({ ...base, spot: distance(from.p, full) >= distance(from.p, g) ? g : full, club: aimClub });
      }
    }
    const a = aimAuto;
    if (!a || distance(a.p, from.p) > 3 || a.lie !== from.lie || a.wind !== wind || a.model !== model || a.green !== g) {
      aimAuto = { p: from.p, lie: from.lie, wind, model, green: g, plan: autoPlan({ ...base, courseHole: ch() }) };
    }
    return aimAuto.plan;
  }

  let aimShapes = null;
  function drawAim() {
    const btn = $('[data-a="aim"]', root);
    btn.classList.toggle('on', aimOn);
    btn.setAttribute('aria-pressed', String(aimOn));
    if (!map) return;
    aimLayer.clearLayers();
    aimShapes = null;
    aimPlan = null;
    const from = aimOn && !editing && model?.length ? aimFrom() : null;
    if (from && (aimSpot || aimClub) && aimSetAt && distance(from.p, aimSetAt) > 25) {
      aimSpot = null; aimClub = null; aimSetAt = null; // walked to the next shot: back to the recommendation
    }
    if (from && from.lie !== 'green') aimPlan = currentPlan(from);
    if (!aimPlan) { showAimCard(); return; }
    const p = aimPlan;
    aimShapes = {
      circle: circle(p.spot, p.radius, 'aim-circle').addTo(aimLayer),
      line: line([p.origin, p.aim], 'aim-line').addTo(aimLayer),
      drift: line([p.aim, p.spot], 'aim-drift').addTo(aimLayer),
      point: pin(p.aim, 'aim-point', '<span></span>', { interactive: false }).addTo(aimLayer),
      handle: pin(p.spot, 'aim-handle', `<i></i><span>${esc(p.club)}</span>`, { draggable: true, title: 'Aim circle (drag to move)' })
        .on('dragstart', () => { aimDragging = true; })
        .on('drag', (e) => { const q = e.target.getLatLng(); moveAim({ lat: q.lat, lon: q.lng }); })
        .on('dragend', () => { aimDragging = false; vibrate(10); drawAim(); saveAim('moved'); })
        .addTo(aimLayer),
    };
    placeAimShapes();
    drawAimCard();
  }

  // Move the drawn circle without redrawing the layer (the handle is being dragged).
  function moveAim(spot) {
    const from = aimFrom();
    if (!from) return;
    aimSpot = spot; aimClub = null; aimSetAt = from.p;
    const p = planTo({ origin: from.p, spot, model, wind, lie: from.lie, height });
    if (!p) return;
    const changed = aimPlan?.club !== p.club;
    aimPlan = p;
    placeAimShapes();
    drawAimCard();
    if (changed) vibrate(8);
  }

  function placeAimShapes() {
    const p = aimPlan, s = aimShapes;
    if (!p || !s) return;
    s.circle.setLatLng(ll(p.spot)).setRadius(p.radius);
    s.line.setLatLngs([ll(p.origin), ll(p.aim)]);
    const offset = distance(p.aim, p.spot) > 1.5;
    s.drift.setLatLngs(offset ? [ll(p.aim), ll(p.spot)] : []);
    s.point.setLatLng(ll(p.aim)).setOpacity(offset ? 1 : 0);
    const label = s.handle.getElement?.()?.querySelector('span');
    if (label) label.textContent = p.club;
  }

  function showAimCard() {
    const card = $('#aimCard', root);
    if (card) card.hidden = !aimPlan || !!measure || editing;
  }

  function windText(p) {
    if (!wind) return '<button class="aim-wind" data-a="aimwind">No wind reading · tap to get it</button>';
    const w = p.wind;
    if (wind.from == null) return `<button class="aim-wind" data-a="aimwind">Wind ${kmh(wind.speed)} km/h (from the round's conditions) · no direction</button>`;
    const turn = (wind.from + 180 + (map?.getBearing?.() ?? 0)) % 360;
    const arrow = `<svg class="aim-arrow" viewBox="0 0 20 20" width="18" height="18" style="transform:rotate(${turn.toFixed(0)}deg)" aria-hidden="true"><path d="M10 2l5 8h-3.5v8h-3v-8H5z" fill="currentColor"/></svg>`;
    const parts = [];
    if (Math.abs(w.along) >= 1) parts.push(w.along < 0 ? 'into you' : 'helping');
    if (Math.abs(w.cross) >= 1) parts.push(`from the ${w.cross > 0 ? 'left' : 'right'}`);
    const aimNote = Math.abs(w.drift) >= 1.5 ? ` · aim ${Math.round(Math.abs(w.drift))} m ${w.drift > 0 ? 'left' : 'right'}` : '';
    return `<button class="aim-wind" data-a="aimwind" aria-label="Wind ${kmh(wind.speed)} km/h from the ${compass(wind.from)}. Tap to update">${arrow}${kmh(wind.speed)} km/h${parts.length ? ` ${parts.join(', ')}` : ''}${aimNote}</button>`;
  }

  function drawAimCard() {
    const card = $('#aimCard', root);
    const p = aimPlan;
    if (!card || !p) { showAimCard(); return; }
    const rise = riseText(p.rise);
    const plays = (Math.abs(p.playsLike - p.dist) >= 2 ? ` <span>plays ${m(p.playsLike)}</span>` : '')
      + (rise ? ` <span class="aim-rise" aria-label="${p.rise > 0 ? 'uphill' : 'downhill'} ${rise.slice(1)}">${rise}</span>` : '');
    const tag = p.part ? 'part shot' : p.long ? 'stretch' : aimSpot ? 'moved' : p.goingFor === 'layup' ? 'lay up' : p.goingFor === 'green' ? 'green' : '';
    card.innerHTML = `
      <button class="aim-club" data-a="aimclub" aria-label="Club ${esc(p.club)}. Tap to choose another"><b>${esc(p.club)}</b><i>±${Math.round(p.radius)} m</i></button>
      <div class="aim-info">
        <div class="aim-dist"><b>${m(p.dist)} m</b>${plays}${tag ? ` <em>${tag}</em>` : ''}</div>
        ${windText(p)}
      </div>
      ${aimSpot || aimClub ? '<button class="aim-reset" data-a="aimreset">Auto</button>' : ''}`;
    showAimCard();
  }

  // Saved when the player moves the circle or picks a club, and every 20 s
  // or so while they stand with it up (throttled), on GPS fixes only.
  function saveAim(by, throttled = false) {
    const from = aimFrom();
    if (!aimPlan || !from?.live) return;
    if (throttled && Date.now() - aimSavedAt < 20000) return;
    if (recordAim(hs(), aimPlan, Date.now(), by)) { aimSavedAt = Date.now(); db.put('rounds', round); }
  }

  function openAimClubs() {
    const from = aimFrom();
    if (!model?.length || !from) return;
    const i = info('aim-how', `<p>The circle is where the ball should finish, as big as your usual miss with that club: 80% of your shots land inside it, left or right and long or short, with outliers (tops, shanks) left out. It comes from your own shots with that club in every round on this phone; clubs with few shots lean on typical distances scaled to how far you hit your other clubs.</p>
      <p>The recommendation tries each club in a fan of directions and picks the spot with the fewest expected strokes to finish the hole, allowing for bunkers, water, trees and rough on the hole map and the live wind. Into the wind a shot plays about 2% longer per m/s (8 km/h); downwind about 1% shorter; a crosswind moves it sideways, so aim at the small ring.</p>
      <p>Uphill and downhill: a shot to a spot above you plays 1 m longer for every metre it's higher; one below you plays about 0.8 m shorter per metre lower (↑ and ↓ on the card, and under the green and measure distances). Heights come with the hole maps (Courses › the course › Refresh hole maps), from Queensland LiDAR (© State of Queensland), so they're only there for courses in Queensland.</p>
      <p>Drag the circle to choose your own spot: the club and the circle's size follow its distance. <b>Auto</b> goes back to the recommendation.</p>
      <p>Wind: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0), asked for the course (not your position) every 10 minutes. Tap the wind line to update it. With no signal it uses the round's Wind choice (strength only).</p>`);
    const rows = model.filter((c) => from.lie === 'tee' || !/^(dr|driver|1w)$/i.test(c.club)).map((c) => `
      <button class="aim-row ${aimPlan?.club === c.club ? 'on' : ''}" data-club="${esc(c.club)}">
        <b>${esc(c.club)}</b><span>${c.dist} m</span><span>±${Math.round(c.radius)} m</span>
        <small>${c.own ? `${c.n} shot${c.n === 1 ? '' : 's'}` : c.n ? `${c.n} shot${c.n === 1 ? '' : 's'} + typical` : 'typical'}</small>
      </button>`).join('');
    sheet(`
      <h3 class="sheet-title">Club${i.btn}</h3>${i.body}
      <div class="aim-rows">${rows}</div>
      <div class="sheet-row"><button class="btn ghost" data-g="auto">Recommended</button><button class="btn primary" data-g="close">Done</button></div>`,
    (el, close) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.club) { aimClub = b.dataset.club; aimSpot = null; aimSetAt = from.p; close(); drawAim(); saveAim('club'); }
        else if (b.dataset.g === 'auto') { aimClub = null; aimSpot = null; close(); drawAim(); }
        else if (b.dataset.g === 'close') close();
      });
    });
  }

  // The player's clubs, from every round on the phone (after the screen is up).
  (async () => {
    const [courses, rounds, all] = await Promise.all([db.all('courses'), db.all('rounds'), db.all('shots')]);
    model = clubModel(clubShots(courses, rounds, all), bag);
    drawAim();
    if (aimPlan && !orient()) drawAim(); // frame the circle, unless the player has panned
  })().catch(() => {});

  async function refreshWind(force = false, tapped = false) {
    if (!force && !needsRefresh(round)) return;
    const at = course.centre ?? ch().green ?? ch().tee;
    if (!at) return;
    try {
      const w = await fetchWind(at);
      logWind(round, w);
      autoWind(round); // the round's Wind choice follows the live readings
      await db.put('rounds', round);
      wind = windForRound(round);
      drawAim();
      if (tapped) toast(`Wind ${kmh(w.speed)} km/h from the ${compass(w.from)}`);
    } catch {
      if (tapped) toast('No wind reading: no signal?', 'warn');
    }
  }
  if (!round.finishedAt) {
    refreshWind();
    windTimer = setInterval(() => refreshWind(), REFRESH_MS);
  }
  // A course with green slopes from before 0.18.0 has no heights for
  // uphill/downhill yet: get them once, in the background.
  if (needsTerrain(course)) {
    backfillTerrain(course).then(async (r) => {
      if (r !== 'fetched' && r !== 'partial') return;
      const t = course.terrain;
      await db.update('courses', course.id, (c) => { c.terrain = t; });
      aimAuto = null;
      drawYardage();
      drawAim();
    }).catch(() => {});
  }

  // ---------- live position + yardage ----------
  const unsub = gps.subscribe((fix, err) => {
    if (err) {
      if (err.code === 1) {
        const el = $('#yardage', root);
        el.dataset.k = 'note';
        el.innerHTML = `<div class="yd-note">Location is off for this site. Allow it in Settings › Privacy › Location Services › Safari Websites.</div>`;
      }
      return;
    }
    if (map) {
      if (!me) {
        meAcc = window.L.circle(ll(fix), { radius: fix.accuracy, className: 'me-acc', interactive: false }).addTo(map);
        me = window.L.circleMarker(ll(fix), { radius: 7, className: 'me', interactive: false }).addTo(map);
      } else { me.setLatLng(ll(fix)); meAcc.setLatLng(ll(fix)).setRadius(fix.accuracy); }
      if (!fittedToFix && !editing) {
        fittedToFix = true;
        if (!orient(undefined, true)) {
          const h = ch();
          if (!fit(map, [fix, h.green, h.tee], 18, pads())) map.setView(ll(fix), 18);
        }
      } else if (lastFrom && ch().green && distance(fix, ch().green) < 700 && distance(fix, lastFrom) > 30) {
        orient(fix); // walked to the ball: re-aim, unless they've just panned
      }
    }
    drawYardage();
    if (measure) drawMeasure();
    if (!aimDragging) { drawAim(); saveAim(aimSpot ? 'moved' : aimClub ? 'club' : 'auto', true); }
    // Where the phone has been, for the hole rules; and whether play has moved on.
    if (live) { noteFix(roundId, fix); checkAdvance(); }
  });

  // One glass bar: front, centre (big) and back, rolling to each new reading.
  function drawYardage() {
    const el = $('#yardage', root);
    const fix = gps.latest();
    const h = ch();
    const note = (html) => { el.dataset.k = 'note'; el.innerHTML = `<div class="yd-note">${html}</div>`; };
    if (!h.green) {
      note(`No green for this hole yet. ${map ? `Tap <b>Mark ${ch().tee ? 'green' : 'tee & green'}</b> on the map to set it.` : 'Place it on the course\'s map under Courses.'}`);
      drawHeaderYardage();
      return;
    }
    if (!fix) { note('<i class="yd-seek" aria-hidden="true"></i>Finding GPS…'); drawHeaderYardage(); return; }
    const c = distance(fix, h.green);
    const f = h.front ? distance(fix, h.front) : null;
    const b = h.back ? distance(fix, h.back) : null;
    const key = `${f != null}${b != null}${!!h.green.estimated}`;
    if (el.dataset.k !== key) {
      el.dataset.k = key;
      el.innerHTML = `
        <div class="yd-bar">
          ${f != null ? '<div class="yd small"><span data-y="f"></span><i>Front</i></div>' : ''}
          <div class="yd"><span data-y="c"></span><i>${h.green.estimated ? 'Green (approx.)' : 'Centre'}</i><em class="yd-pl"></em></div>
          ${b != null ? '<div class="yd small"><span data-y="b"></span><i>Back</i></div>' : ''}
        </div>
        <div class="yd-acc"></div>`;
    }
    tweenNumber($('[data-y="f"]', el), f);
    tweenNumber($('[data-y="c"]', el), c);
    tweenNumber($('[data-y="b"]', el), b);
    const pl = $('.yd-pl', el);
    const plays = playsLine(fix, h.green, 'yd-plays');
    if (pl._html !== plays) { pl._html = plays; pl.innerHTML = plays; }
    $('.yd-acc', el).textContent = `±${Math.round(fix.accuracy)} m`;
    drawHeaderYardage();
  }

  // With the sheet pulled up over the map, the header shows the distance to the green.
  function drawHeaderYardage() {
    const el = $('#hdYd', root);
    if (!el) return;
    const fix = gps.latest(), g = ch().green;
    const d = fix && g ? distance(fix, g) : null;
    const on = d != null && d < 1500;
    el.classList.toggle('none', !on);
    if (!on) return;
    if (!el.firstElementChild) el.innerHTML = '<b></b><small>m</small>';
    tweenNumber(el.firstElementChild, d);
  }

  // ---------- lists and stats ----------
  function possibleHere() { return round.tracker ? (trk.possible ?? []).filter((p) => p.hole === n) : []; }

  function openPossible(id) {
    const p = possibleHere().find((x) => x.id === id);
    if (!p) return;
    const at = new Date(p.time).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
    sheet(`
      <h3 class="sheet-title">Possible shot · ${esc(at)}</h3>
      <p class="sheet-sub">The tracker felt a swing here${p.peakGyro ? ` (${p.peakGyro} °/s)` : ''} but didn't count it: ${esc(p.why)}.</p>
      <div class="sheet-row">
        <button class="btn ghost" data-p="no">Not a shot</button>
        <button class="btn primary" data-p="yes">Add as shot</button>
      </div>
      <p class="sheet-note">Either answer helps tune the tracker.</p>`,
    (el, close) => {
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-p]')?.dataset.p;
        if (!a) return;
        close();
        if (a === 'yes') {
          const shot = await acceptPossible(round, course, p, shots);
          shots.push(shot);
          toast('Shot added');
        } else {
          await dismissPossible(round, p);
          toast('Marked as not a shot');
        }
        trk.possible = trk.possible.filter((x) => x.id !== id);
        render();
      });
    });
  }

  // A shot that could be either hole: what it would be on hole h (its
  // number there, counting the shots hit before it).
  function shotOn(raw, h) {
    const k = shots.filter((x) => x.hole === h && x.id !== raw.id && x.shortGame !== 'chip' && x.time != null && x.time < raw.time).length;
    return k === 0 ? 'tee shot' : `shot ${k + 1}`;
  }
  const clock = (t) => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });

  function drawShots() {
    const d = derived();
    const el = $('#shots', root);
    const maybe = possibleHere().length;
    const maybeRow = maybe ? `<li class="shot-foot">${maybe} possible shot${maybe === 1 ? '' : 's'} from the tracker: tap the <b>?</b> on the map to add or dismiss.</li>` : '';
    // Shots counted on the hole either side that could be this hole's.
    const hereRows = maybeHere().map((s) => `
      <li><button class="shot-row maybe-row" data-a="either" data-id="${s.id}">
        <span class="shot-n maybe">?</span>
        <span class="mr-text"><b>Could be this hole's ${shotOn(s, n)}</b><small>${esc(clock(s.time))} · counted on hole ${holeLabel(s.hole)}</small></span>
        <span class="mr-go" aria-hidden="true">›</span>
      </button></li>`).join('');
    if (!d.shots.length) {
      shownRows = 0;
      el.innerHTML = (round.tracker
        ? `<li class="shot-empty">No shots yet. Hit away: shots the tracker saves appear here and on the map (blue rings) within a few seconds.</li>`
        : `<li class="shot-empty">No shots yet. On the tee, tap <b>Mark ball</b>, then hit.</li>`) + hereRows + maybeRow;
      return;
    }
    const before = shownRows;
    shownRows = d.shots.length;
    const otherOf = (id) => shots.find((x) => x.id === id)?.maybeHole;
    el.innerHTML = d.shots.map((s) => {
      const other = otherOf(s.id);
      return `
      <li><button class="shot-row${other != null ? ' maybe' : ''}" data-a="${other != null ? 'either' : 'shot'}" data-id="${s.id}">
        <span class="shot-n ${s.source === 'tracker' ? 'trk' : ''}${other != null ? ' maybe' : ''}">${s.index + 1}</span>
        <span class="shot-club ${s.club ? '' : 'unset'}">${esc(s.club ?? 'Club')}</span>
        <span class="shot-dist">${s.dist ? `${Math.round(s.dist)} m` : '–'}${s.endKind === 'green-centre' ? '<sup>*</sup>' : ''}</span>
        <span class="shot-res ${s.onGreen && s.approach ? 'good' : ''}">${other != null ? `<em class="or-hole">or hole ${holeLabel(other)}?</em> ` : ''}${s.endLie ? `<em class="lie lie-${s.endLie}">${LIE_LABEL[s.endLie]}</em> ` : ''}${esc(s.result || '')}${s.penalty ? ' <em class="pen">Penalty</em>' : ''}${s.mishit ? ' <em>Mishit</em>' : ''}</span>
      </button></li>`;
    }).join('') +
      (d.shots.some((s) => s.endKind === 'green-centre') ? '<li class="shot-foot">* to green centre.</li>' : '') + hereRows + maybeRow;
    if (before != null && d.shots.length > before) riseIn([...el.querySelectorAll('.shot-row')].slice(before));
  }

  // ---------- which hole a shot was on ----------
  // A shot the hole rules couldn't place: counted on one hole, shown on both
  // until later shots settle it or the player says.
  function openEither(id) {
    const raw = shots.find((x) => x.id === id);
    if (!raw) return;
    if (raw.maybeHole == null) { if (raw.hole === n) openShot(id); return; }
    const [early, late] = order.indexOf(raw.hole) < order.indexOf(raw.maybeHole) ? [raw.hole, raw.maybeHole] : [raw.maybeHole, raw.hole];
    const p = { lat: raw.lat, lon: raw.lon };
    const lateTee = holeFor(course, late)?.tee, earlyGreen = holeFor(course, early)?.green;
    const facts = [
      clock(raw.time),
      raw.lat != null && lateTee ? `${m(distance(p, lateTee))} m from the ${nth(baseHoleN(late))} tee` : null,
      raw.lat != null && earlyGreen ? `${m(distance(p, earlyGreen))} m from the ${nth(baseHoleN(early))} green` : null,
    ].filter(Boolean).join(' · ');
    const choice = (h) => `<button class="btn either-btn${h === raw.hole ? ' counted' : ''}" data-h="${h}"><b>Hole ${holeLabel(h)}</b><small>its ${shotOn(raw, h)}${h === raw.hole ? ' · counted now' : ''}</small></button>`;
    const i = info('either-how', `<p>The app puts each shot on a hole from the whole round: where it was hit, the putts and time on each green, where the tracker walked and the time between shots. A shot by the next tee could be a chip on the hole you're finishing or the next hole's tee shot, and here it couldn't tell.</p>
      <p>Until you choose, it counts once, on the likelier hole, so the round's total is right either way. Your next shots often settle it by themselves.</p>`);
    sheet(`
      <h3 class="sheet-title">Which hole was this shot on?${i.btn}</h3>${i.body}
      <p class="sheet-sub">${esc(facts)}</p>
      <div class="either-pick">${choice(early)}${choice(late)}</div>
      <div class="sheet-row"><button class="btn ghost" data-h="later">Decide later</button>${raw.hole === n ? '<button class="btn ghost" data-h="details">Shot details</button>' : ''}</div>`,
    (el, close) => {
      el.addEventListener('click', async (e) => {
        const h = e.target.closest('[data-h]')?.dataset.h;
        if (!h) return;
        close();
        if (h === 'details') { openShot(id); return; }
        if (h !== 'later') await putOnHole(raw, Number(h));
      });
    });
  }

  // The player chooses a shot's hole (from the either sheet or the Hole row
  // in the shot sheet): the rules leave it there from now on.
  async function putOnHole(shot, h) {
    // This screen's copy (a sync while the sheet was open may have read the shots again).
    const raw = shots.find((x) => x.id === shot.id) ?? shot;
    const from = raw.hole;
    raw.hole = h;
    raw.holeByHand = true;
    delete raw.maybeHole;
    delete raw.holeAuto;
    if (from !== h) delete raw.order;   // its place among the other hole's shots
    const changed = new Set([raw, ...teeLies(course, shots, [from, h])]);
    for (const x of changed) await db.put('shots', x);
    vibrate();
    render();
    toast(from === h ? `Shot on hole ${holeLabel(h)}` : `Shot moved to hole ${holeLabel(h)}`);
  }

  function drawStats() {
    const d = derived();
    const h = hs();
    const par = ch().par;
    const stepper = (key, label, val, auto = false) => `
      <div class="stepper${auto ? ' auto' : ''}">
        <span class="st-label">${label}${auto ? ' <small>(tracker)</small>' : ''}</span>
        <button class="st-btn" data-a="dec" data-k="${key}" aria-label="Less ${label}">−</button>
        <span class="st-val">${val}</span>
        <button class="st-btn" data-a="inc" data-k="${key}" aria-label="More ${label}">+</button>
      </div>`;
    const name = d.toPar != null ? SCORE_NAMES[d.toPar] ?? (d.toPar > 0 ? `+${d.toPar}` : `${d.toPar}`) : '';
    const pressN = trk.presses[n] ?? 0;
    const trkInfo = round.tracker && info('hole-tracker', `${round.shortGame
      ? '<p>A value with a dashed outline came from the tracker: tap it to confirm, or tap the right one. It can\'t feel short tap-ins, so once you\'ve left a green it allows for one (one putt felt counts as two). A wrong chip on the map can be deleted.</p>'
      : '<p>Enter chips and putts here after the hole.</p>'}
      <p>${round.shortGame ? 'The pin is marked where you bend down to take the ball out of the hole. It can miss a hole: double press the tracker\'s button as you take the ball out to make sure.'
        : 'Double press the tracker\'s button as you take the ball out of the hole to mark the pin.'}</p>`, 'trk-hint');
    $('#hstats', root).innerHTML = `
      ${round.tracker ? `<p class="trk-hint">${round.shortGame ? 'Chips and putts from the tracker <b>(beta)</b>.'
        : pressN ? `The tracker counted <b>${pressN}</b> button press${pressN === 1 ? '' : 'es'} on this hole.` : 'Enter chips and putts after the hole.'}${h.pinMark ? ' <b>Pin marked.</b>' : h.pinFound ? ' <b>Pin found.</b>' : ''}${trkInfo.btn}</p>${trkInfo.body}` : ''}
      <div class="stat-block">
        <span class="sb-label">Putts</span>
        <div class="seg putts" role="group" aria-label="Putts">
          ${[0, 1, 2, 3, 4].map((p) => `<button data-a="putts" data-v="${p}" class="${h.putts === p || (p === 4 && (h.putts ?? 0) > 4) ? (h.puttsAuto ? 'auto' : 'on') : ''}">${p === 4 && (h.putts ?? 0) > 4 ? h.putts : p}${p === 4 ? '+' : ''}</button>`).join('')}
        </div>
      </div>
      ${greenCentre(ch()) ? `
      <button class="tray-row" data-a="tray">
        <span><b>Putts on the green</b><small>${esc(traySummary(h, ch()))}</small></span><i>${(h.putts ?? 0) > 0 ? 'Edit ›' : 'Add ›'}</i>
      </button>` : ''}
      ${par >= 4 ? `
      <div class="stat-block">
        <span class="sb-label">Tee shot${d.fairwayAuto ? ' <small>(from target)</small>' : ''}</span>
        <div class="seg fw" role="group" aria-label="Fairway">
          ${FAIRWAY.map(([v, t]) => `<button data-a="fw" data-v="${v}" class="${d.fairway === v ? (d.fairwayAuto ? 'auto' : 'on') : ''}">${t}</button>`).join('')}
        </div>
      </div>` : ''}
      <div class="steppers">
        ${stepper('chips', 'Chips', h.chips, !!h.chipsAuto)}
        ${stepper('bunker', 'Bunker', h.bunker)}
        ${stepper('penalties', 'Penalties', h.penalties)}
      </div>
      <button class="score-line" data-a="score">
        <span>Score</span>
        <b class="sl-num ${d.toPar > 0 ? 'over' : d.toPar < 0 ? 'under' : ''}">${d.score ?? '–'}</b>
        <span class="score-name">${d.complete ? name : d.started ? 'enter putts to finish' : ''}${h.score != null ? ' · edited' : ''}</span>
      </button>`;
    // What changed since the last draw: counts flip, a new score lands, a
    // birdie or better sparkles once.
    const now = { chips: h.chips ?? 0, bunker: h.bunker ?? 0, penalties: h.penalties ?? 0, score: d.score ?? null, complete: !!d.complete, toPar: d.toPar, name };
    const was = shownStat;
    shownStat = now;
    if (!was) return;
    const box = $('#hstats', root);
    for (const k of ['chips', 'bunker', 'penalties']) {
      if (now[k] !== was[k]) flip($(`[data-k="${k}"]`, box)?.parentElement?.querySelector('.st-val'), Math.sign(now[k] - was[k]));
    }
    const num = $('.sl-num', box);
    if (now.score !== was.score && now.score != null) pop(num);
    if (now.name !== was.name || now.complete !== was.complete) flip($('.score-name', box), 1);
    if (now.complete && now.toPar != null && now.toPar <= -1 && (now.score !== was.score || !was.complete)) sparkle(num);
  }

  // ---------- putt tray ----------
  // Always on the hole screen, so putts can be set as you finish the hole.
  let openedTray = null;
  function openTray() {
    let t = null;
    sheet('<div class="putt-tray" id="ptsheet"></div><div class="sheet-row"><button class="btn primary" data-g="close">Done</button></div>', (el, close) => {
      t = openedTray = mountPuttTray(el.querySelector('#ptsheet'), { round, hole: n, ch: ch(), shots: derived().shots, save: () => save() });
      el.addEventListener('click', (e) => { if (e.target.closest('[data-g="close"]')) close(); });
      el.addEventListener('close', () => { t?.destroy(); openedTray = null; });
    });
  }

  async function drawRoundScore() {
    const r = deriveRound(course, round, shots);
    const g = hasGame(round) ? gameNow(r) : null;
    $('#roundScore', root).textContent = [r.holesPlayed ? `${signed(r.toPar)} thru ${r.holesPlayed}` : '', g?.short ?? ''].filter(Boolean).join(' · ');
    drawGame(g);
  }

  // ---------- the game and the other players (0.37.0) ----------
  // Your score comes from your card; the others' are typed in here. A hole
  // before this one with a score missing gets a button to fill it in.
  function gameNow(r = deriveRound(course, round, shots)) {
    const mine = Object.fromEntries(r.holes.map((d) => [d.hole, d.complete ? d.score : null]));
    return scoreGame(round.game, course, order, mine);
  }
  const holeMissing = (g, k) => {
    const h = g.holes.find((x) => x.n === k);
    if (!h) return false;
    if (round.game.format === 'ambrose') return g.teams.some((t) => round.game.team?.[k]?.[t.id] == null);
    return round.game.players.some((p) => p.id !== ME && h.players[p.id].gross == null);
  };
  let gameSheetHole = null, gameSheetEl = null;
  function drawGame(g) {
    const box = $('#hgame', root);
    if (!box || !g) return;
    const behind = order.slice(0, pos).filter((k) => holeMissing(g, k)).slice(-1)[0];
    box.innerHTML = `${holeGameHtml(round.game, g, n)}${behind != null ? `<button type="button" class="gm-behind" data-a="gamehole" data-h="${behind}"><span>Scores missing on hole <b>${holeLabel(behind)}</b></span><i class="chev" aria-hidden="true"></i></button>` : ''}`;
    if (gameSheetEl && gameSheetHole != null) gameSheetEl.querySelector('.gm-sbody').innerHTML = holeGameHtml(round.game, g, gameSheetHole);
  }
  function openGameHole(k) {
    gameSheetHole = k;
    sheet(`<h3 class="sheet-title">Hole ${holeLabel(k)}</h3><div class="gm-sbody gm-wrap"></div>
      <div class="sheet-row"><button class="btn primary gm-done" data-gs="done">Done</button></div>`, (el, close) => {
      gameSheetEl = el;
      el.classList.add('fx-sheet', 'gm-sheet');
      el.querySelector('.gm-sbody').innerHTML = holeGameHtml(round.game, gameNow(), k);
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-gs="done"]')) { close(); return; }
        const b = e.target.closest('[data-a="ginc"], [data-a="gdec"]');
        if (b) { e.stopPropagation(); await stepGame(k, b); }
      });
      el.addEventListener('close', () => { gameSheetEl = null; gameSheetHole = null; drawRoundScore(); });
    });
  }
  async function stepGame(k, b) {
    const [kind, id] = b.dataset.k.split(':');
    const store = kind === 't' ? (round.game.team ??= {}) : (round.game.scores ??= {});
    const cur = store[k]?.[id] ?? null;
    const next = stepScore(cur == null ? null : Number(cur), holeFor(course, k)?.par ?? 4, b.dataset.a === 'ginc' ? 1 : -1);
    store[k] ??= {};
    if (next == null) delete store[k][id]; else store[k][id] = next;
    vibrate();
    await db.put('rounds', round);
    drawRoundScore();
    const num = b.parentElement?.querySelector('.gm-num');
    // The number on screen after the redraw.
    const fresh = (gameSheetEl && gameSheetHole === k ? gameSheetEl : root).querySelector(`[data-k="${b.dataset.k}"]`)?.parentElement?.querySelector('.gm-num');
    if (fresh) pop(fresh); else if (num) pop(num);
  }

  function render() { drawMap(); drawShots(); drawStats(); drawYardage(); drawMeasure(); drawRoundScore(); drawMarkChip(); drawAim(); }

  // ---------- mark the tee and green mid-round ----------
  // A hole with no tee or green gets a "Mark tee & green" chip on the map. It
  // opens the map full screen with a cross in the middle: move the map so the
  // cross sits on the spot (or stand on it) and tap Tee or Green.
  function drawMarkChip() {
    const chip = $('#markChip', root);
    const h = ch();
    const missing = [!h.tee && 'tee', !h.green && 'green'].filter(Boolean);
    chip.hidden = editing || !map || !missing.length;
    chip.innerHTML = `<b>＋</b> Mark ${missing.join(' & ')}`;
  }

  function drawMarkTools() {
    const h = ch();
    const fix = gps.latest();
    const state = (p) => (p ? '<span class="ok">✓ set</span>' : '<span class="no">not set</span>');
    $('#markTools', root).innerHTML = `
      <p class="mt-hint">Move the map until the cross sits on the spot, or stand on it, then tap.</p>
      <div class="mt-grid">
        <div class="mt-col"><h3>Tee ${state(h.tee)}</h3>
          <button class="btn primary" data-a="mk" data-p="tee" data-at="cross">At the cross</button>
          <button class="btn ghost" data-a="mk" data-p="tee" data-at="me" ${fix ? '' : 'disabled'}>Where I'm standing</button></div>
        <div class="mt-col"><h3>Green ${state(h.green)}</h3>
          <button class="btn primary" data-a="mk" data-p="green" data-at="cross">At the cross</button>
          <button class="btn ghost" data-a="mk" data-p="green" data-at="me" ${fix ? '' : 'disabled'}>Where I'm standing</button></div>
      </div>
      <button class="btn ghost wide" data-a="markdone">Done</button>`;
  }

  function startMarking() {
    if (!map) return;
    editing = true;
    measure = null; targetFor = null;
    $('#mapHint', root).hidden = true;
    fullBeforeEdit = document.body.classList.contains('map-full');
    root.querySelector('.hole').classList.add('map-edit');
    setFull(true);
    $('#editCross', root).hidden = false;
    $('#markTools', root).hidden = false;
    northUp(map);
    // Start where the player is, or on what's already set, or the last green.
    const h = ch(), fix = gps.latest(), prev = course.holes[baseHoleN(n) - 2];
    const at = fix ?? h.tee ?? h.green ?? prev?.green ?? course.centre;
    if (at) setTimeout(() => map.setView(ll(at), Math.max(map.getZoom(), 18)), 0);
    drawMarkTools(); drawMarkChip(); drawMap(); drawMeasure(); drawAim();
  }

  function stopMarking() {
    editing = false;
    root.querySelector('.hole').classList.remove('map-edit');
    $('#editCross', root).hidden = true;
    $('#markTools', root).hidden = true;
    setFull(fullBeforeEdit);
    render();
    if (!orient(undefined, true)) initialFit();
  }

  async function placeMark(what, at) {
    let p;
    if (at === 'me') {
      const f = gps.latest();
      if (!f) { toast('No GPS fix yet', 'warn'); return; }
      p = { lat: f.lat, lon: f.lon };
      map.setView(ll(p), map.getZoom());
    } else {
      const c = map.getCenter();
      p = { lat: c.lat, lon: c.lng };
    }
    const h = ch();
    if (what === 'green') {
      h.green = { ...p, estimated: false };
      markEdited(h, 'green');
    } else {
      h.tee = p;
      markEdited(h, 'tee');
    }
    await db.put('courses', course);
    vibrate();
    toast(`${what === 'green' ? 'Green' : 'Tee'} saved for hole ${holeLabel(n)}`);
    drawMap(); drawMarkTools(); drawYardage(); drawStats();
  }

  // When putts or a score were first entered by hand: the hole was finished
  // by then (the hole rules use it to know you've moved on).
  function noteDone(h) {
    if (!live) return;
    if (entered(h)) h.doneAt ??= Date.now();
    else delete h.doneAt;
  }
  async function save() { noteDone(hs()); await db.put('rounds', round); render(); checkAdvance(); }

  // ---------- actions ----------
  async function markBall() {
    const btn = $('[data-a="mark"]', root);
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('busy');
    const sub = $('#markSub', root);
    sub.textContent = 'Getting a fix…';
    // The button fills as the GPS readings come in, and ticks once the shot is saved.
    const bar = progress(btn, { want: 4, maxMs: 6000 });
    let marked = false;
    try {
      const pos = await gps.sample({ onProgress: (k, acc) => { bar.fix(k); sub.textContent = `Fix ${k} · ±${Math.round(acc)} m`; } });
      const prev = holeShots().sort((a, b) => b.seq - a.seq)[0];
      if (prev && distance(prev, pos) < 3 && Date.now() - prev.time < 20000) {
        toast('Already marked here');
        return;
      }
      // Read stored shots too, so a second open copy of the app can't reuse a number.
      const stored = await db.shotsForRound(roundId);
      const seq = [...shots, ...stored].reduce((a, s) => Math.max(a, s.seq ?? 0), 0) + 1;
      // Always on the hole on screen, and it stays there: the hole rules
      // never move a shot marked by hand (holeFixed). Trent, 26 Dec 2026;
      // from 0.32.0 to 0.33.0 the rules could put it on another hole or both.
      const shot = {
        id: db.uid(), roundId, hole: n, seq, lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy,
        time: pos.time, club: null, source: 'manual', confidence: null, penalty: false,
        lie: null, mishit: false, target: null,
      };
      // The tee shot if it's its hole's first; on a mapped hole, fairway,
      // rough or bunker from where the ball is.
      shots.push(shot);
      for (const x of new Set([shot, ...teeLies(course, shots, [n])])) await db.put('shots', x);
      marked = true;
      vibrate();
      render();
      if (map && !orient(pos, true) && !map.getBounds().contains(ll(pos))) fit(map, [...derived().shots.map((s) => s.start), ch().green], 18, pads());
      const lieNote = shot.lieAuto ? ` from the ${shot.lie}` : '';
      const k = sortShots(holeShots()).findIndex((x) => x.id === shot.id) + 1;
      toast(pos.accuracy > 12 ? `Shot ${k} marked${lieNote}, weak GPS ±${Math.round(pos.accuracy)} m. Drag it on the map if it's off.` : `Shot ${k} marked${lieNote}`, pos.accuracy > 12 ? 'warn' : '');
    } catch (e) {
      toast(e.message, 'warn');
    } finally {
      bar.end(marked);
      btn.disabled = false;
      btn.classList.remove('busy');
      sub.textContent = round.tracker ? 'For a chip, or a shot the tracker missed' : 'Stand at your ball before you hit';
    }
  }

  function openShot(id) {
    const d = derived();
    const s = d.shots.find((x) => x.id === id);
    if (!s) return;
    const raw = shots.find((x) => x.id === id);
    sheet(`
      <h3 class="sheet-title">Shot ${s.index + 1}${s.dist ? ` · ${Math.round(s.dist)} m` : ''}</h3>
      ${s.result ? `<p class="sheet-sub">${esc(s.result)}</p>` : ''}
      ${d.shots.length > 1 ? `<p class="sheet-label">Shot number</p>
      <div class="chips nums">${d.shots.map((_, k) => `<button data-num="${k}" class="${k === s.index ? 'on' : ''}">${k + 1}</button>`).join('')}</div>` : ''}
      <p class="sheet-label">Hole</p>
      <div class="chips holes">${[order[pos - 1], n, order[pos + 1]].filter((h) => h != null).map((h) => `<button data-hole="${h}" class="${h === n ? 'on' : ''}">${h === order[pos - 1] ? '‹ ' : ''}${holeLabel(h)}${h === order[pos + 1] ? ' ›' : ''}</button>`).join('')}</div>
      <p class="sheet-label">Club</p>
      <div class="chips clubs">${[...bag.filter((c) => c !== PUTTER), PUTTER].map((c) => `<button data-club="${esc(c)}" class="${raw.club === c ? 'on' : ''}${c === PUTTER ? ' putter' : ''}">${esc(c)}</button>`).join('')}</div>
      <p class="sheet-label">Lie</p>
      <div class="chips lies">${LIES.map(([v, t]) => `<button data-lie="${v}" class="${raw.lie === v ? (raw.lieAuto ? 'auto' : 'on') : ''}">${t}</button>`).join('')}</div>
      <p class="sheet-note" id="lieNote" ${raw.lieAuto ? '' : 'hidden'}>Marked from the course map. Tap another lie if it's wrong.</p>
      ${raw.shortGame === 'chip' && !raw.edited ? '<p class="sheet-note">A chip found by the tracker (beta). Delete it if it wasn\'t a shot.</p>' : ''}
      <div class="toggles">
        <label><input type="checkbox" data-t="penalty" ${raw.penalty ? 'checked' : ''}> Penalty on this shot <small>adds 1 stroke</small></label>
        <label><input type="checkbox" data-t="mishit" ${raw.mishit ? 'checked' : ''}> Mishit <small>left out of club distances</small></label>
        <label><input type="checkbox" data-t="noDist" ${raw.noDist ? 'checked' : ''}> Leave out of club distances <small>a layup, punch-out or knock-down</small></label>
      </div>
      <div class="sheet-row wrap">
        <button class="btn ghost" data-x="target">${raw.target ? 'Move target' : 'Set target on map'}</button>
        ${raw.target ? '<button class="btn ghost" data-x="cleartarget">Clear target</button>' : ''}
        <button class="btn ghost danger-text" data-x="delete">Delete shot</button>
        <button class="btn primary" data-x="done">Done</button>
      </div>
      <p class="sheet-note">${raw.source === 'tracker' ? `From the tracker${raw.tracker?.peakGyro ? ` (swing ${raw.tracker.peakGyro} °/s)` : ''}. Wrong? Delete it, or drag its dot to where you hit from.` : `GPS ±${Math.round(raw.accuracy ?? 0)} m${raw.edited ? ' · moved by hand' : ''}. Drag the shot's dot on the map to correct it.`}${raw.source === 'tracker' && raw.edited ? ' Moved by hand.' : ''}</p>`,
    (el, close) => {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.hole != null) {
          const h = Number(b.dataset.hole);
          if (h === n && raw.holeByHand) return;
          close();
          await putOnHole(raw, h);
        } else if (b.dataset.num != null) {
          const to = Number(b.dataset.num);
          if (to === s.index) return;
          close();
          await renumberShot(id, to);
          openShot(id);
        } else if (b.dataset.club) {
          raw.club = raw.club === b.dataset.club ? null : b.dataset.club;
          await db.put('shots', raw);
          render();
          close();
        } else if (b.dataset.lie) {
          // Tapping the auto-marked lie confirms it; tapping it again clears it.
          raw.lie = raw.lie === b.dataset.lie && !raw.lieAuto ? null : b.dataset.lie;
          raw.lieAuto = false;
          raw.lieByHand = true;
          el.querySelectorAll('[data-lie]').forEach((x) => { x.classList.toggle('on', x.dataset.lie === raw.lie); x.classList.remove('auto'); });
          el.querySelector('#lieNote').hidden = true;
          await db.put('shots', raw);
          render();
        } else if (b.dataset.x === 'done') close();
        else if (b.dataset.x === 'target') {
          close();
          targetFor = id;
          const hint = $('#mapHint', root);
          hint.textContent = 'Tap the map where you were aiming';
          hint.hidden = false;
          $('#map', root).scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (b.dataset.x === 'cleartarget') {
          raw.target = null; await db.put('shots', raw); render(); close();
        } else if (b.dataset.x === 'delete') {
          close();
          if (await confirmSheet(`Delete shot ${s.index + 1}?${raw.source === 'tracker' ? ' The tracker won\'t add it again.' : ''}`, 'Delete shot')) {
            shots = shots.filter((x) => x.id !== id);
            await dismissTrackerShot(round, raw);
            await db.del('shots', id);
            const first = shots.find((x) => x.id === firstShotId());
            if (first && applyAutoLie(first, ch(), true)) await db.put('shots', first);
            render();
            toast('Shot deleted');
          }
        }
      });
      el.addEventListener('change', async (e) => {
        const t = e.target.dataset.t;
        if (!t) return;
        raw[t] = e.target.checked;
        if (t === 'penalty') hs().penalties = Math.max(0, (hs().penalties ?? 0) + (raw.penalty ? 1 : -1));
        await db.put('shots', raw);
        await save();
      });
    });
  }

  // Moves a shot to another number on this hole (a shot the tracker missed,
  // or one marked late by hand); the hole's other shots renumber around it.
  async function renumberShot(id, to) {
    const oldFirst = firstShotId();
    const changed = new Set(reorderShots(holeShots(), id, to));
    const newFirst = shots.find((x) => x.id === firstShotId());
    if (newFirst?.id !== oldFirst) {
      // The tee shot follows the first place: the map's lie or none for the
      // shot that left it, unless the player chose its lie.
      const was = shots.find((x) => x.id === oldFirst);
      if (was && was.lie === 'tee' && !was.lieByHand) { was.lie = null; delete was.lieAuto; applyAutoLie(was, ch(), false); changed.add(was); }
      if (newFirst && applyAutoLie(newFirst, ch(), true)) changed.add(newFirst);
    }
    for (const x of changed) await db.put('shots', x);
    render();
    toast(`Now shot ${to + 1}; the others renumbered`);
  }

  function editScore() {
    const d = derived();
    let v = d.score ?? ch().par;
    sheet(`
      <h3 class="sheet-title">Score for hole ${holeLabel(n)}</h3>
      <p class="sheet-sub">Worked out from ${holeShots().length} shots + putts + penalties. Change it only if the count is wrong.</p>
      <div class="big-stepper"><button data-s="-1" aria-label="One less">−</button><b id="sv">${v}</b><button data-s="1" aria-label="One more">+</button></div>
      <div class="sheet-row">
        <button class="btn ghost" data-s="auto">Use calculated</button>
        <button class="btn primary" data-s="save">Save score</button>
      </div>`,
    (el, close) => {
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-s]')?.dataset.s;
        if (!a) return;
        if (a === 'auto') { hs().score = null; await save(); close(); }
        else if (a === 'save') { hs().score = v; await save(); close(); }
        else { v = Math.max(1, v + Number(a)); el.querySelector('#sv').textContent = v; }
      });
    });
  }

  async function go(delta) {
    const i = pos + delta;
    if (i >= order.length) { location.hash = `#/round/${roundId}/card`; return; }
    if (i >= 0) location.hash = `#/round/${roundId}/hole/${order[i]}`;
  }

  const clearedToast = (r) => { if (r?.cleared) toast('Tracker storage copied to this phone and cleared for the round'); };

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || !root.contains(b)) return;
    const a = b.dataset.a;
    const h = hs();
    if (a === 'trkconnect') {
      try { await tracker.connect('ble'); } catch (err) { toast(err.message || String(err), 'warn'); }
      if (tracker.error) toast(tracker.error, 'warn');
      return;
    }
    if (a === 'trkstart') {
      if (session.roundId === roundId) { session._needPrepare = true; session._clearAfter = 0; session.refresh(); return; }
      await prepareTracker(round).then(clearedToast, (err) => toast(err.message, 'warn')); return;
    }
    if (a === 'markedit') { startMarking(); return; }
    if (a === 'markdone') { stopMarking(); return; }
    if (a === 'mk') { await placeMark(b.dataset.p, b.dataset.at); return; }
    if (a === 'advback') { location.hash = `#/round/${roundId}/hole/${b.dataset.h}`; return; }
    if (a === 'ginc' || a === 'gdec') { await stepGame(n, b); return; }
    if (a === 'gamehole') { openGameHole(Number(b.dataset.h)); return; }
    if (a === 'mark') markBall();
    else if (a === 'either') openEither(b.dataset.id);
    else if (a === 'prev') go(-1);
    else if (a === 'next') { if (!(arrived?.by === 'auto' && Date.now() - shownAt < DOUBLE_MS)) go(1); }
    else if (a === 'finish') finishRound(roundId, b);
    else if (a === 'shot') openShot(b.dataset.id);
    else if (a === 'score') editScore();
    else if (a === 'tray') openTray();
    else if (a === 'fullscreen') {
      const on = !document.body.classList.contains('map-full');
      setFull(on);
      db.setSetting('mapFull', on); // stays full-screen on the next hole
    }
    else if (a === 'greenview') {
      const last = derived().shots.at(-1);
      const vp = viewPoint({ fix: gps.latest(), lastShot: last?.start, shape: ch().shape, tee: ch().tee, green: ch().green });
      openGreenSheet({ course, hole: n, from: vp?.p, fromLabel: vp?.label, ball: hs().greenPos, onUpdated: () => render() });
    }
    else if (a === 'rotate') {
      autoRotate = !autoRotate;
      db.setSetting('mapRotate', autoRotate);
      if (!orient(undefined, true)) northUp(map);
      if (!autoRotate) northUp(map);
      drawCompass();
      toast(autoRotate ? 'Map faces the hole' : 'North up');
    }
    else if (a === 'clearmeasure') { measure = null; drawMeasure(); showAimCard(); }
    else if (a === 'aim') {
      aimOn = !aimOn;
      db.setSetting('aimOn', aimOn);
      drawAim();
      toast(aimOn ? (aimPlan ? `Aim: ${aimPlan.club}` : 'Club and aim on') : 'Club and aim off');
    }
    else if (a === 'aimclub') openAimClubs();
    else if (a === 'aimreset') { aimSpot = null; aimClub = null; drawAim(); saveAim('auto'); }
    else if (a === 'aimwind') { refreshWind(true, true); }
    else if (a === 'locate') { const f = gps.latest(); if (f && map) map.setView(ll(f), Math.max(map.getZoom(), 18)); else toast('No GPS fix yet'); }
    else if (a === 'putts') {
      const v = Number(b.dataset.v);
      if (h.puttsAuto && (h.putts === v || (v === 4 && h.putts > 4))) { /* tapping the tracker's value confirms it */ }
      else if (v === 4 && (h.putts ?? 0) >= 4) h.putts += 1;
      else h.putts = h.putts === v ? null : v;
      delete h.puttsAuto;          // the player's now: sync leaves it alone
      keepTrayInStep(h);           // a saved putt tray gains or loses its last putt
      vibrate(); await save();
    } else if (a === 'fw') { h.fairway = h.fairway === b.dataset.v ? null : b.dataset.v; vibrate(); await save(); }
    else if (a === 'inc' || a === 'dec') {
      const k = b.dataset.k;
      h[k] = Math.max(0, (h[k] ?? 0) + (a === 'inc' ? 1 : -1));
      if (k === 'chips') delete h.chipsAuto;
      vibrate(); await save();
    }
  });

  // Full-screen map: the map fills the screen above Mark ball.
  // CSS only, because iPhone Safari has no Fullscreen API for page elements.
  function setFull(on) {
    root.querySelector('.hole').classList.toggle('map-full', on);
    document.body.classList.toggle('map-full', on);
    const b = $('[data-a="fullscreen"]', root);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Exit full-screen map' : 'Full-screen map');
    b.innerHTML = on ? `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>` : `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    chrome.check();
    if (map) setTimeout(() => { map.invalidateSize(); if (lastFrom) orient(lastFrom, true); }, 0);
  }
  if (startFull) setFull(true);

  // ---------- shot tracker ----------
  // A tracker round: the round session (roundsession.js) keeps the tracker in
  // round mode, reconnects and syncs whichever screen is open; this screen
  // shows what it finds and puts new shots on the map.
  const trk = {
    get presses() { return session.roundId === roundId ? session.presses : {}; },
    get possible() { return session.roundId === roundId ? session.possible : []; },
    set possible(v) { if (session.roundId === roundId) session.possible = v; },
    get busy() { return session.busy; },
    get lastSync() { return session.lastSync; },
    get error() { return session.error; },
  };
  let offTracker = () => {};

  async function onSession(change) {
    if (change.roundId && change.roundId !== roundId) return;
    if (change.possible) {
      // Shots added, gone, moved or now on two holes (or settled), or the
      // round's holes changed, since this screen read them.
      if (session.changes !== seenChanges) {
        seenChanges = session.changes;
        await db.reload('rounds', round);
        shots = await db.shotsForRound(roundId);
        render();
        openedTray?.refresh();
      } else { drawMap(); drawShots(); drawStats(); }
      checkAdvance();
    }
    drawTracker();
  }

  function drawTracker() {
    const el = $('#trk', root);
    if (!el) return;
    const t = tracker, s = t.status, c = t.capture;
    const n = shots.filter((x) => x.source === 'tracker').length;
    let line, btn = '';
    if (!t.bluetoothAvailable() && t.kind !== 'fake') {
      line = 'Shot tracker: open this app in <b>Bluefy</b> to connect it.';
    } else if (t.state === 'connected') {
      const bits = [
        s ? `<span class="${s.battery <= 20 ? 'bad' : ''}">${s.battery}%</span>` : '',
        s ? (s.gpsFix ? `GPS ${s.sats}` : '<span class="warn">No GPS</span>') : '',
        `${n} shot${n === 1 ? '' : 's'}${trk.possible.length ? ` + ${trk.possible.length} possible` : ''}`,
        trk.busy || t.sync ? 'syncing…' : trk.lastSync ? `synced ${new Date(trk.lastSync).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` : '',
      ].filter(Boolean);
      line = `<i class="dot on"></i> Tracker · ${bits.join(' · ')}`;
      if (!t.hasCapture) line = '<i class="dot warn"></i> Tracker connected, but its firmware has no capture log. Update it to 0.3 or later.';
      else if (c && !c.session) btn = '<button class="btn ghost small" data-a="trkstart">Start on tracker</button>';
      else if (c?.full) line += ' · <span class="bad">storage full</span>';
      if (round.shortGame && s && !canDetectStrokes(s)) line += ' · <span class="warn">update it to firmware 0.7.0 for chips and putts</span>';
    } else if (t.state === 'connecting') {
      line = '<i class="dot"></i> Connecting to the tracker…';
    } else {
      line = `<i class="dot off"></i> Tracker ${t.state === 'lost' ? 'connection lost' : 'not connected'}${n ? ` · ${n} shot${n === 1 ? '' : 's'} so far` : ''}`;
      btn = `<button class="btn ghost small" data-a="trkconnect">${t.state === 'lost' ? 'Reconnect' : 'Connect'}</button>`;
    }
    el.innerHTML = `<span class="trk-line">${line}${trk.error ? ` <span class="bad">${esc(trk.error)}</span>` : ''}</span>${btn}`;
  }

  if (round.tracker) {
    // Opening a hole catches up on the tracker (start() does it for a new session).
    if (session.roundId === roundId) session.refresh({ quiet: true }); else session.start(roundId);
    // (The pass just asked for reports back through onSession, which reads
    // the shots again if a pass changed them while this screen opened.)
    offTracker = session.on(onSession);
    drawTracker();
  }

  // ---------- moving on by itself ----------
  // The hole rules (holeplay.js) over the whole round with the phone's
  // position now: once play is on a later hole, and this one is finished with
  // (moveOnFrom), the screen moves on as for a tap on ›. Not while a sheet is
  // open or the tee and green are being marked, and never from the last hole
  // (Finish round is yours). Off with "I'll move it" on the start sheet
  // (round.autoAdvance false).
  function checkAdvance() {
    clearTimeout(checkTimer);
    checkTimer = null;
    if (!autoOn() || pos >= order.length - 1 || !root.isConnected || !finishedWith(round, order, n, shots)) return;
    const later = (ms) => { checkTimer = setTimeout(checkAdvance, ms); };
    const touched = touchedAt + QUIET_MS - Date.now();
    if (touched > 0) { later(touched); return; }
    if (Date.now() - checkedAt < 3000) { later(3000); return; }
    checkedAt = Date.now();
    let to;
    try { to = moveOnFrom({ round, play: rules(), n, shots, touchedAt, openedAt }); } catch (e) { console.warn('hole rules', e); return; }
    if (!to) return;
    if (to.wait) { later(to.wait); return; }
    if (document.querySelector('dialog[open]') || editing || aimDragging || targetFor) { later(4000); return; }
    moveOn(to.hole);
  }
  const onShow = () => { if (!document.hidden) checkAdvance(); };
  document.addEventListener('visibilitychange', onShow);
  function moveOn(hole) {
    if (!root.isConnected || hole === n) return;
    nav = { roundId, by: 'auto', from: n };
    vibrate();
    location.hash = `#/round/${roundId}/hole/${hole}`;
  }
  // Moved on by itself: say where, with the way back, for a few seconds, at
  // the foot of the map (in reach of a thumb; the aim card steps aside).
  if (arrived?.by === 'auto' && arrived.from != null && arrived.from !== n) {
    const note = $('#advNote', root), wrap = note.parentElement;
    note.innerHTML = `<span>On to hole <b>${holeLabel(n)}</b></span><button class="adv-back" data-a="advback" data-h="${arrived.from}">Back to ${holeLabel(arrived.from)}</button>`;
    note.hidden = false;
    wrap.classList.add('adv-on');
    noteTimer = setTimeout(() => {
      note.classList.add('going');
      wrap.classList.remove('adv-on');
      noteTimer = setTimeout(() => { note.hidden = true; }, 400);
    }, 6000);
  }

  render();
  initialFit();
  drawCompass();
  checkAdvance();

  return {
    destroy() {
      clearInterval(windTimer);
      clearTimeout(checkTimer);
      clearTimeout(noteTimer);
      document.removeEventListener('visibilitychange', onShow);
      offTracker();
      unsub();
      chrome.destroy();
      document.body.classList.remove('map-full', 'fx-body');
      map?.remove();
    },
  };
}
