// The Rounds page's list (0.23.0): each round boiled down to what its card
// shows, and the sorting, filters and groups the page offers. No DOM here,
// so it's all tested (tests/roundlist.test.mjs).

// [id, what the sort sheet says, what the sort button says]
export const SORTS = [
  ['new', 'Newest first', 'Newest'],
  ['old', 'Oldest first', 'Oldest'],
  ['low', 'Lowest score', 'Lowest'],
  ['high', 'Highest score', 'Highest'],
  ['best', 'Best to par', 'Best to par'],
  ['worst', 'Worst to par', 'Worst to par'],
  ['putts', 'Fewest putts', 'Fewest putts'],
];
// How a round was recorded.
export const KINDS = [['tracker', 'Shot tracker'], ['hand', 'Marked by hand'], ['card', 'From a scorecard']];
export const HOLES = [['all', 'All'], ['18', '18 holes'], ['9', '9 holes']];
export const DEFAULT_VIEW = { sort: 'new', holes: 'all', course: 'all', year: 'all', season: 'all', kind: 'all' };
const DATE_SORTS = new Set(['new', 'old']);
export const isDateSort = (sort) => DATE_SORTS.has(sort);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The season a date falls in where the course is (Brisbane by default):
// summer is December to February south of the equator, June to August north.
const SOUTH = ['summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter', 'winter', 'winter', 'spring', 'spring', 'spring', 'summer'];
const FLIP = { summer: 'winter', autumn: 'spring', winter: 'summer', spring: 'autumn' };
export const SEASONS = ['summer', 'autumn', 'winter', 'spring'];
export const SEASON_NAMES = { summer: 'Summer', autumn: 'Autumn', winter: 'Winter', spring: 'Spring' };
export function seasonOf(iso, lat = -27.5) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'summer';
  const s = SOUTH[d.getMonth()];
  return lat != null && lat > 0 ? FLIP[s] : s;
}
// Where a course is, for its seasons.
export function courseLat(course) {
  const h = course?.holes?.find((x) => x.green?.lat != null || x.tee?.lat != null);
  return course?.centre?.lat ?? h?.green?.lat ?? h?.tee?.lat ?? -27.5;
}

// One round as its card shows it. r: deriveRound(course, round, shots).
export function roundEntry(round, course, r) {
  const d = new Date(round.date);
  const holes = r.holes.length;
  const played = r.holesPlayed;
  return {
    id: round.id, round, course, r,
    date: round.date,
    year: d.getFullYear(),
    month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    day: d.getDate(), dayName: DAYS[d.getDay()], monthName: SHORT[d.getMonth()],
    season: seasonOf(round.date, courseLat(course)),
    courseId: course.id, courseName: course.name,
    holes, played,
    full: holes > 0 && played === holes,
    score: played ? r.score : null,
    toPar: played ? r.toPar : null,
    // Putts only when every finished hole has them, so totals compare.
    putts: played && r.puttHoles === played ? r.putts : null,
    kind: round.entered ? 'card' : round.tracker ? 'tracker' : 'hand',
    active: round.status !== 'done',
    // Each hole's score to par in the order played (null: not finished).
    cells: r.holes.map((h) => (h.complete ? h.toPar : null)),
  };
}

export function filterRounds(list, f = {}) {
  const all = (v) => v == null || v === 'all';
  return list.filter((x) => (all(f.holes) || x.holes === Number(f.holes))
    && (all(f.course) || x.courseId === f.course)
    && (all(f.year) || x.year === Number(f.year))
    && (all(f.season) || x.season === f.season)
    && (all(f.kind) || x.kind === f.kind));
}

// The filters the sheet holds (the bar holds the number of holes).
const SHEET_KEYS = ['course', 'year', 'season', 'kind'];
// How many of them are on.
export const filterCount = (f = {}) => SHEET_KEYS.filter((k) => f[k] && f[k] !== 'all').length;

const newest = (a, b) => b.date.localeCompare(a.date);
const oldest = (a, b) => a.date.localeCompare(b.date);
// By each number in turn ([key, 1] low first, [key, -1] high first), rounds
// without the first one last, then newest first.
const by = (...keys) => (a, b) => {
  for (const [key, dir] of keys) {
    const c = (a[key] == null) - (b[key] == null) || dir * ((a[key] ?? 0) - (b[key] ?? 0));
    if (c) return c;
  }
  return newest(a, b);
};
const ORDER = {
  new: newest, old: oldest,
  low: by(['score', 1]), high: by(['score', -1]),
  // Level on par: the lower score first (worst: the higher).
  best: by(['toPar', 1], ['score', 1]),
  worst: by(['toPar', -1], ['score', -1]),
  putts: by(['putts', 1]),
};
export const sortRounds = (list, sort = 'new') => [...list].sort(ORDER[sort] ?? newest);

// The list in groups: by month for the date sorts; for the others by length,
// so an 18 is never ranked against a 9 (and rounds that weren't finished
// come last). Each group: { key, title, note, items: [{ ...entry, rank }] }.
export function groupRounds(list, sort = 'new') {
  const sorted = sortRounds(list, sort);
  const groups = new Map();
  const add = (key, title, x) => {
    if (!groups.has(key)) groups.set(key, { key, title, items: [] });
    groups.get(key).items.push(x);
  };
  if (isDateSort(sort)) {
    for (const x of sorted) add(x.month, `${MONTHS[Number(x.month.slice(5)) - 1]} ${x.month.slice(0, 4)}`, x);
  } else {
    for (const x of sorted) {
      if (x.full) add(`len-${x.holes}`, `${x.holes} holes`, x);
      else add('part', 'Not finished', x);
    }
    // 18s, then 9s, then other lengths, then unfinished.
    const rankOf = (k) => (k === 'len-18' ? 0 : k === 'len-9' ? 1 : k === 'part' ? 3 : 2);
    const keys = [...groups.keys()].sort((a, b) => rankOf(a) - rankOf(b));
    const out = keys.map((k) => groups.get(k));
    groups.clear();
    for (const g of out) groups.set(g.key, g);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    note: groupNote(g.items, sort),
    items: isDateSort(sort) || g.key === 'part' ? g.items.map((x) => ({ ...x, rank: null })) : ranked(g.items, sort),
  }));
}

// Places in a ranked group: equal rounds share a place (1, 2, 2, 4) and a
// round without the number sorted by (no putts) has none.
const RANK_BY = { low: ['score'], high: ['score'], best: ['toPar', 'score'], worst: ['toPar', 'score'], putts: ['putts'] };
function ranked(items, sort) {
  const keys = RANK_BY[sort] ?? ['score'];
  let place = 0, prev = null;
  return items.map((x, i) => {
    if (x[keys[0]] == null) return { ...x, rank: null };
    const k = keys.map((key) => x[key]).join('|');
    if (k !== prev) { place = i + 1; prev = k; }
    return { ...x, rank: place };
  });
}

// The line beside a group's title: how many, and their average.
function groupNote(items, sort) {
  const n = `${items.length} ${items.length === 1 ? 'round' : 'rounds'}`;
  const done = items.filter((x) => x.full && !x.active);
  if (!isDateSort(sort) || !done.length) return n;
  const lens = new Set(done.map((x) => x.holes));
  if (lens.size !== 1) return n;
  const avg = done.reduce((a, x) => a + x.score, 0) / done.length;
  return `${n} · avg ${avg.toFixed(1)}`;
}

// The headline numbers over a list: how many rounds and courses, the best
// and average round of the commonest full length (18s if there are any),
// and that length's scores to par, oldest first, for the trend line.
export function roundsSummary(list) {
  const done = list.filter((x) => !x.active && x.played > 0);
  const full = (len) => done.filter((x) => x.full && x.holes === len);
  const main = full(18).length ? full(18) : full(9);
  const len = main.length ? main[0].holes : null;
  const best = main.length ? [...main].sort(ORDER.best)[0] : null;
  const avg = main.length ? main.reduce((a, x) => a + x.score, 0) / main.length : null;
  const avgToPar = main.length ? main.reduce((a, x) => a + x.toPar, 0) / main.length : null;
  const dates = list.map((x) => x.date).sort();
  return {
    count: list.length,
    courses: new Set(list.map((x) => x.courseId)).size,
    len, best, avg, avgToPar,
    fullCount: main.length,
    trend: [...main].sort(oldest).slice(-24).map((x) => x.toPar),
    first: dates[0] ?? null, last: dates.at(-1) ?? null,
  };
}

// What the filter sheet offers: each course, year, season and way of
// recording that some round has, with how many rounds.
export function filterOptions(list) {
  const count = (key, label) => {
    const m = new Map();
    for (const x of list) {
      const k = String(x[key]);
      const e = m.get(k) ?? { id: k, label: label(x), n: 0 };
      e.n += 1;
      m.set(k, e);
    }
    return [...m.values()];
  };
  return {
    courses: count('courseId', (x) => x.courseName).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
    years: count('year', (x) => String(x.year)).sort((a, b) => b.id.localeCompare(a.id)),
    seasons: SEASONS.map((id) => ({ id, label: SEASON_NAMES[id], n: list.filter((x) => x.season === id).length })).filter((s) => s.n),
    kinds: KINDS.map(([id, label]) => ({ id, label, n: list.filter((x) => x.kind === id).length })).filter((k) => k.n),
    holes: HOLES.map(([id, label]) => ({ id, label, n: id === 'all' ? list.length : list.filter((x) => x.holes === Number(id)).length })),
  };
}

// How many rounds each choice in the filter sheet would show, given the
// other filters that are on and the number of holes: { course: { id: n }, ... }.
const FIELD = { course: 'courseId', year: 'year', season: 'season', kind: 'kind' };
export function facetCounts(list, view = {}) {
  const out = {};
  for (const key of SHEET_KEYS) {
    const n = {};
    for (const x of filterRounds(list, { ...view, [key]: 'all' })) {
      const id = String(x[FIELD[key]]);
      n[id] = (n[id] ?? 0) + 1;
    }
    out[key] = n;
  }
  return out;
}

// A saved view checked against the rounds there are now: anything that no
// longer matches (a course or year with no rounds) goes back to all.
export function cleanView(saved, list) {
  const v = { ...DEFAULT_VIEW, ...(saved && typeof saved === 'object' ? saved : {}) };
  const o = filterOptions(list);
  if (!SORTS.some(([id]) => id === v.sort)) v.sort = DEFAULT_VIEW.sort;
  if (!HOLES.some(([id]) => id === String(v.holes))) v.holes = 'all';
  if (v.course !== 'all' && !o.courses.some((c) => c.id === v.course)) v.course = 'all';
  if (v.year !== 'all' && !o.years.some((y) => y.id === String(v.year))) v.year = 'all';
  if (v.season !== 'all' && !o.seasons.some((x) => x.id === v.season)) v.season = 'all';
  if (v.kind !== 'all' && !o.kinds.some((k) => k.id === v.kind)) v.kind = 'all';
  return { sort: v.sort, holes: String(v.holes), course: v.course, year: String(v.year), season: v.season, kind: v.kind };
}

// The filters that are on, as chips for under the bar: [{ key, label }].
export function viewChips(v, list) {
  const o = filterOptions(list);
  const out = [];
  if (v.course !== 'all') out.push({ key: 'course', label: o.courses.find((c) => c.id === v.course)?.label ?? 'One course' });
  if (v.year !== 'all') out.push({ key: 'year', label: String(v.year) });
  if (v.season !== 'all') out.push({ key: 'season', label: SEASON_NAMES[v.season] ?? v.season });
  if (v.kind !== 'all') out.push({ key: 'kind', label: KINDS.find(([id]) => id === v.kind)?.[1] ?? v.kind });
  return out;
}
