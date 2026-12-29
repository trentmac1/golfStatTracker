# Cart rounds and hole-outs (app 0.34.0, PR #31)

*28 Dec 2026: tried on the course (Wantima, 18 holes in a cart). None of its false shots was made sitting in the cart or getting in or out. What that round showed was missing is in [detection-tuning.md](detection-tuning.md) (app 0.35.0), which adds a turn check for standing knocks and changes when the hole screen moves on.*

What the 26 Dec round at Wantima taught: swings made sitting in a cart or getting in and out of it aren't shots, the better swing is kept when two come from one spot, picking the ball out of the hole isn't a putt, and the hole screen stays where it's put.

## Decisions (26 Dec 2026)

- Trent, after a cart round: "I was using a cart today and the different movement caused shots to be detected when I was not hitting. I double pressed the button when taking the ball out the hole on a few holes also check the previous rounds for some data. Use this data to improve the tracker detection. Use max effort."
- **Fixed in the app, no reflash.** The tracker records candidates and the app decides (CLAUDE.md), and it already records enough: each swing record has 1.5 s of motion before the peak, so the way the tracker sat at address, and the motion track (firmware 0.6.0+) has which way up it was and how fast it moved every second.
- **The data.** Only two rounds in Trent's files have the tracker's raw motion: 26 Dec (Wantima, in a cart, 14 holes, 95 swings saved) and 18 Dec (Keperra, walking, 18 holes). The 29 earlier rounds in the backup (11 Oct–16 Dec) have the shots, their times, the tracker's peak and impact and Trent's answers on the ? pins, but no motion, so they couldn't be replayed. None of them looks like a cart round by its pace.
- **Rounds already played aren't changed** by the update: a sync or *Check shots* on the 18 and 26 Dec rounds adds, removes and moves nothing (checked on both).

## What went wrong on 26 Dec

- **The cart.** The motion track has 56 rides (8–137 s, median 44 s, 44 minutes in all). 18 swings were made sitting in the cart or within 6 s of getting in or out; none had a golf turn. Three became shots (Trent deleted them) and others ? pins; three of the ? pins Trent accepted as stand-ins for shots the tracker missed (holes 3, 4 and 5) were cart moments too. The beta also turned one cart moment into a chip.
- **Same spot.** When several swings come from one spot (15 m, 3 minutes), the loudest and cleanest was kept. At 7 of the 33 shots Trent kept (5 of 35 on 18 Dec) that was a knock or waggle with no golf turn, and the real swing beside it was quieter or sounded like a thud. The shot was in the right place, but from the wrong swing.
- **Putts.** On hole 4 the beta counted 3 putts for Trent's 2: the third was him bending for the ball, 5 s before his double press. Hole 5 had the same.
- **The hole screen** went from 5 to 6 by itself five times in 30 s (3:21 pm) while Trent kept going back to 5. After a hole chosen by hand, anything new let it move on again, and time on the tee or green Trent was already on counted as new whenever the phone's fixes started a fresh visit there. The phone's own GPS isn't in the export, so that's the likeliest cause rather than a replay; replaying the tracker's evidence alone moves on 6 times in the round, none within a minute of a hole chosen by hand. The hold was also only in memory, so reopening the app lost it.

## How it decides (`js/capturelog.js`, `CART`)

- **Which way is up.** The tracker lies along the thigh in the front pocket. Standing at address, gravity runs along the thigh; sitting, the thigh is level and gravity runs across it. A swing's address gravity is the mean acceleration from 1.44 to 0.72 s before its peak (`addressGravity`). The tracker's up for a session is the main direction of the address gravity of its *clear* golf swings (a turn of 40° or more about the vertical and still at address, 20 °/s or less), with at least 3, worked out again without any more than 30° away (`uprightAxis`). On 26 Dec the clear swings sat within 14° of it, every shot Trent kept within 28° (a bunker shot) and the swings made sitting 47–83° away.
- A session with fewer than 3 clear swings (a restart mid-round) takes the up of the log's other sessions when one of its own clear swings agrees within 30°; a session with none (a table test) gets no cart rules.
- **Sitting.** A swing 45° or more from up (`CART.seated`) was made sitting down: not a shot and not a ? pin.
- **Rides** (`cartRides`): from the motion track, sitting for 6 s or more (breaks of 3 s or less joined) while moving 15 m or more (fixes within 4 s of each end) or at 2.5 m/s or more. Anything from 4 s before a ride to 8 s after it (getting in, getting out) is from the cart: swings (`notShots` reason `cart`), near-miss rejects (no ? pin) and chip or putt candidates. A candidate made sitting down is left out too. On 26 Dec the closest real shot was 14 s before Trent sat down. 18 Dec's one ride is the drive to the course, outside the round.
- **Same spot** now keeps, in order: the swing Trent labelled with the button, a clear golf swing, a clean one (no thud or knock), then the louder. A sync won't add a swing at a spot Trent already answered for (he deleted the swing chosen there, or changed a tracker shot there), so a different pick can't bring a deleted shot back or add the same shot twice (`trackerround.js`, `spotTaken`).
- **Putts** (`shortgame.js`, `isPickUp`): a candidate on the green that turns back more than 60 °/s and keeps moving after it (still-after 50 °/s or more) is the ball coming out of the hole, not a putt. It also comes last among candidates within 3 s, so it can't crowd out a tap-in. On 18 and 26 Dec, the bend 4–8 s before four of the five double presses turned back 110–155 °/s and kept moving; every other putt felt on those rounds turned back 50 or less. (29 Dec: over three rounds 21 of 27 came 1–5 s after the last putt, so it's mostly him stepping off towards the hole. Never a putt either way, so the rule stays.)
- **The hole screen** (`holeplay.js`, `heldByHand`): after a hole is chosen by hand it doesn't move on for a minute, then only for something new (a shot, putts, time on a green, or a tee it wasn't already waiting on). The hold comes from the round's hole log, so it lasts when the app reopens. From 0.35.0 the screen also waits until the hole's putts or score are in and you've stopped touching it ([detection-tuning.md](detection-tuning.md#the-hole-screen-jsholeplayjs-moveonfrom)).
- **Training data export** (version 10; 11 from 0.35.0): each session's `upright_axis` and `cart_rides` (start, end, metres moved, speed); each swing's `address_gravity_g`, `address_tilt_deg` and `not_shot` (`cart` among the reasons); each stroke candidate's `tilt_deg` and `in_cart_ride`; each reject's `in_cart_ride`. The Training data screen says *Not a shot: in or getting out of a cart*.

## The double presses

- Trent double pressed on holes 4 (3:10 pm) and 13 (5:05 pm) on 26 Dec, and both registered and became pins (he confirmed the same day: those were the only two). The firmware counts a double press only when the two presses are within 0.7 s of each other with no other press within 2.5 s. Two presses further apart, or three or more, are taken as the button rubbing while walking and dropped; the Tracker screen counts them, the export doesn't.
- On both rounds, the last putt the tracker felt came 10–18 s before the press and the bend for the ball 4–8 s before it. The bend is no use on its own for finding hole-outs: it happens at every hole. From 0.36.0 the bend after the last putt marks the pin without a press ([pin-finding.md](pin-finding.md)).
- No press was lost, so the firmware's rule stays. If one ever goes missing, the firmware could allow up to about 1 s between the two (a pair with nothing else for 2.5 s either side isn't walking) and write a record for dropped presses, so the export shows them. That needs a reflash.

## Checked

- Tests: `capture.test.mjs` (the tracker's up from clear swings, a seated swing, a restart mid-round and a table test, rides from the track and swings around them, the export's fields, same spot), `trackerround.test.mjs` (a cart round's swings, rejects and strokes; a spot already answered for), `shortgame.test.mjs` (the pick-up on 26 Dec's hole 4, a tap-in beside one), `holeplay.test.mjs` (the hold after a hole chosen by hand).
- Both rounds replayed from the export, fresh, with the old rules and the new:

| | 26 Dec, old → new | 18 Dec, old → new |
|---|---|---|
| Shots Trent kept from the tracker, found | 33 of 33 → 33 of 33 | 35 of 35 → 35 of 35 |
| False shots (all deleted by Trent) | 7 → 4 | 10 → 10 |
| ? pins (accepted, dismissed) | 39 (7, 6) → 26 (3, 4) | 28 (11, 4) → 28 (11, 4) |
| Beta chips (kept, deleted) | 4 (2, 2) → 3 (2, 1) | none |
| Holes where the beta's putt estimate matches Trent's | 9 of 14 → 10 of 14 | 11 of 18 → 11 of 18 |

- 26 Dec's 4 remaining false shots: 2 standing knocks (holes 4 and 13) and 2 swings after the last hole Trent finished. Of the accepted ? pins it no longer offers, three are the cart moments above (a nearby ? is still offered on hole 3) and one is now a shot by itself (hole 8's drive).
- Hole rules: every shot on both rounds stays on the hole Trent left it on, with none that could be either, with or without the hole log.

## Not done

- Seated swings are still saved on the tracker and take its storage; only the app leaves them out.
- A session needs 3 clear golf swings before it knows which way is up. Until then the cart rules can't run, so a cart moment early in the round can show as a shot; it goes at the next sync once the tracker knows (unless it has been changed by hand).
- Standing knocks (a club against the cart, the bag) are left to the existing checks. *0.35.0: a swing without a golf turn isn't a shot, which takes these out too.*
- Rides need the motion track (firmware 0.6.0+); seated swings need only the swing.
