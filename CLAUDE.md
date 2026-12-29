# Golf Tracker

Trent's Arccos-style golf stat system: a pocket shot tracker (Seeed XIAO nRF52840 Sense + L76K GNSS) and an iPhone web app that records rounds, syncs shots from the tracker over Bluetooth and works out the stats.

## Start here

- **[docs/plan/status.md](docs/plan/status.md)**: where the build stands, the latest decisions, rounds Trent has sent data from, and what's next. Read it first.
- [docs/plan/build-plan.md](docs/plan/build-plan.md): the original plan (phases, hardware, architecture, stat maths). Later files in `docs/plan/` take precedence where they differ:
  - [short-game.md](docs/plan/short-game.md) and [short-game-capture.md](docs/plan/short-game-capture.md): automatic chips and putts (the current beta)
  - [hole-maps.md](docs/plan/hole-maps.md): fairways, bunkers and lies from OpenStreetMap
  - [green-preview.md](docs/plan/green-preview.md): green outlines, LiDAR slopes and the 3D view
  - [course-sharing.md](docs/plan/course-sharing.md) and [course-search.md](docs/plan/course-search.md): the course server on the Pi and finding courses
  - [aim.md](docs/plan/aim.md): the club and aim circle on the hole map (wind, layups, miss size)
  - [shot-spread.md](docs/plan/shot-spread.md): each club's shot spread on Stats › Clubs and in a club's sheet (which shots, the line each was hit along, wild shots, the 4-in-5 oval)
  - [hole-tracking.md](docs/plan/hole-tracking.md): which hole each shot is on (the whole-round rules in `js/holeplay.js`), shots that could be either hole, and moving on to the next hole by itself
  - [cart-rounds.md](docs/plan/cart-rounds.md): rounds in a cart (sitting and getting in or out aren't shots, from the tracker's posture and the motion track), the better swing from one spot, the ball coming out of the hole isn't a putt, double presses, and the hole screen's hold after a hole chosen by hand
  - [detection-tuning.md](docs/plan/detection-tuning.md): the rules that find full shots, chips, putts and ? pins, tuned on every shot of three rounds (28 Dec 2026), how well they do, marks made later, and when the hole screen moves on by itself
  - [pin-finding.md](docs/plan/pin-finding.md): the pin marked where Trent bends for the ball after his last putt (no double press needed), what overrules it, and how close it gets
  - [stats-motion.md](docs/plan/stats-motion.md): the Stats page's moving scenes, glass tiles and scroll motion
  - [home-motion.md](docs/plan/home-motion.md): the home page's scenes and glass, the shared scroll engine, and the Light and Dark themes
  - [rounds-page.md](docs/plan/rounds-page.md): the Rounds page's sorting, filters, seasons scene and glass, and Add a past round
  - [round-screens.md](docs/plan/round-screens.md): a round's scorecard (day and course scenes) and the hole screen as glass
  - [courses-page.md](docs/plan/courses-page.md): the Courses pages: the atlas plates, the compass chart, a course's screen and the map editor as glass
  - [backup-page.md](docs/plan/backup-page.md): Backup, Tracker and Training data: the card file, the tracker kit, the swing trace, and the procedures (Export all three, practice and range sessions)
  - [hole-review.md](docs/plan/hole-review.md): the hole review: the hole as a tilted model with the shots replayed, the dive onto the green for the putts, and its glass
  - [round-finish.md](docs/plan/round-finish.md): the round's finish: the card written in, totalled, signed and stamped, personal bests, and what to practise
  - [share-picture.md](docs/plan/share-picture.md): sharing a round as a picture: the Course and Scorecard looks, Story and Post, the words as outlines, the share sheet and its build
  - [games.md](docs/plan/games.md): games (Stroke, Stableford, Par, Ambrose, Match play, Skins) and the other players in the group, chosen on the start sheet and scored apart from your own score
  - [polish.md](docs/plan/polish.md): the tab bar's icons and lens, the launch screen and iPhone launch pictures, the bundled fonts, and taps you can feel (what iPhones allow)
  - [native-app.md](docs/plan/native-app.md): optional Phase 7, a native wrapper built with xtool (no Mac)
- Reference: [docs/ble-protocol.md](docs/ble-protocol.md) (the contract between app and firmware), [docs/tracker-build.md](docs/tracker-build.md) (wiring and flashing), [docs/green-preview.md](docs/green-preview.md) (how the green preview works).

## About Trent

- Right-handed; tracker in the front trouser pocket. iPhone 12 mini. Windows PC, no Mac. Brisbane: metres and AUD.
- Home course Ashgrove Golf Club; also plays Pine Rivers, Virginia and Minnippi.
- Comfortable with web development, newer to embedded work: explain wiring, soldering and flashing steps plainly.
- He tests on the course and sends back the app's capture export, CSV and JSON backup. After a change, give him a short checklist of what to try on the course or at the range.
- He won't press the tracker's button during rounds; putts and chips are entered on the phone or come from the beta.

## Repo layout

| Folder | What |
|---|---|
| `webapp/` | Offline-first PWA, plain HTML/CSS/JS ES modules, IndexedDB, no build step. Views in `js/views/`. |
| `firmware/` | PlatformIO project, Seeed non-mbed (Adafruit Bluefruit) core. See `firmware/README.md`. |
| `pi/course-server/` | Course sharing server for Trent's Raspberry Pi. Plain Node, no packages. |
| `analysis/` | Python scripts for detector tuning, OSM extracts and service probes. |
| `docs/` | BLE protocol, tracker build guide, feature docs; `docs/plan/` holds the plan and status. |
| `.github/workflows/` | Deploy, firmware build, OSM refresh, and manual probe/check workflows. |

## Commands

```sh
node --test webapp/tests/*.test.mjs pi/course-server/*.test.mjs   # app + server tests (Node 22)
sh firmware/test/host/run.sh                                       # firmware log/capture/stroke code on the PC
pio run -d firmware                                                # build firmware (pip install platformio)
cd webapp && python3 -m http.server 8000                           # serve the app locally
```

## Shipping

- **Pushing to `main` deploys the app** to GitHub Pages (`https://trentmac1.github.io/golfStatTracker/`), which is what Trent's phone runs. The deploy workflow runs the tests first. Keep `main` working.
- When the app changes, bump both `VERSION` in `webapp/sw.js` and `APP_VERSION` in `webapp/js/config.js` (they match, e.g. `v0.9.5` / `0.9.5`), so phones pick up the new files.
- Firmware version is set in `firmware/platformio.ini` (`FW_MAJOR/MINOR/PATCH`). A push to `main` touching `firmware/` builds `golf-tracker.uf2` and attaches it to the `firmware` release. Trent flashes it by double-tapping reset and dragging the UF2 onto the XIAO-SENSE drive.
- Course server changes reach the Pi only when Trent runs `cd ~/golfStatTracker && git pull && sudo systemctl restart golf-courses`. Keep the app working with an older server.

## Rules

- The web app must stay fully usable without the tracker (manual Mark ball) and keep working in Safari and in Bluefy.
- Only `webapp/js/transport.js` talks Bluetooth (`WebBluetoothTransport`, `FakeTransport`); nothing else calls `navigator.bluetooth`. Firmware side: `firmware/src/link.*`. Change `docs/ble-protocol.md` with any protocol or record-format change.
- The tracker records candidates; the app decides what's a real shot or stroke, so tuning happens in the app without reflashing where possible.
- Rounds stay on the phone. JSON export/import (import merges, never deletes) and CSV export must always work.
- Not sent to the course server: rounds, shots, rating/slope, hole lengths, green outlines and slopes, and anything from GolfCourseAPI (its terms forbid redistribution; the API key stays on the phone and out of backups).
- Keep asset paths relative and don't hard-code the hosting origin (needed for the native wrapper later). Use the service worker only for offline caching.
- Verify hardware facts (pins, core support, L76K commands) from Seeed/Quectel docs before relying on them. Pins and where each was checked are in `firmware/src/config.h`.
- Credit "© OpenStreetMap contributors (ODbL)" and "© State of Queensland" (QldDem heights) where that data shows.
- The sandbox may not reach outside services (QldDem, Overpass, the course server). Use the manual workflows instead ("Probe services", "Check course server", "OSM coverage", "OSM course dump"); they write results to the `probe-output`, `server-check`, `osm-coverage-run` and `osm-dump` branches. "OSM course dump" also runs on a push to a non-main branch that changes `analysis/probe/osm_course_dump.mjs` or its workflow, so it can be used before it reaches `main`.

## Keeping the docs current

At the end of each piece of work, update `docs/plan/status.md` (what was built with versions, decisions, what's next). When Trent makes a design decision, record it in the relevant `docs/plan/` file with the date. Keep `README.md`'s user-facing "How the app works" in step with the app.
