// The Backup tab (0.26.0): backing up your rounds, the files for Claude after
// a round, the tracker, your bag, shared courses and the scorecard lookup, and
// Light or Dark, as frosted glass over a scene for each part (backupart.js):
// a card file of your rounds, the tracker under its satellites, your bag,
// your courses linked to the course server, a green at the end of the day.
// Motion in backupfx.js; design in docs/plan/backup-page.md.
import * as db from '../db.js';
import { APP_VERSION, COURSE_SERVER, DEFAULT_BAG } from '../config.js';
import { deriveRound } from '../stats.js';
import { roundEntry } from '../roundlist.js';
import { csvText, claudeFiles, roundsSinceBackup, FILES, fileDay } from '../export.js';
import { exportJson } from '../capturelog.js';
import { realRows } from '../trackerround.js';
import { tracker } from '../transport.js';
import * as share from '../share.js';
import { countText } from '../merge.js';
import { switchTheme, themeId, themePicker, DEFAULT_THEME } from '../theme.js';
import { $, esc, toast, saveFile, saveFiles, pickFile, sheet, info } from '../ui.js';
import { backupStageHtml, BACKUP_SCENES, fileItems, stampFile, setBag, shareState, riseLook } from './backupart.js';
import { paintKit, kitState } from './trackerart.js';
import { mountBackupFx, backupOpening } from '../backupfx.js';
import { letters, plural, whenText, ICON, chev } from './pagebits.js';

export const ALL_CLUBS = ['Dr', '2W', '3W', '4W', '5W', '7W', '2H', '3H', '4H', '5H', '6H', '2i', '3i', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'AW', 'GW', 'SW', 'LW', '50°', '52°', '54°', '56°', '58°', '60°'];
const CLUB_GROUPS = [['Woods', /^(Dr|\d+W)$/], ['Hybrids', /^\d+H$/], ['Irons', /^\d+i$/], ['Wedges', /./]];

const stampDay = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }).toUpperCase();

function groupHead(num, title, tag, key, infoHtml) {
  const i = infoHtml ? info(key, infoHtml) : null;
  return `<header class="grp-hero bk-sec"><div class="grp-hero-in">
    <span class="grp-num">${String(num).padStart(2, '0')}<i class="grp-rule" aria-hidden="true"></i></span>
    <h2 class="grp-title">${letters(title)}${i ? i.btn : ''}</h2><p class="grp-tag">${tag}</p>${i ? i.body : ''}</div></header>`;
}

// What a backup import would do, with Import / Cancel. Where the backup and
// the phone have different copies of a record and neither says which is
// newer (older backups), the player picks. Resolves 'mine' (keep the phone's
// copies), 'theirs' (use the backup's) or null (cancelled).
export function importSheet(plan) {
  const line = (label, items, cls) => (items.length ? `<li class="${cls}"><b>${esc(countText(items))}</b><span>${label}</span></li>` : '');
  const nothing = !plan.added.length && !plan.updated.length && !plan.undated.length;
  return new Promise((resolve) => {
    let answered = false;
    sheet(`<h2>Import backup</h2>
      ${nothing ? '<p class="sheet-msg">Everything in this backup is already on this phone.</p>' : `<ul class="import-plan">
        ${line('New', plan.added, 'new')}
        ${line('Newer in the backup, will replace', plan.updated, 'upd')}
        ${line('Newer on this phone, kept', plan.kept, 'kept')}
        ${line('Already the same', plan.unchanged, 'same')}
      </ul>`}
      ${plan.undated.length ? `<p class="sheet-msg">${esc(countText(plan.undated))} in the backup ${plan.undated.length === 1 ? 'differs' : 'differ'} from this phone's copy, and the backup is too old to say which is newer.</p>` : ''}
      <p class="note">Nothing on this phone is deleted.</p>
      <div class="sheet-row">
        <button class="btn ghost" data-a="no">Cancel</button>
        ${nothing ? '' : plan.undated.length
          ? '<button class="btn ghost" data-a="theirs">Use the backup\'s</button><button class="btn primary" data-a="mine">Keep this phone\'s</button>'
          : '<button class="btn primary" data-a="mine">Import</button>'}
      </div>`, (d, close) => {
      d.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a) return;
        answered = true; resolve(a === 'no' ? null : a); close();
      });
      d.addEventListener('close', () => { if (!answered) resolve(null); });
    });
  });
}

// The backup's state as the card shows it.
export function backupState(rounds, lastBackup) {
  const unsaved = roundsSinceBackup(rounds, lastBackup).length;
  return { total: rounds.length, unsaved, saved: rounds.length - unsaved, safe: rounds.length > 0 && unsaved === 0 && !!lastBackup, last: lastBackup };
}
function ringSvg(frac, safe) {
  const r = 30, c = 2 * Math.PI * r;
  const on = Math.max(0, Math.min(1, frac)) * c;
  return `<svg class="bk-ring${safe ? ' safe' : ''}" viewBox="0 0 76 76" aria-hidden="true">
    <circle class="ring-bg" cx="38" cy="38" r="${r}"/>
    <circle class="ring-arc" cx="38" cy="38" r="${r}" data-c="${c.toFixed(1)}" style="stroke-dasharray:${on.toFixed(1)} ${c.toFixed(1)}"/></svg>`;
}
function safeCard(st, persisted) {
  const head = !st.total
    ? `<span class="bk-big"><b class="cnt">0</b></span><span class="bk-say"><b>No rounds yet</b><small>Your rounds are backed up from here once you've played.</small></span>`
    : st.unsaved
      ? `<span class="bk-big warn">${ringSvg(st.saved / st.total, false)}<b class="cnt">${st.unsaved}</b></span><span class="bk-say"><b>${st.unsaved === 1 ? 'round isn\'t' : 'rounds aren\'t'} in a backup yet</b><small>${st.last ? `Last backup ${esc(whenText(st.last))}` : 'No backup yet'}</small></span>`
      : `<span class="bk-big ok">${ringSvg(1, true)}<i class="bk-tick">${ICON.check}</i></span><span class="bk-say"><b>All ${plural(st.total, 'round')} backed up</b><small>Last backup ${esc(whenText(st.last))}</small></span>`;
  return `<div class="bk-card bk-safe" data-fx-id="safe">
    <div class="bk-state">${head}</div>
    <button type="button" class="bk-go" data-a="export">${ICON.up}<span>Back up now</span></button>
    <div class="bk-two">
      <button type="button" class="bk-btn" data-a="import">${ICON.down}<span>Import a backup</span></button>
      <button type="button" class="bk-btn" data-a="csv">${ICON.table}<span>CSV of every round</span></button>
    </div>
    <p class="bk-note lead"><i class="bk-ic sm">${persisted ? ICON.lock : ICON.home}</i>${persisted ? 'Storage is protected from automatic clearing.' : 'Add this app to your Home Screen so Safari keeps its data.'}</p>
  </div>`;
}
function claudeCard({ rounds, captures, lastSent }) {
  const i = info('bk-claude', 'After a round on the course, send Claude these files in the project chat: the backup (every round, course and setting), the CSV (each hole and shot) and the tracker\'s training data (what it recorded). Pick <b>Save to Files</b> in the share sheet, then attach them; or AirDrop or Mail them. Some browsers save one at a time: the button then steps through them.');
  const n = captures ? 3 : 2;
  return `<div class="bk-card bk-claude" data-fx-id="claude">
    <h3 class="bk-h"><i class="bk-ic">${ICON.claude}</i>For Claude${i.btn}</h3>${i.body}
    <p class="bk-p">After a round on the course: ${captures ? 'the backup, the CSV and the tracker\'s data' : 'the backup and the CSV'} in one go.</p>
    <div class="bk-files">
      <span class="bk-file" data-f="backup"><i class="bk-fi">JSON</i><b>Backup</b><small>${plural(rounds, 'round')}</small><i class="bk-fok">${ICON.check}</i></span>
      <span class="bk-file" data-f="csv"><i class="bk-fi csv">CSV</i><b>Rounds</b><small>Holes and shots</small><i class="bk-fok">${ICON.check}</i></span>
      <span class="bk-file${captures ? '' : ' none'}" data-f="capture"><i class="bk-fi">JSON</i><b>Tracker data</b><small>${captures ? plural(captures, 'record') : 'None on this phone'}</small><i class="bk-fok">${ICON.check}</i></span>
    </div>
    <button type="button" class="bk-go alt" data-a="claude" ${rounds ? '' : 'disabled'}>${ICON.up}<span>Export ${n === 3 ? 'all three' : 'both'}</span></button>
    <p class="bk-note" id="claudeMsg">${lastSent ? `Last exported ${esc(whenText(lastSent))}` : ''}</p>
  </div>`;
}
function trackerLine(t) {
  const k = kitState(t);
  if (!k.on) return t.state === 'connecting' ? 'Connecting…' : t.state === 'lost' ? 'Connection lost' : 'Not connected';
  const fw = t.status?.firmware ? ` · firmware ${t.status.firmware}` : '';
  return `Connected${k.battery != null ? ` · ${k.battery}%` : ''}${fw}`;
}
function bagCard(clubs) {
  const groups = CLUB_GROUPS.map(([name, re], gi) => {
    const list = ALL_CLUBS.filter((c) => re.test(c) && !CLUB_GROUPS.slice(0, gi).some(([, r]) => r.test(c)));
    return `<div class="bag-grp"><h4>${name}</h4><div class="bag-chips">${list.map((c) => `<button type="button" data-club="${esc(c)}" class="${clubs.includes(c) ? 'on' : ''}" aria-pressed="${clubs.includes(c)}">${esc(c)}</button>`).join('')}</div></div>`;
  }).join('');
  return `<div class="bk-card bk-bag" data-fx-id="bag">
    <p class="bag-count"><b class="cnt" id="bagN">${clubs.length}</b><span id="bagSay">${bagSay(clubs.length)}</span></p>
    ${groups}
  </div>`;
}
// The rules allow 14 clubs, the putter included.
const bagSay = (n) => (n + 1 > 14 ? `clubs and the putter · ${n + 1 - 14} over the 14 the rules allow`
  : `club${n === 1 ? '' : 's'} and the putter${n + 1 === 14 ? ' · a full bag' : ''}`);

function shareCard(courses, lastShare, server) {
  const waiting = courses.filter(share.needsShare);
  const i = info('bk-share', 'Update courses sends the greens, tees, pars, stroke indexes, number of holes, tees played, rating and slope of your courses to the course server, so other players get them with <b>From other players</b> on a course. Only courses changed since you last shared go up. Values from a GolfCourseAPI lookup stay on this phone (its terms don\'t allow sharing them) unless you type them in yourself.');
  return `<div class="bk-card bk-share" data-fx-id="share">
    <h3 class="bk-h"><i class="bk-ic">${ICON.share}</i>Shared courses${i.btn}</h3>${i.body}
    <p class="bk-p" id="shareSay">${!server ? 'The course server isn\'t set up yet.' : waiting.length ? `${plural(waiting.length, 'course')} ${waiting.length === 1 ? 'has' : 'have'} changes to share.` : `Everything is shared${lastShare ? ` · last ${esc(whenText(lastShare))}` : ''}.`}</p>
    <button type="button" class="bk-go" data-a="share" ${server ? '' : 'disabled'}>${ICON.up}<span id="shareBtn">${waiting.length ? `Share ${plural(waiting.length, 'course')}` : 'Check for changes'}</span></button>
    <ul class="bk-results" id="shareMsg"></ul>
    <details class="bk-more">
      <summary>Course server</summary>
      <label class="bk-field"><span>Address</span><input id="shareServer" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${esc(COURSE_SERVER || 'https://…')}" value="${esc(server === COURSE_SERVER ? '' : server)}"></label>
      <div class="bk-two"><button type="button" class="bk-btn" data-a="saveserver"><span>Save address</span></button><button type="button" class="bk-btn" data-a="shareall"><span>Send every course</span></button></div>
      <p class="bk-note">Leave the address empty to use the app's own server${COURSE_SERVER ? ` (${esc(COURSE_SERVER)})` : ''}. <i>Send every course</i> sends them all again, changed or not.</p>
    </details>
  </div>`;
}
function gcaCard(key) {
  const i = info('bk-gca', 'Paste your GolfCourseAPI key to look up pars, hole lengths, rating and slope on a course\'s screen (35 free lookups a day). The key stays on this phone and isn\'t included in backups.');
  return `<div class="bk-card bk-gca" data-fx-id="gca">
    <h3 class="bk-h"><i class="bk-ic">${ICON.key}</i>Scorecard lookup${i.btn}</h3>${i.body}
    <p class="bk-p" id="gcaSay">${key ? 'Key saved on this phone.' : 'No key yet: lookups are off.'}</p>
    <div class="bk-keyrow">
      <input id="gcaKey" type="password" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="GolfCourseAPI key" value="${esc(key)}" aria-label="GolfCourseAPI key">
      <button type="button" class="bk-btn sm" data-a="savekey"><span>Save</span></button>
    </div>
  </div>`;
}

export async function backupView(root) {
  const [rounds, courses, settings, captures, persisted] = await Promise.all([
    db.all('rounds'), db.all('courses'),
    Promise.all(['bag', 'lastBackup', 'gcaKey', 'shareServer', 'lastShare', 'theme', 'claudeLastExport'].map((k) => db.getSetting(k, null))),
    db.count('captures').catch(() => 0),
    navigator.storage?.persisted?.().catch?.(() => false),
  ]);
  let [bag, lastBackup, gcaKey, shareServer, lastShare, theme, claudeLast] = settings;
  let clubs = [...(bag ?? DEFAULT_BAG)];
  theme = themeId(theme ?? DEFAULT_THEME);
  const server = (shareServer || COURSE_SERVER || '').replace(/\/+$/, '');
  const byId = new Map(courses.map((c) => [c.id, c]));

  // The card file: the latest rounds with their scores.
  const recent = [...rounds].filter((r) => byId.has(r.courseId)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 18);
  const entries = [];
  for (const r of recent) {
    const c = byId.get(r.courseId);
    try { entries.push(roundEntry(r, c, deriveRound(c, r, await db.shotsForRound(r.id)))); } catch { /* a damaged round: left out of the drawing */ }
  }
  const fileData = () => {
    const st = backupState(rounds, lastBackup);
    return { items: fileItems(entries, lastBackup), total: rounds.length, safe: st.safe, when: lastBackup ? stampDay(lastBackup) : '' };
  };

  const st0 = backupState(rounds, lastBackup);
  const subHtml = (st) => (!st.total ? '<i class="bk-dot"></i><span>Nothing to back up yet</span>'
    : st.unsaved ? `<i class="bk-dot warn"></i><span>${plural(st.unsaved, 'round')} not in a backup</span>`
      : `<i class="bk-dot ok"></i><span>Backed up ${esc(whenText(st.last))}</span>`);
  const backupInfo = info('bk-backup', 'Rounds live only on this phone. Back up after each round and keep the file in Files or iCloud Drive. Importing adds what\'s new and keeps the newer copy of anything already here; nothing is deleted. Bluefy keeps its own copy of your data: back up in one and import in the other to move rounds across.');
  root.innerHTML = `<div class="fx-stage" aria-hidden="true">${backupStageHtml({ file: fileData(), bag: clubs, courses })}</div><div class="fx-cap" aria-hidden="true"></div>
    <section class="page backup-page">
      <div class="bk-grp" data-grp="file">
        <header class="bk-hero">
          <p class="bk-kicker">${plural(rounds.length, 'round')} · ${plural(courses.length, 'course')}</p>
          <h1 class="bk-title">${letters('Backup')}</h1>
          <p class="bk-sub"><span id="bkState">${subHtml(st0)}</span>${backupInfo.btn}</p>${backupInfo.body}
        </header>
        <div class="bk-gap" aria-hidden="true"></div>
        <div id="safeHost">${safeCard(st0, persisted)}</div>
        ${claudeCard({ rounds: rounds.length, captures, lastSent: claudeLast })}
      </div>
      <section class="bk-grp" data-grp="kit">
        ${groupHead(2, 'Tracker', `<span id="kitTag">${esc(trackerLine(tracker))}</span>`)}
        <a class="bk-card bk-link" href="#/tracker" data-fx-id="tracker"><i class="bk-ic lg">${ICON.device}</i><span class="bk-lt"><b>Tracker</b><small id="kitLine">${esc(trackerLine(tracker))}</small></span>${chev}</a>
        <a class="bk-card bk-link" href="#/capture" data-fx-id="capture"><i class="bk-ic lg">${ICON.wave}</i><span class="bk-lt"><b>Training data</b><small>${captures ? `${plural(captures, 'record')} on this phone` : 'Nothing synced yet'}</small></span>${chev}</a>
      </section>
      <section class="bk-grp" data-grp="bag">
        ${groupHead(3, 'Your bag', `<span id="bagTag">${plural(clubs.length, 'club')} and the putter</span>`, 'bk-bag', 'These show when you tag a shot. Tap to add or take out.')}
        ${bagCard(clubs)}
      </section>
      <section class="bk-grp" data-grp="share">
        ${groupHead(4, 'Courses', 'Shared with other players')}
        ${shareCard(courses, lastShare, server)}
        ${gcaCard(gcaKey ?? '')}
      </section>
      <section class="bk-grp" data-grp="look">
        ${groupHead(5, 'Appearance', 'Light or Dark', 'set-theme', 'Light is the original Golf Tracker colours; Dark is dark grey and blue. Course maps and drawings keep their real colours in both.')}
        <div class="bk-card bk-theme" data-fx-id="theme">${themePicker(theme)}
          <p class="bk-about">Golf Tracker ${APP_VERSION} · distances in metres · satellite imagery © Esri</p></div>
      </section>
    </section>`;

  const stage = root.querySelector('.fx-stage');
  const page = root.querySelector('.backup-page');
  document.body.classList.add('fx-body');
  const kitScene = stage.querySelector('.scn-kit');
  const fx = mountBackupFx(root, { scenes: BACKUP_SCENES });
  backupOpening(page);
  paintKit(kitScene, tracker);
  const offTracker = tracker.on((t) => {
    paintKit(kitScene, t);
    const line = trackerLine(t);
    const a = $('#kitLine', root), b = $('#kitTag', root);
    if (a && a.textContent !== line) a.textContent = line;
    if (b && b.textContent !== line) b.textContent = line;
  });

  const showState = () => {
    const st = backupState(rounds, lastBackup);
    $('#bkState', root).innerHTML = subHtml(st);
    fx.before();
    $('#safeHost', root).innerHTML = safeCard(st, persisted);
    fx.refresh();
  };

  // ---- the files for Claude ----
  // Built on the tap; a browser that wants a fresh tap for the share sheet
  // (building took too long) gets a "Save the files" button with them ready.
  let ready = null, oneByOne = null;
  const claudeBtn = () => root.querySelector('[data-a="claude"]');
  const claudeMsg = (t) => { const m = $('#claudeMsg', root); if (m) m.textContent = t; };
  const tickFile = (key, on = true) => root.querySelector(`.bk-file[data-f="${key}"]`)?.classList.toggle('done', on);
  async function buildClaude() {
    const [all, cs, caps] = await Promise.all([db.exportAll(), db.all('courses'), db.all('captures')]);
    const csById = new Map(cs.map((c) => [c.id, c]));
    const items = [];
    for (const round of all.rounds) if (csById.get(round.courseId)) items.push({ round, course: csById.get(round.courseId), shots: all.shots.filter((s) => s.roundId === round.id) });
    const real = realRows(caps);
    return claudeFiles({
      backup: JSON.stringify(all),
      csv: csvText(items),
      capture: real.length ? JSON.stringify(exportJson(real, { appVersion: APP_VERSION })) : null,
    });
  }
  async function claudeDone(files) {
    const now = new Date().toISOString();
    lastBackup = now; claudeLast = now;
    await db.setSetting('lastBackup', now);
    await db.setSetting('claudeLastExport', now);
    if (files.some((f) => f.key === 'capture')) await db.setSetting('captureLastExport', now);
    files.forEach((f) => tickFile(f.key));
    claudeMsg(`Exported ${whenText(now)}. Send ${files.length === 3 ? 'all three' : 'both'} to Claude.`);
    showState();
    stampFile(stage, stampDay(now));
  }
  async function claudeShare(files) {
    const res = await saveFiles(files);
    if (res === 'saved') { ready = null; await claudeDone(files); return; }
    if (res === 'cancelled') { ready = null; claudeMsg('Not exported.'); return; }
    if (res === 'again') { ready = files; claudeBtn().querySelector('span').textContent = 'Save the files'; claudeMsg('Ready. Tap to save them.'); return; }
    // One at a time: a tap for each.
    oneByOne = { files, i: 0 };
    stepOne();
  }
  function stepOne() {
    const s = oneByOne;
    const f = s.files[s.i];
    const name = { backup: 'the backup', csv: 'the CSV', capture: 'the tracker data' }[f.key];
    claudeBtn().querySelector('span').textContent = `Save ${name} (${s.i + 1} of ${s.files.length})`;
    claudeMsg('This browser saves one file at a time.');
  }

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.a;
    if (b.dataset.themePick) {
      if (themeId(b.dataset.themePick) === theme) return;
      for (const c of root.querySelectorAll('[data-theme-pick]')) {
        const on = c === b;
        c.classList.toggle('on', on);
        c.setAttribute('aria-checked', String(on));
      }
      theme = await switchTheme(b.dataset.themePick);
      await db.setSetting('theme', theme);
      riseLook(stage);
    } else if (b.dataset.club) {
      const c = b.dataset.club;
      clubs = clubs.includes(c) ? clubs.filter((x) => x !== c) : ALL_CLUBS.filter((x) => clubs.includes(x) || x === c);
      await db.setSetting('bag', clubs);
      b.classList.toggle('on', clubs.includes(c));
      b.setAttribute('aria-pressed', String(clubs.includes(c)));
      $('#bagN', root).textContent = String(clubs.length);
      $('#bagSay', root).textContent = bagSay(clubs.length);
      $('#bagTag', root).textContent = `${plural(clubs.length, 'club')} and the putter`;
      setBag(stage, clubs);
    } else if (a === 'export') {
      b.disabled = true;
      try {
        const data = await db.exportAll();
        const f = FILES.backup(fileDay());
        if (await saveFile(f.name, JSON.stringify(data), f.type)) {
          lastBackup = new Date().toISOString();
          await db.setSetting('lastBackup', lastBackup);
          showState();
          stampFile(stage, stampDay(lastBackup));
          toast('Backed up');
        }
      } catch (err) { toast(err.message, 'warn'); } finally { const nb = root.querySelector('[data-a="export"]'); if (nb) nb.disabled = false; }
    } else if (a === 'import') {
      const f = await pickFile('application/json,.json');
      if (!f) return;
      try {
        // Check the whole file and say what it would do before saving anything.
        const plan = await db.prepareImport(JSON.parse(await f.text()));
        const choice = await importSheet(plan);
        if (!choice) return;
        const done = await db.applyImport(plan, { undated: choice });
        toast(done.length ? `Imported ${countText(done)}` : 'Nothing new in that backup');
        if (done.length) setTimeout(() => window.dispatchEvent(new HashChangeEvent('hashchange')), 400);
      } catch (err) {
        toast(err instanceof SyntaxError ? 'That file isn\'t valid JSON.' : err.message, 'warn');
      }
    } else if (a === 'csv') {
      const [rs, cs] = await Promise.all([db.all('rounds'), db.all('courses')]);
      const csById = new Map(cs.map((c) => [c.id, c]));
      const items = [];
      for (const round of rs) if (csById.get(round.courseId)) items.push({ round, course: csById.get(round.courseId), shots: await db.shotsForRound(round.id) });
      const f = FILES.csv(fileDay());
      await saveFile(f.name, csvText(items), f.type);
    } else if (a === 'claude') {
      if (oneByOne) {
        const s = oneByOne;
        const f = s.files[s.i];
        if (!(await saveFile(f.name, f.text, f.type))) return;
        tickFile(f.key);
        s.i += 1;
        if (s.i < s.files.length) { stepOne(); return; }
        oneByOne = null;
        claudeBtn().querySelector('span').textContent = `Export ${s.files.length === 3 ? 'all three' : 'both'}`;
        await claudeDone(s.files);
        return;
      }
      if (ready) { const files = ready; ready = null; claudeBtn().querySelector('span').textContent = `Export ${files.length === 3 ? 'all three' : 'both'}`; await claudeShare(files); return; }
      b.disabled = true; b.classList.add('busy');
      root.querySelectorAll('.bk-file').forEach((x) => x.classList.remove('done'));
      claudeMsg('Putting the files together…');
      try { await claudeShare(await buildClaude()); }
      catch (err) { claudeMsg(err.message); toast(err.message, 'warn'); }
      finally { b.disabled = false; b.classList.remove('busy'); }
    } else if (a === 'share' || a === 'shareall') {
      const msg = $('#shareMsg', root), say = $('#shareSay', root);
      const go = root.querySelector('[data-a="share"]');
      go.disabled = true; go.classList.add('busy');
      msg.innerHTML = '';
      shareState(stage, null, 'busy');
      try {
        const results = await share.uploadAll((t, c) => { say.textContent = t; if (c) shareState(stage, c.id, 'up'); }, { all: a === 'shareall' });
        const done = results.filter((x) => x.counts), failed = results.filter((x) => x.error);
        for (const x of done) shareState(stage, x.course.id, 'ok');
        for (const x of failed) shareState(stage, x.course.id, 'fail');
        msg.innerHTML = [
          ...done.map((x) => `<li class="ok"><i>${ICON.check}</i><span><b>${esc(x.course.name)}</b><small>${x.counts.greens}/${x.counts.holes} greens · ${x.counts.tees}/${x.counts.holes} tees · ${x.counts.pars}/${x.counts.holes} pars${x.counts.rating ? ` · rating ${x.counts.rating}` : ''}${x.counts.slope ? ` / ${x.counts.slope}` : ''}</small></span></li>`),
          ...failed.map((x) => `<li class="fail"><i>!</i><span><b>${esc(x.course.name)}</b><small>${esc(x.error)}</small></span></li>`),
        ].join('');
        const same = results.filter((x) => x.same).length;
        say.textContent = done.length || failed.length
          ? `${done.length ? `${plural(done.length, 'course')} shared` : ''}${done.length && failed.length ? ', ' : ''}${failed.length ? `${failed.length} didn't go` : ''}${same ? ` · ${same} unchanged` : ''}.`
          : results.every((x) => x.skipped) ? 'No greens or tees placed on any course yet.' : 'Nothing new to share: every course is up to date.';
        if (done.length) { lastShare = new Date().toISOString(); await db.setSetting('lastShare', lastShare); }
        $('#shareBtn', root).textContent = 'Check for changes';
      } catch (err) {
        say.textContent = err.message;
      } finally { go.disabled = false; go.classList.remove('busy'); shareState(stage, null, 'idle'); }
    } else if (a === 'saveserver') {
      const v = $('#shareServer', root).value.trim().replace(/\/+$/, '');
      if (v && !/^https:\/\//.test(v) && !/^http:\/\/(localhost|127\.)/.test(v)) { toast('The address must start with https://', 'warn'); return; }
      await db.setSetting('shareServer', v);
      toast(v ? 'Course server saved' : 'Using the app\'s own server');
    } else if (a === 'savekey') {
      const v = $('#gcaKey', root).value.trim();
      await db.setSetting('gcaKey', v);
      $('#gcaSay', root).textContent = v ? 'Key saved on this phone.' : 'No key yet: lookups are off.';
      toast(v ? 'Key saved on this phone' : 'Key removed');
    }
  });

  return {
    destroy() {
      offTracker();
      fx.destroy();
      document.body.classList.remove('fx-body');
    },
  };
}
