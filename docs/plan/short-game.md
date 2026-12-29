# Automatic chips and putts (plan addition, 22 Oct 2026)

> Parts of this are replaced by [short-game-capture.md](short-game-capture.md): the "Capture mode additions (Phase 3b)" section and the tracker's pause log. The done-when targets still stand.

Detect chips and putts without a button press, in the same spirit as Arccos Air: work out where the player is relative to the green, find the pauses where a stroke is played, mark the pin when the player holes out, and let the player fix counts and distances afterwards.

This changes the end goal set on 16 Oct (full swings automatic, short game by button). The button stays, as the fallback and as the labeller for training data.

Decisions (Trent, 22 Oct):
- Double press of the button = holed out (marks the pin). Long press stays round start and end.
- A putter from the fringe counts as a chip. Putts are strokes played on the green only.

## Why the swing detector can't do this

- From the front pocket, chips rotate at 150–240 deg/s, the same as walking, and are mostly too quiet for the mic (15–16 Oct data). Putts move the pocket even less. Tuning the swing trigger down would flood the log with walking.
- So short-game strokes are found from **context and stillness**, not from the stroke itself. A player stops, stands still at address, makes one small motion with no steps, stays still watching the ball, then walks. Walking has a step rhythm (about 1.6–2 Hz, with heel-strike jolts) that a stroke doesn't.
- The app already knows each hole's green outline (OSM, smoothed) and the shot chain, so it can tell on the green, just off it, and elsewhere.

## Tracker: a pause log (every round, not just capture mode)

A pause is 2 s or more with no steps and GPS speed under 1 m/s. One record per pause, about 24 bytes:

| Field | Notes |
|---|---|
| start time, duration | |
| lat, lon, HDOP | median of fixes over the pause (players stand on the green 10–60 s, so this helps) |
| thigh angle | gravity vector from the accelerometer: standing, crouching, seated |
| burst | biggest step-free rotation burst in the pause: peak deg/s, length ms, offset from pause end |
| sound | peak of both bands (high and low) during the burst |
| crouch | count and longest crouch (thigh angle change over about 50° for 0.5–5 s) |
| seq | shared with the swing log for sync |

Expect 150–300 pauses per 18 holes, about 6 KB. Synced with the swing log; documented in [docs/ble-protocol.md](../ble-protocol.md).

Crouches matter: taking the ball out of the hole is a crouch at the pin, and marking a ball is a crouch where the next putt starts.

## App: turning pauses into strokes (after sync)

For each hole, after the last full shot:

1. Place each pause against the green polygon: on green, fringe (within 3 m outside), near green (3–40 m), elsewhere. Pauses at cart speed are ignored.
2. A stroke candidate is a pause of 3 s or more with a step-free burst near its end, followed by at least 1 s of stillness.
   - Off the green (fringe or near green): chip or pitch, whatever club was used (bunker if `lieAt` says bunker).
   - On green: putt.
3. Merge candidates within 3 m and 20 s of each other, keeping the last (practice strokes, re-addressing).
4. Hole out: a double press of the button marks the pin. Without one, the pin is the last crouch on the green before the player leaves it for good (walks more than 30 m off, or reaches the next tee).
5. Putts = putt candidates between arriving on the green and holing out. If the score is entered, check putts = score − full shots − chips − penalties, and flag holes that disagree.
6. Distances: chips from the pause to where the next stroke was played; first putt from the first-putt pause to the pin. Shown as approximate.

On a hole the app filled in, chips and putts show like the automatic lie: a dashed outline and "From the tracker". Tapping a value makes it the player's, and sync never changes it after that.

### Putt review

Round review gets a putt tray per green, drawn on the green preview: putt positions, the pin, and the line between them. Drag a putt or the pin, add or remove a putt, or slide a distance.

**Built (app 0.11.0, 7 Dec 2026).** Logic in `webapp/js/puttline.js` (tests in `puttline.test.mjs`), drawing and touch in `webapp/js/views/putttray.js` on top of `greenSvg`.

- **Where:** inline under the stats in round review (typed-in past rounds open there too); on the hole screen, a *Putts on the green* row under the putt count once play has moved on from that green (a later hole reached, or the round finished), opening the tray in a sheet.
- **Saved** per hole as `holes[n].puttLine = { pin, putts: [{ lat, lon, source: 'tracker'|'estimate'|'player', id? }], edited }`. `pin: null` = default. An estimate can have no position (`lat`/`lon` null): the tap-in `puttEstimate` adds, or a putt added with the count. Ids on tracker putts are the candidates' `stk-…` ids.
- **Sync** (`applyShortGame` → `syncPuttLine`): while the tray is unedited, the felt putts are copied in, fitted to the hole's count (extras off the end, missing ones as positionless estimates). Nothing felt: nothing saved, so the tray is built like any other round's. Never touched once edited.
- **Other rounds** (`trayFor`): from `greenPos` and the count; the first putt at the ball, the rest spread evenly to the green centre, which is the pin. No ball marked: positionless putts by the pin.
- **Pin default:** the last putt with a position plus 1 m towards the green centre; the centre with none. Positionless putts before the pin sit 1.2 m apart, turned 60° off the line back to the last putt so they don't hide it.
- **Editing** (`applyTrayEdit`): the tray is saved with `edited: true` and the pin fixed where it is; `putts` = the tray's count, `puttsAuto` dropped; `firstPutt` = **first putt to the pin**, not to the next putt: the stats read `firstPutt` as the distance from the hole (proximity, strokes gained), and for a one-putt they're the same. Left alone if the first putt has no position; null with no putts.
- **Count on the hole screen** (`keepTrayInStep`): a saved tray gains a positionless putt or loses its last one.
- **Touch:** pointer events, `touch-action: none` on the drawing; the nearest putt or pin within 28 px (the pin answers at its hole and its flag); more than 6 px is a drag; a tap on a putt removes it, on empty green adds one in the order that adds least path length. Undo per sheet.
- **Changed in 0.11.1 (7 Dec, Trent):** the hole screen's *Putts on the green* row is always shown (Trent wants to set putts as he finishes the hole, not after moving on). The first putt length buttons (<1 … 15+) are gone: first putt length comes only from the tray (lengths entered earlier stay). New `holes[n].firstPuttLeave`: how close the first putt finished, from the second putt's spot to the pin, 0 for a one-putt, null when the second putt has no position; set on edit and kept in step by the count. In `deriveHole` as `puttLeave` and the CSV as `first_putt_left_m`. The tray's list gives each putt's distance from the hole.
- **Stats page (0.11.2, 7 Dec, Trent):** *First putt left* tile (pooled over missed first putts with a leave; trend metric `puttLeave`, per-round average in `deriveRound`) and a *Putting* section from `puttingByDistance` (stats.js): leave, % left inside 1 m / outside 2 m, and per first putt band (`PUTT_BANDS`: <2, 2–4, 4–7, 7–12, 12+ m) holes, putts per hole, 1-putt %, 3-putt %, leave. Bands need a first putt length; the leave figures use every hole with one.
- **Zoom (0.12.1, 10 Dec, Trent):** pinch (two pointers; whatever the first finger was doing is dropped), + / − buttons (zooming in centres on the putts and pin in view), *Whole green*, mouse wheel. Up to 8×. One finger on empty green pans once zoomed (a tap still adds a putt). Markers, hit areas and labels keep their screen size, so zooming in gives finer placement. The view is the SVG's viewBox, clamped inside the original frame.
- **Pin from a double press (0.12.2, 10 Dec, Trent):** the 22 Oct rule (double press = holed out) put to use, app only; firmware 0.4.0+ already flags double-press labels. `pinMarks` (trackerround.js): each double press with a position goes to the hole in play then, or the hole before if that's the green it was pressed on (within `PIN_NEAR_M` = 8 m of the outline or circle, or inside it); presses near no green are dropped; the last on a hole wins. Saved as `holes[n].pinMark = { lat, lon, time, id: pin-<log>-<seq> }` by `applyPinMark` in every tracker round (not only the beta). An unedited tray's pin is the mark; the greenPos-built tray spreads its putts towards it. Saved trays now record `pinSource` ('player' | 'tracker' | 'default'); an edited tray whose pin wasn't placed by the player takes a new mark and recomputes first putt length and leave; trays from before 0.12.2 count as the player's. A double press no longer labels a swing as a real shot, isn't counted as a chip/putt press, and isn't a missed shot. Drawn dashed, with a note under the tray; the hole screen reminds tracker rounds to double press. Why the button first: [answer of 10 Dec] it's exact in time and already recorded, and these presses are the labels needed to tune automatic hole-out detection (the bend to pick the ball out) later.
- **Pin without a press (0.36.0, 29 Dec, Trent):** in beta rounds the pin is marked where the player bent down for the ball after the last putt (`holes[n].pinFound`, `pinSource` 'bend'). A press or a drag goes before it. It's a likely spot, not a hole-out: nothing else goes by it. Details in [pin-finding.md](pin-finding.md).
- **Short or long (0.12.3, 10 Dec, Trent):** `holes[n].firstPuttLong` = `miss(first putt, pin, second putt).long` (geo.js, as approaches), negative short; null for a one-putt or an unplaced putt. Set with the other figures on edit, by the count and by a new pin mark. `deriveHole` → `puttLong`; `shortLong()` in stats.js (count, % short / long, average distance each way; < 0 is short, 0 and over long) per round, in `puttingByDistance` overall and per band; Stats page tile + bar + table column; trend `puttShort`; CSV `first_putt_long_m`; tray summary says "left 0.9 m short/long".
- **Older trays (0.12.5):** when `firstPuttLeave` / `firstPuttLong` weren't saved (trays edited in 0.11.0–0.12.2), `deriveHole` works them out from the saved tray if it was edited, has a pin and matches the putt count. Unedited trays don't count (the pin is a guess).
- **Backups:** the tray is part of the round. Import keeps a tray on the phone when the file's hole has none and the same putt count (`mergeImportedRound`), so an older backup can't remove it. CSV: `proximity_m` already is the first putt length; no new column.

## Capture mode additions (Phase 3b)

Ground truth for short game, using the button rule already agreed (press 2–5 s after each chip and putt):

- Keep an 8 s ring buffer: IMU at 104 Hz (enough for short game) plus the audio envelope downsampled to 250 Hz. About 12 KB of RAM.
- On a short-game press, save the 8 s before the press as a labelled short-game snippet (about 12 KB in flash).
- On a double press, log a holed-out record (time and position) as the pin label.
- Negatives: at round start the app sends the round's green centres to the tracker (new Control command, about 18 × 8 bytes). In capture mode, the tracker also saves a snippet for any step-free burst within 40 m of a green centre, at most one per 10 s. That collects practice strokes, flag tending and ball marking next to the real strokes.
- Flash: 18 holes is about 60 short-game snippets (about 0.7 MB) plus the full swings, so sync after every round.
- Button gestures: single press = label (existing rule), double press = holed out, long press = round start and end. The label rule must not treat the two presses of a double press as two short-game labels.

The Phase 4 notebook then plots short-game snippets, tunes the pause and burst thresholds, and reports recall and false strokes against the labels and the scorecard.

## Starting thresholds (to tune)

Pause 2 s; stroke pause 3 s; burst 30–300 deg/s, 0.3–1.5 s, no step jolt within ±0.5 s; stillness after 1 s; crouch over 50°; merge 3 m and 20 s; near green 40 m; fringe 3 m. All set from the app, so retuning needs no reflash.

## Next round protocol (adds to the agreed one)

Press after every chip and putt, double press after holing out, and note gimmes and practice strokes.

## Limits to show in the app

- GPS is about 2–3 m. Putt counts are the reliable output; putt distances under about 5 m are near the noise, so make % by distance and proximity are approximate.
- A gimme picked up without a putt isn't a stroke the tracker can see.
- Whether a stroke near the edge was from the green or the fringe depends on the OSM outline and GPS, so a putt from just on the green can show as a chip (or the reverse). The putt tray fixes it.
- Long waits on the green with a practice stroke can add a putt; the score check flags these.

## Done when

On two 18-hole rounds (or four 9-hole rounds), checked against the button labels and scorecard:
- Putt count right on at least 15 of 18 holes per round.
- At least 90% of chips detected, with no more than 1 false chip per round.
- Pin within 5 m of where Trent holed out on at least 15 holes.
