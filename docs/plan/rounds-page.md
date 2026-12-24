# Rounds page: sorting, filters, the seasons scene and glass (app 0.23.0)

## Decisions (24 Dec 2026)

- Trent asked for the Rounds page next, as part of bringing the app up to the Stats page's look ([stats-motion.md](stats-motion.md), [home-motion.md](home-motion.md)): sorting (lowest score, lowest to par, highest and so on) and filtering (18 holes only, 9 holes only and so on), a premium background and the same glass boxes, "a full upgrade", and Add a past round in the same style, at "MAX effort". A scrolling animation was optional, "if it would fit the design". Claude chose the scene and the motion: a list of dated rounds suits a scene that follows the seasons, with gentle depth as you scroll and cards that glide to their new places when you sort.
- His message broke off at "Viewing". It may mean viewing a round (a round's scorecard screen) should match too. That screen isn't restyled in 0.23.0 until he says. (Later on 24 Dec he asked for the scorecard and the in-round screens in the same style: app 0.24.0, [round-screens.md](round-screens.md).)
- Sorts: Newest, Oldest, Lowest score, Highest score, Best to par, Worst to par, Fewest putts. Level to par, the lower score comes first (Worst: the higher); otherwise ties go newest first. Score and putt sorts list 18s, then 9s, then other lengths, then unfinished rounds, each numbered on its own, so a 9 is never ranked against an 18. Equal rounds share a place (1, 2, 2, 4). A round without putts on every hole has no place under Fewest putts and goes last.
- Filters: All / 18 / 9 on the bar; course, year, season and how the round was recorded (shot tracker, marked by hand, from a scorecard) in a sheet. Seasons go by the course's side of the equator (Brisbane: summer is December to February). Each choice in the sheet shows how many rounds it would leave with the other filters on, and a choice that would leave none is greyed out. The filters that are on show as chips under the bar (× drops one; Clear all).
- The sort and filters are remembered on the phone (the `roundsView` setting) and checked against the rounds there are when the page opens: a course or year with no rounds left goes back to all.
- A round in progress isn't in the list: it's a *Round in progress* card at the top that goes back to the hole.
- The summary at the top covers the rounds showing: the best full 18 (closest to par, then lowest; 9s if there are no 18s) with its course and date (tap it to open it), the average and the average to par, how many rounds at how many courses, and a line of the last 24 scores to par (lower is better, so the line falls as you improve; the best is gold, the latest green or blue).

## What you see

The page opens on a fairway on a Brisbane course seen from under a big jacaranda, with a poinciana across the fairway, gums on the far side and the range behind. The title rises letter by letter out of a blur, then *Since Jul 2025*, *42 rounds at 3 courses* and *Add a past round*. Glass rises in: the summary (numbers count up, the trend line draws in), then the bar, then the cards, month by month (newest first).

As you scroll, the course and trees drift up at their own pace (nearer is faster) and the scene turns to the season of the round in the middle of the screen, crossfading over a second and a half:

| Season | The scene |
|---|---|
| Summer | Blue sky with a storm building over the range (lightning flickers inside it now and then), the poinciana in scarlet flower, the jacaranda in full leaf |
| Autumn | Golden light, high wisps, the jacaranda turning gold in patches, a few leaves falling, the grass a little dry |
| Winter | Pale sky and low sun, morning mist along the fairway, the jacaranda's bare branches and its last leaves falling, the poinciana bare with its long seed pods hanging, dry grass |
| Spring | The jacaranda a mass of purple, its petals drifting down across the page |

Light is daytime; Dark is the same scene by moonlight with stars. With a score sort the scene stays on today's season. With iPhone *Reduce Motion* on, the scene stands still (it still changes season), no petals fall and nothing glides or rises in.

Each round is a glass card: the date in a tile tinted for its season (with the weekday, or the year under a score sort), the course, the layout and tees, a strip of its holes coloured by score (red under par, blue over, deeper for doubles), tags (Tracker or Scorecard, the conditions, Not in handicap, Shots still on tracker), the score and score to par (*thru 12* if it wasn't finished). Month headings carry a season dot, the count and the average when the month's rounds compare. Under a score sort each card wears its place, gold, silver and bronze for the top three.

The bar (All / 18 / 9, the sort button, the filter button with a count of filters on) sticks under the top of the screen as frosted glass. Sorting or filtering keeps the top of the list under the bar: cards that stay on screen glide to their new place, cards leaving fade where they were and new ones rise in, and the summary's numbers count to their new values. The sort sheet ticks the choice and closes; the filter sheet applies each tap at once, with *Show 9 rounds* (or *No rounds match*) and *Reset*. No rounds match: a card says which filters left nothing, with *Show all rounds*. No rounds at all: *Your rounds will live here*, with *Start a round* and *Add a past round*.

Coming back from a round lands on the same place in the list.

**Add a past round** floats over the same scene. Choose the course (most recently played first, with how many times and when you last played it), then the date: the chip beside it names the season and the scene turns to it. Holes, nines and tees as before. The scorecard is a glass card: as you type a score it's marked like a paper card (a circle for a birdie, two for an eagle, a square for a bogey, two for a double or worse) and the cursor moves on to the next box (putts are optional). Out and In subtotals; the bar at the foot keeps the running total, the score to par and how many holes are in, beside *Save round*.

## How it works

- `webapp/js/roundlist.js` (no DOM): `roundEntry` (what a card shows, from `deriveRound`), `filterRounds`, `sortRounds`, `groupRounds` (months for date sorts; lengths with shared places for the others), `roundsSummary`, `filterOptions`, `facetCounts`, `cleanView`, `viewChips`, `seasonOf` (hemisphere from `courseLat`). Tests: `tests/roundlist.test.mjs`.
- `webapp/js/views/roundsart.js`: the scene as inline SVG on the 600 × 844 board shared with the other scenes. Each season's parts (skies, leaves, gold, bare twigs, blossom, pods, mist, dry grass, storm, petals) are separate layers; `data-season` on the scene and `.ss` classes crossfade them in CSS, so a change of season never redraws. Everything is drawn from fixed seeds (`rng`), so the scene is the same each time: crowns are clumps on a jittered grid with a lobed outline lit from the upper left (`crown`), branches are tapering outlines (`limb`) and forking twigs kept inside the crown (`twigs`), with leaf or blossom clusters at the tips. `ROUNDS_SCENES.rounds.update` moves the layers with the scroll; `setSeason` and `bloom` (the blossom opens 0.65 s after the page). Tests: `tests/roundsart.test.mjs`.
- `webapp/js/roundsfx.js`: the page's settings for the shared engine (`scrollfx.js`): reveals, sheen, count-ups, the title's letters, each card's strip rippling in; `snapshot`, `ghosts` and `flip` for the gliding when you sort or filter.
- `webapp/js/views/rounds.js`: the page. The season follows the card at 55% of the screen height (date sorts only), after 0.26 s so a fast flick doesn't flicker through seasons.
- `webapp/js/views/pastround.js`: Add a past round (saving is unchanged).
- `scrollfx.js`: a `nav` option (the bar that sticks; the Stats page's by default), `data-fx-id` to key elements across redraws, and a page can be its own section (`data-grp` on the page).
- `app.css`: the blocks *rounds: the seasons scene*, *rounds: the list* and *add a past round, as glass* (0.23.0). Reduce Transparency gives solid cards.
- The scene is drawn, not mapped, so no credit is needed.

## Checked

In Chromium at iPhone size: Light and Dark; every season at the top of the page; scrolling through the seasons and sorting filmed in slow motion and looked at frame by frame; Reduce Motion; no rounds; only a round in progress; filters that leave nothing; the sort and filter sheets; Add a past round (course list, a spring date, typing a nine). Not yet on the iPhone in Safari or Bluefy.

## Next

- A round's own screen (scorecard, stats, holes) in the same style: done in 0.24.0 ([round-screens.md](round-screens.md)).
- Courses and Backup to follow.
