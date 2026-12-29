# Each club's shot spread (app 0.33.0)

Where each club's full shots finish, drawn on the Stats page's Clubs and in each club's sheet. The maths is in `webapp/js/spread.js`, the drawings in `webapp/js/views/spreadart.js`.

## Decision

- 26 Dec 2026 (Brisbane): Trent said "Add each club shot spread, I dont want hole notes and game plan. Use max effort for planning and anywhere that it would be better." It's the "club dispersion" item from the premium ideas list (21 Dec: "a miss pattern chart for each club"; 24 Dec: "each club's spread of shots drawn on the Clubs page"). Hole notes and the course game plan are off the list: don't offer them again.
- The choices below were Claude's (Trent left the planning to it). Any of them can change once he's seen his own rounds in it.

## What it shows

**Stats › Clubs › Shot spread** (first in Clubs; the category's line is now "How far and how straight each club goes"). A driving range seen from above, you on the tee at the foot, chalk lines every 50 m (25 m for a bag of short clubs). Each club with 5 or more full shots is an oval in the aim circle's blue at its usual distance, as wide as its shots spread left to right and as deep as they spread long to short, both to the same scale. An oval sits left or right of the middle line by the club's average miss, and leans when its misses do. Ovals from fewer than 10 shots are dashed. Each club's name is in a tag beside its oval, alternating sides, with a line to it. Tap an oval or its name for the club's sheet. Under the range: the straightest and widest clubs for their length (three or more clubs with 8 shots or more), and the clubs not drawn yet with their shots so far. All of it is on the glass card, not on the scene, where the bag's shafts would run through the words.

**A club's sheet** (tap the club in the range or under Club distances) now opens with its **Shot spread**: every shot as a dot round the spot it was meant to finish (the cross), long up the page and right to the right, rings every 5, 10, 20 or 25 m (their distances on the emptiest diagonal), the oval over them, and Left, Right, Long and Short counts round the edge. White dots finished on the fairway or green, orange missed it, grey on a hole with no map to tell; wild ones are faded and left out of the oval; any off the drawing sit on its edge as rings. Tap a dot for the shot ("13 Dec · hole 7 · 135 m · 13 m right, 1 m short of the flag · rough"); tap again to let go. Under it: how wide and deep the oval is, where its middle is on average, and how many of the shots with a target finished short of it (or past it). A line says when it's the straightest or widest club for its length, and when it leans ("misses right go longer and misses left come up shorter"). Then the club's distances as before, and the shot list, where each shot now also says how far left or right it went when its result doesn't already.

Last 5 / Last 10 / All apply, as everywhere on the page. Reduce Motion: the ovals and dots are just there; otherwise the card rises in as its top reaches the screen and the range waits, empty, until most of it is in view (60% of it, or 55% of the screen when it's taller than that); then the ovals open out from the tee (shortest club first), and in the sheet the oval grows and the shots land, oldest first.

## How it's worked out

- **Which shots.** The ones that count for club distances (a club set; not the putter, a mishit, a penalty, a shot left out, or a last shot measured only to the green's middle), hit from 40 m or more from the green's middle (no green: 40 m or longer), and not marked as a chip by the short-game beta. Chips and putts have their own stats, and a 20 m chip isn't the club's spread.
- **The line it was hit along**, the first that applies:
  1. the aim circle that was up when it was hit (`holes[n].aims`, matched as the aim circle's own misses are: from within 15 m, up to a minute after the shot);
  2. a target tapped on the map;
  3. for a shot at the green (a par 3's tee shot, the last shot before putting, one that finished within 50 m of the green): the flag, where the putt tray's pin was placed, pressed on the tracker or found where you bent for the ball (0.36.0), else the green's middle;
  4. otherwise the hole's line of play, the shot's distance on from the nearest point of the line to where it was hit (tee shots on par 4s and 5s, layups). A shot more than 40 m off the line is left out: the line isn't the one it was hit along.
- **Left and right**: metres right of that line where it finished (negative left), as the approach misses measure it.
- **Long and short**: from the spot when the shot was meant to finish there (the aim circle's spot when it was for the club hit, a tapped target, the flag or green) and the club could get there; otherwise from how far the club usually goes. "Could get there": the spot is no more than 12% plus 10 m past the club's usual distance (a 7i that usually goes 136 m reaches 162 m). Past that it was hit as far as it would go, so it's measured against the usual. The usual is the middle of the club's shots in the spread, on the flat on courses with heights (as club distances count them); against it, a shot counts on the flat too.
- **Wild shots**: outside Tukey's fences (1.5 times the middle half past either quarter) on either left-right or long-short, and also at least 15% of the club's distance plus 5 m from its middle (a drive 37 m off, a 7i 25 m, a pitching wedge 20 m), so a few close shots don't make an ordinary miss look wild. Under 5 shots nothing is wild. Wild shots are drawn faded and left out of the oval.
- **The oval**: the spread of the club's other shots (their covariance, with a little added so shots in a line still give an oval), scaled so it holds 4 in 5 of them (the 80th percentile of how far out each one is in the oval's own terms). No axis under 2.5 m (GPS can't tell closer). From 5 shots, with at least 4 not wild. Its tilt is the misses' lean: up and right means the ones that go right also go long.
- **Straightest and widest for its length**: the oval's half-width over the club's usual distance, among clubs with 8 shots or more, when there are three or more.
- **Where it finished** (the dot's colour): on the green, or the fairway when it wasn't going for the green; a tee shot on a par 4 or 5 goes by the hole's fairway result (the player's tap, else the map). Missed: anywhere else. Unknown: no map to tell.

## Choices and why

- 4 in 5 (80%), the same share the aim circle is sized to (aim.md), so the two agree; Golf Pad's ellipse is also about 80%. Arccos draws about 68%.
- 5 shots for an oval and dashed under 10: an oval from 5 shots is rough, and the dashes say so rather than hiding the club.
- One scale both ways on the range, so a driver's oval is as much longer than a wedge's as it really is. The ovals sit at the usual distance; the sheet shows how they sit against the target.
- Not corrected for wind: the dots are where the ball finished. The aim circle's spot already allows for the wind when it was up.
- The range is the same mown green in both themes (dark enough for the orange of a miss to stand out: checked with the dataviz palette checker, 3:1 or better), with the aim circle's blue for the ovals.
- Nothing new in the CSV or the backup: it's all worked out from what's saved. The CSV's `long_m` and `right_m` already give long and short and left and right for shots at the green or a tapped target; the spread's other lines (the aim circle's, the line of play) aren't exported.

## What other apps do (looked up 25 Dec 2026)

- Arccos: a dispersion graph per club; dots coloured by strokes gained, the oval about 68% of shots ("typical spread"), outliers dimmed; drives against the fairway's middle, approaches against the line to the pin, depth against the target; a Spread figure and Tight / Average / Wide (support.arccosgolf.com articles 50225866664468, 50224967587860, 50225282052756; golf.com, "Arccos app update 2026").
- Golf Pad: club dispersions with dots, a heat map and an optional ellipse of about 80%, full-swing clubs only, wild shots filtered, a few shots needed first (support.golfpadgps.com, article 6000285290).
- 18Birdies: an aim point and accuracy for each club (18birdies.com, "shot dispersion insights").
- Shot Scope's numbers (via MyGolfSpy, "the stock yardage myth"): a 15-handicap hits only 14% of 7-irons within 5 yards of his average, which is why the oval's depth matters as much as its width.

## Files

- `webapp/js/spread.js`: `shotTarget`, `inSpread`, `landed`, `spreadPoints`, `usualDistances`, `fences`, `wildFloor`, `ovalFor`, `inOval`, `clubSpread`, `clubFamily`, `bagSpread`, `straightest`, `outOfReach`; constants `SPREAD_Q`, `MIN_OVAL`, `OFF_LINE_M`, `MIN_AXIS_M`.
- `webapp/js/views/spreadart.js`: `rangeSvg`, `clubPlot`, `shotCaption`, `stackLabels`, `edgeToward`, `sideways`.
- `webapp/js/views/stats.js`: `spreadCard`, `spreadBlock`, `pickShot`, `landSpread`, `rankClubs`; the club sheet (`clubBody`) reordered: spread, distance, shots.
- `webapp/js/statsfx.js`: `.spr-card` rises in, catches the light, and its ovals open out once most of the range is in view (an observer of its own, stopped when the page goes).
- `webapp/css/app.css`: the `spr-` block (after the club distances list), the glass list and its Reduce Transparency fallback.
- `webapp/tests/spread.test.mjs`.

## Ideas for later

- Faint past shots round the aim circle on the hole map, from the same points.
