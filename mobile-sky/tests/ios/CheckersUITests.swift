import notify
import XCTest

/// The stores' checkers' sign-in in the real iPhone shell on a simulator. Needs the made-up-data build as the app (signed out at the
/// start, SKY_CHECKERS from door.mjs with this test's own made-up name and PIN) with the checkers' page in it, so the live system is not in the build at all. Pictures go to $OUT.
final class CheckersUITests: XCTestCase {
    let app = XCUIApplication()
    override func setUp() { continueAfterFailure = false }
    func shot(_ name: String) {
        guard let out = ProcessInfo.processInfo.environment["OUT"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/sim-\(name).png"))
    }
    func text(_ s: String) -> XCUIElement { app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", s)).firstMatch }
    var button: XCUIElement { app.webViews.buttons["Sign in"] }
    func signIn(_ pin: String) {
        XCTAssert(button.waitForExistence(timeout: 30))
        let name = app.webViews.textFields.firstMatch, code = app.webViews.secureTextFields.firstMatch
        if (name.value as? String) != "trial_door" { name.tap(); app.typeText("trial_door") }
        code.tap(); app.typeText(pin); button.tap()
    }
    var line: XCUIElement { text("Made-up data for app review") }

    func testCheckers() {
        var t: Int32 = 0                                          // the phone has Face ID, so the lock could offer itself
        notify_register_check("com.apple.BiometricKit.enrollmentChanged", &t); notify_set_state(t, 1); notify_post("com.apple.BiometricKit.enrollmentChanged")
        app.launch(); signIn("0000")
        XCTAssert(text("Wrong username or PIN").waitForExistence(timeout: 10)); XCTAssertFalse(line.exists); shot("wrong-pin")
        app.terminate(); app.launch()                             // empty fields: deleting the dots by keyboard did not clear them
        signIn("4826")
        XCTAssert(line.waitForExistence(timeout: 20)); sleep(3); shot("home")
        XCTAssertFalse(app.alerts.firstMatch.exists, "the Face ID lock must not offer itself: nobody real is signed in")
        let settings = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'settings' OR label CONTAINS[c] 'account'")).firstMatch
        XCTAssert(settings.waitForExistence(timeout: 10)); settings.tap(); sleep(2)
        let face = app.webViews.switches["Unlock with Face ID"]
        XCTAssert(face.waitForExistence(timeout: 10)); app.swipeUp(); sleep(1); shot("settings"); face.tap()
        XCTAssert(text("works with a staff account only").waitForExistence(timeout: 5)); shot("face-id-note")
        // Closed and started again: the normal sign-in, and no lock in front of it.
        app.terminate(); app.launch()
        XCTAssert(button.waitForExistence(timeout: 30)); XCTAssertFalse(line.exists); XCTAssertFalse(app.buttons["Sign in with PIN"].exists); shot("after-restart")
        // In again, and out by Sign out: the normal sign-in; a swipe back does not bring the made-up shop up again.
        signIn("4826"); XCTAssert(line.waitForExistence(timeout: 20)); XCTAssert(settings.waitForExistence(timeout: 10)); settings.tap(); sleep(1)
        let out = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign out'")).firstMatch
        XCTAssert(out.waitForExistence(timeout: 10)); app.swipeUp(); sleep(1); out.tap()
        XCTAssert(button.waitForExistence(timeout: 20)); XCTAssertFalse(line.exists)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5))); sleep(3)
        XCTAssertFalse(line.exists); XCTAssert(button.exists); shot("after-sign-out")
    }
}
