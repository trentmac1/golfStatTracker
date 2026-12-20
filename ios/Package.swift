// swift-tools-version: 6.0
// Golf Tracker's native wrapper (Phase 7, docs/plan/native-app.md) with the
// home screen widget. Built and installed from Windows/Linux with xtool:
// see ios/README.md.

import PackageDescription

let package = Package(
    name: "GolfTracker",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GolfTracker", targets: ["GolfTracker"]),
        .library(name: "GolfWidget", targets: ["GolfWidget"]),
    ],
    targets: [
        // What the app and the widget share: the widget's data and where it's kept.
        .target(name: "GolfShared"),
        // The app: the web app in a WKWebView, which hands the widget its data.
        .target(name: "GolfTracker", dependencies: ["GolfShared"]),
        // The home screen widget.
        .target(name: "GolfWidget", dependencies: ["GolfShared"]),
    ],
    // Swift 5 mode: WebKit's delegate protocols and Swift 6's strict
    // concurrency checks don't yet agree on every SDK.
    swiftLanguageModes: [.v5]
)
