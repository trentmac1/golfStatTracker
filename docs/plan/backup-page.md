# Backup, Tracker and Training data: the card file, the kit and glass (app 0.26.0)

## Decisions (24 Dec 2026)

- Trent asked to "update the backup and tracker pages to fit the same style" as the Stats, Home, Rounds, round and Courses screens ([stats-motion.md](stats-motion.md), [home-motion.md](home-motion.md), [rounds-page.md](rounds-page.md), [round-screens.md](round-screens.md), [courses-page.md](courses-page.md)), at "MAX effort", looking "premium and well done". Read as the three screens under the Backup tab: **Backup** (`#/settings`), **Tracker** (`#/tracker`) and **Training data** (`#/capture`).
- He also asked to "update any backup/training procedures that are not used anymore or make the old ones more efficient where possible". Read as how backing up, sending data to Claude, sharing courses and collecting training data work, and the instructions shown for them. Claude chose what to retire and what to speed up, from how Trent has actually used them since November (he sends the backup, the CSV and the training data after each test round; he hasn't pressed the button during rounds since 14 Nov; rounds set the tracker up by themselves since 0.8.15).
- Claude chose the scenes and the motion. All three screens are read at home, not on the course, so they get scenes like the other pages. Reduce Motion stands every scene still.

### Procedures changed

| Before | Now |
|---|---|
| After a round: *Export backup*, *Export CSV* on Backup, then *Export training data* on Training data: three share sheets on two screens | **Export all three** on Backup: the backup, the CSV and the training data in one share sheet (*Export both* when the phone has no training data). One at a time where the browser can only share one file; *Save the files* again when the browser wants a fresh tap |
| *Last backup* moved even if the share sheet was closed | It moves only when the file was saved or shared |
| *Update courses* sent every course every time | Sends only courses changed since they were last sent (*Check for changes* when there's nothing new); *Send every course* under *Course server* sends them all |
| Practice: sync, export and clear the tracker first, then *Start a practice recording* | **Practice green**: starting copies the tracker to the phone and clears it by itself; **Stop and sync** ends it and brings it over |
| Range: pick *Range* in the mode picker (and remember to pick *Round* again) | **Range**: a session that saves every full swing; **Stop and sync** puts the impact check back as rounds have it |
| Open Training data, tap *Sync* | It syncs by itself when it opens with the tracker connected and no round in play, and again after a reconnect |
| Nothing said the tracker's firmware was old | A notice on the Tracker screen for firmware older than 0.8.0, linking to the release |
| Pairing explained in a paragraph | Three steps: *Wake it* (press the button: two green flashes), *Connect within 3 minutes*, *Tap Pair* |

**Retired:** the per-shot button-labelling steps for rounds (*How to collect it*), the Range/Round mode picker, the Capture on/off switch (rounds turn capture on), *Start/End round on tracker* (rounds and sessions start it), and the Phase 2 *Checks* on the Tracker screen (button pin D3, busy pins). **Kept, folded away:** the trigger and impact steppers, under *Capture levels* on the storage card.

## Backup

The title rises letter by letter over *22 rounds · 7 courses* and a line saying how safe the rounds are (*3 rounds not in a backup*, *Backed up today, 9:14 am*).

Behind it, a **card file**: a wooden drawer of index cards, one for each of your latest rounds (newest at the front) with a divider for each month. The front cards carry the round: the day, the course, the score with its score to par and a strip of the holes. Rounds not in a backup yet have a gold corner. The cards drop into the drawer as the page opens; as you scroll the front cards tip forward one after another to the month's divider, and a backup stamps the front card with the day.

Over it, as glass:

- **The safe card**: a ring of how many rounds aren't in a backup (a tick when all are), *Back up now*, *Import a backup* and *CSV of every round*, and whether Safari can clear the app's storage (*Add this app to your Home Screen…*).
- **For Claude**: the three files as chips (*Backup · 22 rounds*, *Rounds · Holes and shots*, *Tracker data · 23 swings*) and **Export all three**. Each chip ticks once it's sent.
- **02 Tracker**: the tracker on a desk with its satellites round it (the same scene as the Tracker screen, smaller, and quicker to park so it stays over its two cards), with links to *Tracker* and *Training data* and their state.
- **03 Your bag**: a golf bag whose clubs rise out of it as it comes up, woods in their covers at the back with the putter, chrome irons in the middle, wedges between them in front. Tapping a club chip drops it into the bag or lifts it out; the count says when you're over the 14 the rules allow.
- **04 Courses**: the course server, with your courses as pins on a map below it (in their real places, opened out so none sit on top of each other) and other players' phones around it. Sharing lights each course's link as it goes up and ticks its pin; the results list each course's greens, tees and pars. *Course server* (the address, *Send every course*) is folded away; *Scorecard lookup* holds the GolfCourseAPI key.
- **05 Appearance**: a sky over hills, the sun in Light and the moon and stars in Dark, which rises again when you switch. The theme picker, and the app's version.

## Tracker

A glass *Backup* pill, *Shot tracker · Bluetooth*, the title, and the state (*Connected to Golf Tracker*, *Not connected*, *Connection lost · bring the phone closer*).

Behind it, **the tracker itself**, drawn from the real one: the XIAO and the L76K board in a clear case, tilted in 3D and turning a little as you scroll. Its light flashes as the real one does (the GPS colour every 2 s, twice in a round, three times while recording, then blue while connected; white for *Flash its lights*). Satellites on three orbits round it light up one by one as the GPS finds them, with lock lines to its antenna once it has a fix (the orbits move with the tracker, so the lines stay on it, and the spots keep clear of the title and the status line on phones 700 to 812 points tall, Bluefy's size included); a swing rocks it, a sound sends a ripple, and the battery shows on the case.

Over it, six glass gauges that update in place every second: *Battery* (a ring, the voltage, charging), *Satellites* (a dial of 12, searching or the fix's HDOP), *Motion* (the peak each second), *Sound*, *Button* (presses, held down) and *Session* (Round, Practice, Range or Off; the clock). Then *Position* (the tracker's, its height, and *Compare with the phone's GPS*), *Firmware* (*Up to date*, or the notice with the release link), *Flash its lights*, *Sleep*, *Disconnect*, and a link to Training data. Not connected, a card with the three pairing steps, *Connect* (or, in Safari, where to open it in Bluefy), and *Try a pretend tracker*.

## Training data

A glass *Backup* pill, *From the tracker*, the title and the state (*Everything is on this phone*, *Syncing…*, *Practice recording*, *Range session on*).

Behind it, **a swing**: the latest full swing with a strike heard, from the phone's training data (a made-up one when there's none yet), as a rotation trace over a grid with the sound under it, its peak and the strike marked. As you read down, a playhead runs along it from the takeaway to the follow-through, lighting the trace behind it.

Over it, as glass:

- **On the tracker**: a ring of how full its storage is, with a mark at 70% (where a round clears it), *Room for about 45 min of practice*, what isn't on the phone yet, *Sync N records* and *Clear the tracker*. *Capture levels* (trigger and impact) folded away.
- **Practice**: *Practice green* and *Range*, each saying why it can't start (*A round is in play. Finish it first.*). While one runs: the clock, the presses or swings so far, the room left, and *Stop and sync*. In a round: *A round is on* and *End it and sync*.
- **On this phone**: sessions, swings, chips and putts, when it was last exported, *Export* and *Delete exported*, and a link to *Export all three* on Backup.
- **Sessions**: each as a glass row (the day, the times, Round / Practice / Range, the swings), opening to every swing with its trace, peak and impact.

## How it works

- `js/views/backup.js`, `js/views/tracker.js` and `js/views/capture.js` are the pages; `js/views/pagebits.js` has what they share (the title's letters, counts in words, *today, 9:14 am*, the line icons). `js/backupfx.js` holds their scroll settings for `js/scrollfx.js`.
- Scenes: `js/views/backupart.js` (the card file `fileItems`/`fileLayout`/`fileHtml`/`stampFile`, the bag `bagLayout`/`bagHtml`/`setBag`, the course server `sharePins`/`labelled`/`shareHtml`/`shareState`, the sky `lookHtml`/`riseLook`, `BACKUP_SCENES`) and `js/views/trackerart.js` (the kit `kitState`/`kitHtml`/`paintKit`, the swing `traceData`/`sampleTrace`/`traceHtml`, `KIT_SCENE`, `TRACE_SCENE`).
- Procedures: `js/export.js` (`FILES`, `claudeFiles`, `roundsSinceBackup`, `csvText`), `js/ui.js` (`saveFile` returns whether it was saved; `saveFiles` shares several files at once), `js/share.js` (`needsShare`; `uploadAll` skips unchanged courses unless `all`), `js/training.js` (`trackerActivity`, `startBlock`, `startPractice`, `startRange`, `stopSession`; the running session is the `trainingSession` setting), `js/trackerround.js` `clearTrackerAlone`.
- The Tracker screen redraws only when what it shows changes shape (connected or not, firmware, a session starting); the readings are written into it in place. Training data does the same for its storage card.
- Scene layers that should stand in the open space under their title ride in with it a little longer before they park (`parkT(p - 0.3, rate)` for the bag and the course server).
- The kit's orbits are set round the tracker (`ORBITS`, relative to its middle and scale) and move in their own layer at the tracker's pace (`.l-orb`), behind it; the stars drift slower. `kitScene({ rate, sky })` makes the scene: the Tracker screen's parks at 0.32, the Backup page's at 0.6 so it stays in the gap over its two cards. The satellites' spots (`ON_ORBIT`) were picked from masks of the title, the status line and the tracker as the Tracker screen opens at 700 and 812 points tall, so none sit behind the words; under Reduce Motion the scene stands where it is as the page opens.
- Class names are the scenes' own (`fc-`, `bag-`, `irn-`, `sh-`, `lk-`, `kit-`, `dev-`, `sw-`, `bk-`, `tk-`, `td-`); a test checks the new styles don't reuse other pages' (`.cp-`, `.tr-`, `.shaft`, `.blade`, `.map`, `.flag`, `.pt`, `.ring`).

## Checked

In Chromium at iPhone 12 mini size: Light and Dark, Reduce Motion, no rounds, the pretend tracker at 0.8.0 and older, not connected, Safari without Bluetooth, a practice session and a range session started and stopped, *Export all three* shared, cancelled, refused (*Save the files*) and one file at a time, *Back up now* cancelled and saved, importing a backup, bag changes, sharing against a pretend server, switching theme; slow-motion films of all three screens looked at frame by frame (they caught cards showing through each other as they dropped in, the pairing steps showing for the moment before the first reading, satellites behind the title and the status line, more so on shorter screens such as Bluefy's, and a player's phone on the Courses sub line); the Tracker screen at 700, 760 and 812 points tall; Home, Stats, Rounds and Courses again. `tests/backuppage.test.mjs`. Not yet on the iPhone in Safari or Bluefy, or with the real tracker.

## Next

- Trent: try the three screens on the iPhone, and a practice green session and a range session with the real tracker.
