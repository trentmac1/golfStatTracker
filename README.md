# Golf Tracker

An Arccos-style golf stat system: a pocket shot tracker (Seeed XIAO nRF52840 Sense + L76K GNSS) and an iPhone web app that records the round and works out the stats.

| Folder | What's in it | Status |
|---|---|---|
| `webapp/` | Offline-first PWA (plain HTML/CSS/JS, IndexedDB) | **In use**: manual and tracker rounds, stats, hole maps, aim circle, plays-like |
| `firmware/` | PlatformIO project for the tracker | **Firmware 0.8.0**: swing and stroke candidates, round sync, sleep, pairing. See [docs/tracker-build.md](docs/tracker-build.md) |
| `analysis/` | Python scripts for detector tuning, OSM extracts and service probes | In use |
| `pi/course-server/` | Course sharing server for the Raspberry Pi (Node, no packages) | Ready to install. See [its README](pi/course-server/README.md) |
| `docs/` | BLE protocol, shot record format, tracker build guide, green preview; `docs/plan/` has the build plan and [current status](docs/plan/status.md) | Living |

Setup: right-handed, tracker in the front trouser pocket, home course Ashgrove Golf Club, hosted on GitHub Pages.

## Roadmap

Where it stands (21 Dec 2026; details in [docs/plan/status.md](docs/plan/status.md)):

1. Web app, manual mode: **done**
1b. Green preview: **done**: outlines from OpenStreetMap, slopes from Queensland LiDAR ([details](docs/green-preview.md))
2. Tracker bring-up: **done** (signed off: battery, GPS and Bluetooth status in Bluefy)
3. Training data capture: **done** (capture mode, practice recordings, round motion tracks)
4. Offline analysis: **done**, and ongoing for the short game (`analysis/shortgame`)
5. On-device detection and sync: **built, not yet signed off**. Full swings are found automatically and synced each minute in a round; chips and putts are an optional beta. Sign-off needs a full tracker round with fewer than 3 manual fixes. **Next: flash firmware 0.8.0, pair the tracker, and play a full round with the beta on.**
6. Polish: **mostly built**: strokes gained, club and aim recommendation, plays-like distances, OpenStreetMap course import and hole maps, course sharing, themes. Still to do: power tuning down to a 400 mAh battery, and the enclosure.
7. Native wrapper (optional, [plan](docs/plan/native-app.md)): on hold.

## Put the app on your iPhone (GitHub Pages)

1. Create a new repository on github.com (this one is `golfStatTracker`). It can be private only on a paid plan; on a free account make it public. No personal data goes in the repo: rounds stay on the phone.
2. Upload this folder's contents (drag the files into **Add file › Upload files**, or `git push`). Keep the `.github` folder; it holds the deploy workflow.
3. In the repo, open **Settings › Pages** and set **Source** to **GitHub Actions**.
4. Open the **Actions** tab. The *Deploy web app* workflow runs on every push to `main`; when it's green, the site is at https://trentmac1.github.io/golfStatTracker/.
5. On the iPhone, open that address in **Safari**, tap **Share › Add to Home Screen**. Open it from the Home Screen icon, allow location when asked.
6. Open it once with signal so the map library and the satellite imagery around the course get cached. Panning over Ashgrove at home on Wi-Fi pre-loads the imagery for the course.

When you change the app later, bump `VERSION` in `webapp/sw.js` so phones fetch the new files (they update on the next launch).

## Run it locally

```
cd webapp
python3 -m http.server 8000      # then open http://localhost:8000
node --test tests/*.test.mjs     # stats and miss-direction tests
```

Geolocation needs HTTPS on a phone, so test on the phone through GitHub Pages.

## How the app works

- **Info buttons**: longer explanations are tucked behind a small blue ⓘ next to a heading. Tap it to read, tap again to close.
- **Starting a round**: choose 18 or 9 holes and which nines. Courses with more than 18 holes are split into nines (1–9, 10–18, 19–27), so you can play e.g. 10–18 then 19–27, or start on the back nine. The choice is remembered per course. Set a course's size (9/18/27/36) on its Courses screen.
- **Mark ball**: stand at your ball before each shot and tap it. The phone takes a few seconds of GPS fixes and uses the median of the best ones. A shot's distance runs to the next mark.
- **On green**: tap it standing at your ball on the green. It measures your last shot to the ball, and on a hole with no green yet it saves an approximate green for the course.
- **Measure**: tap anywhere on the hole map (a bunker, water, a layup spot) to see the distance from you to that point and from there to the green. Drag the yellow ring to adjust; tap × to clear.
- **Club and aim**: the hole map shows a dashed circle where your next shot should finish, labelled with the club, as big as your usual miss with that club (80% of your shots, tops and shanks left out). It uses your own club distances and misses from every round on the phone (typical distances, scaled to you, for clubs with few shots), the live wind (Open-Meteo, for the course, every 10 minutes) and the hole map: on long holes it picks the club and spot with the fewest expected strokes, so it aims at wide fairway and lays up short of water or bunkers you can't carry. The card at the bottom gives the club and miss, the distance and what it plays in the wind, and how far to aim off for a crosswind (aim at the small white ring). Drag the circle anywhere: the club and circle follow the distance. Tap the club to pick another; *Auto* goes back. The dotted-target map button turns it off. Details in [docs/plan/aim.md](docs/plan/aim.md).
- **Uphill and downhill (plays like)**: under the centre distance, the hole screen shows what the green plays (*plays 162*) and how far it's above or below you (*↑12 m*, *↓5 m*). A shot to a spot above you plays 1 m longer per metre of rise; below you, about 0.8 m shorter per metre of drop. The wind is included too. The same goes for the aim circle (it picks the club for the plays-like distance, and a full club lands further downhill) and the measure card. The heights are a 4–5 m grid of the course from Queensland LiDAR (© State of Queensland), fetched in pieces with *Get/Refresh hole maps* (even when the OpenStreetMap part fails) and saved for offline use. A course's screen says whether its heights are saved, with a *Get heights* button. A Queensland course without them gets them in the background when you open one of its holes with signal (tried again two minutes after a failure). Queensland courses only. While *Refresh hole maps* or *Get heights* runs, the button turns into a progress bar.
- **Wind on the round**: the round's *Wind* (Calm, Light, Breezy, Strong, on the scorecard screen) fills itself in from the live wind readings taken during the round: the average over the round (under 5 km/h calm, under 14 light, under 29 breezy, else strong), with the km/h shown beneath. Tap another option to set it yourself; it then stays as you set it.
- **Map faces the hole**: the hole map turns so the line from you (or your last shot) to the green runs up the screen, and re-aims when you walk to your ball or mark a shot. The compass button switches to north-up and back.
- **Green preview**: the flag button on the hole map shows the green from your side, with downhill arrows, shading and 10 cm contours. Get the data once per course under Courses (or from the preview); it's saved for offline use. See [docs/green-preview.md](docs/green-preview.md).
- **Full-screen map**: the button under ◎ fills the screen with the map, keeping Mark ball and On green at the bottom. It stays on for the next hole until you turn it off.
- **Home screen**: your home course (set it on the course's screen under Courses: *Make this my home course*), or the course nearest you when none is set, with a big **Start round** button and **Start a round at another course** (other courses, nearest first). Below it, how you play that course: lowest 18 and 9 against par, average 18, each nine's average (only nines finished in full count; a nine played twice in a round counts twice), best and worst hole by average score to par (drawn from the hole map, next to your best or worst play there with its shots), every hole's average to par, highlights (birdies or better, hole-outs, greens hit from 60 m or more, one-putts from 2–4 m or longer, longest drive), and fairways, greens in regulation, putts, scrambling, par 3/4/5 averages and score mix. Tap a highlight or play to open that hole in the round review; its ‹ Home button goes straight back to the home screen. It moves like the Stats page: it opens on the course's first hole drawn from behind the tee (from the hole map, with the line of play and the 200, 150 and 100 m marks), and as you scroll the view flies down the hole towards the green. Each part below has its own scene behind frosted-glass cards: an honour board of your best rounds (Scoring), a yardage book that turns from your best hole to your worst (Holes), a putt dropping into the cup at golden hour (Highlights) and the clubhouse at dusk, its lights coming on as the sun goes down (More stats). Once the big Start round has scrolled away, a slim bar with the course name and Start round stays at the top. With iPhone *Reduce Motion* on, the scenes stand still and the page just fades between them.
- **Putts, tee shot result, chips, bunker shots, penalties** are taps on the hole screen. Score = marked shots + putts + penalties, and can be overridden.
- **Putt tray**: each green's putts drawn on the green preview, numbered in order, with a line from each to the next and on to the pin, and each putt's length in metres (approximate: GPS is about 2–3 m). It's under the stats in round review, and always on the hole screen under the putt count (*Putts on the green*), so you can set it as you finish the hole. Drag a putt or the pin; tap the green to add a putt (it goes in the order that makes the shortest path), tap a putt to remove it; *Undo* steps back. **Marking the pin with the tracker:** double press the tracker's button as you take the ball out of the hole. At the next sync that spot becomes the hole's pin (dashed, "from your double press"); first putt length and how close it finished follow. A pin you've dragged yourself stays put. A press away from any green is ignored, and one made after the app has moved on to the next hole goes to the green you were on. To place putts more finely, pinch to zoom (or use the + and − buttons; *Whole green* goes back) and drag the green with one finger to move round it; the markers stay the same size as the green grows. Putts felt by the tracker (beta) are dashed; estimates are dotted yellow; the tap-in the tracker can't feel has no position and sits beside the pin. The pin starts a step past the last putt towards the green centre (the green centre when no putt has a position). Rounds without the beta start from where you tapped *On green* and the putt count, the extra putts spread towards the green centre. Greens with no outline are drawn as a circle. Editing the tray sets the hole's putts, its first putt length (first putt to the pin) and how close the first putt finished (from where the second putt was played to the pin; 0 for a one-putt), and they're then yours: sync won't change them. The list under the green gives each putt's distance from the hole; the lines on the green show how far each one went. The CSV has the first putt length as `proximity_m` and how close it finished as `first_putt_left_m`. Changing the putt count on the hole screen adds a putt by the pin or takes off the last one.
- **Stats page** is grouped into categories, with a bar at the top to jump between them (tap any tile for its trend over rounds). Each category has its own scene behind frosted-glass tiles that moves as you scroll: your last scorecard, which a pencil marks as the page opens (Scoring), the tee box and your average drive flying out (Off the tee), approach shots landing round the pin (Approach), a splash out of a bunker (Short game), a putt rolling in over the green's contours (Putting) and the bag fanning out with each club's distance (Clubs). With iPhone *Reduce Motion* on, the scenes stand still and the page just fades between them.
  - *Scoring*: handicap estimate, score to par by round, average to par, scoring average, best 18 (the full 18-hole round closest to par), par 3/4/5 averages, bounce back (par or better straight after a bogey or worse), penalties, score mix per 18 and strokes gained by area.
  - *Off the tee*: fairways (with misses left, right and short), driving distance, longest drive, greens in regulation after hitting or missing the fairway, strokes gained off the tee.
  - *Approach*: greens in regulation (overall and on par 3s, 4s and 5s), approach proximity, approaches on the green, strokes gained approach, approaches by distance (40–80, 80–120, 120–160, 160 m+: shots, share on the green, first putt length after) and the approach misses: one green drawn with the space round it, each green hit placed where the ball finished on that hole's green and each miss placed as far off the edge, and in the direction, it finished.
  - *Short game*: scrambling, sand saves, chip and one-putt (holes with a chip finished in one putt or fewer), chips per 18, chips per missed green, strokes gained around the green.
  - *Putting*: putts per 18, putts per GIR, 1-putts and 3-putts per 18, first putt left, strokes gained putting, and putting by first putt length.
  - *Clubs*: clubs to work on and club distances.
- **Putting stats** (Stats page): a *First putt left* tile (how close your missed first putts finished, on average; tap it for the trend over rounds) and a *Putting* section: first putt left, the share left inside 1 m and outside 2 m, and a table by first putt length (under 2 m, 2–4, 4–7, 7–12, 12 m+) with holes, putts per hole, 1-putt and 3-putt rates and how close the first putt finished. It all comes from the putt tray, so it covers holes where you've set the pin and checked the putts.
- **First putts short or long** (Stats page, Putting): of your missed first putts, the share that stopped short of the hole and the share that went past, with how far on average, as a bar and a tile (tap it for the trend), plus a *Short* column in the table by first putt length. Measured along the line from the first putt to the pin to where the second putt was played, so it needs the pin and putt 2 placed in the putt tray. The CSV has it as `first_putt_long_m` (negative short, positive long).
- Tap a shot to set its club, lie, a penalty or mishit, or a target point on the map (for tee shots). If a shot is in the wrong place (the tracker missed one, or you marked one late), tap its right number under **Shot number** and the others renumber. Drag any dot on the map to correct a bad GPS position; drag the yellow flag to move the green centre.
- **Add a course** (Courses screen): search by name or list courses near you. Search looks in OpenStreetMap, then courses other players have added (course server), then GolfCourseAPI if you've set a key (or tap *Search GolfCourseAPI too*). Courses mapped in OpenStreetMap arrive with their holes, pars, tees, green centres, fronts, backs and outlines filled in, plus slopes in Queensland. Check the pars against the card and add the rating, slope and stroke indexes.
- **Not listed? Add it yourself**: name it, choose 9/18/27/36 holes, put the cross on the course and tap Add it here. The name and spot go to the course server straight away so other players' searches find it. A course that isn't on OpenStreetMap gets a link to draw it there (boundary tagged `leisure=golf_course`), which brings hole maps and green outlines.
- **Hole maps** (Courses › the course › Refresh hole maps): greens, fairways, tee boxes, bunkers, water and trees from OpenStreetMap, drawn on the hole previews, the round's hole tiles and the hole map. Each hole is matched through its OSM hole line (`golf=hole` with `ref`), so doglegs follow the line; a par 4 or 5 with no fairway mapped gets a lighter, dashed estimate along that line. A tee box from the map becomes the hole's tee unless you placed one. Refreshing replaces estimated greens and tees and ones from an earlier download, never ones you (or other players) placed. Anything that looks mistagged in OSM (a green tagged as a tee, a line drawn green to tee, a hole line without a number) is listed under the previews. Trees are only drawn; they don't change lies or stats. A refresh keeps the slopes of greens whose outline hasn't changed, so later refreshes are quicker. OpenStreetMap edits can take a few minutes to reach the map servers. If the servers only have older data than the hole maps already saved, a refresh changes nothing and says so; try again later.
- **Courses › Place greens on the map**: set every green centre (and tees, front and back) from home on the satellite map, so distances to the green work from the first round.
- **Round vs your average**: on a round's scorecard screen, the buttons above *This round*'s stats compare it with your average over your other rounds (*vs All*, *vs Last 10*, *vs Last 5*; *This round* turns it off, and the choice is remembered). Each stat shows your average next to it: green when this round was better, red when worse, blue when the same at the precision shown. Percentages are pooled over those rounds; counts (putts, 3-putts, penalties, chips, score to par, strokes gained) are scaled to this round's holes, so a 9-hole round is held to 9 holes' worth; driving and proximity use the average of the rounds that have them.
- **Rounds page**: every round on the phone as a frosted-glass card (the date, the course, its layout and tees, a strip of its holes coloured by score, the score and score to par), under your best and average round and a line of your last 24 scores to par. The bar below them stays at the top as you scroll: **All / 18 / 9** holes, **Sort** (newest, oldest, lowest or highest score, best or worst to par, fewest putts) and **Filter** (course, year, season, and how it was recorded: shot tracker, marked by hand or from a scorecard). Score and putt sorts rank 18s and 9s separately, and equal rounds share a place. Each choice in the filter sheet shows how many rounds it would leave; the filters that are on show as chips (tap × to drop one). The page remembers your choice. Behind it is a fairway under a jacaranda that turns to the season of the round you're reading as you scroll: purple blossom and falling petals in spring, the poinciana flowering and a storm building in summer, gold in autumn, bare branches and morning mist in winter. A round in progress shows at the top, to go back to it. With iPhone *Reduce Motion* on, the scene stands still.
- **Add a past round** (top of the Rounds page): choose the course (most recently played first), the date (the scene turns to its season), holes, nines and tees, then type the scores: each is marked like a paper scorecard as you type (circles for birdies, squares for bogeys) and the cursor moves on to the next hole, with Out and In and a running total beside *Save round*. Putts are optional.
- **Round review**: tap a round in Rounds for a hole-by-hole grid of your shot paths; tap a hole for its satellite map (facing down the hole) with every shot, its distance, club and result.
- **Backup**: JSON export/import and CSV export of holes and shots. Import first says what it would do (new, newer in the backup, newer on the phone and kept, already the same), then saves all of it or none of it. It never deletes anything and never replaces a newer copy with an older one; for records in older backups that can't say which copy is newer, it asks whether to keep the phone's or use the backup's.
- **Colour theme** (Backup › Appearance): Light (the original Golf Tracker colours) or Dark (dark grey and blue). It recolours every screen, button, selection, tick box and chart, and the Home and Stats scenes (a summer morning in Light, moonlight in Dark); satellite maps and course drawings keep real colours. The choice is saved on the phone and in backups. Phones that had one of the older themes (before 0.22.0) move to Dark if it was a dark one, otherwise Light.
- **Saving**: every change is saved on top of the latest copy, so a background job (Get hole maps, Update courses, tracker sync) and the screen you're on can't overwrite each other's changes. If the phone stops letting the app save, a red **Not saved** banner asks you to reload.
- **Tracker rounds**: the tracker keeps syncing, reconnecting and adding shots whichever screen is open, not only the hole screen. If a round is finished while its last shots are still on the tracker, the round says so ("shots still on tracker") and they're added the next time the tracker connects. A record that can't be read off the tracker after two tries is skipped so the rest can sync and the tracker can be cleared. At the start of each round the tracker's storage is copied to the phone and cleared; if that doesn't go through it's tried again after the next sync (no need to reconnect). The app also syncs once a minute while connected, and if the tracker's storage passes 70% during a round (firmware 0.8.0 or later) it's copied and cleared then, so it can't fill up mid-round.
- **Pairing the tracker** (firmware 0.8.0): the tracker only talks to a paired phone. To pair, press its button (or reset it), then connect within 3 minutes and tap **Pair** when iPhone asks. After that it reconnects without asking.
- **Updates**: a new version of the app downloads in the background. It's applied when you open the app with no round in play; between rounds an **Update ready** banner offers it. It never reloads in the middle of a round.
- **Training data** (Backup › Tracker › Training data): *Delete exported data from this phone* frees the space taken by tracker records already exported, keeping anything from unfinished rounds.

### Strokes gained, clubs to work on, handicap

- **Strokes gained** compares each shot with a PGA Tour player from the same spot, using Mark Broadie's published baseline: shot value = expected strokes before − expected strokes after − 1 − penalties. It's split into off the tee (par 4/5 tee shots), approach, around the green (inside 45 m) and putting, per round. Against a tour baseline every area shows a loss, so compare the areas with each other.
  - Distances are to the green centre, because the pin isn't recorded.
  - Untagged lies: the shot after a par 4/5 drive uses your fairway tap (Left/Right = rough); a hole's bunker count goes to its last shots inside 45 m; otherwise the average of fairway and rough.
  - Putting uses the first putt length from the putt tray (once you've edited it, or one entered before 0.11.1), otherwise an estimate from where your ball sat on the green.
  - Holes are skipped if unfinished, if there's no green set, or if a hand-edited score doesn't match the marked shots.
- **Clubs to work on** ranks clubs (3+ tagged shots) by strokes lost per shot, with mishit rate, penalties and their usual miss.
- **Handicap estimate** follows the World Handicap System as used by Golf Australia: differential = (113 ÷ slope) × (adjusted score − course rating), holes capped at net double bogey, then the average of your lowest differentials (lowest 1 of 3 − 2.0, up to best 8 of the most recent 20). It needs each course's rating, slope and stroke indexes (Courses screen), and rounds of 14+ holes. It's an estimate, not an official handicap.

### Stat definitions

- Miss direction uses the plan's formula: `long = d·û − |T−S|`, `right = d_x·û_y − d_y·û_x`. A shot is treated as aimed at the green if it's the last shot before putting, it finished within 50 m of the green, or it's a par-3 tee shot. Layups get no miss unless you tap a target.
- On the green: inside a radius of half the front-to-back distance, or 12 m when front/back aren't set.
- GIR: strokes before putting ≤ par − 2. Scrambling: missed GIR, made par or better.
- Sand save (for now): a hole with a bunker shot that finished with one putt or fewer.
- Club distances: median and middle 50%, excluding mishits, penalty shots, and last shots measured only to the green centre. On courses with heights (Queensland), each shot counts as it would have gone on the flat: one hit 150 m up a 10 m rise counts as 160 m, one hit 170 m down a 10 m drop as 162 m. The club's shot list shows both, and the aim circle uses the same figures. The CSV has `rise_m` and `flat_distance_m` for each shot.
- Fairway: your Hit/Left/Right/Short tap. If you tap a tee target instead, it's inferred (within 15 m of the line = hit).

## Phase 1 on-course checklist

Before the round
- [ ] Pars match the card in the pro shop (Courses › Ashgrove). Online scorecards disagree on a few holes.
- [ ] At least a few greens placed on the map, so live distances show.
- [ ] App opened from the Home Screen icon, location allowed.

During the round (18 holes)
- [ ] Mark ball before every full shot and chip, including tee shots; On green on every green.
- [ ] Note any hole where the distance to centre looked wrong compared with a sprinkler head or marker.
- [ ] Check 3–4 shot distances against a known reference (a 150 m marker, a laser if a partner has one).
- [ ] Set clubs on at least the tee shots.
- [ ] Turn on Airplane Mode for a hole and confirm everything still works.

After the round
- [ ] Scorecard total matches your real score.
- [ ] Miss directions on approaches look right (short/long/left/right).
- [ ] Export a backup and confirm the file opens in the Files app.
- [ ] Note anything that took too many taps or was hard to read in the sun.

Send back: the score check, any distance that looked wrong (hole and shot), the GPS accuracy figures you saw, and what was awkward.
