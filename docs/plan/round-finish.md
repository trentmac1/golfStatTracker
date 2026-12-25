# The round's finish: the card signed and stamped, personal bests, what to practise (app 0.29.0)

## Decisions (25 Dec 2026)

- From the list of ways to make the app feel more premium (25 Dec), Trent said: "Start with the round finish, same style as before", at "MAX effort", looking "premium and well done". The idea on the list: a proper finish to a round, where the card gets signed and stamped, the score counts up, and you see any personal bests and what to practise. Before, *Finish round* saved the round and went to the Rounds page. "Same style" read as the scenes-and-glass look of the other screens ([stats-motion.md](stats-motion.md), [home-motion.md](home-motion.md), [round-screens.md](round-screens.md)). Claude chose the design below. The rest of the list (sharing a round as a picture; icons, launch screen, fonts and haptics; auto-advance, club dispersion, hole notes) waits.
- **Finish round** opens the round's finish (`#/round/<id>/finish`). It's on the scorecard as before, and now also on the last hole of a round in play: its button reads **Finish round** (it read *Finish* and went to the scorecard) and asks about holes with no score first, as the scorecard's does. *Reopen round* on the scorecard still undoes a finish. On a finished round the last hole's button reads *Scorecard*.
- The whole ceremony plays once, straight after finishing. Opened again later (**Round summary** under a finished round's scorecard), the card swings up already written, signed and stamped. A tap on the card plays it all again; a tap while it plays skips to the end.
- **The signature** is signed once with a finger and kept, with its timing, as the setting `signature`: it stays on the phone, goes in the JSON backup with the other settings, and the pencil writes it on every round's card at the speed it was signed. *Not now* lets the stamp come down on an unsigned card; *Sign again* at the foot of the page replaces it for every card.
- **The stamp** is red, ROUND COMPLETE with the club's name round its ring and the date. It's gold, PERSONAL BEST, for a record score: the first round under a mark (120, 110, 100, 90, 80, 70 for 18 holes; 60 to 35 for 9), the first at par or better, or the best round to par.
- **Personal bests** count only rounds dated before the round, so an old round's finish shows what it was at the time. Most need 3 earlier rounds, so one lucky round isn't a record; a hole in one, an eagle or a chip-in shows whatever came before. At most 5, the biggest first.
- **What to practise** is held against Trent's own usual game (his last 20 rounds before this one), not a tour pro's, so it says what cost him today. Until 3 rounds have shots it's against a tour pro, and says so. A round with no shots marked and no putt lengths gets the plain counts (putts, three-putts, greens, fairways, penalties) against his average.
- Nothing was added to Home or Stats, whose scenes were made lighter in 0.28.0 after crashes. The finish borrows the scorecard's day scene, the home page's honour board and one Stats scene, on its own page.

## The page

At the top: ‹ *Scorecard* and *Done*, the course and day with the season's dot, **Round complete** rising letter by letter, and *18 holes · Blue tees · 4 h 12 min* (how long the round took, from its start to Finish; none for rounds typed in afterwards).

**The card** is the club's paper scorecard: the course's name printed in the course green, the date and the holes; per nine a row of hole numbers, par, the score and (when the putts were kept) putts, with OUT and IN; the signature line, the stamp's place and TOTAL in the footer. It fits 18 holes, 9 and odd lengths such as 12, and drops the putts row for a round without putts. Behind it is the round's day as on its scorecard: the season it was played, in its weather and wind. The ceremony, about six and a half seconds:

1. The card swings up off the table to face you, a little past upright and back.
2. The scores are written in hole by hole and ringed as on the scorecard page (circles under par, two for an eagle; boxes over, two for a double or worse), the putts under them.
3. The golf pencil comes in from the right and totals each nine, the number counting up as it writes; then the round's total, the score to par under it (*3 OVER*), and two strokes under the total.
4. It goes to the signature line, signs the card in the player's own hand at the speed it was signed, and lifts away up to the right.
5. The club's stamp comes down with a thud: it squashes a little as it meets the card, the card dips, a faint ring spreads out from it, and the phone gives a short buzz where it can (Safari on the iPhone can't). The gold stamp throws gold sparks.

With no signature saved, the pencil waits over the line, bobbing, with **Sign your card**. A tap on it (or on the card) opens a sheet with a pad (a line, an ×, *Sign here*), *Clear*, *Save signature* and *Not now*. Saved, the pencil signs and the stamp comes down; *Not now* brings the stamp down on the unsigned card.

Under the card, once the stamp is down, **the verdict** rises: one line on the round (*First round under 90*, *Your best round*, *2 shots better than your average*, *Right on your average*, *Your first round in the app*) and its putts, fairways, greens and penalties counting up.

Then, as guided stops like Home and Stats:

- **Personal bests** (when there are any): each as a medal in glass, with its number where it has one (the 90 broken, the eagle's −2, the drive's metres, the putts) or an icon, the record in a line and what it beat (*86. Your best before was 91, at Pine Rivers, 12 Nov*). Gold for records, silver for ones worth a mention (an eagle that isn't the first). Behind them, the home page's honour board, made for the round: the club's name, PERSONAL BESTS, and a line in gold leaf for each best (silver in Dark), going up one by one.
- **What to practise** (when the round says something): *Where the shots went*, four bars from a middle line (off the tee, approach, around the green, putting) for the shots gained or lost against the usual game; a line or two in plain words (*Your putts from 2 to 4 m cost you 1.9 shots more than usual: you holed 0 of 5.*, *Your tee shots gained 1.1 shots on your usual.*); and **Practise next**, the one thing to work on with a drill to do on the practice ground (*Clock drill: put 6 balls round a hole at 3 m…*) and what it's based on. Behind it, the Stats page's scene for that part of the game: the putting green, the bunker, the approach or the tee.
- *Done*, *See the scorecard* and *Sign your card* (or *Sign again*).

Reduce Motion shows the finished card, with *Sign your card* on the line when there's no signature yet, and nothing moves.

## The rules

**Personal bests** (`js/bests.js`, `personalBests`), each against the rounds before this one:

| Best | Needs | Shown as |
|---|---|---|
| Hole in one | nothing | gold |
| Eagle or albatross | gold when it's the first, with 3 earlier rounds; else silver | the score to par |
| Chipped in / holed out from off the green | as the eagle; "chipped in" within 45 m | |
| First round under a mark | 3 earlier full rounds of the same length | the mark |
| First round at par or better | as above | E |
| Best round to par | 2 earlier full rounds of the same length | |
| Lowest at this course (same holes) | 2 earlier rounds there | the score |
| Equals the best round | 3 earlier | silver |
| Best nine here (when the round isn't a record) | 2 earlier of that nine | 9 |
| Longest drive (par 4 and 5 tee shots that count on Stats) | 10 earlier drives | the metres |
| Longest putt holed (4 m or more, from the putt tray) | 5 earlier one-putts | the metres |
| Fewest putts; no three-putts (18 holes) | 3 earlier full rounds with putts | the count |
| Most birdies (2 or more), greens, fairways | 3 earlier full rounds | the count |
| Longest run at par or better (4 or more) | 3 earlier rounds | the run |
| Best ever on a hole (4 or more plays there; not a hole above) | | the hole |

Only one of the round-score bests shows (the strongest), with the others folded into its line (*Also your lowest at Ashgrove*).

**The verdict** (`verdict`): a hole in one or a round-score best (milestone, par or better, best round, lowest here) is the line. Otherwise the score to par against the average of the last 10 full rounds of the same length, with 3 needed: *N shots better/worse than your average* or *Right on your average*. With fewer, the top best's title, or nothing.

**What to practise** (`js/practice.js`, `practicePlan`): every marked shot is scored with strokes gained (`sg.js`) and put in a part of the game: tee shots; approaches from 45 to 100, 100 to 150 and 150 m on; bunker shots; chips and pitches; putts under 2 m, 2 to 4, 4 to 7 and 7 m on (putts only where the putt tray gave the first putt's length). The usual is what each part gains or loses per shot over the last 20 rounds before this one; today's is held against what that many shots usually do. Each of the four bars is the sum of its parts (a part with too few shots in the usual is held to its part of the game's rate): a day of long putts isn't held to what the short ones usually do, and a bar and its parts' lines differ only by what the bar's other parts gained or lost. The part that lost the most, by 0.8 shots or more, is what to practise; failing one part, a whole part of the game that lost that much, and its part that usually costs most; failing that, *Nothing cost you much more than usual today* and the part that costs most against a tour pro over those rounds. A part needs 8 shots in the usual (12 for a part of the game) and 2 today. One drill per part, short enough to remember on the practice ground (`DRILLS`). With no shots marked, the stat (penalties, three-putts, putts, scrambling, greens, fairways, sand saves) that fell furthest below the average of the last 10 rounds, with a drill for it.

## How it works

- `js/roundend.js` `finishRound` is the one way a round is finished (scorecard and last hole): the check for holes with no score, the tracker's last swings and closing its round, then the round is marked done and its finish opens. `takeFresh` tells the finish that the round was finished just now (the whole ceremony) or opened again later (settled).
- `js/views/finish.js` is the page; `js/views/finishart.js` draws the card (`cardLayout`, `cardHtml`: the paper, the pencil's ink and the signature as three drawings on top of each other, so writing never redraws the paper), the stamp (`stampSvg`: the club's name fitted round the ring with `fitArc` and `ringName`, a worn-ink mask from the round's seed), the pencil, the medals and the scenes (`finishStageHtml`, `FINISH_SCENES`: `daySceneHtml` from cardart.js, `boardArt` with the home page's board motion, `sceneArt` from statsart.js).
- `js/finishfx.js` runs the ceremony from one clock (`buildTimeline`, `pencilAt`, `mountCeremony` with `skip`, `replay`, `sign`, `decline`), so a tap can skip or replay and a new signature can pick up where the pencil waits. The pencil and the stamp are elements of their own moved by transform, the pencil's shadow is a small blurred copy, and the card's grain has no blend mode (the 0.28.0 rules in [stats-motion.md](stats-motion.md#guided-scroll-and-a-lighter-stage-24-dec-2026-app-0280)). The page's scroll motion is the shared engine (`scrollfx.js`, guided).
- `js/signature.js`: the pad (`signaturePad`, pointer events on a canvas), `packSignature` (points simplified, in the pad's 600 × 200 units with their times), `fitBox` and `strokePath` to fit it on the line, `replayPlan` and `strokeAt` to write it back at its own speed, squeezed into 0.7 to 1.5 seconds.
- Class names are the page's own (`fin-`, `sig-`, `fscn-`); `tests/finish.test.mjs` checks that and that the markup uses no class another page styles bare (`.note` is styled bare across the app, `.hd` on Stats).

## Checked

In Chromium at iPhone 12 mini size, both themes: a best round (gold stamp, sparks, the honour board), an average round, a first round, a 9-hole round, no signature (the pencil waits; signing; *Not now*), *Sign again*, a tap to skip and a tap to replay, *Round summary* from the scorecard, *Finish round* from the last hole, Reduce Motion, 700 and 812 points tall and 320 wide. Stepped-clock films of the ceremony looked at frame by frame caught the card's swing hidden behind the page's fade, the stamp landing while the pencil was still over it, a faint ring left by the ink's ripple, sparks that barely moved, the putts' counts counting their denominators, and the honour board's lines hidden behind the medals. `tests/finish.test.mjs` (333 tests pass). Not yet on the iPhone in Safari or Bluefy, or after a tracker round.

## Next

- Trent: finish a round on the iPhone (from the last hole and from the scorecard), in Safari and in Bluefy, and sign the card; then open an older round's *Round summary*. Say if the ceremony stutters, the signature looks wrong, a best is missing or wrong, or the practice line doesn't ring true.
- The rest of the premium list, when Trent picks: sharing a round as a picture (the signed card would suit it), icons and launch screen, fonts and haptics, then auto-advance, club dispersion and hole notes.
