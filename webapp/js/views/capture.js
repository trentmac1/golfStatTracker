// Training data (Phase 3): the tracker's capture mode, syncing its log of
// swing snippets and button labels to the phone, and exporting it as JSON for
// the Phase 4 analysis.
import { tracker, OP, canRecord, RECORDING_KB_PER_MIN } from '../transport.js';
import * as db from '../db.js';
import { sessions, exportJson, swingTraces, impactOffsetMs, NOT_SHOT_TEXT } from '../capturelog.js';
import { APP_VERSION } from '../config.js';
import { esc, toast, saveFile, confirmSheet, titled } from '../ui.js';
import { syncCaptures, realRows, checkedErase } from '../trackerround.js';

// Round mode defaults, from the 15–16 Oct sessions: trigger 250 and an impact
// of at least 1000 within -400..+250 ms of the peak kept all 14 full shots and
// cut walking from about 16 saved swings a minute to under 1.
const ROUND = { trigger: 250, gate: 1000 };
const hex = (id) => (id >>> 0).toString(16).padStart(8, '0');
const timeText = (unix) => (unix ? new Date(unix * 1000).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : '–');
const dateText = (unix) => (unix ? new Date(unix * 1000).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Unknown date');

// Smallest seq of this log not yet on the phone: where the next sync starts.
// Damaged placeholders count (trackerround.js damagedPlaceholders).
function cursor(rows) {
  const have = new Set(rows.map((r) => r.seq));
  let s = 0;
  while (have.has(s)) s++;
  return s;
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
const drawn = new Map();
function swingBits(w) {
  if (!drawn.has(w.id)) drawn.set(w.id, { spark: sparkline(w.bytes), off: impactOffsetMs(w.bytes) });
  return drawn.get(w.id);
}

export async function captureView(root) {
  let rows = [];          // everything on the phone
  let busy = null;        // 'sync' | 'erase' | 'export'
  let msg = '';
  let opened = new Set(); // session keys shown open

  let real = [];          // rows that hold a record (no damaged placeholders)
  const load = async () => { rows = await db.all('captures'); real = realRows(rows); };

  const draw = () => {
    const t = tracker, c = t.capture;
    const stateLine = {
      idle: 'Not connected.', connecting: 'Connecting…',
      connected: `Connected to ${esc(t.name ?? 'tracker')}${t.kind === 'fake' ? ' (pretend)' : ''}.`,
      lost: 'Connection lost. Bring the phone closer and reconnect.',
    }[t.state];

    let trackerHtml = '';
    if (t.state === 'connected' && !t.hasCapture) {
      trackerHtml = `<p class="note warn-note">This tracker has firmware ${esc(t.status?.firmware ?? '')}, which has no capture mode. Update it to 0.2.0 or later (see the firmware release).</p>`;
    } else if (c) {
      const logRows = rows.filter((r) => r.logId === c.logId);
      const from = cursor(logRows);
      const newCount = Math.max(0, c.nextSeq - from);
      const pct = c.totalKb ? Math.round((c.usedKb / c.totalKb) * 100) : 0;
      const sync = t.sync;
      const tile = (big, label, sub = '', cls = '', a = '') => `<${a ? `button data-a="${a}"` : 'div'} class="tile ${cls}"><b>${big}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</${a ? 'button' : 'div'}>`;
      trackerHtml = `
        <div class="tiles tracker-tiles">
          ${tile(c.session ? 'On' : 'Off', 'Round', c.session ? 'Swings are being saved. Tap to end.' : 'Tap to start, or hold the button 2 s.', c.session ? 'good' : '', 'round')}
          ${tile(c.enabled ? 'On' : 'Off', 'Capture', c.enabled ? 'Tap to turn off' : 'Tap to turn on', c.enabled ? '' : 'warn', 'capture')}
          ${tile(String(c.swings), 'Swings saved', `${c.labels} button label${c.labels === 1 ? '' : 's'}`)}
          ${tile(`${pct}%`, 'Tracker storage', `${c.usedKb} of ${c.totalKb} KB${c.full ? ' · full' : ''}`, c.full ? 'bad' : pct > 80 ? 'warn' : '')}
        </div>
        ${titled('h2', 'Capture mode', 'cap-mode', `${c.soundGate == null ? ''
          : c.soundGate ? '<p><b>Round mode:</b> a swing is saved only if you were still at address, the rotation built up through a downswing, and an impact is heard at the strike, so walking, knocks and reaching for the button don\'t fill the tracker. Chips and putts are usually too quiet for this; from firmware 0.6.0 a motion track of the whole round is kept as well, for learning them.</p>'
          : '<p><b>Range mode:</b> every swing that reaches the trigger is saved, practice swings and chips included. Use it at the range; it fills the tracker quickly if you walk around.</p>'}
          <p>${c.soundGate ? 'Round mode uses 250 °/s and impact 1000. If a full shot isn\'t saved, lower the impact level; if walking still saves swings, raise it.' : 'A swing is saved whenever the rotation reaches the trigger: 250 °/s for full swings, 150 for chips and pitches.'}${c.soundGate == null ? ' Update the tracker to firmware 0.3.0 for round mode.' : ''} Settings stay on the tracker when it restarts${c.soundGate == null ? ' (firmware 0.3.0 and later)' : ''}.</p>`)}
        ${c.soundGate != null ? `
        <div class="mode-row" role="group" aria-label="Capture mode">
          <button class="btn ${c.soundGate ? 'ghost' : 'primary'}" data-a="mode-range">Range</button>
          <button class="btn ${c.soundGate ? 'primary' : 'ghost'}" data-a="mode-round">Round</button>
        </div>
        ${c.soundGate && c.gatedOut ? `<p class="note">${c.gatedOut} silent swing${c.gatedOut === 1 ? '' : 's'} skipped since the tracker started.</p>` : ''}` : ''}
        <div class="trigger-row">
          <span>Swing trigger <b>${c.trigger} °/s</b></span>
          <button class="btn ghost small" data-a="trig-down" aria-label="Lower trigger">−</button>
          <button class="btn ghost small" data-a="trig-up" aria-label="Raise trigger">+</button>
        </div>
        ${c.soundGate ? `<div class="trigger-row">
          <span>Impact needed <b>${c.soundGate}</b></span>
          <button class="btn ghost small" data-a="gate-down" aria-label="Lower impact level">−</button>
          <button class="btn ghost small" data-a="gate-up" aria-label="Raise impact level">+</button>
        </div>` : ''}
        ${!c.flashOk ? '<p class="note warn-note">The tracker can\'t use its flash storage, so nothing is being saved. Send Claude the serial log.</p>' : ''}
        ${c.locked != null ? `<p class="note">Round ${c.locked ? '<b>locked by the app</b> (the button hold does nothing)' : 'not locked (a 2 s hold starts or ends it)'} · ${c.ignoredPresses} press${c.ignoredPresses === 1 ? '' : 'es'} ignored as walking · ${c.rejects} rejected swing${c.rejects === 1 ? '' : 's'} logged since the tracker started.</p>` : ''}
        ${c.imuOverruns ? `<p class="note warn-note">The motion sensor overflowed ${c.imuOverruns} time${c.imuOverruns === 1 ? '' : 's'}; some swings may have gaps (they're flagged in the export).</p>` : ''}
        ${canRecord(t.status) ? `
        ${titled('h2', 'Short-game practice', 'cap-practice', 'For the practice green: the tracker records everything, so chips and putts can be learned from it. The phone can go back in the bag once it\'s started. Press the button <b>once after each putt</b> and <b>twice quickly after each chip</b>, standing still. Don\'t press after practice strokes.')}
        ${c.recording
          ? `<p class="note"><b>Recording.</b> The tracker is saving all its motion and sound (three flashes every 2 s). About ${Math.max(0, Math.floor((c.totalKb - c.usedKb) / RECORDING_KB_PER_MIN))} min of room left. Press the button <b>once after each putt</b> and <b>twice quickly after each chip</b>, standing still. Don't press after practice strokes.</p>
             <div class="btn-col"><button class="btn primary" data-a="rec-stop">Stop recording</button></div>`
          : `<p class="note">Room for about ${Math.max(0, Math.floor((c.totalKb - c.usedKb) / RECORDING_KB_PER_MIN))} min${c.usedKb > 64 ? ' (sync, export and clear the tracker first for the full 45)' : ''}.</p>
             <div class="btn-col"><button class="btn ghost" data-a="rec-start" ${c.session || c.full || !c.enabled ? 'disabled' : ''}>Start a practice recording</button></div>
             ${c.session ? '<p class="note">End the round on the tracker first.</p>' : ''}`}` : ''}
        ${titled('h2', 'Sync', 'cap-sync', 'Clearing only works once everything is synced, and the phone keeps its copy. Clear it after exporting, before the next session.')}
        ${sync ? `<p class="note">Syncing… ${sync.records} record${sync.records === 1 ? '' : 's'} (${Math.round(sync.got / 1024)} KB)${sync.errors ? `, ${sync.errors} chunk${sync.errors === 1 ? '' : 's'} lost` : ''}.</p>`
          : `<p class="note">${newCount ? `${newCount} record${newCount === 1 ? '' : 's'} on the tracker ${newCount === 1 ? 'isn\'t' : 'aren\'t'} on this phone yet.` : 'Everything on the tracker is on this phone.'} Log ${hex(c.logId)}.</p>`}
        <div class="btn-col">
          <button class="btn primary" data-a="sync" ${busy || !newCount ? 'disabled' : ''}>${busy === 'sync' ? 'Syncing…' : newCount ? `Sync ${newCount} record${newCount === 1 ? '' : 's'}` : 'Synced'}</button>
          <button class="btn ghost" data-a="erase" ${busy || newCount || c.nextSeq <= 1 ? 'disabled' : ''}>Clear the tracker's storage</button>
        </div>`;
    }

    // Sessions, per log (seq order only means something within one log).
    const byLog = new Map();
    for (const r of real) { if (!byLog.has(r.logId)) byLog.set(r.logId, []); byLog.get(r.logId).push(r); }
    const list = [];
    for (const [logId, rs] of byLog) for (const s of sessions(rs)) list.push({ ...s, key: `${logId}-${s.startSeq}` });
    list.sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
    const totals = list.reduce((a, s) => ({ swings: a.swings + s.swings.length, real: a.real + s.real, missed: a.missed + s.missed }), { swings: 0, real: 0, missed: 0 });

    const sessionHtml = list.map((s) => {
      const open = opened.has(s.key);
      const swingRows = open ? s.swings.map((w) => {
        const { spark, off } = swingBits(w);
        const lab = s.labelledSeqs.has(w.seq);
        const press = s.pressSeqs.has(w.seq);
        const not = s.notShot.get(w.seq);
        return `<li class="swing-row ${lab ? 'real' : press || not ? 'press' : ''}">
          <div class="swing-meta"><b>${timeText(w.time)}</b><span>${w.peakGyro} °/s</span>
            <span>${off == null ? 'no impact heard' : `impact ${off > 0 ? '+' : ''}${off} ms`}</span>
            <span class="tag">${lab ? 'Shot' : press ? 'Button press' : not ? `Not a shot: ${NOT_SHOT_TEXT[not]}` : s.soundGate ? 'Full shot' : 'Not labelled'}</span></div>
          ${spark}
        </li>`;
      }).join('') : '';
      return `<details class="capture-session" data-key="${esc(s.key)}" ${open ? 'open' : ''}>
        <summary><span><b>${dateText(s.start)}</b> ${timeText(s.start)}${s.end ? `–${timeText(s.end)}` : s.ended ? '' : ' (still on)'}</span>
          <small>${s.practice ? `practice recording ${Math.round(s.recordedMs / 60000)} min · ${s.labels.filter((l) => !l.double).length} putts · ${s.labels.filter((l) => l.double).length} chips · ` : ''}${s.tracks?.length ? `motion track ${Math.round((s.tracks.length * 8) / 60)} min · ` : ''}${s.strokes?.length ? `${s.strokes.length} chip/putt candidates · ` : ''}${s.swings.length} swing${s.swings.length === 1 ? '' : 's'} · ${s.real} labelled shot${s.real === 1 ? '' : 's'} · ${s.pressSeqs.size ? `${s.pressSeqs.size} button · ` : ''}${s.notShot.size ? `${s.notShot.size} not shot${s.notShot.size === 1 ? '' : 's'} · ` : ''}${s.swings.length - s.real - s.pressSeqs.size - s.notShot.size} ${s.soundGate ? (s.swings.length - s.real - s.pressSeqs.size - s.notShot.size === 1 ? 'full shot' : 'full shots') : 'other'}${s.missed ? ` · ${s.missed} missed` : ''}${s.rejects?.length ? ` · ${s.rejects.length} rejected` : ''}</small></summary>
        ${open ? `<ul class="swing-list">${swingRows || '<li class="note">No swings in this session.</li>'}</ul>
          ${s.missed ? `<p class="note">${s.missed} button press${s.missed === 1 ? '' : 'es'} had no swing 1.5–8 s before: shots the trigger missed.</p>` : ''}` : ''}
      </details>`;
    }).join('');

    root.innerHTML = `
    <section class="page tracker capture">
      <header class="page-head"><a class="back" href="#/tracker">‹ Tracker</a><h1>Training data</h1></header>
      <p class="note state-${t.state}">${stateLine}${t.error ? ` <span class="err">${esc(t.error)}</span>` : ''}</p>
      ${t.state !== 'connected' ? `<div class="btn-col">
        ${tracker.bluetoothAvailable() ? `<button class="btn primary" data-a="connect">${t.state === 'lost' ? 'Reconnect' : 'Connect tracker'}</button>` : ''}
        <button class="btn ghost" data-a="fake">Try a pretend tracker</button></div>` : ''}
      ${trackerHtml}
      ${msg ? `<p class="note" id="capMsg">${esc(msg)}</p>` : ''}
      <h2>On this phone</h2>
      <p class="note">${list.length ? `${totals.swings} swings in ${list.length} session${list.length === 1 ? '' : 's'}: ${totals.real} labelled as shots${totals.missed ? `, ${totals.missed} missed by the trigger` : ''}.` : 'Nothing synced yet.'}</p>
      <div class="btn-col"><button class="btn ghost" data-a="export" ${busy || !real.length ? 'disabled' : ''}>Export training data (JSON)</button>
        <button class="btn ghost" data-a="prune" ${busy || !rows.length ? 'disabled' : ''}>Delete exported data from this phone</button></div>
      <p class="note">Training data builds up on the phone and slows syncing down over time. Once you've exported it (and sent it to Claude), deleting it frees the space. Rounds keep their shots; logs from unfinished rounds are kept.${rows.some((r) => r.damaged) ? ` ${rows.filter((r) => r.damaged).length} record${rows.filter((r) => r.damaged).length === 1 ? '' : 's'} couldn't be read off the tracker and ${rows.filter((r) => r.damaged).length === 1 ? 'was' : 'were'} skipped.` : ''}</p>
      ${sessionHtml}
      <h2>How to collect it</h2>
      <ol class="how-list">
        <li>Tracker in your <b>front trouser pocket</b>, the same way every time.</li>
        <li>Pick <b>Range</b> at the range or <b>Round</b> on the course, then start a round: hold the button 2 s (two flashes every 2 s while it's on), or tap the Round tile above.</li>
        <li>Swing as normal. A short magenta flash means a swing was saved. Practice swings and waggles get saved too; that's what the detector learns to ignore.</li>
        <li>After each <b>real shot</b>, once the follow-through is done, give the button one short press (white blink), 2–5 s after the shot. Don't press for practice swings.</li>
        <li>End the round (hold 2 s), sync here, export, then clear the tracker. It holds about 270 swings; on the course, sync and clear at the turn if it's over half full.</li>
      </ol>
      <h2>Short-game practice (firmware 0.6.0)</h2>
      <ol class="how-list">
        <li>Sync, export and clear the tracker first, so there's room for about 45 minutes.</li>
        <li>On the practice green, tap <b>Start a practice recording</b>, then put the phone away. Tracker in the same pocket as always.</li>
        <li>After each <b>putt</b>, stand still and press the button <b>once</b>. After each <b>chip</b>, press <b>twice quickly</b>. Wait until the stroke is finished; 2–5 s after is right.</li>
        <li>Mix in what happens on a course: practice strokes (no press), walking to the ball, marking and picking it up, waiting. Those teach it what isn't a stroke.</li>
        <li>Aim for about 50 putts and 50 chips. Then <b>Stop recording</b> (or hold the button 2 s), sync, export and send Claude the file.</li>
      </ol>
    </section>`;
  };

  await load();
  draw();
  const off = tracker.on(draw);

  root.addEventListener('toggle', (e) => {
    const d = e.target.closest?.('details.capture-session');
    if (!d) return;
    const k = d.dataset.key;
    if (d.open && !opened.has(k)) { opened.add(k); draw(); }
    else if (!d.open && opened.has(k)) { opened.delete(k); draw(); }
  }, true);

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    const c = tracker.capture;
    try {
      if (a === 'connect') await tracker.connect('ble');
      else if (a === 'fake') await tracker.connect('fake');
      else if (a === 'round') await tracker.send(c.session ? OP.endRound : OP.startRound);
      else if (a === 'rec-start') {
        await tracker.send(OP.setRecording, 1);
        await tracker.send(OP.startRound);
        toast('Recording. One press after a putt, two after a chip.');
      } else if (a === 'rec-stop') {
        await tracker.send(OP.endRound);
        await tracker.send(OP.setRecording, 0);
        toast('Recording stopped. Sync it to the phone.');
      }
      else if (a === 'capture') await tracker.send(OP.setCapture, !c.enabled);
      else if (a === 'mode-round') { await tracker.send(OP.setTrigger, ROUND.trigger); await tracker.send(OP.setSoundGate, ROUND.gate); toast('Round mode: only swings with an impact are saved'); }
      else if (a === 'mode-range') { await tracker.send(OP.setSoundGate, 0); toast('Range mode: every swing is saved'); }
      else if (a === 'gate-down') await tracker.send(OP.setSoundGate, Math.max(250, c.soundGate - 250));
      else if (a === 'gate-up') await tracker.send(OP.setSoundGate, Math.min(20000, c.soundGate + 250));
      else if (a === 'trig-down') await tracker.send(OP.setTrigger, Math.max(30, c.trigger - 10));
      else if (a === 'trig-up') await tracker.send(OP.setTrigger, Math.min(2000, c.trigger + 10));
      else if (a === 'sync') {
        busy = 'sync'; msg = ''; draw();
        const res = await syncCaptures();
        await load();
        msg = `Synced ${res.stored} record${res.stored === 1 ? '' : 's'}.${res.bad ? ` ${res.bad} came through damaged; sync again to fetch ${res.bad === 1 ? 'it' : 'them'}.` : ''}${res.damaged ? ` ${res.damaged} record${res.damaged === 1 ? '' : 's'} couldn't be read after two tries and ${res.damaged === 1 ? 'was' : 'were'} skipped, so the rest could sync.` : ''}`;
      } else if (a === 'export') {
        busy = 'export'; draw();
        const data = exportJson(real, { appVersion: APP_VERSION });
        const n = data.logs.reduce((k, l) => k + l.sessions.reduce((j, s) => j + s.swings.length, 0), 0);
        await saveFile(`golf-tracker-capture-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
        await db.setSetting('captureLastExport', new Date().toISOString());
        msg = `Exported ${n} swings.`;
      } else if (a === 'erase') {
        const [lastSync, lastExport] = await Promise.all([db.getSetting('captureLastSync', null), db.getSetting('captureLastExport', null)]);
        const unexported = !lastExport || (lastSync && lastSync > lastExport);
        const ok = await confirmSheet(`Clear the tracker's storage? This phone keeps its copy of all ${c.swings} swings.${unexported ? ' You haven\'t exported since the last sync, so export too before deleting anything from this phone.' : ''}`, 'Clear tracker');
        if (!ok) return;
        busy = 'erase'; draw();
        await tracker.send(OP.eraseLog, checkedErase(tracker.status?.firmware) ? { logId: c.logId, nextSeq: c.nextSeq } : c.logId);
        msg = 'Tracker storage cleared.';
      } else if (a === 'prune') {
        // Whole logs only, all synced before the last export, none from a round
        // that's still open or waiting for its last shots (a log half gone
        // would make a round's tracker shots disappear at its next sync).
        const lastExport = await db.getSetting('captureLastExport', null);
        if (!lastExport) { toast('Export the training data first.', 'warn'); return; }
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
        const logs = [...byLog].filter(([id, rs]) => !keep.has(id) && rs.every((r) => r.syncedAt && r.syncedAt <= lastExport)).map(([id]) => id);
        const n = logs.reduce((k, id) => k + byLog.get(id).length, 0);
        if (!n) { msg = 'Nothing to delete: everything on the phone is newer than the last export, or belongs to an unfinished round.'; draw(); return; }
        if (!(await confirmSheet(`Delete ${n} record${n === 1 ? '' : 's'} exported on ${new Date(lastExport).toLocaleDateString('en-AU')} from this phone? They can't be brought back, so keep the exported file.`, 'Delete'))) return;
        busy = 'prune'; draw();
        for (const id of logs) await db.deleteCaptureLog(id);
        await load();
        msg = `Deleted ${n} record${n === 1 ? '' : 's'}.`;
      }
    } catch (err) {
      msg = err.message || String(err);
      toast(msg, 'warn');
    } finally {
      if (['sync', 'export', 'erase', 'prune'].includes(a)) { busy = null; draw(); }
    }
  });

  return { destroy() { off(); } };
}
