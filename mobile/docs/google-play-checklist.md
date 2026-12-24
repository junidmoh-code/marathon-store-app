# Marathon Store on Android: Google Play checklist

25 December 2026. **NOT READY TO SUBMIT.** Nothing has been created in Play Console or uploaded.

DONE = built and checked as described. OPEN = work left. NEEDS JUNID = his decision, account or approval.

App one, S145's new design, made from an untouched copy of commit `06cbd02a`. No screen was changed.

**Many buttons that save are still OFF in this app.** They show "Not tested yet" beside them, as S145 left them. It is good for
looking at and choosing, not for daily work. The buttons that are on use the live database.

**Risk:** Google must be able to log in to review it [1], and can refuse an app that is too thin. Internal testing (up to
100 people by email) "might not be subject to standard Play policy or security reviews" [2], so start there.

## Checklist

| # | Item | Status | Detail |
|---|---|---|---|
| 1 | Package name | **DONE** in the build | `com.marathonclub.store`. Fixed for ever at the first upload. Not checked with Play. |
| 2 | Signed build | **DONE** | `~/brain/workers/S161-SKYAPP/out/app-one/marathon-store-1.0.0.aab` for Play and the `.apk` beside it for a direct install. Version 1.0.0 (code 1), Android 16 (level 36).  Not run on a real phone. |
| 3 | Upload key | **DONE**, backup **NEEDS JUNID** | `~/.marathon-store-app/release/` on this Mac, with its password in a file beside it. **There is no backup.** Copy the folder somewhere safe. If it is lost, Google can reset it [3]. |
| 4 | Company account | **DONE** (from Signal Studio's records) | Junid Trading (Pty) Ltd was verified on 17 November 2026. The public developer name says "Signal Studio". |
| 5 | App in Play Console | **NEEDS JUNID** | Steps below. |
| 6 | Permissions | **DONE** | Internet, camera, vibrate. |
| 7 | Icon and feature picture | **OPEN** | Icon done (`store/play-icon-512.png`). The 1024 x 500 picture is not made. |
| 8 | Store pictures | **OPEN** | Not made. Best made once its saving buttons are on. |
| 9 | Name and description | **OPEN** | Not written. |
| 10 | Privacy policy | **OPEN** | Too thin, and not linked inside the app. Same gaps as in the Apple checklist. |
| 11 | Data safety form | **NEEDS JUNID** | Draft below. Not needed for internal testing only [4]. |
| 12 | Demo login | **NEEDS JUNID** | Made-up data only. Not built. |
| 13 | Content rating, audience, ads | **NEEDS JUNID** | 18 and over, no ads. |
| 14 | Saving buttons switched off | **OPEN** | Apple and Google refuse unfinished apps. They must be tested and switched on first. |
| 15 | Test on a real phone | **NEEDS JUNID** | Sign in, scan, take a photo, poor signal, the back button. |

## To put the test on Junid's phone

Quickest: open the `.apk` on the phone and allow the install. Android warns about it, and it does not update itself.

Through Play:
1. Junid: Play Console > Create app. Name "Marathon Store", app, free. He ticks Google's own declarations himself.
2. Testing > Internal testing > make an email list with himself in it.
3. Upload the `.aab`, or say yes and Claude guides it. Open the link on the phone.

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

All screens are inside the app, so a change needs a new build. (S145's older shell opened the live website and so showed
today's app, not this design.)

## Sources (read 23 December 2026)

1. https://support.google.com/googleplay/android-developer/answer/9859455
2. https://support.google.com/googleplay/android-developer/answer/9845334
3. https://support.google.com/googleplay/android-developer/answer/9842756
4. https://support.google.com/googleplay/android-developer/answer/10787469
