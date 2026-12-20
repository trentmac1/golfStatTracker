import WidgetKit
import SwiftUI
import GolfShared

// The home screen widget: "Start a round" when no round is in play, else the
// score to par (big), the total score (smaller, beside it) and each hole's
// score so far. Colours come from the theme chosen in the app's Settings.

@main
struct GolfWidgetBundle: WidgetBundle {
    var body: some Widget { GolfScoreWidget() }
}

struct GolfScoreWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetStore.widgetKind, provider: Provider()) { entry in
            WidgetFace(snap: entry.snap)
                .widgetURL(WidgetLink.url(for: entry.snap))
                .containerBackground(Palette(entry.snap).bg, for: .widget)
        }
        .configurationDisplayName("Golf score")
        .description("Your score to par in the round you're playing, or Start a round.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct Entry: TimelineEntry {
    var date: Date
    var snap: WidgetSnapshot
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, snap: .sample) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(context.isPreview && WidgetStore.load() == nil ? Entry(date: .now, snap: .sample) : current())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let now = Entry.current()
        // The app reloads the widget after every save; this later entry only
        // turns a round left unfinished back into "Start a round".
        var entries = [now]
        if now.snap.inRound, let updated = now.snap.updated {
            let stale = updated.addingTimeInterval(12 * 3600 + 60)
            entries.append(Entry(date: stale, snap: now.snap.idle()))
        }
        completion(Timeline(entries: entries, policy: .never))
    }

    private func current() -> Entry { Entry.current() }
}

extension Entry {
    static func current(now: Date = .now) -> Entry {
        let s = WidgetStore.load() ?? .empty
        return Entry(date: now, snap: s.isStale(now: now) ? s.idle() : s)
    }
}

extension WidgetSnapshot {
    static let sample = WidgetSnapshot(
        v: 1, updatedAt: "", state: "round", course: "Ashgrove", roundId: "sample", current: "8", currentN: 8,
        played: 7, toPar: 3, score: 34,
        holes: sampleHoles)

    private static let sampleHoles: [Hole] = {
        let card: [(par: Int, score: Int?)] = [(4, 5), (3, 3), (5, 5), (4, 4), (4, 6), (3, 2), (4, 5), (4, nil), (5, nil)]
        return card.enumerated().map { item in
            let (par, score) = item.element
            return Hole(n: "\(item.offset + 1)", par: par, score: score, toPar: score.map { $0 - par })
        }
    }()
}

// MARK: - Colours

/// The theme's colours as the web app sent them (its CSS variables), with
/// the original Golf Tracker theme for anything missing.
struct Palette {
    let bg, ink, muted, line, accent, onAccent, under, over: Color

    init(_ s: WidgetSnapshot) {
        let c = s.colours ?? [:]
        func pick(_ k: String, _ fallback: String) -> Color { Color(hex: c[k] ?? fallback) ?? Color(hex: fallback)! }
        bg = pick("bg", "#ffffff")
        ink = pick("ink", "#0e2116")
        muted = pick("muted", "#4f6155")
        line = pick("line", "#cfd8cb")
        accent = pick("accent", "#1d6b3b")
        onAccent = pick("onAccent", c["bg"] ?? "#ffffff")
        under = pick("under", "#b3301c")   // under par: red, as in the app
        over = pick("over", "#1f5fa8")     // over par: blue
    }

    func toPar(_ v: Int?) -> Color {
        guard let v else { return muted }
        return v < 0 ? under : v > 0 ? over : ink
    }
}

extension Color {
    init?(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

/// "E", "+3", "−2" as the app writes it.
func toParText(_ v: Int?) -> String {
    guard let v else { return "–" }
    return v == 0 ? "E" : v > 0 ? "+\(v)" : "−\(-v)"
}

// MARK: - Faces

struct WidgetFace: View {
    let snap: WidgetSnapshot
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let p = Palette(snap)
        if snap.inRound {
            if family == .systemMedium { RoundMedium(snap: snap, p: p) } else { RoundSmall(snap: snap, p: p) }
        } else {
            StartFace(snap: snap, p: p, wide: family == .systemMedium)
        }
    }
}

/// Score to par, big, with the total score smaller beside it.
struct ScoreLine: View {
    let snap: WidgetSnapshot
    let p: Palette
    var size: CGFloat = 46

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(toParText(snap.toPar))
                .font(.system(size: size, weight: .bold, design: .rounded))
                .foregroundStyle(p.toPar(snap.toPar))
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            if let score = snap.score {
                Text("\(score)")
                    .font(.system(size: size * 0.42, weight: .semibold, design: .rounded))
                    .foregroundStyle(p.muted)
            }
        }
    }
}

struct Header: View {
    let snap: WidgetSnapshot
    let p: Palette

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(snap.course ?? "Round")
                .font(.caption.weight(.semibold))
                .foregroundStyle(p.ink)
                .lineLimit(1)
            Text(thru)
                .font(.caption2)
                .foregroundStyle(p.muted)
                .lineLimit(1)
        }
    }

    private var thru: String {
        let n = snap.played ?? 0
        if n == 0 { return snap.current.map { "On hole \($0)" } ?? "Started" }
        return "Thru \(n)" + (snap.current.map { " · on \($0)" } ?? "")
    }
}

/// One hole's score, marked like a scorecard: circle for birdie or better,
/// square for bogey or worse (filled for double and worse).
struct HoleCell: View {
    let hole: WidgetSnapshot.Hole
    let p: Palette
    var compact = false

    var body: some View {
        VStack(spacing: 1) {
            Text(hole.n)
                .font(.system(size: compact ? 8 : 9, weight: .medium))
                .foregroundStyle(p.muted)
            ZStack { mark; score }
                .frame(width: compact ? 17 : 19, height: compact ? 17 : 19)
        }
        .frame(maxWidth: .infinity)
    }

    private var score: some View {
        Text(hole.score.map { "\($0)" } ?? "·")
            .font(.system(size: compact ? 11 : 12, weight: .semibold, design: .rounded))
            .foregroundStyle(filled ? p.bg : hole.score == nil ? p.line : p.toPar(hole.toPar))
    }

    private var filled: Bool { (hole.toPar ?? 0) >= 2 }

    @ViewBuilder private var mark: some View {
        if let t = hole.toPar {
            if t <= -1 {
                Circle().stroke(p.under, lineWidth: 1.2)
            } else if t >= 2 {
                RoundedRectangle(cornerRadius: 3).fill(p.over)
            } else if t == 1 {
                RoundedRectangle(cornerRadius: 3).stroke(p.over, lineWidth: 1.2)
            }
        }
    }
}

struct RoundSmall: View {
    let snap: WidgetSnapshot
    let p: Palette

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Header(snap: snap, p: p)
            Spacer(minLength: 0)
            ScoreLine(snap: snap, p: p)
            Spacer(minLength: 0)
            // The last five holes played.
            HStack(spacing: 0) {
                ForEach(Array(recent.enumerated()), id: \.offset) { HoleCell(hole: $0.element, p: p, compact: true) }
            }
        }
    }

    private var recent: [WidgetSnapshot.Hole] {
        let played = (snap.holes ?? []).filter { $0.score != nil }
        return Array(played.suffix(5))
    }
}

struct RoundMedium: View {
    let snap: WidgetSnapshot
    let p: Palette

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Header(snap: snap, p: p)
                Spacer(minLength: 0)
                ScoreLine(snap: snap, p: p, size: 50)
                Spacer(minLength: 0)
            }
            .frame(width: 112, alignment: .leading)
            // Every hole in the round: a row per nine.
            VStack(spacing: 6) {
                ForEach(Array(nines.enumerated()), id: \.offset) { row in
                    HStack(spacing: 0) {
                        ForEach(Array(row.element.enumerated()), id: \.offset) { HoleCell(hole: $0.element, p: p, compact: nines.count > 2) }
                    }
                }
            }
            .frame(maxHeight: .infinity)
        }
    }

    private var nines: [[WidgetSnapshot.Hole]] {
        let holes = snap.holes ?? []
        return stride(from: 0, to: holes.count, by: 9).map { Array(holes[$0..<min($0 + 9, holes.count)]) }
    }
}

struct StartFace: View {
    let snap: WidgetSnapshot
    let p: Palette
    let wide: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Image(systemName: "flag.fill")
                .font(.title3)
                .foregroundStyle(p.accent)
            if let c = snap.course {
                Text(c)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(p.muted)
                    .lineLimit(wide ? 1 : 2)
            }
            Spacer(minLength: 0)
            Text("Start a round")
                .font(.system(.subheadline, design: .rounded).weight(.bold))
                .foregroundStyle(p.onAccent)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .frame(maxWidth: wide ? nil : .infinity)
                .background(Capsule().fill(p.accent))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}
