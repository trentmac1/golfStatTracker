// Games and playing partners on screen (0.37.0): the start sheet's Game and
// Players, the hole screen's scores for the group, and the scorecard's game
// card and rows. The scoring is games.js; design in docs/plan/games.md.
// Classes are gm- (the start sheet, the hole screen) and cg- (the scorecard).
import * as db from '../db.js';
import { esc, sheet } from '../ui.js';
import { FORMATS, formatOf, setupProblem, MAX_PLAYERS, ME, playerId, cellText, toParText } from '../games.js';
import { holeLabel } from '../stats.js';

// A small drawing for each game.
const ICON_PATHS = {
  stroke: '<path d="M5 19.5l3.6-.8L19 8.3 15.7 5 5.3 15.4z"/><path d="M13.6 7.1l3.3 3.3"/>',
  stableford: '<path d="M12 3.6l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.2 6.9 19l1.1-5.6-4.2-3.9 5.7-.7z"/>',
  par: '<path d="M12 4.5v9M7.5 9h9M7 19h10"/>',
  ambrose: '<circle cx="12" cy="7.5" r="3.3" class="gi-fill"/><circle cx="6.5" cy="16" r="3.3"/><circle cx="17.5" cy="16" r="3.3"/>',
  match: '<path d="M6 21V4.5l7 3-7 3"/><path d="M18 21V9.5l-5 2.2 5 2.2"/>',
  skins: '<ellipse cx="12" cy="6.5" rx="7" ry="2.8"/><path d="M5 6.5v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4M5 10.5v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4M5 14.5v3c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-3"/>',
};
export const gameIcon = (id, cls = 'gm-ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[id] ?? ICON_PATHS.stroke}</svg>`;

// Each player's colour, in the order they were added (you first).
const HUES = ['var(--turf)', '#e07a34', '#8b5cd6', '#1f9cb8'];
// A player keeps their colour when someone else is taken off the list.
export const hueOf = (game, id) => {
  const i = game.players.findIndex((p) => p.id === id);
  return HUES[(game.players[i]?.hue ?? Math.max(0, i)) % HUES.length];
};
const freeHue = (players) => [0, 1, 2, 3].find((h) => !players.some((p, i) => (p.hue ?? i) === h)) ?? players.length;
const initial = (p) => (p.id === ME ? 'Y' : (String(p.name).trim()[0] ?? '?').toUpperCase());
export const avatar = (game, p, cls = 'gm-av') => `<i class="${cls}" style="--pc:${hueOf(game, p.id)}" aria-hidden="true">${esc(initial(p))}</i>`;
const nameOf = (p) => (p.id === ME ? 'You' : p.name);
// Handicaps as golfers write them: a plus handicap is "+2".
export const hcpText = (h) => (h == null || h === '' ? '–' : Number(h) < 0 ? `+${-Number(h)}` : String(Number(h)));

// ---------- the start sheet ----------

// What the start sheet keeps while you choose.
export async function gameStart() {
  const last = await db.getSetting('lastGame', null);
  const myHcp = await db.getSetting('myDailyHcp', null);
  const recent = await db.getSetting('recentPlayers', []);
  return {
    format: formatOf(last?.format).id,
    pairs: false,
    players: [{ id: ME, name: 'You', hcp: myHcp }],
    recent: Array.isArray(recent) ? recent : [],
  };
}

// The Game and Players parts of the start sheet.
export function gameSetupHtml(st) {
  const f = formatOf(st.format);
  const problem = setupProblem(st);
  const others = st.players.filter((p) => p.id !== ME);
  const canPair = f.pairs && st.players.length === 4;
  const recent = st.recent.filter((r) => !others.some((p) => p.name.toLowerCase() === r.name.toLowerCase())).slice(0, 6);
  const fresh = st.fresh;
  st.fresh = null; // only the row just added rises in
  const row = (p) => `<li class="gm-pl${p.id === ME ? ' me' : ''}${p.id === fresh ? ' new' : ''}">
      ${avatar(st, p)}
      <button type="button" class="gm-pl-edit" data-g="edit" data-p="${p.id}"><b>${esc(nameOf(p))}</b><small>${p.id === ME && (p.hcp == null || p.hcp === '') ? 'Set your daily handicap' : `Handicap ${hcpText(p.hcp)}`}</small></button>
      ${p.id === ME ? '' : `<button type="button" class="gm-x" data-g="remove" data-p="${p.id}" aria-label="Remove ${esc(p.name)}">×</button>`}
    </li>`;
  // Match play with four is always two pairs; the others choose.
  const pairsHtml = canPair ? `
    ${st.format === 'match' ? '' : `<p class="sheet-label">${st.format === 'ambrose' ? 'Teams' : 'Sides'}</p>
    <div class="seg gm-pairs">${[[false, st.format === 'ambrose' ? 'One team of four' : 'Each for themselves'], [true, 'Two pairs']]
      .map(([v, t]) => `<button type="button" data-g="pairs" data-v="${v}" class="${!!st.pairs === v ? 'on' : ''}">${t}</button>`).join('')}</div>`}
    ${st.pairs ? `<div class="gm-vs">
      <span><span class="gm-vs-avs">${st.players.slice(0, 2).map((p) => avatar(st, p)).join('')}</span><b>${esc(nameOf(st.players[0]))} &amp; ${esc(nameOf(st.players[1]))}</b></span>
      <i>vs</i>
      <span><span class="gm-vs-avs">${st.players.slice(2).map((p) => avatar(st, p)).join('')}</span><b>${esc(st.players[2].name)} &amp; ${esc(st.players[3].name)}</b></span>
      <button type="button" class="gm-swap" data-g="swap">Change partner</button>
    </div>` : ''}` : '';
  return `
    <p class="sheet-label">Game</p>
    <div class="gm-fmts" role="radiogroup" aria-label="Game">
      ${FORMATS.map((x) => `<button type="button" role="radio" aria-checked="${x.id === f.id}" class="gm-fmt${x.id === f.id ? ' on' : ''}" data-g="format" data-v="${x.id}">${gameIcon(x.id)}<b>${x.name}</b></button>`).join('')}
    </div>
    <p class="gm-line">${esc(f.line)}${f.id === 'stroke' ? ' Your own score is always kept too.' : ' Kept apart from your own score.'}</p>
    <p class="sheet-label">Players <small>${st.players.length} of ${MAX_PLAYERS}</small></p>
    <ul class="gm-pls">${st.players.map(row).join('')}</ul>
    ${st.players.length < MAX_PLAYERS ? `<div class="gm-adds">
      ${recent.map((r) => { const i = st.recent.indexOf(r); return `<span class="gm-rc"><button type="button" class="gm-recent" data-g="recent" data-i="${i}"><span>+</span>${esc(r.name)} <small>${hcpText(r.hcp)}</small></button><button type="button" class="gm-forget" data-g="forget" data-i="${i}" aria-label="Take ${esc(r.name)} off this list">×</button></span>`; }).join('')}
      <button type="button" class="gm-add" data-g="add"><span>+</span>Add player</button>
    </div>` : ''}
    ${pairsHtml}
    ${problem ? `<p class="note warn-note gm-warn">${esc(problem)}</p>` : ''}`;
}

// A tap in the Game and Players parts. Returns true when it was one of
// theirs (the sheet redraws).
export async function gameSetupClick(b, st) {
  const g = b.dataset.g;
  if (!g) return false;
  if (g === 'format') {
    st.format = b.dataset.v;
    if (!formatOf(st.format).pairs) st.pairs = false;
    if (st.format === 'match' && st.players.length === 4) st.pairs = true;
  } else if (g === 'pairs') st.pairs = b.dataset.v === 'true';
  else if (g === 'swap') {
    // Your partner moves round the other three in turn.
    const [mine, ...rest] = st.players;
    st.players = [mine, rest[1], rest[2], rest[0]];
  } else if (g === 'remove') {
    st.players = st.players.filter((p) => p.id !== b.dataset.p);
    if (st.players.length !== 4) st.pairs = false;
  } else if (g === 'recent') {
    const r = st.recent[Number(b.dataset.i)];
    if (r && st.players.length < MAX_PLAYERS) { st.fresh = playerId(); st.players.push({ id: st.fresh, name: r.name, hcp: r.hcp, hue: freeHue(st.players) }); }
    autoPairs(st);
  } else if (g === 'forget') {
    // Off the list of people you've played with, for good (until you add them again).
    st.recent = st.recent.filter((_, i) => i !== Number(b.dataset.i));
    await db.setSetting('recentPlayers', st.recent);
  } else if (g === 'add' || g === 'edit') {
    const p = g === 'edit' ? st.players.find((x) => x.id === b.dataset.p) : null;
    const got = await playerSheet(p);
    if (!got) return true;
    if (p) Object.assign(p, got);
    else if (st.players.length < MAX_PLAYERS) { st.fresh = playerId(); st.players.push({ id: st.fresh, ...got, hue: freeHue(st.players) }); }
    autoPairs(st);
  } else return false;
  return true;
}
const autoPairs = (st) => { if (st.format === 'match' && st.players.length === 4) st.pairs = true; };

// Remember the game, your handicap and the people you play with.
export async function saveGameChoice(st) {
  await db.setSetting('lastGame', { format: st.format });
  const me = st.players.find((p) => p.id === ME);
  if (me?.hcp != null && me.hcp !== '') await db.setSetting('myDailyHcp', Number(me.hcp));
  const others = st.players.filter((p) => p.id !== ME).map((p) => ({ name: p.name, hcp: p.hcp }));
  const keep = [...others, ...st.recent.filter((r) => !others.some((o) => o.name.toLowerCase() === r.name.toLowerCase()))].slice(0, 12);
  await db.setSetting('recentPlayers', keep);
}

// A player's name and daily handicap (yours: only the handicap).
function playerSheet(p) {
  const me = p?.id === ME;
  let hcp = p?.hcp == null || p.hcp === '' ? 18 : Number(p.hcp);
  return new Promise((resolve) => {
    let done = false;
    sheet(`
      <h3 class="sheet-title">${me ? 'Your handicap' : p ? esc(p.name) : 'Add a player'}</h3>
      ${me ? '' : `<label class="field gm-name">Name<input id="gmName" autocomplete="off" autocapitalize="words" enterkeyhint="done" maxlength="18" value="${esc(p?.name ?? '')}" placeholder="Name"></label>`}
      <p class="sheet-label">Daily handicap</p>
      <div class="big-stepper gm-hcp"><button type="button" data-s="-1" aria-label="One less">−</button><input id="gmHcp" class="gm-hcp-in" inputmode="numeric" enterkeyhint="done" aria-label="Daily handicap" value="${hcpText(hcp)}"><button type="button" data-s="1" aria-label="One more">+</button></div>
      <p class="sheet-note">The handicap for the tees you're playing today, from the club. A 9-hole round uses half.</p>
      <div class="sheet-row"><button class="btn ghost" data-s="cancel">Cancel</button><button class="btn primary" data-s="ok">${me || p ? 'Done' : 'Add'}</button></div>`,
    (el, close) => {
      el.classList.add('fx-sheet');
      const name = el.querySelector('#gmName');
      if (name && !p) setTimeout(() => name.focus(), 350);
      const ok = () => {
        const n = name ? name.value.trim() : 'You';
        if (!n) { name.focus(); name.classList.add('gm-need'); return; }
        done = true;
        resolve({ ...(me ? {} : { name: n }), hcp });
        close();
      };
      name?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } });
      el.addEventListener('click', (e) => {
        const s = e.target.closest('[data-s]')?.dataset.s;
        if (!s) return;
        if (s === 'cancel') { close(); return; }
        if (s === 'ok') { ok(); return; }
        hcp = Math.max(-10, Math.min(54, hcp + Number(s)));
        el.querySelector('#gmHcp').value = hcpText(hcp);
      });
      // Typed in: "6", or "+2" for a plus handicap.
      const box = el.querySelector('#gmHcp');
      box.addEventListener('focus', () => box.select());
      box.addEventListener('input', () => {
        const t = box.value.trim();
        const v = Number(t.replace(/^\+/, ''));
        if (t && Number.isFinite(v)) hcp = Math.max(-10, Math.min(54, Math.round(t.startsWith('+') ? -v : v)));
      });
      box.addEventListener('blur', () => { box.value = hcpText(hcp); });
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); box.blur(); } });
      el.addEventListener('close', () => { if (!done) resolve(null); });
    });
  });
}

// One line for a game, as the start sheet's summary and lists show it.
export function gameSummary(game) {
  const f = formatOf(game.format);
  const n = game.players.length;
  return `${f.long}${game.pairs ? ', pairs' : ''}${n > 1 ? ` · ${n} players` : ''}`;
}

// ---------- the hole screen ----------

// The group's scores on this hole: your score from your card, the others'
// with a stepper; Ambrose, each team's score. g: scoreGame()'s result.
export function holeGameHtml(game, g, n) {
  const h = g.holes.find((x) => x.n === n);
  if (!h) return '';
  const dots = (r) => (r > 0 ? `<span class="gm-dots" aria-label="${r} stroke${r === 1 ? '' : 's'}">${'<i></i>'.repeat(Math.min(r, 4))}</span>` : r < 0 ? '<span class="gm-dots plus" aria-label="Gives one back"><i></i></span>' : '');
  const val = (x) => {
    if (game.format === 'stableford') return x.pts == null ? '' : `<em class="gm-val${x.pts >= 3 ? ' hi' : x.pts === 0 ? ' lo' : ''}">${x.pts} ${x.pts === 1 ? 'pt' : 'pts'}</em>`;
    if (game.format === 'par') return x.res == null ? '' : `<em class="gm-val${x.res > 0 ? ' hi' : x.res < 0 ? ' lo' : ''}">${x.res > 0 ? 'Win' : x.res < 0 ? 'Loss' : 'Half'}</em>`;
    if (game.format === 'stroke' || game.format === 'match' || game.format === 'skins') return x.net == null ? (x.gross === 0 ? '<em class="gm-val lo">Picked up</em>' : '') : `<em class="gm-val">Net ${x.net}</em>`;
    return '';
  };
  const stepper = (key, v, label) => `<div class="gm-step" role="group" aria-label="${esc(label)}">
      <button type="button" data-a="gdec" data-k="${key}" aria-label="One less">−</button>
      <b class="gm-num${v == null ? ' none' : ''}">${v == null ? '–' : v === 0 ? 'P' : v}</b>
      <button type="button" data-a="ginc" data-k="${key}" aria-label="One more">+</button></div>`;
  let rows;
  if (game.format === 'ambrose') {
    rows = g.teams.map((t) => {
      const v = game.team?.[n]?.[t.id] ?? null;
      const b = g.board.find((r) => r.id === t.id);
      return `<li class="gm-row team">
        <span class="gm-avs">${t.members.map((id) => avatar(game, game.players.find((p) => p.id === id))).join('')}</span>
        <span class="gm-who"><b>${esc(t.name)}</b><small>${b?.thru ? `${b.shown} thru ${b.thru}` : `Team handicap ${g.ambrose[t.id]}`}</small></span>
        ${stepper(`t:${t.id}`, v == null ? null : Number(v), `${t.name} score`)}
      </li>`;
    }).join('');
  } else {
    rows = game.players.map((p) => {
      const x = h.players[p.id];
      const mine = p.id === ME;
      return `<li class="gm-row${mine ? ' me' : ''}">
        ${avatar(game, p)}
        <span class="gm-who"><b>${esc(nameOf(p))}</b>${dots(x.recv)}${val(x)}</span>
        ${mine ? `<span class="gm-mine"><b class="gm-num${x.gross == null ? ' none' : ''}">${x.gross ?? '–'}</b><small>your card</small></span>` : stepper(`p:${p.id}`, x.gross, `${p.name} score`)}
      </li>`;
    }).join('');
  }
  // What the hole did to the game.
  let result = '';
  if (game.format === 'match' && h.win) {
    const who = h.win === 'half' ? 'Hole halved' : `${esc(g.teams.find((t) => t.id === h.win).name)} won the hole`;
    result = `<p class="gm-res ${h.win === 'A' ? 'good' : h.win === 'B' ? 'bad' : ''}">${who}</p>`;
  } else if (game.format === 'skins' && game.players.every((p) => h.players[p.id].gross != null)) {
    result = h.win ? `<p class="gm-res${h.win === ME ? ' good' : ''}">${esc(nameOf(game.players.find((p) => p.id === h.win)))} won ${h.skins === 1 ? 'the skin' : `${h.skins} skins`}</p>`
      : `<p class="gm-res">Tied: ${h.carry === 1 ? 'the skin carries' : `${h.carry} skins carry`} on</p>`;
  } else if (game.format === 'skins') {
    const at = (g.holes.slice(0, g.holes.indexOf(h)).reverse().find((x) => x.win || x.carry != null)?.carry ?? 0) + 1;
    result = `<p class="gm-res">Worth ${at === 1 ? 'one skin' : `${at} skins`}</p>`;
  }
  const head = game.format === 'match' ? `<b class="gm-state s-${g.match.state}">${esc(g.match.long)}</b>` : `<b class="gm-state">${esc(g.headline)}</b>`;
  return `<div class="gm-hole">
    <div class="gm-top">${gameIcon(game.format)}<span>${esc(formatOf(game.format).long)}${game.pairs ? ' · pairs' : ''}</span>${head}</div>
    <ul class="gm-rows">${rows}</ul>
    ${result}
    ${g.missingSi ? '<p class="gm-foot">Some holes have no stroke index, so handicap strokes go on them last. Add them in Courses.</p>' : ''}
  </div>`;
}

// A tap on a stepper: the new score (null clears it; 0 is picked up).
export function stepScore(v, par, delta) {
  if (v == null) return delta > 0 ? par : par - 1;
  const next = v + delta;
  if (next < 0) return null;
  return Math.min(15, next);
}

// ---------- the scorecard ----------

// The game card: the standings, or the match as it stands.
export function cardGameHtml(game, g) {
  const f = formatOf(game.format);
  let body;
  if (game.format === 'match') {
    const [A, B] = g.teams;
    const m = g.match;
    const strip = g.holes.map((h) => `<i class="cg-m ${h.win === 'A' ? 'a' : h.win === 'B' ? 'b' : h.win === 'half' ? 'h' : ''}" title="Hole ${holeLabel(h.n)}"></i>`).join('');
    body = `<div class="cg-match s-${m.state}">
        <div class="cg-side a">${A.members.map((id) => avatar(game, game.players.find((p) => p.id === id), 'cg-av')).join('')}<b>${esc(A.name)}</b></div>
        <div class="cg-score"><b class="cnt-free">${esc(m.final ? (m.score ?? 'Halved') : m.short)}</b><small>${esc(m.final ? (m.state === 'won' ? 'You won' : m.state === 'lost' ? 'You lost' : 'All square') : g.thru ? `thru ${g.thru}` : 'Not started')}</small></div>
        <div class="cg-side b">${B.members.map((id) => avatar(game, game.players.find((p) => p.id === id), 'cg-av')).join('')}<b>${esc(B.name)}</b></div>
      </div>
      <div class="cg-strip" aria-hidden="true">${strip}</div>`;
  } else {
    const best = Math.max(1, ...g.board.map((r) => Math.abs(Number(r.key) || 0)).filter(Number.isFinite));
    const rows = g.board.map((r) => {
      const width = game.format === 'stableford' || game.format === 'skins' ? Math.max(4, (100 * (Number(r.key) || 0)) / best) : null;
      return `<li class="cg-row${r.mine ? ' mine' : ''}${r.lead && g.board.length > 1 ? ' lead' : ''}">
        <span class="cg-pos">${g.board.length > 1 ? r.place : ''}</span>
        <span class="cg-avs">${r.members.map((id) => avatar(game, game.players.find((p) => p.id === id), 'cg-av')).join('')}</span>
        <span class="cg-who"><b>${esc(r.name)}</b><small>${r.sub ? esc(r.sub) : r.thru ? (r.thru === g.holes.length ? 'Finished' : `Thru ${r.thru}`) : 'Not started'}</small>
          ${width != null ? `<i class="cg-bar" style="--w:${width.toFixed(1)}%"></i>` : ''}</span>
        <b class="cg-tot">${esc(r.shown)}${r.unit ? `<small>${r.unit}</small>` : ''}</b>
      </li>`;
    }).join('');
    body = `<ol class="cg-board">${rows}</ol>`;
  }
  const hc = game.format === 'ambrose'
    ? `Team handicap ${g.teams.map((t) => `${g.teams.length > 1 ? `${esc(t.name)} ` : ''}${g.ambrose[t.id]}`).join(' · ')}.`
    : `Handicaps ${game.players.map((p) => `${esc(nameOf(p))} ${hcpText(p.hcp)}`).join(' · ')}.`;
  return `<div class="cd-game" data-fx-id="game">
      <div class="cg-head">${gameIcon(game.format, 'cg-ic')}<div><h2 class="cd-cap cg-cap">${esc(f.long)}${game.pairs ? ' · pairs' : ''}</h2>
        <p class="cg-headline">${esc(game.format === 'match' ? g.match.long : g.headline)}</p></div></div>
      ${body}
      <p class="cg-note">${hc}${game.format === 'skins' && g.carry ? ` ${g.carry === 1 ? 'One skin' : `${g.carry} skins`} still to win.` : ''}${g.missingSi ? ' Some holes have no stroke index.' : ''}</p>
    </div>`;
}

// Rows for the scorecard's table: hs is the nine's holes (deriveHole
// output), g the game. Each other player's scores (small: their points or
// result), your points, or the match and the skins hole by hole.
export function cardGameRows(game, g, hs) {
  const at = new Map(g.holes.map((h) => [h.n, h]));
  const sum = (f) => hs.reduce((a, d) => a + (f(at.get(d.hole)) ?? 0), 0);
  const rows = [];
  const label = (p) => `<th class="cg-th">${avatar(game, p, 'cg-dot')}${esc(nameOf(p).slice(0, 6))}</th>`;
  if (game.format === 'ambrose') {
    for (const t of g.teams) {
      const name = g.teams.length > 1 ? t.name.split(' & ').map((x) => x.slice(0, 1)).join('&') : 'Team';
      rows.push(`<tr class="cg-r"><th class="cg-th">${esc(name)}</th>${hs.map((d) => { const v = at.get(d.hole)?.sides[t.id]; return `<td>${v == null ? '' : `<span class="cg-v ${toParCls(v - d.par)}">${v}</span>`}</td>`; }).join('')}<td class="tot cg-t">${sum((h) => h?.sides[t.id]) || ''}</td></tr>`);
    }
    return rows.join('');
  }
  const points = game.format === 'stableford' || game.format === 'par';
  for (const p of game.players) {
    if (p.id === ME && !points) continue; // your strokes are the Score row
    const cells = hs.map((d) => {
      const x = at.get(d.hole)?.players[p.id];
      if (!x || x.gross == null) return '<td></td>';
      const small = points ? cellText(game.format, game.format === 'par' ? x.res : x.pts) : '';
      if (p.id === ME) return `<td><span class="cg-pts">${small}</span></td>`;
      return `<td><span class="cg-v ${x.gross ? toParCls(x.gross - d.par) : ''}">${x.gross === 0 ? 'P' : x.gross}</span>${small !== '' ? `<sub class="cg-sub">${small}</sub>` : ''}</td>`;
    }).join('');
    const total = p.id === ME || points
      ? (game.format === 'stableford' ? sum((h) => h?.players[p.id].pts) : game.format === 'par' ? parTot(sum((h) => h?.players[p.id].res)) : '')
      : sum((h) => h?.players[p.id].gross) || '';
    const own = p.id === ME ? '' : `${sum((h) => h?.players[p.id].gross) || ''}`;
    rows.push(`<tr class="cg-r${p.id === ME ? ' cg-me' : ''}">${p.id === ME ? `<th class="cg-th">${game.format === 'par' ? 'Par' : 'Pts'}</th>` : label(p)}${cells}<td class="tot cg-t">${points && p.id !== ME ? `${own}<sub class="cg-sub">${total}</sub>` : total}</td></tr>`);
  }
  if (game.format === 'match') {
    rows.push(`<tr class="cg-r cg-mrow"><th class="cg-th">Match</th>${hs.map((d) => { const h = at.get(d.hole); return `<td>${h?.status == null ? '' : `<span class="cg-up ${h.status > 0 ? 'a' : h.status < 0 ? 'b' : ''}">${h.status === 0 ? 'AS' : Math.abs(h.status)}</span>`}</td>`; }).join('')}<td></td></tr>`);
  }
  if (game.format === 'skins') {
    rows.push(`<tr class="cg-r"><th class="cg-th">Skin</th>${hs.map((d) => { const h = at.get(d.hole); return `<td>${h?.win ? `${avatar(game, game.players.find((p) => p.id === h.win), 'cg-dot')}${h.skins > 1 ? `<sub class="cg-sub">${h.skins}</sub>` : ''}` : h?.carry ? '<span class="cg-carry">→</span>' : ''}</td>`; }).join('')}<td></td></tr>`);
  }
  return rows.join('');
}
const toParCls = (v) => (v < 0 ? 'u' : v > 0 ? 'o' : '');
const parTot = (v) => (v === 0 ? 'Sq' : v > 0 ? `+${v}` : `−${-v}`);
export { toParText };
