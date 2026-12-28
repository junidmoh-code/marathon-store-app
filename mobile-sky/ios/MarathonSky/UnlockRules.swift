import Foundation

/// The rules of the Face ID lock, and nothing else: no screen, no clock and no Face ID in here, so they can be tested as they
/// are. The same rules are in android/.../UnlockRules.java; mobile-sky/scripts/test-unlock.sh tests both with the same cases.
///
/// It is a lock on top of the app's own sign-in. One line is kept on the phone: which account answered, yes or no, and the
/// phone's own mark for "the set of faces is still the same". No password, PIN or token.
final class UnlockRules {
    struct Choice: Codable, Equatable { var uid: String; var on: Bool; var faces: Data? }
    enum Do: Equatable { case save, prove, open, signOut, startOver, offer }
    private enum Who: Equatable { case notYet, nobody, account(String) }

    /// A call, a message or a price check elsewhere is mostly shorter than this; a phone left on a counter is longer.
    static let away: Double = 5 * 60

    private(set) var saved: Choice?
    private(set) var shut: Bool                 // the lock is down
    private(set) var leaving = false            // refused: on the way to the normal sign-in
    private var who = Who.notYet                // what the page last said
    private var freshPage = false               // a new page has started since the lock came down or refused
    private var leftAt: Double?

    /// A new start of the app is always locked when the lock is on.
    init(saved: Choice?) { self.saved = saved; shut = saved?.on == true }

    var user: String? { if case .account(let uid) = who { return uid } else { return nil } }
    var isOn: Bool { saved?.on == true && user == saved?.uid }
    /// The picture in the app switcher is covered whenever there is something behind the lock.
    var hidesPicture: Bool { shut || (saved?.on == true && who != .nobody) }

    func left(at now: Double) { if leftAt == nil { leftAt = now } }

    func cameBack(at now: Double, limit: Double = UnlockRules.away) -> [Do] {
        defer { leftAt = nil }
        if !shut, hidesPicture, let leftAt, now - leftAt >= limit { shut = true; freshPage = false }
        return shut && !leaving ? [.prove] : []
    }

    /// The phone itself said yes. The page has no way to say this.
    func phoneSaidYes() -> [Do] {
        guard shut, !leaving else { return [] }
        if let user, user != saved?.uid { return refuse() }
        shut = false
        return [.open]
    }

    /// Failed or cancelled: the normal sign-in, never the open app.
    func phoneSaidNo() -> [Do] { shut && !leaving ? refuse() : [] }

    /// A face or finger was added, or all were removed: the old yes no longer counts. Sign in once, then the app asks again.
    func facesChanged() -> [Do] {
        guard shut, !leaving else { return [] }
        saved = nil
        return [.save] + refuse()
    }

    private func refuse() -> [Do] { leaving = true; freshPage = false; return [.signOut] }

    /// The sign-out has not answered: start the page again, still locked, and ask again.
    func signOutIsSlow() -> [Do] { leaving ? [.startOver] : [] }

    func pageStarted() { freshPage = true }

    func pageSaid(_ uid: String?) -> [Do] {
        let before = who
        who = uid.map(Who.account) ?? .nobody
        if shut {
            guard let uid else {
                // Nobody is signed in. Only a page that started under the lock is believed; an older one is started again first.
                guard freshPage else { leaving = true; return [.startOver] }
                shut = false; leaving = false
                return [.open]
            }
            return leaving || uid != saved?.uid ? refuse() : []
        }
        guard let uid else {
            // Signed out in the open app: a yes is forgotten. A no is kept, so the same person is not asked at every sign-in.
            if case .account(let old) = before, saved?.on == true, saved?.uid == old { saved = nil; return [.save] }
            return []
        }
        if let s = saved, s.uid != uid {
            if s.on, before == .notYet { shut = true; return refuse() } // unlocked for one account, another one is there
            saved = nil
            return [.save, .offer]
        }
        return saved == nil ? [.offer] : []
    }

    /// The answer to the offer, or the switch in Settings. Turning it on or off comes here only after the phone said yes.
    func choose(_ on: Bool, for uid: String, faces: Data? = nil) -> [Do] {
        guard !shut, user == uid else { return [] }
        saved = Choice(uid: uid, on: on, faces: on ? faces : nil)
        return [.save]
    }
}
