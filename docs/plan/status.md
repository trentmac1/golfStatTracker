# Status (updated 21 Dec 2026)

Where the build stands. Update this file at the end of each piece of work: what was built (with versions), decisions Trent made, rounds and sessions he sent data from, and what's next.

Phase 2 signed off. Battery 1100 mAh; percentage curve (firmware 0.3.1+) fitted to Trent's measured 4.10 V full / 3.15 V empty. The XIAO's charger (BQ25101) stops on its own when full; avoid heat. Firmware charges at 100 mA, about 11 hours from flat.

## Decisions

- 21 Dec: Refresh hole maps (and Get heights) turns into a progress bar while it runs.
- 21 Dec: plays-like distances for uphill and downhill (1 m per metre up, 0.8 m per metre down), on the hole screen and in the aim circle ([aim.md](aim.md#uphill-and-downhill-21-dec-2026-app-0180)). Picked from a review of other golf apps' features (21 Dec) after the shortlist: strokes gained against your own level, a plain-words round summary and practice plan, Stableford/net and playing partners, automatic carry numbers, auto-advance holes, club dispersion charts, hole notes, sharing a round as a picture, a course game plan, putt break lines.
- 20 Dec: shots on a hole can be renumbered from the shot sheet (a shot the tracker missed, or one marked late by hand); the other shots renumber around it.
- 20 Dec: club and aim recommendation on the hole map (aim circle sized to Trent's miss, live wind, layups by expected strokes, draggable). Trent left the assumptions to Claude; they're in [aim.md](aim.md).
- 17 Dec: a cleaner look: long explanations and references sit behind a small blue circled i (info button) beside their heading; tap to open, tap again to close. Status lines, warnings and data attributions (OpenStreetMap, QldDem, Esri) stay visible.
- 17 Dec: switching holes in a round (and in a past round's hole review) slides the way you moved; tapping a hole on the scorecard, or a hole preview on Home, opens it with a genie out of the tapped hole (the reverse genie of 0.15.1 was changed to this the same day).
- 17 Dec: animations across the app: trays slide up with a small bounce and always open at the top; bottom tabs slide the way the tab moved; a round's scorecard opens with a genie from the Scorecard button; selectors (Last 5 / Last 10 / All and the others) slide their highlight. All off when iOS Reduce Motion is on.
- 17 Dec: colour themes in Settings (drop-down, max 10, named after VS Code/Linux themes, light and dark). Course drawings (satellite, fairways, greens, bunkers, water, trees) keep real-world colours in every theme.
- 17 Dec: all of the 17 Dec architecture review's fixes go ahead, including the ones that change behaviour: app updates wait for "Update ready" between rounds (M2), a checked erase and fresh-sector writes in firmware 0.8.0 (M5, C4), "Delete exported data" for training data (M1), the round session that syncs off the hole screen (M3), and Bluetooth pairing (firmware 0.8.0).

- 10 Dec: Best 18 means closest to par, not lowest total score.
- 10 Dec: Stats page shows whether missed first putts finish short or long.
- 10 Dec: the pin is marked by a double press of the tracker's button when taking the ball out (app only). Automatic hole-out detection later, tuned on those presses.
- 7 Dec: the Stats page is grouped into Scoring, Off the tee, Approach, Short game, Putting and Clubs.
- 7 Dec: putting stats (first putt left, by first putt length) on the Stats page.
- 7 Dec: the putt tray is always on the hole screen; first putt length comes from the tray (the length buttons are gone), plus how close the first putt finished.
- 6 Dec: a round's stats can be compared with Trent's average over all, the last 10 or the last 5 other rounds: green better than average, red worse, blue the same.
- 4 Dec: the home screen shows the home course (chosen under Courses), or the nearest course when none is set, with Start round, Start a round at another course and that course's stats (nines, best/worst holes with previews and shots, highlights, lowest rounds).
- 16 Oct: full swings automatic; chips and putts by button or in the app. 22 Oct: automatic chips and putts wanted ([short-game.md](short-game.md)).
- 14 Nov: putts and chips are entered on the phone per hole; no button during rounds. Short-game training data from practice recordings and round data ([short-game-capture.md](short-game-capture.md)).
- 14 Nov: the tracker sleeps between rounds and wakes on a button press (confirmed working; 0.6.1 fixed flash after wake).
- 27 Nov: automatic chips and putts ship as an optional beta, chosen per round when picking the shot tracker; rounds without it ("Enter them") work as before.
- 2 Dec: trees drawn as scattered treetops (style D), on tiles and the hole map.
- 1 Dec: trees from OSM are drawn on hole tiles and the hole map, subtly, for drawing only; ask Trent before trees affect lies or stats ([hole-maps.md](hole-maps.md)).
- 30 Nov: course search also uses the course server and GolfCourseAPI, plus "Not listed? Add it yourself" ([course-search.md](course-search.md)).

## Built (on main)

- App 0.19.1 (21 Dec, PR open): plays-like heights at Keperra. The 0.18.0 grid packing used `Math.min(...)` over every cell, which fails for a 27-hole course (over 65,000 cells), so Keperra never saved heights. Now a loop; heights in 150 × 150-cell tiles with time limits and retries (partial grids kept and fetched again); fetched even when OpenStreetMap times out; stray far points ignored; back-fill for any Queensland course, retried after 2 minutes; *Get heights* and a status line on the course screen; Refresh/Get heights buttons become progress bars. Details in [aim.md](aim.md#uphill-and-downhill-21-dec-2026-app-0180).

- App 0.19.0 (21 Dec, PR open): reorder shots. Tapping a shot shows **Shot number** buttons (1 to n) above Club; tapping one moves the shot there and the rest shift. `reorderShots` (stats.js) stores `order` 1..n on every shot of the hole; `sortShots` keeps that order, and a shot without one (marked or synced afterwards) goes after the last ordered shot hit before it. The tee lie follows the first place (unless set by hand). `countChips` now uses `sortShots`, so chips follow the new order too. Checked in Chromium with a pretend hole; not yet on the course.

- App 0.18.0 (21 Dec, PR open): uphill and downhill plays-like. `terrain.js` fetches one QldDem grid over the whole course with the hole maps (`course.terrain`, base64 16-bit decimetres; back-filled in the background for courses with green slopes); `elevationAdjust`/`playsLikeTo` in aim.js and a `height` function through `planTo`, `fullSpot` and `autoPlan`. Hole screen: *plays …* and ↑/↓ under the centre distance, on the measure card and the aim card. Checked in Chromium with a pretend hole climbing 12 m to the green; not checked against the real QldDem service (the sandbox can't reach it), though it's the same `exportImage` call the green slopes use, at up to 450 × 450 cells.

- App 0.17.0 (20 Dec, PR open): club and aim. `aim.js` (club model from all rounds with Tukey outlier trimming, wind effect, `autoPlan` scoring each club and direction by expected strokes over the circle, `planTo` for a dragged spot), `wind.js` (Open-Meteo current wind for the course centre, `round.windLog`), hole screen circle + card + club sheet + on/off button, aims saved on the hole (`holes[n].aims`) to measure sideways misses later. Checked in Chromium with a pretend par 5, GPS and wind; not yet on the course. Details in [aim.md](aim.md).

- App 0.16.1 (18 Dec, PR open): tracker storage cleared again. Trent found the tracker stopped clearing itself and filled up mid-round after 0.13.0. The start-of-round copy-and-clear ran once per connection, alongside the round session's own sync, and with firmware 0.8.0's checked erase a single refusal (a record saved after the phone checked) left it until the next reconnect. Now: the clear runs inside the session's sync pass (never alongside a sync), waits for a fresh status before the checked erase and retries a refused erase up to three times; a failed clear is tried again after the next sync 30 s on, without reconnecting; the session syncs every minute while connected (not only on a swing or press); and if storage passes 70% (or is full) during a round on firmware 0.8.0+, it's copied and cleared then (`storageNearlyFull`, `clearTrackerNow`; the new log joins the round's `trackerLogs`). New rounds start with `trackerLogs: []` (no scan of every capture); *Delete exported data* keeps the log last seen on the tracker (`trackerLogId` setting); ack writes time out. Not reproduced on the real tracker here: checked with the pretend tracker (refused erases, full storage mid-round). Sleep: a round finished while the tracker wasn't connected left the tracker in its locked round (recording, can't sleep for 2 hours, button can't end it); now the app ends it when the tracker next connects with no tracker round in play (`strandedRound`, roundsession.js).

- App 0.16.0 (17 Dec, PR open): info buttons. `ui.info(key, html)` gives a button and a hidden body; `ui.titled(tag, title, key, html)` puts the button in a heading. One capture-phase listener (`initInfoButtons`, app.js) toggles them so a tap never reaches the row or tile around it; open ones stay open through a screen's redraws and close on a new screen. Used on Settings, Stats (and its trend sheets), the round card, Home, Courses, Add a course, a course, Add a past round, the hole screen's tracker line, the green preview, the putt tray, Tracker and Training data.

- App 0.15.2 (17 Dec, PR open): a hole tapped on the scorecard or a Home hole preview opens with the normal genie (out of the tapped hole), replacing 0.15.1's reverse genie; `leaveView` is gone.

- App 0.15.1 (17 Dec, merged): hole slides and reverse genie. `motion.transitionFor` also gives 'left'/'right' between holes of one round (from the next/previous tap, so the back nine's 18 → 1 still counts as next; else by hole number) and 'ungenie' from a scorecard into one of its holes or reviews, or from Home's hole previews into a review. `leaveView` (router, before the old screen goes) keeps a still copy of the old screen on top, ids removed, and shrinks it into the tapped hole with `genieShape` run backwards.

- App 0.15.0 (17 Dec, merged): animations. `js/motion.js` (router calls `enterView` after each screen draws): tab-to-tab slide in the tab's direction, fade for other screens (the hole's map only fades, as a transform would move its fixed bars), genie (an animated `clip-path` polygon from `genieShape`) from a hole to its scorecard, a sliding marker under the tab bar, and a pill that slides between `.seg` choices (works when the view redraws the selector). `ui.sheet` slides trays up with a bounce, focuses the tray itself so it opens scrolled to the top, and slides it down before closing (Escape and backdrop too). CSS: press-shrink on buttons and cards, staggered rise for round and course lists, springy toast and banners, fade for opened `<details>`. Reduce Motion turns all of it off. `tests/motion.test.mjs`.

- App 0.14.0 (17 Dec, merged): colour themes. *Backup › Appearance › Colour theme* drop-down with 5 light (Golf Tracker original, Solarized Light, GitHub Light, Catppuccin Latte, High Contrast Light) and 5 dark (Dracula, Monokai, Nord, Gruvbox Dark, Ubuntu). All UI colours in `app.css` are now variables; a theme sets the base colours on `<html data-theme>` and tints are mixed with `color-mix`. `js/theme.js` lists themes and applies them (also the status-bar `theme-color`); `js/theme-boot.js` applies the last theme from localStorage before first paint; the `theme` setting is the source of truth (travels in backups). `tests/theme.test.mjs` checks every theme defines every colour, text contrast, and that themes and over/under-par colours stay distinct.

- App 0.13.2 (17 Dec): exports (backup, CSV, round CSV, training data) save only the file. iPhone's share sheet saved the share title as a second text file beside it.

- App 0.13.1 (17 Dec): fixes "Can't find variable: t" on the Training data screen's *Delete exported data* and *Clear the tracker's storage* buttons (0.13.0 bug). A no-undef lint pass over webapp/js found nothing else.

- App 0.13.0 + firmware 0.8.0 + course server (17 Dec, merged, UF2 on the firmware release): fixes from the architecture review of a52a4e2.
  - C1: rounds, courses and shots remember how they were loaded; `db.put` merges this copy's changes onto the latest record in one transaction (`merge.js` merge3) and refreshes the in-memory copy in place, so background jobs and screens can't overwrite each other. `db.update(store, id, fn)` and `db.reload` for code that only touches its own fields. Records get `updatedAt`.
  - C2: the database connection is dropped on close and reopened; a failed transaction is retried once after reopening; a save that still fails shows a "Not saved, reload" banner (`db.onSaveFailed`).
  - C3: import checks the whole file first, shows a summary sheet, and applies in one transaction (all or nothing). Newer `updatedAt` wins; a finished round beats an in-progress copy; undated differences are asked about (keep the phone's or use the backup's).
  - C4: a capture record missed by two syncs below records that arrived gets a `damaged` placeholder so the sync point moves on (`damagedPlaceholders`). Firmware 0.8.0 continues in a fresh sector after a failed write (`skipToFreshSector`, host test).
  - M1: sync point from keys only (`seqsOnPhone`); rounds keep `trackerLogs` and reconcile loads only those logs; tracker shots whose log isn't on the phone are never removed; *Delete exported data from this phone* (whole logs, all synced before the last export, not from unfinished rounds).
  - M2: each service worker version serves only its own cache; new versions wait and are applied at launch with no round in play or from the "Update ready" banner between rounds. The one switch from 0.12.x happens straight away (old pages don't ask).
  - M3: `roundsession.js` owns the tracker round (prepare, reconnect every 20 s, sync, reconcile); started from the hole screen and at launch for an unfinished tracker round from the last 12 hours. The hole screen subscribes.
  - M4: finishing a round whose last sync failed (or with the tracker not connected) sets `syncPending`, shown on the round and the Rounds list; cleared after the next good sync (`finishPending`).
  - M5: erase carries the next seq the app checked (`OP.eraseLog` 7 bytes, firmware 0.8.0+); the firmware refuses if it has moved on.
  - M7: Bluetooth setup (45 s, to allow the pairing prompt) and control writes (10 s) time out, so the state can't stick at "connecting".
  - Firmware 0.8.0 pairing: LESC numeric comparison, accepted only in the first 3 minutes after start or wake; all characteristics need an encrypted MITM link. Checked against Seeed's Adafruit_nRF52_Arduino `BLESecurity` (master); not yet built (no PlatformIO registry here): the firmware workflow now also builds on pull requests.
  - Course server (C5, M6): client address from the last X-Forwarded-For entry on loopback connections (cf-connecting-ip ignored), writes need an allowed Origin, a total write budget, caps on courses (2000), versions per course (300) and data size (500 MB), the log records hole numbers only; damaged course files load from history; history files are never overwritten; restores run through a local admin port (8788) and bump card edit times too.
  - Smaller: values from the course server go through `cleanValue`/`cleanCard` in `applyShared`; Leaflet and leaflet-rotate are served from `webapp/vendor/leaflet` (no unpkg); `scoreClass` moved to ui.js (no card/review import loop); the Keperra stale-data test passes in any time zone; the deploy workflow runs after "Refresh course map data".

- App 0.12.6 (10 Dec, PR open): approach misses drawn on a green. The Stats page's 3×3 miss grid is replaced by one drawn green with the space round it (rings at 10 and 20 m), seen from where each shot was hit. Each miss is a dot as far off the edge, and in the direction, it finished (edge from the hole's green outline in that direction, else the round green the stats use); each green hit is a dot where it finished on that hole's green (ball on the green, the next shot, or the putt tray's first putt), scaled so every green is drawn the same size. Misses beyond the drawing sit on its edge as rings. Counts by direction round the edge. `approachSpot`/`greenEdge` in stats.js, `round.approachSpots` from `deriveRound`. Greens hit with no spot marked are counted but not drawn.
- App 0.12.5 (10 Dec): putt trays edited before 0.12.3 (or 0.11.1) count in the short/long and first-putt-left stats: `deriveHole` works the figures out from the saved, edited tray when they weren't saved.
- App 0.12.4 (10 Dec): Best 18 on the Stats page is the 18-hole round closest to par (lowest to par; ties to the lower score, then the latest), shown as to par with the score beneath, instead of the lowest total score.
- App 0.12.3 (10 Dec): first putts short or long. `firstPuttLong` from the putt tray (along the line to the pin, negative short); Stats page Putting tile with trend, short/long bar with average distances, *Short* column by first putt length; CSV `first_putt_long_m`.
- App 0.12.2 (10 Dec): pin from a double press. The tracker's double-press labels (firmware 0.4.0+) become the hole's pin at sync (`pinMarks`/`applyPinMark`, `holes[n].pinMark`), in any tracker round; the putt tray uses it, an edited tray takes it unless the player placed the pin. Double presses no longer label swings or count as chip/putt presses.
- App 0.12.1 (10 Dec): zoom on the putt tray: pinch, + / − and *Whole green*, one-finger pan when zoomed; markers keep their size on screen for finer placement.
- App 0.12.0 (7 Dec): Stats page in categories (Scoring, Off the tee, Approach, Short game, Putting, Clubs) with a sticky bar to jump between them. New stats: scoring average, best 18, bounce back, score mix per 18, longest drive, GIR after fairway hit/missed, GIR by par, approaches on the green (tile), approaches by distance band, chip and one-putt, chips per missed green, putts per GIR, 1-putts, a strokes gained tile in each area. Pooled in `extraStats` (stats.js, tests in `extrastats.test.mjs`); each new tile has a trend (trends.js).
- App 0.11.2 (7 Dec): putting stats on the Stats page: *First putt left* tile with its trend, and a *Putting* section (leave, inside 1 m / outside 2 m, table by first putt length with putts per hole, 1- and 3-putt rates and leave). `puttingByDistance` in stats.js.
- App 0.11.1 (7 Dec): putt tray always on the hole screen (*Putts on the green*, under the putt count); first putt length buttons removed, length from the tray; how close the first putt finished (`firstPuttLeave`, CSV `first_putt_left_m`); tray list shows each putt's distance from the hole.
- App 0.11.0 (7 Dec): putt tray. Each green's putts on the green preview, numbered, with lines to the next and to the pin and lengths in metres; drag putts and the pin, tap to add or remove, Undo. In round review and on the hole screen once you've left the green. Saved as `holes[n].puttLine`; beta rounds start from the felt putts (copied in at sync until edited), others from On green + the count. Editing sets putts and first putt length (first putt to the pin) and makes them the player's. Details in [short-game.md](short-game.md#putt-review).
- App 0.10.6 (6 Dec): space below the score-to-par chart's bars so its bottom number isn't covered.
- App 0.10.5 (6 Dec, on main): the Stats page's score-to-par chart no longer mirrors its scale around par. The axis runs from 3 below the lowest round to just above the highest; bars grow from par when it's on the chart, else from the bottom.
- App 0.10.4 (6 Dec, on main): a hole opened from the home screen (best/worst play, highlight) has a ‹ Home button that goes straight back to the home screen, landing on the section it came from; a Round button beside it opens the round. Stepping to the next or previous hole keeps the Home button (`?home=<section>` on the review link).
- App 0.10.3 (6 Dec): round vs average. The round screen's stats have *This round · vs All · vs Last 10 · vs Last 5* (setting `roundCompare`); each tile shows your average over your other rounds (most recent by date, this round left out) in green (better), red (worse) or blue (same at the precision shown), plus score to par under the total and strokes gained. Rates pooled, counts scaled to this round's holes, driving/proximity averaged per round. Logic in `webapp/js/compare.js` (tests in `compare.test.mjs`).
- App 0.10.1 (6 Dec, on main): Keperra holes 19–27 not updating on refresh. One Overpass mirror (private.coffee) serves data from 31 May and answered first. The app now checks each answer's data date, prefers current data, never lets old data replace newer saved maps, and says when only old data was available. Old hole-line tees on courses added from the map are replaced by tee boxes. Test fixture from the 6 Dec dump with all 27 holes. Details in [hole-maps.md](hole-maps.md#holes-1927-not-updating-6-dec-2026).
- App 0.10.0 (4 Dec, on main): new home screen. Home course setting (`homeCourse` in settings, so it's in backups) set on a course's screen, tagged in the Courses list; without one the nearest course from the phone's position (asked once; last position saved as `lastPos`), else the most played. Start round, Start a round at another course (sheet, nearest first). Course stats in `webapp/js/coursestats.js` (tests in `coursestats.test.mjs`): lowest/average 18, lowest 9, each nine's average (full nines only), best and worst hole by average to par (holes played once left out once others have 3+ plays) shown as the hole preview plus the best/worst play's shot tile, hole-by-hole strip, highlights (birdie+, hole-out, green from 60 m+, one-putt from 2–4 m+, longest drive) on the hole tile with shots, fairways/GIR/putts/scrambling/par averages/driving/score mix. Home view and the start-round sheet moved from `app.js` to `webapp/js/views/home.js`.

- App 0.9.8 (2 Dec): trees drawn as treetops (Trent's pick "D" of five styles) on the hole tiles and the hole map. 0.9.7 confirmed on Trent's phone: refresh quicker, woods showing but too faint. Details in [hole-maps.md](hole-maps.md#trees-drawing-only-1-dec-2026).

- App 0.9.7 (1 Dec): Refresh hole maps is quicker and woods arrive. Golf features, trees and survey requested together; trees get until the slopes are done (up to 60 s, was 20 s, which timed out on a busy day: Trent saw no woods at Keperra); Overpass mirrors raced instead of tried one by one; green slopes kept when the outline hasn't changed, the rest fetched four at a time. Details in [hole-maps.md](hole-maps.md#refreshing).

- App 0.9.6 (1 Dec): hole maps after Keperra. Refresh fetches the whole course (golf course boundary around the centre, not just 400 m around known points); OSM relations and point greens/tees read; holes matched through their numbered hole line even when an old or estimated green is far off; greens mistagged as tees and reversed or unnumbered lines handled and listed under the previews; tee boxes drawn and used as the hole's tee unless placed; trees (woods, forest, tree rows, single trees) drawn. Keperra fixture and a test per hole. Details in [hole-maps.md](hole-maps.md#keperra-1-dec-2026). New workflow "OSM course dump" saves a course's raw OSM data to the `osm-dump` branch.

- App 0.9.5 (30 Nov): course search beyond OpenStreetMap: course server and GolfCourseAPI results, looser name matching, add a course yourself. Details in [course-search.md](course-search.md). The Pi's course server needs updating for `?q=` (`git pull`, then `sudo systemctl restart golf-courses`).
- Firmware 0.7.1 + app 0.9.2 (27 Nov, evening): fixes from the first beta round. Picking the cleanest stroke within 3 s, rotation-not-about-the-vertical limit, tap-in rule, approach from more than 40 m out, existing-shot rule for chips only, after-putt → putt, wider edge band for greens with no outline, chip count from every near-green shot. Firmware records smaller and quicker candidates (tap-ins). Details in [short-game-capture.md](short-game-capture.md).
- Firmware 0.7.0 + app 0.9.0 (27 Nov):
  - IMU glitch fix: `imu::poll()` leaves the newest whole sample in the FIFO (about 1 in 27 samples since October had tail words copied from the word before).
  - Stroke candidates (record kind 9, `firmware/src/stroke.cpp`) in every session; the app's rules (`webapp/js/shortgame.js`) pick strokes; green decides chip or putt. Beta per round (`round.shortGame`); putts fill the hole count (`puttsAuto`), chips become tracker shots (`shortGame: 'chip'`, ids `stk-…`), chips count (`chipsAuto`). Dashed when from the tracker; the player's values stay.
- App 0.9.1 (27 Nov, another session): approach proximity from every hole's first putt length.
- Firmware 0.6.1 (23 Nov): flash stays in standby through sleep; 0xAB on plain pins at every start.
- Firmware 0.6.0 + app 0.8.12 (14 Nov): round motion track (kind 8), practice recording (kind 7, op 0x08).
- Firmware 0.5.0 + app 0.8.11 (14 Nov): sleep after 1 hour with no phone and no round (not on USB), op 0x07, button wake.
- App 0.8.15–0.8.16 (26 Nov, another session): sync and clear the tracker's storage when a round starts.
- Firmware 0.4.x: swing capture, round mode gates, round lock, press rules, reject records with turn.
- App tracker rules: thud swing with turn ≥ 40° is a shot; same spot 15 m / 3 min; ? pins spaced 15 m / 3 min and none for hidden swings over 40 m from a green; nothing inside a green outline is a full shot or ?.

## Rounds and sessions

- 30 Nov: played Minnippi Golf and Range (Brisbane), which OSM-only search couldn't find (led to app 0.9.5).
- 27 Nov, Virginia (back nine twice, rain), beta on with 0.7.0/0.9.0: most chips and first putts found, tap-ins missed. Putt count right on 4/18 holes with 0.9.0 rules, 8/18 with 0.9.2; chips 11/18. Most remaining misses: tap-ins the firmware never recorded. Virginia has green points only (no OSM outlines).
- 26 Nov practice recording (13 min, indoors): 26 putts, 12 chips. See [short-game-capture.md](short-game-capture.md).
- 14 Nov, Pine Rivers: started on 10% battery, died after the 14th tee shot. Holes 1–14: 39 of 43 shots from the tracker, 4 chips by hand, 4 wrong automatic shots, 16 empty ? pins.
- 8 Nov, Ashgrove: 36 automatic, 16 from ?, 3 by hand; 5 wrong automatic shots, 23 empty ? pins; 14 of 17 real ? shots were short game.
- Rounds 15, 20 and 23 Nov have motion tracks in the 26 Nov export but no backup/CSV yet (no putt labels).

## Next

- Trent: 0.18.0 confirmed at Ashgrove (21 Dec). After 0.19.1: Courses › Keperra › Get heights, then check *plays …* and ↑/↓ on a Keperra hole.
- Trent: try the aim circle (0.17.0) at the range or on the course: checklist in the handover. Then Claude: compare circle sizes with where shots finished (`aims` vs shots).
- Trent (17 Dec fixes): flash firmware 0.8.0 and pair the tracker (press its button, connect, tap Pair); update the Pi (`git pull && sudo systemctl restart golf-courses`); then run the on-course checklist from the 17 Dec handover. Keep the 0.7.1 UF2 in case pairing doesn't work in Bluefy.
- Check after the Pi update: whether Tailscale Funnel adds X-Forwarded-For. If not, every player shares one 120-an-hour budget; raise `WRITES_PER_HOUR` if Update courses starts saying "Too many updates".
- Not done from the review: one query per round on the Stats, Home and Rounds screens (fine at this size).

- Trent: try the grouped Stats page (0.12.0): checklist in the handover.

- Trent: try round vs average (0.10.3): checklist in the handover.

- Trent: after 0.10.1 reaches the phone, refresh Keperra and check holes 19–27 (and 1–9 still right). Optionally add `par` to Keperra's hole lines 10–27 in OSM.
- Trent: try the new home screen (0.10.0): checklist in the handover.
- 0.9.6 checked on Trent's phone (1 Dec): mostly working at Keperra; some greens are older OSM outlines that don't quite match the course (retrace in OSM); woods missing (fixed in 0.9.7); refresh slow (0.9.7).
- If Keperra's tiles are still wrong after refreshing, send a backup: the course as saved on the phone is the one thing not reproduced here.
- Trent: flash 0.7.1, play a round with the beta on (ideally Ashgrove, which has green outlines); correct counts and chips as normal. Send capture export, CSV and backup.
- Trent: update the course server on the Pi for app 0.9.5 search.
- 17 Dec: Trent confirmed the putt tray and automatic putt tracking working.
- Trent: double press the button as you take the ball out on each hole (0.12.2); check the pins land on the holes. Then Claude: use those presses to look for the pick-up bend in the stroke candidates and motion track (automatic hole-out).
- Claude: check tap-ins now appear as candidates and tune the tap-in rule on real ones.
- Optional: outdoor practice recording of tap-ins.
- Possible: battery % recorded at each sync, warning at round start.

## Open

- Clearing the log mid-round loses the old log's session-end record (harmless).
- Leftover branches on GitHub from earlier work (`low-power`, `short-game`, `flash-wake`, `short-game-beta`, `shortgame-tapins` and others). `firmware-log`, `server-check`, `probe-output`, `osm-coverage-run` and `osm-dump` are written by workflows; keep those.
