// The Rounds page's list (roundlist.js): what each card shows, the sorts,
// the filters, the groups and the summary at the top.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveRound } from '../js/stats.js';
import {
  SORTS, DEFAULT_VIEW, SEASONS, seasonOf, courseLat, roundEntry, filterRounds, filterCount, sortRounds, groupRounds,
  roundsSummary, filterOptions, facetCounts, cleanView, viewChips, isDateSort,
} from '../js/roundlist.js';

// Midday local time, so the day is the same wherever the tests run.
const day = (y, m, d) => new Date(y, m - 1, d, 12).toISOString();
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5]; // 36 a nine
const mkCourse = (id, name, n = 18, extra = {}) => ({ id, name, holes: Array.from({ length: n }, (_, i) => ({ n: i + 1, par: PARS[i % 9] })), ...extra });
const ASH = mkCourse('ash', 'Ashgrove', 18, { centre: { lat: -27.44, lon: 152.98 } });   // par 72
const PINE = mkCourse('pine', 'Pine Rivers');                                                 // par 71
PINE.holes[17].par = 4;
const NINE = mkCourse('nine', 'Virginia Nine', 9);                                            // par 36

// A round `over` par (a shot a hole on the first holes), two putts a hole.
function entry(id, course, date, over, { played = course.holes.length, putts = 2, ...round } = {}) {
  const holes = {};
  course.holes.slice(0, played).forEach((h, i) => {
    const extra = Math.sign(over) * (Math.floor(Math.abs(over) / played) + (i < Math.abs(over) % played ? 1 : 0));
    holes[h.n] = { score: h.par + extra, putts };
  });
  const r = { id, courseId: course.id, date, status: 'done', holes, holeList: course.holes.map((h) => h.n), ...round };
  return roundEntry(r, course, deriveRound(course, r, []));
}

// Eight rounds at three courses over a year: 18s, 9s (one a front nine of
// an 18-hole course) and one that wasn't finished.
const sample = () => [
  entry('a1', ASH, day(2026, 8, 13), 2),                         // 74 +2, winter
  entry('a2', ASH, day(2026, 10, 4), 9, { tracker: true }),      // 81 +9, spring
  entry('p1', PINE, day(2026, 3, 21), 2),                        // 73 +2, autumn
  entry('p2', PINE, day(2025, 12, 28), 14, { putts: null }),     // 85 +14, summer, no putts
  entry('n1', NINE, day(2026, 8, 2), 3),                         // 39 +3, winter
  entry('n2', NINE, day(2026, 1, 17), 1, { entered: true }),     // 37 +1, summer, from a scorecard
  entry('f9', ASH, day(2026, 5, 9), 1, { holeList: [1, 2, 3, 4, 5, 6, 7, 8, 9] }), // 37 +1, autumn
  entry('u1', PINE, day(2026, 9, 12), 4, { played: 12 }),        // 51 +4 thru 12, spring
];
const ids = (list) => list.map((x) => x.id);

test('rounds list: seasons are Brisbane\'s, and turn around north of the equator', () => {
  const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => seasonOf(day(2026, m, 15)));
  assert.deepEqual(months, ['summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter', 'winter', 'winter', 'spring', 'spring', 'spring', 'summer']);
  // First and last days of a season.
  assert.equal(seasonOf(day(2026, 2, 28)), 'summer');
  assert.equal(seasonOf(day(2026, 3, 1)), 'autumn');
  assert.equal(seasonOf(day(2026, 11, 30)), 'spring');
  assert.equal(seasonOf(day(2026, 12, 1)), 'summer');
  // St Andrews.
  assert.equal(seasonOf(day(2026, 7, 15), 56.34), 'summer');
  assert.equal(seasonOf(day(2026, 1, 15), 56.34), 'winter');
  assert.equal(seasonOf(day(2026, 4, 15), 56.34), 'spring');
  assert.equal(seasonOf(day(2026, 10, 15), 56.34), 'autumn');
  // No latitude: Brisbane's. A date that can't be read: summer.
  assert.equal(seasonOf(day(2026, 7, 15), null), 'winter');
  assert.equal(seasonOf('not a date'), 'summer');
  assert.deepEqual(SEASONS, ['summer', 'autumn', 'winter', 'spring']);
});

test('rounds list: a course is placed by its centre, else its first mapped hole, else Brisbane', () => {
  assert.equal(courseLat({ centre: { lat: 51.5 }, holes: [{ n: 1, green: { lat: 10 } }] }), 51.5);
  assert.equal(courseLat({ holes: [{ n: 1 }, { n: 2, tee: { lat: 40.1 } }, { n: 3, green: { lat: 40.2 } }] }), 40.1);
  assert.equal(courseLat({ holes: [{ n: 1, green: { lat: 40.2 }, tee: { lat: 40.1 } }] }), 40.2);
  assert.equal(courseLat({ holes: [] }), -27.5);
  assert.equal(courseLat(null), -27.5);
});

test('rounds list: a round boils down to what its card shows', () => {
  const x = entry('a', ASH, day(2026, 8, 13), 5);
  assert.equal(x.id, 'a');
  assert.equal(x.year, 2026);
  assert.equal(x.month, '2026-08');
  assert.equal(x.day, 13);
  assert.equal(x.dayName, 'Thu');
  assert.equal(x.monthName, 'Aug');
  assert.equal(x.season, 'winter');
  assert.equal(x.courseId, 'ash');
  assert.equal(x.courseName, 'Ashgrove');
  assert.equal(x.holes, 18);
  assert.equal(x.played, 18);
  assert.equal(x.full, true);
  assert.equal(x.score, 77);
  assert.equal(x.toPar, 5);
  assert.equal(x.putts, 36);
  assert.equal(x.kind, 'hand');
  assert.equal(x.active, false);
  // Each hole's score to par, in the order played.
  assert.deepEqual(x.cells, [1, 1, 1, 1, 1, ...Array(13).fill(0)]);

  // How it was recorded: a scorecard typed in, the tracker, or by hand.
  assert.equal(entry('b', ASH, day(2026, 8, 13), 0, { tracker: true }).kind, 'tracker');
  assert.equal(entry('c', ASH, day(2026, 8, 13), 0, { entered: true, tracker: true }).kind, 'card');
  assert.equal(entry('d', ASH, day(2026, 8, 13), 0, { status: 'active' }).active, true);

  // Twelve holes in: the score so far, not a full round, blanks for the rest.
  const part = entry('e', ASH, day(2026, 8, 13), -2, { played: 12 });
  assert.equal(part.full, false);
  assert.equal(part.played, 12);
  assert.equal(part.score, 45);
  assert.equal(part.toPar, -2);
  assert.equal(part.putts, 24);
  assert.deepEqual(part.cells, [-1, -1, ...Array(10).fill(0), ...Array(6).fill(null)]);

  // A front nine of an 18-hole course is a 9-hole round.
  const nine = entry('f', ASH, day(2026, 5, 9), 1, { holeList: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  assert.equal(nine.holes, 9);
  assert.equal(nine.full, true);
  assert.equal(nine.score, 37);

  // Putts only when every hole played has them, so totals compare.
  assert.equal(entry('g', ASH, day(2026, 8, 13), 0, { putts: null }).putts, null);
  const holes = Object.fromEntries(ASH.holes.map((h) => [h.n, { score: h.par, putts: h.n === 3 ? null : 2 }]));
  const r = { id: 'h', courseId: 'ash', date: day(2026, 8, 13), status: 'done', holes };
  assert.equal(roundEntry(r, ASH, deriveRound(ASH, r, [])).putts, null);

  // Nothing scored yet.
  const none = entry('i', ASH, day(2026, 8, 13), 0, { played: 0, status: 'active' });
  assert.equal(none.score, null);
  assert.equal(none.toPar, null);
  assert.equal(none.putts, null);
  assert.equal(none.full, false);
  assert.deepEqual(none.cells, Array(18).fill(null));

  // Seasons go by where the course is.
  const north = mkCourse('sa', 'St Andrews', 18, { centre: { lat: 56.34, lon: -2.8 } });
  assert.equal(entry('j', north, day(2026, 8, 13), 0).season, 'summer');
});

test('rounds list: filters by holes, course, year, season and how it was recorded', () => {
  const list = sample();
  assert.equal(filterRounds(list).length, 8);
  assert.equal(filterRounds(list, DEFAULT_VIEW).length, 8);
  assert.deepEqual(ids(filterRounds(list, { holes: '18' })), ['a1', 'a2', 'p1', 'p2', 'u1']);
  assert.deepEqual(ids(filterRounds(list, { holes: 9 })), ['n1', 'n2', 'f9']);
  assert.deepEqual(ids(filterRounds(list, { course: 'pine' })), ['p1', 'p2', 'u1']);
  assert.deepEqual(ids(filterRounds(list, { year: '2025' })), ['p2']);
  assert.equal(filterRounds(list, { year: 2026 }).length, 7);
  assert.deepEqual(ids(filterRounds(list, { season: 'winter' })), ['a1', 'n1']);
  assert.deepEqual(ids(filterRounds(list, { kind: 'card' })), ['n2']);
  assert.deepEqual(ids(filterRounds(list, { kind: 'tracker' })), ['a2']);
  // Together.
  assert.deepEqual(ids(filterRounds(list, { holes: '18', season: 'winter' })), ['a1']);
  assert.deepEqual(ids(filterRounds(list, { course: 'ash', holes: '9' })), ['f9']);
  assert.deepEqual(filterRounds(list, { course: 'nine', holes: '18' }), []);
});

test('rounds list: the filter button counts the sheet\'s filters, not the number of holes', () => {
  assert.equal(filterCount(DEFAULT_VIEW), 0);
  assert.equal(filterCount(), 0);
  assert.equal(filterCount({ ...DEFAULT_VIEW, holes: '18' }), 0);
  assert.equal(filterCount({ ...DEFAULT_VIEW, sort: 'low', course: 'ash' }), 1);
  assert.equal(filterCount({ sort: 'new', holes: '9', course: 'ash', year: '2026', season: 'winter', kind: 'card' }), 4);
});

test('rounds list: each sort, with ties newest first and missing numbers last', () => {
  const list = sample();
  assert.deepEqual(ids(sortRounds(list)), ['a2', 'u1', 'a1', 'n1', 'f9', 'p1', 'n2', 'p2']);
  assert.deepEqual(ids(sortRounds(list, 'new')), ['a2', 'u1', 'a1', 'n1', 'f9', 'p1', 'n2', 'p2']);
  assert.deepEqual(ids(sortRounds(list, 'old')), ['p2', 'n2', 'p1', 'f9', 'n1', 'a1', 'u1', 'a2']);
  assert.deepEqual(ids(sortRounds(list, 'low')), ['f9', 'n2', 'n1', 'u1', 'p1', 'a1', 'a2', 'p2']);
  assert.deepEqual(ids(sortRounds(list, 'high')), ['p2', 'a2', 'a1', 'p1', 'u1', 'n1', 'f9', 'n2']);
  // Level to par: the lower score is the better round (73 at Pine Rivers
  // beats 74 at Ashgrove, though it's older); worst turns that round too.
  assert.deepEqual(ids(sortRounds(list, 'best')), ['f9', 'n2', 'p1', 'a1', 'n1', 'u1', 'a2', 'p2']);
  assert.deepEqual(ids(sortRounds(list, 'worst')), ['p2', 'a2', 'u1', 'n1', 'a1', 'p1', 'f9', 'n2']);
  // A round without putts goes last.
  assert.deepEqual(ids(sortRounds(list, 'putts')), ['n1', 'f9', 'n2', 'u1', 'a2', 'a1', 'p1', 'p2']);
  // A sort it doesn't know: newest first. The list itself is left alone.
  assert.deepEqual(ids(sortRounds(list, 'fastest')), ids(sortRounds(list, 'new')));
  assert.deepEqual(ids(list), ['a1', 'a2', 'p1', 'p2', 'n1', 'n2', 'f9', 'u1']);
  // Every sort the sheet offers has an order.
  for (const [id] of SORTS) assert.equal(sortRounds(list, id).length, 8);
  assert.ok(isDateSort('new') && isDateSort('old') && !isDateSort('low') && !isDateSort('putts'));
});

test('rounds list: date sorts group by month, with the month\'s average when the rounds compare', () => {
  const list = [...sample(), entry('a3', ASH, day(2026, 10, 25), 5)];
  const groups = groupRounds(list, 'new');
  assert.deepEqual(groups.map((g) => g.title), ['October 2026', 'September 2026', 'August 2026', 'May 2026', 'March 2026', 'January 2026', 'December 2025']);
  assert.deepEqual(groups.map((g) => g.key), ['2026-10', '2026-09', '2026-08', '2026-05', '2026-03', '2026-01', '2025-12']);
  assert.deepEqual(ids(groups[0].items), ['a3', 'a2']);
  // Two 18s: their average. An 18 and a 9 don't average; nor does a round that wasn't finished.
  assert.equal(groups[0].note, '2 rounds · avg 79.0');
  assert.equal(groups[1].note, '1 round');
  assert.equal(groups[2].note, '2 rounds');
  assert.equal(groups[3].note, '1 round · avg 37.0');
  // No places on a date sort.
  assert.ok(groups.every((g) => g.items.every((x) => x.rank === null)));
  // Oldest first runs the other way.
  assert.equal(groupRounds(list, 'old')[0].title, 'December 2025');
  assert.deepEqual(groupRounds([], 'new'), []);
});

test('rounds list: score sorts rank 18s and 9s apart, equal rounds sharing a place', () => {
  const SIX = mkCourse('six', 'Six Pack', 6);
  const list = [...sample(), entry('s1', SIX, day(2026, 6, 6), 2)];
  const low = groupRounds(list, 'low');
  assert.deepEqual(low.map((g) => g.title), ['18 holes', '9 holes', '6 holes', 'Not finished']);
  assert.deepEqual(low.map((g) => g.key), ['len-18', 'len-9', 'len-6', 'part']);
  assert.deepEqual(low.map((g) => g.note), ['4 rounds', '3 rounds', '1 round', '1 round']);
  assert.deepEqual(low[0].items.map((x) => [x.id, x.rank]), [['p1', 1], ['a1', 2], ['a2', 3], ['p2', 4]]);
  assert.deepEqual(low[1].items.map((x) => [x.id, x.rank]), [['f9', 1], ['n2', 1], ['n1', 3]]);
  assert.deepEqual(low[3].items.map((x) => [x.id, x.rank]), [['u1', null]]);
  // Best to par: level rounds share only if their scores match too.
  const best = groupRounds(list, 'best');
  assert.deepEqual(best[0].items.map((x) => [x.id, x.rank]), [['p1', 1], ['a1', 2], ['a2', 3], ['p2', 4]]);
  assert.deepEqual(best[1].items.map((x) => [x.id, x.rank]), [['f9', 1], ['n2', 1], ['n1', 3]]);
  // Fewest putts: a round without putts has no place.
  const putts = groupRounds(list, 'putts');
  assert.deepEqual(putts[0].items.map((x) => [x.id, x.rank]), [['a2', 1], ['a1', 1], ['p1', 1], ['p2', null]]);
  assert.deepEqual(groupRounds(list, 'high')[0].items.map((x) => [x.id, x.rank]), [['p2', 1], ['a2', 2], ['a1', 3], ['p1', 4]]);
  // Only unfinished rounds: one group, no places.
  assert.deepEqual(groupRounds([list[7]], 'low').map((g) => [g.key, g.items[0].rank]), [['part', null]]);
});

test('rounds list: the summary has the best and average of the 18s, and their trend', () => {
  const s = roundsSummary(sample());
  assert.equal(s.count, 8);
  assert.equal(s.courses, 3);
  assert.equal(s.len, 18);
  assert.equal(s.fullCount, 4);
  assert.equal(s.best.id, 'p1');
  assert.equal(s.avg, (74 + 81 + 73 + 85) / 4);
  assert.equal(s.avgToPar, (2 + 9 + 2 + 14) / 4);
  assert.deepEqual(s.trend, [14, 2, 2, 9]);
  assert.equal(s.first, day(2025, 12, 28));
  assert.equal(s.last, day(2026, 10, 4));
  // Only 9s: theirs.
  const nines = roundsSummary(sample().filter((x) => x.holes === 9));
  assert.equal(nines.len, 9);
  assert.equal(nines.best.id, 'f9');
  assert.equal(nines.avg, (39 + 37 + 37) / 3);
  assert.deepEqual(nines.trend, [1, 1, 3]);
  // A round in progress isn't counted in the numbers.
  const live = roundsSummary([entry('l', ASH, day(2026, 12, 1), -6, { status: 'active' }), ...sample()]);
  assert.equal(live.best.id, 'p1');
  assert.equal(live.fullCount, 4);
  // The trend shows the last 24.
  const many = Array.from({ length: 30 }, (_, i) => entry(`m${i}`, ASH, day(2026, 1, 1 + i), i));
  assert.deepEqual(roundsSummary(many).trend, Array.from({ length: 24 }, (_, i) => i + 6));
  // Nothing yet.
  assert.deepEqual(roundsSummary([]), { count: 0, courses: 0, len: null, best: null, avg: null, avgToPar: null, fullCount: 0, trend: [], first: null, last: null });
});

test('rounds list: the filter sheet offers what the rounds have, with counts', () => {
  const o = filterOptions(sample());
  assert.deepEqual(o.courses.map((c) => [c.id, c.label, c.n]), [['ash', 'Ashgrove', 3], ['pine', 'Pine Rivers', 3], ['nine', 'Virginia Nine', 2]]);
  assert.deepEqual(o.years.map((y) => [y.id, y.n]), [['2026', 7], ['2025', 1]]);
  assert.deepEqual(o.seasons.map((x) => [x.id, x.label, x.n]), [['summer', 'Summer', 2], ['autumn', 'Autumn', 2], ['winter', 'Winter', 2], ['spring', 'Spring', 2]]);
  assert.deepEqual(o.kinds.map((k) => [k.id, k.n]), [['tracker', 1], ['hand', 6], ['card', 1]]);
  assert.deepEqual(o.holes.map((h) => [h.id, h.n]), [['all', 8], ['18', 5], ['9', 3]]);
  // Only what's there.
  const winter = filterOptions(sample().filter((x) => x.season === 'winter'));
  assert.deepEqual(winter.seasons.map((x) => x.id), ['winter']);
  assert.deepEqual(winter.kinds.map((x) => x.id), ['hand']);
});

test('rounds list: each choice counts what it would show with the other filters on', () => {
  const list = sample();
  const pine = facetCounts(list, { ...DEFAULT_VIEW, course: 'pine' });
  // The courses ignore the course filter, so you can switch course.
  assert.deepEqual(pine.course, { ash: 3, pine: 3, nine: 2 });
  assert.deepEqual(pine.year, { 2026: 2, 2025: 1 });
  assert.deepEqual(pine.season, { autumn: 1, summer: 1, spring: 1 });
  assert.deepEqual(pine.kind, { hand: 3 });
  // The number of holes counts too.
  const nines = facetCounts(list, { ...DEFAULT_VIEW, holes: '9' });
  assert.deepEqual(nines.course, { ash: 1, nine: 2 });
  assert.deepEqual(facetCounts(list, { ...DEFAULT_VIEW, holes: '9', course: 'pine' }).year, {});
});

test('rounds list: a saved view is checked against the rounds there are now', () => {
  const list = sample();
  assert.deepEqual(cleanView(null, list), DEFAULT_VIEW);
  assert.deepEqual(cleanView('junk', list), DEFAULT_VIEW);
  assert.deepEqual(
    cleanView({ sort: 'low', holes: 18, course: 'pine', year: 2025, season: 'summer', kind: 'hand' }, list),
    { sort: 'low', holes: '18', course: 'pine', year: '2025', season: 'summer', kind: 'hand' },
  );
  // A sort or a length it doesn't know, a course or year with no rounds now.
  assert.deepEqual(cleanView({ sort: 'fastest', holes: '27', course: 'gone', year: '2019', season: 'monsoon', kind: 'telepathy' }, list), DEFAULT_VIEW);
  assert.equal(cleanView({ season: 'summer' }, list.filter((x) => x.season === 'winter')).season, 'all');
  // Extra keys aren't kept.
  assert.deepEqual(Object.keys(cleanView({ sort: 'old', extra: 1 }, list)), Object.keys(DEFAULT_VIEW));
});

test('rounds list: the filters that are on show as chips', () => {
  const list = sample();
  assert.deepEqual(viewChips(DEFAULT_VIEW, list), []);
  assert.deepEqual(viewChips({ ...DEFAULT_VIEW, holes: '9', course: 'nine', year: '2026', season: 'winter', kind: 'card' }, list), [
    { key: 'course', label: 'Virginia Nine' },
    { key: 'year', label: '2026' },
    { key: 'season', label: 'Winter' },
    { key: 'kind', label: 'From a scorecard' },
  ]);
  assert.deepEqual(viewChips({ ...DEFAULT_VIEW, course: 'gone' }, list), [{ key: 'course', label: 'One course' }]);
});
