# Detection tuned on three rounds: full shots, chips, putts and ? pins (app 0.35.0, PR #33)

Every shot of three tracker rounds was timed from the raw motion and compared with what the app found. The rules below come from that. All in the app: the tracker doesn't need a reflash.

## Decisions (28 Dec 2026)

- Trent, with **Export all three** after a round on 0.34.0: "This includes new data using the updated fixes. Improve the detection using max effort where beneficial."
- **App only, no reflash.** Everything the new rules need is already in the tracker's records.
- **A shot needs a golf turn.** All 15 false full shots the old rules saved on the three rounds were made with the hips hardly turning: walking, handling a club, a waggle, a knock.
- **A round you've finished keeps its shots.** *Check shots* on a finished round only moves shots between holes; it never adds or removes one, however the rules have changed since (you've already put the round right). The same goes for a round opened again with *Reopen round*, up to when it was finished (`round.settledTo`); shots played after that are found as usual. A shot the new rules find in the settled part, with none on the map near it, is a **?** pin (*the round was already finished*) to add with a tap. Without this, the new rules would add 2 to 4 shots to each of the three rounds, most of them beside the marks and ? pins Trent used for the same shots.
- **The hole screen waits for you.** It moves on once the hole's putts or score are in and you've stopped touching it (below). Trent puts the putts in while walking off, which is when 0.34.0 kept moving the screen.
- Claude chose the rules and thresholds; each is a named constant that can be changed without a reflash.

## The data

| Round | | Full shots | Chips and pitches | Holes with putts entered |
|---|---|---|---|---|
| 28 Dec | Wantima, 18 holes, cart, app 0.34.0 | 44 | 12 | 18 |
| 26 Dec | Wantima, 14 holes, cart, app 0.33.0 | 33 | 9 | 14 |
| 18 Dec | Keperra, 18 holes, walking | 46 | 8 | 18 |

- The time of every shot was worked out from the motion records, the shots Trent kept, marked or accepted, and the club, distance and score of each hole. That list is the yardstick: a shot counts as found when the app saves one within a few seconds of it, and a saved shot with nothing played then is false.
- The 29 rounds before 18 Dec have no raw motion in Trent's files, so they can't be replayed.
- On 28 Dec as played: 56 shots, of which 43 came from the tracker by themselves, 9 were ? pins Trent accepted and 4 he marked by hand. He threw out 4 full shots and 8 chips the app had saved, and a ? pin; by the tracker's records he was standing, not in the cart, for all of them.

## What was wrong with 0.34.0

- **False full shots.** 15 over the three rounds, and none had a golf turn: 21° or less round the peak, where a shot has 40° or more. The old rule only asked for a turn when the strike sounded like a thud.
- **The turn was measured in the wrong place** on some of the hardest swings. It was taken round the fastest moment, and on seven full shots of 18 Dec that came in the follow-through, so the downswing measured 11–34°.
- **Quiet shots never became swings.** A strike below the tracker's sound gate leaves only a small reject record, which could be a ? pin at best.
- **Chips were looked for as they were indoors.** The 26 Nov practice chips turned 46–95 deg/s from dead still. On the course they turned 68–286 deg/s, 33–87°, starting from a waggle, so 20 of 29 were missed, while practice swings by the next tee passed.
- **Tap-ins** were allowed from 150 ms and with any turn back: 20 of the 24 counted were waggles and steps.
- **? pins** came from anything the tracker half-heard: 43 on the three rounds had no shot behind them.
- **Marking a missed shot later** could give two: the tracker's record arrived after the mark, or the mark was made at the next stop, 7–13 m off and 2–8 minutes after the shot.
- **The hole screen** moved on by itself 10 times on 28 Dec, and 8 were undone within two seconds: it moved just as Trent opened the phone to put the putts in.

## Full shots (`js/capturelog.js`)

- **Golf turn** (`golfTurn`): the hips turned 40° or more round the peak (`TURN_SHOT`, as before), or 68° or more in the best 0.27 s from 0.55 s before the peak to 0.07 s after it (`swungDeg`, `SWUNG`). The shots the first window missed turned 75–112° in the second, and nothing else saved got past 60°. A swing without either is *no turn* and isn't a shot. Only checked once the session knows which way up the tracker sits (three clear golf swings, [cart-rounds.md](cart-rounds.md)), so a pocket it can't read loses nothing.
- **Quiet swings** (`quietSwing`): a reject that failed only the sound gate with some strike heard (`QUIET_IMPACT` 430), or only the build-up rule, is a swing if it was a clear golf swing (40° from still) or built up very hard (`HARD_BUILD` 400 deg/s). Real ones were 444 and louder, practice swings on their own 416 or quieter. They become shots like any other.
- **Same spot**: of swings from one spot, in order: labelled by the button, a clear golf swing, loud enough for the sound gate (`LOUD_IMPACT` 1000), clean, louder. The third is new, so a practice swing that brushed the grass loses to the shot.
- **Single presses in a cart ride** label nothing and aren't counted as missed shots. On 28 Dec, 5 single presses were accidents, 3 of them in cart rides. Double presses are as before: all 6 on 28 Dec registered.

## Chips and pitches (`js/shortgame.js`, `STROKE.chip`)

A chip is a stroke of the hips that:

| | Rule | Real chips | Practice swings beside them |
|---|---|---|---|
| Size | peak 45 deg/s or more, 16° or more, 150–900 ms | 68–286 deg/s, 33–87° | about the same |
| Settled before it | movement before it 18.5 deg/s or less | up to 16.5 | often 18 or more |
| Held at the finish | movement after it 57 deg/s or less | up to 52 | often 60 or more |
| Not swung straight back | turn back up to 0.4 of the peak | up to 0.26 | mostly 0.5 or more |
| Round the body | other rotation up to 0.35 of the peak | up to 0.34 | mostly less too |

- The other rotation and the turn back grow with the swing, so they're shares of its peak rather than fixed numbers.
- A practice swing passes now and then: beside the chip, the stroke that struck something is kept; on the next tee, the hole's putts rule it out (below).
- **Where** (`strokeAt`): on the green it's a putt; more than 3.5 m outside a mapped edge and within 40 m, a chip whatever the club; within 3.5 m of the edge (6 m round a green with no outline) the strike decides, 12 or more a chip (putts there sounded 11 or less, chips 13 or more).
- **Not chips**: anything after a putt on that hole more than 15 m from the green, or after the pin; one from within 5 m and 90 s of another (the last that struck something is kept); one within 10 m and a minute of a shot already there, unless it came after a tracker shot and from 5 m further on (a duffed pitch, then the chip).
- **Nearly chips** (`maybeChip`): chip-sized but with more turn back or movement after. Beside a green with no putt yet they're a **?** pin (*it moved more like a practice chip*). There was one on the three rounds: a putt from 4 m off the green.

## Putts

- A putt lasts 300 ms or more (was 250): putts ran 500–960 ms, and bends, steps and twitches on the green mostly under 300.
- It can turn as fast as 250 deg/s (was 150; the longest lag putt was 213), and the other rotation can be 0.28 of the peak when that's more than 20 deg/s.
- A tap-in lasts 300 ms or more (was 150) and turns back up to 0.4 of its peak.
- A practice putt from the same spot counts for 30 s (was 15).
- The hole's count is still the putts felt, with none felt taken as 1 and one felt as 2. Whether one felt putt was the only one can't be told from the data: how far it was from the pin, how long before picking the ball up and the bend for the ball are the same either way.

## ? pins (`js/trackerround.js`)

A ? pin now needs some sign of a golf shot (`maybeGolf`: a turn of 25° round the peak, 45° in the best window, or for a reject a build-up of 300 deg/s), and there are none within 15 m of a green for 10 minutes after its putts or its pin (picking the ball up, putting the clubs away). A clear golf swing dropped as the same spot as another still gets one when it was 10 m or more from it (a mishit and the next shot).

## Marks, and shots you've changed

A hand mark made up to 15 minutes after a shot, within 15 m of it, takes the nearest stroke that isn't on the map yet (`lateMarks`), so the tracker's own record doesn't add it a second time. Each mark takes one stroke. A shot already on the map is never removed by a mark. Mark ball before the shot works as before.

If a practice swing was shown as the chip and you've already set its club, the real chip that comes in beside it (15 m, 90 s) isn't added as a second one. Left alone, the practice swing is replaced by the real chip.

## The hole screen (`js/holeplay.js`, `moveOnFrom`)

The rules for which hole you're playing are as in [hole-tracking.md](hole-tracking.md). What's new is when the screen follows:

- The hole has to be finished with: its putts or score put in by hand, or a shot already saved on a later hole. The beta's own putt count isn't enough.
- 30 seconds since you last touched the screen, and 15 seconds since the hole came on screen or the app was opened. If the putts were in before you put the phone away, it's on the next hole as soon as you open the app.
- From a hole that's done it goes to the first later hole that has shots but no putts, up to the one you're playing.
- Looking back two or more holes, it only moves once you've put the app away and opened it again.
- Going back by hand holds it for a minute as before; then only something on a later hole counts as new.
- A tap on › within 2 seconds of the screen moving by itself does nothing: it was meant for the hole before.

On 28 Dec's log this gives 4 moves, each to the hole Trent wanted next, instead of 10 with 8 undone.

## Training data export (version 11)

Each swing gains `swung_deg`, each button press `in_cart_ride` and each reject `golf_swing` (a quiet swing the app takes as a shot). `not_shot` can be `no turn`.

## Checked

Each round replayed from the raw records with nothing entered by hand, old rules (0.34.0) and new:

| Round | Full shots found | Chips and pitches found | False shots | ? pins with no shot | Holes with the right putt count |
|---|---|---|---|---|---|
| 28 Dec | 41 → 43 of 44 | 3 → 12 of 12 | 9 → 0 | 9 → 1 | 9 → 13 of 18 |
| 26 Dec | 32 → 33 of 33 | 4 → 8 of 9 | 4 → 0 | 20 → 6 | 10 → 10 of 14 |
| 18 Dec | 37 → 46 of 46 | 2 → 7 of 8 | 8 → 0 | 14 → 2 | 11 → 13 of 18 |
| All | 110 → 122 of 123 | 9 → 27 of 29 | 21 → 0 | 43 → 9 | 30 → 36 of 50 |

- Every shot found is on the right hole, and none could be either.
- **These are the rounds the rules were tuned on, so expect the next one to be a little worse.** Two checks of how much:
  - Every threshold set again from two of the rounds only, then tried on the third (searched two ways): 120 to 122 of 123 full shots with none false, 25 to 27 of 29 chips with 3 or 4 false, and the putt count right on 35 of 50 holes. (The kinds of rule were still chosen with all three in view.)
  - Each threshold moved about 10–20% either way on its own: 24 of the 35 changes made no difference, and the worst lost 4 shots (a turn of 45° instead of 40°). The closest calls are that turn, how quiet a quiet swing can be, and a chip's sound and distance at the edge of the green.
- **During a round**, syncing every minute: 4 things show that aren't shots over the three rounds (31 before, most of which stayed). Two are on the 1st hole before the app knows which way up the tracker sits. All go within 5 minutes.
- **Check shots**, and opening the round again, adds, removes and moves nothing on the three saved rounds.
- The hole screen in Chromium on a made-up course: it stays while the putts aren't in, moves 30 s after they are, a double tap on › doesn't skip a hole, *Back* holds, and reopening the app on a finished hole goes straight on.
- Tests (made-up data): `capture`, `shortgame`, `trackerround` and `holeplay`.

One swing on 26 Dec looks like a real shot that isn't in the round: hole 6 at 3:32 pm, 130 m after the 3-wood and 78 m before the chip, a 53° turn from standing still and a loud strike. It isn't counted either way in the table. Reopening the round offers it as a ? pin.

Not found by themselves: a wedge that went 14 m, taken for the same spot as the shot after it (28 Dec, hole 6), and a putt from off the green (18 Dec, hole 6), both now ? pins; and one chip on 26 Dec's hole 13 that can't be made out in the data.

## Not done

- Putts of under a metre or so barely move the hips and often leave no record, so the putt count stays an estimate: check it on each hole.
- `STROKE`'s first values came from the 26 Nov indoor recording, which isn't in the current files, so the new ones haven't been scored on it (`analysis/shortgame/strokes.py` has the new rules, ready to run on a recording).
- Until a session has three clear golf swings (the first hole or two) the turn check is off, so a knock there can show as a shot for a few minutes.
- The next round's files are the real test: replay it fresh with these rules before changing any of them.
