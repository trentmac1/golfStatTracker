# Short-game capture and detection (capture 14 Nov 2026; beta 27 Nov, firmware 0.7.0 → 0.7.1, app 0.9.0 → 0.9.2)

Replaces two parts of [short-game.md](short-game.md): "Capture mode additions (Phase 3b)" (the 8 s ring buffer saved on a press) and the tracker's pause log. The plan's done-when targets still stand; its putt review tray was built in app 0.11.0 (see short-game.md).

## Why the design changed

- Trent won't press the button during rounds (14 Nov), so a buffer saved on a press would collect nothing on the course.
- A recording of everything, in a practice session, gives the unlabelled moments too and lets any detector be tried afterwards.

## What's collected

- **Track (kind 8), every round:** a 12-byte summary a second (gyro peak/mean, acceleration spread, jolts, posture, turn about the vertical, sound). Too coarse to find strokes (see below); kept for context.
- **Recording (kind 7), practice sessions:** IMU at about 52 Hz (mean of 4) and 50 sound levels a second; about 45 minutes per 2 MB. One press after a putt, a double press after a chip.
- **Stroke (kind 9, 44 bytes), every session, firmware 0.7.0+:** a candidate from `firmware/src/stroke.cpp`: time and position at the peak, peak turn rate, degrees turned, duration, stillness before and after, strike sound (both bands), posture, other rotation, backwards turn. About 1 a minute in a round with 0.7.0; layout in [docs/ble-protocol.md](../ble-protocol.md).

## First practice recording (26 Nov, 13 min, indoors, no GPS)

26 putts then 12 chips, all labelled; complete (no gaps or overruns).

- A stroke from the pocket: still, then one smooth turn of the hips about the vertical towards the target, 0.3–1.2 s, then still; the press 1.5–3.5 s later. The press shows as a sharp backwards twist in the last second.
- Putts: peak 20–56 deg/s, about 10–25°. Chips: peak 46–95 deg/s, about 18–38°.
- Strike sound (high band, √): chips 11–17, putts 5–10. Indoors on carpet.
- One-second summaries: about 35/38 found but 13–22 false in 13 minutes, so detection has to run at full rate in the firmware.

## First round with the beta (27 Nov, Virginia, back nine twice, rain)

236 candidates. Scored per hole against Trent's corrected counts (the timing of his ? fixes isn't reliable, so counts only).

- **Real strokes are clean:** other rotation ≤ about 15 deg/s, little backwards twist. Bending for the ball, picking it up and stepping off have other 25–80 and back 50–170. Indoors real strokes' other max was 18.6.
- **Outdoor putts are bigger:** peak 50–75 deg/s, overlapping indoor chips. Sound unreliable in rain (some chips 3–7).
- **Tap-ins left no candidate at all** on most two-putt holes (19, 23, 24, 27, 122, 126 …): only the bend after it, if anything. 0.7.0's prefilter (peak 12, turn 5°, 0.2 s, still-before 15) was too tight; one indoor miss was 33 deg/s, 4.7°, 0.19 s.
- **Bugs found:** within 3 s the biggest was kept (the bend, not the putt); a shot already on the map swallowed the putt just after a chip; a ? shot accepted near the green after the putts set the "approach" late and hid all of them; the 12 m circle round a green point (Virginia has no OSM outlines) typed putts as chips.
- **Result** (0.9.0 → 0.9.2 rules on the same data): putt count right on 4 → 8 of 18 holes, chip count right on 11 of 18. Almost all the remaining putt misses are unrecorded tap-ins, which needs firmware 0.7.1 data.

## The beta now (firmware 0.7.1 or later, app 0.35.0)

**Firmware** (`stroke.cpp`, fed by `motion.cpp` at a quarter rate with sound per sample): median of 3; gravity from a centred ~1 s mean of acceleration; v = gyro along gravity; vs = v smoothed over 5 samples; a peak of vs that's the highest within 0.4 s; span over half the peak; median |gyro| 1.2 s before and after. Written if peak ≥ 8, turn ≥ 3°, 0.15–1.5 s, still-before ≤ 25 (0.7.1; was 12 / 5 / 0.2 / 15). Runs about 2.8 s behind. Practice replay: 126 candidates (60 with 0.7.0), **36/38 found, 36/36 typed right**.

**App** (`webapp/js/shortgame.js`, `STROKE`), retuned on 28 Dec 2026 on the 29 chips and pitches and 50 holes of putts of three rounds; the reasons and the replays are in [detection-tuning.md](detection-tuning.md):
- Putt (`isStroke`): peak 18–250 deg/s, turn ≥ 10°, 300–1200 ms, still-before ≤ 8, other ≤ 20 or 0.28 of the peak.
- Tap-in (`isTapIn`; on the green only, always a putt): peak ≥ 12, turn ≥ 4°, ≥ 300 ms, still-before ≤ 8, other ≤ 12, back ≤ 0.4 of the peak.
- Chip or pitch (`isChip`): peak ≥ 45, turn ≥ 16°, 150–900 ms, still-before ≤ 18.5, still-after ≤ 57, other ≤ 0.35 and back ≤ 0.4 of the peak.
- One per 3 s: full-size before tap-in, then least back, then biggest.
- Where (`strokeAt`): inside the green → putt; up to 40 m off → chip; near the edge by sound (≥ 12 chip) or, with no sound, peak (≥ 50 chip). The edge band is 3.5 m with an outline, 6 m for a circle round a green point. After a putt on the hole, a chip-typed stroke within 15 m is a putt and one further off is a practice swing.
- Left out: before the hole's last shot from more than 40 m out, after the hole's pin (a double press), within 8 s after a full swing, a chip within 10 m and 60 s of an existing shot (chips only; one from 5 m further on after a tracker shot counts), a practice stroke (the same putt again within 3 m and 30 s: keep the last; the same chip within 5 m and 90 s: keep the last that struck something).
- Nearly a chip beside a green with no putt yet (`maybeChip`): a **?** pin.
- Chip count: every shot after the first that finishes off the green within 40 m (`countChips`), so marked and ? chips count too.

**Round use:** chosen per round ("Chips and putts: From the tracker (beta)" when picking Shot tracker; `round.shortGame`; remembered as `roundShortGame`). Putts fill `holes[n].putts` with `puttsAuto`; chips become tracker shots (`shortGame: 'chip'`, ids `stk-<log>-<seq>`, deletable like any tracker shot) and fill `chips` with `chipsAuto`. Only holes play has reached. Dashed outline when from the tracker; tapping the tracker's putt count confirms it; anything the player sets stays. The hole screen warns if the tracker's firmware is older than 0.7.0. "Enter them" rounds are unchanged.

## Taking the ball out of the hole (26 Dec, app 0.34.0)

Trent's double presses as he took the ball out (two on 26 Dec at Wantima, three on 18 Dec at Keperra) mark the hole-out. On all five, the last putt the tracker felt came 10–18 s before the press, then the bend for the ball 4–8 s before it. Most bends twist too much to be a stroke (other over 20), but four of the five turned back 110–155 deg/s and kept moving (still-after 55–64), and on 26 Dec one of them (hole 4) and the same shape on hole 5 were counted as putts. Every other putt felt on both rounds turned back 50 or less. Rule (`isPickUp`): on the green, back over 60 and still-after 50 or more is the ball coming out of the hole, not a putt; it also comes last within 3 s, so it can't crowd out a tap-in. Holes where the putt estimate matches Trent's count: 26 Dec 9 → 10 of 14, 18 Dec 11 of 18 unchanged; chips unchanged. Also from 0.34.0: no chip or putt candidates made sitting down or around a cart ride ([cart-rounds.md](cart-rounds.md)). 29 Dec: over 18, 26 and 28 Dec, 21 of 27 of those sharp turns back came 1–5 s after the hole's last putt, so it's mostly Trent stepping off towards the hole rather than the bend itself; it's still never a putt, so the rule stays. The bend shows in the once-a-second posture instead, and from 0.36.0 it marks the pin ([pin-finding.md](pin-finding.md)).

## IMU glitch (fixed in 0.7.0)

About 3.7% of raw IMU samples since October had their tail words replaced by copies of the word before (read while the LSM6DS3 was still writing them). `imu::poll()` now leaves the newest whole sample in the FIFO. Swing thresholds were tuned on the glitchy data; recheck them on the next round.

## Next

1. Done 28 Dec 2026 (app 0.35.0): the rules retuned on the three rounds with raw motion ([detection-tuning.md](detection-tuning.md)). Most tap-ins still leave no record that can be told from a step, so holes with none or one felt putt stay an estimate. The putt tray was built in 0.11.0.
2. Trent: play the next round with the beta on and send **Export all three**. Tracing Virginia's greens in OSM would help typing there.
3. Optional: a short outdoor practice recording of tap-ins (walk up, tap in, as on the course) with a press after each.
