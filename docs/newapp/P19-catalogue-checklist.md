# P19-catalogue: independent check of products.list, products.detail, products.names against today's app

Checked on 24 Dec 2026, from the code only. No build or browser was run, so nothing here proves how a screen looks or moves.
Old side: src/App.jsx AdminView (with engine/admin.jsx), AdminProductRow (engine/core.jsx), AdminProductDetail
(with engine/productDetail.jsx), AdminReviewNamesTab (with engine/names.jsx), SizeQtyGrid, and the parts they draw:
ProductNameEditor, IdentityLine/Chip, PriceFlag, FindBox/UploadBox, PrintedBarcodeCapture.
New side (line numbers after this check, base 333c2112): src/next/screens/P19-catalogue.jsx (list, "L:"),
P19-catalogue-detail.jsx ("D:"), P19-catalogue-names.jsx ("N:"), P19-catalogue-box.jsx ("B:"), and the fixes in
P19-catalogue-more.jsx ("M:").

Legend: **yes** = shown, **GAP→fixed** = missing or different, fixed in P19-catalogue-more.jsx, **GAP→lead** = needs
a read, write or logic (listed at the end), **note** = differs on purpose or could not be checked here.
Every writing control is OFF with "Not tested yet" (PASSED in P19-catalogue.jsx and P19-catalogue-box.jsx are empty, one
switch src/next/writes.js). This check changes no read and no write.

## A030 Admin desktop workspace (nav rail)
| Today | New | |
|---|---|---|
| "← Exit" | app shell's back / tab bar | note |
| "New product" | L:84 (plus, opens P20 products.add, only if it can open) | yes |
| Nav: Products, All products, Brand Check (only canVerifyBrand), Assign Categories, Categories, Missing Prices, Bulk Pricing, Specials, Taxonomy, with counts | L:65-81 "…" menu, counts as on the rail (L:67), Brand Check only when A.showBrandCheck (L:71) | yes |
| Stat tiles Products (count) / To sort (pendingCategoryCount) | Products row L:100; To sort = "Categories (n)" in the menu L:72 | yes (moved) |
| Header title + subtitle per section ("Add products, set sizes & pricing, and manage the catalogue.") | title "All Products"; no subtitle | **GAP→fixed** (ListContext, L:93, L:98) |
| Last section remembered (localStorage marathon_admin_section) | each section is its own screen; the stack remembers | note |

## A031 Admin mobile shell
| Today | New | |
|---|---|---|
| "← Switch View", "Viewing as: ADMIN" | app shell | note (the new app has no view switch) |
| Hero image on Products | none | note (kit page has no hero on lists) |
| Section pills (no counts) | the "…" menu L:85 | yes |

## A032 Other admin sections
| Today | New | |
|---|---|---|
| All products, Brand Check, Assign, Categories, Missing Prices, Pricing, Specials, Taxonomy bodies | other packages' screens, linked L:70-78 only when the key exists and can open | yes (links); bodies not P19's |

## A033 Products list
| Today | New | |
|---|---|---|
| "Products" + count badge | L:100 | yes |
| "N no-code (x%)" chip, amber at 10%+, reasons in its title | L:101-102, reasons in an Alert L:115 | yes |
| "Add Product" (opens the add form) | L:84 → products.add | yes |
| Category pills with counts (+ Uncategorized) = setTypeFilter | L:90 (Chips) | yes |
| Search, placeholder "Search name, code or photo number…" | L:89, was "Name, code or photo number" | **GAP→fixed** (LIST_SEARCH) |
| Row tap opens the product | L:112-113 | yes |
| SavingProductsList (fix / received) and SaveIssuesList | L:106 NavRow to P20's products.add.saving | note: one tap away, not inline; needs P20's screen |
| Empty: "No products match your search." | L:109-111 (+ "Clear Search") | yes |
| Empty: "No <type> products yet. Add one above." | L:110 "No <type> products yet." with an "Add Product" button | yes (the button replaces "above") |
| InitialDistributionWizard / BarcodePrint after a new-product save | P20's flow | note: not P19 |

## A034 Product row
| Today | New | |
|---|---|---|
| Photo 56, name (one line), meta "Sneaker · hubs · N sizes", chevron | L:43-52, rowMeta L:34-41 | yes (name may wrap to 2 lines) |

## A037 / A038 Product detail, desktop and mobile
| Today | New | |
|---|---|---|
| "All products" / "‹ Products" back | Page back button (kit) | yes |
| Photo tap → gallery ("View N photos") | D:73-75, D:158 | yes |
| Name + activity line "Last sold … · N orders all-time" | D:76-77 | yes |
| Rail chips: type, "N sizes", "N hubs" | missing | **GAP→fixed** (Summary, D:78) |
| Save error banner (role=alert) with ✕ | D:80, "Tap to dismiss" | yes |
| "Delete product" (rail and bottom), confirm "Delete "…"? This cannot be undone." | D:156; confirm in engine, unchanged | yes |
| Product gone → today goes back by itself | D:48 State "This Product Is No Longer Here" + Back | note (says so instead of leaving) |

## A039 Photo, box photo, box tools
| Today | New | |
|---|---|---|
| "Photo · N" heading | D:84 | yes |
| "Replace photo" / "Uploading…", disabled while uploading | D:85 | yes |
| "Remove photo" (only with a photo), confirm "Remove the photo for …?" | D:86; confirm in engine | yes |
| "↶ Undo photo" (title "Put the previous photo back") | D:87 | yes |
| alert "Failed to save photo. Please try again." | engine, unchanged | yes (native alert) |
| EXTRA ANGLES thumbs, tap → gallery | D:89-91 | yes |
| Box photo (sneakers only), "▣" when none, text "Used by AI house-style shots…" | D:94-100 ("None") | yes |
| "＋ Add" / "Replace" / "Uploading…" / "Remove" (confirm) | D:98-99; confirm and failure alert in engine | yes |
| FindBox / UploadBox | D:104-107 → B: | yes, see C313/C314 |

## A040 Name, style code, type, sizes
| Today | New | |
|---|---|---|
| Name editor | D:110, D:164-177 | see C207 |
| Style code chips, "Loading…" / "No style code, claim or label alias on record" | D:180-189 | yes |
| Type Sneaker / Clothing, disabled while changing, "Changing…" | D:114-116 | yes |
| Type rule "…only change Type by <three named owners>. Every change is logged." | D:114 "…by the owners…" | yes: "the owners" on purpose (no staff names in the public repo) |
| Size chips, tap saves at once; fitted-cap error, barcode error to the banner | D:117-119; messages from engine via D:80 | yes |

## A041 Receive stock
| Today | New | |
|---|---|---|
| "▸ Add re-order quantities · optional" | D:122 | yes |
| "Receive into *required" + LocationPicker (transferTargets) | D:124 PickerRow, placeholder "Required" | yes |
| "Add sizes above first." | D:125 | yes |
| Size qty grid (A026) | D:126 | yes |
| "Receive into <loc>" / "Pick a destination first" / "Receiving…", disabled until picked | D:127-128 | yes |
| Prefill dropped warning (amber) | D:123 Warn | yes |
| Success/fail flash 4 s | D:129 (engine's timer) | yes |
| "Posts received movements; changes nothing else on this product." | D:123 | yes |
| After receive: InitialDistributionWizard, then BarcodePrint (unless printed barcode) | D:62-68, D:131-136 → products.distribute (P20), stock.barcodes (P18) | note: "Not ready yet" until those screens exist |

## A042 Pricing, shoebox, identifiers, hubs, delete
| Today | New | |
|---|---|---|
| Stock / Retail price, save on blur / Enter, "—" placeholder | D:208-209 | yes |
| Unusual price confirm; on_special alert; "Could not save the …" | engine, unchanged (confirm/alert native, error to banner D:80) | yes |
| PriceFlag "… It can’t be approved, posted or put on the website until this is fixed." | D:210 | yes |
| Shoebox option (not clothing) | D:211 | yes |
| Barcode / SKU, "—" when none | D:143-144 | yes |
| Perfume: ⚠️ index warning, PrintedBarcodeCapture; register alerts | D:145-148; alerts in engine | yes |
| Hubs, every hub but the trial hub; Hub 1 off for clothing; "Clothing cannot be stocked at Hub 1." | D:152-154, D:69 | yes |

## A026 Size quantity grid
| Today | New | |
|---|---|---|
| One numeric box per size, size above it, placeholder 0 | D:126 NumberField "Size X" (empty, no "0") | yes; note: no "0" placeholder |

## C207 Product name editor
| Today | New | |
|---|---|---|
| Name + "Edit" | D:169 | yes (off until "name.save" passes) |
| Input focused on Edit, spoken "Product name" | no focus, spoken "Name" | **GAP→fixed** (NAME_FIELD, D:172) |
| Enter saves, Escape cancels | D:172 | yes |
| "Save" / "Saving…", disabled until canSave; "Cancel" | D:173-174 ("Save Name") | yes |
| status message (error red / saved green), role alert/status | D:167 | yes |
| Rule "…renamed by <three named owners>…" | D:168 "…by the owners…" | yes: "the owners" on purpose (as Type) |
| Whole editor | NameSection on the lifted editor (useProductNameEditorEngine) and core.setProductNameCall | yes (Save off: "Not tested yet" until "name.save" passes) |

## C313 Find box / C314 Upload box
| Today | New | |
|---|---|---|
| Find box / Close box | B:83-85 | yes |
| " · finding box…" / " · drawing the box…" | B:88 ("Finding box…", "Drawing the box…") | yes |
| Brand + kind, "(brand taken from the first word of the name)" | B:76 | yes |
| Generate with this box / Box kept ✓ / Use this box | B:91 | yes |
| Other boxes / Hide other boxes, picks, "last used" | B:93-97 | yes |
| Kept note, drawn warning, "No box found…", error | B:67-73 | yes |
| Generate box, Upload box, Search again | B:98-104 | yes |
| Upload: "Use for all <brand> <kind>", "Save box"/"Saving…", Cancel, saved note, error | B:39-51 | yes |
| Auto box "Generate with the <brand> box" | B:79-82 | yes (not used on the detail page, as today) |
| Every button | FindBoxPanel + UploadBoxPanel on core.productBoxApi, both kept as today | yes (off: "Not tested yet" until box.* pass) |

## C315 Style code chips
| Today | New | |
|---|---|---|
| Chip tap copies, "✓ copied" / "copy failed" 1.4 s | D:190-200 "Copied" / "Copy Failed" | yes |
| title "Tap to copy X" | footer "Tap a code to copy it." D:184 | yes |
| Empty text | D:182 | yes |

## A025 AI Name Cleanup (products.names)
| Today | New | |
|---|---|---|
| Owner only (isSuperAdmin) | N:20, menu link only for the owner L:79 | yes |
| "AI Name Cleanup" + "N to review" | N:30 "Name Clean-up", context "N to review" | yes |
| "Run AI on next" number 1-500 | N:32 | yes |
| "Generate suggestions" / "Running…" | N:33 | yes (off: a paid run, "names-run") |
| "Approve N high-confidence (≥85%)" / "Approving…" | N:34 | yes |
| "Approve all (N)", confirm "Approve ALL N suggestions? …" | N:35; confirm in engine | yes |
| runMsg; "N already decided (hidden)." | N:28-31 | yes |
| Empty "No name suggestions to review. Use “Generate suggestions” to run the AI over products that don’t have a proposal yet." | wording changed | **GAP→fixed** (NAMES_EMPTY, N:38) |
| Per row: photo, "N% sure" coloured as confColor, "no change suggested", old name struck through | N:44-56 | yes |
| Editable suggestion, spoken "Suggested name (editable)" | spoken "New Name" | **GAP→fixed** (SUGGESTED_FIELD, N:58) |
| "Approve" ("…" while busy), disabled when busy or no name | N:59 ("Saving…") | yes |
| "Reject", disabled when busy | N:60 | yes |
| Also reached from AI Studio > Name Cleanup | only from the products list menu | note: AI Studio home is the lead's homes.jsx |

## Needs the lead
1. ~~setProductNameCall~~ done: in engine/core (lift joined); the rename editor is drawn, Save off until tested (C207).
2. ~~productBoxApi~~ done: in engine/core (lift joined); Find box and Upload box are drawn, off until tested (C313/C314).
3. **Same-writes jobs and reviews** for every write key (photo, box-photo, name.save, type, sizes, receive, prices, shoebox, printed-barcode, hubs, delete, names-decide, names-bulk, names-run, box.*): all OFF now.
4. **products.distribute (P20) and stock.barcodes (P18)** must exist for the after-receive steps; else "Not ready yet".
5. **Needs a Person** is read once by the admin host (useSaveIssues) and drawn on products.list as today; products.add.saving (P20) carries SavingProductsList and can read the same useSaveIssues.
6. ~~Wording with real names~~ settled: the new screen says "the owners" (no staff names in the public repo).
7. **Link to products.names from AI Studio**: homes.jsx (lead).
8. ~~A product that disappears~~ done: as today, the detail goes back by itself once (only when it was there, and only while on top); a product never there still says so with Back.

## Count
6 gaps fixed in src/next/screens/P19-catalogue-more.jsx (tested in P19-catalogue-more.test.jsx): list subtitle, search words,
detail summary chips, name editor focus and spoken name, names empty words, suggestion spoken name. 2 GAP→lead (lifts), plus notes above.
Writes untouched; every write still off.
