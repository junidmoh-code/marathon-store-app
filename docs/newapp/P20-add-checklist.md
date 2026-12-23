# P20-add: independent check of products.add against today's add flow

Checked on 23 Dec 2026, from the code only. No build or browser was run, so nothing here proves how a screen looks or moves.
Old side: AdminView's add flow (src/App.jsx, its drawing; src/engine/admin.jsx from the lifter) and the drawings of
CategoryFirstStep, CategorySelect, StyleCodeGate, StyleCodeBypass, DuplicateSuggestPanel, NewProductForm,
PrintedBarcodeCapture, GuidedPhotoCamera, SizeQtyBoxes, CandidateCards, with their lifted .engine.jsx files.
New side: src/next/screens/P20-add.jsx (line numbers below are P20-add.jsx at commit aba1b7e6; this check adds one import line at the top, so add 1 after it), P20-add-parts.jsx, P20-add-more.jsx.

Legend: **yes** = shown, **GAP→fixed** = missing or different, fixed in P20-add-more.jsx, **note** = differs on purpose or could not be checked here.

## A035 Add Product flow
| Today | New | |
|---|---|---|
| Category first, then the style code gate only for enforced categories, then the form | P20-add.jsx:73-80 | yes |
| Cancel on category / gate closes the form | :70, :118, :187 | yes |
| Duplicate pick opens the existing product with what was typed (receivePrefill) | :75-80 | yes |
| Gate "add stock" opens the existing product | :72 | yes |
| Alerts/confirms in addProduct: fitted-cap sizes, caps switch confirm, location, perfume barcode, missing photo, create-anyway confirm, save-accept, partial save, barcode attach failures, save failure, photo prepare failure; "unsaved form" confirm | src/engine/admin.jsx:313-1058, run unchanged (native dialogs) | yes (same code); note: native alert/confirm, no kit Alert |
| saveAttempted validation lines | :308, :312, :320, :323, :333, :391, :421 | yes |
| "N no-code (x%)" exemption count beside Add Product (AdminView header) | not on products.add | note: it sits in the product list header today; P19's list, not this screen |

## C194 Category step (CategoryFirstStep)
| Today | New | |
|---|---|---|
| "Add Product", "Step 1 · What is it?" | :117 | yes |
| Fallback warning "Using the built-in category list…" | :105, :119 | yes |
| "Category REQUIRED" | :120 | yes |
| Next hint (style code / straight to details) | :121 | yes |
| Continue, "Loading…" until config ready, disabled until chosen | :118 | yes |
| Cancel | :118 | yes |

## C195 Category select
| Today | New | |
|---|---|---|
| Grouped options, placeholder "Select a category…" | :96-104 | yes |
| Orphan "— unavailable, pick again", misconfigured "— misconfigured, fix in console" disabled | :98-99 | yes |
| Invalid/focus ring | PickerRow error prop :312 | yes |

## C198 Duplicate suggestions (DuplicateSuggestPanel)
| Today | New | |
|---|---|---|
| "Already in the catalogue" / "Possibly the same", USE THIS → | :369-370 | yes |
| Resolved: "This code is already …" text | :362 | yes |
| Resolved action "ADD STOCK TO IT →" | was "Add Stock" | **GAP→fixed** (DUP_ADD_CTA, :363) |
| "Not this one?" | :364 | yes |
| "None of these — create new", always offered | :359, :364, :371 | yes |
| units / "units unknown" reasons | :358 (rowReasons) | yes |

## C199 Guided camera (GuidedPhotoCamera)
| Today | New | |
|---|---|---|
| Full-screen camera with the pose, Close, "◉ Take photo"/"Taking photo…", "Choose from photos", "Camera unavailable…" | :403-405 (today's component, unchanged) | yes |
| | | note: drawn inside a kit Cover; the camera is its own fixed full-screen layer over it. Not seen in a browser: S145T should look once |

## C200 Photo step tile (GuidedPhotoStep)
| Today | New | |
|---|---|---|
| Title, "✓ TAKEN" / "REQUIRED", instruction | :394 | yes |
| Take X / Retake, Choose from photos, disabled while saving | :396-397 | yes |
| Empty tile shows the pose outline (GuideOutline) | was a camera icon | **GAP→fixed** (PoseThumb, :394) |
| Red "invalid" tile after a failed save | footer turns red :391 | yes (on the group, not the tile) |

## C203 New Product form
| Today | New | |
|---|---|---|
| "New Product", "Step 2 of 2" with a code | :302 | yes |
| Style code row, image, Change | :304-305 | yes |
| Fallback warning (long) | :306 | yes |
| Name REQUIRED, placeholder, error | :308 | yes |
| Category REQUIRED, error, headwear notes | :311-313 | yes |
| "Product photo" label REQUIRED when a step is required | header had no Required | **GAP→fixed** (photoHeader, :390) |
| Plain photo button "Tap to upload photo"/"Photo uploaded — tap to change" | :384 | yes |
| Opening stock, Receive into *, error | :319-321 | yes |
| Size run, hint, error | :323-325 | yes |
| Qty boxes / one-size note | :326-329 | yes |
| "Enter 0 …", units → location | :330 | yes |
| Hubs, clothing Hub 1 off, "Clothing cannot be stocked at Hub 1." AND "Select at least one hub." together | error replaced the clothing note | **GAP→fixed** (HubsFooter, :333) |
| Pricing optional, PriceFlag | :337-340 | yes |
| Shoebox option (auto-checked for footwear), not for clothing | :342 | yes |
| SKU line (two texts) | :343 | yes |
| Save Product / "Saving…", disabled until canSave | :303 | yes; note: OFF with "Not tested yet" (writes untested) |

## C206 Printed barcode (PrintedBarcodeCapture)
| Today | New | |
|---|---|---|
| Captured code, "Check this against the box…", "Not this one — photograph it again" | :423-430 | yes |
| Conflict text (new product wording), "Photograph a different barcode" | :432-436 | yes |
| "📷 Photograph the barcode", busy texts, hint | :442 | yes |
| LabelCamera (title, hint, "◉ Capture the barcode") | :449-451 | yes |
| Typed number box: placeholder "…or type the number, e.g. 6291106065114", label "Printed barcode number from the box" | shorter placeholder, no spoken label | **GAP→fixed** (BARCODE_TYPED, :443) |
| Use shop barcode toggle (two texts), amber note | :445, :448 | yes |
| Error under the panel | :421 | yes |

## C210 Size quantity boxes
| Today | New | |
|---|---|---|
| One box per chosen size, "Quantity received, size X" | :328 (NumberField "Size X") | yes |
| One-size: single "Quantity" + note | :326-327 | yes |

## C213 Bypass (StyleCodeBypass)
| Today | New | |
|---|---|---|
| Intro text, 1/2/3 sections, placeholder, Enter searches | :269-270 | yes |
| Search existing products / Search again, disabled under 3 letters | :273 | yes |
| No match (green) / N similar (amber) + list | :271-274 | yes |
| Reasons with hints | :276 | yes |
| Readiness hints (name / search / reason) | :277 | yes |
| "Add without a style code", "← Back to the style code" | :279-280 | yes |

## C214 Gate: enter
| Today | New | |
|---|---|---|
| Tongue label reader, label photo kept/removed note | :190-194 | yes |
| readNote, error | :195, :200 | yes |
| Type it in, Enter looks up, "Will be saved as …", unusual format | :196-199 | yes |
| Continue / "Save this code and continue" / "Checking…" | :186 | yes |
| "This shoe has no style code" (subordinate) | :202 | yes |
| Cancel | :187 | yes |

## C215 Gate: similar
| Today | New | |
|---|---|---|
| Warning, candidate cards (add stock), "None of these — it's a new shoe", "← Different code" | :137-143 | yes |

## C216 Gate: already have it
| Today | New | |
|---|---|---|
| Good note, shared-code note, duplicate-flagged note, "Which one are you holding?" | :237-240 | yes |
| Cards, code · category, "✓ This code is registered to this product" | :241-256 | yes |
| TAP / SELECTED on a card that can be chosen | only a tick when chosen | **GAP→fixed** (PickMark, :253) |
| Blocked note (three reasons) | :257 | yes |
| "Add stock to this product" / "Select a product first", disabled until certain | :225 | yes |
| "None of these — it's a new colourway of this code" | was "New Colourway" | **GAP→fixed** (NEW_COLOURWAY, :233; now on its own line) |
| "← Different code" | :234 | yes |

## C217 Gate: found
| Today | New | |
|---|---|---|
| Corrected-read warning, photo / "No catalogue photo", name, colourway, code | :151-157 | yes |
| "✓ Confirm — this is it", "✗ Not this shoe — enter it myself" | :148-149 | yes |
| Similar cards, rejecting note | :159-160 | yes |

## C218 Gate: lookup unavailable
| Today | New | |
|---|---|---|
| Warning, error, code, "Try the lookup again"/"Checking…", "Add it anyway" (not when claim orphaned), "← Back" | :163-171 | yes |

## C219 Gate: unknown
| Today | New | |
|---|---|---|
| Note, code, similar cards with "But check these first…", "Enter the details", "← Different code" | :173-180 | yes |

## C312 Candidate cards
| Today | New | |
|---|---|---|
| Photo / NO IMAGE, name, code "(pending)", reasons, CTA, Enter/Space | P20-add-parts.jsx CandidateRows | yes (ProductPic's own empty picture stands for NO IMAGE; a real button gives Enter/Space) |

## C389 Camera guide shapes
| Today | New | |
|---|---|---|
| Outline on the live camera | GuidedPhotoCamera, unchanged | yes |
| Outline on the empty step tile | | **GAP→fixed** with C200 |

## Count
7 gaps found, 7 fixed in src/next/screens/P20-add-more.jsx (tested in P20-add-more.test.jsx). Writes untouched; Save stays off.
Open, not fixable from code alone: how the two cameras look inside the kit Cover (C199, C206) needs one look in a browser.

## The print.open key: what switching it on lets through
One key, two buttons (src/next/screens/P20-add-parts.jsx and P20-add-saving.jsx, the comments beside PASSED name the same):

- **Print Labels** on the step after a save (P20-add-parts.jsx PrintStep): `H.setPrintOpen(false)`, then the print sheet opens (`stock.barcodes`, P18's BarcodePrint, whose engine reserves the barcodes as it opens; today's app if that screen is not built).
- **Distribute / print labels**, **Print labels** or **Received** on a Still Saving row (P20-add-saving.jsx): AdminView's `onDraftReceived` (engine/admin.jsx `openReceivedFollowUp`). It sets `lastReceived` and `distribUsesPrintedBarcode`; for stock at Central of an unknown kind it reads `products/<id>/category` and `products/<id>/productType`; then a sneaker or clothing item at Central asks the server for the intake pop-up (`requestIntakePopup`, callable `intakeAutoSolveRestock`), any other kind at Central opens Share Out (`setDistribProduct`), and stock received elsewhere without a printed barcode opens the print step (`setPrintOpen(true)`).

Not covered by print.open: Share Out's own Create (`distribute.create`), Try Now (`saving.trynow`), and starting today's outbox (`productOutbox`).
