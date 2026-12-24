// The Tracker screen (0.26.0): connect the shot tracker and watch it live,
// over the tracker itself under its satellites (views/trackerart.js): its
// light flashes as the real one does, satellites light up as the GPS finds
// them, a swing rocks it. Glass gauges for the battery, GPS, motion, sound,
// button and session; its position against the phone's; its firmware, with
// a notice when a newer one is out; flash its lights, sleep, disconnect.
// The page redraws only when what it shows changes shape; the readings that
// arrive every second are written into it in place.
import { tracker, OP, canSleep } from '../transport.js';
import { distance } from '../geo.js';
import { LATEST_FIRMWARE, FIRMWARE_URL } from '../config.js';
import { session } from '../roundsession.js';
import { savedSession, trackerActivity } from '../training.js';
import { esc, toast, info } from '../ui.js';
import { trackerStageHtml, KIT_SCENE, paintKit } from './trackerart.js';
import { mountBackupFx, trackerOpening } from '../backupfx.js';
import { letters, plural, ICON, chev } from './pagebits.js';

// "0.7.1" older than "0.8.0"?
export function olderFirmware(v, than = LATEST_FIRMWARE) {
  const a = String(v ?? '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = String(than).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}

// The state line under the title.
export function stateText(t, now = Date.now()) {
  const stale = t.state === 'connected' && t.lastSeen && now - t.lastSeen > 5000;
  return {
    idle: { text: 'Not connected', dot: '' },
    connecting: { text: 'Connecting…', dot: 'busy' },
    connected: { text: `Connected to ${t.name ?? 'the tracker'}${t.kind === 'fake' && !/pretend/i.test(t.name ?? '') ? ' (pretend)' : ''}${stale ? ' · no update for a few seconds' : ''}`, dot: stale ? 'warn' : 'ok' },
    lost: { text: 'Connection lost · bring the phone closer', dot: 'warn' },
  }[t.state] ?? { text: '', dot: '' };
}

const SESSION_NAME = { round: 'Round', practice: 'Practice', range: 'Range' };
const R = 25, C = 2 * Math.PI * R;          // the gauges' rings
const ARC = Math.PI * R;                    // the motion gauge's half ring
const off = (frac, len = C) => (len * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1);

// Everything on the page that changes from second to second, worked out once
// for drawing and again for each update in place.
export function readings(t, { phone = null, activity = null } = {}) {
  const s = t.status ?? {}, l = t.live ?? {};
  const gps = !s.gpsData ? { sub: 'Nothing from the GPS board', cls: 'bad' }
    : !s.gpsFix ? { sub: 'Searching · a clear sky helps', cls: 'warn' }
      : { sub: `Fix${s.hdop != null ? ` · HDOP ${s.hdop.toFixed(1)}` : ''}`, cls: 'good' };
  const gap = phone && l.pos ? distance(phone, l.pos) : null;
  const act = activity ?? (s.roundActive ? 'round' : null);
  return {
    text: {
      bat: String(s.battery ?? '–'),
      batSub: `${s.batteryMv ? `${(s.batteryMv / 1000).toFixed(2)} V` : ''}${s.charging ? ' · charging' : ''}`,
      sats: String(s.sats ?? 0),
      gpsSub: gps.sub,
      gyro: String(s.gyroPeak ?? 0),
      gyroSub: s.imuOk === false ? 'Motion sensor not found' : 'Peak each second · give it a swing',
      mic: s.micOk === false ? 'Off' : `${Math.round(((s.micLevel ?? 0) / 255) * 100)}`,
      micSub: s.micOk === false ? 'Microphone not working' : 'Clap near it',
      presses: String(s.buttonPresses ?? 0),
      pressSub: s.buttonDown ? 'Held down now' : 'Press it to test',
      act: act ? SESSION_NAME[act] : 'Off',
      actSub: s.timeOk ? 'Clock set' : 'Clock not set yet',
      pos: l.pos ? `${l.pos.lat.toFixed(6)}, ${l.pos.lon.toFixed(6)}` : '',
      alt: l.altitude ? `${Math.round(l.altitude)} m` : '–',
      phone: phone ? `${phone.lat.toFixed(6)}, ${phone.lon.toFixed(6)} (±${Math.round(phone.acc)} m)` : '',
      gap: gap != null ? gap.toFixed(1) : '',
    },
    arc: { bat: (s.battery ?? 0) / 100, gyro: Math.min(1, (s.gyroPeak ?? 0) / 2000), mic: (s.micLevel ?? 0) / 255 },
    cls: {
      bat: s.battery != null && s.battery <= 20 ? 'bad' : s.charging ? 'good' : '',
      gps: gps.cls,
      gyro: s.imuOk === false ? 'bad' : '',
      mic: s.micOk === false ? 'bad' : '',
      btn: s.buttonDown ? 'good' : '',
      act: act ? 'good' : '',
    },
    sats: Math.min(12, s.sats ?? 0),
    fix: !!s.gpsFix,
    down: !!s.buttonDown,
  };
}

const ring = (key, frac, extra = '') => `<svg class="gauge" viewBox="0 0 64 64" aria-hidden="true">
    <circle class="gauge-bg" cx="32" cy="32" r="${R}"/>${extra}
    <circle class="gauge-arc" data-arc="${key}" cx="32" cy="32" r="${R}" data-full="${C.toFixed(1)}" style="stroke-dasharray:${C.toFixed(1)};stroke-dashoffset:${off(frac)}"/></svg>`;
const halfRing = (key, frac) => `<svg class="gauge half" viewBox="0 0 64 64" aria-hidden="true">
    <path class="gauge-bg" d="M7 40a25 25 0 0 1 50 0"/>
    <path class="gauge-arc" data-arc="${key}" d="M7 40a25 25 0 0 1 50 0" data-full="${ARC.toFixed(1)}" style="stroke-dasharray:${ARC.toFixed(1)};stroke-dashoffset:${off(frac, ARC)}"/></svg>`;
const satDial = (n, fix) => `<svg class="gauge dial${fix ? ' fix' : ''}" viewBox="0 0 64 64" aria-hidden="true">
    <circle class="gauge-bg thin" cx="32" cy="32" r="${R}"/>
    ${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; return `<circle class="dial-sat${i < n ? ' on' : ''}" data-sat="${i}" cx="${(32 + R * Math.cos(a)).toFixed(1)}" cy="${(32 + R * Math.sin(a)).toFixed(1)}" r="3.4"/>`; }).join('')}
    <circle class="dial-core" cx="32" cy="32" r="6"/></svg>`;
const pressDial = (down) => `<svg class="gauge press${down ? ' down' : ''}" viewBox="0 0 64 64" aria-hidden="true">
    <circle class="gauge-bg" cx="32" cy="32" r="${R}"/><circle class="press-cap" cx="32" cy="32" r="13"/></svg>`;
const ledDial = () => `<svg class="gauge led-dial" viewBox="0 0 64 64" aria-hidden="true">
    <circle class="gauge-bg thin" cx="32" cy="32" r="${R}"/><circle class="led-halo" cx="32" cy="32" r="16"/><circle class="led-core" cx="32" cy="32" r="7"/></svg>`;

function gaugeTile(key, label, value, unit, sub, gauge, cls) {
  return `<div class="tk-g g-${key}${cls ? ` ${cls}` : ''}" data-fx-id="g-${key}" data-g="${key}">
    <span class="tk-gl">${label}</span>${gauge}
    <b class="tk-gv"><span class="cnt" data-v="${key === 'gps' ? 'sats' : key === 'btn' ? 'presses' : key}">${esc(value)}</span>${unit ? `<small>${unit}</small>` : ''}</b>
    <small class="tk-gs" data-v="${{ bat: 'batSub', gps: 'gpsSub', gyro: 'gyroSub', mic: 'micSub', btn: 'pressSub', act: 'actSub' }[key]}">${esc(sub)}</small>
  </div>`;
}
function gauges(rd) {
  const v = rd.text, c = rd.cls;
  return `<div class="tk-gauges" data-fx-id="gauges">
    ${gaugeTile('bat', 'Battery', v.bat, '%', v.batSub, ring('bat', rd.arc.bat), c.bat)}
    ${gaugeTile('gps', 'Satellites', v.sats, '', v.gpsSub, satDial(rd.sats, rd.fix), c.gps)}
    ${gaugeTile('gyro', 'Motion', v.gyro, '°/s', v.gyroSub, halfRing('gyro', rd.arc.gyro), c.gyro)}
    ${gaugeTile('mic', 'Sound', v.mic, v.mic === 'Off' ? '' : '%', v.micSub, ring('mic', rd.arc.mic), c.mic)}
    ${gaugeTile('btn', 'Button', v.presses, v.presses === '1' ? 'press' : 'presses', v.pressSub, pressDial(rd.down), c.btn)}
    ${gaugeTile('act', 'Session', v.act, '', v.actSub, ledDial(), c.act)}
  </div>`;
}

function connectCard(t, hasBt) {
  const why = info('tk-pair', 'Firmware 0.8.0 talks only to a paired phone. The tracker accepts a new phone for 3 minutes after it wakes or restarts, so press its button first. Once paired it reconnects without asking. Older firmware connects without pairing.');
  return `<div class="tk-card tk-connect" data-fx-id="connect">
    <h3 class="tk-h"><i class="tk-ic">${ICON.device}</i>Connect the tracker${why.btn}</h3>${why.body}
    <ol class="tk-steps">
      <li class="tk-row"><i class="tk-n">1</i><span><b>Wake it</b><small>Press its button once: two green flashes.</small></span></li>
      <li class="tk-row"><i class="tk-n">2</i><span><b>Connect within 3 minutes</b><small>Tap Connect and pick Golf Tracker.</small></span></li>
      <li class="tk-row"><i class="tk-n">3</i><span><b>Tap Pair</b><small>The first time only; then it reconnects by itself.</small></span></li>
    </ol>
    ${t.error ? `<p class="tk-err">${esc(t.error)}</p>` : ''}
    ${hasBt ? `<button type="button" class="tk-go" data-a="connect" ${t.state === 'connecting' ? 'disabled' : ''}>${ICON.device}<span>${t.state === 'connecting' ? 'Connecting…' : t.state === 'lost' ? 'Reconnect' : 'Connect'}</span></button>`
      : '<p class="tk-note">This browser can\'t use Bluetooth. On iPhone, open this app in <b>Bluefy</b> (App Store). Bluefy keeps its own copy of your data: back up in one and import in the other to move rounds across.</p>'}
    <button type="button" class="tk-quiet" data-a="fake">Try a pretend tracker</button>
  </div>`;
}

function positionCard(rd, t, phone) {
  const i = info('trk-pos', 'Tracker and phone within about 5 m of each other is normal. Stand still in the open for a minute for the best match.');
  const v = rd.text;
  return `<div class="tk-card tk-pos" data-fx-id="pos">
    <h3 class="tk-h"><i class="tk-ic">${ICON.pin}</i>Position${i.btn}</h3>${i.body}
    ${t.live?.pos ? `<dl class="tk-rows">
      <div class="tk-row"><dt>Tracker</dt><dd data-v="pos">${esc(v.pos)}</dd></div>
      <div class="tk-row"><dt>Height</dt><dd data-v="alt">${esc(v.alt)}</dd></div>
      ${phone ? `<div class="tk-row"><dt>Phone</dt><dd data-v="phone">${esc(v.phone)}</dd></div>
      <div class="tk-row tk-gap-row"><dt>Apart</dt><dd><b data-v="gap">${esc(v.gap)}</b> m</dd></div>` : ''}
    </dl>
    ${phone ? '' : `<button type="button" class="tk-btn" data-a="phone">${ICON.pin}<span>Compare with the phone's GPS</span></button>`}`
      : '<p class="tk-note">No position until the GPS has a fix. Outside with a clear sky, it takes about a minute.</p>'}
  </div>`;
}

function firmwareCard(t) {
  const fw = t.status?.firmware ?? '';
  const old = fw && olderFirmware(fw);
  const how = info('trk-fw', `To update: download <b>golf-tracker.uf2</b> from the firmware release. Plug the tracker into the PC with USB-C and double-tap its reset button: a drive called <b>XIAO-SENSE</b> opens. Drag the file onto it and the tracker restarts by itself. Nothing on the phone changes.${olderFirmware(fw, '0.8.0') ? ' From 0.8.0 it pairs: press its button, then connect within 3 minutes and tap Pair.' : ''}`);
  return `<div class="tk-card tk-fw${old ? ' old' : ''}" data-fx-id="fw">
    <h3 class="tk-h"><i class="tk-ic">${ICON.chip}</i>Firmware${how.btn}</h3>${how.body}
    <p class="tk-fwv"><b>${esc(fw || '–')}</b><span class="tk-pill ${old ? 'warn' : 'ok'}">${old ? `${esc(LATEST_FIRMWARE)} is out` : 'Up to date'}</span></p>
    <p class="tk-note">Protocol ${esc(String(t.status?.proto ?? '–'))}${t.hasCapture ? '' : ' · no capture log (needs 0.2.0)'}</p>
    ${old ? `<a class="tk-btn" href="${esc(FIRMWARE_URL)}" target="_blank" rel="noopener">${ICON.down}<span>Get firmware ${esc(LATEST_FIRMWARE)}</span></a>` : ''}
  </div>`;
}

function actionsCard(t, activity) {
  const sleepy = canSleep(t.status) && !activity && !t.status?.roundActive;
  const zz = info('trk-sleep', 'The tracker sleeps by itself after an hour with no phone connected and no round on (not while on USB). Press its button once to wake it: two green flashes.');
  return `<div class="tk-card tk-acts" data-fx-id="acts">
    <button type="button" class="tk-act" data-a="identify"><i class="tk-ic">${ICON.light}</i><span>Flash its lights</span></button>
    ${sleepy ? `<button type="button" class="tk-act" data-a="sleep"><i class="tk-ic">${ICON.moon}</i><span>Sleep</span></button>` : ''}
    <button type="button" class="tk-act" data-a="disconnect"><i class="tk-ic">${ICON.unplug}</i><span>Disconnect</span></button>
    ${canSleep(t.status) ? `<p class="tk-note lead tk-sleep">Sleeps by itself after an hour idle.${zz.btn}</p>${zz.body}` : ''}
  </div>`;
}

function dataLink(t) {
  const c = t.capture;
  const pct = c?.totalKb ? Math.round((c.usedKb / c.totalKb) * 100) : null;
  return `<a class="tk-card tk-link" href="#/capture" data-fx-id="data"><i class="tk-ic lg">${ICON.wave}</i>
    <span class="tk-lt"><b>Training data</b><small>${c ? `${plural(c.swings, 'swing')} on the tracker · ${pct}% full` : 'Practice, range sessions and the tracker\'s storage'}</small></span>${chev}</a>`;
}

export async function trackerView(root) {
  let phone = null, watchId = null, saved = await savedSession().catch(() => null);
  const hasBt = tracker.bluetoothAvailable();
  const st0 = stateText(tracker);
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${trackerStageHtml()}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page tracker-page" data-grp="kit">
      <header class="tk-head">
        <a class="tk-back" href="#/settings">${chev}<span>Backup</span></a>
        <p class="tk-kicker">Shot tracker · Bluetooth</p>
        <h1 class="tk-title">${letters('Tracker')}</h1>
        <p class="tk-sub"><i class="tk-dot ${st0.dot}" id="tkDot"></i><span id="tkState">${esc(st0.text)}</span></p>
      </header>
      <div class="tk-gap" aria-hidden="true"><i data-fx-mark="gap-top"></i><i class="end" data-fx-mark="gap-end"></i></div>
      <div class="tk-body" id="tkBody"></div>
    </section>`;
  const stage = root.querySelector('.fx-stage');
  const scene = stage.querySelector('.scn-kit');
  const page = root.querySelector('.tracker-page');
  const body = root.querySelector('#tkBody');
  document.body.classList.add('fx-body');

  const activity = () => trackerActivity(tracker.capture, saved);
  const shape = (t) => [t.state, t.kind, !!t.status, t.status?.firmware, canSleep(t.status), activity() ?? '', !!t.status?.roundActive, !!t.live?.pos, !!phone, t.error ?? '', !!t.capture].join('|');
  let drawn = null, quietUntil = 0;
  const bodyHtml = (t) => {
    if (t.state !== 'connected') return connectCard(t, hasBt);
    // Just connected: its first reading is a second away.
    if (!t.status) return `<div class="tk-card tk-wait" data-fx-id="wait"><p class="tk-note lead"><i class="tk-ic sm spin">${ICON.sync}</i>Connected. Waiting for its first reading…</p></div>`;
    const rd = readings(t, { phone, activity: activity() });
    return `${gauges(rd)}${positionCard(rd, t, phone)}${firmwareCard(t)}${actionsCard(t, activity())}${dataLink(t)}`;
  };
  const fx = mountBackupFx(root, { page: '.tracker-page', head: '.tk-head', scenes: { kit: KIT_SCENE } });

  // A change of shape redraws; anything else is written in place.
  function draw(t = tracker) {
    const st = stateText(t);
    const s = root.querySelector('#tkState'), d = root.querySelector('#tkDot');
    if (s && s.textContent !== st.text) s.textContent = st.text;
    if (d) d.className = `tk-dot ${st.dot}`;
    paintKit(scene, t);
    const k = shape(t);
    if (k !== drawn) {
      drawn = k;
      fx.before();
      body.innerHTML = bodyHtml(t);
      quietUntil = performance.now() + 1700;   // the numbers count up first
      fx.refresh();
      return;
    }
    if (t.state !== 'connected' || !t.status) return;
    const rd = readings(t, { phone, activity: activity() });
    const counting = performance.now() < quietUntil;
    for (const el of body.querySelectorAll('[data-v]')) {
      if (counting && el.classList.contains('cnt')) continue;
      const v = rd.text[el.dataset.v];
      if (v != null && el.textContent !== v) el.textContent = v;
    }
    for (const a of body.querySelectorAll('[data-arc]')) {
      const len = Number(a.dataset.full);
      const o = off(rd.arc[a.dataset.arc] ?? 0, len);
      if (a.style.strokeDashoffset !== `${o}px` && a.style.strokeDashoffset !== o) a.style.strokeDashoffset = o;
    }
    for (const g of body.querySelectorAll('.tk-g')) {
      const cls = rd.cls[g.dataset.g] ?? '';
      for (const c of ['good', 'warn', 'bad']) g.classList.toggle(c, c === cls);
    }
    for (const dot of body.querySelectorAll('[data-sat]')) dot.classList.toggle('on', Number(dot.dataset.sat) < rd.sats);
    body.querySelector('.dial')?.classList.toggle('fix', rd.fix);
    body.querySelector('.gauge.press')?.classList.toggle('down', rd.down);
    const unit = body.querySelector('.g-btn .tk-gv small');
    if (unit) unit.textContent = rd.text.presses === '1' ? 'press' : 'presses';
  }

  draw();
  trackerOpening(page);
  const offT = tracker.on((t) => draw(t));
  // The session sets the tracker up for a round as it connects: show it.
  const offS = session.on(() => draw());
  // "No update for a few seconds" shows if the readings stop.
  const ticker = setInterval(() => { if (tracker.state === 'connected') draw(); }, 2500);

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    try {
      if (a === 'connect') await tracker.connect('ble');
      else if (a === 'fake') {
        // Put the pretend tracker where the phone is, if it can tell quickly.
        const near = await new Promise((res) => {
          if (!navigator.geolocation) return res(undefined);
          navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }), () => res(undefined), { timeout: 4000, maximumAge: 60000 });
        });
        await tracker.connect('fake', near ? { near } : {});
      } else if (a === 'disconnect') await tracker.disconnect();
      else if (a === 'identify') {
        await tracker.send(OP.identify);
        scene.classList.remove('kit-wink'); void scene.offsetWidth; scene.classList.add('kit-wink');
        setTimeout(() => scene.classList.remove('kit-wink'), 3100);
        toast('Tracker lights flashing');
      } else if (a === 'sleep') {
        await tracker.send(OP.sleep);
        await tracker.disconnect();
        toast('Tracker asleep. Press its button to wake it.');
      } else if (a === 'phone') {
        if (!navigator.geolocation) throw new Error('No location on this browser');
        watchId = navigator.geolocation.watchPosition(
          (p) => { phone = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }; draw(); },
          (err) => toast(`Location: ${err.message}`, 'warn'),
          { enableHighAccuracy: true, maximumAge: 0 });
        toast('Getting the phone\'s position…');
      }
    } catch (err) {
      toast(err.message || String(err), 'warn');
    }
  });

  return {
    destroy() {
      offT(); offS(); clearInterval(ticker);
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}
