# The hole review: the hole as a model, the shots replayed, glass (app 0.27.0)

## Decisions (24 Dec 2026)

- Trent asked to "update the last page in the same style" as the Stats, Home, Rounds, round, Courses and Backup screens ([stats-motion.md](stats-motion.md), [home-motion.md](home-motion.md), [rounds-page.md](rounds-page.md), [round-screens.md](round-screens.md), [courses-page.md](courses-page.md), [backup-page.md](backup-page.md)), at "MAX effort", looking "premium and well done". Read as the one screen left without the look: the **hole review** (`#/round/<id>/review/<hole>`), opened by tapping a hole on a past round's scorecard, or a play or highlight on Home.
- Claude chose the scenes and the motion. The review is read after the round, not on the course, so it gets scenes like the other pages. Reduce Motion stands both scenes still with every shot and putt drawn.
- Nothing about the hole's data changed: the same shots, numbers, map and putt tray, and editing the tray still sets the hole's putts.

## The screen

A glass *Round* pill (*Home* and *Round* when opened from Home), the previous and next hole as glass circles, the course and day, **Hole 7** rising letter by letter, and the score as a medallion that drops in and rings itself in the score's shape (a circle under par, a square over, double for two or more) with its name under it (*Double bogey*). *Par 4 · 318 m · Index 13*.

Behind it, **the hole as a model**: drawn from its map (fairways mown in stripes, the rough in bands, tees, bunkers, water, woods, the green with its fringe and mowing, the course's heights in relief where they're saved, and the holes around it), tilted back like a model on a table and turned a little so the shots' arcs read. As the page opens the shots fly up it one after another: each ball climbs off its spot with its shadow running along the ground under it, lands with a ring, runs out and leaves its arc, and a tag pops up where it stopped (*Dr · 231 m*). Then it rolls into the cup and *2 putts* shows by the flag. The whole replay takes at most 6 seconds; **Replay** plays it again. As you read down the shots the view eases towards overhead.

Over it, as glass:

- **The hole's numbers**: putts, fairway (par 4s and 5s), green in regulation and penalties, counting up.
- **Strokes gained vs tour**: the hole's total and a bar for each kind of shot it had (off the tee, approach, around the green, putting), growing from the middle, green for better than tour and red for worse. What it means is behind the *i*.
- **Shot by shot**: each shot's number, club, distance with a bar against the hole's longest, where it finished as a lie chip (*Fairway*, *Rough*, *Green*) with the result (*Short-left 22 m*), penalties and mishits, uphill or downhill, and its strokes gained; then *Then 2 putts*, which takes you down to the green.
- **On the map**: the satellite map facing down the hole with every shot, as before; it sits still in its card so the page scrolls past it, and the corner button opens it full screen to look round (*Done* to close).

Scrolling on **dives onto the green**: the hole grows about its green while the green's own scene comes in shrunk to match, so the two greens meet and you land on it close up, at the angle the view had eased to. Under **On the green** (*2 putts · first 4.8 m, left 2.4 m short*), the approach drops in and hops, each putt rolls along its line from the putt tray to the next with its numbered marker popping up, the lengths tag beside the longer ones, and the last one drops with a ring. Then the putt tray as glass (edits redraw the green behind it and the putt tag at the cup on the hole above), **Up next** with the next hole's drawing and score (or *Back to the scorecard* after the last), *Scorecard* and *Edit hole*, and the credits.

Holes with no map or green get the glass without the scenes (and no gaps waiting for them). Holes with no shots marked draw the hole with nothing to replay.

## How it works

- `js/views/review.js` is the page (its `holeThumb` and `holeGrid` are the scorecard's hole tiles, unchanged); `js/reviewfx.js` holds its scroll settings for `js/scrollfx.js` (reveals, count-ups, the rows rippling in, the bars growing) and `reviewOpening` (the title, the medallion and its ring).
- `js/views/reviewart.js` draws the scenes on the 600 × 844 board the other pages use. `holeAxes` sets up hole metres with the green at the middle and play running up the board, turned by `YAW` (22°). `fitHole` fits the hole into `HOLE_FRAME` (under the title, above the first card) and the green into `GREEN_FRAME`; `camera(fit, phi)` puts a point h metres up on the board at a tilt (heights drawn 1.4 times life so arcs read).
- The ground is one flat SVG drawing from above (`groundSvg`, with `groundBox` making sure it runs past every edge a phone shows wherever the page moves it), squashed by the tilt with a CSS `scaleY(cos φ)`: an exact tilt for a view from far away, sharp, and free to move. What stands up off it (a ball in the air, its arc, the flag) is worked out for the tilt (`flight`, `loft`, `replayPlan`) and drawn over it, so only the tilt from 42° to 27° re-places it.
- The dive (`dive(link, e)`) moves and scales each scene about its own green so the two greens sit on each other all the way at the same size; the green's ground fades out at its edges so it melts into the hole's while small. The scenes have no backing of their own, so the hole shows round the green as it comes in; the haze over the far side (`.rw-sky`) stays put over both.
- `puttPlan` turns the putt tray (`trayFor`, `displaySpots`) into the green scene's putts and their timing; `setPutts` redraws them after a tray edit (now, or the next time the green shows).
- The engine gained `hold(ms)` (a scene that plays by itself after the page's first 20 seconds, such as a replay, keeps frames coming) and `settles: false` (a scene that does its own move doesn't also settle from closer).
- Tags are laid out once at the opening tilt (`tagLayout`): to the side of each finish, never on another tag, the flag or off the screen; the putts' tag can drop under the cup.
- Class names are the page's own (`rv-`, `rw-`, `rvs`); a test checks the review's markup uses no class another page styles bare (the putt icon had first picked up the Rounds page's falling petals from `.pt`).
- The woods' treetops are a repeating pattern, which cuts off whatever runs over its patch's edge: drawn big (the green close up) that showed as straight seams through the trees. `wrapTrees` (views/holeart.js, and its copy in map.js) brings a treetop that runs over one edge back in at the other, which also tidies the hole tiles and the hole map.
- The review draws a hole's neighbours too, and each hole keeps only the woods in a box round its line of play (holemap.js `treesNear`). Drawn hole by hole, the edge where one hole's box cut a wood ran as a line through the next hole's trees. `treeLayer(…, { union: true })` draws them all as one: every wood wound one way and every clearing the other, filled nonzero (overlapping woods join, clearings still cut out), with the edge under the fill so it only shows on the outside. One hole on its own (the tiles) is drawn as before.

## Checked

In Chromium at iPhone 12 mini size: Light and Dark, Reduce Motion, 700 points tall (Bluefy) and 812, par 3s, 4s and 5s, a hole with no shots, a hole with no map or green, opened from Home, the map full screen and back, Replay, adding a putt in the tray (the green and the hole's tag follow); the dive and the putts looked at frame by frame (they caught a pale wash round the green as it came in, tags on the flag, putt markers on top of each other, the green sitting under its title with Reduce Motion, an error when a putt was added before the green had shown, seams through the trees, and a line through them where one hole's woods met the next), and a slow-motion film of the whole page. `tests/reviewpage.test.mjs`. The satellite tiles can't load here, so the map card shows dark in the screenshots. Not yet on the iPhone in Safari or Bluefy.

## Next

- Trent: try the hole review on the iPhone, in Safari and in Bluefy: open a few holes from a past round's scorecard and from Home, watch the replay, scroll down onto the green, edit a putt in the tray, step to the next hole.
