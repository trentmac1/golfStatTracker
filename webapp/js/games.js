// Games and playing partners (0.37.0): a round's game (Stableford, Par,
// Ambrose, match play, skins or stroke play) and the other players in the
// group, scored apart from the round's own score. Your own score stays what
// it always was (your shots, putts and penalties); the game reads it, and the
// others' scores are typed in on the hole screen. Pure functions, no DOM:
// views/hole.js, views/card.js and views/gamesheet.js draw them.
//
// round.game = {
//   format: 'stroke' | 'stableford' | 'par' | 'ambrose' | 'match' | 'skins',
//   pairs: false,          // four players as two pairs (better ball, four-ball
//                          // match, 2-person Ambrose): you and players[1]
//                          // against players[2] and players[3]
//   players: [{ id: 'me', name, hcp }, { id, name, hcp }, ...],  // up to 4
//   scores: { [hole]: { [playerId]: strokes } },  // the others' (0: picked up)
//   team:   { [hole]: { [teamId]: strokes } },    // Ambrose: each team's score
// }
//
// hcp is the player's daily handicap for 18 holes (what the club gives you
// on the day; Golf Australia's daily handicap already has its allowance in
// it). A 9-hole round uses half of it. The allowances on top are the World
// Handicap System's (Appendix C): 85% in four-ball stroke play and
// Stableford, 90% in four-ball match play off the lowest, the full
// difference in singles match play; Ambrose teams get the combined handicaps
// over twice the number of players (Golf Australia's formula).
import { strokesOnHole } from './handicap.js';
import { holeFor } from './stats.js';

export const ME = 'me';
export const MAX_PLAYERS = 4;

export const FORMATS = [
  { id: 'stroke', name: 'Stroke', long: 'Stroke play', line: 'Every shot counts. Net scores after handicap.', pairs: true, min: 1 },
  { id: 'stableford', name: 'Stableford', long: 'Stableford', line: 'Points on each hole against your handicap.', pairs: true, min: 1 },
  { id: 'par', name: 'Par', long: 'Par', line: 'Win, halve or lose each hole against par.', pairs: true, min: 1 },
  { id: 'ambrose', name: 'Ambrose', long: 'Ambrose', line: 'Play the best shot each time. One team score.', pairs: true, min: 2 },
  { id: 'match', name: 'Match play', long: 'Match play', line: 'Hole by hole against your opponent.', pairs: true, min: 2 },
  { id: 'skins', name: 'Skins', long: 'Skins', line: 'Win a hole outright to take its skins. Ties carry on.', pairs: false, min: 2 },
];
export const formatOf = (id) => FORMATS.find((f) => f.id === id) ?? FORMATS[0];

// Whether a round has anything to show: a game other than plain stroke play,
// or someone else in the group.
export const hasGame = (round) => !!round?.game && (round.game.format !== 'stroke' || (round.game.players?.length ?? 0) > 1);

// The setup is playable: enough players for the game, pairs only with four.
export function setupProblem(game) {
  const f = formatOf(game.format);
  const n = game.players.length;
  if (game.pairs && n !== 4) return 'Pairs need four players.';
  if (game.format === 'match' && !game.pairs && n !== 2) return n < 2 ? 'Add your opponent for match play.' : 'Match play is one against one, or four players in pairs.';
  if (n < f.min) return `Add ${f.min - n === 1 ? 'a player' : `${f.min - n} players`} for ${f.long}.`;
  return null;
}

// The teams (sides) in the game. Individual games: each player alone.
export function teamsOf(game) {
  const ps = game.players;
  if (game.pairs && ps.length === 4) {
    return [{ id: 'A', members: [ps[0].id, ps[1].id] }, { id: 'B', members: [ps[2].id, ps[3].id] }];
  }
  if (game.format === 'ambrose') return [{ id: 'A', members: ps.map((p) => p.id) }];
  if (game.format === 'match') return ps.slice(0, 2).map((p, i) => ({ id: i ? 'B' : 'A', members: [p.id] }));
  return ps.map((p) => ({ id: p.id, members: [p.id] }));
}

// A team's name: "You", "Sam", "You & Sam", "Alex & Jo".
export function teamName(game, team, you = 'You') {
  const name = (id) => (id === ME ? you : game.players.find((p) => p.id === id)?.name ?? '?');
  const names = team.members.map(name);
  if (game.format === 'ambrose' && !game.pairs) return team.members.includes(ME) ? 'Your team' : names.join(' & ');
  return names.join(' & ');
}

const round1 = (x) => Math.round(x * 10) / 10;

// Each player's handicap for this round's holes, with the game's allowance.
// Match play is off the lowest, so the best player gets none.
export function playingHandicaps(game, holes) {
  const scale = holes / 18;
  const base = Object.fromEntries(game.players.map((p) => [p.id, (Number(p.hcp) || 0) * scale]));
  const out = {};
  if (game.format === 'match') {
    const pct = game.pairs ? 0.9 : 1;
    const ph = Object.fromEntries(Object.entries(base).map(([id, h]) => [id, Math.round(h * pct)]));
    const low = Math.min(...Object.values(ph));
    for (const [id, h] of Object.entries(ph)) out[id] = h - low;
    return out;
  }
  const pct = game.pairs && (game.format === 'stroke' || game.format === 'stableford' || game.format === 'par') ? 0.85 : 1;
  for (const [id, h] of Object.entries(base)) out[id] = Math.round(h * pct);
  return out;
}

// Ambrose: a team's handicap is its players' handicaps added up over twice
// the number of players, to one decimal place.
export function ambroseHandicap(game, team, holes) {
  const scale = holes / 18;
  const sum = team.members.reduce((a, id) => a + (Number(game.players.find((p) => p.id === id)?.hcp) || 0), 0);
  return round1((sum * scale) / (2 * team.members.length));
}

// Each hole's place in the order of difficulty among the holes played (1 is
// hardest): the stroke indexes ranked, so a 9-hole round's nine come out 1–9.
// Holes with no stroke index go last, in the order played.
export function holeRanks(course, order) {
  const list = order.map((n, i) => ({ n, i, si: Number(holeFor(course, n)?.si) || null }));
  const ranked = [...list].sort((a, b) => (a.si == null) - (b.si == null) || (a.si ?? 0) - (b.si ?? 0) || a.i - b.i);
  const out = {};
  ranked.forEach((x, k) => { out[x.n] = k + 1; });
  return { rank: out, missing: list.filter((x) => x.si == null).length };
}

// Strokes each player gets on each hole: { [hole]: { [id]: n } }.
export function strokesReceived(game, course, order) {
  const ph = playingHandicaps(game, order.length);
  const { rank } = holeRanks(course, order);
  const out = {};
  for (const n of order) {
    out[n] = {};
    for (const p of game.players) out[n][p.id] = strokesOnHole(ph[p.id], rank[n], order.length);
  }
  return out;
}

// Stableford points for a score (null: not played; 0: picked up).
export const stablefordPoints = (gross, par, recv) => (gross == null ? null : gross === 0 ? 0 : Math.max(0, par + recv - gross + 2));
// Par: 1 a win, 0 a half, -1 a loss against the hole's par after strokes.
export const parResult = (gross, par, recv) => (gross == null ? null : gross === 0 ? -1 : Math.sign(par + recv - gross));

// A player's gross on a hole: yours from your own card, the others' typed in.
export function grossOf(game, n, id, mine) {
  if (id === ME) return mine[n] ?? null;
  const v = game.scores?.[n]?.[id];
  return v == null ? null : Number(v);
}

// Everything the screens show about the game, worked out from scratch.
// course, order (the round's holes in play order), mine: { [hole]: your
// score or null }. Returns:
//   format, teams [{ id, members, name }], recv, holes [{ n, par, rank,
//   players: { id: { gross, recv, net, pts, res } }, sides: { teamId: value },
//   win (match: 'A' | 'B' | 'half'; skins: player id), skins, carry, status }],
//   board [{ id, name, members, total, thru, shown, sub, lead }] best first,
//   headline, short (for the hole screen's header), done
export function scoreGame(game, course, order, mine, { you = 'You' } = {}) {
  const f = formatOf(game.format);
  const teams = teamsOf(game).map((t) => ({ ...t, name: teamName(game, t, you) }));
  const recv = strokesReceived(game, course, order);
  const { rank, missing } = holeRanks(course, order);
  const holes = [];
  let carry = 0;
  let up = 0;            // match: holes up for side A (yours)
  let decidedAt = null;  // match: closed out with holes to spare
  const tot = Object.fromEntries(teams.map((t) => [t.id, { total: 0, gross: 0, thru: 0, skins: 0, pickedUp: false }]));
  const amb = game.format === 'ambrose' ? Object.fromEntries(teams.map((t) => [t.id, ambroseHandicap(game, t, order.length)])) : null;

  order.forEach((n, i) => {
    const par = holeFor(course, n)?.par ?? 4;
    const players = {};
    for (const p of game.players) {
      const gross = grossOf(game, n, p.id, mine);
      const r = recv[n][p.id];
      players[p.id] = { gross, recv: r, net: gross ? gross - r : null,
        pts: stablefordPoints(gross, par, r), res: parResult(gross, par, r) };
    }
    const h = { n, par, rank: rank[n], players, sides: {}, win: null, skins: 0, status: null };
    // Each side's value on the hole.
    for (const t of teams) {
      const ms = t.members.map((id) => players[id]);
      let v = null;
      if (game.format === 'ambrose') {
        const g = game.team?.[n]?.[t.id];
        v = g == null ? null : Number(g);
      } else if (game.format === 'stableford') {
        const pts = ms.map((x) => x.pts).filter((x) => x != null);
        v = pts.length === ms.length ? Math.max(...pts) : null;
      } else if (game.format === 'par') {
        const rs = ms.map((x) => x.res).filter((x) => x != null);
        v = rs.length === ms.length ? Math.max(...rs) : null;
      } else {
        // stroke, match, skins: the better net score (picked up counts as no score)
        const nets = ms.map((x) => (x.gross === 0 ? Infinity : x.net));
        v = nets.every((x) => x != null) ? Math.min(...nets) : null;
      }
      h.sides[t.id] = v;
    }
    const all = teams.every((t) => h.sides[t.id] != null);
    if (game.format === 'match' && all && decidedAt == null) {
      const a = h.sides.A, b = h.sides.B;
      h.win = a < b ? 'A' : b < a ? 'B' : 'half';
      up += h.win === 'A' ? 1 : h.win === 'B' ? -1 : 0;
      const left = order.length - i - 1;
      if (Math.abs(up) > left) decidedAt = i;
      h.status = up;
    }
    if (game.format === 'skins' && all) {
      carry += 1;
      const best = Math.min(...teams.map((t) => h.sides[t.id]));
      const winners = teams.filter((t) => h.sides[t.id] === best);
      if (winners.length === 1 && best !== Infinity) {
        h.win = winners[0].id; h.skins = carry; tot[h.win].skins += carry; carry = 0;
      }
      h.carry = carry;
    }
    for (const t of teams) {
      const v = h.sides[t.id];
      if (v == null) continue;
      const T = tot[t.id];
      T.thru += 1;
      if (game.format === 'stableford' || game.format === 'par') T.total += v;
      else if (game.format === 'ambrose') { T.gross += v; T.total += v - par; }
      else if (game.format === 'stroke') {
        if (v === Infinity) T.pickedUp = true; else { T.total += v - par; T.gross += t.members.length === 1 ? players[t.members[0]].gross : 0; }
      }
    }
    holes.push(h);
  });

  // The leaderboard, best first.
  const better = { stableford: 1, par: 1, skins: 1 }[game.format] ? -1 : 1;
  let board = teams.map((t) => {
    const T = tot[t.id];
    const row = { id: t.id, name: t.name, members: t.members, thru: T.thru, total: T.total, mine: t.members.includes(ME) };
    if (game.format === 'stableford') { row.shown = String(T.total); row.unit = T.total === 1 ? 'pt' : 'pts'; row.key = T.total; }
    else if (game.format === 'par') { row.shown = T.total === 0 ? 'Sq' : T.total > 0 ? `+${T.total}` : `−${-T.total}`; row.key = T.total; }
    else if (game.format === 'skins') { row.shown = String(T.skins); row.unit = T.skins === 1 ? 'skin' : 'skins'; row.key = T.skins; }
    else if (game.format === 'ambrose') {
      const net = round1(T.gross - amb[t.id]);
      row.hcp = amb[t.id];
      row.gross = T.gross;
      row.net = T.thru === order.length ? net : null;
      row.toPar = T.total;
      row.shown = T.thru ? toParText(T.total) : '–';
      row.sub = T.thru ? (T.thru === order.length ? `Gross ${T.gross} · net ${fmt1(net)}` : `Gross ${T.gross} thru ${T.thru}`) : `Handicap ${fmt1(amb[t.id])}`;
      // Ranked on net once everyone's in, else to par.
      row.key = T.thru === order.length ? net : T.total;
    } else if (game.format === 'stroke') {
      const ph = playingHandicaps(game, order.length);
      const hc = t.members.length === 1 ? ph[t.members[0]] : null;
      const netToPar = T.total; // already net per hole
      row.shown = T.pickedUp ? 'NR' : T.thru ? toParText(netToPar) : '–';
      row.toPar = netToPar;
      if (t.members.length === 1 && T.thru) {
        row.sub = T.thru === order.length ? `Gross ${T.gross} · net ${T.gross - hc}` : `Gross ${T.gross} thru ${T.thru}`;
      }
      row.key = T.pickedUp ? Infinity : netToPar;
    } else if (game.format === 'match') {
      row.key = t.id === 'A' ? -up : up;
    }
    return row;
  });
  if (game.format !== 'match') {
    board.sort((a, b) => better * (a.key - b.key) || (b.thru - a.thru));
    // Equal totals share a place.
    board.forEach((r, k) => { r.place = k && board[k - 1].key === r.key ? board[k - 1].place : k + 1; });
    const lead = board[0];
    board.forEach((r) => { r.lead = r.thru > 0 && r.key === lead.key; });
  }

  const played = holes.filter((h) => teams.every((t) => h.sides[t.id] != null)).length;
  const done = played === order.length || (game.format === 'match' && decidedAt != null);
  const out = { format: f.id, name: f.long, teams, recv, holes, board, played, done, missingSi: missing, carry };
  if (amb) out.ambrose = amb;
  if (game.format === 'match') {
    const thru = holes.filter((h) => h.win).length;
    const left = order.length - thru;
    out.up = up;
    out.thru = thru;
    out.match = matchText(up, thru, left, decidedAt != null, order.length);
    out.headline = out.match.long;
    out.short = out.match.short;
  } else {
    const me = board.find((r) => r.mine) ?? board[0];
    out.headline = headlineFor(game, board, me, played, order.length, carry);
    // The hole screen's header: "32 pts", "par +2", "net −4", "team −5", "3 skins".
    const lead = { par: 'par ', stroke: 'net ', ambrose: 'team ' }[game.format] ?? '';
    out.short = me && me.thru ? `${lead}${me.shown}${me.unit ? ` ${me.unit}` : ''}` : '';
  }
  return out;
}

const fmt1 = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
export const toParText = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}`);

// Match play's state for side A (yours): "2 up", "All square", "Dormie 2",
// "Won 3&2", "Lost 1 down", "Halved".
export function matchText(up, thru, left, closed, holes) {
  const n = Math.abs(up);
  if (!thru) return { short: 'AS', long: 'All square', state: 'as' };
  if (closed || left === 0) {
    if (up === 0) return { short: 'Halved', long: 'Match halved', state: 'half', final: true };
    const score = left === 0 ? `${n} up` : `${n}&${left}`;
    return up > 0 ? { short: `Won ${score}`, long: `You won ${score}`, state: 'won', final: true, score }
      : { short: `Lost ${score}`, long: `You lost ${score.replace('up', 'down')}`, state: 'lost', final: true, score };
  }
  if (up === 0) return { short: 'AS', long: `All square thru ${thru}`, state: 'as' };
  const dormie = n === left;
  const tag = up > 0 ? `${n} up` : `${n} down`;
  return { short: up > 0 ? `${n} UP` : `${n} DN`, long: dormie ? `${up > 0 ? 'Dormie' : 'Dormie against you'}: ${tag} with ${left} to play` : `${tag} thru ${thru}`,
    state: up > 0 ? 'up' : 'down' };
}

function headlineFor(game, board, me, played, holes, carry) {
  if (!played) return 'No holes scored yet';
  const lead = board[0];
  const thru = played === holes ? '' : ` thru ${played}`;
  if (board.length === 1) {
    if (game.format === 'stableford') return `${lead.shown} ${lead.unit}${thru}`;
    if (game.format === 'par') return `${lead.shown}${thru}`;
    return `${lead.shown}${thru}`;
  }
  const leaders = board.filter((r) => r.place === 1);
  const who = leaders.length > 1 ? 'Tied' : leaders[0].mine ? (game.format === 'ambrose' || game.pairs ? 'Your team leads' : 'You lead') : `${leaders[0].name} lead${leaders[0].members.length > 1 ? '' : 's'}`;
  const done = played === holes;
  const verb = done ? (leaders.length > 1 ? 'Tied' : leaders[0].mine ? (game.format === 'ambrose' || game.pairs ? 'Your team won' : 'You won') : `${leaders[0].name} won`) : who;
  const extra = game.format === 'skins' && carry ? ` · ${carry} carried` : '';
  return `${verb}${done ? '' : thru}${extra}`;
}

// The value written in a player's or side's box for a hole, for the cards.
export function cellText(format, v) {
  if (v == null) return '';
  if (format === 'par') return v > 0 ? '+' : v < 0 ? '−' : '0';
  if (v === Infinity) return 'P';
  return String(v);
}

// A new player's id.
export const playerId = () => `p${Math.random().toString(36).slice(2, 9)}`;

// The game to start a round with, from the start sheet. Strips empty bits.
export function cleanGame(game) {
  const players = game.players.slice(0, MAX_PLAYERS).map((p) => ({ id: p.id, name: String(p.name ?? '').trim() || 'Player', hcp: Number.isFinite(Number(p.hcp)) ? Number(p.hcp) : 0,
    ...(p.hue != null ? { hue: p.hue } : {}) }));
  const out = { format: formatOf(game.format).id, players, scores: {}, team: {} };
  if (game.pairs && players.length === 4 && formatOf(game.format).pairs) out.pairs = true;
  return out;
}

// Rows for the round's CSV: one per player (or team) per hole.
export const GAME_COLS = ['hole', 'par', 'player', 'handicap', 'strokes_received', 'gross', 'game_value'];
export function gameRows(game, course, order, mine) {
  const g = scoreGame(game, course, order, mine);
  const rows = [];
  for (const h of g.holes) {
    if (game.format === 'ambrose') {
      for (const t of g.teams) rows.push([h.n, h.par, t.name, g.ambrose[t.id], '', h.sides[t.id] ?? '', h.sides[t.id] ?? '']);
      continue;
    }
    for (const p of game.players) {
      const x = h.players[p.id];
      const val = game.format === 'stableford' ? x.pts : game.format === 'par' ? x.res : x.net;
      rows.push([h.n, h.par, p.id === ME ? 'You' : p.name, p.hcp, x.recv, x.gross ?? '', val ?? '']);
    }
  }
  return rows;
}

// A round's game in a few words, for its card on the Rounds page:
// "Stableford 36 pts", "Match won 3&2", "Ambrose −6", "Skins 4", "Net −2".
// r: deriveRound(course, round, shots).
export function gameTag(round, course, r) {
  if (!hasGame(round)) return null;
  const mine = Object.fromEntries(r.holes.map((d) => [d.hole, d.complete ? d.score : null]));
  const g = scoreGame(round.game, course, r.holes.map((d) => d.hole), mine);
  const name = formatOf(round.game.format).name;
  if (g.format === 'match') return `Match ${g.match.final ? g.match.short.toLowerCase() : g.thru ? g.match.short : ''}`.trim();
  const me = g.board.find((x) => x.mine);
  if (!me?.thru) return name;
  const place = g.board.length > 1 && g.done ? ` · ${me.place === 1 ? (g.board.filter((x) => x.place === 1).length > 1 ? 'tied 1st' : 'won') : `${ordinal(me.place)}`}` : '';
  if (g.format === 'stroke') return `Net ${me.shown}${place}`;
  return `${name} ${me.shown}${me.unit ? ` ${me.unit}` : ''}${place}`;
}
const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
