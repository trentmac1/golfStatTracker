# Golf Tracker for iPhone (native wrapper + home screen widget)

iPhone doesn't let web apps added to the home screen have widgets, so the
widget comes with a small native app built with [xtool](https://github.com/xtool-org/xtool)
(no Mac needed). The app shows the same web app (from GitHub Pages, so it
updates with every deploy and works offline once loaded) and hands the
widget your score. This is the first step of Phase 7
([docs/plan/native-app.md](../docs/plan/native-app.md)).

**The widget**

- No round in play: your home course (or the nearest, as on Home) and **Start a round**. Tap it to open Home.
- In a round: score to par, big, in the over/under-par colours, with the total score smaller beside it, *Thru 11 · on 12*, and the holes so far marked like the scorecard (circle birdie or better, square bogey, filled square double or worse). Small size: the last five holes; medium: every hole, a row per nine. Tap it to open the hole you're on.
- Colours follow *Backup › Appearance › Colour theme*.
- A round left unfinished for 12 hours goes back to *Start a round*.

**Limits for now**

- The wrapper has no Bluetooth yet (WKWebView has no Web Bluetooth). Rounds with the tracker still go in Bluefy, and the widget only follows rounds scored in the wrapper (Mark ball, by hand). Native Bluetooth (`NativeTransport`) is the next Phase 7 step.
- The wrapper keeps its own copy of your data, separate from Bluefy and Safari. Move rounds across with *Backup › Export* there and *Import* here (import merges, never deletes).

## Build and install (Windows with WSL, or Linux)

One-off setup, from [xtool's guide](https://github.com/xtool-org/xtool/blob/main/Documentation/xtool.docc/Installation-Linux.md):

1. In WSL (Ubuntu), install the Swift 6.x toolchain from swift.org and `usbmuxd`.
2. Install xtool (AppImage from its GitHub releases) and run `xtool setup`: sign in with your Apple ID and point it at the Xcode `.xip` (download once from developer.apple.com; xtool takes the iOS SDK out of it).
3. On Windows, share the iPhone's USB with WSL using `usbipd` (`usbipd list`, `usbipd bind --busid <id>`, `usbipd attach --wsl --busid <id>`).
4. On the iPhone: *Settings › Privacy & Security › Developer Mode* on (it restarts).

Then, each time:

```sh
cd ios
xtool dev
```

The first time, trust your Apple ID on the phone: *Settings › General › VPN & Device Management*. With a free Apple ID the app stops opening after 7 days; run `xtool dev` again to reinstall (your data stays).

Add the widget: long-press the home screen › **+** › *Golf Tracker* › small or medium.

## How it fits together

- `webapp/js/widget.js` works out the widget's data (`widgetSnapshot`) after every save of a round, course, shot or setting, and posts it as JSON to the `golfWidget` message handler. In Safari and Bluefy there's no handler and nothing happens.
- `Sources/GolfTracker`: the app. A WKWebView of the hosted web app (App-Bound Domains so its service worker runs), the `golfWidget` handler, which saves the JSON in the app group and reloads the widget, and `golftracker://` links from the widget.
- `Sources/GolfShared`: the snapshot type and where it's kept. xtool renames the app group when signing (`group.XTL-<id>.…` for a free Apple ID), so the group is worked out at run time as `group.` + the app's real bundle ID.
- `Sources/GolfWidget`: the widget (WidgetKit, small and medium).

Not built in CI: there's no iOS SDK there. The first `xtool dev` on your PC is the first build; send the errors back if it fails.
