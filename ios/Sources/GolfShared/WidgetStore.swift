import Foundation

/// What the home screen widget shows. The web app works it out
/// (webapp/js/widget.js, `widgetSnapshot`) and posts it as JSON; the app keeps
/// it in the app group's UserDefaults, where the widget reads it.
public struct WidgetSnapshot: Codable, Sendable, Equatable {
    public struct Hole: Codable, Sendable, Equatable {
        public var n: String
        public var par: Int?
        public var score: Int?
        public var toPar: Int?

        public init(n: String, par: Int?, score: Int?, toPar: Int?) {
            self.n = n; self.par = par; self.score = score; self.toPar = toPar
        }
    }

    public var v: Int
    public var updatedAt: String
    public var theme: String?
    public var dark: Bool?
    public var colours: [String: String]?
    /// "idle" (no round in play: show Start a round) or "round".
    public var state: String
    public var course: String?
    public var roundId: String?
    public var current: String?
    public var currentN: Int?
    public var played: Int?
    public var toPar: Int?
    public var score: Int?
    public var holes: [Hole]?

    public var inRound: Bool { state == "round" && roundId != nil }

    public var updated: Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: updatedAt) ?? ISO8601DateFormatter().date(from: updatedAt)
    }

    /// A round not touched for 12 hours isn't in play any more (as in the web app).
    public func isStale(now: Date = .now) -> Bool {
        guard inRound, let updated else { return false }
        return now.timeIntervalSince(updated) > 12 * 3600
    }

    /// The idle face, keeping the colours and course.
    public func idle() -> WidgetSnapshot {
        var s = self
        s.state = "idle"
        s.roundId = nil
        s.holes = nil
        s.toPar = nil
        s.score = nil
        s.played = nil
        return s
    }

    public static let empty = WidgetSnapshot(v: 1, updatedAt: "", state: "idle")

    public init(v: Int, updatedAt: String, theme: String? = nil, dark: Bool? = nil, colours: [String: String]? = nil,
                state: String, course: String? = nil, roundId: String? = nil, current: String? = nil, currentN: Int? = nil,
                played: Int? = nil, toPar: Int? = nil, score: Int? = nil, holes: [Hole]? = nil) {
        self.v = v; self.updatedAt = updatedAt; self.theme = theme; self.dark = dark; self.colours = colours
        self.state = state; self.course = course; self.roundId = roundId; self.current = current; self.currentN = currentN
        self.played = played; self.toPar = toPar; self.score = score; self.holes = holes
    }
}

/// Where the snapshot is kept: UserDefaults of the app group shared by the
/// app and the widget.
public enum WidgetStore {
    public static let key = "widgetSnapshot"
    public static let widgetKind = "GolfScoreWidget"

    /// xtool renames the app group when it signs (a free Apple ID gets
    /// "group.XTL-<id>.com.trentmac.golftracker"), the same way it renames the
    /// app's bundle ID. So the group is "group." + the app's real bundle ID;
    /// the widget's bundle ID is the app's plus ".GolfWidget".
    public static var groupID: String {
        var id = Bundle.main.bundleIdentifier ?? "com.trentmac.golftracker"
        if Bundle.main.bundleURL.pathExtension == "appex", let dot = id.lastIndex(of: ".") {
            id = String(id[..<dot])
        }
        return "group.\(id)"
    }

    static var defaults: UserDefaults {
        UserDefaults(suiteName: groupID) ?? .standard
    }

    public static func save(json: String) -> Bool {
        guard let data = json.data(using: .utf8),
              (try? JSONDecoder().decode(WidgetSnapshot.self, from: data)) != nil else { return false }
        defaults.set(data, forKey: key)
        return true
    }

    public static func load() -> WidgetSnapshot? {
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }
}

/// golftracker:// links from the widget into the app.
public enum WidgetLink {
    public static let scheme = "golftracker"

    public static func url(for s: WidgetSnapshot) -> URL {
        if s.inRound, let id = s.roundId {
            let hole = s.currentN.map { "/hole/\($0)" } ?? ""
            return URL(string: "\(scheme)://round/\(id)\(hole)")!
        }
        return URL(string: "\(scheme)://start")!
    }

    /// The web app's hash route for a widget link: "#/round/<id>/hole/<n>"
    /// (or the round's scorecard), or "#/" (Home, with Start round) otherwise.
    public static func hash(for url: URL) -> String {
        guard url.scheme == scheme else { return "#/" }
        if url.host == "round" {
            let parts = url.pathComponents.filter { $0 != "/" }
            let safe = parts.allSatisfy { $0.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" } }
            if safe, let id = parts.first {
                if parts.count >= 3, parts[1] == "hole" { return "#/round/\(id)/hole/\(parts[2])" }
                return "#/round/\(id)/card"
            }
        }
        return "#/"
    }
}
