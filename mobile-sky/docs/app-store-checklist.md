# Marathon Sky on iPhone: App Store checklist

25 December 2026. **NOT READY TO SUBMIT.** Nothing has been uploaded or sent to Apple.

DONE = built and checked as described. OPEN = work left. NEEDS JUNID = his decision, account or approval.

App two. All its screens are inside the app; nothing loads from the preview link, so nothing runs out. The shop data is the live
database, so **pressing an action in it is real.**

**Open before this build can be called ready:** the night mountain picture is a stock photo and no licence for it was found.

## The risk: a staff-only app behind a login

| Rule | What Apple says | Where we stand |
|---|---|---|
| 4.2 Minimum functionality | An app must be more than "a repackaged website" [1] | **High risk.** The screens are web pages kept inside the app. |
| 3.2 Business | Apps for one organisation are sent to other ways of giving them out [2] | **High risk** on the public store. |
| 2.1 App completeness | A working demo login is needed [1] | **Certain refusal without one.** It does not exist, and it must show made-up data only. |

**Best way out:** first an internal TestFlight test on Junid's phone (no Apple review). If it is chosen later, ask for an
**unlisted app**: only people with the link can find it [3]. It is still reviewed.

## Checklist

| # | Item | Status | Detail |
|---|---|---|---|
| 1 | App ID | **DONE** | `com.marathonclub.sky` was registered on 24 December 2026 in the account already on this Mac. It can never change after release. |
| 2 | Signed build | **DONE** | `~/brain/jobs/S161-SKYAPP/files/MarathonSky.ipa`, version 1.0.0 (build 1), signed for App Store Connect. The same screens opened on an iPhone simulator with made-up data, day and night. Not run on a real iPhone. |
| 3 | App record in App Store Connect | **NEEDS JUNID** | Apple has no key access for making a record. Steps below. |
| 4 | Seller name | **NEEDS JUNID** | The account (team 737VJ3GMAP) shows a person's name, not JUNID TRADING (PTY) LTD. Apple changes that only on request [4]. |
| 5 | Icon and launch screen | **DONE** | Own icon, sky blue launch screen, black at night. |
| 6 | Camera | **DONE**, not tried on a phone | Asked the first time someone scans or takes a photo. The microphone is not used. |
| 6b | Face ID | **DONE**, not tried on a phone | iPhone asks once, with these words: "Marathon Sky uses Face ID to unlock the app when you turn that on. Your face stays with your iPhone; the app never sees it." Nothing to add under App Privacy: the app only hears yes or no from the phone. |
| 7 | Privacy manifest | **DONE** | No tracking, no outside code in the shell. |
| 8 | App Privacy answers | **NEEDS JUNID** | Draft below; only the account owner can enter them. |
| 9 | Privacy policy | **OPEN** | `/privacy` covers customer name, phone and WhatsApp only. It must also cover staff accounts, photos, card slips, device ids, outside services, how long data is kept and deletion, and it must be linked inside the app [1]. |
| 10 | Demo login | **NEEDS JUNID** | Made-up data only, no device code. Server work; not built. |
| 11 | Store pictures | **DONE** as a draft | 8 pictures with made-up data in `~/brain/jobs/S161-SKYAPP/store/` (`apple/` 1320 x 2868, `google/` 1080 x 2160). Two, and the feature picture, show the mountain: replace them if its licence is not found. |
| 12 | Name, description, review notes | **DONE** as a draft | `store-listing.md`. Junid approves. |
| 13 | Age rating, price, countries | **NEEDS JUNID** | Free, South Africa, Business. |
| 14 | Mountain picture licence | **NEEDS JUNID** | Show a licence that allows use in an app, or choose another picture. |
| 15 | Test on a real iPhone | **NEEDS JUNID** | Sign in, scan, take a photo, switch apps in the middle of a count, poor signal. |

## To put the test on Junid's phone

1. Junid: App Store Connect > Apps > + > New App. iOS, name "Marathon Sky", language English (South Africa or UK), bundle ID
   `com.marathonclub.sky`, SKU `marathon-sky`, full access.
2. Junid says yes to the upload. Claude then uploads the file with the key already on this Mac.
3. Junid: in the app's TestFlight tab, make an internal group with himself in it. No outside testers, no review.
4. Install TestFlight on the phone and accept the invitation. A test build stops after 90 days.

## What does not work inside the iPhone app

| Feature | In this app | Instead |
|---|---|---|
| Order alerts (notifications) | No | The Home Screen web app has them. In a real app they need Apple push keys and new server code. |
| "Sign in with Google" (owner's login) | No | Google blocks it inside apps like this. Username and PIN works. |
| Printing, Bluetooth and USB label printers | No | Use a computer, or Chrome on Android. |
| Vibration | No | Same as Safari. |
| Shop data with no signal | No | The screens open, because they are in the app; stock and orders need signal. |

Everyone signs in once more in this app, and a login with a device code needs a new code.

## App Privacy answers (draft, read from the code)

All linked to a person, never used for tracking, purpose App Functionality: name, phone number (customers); email address and
user ID (staff logins); photos or videos; other financial info (card machine slips); purchase history (orders, laybys);
other user content (counts, notes, messages); device ID.

## How it gets updates

A change to the screens needs a new build with a higher build number, sent to the store. If this design goes live on the
website later, the app can be pointed at the website, and then every web deploy updates it at once.

## Sources

1. https://developer.apple.com/app-store/review/guidelines/ (read 23 December 2026)
2. https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/set-distribution-methods/
3. https://developer.apple.com/support/unlisted-app-distribution/
4. https://developer.apple.com/help/account/membership/program-enrollment/
