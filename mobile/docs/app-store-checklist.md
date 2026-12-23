# iPhone: App Store checklist for the Marathon store app

23 December 2026. **Not ready to submit.** Required items below are still OPEN or NEED JUNID.
Nothing has been registered with Apple or uploaded. Names and identifiers are proposals.

Status words: **DONE** (built and checked as described), **OPEN** (work left), **NEEDS JUNID** (his decision, account or approval).

## What it is

A small Swift app with one web view that opens `https://marathon-club.web.app`. All screens, sign-in and data stay on
the website, so a normal web deploy changes the app at once. The POS is not in it: a link or redirect to the POS (or any
other site) opens in Safari.

Signal Studio's iPhone app is not built this way. It is fully native and has no web view, which is how it answered
Apple's rule 4.2. What was copied is the project method (XcodeGen, one `project.yml`, dark launch screen, privacy
manifest), not that protection.

## The main risk: Apple may refuse this on the public App Store

| Rule | What Apple says | Where we stand |
|---|---|---|
| 4.2 Minimum functionality | Apps should have "features, content, and UI that elevate it beyond a repackaged website" [1] | **High risk.** This is mostly the website in a shell. |
| 3.2 Business | Reviewers point apps made for one organisation to the other distribution options [2][3] | **High risk** on the public store. Only Marathon staff can use it. |
| 2.1 App completeness | "include demo account info (and turn on your back-end service!) if your app includes a login" [1] | **Certain refusal without a demo login.** The live database holds real customers, so the demo login must see sample data only. |
| 4.8 Login services | Not needed for a business app that signs in with an existing company account [1] | Low risk, but the login page shows "Sign in with Google", which does not work in the app (see below). |

### Ways to give it to staff

| Way | Who can install | Apple review | Fit |
|---|---|---|---|
| Home Screen web app (what staff use today) | Anyone with the address | None | Works now. The only one with notifications on iPhone. |
| TestFlight, internal testers | Up to 100 people who hold a role on the developer team [4] | Not the App Store review | A trial with a few people. Not a home for the app: builds expire. |
| **Unlisted app** | Anyone with the link. Not in search or charts [5] | Yes, full review, plus a request form | **Recommended if an App Store app is wanted.** Apple names "employee resources" as a use, and it covers staff's own phones. 4.2 still applies. |
| Custom app through Apple Business (was Apple Business Manager) | Only organisations we name, by device management or codes [6] | Yes. Apple asks for sample data and a login | Good for company-owned phones. Needs an Apple Business organisation account. |
| Public App Store | Everyone | Yes | **Not recommended.** |

After approval the method cannot be changed, except from public to unlisted [2].

**Recommendation:** keep the Home Screen app for daily work, try this one on TestFlight, then ask for unlisted.

## Checklist

| # | Item | Status | Who | Detail |
|---|---|---|---|---|
| 1 | Production build | **OPEN** | Claude, after approval | Done so far: a simulator build that runs, and an **unsigned** release archive built with Xcode 26.6 (`CODE_SIGNING_ALLOWED=NO`). It cannot be installed on a phone. A signed build needs the identifier registered (item 2). |
| 2 | Bundle identifier | **NEEDS JUNID** | Junid approves, Claude registers | Proposed `com.marathonclub.store`. Not registered, and not checked with Apple for availability. Signal Studio uses `com.junid.signalstudio`; the fallback in that style is `com.junid.marathonstore`. It can never change after release. |
| 3 | App record in App Store Connect | **NEEDS JUNID** | Junid | Proposed name "Marathon Store"; "Marathon" under the icon. The name may be taken. |
| 4 | Company name | **NEEDS JUNID** | Junid with Apple | The Apple account on this Mac (team 737VJ3GMAP) is in the name **Junid mohammed Atugar, not JUNID TRADING (PTY) LTD**. The certificate shows a person's name, so it looks like an individual account, and an individual's own name is shown as the seller. Changing to a company means contacting Apple, with a D-U-N-S number, a company website and a company email address [7]. Do this first if the company must be the seller. |
| 5 | Version numbers | **DONE** | Claude | 1.0.0, build 1, set in `mobile/ios/project.yml`. Raise the build number for every upload. |
| 6 | Signing | **NEEDS JUNID** | Junid approves | Nothing is signed for distribution. No team is set in the project, on purpose. An "Apple Distribution" certificate exists on this Mac (valid to 2 July 2027). A provisioning profile for this app does not, and making one changes the Apple account. |
| 7 | App icon | **DONE** | Claude | 1024 px, no transparency, made from `public/icons/icon-source.png`. |
| 8 | Launch screen | **DONE** | Claude | Black with the Marathon mark, held until the page is ready. Seen in the simulator. |
| 9 | Permissions | **DONE**, not checked on a phone | Claude | Camera (barcodes, labels, slips, photos), microphone (only for product videos), save to Photos (only when someone picks Save Image). Each is asked on first use. No location, contacts, Bluetooth or tracking. The simulator has no camera, so scanning must be tried on a real iPhone. |
| 10 | Privacy policy page | **OPEN** | Claude, with Junid's wording | `/privacy` exists but covers only customer name, phone and WhatsApp. It does not mention staff accounts, photos, card slips, device ids, notification addresses, the outside services used, how long data is kept, or how to ask for deletion. Apple requires all of this [1], and a link **inside the app**; the login page has none. This is a website change. |
| 11 | App Privacy answers | **NEEDS JUNID** | Junid enters, Claude drafts | See the table below. Apple has no interface for a key to enter these. |
| 12 | Privacy manifest | **DONE** | Claude | `PrivacyInfo.xcprivacy` matches the table below. The shell itself uses no restricted Apple interface and no third-party code. |
| 13 | Demo login for review | **NEEDS JUNID** | Junid decides, Claude builds | Must work from outside, need no device code, and show sample products and customers only. This is server work and does not exist. |
| 14 | "Sign in with Google" on the login page | **OPEN** | Claude, website change | Hide it when the browser name contains `MarathonStoreApp`. A visible button that fails is a review risk. |
| 15 | Crash reporting | **OPEN** | Junid decides | **Exists:** the website's error screen with a Copy button; nothing is sent anywhere. For the shell, Apple's own reports in Xcode Organizer come free once it is distributed. **Proposal:** use Apple's reports only. Nothing added. |
| 16 | Performance | **OPEN** | Claude on a real phone | No measurement made. The app loads from the network at each cold start, like the website. |
| 17 | Deep links | **OPEN** | Junid decides | Links to the site open in Safari, not the app. Opening the app instead needs a signed entitlement and a file on the live site. Not needed for a first version. |
| 18 | Notifications | **OPEN** | Junid decides | **Order alerts will not arrive in this app.** Proper ones need Apple push keys, new code in the app and new server code. That is a separate job and also the best answer to rule 4.2. |
| 19 | Minimum iOS | **DONE**, one version tested | Claude | iOS 16.0. Apple needs at least iOS 13 and a build made with Xcode 26 or later [8]; this Mac has Xcode 26.6. Only iOS 26.5 is installed here, so older versions are untested. iPhone only; it runs on an iPad in iPhone size. |
| 20 | Screenshots, description, support page | **OPEN** | Claude drafts, Junid approves | Must use demo data: no real customer on any picture. Needs item 13. |
| 21 | Age rating, price, countries, export questions | **NEEDS JUNID** | Junid | Free, South Africa. The export question is already answered in the app (standard encryption only). |
| 22 | Account deletion | **OPEN** | Junid confirms | Apple requires it in apps where people create accounts [9]. Staff cannot sign up here; an admin makes the login. Our reading, not Apple's word: the rule does not apply. Explain it in the review notes. |
| 23 | Test on a real iPhone | **NEEDS JUNID** | Junid or staff | Sign-in, scanning, photo upload, switching apps mid-count, poor signal. |

## App Privacy answers (draft)

Read from the code, not from a data audit. All linked to a person, none used for tracking, purpose App Functionality.

| Apple's data type | What it is in our app |
|---|---|
| Name | Customer names on orders and laybys; staff names on devices and actions |
| Phone Number | Customer phones on orders and laybys |
| Email Address | Staff logins (made from the username) and the admin Google accounts |
| Photos or Videos | Product photos and videos, shoe labels, card slips |
| Other Financial Info | Photos and figures of card machine slips, which can show part of a card number |
| Purchase History | Orders and laybys against a customer |
| Other User Content | Stock counts, notes, broadcast messages |
| User ID | The staff account id |
| Device ID | A random id kept on each device, sent with orders and stock actions. The notification address is not collected in the iPhone app, because push does not work there |

Services that receive data for us: Google Firebase (all of it), Meta WhatsApp (customer phone and order message), and
the image services used for photos and labels. Junid should confirm that list for the privacy policy.

## What does not work inside the iPhone app

Run in the iPhone 17e simulator (iOS 26.5): launch screen, then the live login page. Nobody signed in. The offline screen
was seen in a test copy pointed at an address that does not exist; the return of the network was not tested. A blank test page in the same kind of web view, without
touching the live site, reported: no service worker, no push, no notifications, no Bluetooth, no USB, no vibration; a
print call opened nothing. It has the camera interface, file sharing, clipboard and local storage. The rest of this
table is read from the code.

| Feature | In the app | Note |
|---|---|---|
| Notifications | **No** | Apple gives web push to Home Screen web apps [10], not to web views. The page may tell people to add it to the Home Screen. |
| Admin "Sign in with Google" | **No** | Google blocks its sign-in in web views [11]. Admins use Safari. Username and PIN is the ordinary way in. |
| Printing (order slip, pick list, labels, price tags) | **No** | The web page's print call does nothing. The pick list also needs a second window and shows the page's "blocked" hint. |
| Bluetooth to the till, Bluetooth and USB label printers | **No** | Not available in Safari on iPhone either. |
| Vibration | **No** | Same as Safari on iPhone. |
| Saving a product photo | Through the share sheet only | If sharing fails, the page says "Downloaded" but the app saves nothing. Read from the code, not tried. |
| Opening with no signal | **No** | The app shows its own offline screen with Try again, and opens by itself when the network returns. |
| Online packer login | Leaves the app | The website sends this login to the POS, which opens in Safari. |

Also: the app has its own storage, so everyone signs in once more, and a login that needs a device code needs a **new
code** for this app.

Pinch zoom is off, as on the website. The Warehouse tab still allows it for product pictures, because the website turns
it on there. There is no pull-to-refresh. Coming back to the app keeps the screen as it was; if iOS has closed the page
to save memory, it reloads the same address, and anything typed but not saved is lost.

## Needs approval, in order

1. Choose the way out: TestFlight, unlisted, Apple Business, or stay with the Home Screen app.
2. Decide the seller name; if it must be JUNID TRADING, ask Apple to convert the account.
3. Approve `com.marathonclub.store` and its registration.
4. Create the app record.
5. Allow signing with the existing distribution certificate, then the first TestFlight upload.
6. Approve the website changes: privacy policy text, a privacy link on the login page, the Google button hidden in the app.
7. Approve a demo login with sample data.

## Sources (read 23 December 2026)

1. https://developer.apple.com/app-store/review/guidelines/
2. https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/set-distribution-methods/
3. A 3.2 refusal as developers report it (forum, not official text): https://developer.apple.com/forums/thread/860793
4. https://developer.apple.com/testflight/
5. https://developer.apple.com/support/unlisted-app-distribution/
6. https://developer.apple.com/custom-apps/
7. https://developer.apple.com/help/account/membership/program-enrollment/
8. https://developer.apple.com/news/upcoming-requirements/
9. https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion
10. https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
11. https://developers.googleblog.com/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/
