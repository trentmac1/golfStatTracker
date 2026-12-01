# Course search beyond OpenStreetMap (plan addition, 30 Nov 2026, app 0.9.5)

Problem: Minnippi Golf & Range (Cannon Hill, opened Sept 2023) didn't come up in Add a course. Search used only OpenStreetMap, and OSM has nothing for Minnippi (checked 30 Nov 2026: no `leisure=golf_course`, no greens or fairways, one cart path). A second bug: name matching needed every typed word to match, so "Minnippi Golf and Range" would miss "Minnippi Golf Course" even once it's mapped.

## What search does now

1. **OpenStreetMap** (Nominatim, Overpass fallback) and the **course server** run together. Results are merged, and a course found again within 1.2 km is listed once, with OSM preferred (`mergeCourseResults` in `greens.js`). Each result is labelled by source.
2. **GolfCourseAPI**: searched automatically only when neither of those finds anything and a key is set, because each search uses one of the 35 daily lookups. Otherwise a "Not here? Search GolfCourseAPI too (1 lookup)" button appears under the results.
3. **Not listed? Add it yourself** (`#/courses/add`, `addCourseView`): name (prefilled from the search), 9/18/27/36 holes, a crosshair on the satellite map (or GPS without a map). The course is created with guessed pars and sent to the course server straight away (`share.publishNew`), so the next player's search finds it. If someone already added it nearby under a similar name, the server returns theirs and its greens and card come in.

## Name matching (`nameScore`)

- Ignored words now include range, driving, public, centre/center, complex, inc, ltd, association (plus golf, club, course, country, links, the, and, resort). The server's `similarName` uses the same list.
- An extra typed word (a suburb, "brisbane") is forgiven when the name's first word matched, at a cost of 1 point each. "north lakes" still doesn't match "Rowville Lakes".

## Picking each kind of result

- **OSM**: unchanged (`addCourseFromMap`).
- **Shared**: `addCourseFromShared` makes the course with the server's hole count and pulls everything shared (`share.pullByKey`).
- **GolfCourseAPI**: `addCourseFromGca` creates the course at its location with the longest tee's hole count, checks the server for a twin within 2.5 km, then opens the tee picker (`lookupSheet` with `place`). Licence: the card and the location stay on the phone. `course.centreFrom = 'GolfCourseAPI'` makes `share.centreOf` skip that centre, so the course only reaches the server once a player places a green or tee.

## Courses not on OpenStreetMap

A course whose source isn't OSM and that has no hole maps shows a note on its screen, linking to the iD editor at the course (`osmEditUrl`). Drawing the boundary (`leisure=golf_course` + name) makes it searchable from OSM. Tracing greens and fairways then brings in hole maps, lies and green outlines via Get hole maps.

## Course server

`GET /api/courses?q=…` returns up to 500 courses (100 without `q`) for the app to match by name. Older servers ignore `q`, so the app still works before the Pi is updated (`git pull`, then `sudo systemctl restart golf-courses`).

## Tests

- `greens.test.mjs`: Minnippi name variants, suburb words, no false matches, and merging results.
- `server.test.mjs`: `?q=` listing; "Minnippi Golf & Range" found as the same course as "Minnippi Golf Course".
- Checked headlessly at iPhone 12 mini size: shared result → course page; GolfCourseAPI result → tee picker → rating, slope and tees filled; Not listed → 9-hole course created and posted to the server.

## Done when

- Minnippi can be found by name on Trent's phone (after he adds it or traces it in OSM), and a second phone finds it through the course server.
- A course found only in GolfCourseAPI can be added with its card, without its data reaching the server.
