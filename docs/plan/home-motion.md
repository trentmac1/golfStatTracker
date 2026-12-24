# Home page: scenes, glass and scroll motion; Light and Dark themes (app 0.22.0)

## Decisions (24 Dec 2026)

- Trent asked for the rest of the app to match the Stats page's look (0.21.0, [stats-motion.md](stats-motion.md)), starting with the home page: a scrolling animation and glass boxes, at "MAX effort", premium and well done. Claude chose the scenes and the motion. Other screens follow later.
- Themes are cut to two: **Light**, the app's original Golf Tracker colours, and **Dark**, dark grey and blue. A phone or backup with one of the ten 0.14.0–0.21.0 themes lands on Dark if it was a dark one (Dracula, Monokai, Nord, Gruvbox Dark, Ubuntu) and on Light otherwise.
- Reduce Motion still turns all of it off (17 Dec decision): each scene stands as a finished picture and the page fades between them.

## What you see

The page opens on the course: its name in large letters that rise into place one by one, Start round (a gleam passes over it now and then) and Another course, over a drawing of the course's first mapped hole seen from behind the tee: fairway, bunkers, water, woods and trees from the hole map, the line of play dotting out from the tee, the 200, 150 and 100 m marks popping up and a chip with the hole, par and length. As you scroll, the view flies down the hole towards the green while the title drifts up and fades. Once the big buttons have gone, a slim glass bar slides down from the top with the course name and Start round.

Below, four parts, each with a title, a gap where its scene plays, then frosted-glass cards that slide up over it (the scene rides up with its title, then *parks*, moving more slowly than the page; the next part's scene fades in over it):

| Part | Scene | What moves |
|---|---|---|
| Scoring | An honour board (Light: mahogany and gold leaf; Dark: slate and silver) with the club's name and your best rounds | It swings up to face you as the part arrives; the rounds go up one at a time as if just lettered; light slides across the lacquer and a star glints. |
| Holes | A ring-bound yardage book open at your best hole: its sketch, line of play, distance ticks, note and a BEST stamp | The line draws in and BEST lands; as the cards start up, the page turns over to your worst hole and WORST lands. |
| Highlights | Down at the cup at golden hour, flag and stick, soft bokeh | A putt rolls in, dies at the hole and drops; sparks. |
| More stats | The clubhouse at sunset | The sun goes down as you read, the windows and path lamps come on one by one, then stars and fireflies; the page ends at night. |

Glass: the tiles, the best/worst hole cards (the hole and its numbers side by side, the details across the foot), highlight cards, the hole-by-hole strip, the score mix, Another course, the Continue round card, the slim bar and the tab bar. Numbers count up as they arrive; hole maps settle in; the strip's cells ripple in.

Colours come from the theme: Light is a summer morning (dawn sky, green course, gold sun); Dark is moonlit (navy sky, stars, blue-green course, a red sunset over the clubhouse).

The opening hole is drawn from OpenStreetMap when the course has hole maps, so it carries "© OpenStreetMap contributors (ODbL)" in the corner while it shows. A course with no hole map gets a hole drawn from its tee and green, or, with neither, a made-up par 4 (no credit).

## How it works

- `webapp/js/scrollfx.js`: the scroll engine, shared with the Stats page (moved out of `statsfx.js`): one `requestAnimationFrame` loop that runs only while something moves; `sceneMix` crossfades, `park`, reveals, count-ups, sheen, heading drift, idle pause, lite mode. New for the home page: `firstFrom` (where the second part's scene starts to come in; the home page holds its opening hole until the Scoring title is 62% of the way down, so the flight is seen in full), scenes with `sinks: false` (the opening hole flies on rather than sinking back as it's covered), and `onMeasure`.
- `webapp/js/statsfx.js` and `webapp/js/homefx.js`: each page's settings for the engine (what rises in, counts and catches the light). `homefx.js` also plays the opening (letters, buttons) and runs the slim bar.
- `webapp/js/views/homeart.js`: the five scenes as inline SVG on one fixed stage, coloured from the theme (`--hx-*`, `--hb-*`, `--yb-*`, `--cu-*`, `--dk-*` in `app.css`). The hole: `holeFrame` turns a course hole into local metres (tee at 0, 0, green straight up), `camera(L)` projects it so the tee sits at `TEE_Y` and the green at `GREEN_Y` whatever the hole's length; trees stand in woods on a jittered 10 m grid (`standingTrees`).
- `webapp/js/views/home.js`: the page (hero, the four parts, the slim bar). `webapp/css/app.css`: the "home page" block.

### When the moments happen

A scene's moment has to play while it's in the open: in the gap under its title, before the cards cover it. With `p` = screen heights scrolled since the part's title passed 35% of the screen, that's about p −0.15 to 0.2 (the scene is fully faded in at p 0). So: the yardage book turns its page over p 0 to 0.2, the putt drops over p 0 to 0.07, the clubhouse lights come on around p −0.2 to 0.1 (the sky darkens with `q`, how far through the part you are, so the page ends under the stars). The home page's title gaps are taller than the Stats page's (`clamp(200px, 34vh, 300px)`) for the same reason.

## Keeping it smooth

The Stats page's rules: only `transform` and `opacity` move, layers are promoted only while their scene is on screen, styles are written only when they change, the loop stops when nothing moves, ambient drift pauses after 14 s and in the background, and lite mode takes over if frames run slow. Measured in Chromium on the build machine while scrolling the whole page: 0.5 ms of script per frame (median; 1.3 ms at the 95th percentile), 2.6 ms and 7.1 ms with the processor slowed 4×; the Stats page measures about the same here (0.7 ms and 2.0 ms; 2.4 ms and 8.0 ms slowed). Not yet checked on the iPhone.

## Tuning

- The flight: `HOME_SCENES.course` (`span(scroll, 0, 0.62)`, scale to 1.95) and `firstFrom: 0.62` in `homefx.js`.
- The moments: the `span(p, a, b)` ranges in each scene's `update`.
- Room under each title: `.home-page .grp-hero` `padding-bottom` in `app.css`.
- The opening's timing: `opening()` in `homefx.js` and `DOT` in `homeart.js`.
