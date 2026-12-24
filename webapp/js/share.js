// Course sharing: send this phone's green, tee and card edits to the course
// server (on Trent's Raspberry Pi) and bring in everyone else's.
// Merge rules: coursemerge.js. Server: pi/course-server/.
import * as db from './db.js';
import { COURSE_SERVER } from './config.js';
import { snapshotEdits, snapshotCard, sharedCounts, applyShared, describeChanges } from './coursemerge.js';
import { nameScore } from './greens.js';
import { distance } from './geo.js';

export async function serverUrl() {
  const s = (await db.getSetting('shareServer', '')) || COURSE_SERVER;
  return s.replace(/\/+$/, '');
}

export async function sharingOn() { return !!(await serverUrl()); }

async function api(path, { method = 'GET', body, timeout = 12000, fetchFn = fetch } = {}) {
  const base = await serverUrl();
  if (!base) throw new Error("Course sharing isn't set up yet (Backup & settings → Shared courses).");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetchFn(`${base}/api${path}`, {
      method, signal: ctl.signal,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Couldn't reach the course server. Check your signal, or the Pi may be off.");
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ? `Course server: ${data.error}` : `Course server said ${res.status}.`);
  return data;
}

// A centre that came from a GolfCourseAPI lookup isn't sent to the server
// (its terms don't allow passing its data on): greens or tees placed by
// players stand in for it.
const centreOf = (course) => (course.centreFrom === 'GolfCourseAPI' ? null : course.centre)
  ?? course.holes.find((h) => h.green)?.green ?? course.holes.find((h) => h.tee)?.tee ?? null;
const sameCourse = (a, b) => nameScore(a, b) > 0 || nameScore(b, a) > 0;

// The shared copy of this course, creating it if nobody has shared it yet.
async function link(course) {
  if (course.sharedKey) return course.sharedKey;
  const centre = centreOf(course);
  if (!centre) throw new Error(`Place at least one green on ${course.name} first, so the server knows where it is.`);
  const { course: remote } = await api('/courses', { method: 'POST', body: { name: course.name, centre, holeCount: course.holes.length, key: course.seedKey } });
  course.sharedKey = remote.key;
  return remote.key;
}

const latestEdit = (course) => Math.max(0, ...course.holes.flatMap((h) => Object.values(h.edits ?? {})));
// The newest change to a course's holes or card (its edit times).
const newestChange = (course) => Math.max(latestEdit(course), ...Object.values(course.edits ?? {}).filter(Number.isFinite));

// Whether Update courses has anything to send for a course: never sent, or
// changed since it was last sent. A course with nothing placed or set has
// nothing to share. (A course brought in from the server can show as changed
// once; sending it again is harmless: the server keeps the newest of each.)
export function needsShare(course) {
  if (!centreOf(course) || !snapshotEdits(course).length) return false;
  if (!course.sharedKey || !course.sharePushedTs) return true;
  return newestChange(course) > course.sharePushedTs;
}

// The shared copy of a course, if anyone has uploaded it.
async function findShared(course) {
  if (course.sharedKey) {
    try { return (await api(`/courses/${course.sharedKey}`)).course; }
    catch (e) { if (!/No such course/.test(e.message)) throw e; }
  }
  const centre = centreOf(course);
  const list = (await api(centre ? `/courses?lat=${centre.lat}&lon=${centre.lon}&km=3` : '/courses')).courses;
  const match = list.find((c) => sameCourse(course.name, c.name) && (!centre || distance(centre, c.centre) < 2500))
    ?? (course.seedKey && list.find((c) => c.key === course.seedKey));
  return match ? (await api(`/courses/${match.key}`)).course : null;
}

const countsText = (course) => {
  const n = course.holes.length;
  return `${course.holes.filter((h) => h.green).length}/${n} greens, ${course.holes.filter((h) => h.tee).length}/${n} tees set, par ${course.holes.reduce((a, h) => a + h.par, 0)}${course.rating ? `, rating ${course.rating}` : ''}${course.slope ? ` / slope ${course.slope}` : ''}`;
};

// Course screen: bring in the server's greens, tees, pars, stroke indexes,
// hole count and tees/rating/slope. Nothing is sent. Saves the course. Returns { found, summary, text, counts }.
export async function pullCourse(course) {
  const remote = await findShared(course);
  if (!remote) return { found: false };
  course.sharedKey = remote.key;
  const summary = applyShared(course, remote);
  course.sharedVersion = remote.version;
  course.sharedAt = new Date().toISOString();
  await db.put('courses', course);
  return { found: true, summary, text: describeChanges(summary), counts: countsText(course) };
}

// Backup tab: upload the courses on this phone with changes to share (all of
// them with all: true), with all their greens and tees. Courses with nothing
// new are left out, which saves the server's write budget and time.
// say(text, course) reports each course as it goes. Returns one result per
// course: { course, counts, error, skipped, same }.
export async function uploadAll(say = () => {}, { all = false } = {}) {
  const results = [];
  for (const c of await db.all('courses')) {
    const holes = snapshotEdits(c);
    if (!centreOf(c) || !holes.length) { results.push({ course: c, skipped: true }); continue; }
    if (!all && !needsShare(c)) { results.push({ course: c, same: true }); continue; }
    say(`Uploading ${c.name}…`, c);
    try {
      const key = await link(c);
      const { course: remote } = await api(`/courses/${key}/edits`, { method: 'POST', body: { name: c.name, centre: centreOf(c), holeCount: c.holes.length, holes, card: snapshotCard(c) } });
      c.sharePushedTs = newestChange(c) || Date.now();
      c.sharedVersion = remote.version;
      c.sharedAt = new Date().toISOString();
      await db.put('courses', c);
      results.push({ course: c, counts: sharedCounts(remote) });
    } catch (e) { results.push({ course: c, error: e.message }); }
  }
  return results;
}

// Course search: courses other players have added, matched by name and
// nearest to `near` first. `q` lets newer servers filter; older ones ignore
// it and the name is matched here. Quietly returns [] if the server can't be
// reached or sharing is off.
export async function searchShared(q, { near, fetchFn = fetch } = {}) {
  if (!(await sharingOn())) return [];
  try {
    const params = new URLSearchParams({ q, ...(near ? { lat: near.lat, lon: near.lon, km: 200 } : {}) });
    const { courses = [] } = await api(`/courses?${params}`, { timeout: 8000, fetchFn });
    return courses
      .map((c) => ({ c, score: nameScore(q, c.name) }))
      .filter((x) => x.score > 0 && x.c.centre)
      .sort((a, b) => b.score - a.score)
      .map(({ c }) => sharedResult(c, near));
  } catch (e) {
    console.warn('share search', e);
    return [];
  }
}

const sharedResult = (c, near) => ({
  name: c.name, centre: c.centre, holeCount: c.holeCount, sharedKey: c.key, source: 'shared',
  km: near ? distance(near, c.centre) / 1000 : null,
});

// Courses near me: shared courses within `km`, nearest first. [] if the
// server can't be reached.
export async function nearbyShared(pt, { km = 25, fetchFn = fetch } = {}) {
  if (!(await sharingOn())) return [];
  try {
    const { courses = [] } = await api(`/courses?lat=${pt.lat}&lon=${pt.lon}&km=${km}`, { timeout: 8000, fetchFn });
    return courses.filter((c) => c.centre).map((c) => sharedResult(c, pt));
  } catch (e) {
    console.warn('share nearby', e);
    return [];
  }
}

// A course added by hand ("Not listed? Add it"): put its name and place on
// the server straight away, so the next person's search finds it. Quietly
// does nothing if sharing is off or the server can't be reached.
export async function publishNew(course) {
  if (!(await sharingOn()) || !centreOf(course)) return false;
  try { await link(course); await db.put('courses', course); return true; }
  catch (e) { console.warn('share publish', e); return false; }
}

// A course picked from the server's list: bring in everything shared on it.
export async function pullByKey(course, key) {
  const remote = (await api(`/courses/${key}`)).course;
  course.sharedKey = remote.key;
  const summary = applyShared(course, remote);
  course.sharedVersion = remote.version;
  course.sharedAt = new Date().toISOString();
  return { summary, text: describeChanges(summary) };
}

// Adding a course from the map: start from what others have shared.
// Quietly does nothing if the server can't be reached.
export async function pullForNewCourse(course) {
  if (!(await sharingOn()) || !centreOf(course)) return null;
  try {
    const remote = await findShared(course);
    if (!remote) return null;
    course.sharedKey = remote.key;
    const summary = applyShared(course, remote);
    course.sharedVersion = remote.version;
    course.sharedAt = new Date().toISOString();
    return { summary, text: describeChanges(summary) };
  } catch (e) {
    console.warn('share', e);
    return null;
  }
}
