# P23-publish: independent check of products.publish and products.publish.detail against today's publishing screens

Checked on 24 Dec 2026, from the code only. No build or browser was run, so nothing here proves how a screen looks or moves.
Old side: ShopifyPublishTabs.jsx, ShopifyPublishView.jsx (ProductListRow, Thumb, StateChip, BatchPublishConfirmDialog, the detail gate),
ShopifyProductPage.jsx (NameProposalCard, PublishConfirmDialog), MediaStrip.jsx (Thumb), with their lifted .engine.jsx files.
New side: src/next/screens/P23-publish.jsx ("L:") and P23-publish-detail.jsx ("D:"), line numbers at commit ef6575c6.
Another helper is moving these two files' write switch to src/next/writes.js, so **no P23 file was edited**: the fixes are parts in
src/next/screens/P23-publish-more.jsx (tested in P23-publish-more.test.jsx), and the "Wire" section says which one line goes where.
Line numbers will move with that switch: find the line by the text quoted.

Legend: **yes** = shown, **GAP→fixed** = missing or different, part ready in P23-publish-more.jsx (lead wires it), **Needs the lead** = needs logic or another package, **note** = differs on purpose or could not be checked here.
Every writing control below is drawn OFF with "Not tested yet" (mayWrite/gate) until its same-writes job and review pass: checked for each, not repeated.

## C327 Marathon / Concrete tabs (ShopifyPublishTabs)
| Today | New | |
|---|---|---|
| Marathon; "Concrete · n" | L:125 Segmented, count | yes |
| Busy note (amber) when the publish target is held | L:126 | yes |
| Tab kept in sessionStorage marathon_shopify_tab; view remounted per tab | the lifted tabs engine in the host | yes (same code) |
| Concrete tab shows HouseStylePanel (House Styles button) under the tabs | not drawn | **Needs the lead**: it is P22's C302 (products.settings.styles). When P22 lands, a `SCREENS["products.settings.styles"] && app.access.canOpen(...) && <NavRow …/>` under the tabs when `T.tab === "concrete"`; today only owners see it (gate admin) |
| Title "SHOPIFY PUBLISHING" / "CONCRETE PUBLISHING" | L:169 "Online Shop" / "Concrete Online Shop" | yes |

## C328 Publishing list (ShopifyPublishView)
| Today | New | |
|---|---|---|
| ← Switch View | Page back / tab bar | note: the shell's way out |
| Search "Search the original name (as on the label)…" | L:132 | yes |
| Filter tabs (STATE_FILTERS) | L:133 | yes |
| Hidden-no-stock note, 1 / n wording | L:172 | yes |
| Department chips "All departments" + counts (Awaiting only) | L:141-146 | yes (kit rows with a tick) |
| Shelf chips "All <dept>" + counts, only when more than one | L:147-152 | yes |
| "Couldn't load the publishing pipeline: X" | L:175 State with X | yes |
| Section error + "Try again" when bodies failed | L:174 | yes |
| "Loading pipeline…" | L:176 skeleton | yes |
| Empty: search/department pick; "Nothing is on the shop yet."; "Nothing is waiting — every product is on the shop." | L:177-179 | yes |
| "Loading…" while bodies are pending | L:180 skeleton | yes |
| "n products · showing m" | L:183 | yes |
| "Select all shown" (only when something selectable) | L:184 | yes |
| "Show n more" | L:187 | yes |
| Batch notice with ✕ | L:173 (above the list; today below) | yes |
| Batch bar: "n of 25 selected", the cap note, Clear (off while busy), "Publish selected…" (off while busy or nothing to publish) | L:157-165 | yes |

## C329 Publishing row (ProductListRow, Thumb, StateChip)
| Today | New | |
|---|---|---|
| Row opens the product, Enter/Space | L:59 real button | yes |
| Checkbox, off when busy / blocked / at cap and not selected; dimmed when blocked | L:60-66 | yes |
| Checkbox title: the blocker, or "Selection is capped at 25 per batch" | no title | **GAP→fixed** (tickTitle) |
| Thumb: primary photo, else first publishing photo, else emoji | L:45-48 | yes (kit icon for the emoji) |
| Original name, state chip (7 states) | L:69, L:73 (CHIP) | yes |
| Effective name + name problems in red | L:71 | yes |
| "needs a name — reason — tap to fix" | L:72 | yes |
| Grade buttons (short word), hidden while live and on, off while busy | L:87-93 | yes |
| "n photos" | L:73 | yes |
| Pending sentence (update / send it to Shopify) | L:74 | yes |
| "Can't batch-select — reason." | L:75 | yes |
| Condition on a live, on row | L:76 | yes |
| Live line: went live date / "Live" / off story / "On Shopify, not published" + "Shopify admin ↗" | L:77-82 | yes |
| ⛔ blocked reason | L:83 "Blocked: …" | yes |
| Stale note, error | L:84-85 | yes |
| "›" chevron | none | note: the whole row is the button; kit rows of this shape carry none |

## C330 Batch publish confirm
| Today | New | |
|---|---|---|
| "Put n products on the public storefront?" | L:103 title "Put n Products Live?", same words as its label | yes |
| Each name, condition · price | L:109 | yes |
| The compliance statement | L:108 | yes |
| Cancel (off while busy), backdrop and Escape cancel unless busy | L:101, L:105 (Sheet onClose) | yes |
| Cancel holds the first focus | Sheet focuses its box, not a button | note: Enter cannot publish either way |
| "Put n live" / "Saving…" | L:106 (Button busy: spinner, label "Working") | note: spinner instead of the word |

## C331 Product before its record
| Today | New | |
|---|---|---|
| ← Publishing | Page back | yes |
| "Loading product…" | D:39 skeleton | yes |
| Load error / section error instead of loading forever | D:33, D:38 | yes |
| (new) product gone from the catalogue | D:37 | note: today it sits on "Loading product…"; the new screen says so, nothing read |

## C324 Product page (ShopifyProductPage)
| Today | New | |
|---|---|---|
| "In the shop system: name"; price or "no price set" · photos · videos | D:85-86 | yes |
| Name input, placeholder (needs a name — reason / "Cleaned listing name…"), off while busy or locked | D:128-129 | yes |
| Enter saves the name, never publishes | D:130 | yes |
| Name problems under the input, red border | D:131 (Field error) | yes |
| Locked note + "Take it off the shop to rename" | D:127, D:133 | yes |
| "Save name" only when it needs saving and passes | D:134 | yes |
| "Name saved." | D:127 footer | yes |
| Condition buttons (full words), off while busy or locked; locked note | D:145-146 | yes |
| RRP: "x%" buttons off until the product is in publishing; preview; Shopify-only note / "Available once…"; "No price set — no RRP…" | D:149-153 | yes |
| Description exactly as on Shopify / "Pick a condition grade…" | D:156-160 | yes |
| ⛔ Blocked + the cure | D:164 | yes |
| Stale note | D:165 | yes |
| Live line (went live / Live / off story / not published) | D:166 | yes |
| "Shopify admin ↗" inside the live line only | D:171 shows it whenever the record has a link, live or not | **GAP→fixed** (AdminLinkRow) |
| "The new name is saved — this is ready to go back on the shop." | D:167 | yes |
| On / Off, off while busy or pending; pending sentence | D:168-169 SwitchRow | yes |
| Off asks nothing; On asks (the same dialog as Publish) | D:169 | yes |
| Pending publish: "Saved — waiting…" + Cancel | D:73-75 | yes |
| Publish, off while busy or the name fails | D:76 | yes |
| Error under the action | D:69 (footer, or the On the Shop group when live) | yes |

## C325 Name suggested from the photo (NameProposalCard)
| Today | New | |
|---|---|---|
| "Suggested from the photo", proposed name, "Now: “old”" / "no listing name yet" | D:137-138 | yes |
| Model's guess + "% sure" + "never goes on the storefront" | D:137 footer | yes |
| Gate reason in red | D:139 | yes |
| "Use this name" (off while busy or gated), "Keep the old one" (off while busy) | D:140-141 | yes |

## C326 Put on the storefront confirm (PublishConfirmDialog)
| Today | New | |
|---|---|---|
| "Put on the public storefront?", name, condition or "— no condition set —", price · photos, the statement | D:176-182 | yes |
| Cancel (off while busy) first; Escape and backdrop cancel | D:183 (Alert: first button is Back/Escape) | yes |
| "Put it live" / "Saving…" | D:183 | yes |
| Cancel holds the first focus | Alert focuses its box | note: Enter cannot publish either way |

## C323 Media strip (MediaStrip)
| Today | New | |
|---|---|---|
| Thumbs, tap selects, others dimmed, video poster / ▶ | D:91-96 | yes |
| PRIMARY on the first, "▶ VIDEO 0:12" on a video, "NOT ON SHOPIFY" on a refused video | only in the spoken label | **GAP→fixed** (MediaBadges) |
| "＋ From gallery", "📷 Take photo", "🎥 Record video", off while busy | D:97-99 | yes |
| Queue rows: label, phase / error, %, Cancel, OK on failed | D:100-105 | yes |
| "n items · n photos · n videos." + live / not-live sentence + "Keep this page open…" | D:90 | yes |
| Selected: player (preload none, poster), "Photo i of n — the primary photo (…)", bytes · size · length | D:113-116 | yes |
| "Shopify: …" in its colour (green on Shopify, red failed, amber refused, blue on its way) | D:114, plain grey footer text | **GAP→fixed** (ShopifyLineRow) |
| ‹ Move, Move ›, Make primary (photos only), Remove… with the reason each is off | D:117-120 | yes |
| Remove confirm: "Remove this photo/video from the shop?" (next becomes primary), Remove, Keep | D:184-185 | yes |
| "This is the only photo — add another before removing it…" | D:114 | yes |
| ✦ AI Studio (photo, canGenerate) | D:122 opens today's app | note: P22's C321/C322 |
| Note (green) / error (red) | D:110 | yes |

## Wire (for the lead, after the writes.js switch lands)
Add to each file: `import { AdminLinkRow, MediaBadges, ShopifyLineRow, tickTitle } from "./P23-publish-more.jsx";` (only the names it uses).
1. P23-publish.jsx, the checkbox `<button … role="checkbox" …` (L:61): add `title={tickTitle(selection)}`.
2. P23-publish-detail.jsx, the Shelf item `node: <span …><Photo src={src} size={84} icon={…} /></span>` (D:95): make the Photo
   `<Photo src={src} size={84} icon={video ? "camera" : "photos"}><MediaBadges item={m} index={k} line={video ? shopifyLine(m, node) : null} /></Photo>`.
3. P23-publish-detail.jsx, the selected Group footer (D:114): drop `M.line ? \`Shopify: ${M.line.text}.\` : "",` from the list, and after the video Row (D:116) add `<ShopifyLineRow line={M.line} />`.
4. P23-publish-detail.jsx, `{node?.adminUrl && <Row title="Shopify Admin" …/>}` (D:171): replace with `<AdminLinkRow live={P.isLive} url={node?.adminUrl} />`.
Nothing read or written changes in any of the four.

## Count
5 gaps found. 4 fixed as parts in src/next/screens/P23-publish-more.jsx, wired as above (badge and bold styles moved to kit classes: .nx-mtag in next.css, nx-t-h).
1 fixed in the list: the Concrete tab has a "House Styles" row opening products.settings.styles (P22), shown only where that screen exists and may be opened.
Open, not checkable from code: the three badges on an 84px tile and the Alert/Sheet focus need one look in a browser (S145T).
