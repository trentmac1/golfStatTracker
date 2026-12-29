# Which hole: moving on by itself, shots on the right hole, shots that could be either (app 0.32.0)

## Decisions (25 Dec 2026)

- Trent: "Start adding moving to the next hole automatically. Some shots were tracked on the wrong hole if a shot accidentally went onto or near a different tee box. Make sure shots are tracked on the correct hole and shots that could be either hole should be marked on both holes." Auto-advance was on the 21 Dec shortlist and the 25 Dec premium list. Claude chose the design below; nothing in it is permanent (any shot can be moved, auto-advance can be turned off).
- **Why shots went on the wrong hole.** Since 14 Nov a tracker swing went on the hole on screen, with one exception: a swing within 5 m of the next hole's mapped tee box (15 m of its tee point without one) was taken as teeing off on the next hole, and every swing after it went there too until the screen changed. The next tee is usually beside the green, so a ball that finished by it was chipped from "the next tee": the chip became the next hole's tee shot, the real tee shot its second, and the hole being played lost a stroke and (with the beta) its putts.
- **Read as:** a shot is never put on a hole from where it was hit alone. Each hole's shots are worked out from the whole round so far: where every shot was hit, the putts and time on each green, where the tracker walked, the time between shots and holes, and the holes chosen by hand. A swing by the next tee after a putt-less approach, two minutes later, is a chip; one after putting and walking off is a tee shot.
- **"Marked on both holes"** read as: a shot the app can't place shows on both holes, with a **?**, and counts once, on the likelier hole, so the round's total is right either way. It settles by itself when later shots or putts make it clear, or with a tap on either hole. A stroke can't count on two holes, so counting it twice was ruled out.
- **Moving on by itself**: the hole screen moves to the next hole once the app is sure the last one is finished and you've moved on (putts felt or entered, or time on the green, then the next tee; or a tee shot on the next hole confirmed by what came after it). Walking past the next tee on the way to your ball, or parking the bag by it before putting, doesn't move it. A glass note says where it went, with **Back to 6**. On by default, with a switch on the start sheet (remembered). The last hole never moves on: *Finish round* stays yours.
- **Any shot can be moved by hand**: the shot sheet gains a **Hole** row (the hole before, this one, the hole after). Arccos and Golf Pad both offer this, because no detection is perfect.
- Finished rounds aren't changed by the update. A tracker round's scorecard gets **Check shots are on the right holes**, which runs the new rules over the round's shots and lists what it moved, with **Put them back**.
- A shot marked with Mark ball when the rules can't tell counts on the likelier hole, and on the hole on screen when the two are close (a lead under 0.5), so a near tie doesn't take the shot off the screen you're looking at. *Replaced 26 Dec, below.*
- **28 Dec 2026: the screen waits until you've finished with the hole** (app 0.35.0). On the first round with 0.34.0 it moved on 10 times and Trent went straight back 8 times: it moved just as he opened the phone to put the putts in. Now it needs the hole's putts or score put in by hand (or a shot saved on a later hole) and 30 seconds without a touch. *Check shots* on a finished round only moves shots; it never adds or removes any.
- **26 Dec 2026, Trent: "Make sure when marking a shot by hand it goes to the hole on the screen."** From 0.34.0, Mark ball always marks the shot on the hole on screen and the rules never move it, whatever the round looks like: no asking the rules, no shot on two holes, no moving on after it. A tee shot marked before the screen has moved on goes on the hole before; move to the next hole first, or use the shot's Hole row. Marks from 0.32.0–0.33.0 that the rules placed (`holeAuto`) stay theirs to move.

## How it decides (`js/holeplay.js`)

The round is a line of holes in the order they're played (`playOrder`, so a nine played twice is 10–18 then 110–118). Everything recorded goes on one timeline, oldest first:

| Evidence | From | What it says |
|---|---|---|
| Full shot | tracker swings, Mark ball | where it was hit; the first on a hole should be on its tee |
| Putting | the tracker's stroke candidates on a green (any round with firmware 0.7.0+, beta or not), grouped into one visit per green | that hole is being finished |
| Time on a green | 24 s or more inside (or within 4 m of) a green, from the tracker's track (a position every 8 s, firmware 0.6.0+) or the phone's GPS while the app is open | putting: that hole is being finished |
| Waiting on a tee | 20 s or more on a tee with no shot from there | about to play that hole |
| Pin | a double press on a green | holed out |
| Chip (beta) | a chip stroke the tracker felt beside a green | play on that hole |
| Putts or a score entered by hand | the hole screen (time kept from 0.32.0) | that hole is finished |
| The round finished | Finish round | play ended on the last hole |
| Where the phone is now | GPS while the hole screen is open | on a tee (after about 10 s there), on a green, or along a hole |
| Hole chosen by hand | moving forward on the hole screen and staying 45 s; or going back within 3 minutes of the app moving on by itself (*Back to 5*) and staying 45 s | where you thought you were |
| Shots fixed by hand | Mark ball (always the hole on screen, from 0.34.0), a hole chosen in the shot sheet, a ? accepted, a shot dragged or renumbered | that shot's hole |

Every possible way of playing the round in order (stay on a hole, or move on to the next; skipping one costs a lot) is scored, and the best is kept (dynamic programming over the timeline, with a hole and "teed off yet / putted yet" as the state). The scores, as log-odds (positive for, negative against):

- **First shot on a hole**: +2.5 within 8 m of a tee box or the tee point, falling to −0.6 at 25 m and −3 at 80 m. A tee shot the tracker missed is allowed: −2.5 plus the shot's score as a later shot.
- **A later shot**: +1.5 within 35 m of the green or 25 m of the line of play, falling to −1 at 60 m off the line and −4 at 150 m. No closer to the green than the shot before: −1.5 (a re-tee or a duff), and less for going backwards. A full shot after putting on the same hole: −4; after time on its green: −2.
- **Putting** on the hole's green: +2 (one stroke) or +3 (two or more); time on the green +2.5 (+1.5 for a green with only a point); a pin +3; a beta chip beside it +1. Nothing against other holes: they just don't get it.
- **Waiting on a tee**: +1 before that hole's tee shot; −1.5 for still being on the hole before after putting on it.
- **Moving on to the next hole** without putting on the last one: −2.5 when the tracker's track covers that time and the green is mapped (it would have seen you on the green), else −0.7; nothing when the putts or score were entered by hand. A hole left with no shot on it: −3 (−1.5 if its putts or score were entered: the tracker missed its shots). A first shot on the next hole sooner than you could have walked to the green, putted and walked to the tee (1.6 m/s and a minute of putting): −1.5; faster than a cart could: −3.
- **Skipping a hole**: −3 (two: −6).
- **Putts or a score entered for a hole the plan hasn't reached yet**: −2.
- **A finished round**: play ended on the last hole (−3 for any other), with a shot on it (−3 without, −1.5 if its score was entered).
- **A hole chosen by hand** (moving forward and staying 45 s, not undone within 3 minutes; or going back and staying, straight after the app moved on): −2 for the hole either side, −4 further. Each shot also leans 0.2 towards the hole on screen when it was hit (chosen by hand, not moved there by the app), so a tie keeps the old behaviour.
- **Where the phone is now** (the hole screen's own runs): on a tee, as waiting on that tee; on a green +0.5; along a hole up to +0.3.
- **A shot fixed by hand** on another hole: −12 (it decides).

**Either hole**: for each shot, the best way of playing the round with it on each hole is scored (max-marginals: the forward and backward passes). When the best hole leads the hole either side by less than 2, the shot shows on both (`maybeHole`); once on both, it stays on both until the lead reaches 2.5, so it doesn't flicker. **Moving on** happens when the round's best state now (with the phone's position as the last piece of evidence) is on a later hole than the screen by 2.5 or more. A full 18 with all the evidence takes about 11 ms on a PC.

Worked examples (tests in `tests/holeplay.test.mjs`):

- The approach on hole 5 finishes beside the 6th tee; chip; two putts on 5; tee off on 6. The putts settle it: the chip is hole 5's by far, the tee shot hole 6's.
- The same with no putts or track recorded: the chip shows on both holes until the real tee shot comes (two shots from the 6th tee, one a no-progress second, make the chip hole 5's).
- Putts not recorded, tee off on 6 after five minutes: both holes until 6's second shot, down its fairway, settles it on 6.
- Parking the bag by the 6th tee before walking on to the green: no move (5 isn't finished); after putting and walking back to the tee: moves on.
- A drive into the trees by the next tee: stays on the hole (too soon after the tee shot to have finished it).
- A finished round whose last tee is beside the green before: the last hole's one shot stays on it (its score was entered).
- Keperra's real layout (the OSM fixture): every hole whose next tee is within 45 m of its green, with an approach finishing 3 m from that tee, stays on its hole.

## On the hole screen

- **Moving on**: the header's number rolls over as for a tap on ›, and a glass note at the foot of the map (in reach of a thumb; the aim card steps aside) says *On to hole 6* with **Back to 5** for six seconds. From 0.35.0 it needs all of this (`moveOnFrom` in `js/holeplay.js`): play is on a later hole by the rules above; the hole's putts or score are in, or a shot is saved on a later hole; 30 seconds since the last touch; and 15 seconds since the hole came on screen or the app was opened (a hole finished before the app was opened goes straight on). From a finished hole it goes to the first later hole with shots but no putts yet, up to the one being played. Looking back two or more holes, it only moves once the app has been put away and opened again. It waits while a sheet is open or the tee and green are being marked, and a tap on › within 2 seconds of it moving does nothing (it was meant for the hole before). It checks every few seconds with the phone's GPS, and after each tracker sync. Moving to a hole by hand stops it from moving on again until there's something new on a later hole (a shot, putts felt, time on a green, or waiting on a tee) or this hole's putts are entered. From 0.34.0 (26 Dec, after the screen went from 5 to 6 five times in half a minute at Wantima while Trent kept going back): never within a minute of the choice, time on the tee or green you were already on when you chose isn't new, and the choice is read from the round's hole log, so it holds when the app reopens (`heldByHand`, [cart-rounds.md](cart-rounds.md)).
- **A shot that could be either hole**: on the hole it counts on, its number has a dashed ring and *or 6?*; on the other hole it's a dashed **?** on the map and a row *Could be this hole's tee shot · counted on hole 5*. Either opens **Which hole was this shot on?** with the two holes and what the app knows (*12:42 · 6 m from the 6th tee, 24 m from the 5th green*).
- **Mark ball** marks the shot on the hole on screen, and nothing moves it there (0.34.0, Trent's choice on 26 Dec). From 0.32.0 to 0.33.0 it asked the rules first: sure it was another hole, it marked it there and moved on; unsure, it marked it on both.
- **The shot sheet** has a **Hole** row to move any shot to the hole before or after. A hole chosen there (or in *Which hole*) is the player's: the rules leave that shot alone from then on. Putting a shot on the next hole says play has moved on, so the screen follows a few seconds later (with *Back to*).
- A tracker sync that finishes while the hole screen is opening is caught (the session counts its passes that changed anything; the screen reads the shots again when the count moved).

## On the scorecard

- **A shot could be either hole**: dashed glass under the title, a row per shot (*Hole 5 or 6 · 12:42*) that opens the hole it counts on.
- **Check shots are on the right holes** (finished tracker rounds): runs the rules over the round's shots (the tracker's records too while they're on the phone; without them, the shots, putts and scores). It lists each shot it moved (*Hole 6 › 5 · 12:42*), says how many could be either hole, and offers **Put them back**, which returns them and marks them as chosen by hand. From 0.35.0 it never adds or removes a shot, however the rules for finding them have changed since the round, and counts putts and chips again only on holes that gained or lost a shot. From 0.36.0 it also marks the pin on greens you haven't edited, where you bent down for the ball ([pin-finding.md](pin-finding.md)).

## Settings and records

- Start sheet: **Next hole: By itself / I'll move it** (setting `autoAdvance`, kept on the round as `round.autoAdvance`).
- Shot: `maybeHole` (the other hole it could be on), `holeByHand` (the player chose its hole), `holeAuto` (Mark ball put it where the rules said; 0.32.0–0.33.0 only).
- Hole stat: `doneAt` (when putts or a score were first entered by hand).
- Round: `holeLog` entries gain `by` (`hand`, `auto`, `start`), and every round keeps one now, not only tracker rounds.
- Nothing new goes to the course server. The CSV gains `maybe_hole`.

## Checked

- `tests/holeplay.test.mjs`: a six-hole loop with every next tee 15–20 m off the green before it, played by a simulated golfer (the tracker's track every 8 s, putting strokes, the phone's GPS), with each kind of evidence on and off; Keperra's real holes; the speed. `tests/trackerround.test.mjs`: syncing (shots moving, either, the finished round, the CSV column).
- In Chromium at iPhone size: the either-hole shot on both holes, the choice sheet, the Hole row, moving on and *Back to*, choosing a hole in *Which hole* (and a sync after it leaving it there), the scorecard's list and check (and Put them back), Mark ball by the next tee, the start sheet. Picture: `docs/img/hole-tracking.jpg`.

## Not done

- The app's rules can't see where a ball finished, only where it was hit from. A hole whose last shot left the ball far from the green with nothing after it (a pick-up) looks like an unfinished hole.
- Holes played out of order (a closed hole, a crossover) are left to the player: choose the hole by hand and the rules follow it.
- A hole's score minus its putts says how many full shots it had; the rules don't count that yet (only that a hole with a score was played).
- The weights are a first guess, checked on made-up rounds. 26 Dec (Wantima, the first round on 0.32.0) and 18 Dec replayed through them: every shot stays on the hole Trent left it on, none could be either, with or without the hole log. 28 Dec (Wantima, 18 holes) is the same. Nothing to tune from those three; Trent's next tracker rounds (Export all three) will add more: replay each round through the rules and look at every shot that moved or could be either.
