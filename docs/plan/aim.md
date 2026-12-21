# Club and aim recommendation (20 Dec 2026, app 0.17.0)

Trent asked (20 Dec) for a club and aim recommendation on the round screen: an aim circle as big as his miss with that club (outliers removed), real wind, sensible layups on long holes (big parts of the fairway, short of hazards he can't carry), and a circle he can drag that switches club and resizes with distance. He asked Claude to make its own assumptions; they're listed here so he can change any of them.

## What it does

- The hole map shows a dashed light-blue circle where the ball should finish, labelled with the club, a dotted line from the player to the aim point, and (in a crosswind) a small white ring upwind of the circle: aim there. A card at the bottom of the map gives the club and its miss (±m), the distance, "plays" distance when the wind changes it, a tag (*lay up*, *green*, *part shot*, *stretch*, *moved*), and the wind (km/h, arrow on the map, into/helping, from the left/right, how far to aim off).
- Drag the circle: the club follows the distance (wind and lie allowed for) and the circle resizes. Tap the club for the club list (distance, miss, how many of your shots it's based on) to pick one by hand. **Auto** goes back to the recommendation. Walking more than 25 m from where you moved it also goes back.
- The new map button (dotted target, under the green preview button) turns it on and off (setting `aimOn`, on by default).
- From the tee with no GPS on the hole it plans the tee shot from the tee; with shots marked and no GPS on the hole it hides. Hidden on the green.
- With the circle up on a long hole, the map is framed from the player to just past the circle (still facing the green).

## Assumptions (Claude's, 20 Dec)

- **Club distances**: total distance (to where the next shot was played), the shots that already count for club distances (no mishits, penalties, *Leave out of club distances*, putter or green-centre guesses), all rounds on the phone. Outliers dropped with Tukey fences (1.5 × IQR beyond the quartiles; needs 5+ shots). The distance is the median, blended with a typical distance (2 shots' worth of weight). Typical distances: a mid-handicap table (Dr 210, 7i 133, PW 103, SW 80 …), scaled by the median ratio of Trent's own clubs with 3+ shots to the table.
- **Miss (circle radius)**: the 80th percentile of misses with outliers dropped, the larger of left/right and long/short. Left/right needs to know what the shot was aimed at: the aim circle up when it was hit (saved on the hole as `aims`, matched by position within 15 m and time), a target tapped on the map, the green for approaches, or the line of play at the shot's distance for par 4/5 tee shots. Long/short is the spread of the club's distances around its median. Each blends with a typical miss (7% of distance + 3 m sideways, 5% + 3 m long/short) worth 4 shots, so a club with little data isn't wildly small or big.
- Part shots (more than 12% under the club's distance) shrink the circle in proportion (to 55% at most); wind grows it 2.5% per m/s (up to 40%).
- **Wind**: Open-Meteo's current 10 m wind and gusts for the course centre (not the phone's position), every 10 minutes while the hole screen is open, saved on the round as `windLog` (in backups, not on the course server). Gusts count 30%. Into the wind +2.2% per m/s, downwind −1.1% per m/s, crosswind drift 1.3% of the distance per m/s (rules of thumb: about 1% per mph into, ½% per mph down). Readings older than 90 minutes aren't used; with none, the round's *Wind* choice gives a strength (calm 0, light 3, breezy 6, strong 10 m/s) with no direction, which only grows the circle.
- **Lie**: from the hole map; distance from the rough ×0.93, bunker ×0.85, trees ×0.8. Driver only from the tee.
- **Choosing**: every club at full distance in directions 36° either side of the green (4° steps), plus going for the green when the longest club reaches it (within 5 m). Each is scored by expected strokes to hole out (Broadie's baseline in `sg.js`) averaged over 19 points spread over its circle: fairway, rough, bunker, trees ("recovery"), water (penalty + rough), green (putts). Points more than 40 m off the line of play count as trees. On holes with no fairway mapped, a 30 m strip along the line counts as fairway. The lowest wins, with a tiny nudge towards straighter lines.
- Not used: temperature, the pin (distances are to the green centre), out of bounds (not on the map), other holes' fairways.

## Uphill and downhill (21 Dec 2026, app 0.18.0)

Trent asked (21 Dec) for plays-like distances for uphill and downhill, used by the aim circle too.

- **Heights**: one grid of QldDem (the bare-ground LiDAR the green slopes use) over the whole course: every tee, green, front/back, line of play and mapped fairway, tee, bunker and water, plus 60 m, at 4 m a cell or coarser so it's at most 450 × 450 cells (one `exportImage` request). Saved as `course.terrain` (whole decimetres packed in a base64 string of 16-bit numbers, ~0.5 MB for a big course). In backups; never sent to the course server. Fetched with Get/Refresh hole maps when the green slopes worked (so Queensland), kept on later refreshes while it still covers the course. Courses with green slopes but no terrain (from before 0.18.0) get it once per app session in the background when a hole opens.
- **Maths** (Claude's assumption): TrackMan's "1 to 1" rule. Target above you: +1 m per metre of rise. Below you: −0.8 m per metre of drop (going down, the ball lands at a shallower angle, so it gains a little less than it loses uphill; Blue Tees and others say the full drop is too much). Rises over 40 m are capped (bad data). Plays like = (distance + elevation) × wind factor, then ÷ lie reach for the club.
- **Where**: under the centre distance (*plays 162* and *↑12 m*; shown when the plays-like distance is 2 m+ off or the rise or drop 1 m+), on the measure card (to the point and on to the green) and on the aim card. The aim circle chooses the club for the plays-like distance; a full club's spot is found in a few steps (where it lands sets the rise), so downhill tee shots go further and uphill ones shorter.
- Not allowed for: the player's own height above the ground (the same everywhere), the ball's lie on a slope (stance), and GPS height (too rough; the map height under the GPS position is used).
- 21 Dec, app 0.19.1: Keperra (27 holes) got no heights. The grid (450 × 289 cells) was packed with `Math.min(...heights)`, which throws past ~65,000 arguments (Safari's limit; Node overflows too), so it was never saved; Ashgrove's grid is small enough. Fixed with a loop. Also: the grid comes in tiles of at most 150 × 150 cells, 3 at a time, 30 s each with a second try (lost tiles leave a `partial` grid, fetched again later); heights are fetched even when the OpenStreetMap part of a refresh fails (Trent: refreshes often time out on 27-hole courses); points over 4 km from the course's middle are left out of the box; the background back-fill runs for any Queensland course without heights (not only ones with green slopes) and tries again 2 minutes after a failure; the course screen shows whether heights are saved, with *Get heights*; Trent asked (21 Dec) for the Refresh button to turn into a progress bar while it runs (*Get heights* too).
- 21 Dec, app 0.20.0: Trent asked whether club distances should allow for slopes now heights exist. Yes: `deriveHole` (given the course's heights by `deriveRound`) gives each shot with a real finish its `rise` and `flatDist` = distance + `elevationAdjust(rise)` (the same rule as plays-like, so the two agree). Club distances, the club trend and its shot list, and the aim circle's club model (`clubShots`) use `flatDist` where it exists (`clubDist` in stats.js); driving distance and the shot's own distance stay as measured. The CSV adds `rise_m` and `flat_distance_m`. Wind isn't taken out of club distances (possible later from `round.windLog`).
- Code: `webapp/js/terrain.js` (fetch, pack, `heightOf`), `elevationAdjust`/`playsLikeTo` in `aim.js`, `height` passed to `planTo`/`fullSpot`/`autoPlan`. Tests: `tests/terrain.test.mjs`.

## Code

- `webapp/js/aim.js` (pure; tests in `tests/aim.test.mjs`): `clubShots`, `clubModel`, `windEffect`, `planTo`, `autoPlan`, `recordAim`, `aimFor`.
- `webapp/js/wind.js`: Open-Meteo fetch, parsing, the round's wind log and fallback.
- `webapp/js/views/hole.js` (*club and aim* section) draws it; styles under `/* club and aim */` in `app.css`.

## Next

- After a few rounds with it on, check the circle sizes against where shots finish and tune `MISS_Q` and the priors.
- Possible: fill the shot's club from the aim's club when the player doesn't set one (asked first: it would change club distances).
- Possible: temperature in "plays like".
