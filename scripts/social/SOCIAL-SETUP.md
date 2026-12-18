# Social content engine — setup

Everything Junid has to do by hand, in the order it has to be done. Each step
says where, and what it looks like when it worked.

Nothing in this feature posts anything until an item has been approved in the
app. That is not a setting; it is `postBlocker()` in
`src/components/social/socialCore.js`, called by the publisher on the machine
that does the posting, immediately before the first platform call.

---

## 0. Before anything: the billing account

**Restored — verified 2026-08-23.** The `marathon-club` project is linked to
billing account `01FCC9-1EF478-90A01C`, and that account's `open` flag is
`true`. Storage serves objects, Gemini answers, and a functions deploy builds.

This section stays because of *how* the outage read when it happened, which was
nothing like a billing problem: Storage returned **HTTP 402** on every object,
Gemini returned **403 PERMISSION_DENIED — "Your project has been denied
access"**, and the scanner looked dead with Cloud Run 500s. Any of those will
send you hunting through code that is fine.

Check it the way that actually answers the question:

```
gcloud beta billing projects describe marathon-club          # billingAccountName
gcloud beta billing accounts describe <THAT ACCOUNT>         # look at: open
```

**`billingEnabled: true` on the project is not the answer** — it stays `true`
while pointing at a *closed* account, which is exactly the state that caused the
2026-08-22 outage. The `open` flag on the **account** is the one that matters.

---

## 1. Paste the database rules — 2 minutes, do this first

The live database has no root rule, so a brand-new top-level path denies
everything. Until these are in, the Social screen loads and says so in plain
words.

```
node scripts/social/print-social-rules.mjs
```

**That script now prints THREE parts, and only Part 1 belongs to this feature.**
PR #421 (Shopify Publishing / photo-generation permissions) added Parts 2 and 3
to the same script because they are pasted into the same console screen. Tell
them apart by their heading:

| part | key(s) | whose |
|---|---|---|
| **PART 1** | `social_posts`, `social_style_refs` | **this feature** — two brand-new keys |
| PART 2 | `shopify_publish` | #421 — *replaces* an existing key |
| PART 3 | `aiAssistant/usage`, `aiAssistant/photoProposals` | #421 — children of an existing key |

Paste Part 1 into **Firebase console → Realtime Database → Rules**, as two new
top-level keys alongside the existing `shopify_publish`. Parts 2 and 3 are
independent of the social engine and can be done whenever.

**Add the keys; do not paste over the whole document, and do not run
`firebase deploy --only database`.** Counted against the running database on
2026-08-23: the live rules carry **59 top-level keys**, the repo's
`database.rules.json` carries **49**, and live is a strict superset — so
deploying that file would **delete these 10 keys outright**:

`duplicate_candidates`, `price_history`, `price_history_index`,
`shopify_publish`, `shopify_sync`, `sneaker_models`, `specials`,
`stock_provenance`, `style_code_captures`, `style_code_index`

Nothing in the repo file is missing from live, so there is no case in which
deploying it adds anything — it can only subtract.

*Worked when:* the Social tile opens the queue instead of a permission error.
Until then the publisher still runs — it uses the Admin SDK and bypasses rules —
it is the *browser* that is locked out, and the `.indexOn` is what stops the
queue's per-status reads from scanning the whole node.

**No Storage rule is needed.** Social media is written under
`aiStudio/social/…`, already covered by the existing `match /aiStudio/{allPaths=**}`
block (public read, super-admin write).

---
## 2. Fill the style library — whenever, and keep going

App → **Social → Style library**. Add photos *and* videos you like the look of,
with an optional note and a few loose tags.

This is not the AI Studio Style Kit. That one is a locked set of at most six
scene references used to re-shoot single products for the catalogue. This is
open and growing, it holds video, and it is what the generator reads to know
what our posts should look like.

Videos cost nothing to browse: a still is captured from the video in your
browser at upload time and the grid only ever loads that. A video body is
fetched only when you tap one to watch it.

*Worked when:* the Generate tab's report says `Style references sent: N`.

---

## 3. Connect Instagram and Facebook — 15 minutes, once

Your Instagram is a Business account with a Facebook Page connected, which is
exactly what the API needs. **No App Review is required** — an app in
Development mode may call the API on behalf of people who hold a role on it,
indefinitely. App Review is for acting on behalf of the public, which this never
does. **Leave the app in Development mode.**

### 3a. In the browser — the exact URLs, in order

| # | Do this | Go straight here |
|---|---|---|
| 1 | **Create the app.** Choose use case **"Other"** → type **"Business"**. Name it anything; *Marathon Social* is fine. | <https://developers.facebook.com/apps/create/> |
| 2 | **Add products.** On the app's dashboard, add **Instagram** (Instagram Graph API) *and* **Facebook Login for Business**. | <https://developers.facebook.com/apps/> → your app → *Add product* |
| 3 | **Confirm you are Administrator.** This is the step that makes App Review unnecessary. | App → **App roles → Roles** |
| 4 | **Copy the App ID and App Secret.** You will paste these as environment variables in 3b, never as arguments. | App → **App settings → Basic** |
| 5 | **Generate a user token** with the five scopes below. | <https://developers.facebook.com/tools/explorer/> |
| 6 | **Copy the token.** It lasts about an hour — plenty — and it is the last token you will ever copy. | (same page) |

Steps 2–4 live under your app, so the fastest route is
<https://developers.facebook.com/apps/> → click the app → the left-hand menu.

**The five scopes to grant at step 5** (Graph API Explorer → pick your app
top-right → *Generate Access Token*):

- `instagram_basic`
- `instagram_content_publish`
- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_posts`

Add `ads_management` and `ads_read` **only** if the exchange in 3b complains
about a missing scope — some Pages under a Business Manager require them.

If the Explorer shows no Page, the Instagram account is not connected to one
yet: Instagram app → **Settings → Account type and tools → Share to other apps
→ Facebook**.

### 3b. In a terminal, on the Mac mini

```
ssh marathonclub@100.64.186.78
cd ~/marathon-social

unset GOOGLE_APPLICATION_CREDENTIALS      # ← see the warning below
export META_APP_ID=…
export META_APP_SECRET=…
node scripts/social/meta-token.mjs --short-lived <THE TOKEN FROM STEP 6>
```

> **`unset GOOGLE_APPLICATION_CREDENTIALS` is not optional.**
> Two identities can reach Secret Manager from this machine and they are
> deliberately not the same one:
>
> | identity | may do | used by |
> |---|---|---|
> | `firebase-adminsdk-fbsvc@…` (the SA file) | **read** secrets only | the publisher, every run |
> | your gcloud login (`roles/owner`) | create secrets, add versions | **setup — this step** |
>
> `google-auth-library` prefers `GOOGLE_APPLICATION_CREDENTIALS` over your
> gcloud login whenever it is set, so a shell that inherited it would do the
> entire Meta dance and be refused at the final store — after the one-hour
> token is spent. The script now checks this **first** and stops in two seconds
> with the fix, before contacting Meta at all, so a wrong shell costs you
> nothing. It prints `0/4  checking these credentials can store a secret…`.
>
> If it says **"no usable Google credentials"**, this machine has no
> application-default login yet. Do it once:
>
> ```
> gcloud auth application-default login
> ```
>
> The check only ever *stops* on a definite no. If it cannot reach IAM or
> Secret Manager at all it prints a `⚠` and carries on, because a convenience
> check that blocks setup for unrelated reasons is worse than no check.

It exchanges the one-hour token for a 60-day one, reads your Page from that,
takes the Page token — **which does not expire, because it was minted from a
long-lived user token** — finds the Instagram account connected to that Page,
proves the token can actually reach Instagram publishing, and only then stores
three secrets in Google Secret Manager.

Nothing is ever printed. Not the short-lived token, not the long-lived one, not
the Page token.

*Worked when:*

```
node scripts/social/meta-token.mjs --check
```

prints your Page name and an Instagram account id.

### If it ever breaks

Every post fails with a `[190]` error in `logs/social-publish.log` if the token
is revoked — you change your Facebook password, or remove the app. The fix is
to run 3a step 5 and 3b again.

---

## 3c. Facebook stories — WIRED UP 2026-08-27

Instagram stories always worked. Facebook stories did not, and the failure was
quiet: `publishFacebook` had no notion of format, so every story-format post
went to the **Page feed** as an ordinary timeline post with 9:16 artwork.

Facebook's stories are a separate API, now wired up and confirmed against the
live Page — a photo story and a video story were both published and both read
back from `GET /{page}/stories` as `status: "published"`.

Nothing to do here. It needs no extra scope: the same Page token already in
Secret Manager posts them.

---

## 4. TikTok — the poster (14 Nov 2026)

**Current way:** `scripts/social/tiktok-poster.mjs`, launchd `com.marathon.tiktokposter` (plist beside it).
It posts every past Instagram/Facebook post to @marathon.club7, one per family (a feed post and its story
twin, or a reel and its story twin, go once): **videos first** (oldest first; they were paid for), generated
studio photos once no video is left (Junid, 18 Dec 2026; was photos first), **no stories** (a family made only of stories is skipped; a story twin still gives its feed post the
9:16 render). 6 a day: 3 from 08:30 and 3 from 18:30 SAST, 15-20 minutes apart. New posts join by themselves.
**Source rule (Junid, 18 Dec 2026, standing):** only the content generated for social media (files under
`aiStudio/social/` in the project bucket: the generated reels and studio pictures Instagram/Facebook post from).
Never a photo from the app's product gallery: `tiktokSource.mjs` keeps such an item out of the queue
(`buildQueue`) and the poster refuses it again right before any download. The "fresh supply" built from gallery
photos (S103) is removed. Stock is not a filter; the caption shows a price only when there is a live one, and a
picture or reel whose drawn price is not the live price (or whose item has no live price) is held (`tiktokCheck.mjs`).

- **Retries:** a slot whose run stops on a short outage (Signal Studio not answering, TikTok 5xx/rate limit, a
  Storage download failing) runs again twice, 10 minutes apart, for the posts still owed. The audit refusal, a
  missing connection and spam limits are not retried within the slot (the next slot tries again).
- **Quiet rule:** WhatsApp to Junid (Jamie relay, `127.0.0.1:8789/alert-junid`) only for a real failure, each kind
  at most once a day: the account was connected and is not any more; Signal Studio silent on two runs in a row; a
  post FAILED at TikTok or its outcome is unknown; the run crashed. Never for the audit refusal, for waiting on
  the first connection, or for an empty queue. Memory: `~/.marathon-tiktok/alerts.json`.
- **While the audit is pending** (28 Nov 2026): TikTok refuses every post to a public account. Each slot still
  runs, logs the refusal (nothing counted) and checks the slot's next picks (download, fit, probe) so the queue
  is known to be ready. The first post TikTok accepts publicly flips Signal Studio to audited and the log says
  "TikTok audit has passed"; from then on posts go out PUBLIC_TO_EVERYONE with no change here.

- It posts through **Signal Studio** (`~/marathon-photo-service`, `src/social/local.ts`): Signal Studio
  owns the TikTok app (Production keys) and the verified `/studio/` URL prefix TikTok pulls media from.
  The poster uploads the bytes to `127.0.0.1:8796` with `SIGNAL_LOCAL_POST_TOKEN` from `~/.env`;
  Signal Studio never reads Firebase.
- This script READS `social_posts` only. Its ledger is `~/.marathon-tiktok/ledger.json`; anything that
  reached TikTok, or may have, is never posted again. Logs: `logs/tiktok-poster.log`. Failures also show
  in Signal Studio's daily report ("TikTok local poster").
- Privacy: the most public level `creator_info` allows; SELF_ONLY until TikTok passes the app's audit,
  then PUBLIC_TO_EVERYONE by itself. Logged per post.
- Not connected: one log line, exit 0. Connect link: on the mini,
  `curl -s -X POST -H "authorization: Bearer $SIGNAL_LOCAL_POST_TOKEN" http://127.0.0.1:8796/tiktok/connect-url`
  (one hour, one use), sign in as @marathon.club7, tap "Yes, connect".
- `--dry-run` shows the queue and the next six; `--kickoff 3` posts three now.

### Connect + test, 28 Nov 2026 (Signal Studio app 7708075265691551752, live in production since 26 Nov)

- Account: **@marathon.club7** ("Marathon Club"), the account Junid created on 14 Nov 2026, not
  concreteworldofficial. It was connected through Signal Studio's Login Kit, but under the app's **sandbox**
  keys (`SIGNAL_TIKTOK_SANDBOX_*` in `~/.env` override the production pair). Signal Studio now uses the production
  keys (client key `aw41…`), so the account has to authorise once more. Junid got a 7-day link on WhatsApp
  (`POST 127.0.0.1:8796/tiktok/connect-link`).
- `creator_info` for @marathon.club7: privacy options `PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, SELF_ONLY`,
  max video 3600 s. The account is **public** (Junid, 15 Nov: it stays public).
- **Test Direct Post, 28 Nov 2026 09:07 SAST** (`tiktok-poster.mjs --kickoff 1`, photo family
  `-P-kT7-0JLXPAUPMp5J9`): TikTok refused the init for `PUBLIC_TO_EVERYONE` and again for `SELF_ONLY` with
  `unaudited_client_can_only_post_to_private_accounts` ("Please review our integration guidelines at
  https://developers.tiktok.com/doc/content-sharing-guidelines/"). **Nothing was created**, so there is no publish
  id and no privacy status to query. The ledger is unchanged.
- What that means: until the Direct Post audit passes, TikTok accepts posts from Signal Studio **only for private
  accounts**, and then only as SELF_ONLY. A public account like @marathon.club7 gets nothing at all, not even
  private posts. The same app does post to a private account: @signalstudio.demo got a live SELF_ONLY Direct Post
  on 28 Nov 09:23 SAST (`PUBLISH_COMPLETE`, recorded for the audit video).
- Higgsfield's TikTok publishing is no bridge: its only connected account is concrete-world, and every Higgsfield
  publish needs a person to review and submit TikTok's form, so it cannot run on a schedule.

The section below is the history of why this took a separate app.

## 4a. TikTok — before 14 Nov (history) — honestly, not yet

TikTok is **not** posted by the scheduler, and the queue records it as *skipped*
with the reason on every run rather than claiming otherwise. Two routes exist
and neither is available to an unattended job today:

- **The Higgsfield connection can genuinely publish** — but only through the
  Higgsfield MCP tools inside a Claude session. There is no HTTP endpoint a
  script on the Mac mini can call. On top of that, **no TikTok account is
  connected to the workspace at all** (checked 2026-08-22: `tiktok_accounts`
  returned an empty list). Connecting one is a browser OAuth you do once, from a
  Claude session, via `tiktok_connect`. Note that TikTok only accepts media from
  a verified source domain, so each post's images must be imported to Higgsfield
  first — our JPEGs are the right format (TikTok rejects PNG).
- **TikTok's own Content Posting API** is the right long-term answer and needs
  an app on TikTok for Developers with the `video.publish` scope. That scope is
  granted only after an **audit** — a real review with a demo video and a
  privacy policy, not a credential to paste.

In the meantime:

```
node scripts/social/tiktok-handoff.mjs
```

lists exactly what is approved, due and waiting for TikTok, in a form a Claude
session can publish. Mark one done with `--mark <postId> --url <permalink>`, and
the publisher stops listing it.

---

## 5. Install the schedule on the Mac mini — DONE 2026-08-23

Three posts a week: **Monday, Wednesday and Saturday at 18:00 SAST**. Those three
times are in the plist AND in `SLOT_DAYS` / `SLOT_HOUR_SAST` in
`src/components/social/socialCore.js` — the queue shows those slots and the
generator assigns them. A test pins the plist and the code to the same days and
hour, so they cannot drift apart silently.

**Installed and loaded on 2026-08-23.** Nothing to do here unless you are
re-installing after a new merge.

### Install or update it — one command

```
ssh marathonclub@100.64.186.78
bash ~/marathon-social/scripts/social/install-on-mac-mini.sh
```

It is idempotent: run it again after any merge to pull the new code and reload
the agent. Re-running posts nothing.

> **Do not install this by hand with `cp` + `launchctl load`.**
> The committed plist names `/Users/marathonclub/marathon-store-app` — the
> **Shopify reconciler's** checkout, which runs against the live shop every two
> minutes. Copying it verbatim would point the publisher's `WorkingDirectory`
> at that directory. The installer exists to rewrite every path to
> `~/marathon-social` and to resolve the node interpreter on the machine
> itself, and it refuses rather than installing something wrong.

### Where it actually lives

| what | where |
|---|---|
| the clone | `~/marathon-social` (**not** `~/marathon-store-app`) |
| the agent | `~/Library/LaunchAgents/com.marathon.socialpublish.plist` |
| node | `/opt/homebrew/bin/node` — Apple silicon; `/usr/local/bin/node` does not exist |
| the readable log | `~/marathon-social/logs/social-publish.log` |
| launchd's own capture | `~/marathon-social/logs/social-launchd.{out,err}.log` |

`RunAtLoad` is deliberately **false**: loading the agent must never fire a post.
A missed fire (the mini was asleep) runs as soon as it wakes, so an approved
post goes out late rather than being skipped for the week.

**Why it survives a reboot:** the plist is in `~/Library/LaunchAgents`, which
launchd loads at GUI login; the mini has `autoLoginUser = marathonclub`, so that
login happens by itself; and the job is `enabled` in launchd's override database
(a *disabled* override persists across reboots and would silently kill it).

The service account at `GOOGLE_APPLICATION_CREDENTIALS` needs
**`roles/secretmanager.secretAccessor`** to read the Meta token — **granted**,
confirmed 2026-08-23. It is the same service account the Shopify reconciler
already uses.

### Check on it any time

```
ssh marathonclub@100.64.186.78 'launchctl print gui/$(id -u)/com.marathon.socialpublish | head -20'
```

`state = not running` between fires is correct — this is a scheduled tick, not a
server. What you want to see is `program = /opt/homebrew/bin/node` and the three
`calendarinterval` entries for Weekday 1, 3 and 6 at Hour 18.

More:

```
ssh marathonclub@100.64.186.78 'tail -f ~/marathon-social/logs/social-publish.log'
ssh marathonclub@100.64.186.78 'cd ~/marathon-social && node scripts/social/publish.mjs --status'
ssh marathonclub@100.64.186.78 'cd ~/marathon-social && node scripts/social/publish.mjs --dry-run'
```

`--status` prints `meta: ready` once step 3 is done and lists what is queued.
`--dry-run` says exactly what it would post, and posts nothing.

A quiet tick is one line in the log. A failure is bannered `✗✗ RUN FAILED`, and
consecutive failures are counted so an outage reads as an outage rather than a
quiet night.

### Stop it

```
ssh marathonclub@100.64.186.78 'launchctl bootout gui/$(id -u)/com.marathon.socialpublish'
```

---

## 5b. The alarm — INSTALLED 2026-08-27, nothing to do

The engine's worst failure is not an error, it is a quiet day. On 2026-08-27
every part reported success and the day's reel and three stories were never
made: Gemini answered 429 "prepayment credits are depleted" six times into a
log nobody was reading. The launchd agent was alive, the token was valid, no
post was marked failed, and one leftover post published at 11:00 — so
"did anything post today?" would have said yes.

`socialHealthScan` (Cloud Function, hourly 07:25–22:25 SAST) now assesses the
day on four independent questions, any one of which raises the alarm:

| # | question | catches |
|---|---|---|
| 1 | did the 06:00 generator run, and make what the policy asked for? | the 2026-08-27 failure |
| 1b | did each SURFACE get what the day owed it — 2 reels **and** 2 stories? | a run that made both pictures and twinned neither |
| 2 | is anything approved, due and 20+ minutes late? | a publisher that has stopped |
| 3 | was anything owed today, and did nothing publish? | total silence |
| 4 | has the Mac mini ticked in the last 15 minutes? | a dead launchd agent, *before* the day is lost |

**Updated 2026-09-19 for the two-reels rhythm.** Check 1 counts GENERATIONS;
check 1b counts POSTS, and since a reel's story is free those are no longer the
same number. The retired photo and standalone-story slots owe **nothing**, so
they cannot alarm — the obligation is derived from the policy, so putting a
time back in the Policy tab turns its check back on the same day.

**And these now reach your phone, which they did not before.** Only `silent`
sends an email, and "the 06:00 generator made nothing" used to be graded
`degraded` — which is how the 2026-09-13 outage ran for six days with the
backlog still draining and nothing saying so. A generator that made nothing,
and a surface that is short, are both `silent` now. See
`SOCIAL-OUTAGE-2026-09-13.md`.

**The alarm arrives as an email to junidmoh@gmail.com**, sent by Google Cloud
Monitoring off a log-based metric — not by this project, and not by the Mac
mini. That separation is the point: an alarm running on the same machinery as
the thing it watches is not an alarm.

One email per distinct problem per day, not one per hourly run — the day's
record carries the signature of what was last alerted on, so a day that gets
*worse* sends a second email and a day that stays the same does not.

Check it, or reinstall it after a change:

```
node scripts/social/install-social-alarm.mjs --verify   # assert, change nothing
node scripts/social/install-social-alarm.mjs            # create / update (idempotent)
node scripts/social/install-social-alarm.mjs --test     # send a real test email
```

The full verdict for any day is in RTDB at `/social_health/days/<date>`, and
the publisher's heartbeat at `/social_health/publisher`. Both are written by
the Admin SDK and need **no database rule** — nothing in the browser reads
them today. If a screen is ever built on them, this is the rule and it goes in
**Firebase console → Realtime Database → Rules**, as one new top-level key:

```json
"social_health": {
  ".read": "auth != null && root.child('users').child(auth.uid).child('stockRole').val() === 'admin'",
  ".write": false
}
```

`".write": false` is deliberate: only the Admin SDK writes here, and it bypasses
rules. A browser must never be able to forge a healthy day.

### Why not WhatsApp

It was the first choice and it cannot carry this. Meta accepts a free-form
WhatsApp message only inside a 24-hour window the *recipient* opens, which no
unattended alarm can depend on. The alternative — a new approved template —
needs the WhatsApp Business Account id, and checked on 2026-08-27: the
whatsapp system-user token holds `whatsapp_business_management` but not
`business_management`, and the Meta Page token holds `business_management` but
not `whatsapp_business_management`. Neither can enumerate the WABA, so no
combination of the credentials this project already has can create one.

---

## 5c. Every story is on the feed too — LIVE 2026-08-27

Owner brief: *"post all the stories on feeds as well, same picture should be
posted both places."*

Every story now writes a **second post record** with format `feed`, carrying
**the identical picture** — the same Storage URL, not a re-render — scheduled
at the same minute, going to Instagram and Facebook both.

With the default policy that makes a day look like this:

| policy slots | on the feed | on stories |
|---|---|---|
| 2 reels | 2 reels | — |
| 1 photo | 1 photo | — |
| 3 stories | **3 photos** (the twins) | 3 stories |
| **6 slots** | **6 posts** (4 photos + 2 reels) | **3 stories** |

**Six slots, nine posts.** The cost does not change: the autopilot makes one
image per slot, and a twinned story's image is paid for once and used twice.
(Slots, not "images paid for": the *manual* Generate tab can also make a "new
arrivals" post, which reuses photographs the storefront already has and
generates nothing. The autopilot never picks that kind.) The twin adds one caption call, a few
hundredths of a cent — a story shows no caption and skips the model entirely,
but a feed post does show one, so the twin gets a real one and the story keeps
its plain line.

This is why the **Policy tab still reads "1 photo"**. It counts *slots*, not
what lands. The screen now spells out what those slots produce, underneath the
total — and if the twin is ever switched off, that sentence changes with it
rather than promising copies nobody is making.

### Why the same picture and not a 4:5 re-render

Instagram's feed used to refuse anything narrower than 4:5, which would have
forced a crop of the 9:16 story artwork and could have cut a product in half.
Measured against the live account on 2026-08-27: a 9:16 feed container is
**accepted**, and Instagram's own CDN serves the published image back at
**1072x1920** — not cropped. So there is nothing to re-render.

The one real consequence: Instagram's **grid thumbnail** is at most 4:5, so a
9:16 post is centre-cropped in the grid and whole when opened. That is
inherent to putting a story-shaped picture on a feed, not a fault in the code.

### Turning it off

Set `STORY_ALSO_POSTS_TO_FEED=false` in `functions/.env`, then redeploy
`functions:socialDailyAutopilot` and `functions:generateSocialPosts`. A
build-time flag, the same convention as `SOCIAL_AUTOPILOT_ENABLED`.

`socialCore.js` carries a **mirror** of the same flag, which is what the Policy
tab reads to describe the day — the browser never creates a twin. Turn the
backend off and flip the mirror too; `socialFormat.test.js` pins the two
literals together and fails until you do.

### The two records are independent

They share the picture, the slot, the products and the platforms. They do NOT
share the caption, the status, or the retries — either can be edited, held or
thrown away in the queue without touching the other. The twin carries
`twinOf` and the story carries `twinId`, so the pair is always findable.

---

## 5d. TWO REELS A DAY, EACH ALSO A STORY — LIVE 2026-09-19

Owner brief: *"two reels a day only, each one also posted as a story. No feed
photo posts, no separate story generations. Cost minimisation is the point."*

The day is now:

| what | when (SAST) | generated | encoded |
|---|---|---:|---:|
| Reel | **12:00** | 1 image | 1 video |
| Story (the reel's twin) | 12:00 | — | — |
| Reel | **19:00** | 1 image | 1 video |
| Story (the reel's twin) | 19:00 | — | — |
| **the day** | | **2 images** | **2 videos** |

**Two generations, four posts.** The story is not a second picture and not a
second encode: it is the reel's own mp4, sent again to a different surface.
The twin record carries `videoFrom` — the reel's post id, never a URL,
because at 06:00 the video does not exist yet — and the publisher resolves it
on the Mac mini. Whichever of the pair the tick reaches first pays the encode,
stores the file on the **reel's** record, and the other reuses it.

**12:00 and 19:00**: lunch, and after supper. The two windows a South African
audience is on a phone rather than at work or in traffic. The old 08:00 slot
competed with the commute and 18:00 with it in the other direction.

### The feed photo and the standalone stories are OFF, not gone

Nothing was deleted. Both are switched off **by config**, in the place that
config lives — `/social_policy`, which is the **Policy tab** in the Social
screen. `photos` and `stories` simply ask for no times.

To bring either back: add a time in the Policy tab. That is the whole
procedure — no code change, no deploy. `DEFAULT_POLICY_TIMES` in
`functions/index.js` carries the same empty lists for a fresh install, and the
saved policy wins over it.

> RTDB cannot store an empty array — it deletes the key — so a saved policy
> with no photos comes back with `photos` **absent**, not as `[]`.
> `asRtdbList` already reads that as zero. "Switched off" and "never
> configured" are distinguishable only by whether a `/social_policy` record
> exists at all.

### Turning the story twin itself off

Set `REEL_ALSO_POSTS_TO_STORY=false` in `functions/.env`, then redeploy **all
three** by name:

```
firebase deploy --only functions:socialDailyAutopilot,functions:generateSocialPosts,functions:socialHealthScan --project marathon-club
```

A build-time flag, the same convention as `SOCIAL_AUTOPILOT_ENABLED` and
`STORY_ALSO_POSTS_TO_FEED`.

> **`socialHealthScan` is not optional in that list, and neither is it for
> `STORY_ALSO_POSTS_TO_FEED`.** Each function carries its OWN copy of the
> build-time env. The scan derives the day's obligation from these flags, so a
> flag turned off in the generator but left on in the scan makes the watchdog
> demand stories nobody is making — an email a day, for ever, about a decision
> somebody took deliberately. That is precisely the alarm-fatigue this file
> spent §5b arguing against.

`socialCore.js` carries a **mirror**, which is what the Policy tab reads to
describe the day. Turn the backend off and flip the mirror too;
`socialFormat.test.js` pins the two literals together and fails until you do.

### What has to be deployed, BY NAME

Functions are shared with `marathon-pos-app`. **Never** a bare
`firebase deploy --only functions` — it would redeploy that repo's functions
from this repo's source.

```
firebase deploy --only functions:socialDailyAutopilot,functions:generateSocialPosts,functions:socialHealthScan --project marathon-club
```

All three, and each for its own reason:

| function | why |
|---|---|
| `socialDailyAutopilot` | makes the story twin, and holds the generation cap |
| `generateSocialPosts` | the Generate tab shares `generateOnePost`, so it shares both |
| `socialHealthScan` | judges the day on the new per-surface obligation |

The publisher is not a function — it runs on the Mac mini and is updated with
`bash ~/marathon-social/scripts/social/install-on-mac-mini.sh` (§5).

### The live policy record is the switch

`DEFAULT_POLICY_TIMES` applies only when **nothing has ever been saved** to
`/social_policy`, and something has. The live record is what the autopilot and
the health scan both read, so the rhythm is not live until that record says:

```json
{ "reels": { "times": ["12:00", "19:00"] } }
```

with `photos` and `stories` **absent** — which is what RTDB stores for an empty
list. Set from the **Policy tab**, or written directly. Until it is, the
deployed code will go on making the old six-slot day.

### Facebook gets the same rhythm

Both platforms are on every post, as before. A reel goes to the Page as a
video and the twin goes to `/{page}/video_stories` — the story endpoints wired
up in §3c, which already handle video. Nothing platform-specific changed.

---

## 5e. WHAT IT COSTS, AND THE CAP THAT BOUNDS IT — 2026-09-19

### Measured, not estimated

`POST_KINDS` says `$0.134` a generation. That is the documented flat rate;
what is actually billed comes off Nano Banana Pro's output tokens, and the
autopilot records the real figure on every run. Four consecutive full days
from `/social_autopilot_log`:

| SA date | generations | charged |
|---|---:|---:|
| 2026-09-08 | 6 | $0.9461 |
| 2026-09-09 | 6 | $0.9565 |
| 2026-09-10 | 6 | $0.9551 |
| 2026-09-11 | 6 | $0.9408 |
| **total** | **24** | **$3.7985** |

**$0.1583 a generation.** Use this number, not $0.134.

### Before and after

| | generations/day | per day | per month (30.44d) |
|---|---:|---:|---:|
| **Before** — 2 reels, 1 photo, 3 stories | 6 | $0.950 | **$28.91** |
| **After** — 2 reels, each also a story | 2 | $0.317 | **$9.64** |
| At the hard cap, every day | 4 | $0.633 | $19.27 |

**About a third of the cost, for four posts a day instead of nine.** The
saving is not fewer posts, it is fewer *pictures*: a story used to be its own
generation, and now it is a video that already exists.

**Captions are NOT in those figures.** `costUSD` on a post — and therefore
`estCostUSD` on the day's run record — is the Gemini image spend and nothing
else; `writeSocialCaption` calls Anthropic and returns no cost, so none is
recorded. It is a small, separate line on a different bill: one short call per
post that can actually show a caption, which is **two a day** now (one per
reel) against about six before. A story never calls the model at all — it has
nowhere to display a caption.

The ffmpeg encode is free either way: it runs on the Mac mini, and the story
reuses the reel's file rather than encoding a second one.

### The hard cap: 4 image generations a calendar day (SAST)

`MAX_IMAGE_GENERATIONS_PER_DAY` in `functions/lib/social-budget.cjs`.

- **Durable.** One RTDB counter at `/social_generation_budget/{SA date}/count`,
  incremented in a transaction. It is in the database, so a restarted or
  recycled Cloud Function instance sees it.
- **Shared.** The 06:00 autopilot and a Generate-tab run at 06:01 are two
  processes on one budget. A per-process cap would be four *each*.
- **Retries count.** The unit is reserved *before* the paid call, never after
  it — a generation that succeeds at Gemini and then dies on the upload has
  still spent the money, and that is exactly the failure that retries.
- **It fails closed.** If the counter cannot be read, the honest answer is "I
  do not know what has been spent today", and the safe reading of that is the
  cap. A cap that fails open is not a cap.
- **At the cap it skips and says so** — in the run's `skipReasons`, so the
  reason is in the database rather than only in a log.

The counter needs **no database rule**: nothing in the browser reads or writes
it, and the Admin SDK bypasses rules. If a screen is ever built on it, this is
the rule and it goes in **Firebase console → Realtime Database → Rules** as
one new top-level key:

```json
"social_generation_budget": {
  ".read": "auth != null && root.child('users').child(auth.uid).child('stockRole').val() === 'admin'",
  ".write": false
}
```

`".write": false` is deliberate, for the same reason as `social_health`: a
browser must never be able to forge a spent — or an unspent — budget.

---

## 5f. THE DAY: ONE REEL + ONE PHOTO POST; LOOKBOOK MON / WED / FRI — 2026-10-18

The day is **one reel (19:00) and one photo post (15:30)**, and each also goes out
as a story from the same file. That's **2 generations on a normal day**. The
12:00 reel is switched off in config, not deleted: `/social_policy/reels/times` is
`["19:00"]`, and the old slot is kept at `reels/disabledTimes`. Put `12:00` back
in the Policy tab to bring it back, with no deploy.

The photo post is made by `socialStillAutopilot` at **07:00 SAST**:

| day | what posts |
|---|---|
| **Mon, Wed, Fri** (`LOOKBOOK_DAYS`) | the Lookbook poster (`functions/lookbook/`): a head-to-toe outfit from live stock, one generated hero wearing those exact garments, everything else drawn in code |
| Tue, Thu, Sat, Sun | the existing designed still: `generateOnePost` single/story + its 4:5 feed twin, prompt and layout unchanged |

The day comes from the SA date's weekday, so a missed day never shifts the
week. **A lookbook day that fails any gate posts the current style instead.**
The gates are: no eligible outfit, no outfit whose TOTAL lands in **R1,400–R1,900**
(six rows, then five, then four are tried; prices are never altered), the hero
failing the no-text or model check, a hero under the model's native 4K, a
render error (including an upscaled hero or two crossing leader lines), or the
cap.

**Go-live rules (Junid, 19 Oct):** every row is the brand line + the product's
WEBSITE name (`shopify_publish/{pid}/cleanName`, brand stripped, style codes
removed). A product with no brand (or the till's placeholder brand "Jacket"),
no website name, a colour-only website name ("Jacket black") or one that is
just the inventory string re-dressed is not eligible. The model fills ~85% of
the hero height (prompt, then a crop that only ever scales down). Dots are
handed out top to bottom in row order and never cross. Every cut-out is
trimmed and fitted into the same padded box. Scene: concrete every lookbook
day (`LOOKBOOK_SCENES` default). The reason goes in `social_still_log/{date}`, and the next
lookbook is the next lookbook day. There's no regeneration on a failed text
check (`LOOKBOOK_HERO_ATTEMPTS=1`). Products used in the last 14 lookbooks sit
at `social_lookbook/history`. `social_lookbook/rotation` now only records the
day's `{lastDate, format}`.

**Switches** (build-time, `functions/.env`, then redeploy by name):

```
LOOKBOOK_DAYS=["mon","wed","fri"]           # the lookbook's days (the default); [] = never
LOOKBOOK_SCENES=["concrete"]                # the default; ["concrete","garden"] alternates
LOOKBOOK_ENABLED=false                      # current style every day
STILL_FORMATS=["current","lookbook"]        # the formats allowed; [] = no daily still
LOOKBOOK_HERO_ATTEMPTS=1                    # 2 = regenerate once on a failed text check
firebase deploy --only functions:socialStillAutopilot,functions:socialHealthScan --project marathon-club
```

**The cap (still 4 a day, unchanged):**

| day | generations |
|---|---|
| normal day (reel + current or lookbook) | **2 of 4** |
| lookbook fails a gate after its hero → current style | **3 of 4** |
| the reel needed a billed retry | **3 of 4** |
| both of the above on one Monday/Wednesday/Friday | 4 of 4 (worst case; still posts) |

**Per poster:** lookbook hero on Nano Banana Pro (`gemini-3-pro-image`, 9:16, 2K)
$0.13–0.17 measured, plus two claude-sonnet-4-6 vision calls (~$0.01) and one
caption call. About **R3.20** at R18/$. The current-style still is the same model
at the same size ($0.158 on 18 Oct, about **R2.90** with its caption).
`gemini-3.1-flash-image`, the pipeline's 5xx fallback, takes the same
reference images: one lookbook hero cost $0.089 on 18 Oct (about **R1.80**
per poster). See `scripts/social/lookbook-samples.mjs --engine flash`.

**Health:** `socialHealthScan` expects **exactly one reel and one photo post**.
A policy with any other reel count, or a switched-off still, is a reason on the
day record. It writes `social_health/days/{date}/still` =
`{planned, posted, fallback, gate, reason}` and
`counts.rhythm.{stillFormat, stillFallback}`. A fallback is `degraded` on its day
and on the day or two after. **Two lookbook days running that both fell back
page** (48 h after the first, or 72 h across a weekend). A still with no record by
07:40, or one that posted nothing, pages like a missed reel.

Layout sample without spending anything: `node scripts/social/lookbook-sample.mjs --compare`.
Real samples, posted nowhere, one generation each:
`node scripts/social/lookbook-samples.mjs --n 01 [--engine flash]` → `~/Desktop/lookbook-samples/`.

## 6. Day to day

App → **Social**.

- **Generate** — tick the post types, tap once. Every button shows what it
  costs. Your painted backdrop is the default; clean white has to be chosen and
  is for advertising.
- **Queue** — each item shows its picture, caption, platforms and slot. Approve,
  edit the caption, change platforms, reschedule, or throw it away. Approving
  does not post: it makes the item eligible for the next scheduled run.
- **Style library** — keep adding things you like.

### Cost per post

| post type | what is generated | cost |
|---|---|---:|
| Single product | one Nano Banana Pro scene | **~$0.134** |
| Flat-lay (3–5 products) | one scene | **~$0.134** |
| Full outfit (shoe/top/cap/fragrance) | one scene | **~$0.134** |
| New arrivals (carousel) | nothing — existing photos | **~$0.0004** |

The caption is a few hundredths of a cent on every type and is included above.
Three posts a week, all generated, is about **$1.60 a month**.

### Where things live

| what | where |
|---|---|
| Posts awaiting approval | RTDB `/social_posts` |
| Style reference index | RTDB `/social_style_refs` |
| Sell-through ranking cache | RTDB `/social_signal` (Admin-SDK only, no rule) |
| Style reference media | Storage `aiStudio/social/style-refs/` |
| Generated post images | Storage `aiStudio/social/posts/{postId}/` |
| Meta Page token, Page id, IG id | Google Secret Manager |
| Publisher log | `logs/social-publish.log` on the Mac mini |
