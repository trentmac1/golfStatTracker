# Stats page: scenes, glass and scroll motion (app 0.21.0)

## Decision (23 Dec 2026)

Trent asked for the Stats page to scroll like a high-end website: a different moving background for each category (a scorecard for Scoring, a tee box for Off the tee and so on), stat tiles with Apple's frosted-glass look, and "MAX effort" on every animation. Claude chose the scenes and the motion. Reduce Motion turns the motion off, as it does everywhere else in the app (17 Dec decision).

**24 Dec 2026 (app 0.28.0):** Trent found the Stats and Home pages struggling when scrolled fast, to the point of crashing, and asked for a *guided scroll*: a flick past a section slows to stop at the top of the next one, so its animation is seen, and the scenes made lighter for the phone with the same look ("Max effort"). See [Guided scroll and a lighter stage](#guided-scroll-and-a-lighter-stage-24-dec-2026-app-0280) below; the home page's own changes are in [home-motion.md](home-motion.md).

## What you see

Each category opens with its title at the top and room below it. The category's scene rides up with the title, then *parks*: it carries on more slowly than the page, so the glass tiles slide up over it. As the next category's title comes up, its scene fades in over the old one, which sinks back.

| Category | Scene | What moves |
|---|---|---|
| Scoring | Your last round's scorecard (course, date, pars, scores, total) in perspective, with a second card behind | As the page opens, a pencil circles birdies, boxes bogeys (two boxes for a double or worse), underlines the total, then is put down. Reading down, the card flattens and grows, then fades back behind the headings. |
| Off the tee | Tee box with markers and a ball, fairway down to a far green, hills, clouds | The drive's tracer flies out to your average driving distance (labelled, e.g. "213 m"); then the view flies down the fairway. |
| Approach | A green with two bunkers, fringe, pin and distance rings | Three approach shots arc in and land around the flag; the view pushes in. |
| Short game | A bunker face with the green above | The ball splashes out in a spray of sand, lands and rolls towards the hole. |
| Putting | Close-up of the green with contour lines | The contours drift and turn; a putt breaks into the cup and drops. |
| Clubs | The bag fanned out over distance arcs | The clubs fan open one by one, each with its name and average distance (from your club stats). |

The glass: tiles and charts are frosted (`backdrop-filter: blur(20px) saturate(175%)`) and tinted from the theme's card colour, with a light top edge, a soft shadow and a sheen that slides across as each tile moves up the screen. The category bar, the Last 5 / Last 10 / All selector, the tab bar, a cap under the status bar and the trend sheet are glass too. The scenes take their colours from the theme; dark themes get denser glass and softer sand. (Since 0.22.0 there are two themes, Light and Dark, and the home page has scenes of its own: [home-motion.md](home-motion.md).)

Other motion: tiles rise in as they reach the screen (rows ripple in), numbers count up, bars, dots and table rows grow in; Last 5 / Last 10 / All moves the numbers to their new values; category titles rise letter by letter; the category bar's highlight slides between categories as you scroll and the bar scrolls to keep it in view. Since 0.33.0 (26 Dec 2026) Clubs opens with the shot spread, a range of ovals on a glass card: once most of the range is in view (the card rises in while its tee is still below the screen) the ovals open out from the tee, the shortest club first, each club's name following its oval, and a club's sheet lands its shots one by one ([shot-spread.md](shot-spread.md)). Like the miss plot, it's a one-off reveal: nothing inside the drawing moves while the page scrolls.

## How it works

- `webapp/js/views/statsart.js`: the scenes. `stageHtml(data)` draws all six as inline SVG layers (one fixed full-screen stage behind the page); `SCENES[id].update(el, fx, info)` moves them each frame. Scenes are kept at screen height and centred, so wider screens see more of the edges.
- `webapp/js/scrollfx.js` (in `statsfx.js` until 0.22.0, when the home page started using it too; `statsfx.js` now holds the Stats page's settings for it): the engine. One `requestAnimationFrame` loop that runs only while something moves. For each scene: `p` = screen heights scrolled since its section's top passed 35% of the screen (negative while it arrives); `park(p, rate)` gives "follow the page, then move at `rate`"; `sceneMix` crossfades scenes as a section's top goes from 90% to 35% of the screen. The backgrounds follow a smoothed scroll (85 ms), so they glide rather than jump. Also: reveals, count-ups (`countText` keeps the format: `−2.6`, `33 · 39 · 60%`, `213 m`), the category bar's highlight (`navSpot`) and the heading drift.
- A scene's `update` returns `true` while it is still playing by itself (the scorecard's pencil), and the loop keeps going until it's done (at most 20 s).
- `webapp/js/views/stats.js` builds the stage, sections and bar; `webapp/css/app.css` (the Stats block) has the glass, stage and scene styles.

## Keeping it smooth and kind to the battery

- Only `transform` and `opacity` move; layers are promoted (`will-change`) only while their scene is on screen; SVG lines that draw are in their own layers so the rest doesn't repaint.
- A style is written only when its value changes.
- The loop stops when nothing moves. The ambient drift pauses after 14 s without scrolling and while the app is in the background.
- Lite mode: if scrolling frames take over 30 ms (median of 90), the sheen and ambient drift turn off for the rest of the visit.
- Measured in Chromium on the build machine: 0.4 ms of script per frame (median; 1.2 ms at the 95th percentile), 1.6 ms and 5 ms with the processor slowed 4×.

## Guided scroll and a lighter stage (24 Dec 2026, app 0.28.0)

Both Home and Stats (`guided: true, band: true` in `homefx.js` and `statsfx.js`; the engine is `scrollfx.js`).

**Guided scroll.** The page's sections are CSS scroll-snap points (`scroll-snap-type: y proximity` on the page, `scroll-snap-align: start` and `scroll-snap-stop: always` on each section, in `app.css`), so a flick that would carry past the next section stops there, with its title a third of the way down the screen (`scroll-margin-top`, the same place the category bar's jumps land). Slow scrolling and reading inside a long section aren't snapped. Safari on the iPhone also shortens a flick's glide on a page with snap points, so flicks feel heavier. Reduce Motion leaves scrolling as it was (nothing to guide to).

- *Moments finish at the stop.* Each scene's big moment (the drive, the approaches, the splash, the putt, the clubs fanning out; on Home the honour board, the book's page turn and the putt) is timed by `moment(info, key, from, to, ms)` in `statsart.js`: it runs as the section comes up to its stop (`info.stop`, worked out from the section's scroll margin, so it holds with Safari's bars showing) and finishes just before it.
- *Paced.* However fast the page arrives, a moment takes at least `ms` (the drive 1.3 s, the approaches 2 s, the splash 1.6 s, the putt 1.5 s, the clubs 1.3 s). `paceStep` in `scrollfx.js` lets the value follow the scroll but move no faster than that; going back up it unwinds twice as fast. A scene met on the way down plays from the start; one met scrolling back up shows its moment done.
- *Jumps hold the stage.* A jump across the page (the category bar, a tap on the status bar, a very hard fling, which Safari doesn't snap) used to wake every scene in between for a frame or two each, each several screen-sized layers for the phone to draw: the likely cause of the crashes. Now, once the page moves faster than 12 screens a second (or leaps more than 1.2 screens in one go), the stage holds still; when it slows under 6, it fades in 0.42 s from the scene it held to where the page is (`holdStage`, `travel`, `CUT_MS`). The category bar's highlight still follows the page while the stage holds.

**A lighter stage.** The phone keeps a picture (a layer) of everything that moves, three pixels to the point on the iPhone 12 mini. Measured with a WebKit-like count of the layers on screen (DPR 3, 375 × 812, synthetic rounds): Stats peaks at 106 MB rather than 156 MB (78 MB rather than 116 MB on average), Home 101 MB rather than 157 MB (75 rather than 116). What changed, with the drawings looking the same (compared screen by screen, old against new, in both themes and with Reduce Motion):

- Moving layers are cut to the strip of the board they draw in (`mvBand(cls, y0, y1, body)` in `statsart.js`, `.ly.band` in `app.css`), rather than the whole board and everything hanging off it. A band has to cover all its layer shows while it rides in from below, so the putting green now carries on above the board (it was showing its top edge mid-scroll).
- The soft glows (`.orb`) are drawn at a quarter size and scaled up four times, the grain at half size and scaled twice; the stage itself paints nothing (`.fx-stage.fx-lean`: the page underneath is the same paper).
- The glass's sheen is a band of light of its own on each tile, moved by the phone's compositor (`.fx-sheen`, made by `bandOf` in `scrollfx.js`), rather than a background that made every frosted tile repaint each frame as it moved. Reduce Transparency hides it.

## Accessibility

- Reduce Motion (iPhone Settings › Accessibility › Motion): no scroll motion; each scene stands still as a finished picture (the pencil's marks already drawn) and the page crossfades between them; the bar's highlight jumps.
- Reduce Transparency: browsers that report it (`prefers-reduced-transparency`) get solid tiles. Chrome does; Safari, and so the iPhone, doesn't yet (checked 23 Dec 2026), so on the iPhone the tiles stay glass.
- The scenes are decoration (`aria-hidden`); every number is in the tiles.

## Tuning

- The pencil's timing: `PEN` in `statsart.js` (ms after the page opens).
- When things happen in a scene: the `span(p, a, b)` ranges in its `update` (in screen heights of scroll); the big moments use `moment(info, key, from, to, ms)`, in screen heights from the section's stop, with `ms` the least time the moment takes (0.28.0).
- Guided scroll: the stop (`scroll-margin-top` on `.grp[data-grp]`), when the stage holds through a jump (`holdStage(held, speed, 12, 6)`) and the fade where it lands (`CUT_MS`), in `scrollfx.js` and `app.css`.
- Room under each title: `.grp-hero` `padding-bottom: clamp(150px, 25vh, 230px)` in `app.css`.
- Glass tint: `--gl-a` / `--gl-b` (64% / 42%; dark themes 60% / 40%).
