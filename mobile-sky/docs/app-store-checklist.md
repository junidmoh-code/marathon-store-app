# Marathon Sky on iPhone: App Store checklist

26 December 2026. **NOT READY TO SUBMIT.** Nothing has been uploaded or sent to Apple.

DONE = built and checked as described. OPEN = work left. NEEDS JUNID = Junid's decision, account or approval.

App two. All its screens are inside the app; nothing loads from the preview link, so nothing runs out. The shop data is the live
database, so **pressing an action in it is real.**

**Company:** JUNID TRADING (PTY) LTD, 15 Sandown Rd, North Beach, Durban 4001, South Africa (as on Signal Studio's public Google Play page,
26 December 2026). Same Apple and Google accounts as Signal Studio.
**Background photos:** "Junid, 26 Dec 2026: I generated the mountain photos."
This app is for the company's own staff only. It is not for the public stores' search or charts.

## The route: an unlisted app (read 26 December 2026)

Chosen: **unlisted app**. Only people with the link find it; it works on staff's own phones [3]. Anyone with the link can
install it, so the server must keep strangers out [3]. Second best: a custom app through Apple Business, which needs each
personal phone enrolled with a company-made Apple Account [5]. TestFlight is only for the first try: builds end after 90 days [6].

| Rule | What Apple says | Where we stand |
|---|---|---|
| 2.1 App completeness | A demo account or demo mode is needed [1] | Built: made-up data only, see row 10. Apple wants to approve a demo mode first. |
| 4.2 Minimum functionality | More than a repackaged website [1] | **Risk.** The screens are web pages kept inside the app. |
| 5.1.1 Privacy | Policy linked in the store and in the app; account deletion in the app if accounts can be created [1] | Policy written, one gap for Junid. No deletion screen: none needed while sign-up is off. |
| 5.2.1 Rights | Only material you may use; submitted by the owner or licensee [1] | Photos: see row 14. The account shows a person as seller, see row 4. |

## Checklist

| # | Item | Status | Detail |
|---|---|---|---|
| 1 | App ID | **DONE** | `com.marathonclub.sky` was registered on 24 December 2026 in the account already on this Mac. It can never change after release. |
| 2 | Signed build | **DONE** | `~/brain/jobs/S161-SKYAPP/files/MarathonSky.ipa`, version 1.0.0 (build 1), signed for App Store Connect. The same screens opened on an iPhone simulator with made-up data, day and night. Not run on a real iPhone. |
| 3 | App record in App Store Connect | **NEEDS JUNID** | Apple has no key access for making a record. Steps below. |
| 4 | Seller name | **Question for Junid** | Same account as Signal Studio, team 737VJ3GMAP. On Signal Studio's public App Store page (26 December 2026) the seller is a person, not the company; on Google Play it is the company. The two differ, so Marathon Sky would show the person's name too. No change was asked for. Is that all right for this app? |
| 5 | Icon and launch screen | **DONE** | Own icon, sky blue launch screen, black at night. |
| 6 | Camera | **DONE**, not tried on a phone | Asked the first time someone scans or takes a photo. The microphone is not used. |
| 6b | Face ID | **DONE**, not tried on a phone | iPhone asks once, with these words: "Marathon Sky uses Face ID to unlock the app when you turn that on. Your face stays with your iPhone; the app never sees it." Nothing to add under App Privacy: the app only hears yes or no from the phone. |
| 7 | Privacy manifest | **DONE** | No tracking, no outside code in the shell. |
| 8 | App Privacy answers | **NEEDS JUNID** | Draft below; only the account owner can enter them. |
| 9 | Privacy policy | **OPEN**, one gap | `/privacy` is rewritten and checked against the code, names JUNID TRADING (PTY) LTD with its address and contact, and opens from the sign-in screen and Settings. **NEEDS JUNID:** how long records are kept; then a lasting public address. Apple asks for the link in the store record and in the app [1]. |
| 10 | Login for the checkers | **DONE** in the code, goes into build 3 | Name and PIN open the app on made-up data inside the build; nothing of the live system is used. Phone builds only. Text: `checkers.md`; name and PIN: see the private file on Junid's Mac. **NEEDS JUNID:** Apple writes that a built-in demo mode needs its approval first [1]: ask in the review notes. |
| 11 | Store pictures | **DONE** | Five sets of eight from the new look, made-up products and prices, real shop and hub names: `~/brain/workers/S161-SKYAPP/out/store/final/` (`iphone-6.9`, `iphone-6.3`, `android-phone`, `android-tablet-7`, `android-tablet-10`). Some show the mountain, see row 14. |
| 12 | Name, description, review notes | **DONE** as a draft | `store-listing.md`. Junid approves. |
| 13 | Age rating, price, country | **NEEDS JUNID** | Free, South Africa, Business. Distribution "Public" before asking for unlisted [2]. |
| 14 | Background photos (two) | **DONE** | Source: "Junid, 26 Dec 2026: I generated the mountain photos." |
| 15 | Test on a real iPhone | **NEEDS JUNID** | Sign in, scan, take a photo, switch apps in the middle of a count, poor signal. |
| 16 | Account deletion | Not needed while sign-up is off in the store build; **OPEN** if it ships | Delete inside the app, not only switch off [7]. |
| 17 | Unlisted request | **NEEDS JUNID** | After submitting, with manual release and a review note [3][8]. |

## To put the test on Junid's phone

1. Junid: App Store Connect > Apps > + > New App. iOS, name "Marathon Sky", language English (South Africa or UK), bundle ID
   `com.marathonclub.sky`, SKU `marathon-sky`, full access.
2. Junid says yes to the upload. Claude then uploads the file with the key already on this Mac.
3. Junid: in the app's TestFlight tab, make an internal group with Junid in it. No outside testers, no review.
4. Install TestFlight on the phone and accept the invitation. A test build stops after 90 days.

## Then, to give it to staff (each step needs Junid's yes)

1. The privacy policy's gap filled and its lasting address ready; Junid's answer on the seller name (row 4).
2. In the app record: Public distribution, South Africa, free.
3. Choose "Manually release this version" [8]. Submit, with "intended for unlisted distribution" in the review notes [3].
4. Send the unlisted app request [3]. Do not release until the app shows as Unlisted.
5. Release, then send staff the link. A leaver keeps the app: switch off their sign-in.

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

## Sources (read 26 December 2026)

1. https://developer.apple.com/app-store/review/guidelines/
2. https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/set-distribution-methods/
3. https://developer.apple.com/support/unlisted-app-distribution/
4. https://developer.apple.com/help/account/membership/program-enrollment/
5. https://support.apple.com/en-za/guide/business/axma9a72e8a5/web
6. https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/
7. https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion
8. https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option
