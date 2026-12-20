# Native iPhone app with xtool (plan addition, 12 Oct 2026)

Wrap the finished web app in a thin native iPhone app built with xtool (https://github.com/xtool-org/xtool). xtool builds and signs Swift Package Manager apps from Linux or Windows, so no Mac is needed. The aim is to remove the dependency on Bluefy and let the phone sync with the tracker while it stays in the bag.

This is optional Phase 7. Decide after Phase 5, once it's clear whether Bluefy's foreground-only sync is a real problem on the course. Until then, the web app stays the main app and must keep working in Safari and Bluefy.

## Do now (Phases 1–5)

- Put all tracker communication behind a single transport module with one interface: connect, status, sync from seq, ack, control commands. The implementations are `WebBluetoothTransport` (Bluefy), `FakeTransport` (the existing fake tracker mode) and, later, `NativeTransport`. Nothing outside the module may call `navigator.bluetooth` directly. (Done: `webapp/js/transport.js`.)
- Keep asset paths relative and don't hard-code the hosting origin, so the app can be bundled inside the native shell.
- Don't rely on the service worker for anything except offline caching. It doesn't run inside the shell, but IndexedDB does.

## Approach

1. A SwiftUI app with a `WKWebView` that loads the bundled web app, using a custom URL scheme (`WKURLSchemeHandler`) so IndexedDB has a stable origin.
2. Native CoreBluetooth code implements the documented GATT protocol in [docs/ble-protocol.md](../ble-protocol.md).
3. A JS ↔ Swift bridge (`WKScriptMessageHandler` plus `evaluateJavaScript`) backs `NativeTransport`. The web app detects the shell and uses that transport.
4. The `bluetooth-central` background mode lets syncing continue with the phone locked. Records are buffered natively until the web view is ready.
5. Location access goes through `CLLocationManager` if the web view's geolocation proves unreliable. Add the usage strings to Info.plist.

Repo layout: add `/ios` (the SwiftPM package created by `xtool new`) beside `/webapp`, `/firmware`, `/analysis` and `/docs`. A build step copies `/webapp` into the app bundle.

## Requirements

- A Linux PC, or Windows with WSL and USB passthrough (usbipd). Install the Swift 6.3 toolchain and `usbmuxd`, and connect the iPhone by USB.
- Xcode 26 `.xip`, downloaded once with an Apple ID. xtool extracts the iOS SDK from it.
- Developer Mode turned on on the iPhone.
- An Apple account:
  - Free Apple ID: uses password login through private APIs (the xtool docs suggest a throwaway ID). Signing expires after about 7 days, so the app needs reinstalling by USB weekly.
  - Paid Apple Developer Program (about A$149 a year): API-key login, and signing lasts a year. Recommended if the app becomes the everyday tool.

## Limits

- No simulator and no interface designer. Test on the phone.
- App Store or TestFlight distribution isn't in scope. This is a personal install.
- The web app in Safari and Bluefy must keep working as the fallback.

## Done when

A full round is played with the phone locked in the bag, the tracker syncs in the background without Bluefy, and the stats match what the web app produces from the same data.

## Home screen widget (21 Dec 2026)

Trent asked for a home screen widget showing Start a round, or the round's score to par with the total and the holes so far, in the app's colour theme. Web apps can't have widgets on iPhone, so the wrapper was started for it (see [ios/README.md](../../ios/README.md)), with two changes to the approach above:

- The wrapper loads the hosted app (GitHub Pages) instead of a bundled copy, so it updates with every deploy without reinstalling, and stays a secure context for GPS. `WKAppBoundDomains` lets its service worker cache it for offline use. A bundled copy (custom scheme) can still come later.
- The widget's data goes from the web app (`webapp/js/widget.js`) through a `golfWidget` script message handler into the app group's UserDefaults; the widget never reads IndexedDB.

Bluetooth (`NativeTransport`) isn't in it yet, so tracker rounds stay in Bluefy for now.
