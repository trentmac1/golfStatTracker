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
