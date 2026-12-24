// Training data (0.26.0): what the tracker records, over a swing from the
// phone's own data drawn as an instrument would (views/trackerart.js).
//
//   Tracker      its storage as a ring (the 70% mark is where a round clears
//                it), what's still to sync, Sync and Clear. Opening the screen
//                with the tracker connected (and no round in play) syncs by
//                itself. In a round the round keeps it synced and clear.
//   Practice     the practice green (chips and putts) or the range (every
//                full swing). Starting copies the tracker to the phone and
//                clears it; stopping ends the session, puts the tracker back
//                as rounds want it, and syncs (training.js).
//   This phone   what's been synced, Export and Delete exported data.
//   Sessions     each session, opening to its swings.
//
// Retired in 0.26.0: the button-press labelling steps for rounds (no presses
// in rounds since 14 Nov), the Range/Round mode picker and the Capture
// switch (rounds and sessions set them), Start/End round by hand, and "sync,
// export and clear first" before practice. The trigger and impact levels
// stay, folded away under the storage card.
import { tracker, OP, canRecord, RECORDING_KB_PER_MIN } from '../transport.js';
import * as db from '../db.js';
import { sessions, exportJson, swingTraces, impactOffsetMs, NOT_SHOT_TEXT, KIND } from '../capturelog.js';
import { APP_VERSION } from '../config.js';
import { FILES, fileDay } from '../export.js';
import { esc, toast, saveFile, confirmSheet, info } from '../ui.js';
import { syncCaptures, realRows, checkedErase, cursor, CLEAR_AT } from '../trackerround.js';
import { session } from '../roundsession.js';
import { trackerActivity, roomMinutes, startBlock, startPractice, startRange, stopSession, savedSession } from '../training.js';
import { captureStageHtml, TRACE_SCENE, traceData } from './trackerart.js';
import { mountBackupFx, captureOpening } from '../backupfx.js';
import { letters, plural, whenText, ICON, chev } from './pagebits.js';

const hex = (id) => (id >>> 0).toString(16).padStart(8, '0');
const timeText = (unix) => (unix ? new Date(unix * 1000).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : '–');
const dateText = (unix) => (unix ? new Date(unix * 1000).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Unknown date');
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const RING_R = 34, RING_C = 2 * Math.PI * RING_R;
const SHOWN = 8;   // sessions listed before "Show more"

// The swing behind the page: the latest full swing with a strike heard, or
// failing that the latest strong one. Null: draw the made-up one.
export function pickSwing(rows) {
  const swings = rows.filter((r) => r.kind === KIND.swing && r.bytes && !r.damaged)
    .sort((a, b) => (b.time ?? 0) - (a.time ?? 0) || b.seq - a.seq);
  return swings.find((r) => r.peakGyro >= 700 && r.impactLevel) ?? swings.find((r) => r.peakGyro >= 400) ?? null;
}

// A session's kind, headline number and summary line.
export function sessionSummary(s) {
  const kind = s.practice ? 'practice' : s.soundGate ? 'round' : 'range';
  const putts = s.labels.filter((l) => !l.double).length, chips = s.labels.filter((l) => l.double).length;
  const parts = [];
  if (s.practice) parts.push(`recorded ${Math.round(s.recordedMs / 60000)} min`, plural(putts, 'putt'), plural(chips, 'chip'));
  if (s.tracks?.length) parts.push(`motion track ${Math.round((s.tracks.length * 8) / 60)} min`);
  if (s.strokes?.length) parts.push(`${plural(s.strokes.length, 'chip or putt candidate', 'chip and putt candidates')}`);
  parts.push(plural(s.swings.length, 'swing'));
  if (s.real) parts.push(plural(s.real, 'labelled shot'));
  if (s.pressSeqs.size) parts.push(plural(s.pressSeqs.size, 'button press', 'button presses'));
  if (s.notShot.size) parts.push(plural(s.notShot.size, 'not a shot', 'not shots'));
  const full = s.swings.length - s.real - s.pressSeqs.size - s.notShot.size;
  if (s.soundGate && full > 0) parts.push(plural(full, 'full shot'));
  if (s.missed) parts.push(`${s.missed} missed`);
  if (s.rejects?.length) parts.push(`${s.rejects.length} rejected`);
  return {
    kind,
    label: { practice: 'Practice', round: 'Round', range: 'Range' }[kind],
    big: kind === 'practice' ? putts + chips : s.swings.length,
    bigLabel: kind === 'practice' ? (putts + chips === 1 ? 'stroke' : 'strokes') : s.swings.length === 1 ? 'swing' : 'swings',
    line: parts.join(' · '),
  };
}

function sparkline(bytes) {
  const t = swingTraces(bytes);
  if (!t) return '';
  const W = 300, H = 64, r = t.record;
  const gMax = Math.max(300, ...t.gyro);
  const gyro = t.gyro.map((g, i) => `${((i / (t.gyro.length - 1)) * W).toFixed(1)},${(H - 4 - (g / gMax) * (H - 10)).toFixed(1)}`).join(' ');
  // Envelope: max per pixel column, on a square-root scale like the stored values.
  const cols = new Array(W).fill(0);
  t.record.env.forEach((v, j) => {
    const ms = r.envStartMs + (j * 1000) / r.envRateHz;
    const x = Math.floor(((ms + 1500) / 2000) * W);
    if (x >= 0 && x < W) cols[x] = Math.max(cols[x], v);
  });
  const env = cols.map((v, x) => (v > 12 ? `M${x},${H}V${(H - (v / 255) * (H - 6)).toFixed(1)}` : '')).join('');
  const px = (r.imuPeakIndex / (r.imuCount - 1)) * W;
  return `<svg class="swing-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <path d="${env}" class="env"/><line x1="${px}" x2="${px}" y1="0" y2="${H}" class="peak"/>
    <polyline points="${gyro}" class="gyro"/></svg>`;
}
// Decoding a swing for its picture is the slow part; do it once per record.
const drawnSwings = new Map();
function swingBits(w) {
  if (!drawnSwings.has(w.id)) drawnSwings.set(w.id, { spark: sparkline(w.bytes), off: impactOffsetMs(w.bytes) });
  return drawnSwings.get(w.id);
}

function swingRows(s) {
  if (!s.swings.length) return '<li class="td-none">No swings in this session.</li>';
  return s.swings.map((w) => {
    const { spark, off } = swingBits(w);
    const lab = s.labelledSeqs.has(w.seq), press = s.pressSeqs.has(w.seq), not = s.notShot.get(w.seq);
    const tag = lab ? 'Shot' : press ? 'Button press' : not ? `Not a shot: ${NOT_SHOT_TEXT[not]}` : s.soundGate ? 'Full shot' : 'Swing';
    return `<li class="td-swing ${lab ? 'real' : press || not ? 'press' : ''}">
      <div class="td-swm"><b>${timeText(w.time)}</b><span>${w.peakGyro} °/s</span>
        <span>${off == null ? 'no impact heard' : `impact ${off > 0 ? '+' : ''}${off} ms`}</span><i class="td-tag">${esc(tag)}</i></div>
      ${spark}</li>`;
  }).join('');
}

export async function captureView(root) {
  let rows = [], real = [], list = [];
  let busy = null, msg = '', levelsOpen = false, showAll = false;
  const opened = new Set();
  let saved = await savedSession().catch(() => null);
  let lastExport = await db.getSetting('captureLastExport', null);
  const hasBt = tracker.bluetoothAvailable();

  async function load() {
    rows = await db.all('captures');
    real = realRows(rows);
    const byLog = new Map();
    for (const r of real) { if (!byLog.has(r.logId)) byLog.set(r.logId, []); byLog.get(r.logId).push(r); }
    list = [];
    for (const [logId, rs] of byLog) for (const s of sessions(rs)) list.push({ ...s, key: `${logId}-${s.startSeq}` });
    list.sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
  }
  await load();

  const activity = () => trackerActivity(tracker.capture, saved);
  const newCount = () => {
    const c = tracker.capture;
    if (!c) return 0;
    return Math.max(0, c.nextSeq - cursor(rows.filter((r) => r.logId === c.logId)));
  };

  // ---- the page ----
  const pick = pickSwing(real);
  let traced = null;
  try { traced = pick ? traceData(swingTraces(pick.bytes)) : null; } catch { traced = null; }
  const capHtml = traced
    ? `A swing from ${esc(dateText(pick.time))}, ${esc(timeText(pick.time))} · ${traced.peakDps.toLocaleString('en-AU')} °/s at its peak${traced.impactMs != null ? ` · strike ${traced.impactMs > 0 ? '+' : ''}${traced.impactMs} ms` : ''}`
    : 'A sample swing · yours shows here once the phone has one';
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${captureStageHtml(traced)}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page capture-page" data-grp="trace">
      <header class="tk-head">
        <a class="tk-back" href="#/settings">${chev}<span>Backup</span></a>
        <p class="tk-kicker">From the tracker</p>
        <h1 class="tk-title">${letters('Training data')}</h1>
        <p class="tk-sub"><i class="tk-dot" id="tdDot"></i><span id="tdState"></span></p>
      </header>
      <div class="tk-gap td-gap" aria-hidden="true"><i data-fx-mark="gap-top"></i><i class="end" data-fx-mark="gap-end"></i></div>
      <p class="td-cap">${capHtml}</p>
      <div id="tdTracker"></div>
      <p class="td-msg" id="tdMsg" role="status"></p>
      <div id="tdPhone"></div>
      <div id="tdSessions"></div>
    </section>`;
  const page = root.querySelector('.capture-page');
  const parts = { tracker: root.querySelector('#tdTracker'), phone: root.querySelector('#tdPhone'), sessions: root.querySelector('#tdSessions') };
  document.body.classList.add('fx-body');
  const fx = mountBackupFx(root, { page: '.capture-page', head: '.tk-head', scenes: { trace: TRACE_SCENE } });

  // ---- the state line ----
  function stateLine() {
    const t = tracker, c = t.capture;
    if (t.state !== 'connected') {
      return { text: t.state === 'connecting' ? 'Connecting…' : t.state === 'lost' ? 'Connection lost' : real.length ? `${plural(real.length, 'record')} on this phone` : 'Nothing synced yet', dot: t.state === 'connecting' ? 'busy' : t.state === 'lost' ? 'warn' : '' };
    }
    if (t.sync) return { text: `Syncing · ${plural(t.sync.records, 'record')}`, dot: 'busy' };
    if (!t.hasCapture) return { text: 'This firmware has no capture log', dot: 'warn' };
    if (!c) return { text: 'Connected', dot: 'ok' };
    const act = activity();
    if (act === 'practice') return { text: 'Recording on the practice green', dot: 'rec' };
    if (act === 'range') return { text: 'Range session on', dot: 'rec' };
    if (session.roundId) return { text: 'Round in play · syncs every minute', dot: 'ok' };
    const n = newCount();
    return { text: n ? `${plural(n, 'record')} to sync` : 'Everything is on this phone', dot: 'ok' };
  }

  // ---- the tracker's part: storage, and practice ----
  function connectCard() {
    return `<div class="td-card td-connect" data-fx-id="connect">
      <h3 class="td-h"><i class="td-ic">${ICON.device}</i>Tracker</h3>
      <p class="td-p">Connect it to sync what it has saved, or to start a practice or range session.</p>
      ${tracker.error ? `<p class="tk-err">${esc(tracker.error)}</p>` : ''}
      <div class="td-two">
        ${hasBt ? `<button type="button" class="td-go" data-a="connect" ${tracker.state === 'connecting' ? 'disabled' : ''}>${ICON.device}<span>${tracker.state === 'connecting' ? 'Connecting…' : tracker.state === 'lost' ? 'Reconnect' : 'Connect'}</span></button>` : ''}
        <a class="td-btn" href="#/tracker"><span>Tracker screen</span>${chev}</a>
      </div>
      <button type="button" class="tk-quiet" data-a="fake">Try a pretend tracker</button>
    </div>`;
  }
  function storeVals() {
    const t = tracker, c = t.capture, n = newCount();
    const pct = c.totalKb ? Math.round((c.usedKb / c.totalKb) * 100) : 0;
    const sync = t.sync;
    return {
      pct: String(pct),
      kb: `${c.usedKb.toLocaleString('en-AU')} of ${c.totalKb.toLocaleString('en-AU')} KB${c.full ? ' · full' : ''}`,
      room: canRecord(t.status) ? `Room for about ${roomMinutes(c)} min of practice` : `${plural(c.swings, 'swing')} saved`,
      syncLine: sync ? `Syncing… ${plural(sync.records, 'record')} (${Math.round(sync.got / 1024)} KB)${sync.errors ? `, ${sync.errors} lost` : ''}`
        : session.roundId ? `The round syncs it every minute${session.lastSync ? ` · last ${new Date(session.lastSync).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` : ''}`
          : n ? `${plural(n, 'record')} on the tracker ${n === 1 ? 'isn\'t' : 'aren\'t'} on this phone yet`
            : 'Everything on the tracker is on this phone',
      syncBtn: busy === 'sync' || sync ? 'Syncing…' : session.roundId ? 'Sync now' : n ? `Sync ${plural(n, 'record')}` : 'Synced',
      trigger: `${c.trigger} °/s`,
      gate: c.soundGate ? String(c.soundGate) : 'Off',
      frac: c.totalKb ? c.usedKb / c.totalKb : 0,
      pctNum: pct,
    };
  }
  function storeCard() {
    const t = tracker, c = t.capture, v = storeVals(), n = newCount();
    const inRound = !!session.roundId, act = activity();
    const canErase = !busy && !t.sync && !n && c.nextSeq > 1 && !inRound && !act;
    const i = info('td-store', `Everything the tracker saves stays on it until it's synced to this phone and cleared. A round copies and clears it as it starts, keeps it synced every minute, and clears it again if it passes ${Math.round(CLEAR_AT * 100)}% (the mark on the ring). Clearing only works once everything is on this phone; the phone keeps its copy.`);
    const tick = (() => { const a = CLEAR_AT * Math.PI * 2 - Math.PI / 2; const p = (r) => `${(44 + r * Math.cos(a)).toFixed(1)} ${(44 + r * Math.sin(a)).toFixed(1)}`; return `<path class="td-mark" d="M${p(RING_R - 7)}L${p(RING_R + 7)}"/>`; })();
    return `<div class="td-card td-store${v.pctNum >= CLEAR_AT * 100 ? ' high' : ''}" data-fx-id="store">
      <h3 class="td-h"><i class="td-ic">${ICON.chip}</i>On the tracker${i.btn}</h3>${i.body}
      <div class="td-ringrow">
        <span class="td-ringbox"><svg class="td-ring" viewBox="0 0 88 88" aria-hidden="true">
          <circle class="ring-bg" cx="44" cy="44" r="${RING_R}"/>
          <circle class="ring-arc" data-arc="store" cx="44" cy="44" r="${RING_R}" data-c="${RING_C.toFixed(1)}" style="stroke-dasharray:${(v.frac * RING_C).toFixed(1)} ${RING_C.toFixed(1)}"/>${tick}</svg>
          <b><span class="cnt" data-v="pct">${v.pct}</span><small>%</small></b></span>
        <span class="td-rs"><b data-v="kb">${esc(v.kb)}</b><small data-v="room">${esc(v.room)}</small><small class="td-log">Log ${hex(c.logId)}</small></span>
      </div>
      <p class="td-row td-syncline"><i class="td-ic sm${t.sync ? ' spin' : ''}">${ICON.sync}</i><span data-v="syncLine">${esc(v.syncLine)}</span></p>
      <div class="td-two">
        <button type="button" class="td-btn" data-a="sync" ${busy || t.sync || (!n && !inRound) ? 'disabled' : ''}>${ICON.sync}<span data-v="syncBtn">${esc(v.syncBtn)}</span></button>
        <button type="button" class="td-btn" data-a="erase" ${canErase ? '' : 'disabled'}>${ICON.erase}<span>Clear the tracker</span></button>
      </div>
      ${!c.flashOk ? '<p class="td-warn">The tracker can\'t use its flash storage, so nothing is being saved. Send Claude the serial log.</p>' : ''}
      ${c.imuOverruns ? `<p class="td-warn">The motion sensor overflowed ${plural(c.imuOverruns, 'time')}; some swings may have gaps (they're flagged in the export).</p>` : ''}
      <details class="td-more" ${levelsOpen ? 'open' : ''}>
        <summary>Capture levels</summary>
        <div class="td-level"><span>Swing trigger</span><b data-v="trigger">${esc(v.trigger)}</b>
          <button type="button" class="td-step" data-a="trig-down" aria-label="Lower the trigger">−</button><button type="button" class="td-step" data-a="trig-up" aria-label="Raise the trigger">+</button></div>
        ${c.soundGate != null ? `<div class="td-level"><span>Impact needed</span><b data-v="gate">${esc(v.gate)}</b>
          <button type="button" class="td-step" data-a="gate-down" aria-label="Lower the impact level" ${c.soundGate ? '' : 'disabled'}>−</button><button type="button" class="td-step" data-a="gate-up" aria-label="Raise the impact level" ${c.soundGate ? '' : 'disabled'}>+</button></div>` : ''}
        <p class="td-note">Rounds set 250 °/s and keep the impact level. If full shots aren't saved, lower the impact; if walking saves swings, raise it.${c.soundGate && c.gatedOut ? ` ${plural(c.gatedOut, 'silent swing')} skipped since the tracker started.` : ''}${c.rejects ? ` ${plural(c.rejects, 'rejected swing')} logged.` : ''}</p>
      </details>
    </div>`;
  }
  function trainCard() {
    const t = tracker, c = t.capture, act = activity();
    if (session.roundId) return '';
    const how = info('td-train', '<b>Practice green</b> records all of the tracker\'s motion and sound (firmware 0.6.0 or later), for learning chips and putts. Starting copies what\'s on the tracker to this phone and clears it, so there\'s room for about 45 minutes. Put the phone away; after each <b>putt</b>, stand still and press the button <b>once</b>; after each <b>chip</b>, press <b>twice quickly</b>, 2–5 s after the stroke. Don\'t press after practice strokes. Mix in what happens on a course (walking, marking the ball, waiting); aim for about 50 of each.<br><br><b>Range</b> saves every full swing, practice swings included, without waiting for the sound of a strike. Stopping puts the strike check back for rounds.<br><br>Stopping either one syncs it here. Send it to Claude with <b>Export all three</b> on the Backup tab.');
    if (act === 'practice' || act === 'range') {
      const started = saved?.startedAt ? Date.parse(saved.startedAt) : null;
      return `<div class="td-card td-train live ${act}" data-fx-id="train">
        <h3 class="td-h"><i class="td-ic">${act === 'practice' ? ICON.putt : ICON.range}</i>${act === 'practice' ? 'Practice green' : 'Range'}${how.btn}</h3>${how.body}
        <div class="td-live"><span class="td-rec"><i></i>${act === 'practice' ? 'Recording' : 'Saving every swing'}</span>
          <b class="td-clock" data-v="elapsed">${started ? clock(Date.now() - started) : '–'}</b>
          <small data-v="liveSub">${esc(liveSub(act))}</small></div>
        ${act === 'practice' ? '<p class="td-note">One press after a putt, two quickly after a chip.</p>' : ''}
        <button type="button" class="td-go stop" data-a="stop" ${busy ? 'disabled' : ''}>${ICON.stop}<span>${busy === 'stop' ? 'Stopping and syncing…' : 'Stop and sync'}</span></button>
      </div>`;
    }
    if (act === 'round') {
      return `<div class="td-card td-train" data-fx-id="train">
        <h3 class="td-h"><i class="td-ic">${ICON.flag}</i>A round is on</h3>
        <p class="td-p">The tracker is in a round that isn't in play on this phone (started on its button, or left over).</p>
        <button type="button" class="td-go" data-a="stop" ${busy ? 'disabled' : ''}>${ICON.stop}<span>${busy === 'stop' ? 'Ending and syncing…' : 'End it and sync'}</span></button>
      </div>`;
    }
    const block = (kind) => startBlock({ capture: c, status: t.status, roundInPlay: !!session.roundId, kind });
    const pb = block('practice'), rb = block('range');
    const starting = busy === 'practice' || busy === 'range';
    return `<div class="td-card td-train" data-fx-id="train">
      <h3 class="td-h"><i class="td-ic">${ICON.spark}</i>Practice${how.btn}</h3>${how.body}
      <div class="td-choices">
        <button type="button" class="td-choice" data-a="practice" ${pb || busy ? 'disabled' : ''}><i class="td-ic lg">${ICON.putt}</i><b>${busy === 'practice' ? 'Copying the tracker…' : 'Practice green'}</b><small>${pb ? esc(pb) : `Chips and putts · room for about ${Math.floor(c.totalKb / RECORDING_KB_PER_MIN)} min`}</small></button>
        <button type="button" class="td-choice" data-a="range" ${rb || busy ? 'disabled' : ''}><i class="td-ic lg">${ICON.range}</i><b>${busy === 'range' ? 'Starting…' : 'Range'}</b><small>${rb ? esc(rb) : 'Every full swing saved'}</small></button>
      </div>
      ${starting ? '' : '<p class="td-note">Starting copies the tracker to this phone and clears it.</p>'}
    </div>`;
  }
  function liveSub(act) {
    const c = tracker.capture;
    if (!c) return '';
    return act === 'practice'
      ? `${plural(c.labels, 'press', 'presses')} · room for ${roomMinutes(c)} min more`
      : `${plural(c.swings, 'swing')} saved`;
  }

  let trackerShape = null, quietUntil = 0;
  const shapeOf = () => {
    const t = tracker, c = t.capture;
    const n = newCount();
    return [t.state, t.hasCapture, !!c, activity() ?? '', !!session.roundId, busy ?? '', n > 0, !!t.sync, c?.flashOk, c?.imuOverruns > 0, canRecord(t.status),
      c?.full, c?.soundGate == null, !!c?.soundGate, c && c.nextSeq > 1, t.error ?? '', levelsOpen,
      c ? startBlock({ capture: c, status: t.status, roundInPlay: !!session.roundId, kind: 'practice' }) : ''].join('|');
  };
  function drawTracker(force = false) {
    const st = stateLine();
    const s = root.querySelector('#tdState'), d = root.querySelector('#tdDot');
    if (s && s.textContent !== st.text) s.textContent = st.text;
    if (d) d.className = `tk-dot ${st.dot}`;
    const k = shapeOf();
    if (force || k !== trackerShape) {
      trackerShape = k;
      const t = tracker;
      fx.before();
      parts.tracker.innerHTML = t.state !== 'connected' ? connectCard()
        : !t.hasCapture ? `<div class="td-card td-store" data-fx-id="store"><h3 class="td-h"><i class="td-ic">${ICON.chip}</i>On the tracker</h3><p class="td-warn">This tracker has firmware ${esc(t.status?.firmware ?? '')}, which has no capture log. Update it from the Tracker screen.</p></div>`
          : !t.capture ? `<div class="td-card td-wait" data-fx-id="store"><p class="td-row"><i class="td-ic sm spin">${ICON.sync}</i><span>Connected. Reading its storage…</span></p></div>` : storeCard() + trainCard();
      quietUntil = performance.now() + 1600;
      fx.refresh();
      return;
    }
    // Same shape: the readings, in place.
    if (tracker.state !== 'connected' || !tracker.capture) return;
    const v = { ...storeVals(), liveSub: liveSub(activity()) };
    const counting = performance.now() < quietUntil;
    for (const el of parts.tracker.querySelectorAll('[data-v]')) {
      const key = el.dataset.v;
      if (key === 'elapsed') continue;
      if (counting && el.classList.contains('cnt')) continue;
      if (v[key] != null && el.textContent !== v[key]) el.textContent = v[key];
    }
    const arc = parts.tracker.querySelector('[data-arc="store"]');
    if (arc) {
      const want = `${(v.frac * RING_C).toFixed(1)} ${RING_C.toFixed(1)}`;
      if (arc.getAttribute('data-was') !== want) { arc.setAttribute('data-was', want); arc.style.strokeDasharray = want; }
    }
    parts.tracker.querySelector('.td-store')?.classList.toggle('high', v.pctNum >= CLEAR_AT * 100);
  }
  // The practice clock.
  const clockTimer = setInterval(() => {
    const el = parts.tracker.querySelector('[data-v="elapsed"]');
    if (el && saved?.startedAt) el.textContent = clock(Date.now() - Date.parse(saved.startedAt));
  }, 1000);

  // ---- this phone's part ----
  function drawPhone() {
    const swings = list.reduce((a, s) => a + s.swings.length, 0);
    const strokes = list.reduce((a, s) => a + (s.strokes?.length ?? 0) + (s.practice ? s.labels.length : 0), 0);
    const damaged = rows.filter((r) => r.damaged).length;
    const i = info('td-phone', 'Training data builds up on the phone and slows syncing down over time. Once it\'s exported (and sent to Claude), <b>Delete exported data</b> frees the space: whole logs synced before the last export, never one from an unfinished round. Rounds keep their shots.');
    fx.before();
    parts.phone.innerHTML = `<div class="td-card td-phone" data-fx-id="phone">
      <h3 class="td-h"><i class="td-ic">${ICON.wave}</i>On this phone${i.btn}</h3>${i.body}
      <div class="td-stats">
        <span><b class="cnt">${list.length.toLocaleString('en-AU')}</b><small>${list.length === 1 ? 'session' : 'sessions'}</small></span>
        <span><b class="cnt">${swings.toLocaleString('en-AU')}</b><small>${swings === 1 ? 'swing' : 'swings'}</small></span>
        <span><b class="cnt">${strokes.toLocaleString('en-AU')}</b><small>chips and putts</small></span>
      </div>
      <p class="td-note">${real.length ? (lastExport ? `Last exported ${esc(whenText(lastExport))}.` : 'Not exported yet.') : 'Nothing synced yet.'}${damaged ? ` ${plural(damaged, 'record')} couldn't be read off the tracker and ${damaged === 1 ? 'was' : 'were'} skipped.` : ''}</p>
      <div class="td-two">
        <button type="button" class="td-btn" data-a="export" ${busy || !real.length ? 'disabled' : ''}>${ICON.up}<span>${busy === 'export' ? 'Exporting…' : 'Export'}</span></button>
        <button type="button" class="td-btn" data-a="prune" ${busy || !rows.length ? 'disabled' : ''}>${ICON.erase}<span>Delete exported</span></button>
      </div>
      <a class="td-claude" href="#/settings">${ICON.claude}<span>After a round, <b>Export all three</b> on the Backup tab sends Claude this with your backup and CSV.</span>${chev}</a>
    </div>`;
    fx.refresh();
  }

  // ---- sessions ----
  function drawSessions() {
    const shown = showAll ? list : list.slice(0, SHOWN);
    fx.before();
    parts.sessions.innerHTML = !list.length ? '' : `<h2 class="td-sh">Sessions<small>${plural(list.length, 'session')}</small></h2>
      ${shown.map((s) => {
        const sum = sessionSummary(s), open = opened.has(s.key);
        return `<details class="td-sess ${sum.kind}" data-key="${esc(s.key)}" data-fx-id="s:${esc(s.key)}" ${open ? 'open' : ''}>
          <summary>
            <span class="td-sd"><b>${esc(dateText(s.start))}</b><small>${timeText(s.start)}${s.end ? `–${timeText(s.end)}` : s.ended ? '' : ' · still on'}</small></span>
            <i class="td-kind">${sum.label}</i>
            <span class="td-sn"><b>${sum.big}</b><small>${sum.bigLabel}</small></span>
          </summary>
          <p class="td-sum">${esc(sum.line)}${s.missed ? `. ${plural(s.missed, 'button press', 'button presses')} had no swing 1.5–8 s before: shots the trigger missed` : ''}.</p>
          <ul class="td-swings">${open ? swingRows(s) : ''}</ul>
        </details>`;
      }).join('')}
      ${list.length > SHOWN ? `<button type="button" class="td-moreb" data-a="more">${showAll ? 'Show fewer' : `Show ${plural(list.length - SHOWN, 'more session', 'more sessions')}`}</button>` : ''}`;
    fx.refresh();
  }

  const say = (text) => { msg = text; const m = root.querySelector('#tdMsg'); if (m) m.textContent = text; };
  const drawAll = () => { drawTracker(true); drawPhone(); drawSessions(); };
  drawAll();
  captureOpening(page);

  // ---- syncing by itself ----
  let autoTimer = null;
  async function runSync() {
    busy = 'sync'; drawTracker();
    try {
      const res = await syncCaptures();
      await load();
      say(res.stored ? `Synced ${plural(res.stored, 'record')}.${res.bad ? ` ${res.bad} came through damaged; sync again to fetch ${res.bad === 1 ? 'it' : 'them'}.` : ''}${res.damaged ? ` ${plural(res.damaged, 'record')} couldn't be read after two tries and ${res.damaged === 1 ? 'was' : 'were'} skipped, so the rest could sync.` : ''}` : 'Everything on the tracker is on this phone.');
    } finally {
      busy = null;
      drawAll();
    }
  }
  function autoSync() {
    clearTimeout(autoTimer);
    // A moment for the tracker's first status on this connection.
    autoTimer = setTimeout(() => {
      const t = tracker;
      if (t.state !== 'connected' || !t.hasCapture || !t.capture || t.sync || busy || session.roundId || session.busy || !newCount()) return;
      runSync().catch((err) => say(err.message || String(err)));
    }, 1800);
  }
  autoSync();

  let wasOn = tracker.state === 'connected', wasSyncing = !!tracker.sync;
  const offT = tracker.on((t) => {
    const on = t.state === 'connected';
    if (on && !wasOn) autoSync();
    wasOn = on;
    // Someone else's sync finished (the round's, or a clear): show what came over.
    const syncing = !!t.sync;
    if (wasSyncing && !syncing && !busy) load().then(() => { drawPhone(); drawSessions(); drawTracker(); });
    wasSyncing = syncing;
    drawTracker();
  });
  const offS = session.on(() => drawTracker());

  // Sessions open to their swings; Capture levels stays as you left it.
  root.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d.matches?.('details.td-more')) { levelsOpen = d.open; trackerShape = shapeOf(); return; }
    if (!d.matches?.('details.td-sess')) return;
    const k = d.dataset.key;
    if (d.open) {
      opened.add(k);
      const ul = d.querySelector('.td-swings');
      const s = list.find((x) => x.key === k);
      if (ul && s && !ul.children.length) ul.innerHTML = swingRows(s);
    } else opened.delete(k);
  }, true);

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    const c = tracker.capture;
    try {
      if (a === 'connect') await tracker.connect('ble');
      else if (a === 'fake') await tracker.connect('fake');
      else if (a === 'more') { showAll = !showAll; drawSessions(); }
      else if (a === 'sync') {
        if (session.roundId) { say('Syncing with the round…'); await session.refresh(); await load(); drawAll(); say('Synced.'); }
        else await runSync();
      } else if (a === 'practice' || a === 'range') {
        busy = a; say(a === 'practice' ? 'Copying the tracker to this phone, then clearing it…' : ''); drawTracker();
        try {
          if (a === 'practice') {
            const res = await startPractice();
            say(res.cleared ? 'Copied the tracker to this phone and cleared it.' : '');
          } else {
            await startRange();
            say('');
          }
          saved = await savedSession();
          await load();
        } finally { busy = null; drawAll(); }
      } else if (a === 'stop') {
        busy = 'stop'; drawTracker();
        try {
          const res = await stopSession();
          saved = null;
          await load();
          say(`Stopped. ${res.stored ? `${plural(res.stored, 'record')} synced to this phone.` : 'Everything is on this phone.'}`);
          toast('Session stopped and synced');
        } finally { busy = null; drawAll(); }
      } else if (a === 'trig-down') await tracker.send(OP.setTrigger, Math.max(30, c.trigger - 10));
      else if (a === 'trig-up') await tracker.send(OP.setTrigger, Math.min(2000, c.trigger + 10));
      else if (a === 'gate-down') await tracker.send(OP.setSoundGate, Math.max(250, c.soundGate - 250));
      else if (a === 'gate-up') await tracker.send(OP.setSoundGate, Math.min(20000, c.soundGate + 250));
      else if (a === 'export') {
        busy = 'export'; drawPhone();
        try {
          const data = exportJson(real, { appVersion: APP_VERSION });
          const n = data.logs.reduce((k, l) => k + l.sessions.reduce((j, s) => j + s.swings.length, 0), 0);
          const f = FILES.capture(fileDay());
          if (await saveFile(f.name, JSON.stringify(data), f.type)) {
            lastExport = new Date().toISOString();
            await db.setSetting('captureLastExport', lastExport);
            say(`Exported ${plural(n, 'swing')}.`);
          }
        } finally { busy = null; drawPhone(); drawTracker(); }
      } else if (a === 'erase') {
        const [lastSync, lastExp] = await Promise.all([db.getSetting('captureLastSync', null), db.getSetting('captureLastExport', null)]);
        const unexported = !lastExp || (lastSync && lastSync > lastExp);
        const ok = await confirmSheet(`Clear the tracker's storage? This phone keeps its copy of all ${plural(c.swings, 'swing')}.${unexported ? ' You haven\'t exported since the last sync, so export before deleting anything from this phone.' : ''}`, 'Clear tracker');
        if (!ok) return;
        busy = 'erase'; drawTracker();
        try {
          await tracker.send(OP.eraseLog, checkedErase(tracker.status?.firmware) ? { logId: c.logId, nextSeq: c.nextSeq } : c.logId);
          say('Tracker storage cleared.');
        } finally { busy = null; drawTracker(); }
      } else if (a === 'prune') {
        // Whole logs only, all synced before the last export, none from a round
        // that's still open or waiting for its last shots (a log half gone
        // would make a round's tracker shots disappear at its next sync).
        const exp = await db.getSetting('captureLastExport', null);
        if (!exp) { toast('Export the training data first.', 'warn'); return; }
        const open = (await db.all('rounds')).filter((r) => r.status !== 'done' || r.syncPending);
        const keep = new Set(open.flatMap((r) => r.trackerLogs ?? []));
        if (open.some((r) => r.tracker && !Array.isArray(r.trackerLogs))) for (const r of rows) if (open.some((o) => { const f = Date.parse(o.date) - 120000; return r.time && r.time * 1000 >= f; })) keep.add(r.logId);
        if (tracker.state === 'connected' && c) keep.add(c.logId);
        // The log last seen on the tracker may still be on it: deleting the
        // phone's copy would mean copying it all again before it can be cleared.
        const onTracker = await db.getSetting('trackerLogId', null);
        if (onTracker != null) keep.add(onTracker);
        const byLog = new Map();
        for (const r of rows) { if (!byLog.has(r.logId)) byLog.set(r.logId, []); byLog.get(r.logId).push(r); }
        const logs = [...byLog].filter(([id, rs]) => !keep.has(id) && rs.every((r) => r.syncedAt && r.syncedAt <= exp)).map(([id]) => id);
        const n = logs.reduce((k, id) => k + byLog.get(id).length, 0);
        if (!n) { say('Nothing to delete: everything on the phone is newer than the last export, or belongs to an unfinished round.'); return; }
        if (!(await confirmSheet(`Delete ${plural(n, 'record')} exported on ${new Date(exp).toLocaleDateString('en-AU')} from this phone? They can't be brought back, so keep the exported file.`, 'Delete'))) return;
        busy = 'prune'; drawPhone();
        try {
          for (const id of logs) await db.deleteCaptureLog(id);
          await load();
          say(`Deleted ${plural(n, 'record')}.`);
        } finally { busy = null; drawAll(); }
      }
    } catch (err) {
      say(err.message || String(err));
      toast(err.message || String(err), 'warn');
    }
  });

  return {
    destroy() {
      offT(); offS(); clearInterval(clockTimer); clearTimeout(autoTimer);
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}
