// Save one course's raw OpenStreetMap data using the app's own queries
// (osmQuery for golf features, treesQuery for woods and trees), for building
// test fixtures and checking the queries against the real Overpass servers.
// Run by the "OSM course dump" workflow, which pushes the result to the
// osm-dump branch. Usage: node osm_course_dump.mjs "Keperra"
import fs from 'node:fs';
import { osmQuery, treesQuery, osmExtent } from '../../webapp/js/greens.js';

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const UA = { 'User-Agent': 'golfStatTracker (github.com/trentmac1/golfStatTracker)' };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(q, label) {
  for (let attempt = 0; attempt < 4; attempt++) {
    for (const srv of SERVERS) {
      const t0 = Date.now();
      try {
        // GET, as the phone sends it (no CORS preflight there).
        const res = await fetch(`${srv}?${new URLSearchParams({ data: q })}`, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(150000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        console.log(`${label}: ${srv} answered in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(text.length / 1024).toFixed(0)} KB`);
        try { return JSON.parse(text); } catch { throw new Error(`not JSON (HTTP ${res.status}): ${text.replace(/\s+/g, ' ').slice(0, 500)}`); }
      } catch (err) {
        console.log(`${label}: ${srv} failed after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${err.message}`);
      }
    }
    await pause(60000);
  }
  throw new Error(`${label}: all servers failed`);
}

const name = process.argv[2] ?? 'Keperra';
const c = await overpass(`[out:json][timeout:60];(way["leisure"="golf_course"]["name"~"${name}",i](-27.60,152.80,-27.20,153.20);relation["leisure"="golf_course"]["name"~"${name}",i](-27.60,152.80,-27.20,153.20););out tags bb;`, 'course');
const course = c.elements[0];
if (!course) throw new Error('No course found');
console.log('course', course.type, course.id, course.tags.name, JSON.stringify(course.bounds));
const b = course.bounds, pad = 0.0015;
const centre = { lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 };
const golfQ = osmQuery([b.minlat - pad, b.minlon - pad, b.maxlat + pad, b.maxlon + pad], centre);
const golf = await overpass(golfQ, 'golf');
const treesQ = treesQuery(osmExtent(golf));
let trees = { elements: [] };
try { trees = await overpass(treesQ, 'trees'); } catch (err) { console.log(err.message); }
const outline = await overpass(`[out:json][timeout:60];${course.type}(${course.id});out geom;`, 'outline');
const slug = name.toLowerCase().replace(/\s+/g, '-');
fs.writeFileSync(`osm-${slug}.json`, JSON.stringify({ queries: [golfQ, treesQ], course: [course], elements: [...golf.elements, ...trees.elements, ...outline.elements] }));
const count = {};
for (const e of [...golf.elements, ...trees.elements]) {
  const t = e.tags ?? {};
  const k = `${e.type} ${t.golf ?? t.natural ?? t.landuse}`;
  count[k] = (count[k] ?? 0) + 1;
}
console.log(count);
for (const e of trees.elements.filter((x) => x.type === 'relation')) {
  console.log('relation', e.id, JSON.stringify(e.tags), 'members', e.members?.length, 'with geometry', e.members?.filter((m) => m.geometry?.length).length,
    'nulls', e.members?.reduce((a, m) => a + (m.geometry ?? []).filter((g) => g == null).length, 0));
}

// How up to date each mirror is (the app uses all three), and when the hole
// lines were last edited, to spot a mirror running behind.
const meta = await overpass(`[out:json][timeout:60];way["golf"="hole"](${b.minlat - pad},${b.minlon - pad},${b.maxlat + pad},${b.maxlon + pad});out meta;`, 'hole edits').catch((e) => ({ elements: [], error: e.message }));
const newest = meta.elements.map((e) => e.timestamp).sort().at(-1);
console.log('hole lines edited', meta.elements.map((e) => `${e.tags?.ref}:${e.timestamp?.slice(0, 16)}`).join(' '), meta.error ?? '');
console.log('newest hole line edit', newest);
// Each mirror's copy of hole 19's green area: its data date, and how many
// greens it has around holes 19-27 (the app may get any of them).
const g19 = `[out:json][timeout:60];way["golf"="green"](-27.4105,152.9505,-27.4020,152.9580);out meta;`;
for (const srv of SERVERS) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${srv}?${new URLSearchParams({ data: g19 })}`, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(90000) });
    const text = await res.text();
    let j;
    try { j = JSON.parse(text); } catch { console.log('mirror', srv, 'HTTP', res.status, 'not JSON:', text.replace(/\s+/g, ' ').slice(0, 400)); continue; }
    const base = j.osm3s?.timestamp_osm_base;
    const newestGreen = j.elements.map((e) => e.timestamp).sort().at(-1);
    console.log('mirror', srv, 'data as of', base, '| greens east of the clubhouse:', j.elements.length, 'newest edited', newestGreen, newest && base < newest ? '| BEHIND' : '', `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (err) {
    console.log('mirror', srv, 'failed:', err.message);
  }
}
