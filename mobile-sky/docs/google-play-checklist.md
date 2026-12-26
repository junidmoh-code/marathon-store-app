# Marathon Sky on Android: Google Play checklist

26 December 2026. **NOT READY TO SUBMIT.** Nothing has been created in Play Console or uploaded.

DONE = built and checked as described. OPEN = work left. NEEDS JUNID = Junid's decision, account or approval.

App two. All its screens are inside the app; nothing loads from the preview link, so nothing runs out. The shop data is the live
database, so **pressing an action in it is real.**

**Company:** JUNID TRADING (PTY) LTD, 15 Sandown Rd, North Beach, Durban 4001, South Africa (as on Signal Studio's public Google Play page,
26 December 2026). Same Apple and Google accounts as Signal Studio.
**Background photos:** "Junid, 26 Dec 2026: I generated the mountain photos."
This app is for the company's own staff only. It is not for the public stores' search or charts.

## The route: closed testing, staff by email (read 26 December 2026)

Chosen: a **closed testing** track. Only listed Google accounts can install it, up to 2,000 a list, and it updates through
Play [2]. Start with **internal testing** (up to 100) on Junid's phone [2]. Google calls these testing tracks and does not
state that one may be used for good [2]. A private app in managed Google Play would need device management on staff's own
phones [5], so it is not used.

**Risk:** a closed track needs the app content forms and a working demo login [1][4], and some reviews take 7 days or longer [6].

## Checklist

| # | Item | Status | Detail |
|---|---|---|---|
| 1 | Package name | **DONE** in the build | `com.marathonclub.sky`. Fixed for ever at the first upload. Not checked with Play. |
| 2 | Signed build | **DONE** | `~/brain/jobs/S161-SKYAPP/files/marathon-sky-1.0.0.aab` for Play and the `.apk` beside it for a direct install. Version 1.0.0 (code 1), Android 16 (level 36). Built and opened on an Android 15 test phone in the cloud with made-up data, day and night, switching by itself. Not run on a real phone. |
| 3 | Upload key | **DONE**, backup **NEEDS JUNID** | `~/.marathon-sky-app/release/` on this Mac, with its password in a file beside it. **There is no backup.** Copy the folder somewhere safe. If it is lost, Google can reset it [3]. |
| 4 | Company account | **DONE** | JUNID TRADING (PTY) LTD, verified by Google on 17 November 2026 (Signal Studio's own notes). Public developer name: "Signal Studio by Junid Trading" (Signal Studio's Play page, 26 December 2026); Marathon Sky would show the same name. Company accounts have no 12-tester rule [7]. |
| 5 | App in Play Console | **NEEDS JUNID** | Steps below. |
| 6 | Permissions | **DONE** | Internet, camera, vibrate, and fingerprint or face unlock (`USE_BIOMETRIC`; Android does not ask the person for it, and it has no form in Play). The app only hears yes or no from the phone, so nothing about it goes under Data safety. |
| 7 | Icon and feature picture | **DONE** | `play-icon-512.png` and `google/feature-1024x500.png` in `~/brain/jobs/S161-SKYAPP/store/`. |
| 8 | Store pictures | **DONE** | Five sets of eight from the new look, made-up products and prices, real shop and hub names: `~/brain/workers/S161-SKYAPP/out/store/final/` (`iphone-6.9`, `iphone-6.3`, `android-phone`, `android-tablet-7`, `android-tablet-10`). Some show the mountain, see row 14. |
| 9 | Name and description | **DONE** as a draft | `store-listing.md`. Junid approves. |
| 10 | Privacy policy | **OPEN**, one gap | `/privacy` is rewritten and checked against the code, names JUNID TRADING (PTY) LTD with its address and contact, and opens from the sign-in screen and Settings. **NEEDS JUNID:** how long records are kept; then a lasting public address. Google wants it public, without a login, not a PDF [8][1]. |
| 11 | Data safety form | **NEEDS JUNID** | Draft below. Needed for closed testing; not for internal testing only [4]. |
| 12 | Login for the checkers | **DONE** in the code, goes into build 3 | Name and PIN open the app on made-up data inside the build; nothing of the live system is used. Phone builds only. Text: `checkers.md`; name and PIN: see the private file on Junid's Mac. Goes under App content > App access [1]. |
| 13 | Content rating, audience, ads | **NEEDS JUNID** | 18 and over, no ads. |
| 14 | Background photos (two) | **DONE** | Source: "Junid, 26 Dec 2026: I generated the mountain photos." |
| 15 | Test on a real phone | **NEEDS JUNID** | Sign in, scan, take a photo, poor signal, the back button. |
| 16 | Account deletion | Not needed while sign-up is off in the store build; **OPEN** if it ships | In the app and on a web page [9]. |
| 17 | Developer verification | **NEEDS JUNID** to check | Global rollout begins January 2027 [10]. Check the package shows as registered in Play Console [11]. |
| 18 | Staff Google accounts | **NEEDS JUNID** | About 40 addresses. |

## To give it to staff (each step needs Junid's yes)

1. Junid: Play Console > Create app. Name "Marathon Sky", app, free. Junid ticks Google's declarations.
2. Testing > Internal testing > a list with Junid in it. Upload the `.aab`. Open the link on Junid's phone [2].
3. App content: privacy policy, app access (demo login), Data safety, content rating, audience [1].
4. Testing > Closed testing > list the staff's Google addresses, country South Africa, send for review [2].
5. Send staff the opt-in link. Each opts in and installs [2].
6. Do not turn on "managed Google Play" for this app [2].
7. A leaver: take them off the list (no more updates) and switch off their sign-in [2].

Do not hand out the `.apk` to staff: it does not update itself, and from 2027 an unregistered app is hard to install [10][11].

## What does not work inside the Android app

| Feature | In this app | Instead |
|---|---|---|
| Order alerts (notifications) | No | The web app in Chrome has them. In a real app they need new code and a Google key. |
| "Sign in with Google" (owner's login) | No | Username and PIN works. |
| Printing, Bluetooth to the till, label printers | No | Chrome on Android, as today. |
| Shop data with no signal | No | The screens open; stock and orders need signal. |

**So keep today's web app on the till tablets.** Everyone signs in once more in this app.

## Data safety answers (draft, read from the code)

Collected, encrypted on the way, required, for App functionality, not shared: name, phone number, email address, user IDs,
photos and videos, purchase history, other financial info (card slips), other user content, device ID.

## How it gets updates

A change to the screens needs a new build with a higher build number, sent to the store. If this design goes live on the
website later, the app can be pointed at the website, and then every web deploy updates it at once.

## Sources (read 26 December 2026)

1. https://support.google.com/googleplay/android-developer/answer/9859455
2. https://support.google.com/googleplay/android-developer/answer/9845334
3. https://support.google.com/googleplay/android-developer/answer/9842756
4. https://support.google.com/googleplay/android-developer/answer/10787469
5. https://knowledge.workspace.google.com/admin/devices/manage-private-android-apps-in-google-play
6. https://support.google.com/googleplay/android-developer/answer/9859751
7. https://support.google.com/googleplay/android-developer/answer/14151465
8. https://support.google.com/googleplay/android-developer/answer/10144311
9. https://support.google.com/googleplay/android-developer/answer/13327111
10. https://developer.android.com/blog/posts/android-developer-verification-2027
11. https://developer.android.com/developer-verification/guides/faq
