import notify
import XCTest

/// Taps through the Face ID lock on a simulator. Needs a made-up-data build in mobile-sky/web whose stand-in sign-in is kept
/// across restarts, starts signed out, and knows "thandi" and "sipho" with any PIN. Pictures go to the folder in $OUT.
/// The simulator's Face ID is a switch, not a face: this proves what the app does with the phone's answer, not the answer.
final class UnlockUITests: XCTestCase {
    let app = XCUIApplication()
    let phone = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    static var shots = Int(ProcessInfo.processInfo.environment["FROM"] ?? "") ?? 0

    override func setUp() { continueAfterFailure = false }

    func shot(_ name: String) {
        Self.shots += 1
        guard let out = ProcessInfo.processInfo.environment["OUT"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(String(format: "%02d", Self.shots))-\(name).png"))
    }
    func enrolled(_ on: Bool) {
        var t: Int32 = 0
        notify_register_check("com.apple.BiometricKit.enrollmentChanged", &t)
        notify_set_state(t, on ? 1 : 0)
        notify_post("com.apple.BiometricKit.enrollmentChanged")
        sleep(1)
    }
    func face(_ right: Bool) { notify_post("com.apple.BiometricKit_Sim.pearl.\(right ? "match" : "nomatch")") }

    var signIn: XCUIElement { app.webViews.buttons["Sign in"] }
    var lockButton: XCUIElement { app.buttons["Sign in with PIN"] }
    var offer: XCUIElement { app.alerts["Use Face ID next time?"] }
    var settings: XCUIElement { app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'settings' OR label CONTAINS[c] 'account'")).firstMatch }

    func signIn(_ who: String) {
        XCTAssert(signIn.waitForExistence(timeout: 30))
        app.webViews.textFields.firstMatch.tap(); app.typeText(who)
        app.webViews.secureTextFields.firstMatch.tap(); app.typeText("1234")
        signIn.tap()
    }
    func open(_ seconds: Double = 20) { XCTAssert(settings.waitForExistence(timeout: seconds)) }

    /// First sign-in, the offer, a new start that asks, the app switcher, a short time away.
    func test1OfferAndUnlock() {
        enrolled(true)
        app.launch()
        XCTAssert(signIn.waitForExistence(timeout: 30)); shot("first-start")
        XCTAssertFalse(offer.exists)
        signIn("thandi")
        XCTAssert(offer.waitForExistence(timeout: 15)); shot("offer")
        offer.buttons["Use Face ID"].tap(); sleep(1); shot("turning-on")
        let allow = phone.alerts.buttons.element(boundBy: 1)       // iOS asks the person once, with our Face ID words
        if allow.waitForExistence(timeout: 5) { shot("ios-permission"); allow.tap() }
        sleep(2); face(true); sleep(2)
        XCTAssertFalse(offer.exists); open(); shot("home-after-yes")

        app.terminate(); app.launch(); sleep(3); shot("new-start-locked")
        XCTAssertFalse(settings.exists && settings.isHittable, "the app must not be reachable behind the lock")
        let t = Date(); face(true)
        open(); print("OPEN AFTER FACE", Date().timeIntervalSince(t)); sleep(1); shot("unlocked")
        XCTAssert(settings.isHittable)

        XCUIDevice.shared.press(.home); sleep(2)
        let low = phone.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.995))
        low.press(forDuration: 0.1, thenDragTo: phone.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.55)), withVelocity: .slow, thenHoldForDuration: 1)
        sleep(1); shot("app-switcher")
        app.activate(); sleep(2); shot("back-after-seconds")
        XCTAssert(settings.isHittable, "a moment away must not ask")
    }

    /// The lock, for the eye. Run it once by day and once after "xcrun simctl ui <phone> appearance dark", with $LOOK as the name.
    func test5LockPicture() {
        let look = ProcessInfo.processInfo.environment["LOOK"] ?? "day"
        enrolled(true); app.launch(); sleep(3); face(true)         // the lock may be on already
        if signIn.waitForExistence(timeout: 8) { signIn("thandi") }
        if offer.waitForExistence(timeout: 8) { offer.buttons["Use Face ID"].tap(); sleep(2); face(true); sleep(2) }
        open(); settings.tap()                                     // the test before this one may have ended on "Not now"
        let sw = app.webViews.switches["Unlock with Face ID"]
        XCTAssert(sw.waitForExistence(timeout: 10)); app.swipeUp(); sleep(1)
        if sw.value as? String != "1" { sw.tap(); sleep(2); face(true); sleep(2) }
        XCTAssertEqual(sw.value as? String, "1")
        app.terminate(); app.launch(); sleep(3); shot("lock-\(look)")
        XCTAssertFalse(settings.exists && settings.isHittable)
        face(true); open(); sleep(1); shot("home-\(look)")
    }

    /// A wrong face and a cancel end at the normal sign-in; the same person is not asked again; the lock is still on.
    func test2CancelIsTheNormalSignIn() {
        app.launch(); sleep(3)
        face(false); sleep(2); shot("wrong-face")
        for _ in 0..<4 where !signIn.isHittable {
            let again = phone.buttons["Try Face ID Again"].firstMatch, cancel = phone.buttons["Sign in with PIN"].firstMatch
            if cancel.exists { cancel.tap() } else if again.exists { again.tap(); sleep(1); face(false) }
            sleep(2)
        }
        XCTAssert(signIn.waitForExistence(timeout: 30)); sleep(1); shot("sign-in-after-cancel")
        XCTAssert(signIn.exists); XCTAssertFalse(settings.exists)
        signIn("thandi"); open(); sleep(2)
        XCTAssertFalse(offer.exists, "the same person is not asked twice"); shot("same-person-back")
        app.terminate(); app.launch(); sleep(3)
        XCTAssertFalse(settings.exists && settings.isHittable)
        XCUIDevice.shared.press(.home); sleep(2); app.activate(); sleep(3) // left while the phone was asking: nobody refused
        XCTAssertFalse(signIn.exists, "not signed out"); XCTAssertFalse(settings.exists && settings.isHittable); shot("left-while-asking")
        let top = phone.coordinate(withNormalizedOffset: .init(dx: 0.3, dy: 0.0)), low = phone.coordinate(withNormalizedOffset: .init(dx: 0.3, dy: 0.99))
        top.press(forDuration: 0.1, thenDragTo: phone.coordinate(withNormalizedOffset: .init(dx: 0.3, dy: 0.8))); sleep(2); shot("notification-centre")
        low.press(forDuration: 0.1, thenDragTo: phone.coordinate(withNormalizedOffset: .init(dx: 0.3, dy: 0.2))); sleep(1); app.activate(); sleep(3)
        shot("after-notification-centre")
        XCTAssertFalse(signIn.exists, "not signed out"); XCTAssertFalse(settings.exists && settings.isHittable)
        if app.buttons["Unlock with Face ID"].isHittable { print("BUTTONS AFTER NOTIFICATION CENTRE"); app.buttons["Unlock with Face ID"].tap(); sleep(2) }
        face(true); open()
    }

    /// The switch in Settings, sign-out, another person.
    func test3SwitchAndAnotherPerson() {
        app.launch(); sleep(3); face(true); open(); sleep(1)
        settings.tap()
        let sw = app.webViews.switches["Unlock with Face ID"]
        XCTAssert(sw.waitForExistence(timeout: 10)); app.swipeUp(); sleep(1); shot("settings-switch")
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign out'")).firstMatch.tap()
        signIn("sipho")
        XCTAssert(offer.waitForExistence(timeout: 15), "another person gets their own question"); shot("other-person-offer")
        offer.buttons["Not now"].tap(); open()
        app.terminate(); app.launch(); open(); sleep(2)
        XCTAssertFalse(lockButton.exists); XCTAssertFalse(offer.exists, "a no is kept"); shot("not-now-kept")
    }

    /// 5 minutes away asks again, with a page dialog and all; a phone with no face set up gets no offer.
    func test4LongAwayAndNoFace() {
        app.launch(); open(); settings.tap()
        let sw = app.webViews.switches["Unlock with Face ID"]
        XCTAssert(sw.waitForExistence(timeout: 10)); app.swipeUp(); sleep(1); sw.tap(); sleep(2); face(true); sleep(2)
        XCTAssertEqual(sw.value as? String, "1"); shot("switched-on-again")
        XCUIDevice.shared.press(.home); sleep(305)
        app.activate(); sleep(3); shot("after-5-minutes")
        XCTAssertFalse(sw.exists && sw.isHittable, "locked again")
        face(true); sleep(2); shot("after-5-minutes-open"); XCTAssert(sw.isHittable, "the same screen, where it was left")
        enrolled(false)
        app.terminate(); app.launch()
        signIn("thandi"); open(); sleep(3)                         // no face on the phone any more: the normal sign-in, and no offer
        XCTAssertFalse(app.alerts.firstMatch.exists); shot("no-face-no-offer")
    }
}
