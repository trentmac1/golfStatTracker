# A round's screens: the scorecard and the hole screen as glass (app 0.24.0)

## Decisions (24 Dec 2026)

- Trent asked for the scorecard page and the in-round page next, "with the same style" as the Stats, Home and Rounds pages ([stats-motion.md](stats-motion.md), [home-motion.md](home-motion.md), [rounds-page.md](rounds-page.md)), at "MAX effort", looking "premium and well done". Taken to mean the scorecard wherever it shows (a round in progress, and a past round opened from the Rounds page, which settles the "Viewing" question from [rounds-page.md](rounds-page.md)) and every screen used while playing: the hole screen, its sheets and the hole review of a past round, which is the same screen.
- Claude chose the scenes and the motion. The scorecard is a page you read, so it gets scenes like the other pages: the day the round was played at the top, and the course from above with the round drawn across it further down. The hole screen is used on the course, one-handed, in sun, so it gets no scenes and nothing that moves by itself: the map stays full-bleed and in charge, the controls sit on glass over it, and the only motion answers something you did or a new GPS reading.
- Nothing about what's recorded changes: marking, syncing, the putt tray, conditions, notes, export and the hole review work as before.
- Later on 24 Dec Trent asked for the **On green** button to come off the hole screen, as he doesn't use it. Mark ball now spans the sheet. Rounds that already have a ball marked on the green keep it (the map still shows it, and it still measures the last shot and starts the putt tray). Without it, the last shot is measured to the green's centre, and where an approach finished comes from the next marked shot or the first putt placed in the putt tray, as it already did for his rounds. A hole with no green gets one mid-round from Mark green on the hole map (at the cross or where you're standing), and an approximate green is fixed by dragging its flag.
- 25 Dec (app 0.32.0): the hole screen moves on to the next hole by itself, with *Back to 5* in a glass note at the foot of the map, and shows a shot that could be either hole on both (a dashed ring and *or 6?* on one, a dashed **?** on the other); the shot sheet has a **Hole** row; the scorecard lists those shots and, for a finished tracker round, has *Check shots are on the right holes*. See [hole-tracking.md](hole-tracking.md).

## The scorecard (a round's own page)

It opens on the fairway from the Rounds page, under the jacaranda, in the season the round was played, in the round's weather:

| Weather | The scene |
|---|---|
| Normal (or not set) | As on the Rounds page |
| Rain | A lid of grey cloud drifting over, rain slanting in on the wind, the colours dulled |
| Hot | Glare from the upper left and a warm, bleached light |
| Cold | A pale haze along the course and a cool light |

The wind sets how hard the flag flies and the trees sway (from a limp flag when calm to a whipping one and swaying crowns when strong; the rain slants harder, the clouds move faster, and spring's petals blow sideways). A round started before 8 am gets early light and one from 3 pm late light (Light theme; Dark is by moonlight as on the Rounds page). Setting the weather or wind on the page changes the scene there and then, as a crossfade.

Over it, as frosted glass:

- The title (the course) rises letter by letter, with the season, the date, the layout and tees, and *in progress* for a round being played.
- The score card: the score counts up, the score to par, a bar for each hole (up for over par in blue, down for under in red, a gap at the turn), how many eagles, birdies, pars, bogeys and doubles, the nines and the putts. *Score so far* and *thru 12* while playing.
- Conditions (weather, wind, greens), as before.
- The scorecard: each score is written in in turn and its ring drawn around it (a circle for a birdie, two for an eagle, a square for a bogey, two for a double or worse), the way you'd mark a paper card. The Putts, Fairways and Greens rows fade in after.

Under **Hole by hole** the scene changes to the course from above, drawn from its map (woods, trees, fairways, water, tees, bunkers, greens) and turned to fill the space (north up if that fits nearly as well, with a north arrow). As you scroll, the round is played across it: hole by hole the shots draw in from the tee, a dot where each was played from, and the score lands on the green (red under par, blue over). A round in progress marks the hole you're on with a pulsing ring. The map rides up with the section's opening and stays in it while the round draws, then the hole tiles slide up over it (each tile's picture wipes in). A course without hole maps gets a plain loop of its holes, played the same way. "© OpenStreetMap contributors (ODbL)" shows while the map is drawn from OpenStreetMap.

Reading on (This round, the compare selector, strokes gained, notes and the buttons), the stats count up (and move to the new numbers when you compare with your average) and evening comes over the map.

With *Reduce Motion* on, both scenes stand still (the map fully drawn) and nothing is written in or counts. *Reduce Transparency* gives solid cards.

## The hole screen

- **Header**: a smoked-glass bar over the top of the map with the hole number, par, length and your score, the previous and next buttons, and in a tracker round the tracker's line inside it. Push the sheet up over the map and the bar turns solid and shows the distance to the middle of the green, so it's always in sight.
- **Map**: full-bleed under the header. The front, middle and back distances sit on a glass bar (with plays-like and the arrows for up and downhill) and roll to their new values as the GPS updates; *Finding GPS* has a small seeking light. The map's buttons (locate, full screen, rotate, green, aim) are a column of glass buttons. The aim and measure cards are dark glass and rise in. The map is framed to leave room for the header and the sheet's lip, so the tee and green never sit under them.
- **Sheet**: frosted glass with a grip, overlapping the foot of the map with rounded corners. **Mark ball**, across the sheet, fills from the left as the GPS readings come in and ticks when the shot is saved. New shots rise into the list; the putt and chip counts flip to their new values; the score pops when it changes, and a birdie or better sparkles once.
- **Moving between holes**: the header stays put and its number rolls over to the next hole (up going forward, down going back) while the map and sheet slide the way you moved. Opening a hole from the scorecard is still the genie.
- **Sheets** (score, shot, club, green preview and the others) are frosted glass on this screen and the scorecard.
- Full-screen map and Mark tee & green (for a hole the map doesn't have) work as before.
- *Reduce Motion*: nothing rolls, slides or sparkles (Mark ball still fills, in steps). *Reduce Transparency*: solid bars and sheet.

## How it works

- `webapp/js/views/cardart.js`: the scorecard's two scenes on the shared 600 × 844 board. *Day* reuses the Rounds page's scene (`roundsSceneHtml` takes extra layers for the sky, haze and top) with weather layers (cloud deck, rain tiles drawn from fixed seeds, glare, haze, colour, time of day); `weatherClasses` / `setWeather` put `wx-*`, `w-*` and `tod-*` classes on it, and the CSS crossfades. *Course*: `routing` fits the course's hole lines and the round's shots into `FRAME` (the gap under *Hole by hole*), tries turns every 3° and keeps north up if it's within 10%, caps small courses at 0.6 board units a metre, and returns the map layers plus each hole's path, dots, badge and timing; `loopRouting` when under half the holes have a tee and green; `playTimes` spreads the holes over the section's scroll; `mapLift` keeps the map riding with the section's opening while it draws and eases it to a slow drift after. Tests: `tests/cardart.test.mjs`.
- `webapp/js/cardfx.js`: the page's settings for the shared engine (`scrollfx.js`): reveals, sheen, count-ups, the score card's bars, the scorecard's writing in, the hole tiles' wipe.
- `webapp/js/views/card.js`: the page; the score card; the conditions change the scene through `setWeather`.
- `webapp/js/holefx.js`: `tweenNumber` (distances), `rollHoleNumber`, `progress` (Mark ball's fill and tick), `riseIn`, `flip`, `pop`, `sparkle`, and `mountHoleChrome` (sets `--hh` to the header's height and turns the header solid when the sheet covers the map). Tests: `tests/holefx.test.mjs`.
- `webapp/js/views/hole.js`: the new header, map tools and sheet; full-screen map is read before the screen is built (so the slide never traps its fixed parts); `fit` (map.js) and `frame` take the header and sheet as padding.
- `webapp/js/motion.js`: moving between holes slides only the parts marked `.fx-slide` (the map and the sheet).
- `webapp/js/ui.js`: sheets are frosted glass on pages that float over a scene (`fx-body`).
- `scrollfx.js`: `liftT` and `park` helpers for scenes.
- `app.css`: the blocks *a round's own page: the scorecard as glass (0.24.0)* and *the hole screen as glass (0.24.0)*.
- Class names to avoid: `.pt` and `.ring` are global (the Rounds page's petals and the aim rings), so the scorecard's rows are `row-putts`, `row-fw`, `row-gir`, and the map's marker ring is `cn-ring`.

## Checked

In Chromium at iPhone size: the scorecard in Light and Dark, every weather and wind, early and late light, a course without hole maps, a round in progress, Reduce Motion; the scroll filmed in slow motion and looked at frame by frame. The hole screen in Light and Dark, with and without the tracker, scrolled and covered, full-screen map, Mark tee & green, the measure and aim cards, every sheet, Mark ball's fill and tick, moving between holes, entering putts (score pop and sparkle), Reduce Motion. Home, Stats and Rounds checked again after the shared changes. Not yet on the iPhone in Safari or Bluefy.

## Next

- Courses and Backup in the same style.
