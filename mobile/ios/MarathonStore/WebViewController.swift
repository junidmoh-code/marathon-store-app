import Network
import UIKit
import WebKit

/// The whole app: one web view on the live store app, a cover while it starts, and an offline screen.
/// It adds no features of its own. Anything that is not the store app (the POS included) opens in Safari.
final class WebViewController: UIViewController {
    static let home = URL(string: "https://marathon-club.web.app/")!

    private lazy var webView: WKWebView = {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()                       // sign-in and device id survive a restart
        config.allowsInlineMediaPlayback = true                    // the barcode scanner is a <video> in the page
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "MarathonStoreApp/1.0" // no "Safari" here: the page would offer "Add to Home Screen"
        // Zoom is left to the page: it locks itself at 1x and opens zoom only on the Warehouse product pictures.
        let v = WKWebView(frame: .zero, configuration: config)
        v.navigationDelegate = self
        v.uiDelegate = self
        v.isOpaque = false
        v.backgroundColor = .black
        v.underPageBackgroundColor = .black
        v.scrollView.backgroundColor = .black
        v.scrollView.contentInsetAdjustmentBehavior = .never       // the page places itself with env(safe-area-inset-*)
        v.allowsBackForwardNavigationGestures = true
        return v
    }()

    private let cover = UIView()
    private let offline = OfflineView()
    private let network = NWPathMonitor()
    private var failedURL: URL?
    private var crashReloads: [Date] = []

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        fill(webView)

        cover.backgroundColor = .black
        let mark = UIImageView(image: UIImage(named: "Mark"))
        mark.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(mark)
        NSLayoutConstraint.activate([mark.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
                                     mark.centerYAnchor.constraint(equalTo: cover.centerYAnchor)])
        fill(cover)

        offline.isHidden = true
        offline.onRetry = { [weak self] in self?.retry() }
        fill(offline)

        // Back on the network while the offline screen is up: try again without a tap.
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            DispatchQueue.main.async { if self?.offline.isHidden == false { self?.retry() } }
        }
        network.start(queue: .global(qos: .utility))
        load(Self.home)
    }

    private func fill(_ v: UIView) {
        v.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(v)
        NSLayoutConstraint.activate([v.topAnchor.constraint(equalTo: view.topAnchor),
                                     v.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                                     v.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                                     v.trailingAnchor.constraint(equalTo: view.trailingAnchor)])
    }

    private func load(_ url: URL) {
        webView.load(URLRequest(url: url, timeoutInterval: 30))
    }

    private func retry() {
        offline.busy = true
        load(failedURL ?? Self.home)
    }

    private func showOffline(_ error: Error) {
        let e = error as NSError
        // A cancelled load (a newer one replaced it) and a link handed to Safari are not failures.
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
        failedURL = (e.userInfo[NSURLErrorFailingURLErrorKey] as? URL).flatMap { isStoreApp($0) ? $0 : nil } ?? Self.home
        offline.busy = false
        offline.isHidden = false
    }

    private func isStoreApp(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == Self.home.host
    }

    private func openOutside(_ url: URL) {
        guard ["https", "http", "mailto", "tel", "sms", "whatsapp"].contains(url.scheme ?? "") else { return }
        UIApplication.shared.open(url)
    }

    /// The page's own dialogs. If another one is already up the page still gets an answer: without it WebKit stops the app.
    private func ask(_ message: String, cancel: (() -> Void)?, field: String? = nil, ok: @escaping (String?) -> Void) {
        guard presentedViewController == nil, view.window != nil else { cancel?() ?? ok(nil); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        if let field { alert.addTextField { $0.text = field } }
        if let cancel { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in cancel() }) }
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in ok(alert?.textFields?.first?.text) })
        present(alert, animated: true)
    }
}

extension WebViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        // Frames inside the page (the sign-in helper, the print slip) are the page's own business.
        if let frame = action.targetFrame, !frame.isMainFrame { return decisionHandler(.allow) }
        if action.targetFrame == nil { return decisionHandler(.allow) } // a new window: createWebViewWith decides
        if isStoreApp(url) || url.scheme == "about" { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        offline.busy = false                                       // a retry that leads outside must not leave Try again stuck
        openOutside(url)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        failedURL = nil
        offline.busy = false
        offline.isHidden = true
        UIView.animate(withDuration: 0.25) { self.cover.alpha = 0 }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showOffline(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showOffline(error) }

    /// iOS closes the page's process when memory is short. Without this the screen stays black.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        crashReloads = crashReloads.filter { $0.timeIntervalSinceNow > -60 } + [Date()]
        if crashReloads.count > 3 {
            failedURL = webView.url
            offline.busy = false
            offline.isHidden = false
        } else if webView.url != nil {
            webView.reload()                                       // same address, same screen
        } else {
            load(Self.home)
        }
    }
}

extension WebViewController: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if isStoreApp(url) {
            load(url)
        } else if !url.path.hasPrefix("/__/auth/") {               // Google sign-in cannot finish in another browser
            openOutside(url)
        }
        return nil
    }

    /// The camera for the store app only. iOS still asks the person the first time.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == Self.home.host && type == .camera ? .grant : .deny)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        ask(message, cancel: nil) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        ask(message, cancel: { completionHandler(false) }) { _ in completionHandler(true) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        ask(prompt, cancel: { completionHandler(nil) }, field: defaultText ?? "") { completionHandler($0 ?? "") }
    }
}
