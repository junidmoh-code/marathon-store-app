# P22-photos: independent check against today's AI Studio, Photo Replacement, Concrete and House Styles screens

Checked on 24 Dec 2026, from the code only. No build or browser was run, so nothing here proves how a screen looks or moves.
Not checked here: products.arrivals (New Arrivals, C307-C310), built by another helper.
Old side: src/App.jsx AiStudioView, AiStatCard, AdminReviewPhotosTab, RecentPickCard, RegenerateModal, StyleKitPanel;
src/components/shared/StageAsk.jsx; photoReplacement/PhotoReplacementScreen.jsx; AiSpendTab.jsx; concrete/ConcreteProductsCard.jsx,
AllProductsList.jsx, ConcretePlates.jsx, HouseStylePanel.jsx; houseStyles/HouseStylesPage.jsx.
New side: src/next/screens/P22-photos.jsx (`P`), P22-photos-replace.jsx (`R`), P22-photos-spend.jsx (`S`), P22-photos-concrete.jsx (`C`),
P22-photos-stylekit.jsx (`K`), P22-photos-styles.jsx (`H`). Line numbers are after this check's one import line in each, at commit 40659ea6;
after merging the lead's per-job gate (mayWrite/gate) into it, add 1 to `K` lines from 15 on and 2 to `H` lines from 20 on. "OFF" below means mayWrite/gate keeps it off.
Fixes live in src/next/screens/P22-photos-more.jsx (tested in P22-photos-more.test.jsx); every write and call is unchanged and still OFF ("Not tested yet").

Legend: **yes** = shown, **GAP→fixed** = missing or different, fixed in P22-photos-more.jsx, **GAP (lead)** = needs a read, a write or logic,
**GAP (kit)** = display only but needs a kit part or inline drawing this check may not add, **note** = differs on purpose or could not be checked here.

## A027 AI Studio shell (AiStudioView, AiStatCard) → products.photos
| Today | New | |
|---|---|---|
| Title "AI Studio", "N to review" | P:49 | yes |
| Subtitle: owner "Every AI tool in one place — super admin only." / holder "Regenerate product photos. Every image is logged with its cost." | count only | **GAP→fixed** (StudioLine, P:49) |
| Tools Photo Studio / Style Kit / Name Cleanup / Spend; holder sees Photo Studio only | P:51-55 (owner only) | yes |
| Tool "Reorder" | not on this screen | note: not a P22 screen (insights) |
| Badges: pending photos / pending names on the tools | photos count in the line; names none | **GAP (lead)**: needs the nameProposals read |
| Stat cards "Photos to review", "Names to review", "Reorder plan" (date / "Running…" / "Never run") | none | **GAP (lead)**: names and insights/reorderPlan/status are reads this screen does not make |
| "⇄ Switch View" | app's own back / tabs | note |
| Remembered tool (tabState:aistudio) | each tool is its own screen | note |

## A014 Photo Studio review queue (AdminReviewPhotosTab)
| Today | New | |
|---|---|---|
| Quality select low/medium/high with prices | P:58 | yes |
| Quality title "OpenAI image quality (cost rises with quality; Gemini ignores it)" | none | **GAP→fixed** (QUALITY_HINT, P:58) |
| Engine select auto/gemini/openai, disabled for house, "House style always runs on Nano Banana Pro" | P:59 | yes |
| Engine title "Auto routes Footwear→Gemini, else OpenAI. Force one to compare." | none | **GAP→fixed** (ENGINE_HINT, P:59) |
| "⬜ White bg" / "⌗ House style" | P:61 | yes |
| Their hints ("Classic white-background re-shoot", "Marathon scene … Nano Banana Pro, ~$0.14/image") | none | **GAP→fixed** (StyleHint, P:63) |
| "Generate N picked (q)" / "Generating…" / "Pick products to generate", disabled until picked | P:42-45 | yes; OFF until tested |
| "Choose products…" / "Close picker" | P:57 (opens a Sheet; closing is the Sheet's) | yes |
| "Approve all (N)" / "Approving…", window.confirm | P:64 (confirm is the engine's, unchanged) | yes; OFF |
| runMsg (running, done with cost, errors) | P:56 Group footer | yes |
| "N already decided (hidden)." | P:66 | yes |
| Empty "No photo proposals to review. Pick products with “Choose products…” …" | P:68 | yes (also shown while the picker is open: the picker is a Sheet over it) |
| Card name / "(no name)" | P:87 | yes |
| ⌗ HOUSE badge, title "House style · template · N references" | was "House" only | **GAP→fixed** (houseTag, P:83) |
| "Blurred bottom", Concrete / Marathon, engine + cost | P:83-84 | yes (as one line of words, not coloured badges) |
| BEFORE / AFTER, tap = zoom | P:89-93 | yes |
| EXTRAS thumbs, tap = zoom, × "Remove extra angle" | P:96-105 | yes; × OFF |
| "＋ Keep angle" (title "no extra cost"), disabled while busy | P:108 | yes; OFF |
| "⬇ Download" / "Saving…" | P:109 | yes |
| Approve / "…", ↻ Regenerate / "…", Reject, disabled while busy or regenerating | P:112-115 | yes (busy spinner for "…"); OFF |

## A015 Product picker (Recent / Browse categories, RecentPickCard)
| Today | New | |
|---|---|---|
| "✦ Recent" / "Browse categories" | P:141 | yes |
| Search "Search products by name or barcode…" | P:142 | yes |
| Category select with optgroups and counts | P:144 (P:126-129 options) | yes |
| "Include already-done products (re-generate)" | P:145 | yes |
| Count line (uploads · last N days (newest N) / products not yet done · N hidden · N selected) | P:130-132, P:143 | yes |
| "+ Select all N" | P:146 | yes |
| Recent day header (Today / Yesterday / d Mon) and count | P:161-162 | yes |
| Recent tile: photo, name, ✓ when picked, loading shimmer | P:164-176 | yes (ProductPic draws its own loading) |
| Recent empty "No recent uploads" + 2 texts | P:149 | yes |
| Browse empty: filters text / "All products already generated 🎉" | P:152 | yes |
| "Showing first 60 of N …" | P:153 | yes |
| "Tip: each batch caps at 200; for a big run, select in groups." | P:143 | yes |
| "Generate N selected (q)" / "Generating…", "Clear" | P:135-136 | yes; Generate OFF |

## A016 Zoom lightbox
| Today | New | |
|---|---|---|
| Full-screen photo, tap anywhere closes | P:74 (shared Photos viewer) | yes |

## A017 Regenerate popup (RegenerateModal)
| Today | New | |
|---|---|---|
| "✦ REGENERATE", photo, name, × close | P:185, P:198 | yes |
| CHOOSE AI buttons with hints (not for house) | P:201 | yes |
| "⌗ HOUSE STYLE · Nano Banana Pro" + "~$0.14/image" | P:202 | yes |
| Box photo (sneakers, house): none / loaded / "Uploading…" / error, "＋ Add box photo" / "Replace", "attached automatically" | P:203-208 | yes (the sub-label "attached automatically" is in the footer's meaning, not its words: note) |
| WHAT NEEDS FIXING? chips, "✓" when on, disabled when the note is full with its title | P:209-215 | yes |
| COMMENT (optional), placeholder, NOTE_MAX | P:218 | yes |
| "Keep the current photo as an extra angle first" + sub with count | P:219 | yes |
| Cancel | Sheet close | yes |
| "✦ Regenerate at q" / "⌗ Regenerate in house style" | P:222 | yes; OFF |

## C320 Photo stages sheet (StageAsk)
| Today | New | |
|---|---|---|
| "Photo stages", product name | P:231, P:242 | yes |
| Tiles Ironing / Ghost / Gemini, step number, hints "New Arrivals items only" / "Checking…" / "Not connected", locked | P:244-257 | yes |
| Marathon / Concrete style | P:261-264 | yes |
| Concrete button greyed while plates are blocked or being checked | tap ignored, not drawn as disabled | **GAP (kit)**: Segmented has no disabled option |
| "Concrete has no approved plate yet. Upload Concrete references first on House Styles." | P:260 | yes |
| needBlock text + "Open House Styles" | P:260, P:265 | yes; note: when both noPlates and needBlock hold today shows both lines, new shows the first |
| Photoroom row, Free key / Paid key (only when both keys set), "This key is not set" disabled | P:268-271 | yes; disabled key not drawn: **GAP (kit)** as above |
| "this month: N of M free · N paid" | P:268 | yes |
| Watermark note | P:274 | yes |
| Summary / "Tap a tile to turn it on" (amber) | P:275 | yes (not amber: note) |
| Cancel; Generate / Generate N / "Checking Photoroom…", disabled until it can go | P:278 | yes; OFF |

## C321, C322 AI Studio card in the Shopify product editor (AiStudioCard)
| Today | New | |
|---|---|---|
| "✦ AI Studio" button, presets, engine, box Find/Upload, fixes, instruction, Regenerate (price), compare accept/replace/add, "Generating…", wear warning, saved | not built in P22 | **GAP (lead)**: a paid generation flow with its own calls (generateProductPhotos, boxFind); belongs with the product editor |

## A143, C311 Photo Replacement (PhotoReplacementScreen) → products.photos.replace
| Today | New | |
|---|---|---|
| Back | app back | yes |
| "📷 Photo Replacement", "N to go · N done · you today N" | R:25 | yes |
| Flash (green) | R:19 toast | yes |
| "All caught up" / "New products appear here by themselves." | R:26 | yes |
| Big photo / "No photo yet" | R:30-31 | yes |
| NO PHOTO / NEW PRODUCT badge | R:38 | yes |
| "Saving the full-resolution photo…" / "Saving…" | R:32 | yes |
| Name, "Sizes: …", "Added by … · when · photo by …" | R:39-41 | yes |
| Error (red) | R:35 | yes |
| "✓ Use this one" (when the photo can be kept) | R:46 | yes; OFF |
| "📷 Replace" / "Take photo" / "Take new photo", rear camera | R:47, R:54 | yes; OFF |
| "Choose from library" | R:49, R:55 | yes; OFF |
| "Skip for now", disabled under 2 in the queue | R:50 | yes |
| "UP NEXT · N · TAP ANY ONE" | was "Up Next · N" | **GAP→fixed** (upNextHeader, R:58) |
| Up-next rows (photo, name), disabled while busy | R:59-65 | yes |
| "Show more (N left)" | R:66 | yes |

## A028, C259 AI Spend (AiSpendTab) → products.settings.spend
| Today | New | |
|---|---|---|
| "Can’t read the spend log" + text | S:20 | yes (rules-file hint left out: note) |
| "Loading…" | S:19 | yes |
| "Nothing spent in the last N days" + text | S:21 | yes |
| This month / Last N days / Images made | S:24-26 | yes |
| By person / By tool | S:28-29 | yes |
| Every run, newest first (date, who, what, images, cost) | S:30-36 | yes |
| "Showing the most recent 200 of N runs …" | S:30 | yes |

## A141, C301 Concrete Products (ConcreteProductsCard) → products.concrete
| Today | New | |
|---|---|---|
| ← Home | app back | yes |
| "CONCRETE PRODUCTS", "Temporary · switch ON = Concrete-only …", "N on" | C:41 | yes ("Temporary" dropped: note) |
| Search "Search name, code, barcode…" | C:35 | yes |
| All / On / Off | C:36 | yes |
| Category chips "Every category", subcategory chips "Every subcategory" | C:48-51 | yes |
| "N products", error (red) | C:47 | yes |
| Row: photo, name, category · subcategory | C:60-63 | yes |
| "Brand not confirmed yet — tap to confirm" | C:64 | yes; OFF |
| CONCRETE switch | C:67 | yes; OFF |
| "Show more (N left)" | C:72 | yes |
| "Nothing matches." | C:53 | yes |
| Toast "name is now Concrete-only." / "is back on Marathon." + Undo, 6 s | C:28-32 | yes |

## C296, C297 All Products (AllProductsList) → products.concrete.all
| Today | New | |
|---|---|---|
| Search, category chips "All" | C:99, C:107 | yes |
| Everything / Concrete-only / Marathon | "Concrete" | **GAP→fixed** (CONCRETE_SHOW, C:100) |
| "N products" | C:106 | yes |
| "Only Junid or an admin can change which products are Concrete-only." | C:106 | yes (no names: "the owner or a stock admin") |
| Bar: "N selected", Add to Concrete, Select shown, Clear | C:85-93 | yes; OFF |
| "Remove from Concrete" | was "Remove" | **GAP→fixed** (REMOVE_CONCRETE, C:92) |
| msg (green / red) | C:106 | yes; note: hidden for someone who may not change (they cannot cause one) |
| Row tap = select, checkbox, photo, name, category · brand, switch (disabled without canVerify) | C:114-123 | yes; OFF |
| "Show more (N left)" | C:127 | yes |
| Confirm "Add/Remove N products to/from Concrete?", both texts, Cancel, "Yes, add/remove N" / "Saving…", backdrop | C:129-134 | yes |

## C299, C300 Concrete plates (ConcretePlates) → products.concrete (owner) and products.settings.styles
| Today | New | |
|---|---|---|
| "Concrete plates — the fixed backgrounds" + the long intro (PLATE-SINGLE, PLATE-SET, PLATE-BAG) | short intro | **GAP→fixed** (PLATES_INTRO, H:100) |
| msg, "Loading…" | H:100-101 | yes; note: a group's plate note and the plates msg together show only the first |
| Plate name, what, from | H:127 | yes |
| "Upload: …" + "two Gemini calls, about R8" | H:129-131 | yes; OFF |
| Draft: "New plate — awaiting your approval · R", test / making / failed / "No test photo yet", "Test: …" | H:134-137 | yes |
| Dashed boxes with labels "top" / "bottom" / "garment" / "product (stands on the bottom line)", solid bottom for bags | boxes without labels | **GAP (kit)**: labels need positioned drawing |
| Explanation under a draft (measured / default place …) | H:128 | yes |
| Approved: "Approved — in use" / "No plate approved yet — …refused until one is.", "Its test" / "No new plate waiting" | H:140-143 | yes |
| Approve plate, Remake, "Make test photo (about R4)", Discard, disabled while busy or making | H:146-149 | yes; OFF |
| Remake confirm: text with cost, Cancel, Remake | H:150-152 | yes |

## A145, C305, C306 House Styles (HouseStylesPage, Slot) → products.settings.styles
| Today | New | |
|---|---|---|
| ← Back, "House Styles" | app back | yes |
| Marathon / Concrete with their shops | H:35, H:42 | yes |
| House note (two texts) | H:39-41 | yes |
| Error + Retry, "Loading…" | H:44-45 | yes |
| Slot: group, "N photos", "· for later" / "· uses PLATE-BAG until its own", "Upload photos", msg | H:68-70 | yes; OFF |
| Reference thumbs, tap opens | H:72-79 | yes |
| Scene note, placeholders, max 600, saves on blur | H:80-83 | yes; OFF |
| Viewer: photo, "Make PLATE-x from this", "Delete photo", Close | H:84-90 | yes; OFF |
| Make-plate confirm: title, the photo, text, Cancel, "Make plate" | H:55-57 | yes, but without the photo: **GAP (kit)**: kit Alert has no picture |

## C302, C303, C304 Concrete House Style panel (HouseStylePanel) → products.settings.styles
| Today | New | |
|---|---|---|
| Closed: "House Style — Concrete plates, reference photos, AI studio photos, approvals" | H:165 | yes (plates are on this page above) |
| "Concrete House Style", "spent so far $", Close | H:205-206 | yes |
| error, msg | H:205 | yes; note: error hides msg when both |
| Reference photos (N), "Add photos", drop zone text, × delete | H:208-216 | yes; drag-and-drop: note (phone) |
| House-style prompt textarea | H:219 | yes; OFF |
| Model buttons "label · $x/image" | no "/image" | **GAP→fixed** (modelOptions, H:221) |
| Save, disabled until changed | H:223 | yes; OFF |
| "Generate studio photos · ≈ $ per image", "Select all without one", "Generate N" | H:225-228 | yes; OFF |
| Product rows: checkbox (disabled while queued/running or no photo), status + cost | H:229-234 | yes; status colours (FAILED red, approved green): note |
| "No products are marked for Concrete yet (Product Admin → All products)." | H:226 | yes |
| "Awaiting approval (N) — nothing is published until you approve" | H:236 | yes |
| Name · $ · model; "Original (kept)" / "Generated" | was "Original" / "House style" | **GAP→fixed** (ORIGINAL_KEPT, GENERATED, H:242-243) |
| Approve / Regenerate / Reject | H:245-247 | yes; OFF (Approve also waits for the Concrete target) |
| Spend confirm: "Generate N images?", "Estimated total …", Cancel, "Spend ≈ $" / "Queuing…" | H:251-253 | yes; OFF |

## A018 Style Kit (StyleKitPanel) → products.settings.stylekit
| Today | New | |
|---|---|---|
| "Style Kit", "drives ⌗ House style", intro | K:26, K:28 | yes |
| Kit chips (tree), "· N live · N products" | K:29-32 | yes |
| Kit title when it has no photos: "No photos yet — its products use …" | none | **GAP→fixed** (kitSub, K:30) |
| "＋ Sub-category under X" (prompt), "Show/Hide categories → kits", "Delete X" (confirm) | K:35-37 | yes; OFF (questions are the engine's) |
| Categories → kits with "automatic (…)" / "house-style default" | K:40-46 | yes; OFF |
| Kit heading "parent › kit", "covers N products" | K:49 | yes |
| "LABEL UPLOADS AS" chips (clothing) | K:53 | yes |
| "Labels only organise this grid — the generator uses all enabled clothing refs regardless." | none | **GAP→fixed** (KindsHint, K:54) |
| "＋ Add reference photos" / "Uploading…", "N enabled · first N sent per generation" | K:52, K:55 | yes; OFF |
| "⚠ No enabled references …" / "No photos yet — …" | K:51 | yes |
| msg | K:52, K:58 | yes |
| Ref card: SENT / OFF, ×, "✓ Enabled" / "Off", garment select, "Move to kit…" | K:64-71 | yes; OFF |
| "No X references yet — …" | K:60 | yes |
| "Products assigned to X", "N by hand · …", × Unassign | K:75-77 | yes; OFF |
| "Find a product to put in X…", "· now K", "✓ In this kit" / "Put in X" | was "Put In" | **GAP→fixed** (putIn, K:87); rest K:78-86 yes |
| "Locked prompt · X", custom / built-in default, textarea, "Save prompt" / "Saving…", "Reset to default", foot note | K:94-100 | yes; OFF |
| Prompt box edge lit when changed | none | note |

## Retired, nothing to build
C298 Brand Check (BRAND_CHECK_TAB off), C317 LookSheet (imported nowhere).

## Count
14 gaps fixed in src/next/screens/P22-photos-more.jsx (wording and display only, kit classes only); its test: 6 passed, 0 failed
(`tools/unit … P22-photos-more-u1 src/next/screens/P22-photos-more.test.jsx`). The screen files were not built or rendered here.
Needs the lead (read, write or logic): A027 stat cards and name badges (nameProposals, insights/reorderPlan/status); C321/C322 AI Studio card in the product editor.
Needs a kit part: disabled options in Segmented (stage sheet Concrete style, unset Photoroom key); a picture in Alert (make-plate confirm); labelled boxes over a plate.
