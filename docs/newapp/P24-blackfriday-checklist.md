# P24-blackfriday: independent check of products.bf and products.bf.candidates against today's cards

Checked on 24 Dec 2026, from the code only. No build or browser was run, so nothing here proves how a screen looks or moves.
Old side: src/components/blackFriday/BlackFridayScreen.jsx (drawing; engine BlackFridayScreen.engine.jsx) and
src/components/bfCandidates/BfCandidatesScreen.jsx (drawing; engine BfCandidatesScreen.engine.jsx); gates in src/App.jsx.
New side (line numbers at commit 91ab1c01): src/next/screens/P24-blackfriday.jsx (BF), P24-blackfriday-candidates.jsx (CAND),
P24-blackfriday-parts.jsx, -box.jsx, -generate.jsx, -approveall.jsx; host src/next/hosts/P24-blackfriday.jsx.
Fixes from this check: src/next/screens/P24-blackfriday-more.jsx (tested in P24-blackfriday-more.test.jsx). The P24 files
were being edited by their builder, so none was touched: **the lead wires the uses listed at the end.**

On the preview both screens show "Not tested yet" + "Open in the Current App" (parts.jsx NotOpened, host `tested("bf.open")` /
`tested("bfc.open")`) until their opening writes are tested. That is intended; everything below is what is drawn when open.
Every write button is drawn off with "Not tested yet" (Act / guard / tested); Generate, Find online, Repost, Done approving,
Scheduling saves, a sale price and Replace photo stay off even in the made-up build (KEEP_OFF).

Legend: **yes** = shown, **GAP→fixed** = missing, fixed in P24-blackfriday-more.jsx, **GAP: needs the lead** = needs logic
or a lift, **note** = differs on purpose or could not be checked here.

## A146 / A142 Routes and who may open
| Today | New | |
|---|---|---|
| #black-friday, super-admin only, else sign-in (App.jsx:13030-13033) | registry.js:70 card black_friday; access.js:32 black_friday: owner | yes |
| #bf-candidates, super-admin only (App.jsx:13014-13017) | registry.js:71 card bf_candidates: owner | yes |
| onExit back home | Page back | yes |

## C286 Black Friday card
| Today | New | |
|---|---|---|
| ← Back | Page back | yes |
| Title "Black Friday 🔥" | BF:50 "Black Friday" | note: no emoji (kit titles) |
| House Styles link (always) | BF:47, :52, only when products.settings.styles is in the app | note: other package; shows once it lands |
| ↻ Refresh, off while busy | BF:53 | yes |
| Pull to refresh, "↓ Pull to refresh" / "Release to refresh" | BF:57 | yes |
| "Loading…" before the first list | BF:42 SkeletonRows | yes |
| Load failed before any list (error + Retry in the float) | BF:42 State "Could not load the list" + Try Again | yes |
| Totals "To review n · Approved n · Posted n · AI spend R…", " · updating…" | BF:58 | yes |
| Select / Done | BF:54 (off until "bf.select" is tested: it saves the ticks) | yes; note: off on the preview |
| Tabs New Arrivals / To review / Approved / Posted with counts | BF:59-60 Segmented ("New" for New Arrivals) | yes; note: shorter word to fit four segments |
| Recovered ticks "<label> (n)", "All ticked. Untick any mistakes, then Approve all.", Show only these / Show all | BF:85-89 | yes |
| Approved: "Approved photos post only when you tap Done approving", " · posting is OFF", Scheduling | BF:90-94 | yes |
| "Loading the latest list…" / "Could not load the latest list. Trying again…" (never empty on a cached list) | BF:106 | yes |
| na-empty "No New Arrivals waiting — everything uploaded in the past 20 days [or received …] has been approved or rejected." | BF:107 State title + text | yes |
| Posted: "Already posted to the groups — never posted again unless …" | BF:108 | yes |
| posted-empty "Nothing posted yet." | BF:109 | yes |
| Blocks with titles and (total): New Arrivals (naTitle), No price…, New Arrivals, Normal, Posted newest first, 30+ on hand, 13–29 on hand, Under 13 | BF:118-132 LongList sections | yes |
| Approve all 30+ (n), To review, off while busy; note "Not every 30+ product could be loaded — nothing approved. Tap again."; undo toast "Approved n with 30+" | BF:102 ApproveAll30, drawn with no `lift` | **GAP: needs the lead**: the tap is an inline closure in today's drawing (BlackFridayScreen.jsx:517); makeApproveBig is not in BlackFridayScreen.engine.jsx on this branch, so the row says "Not ready yet". Land S145L's lift, then `<ApproveAll30 E={E} lift={makeApproveBig} />` at BF:102 |
| "Loading more… (x of n)" | BF:66 | yes |
| Show under 13 (n to review / n), clears ticks | BF:101 SwitchRow | yes |
| Under 13 "Loading…" | BF:110 SkeletonRows | yes |
| Rejected (n), each "undo" | BF:236-245 (Show/Hide, Undo; off until "reset" tested) | yes |
| Replace photo file input | BF:69 | yes |

## C287 BF product row
| Today | New | |
|---|---|---|
| Thumb "Photos of <name>", opens the viewer; off in Select and when settled | BF:146-148 | yes |
| Badges YOURS / WEB / AI, house style, "Blurred bottom", "n photos" (on the thumb) | BF:141-142, :155 (one text line) | yes; note: words under the name, not on the photo |
| Generating overlay text | BF:156 | yes |
| Name; price · total stock · New | BF:150-151 | yes |
| Uploaded <day>; received at Central (amber on restock); sizes | BF:152-154 | yes |
| "Photo changed — approve again" | BF:157 | yes |
| Failed line "… · tap to retry" is a button (on.retry: Generate with the last box) | BF:158 plain text, no "tap to retry", no tap | **GAP→fixed** (BfFailedLine) |
| Posted n× · last · groups; Posted | BF:159-161 | yes |
| Being sent / "Delivery not confirmed since … · Repost to send again" | BF:162-164 | yes |
| Website status line (always one line on Approved/Posted) | BF:165 | yes |
| "Repost queued — posts today" | BF:166 | yes |
| Settled: label (red for Rejected), Undo / Undoing…, "Changed — tap the bar at the top to update" | BF:167-171 | yes |
| Approve; "No price, set price first"; Back to review; Repost; Remove; Reject; Use current photo; Use AI photo | BF:174-181 | yes (off until tested) |
| Remove's hint "Back to To review — it is not posted" (title) | — | note: a hover hint; touch never shows it |
| Generate / Regenerate [from your photo] | BF:182 | yes (off) |
| Find box / Upload box (tools strip, and Approved rows) | BF:183 BfBoxTools | yes |
| Replace photo, Find online | BF:184-185 | yes (off) |
| Tap row in Select mode ticks it; long press opens quick actions | BF:144-145 | yes |

## C288 Float stack
| Today | New | |
|---|---|---|
| Review new photos (n); "n being made — you can close the app"; ↑ new rows bar; Update ready …; error + Retry; note + ✕; toast + Undo | BF:364-380 | yes |

## C289 Selection bar
| Today | New | |
|---|---|---|
| "n selected" / progress, "saving…" | BF:389 | yes |
| Approved: Remove; Posted: Repost; else Approve / Approve all, Generate (off when nothing can be made), Reject; Clear | BF:391-402 | yes (off until tested) |

## C290 Quick actions (long press)
| Today | New | |
|---|---|---|
| Name; Generate/Regenerate (not on Approved); Approve (To review / New Arrivals, priced); backdrop closes | BF:248-255 ActionSheet | yes |

## C291 Photo viewer
| Today | New | |
|---|---|---|
| Name, price · position · "new photo being made", ✕ | BF:278-280 Cover | yes |
| Original | generated side by side, tap to zoom; single photo tap to zoom; swipe = next product | BF:281-291 | yes |
| ‹ › this product's photos, "label · i/n · showing", page url | BF:292-299 | yes |
| Message (amber) | BF:301 | yes |
| Use this photo | BF:302 | yes (off) |
| "No price, set price first" | BF:303 | yes |
| Regenerate / Generate / Queued… | BF:304 | yes (off) |
| Approve / "Approved ✓" | BF:305-306 | yes |
| ‹ previous product (only when there is one), "Next ›" | BF:308-309 "Previous" / "Next product", always drawn, off at the ends | note: clearer words, same taps |

## C292 Zoom
| Today | New | |
|---|---|---|
| ✕, pinch, double tap, pan | BF:320-331 Cover + useBfZoomEngine | yes |

## C293 Find online
| Today | New | |
|---|---|---|
| "Find online · <name>", ✕ | BF:339-340 Sheet | yes |
| "Searching the web for this exact product… (about 20 seconds)" | BF:341 | yes |
| Error | BF:342 Warn | yes |
| "Searched: … Tap the photo to use — nothing is used until you tap one." | BF:343 | yes |
| "No photos of this product were found online. Try Replace photo instead." | BF:344 | yes |
| Candidates: photo, site, w×h / "Saving at full size…" | BF:345-354 | yes (off) |
| Google suggestions iframe | BF:357 | yes |

## C294 Scheduling
| Today | New | |
|---|---|---|
| "← Approved", title "Scheduling" | BF:217 "Back to Approved" | yes; note: no "Scheduling" heading |
| "The posting brain has not reported yet." | BF:218 | yes |
| Posting ON/OFF + Turn on / Turn off (role=switch) | BF:221 SwitchRow "Posting" | yes (off); note: the switch shows on/off instead of the words |
| Same-day / 08:00–20:00 line | BF:220 | yes |
| "Today: posted · remaining · photos" | BF:222 | yes |
| Posting times · "set by the same-day pace"; "No posting windows left today."; size, "✓ sent" | BF:224-225 | yes |
| A slot time is a button that opens a time box (08:00–19:45, 15 min), saved on leaving it (not same-day) | BF:225 plain rows | **GAP: needs the lead**: the save (api.brainSlot) is an inline closure in today's drawing (BlackFridayScreen.jsx:430); lift it, then draw the time box. Stays off anyway (KEEP_OFF "schedule") |
| Max per window: "n photos per album", number box 5–30, Save (off unless 5–30 and changed), "5–30. The poster also lowers it…" | BF:227-229 only the size | **GAP→fixed** for the box and Save (BfMaxPerWindow); **needs the lead** for the save itself (api.brainAlbumMax closure at BlackFridayScreen.jsx:444, to lift and pass as `onSave`); until then Save stays off |

## C295 Done approving
| Today | New | |
|---|---|---|
| Arm then tap again (post / pause / resume), label, status, "Pressed. Waiting: …", "Last pressed … Anything approved after that waits for the next press." | BF:195-208 | yes (off) |

## C282 BF Candidates
| Today | New | |
|---|---|---|
| Back; title; "Old stock that isn't selling · in-store sale only" | CAND:32 | yes |
| Refresh (off while refreshing); Select / Cancel (clears ticks) | CAND:34-35 | yes |
| "🔥 <ends line>", Extend all (off with nothing on sale), "n on sale" / "nothing on sale yet" | CAND:42-43 | yes |
| Store re-tag lists link | CAND:29, :44, only where P01's screen exists | note: other package |
| Posting banner | CAND:41 group footer | yes |
| End passed: "That date has passed. New sales end at 23:59 on" + date | CAND:47-51 | yes |
| Tabs Clothing / Sneakers / On sale (counts); clears ticks | CAND:37-38 | yes |
| In store since (not On sale) | CAND:45 | yes |
| Error + Try again (no rows: inline; rows: floating) | CAND:52, :217 | yes |
| "Loading…" | CAND:53 | yes |
| "Showing the last list; checking for changes…" | CAND:216 | yes |
| Empty: On sale / not built / "Nothing in X has stock on hand…" + ledger date | CAND:54-59 | yes |
| Show more (n more) | CAND:65 | yes |
| "List built …" | CAND:66 | yes |
| Removed (n) | CAND:67 | yes |
| New rows bar "n new, tap to show"; toast (6 s) | CAND:215, :218 | yes |
| Toast, new rows bar, stale line and error also show **while Select is on** (today: above the Select bar) | CAND:212 hides the float while selecting | **GAP: needs the lead**: after "Put n on sale" in Select mode the result message is never seen. One-word edit in CAND:212: drop `C.selecting \|\| ` (the kit float sits above the footer; check once in a browser) |
| Select bar: n selected, Select all n (max), one price box, Put n on sale, Extend, Not for sale | CAND:140-158 | yes (off) |
| Price warning sheet: title, list (12 + "and n more"), all-selected line, "Nothing has been saved yet.", Go back, "Save at R… anyway" | CAND:161-179 | yes; note: title shortened to "Not Lower Than the Stock Price" |

## C283 BF candidate row
| Today | New | |
|---|---|---|
| Tick box in Select | CAND:91 | yes (hidden on a settled row) |
| Photo / "No photo: it won't post" | CAND:92 | yes |
| Name; on hand / "Not on the candidates list any more"; in since / arrived …; Last received / first arrived; "Judged on the n older units…"; Stock · Retail; locations | CAND:94-99 | yes |
| On sale line: price · until · Posted / "No photo: not posting" / waiting / "Queued to post" | CAND:100 | yes |
| Row dimmed while busy | — | note: buttons go off; the row is not dimmed |
| Price box (Enter puts on sale), Put on sale / Edit price (off until typed), Extend, Remove from sale, Not for sale | CAND:109-113 | yes (off) |
| Making…; Failed: reason, Retry, Replace photo | CAND:116-121 | yes (off) |
| Use current photo, Generate / Regenerate, Replace photo, "Already posted; …" / "Posting with the photo shown" | CAND:124-127 | yes (off) |
| Find box / Upload box (not clothing, api.boxFind), "Generate with this box" for shoes | — | **GAP→fixed** (CandBoxTools) |
| Settled label ("On sale ✓", "Off this list"), Undo on "Not for sale ✓" | CAND:101-105 | yes |

## C284 Sheets
| Today | New | |
|---|---|---|
| Extend this sale / all n sales: date (23:59), min today, Cancel, Extend / working | CAND:182-191 | yes (off); Cancel = the sheet's close |
| Removed: Loading…, "Nothing removed.", each Undo, Close | CAND:194-205 | yes; Close = the sheet's close |
| Backdrop closes | Sheet | yes |

## For the lead: where each fix goes (one line each)
Add to both screens' imports: `import { BfFailedLine, BfMaxPerWindow, CandBoxTools } from "./P24-blackfriday-more.jsx";`
1. BF:158, replace the line with `<BfFailedLine r={r} gen={gen} still={still} onRetry={E.on.retry} />`
2. BF:228, replace the `<Row … data-testid="scheduling-max" />` with `<BfMaxPerWindow S={S} busy={E.busy} />` (add `onSave` after the brainAlbumMax lift)
3. CAND:125, after the Generate `<Act>`, add `<CandBoxTools r={r} C={C} />`
4. CAND:212 (needs the lead): drop `C.selecting || ` so messages show in Select mode
5. BF:102 (needs the lead): `<ApproveAll30 E={E} lift={makeApproveBig} />` once the lift is on the branch
6. BF:225 slot times (needs the lead): lift the brainSlot onBlur, then draw a time box

## Count
6 gaps found. 3 fixed in P24-blackfriday-more.jsx (failed-line retry, max-per-window box and Save, candidate Find/Upload box);
3 need the lead (Approve all 30+ lift, slot time edit lift + the album-size save, float hidden in Select mode).
Writes untouched: every new tap goes through tested/guard and stays off (Generate and Scheduling are KEEP_OFF).
