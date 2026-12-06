# Hole maps from OpenStreetMap (plan addition, 13 Oct 2026)

Show each hole's fairways, tees, bunkers and water in the round previews and on the hole screen, with smooth outlines, and use them to tell where each ball finished: fairway, rough, bunker, water or green.

Decision (Trent): outlines are traced in OpenStreetMap, not in the app. Trent traces any missing holes in OSM's browser editor (iD) over the Esri or Bing imagery, which OSM is permitted to trace from. The app imports them. Everyone using the app benefits, and there's no imagery licence question.

## Data

- Overpass query for `golf=green|hole|bunker|fairway|tee|water_hazard|lateral_water_hazard` (`OSM_KINDS` in `webapp/js/greens.js`, and `analysis/greens/update_osm.py` for the bundled extracts). Credit "© OpenStreetMap contributors (ODbL)".
- Saved per hole as `features = {fairways, tees, bunkers, water, fetchedAt}`, rings stored as `[[lat, lon]]`. Like green outlines, they're not sent to the course server: every phone imports them from OSM.
- The bundled extracts for Ashgrove and Pine Rivers refresh automatically when `update_osm.py` changes on main ("Refresh course map data" workflow), or by running that workflow by hand after new tracing.

## Matching features to holes

Updated 1 Dec 2026 (app 0.9.6, after Keperra; see below). `holeLinesFromOsm` and `matchFeatures` in `webapp/js/holemap.js`, `matchGreens` in `greens.js`:
- Reading the data (`readOsm`): areas as closed ways or multipolygon relations (outer members joined end to end; inner rings kept as clearings for woods), greens and tees also as single points, hole lines as ways.
- Hole lines run tee to green. A line that starts on a green and ends 30 m or more from any is turned round (and reported).
- Line of play (`assignHoleLines`): a hole whose green the player placed (or another player shared) takes the line ending nearest that green, within 50 m, the number breaking ties (10 m), because mappers sometimes number holes differently from the card. Every other hole takes the line with its number: a green estimated from a hole line or the first ball on the green, or saved from an earlier map download, no longer stops it (it used to, when it was more than 50 m from every line end). Lines with no number go to holes still without a line whose green is within 50 m of the line's end. Without a hole line, tee to green.
- Green: the outline nearest the end of the hole's line (or the placed green), within 40 m. If there's none and the line ends inside an outline tagged `golf=tee` of 150 m² or more, that's taken as the green, mistagged. A green mapped as a point gives the green centre and an estimated oval.
- Fairways are matched through the hole lines (updated 13 Oct 2026): each fairway is scored against every hole's line by the metres of line running through it, plus, for a dogleg the line cuts across, the share of its edge lying within 30 m beside the line between the landing area and the green. It goes to the best-scoring hole only, so a neighbouring hole's fairway isn't pulled in. A fairway two holes really share (both lines run 40 m or more through it) goes to both. Minimum to match: 10 m of line through it, or 40% of its edge beside the line.
- Tees (1 Dec 2026): each tee box goes to the hole whose line starts nearest it, within 80 m, if it's within 25 m of the line and not far along it (or within 35 m of the start). A box two hole lines both start in goes to both. The hole's tee position (`h.tee`, used for the hole length and the tile) is the tee box the line starts in, else the start of the line, unless the player placed a tee (or another player shared one); it's marked `fromMap`. Bunkers: within 32 m of the line or 35 m of the green. Water: within 45 m of the line.
- Trees (1 Dec 2026): woods (`natural=wood`, `landuse=forest`, ways and relations), tree rows (`natural=tree_row`) and single trees (`natural=tree`) near each hole (70 m around its line), woods cut to that box. Stored as `features.woods`, `clearings`, `treeRows`, `trees`.

### Refreshing

Refresh hole maps fetches every golf feature in a box around the course's points and, new in 0.9.6, everything inside the golf course boundary that contains the course centre (Overpass `is_in`), so holes far from the points the course already had are no longer cut off. Trees come from a second request (woods, forest and tree rows in the box and anywhere inside the course boundary; forest relations cut to the box); if it fails, the rest still saves and the message says trees couldn't be fetched. Bundled extracts (Ashgrove, Pine Rivers) still supply the golf features; trees for them come from that second request.

Speed (app 0.9.7, 1 Dec 2026, after Trent found Refresh slow and Keperra's woods missing):
- The golf features, the trees and the LiDAR survey name are requested at the same time. The trees have until the green slopes are done to answer (up to 60 s); in 0.9.6 they had 20 s, after the golf features, and on a busy day (Overpass took 36 s for Keperra's trees on 1 Dec) they timed out, which is why the woods didn't show.
- Overpass mirrors are raced: the first gets 10 s (12 s for trees) to answer before the next is asked alongside it, or straight away if it fails; the first good answer wins and the others are cancelled. The mirror that answered goes first next time. Before, each mirror got up to 45 s in turn, twice.
- Mirrors can be months behind (0.10.1). Every Overpass answer carries the date of its data (`osm3s.timestamp_osm_base`). An answer more than 3 days old counts as a failure while another mirror might do better, and that mirror isn't remembered as the first to ask. Old data is used only if no mirror has current data, and then only if it's newer than the hole maps already saved (each saved map now records its data date, `dataAt`; older saves only have the fetch time). Otherwise the refresh changes nothing and says how old the servers' data is. Mirror order: overpass-api.de, kumi.systems, private.coffee.
- On a course added from the map, a tee without an edit time came from a hole line, so a refresh replaces it with the tee box (0.10.1). Placed tees have recorded edit times since October. Other courses keep the older rule (only tees within 3 m of a current hole line's start are replaced).
- Green slopes: a green whose outline hasn't changed keeps the heights it already has, so a second refresh only fetches greens that changed. The rest are fetched four at a time instead of one after another.

Greens and tees: estimated ones, and ones saved from an earlier map download (`fromMap`), are replaced by the map's; ones the player placed or another player shared (`h.edits`) never are. Front and back points worked out from a green that moved are worked out again (unless the player set them). Anything that looks mistagged is saved as `course.osmIssues` and listed under the hole previews.

## Smooth outlines

Mappers often trace with few points, which gives sharp corners. Every outline (greens included) is cleaned (repeated and near-duplicate points dropped), long edges are split into pieces of at most 30 m, then smoothed, so each corner is rounded over up to about 15 m either side:
- Maps: three rounds of Chaikin corner cutting (`smoothRing`). Straight edges stay put; only corners are rounded.
- SVG previews (hole tiles and the green preview): quadratic curves through edge midpoints (`smoothPathD`), the same curve Chaikin converges to, with far fewer points.

Lies are tested against the smoothed shapes, so what you see matches what's reported.

## Hole previews on the course screen (added 13 Oct 2026)

Each course's screen shows a tile for every hole, drawn from its map: tee at the bottom, green at the top, along the line of play (OSM's hole line, so doglegs bend; otherwise tee to green). Tiles show the fairway, tees, water, bunkers, green, the hole number, par and length. Tapping a tile opens that hole on the map editor. The round's hole tiles use the same drawing (`webapp/js/views/holeart.js`).

The line of play is saved with the hole map (`features.line`). Courses mapped before this change draw a straight tee-to-green line until Refresh hole maps is tapped.

Fairway estimate: a par 4 or 5 with no fairway mapped gets a rough fairway, drawn lighter with a dashed edge. It's a 30 m wide strip along the line of play, from where a typical drive lands (a third of the hole, 70–150 m from the tee) to 22 m short of the green, narrowing at the ends so they round off (`estimateFairway` in `holemap.js`). It's only for drawing: lies and the fairway result never use it. The note under the tiles lists which holes are estimated, as a list of what to trace in OSM.

## Trees (drawing only, 1 Dec 2026)

Trent asked for trees on the hole tiles and hole map, kept subtle so the fairway and green stand out, and for drawing only: ask him before trees affect lies or stats.
- 2 Dec 2026 (app 0.9.8): the flat fill was too faint. Trent chose style "D" from five mock-ups (flat, darker with an edge, rows of treetops, scattered treetops, hatched): woods drawn as scattered treetops seen from above, each a shadow, a crown and a highlight, on a dark base with a thin dark edge, clearings cut out, under everything else. One 28 × 32 m patch of 15 hand-placed treetops of different sizes repeats across each wood (an SVG pattern, so a wood costs a few elements, not hundreds). Tree rows: a treetop every 6 m along the row; single trees: one treetop each.
- Hole map: the same treetops (a pattern in a small hidden SVG that `map.js` adds once, about 1.6 px per metre, 80% opaque so the satellite photo shows a little), single trees as round treetops, tree rows as a line of treetop dots.
- `lieAt` ignores trees: a ball in the trees is rough, as before.

## Ball positions and lies

`lieAt(point, hole)` returns green, bunker, water, fairway, tee or rough. It returns nothing on holes without a map, rather than guessing; rough is only reported when the hole's fairway is mapped (or it's a par 3).
- Each shot gets `startLie` and `endLie` in `deriveHole`. A lie the player set on a shot still wins.
- Automatic lie while playing (added 13 Oct 2026): on a mapped hole (its own fairway outline, or a par 3, plus a green outline; `holeMapped`), marking a shot sets its lie to fairway, rough or bunker from where the ball is (`applyAutoLie`). The toast says "Shot 2 marked from the rough", and the shot sheet shows the lie with a dashed outline and "Marked from the course map". Dragging the shot re-marks it. Tapping a lie makes it the player's, and the map never changes it after that. The tee shot stays Tee, and a ball on the green, a tee or in water is left unmarked. Shots marked before the hole map was downloaded are marked when the hole is next opened. Lies tapped in by hand in older rounds are kept.
- Shot lists (hole screen and round review) show where each shot finished. Hole tiles and the review map colour each ball position by its lie.
- Fairway result: the player's Hit/Left/Right tap wins; otherwise the drive's finish on the map decides (fairway = hit, otherwise left or right of the line to the green). This replaces the 15 m guess from a tapped target where a map exists.
- Strokes gained uses the mapped lie for each shot's start.

## Limits

- Lies are only as good as the GPS (about 2–3 m from the phone or L76K). A ball within a couple of metres of a fairway or bunker edge can be reported either way; the shot can be dragged to correct it.
- A ball on a neighbouring hole's fairway counts as rough, since only the hole's own fairways are checked.
- Fringe isn't mapped separately; a ball just off the green shows as rough.
- Rounds already played pick up lies once the course's hole maps are downloaded (Courses → the course → Refresh hole maps and green slopes).

## OSM coverage, South East Queensland (13 Oct 2026)

Counted with `analysis/probe/osm_coverage.py` (run by the "OSM coverage" workflow). Features are assigned to courses by bounding box, so counts near shared boundaries are approximate.

Greens and fairways mapped (about a full course):
Brookwater, RACV Royal Pines, Coolangatta & Tweed Heads, Nudgee, Palmer Gold Coast (Robina Woods), Howeston, Pines Course, The Grand, Ashgrove, Carbrook, Palmer Colonial, Royal Queensland, Pacific, Wynnum, Lakelands, Palm Meadows, Brisbane Golf Club, St Lucia Golf Links, Caboolture, Emerald Lakes, Glades, Nambour, Tallebudgera, Mount Coolum, Pine Rivers, Sandy Gallop, Gold Coast Burleigh, Redcliffe, Kooralbyn Valley, Links Hope Island.

Partly mapped: Pacific Harbour (fairways, 12 greens), Palms Course, Lowood (about half), Oxley Golf Complex Corinda, Redland Bay, Surfers Paradise, Oxley (greens but few or no fairways).

Greens only, fairways to trace: Meadowbrook, Southport, Sandgate and Bulimba (9 holes), Jindalee and Wantima (a few holes).

Not mapped beyond the boundary or hole lines: Keperra, Indooroopilly, Virginia, Beerwah, Maroochy River, Caloundra, Gailes, Bribie Island, Headland and others.

## Keperra (1 Dec 2026)

Trent mapped Keperra's front nine (holes 1–9: hole lines with ref and par, greens, fairways, tee boxes, bunkers, water, woods) but the tiles showed only some of it. The "OSM course dump" workflow (`analysis/probe/osm_course_dump.mjs`, the app's own queries) saved Keperra's Overpass response to the `osm-dump` branch; a trimmed copy is the test fixture `webapp/tests/fixtures/keperra-osm.json`, with a test per hole (`webapp/tests/keperra.test.mjs`).

What the data showed:
- Every hole line 1–9 has its number and par, runs tee to green, and ends inside a green outline, except hole 6.
- Hole 6's green (401 m², bunkers either side, the line ends in it) is tagged `golf=tee`. To fix in OSM: change it to `golf=green`. The app now treats it as the green meanwhile.
- Hole 3's green is an older outline (way 1411750171), fine.
- Keperra also has 18 older hole lines numbered 10–27 (from an earlier mapper, no greens, crude), plus older tee and pin points at their ends. So a course added from the map has 27 holes.
- No greens, fairways or tees are relations. The woods Trent mapped are `natural=wood` ways (7 near the course, 9 in a wider box) plus 54 single `natural=tree` points (older mapping, mostly around holes 10–27). A large forest relation (8534563, 14 members) reaches the west edge of the course; Overpass returns it cut to the box (members with null points), so the app leaves it undrawn rather than closing it with a straight edge.
- The app's two queries were run against the real servers by the dump workflow (1 Dec): golf features 86 KB in 29 s, trees 112 KB in 36 s, after several mirrors timed out. The fixture comes from that response.

Why the tiles were wrong: a course added before holes 1–9 were mapped got positions only from lines 10–27, which lie east of the front nine. Refresh hole maps fetched OSM only within about 400 m of the course's known points, so the western holes (2–6) were cut off or only partly downloaded. Re-running the old code on the fixture with that course reproduces the report for holes 1, 2, 4, 6, 7, 8 and 9. It doesn't reproduce the straight dashed fairways on 3 and 5, which need a tee and green on those holes from somewhere else (placed by hand, or from an earlier refresh); the new matching gives them their mapped line and fairway whatever their old green was. The other suspects checked: ways only (true, but nothing at Keperra is a relation), refs required (all of 1–9 have them), the 40 m and 50 m limits against an old green (fixed: estimated and old map greens no longer block a hole's numbered line), tees within 20 m of the line (relaxed: side-by-side boxes).

After the fix, on a course built from the map and on one saved before holes 1–9 were mapped: every hole 1–9 gets its green, its fairways (none on the par 3s 6 and 8; hole 4's approach strip), its tee boxes and a tee from the map; doglegs 3 and 5 follow their line and nothing is estimated.

### Holes 19–27 not updating (6 Dec 2026)

Trent mapped holes 19–27 (greens, fairways, tee boxes; 1–2 Dec) but Refresh hole maps didn't pick them up. The OSM data was right: the dump on 6 Dec matched all 27 holes (fixture `webapp/tests/fixtures/keperra-osm-dec6.json`, test "Holes 19-27"). The cause was a mirror. `overpass.private.coffee` answered in about a second with data from 31 May 2026, so it won the race and the app saved six-month-old data; it would also have wiped holes 1–9 on another refresh. `overpass.kumi.systems` returned HTML error pages with status 200, and `overpass-api.de` was current but often busy (502). Fixed in 0.10.1 (above). Hole 21's old tee sat on the start of the old hole line, which Trent redrew, so it was kept as if placed; also fixed. Hole 6's green is now tagged correctly. Lines 10–27 still have no `par` tags (the app uses the scorecard or its estimate).

## Done when

- Ashgrove and Pine Rivers hole tiles show fairways, bunkers, water and smooth greens, on both the course screen and the round summary.
- A course with no fairways mapped shows an estimated fairway on every par 4 and 5.
- On a played round, at least 15 of 18 drives are labelled with the lie Trent saw on the course.
