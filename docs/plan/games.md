# Games and playing partners (29 Dec 2026, app 0.37.0)

Trent asked (29 Dec 2026): "I want to add tracking for more game modes (e.g. ambrose, stableford, etc.). Track it separately to the normal score so both can be seen on the scorecard. I also want to be able to track multiple players score. These options should be selected at the start of the round. Make sure the features look premium and match the style of the app."

## What it does

- **Start sheet** (Home › Start round): a *Game* part with six glass tiles (Stroke, Stableford, Par, Ambrose, Match play, Skins), a line on how the chosen game works, and *Players*: you (your daily handicap, remembered) and up to three others. People you've played with before are one tap away (name and handicap remembered, last 12); *Add player* asks for a name and daily handicap (type it, or step it; "+2" for a plus handicap). With four players, Stroke, Stableford, Par and Ambrose can be played as **two pairs** (you and your partner against the other two; *Change partner*); match play with four is always pairs (four-ball). The sheet won't tee off with a game it can't score (match play without an opponent, pairs without four players) and says why. Plain stroke play on your own is a round as it always was.
- **Your own score doesn't change.** It's still your shots, putts and penalties. The game reads it, and the others' scores are typed in, so both show on the scorecard.
- **Hole screen**: a glass card under the hole's stats with each player: a dot for each handicap stroke they get on the hole, their score (yours from your card, the others with − and +; the first + puts in par, − below 1 is **P**, picked up) and what it's worth (points, win/half/loss, net). Ambrose has one row per team with the team's score. The card's corner says how the game stands (*You lead thru 14*, *3 up thru 14*, *Dormie*), match play and skins say what the hole did (*Sam won the hole*, *Tied: 2 skins carry on*), and the header adds the game to the score (*+7 thru 14 · 32 pts*, *· 3 UP*, *· team −4*, *· net −2*, *· par +1*). If a hole you've left is missing someone's score, a button *Scores missing on hole 4* opens that hole's scores in a sheet, so a group that tallies on the next tee doesn't have to go back.
- **Scorecard**: a game card under the score: the leaderboard (place, the player's colour and initial, thru or gross and net, a bar for points or skins, the leader ringed in gold), or for match play the two sides either side of the score (*3 UP*, *Won 3&2*) and a strip of the holes won, halved and lost. In the scorecard table, under your Score row: your points (*Pts*) or Par results, each other player's score with their points small beside it, the Ambrose teams' scores, the match standing after each hole, or the skin winner on each hole (→ for a carry).
- **Rounds page**: the round's card gets a tag (*Stableford 36 pts · won*, *Match won 3&2*, *Net −2 · 2nd*).
- **CSV**: a round's CSV gains a third table: one row per player (or team) per hole with handicap, strokes received, gross and the game's value. The JSON backup carries `round.game` as it is.

## The scoring (js/games.js)

- **Handicaps**: each player's daily handicap for 18 holes as the club gives it (Golf Australia's daily handicap already has its allowance in it). A 9-hole round uses half. Strokes go to the hardest holes by stroke index, ranked among the holes played, so a 9-hole round's nine come out 1–9 and a second time round a nine follows the same order; holes with no stroke index get strokes last (the card says so). Plus handicaps give strokes back on the easiest holes.
- **Allowances on top** (World Handicap System, Appendix C): 85% in four-ball (pairs) stroke play, Stableford and Par; 90% in four-ball match play; match play is off the lowest (the best player gets none); singles match play the full difference.
- **Stableford**: points = par + strokes received − score + 2, never below 0; picked up is 0. Pairs: the better of the two each hole.
- **Par**: a win (+), half (0) or loss (−) against par after strokes; the total as *+2*, *Sq*, *−1*. Pairs: the better result.
- **Stroke**: net score to par, gross under it; picked up anywhere makes it NR. Pairs: the better net score each hole.
- **Ambrose**: the team's score per hole, typed in (not your own ball's). Team handicap = the players' handicaps added up over twice the number of players, to one decimal (4 players ÷ 8, 2 ÷ 4: Golf Australia's formula). To par as you go; net once every hole is in.
- **Match play**: the lower net score wins the hole; the standing after each hole; over when a side is more up than holes left (*Won 3&2*), *Dormie* when up as many as are left, *Halved* level after the last.
- **Skins**: the lowest net score on its own wins the hole and every skin carried to it; a tie carries the skin on. Skins never played for are noted on the card.

## Decisions

- 29 Dec 2026: read as six common games (the two Trent named plus Par, Stroke, Match play and Skins, the ones Australian clubs and social groups play), up to four players (a group), handicaps as daily handicaps typed in. Players aren't kept as their own records: the round holds its players, and the start sheet remembers recent names and handicaps.
- Your normal score, stats, handicap estimate and personal bests ignore the game and the other players.
- The finish ceremony and the share picture don't show the game yet.
- 29 Dec 2026 (app 0.37.1): after trying it with a test player, Trent asked for "a x to each player to remove them from this list so they dont show up anymore". Each remembered player on the start sheet has an ×; it takes them off the list at once (setting `recentPlayers`), even if you cancel the sheet. Adding them again by hand puts them back.

## Files

`webapp/js/games.js` (scoring, no DOM), `webapp/js/views/gameui.js` (start sheet, hole screen, scorecard parts; classes `gm-` and `cg-`), wired into `views/home.js` (`chooseLayout`, `startRound`), `views/hole.js` (`drawGame`, `stepGame`, `openGameHole`), `views/card.js`, `views/rounds.js`, `export.js` and `cardfx.js` (the game card rises in, its bars run out). Tests: `webapp/tests/games.test.mjs`.
