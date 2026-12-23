# P21-pricing: independent check of the pricing screens against today's app

Checked on 24 Dec 2026, from the code only. No build or browser was run, so nothing here proves how a screen looks or moves.
Old side: MissingPricesTab and AdminReviewCategoriesTab (src/App.jsx, their drawing; src/engine/missingPrices.jsx, categoryReview.jsx from the lifter),
BulkPricingTab, BulkPricePreview, SpecialsTab, AssignCategoriesTab, PriceFlag, TaxonomyTab, TaxonomyCategoriesPanel (src/components/admin/) and
MarketingView (src/components/stock/), with their lifted .engine.jsx files.
New side: src/next/screens/P21-pricing-{prices,bulk,specials,marketing,categories,taxonomy,shared}.jsx and P21-pricing-more.jsx.
Line numbers are the files after this check (base 6b8b84bf plus one import line and one-line uses).

Legend: **yes** = shown, **GAP→fixed** = missing or different, fixed in P21-pricing-more.jsx, **note** = differs on purpose or could not be checked here.
Every alert / confirm the old screens raise sits in the lifted engines (missingPrices.jsx: unusual price, validation, "Save failed", "Nothing was written", "Undo failed";
categoryReview.jsx: "Save failed", "Undo failed"; MarketingView.engine.jsx: confirm on an unusual price). They run unchanged: native dialogs, not kit Alerts (note).
Every writing button is off with "Not tested yet" through src/next/writes.js (shared.jsx:20-34, `PASSED = {}`); this check did not change that.

## A021 Missing Prices (products.prices)
| Today | New | |
|---|---|---|
| Title "Missing Prices" and the amber count | prices.jsx:39, count in group header :50 | yes |
| Intro "Products without a selling price… saving opens the next one… tick several…" | :50 footer | yes (shorter words) |
| Category chips with counts (All, top categories, Uncategorized) | :24 filter button, :70-71 ActionSheet "Label (n)" | yes |
| Sort select Newest First / Oldest First | :21 Menu | yes |
| Search "Search name, SKU, barcode…" | :23 "Name, SKU or barcode" | yes |
| "Select page"/"Unselect page", only with rows | :51 (inside the list branch) | yes |
| Bulk bar: "N selected", "Stock price (R)", "Retail price (R)", "Preview…", "Clear" | :27-36 | yes |
| Undo banner "Prices applied to N products (batch xxxx…)", "Undo"/"Undoing…", "✕" (both off while busy) | :40-44 | **GAP→fixed** (batch id was missing; `batchTag`, :42) |
| "Loading products…" | :45 skeleton | yes |
| noMatch "Nothing here matches… tap All or clear the search." | :46 ("show All") | yes |
| "✅ All products have prices." | :47 | yes |
| Row: checkbox, photo, name, brand · category · SKU, Created · Updated | :54-63 | yes |
| Badge "No Cost/Retail" / "No Cost" / "No Retail" | :13, :62 ("No Cost or Retail") | yes |
| "Edit Price" button | :57 whole row opens the sheet | note: row tap, labelled "Set the price of …" |
| "← Prev" / "Page n of m · N products" / "Next →", disabled at ends | :66, shared.jsx:72-82 | yes |
| 50 a page | engine, unchanged | yes |

## A022 Edit price popup (products.price.edit)
| Today | New | |
|---|---|---|
| Backdrop / "Cancel" close | prices.jsx:86 Sheet close | yes |
| Photo, name, brand · category; tap photo to expand | :90-91 | yes |
| "Pricing (ZAR)", only the missing field(s) "Stock Price" / "Retail Price", placeholder 0.00, autofocus | :92-94 | yes |
| Enter saves | :93-94 onEnter, gated by the write switch | yes |
| "Save & Next" / "Saving…" (disabled while saving) | :87 WriteButton busy | yes (spinner for "Saving…", note) |
| Auto-advance, unusual-price confirm, validation alerts | engine, unchanged | yes |
| PriceFlag under the fields | :92 PriceFlagLine | yes |

## A023 Expanded photo
| Today | New | |
|---|---|---|
| Large photo, "×" Close, tap to close | :73 NamedPhoto (kit Cover, Close) | yes |
| The product's name under the photo | was the shared Photos viewer, no name | **GAP→fixed** (`NamedPhoto`, :73) |

## A024 / C190 Bulk price preview (BulkPricePreview)
| Today | New | |
|---|---|---|
| Title; subtitle "… · N products will change · k kept as is · missing a price · already there · would cost more" | shared.jsx:127, :133 | yes |
| Rows: photo, name, badge / "overwrites", Stock from → to, Retail from → to | shared.jsx:107-121, :140 | yes |
| "Nothing to write with the current choice." | :141 | yes |
| "N selected products already have a price and will be kept as is" + "Overwrite existing prices…" checkbox (off while busy) | :135-136 | yes |
| "Skipped — the sale price is ABOVE their current retail…" | :137 | yes |
| "No price to change on: … Use Missing Prices to set one first." | :138 | yes |
| Cancel, backdrop, Escape (not while busy) | :131 | yes |
| "Apply · N" / "Writing…", disabled when nothing or busy | :132 | yes (spinner for "Writing…") |
| No plan → nothing drawn | :131 `open && !!plan` | yes |

## A019 Sort Uncategorized (products.categories, "Uncategorised" half)
| Today | New | |
|---|---|---|
| "Sort Uncategorized", "N to sort" | categories.jsx:28 segment count, :140 header | yes |
| "Organised n of m" + bar | :138 | yes |
| Intro "Items the auto-classifier couldn't type… unaffected." | :140 footer | yes |
| Search "Search these items… (e.g. "bag")" | :31 | yes |
| "Select all matching (N)" only with rows | :141 | yes |
| "Clear (N)" | :45 | yes |
| Bulk "N selected →", "Assign to category…" select, "Review & assign" (disabled without a choice / busy / none) | :43-48 | yes |
| Undo banner "Moved N to X." Undo, × | :139 | yes |
| "No matches." / "All sorted 🎉" | :143 | yes |
| Row tap toggles, checkbox, photo, name, brand · sizes | :146-152 | yes |
| Row "Move to…" select, disabled while saving, assigns at once | :151, :159-162 | yes ("Saving…" shown on the button) |
| "Save failed" / "Undo failed" alerts | engine | yes |

## A020 Confirm bulk assign
| Today | New | |
|---|---|---|
| "Confirm bulk assign", "Move N products to X (under Top)" | :165-167 | yes |
| Before / After table: Uncategorized, X | :168-169 as lines | yes (lines, not a table) |
| Product type unchanged note; first 6 names "+n more" | :170-171 | yes |
| "Assign N"/"Assigning…" (disabled busy or none), "Cancel", backdrop (not while busy) | :173 | yes |

## C186 Assign Categories (products.categories, "Assign" half)
| Today | New | |
|---|---|---|
| "Assign Categories", "N remaining" | :28 segment count, :72 | yes |
| "Assigned n of m · p%" + bar | :64 | yes |
| Intro "Records what each product actually is… only…" | :72 footer | yes |
| "N legacy sneakers ready to stamp", note, "Auto-assign to Sneakers" (off while busy) | :67-71 | yes |
| Search "Search name, brand, SKU…" | :30 | yes |
| Current-category select (All …, All Top (n), subs), brand select (All brands) | :73-74 | yes |
| "Select all N shown" (off with none / busy) | :75 | yes |
| "N selected", Clear, "Assign selected to…", Assign (off without key / busy) | :35-41 | yes |
| "Filter to a group, select all, assign in one step." while nothing is ticked | | **GAP→fixed** (`ASSIGN_HINT`, :75) |
| msg + "Undo N" | :65 | yes |
| "Every product has a category." / "New products get one at creation…" | :78 | yes |
| "No products match these filters. N still to assign overall." | :79 | yes |
| Row: checkbox, photo ⤢ (opens photo), name, brand · now: cat / sub · type, "Pick category ▾"/"Saving…" | :84-92 | yes |
| "Show more — N more match", "Showing a of b · Select all stops at 2,000" | :95-97 | yes |
| "No categories in the registry — run scripts/seed-product-taxonomy.mjs." | was "No categories in the registry yet." | **GAP→fixed** (`NO_REGISTRY`, :66) |

## C187 Assign category chooser
| Today | New | |
|---|---|---|
| "Assign category to" + name; grouped buttons; misconfigured off; Cancel; backdrop | :102-109 | yes |

## C188 Photo and pick category
| Today | New | |
|---|---|---|
| Photo (contain), name, brand · now · type · sizes, "Pick category…"/"Saving…", Close, backdrop | :112-121 | yes; note: contain comes from .nx-hero CSS, not seen in a browser |

## C189 Assign confirm
| Today | New | |
|---|---|---|
| "Stamp legacy sneakers?" / "Assign category?", "N products → Label.", note, Cancel, "Assign N"/"Assigning…" | :124-126 | yes |

## C191 Bulk Pricing (products.pricing)
| Today | New | |
|---|---|---|
| "Bulk Pricing", "N products", intro | bulk.jsx:54 | yes |
| Guard-down banner + Retry | :51 ("Try Again") | yes |
| Notice + ✕ | :52 | yes |
| Type chips; search; Select / Unselect page | :20-24, :55, :75-76 | yes |
| Change bar: N selected, % change / Set price, % input, Retail / Stock checks, stock / retail inputs, Special check (only when allowed), Preview…, Clear | :25-46 | yes |
| Row: checkbox (off on special), photo, name, type · SKU · "ON SPECIAL — end the special to reprice", PriceFlag, Stock / Retail | :59-68 | yes |
| "No products match." | :57 | yes |
| ← Prev / Page n of m / Next → | :71 | yes |

## C192 Price change history
| Today | New | |
|---|---|---|
| "Loading…", "History unavailable: …", "No price batches yet." | bulk.jsx:91-93 | yes |
| Kind · label; count · time · by; "RESTORED time"; Restore (not specials, not restored, off while busy) | :94-99 | yes |

## C193 Restore confirm
| Today | New | |
|---|---|---|
| "Restore batch", label — returns N products…; drift list (8, "+n more"); Cancel; "Restore"/"Restoring…"; backdrop not while busy | :105-124 | yes |

## C211 / C212 Specials (products.specials)
| Today | New | |
|---|---|---|
| "Specials", "N active", Refresh | specials.jsx:41-42 | yes |
| Intro: till price, parked normal price, ends by itself when stock is received "into Central or a hub", planned end is a reminder | was shortened | **GAP→fixed** (`SPECIALS_ABOUT`, :41) |
| Notice + ✕ | :40 | yes |
| "Loading…" | :44 | yes |
| "No specials running. Search below…" | :45 | yes |
| Running row: checkbox, photo, name, Started date by email, planned end, OVERDUE, price / was | :48-58 | yes |
| "End special on N products…" (off while busy) | :20 | yes |
| "Put products on special", search, candidate checkbox rows with retail | :62-76 | yes |
| "No matching products (already-on-special ones are hidden)." | :63-64 | yes |
| Bar: N selected, first 4 names "+n more", Clear, % off / Sale price, inputs, Planned end date, Preview… | :21-33 | yes |
| Start / end previews with today's titles, subtitles, "Start special" / "End special" | :78-83 | yes |

## C113 Marketing (products.marketing)
| Today | New | |
|---|---|---|
| "← Back" | the app's own back | note |
| "Marketing", "blurb · picked from Attention · tick to reprice" | marketing.jsx:36-37 | yes |
| List tabs, label + count (+ blurb under each) | :18 Segmented (blurb of the open list only, :37) | note |
| Guard banner + Retry; error; notice + ✕; undo "Prices changed on N products — still undoable." Undo/Undoing…, ✕ | :38-45 | yes |
| Bar: N ticked, % change / Set price, inputs, Preview…, Clear | :19-33 | yes |
| "Loading…"; "Nothing in X yet — pick products with the ✚…" | :47-48 | yes |
| Tile: photo / letter, checkbox only when selectable, ON SPECIAL, ✕ remove (off busy), "Removed from catalogue" + id, price / "No price", stock, "✎ Edit price" | :50-64 | yes (row, not a tile grid; the photo fallback is the kit's) |

## C114 Marketing preview — as C190 (marketing.jsx:66-67). yes

## C115 Edit price dialog (Marketing)
| Today | New | |
|---|---|---|
| Photo, name, "ON SPECIAL — retail is the special price…" | marketing.jsx:92 | yes |
| "Stock price (R)", "Retail price (R)", Enter saves, off while saving | :94-95 | yes |
| PriceFlag; error | :93, :97 | yes |
| Cancel / backdrop / Escape (not while saving); "Save"/"Saving…" | :88-91 | yes |
| onSaved notice "+ ⚠ The on-special check could not read /specials…" | :12, :81-85 | yes |

## C205 PriceFlag
| Today | New | |
|---|---|---|
| role=alert red line "<Why>. It can't be approved, posted or put on the website until this is fixed." | shared.jsx:63-69 (only while the Products tab is in front) | yes |

## C222 Taxonomy shell and Sizes (products.settings.taxonomy)
| Today | New | |
|---|---|---|
| "No access" + "The Taxonomy screen needs the product-admin permission…" | taxonomy.jsx:23 | yes |
| Read-only banner (still loading / read failed or not seeded) | :27 | yes |
| Panel switch "Size runs" / "Categories" | :26 | yes |
| Sizes intro | :38 | yes |
| Run card: label, **key**, "N sizes" | :48 | **GAP→fixed** (key was missing; `runHeader`) |
| Size chips, "Used by: …" | :49, :48 footer | yes |
| "Add size (e.g. 5XL)", Enter, "Add size"/"Adding…" off when not live / busy / not valid | :50-51 | yes |
| verdict message; "Will be added as X, in sort position…"; error; "Added X ✓" | :45-46, :50 | yes |

## C220 / C221 Taxonomy categories
| Today | New | |
|---|---|---|
| "New category", Name, Group, Sizes (One size / runs + their sizes), Refill lane, Display checks Yes/No or forced "Yes/No — why" | taxonomy.jsx:75-94 | yes |
| validation message; "What saving will do"; msg; "Create category"/"Creating…" off when not live / invalid | :95-98 | yes |
| "Existing categories (N)" | :62 | yes |
| Row: label, key, "retired", one size / run: x / custom sizes; Edit only when live | :110-111 | yes |
| Edit: name input, run select ("custom sizes (no run)"), Save/Saving…, Cancel, error | :112-117 | yes |

## Needs the lead
Nothing found that needs a read, a write or new logic. Open, not fixable from code alone:
- Native alert/confirm from the lifted engines stay native (no kit Alert); a decision for the lead, not a gap in words.
- How NamedPhoto and the C188 photo look (contain inside .nx-hero) needs one look in a browser by S145T.

## Count
6 gaps found, 6 fixed in src/next/screens/P21-pricing-more.jsx (tested in P21-pricing-more.test.jsx; with P21-pricing.test.jsx: 26 passed, 0 failed). Reads, writes and price logic untouched; every write stays off.
