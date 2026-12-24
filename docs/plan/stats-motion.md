# Stats page: scenes, glass and scroll motion (app 0.21.0)

## Decision (23 Dec 2026)

Trent asked for the Stats page to scroll like a high-end website: a different moving background for each category (a scorecard for Scoring, a tee box for Off the tee and so on), stat tiles with Apple's frosted-glass look, and "MAX effort" on every animation. Claude chose the scenes and the motion. Reduce Motion turns the motion off, as it does everywhere else in the app (17 Dec decision).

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

Other motion: tiles rise in as they reach the screen (rows ripple in), numbers count up, bars, dots and table rows grow in; Last 5 / Last 10 / All moves the numbers to their new values; category titles rise letter by letter; the category bar's highlight slides between categories as you scroll and the bar scrolls to keep it in view.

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

## Accessibility

- Reduce Motion (iPhone Settings › Accessibility › Motion): no scroll motion; each scene stands still as a finished picture (the pencil's marks already drawn) and the page crossfades between them; the bar's highlight jumps.
- Reduce Transparency: browsers that report it (`prefers-reduced-transparency`) get solid tiles. Chrome does; Safari, and so the iPhone, doesn't yet (checked 23 Dec 2026), so on the iPhone the tiles stay glass.
- The scenes are decoration (`aria-hidden`); every number is in the tiles.

## Tuning

- The pencil's timing: `PEN` in `statsart.js` (ms after the page opens).
- When things happen in a scene: the `span(p, a, b)` ranges in its `update` (in screen heights of scroll).
- Room under each title: `.grp-hero` `padding-bottom: clamp(150px, 25vh, 230px)` in `app.css`.
- Glass tint: `--gl-a` / `--gl-b` (64% / 42%; dark themes 60% / 40%).
