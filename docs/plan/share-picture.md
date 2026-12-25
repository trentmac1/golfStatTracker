# Sharing a round as a picture (app 0.30.0)

## Decisions (25 Dec 2026)

- From the list of ways to make the app feel more premium, Trent said: "Start with sharing a round as a picture and the polish, same style as before. Use MAX effort for planning and animations and make sure everything looks premium and well done." The two went to separate threads: this one made the picture; the icons, launch screen, fonts and haptics are app 0.31.0. The idea on the list: one tap makes a picture of the round (the course from above with the shots, the scorecard and the score), ready for Messages or Instagram. "Same style" read as the scenes-and-glass look: frosted glass, the finish's paper card with its pencil and stamp, Barlow Condensed numbers, Light and Dark, Reduce Motion. Claude chose the design below.
- **Where**: *Share* in the header of a finished round's scorecard (not while the round is in play), and on its finish: a glass button beside *Done* and **Share a picture** among the buttons at the foot.
- **Two looks**: **Course**, the course from above with each hole's shots traced across it, the score in a badge at each green (red under par, white par, light blue bogey, dark blue double or worse, as the app colours them), each hole's number by its tee, and the scorecard under it; and **Scorecard**, the finish's paper card, written in, ringed, signed and stamped, with the pencil and a golf ball on a tee. Both carry the club, the day and tees, the score and score to par, putts, fairways, greens and birdies (the ones the round has), a ribbon for the round's top personal best (*First round under 90*; gold or silver, by the finish's rules) and *Golf Tracker*. The Course look credits © OpenStreetMap contributors (ODbL).
- **Two shapes**: **Story** 1080 × 1920 for an Instagram story, with everything that matters between 250 and 1670 down, where Instagram's own bars don't cover it; **Post** 1080 × 1350 (4:5) for a feed post or a message.
- **Light or Dark**, the app's own two looks for the picture; it starts on the app's theme. The look, shape and theme picked last are remembered (settings `shareLook`, `shareFormat`, `shareTheme`).
- **Nothing leaves the phone** except through the phone's own share sheet: the picture is drawn on the phone and handed to iOS. No GolfCourseAPI data is drawn (the map is from OpenStreetMap).
- **How it's made**: one SVG that holds no fonts, pictures or styles. Every word is drawn as outlines of Barlow Condensed SemiBold and Bold (`js/views/sharefont.js`, made by `analysis/fonts/share_glyphs.py`; SIL Open Font License), because Safari draws an SVG into a canvas without its web fonts, and an SVG that loads anything can blank or taint the canvas (WebKit bugs 219770 and 39059). The SVG goes into an `<img>`, the image onto a canvas, and out as a **JPEG at quality 0.95** (260–400 KB; a PNG would be 1.7–2.4 MB, slow to send). A blank canvas is drawn again, up to four times; the canvas is freed straight after.
- **Share** passes only the file to `navigator.share` (no text, which some apps take instead of the picture). The file is made as soon as the picture has built, so the share sheet opens straight from the tap, as Safari requires. Cancelled does nothing; if Safari refuses because the tap was too long ago, *Tap Share again*; with no share sheet (a desktop browser) the button reads **Save picture** and downloads it. The picture in the sheet is that very file once made, so a press and hold saves it too.
- **It builds as it arrives**, the first time each look comes to the front. Course: the holes are drawn in order, each hole's shot dots popping along its line and its score badge landing on the green, while the strip below writes in each score with its ring and the big number counts up the round. Scorecard: the score counts up, the pencil slides in to the signature, the stamp drops and thuds (the picture dips, the phone buzzes where it can, which Safari on the iPhone can't), and a ring spreads. Both end with the score-to-par pill popping and the ribbon (when the round has a best) sliding in with a glint, then a sheen across the glass. A tap finishes it at once. After that the look shows as it is.
- **Nothing was added to Home or Stats** (their scenes were made lighter in 0.28.0 after crashes). While a picture builds, only a small layer of its moving parts changes, over a still image of the rest, so the big drawing is never repainted; it's swapped for the JPEG once built.
- With iPhone **Reduce Motion** on, each picture shows already built and every change is instant.

## The sheet

*Share* opens the sheet over the page, which blurs and dims behind it. At the top: ✕, *SHARE ROUND*, and a sun that turns to a moon for Dark. In the middle, the two looks side by side as on a camera: swipe between them (or tap the one at the side, or the names *COURSE · SCORECARD* under them, the one in front in the flag's yellow). Under them, **Story 9:16 | Post 4:5** on a pane of glass, **Share picture** in the flag's yellow, and a line saying what the shape is for (*1080 × 1920 · for an Instagram story*).

- The sheet rises in with the picture tilting up into place, then the picture builds.
- Light or Dark: the new theme spreads across the picture from the top-right corner, by the sun and moon.
- Story or Post: the frames change shape; the picture in front dips out and the new one settles in, the way a camera changes shape.
- Share: a ring turns while the share sheet opens; once sent, green fills the button from where it was tapped and a tick draws (*Shared*, or *Saved*), then it turns back after a couple of seconds.
- The other look is made ready behind as soon as the first one has built, so a swipe brings in a picture, not an empty pane.

## The code

- `js/views/shareart.js`: `shareData` (what the picture says), `shareSvg` (the picture as `svg`, plus `base` and `overlay` for the build), `FORMATS`, `PALETTES`, the Course look (`courseSvg`, using the scorecard's `routing` with a frame and `loopRouting` for a course without maps; `spreadBadges`, `placeNumbers` keeping hole numbers clear of lines, dots and badges; the map fading at its edges), the strip, the Scorecard look (the finish's card), `ballSvg`, `teeSvg`, the stamp and ribbon.
- `js/views/sharetext.js`: words as outlines: `glyph`, `layout` with kerning, `measure`, `fitSize`, `clip`, `textSvg`, `arcTextSvg`, `textD`.
- `js/sharefx.js`: `playBuild` (the two builds, each part's attributes put back exactly when it ends or is skipped), `EASE`, `springAt`, `springEasing`.
- `js/roundshare.js`: `svgImage`, `svgToBlob`, `pictureName` (*Keperra-Golf-Club-2026-12-20.jpg*), `canSharePicture`, `sharePicture`.
- `js/views/sharesheet.js`: `openShareSheet`, `shareInput`.
- `cardart.js` `routing` takes a frame and a turn limit; `finishart.js` exports its hand, rings, star and `ringName`.
- Tests: `tests/sharepicture.test.mjs`.
