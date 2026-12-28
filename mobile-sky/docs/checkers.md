# For the people who check the app: text to paste (draft, nothing entered anywhere)

26 December 2026. One text for each store. **Not sent to anyone.** Junid pastes it, or says yes to it, when the app is submitted.
The name and PIN open only made-up data inside the phone app (`../checkers/README.md`). Do not put them in emails.

**Name and PIN: see the private file on Junid's Mac.** The text below with both filled in, ready to paste, is there too. This repo is
public, so they are never written here; `[NAME]` and `[PIN]` stand in their place.

## Apple: App Store Connect > the version > App Review Information

**Sign-in required:** yes. **User name:** `[NAME]`. **Password:** `[PIN]`. **Contact:** email junidmoh@gmail.com; NEEDS JUNID: the name and phone number Apple may call.

**Notes** (paste; the limit is 4,000 bytes):

```
Marathon Sky is the staff app of the Marathon Club shoe and clothing shops in South Africa. It is for our own staff only.
This app is intended for unlisted distribution.

HOW TO SIGN IN
Username: [NAME]    PIN: [PIN]
This opens the full app on sample data that is stored inside the app. We use sample data because the live app shows our
customers' names and phone numbers and our staff's work, and an action in it changes real stock. We ask you to approve this
built-in demo mode under guideline 2.1(a). It has the same screens and buttons as the live app, for an account that may open
everything. A line at the top says "Made-up data for app review". Nothing you do there reaches our shops, so please press anything.
It needs no internet connection, no code by message, and it does not expire. To leave it: Settings, Sign out.
If the app is closed and opened again, sign in again with the same name and PIN.
A real staff account is made by a manager. Nobody can create an account in this version.

WHAT TO LOOK AT
1. Store Assistant: find a shoe, choose a size, add a customer and place an order.
2. Warehouse: the orders for a hub. Mark one as ready or out of stock.
3. Display Check: which shoes should stand on the shelf.
4. New Arrivals: products and their photos.
5. Admin: stock, counts, refills, prices, labels, returns, users and settings.
6. Settings (your account, top right): day and night look, privacy policy, sign out.

WHAT NEEDS A REAL DEVICE
Camera: used to scan barcodes and to take product photos. iOS asks the first time. In the sample data a scanned code finds a
product only if it is one of the sample products; photos you take stay in the app's memory and are gone when you close it.
Face ID or Touch ID: an extra lock that a staff member can turn on after signing in with a staff account. It unlocks the app on
that phone and does not replace the sign-in. The switch is in Settings. It stays off in the sample data, because no real account
is signed in there. The app only learns yes or no from iOS.
Label printers: labels are printed from a computer or from Chrome on Android. Printing does not work in the iPhone app.
Messages to customers, card machines and the online shop are answered with sample answers.
```

## Google: Play Console > App content > App access

Choose "All or some functionality is restricted", then add one set of instructions.

- **Name:** Staff sign-in, sample data
- **Username:** `[NAME]`
- **Password:** `[PIN]`
- **Any other instructions** (paste):

```
Staff-only app of the Marathon Club shops. Type the username and the 4-digit PIN on the first screen and press Sign in.
It opens the full app on sample data stored inside the app. A line at the top says "Made-up data for app review".
The sign-in works everywhere, as often as you like, without internet, without any code by message, and does not expire.
Nothing you press reaches our shops. To leave: Settings, Sign out. If the app is closed and opened again, sign in again with the same name and PIN. Staff accounts are made by a manager, not in the app by the user.

Look at: Store Assistant (place an order), Warehouse (mark an order ready), Display Check, New Arrivals, Admin (stock, refills,
labels, returns, users) and Settings (day and night look, privacy policy, sign out).

Real device: the camera scans barcodes and takes product photos; Android asks the first time. A code finds a product only if it is
one of the sample products. Fingerprint or face unlock is an extra lock for a real staff account; its switch in Settings stays off
in the sample data. Label printing works in Chrome on Android, not in this app.
```

## How a checker can see Face ID or the fingerprint working

Not with this sign-in: the lock belongs to a real staff account, and checkers get none. The switch is there to see, and pressing it says
why it is off. If a store asks to see it work, send a short screen recording of a phone with a staff account and no customer on the screen.
**Not made yet**; it needs a real phone.

## What the stores ask, read on 26 December 2026

- Apple: "include demo account info ... if your app includes a login"; a built-in demo mode "in lieu of a demo account" needs a legal or
  security reason and "prior approval by Apple", and must show the "full features and functionality" (2.1(a),
  https://developer.apple.com/app-store/review/guidelines/). Its help page allows a demonstration mode for sensitive user information and
  does not speak of approval (https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/). So we ask in the notes.
- Apple: the account "must not expire"; notes up to 4,000 bytes (https://developer.apple.com/help/app-store-connect/reference/app-review-information/).
- Google: "accessible at all times, reusable, and valid regardless of user location", in English
  (https://support.google.com/googleplay/android-developer/answer/15748846); up to five sets of instructions
  (https://support.google.com/googleplay/android-developer/answer/9859455). Whether sample data is accepted: not stated on either page.
