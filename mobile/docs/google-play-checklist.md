# Android: Google Play checklist for the Marathon store app

23 December 2026. **Not ready to submit.** Required items below are still OPEN or NEED JUNID.
Nothing has been created in Play Console or uploaded. Names and identifiers are proposals.

Status words: **DONE** (built and checked as described), **OPEN** (work left), **NEEDS JUNID** (his decision, account or approval).

## What it is

A Trusted Web Activity, the same method as Signal Studio on Android: a small package that opens
`https://marathon-club.web.app` full screen in the phone's own Chrome. The website is the app, so a web deploy reaches
everyone with no new upload. The POS is not in it: if the website sends someone to the POS, it opens with a browser bar.

Without the address file on the live site (item 6) the app still opens, but **with a browser bar at the top**. This was
seen in the emulator.

## Review risk and ways to give it to staff

- Google's rule on web pages in apps is about showing a site "without permission from the website owner" [1]. This is
  our own site, so the risk is lower than Apple's. Google can still refuse an app it finds too thin.
- Google must be given a login that works for any screen behind a sign-in [2]. We have no demo login.

| Way | Who can install | Fit |
|---|---|---|
| Home Screen web app (today) | Anyone with the address | Works now, with notifications |
| Direct install of the .apk | Whoever we send it to | Quick trial. Android warns about it, and there are no automatic updates |
| **Internal testing** | Up to 100 people by email; "might not be subject to standard Play policy or security reviews" [3] | **Recommended start.** The data safety form is not needed while it is only there [4] |
| Closed testing | Email lists of 2,000 each, or Google Groups [3] | If more than 100 people need it |
| Private app in managed Google Play | Only organisations we name, up to 1,000 [5] | Best long-term fit if staff phones are managed by the company. Needs managed Google accounts. It can never become public under the same package name. No data safety form or target version rule [4][6] |
| Public production | Everyone | **Not recommended** for a staff-only app |

## Checklist

| # | Item | Status | Who | Detail |
|---|---|---|---|---|
| 1 | Production build | **DONE** | Claude | Signed `.aab` for Play and `.apk` for direct install, by `mobile/android/scripts/build-release.sh`. The .apk was run in an Android 15 emulator: launch screen, then the live login page. Nobody signed in. Not run on a real phone. |
| 2 | Package name | **NEEDS JUNID** | Junid approves | Proposed `com.marathonclub.store`. Not checked with Play for availability. It can never change after the first upload. |
| 3 | Company account | **DONE** (from Signal Studio's records) | None | Play account "Signal Studio by Junid Trading"; Junid Trading (Pty) Ltd was verified by Google on 17 November 2026. Not opened tonight. The "12 testers for 14 days" rule is for personal accounts [7]. The public developer name says "Signal Studio", so decide whether that is right for a Marathon app. |
| 4 | Version numbers | **DONE** | Claude | 1.0.0, code 1, in `mobile/android/app/build.gradle` and `twa-manifest.json`. Raise the code for every upload. |
| 5 | Signing | **DONE**, backup **NEEDS JUNID** | Junid | Both files are signed with a new RSA 4096 upload key in the name JUNID TRADING (PTY) LTD; the signature was read back from both. The key is new and is for this app only, in `~/.marathon-store-app/release/`, with its password in a file beside it. **There is no backup yet.** Play re-signs the app with its own key, and a lost upload key can be reset [8]. |
| 6 | Address file on the live site | **NEEDS JUNID** | Junid approves, Claude does it | See "The address file" below. |
| 7 | Icons | **DONE** | Claude | Launcher, round-safe, splash and white notification icon, all made from `public/icons` by `scripts/make-icons.mjs`. Store icon: `mobile/docs/play/icon-512.png`. The 1024 x 500 feature picture is OPEN. |
| 8 | Launch screen | **DONE** | Claude | Black with the Marathon mark. Seen in the emulator. |
| 9 | Permissions | **DONE** | Claude | Read from the built app: notifications only, plus one internal permission Android adds. Camera, microphone and Bluetooth are asked by Chrome for the website, not by this app. |
| 10 | Privacy policy | **OPEN** | Claude, with Junid's wording | Must be linked in the store page **and inside the app** [2]. `/privacy` is public but covers only customer name, phone and WhatsApp. Missing: staff accounts, photos, card slips, device ids, notification addresses, outside services, how long data is kept, how to ask for deletion. Nothing in the login page links to it. This is a website change. |
| 11 | Data safety form | **NEEDS JUNID** | Junid enters, Claude drafts | Draft below. Not needed for internal testing only, or a private app [4]. |
| 12 | Demo login for review | **NEEDS JUNID** | Junid decides, Claude builds | Must need no device code and show sample data only. Server work; it does not exist. |
| 13 | Notifications | **OPEN** | Claude on a real phone | The website's own push is set to be passed through the app, and Android will show it as Marathon. This needs the address file first. **Not tested.** |
| 14 | Deep links | **OPEN** | Claude | Links to the site are set to open the app. Android checks the same address file, so this waits for item 6. |
| 15 | Crash reporting | **OPEN** | Junid decides | **Exists:** the website's error screen with a Copy button; nothing is sent anywhere. Play Console shows crashes of the shell for free once it is on Play. **Proposal:** use that only. Nothing added. |
| 16 | Performance | **OPEN** | Claude on a real phone | No proper measurement. In the slow emulator (no graphics chip) the login page took between 20 and 40 seconds to show, so check the first start on a real phone. |
| 17 | Target Android version | **DONE** | Claude | Targets Android 16 (level 36), which Google has required since 31 August 2026 [6]. Smallest supported is Android 7 (level 24). Needs Chrome 72 or later [9]; otherwise it opens in a browser tab. |
| 18 | Store page, screenshots, content rating, audience, ads form | **OPEN** | Claude drafts, Junid submits | Pictures must use demo data: no real customer. Audience 18 and over, no ads. |
| 19 | Test on a real phone | **NEEDS JUNID** | Junid or staff | Sign-in, scanning, photo upload, notification, printing, Bluetooth to the till. |

## The address file (`assetlinks.json`)

This proves that the app and the site belong together. The live site answers that address today with an empty list
(checked 23 December). `mobile/docs/assetlinks.json` holds our **upload** key's fingerprint.

1. Copy it to `public/.well-known/assetlinks.json` in the store app. `firebase.json` needs no change: the Firebase tool
   on this Mac includes that folder with today's settings (tested locally, nothing deployed).
2. Try it on a Firebase preview address first. Hosting makes its own empty version of this file, and we have not proved
   that ours replaces it.
3. Deploy the website with Junid's approval.
4. After the first Play upload, copy **every** app signing fingerprint shown under Play Console > App integrity >
   App signing (there can be more than one), add each as its own line, keep ours, and deploy again. Copies from Play are signed with Google's key, so until then they show the browser bar.

## Data safety answers (draft)

Read from the code, not from a data audit. Everything is collected, encrypted on the way, required, and used for App
functionality. Shared: No, because the services act for us [4]; Junid should confirm that for each one.

| Google's type | What it is in our app |
|---|---|
| Name | Customer names; staff names on devices and actions |
| Phone number | Customer phones on orders and laybys |
| Email address | Staff logins (made from the username) and the admin Google accounts |
| User IDs | The staff account id |
| Photos, Videos | Product photos and videos, shoe labels, card slips |
| Purchase history | Orders and laybys against a customer |
| Other financial info | Photos and figures of card machine slips, which can show part of a card number |
| Other user-generated content | Stock counts, notes, broadcast messages |
| Device or other IDs | A random id kept on each device, and the notification address |

Deletion: the policy page gives an email address. Staff cannot make their own accounts; an admin does.

## What works differently inside the Android app

Only the login page was seen, in an emulator. The rest was not tried. It is read from the code and Google's documents.

| Feature | Expected | Note |
|---|---|---|
| Notifications | Yes, after the address file is live | Item 13 |
| Admin "Sign in with Google" | Should work, may show a browser tab | It is real Chrome, not a web view |
| Camera scanning, photo upload | Yes | Chrome asks for the camera |
| Bluetooth to the till | Should work | Same Chrome feature as today. **Must be tested on a till tablet before anyone relies on it** |
| Printing | Android's own print screen | Same as Chrome on Android today |
| Opening with no signal | No | Chrome's offline page. The website keeps no offline start page |
| Online packer login | Leaves for the POS with a browser bar | The website does this |
| Phones without Chrome | Browser tab with a bar | Fallback |

The app shares Chrome's storage, so someone already signed in to the site in Chrome should stay signed in and need no
new device code.

## Needs approval, in order

1. Approve `com.marathonclub.store`.
2. Back up `~/.marathon-store-app/release/` somewhere safe.
3. Approve putting the address file on the live site.
4. Create the app in Play Console and upload the .aab to internal testing.
5. Add every one of Google's signing fingerprints to the address file and deploy again.
6. For anything beyond internal testing: privacy policy changes, demo login, data safety form.

## Sources (read 23 December 2026)

1. https://support.google.com/googleplay/android-developer/answer/9899034
2. https://support.google.com/googleplay/android-developer/answer/9859455
3. https://support.google.com/googleplay/android-developer/answer/9845334
4. https://support.google.com/googleplay/android-developer/answer/10787469
5. https://support.google.com/googleplay/android-developer/answer/9874937
6. https://support.google.com/googleplay/android-developer/answer/11926878
7. https://support.google.com/googleplay/android-developer/answer/14151465
8. https://support.google.com/googleplay/android-developer/answer/9842756
9. https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities
