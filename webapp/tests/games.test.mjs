import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreGame, strokesReceived, playingHandicaps, ambroseHandicap, holeRanks, teamsOf, setupProblem,
  stablefordPoints, parResult, matchText, cleanGame, gameRows, hasGame, ME,
} from '../js/games.js';

// An 18-hole course: pars 4,4,3,5,... with stroke indexes 1–18 in a mixed order.
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const SI = [7, 1, 15, 11, 3, 9, 17, 5, 13, 8, 16, 2, 12, 4, 10, 18, 6, 14];
const course = { holes: PARS.map((par, i) => ({ n: i + 1, par, si: SI[i] })) };
const order = course.holes.map((h) => h.n);
const front = order.slice(0, 9);
const each = (f) => Object.fromEntries(order.map((n) => [n, f(n)]));
const parScores = each((n) => PARS[n - 1]);

const game = (format, players, extra = {}) => ({ format, players, scores: {}, team: {}, ...extra });
const me = (hcp) => ({ id: ME, name: 'You', hcp });

test('stableford points and par results', () => {
  assert.equal(stablefordPoints(4, 4, 0), 2);
  assert.equal(stablefordPoints(5, 4, 1), 2);
  assert.equal(stablefordPoints(3, 4, 1), 4);
  assert.equal(stablefordPoints(7, 4, 0), 0);
  assert.equal(stablefordPoints(0, 4, 2), 0, 'picked up');
  assert.equal(stablefordPoints(null, 4, 0), null);
  assert.equal(parResult(5, 4, 1), 0);
  assert.equal(parResult(4, 4, 1), 1);
  assert.equal(parResult(6, 4, 1), -1);
  assert.equal(parResult(0, 4, 3), -1, 'picked up loses the hole');
});

test('strokes go to the hardest holes; a 9-hole round ranks its own nine', () => {
  const g = game('stableford', [me(20)]);
  const r = strokesReceived(g, course, order);
  // 20: one on every hole, two on SI 1 and 2.
  assert.equal(r[2][ME], 2);
  assert.equal(r[12][ME], 2);
  assert.equal(r[1][ME], 1);
  assert.equal(order.reduce((a, n) => a + r[n][ME], 0), 20);
  // Front nine: half the handicap (10), ranked among SIs 7,1,15,11,3,9,17,5,13.
  const ranks = holeRanks(course, front).rank;
  assert.equal(ranks[2], 1);
  assert.equal(ranks[7], 9);
  const r9 = strokesReceived(g, course, front);
  assert.equal(front.reduce((a, n) => a + r9[n][ME], 0), 10);
  assert.equal(r9[2][ME], 2, 'the hardest of the nine gets two');
});

test('holes with no stroke index go last', () => {
  const c = { holes: [{ n: 1, par: 4, si: null }, { n: 2, par: 4, si: 2 }, { n: 3, par: 3, si: 1 }] };
  const { rank, missing } = holeRanks(c, [1, 2, 3]);
  assert.deepEqual(rank, { 3: 1, 2: 2, 1: 3 });
  assert.equal(missing, 1);
});

test('plus handicaps give strokes back on the easiest holes', () => {
  const r = strokesReceived(game('stableford', [me(-2)]), course, order);
  assert.equal(r[16][ME], -1); // SI 18
  assert.equal(r[7][ME], -1);  // SI 17
  assert.equal(r[2][ME], 0);
});

test('stableford: your score from your card, the others typed in', () => {
  const g = game('stableford', [me(18), { id: 'p1', name: 'Sam', hcp: 0 }]);
  g.scores = each(() => ({ p1: 0 }));
  for (const n of order) g.scores[n].p1 = PARS[n - 1]; // Sam pars every hole
  const res = scoreGame(g, course, order, parScores);
  const mine = res.board.find((r) => r.id === ME), sam = res.board.find((r) => r.id === 'p1');
  assert.equal(mine.total, 54, 'net birdie on every hole');
  assert.equal(sam.total, 36);
  assert.equal(res.board[0].id, ME);
  assert.equal(res.headline, 'You won');
  assert.equal(res.done, true);
  assert.equal(res.short, '54 pts');
});

test('stableford thru a few holes, with a pick-up', () => {
  const g = game('stableford', [me(0), { id: 'p1', name: 'Sam', hcp: 0 }]);
  g.scores = { 1: { p1: 0 }, 2: { p1: 4 } };
  const res = scoreGame(g, course, order, { 1: 4, 2: 5 });
  assert.equal(res.played, 2);
  const sam = res.board.find((r) => r.id === 'p1');
  assert.equal(sam.total, 2);
  assert.equal(res.board.find((r) => r.id === ME).total, 3);
  assert.equal(res.headline, 'You lead thru 2');
});

test('four-ball better ball: the pair\'s better points, 85% handicaps', () => {
  const ps = [me(20), { id: 'a', name: 'Al', hcp: 10 }, { id: 'b', name: 'Bo', hcp: 0 }, { id: 'c', name: 'Cy', hcp: 0 }];
  const g = game('stableford', ps, { pairs: true });
  assert.deepEqual(playingHandicaps(g, 18), { me: 17, a: 9, b: 0, c: 0 });
  const t = teamsOf(g);
  assert.deepEqual(t.map((x) => x.members), [[ME, 'a'], ['b', 'c']]);
  g.scores = { 1: { a: 4, b: 4, c: 6 } };
  const res = scoreGame(g, course, order, { 1: 6 });
  // Hole 1 (SI 7): you get 1 (17), Al gets 1 (9): you 6 → 1 pt, Al 4 → 3 pts.
  assert.equal(res.holes[0].sides.A, 3);
  assert.equal(res.holes[0].sides.B, 2);
  assert.equal(res.board[0].name, 'You & Al');
});

test('par: wins, halves and losses', () => {
  const g = game('par', [me(0)]);
  const res = scoreGame(g, course, order, { 1: 3, 2: 4, 3: 4 });
  assert.equal(res.board[0].total, 0);
  assert.equal(res.board[0].shown, 'Sq');
  const res2 = scoreGame(g, course, order, { 1: 3, 2: 3 });
  assert.equal(res2.board[0].shown, '+2');
});

test('ambrose: the team score and Golf Australia\'s handicap', () => {
  const ps = [me(12), { id: 'a', name: 'Al', hcp: 20 }, { id: 'b', name: 'Bo', hcp: 8 }, { id: 'c', name: 'Cy', hcp: 16 }];
  const g = game('ambrose', ps);
  const [t] = teamsOf(g);
  assert.equal(ambroseHandicap(g, t, 18), 7.0); // 56 / 8
  const pairs = game('ambrose', ps, { pairs: true });
  const [A, B] = teamsOf(pairs);
  assert.equal(ambroseHandicap(pairs, A, 18), 8.0); // 32 / 4
  assert.equal(ambroseHandicap(pairs, B, 18), 6.0); // 24 / 4
  g.team = each((n) => ({ A: PARS[n - 1] - (n % 3 === 0 ? 1 : 0) }));
  const res = scoreGame(g, course, order, {});
  assert.equal(res.board[0].gross, 72 - 6);
  assert.equal(res.board[0].net, 59);
  assert.equal(res.board[0].shown, '−6');
  assert.match(res.board[0].sub, /Gross 66 · net 59/);
  // Your own score is untouched: the team's comes from game.team.
  assert.equal(res.holes[0].players[ME].gross, null);
});

test('match play: strokes off the lowest, status, closed out early', () => {
  const g = game('match', [me(10), { id: 'p1', name: 'Sam', hcp: 4 }]);
  assert.deepEqual(playingHandicaps(g, 18), { me: 6, p1: 0 });
  // You win holes 1–10 (net), so it's over after hole 10: 10 up with 8 to play.
  g.scores = each(() => ({ p1: 5 }));
  const res = scoreGame(g, course, order, each(() => 4));
  assert.equal(res.match.state, 'won');
  assert.equal(res.match.short, 'Won 10&8');
  assert.equal(res.done, true);
  assert.equal(res.holes[10].win, null, 'no holes after it is decided');
});

test('match play status words', () => {
  assert.equal(matchText(0, 0, 18, false, 18).long, 'All square');
  assert.equal(matchText(2, 5, 13, false, 18).long, '2 up thru 5');
  assert.equal(matchText(-1, 5, 13, false, 18).short, '1 DN');
  assert.match(matchText(2, 16, 2, false, 18).long, /^Dormie/);
  assert.equal(matchText(1, 18, 0, false, 18).short, 'Won 1 up');
  assert.equal(matchText(-3, 16, 2, true, 18).long, 'You lost 3&2');
  assert.equal(matchText(0, 18, 0, false, 18).short, 'Halved');
});

test('skins carry on ties and go to the outright winner', () => {
  const g = game('skins', [me(0), { id: 'a', name: 'Al', hcp: 0 }, { id: 'b', name: 'Bo', hcp: 0 }]);
  g.scores = { 1: { a: 4, b: 5 }, 2: { a: 4, b: 4 }, 3: { a: 2, b: 3 } };
  const res = scoreGame(g, course, order, { 1: 4, 2: 4, 3: 3 });
  assert.equal(res.holes[0].win, null);
  assert.equal(res.holes[1].win, null);
  assert.equal(res.holes[2].win, 'a');
  assert.equal(res.holes[2].skins, 3);
  assert.equal(res.board[0].id, 'a');
  assert.equal(res.board[0].shown, '3');
});

test('stroke play with others: net to par, gross under it', () => {
  const g = game('stroke', [me(18), { id: 'a', name: 'Al', hcp: 9 }]);
  g.scores = each((n) => ({ a: PARS[n - 1] + 1 }));
  const res = scoreGame(g, course, order, each((n) => PARS[n - 1] + 1));
  const mine = res.board.find((r) => r.id === ME);
  assert.equal(mine.shown, 'E');
  assert.equal(mine.sub, 'Gross 90 · net 72');
  assert.equal(res.board[0].id, ME);
});

test('setup checks and clean-up', () => {
  assert.equal(setupProblem(game('match', [me(0)])), 'Add your opponent for match play.');
  assert.equal(setupProblem(game('match', [me(0), { id: 'a' }, { id: 'b' }])), 'Match play is one against one, or four players in pairs.');
  assert.equal(setupProblem(game('match', [me(0), { id: 'a' }, { id: 'b' }, { id: 'c' }], { pairs: true })), null);
  assert.equal(setupProblem(game('stableford', [me(0), { id: 'a' }], { pairs: true })), 'Pairs need four players.');
  assert.equal(setupProblem(game('skins', [me(0)])), 'Add a player for Skins.');
  assert.equal(setupProblem(game('stableford', [me(0)])), null);
  const c = cleanGame({ format: 'skins', pairs: true, players: [me('14'), { id: 'a', name: ' ', hcp: 'x' }] });
  assert.deepEqual(c.players, [{ id: ME, name: 'You', hcp: 14 }, { id: 'a', name: 'Player', hcp: 0 }]);
  assert.equal(c.pairs, undefined);
  assert.equal(hasGame({ game: { format: 'stroke', players: [me(0)] } }), false);
  assert.equal(hasGame({ game: { format: 'stableford', players: [me(0)] } }), true);
  assert.equal(hasGame({}), false);
});

test('CSV rows: one per player per hole', () => {
  const g = game('stableford', [me(18), { id: 'a', name: 'Al', hcp: 9 }]);
  g.scores = { 1: { a: 5 } };
  const rows = gameRows(g, course, order, { 1: 5 });
  assert.equal(rows.length, 36);
  assert.deepEqual(rows[0], [1, 4, 'You', 18, 1, 5, 2]);
  assert.deepEqual(rows[1], [1, 4, 'Al', 9, 1, 5, 2]);
});

test('a round\'s CSV gains the game as a third table', async () => {
  const { roundCsv } = await import('../js/export.js');
  const round = { id: 'r', date: '2026-12-28T00:00:00Z', holes: { 1: { putts: 2, chips: 0, bunker: 0, penalties: 0, score: 5 } },
    game: game('stableford', [me(18), { id: 'a', name: 'Al', hcp: 9 }]) };
  round.game.scores = { 1: { a: 4 } };
  const csv = roundCsv(course, round, []);
  assert.match(csv, /game: Stableford\nhole,par,player,handicap,strokes_received,gross,game_value\n1,4,You,18,1,5,2\n1,4,Al,9,1,4,3/);
  assert.doesNotMatch(roundCsv(course, { ...round, game: undefined }, []), /game:/);
});

test('the Rounds page tag', async () => {
  const { gameTag } = await import('../js/games.js');
  const r = { holes: order.map((n) => ({ hole: n, complete: true, score: PARS[n - 1] })) };
  const g = game('stableford', [me(0), { id: 'a', name: 'Al', hcp: 0 }]);
  g.scores = each((n) => ({ a: PARS[n - 1] + 1 }));
  assert.equal(gameTag({ game: g }, course, r), 'Stableford 36 pts · won');
  const m = game('match', [me(0), { id: 'a', name: 'Al', hcp: 0 }]);
  m.scores = each((n) => ({ a: PARS[n - 1] + 1 }));
  assert.equal(gameTag({ game: m }, course, r), 'Match won 10&8');
  assert.equal(gameTag({}, course, r), null);
});
