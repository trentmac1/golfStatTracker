import SwiftUI
import WebKit
import WidgetKit
import GolfShared

/// The native wrapper: the web app from GitHub Pages in a full-screen
/// WKWebView. It exists (for now) to give the app a home screen widget;
/// Bluetooth to the tracker stays in Bluefy until NativeTransport is built
/// (docs/plan/native-app.md).
@main
struct GolfTrackerApp: App {
    @StateObject private var web = WebModel()

    var body: some Scene {
        WindowGroup {
            WebView(model: web)
                .ignoresSafeArea()
                .onOpenURL { web.open(WidgetLink.hash(for: $0)) }
        }
    }
}

/// The hosted web app. Loading it from https keeps it a secure context (GPS
/// works) and updates it with every deploy; App-Bound Domains (Info.plist)
/// let its service worker cache it for offline use.
let appURL = URL(string: "https://trentmac1.github.io/golfStatTracker/")!

@MainActor
final class WebModel: NSObject, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    let webView: WKWebView
    private var loaded = false
    private var pendingHash: String?

    override init() {
        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        let controller = WKUserContentController()
        config.userContentController = controller
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        // webapp/js/widget.js posts the widget's data here.
        controller.add(WeakHandler(self), name: "golfWidget")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never   // the page uses env(safe-area-inset-*)
        webView.isOpaque = false
        webView.load(URLRequest(url: appURL))
    }

    /// Goes to a route in the web app (from a widget tap).
    func open(_ hash: String) {
        guard loaded else { pendingHash = hash; return }
        let js = "location.hash = \(Self.jsString(hash));"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let json = message.body as? String else { return }
        if WidgetStore.save(json: json) {
            WidgetCenter.shared.reloadTimelines(ofKind: WidgetStore.widgetKind)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        if let h = pendingHash { pendingHash = nil; open(h) }
    }

    /// Links to other sites (OpenStreetMap credits and the like) open in Safari;
    /// App-Bound Domains keep everything else out of the web view.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        if let url = action.request.url, let host = url.host, host != appURL.host,
           ["http", "https"].contains(url.scheme ?? "") {
            await UIApplication.shared.open(url)
            return .cancel
        }
        return .allow
    }

    // window.alert / window.confirm from the web app.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async {
        _ = await present(message, cancel: false)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async -> Bool {
        await present(message, cancel: true)
    }

    private func present(_ message: String, cancel: Bool) async -> Bool {
        await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            if cancel { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done.resume(returning: false) }) }
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume(returning: true) })
            let root = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
            var top = root
            while let p = top?.presentedViewController { top = p }
            if let top { top.present(alert, animated: true) } else { done.resume(returning: !cancel) }
        }
    }

    private static func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s])
        let arr = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"#/\"]"
        return String(arr.dropFirst().dropLast())
    }
}

/// WKUserContentController keeps its handlers strongly; this avoids a cycle.
@MainActor
final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: (any WKScriptMessageHandler)?
    init(_ target: any WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}

struct WebView: UIViewRepresentable {
    let model: WebModel
    func makeUIView(context: Context) -> WKWebView { model.webView }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
