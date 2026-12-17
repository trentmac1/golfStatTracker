# BLE protocol (version 1)

The tracker and the web app both follow this file. In the app, only `webapp/js/transport.js` speaks it; in the firmware, `firmware/src/link.h` / `link.cpp`. All multi-byte values are little-endian.

## Service

Advertised name "Golf Tracker" (in the scan response). The advert carries the service UUID, so the app filters on it.

Base UUID `7a1e0000-3c5b-4f0e-9a52-6b8d2f4c1e90`; the third and fourth hex digits pick the item.

| UUID | Name | Access | Since |
|---|---|---|---|
| `7a1e0001-…` | Service | | Phase 2 |
| `7a1e0002-…` | Status | read, notify (1 Hz) | Phase 2 |
| `7a1e0003-…` | Control | write | Phase 2 |
| `7a1e0004-…` | Data | notify | Phase 3 |
| `7a1e0005-…` | Ack | write | Phase 3 |
| `7a1e0006-…` | Live | read, notify (1 Hz) | Phase 2 |
| `7a1e0007-…` | Capture | read, notify (1 Hz) | Phase 3 |

The standard Device Information service (0x180A) also reports the firmware version.

**Pairing (firmware 0.8.0).** Every characteristic of the service needs an encrypted, MITM-protected link (LE Secure Connections, numeric comparison; the tracker declares a display and yes/no). The tracker has no screen, so it accepts the comparison only in the first 3 minutes after it starts or wakes (reset, button wake, flashing) and refuses it after that. A bonded phone reconnects without pairing. Earlier firmware is open to any phone in range.

## Status (20 bytes)

Fits in one default-MTU notification.

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | proto | uint8 | protocol version, 1 |
| 1 | battery_pct | uint8 | 0–100, from resting LiPo voltage |
| 2 | battery_mv | uint16 | |
| 4 | flags | uint8 | bit0 charging, bit1 round active, bit2 GPS sending data, bit3 GPS fix, bit4 IMU ok, bit5 mic ok, bit6 clock set, bit7 button held down |
| 5 | fix_quality | uint8 | NMEA GGA quality: 0 none, 1 GPS, 2 DGPS |
| 6 | sats | uint8 | satellites used |
| 7 | button_presses | uint8 | short presses since power-on, wraps at 256 |
| 8 | hdop | uint16 | × 100; 0xFFFF unknown |
| 10 | record_count | uint16 | Phase 3: swing snippets in the capture log; Phase 5: shot records |
| 12 | fw_major, fw_minor, fw_patch | uint8 × 3 | |
| 15 | mic_level | uint8 | peak microphone level over the last second, 0–255 |
| 16 | gyro_peak | uint16 | peak rotation over the last second, deg/s |
| 18 | busy_pins | uint16 | bit n set: XIAO pin Dn is driven by something (boot-time pin check of D1, D3, D4, D5, D8, D9, D10) |

## Live (16 bytes)

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | time | uint32 | Unix seconds (GPS time, or the time the app set); 0 unknown |
| 4 | lat | int32 | degrees × 1e7; 0 with lon 0 = no fix |
| 8 | lon | int32 | degrees × 1e7 |
| 12 | altitude | int16 | decimetres |
| 14 | speed | uint16 | cm/s |

## Control (write, first byte is the op)

| Op | Name | Payload | |
|---|---|---|---|
| 0x01 | start round | – | Phase 2 (flag only; recording comes later) |
| 0x02 | end round | – | Phase 2 |
| 0x03 | set time | uint32 Unix seconds | Phase 2; the app sends it on every connect. GPS time wins once known |
| 0x04 | identify | – | Phase 2; LEDs blink white for 3 s |
| 0x05 | set capture | uint8, 0 off / 1 on | Phase 3; on by default |
| 0x06 | lock round | uint8, 1 lock / 0 unlock | Firmware 0.4.0. While locked, the 2 s button hold doesn't start or end the round (the leg can hold the button while walking). The lock and a running round survive a restart. End round (0x02) also unlocks |
| 0x07 | sleep | – | Firmware 0.5.0. Ignored during a round. Otherwise the tracker goes to sleep at once (System OFF, GPS standby; the connection drops) and wakes on a button press. It also sleeps by itself after an hour with no phone connected and no round on, unless on USB, and after two hours of a round with no swing, press or connection (ending the round first) |
| 0x08 | set recording | uint8, 1 on / 0 off | Firmware 0.6.0. A practice recording: while a session is on, a Recording record (kind 7) is written every second instead of the track. Sent before or after start round; ends with the session or when the log is full |
| 0x10 | sync from seq | uint16 seq | Phase 3; streams the capture log from that seq (see Sync) |
| 0x11 | erase log | uint32 log_id [, uint16 next_seq] | Phase 3; only if log_id matches the tracker's current log. Firmware 0.8.0: with next_seq (the next seq the app saw when it checked it had every record), refused if the tracker has saved anything since, so a swing saved in between isn't lost. The app sends next_seq to 0.8.0+ only |
| 0x12 | stop sync | – | Phase 3 |
| 0x20 | set trigger | uint16 deg/s | Phase 3; gyro magnitude that starts a swing candidate, 30–2000, default 150. Phase 5 may add fields |
| 0x21 | set sound gate | uint16 level | Firmware 0.3.0; 0 off (range mode). Otherwise (round mode, 1000) a candidate is saved only if the envelope (0–65535) reaches this level within −400…+250 ms of the peak rotation, the mean rotation over the 0.3 s before the peak is at least 110 deg/s (firmware 0.3.1; rules out knocks), no button press came within 0.6 s of the peak (0.3.1; rules out the jolt of reaching for the button), and the mean rotation 1.5–1.0 s before the peak is at most 70 deg/s (0.3.2; still at address, rules out knocks while moving about; 80 since 0.4.1) |

Trigger, sound gate and capture on/off are kept on the tracker's internal flash across restarts (firmware 0.3.0).

Unknown ops are ignored, so an older tracker doesn't break a newer app.

## Capture (28 bytes; 24 before firmware 0.4.0, 20 before 0.3.0) — Phase 3

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | version | uint8 | 1 |
| 1 | flags | uint8 | bit0 capture enabled, bit1 session (round) active, bit2 log full, bit3 syncing, bit4 flash ok, bit5 round locked by the app (0.4.0), bit6 practice recording running (0.6.0) |
| 2 | trigger | uint16 | deg/s |
| 4 | log_id | uint32 | changes every time the log is erased |
| 8 | next_seq | uint16 | seq the next record will get |
| 10 | swings | uint16 | swing snippets in the log |
| 12 | labels | uint16 | button labels in the log |
| 14 | used_kb | uint16 | |
| 16 | total_kb | uint16 | 2048 |
| 18 | imu_overruns | uint16 | times the IMU FIFO filled before it was read (should stay 0) |
| 20 | sound_gate | uint16 | 0 off; firmware 0.3.0 |
| 22 | gated_out | uint16 | candidates dropped by the sound gate since start-up |
| 24 | ignored_presses | uint16 | button presses ignored as walking since start-up (0.4.0) |
| 26 | rejects | uint16 | reject records written since start-up (0.4.0; since 0.4.1 only candidates that failed one rule) |

## Capture log — Phase 3

While a round (session) is active and capture is on, the tracker appends records to the 2 MB QSPI flash. Nothing is overwritten: when it's full, swings stop being saved until the app erases the log. About 270 swings fit (290 before firmware 0.3.3). Since app 0.8.16 the app syncs and erases the log when a tracker round starts (the first connection to each round), so every round starts with an empty log.

Every record starts with an 8-byte header and is a whole number of 4-byte words long (padding is 0xFF):

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | kind | uint8 | 1 log start, 2 session start, 3 session end, 4 swing, 5 label, 6 reject (0.4.0) (0xFE filler, never sent) |
| 1 | version | uint8 | 1 |
| 2 | len | uint16 | whole record, header included |
| 4 | seq | uint16 | 0 for log start, then +1 per record |
| 6 | crc | uint16 | CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) of bytes 8 to len |

**Log start** (kind 1, 20 bytes): log_id uint32, created uint32 (Unix seconds, 0 unknown), firmware major, minor, patch, protocol (uint8 × 4).

**Context** (20 bytes), first in every other record:

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | time | uint32 | Unix seconds, 0 unknown |
| 4 | device_ms | uint32 | tracker millis() |
| 8 | lat, lon | int32 × 2 | degrees × 1e7, latest fix; 0 without a fix |
| 16 | hdop | uint16 | × 100, 0xFFFF unknown |
| 18 | sats | uint8 | |
| 19 | flags | uint8 | bit0 GPS fix, bit1 GPS time known, bit2 battery under 15%, bit3 session active, bit4 double press (labels, 0.4.0) |

**Session start / end** (kinds 2, 3; 32 bytes): context, trigger uint16, sound_gate uint16 (0 before firmware 0.3.0).

**Label** (kind 5, 32 bytes), one per accepted short button press during a session. Since firmware 0.4.0 a press is decided 2.5 s after it: alone, it's a label; two within 0.7 s with nothing else within 2.5 s are one label with the double-press flag; anything busier is ignored as walking (counted in Capture). Fields: context (time of the press), ref_seq uint16 (the swing saved before the press, if its peak was at most 20 s earlier; 0xFFFF none), gap_ms uint16 (that swing's peak to the press; 0xFFFF none). A label with no ref is a shot the trigger missed. In a round, the app reads a double-press label as holing out: its position is the hole's pin (app 0.12.2), and it never labels a swing as a shot. In a practice recording a double press still labels a chip.

**Swing** (kind 4, 7548 bytes; 7040 before firmware 0.3.3): a candidate is any rotation whose gyro magnitude reaches the trigger; the window is centred on its peak (the highest rotation up to 0.5 s after it).

| Offset (after header) | Field | Type | Notes |
|---|---|---|---|
| 0 | context | 20 bytes | time and device_ms of the peak |
| 20 | peak_gyro | uint16 | deg/s |
| 22 | trigger | uint16 | deg/s at the time |
| 24 | imu_count | uint16 | 416 |
| 26 | imu_peak_index | uint16 | 312 (1.5 s before, 0.5 s after) |
| 28 | imu_rate | uint16 | measured, Hz × 100 (nominal 20800) |
| 30 | env_count | uint16 | 2000 |
| 32 | env_start_ms | int16 | time of the first envelope value relative to the peak (about −1500) |
| 34 | env_rate | uint16 | measured, Hz × 10 (about 10000) |
| 36 | flags | uint8 | bit0 IMU FIFO overrun in the window, bit1 some audio missing (zeros), bit2 some IMU samples missing (zeros), bit3 a button press within 0.6 s of the peak (0.4.0; such swings were dropped before) |
| 37 | impact | uint8 | √ of the loudest envelope value within −400…+250 ms of the peak (firmware 0.3.0; 0 before) |
| 38 | audio_peak | uint16 | highest envelope value in the window, before companding |
| 40 | imu | int16 × 6 × imu_count | gx, gy, gz (× 0.070 deg/s), ax, ay, az (× 0.000488 g), in sensor axes |
| 5032 | envelope | uint8 × env_count | √ of the high-passed (about 2 kHz) peak level per 16 microphone samples; square it to get back to 0–65535 |
| 7032 | low_count | uint16 | 500 (firmware 0.3.3; absent before) |
| 7034 | low_start_ms | int16 | time of the first low-band value relative to the peak |
| 7036 | low_rate | uint16 | Hz × 10 (about 2500: one value per 4 envelope values) |
| 7038 | low_impact | uint16 | highest low-band value within −400…+250 ms of the peak |
| 7040 | low_band | uint8 × low_count | √ of the band-passed (about 50–370 Hz) peak level per 64 microphone samples: a dull thud shows here, a sharp click mostly in the envelope |

**Reject** (kind 6, 48 bytes; 52 since firmware 0.4.2; firmware 0.4.0): a Round-mode candidate that wasn't saved as a swing, with what it was measured at. Written for every one that failed a single rule (0.4.1; 0.4.0 wrote them all, about 2,000 an hour while walking), so a shot the tracker missed can be traced to the rule that dropped it. Candidates that fail two or three rules (walking) are only counted. After a reject there's no cooldown: a backswing that reaches the trigger must not hold off the downswing.

| Offset (after header) | Field | Type | Notes |
|---|---|---|---|
| 0 | context | 20 bytes | at the candidate's peak rotation |
| 20 | peak_gyro | uint16 | deg/s |
| 22 | impact | uint16 | loudest envelope value within −400…+250 ms of the peak |
| 24 | low_impact | uint16 | loudest low-band value in the same window |
| 26 | audio_peak | uint16 | loudest envelope value in the 2 s |
| 28 | buildup | uint16 | mean rotation over the 0.3 s before the peak, deg/s |
| 30 | still | uint16 | mean rotation 1.5–1.0 s before the peak, deg/s |
| 32 | jolt | uint16 | biggest acceleration change between samples within 3 samples of the impact moment, g × 100 |
| 34 | impact_ms | int16 | time of the impact value relative to the peak |
| 36 | reasons | uint8 | bit0 no impact (under the gate), bit1 no build-up (under 110), bit2 moving before (still over 70; 80 since 0.4.1) |
| 37 | flags | uint8 | as a swing's flags |
| 38 | trigger | uint16 | deg/s |
| 40 | turn | int16 | firmware 0.4.2: degrees turned about the vertical through the downswing (the gyro along gravity, from 40 samples before the peak to 14 after; gravity from the accelerometer 300–150 samples before), × 10. Positive is a right-hander's downswing, whichever way up the tracker sits. 0x8000 = unknown. The app works out the same value for saved swings from their IMU snippet (`turnDeg`) |

**Recording** (kind 7, 764 bytes; firmware 0.6.0), one for each second (208 IMU samples) of a practice recording. Chips and putts don't reach the swing trigger, so this keeps everything: the labels are button presses, one after a putt and a double press after a chip, and whatever isn't labelled isn't a stroke. About 45 minutes fills the log.

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | context | 20 bytes | time and position at the start of the second |
| 20 | first_index | uint32 | IMU sample index of the first sample; +208 from one record to the next when nothing was lost |
| 24 | imu_rate | uint16 | the IMU's measured rate, Hz × 100 |
| 26 | decim | uint8 | 4: each stored sample is the mean of 4 IMU samples in a row (about 52 Hz) |
| 27 | count | uint8 | 52 stored samples |
| 28 | bins | uint8 | 50 sound levels in each band |
| 29 | flags | uint8 | bit0 the IMU overflowed in this second, bit1 some sound was missing |
| 30 | dropped | uint16 | seconds lost since start-up (the record before wasn't written in time) |
| 32 | imu | 52 × 6 int16 | gx, gy, gz, ax, ay, az in raw counts, as in a swing |
| 656 | high | 50 × uint8 | √ of the peak envelope level in each fiftieth of the second |
| 706 | low | 50 × uint8 | the same for the low band |

**Track** (kind 8, 132 bytes; firmware 0.6.0), written through every session that isn't a recording: eight one-second summaries, about 240 KB for a 4-hour round. It stops when under 64 KB of the log is left, so swings get the last of it. The last record of a session can hold fewer than eight.

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | context | 20 bytes | time and position at the start of the first second |
| 20 | speed | uint16 | ground speed then, cm/s; 0xFFFF no fix |
| 22 | entries | uint8 | seconds in this record (up to 8) |
| 23 | entry_size | uint8 | 12 |
| 24 | second_ms | uint16 | length of each entry, ms (208 IMU samples, about 1000) |
| 26 | reserved | uint16 | 0 |
| 28 | entries | 8 × 12 bytes | below |

Each entry: gyro_peak uint16 (deg/s); gyro_mean uint16 (deg/s × 4); accel_sd uint8 (spread of the acceleration's size, g × 100); jolts uint8 (times it left 1 g by more than 0.25 g: heel strikes); gravity int8 × 3 (mean acceleration, g × 100: which way up the tracker was, so standing, crouching and sitting differ); turn int8 (degrees turned about the vertical, signed as the swing turn); sound_high uint8 and sound_low uint8 (√ of the loudest level in each band).

**Stroke** (kind 9, 44 bytes; firmware 0.7.0), written through every session: a turn of the hips that could be a chip or putt (`firmware/src/stroke.cpp`). From the IMU at a quarter rate: a median of 3, gravity over about 1 s, the gyro along gravity smoothed over 0.1 s; a peak of that which is the highest within 0.4 s, its span over half the peak, and the stillness around it. Written if the peak is at least 8 deg/s, the turn at least 3°, 0.15–1.5 s long, and median |gyro| at most 25 deg/s in the 1.2 s before (0.7.1; 0.7.0 needed 12 deg/s, 5°, 0.2 s and 15 deg/s, and missed most tap-ins). The app's rules pick the strokes (`webapp/js/shortgame.js`). About 10 a minute in the 26 Nov practice recording (5 with 0.7.0).

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | context | 20 bytes | time and position at the turn's peak |
| 20 | peak | uint16 | deg/s × 10, turn about the vertical (positive: a right-hander's turn to the target) |
| 22 | turn | int16 | degrees × 10 turned while over half the peak |
| 24 | duration | uint16 | ms over half the peak |
| 26 | still_before | uint8 | median \|gyro\| in the 1.2 s before, deg/s × 4 |
| 27 | still_after | uint8 | the same after |
| 28 | sound_high | uint8 | √ of the loudest high-band level during the turn (±0.1 s) |
| 29 | sound_low | uint8 | the same, low band |
| 30 | gravity | int8 × 3 | which way up the tracker was, g × 100 |
| 33 | other | uint8 | deg/s rms of rotation not about the vertical |
| 34 | back | uint8 | deg/s, biggest turn the other way within 0.6 s |
| 35 | flags | uint8 | bit0 written during a practice recording |

## Sync — Phase 3

1. The app reads Capture. If log_id isn't the one it last synced, it starts from seq 0; otherwise from the seq after the last one it stored.
2. It writes **sync from seq** and listens on Data. Each notification is `seq uint16, offset uint16`, then up to MTU − 7 bytes of the record (a multiple of 4), starting at that offset. Records arrive whole and in order; filler records are skipped.
3. A notification of the single byte 0xFF ends the sync. Records added during a sync come in the next one.
4. The app checks each record's CRC, stores it, and may write the last stored seq to Ack (informational for now). A dropped connection simply means syncing again from the last stored seq.
   Since app 0.13.0, a seq still missing below records that did arrive, after two syncs, is stored as a placeholder (`{ id, logId, seq, damaged: true }`, no bytes) so the sync point can move past it and the log can still be cleared. Placeholders are left out of rounds and the training-data export.
5. After the data is safely exported, **erase log** with the current log_id (and next_seq, firmware 0.8.0) starts a new, empty log.

Firmware 0.8.0: if a flash write fails part way, the next record starts in a fresh, erased sector after a filler record, instead of on top of the half-written bytes.

## Shot record (28 bytes) — Phase 5

The plan's fields total 27 bytes, so one reserved byte pads the record to 28 and keeps `seq` 2-byte aligned. Records are sent in Data notifications, as many whole records as fit the MTU, then an end-of-sync marker (a notification of a single 0xFF byte).

| Offset | Field | Type | Notes |
|---|---|---|---|
| 0 | timestamp | uint32 | Unix seconds |
| 4 | lat | int32 | degrees × 1e7 (median of stationary fixes before the swing) |
| 8 | lon | int32 | degrees × 1e7 |
| 12 | hdop | uint16 | × 100 |
| 14 | sats | uint8 | |
| 15 | flags | uint8 | bit0 impact heard, bit1 label button, bit2 low battery |
| 16 | peak_gyro | uint16 | deg/s |
| 18 | downswing_ms | uint16 | transition to peak rotation |
| 20 | impact_amp | uint16 | peak of the high-passed audio envelope |
| 22 | impact_offset_ms | int16 | impact time − peak-rotation time |
| 24 | confidence | uint8 | 0–255 |
| 25 | reserved | uint8 | 0 |
| 26 | seq | uint16 | per record, for resumable sync |

Ack (write): uint16, the last seq the app has stored. A sync after a dropped connection starts from there.
