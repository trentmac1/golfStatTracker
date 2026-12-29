# The pin without a double press (29 Dec 2026, app 0.36.0)

## What Trent asked

- "Do I still need to double press for the pin location or can the tracker detect when I take the ball out the cup". Told that the data showed it could, at about the accuracy of the tracker's GPS and on most holes, that it needed no reflash, and that a press or a drag would still overrule it, he said "yes".
- It closes the 10 Dec plan (press now, find the hole-out by itself later, tuned on the presses).

## How it finds the pin (`js/pinfind.js`)

The tracker writes which way up the thigh was every second. Bending down for the ball leans the thigh over for a second or two. That says little alone: a lean as big comes in 16% of the 7 s windows on a green and 19% of those elsewhere, against 10 of the 10 double presses with posture recorded. So it's looked for only where it means something: after the hole's last putt, on the green.

- **A bend** (`bendFinder`): a second when the thigh was at least 6° further from how it stood over that putt than in the seconds around it (1.5–6.5 s either side). Not within 3 s of a crouch (reading a putt, marking the ball) and not getting in or out of a cart.
- **Measured from the putt itself.** Every chip and putt record has the way up of the thigh over the ball, so it works from the first hole, after a tracker restart, and however the tracker sits in the pocket that day. Measuring from the session's *up* (as the cart rules do) put 26 Dec's first pin 13 m off for two hours, until enough swings had been seen.
- **Which one** (`foundPins`): after the hole's last putt that has one, the first clear bend (8° or more), else the first of any. It counts 3–25 s after the hole's first putt and 0.5–15 s after a later one, before the next putt, on the green or up to 3 m off it.
- **No putt felt**: a chip holed or left close gives the pin the same way, but only by a clear bend on the green itself (on 26 Dec's 6th a lean at the green's edge, on the way to the ball, would have been taken for it).
- **Where**: the tracker's position 3 s after the bend. The GPS trails a walker by 1–3 s, and he stays by the hole about that long.

Only in rounds with automatic chips and putts, since it goes by the putts the tracker felt.

![A green's putts before and after: with only the first putt felt, the guessed pin sat beside it; now it's where the player bent for the ball](../img/pin-finding.jpg)

(A made-up round at Keperra. Course outlines © OpenStreetMap contributors, ODbL.)

## What it does in the app

- **Order**: a pin you dragged, then a double press, then the bend, then the old guess (a step past the last putt). Saved as `holes[n].pinFound = { lat, lon, time, logId }` beside any press (`holes[n].pinMark`), so the two can be compared later; `pinSource` is `bend` on a tray that uses it.
- **Putt tray**: the pin is dashed, with "where the tracker felt you bend down for the ball. Drag it if it's off." The hole screen says **Pin found.** A tray that's open when the sync comes in now shows what it brought (putts and pin). First putt length, how close it finished and short or long follow the pin on a tray you've edited, as they do for a press.
- **A tray you edited but whose pin you left as the guess** takes the find while the round is being played. Once the round is finished it keeps its pin: on 18, 26 and 28 Dec a find and a guess Trent had left alone were 4 m or more apart on 5 holes, and at least two of those finds look wrong.
- ***Check shots*** on a finished round marks the pin on greens you haven't edited (3 holes on 28 Dec, 2 on 26 Dec) and changes nothing else.
- **Club spread**: an approach at the green is measured from a found pin, as from a dragged or pressed one.
- **Nothing else goes by it.** A double press says the hole is over, so nothing after it is a putt and the hole rules use it. A bend is only a likely spot: putts, chips, shots and which hole you're on are the same with or without it.

## How well it does

All 50 holes of 18 Dec (walking), 26 Dec and 28 Dec (in a cart), with the double presses taken out of the records first:

| | Holes | Found | How far off | The guess before |
|---|---|---|---|---|
| Pins Trent double pressed | 11 | 10 | typically 0.7 m, worst 3.0 m | typically 4.4 m, worst 8.0 m |
| Trays he set by hand, on a putt the tracker felt | 14 | 10 | typically 2.2 m, worst 4.6 m | typically 3.0 m, worst 7.8 m |
| Every hole | 50 | 39 | | |

- Counting the holes it missed at the guess's distance, the pressed pins average 1.05 m off, against 4.25 m for the guess. The hand-set pins were placed by eye after the hole, so they're only good to 2–4 m themselves.
- **Numbers set on two rounds and tried on the third**: 1.5 m off the pressed pins on average. Over all 4,050 settings tried the best was 1.0 m, the middle 1.4 and the worst 2.8, so the exact numbers matter little. The two that do: the 3 s wait for the GPS (1 s gives 2.4 m), and which seconds around it a lean is compared with (starting 2.5 s off instead of 1.5 gives 2.7 m).
- **Replayed a minute at a time**, as the app saw it on the course: each pin was in place within 75 s of the bend and didn't change again. Between two putts it can sit at the first one's bend for a sync or two.
- Shots, chips, putt counts and ? pins are exactly as in 0.35.0 (122 of 123 full shots, 27 of 29 chips, no false ones, 36 of 50 putt counts).

Not found: 28 Dec 3 and 5; 26 Dec 5, 6 and 9; 18 Dec 2 (no posture was recorded), 3, 6, 9, 21 and 23. Probably wrong: 28 Dec 16 and 26 Dec 12 (a clear bend 13–14 s after the last putt felt, 7–8 m from the guess: more likely picking up a club), and 18 Dec 7.

## Tried and left out

- The first lean of any size (1.4 m off the pressed pins on average, worst 4.0), or the biggest (2.2 m, worst 7.6), against 1.05 m.
- Leaning forward only, or towards sitting (20–50° round): no better than any direction, and the tracker's place in the pocket has to be known first.
- The place he stood 10 s after the last putt, bend or not: as good on the pressed holes, but it always gives an answer, so a wrong one looks the same as a right one.
- Waiting longer than 25 s after a first putt: two more holes, neither clearly right.
- The firmware marking it: nothing it could add. The track already has what's needed, and rules in the app can change without a reflash.

## Next

- A round with 0.36.0, double pressing on a few holes: both pins are saved, so the find can be checked on holes it wasn't tuned on. Expect about 8 in 10 holes, 1–2 m off.
- If they hold up, the first putt's length could fill itself in on trays you haven't edited (today it waits for an edit, as the pin was a guess).
- How to re-run all this: the replay kit in the project's files, `detection-replay/pin/`. Tests: `webapp/tests/pinfind.test.mjs`.
