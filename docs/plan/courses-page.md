# The Courses pages: the atlas, the compass chart and glass (app 0.25.0)

## Decisions (24 Dec 2026)

- Trent asked to "update the course page with the same style" as the Stats, Home, Rounds and round screens ([stats-motion.md](stats-motion.md), [home-motion.md](home-motion.md), [rounds-page.md](rounds-page.md), [round-screens.md](round-screens.md)), at "MAX effort", looking "premium and well done". Taken to mean the Courses tab and every screen it opens, so nothing there is left in the old style: the list with Add a course, a course's own screen, *Not listed? Add it yourself* and the map editor (*Place greens on the map*).
- Claude chose the scenes and the motion. The list and a course's screen are read like the other pages, so they get scenes: a survey plate of the course behind the glass (an atlas), and a compass chart for finding courses. The map editor is used on the course too, so like the hole screen it gets glass but no scenes, and moves only when you do something.
- Nothing about what's saved or found changes: search (OpenStreetMap, the course server, GolfCourseAPI), *Courses near me*, adding, hole maps, heights, *From other players*, the scorecard lookup, rating and slope, pars and stroke index, home course, renaming, the holes count (still protected when rounds use the holes) and delete all work as before.
- The chart's true-to-scale range is set by the courses within 60 km of its centre (you, once the phone knows where you are, or the home course), so a holiday course 100 km away goes out on the squeezed band instead of crowding the Brisbane courses into the middle.

## The Courses list

It opens with the title rising letter by letter: *7 courses · 126 holes*, **Courses**, the home course with a star, and a glass **Add a course** button that glides down to the search.

Behind it is the **atlas**: a plate of the course whose card is in the middle of the screen, as a survey map. The course from above (woods, trees, fairways, water, tees, bunkers, greens, hole numbers) on paper with lines of latitude and longitude labelled in degrees, minutes and seconds, a north arrow and a scale bar. A course with saved heights (Queensland) has its ground drawn too: shaded relief lit from the north-west and contour lines at a round interval, every fifth one heavier. The plate draws itself in hole by hole; the ground arrives just after it (worked out while the phone is idle, about 10 ms a course). Scroll the list and the plate changes to the course you're reading, fading across and drawing in again, after a short wait so a fling past a card doesn't flicker. A course not on the map yet shows a pin. "© OpenStreetMap contributors (ODbL)" and "Heights © State of Queensland" show small above the tab bar while a plate that uses them shows.

The cards are frosted glass: a small map of the course (or a pin), its name, *Home*, holes, par and length (*18 holes · Par 70 · 5,762 m*), tags for what it has (*Hole maps*, *Greens 18/18*, *Heights*, *Not on the map yet*) and the rounds played there, counting up.

**Add a course** has the compass chart: a compass card centred on you once the phone knows where you are (otherwise the home course), with rings true to scale out to a round number past your nearby courses, then 100 and 1,000 km squeezed towards the rim, a flag on each of your courses with its short name (the home course's in the flag colour) and a slow radar sweep. It opens as it arrives: the rings spread, the card turns to north, the rose spins in and the flags go up one by one. Searching sweeps the beam faster; *Courses near me* sends rings out from the middle while it finds you, then centres the chart on you. Each result gets a numbered pin that drops onto the chart where the course is, matching the numbered rows below the search, and your own flags step back while the pins are up. *Not here? Search GolfCourseAPI too* and *Not listed? Add it yourself* sit under the results.

With no courses at all the page opens on *Start here* over the chart and the search.

## A course's screen

A glass *Courses* pill, a line saying where the course came from and its size (*Home course · 18 holes*, *From OpenStreetMap · 27 holes*, *Added by you*), the name rising letter by letter with a pencil to rename it (a glass sheet), and *14 rounds here · last 25 Nov*.

Behind it, the course's plate, bigger, with a light for each hole: as the hole tiles pass the middle of the screen their holes light up on the plate (gold in Light, blue in Dark) and the rest dim. Once the cards further down are up, the plate fades back into the paper.

Over it, as glass:

- **Par, Metres, Rating, Slope**, counting up, and the *Home course* switch.
- For a course not on OpenStreetMap, the note on how to draw it there.
- **Maps and data**: a row each for *Hole maps and green slopes* (Get or Refresh), *Heights* (Get, Retry, or a tick when saved), *From other players* (Get, then Update) and *Place greens on the map* (how many are placed). A row's button turns into its progress bar while it runs.
- **Hole by hole**: the hole tiles, each wiping in, with anything mistagged in OpenStreetMap behind the info button.
- *Holes on the course*, *Scorecard* (Look up scorecard), *Rating for handicap*, *Pars and stroke index* (rows ripple in) and *Delete course*.

## Not listed? Add it yourself

The same title, a smaller compass chart in the opening, then glass cards for the name and the number of holes, the map with the cross, and *Where I am* / *Add it here*.

## Place greens on the map

The satellite map fills the screen under a glass header (the hole, its par and the course, with previous and next) and a glass tray. The cross sits in the middle of the part of the map you can see, and holes are framed to fit between the header and the tray. The tray's buttons carry the marks the map draws: *Green centre* with its flag, *Tee* as the tee block, *Green front* and *Green back* as the edge dots; then *Use my position for the green centre*, *Clear hole* and *Done*. The cross rings when a spot is saved, and the hole length sits on a glass chip.

*Reduce Motion*: the plates and the chart stand still, drawn in full, with the chart placed in its opening; nothing counts or slides. *Reduce Transparency*: solid cards.

## Fixed on the way

- The green's flag on the hole map: since 0.21.0 a style for the Stats page's waving flags also matched the map's flag marker and replaced its position with the wave, so the flag was drawn in the map's top corner, out of sight. On the hole screen that meant the green centre couldn't be dragged; the hole review and the map editor lost the flag too. The scenes' flag style now only matches the scenes' flags.
- Counting numbers keep their thousands separators (a course of 6,012 m counted up to "6,12 m").

## How it works

- `webapp/js/views/coursemap.js`: the course drawn from above, shared with the scorecard's map (`mappedHoles`, `canDraw`, `fitCourse`, `courseMap`, `lineMetres`, `simplify`).
- `webapp/js/views/coursesart.js`: `courseFacts` and `shortName`; the ground (`coarseGrid` reads the saved height grid at up to 150 cells a side, `contourStep`, `isolines` by marching squares, `reliefData`, `reliefImage` for the shading on a canvas); `graticule` and `scaleBar`; plates (`plateData`, `plateHtml`, `addGround`, `showPlate`, `lightHoles`), each drawn once per course and frame and kept; the cards' maps (`thumbSvg`); the chart (`chartRange`, `chartRadius`, `chartRings`, `chartLayout` with labels kept clear of each other, the compass and the rose, `chartHtml`, `redrawChart`, `setSearch`, `pinSpots`, `showFinds`); the stages and `COURSES_SCENES` (the plate rides in with its opening then all but stops; the chart keeps nearly with the page, since the search is at the page's foot).
- `webapp/js/coursesfx.js`: the pages' settings for the shared engine (`scrollfx.js`): reveals, sheen, count-ups, the openings, and the card maps' iris, the facts' stagger, the tool rows, the tiles' wipe and the table's rows.
- `webapp/js/views/courses.js`: the four screens. The list's plate follows the card mid-screen, measured by layout so a card still sliding in counts where it will settle; the ground is worked out in idle time.
- `scrollfx.js`: count-ups keep thousands separators.
- `app.css`: the block *courses: the atlas, the chart and glass (0.25.0)*.
- Class names to avoid: `.map` (Leaflet's container) and `.flag` are global, so the cards' tags are `t-map`, `t-ok`, `t-part`, `t-warn`, and the scenes' flag style is `i.flag`. The pages' own classes start `cl-`, `cc-`, `ce-`, `ad-`, `mx-`, `cp-` (plates) and `ch-` (chart).
- Tests: `tests/coursesart.test.mjs`.

## Checked

In Chromium at iPhone size, Light and Dark: the list (mapped courses, one with 27 holes, a 9-hole course, courses not on the map), a search with results and *Courses near me* (with pretend answers, as the search services can't be reached from the sandbox, and a pretend position), no courses at all, a course's screen (mapped, not mapped, 27 holes), renaming, *Add it yourself*, the map editor, Reduce Motion. Slow-motion films of the list (with a search) and of a course's screen, looked at frame by frame. Satellite tiles can't load in the sandbox, so maps show dark there. Home, Stats, Rounds, a scorecard and a hole review checked again. Not yet on the iPhone in Safari or Bluefy.

## Next

- Backup in the same style.
