import LocalAuthentication
import UIKit
import WebKit

/// Face ID or Touch ID on opening the app. The rules are in UnlockRules; this is the screen, the clock and the phone's own check.
/// The lock is a window of its own above everything the app shows, its dialogs and sheets too. The page loads behind it.
/// The page can say who is signed in and ask to turn the lock on or off. One message can lift the lock:
/// "nobody is signed in", from a page that has just started, because the sign-in screen must show without a question. A page that
/// was open before is not believed: it is started again first.
final class Unlock: NSObject, WKScriptMessageHandler {
    static let shared = Unlock()                                   // as long as the app runs, whatever happens to its window

    private let rules: UnlockRules
    private weak var page: WebViewController?
    private var window: UIWindow?
    private let screen = LockScreen()
    private var asking = false                                     // the phone's own Face ID sheet is up
    private var context: LAContext?
    private var offering = false
    private var slow: DispatchWorkItem?

    private static let file = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("unlock.json")

    private override init() {
        var saved: UnlockRules.Choice?
        if FileManager.default.fileExists(atPath: Self.file.path) {
            // A choice that cannot be read counts as a lock that nothing opens: the normal sign-in.
            saved = (try? JSONDecoder().decode(UnlockRules.Choice.self, from: Data(contentsOf: Self.file))) ?? .init(uid: "", on: true, faces: nil)
        }
        rules = UnlockRules(saved: saved)
        super.init()
        screen.tryAgain = { [weak self] in self?.prove() }
        screen.signIn = { [weak self] in self.map { $0.run($0.rules.phoneSaidNo()) } }
    }

    func attach(_ scene: UIWindowScene, page: WebViewController) {
        self.page = page
        let w = UIWindow(windowScene: scene)
        w.windowLevel = .alert + 1
        w.rootViewController = screen
        window = w
        show()
    }

    // MARK: leaving and coming back

    private static func now() -> Double { Double(clock_gettime_nsec_np(CLOCK_MONOTONIC)) / 1e9 } // runs on while the phone sleeps; the phone's clock cannot move it
    func inactive() { if !asking { show(picture: true) } }
    func background() { rules.left(at: Self.now()); show(picture: true) }
    func foreground() { _ = rules.cameBack(at: Self.now()); show() }
    func active() { show(); if rules.shut && !rules.leaving { prove() } }

    /// Covered while locked, and while the app is not in front, so the app switcher's picture shows nothing.
    private func show(picture: Bool = false) {
        let cover = rules.shut || (picture && rules.hidesPicture)
        screen.cover(cover, busy: rules.leaving, buttons: rules.shut && !rules.leaving && !asking, name: Self.name())
        if rules.shut { page?.view.endEditing(true) }
        page?.view.accessibilityElementsHidden = cover             // VoiceOver reads other windows too
        window?.isHidden = !cover && !offering
    }

    // MARK: the phone's own check

    /// "Face ID" or "Touch ID": only what this phone has, has set up, and allows this app to use. Otherwise nothing.
    private static func name(_ context: LAContext = LAContext()) -> String? {
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return nil }
        switch context.biometryType {
        case .faceID: return "Face ID"
        case .touchID: return "Touch ID"
        default: return nil
        }
    }

    private enum Answer { case yes(Data?), no, changed, undecided }

    private func ask(_ reason: String, cancel: String, _ done: @escaping (Answer) -> Void) {
        guard !asking else { return }
        let context = LAContext()
        context.localizedCancelTitle = cancel
        context.localizedFallbackTitle = ""                        // no phone passcode in place of the face or finger
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else {
            return done(error?.code == LAError.biometryLockout.rawValue ? .no : .changed) // too many tries, or no longer set up
        }
        if rules.shut, context.evaluatedPolicyDomainState != rules.saved?.faces { return done(.changed) }
        asking = true
        self.context = context
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { ok, error in
            DispatchQueue.main.async {
                self.asking = false
                switch (error as? LAError)?.code {
                case nil where ok: done(.yes(context.evaluatedPolicyDomainState))
                case .systemCancel, .appCancel, .notInteractive: done(.undecided) // a call came in, or the app was left: nobody refused
                default: done(.no)
                }
            }
        }
    }

    private func prove() {
        ask("Unlock Marathon Sky", cancel: "Sign in with PIN") { [self] answer in
            switch answer {
            case .yes(let faces): run(faces == rules.saved?.faces ? rules.phoneSaidYes() : rules.facesChanged())
            case .no: run(rules.phoneSaidNo())
            case .changed: run(rules.facesChanged())
            case .undecided: break
            }
            show()
        }
        show()
    }

    // MARK: doing what the rules say

    private func run(_ steps: [UnlockRules.Do]) {
        for step in steps {
            switch step {
            case .save: save()
            case .prove: prove()
            case .open: slow?.cancel(); if asking { context?.invalidate() } // nobody is signed in: nothing to ask for
            case .signOut: page?.dropDialog(); tell(signOut: true); waitForSignOut(8)
            case .startOver: page?.startOver(); waitForSignOut(20)
            case .offer: offer()
            }
        }
        show()
    }

    private func waitForSignOut(_ seconds: Double) {
        slow?.cancel()
        let work = DispatchWorkItem { [weak self] in self.map { $0.run($0.rules.signOutIsSlow()) } }
        slow = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    private func save() {
        guard let saved = rules.saved else { try? FileManager.default.removeItem(at: Self.file); return }
        try? FileManager.default.createDirectory(at: Self.file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(saved).write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func offer() {
        guard !offering, let uid = rules.user, let name = Self.name() else { return }
        offering = true
        show()
        let alert = UIAlertController(title: "Use \(name) next time?", message: "The app then asks for \(name) when you open it. You can turn this off in Settings.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Not now", style: .cancel) { [self] _ in answered(false, uid, nil) })
        let yes = UIAlertAction(title: "Use \(name)", style: .default) { [self] _ in
            ask("Turn on \(name) for Marathon Sky", cancel: "Cancel") { answer in
                if case .yes(let faces) = answer { self.answered(true, uid, faces) } else { self.answered(false, uid, nil) }
            }
        }
        alert.addAction(yes)
        alert.preferredAction = yes
        screen.present(alert, animated: true)
    }

    private func answered(_ on: Bool, _ uid: String, _ faces: Data?) {
        offering = false
        run(rules.choose(on, for: uid, faces: faces))
        tell()
    }

    // MARK: the page

    func pageStarted() { rules.pageStarted() }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        let from = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, from.protocol == AppFiles.scheme, from.host == AppFiles.home.host, page?.isShowing(message.webView) == true,
              let text = message.body as? String, let said = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
        if said.keys.contains("user") {
            let uid = said["user"] as? String
            guard uid != nil || said["user"] is NSNull else { return }
            run(rules.pageSaid(uid))
            tell()
        } else if let on = said["on"] as? Bool, let uid = rules.user, let name = Self.name(), !rules.shut, on != rules.isOn {
            ask(on ? "Turn on \(name) for Marathon Sky" : "Turn off \(name) for Marathon Sky", cancel: "Cancel") { [self] answer in
                if case .yes(let faces) = answer { run(rules.choose(on, for: uid, faces: faces)) }
                tell()
            }
        }
    }

    /// What the page may show in Settings, and the request to sign out.
    private func tell(signOut: Bool = false) {
        let state: [String: Any] = ["name": Self.name() ?? "", "on": rules.isOn, "signOut": signOut]
        guard let json = try? JSONSerialization.data(withJSONObject: state) else { return }
        page?.run("window.skyLockTell && skyLockTell(\(String(decoding: json, as: UTF8.self)))")
    }
}

/// The opening screen again, with two buttons when the phone's own sheet is not up.
private final class LockScreen: UIViewController {
    var tryAgain: () -> Void = {}
    var signIn: () -> Void = {}
    private let cover = UIView()
    private let wheel = UIActivityIndicatorView(style: .medium)
    private lazy var again = UIButton(configuration: .borderedProminent(), primaryAction: UIAction { [weak self] _ in self?.tryAgain() })
    private lazy var pin = UIButton(configuration: .plain(), primaryAction: UIAction(title: "Sign in with PIN") { [weak self] _ in self?.signIn() })

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        cover.backgroundColor = UIColor(named: "LaunchBackground") ?? .black
        let mark = UIImageView(image: UIImage(named: "Mark"))
        let row = UIStackView(arrangedSubviews: [wheel, again, pin])
        row.axis = .vertical
        row.spacing = 12
        wheel.color = .white
        again.configuration?.buttonSize = .large
        again.configuration?.baseBackgroundColor = .white
        again.configuration?.baseForegroundColor = .black
        pin.configuration?.buttonSize = .large
        pin.configuration?.baseForegroundColor = .white
        for v in [cover, mark, row] { v.translatesAutoresizingMaskIntoConstraints = false }
        view.addSubview(cover); cover.addSubview(mark); cover.addSubview(row)
        NSLayoutConstraint.activate([cover.topAnchor.constraint(equalTo: view.topAnchor), cover.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                                     cover.leadingAnchor.constraint(equalTo: view.leadingAnchor), cover.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                                     mark.centerXAnchor.constraint(equalTo: cover.centerXAnchor), mark.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
                                     row.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
                                     row.bottomAnchor.constraint(equalTo: cover.safeAreaLayoutGuide.bottomAnchor, constant: -32)])
    }

    func cover(_ on: Bool, busy: Bool, buttons: Bool, name: String?) {
        loadViewIfNeeded()
        cover.isHidden = !on
        again.isHidden = !buttons || name == nil
        again.configuration?.title = "Unlock with \(name ?? "")"
        pin.isHidden = !buttons
        busy ? wheel.startAnimating() : wheel.stopAnimating()
    }
}
