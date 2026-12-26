import UIKit
import WebKit

/// The whole app: one web view on the files inside this app, and a cover while it starts. It opens with no signal; the
/// page itself says when the shop data cannot be reached. Anything that is not this app (the POS included) opens in Safari.
final class WebViewController: UIViewController {
    static let home = AppFiles.home

    private lazy var webView = makeWebView()

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()                       // sign-in and device id survive a restart
        config.allowsInlineMediaPlayback = true                    // the barcode scanner is a <video> in the page
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(AppFiles(), forURLScheme: AppFiles.scheme)
        config.userContentController.addUserScript(Self.tellSkin)
        config.userContentController.add(SkinListener { [weak self] in self?.night = $0 }, name: "skin")
        config.userContentController.add(Unlock.shared, name: "skyLock")
        config.applicationNameForUserAgent = "MarathonSkyApp/1.0" // no "Safari" here: the page would offer "Add to Home Screen"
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
    }

    private let cover = UIView()
    /// The page's skin decides the colour of the clock and battery at the top.
    private var night = false { didSet { if night != oldValue { setNeedsStatusBarAppearanceUpdate() } } }
    private static let tellSkin = WKUserScript(source: """
        (() => { const say = () => webkit.messageHandlers.skin.postMessage(document.documentElement.dataset.theme === "night");
        new MutationObserver(say).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); say(); })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    private var crashReloads: [Date] = []

    override var preferredStatusBarStyle: UIStatusBarStyle { night ? .lightContent : .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "LaunchBackground") ?? .black
        fill(webView)

        cover.backgroundColor = UIColor(named: "LaunchBackground") ?? .black
        let mark = UIImageView(image: UIImage(named: "Mark"))
        mark.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(mark)
        NSLayoutConstraint.activate([mark.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
                                     mark.centerYAnchor.constraint(equalTo: cover.centerYAnchor)])
        fill(cover)

        load(Self.home)
    }

    // What the lock needs (Unlock.swift).
    func isShowing(_ v: WKWebView?) -> Bool { v === webView }
    func run(_ js: String) { webView.evaluateJavaScript(js) }
    /// A new page with no way back into the old one. The sign-in and everything else kept on the phone stays.
    func startOver() {
        dropDialog()
        webView.stopLoading()
        webView.removeFromSuperview()
        webView = makeWebView()
        fill(webView)
        cover.alpha = 1
        view.bringSubviewToFront(cover)
        load(Self.home)
    }
    /// A page waiting in its own dialog can do nothing else, sign out included: answer it as cancelled.
    func dropDialog() {
        let answer = unanswered
        unanswered = nil
        dismiss(animated: false)
        answer?()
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

    private func isStoreApp(_ url: URL) -> Bool {
        url.scheme == Self.home.scheme && url.host == Self.home.host
    }

    private func openOutside(_ url: URL) {
        guard ["https", "http", "mailto", "tel", "sms", "whatsapp"].contains(url.scheme ?? "") else { return }
        UIApplication.shared.open(url)
    }

    private var unanswered: (() -> Void)?
    /// The page's own dialogs. If another one is already up the page still gets an answer: without it WebKit stops the app.
    private func ask(_ message: String, cancel: (() -> Void)?, field: String? = nil, ok: @escaping (String?) -> Void) {
        guard presentedViewController == nil, view.window != nil else { cancel?() ?? ok(nil); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        if let field { alert.addTextField { $0.text = field } }
        if let cancel { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { [weak self] _ in self?.unanswered = nil; cancel() }) }
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self, weak alert] _ in self?.unanswered = nil; ok(alert?.textFields?.first?.text) })
        unanswered = { cancel?() ?? ok(nil) }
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
        openOutside(url)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { if isShowing(webView) { Unlock.shared.pageStarted() } }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        UIView.animate(withDuration: 0.25) { self.cover.alpha = 0 }
        #if DEBUG
        webView.evaluateJavaScript("""
            JSON.stringify({secure: isSecureContext, camera: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), storage: !!window.localStorage, \
            files: !!window.indexedDB, crypto: !!(crypto && crypto.subtle), skin: document.documentElement.dataset.theme || "day", text: document.body.innerText.length})
            """) { value, error in print("PROBE", value ?? error?.localizedDescription ?? "nothing") }
        #endif
    }


    /// iOS closes the page's process when memory is short. Without this the screen stays black.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        crashReloads = crashReloads.filter { $0.timeIntervalSinceNow > -60 } + [Date()]
        if crashReloads.count > 3 {
            load(Self.home)                                        // the screen itself keeps failing: start again from Home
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
        decisionHandler(origin.`protocol` == AppFiles.scheme && type != .microphone ? .grant : .deny)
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

/// Kept apart so the web view does not hold the screen that holds it.
private final class SkinListener: NSObject, WKScriptMessageHandler {
    private let tell: (Bool) -> Void
    init(_ tell: @escaping (Bool) -> Void) { self.tell = tell }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) { tell(message.body as? Bool ?? false) }
}
