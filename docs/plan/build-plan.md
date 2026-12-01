# Golf Tracker Build Plan

Original plan, 9 Oct 2026. Later decisions are in the other files in this folder and take precedence where they differ; [status.md](status.md) has where things stand now. Answers to the plan's open questions: right-handed, front trouser pocket, home course Ashgrove Golf Club, hosted on GitHub Pages.

## Overview

Build an Arccos-style golf stat system from two parts: a pocket shot tracker on a Seeed XIAO nRF52840 Sense with the L76K GNSS add-on, and an iPhone web app that records the round, syncs shots from the tracker and calculates stats.

### What the user wants to track

- Score, putts, chips and pitches, bunker shots and penalties per hole
- The distance of every shot
- Whether each shot missed short, long, left or right of its target
- Derived stats: fairways, greens in regulation, scrambling, sand saves, 3-putts, club distances, and strokes gained later on

### User constraints

- iPhone only, and no Mac, so there is no native iOS or watchOS app. Everything on the phone is a web app. (A native wrapper built without a Mac is an optional later phase: [native-app.md](native-app.md).)
- Safari does not support Web Bluetooth. Bluetooth sync runs in the Bluefy browser on iOS, and only while the page is open.
- Based in Brisbane, Australia. Use metres and AUD.
- The web app must be fully usable without the tracker, using manual "Mark ball" GPS marking, so it works before the hardware does.

**Done means:** the user plays 18 holes with the tracker in a pocket and the phone in the bag, syncs between holes or at the end, confirms the shots and clubs, enters putts and penalties, and sees accurate stats.

## Hardware

The tracker is the XIAO and the GPS module stacked, plus a LiPo battery and one added button. Most of the parts come from Core Electronics.

| Part | Key details | Use in this project |
|---|---|---|
| Seeed XIAO nRF52840 Sense | nRF52840 at 64 MHz (Cortex-M4F), 256 KB RAM, 1 MB flash plus 2 MB QSPI flash, BLE 5, LiPo charger, onboard LSM6DS3TR-C IMU and PDM microphone | Main controller: swing detection, impact detection, storage, BLE sync |
| L76K GNSS Module for XIAO (about $25) | Quectel L76K; GPS, BeiDou, GLONASS and QZSS (no Galileo); 2.0 m CEP; 1 Hz by default, 5 Hz max; NMEA plus Quectel's CASIC protocol over UART; active antenna on U.FL; backup cell for hot starts | Position at each shot |
| LiPo, 3.7 V, 400–1100 mAh | Soldered to the XIAO battery pads (check polarity) | Use 1100 mAh during development, then shrink to 400 mAh once power saving works |
| Tactile button | Wired to a free GPIO | Phase 3: labels real shots for ground truth. Later: start and end a round |
| Enclosure | 3D printed, about 50 × 35 × 20 mm | GPS antenna must face the sky when it's in the pocket |

### Things the agent must check, not assume

- Which XIAO pins the L76K module uses (UART TX/RX and any reset or wake pins), from the Seeed schematic. Choose the button pin around them.
- The IMU interrupt pin and the I2C bus it sits on, from the XIAO nRF52840 Sense schematic.
- Arduino core choice. The "Seeed nRF52 mbed-enabled" core is what Seeed's IMU and PDM examples target. The non-mbed "Seeed nRF52" core (Adafruit Bluefruit-based) is generally better for BLE, LittleFS and low power. Confirm that the PDM microphone and IMU work on the chosen core before committing. PlatformIO is preferred so the build is reproducible. (Chosen: non-mbed core; see `firmware/README.md`.)

## Architecture

The tracker works on its own during the round. The phone only joins in when the user syncs, so it can stay in the bag.

Shots move left to right: the tracker detects and stores them, Bluefy syncs them over BLE, and the app combines them with course data and the stats entered by hand. With no tracker, the user's Mark ball taps feed the same shot map.

## Firmware

The tracker records every swing candidate, each with its features and its GPS position. The web app decides which candidates are real shots, so detection can be retuned without reflashing the tracker.

### Modes

1. **Sleep:** IMU wake-on-motion armed, GPS in standby, BLE advertising slowly.
2. **Round active:** started from the app or by a long press of the button. GPS tracking at 1 Hz, IMU at 104–208 Hz, microphone only around swings.
3. **Capture** (development only): like round active, but it also saves raw snippets for training data (see Phase 3).

### Swing and impact detection

- **IMU:** keep a ring buffer of about 2 s of accelerometer and gyro data. A candidate is a slow rotation (the backswing), a short pause, then a fast, large rotation the other way (the downswing). The main signal is gyro magnitude about the body's vertical axis. Start with thresholds and make them configurable over BLE.
- **Microphone:** switch the PDM mic on when the backswing is detected, sample at 16 kHz, high-pass filter above about 2 kHz, and look for a sharp energy onset (under about 1 ms) followed by a fast decay. Record the peak amplitude and its timing relative to peak rotation. An impact within about ±50 ms of peak downswing is strong evidence of a real shot. This also rejects playing partners' shots, which won't line up with your swing.
- **Position:** take the median of GPS fixes over the stationary period before the swing (for example, the last 10 s with speed under 0.5 m/s). Also record HDOP and the satellite count.

### Shot record (about 24 bytes, little-endian)

| Field | Type | Notes |
|---|---|---|
| timestamp | uint32 | Unix seconds, from GPS time or a phone time sync |
| lat, lon | int32 × 2 | Degrees × 1e7 |
| hdop | uint16 | × 100 |
| sats | uint8 | |
| flags | uint8 | Impact heard, label button pressed, low battery |
| peak_gyro | uint16 | Degrees per second |
| downswing_ms | uint16 | Time from transition to peak rotation |
| impact_amp | uint16 | Peak of the high-passed audio envelope |
| impact_offset_ms | int16 | Impact time minus peak-rotation time |
| confidence | uint8 | 0–255, from the on-device detector |
| seq | uint16 | Increments per record, used for sync |

Store records with LittleFS on the 2 MB QSPI flash, one file per round. A full round is a few KB. (As built, the log is an append-only raw log on the QSPI flash; the real formats are in [../ble-protocol.md](../ble-protocol.md).)

### BLE GATT service (custom 128-bit UUIDs)

- **Status** (read and notify): battery %, GPS fix state, satellite count, round active, record count, firmware version.
- **Control** (write): start round, end round, set time, sync from seq N, erase round, set detector thresholds.
- **Data** (notify): records streamed in MTU-sized chunks with seq numbers, ended by an end-of-sync marker.
- **Ack** (write): the app confirms the last seq received, so an interrupted sync can resume.

Keep the protocol simple and documented in [docs/ble-protocol.md](../ble-protocol.md), because the web app depends on it.

**Power:** the GPS is the main drain. Research the L76K standby and backup commands (CASIC `$PCAS` sentences) and use them between holes if the fix can be reacquired quickly. Target a full 5-hour round on 400–500 mAh with at least 20% left. Show charging, GPS fix and round state with LED patterns.

## Web app

The web app is a static, offline-first progressive web app with no backend. It works in Safari using manual marking and in Bluefy with tracker sync, and all data stays on the phone with export available. (The optional course server for shared green and tee positions came later: [course-sharing.md](course-sharing.md).)

### Platform

- Plain HTML, CSS and JavaScript (or a light framework, if the agent justifies it). Install it to the home screen.
- HTTPS is required for geolocation and Web Bluetooth. Host it on GitHub Pages, or on the user's Raspberry Pi.
- A service worker caches the app, because course reception is patchy.
- Store everything in IndexedDB, with JSON and CSV export and import for backups.
- Design for use on the course: big touch targets, high contrast in sunlight, one-handed use, and the fewest possible taps per hole.

### Screens

1. **Courses:** create a course with 18 holes, a par for each, and the green centre (plus optional front and back). Greens are set by tapping "I'm on the green" during a round, or imported from OpenStreetMap through the Overpass API (`golf=green`, `golf=tee`, `golf=fairway`, `golf=bunker`).
2. **Hole view:** a map with the hole's shots joined by lines, each showing distance and result. Buttons for Mark ball (manual GPS shot) and Sync tracker. Each shot can be edited, deleted, or have its club set.
3. **Hole stats:** score (worked out from the shots plus putts, and editable), putts, chips and pitches, bunker shots, penalties, and the fairway result (Hit, Left, Right or Short) on par 4s and 5s.
4. **Round summary:** scorecard and totals.
5. **Stats:** trends across rounds, club distances (median and interquartile range, excluding mishits), and miss patterns.

**Shot model:** `{id, roundId, hole, seq, lat, lon, accuracy, time, club, source: 'tracker' | 'manual', confidence, penalty, lie}`. A shot's end is the next shot's start. For the last shot before putting, it's the green centre.

### Turning tracker candidates into shots

1. Assign candidates to holes by time and position (the nearest tee or green, plus when the user moved to the next hole).
2. Group candidates within 15 m of each other. Keep the last one before the user moved more than 15 m away, because the earlier ones were practice swings.
3. Drop groups with no impact heard unless the IMU confidence is high, and show dropped candidates faintly so the user can restore one.
4. Suggest a club from shot distance against the user's club-distance history, and require one tap to confirm.

### Miss direction maths

Project positions to local east/north metres around the hole. With S as the shot's start, T as its target (the green centre for approaches, or a user-tapped point for tee shots) and E as where the ball finished:

```
û = (T − S) / |T − S|,   d = E − S
long  = d · û − |T − S|
right = d_x·û_y − d_y·û_x
```

A negative long means short, and a negative right means left. A shot that finished on the green (inside its polygon or radius) counts as a hit. Otherwise report it as, for example, "short-right by 8 m". For tee shots on par 4s and 5s, the user's Hit, Left or Right tap overrides the calculation.

**Derived stats:** fairways hit, greens in regulation, putts per round and per green hit, 3-putts, up-and-downs (scrambling), sand saves, penalties, average score on par 3s, 4s and 5s, driving distance, approach proximity, and the most common miss direction. Strokes gained (using Broadie-style baseline tables) comes later.

## Build phases

Build the web app first so the user is tracking real rounds within days, then bring the tracker online in stages. Each phase ends with a check the user can run on the course or at the range.

1. **Web app, manual mode.** Courses, hole view with Mark ball, hole stats, round summary, IndexedDB storage and export.
   *Done when:* the user logs a full 18 holes on the iPhone with distances and miss directions that look right.
2. **Tracker bring-up.** Read the IMU, PDM mic and L76K. Expose the BLE Status characteristic, and connect to it from the web app in Bluefy.
   *Done when:* the app shows live battery, GPS fix and satellite count from the tracker.
3. **Training data capture.** Capture mode saves a 2 s IMU snippet (208 Hz × 6 axes, about 5 KB) plus a 1 kHz audio envelope (about 2 KB) for each candidate. The button press labels real shots. Sync the snippets to the app and export them as JSON. The 2 MB flash holds about 250 snippets, so sync after each session.
   *Done when:* at least 2 range sessions and 2 rounds of labelled data have been collected.
4. **Offline analysis.** A Python notebook in `/analysis` plots the swings, tunes thresholds and features, and reports precision and recall against the labels.
   *Done when:* at least 95% of real shots are detected, with no more than 1 false shot per round.
5. **On-device detection and sync.** Port the detector to the firmware, write shot records, sync them into the app, and turn candidates into shots.
   *Done when:* a full round is tracked with the phone in the bag and fewer than 3 manual fixes needed.
6. **Polish.** Club suggestions, OSM course import, strokes gained, power tuning down to a 400 mAh battery, and the enclosure.

## Risks and open questions

The biggest risk is the iPhone's Bluetooth path, so prove Bluefy works in Phase 2 before building the rest of the sync.

| Risk | Impact | Mitigation |
|---|---|---|
| Web Bluetooth only works in Bluefy, and only in the foreground | Sync needs the page open; it may break if Bluefy changes | Short manual syncs between holes. Resumable sync by seq. Manual mode always works |
| L76K accuracy (2.0 m CEP, no Galileo) and tree cover | Short shots and chips get noisy distances | Median of fixes while stationary; show the accuracy; allow drag-to-correct on the map |
| Only 2 MB of flash for training data | Raw full-round logging is impossible | Snippets per candidate only; sync after each session |
| Mic muffled in the pocket, or wind noise | Missed impacts | High-pass filter; foam over the mic port; IMU confidence can stand alone |
| Putts are hard to detect from the pocket | Missing putts | Putts are always entered manually per hole (since changed: automatic chips and putts are an optional beta, see [short-game.md](short-game.md)) |
| Club is not known | Club distances need input | One-tap club confirmation with a distance-based suggestion |

## Instructions for the agent

- Start with Phase 1, the web app in manual mode, and get it on the user's iPhone before touching firmware.
- Use one repo with this layout: `/webapp`, `/firmware` (PlatformIO), `/analysis` (Python notebooks), and `/docs` (the BLE protocol and record format).
- Build the BLE sync against the documented protocol so the app and firmware can be developed separately. Include a fake tracker mode in the app for testing without hardware.
- Verify hardware facts (pins, Arduino core support, L76K commands) from the Seeed and Quectel documentation before writing code that depends on them. Don't guess.
- After each phase, give the user a short on-course test checklist and wait for their results before moving on.
- Keep data on the phone. Export and import must always work, so rounds are never lost.
- The user is comfortable with web development and new to embedded work. Explain wiring and flashing steps clearly.
