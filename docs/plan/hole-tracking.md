# Which hole: moving on by itself, shots on the right hole, shots that could be either (app 0.32.0)

## Decisions (25 Dec 2026)

- Trent: "Start adding moving to the next hole automatically. Some shots were tracked on the wrong hole if a shot accidentally went onto or near a different tee box. Make sure shots are tracked on the correct hole and shots that could be either hole should be marked on both holes." Auto-advance was on the 21 Dec shortlist and the 25 Dec premium list. Claude chose the design below; nothing in it is permanent (any shot can be moved, auto-advance can be turned off).
- **Why shots went on the wrong hole.** Since 14 Nov a tracker swing went on the hole on screen, with one exception: a swing within 5 m of the next hole's mapped tee box (15 m of its tee point without one) was taken as teeing off on the next hole, and every swing after it went there too until the screen changed. The next tee is usually beside the green, so a ball that finished by it was chipped from "the next tee": the chip became the next hole's tee shot, the real tee shot its second, and the hole being played lost a stroke and (with the beta) its putts.
- **Read as:** a shot is never put on a hole from where it was hit alone. Each hole's shots are worked out from the whole round so far: where every shot was hit, the putts and time on each green, where the tracker walked, the time between shots and holes, and the holes chosen by hand. A swing by the next tee after a putt-less approach, two minutes later, is a chip; one after putting and walking off is a tee shot.
- **"Marked on both holes"** read as: a shot the app can't place shows on both holes, with a **?**, and counts once, on the likelier hole, so the round's total is right either way. It settles by itself when later shots or putts make it clear, or with a tap on either hole. A stroke can't count on two holes, so counting it twice was ruled out.
- **Moving on by itself**: the hole screen moves to the next hole once the app is sure the last one is finished and you've moved on (putts felt or entered, or time on the green, then the next tee; or a tee shot on the next hole confirmed by what came after it). Walking past the next tee on the way to your ball, or parking the bag by it before putting, doesn't move it. A glass note says where it went, with **Back to 6**. On by default, with a switch on the start sheet (remembered). The last hole never moves on: *Finish round* stays yours.
- **Any shot can be moved by hand**: the shot sheet gains a **Hole** row (the hole before, this one, the hole after). Arccos and Golf Pad both offer this, because no detection is perfect.
- Finished rounds aren't changed by the update. A tracker round's scorecard gets **Check shots are on the right holes**, which runs the new rules over the shots still on the phone and says what it moved.

## How it decides (`js/holeplay.js`)

The round is a line of holes in the order they're played (`playOrder`, so a nine played twice is 10–18 then 110–118). Everything recorded goes on one timeline, oldest first:

| Evidence | From | What it says |
|---|---|---|
| Full shot | tracker swings, Mark ball | where it was hit; the first on a hole should be on its tee |
| Putting | the tracker's stroke candidates on a green (any round with firmware 0.7.0+, beta or not), grouped into one visit per green | that hole is being finished |
| Time on a green | 25 s or more inside (or within 4 m of) a green, from the tracker's track (a position every 8 s, firmware 0.6.0+) or the phone's GPS while the app is open | putting: that hole is being finished |
| Waiting on a tee | 20 s or more on a tee with no shot from there | about to play that hole |
| Pin | a double press on a green | holed out |
| Putts or a score entered by hand | the hole screen (time kept from 0.32.0) | that hole is finished |
| Hole chosen by hand | moving forward on the hole screen and staying 45 s | where you thought you were |
| Shots fixed by hand | Mark ball (when the app was sure), a hole chosen in the shot sheet, a ? accepted, a shot dragged or renumbered | that shot's hole |

Every possible way of playing the round in order (stay on a hole, or move on to the next; skipping one costs a lot) is scored, and the best is kept (dynamic programming over the timeline, with a hole and "teed off yet / putted yet" as the state). The scores, as log-odds (positive for, negative against):

- **First shot on a hole**: +2.5 within 8 m of a tee box or the tee point, falling to −0.6 at 25 m and −3 at 80 m. A tee shot the tracker missed is allowed: −2.5 plus the shot's score as a later shot.
- **A later shot**: +1.5 within 35 m of the green or 25 m of the line of play, falling to −1 at 60 m off the line and −4 at 150 m. No closer to the green than the shot before: −1.5 (a re-tee or a duff), and less for going backwards. A full shot after putting on the same hole: −3.
- **Putting** on the hole's green: +2 (one stroke) or +3 (two or more); time on the green +2.5 (+1.5 for a green with only a point); a pin +3. Nothing against other holes: they just don't get it.
- **Waiting on a tee**: +1 before that hole's tee shot; −1.5 for still being on the hole before after putting on it.
- **Moving on to the next hole** without putting on the last one: −2.5 when the tracker's track covers that time (it would have seen you on the green), else −0.7; nothing when the putts were entered by hand. A first shot on the next hole sooner than you could have walked to the green, putted and walked to the tee (1.6 m/s and 30 s of putting): −1.5; faster than a cart could: −3.
- **Skipping a hole**: −3 (two: −6).
- **A hole chosen by hand**: −1.5 for the hole either side, −3 further. Each shot also leans 0.2 towards the hole on screen when it was hit, so a tie keeps the old behaviour.
- **A shot fixed by hand** on another hole: −12 (it decides).

**Either hole**: for each shot, the best way of playing the round with it on each hole is scored (max-marginals: the forward and backward passes). When the best hole leads the hole either side by less than 2, the shot shows on both (`maybeHole`). **Moving on** happens when the round's best state now (with the phone's position as the last piece of evidence) is on a later hole than the screen by 2.5 or more.

Worked examples (tests in `tests/holeplay.test.mjs`):

- The approach on hole 5 finishes beside the 6th tee; chip; two putts on 5; tee off on 6. The putts settle it: the chip is hole 5's by far, the tee shot hole 6's.
- The same with no putts or track recorded: the chip shows on both holes until the real tee shot comes (two shots from the 6th tee, one a no-progress second, make the chip hole 5's).
- Putts not recorded, tee off on 6 after five minutes: both holes until 6's second shot, down its fairway, settles it on 6.
- Parking the bag by the 6th tee before walking on to the green: no move (5 isn't finished); after putting and walking back to the tee: moves on.
- A drive into the trees by the next tee: stays on the hole (too soon after the tee shot to have finished it).

## On the hole screen

- **Moving on**: the header's number rolls over as for a tap on ›, and a glass note under the header says *On to hole 6* with **Back to 5** for six seconds. It waits while a sheet is open, the map is being dragged or the tee and green are being marked. Moving to a hole by hand stops it from moving on again until there's something new (a shot, putts, or reaching another tee).
- **A shot that could be either hole**: on the hole it counts on, its number has a dashed ring and *or 6?*; on the other hole it's a dashed **?** on the map and a row *Could be this hole's tee shot · counted on hole 5*. Either opens **Which hole was this shot on?** with the two holes and what the app knows (*12:42 · 6 m from the 6th tee, 24 m from the 5th green*).
- **Mark ball** asks the same rules first: sure it's the next hole, it marks it there and moves on; unsure, it marks it on the hole on screen and on the next (both), to settle with the next shot.
- **The shot sheet** has a **Hole** row to move any shot to the hole before or after.
- The scorecard lists shots that could be either hole, with a link to each.

## Settings and records

- Start sheet: **Next hole: By itself / I'll move it** (setting `autoAdvance`, kept on the round as `round.autoAdvance`).
- Shot: `maybeHole` (the other hole it could be on), `holeByHand` (the player chose its hole).
- Hole stat: `doneAt` (when putts or a score were first entered by hand).
- Round: `holeLog` entries gain `by` (`hand`, `auto`, `start`), and every round keeps one now, not only tracker rounds.
- Nothing new goes to the course server. The CSV gains `maybe_hole`.

## Not done

- The app's rules can't see where a ball finished, only where it was hit from. A hole whose last shot left the ball far from the green with nothing after it (a pick-up) looks like an unfinished hole.
- Holes played out of order (a closed hole, a crossover) are left to the player: choose the hole by hand and the rules follow it.
- The weights are a first guess, checked on made-up rounds only. Trent's next tracker rounds (Export all three) will tune them.
