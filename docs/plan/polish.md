# Polish: tab icons, the launch screen, fonts and taps you can feel

25 Dec 2026, app 0.31.0. The third item of the premium ideas list, after Trent said: "Start with sharing a round as a picture and the polish, same style as before. Use MAX effort for planning and animations and make sure everything looks premium and well done." The polish item was: icons in the bottom tab bar, a themed launch screen so opening from the Home Screen doesn't flash blank, the fonts bundled so they load without signal, and vibration you can feel if the iPhone allows it. Sharing a round as a picture was built at the same time in its own thread (0.30.0).

![The tab bar before and after, Light and Dark](../img/polish-tabbar.png)

## The tab bar

- Each tab is an icon over its name: **Home** a house, **Rounds** a scorecard with a pencil, **Stats** three bars, **Courses** a flag on a green, **Backup** an archive box. Drawn on a 24-point grid in round-ended lines (1.7 wide), so they sit with the app's condensed type.
- The open tab is a duotone in the accent (yellow in Light, blue in Dark): a soft fill at 30% with the solid parts on top (the house's door lights up, the scorecard's pencil, the bars, the flag, the archive's lid).
- A lens of glass sits under the open tab and slides to the next one, stretching like a drop on the way (more for a longer trip, never past half again its width) and settling with a small wobble (`motion.js` `lensFrames`, 480 ms). Light's glass is clear (a yellow tint read as olive on the green); Dark's takes a little of its blue.
- The newly opened tab's icon does its own move (`.tab-pop` in `app.css`): the house hops and its door lights, the scorecard is written in as the pencil scribbles, the bars grow one after another, the flag flies out, the archive's lid lifts and drops.
- The bar is 54 points tall (was 52) with the names at 12 points; the past round's *Save round* bar sits above it. The open tab is announced as the current page (`aria-current`). Reduce Motion: the lens jumps and the icons stay still.

![The tab bar in motion](../img/polish-tabs.webp)

## The launch screen

![The launch screen, Light and Dark](../img/polish-launch.png)

- The page opens on `#launch` (`index.html`, `js/launch.js`): the flag on its green, centred a little above the middle, *GOLF TRACKER* under it, on the theme's bar colour with a soft glow (Light: the bar's green `#123d25`; Dark: navy `#0d1728`). The flag is the app icon's, drawn with more depth (a green with a collar and sheen, a white pole, the yellow flag with a fold, the cup and the pole's shadow); it keeps real-world colours in both themes. The name is Barlow Condensed drawn as outlines, so it shows before any font loads. `theme-boot.js` sets the theme before the first paint, so it never flashes the other theme.
- While the app starts, the flag waves a little. Once the first screen has drawn (and the fonts are in, at most 0.7 s), the pin is pulled: pressed into the cup, drawn up out of it with its shadow going and the flag flicking, then the whole screen lifts off the top like the Lock Screen, its shadow on the page it uncovers (0.6 s; `launch.js` `exitPlan`). Reduce Motion: a 0.22 s fade. If the app never starts, the screen clears itself after 9 s.
- Decided 25 Dec (Claude): a lift rather than a crossfade. Fading the dark green over the pale home page gave a muddy grey moment; the lift is clean, cheap for the phone (one layer moving), and reads like iOS.

![The launch, Light and Dark](../img/polish-launch.webp)

### The iPhone launch pictures

- iOS shows a Home Screen web app as a blank page until its first paint (it ignores the manifest's `background_color`). It shows a picture instead if the page names one for that exact screen: `apple-touch-startup-image` links, one per iPhone screen size, each matching the screen's points, pixel ratio and portrait.
- `webapp/launch/` has one for each of 11 iPhone screens (from the SE's 375×667 to the largest Pro Max's 440×956, the 12 mini's 375×812 at 3× included) in Light and Dark, 22 in all, about 115 KB each. They are pictures of the launch screen itself, drawn by `analysis/launch/make_launch_images.cjs` from the page (Playwright), so the picture hands over to the page without a jump. Chromium dithers gradients, which makes a 2 MB picture of a plain background: the script smooths the background and lays the flag back on with its own edges (same picture, a tenth of the size). Run it again after changing the launch screen.
- iOS takes the picture when the app is added to the Home Screen and keeps it. So: the theme in use then is the one it opens in (`theme.js` points the links at the current theme), and an app added before 0.31.0 doesn't get one until it is added again. Not in the offline cache (iOS fetches them itself).
- Removing the Home Screen app may also remove its saved data, so the way to get the picture is: **Backup › Export** first, delete the old icon, open the site in Safari with the theme you want, Share › Add to Home Screen, open it and **Import** the backup.
- Android: the manifest's `background_color` is now the bar green, so Android's own start screen (colour plus icon) leads into the launch screen.

## Fonts that load without signal

- Barlow (400, 500, 600) and Barlow Condensed (500, 600, 700) come with the app as latin `woff2` files in `webapp/fonts/` (about 90 KB in all), with their licence (`OFL.txt`, SIL Open Font License 1.1). Before, they came from Google Fonts, so a phone that had never loaded them with signal drew the fallback font.
- The four used on the first screen are preloaded; the service worker caches all six; the old Google Fonts cache is deleted. Every letter, number and punctuation mark the app writes is in them; a few symbols (arrows, ✓, ★, ⓘ) never were in Barlow and come from the phone's own font, as before.

## Taps you can feel

What iPhones allow, checked 25 Dec 2026 in WebKit's source and Apple's notes:

- No iPhone browser has `navigator.vibrate` (the app's vibration until now did nothing on the iPhone). Bluefy is no different: every iPhone browser runs Safari's engine.
- The one way in: the native switch control, `<input type="checkbox" switch>` ([Safari 17.4](https://webkit.org/blog/15054/an-html-switch-control/)), plays the system's light tap when it's toggled by a finger ([WebKit, Dec 2023](https://lists.webkit.org/pipermail/webkit-changes/2023-December/294748.html)). It needs a real tap ([WebKit bug 285120](https://bugs.webkit.org/show_bug.cgi?id=285120)), and since iOS 26.5 a script can't click one for you either: a label passes its click to its switch as a real tap only when its own click was one (WebKit bug 309082). The workaround the earlier ideas thread mentioned (clicking a hidden switch from script) no longer works on current iOS.
- What does work, including on iOS 26.5 and 27: a real tap on a label that holds a switch. So each control that ticks gets a see-through label laid over it, holding a hidden switch (`js/haptics.js`, `.haptic`). The tap reaches the control's own handlers as before; then iOS passes it to the switch, which ticks, and that second click is stopped before anything sees it. Links with one (the tabs, the hole review's arrows) are followed by the app (`followLink`), as the label takes the tap before the link.
- Bluefy: in WebKit the switch's tap is part of the shared web view (`UIImpactFeedbackGenerator`, light), not a Safari-only feature, so Bluefy should tick the same as Safari on the same iOS. Not yet tried on a phone.
- Limits: one light tap per tap, no patterns or strengths. Nothing can tick later by itself: a shot arriving from the tracker, the finish's stamp landing, the end of an aim drag, a tap on the map. Those buzz on Android only (`navigator.vibrate`, as before). Off when iOS Settings › Sounds & Haptics › System Haptics is off.
- The controls that tick (`HAPTIC_TARGETS`): the tab bar; every choice of the segmented kind (Last 5 / Last 10 / All, putts, tee shot, 18 or 9 holes, the scorecard's conditions); the theme cards; Mark ball; previous and next hole (and in the hole review); Finish round; the chips, bunker and penalty steppers; Start round and New round; the putt tray's *Add a putt* and *Undo*; a course's *Home course* switch; the Rounds page's sort, filter and filter chips; the finish's signature box; and the share sheet's (0.30.0) Course or Scorecard, Story or Post, light or dark and *Share picture*. Not on the maps, and not on the share sheet's close button (an iPhone sheet's close doesn't tick).
- Checked in Chromium on every screen: the labels move nothing (every element's place compared with and without them), and each tap still does its job once (putts set then cleared, steppers counted, holes, tabs and the hole review's arrows followed, sheets opened, the theme switched, Finish round, the signature; on the share sheet each look, shape and theme changed once, and *Share picture* still opened the share sheet, as the tap it needs reaches it first).

## Checked, and not yet

Checked in Chromium: Light, Dark and Reduce Motion; the launch and each tab change filmed on a stepped clock and looked at frame by frame; the launch pictures against the page; 364 tests pass with the share picture's (`tests/polish.test.mjs`). Not yet on the iPhone: the taps themselves (Chromium has no switch haptics), the launch picture (only iOS shows it), Safari and Bluefy.
