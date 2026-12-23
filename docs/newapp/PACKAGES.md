# The 30 packages

One package = one builder = one branch, `newapp/<package>` (for example `newapp/P11-locator`). README.md says how to claim one.

**Start** says how to begin:
- **NOW**: the old code is in files of its own that you can import.
- **AFTER A LIFT**: part of the logic is still inside `src/App.jsx`, in components that are not exported. It must be moved out by the lifter first (BUILDING.md, step 3). The package text says which parts can start without it.

## Your files, and no others

| What | Where |
|---|---|
| Package file: names your screens | `src/next/packages/<package>.js` |
| Screens | `src/next/screens/<package>.jsx`, or several: `src/next/screens/<package>-<name>.jsx` |
| Hosts, if you need one | `src/next/hosts/<package>.jsx` |
| Lift entries, if you need one (LIFTING.md) | `scripts/diag/newapp/lift/<package>.json`, and for an old file other than App.jsx what the lifter writes: that file, its `.engine.jsx`, `lift/<package>.sha.json`. One old file is lifted by one package only |
| Same-writes jobs | `scripts/diag/newapp/writes/<package>.mjs` |
| Press jobs | `scripts/diag/newapp/press/<package>.mjs` |

Shared files belong to the lead: everything directly in `src/next/`, `src/next/packages/slice.js`, and the screens that exist already (`homes`, `hub`, `shop`, `settings`, `shared`, `signin`, `notbuilt`, `find`). Need a change there? Write it in your hand-in; do not make it.

## How to read a package

- **Lines** are ids. `homes.tsv` says which new screen each one goes to. `capability-map.tsv` says what it is today: name, old code, how it is reached, who may, every button, every state, what it reads and writes. Together they are your list of work. `A...` lines come from `src/App.jsx`, `C...` lines from other files, `T...` lines are tabs of the live app that had no line of their own.
- A line whose screen is `cmp.something` is a shared part (see components.md): use the part inside your screens. `retired` means nobody can reach it today: build nothing.
- **Old code** was read once to make this list. Read it again yourself before you build: the code decides, not this page.
- `role`, `tab` and `hash` in a `more` line are where the old app has that job. The "Open in the Current App" button uses them.
- "Guarded" files are listed in `.github/scripts/junid-approved-guard.sh`. They never change, but since 23 Dec 2026 the new screens may share their logic: "Guarded files" in BUILDING.md.

`node docs/newapp/check.mjs` proves that all 561 lines are in exactly one package or in the slice, and that the names on this page exist in the code.

| Package | Area lead | Start | Screens | Lines |
|---|---|---|---|---|
| [P01-shop](#p01-shop) | Shop | NOW | shop.label, shop.retag, you.retag | 10 |
| [P02-displaychecks](#p02-displaychecks) | Shop | NOW | shop.checks, shop.checks.settings | 13 |
| [P03-cardslip](#p03-cardslip) | Shop | NOW | shop.cardslip | 2 |
| [P04-hublists](#p04-hublists) | Orders | AFTER A LIFT | orders.refills, orders.display, orders.refills.detail | 7 |
| [P05-layby](#p05-layby) | Orders | NOW | orders.layby, orders.pulls, orders.concrete, orders.layby.scan | 10 |
| [P06-track](#p06-track) | Orders | AFTER A LIFT | orders.track, orders.returns | 8 |
| [P07-restock](#p07-restock) | Stock moves | AFTER A LIFT | stock.restock, stock.restock.history, stock.restock.sold | 16 |
| [P08-transfer](#p08-transfer) | Stock moves | NOW | stock.transfer, stock.setqty | 8 |
| [P09-intake](#p09-intake) | Stock moves | NOW | stock.introduce, and the intake pop-up | 8 |
| [P10-moves](#p10-moves) | Stock moves | NOW | stock.transit, stock.excess, stock.shipment, stock.movements, stock.shelfchecks | 9 |
| [P11-locator](#p11-locator) | Stock checks | NOW | stock.locator, stock.totals, stock.audit, stock.locator.product | 5 |
| [P12-count](#p12-count) | Stock checks | NOW | stock.count, stock.count.session, stock.count.review | 13 |
| [P13-cleanup](#p13-cleanup) | Stock checks | NOW | stock.cleanup, stock.duplicates, stock.duplicates.merge | 22 |
| [P14-displays](#p14-displays) | Stock checks | NOW | stock.displays, stock.displays.records, stock.displays.labels | 8 |
| [P15-health](#p15-health) | Stock checks | NOW | stock.health, stock.attention, stock.health.detail, stock.decisions | 31 |
| [P16-missing](#p16-missing) | Stock checks | NOW | stock.missing, stock.missing.solve | 21 |
| [P17-policy](#p17-policy) | Stock checks | NOW | stock.settings.engine, stock.settings.engine.category, stock.settings.seating, stock.product | 25 |
| [P18-labels](#p18-labels) | Stock checks | NOW | stock.barcodes, stock.labels, stock.settings.printers | 8 |
| [P19-catalogue](#p19-catalogue) | Products | AFTER A LIFT | products.list, products.detail, products.names | 17 |
| [P20-add](#p20-add) | Products | AFTER A LIFT | products.add, products.add.saving, products.distribute | 27 |
| [P21-pricing](#p21-pricing) | Products | AFTER A LIFT | products.prices, products.categories, products.pricing, products.specials, products.marketing, products.settings.taxonomy | 23 |
| [P22-photos](#p22-photos) | Products | AFTER A LIFT | products.photos, products.photos.replace, products.arrivals, products.concrete, products.concrete.all, products.settings.styles, products.settings.stylekit, products.settings.spend | 32 |
| [P23-publish](#p23-publish) | Products | NOW | products.publish, products.publish.detail | 9 |
| [P24-blackfriday](#p24-blackfriday) | Products | NOW | products.bf, products.bf.candidates | 15 |
| [P25-team](#p25-team) | Manage | NOW | you.team, you.devices, you.alerts, you.team.person | 13 |
| [P26-insights](#p26-insights) | Manage | AFTER A LIFT | you.insights, you.insights.report, you.insights.audit | 16 |
| [P27-customers](#p27-customers) | Manage | AFTER A LIFT | you.customers, you.broadcast, you.customers.detail | 9 |
| [P28-social](#p28-social) | Manage | NOW | you.social, you.social.settings | 9 |
| [P29-cards](#p29-cards) | Manage | NOW | you.cards, you.cost, you.cards.terminals | 10 |
| [P30-network](#p30-network) | Manage | NOW | you.network, you.shipping, you.mirror, you.screens, orders.online | 13 |
| slice (the lead's) | - | mostly done | see the end | 136 |

## P01-shop

- **Start:** NOW
- **Lines:** A045-A047 A051 A053 A058 A066 A144 C174 C285
- **Screens, already in the registry:** `shop.label` `shop.retag` `you.retag`
- **Old code to call:** `src/components/assistant/AssistantLabelFinder.jsx` `src/components/assistant/assistantCodeLookup.js` `src/components/stock/TongueLabelReader.jsx` `src/components/bfCandidates/BfSaleStoreList.jsx` `src/components/bfCandidates/bfCandidatesApi.js`
- **Calls:** readStyleCodeLabel (through the reader), bfSaleStoreList.
- **Take care:**
  - The first screens already open the old label finder over the page (`LabelFinder` in src/next/screens/shop.jsx). Draw shop.label as a screen and tell the lead, who swaps that one line.
  - Nobody can reach refill mode (`mode === "cr"`), the refill tracking pages or the shop stock panel in today's app: they were switched off by the owner. Do not bring them back. That covers A045, A046, A047, A051, A053 and A058. The registry still has rows for shop.stock and shop.refill.tracking; leave them undrawn.
  - shop.retag opens in the old app at #bf-sale-list, or #bf-sale-list/<shop>. Pass the shop the same way: the screen is given `hash`. you.retag is the same screen for a signed-in person with no Shop area (hub staff get this alert too): give both keys the same component.

## P02-displaychecks

- **Start:** NOW
- **Lines:** C242-C254
- **Screens, already in the registry:** `shop.checks`
- **Screens to add in your package file, under `more`:**
  ```js
  "shop.checks.settings": { title: "Display Check Settings", job: "Which shops check displays, when, and who.", card: "display_checks", role: "display_checks" },
  ```
- **Sheets and covers inside those screens (not screen keys):** `shop.checks.sheet` `shop.checks.scan`
- **Old code to call:** `src/pages/DisplayChecks/index.jsx` `src/pages/DisplayChecks/useDisplayChecks.js` `src/pages/DisplayChecks/feedModel.js` `src/pages/DisplayChecks/session.js` `src/pages/DisplayChecks/TodayView.jsx` `src/pages/DisplayChecks/AvailabilityView.jsx` `src/pages/DisplayChecks/AnalyticsView.jsx` `src/pages/DisplayChecks/CheckSheet.jsx` `src/pages/DisplayChecks/StyleCodeCapture.jsx` `src/pages/DisplayChecks/SettingsView.jsx` `src/pages/DisplayChecks/WebsiteOrdersStrip.jsx`
- **Calls:** completeDisplayCheck; displayChecks_settings; the style code queue.
- **Take care:**
  - Segments, not four screens: Today, Availability, Analytics. Settings is its own screen, only for people with the manage right (`canManage` in index.jsx); the shop's on/off switch only for the owner.

## P03-cardslip

- **Start:** NOW
- **Lines:** C227 C228
- **Screens, already in the registry:** `shop.cardslip`
- **Old code to call:** `src/components/cardrecon/CardSlipScreen.jsx` `src/components/cardrecon/slipTerminals.js` `src/components/cardrecon/slipScope.js` `src/components/cardrecon/photoIntake.js` `src/components/cardrecon/captureFailure.js`
- **Calls:** cardBatchCapture.
- **Take care:**
  - Small. A good first package.
  - Shares helper files with P29. Only read them.

## P04-hublists

- **Start:** AFTER A LIFT
- **Lines:** A075 A082-A087 T002 T003
- **Screens, already in the registry:** `orders.refills` `orders.display`
- **Screens to add in your package file, under `more`:**
  ```js
  "orders.refills.detail": { title: "Clothing Refill", job: "One clothing refill, size by size.", card: "warehouse", role: "warehouse", tab: "clothing" },
  ```
- **Sheets and covers inside those screens (not screen keys):** `orders.displaysize`
- **Old code to call:** `src/engine/warehouse.jsx` `src/App.jsx` `src/next/screens/hub.jsx` `src/components/stock/sizeChipTheme.js`
- **Calls:** Only what `useHub()` returns: fulfillCRBatch, undoClothingRefill, setDisplayRefillStatus, undoDisplayRefill.
- **Take care:**
  - The engine is ready: `useHub()` already gives the lists (clothingActiveBatches, clothingCompletedBatches, dueWithRevived, completedSansRevived) and the actions. What is still inside App.jsx is the state of the open card (`CRFulfillCard`) and the size question (`DisplayRefillsTab`). Read them first and lift them if they hold more than what is open.
  - Put `<HubLists here="clothing" />` (from screens/hub.jsx) at the top, so the other hub lists stay one tap away.
  - The On Hold panel (A075) is always empty in today's app: its list is written as empty in the code. Nothing to build. Out of stock, substitute and display pair (A077) are already done in the queue.
  - This writes refill data. Same calls, same arguments, nothing else. Sending needs `canFulfilCR`, as today.

## P05-layby

- **Start:** NOW
- **Lines:** A079-A081 C081 C082 C143 C232 C234 C235 C237 T004 T006 T007
- **Screens, already in the registry:** `orders.layby` `orders.pulls` `orders.concrete`
- **Screens to add in your package file, under `more`:**
  ```js
  "orders.layby.scan": { title: "Scan a Parcel", job: "Read the code on a layby parcel.", card: "warehouse", role: "warehouse", tab: "layby" },
  ```
- **Old code to call:** `src/components/layby/LaybyTab.jsx` `src/components/layby/useLayby.js` `src/components/layby/contract.js` `src/components/layby/laybyItems.js` `src/components/layby/QrScanner.jsx` `src/components/stock/Hub3PullTab.jsx` `src/components/stock/hub3PullCore.js` `src/components/stock/PineDesignerTab.jsx` `src/components/stock/pineDesignerCore.js`
- **Calls:** hub3PullSend, pineDesignerSend; the layby writes of useLayby.js.
- **Take care:**
  - `useLaybyActs` in src/next/screens/hub.jsx already does the layby actions for the queue. Use it.
  - `Hub3PullView` and the Pine view are exported and take their data and `callSend` as props: that shows you which calls to make.
  - orders.pulls exists for Hub 3 only and orders.concrete only where the hub has that tab. `useHub().tabDefs` says which.
  - The "send to hub" lines (C081, C082) belong here: they are the same Hub 3 list, not a Stock job.

## P06-track

- **Start:** AFTER A LIFT
- **Lines:** A088-A091 A106-A109
- **Screens, already in the registry:** `orders.track` `orders.returns`
- **Old code to call:** `src/App.jsx`
- **Calls:** today's order lookup and today's return writes.
- **Take care:**
  - Logic to lift: `CustomerView` (track) and `ReturnsView` (returns), both in App.jsx.
  - The website orders settings page (orders.online) is in P30.

## P07-restock

- **Start:** AFTER A LIFT
- **Lines:** A095-A103 A105 C150 C363-C367 T008
- **Screens, already in the registry:** `stock.restock` `stock.restock.history`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.restock.sold": { title: "Clothing Sold", job: "What sold, and refilling it from another place.", card: "source", role: "source" },
  ```
- **Sheets and covers inside those screens (not screen keys):** `stock.restock.supply`
- **Old code to call:** `src/App.jsx` `src/components/stock/RefillQueue.jsx` `src/components/stock/refillQueueCore.js` `src/components/stock/RefillHistory.jsx` `src/components/stock/refillHistoryCore.js` `src/components/stock/useRestocks.js`
- **Calls:** the picking claim, the transfer movement and the request answer, exactly as RefillQueue does them.
- **Take care:**
  - Logic to lift: `SourceView`, `ClothingSoldView` and `ClothingRefillSheet` in App.jsx, and the inside of `RefillQueue`.
  - RefillQueue.jsx, RefillHistory.jsx and their cores are guarded files: they never change, not even by a lift. Share their logic by one of the two ways in "Guarded files" in BUILDING.md.
  - The highest-risk package: it moves stock and answers refill requests. Do the same-writes test first, the looks second.
  - The shelf checks strip at the top of Source (A104) is P10's. Leave a row for it only if P10 is merged.

## P08-transfer

- **Start:** NOW
- **Lines:** C001 C154 C155 C164-C168
- **Screens, already in the registry:** `stock.transfer` `stock.setqty`
- **Sheets and covers inside those screens (not screen keys):** `stock.scan`
- **Old code to call:** `src/components/stock/Transfer.jsx` `src/components/stock/transferDraft.js` `src/components/stock/transitDoc.js` `src/components/stock/transitLanes.js` `src/components/stock/SetQuantity.jsx` `src/components/stock/Adjust.jsx` `src/components/stock/CameraScanner.jsx` `src/components/stock/TongueLabelReader.jsx` `src/components/stock/scanResolve.js` `src/components/stock/applyMovement.js` `src/components/stock/InitialDistributionWizard.jsx`
- **Calls:** applyMovement, manualTransferClear, readStyleCodeLabel.
- **Take care:**
  - stock.setqty holds two old tabs: Set Qty and Adjust. Adjust is for `actorRole === "admin"` only. Set Qty is for admin, warehouse, or the `stock_add` permission (`canStock` in StockView.jsx). The registry card is only `stock`, so your screen must check this itself.
  - Transfer.jsx is a guarded file and keeps most of its logic inside the component. Share it by one of the two ways in "Guarded files" in BUILDING.md.
  - The saved draft on the device must keep the same key and shape.

## P09-intake

- **Start:** NOW
- **Lines:** C064 C106-C112
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.introduce": { title: "Introduce Products", job: "Start stock for products that exist but were never placed.", card: "health", role: "health" },
  ```
- **Old code to call:** `src/components/stock/IntakeRefillSheet.jsx` `src/components/stock/intakeRestock.js` `src/components/stock/intakeKinds.js` `src/components/stock/IntroduceExisting.jsx` `src/components/stock/introduceExistingCore.js`
- **Calls:** intakeAutoSolveChoose, intakeAutoSolveConfirm, intakeAutoSolveCancel, intakeAutoSolveRestock.
- **Take care:**
  - Intake is not a page today. It is a pop-up that opens by itself after stock is received (`requestIntakePopup`). The new app already shows the old pop-up everywhere (src/next/App.jsx). Draw a new one with the same props and tell the lead, who swaps it. It has no registry row and needs none.
  - IntroduceExisting.jsx is a guarded file: never changed; share its logic as "Guarded files" in BUILDING.md says.

## P10-moves

- **Start:** NOW
- **Lines:** A104 C052 C053 C101 C129 C130 C159 C238 C239
- **Screens, already in the registry:** `stock.transit` `stock.excess` `stock.shipment` `stock.movements`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.shelfchecks": { title: "Shelf Checks", job: "Look on the shelf for website orders.", card: "source", role: "source" },
  ```
- **Old code to call:** `src/components/stock/InTransit.jsx` `src/components/stock/transitDoc.js` `src/components/stock/ExcessHubToCentral.jsx` `src/components/stock/excessComputation.js` `src/components/stock/MoveExcess.jsx` `src/components/stock/moveExcessCore.js` `src/components/stock/StockHoldRelease.jsx` `src/components/stock/stockHoldStore.js` `src/components/stock/stockHoldCore.js` `src/components/stock/MovementHistory.jsx` `src/components/online/ShelfChecksPanel.jsx` `src/components/online/ShelfProgressCard.jsx`
- **Calls:** applyMovement, the stock hold store, webShelfList, webShelfAnswer, webShelfProgress.
- **Take care:**
  - Move Excess is for `actorRole === "admin"` only: check it in your screen. Excess to Central is opened from Inventory Health today (HealthView.jsx passes it `products` and `actorRole`).
  - There is no "send to hub" screen under Stock: the only such list is Hub 3's, under Orders (P05).
  - The shelf checks progress table (C240) is part of the website orders settings: P30.

## P11-locator

- **Start:** NOW
- **Lines:** C131 C156 C341-C343
- **Screens, already in the registry:** `stock.locator` `stock.totals` `stock.audit`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.locator.product": { title: "Product", job: "One product in every location, size by size.", card: "stock_locator", role: "stock_locator" },
  ```
- **Old code to call:** `src/components/stockLocator/StockLocator.jsx` `src/components/stockLocator/useLocatorStock.js` `src/components/stockLocator/locatorCore.js` `src/components/stockLocator/locatorSearch.js` `src/components/stock/NetworkTotals.jsx` `src/components/stock/networkTotalsStore.js` `src/components/stock/networkTotalsCore.js` `src/components/stock/StockAuditView.jsx` `src/components/stock/stockAuditStore.js` `src/config/stockAudit.js`
- **Calls:** markHubRowFixed, markRotationRowFixed. Everything else only reads.
- **Take care:**
  - The best first package: the logic is already in store and core files. BUILDING.md uses stock.audit as its example.
  - Other screens open stock.locator with `{ productId }` (screens/find.jsx does): open that product at once.
  - The recent list on this device keeps its key, marathon.stockLocator.recent.

## P12-count

- **Start:** NOW
- **Lines:** C019-C025 C036 C096-C100
- **Screens, already in the registry:** `stock.count` `stock.count.session` `stock.count.review`
- **Screens to add in your package file, under `more`:**
  ```js
  // stock.count.session: already in the registry since 23 Dec, card `stock_admin`: do not put it under `more`
  // stock.count.review: already in the registry since 23 Dec, card `stock_admin`: do not put it under `more`
  ```
- **Old code to call:** `src/components/stock/HubSneakerCount.jsx` `src/components/stock/hubCountStore.js` `src/components/stock/hubCountCore.js` `src/components/stock/CountModeToggle.jsx` `src/components/stock/EnginePauseToggle.jsx` `src/components/stock/CountSession.jsx` `src/components/stock/CountedStockReview.jsx` `src/components/stock/applyMovement.js`
- **Calls:** applyMovement, setCellState, the hub count store.
- **Take care:**
  - Two different jobs with two doors. Hub Count (stock.count, card `hub_count`) lives today inside HubCleanup.jsx. CountSession and CountedStockReview are Stock tabs for `actorRole === "admin"` only: check it in your screens.
  - For the hub count give the old code the STORED stock role (`app.permRecord?.stockRole || null`), not the widened `app.stockRole`. App.jsx explains why beside `ROLES.HUB_SNEAKER_COUNT`.
  - The count mode and engine pause switches (C019, C036) are shown on the count screen to those who may adjust. Draw them where they are used.

## P13-cleanup

- **Start:** NOW
- **Lines:** C018 C033-C035 C083-C094 C116-C119 C162 C163
- **Screens, already in the registry:** `stock.duplicates`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.cleanup": { title: "Hub Clean-up", job: "Register displays, count, and clear leftovers.", card: "hub_count", role: "hub_sneaker_count" },
  // stock.duplicates (today's Stock tab, DuplicatesTab.jsx): already in the registry since 23 Dec, card `stock_admin`: do not put it under `more`
  // DuplicatesReview.jsx opens with the hub_count card today: give it a key of its own, stock.duplicates.review, card "hub_count"
  "stock.duplicates.merge": { title: "Merge Products", job: "Join two records into one.", card: "hub_count", role: "hub_sneaker_count" },
  ```
- **Sheets and covers inside those screens (not screen keys):** `stock.scan`
- **Old code to call:** `src/components/stock/HubCleanup.jsx` `src/components/stock/hubCleanupStore.js` `src/components/stock/hubCleanupCore.js` `src/components/stock/DuplicatesHome.jsx` `src/components/stock/DuplicatesReview.jsx` `src/components/stock/duplicatesReviewStore.js` `src/components/stock/DuplicatesTab.jsx` `src/components/stock/MergeProducts.jsx` `src/components/stock/mergeSearch.js` `src/components/stock/mergeDispositionStore.js` `src/components/stock/CameraScanner.jsx` `src/components/stock/TongueLabelReader.jsx`
- **Calls:** mergeProducts, duplicatesResolve, labelAlias, styleCodeSibling, productIdentity.
- **Take care:**
  - DuplicatesTab is a Stock tab for `actorRole === "admin"`. DuplicatesReview opens with the `hub_count` card. Show each part only to those who have it today.
  - HubCleanup.jsx is about 2,000 lines with its logic inside. Take duplicates first, cleanup second.
  - A merge cannot be undone. Keep today's confirm step word for word in meaning.

## P14-displays

- **Start:** NOW
- **Lines:** C026 C027 C029-C032 C170 C263
- **Screens, already in the registry:** `stock.displays` `stock.displays.records`
- **Screens to add in your package file, under `more`:**
  ```js
  // stock.displays.records: already in the registry since 23 Dec, card `stock_admin`: do not put it under `more`
  "stock.displays.labels": { title: "Display Labels", job: "Print the labels for registered displays.", card: "display_registration", role: "display_registration" },
  ```
- **Old code to call:** `src/components/stock/DisplayRegistrationView.jsx` `src/components/stock/displayRegistrationStore.js` `src/components/stock/displayRequestStore.js` `src/components/stock/displayOutbox.js` `src/components/stock/displayRowStore.js` `src/components/stock/DisplayRecordsTab.jsx` `src/components/stock/displayRecordCleanup.js` `src/components/LabelPrintView.jsx` `src/components/stock/printDispatch.js`
- **Calls:** the display register and display request stores; printing.
- **Take care:**
  - The old screen gets `products`, `orders`, `ordersScope={myShop}` and `myShop`. The order list is what stops a second request for the same display. Pass all four (`app.products`, `app.orders`, `app.myShop`).
  - Display Records is a Stock tab for `actorRole === "admin"` only.
  - Label output must not change: call the same print function.

## P15-health

- **Start:** NOW
- **Lines:** C006-C011 C055-C063 C065-C078 C140 C141
- **Screens, already in the registry:** `stock.health` `stock.attention`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.health.detail": { title: "Health Check", job: "One check and its lines.", card: "health", role: "health" },
  "stock.decisions": { title: "Decisions", job: "Products the engine has no target for.", card: "health", role: "health" },
  ```
- **Old code to call:** `src/components/stock/HealthView.jsx` `src/components/stock/healthWidgets.jsx` `src/components/stock/NoTargetQueue.jsx` `src/components/stock/actionReasons.js` `src/components/stock/AttentionView.jsx` `src/components/stock/attentionCore.js` `src/components/stock/attentionLists.js` `src/components/stock/useAttentionLists.js` `src/components/stock/useStock.js`
- **Calls:** reads of refill_engine; the target decisions exactly as NoTargetQueue does them.
- **Take care:**
  - HealthView.jsx and NoTargetQueue.jsx are guarded files: never changed; share their logic as "Guarded files" in BUILDING.md says.
  - stock.health is one row per check with its count; stock.health.detail is one list used for all of them, with `{ check }` in its params.
  - HealthView also shows Hub 2's restock list inside itself. Link to stock.restock instead, only for people who can open it; for the others say so to the lead.

## P16-missing

- **Start:** NOW
- **Lines:** C012 C079 C080 C120-C128 C132-C139 C142
- **Screens, already in the registry:** `stock.missing`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.missing.solve": { title: "Send to Shops", job: "Choose who gets which size.", card: "missing_products", role: "missing_products" },
  ```
- **Old code to call:** `src/components/stock/MissingProductsScreen.jsx` `src/components/stock/missingListCore.js` `src/components/stock/missingScreenCore.js` `src/components/stock/missingActions.js` `src/components/stock/missingSearch.js` `src/components/stock/MissingRow.jsx` `src/components/stock/MissingCard.jsx` `src/components/stock/MissingFootwear.jsx` `src/components/stock/NetworkTransfer.jsx` `src/components/stock/HiddenProducts.jsx` `src/components/stock/NotListed.jsx` `src/components/stock/AutoSolveHistory.jsx` `src/components/stock/solvedLogStore.js`
- **Calls:** seatDivisionSolve; claimSolve, releaseSolveClaim and readLiveProduct (exported by MissingProductsScreen.jsx).
- **Take care:**
  - `useSneakerRequest` (MissingFootwear) and `useProductSolve` (NetworkTransfer) are exported hooks, but they return drawn old cards. Use what they compute and draw the rest again; if you cannot separate the two, it needs a lift.
  - MissingFootwear.jsx, NetworkTransfer.jsx and the cores are guarded files: never changed; share their logic as "Guarded files" in BUILDING.md says.
  - The claim that stops two people solving the same product must be taken and given back at the same moments as today.

## P17-policy

- **Start:** NOW
- **Lines:** C003-C005 C037-C051 C146-C149 C151-C153
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.settings.engine": { title: "Engine Policy", job: "What each kind of product should have, and where.", card: "engine_policy", role: "engine_policy" },
  "stock.settings.engine.category": { title: "Category", job: "One category's numbers.", card: "engine_policy", role: "engine_policy" },
  "stock.settings.seating": { title: "Seating and Arming", job: "Which shops a product is placed in.", card: "engine_policy", role: "engine_policy" },
  "stock.product": { title: "Product Stock", job: "One product's targets and history.", card: "health", role: "health" },
  ```
- **Old code to call:** `src/components/stock/EnginePolicyCard.jsx` `src/components/stock/enginePolicyCore.js` `src/config/enginePolicy.js` `src/components/stock/ArmingTab.jsx` `src/components/stock/armingStore.js` `src/components/stock/SeatingTab.jsx` `src/components/stock/seatingStore.js` `src/components/stock/SeatingActions.jsx` `src/components/stock/ProductActions.jsx` `src/components/stock/ProductTargetEditor.jsx` `src/components/stock/targetOverride.js`
- **Calls:** setCategoryPolicy, the seating, arming and target stores.
- **Take care:**
  - READ THE TWO RULES IN RULES.md AGAIN. This package draws the screens for the numbers. It never changes a number, a default, a limit, a check or a formula. Nearly every file here is guarded: share the logic as "Guarded files" in BUILDING.md says.
  - The old card is `<EnginePolicyCard viewer products />`. The gate is three checks deep (card, route, component). Keep the last one in your screen: `enginePolicyVisibleForViewer`.
  - stock.product has several doors today (ProductActions is a "..." menu on Health, Attention and Missing rows). Draw it once; the other packages link to it when it exists.
  - The display history sheet (C148) is not used by any screen today. Nothing to build.
  - stock.settings itself (the list that leads here) is the lead's.

## P18-labels

- **Start:** NOW
- **Lines:** C013-C017 C054 C144 C145
- **Screens, already in the registry:** `stock.barcodes` `stock.labels`
- **Screens to add in your package file, under `more`:**
  ```js
  "stock.settings.printers": { title: "Printers", job: "Which printer this device uses.", card: "barcodes", role: "barcodes" },
  ```
- **Sheets and covers inside those screens (not screen keys):** `stock.barcodes.print`
- **Old code to call:** `src/components/stock/BarcodeCatalog.jsx` `src/components/stock/BarcodePrint.jsx` `src/components/stock/BarcodeView.jsx` `src/components/stock/barcodeStore.js` `src/components/stock/FilterPicker.jsx` `src/components/stock/PriceLabels.jsx` `src/components/stock/PrinterStatus.jsx` `src/components/stock/printDispatch.js` `src/components/stock/printers`
- **Calls:** the barcode reservation in barcodeStore.js; the print functions.
- **Take care:**
  - What comes out of the printer must be the same to the dot. Change nothing under src/print/ or src/components/stock/printers/.
  - The old card is `<BarcodeCatalog products canMint myShop />`: look up in App.jsx how `canMint` is worked out and pass the same.

## P19-catalogue

- **Start:** AFTER A LIFT
- **Lines:** A025 A026 A030-A034 A037-A042 C207 C313-C315
- **Screens, already in the registry:** `products.list`
- **Screens to add in your package file, under `more`:**
  ```js
  "products.detail": { title: "Product", job: "Everything about one product.", card: "admin", role: "admin" },
  "products.names": { title: "Name Clean-up", job: "Suggested names to approve.", card: "ai_studio", role: "ai_studio" },
  ```
- **Old code to call:** `src/App.jsx` `src/components/admin/ProductNameEditor.jsx` `src/components/admin/adminSearch.js` `src/components/admin/productPriceSave.js` `src/components/admin/priceStore.js` `src/components/admin/receiveEntries.js` `src/components/shared/FindBox.jsx` `src/components/shared/IdentityLine.jsx` `src/components/shared/CandidateCards.jsx`
- **Calls:** setProductName, setProductType, cleanProductNames, boxFind, price and receive writes as today.
- **Take care:**
  - Logic to lift: `AdminView`, `AdminProductDetail` and `AdminReviewNamesTab` in App.jsx.
  - products.home is done. The product list is products.list.
  - The new app has no `InsightsLogProvider` yet. Without it `useInsightsLog` gives an empty list and no error. Wrap your screen in it as App.jsx does (`authReady={app.insightsAuthReady}`), or sales figures will read 0.
  - products.names is for the owner only, inside AI Studio.

## P20-add

- **Start:** AFTER A LIFT
- **Lines:** A035 A036 A043 C102-C105 C194 C195 C198-C200 C203 C206 C210 C213-C219 C312 C346-C348 C389
- **Screens, already in the registry:** `products.add`
- **Screens to add in your package file, under `more`:**
  ```js
  "products.add.saving": { title: "Still Saving", job: "New products on their way, and any that need you.", card: "admin", role: "admin" },
  "products.distribute": { title: "Share Out", job: "Send the first stock to the shops and hubs.", card: "admin", role: "admin" },
  ```
- **Old code to call:** `src/App.jsx` `src/components/admin/CategoryFirstStep.jsx` `src/components/admin/StyleCodeGate.jsx` `src/components/admin/styleCodeGateLogic.js` `src/components/admin/NewProductForm.jsx` `src/components/admin/productSave.js` `src/components/admin/GuidedPhotoCamera.jsx` `src/components/admin/photoGuides.js` `src/components/admin/DuplicateSuggestPanel.jsx` `src/components/admin/duplicateGate.js` `src/components/admin/PrintedBarcodeCapture.jsx` `src/components/admin/SizeQtyBoxes.jsx` `src/components/stock/InitialDistributionWizard.jsx` `src/createProduct`
- **Calls:** resolveStyleCode, createProduct (through the outbox in src/createProduct), productSaveIssues, readStyleCodeLabel, transfers.
- **Take care:**
  - Logic to lift: the add flow inside `AdminView` in App.jsx (which step comes next).
  - The outbox keeps half-made products on the device. Same keys, same shape: a product started in one app must finish in the other.

## P21-pricing

- **Start:** AFTER A LIFT
- **Lines:** A019-A024 C113-C115 C186-C193 C205 C211 C212 C220-C222
- **Screens, already in the registry:** `products.prices` `products.categories` `products.pricing` `products.specials` `products.marketing`
- **Screens to add in your package file, under `more`:**
  ```js
  "products.settings.taxonomy": { title: "Categories and Sizes", job: "The lists every product uses.", card: "admin", role: "admin" },
  ```
- **Sheets and covers inside those screens (not screen keys):** `products.price.edit`
- **Old code to call:** `src/App.jsx` `src/components/admin/missingPriceSave.js` `src/components/admin/priceStore.js` `src/components/admin/BulkPricePreview.jsx` `src/components/admin/BulkPricingTab.jsx` `src/components/admin/SpecialsTab.jsx` `src/components/admin/AssignCategoriesTab.jsx` `src/components/admin/TaxonomyTab.jsx` `src/components/admin/TaxonomyCategoriesPanel.jsx` `src/components/admin/useTaxonomy.js` `src/components/stock/MarketingView.jsx`
- **Calls:** applyPriceBatch, restorePriceBatch (priceStore.js), missingPriceSave, the specials and taxonomy writes.
- **Take care:**
  - Logic to lift: `MissingPricesTab` and `AdminReviewCategoriesTab` in App.jsx. Pricing, specials, marketing and taxonomy can start at once: their files stand alone.
  - A price change is always shown before it is saved. Keep the preview step.

## P22-photos

- **Start:** AFTER A LIFT
- **Lines:** A014-A018 A027 A028 A141 A143 A145 A147 C259 C296-C311 C317 C320-C322
- **Screens, already in the registry:** `products.photos` `products.photos.replace` `products.arrivals` `products.concrete` `products.settings.styles`
- **Screens to add in your package file, under `more`:**
  ```js
  "products.concrete.all": { title: "All Products", job: "See which products are Concrete's.", card: "admin", role: "admin" },
  "products.settings.stylekit": { title: "Style Kit", job: "Backgrounds and examples for photos.", card: "ai_studio", role: "ai_studio" },
  "products.settings.spend": { title: "AI Spend", job: "What AI photos cost.", card: "ai_studio", role: "ai_studio" },
  ```
- **Old code to call:** `src/App.jsx` `src/components/AiSpendTab.jsx` `src/components/newArrivals/NewArrivalsScreen.jsx` `src/components/newArrivals/newArrivalsApi.js` `src/components/newArrivals/newArrivalsView.js` `src/components/photoReplacement/PhotoReplacementScreen.jsx` `src/components/houseStyles/HouseStylesPage.jsx` `src/components/concrete/ConcreteProductsCard.jsx` `src/components/concrete/AllProductsList.jsx` `src/components/concrete/HouseStylePanel.jsx` `src/components/concrete/ConcretePlates.jsx` `src/components/concrete/concreteStore.js` `src/components/concrete/houseStyleStore.js`
- **Calls:** generateProductPhotos, the newArrivals functions, houseStyles, concretePlates. NEVER start a real generation: it costs money.
- **Take care:**
  - Logic to lift: `AdminReviewPhotosTab`, `StyleKitPanel`, `AiStudioView` and `RegenerateModal` in App.jsx. New arrivals, photo replacement, house styles and Concrete can start at once.
  - House styles (#house-styles) opens for the owner only today, although it is reached from Black Friday. Look at the check beside that hash in App.jsx and repeat it in your screen.
  - products.concrete needs the right to verify Concrete products; the All Products list is open to product admins too, who may look but not change. That is why it has its own key.
  - Nothing to build for the Brand Check tab (C298, switched off) and LookAsk (C317, used by no screen).

## P23-publish

- **Start:** NOW
- **Lines:** C323-C331
- **Screens, already in the registry:** `products.publish`
- **Screens to add in your package file, under `more`:**
  ```js
  "products.publish.detail": { title: "Online Product", job: "One product as the online shop shows it.", card: "shopify_publish", role: "shopify_publish" },
  ```
- **Old code to call:** `src/components/shopify/ShopifyPublishTabs.jsx` `src/components/shopify/ShopifyPublishView.jsx` `src/components/shopify/ShopifyProductPage.jsx` `src/components/shopify/shopifyPublishStore.js` `src/components/shopify/shopifyPublishCore.js` `src/components/shopify/publishState.js` `src/components/shopify/MediaStrip.jsx` `src/components/shopify/AiStudioCard.jsx` `src/components/shopify/aiStudioCore.js`
- **Calls:** publishProduct, setDesiredState, setCondition, setRrpDiscount. These four are functions of shopifyPublishStore.js, not server calls. generateProductPhotos is a paid server call.
- **Take care:**
  - Tests never publish and never generate.
  - The house style panel under the Concrete tab belongs to P22; until it is merged, leave its row out.

## P24-blackfriday

- **Start:** NOW
- **Lines:** A142 A146 C282-C284 C286-C295
- **Screens, already in the registry:** `products.bf` `products.bf.candidates`
- **Old code to call:** `src/components/blackFriday/BlackFridayScreen.jsx` `src/components/blackFriday/blackFridayApi.js` `src/components/blackFriday/cardState.js` `src/components/blackFriday/photoStore.js` `src/components/blackFriday/stableRows.js` `src/components/blackFriday/stockTotal.js` `src/components/bfCandidates/BfCandidatesScreen.jsx` `src/components/bfCandidates/bfCandidatesApi.js`
- **Calls:** through the two api files only: bfCampaignList, bfCampaignSet, bfGenQueue, bfPhotoSource, bfSaleList, bfSaleSet.
- **Take care:**
  - Tests never post to WhatsApp and never generate a photo.
  - Rows must not jump while photos arrive: stableRows.js does that. Use it.

## P25-team

- **Start:** NOW
- **Lines:** A140 A153 A154 C274-C281 C349 C359
- **Screens, already in the registry:** `you.team` `you.devices` `you.alerts`
- **Screens to add in your package file, under `more`:**
  ```js
  "you.team.person": { title: "Person", job: "What one person may open and do.", card: "user_mgmt", hash: "#admin/users" },
  ```
- **Old code to call:** `src/components/UserManagement.jsx` `src/components/permissionCatalog.js` `src/components/sectionAccess.js` `src/components/hiddenCards.js` `src/device/DeviceCodesCard.jsx` `src/device/enrolment.js` `src/push/PushAssignmentsCard.jsx` `src/push/pushAssignments.js` `src/push/staffRoster.js`
- **Calls:** createStaffUser, updateStaffPassword, deleteStaffUser, deviceEnrolmentAdmin.
- **Take care:**
  - you.account and you.device are done.
  - Permissions: the same list, the same defaults, the same writes (`permissions` and `permFlags` together). Never add, drop or rename one.

## P26-insights

- **Start:** AFTER A LIFT
- **Lines:** A029 A110-A124
- **Screens, already in the registry:** `you.insights`
- **Screens to add in your package file, under `more`:**
  ```js
  "you.insights.report": { title: "Report", job: "One report.", card: "insights", role: "insights" },
  "you.insights.audit": { title: "Order Audit", job: "Check the orders for mistakes.", card: "insights", role: "insights" },
  ```
- **Old code to call:** `src/App.jsx` `src/utils/insights.js`
- **Calls:** analyzeReorderNeeds (paid, never in tests). The rest only reads.
- **Take care:**
  - Logic to lift: `InsightsView`, the `Insight...Tab` components, `InsightReorderTab` and `AuditModal` in App.jsx.
  - The Reorder report (A029) is owner only, today inside AI Studio.
  - Wrap your screens in `InsightsLogProvider` (see P19), or every report is empty without an error.

## P27-customers

- **Start:** AFTER A LIFT
- **Lines:** A005-A010 A130-A132
- **Screens, already in the registry:** `you.customers` `you.broadcast`
- **Screens to add in your package file, under `more`:**
  ```js
  "you.customers.detail": { title: "Customer", job: "One customer's orders.", card: "customers", role: "customers_db" },
  ```
- **Old code to call:** `src/App.jsx`
- **Calls:** getBroadcastGroups, sendBroadcast, sendWhatsApp. NEVER send a real message.
- **Take care:**
  - Logic to lift: `CustomersView`, `CustomerDrillModal` and `BroadcastGroupsView` in App.jsx.
  - Wrap in `InsightsLogProvider` (see P19).
  - Only made-up names and numbers in pictures.

## P28-social

- **Start:** NOW
- **Lines:** C332-C340
- **Screens, already in the registry:** `you.social`
- **Screens to add in your package file, under `more`:**
  ```js
  "you.social.settings": { title: "Social Settings", job: "When and what may be posted.", card: "social", role: "social" },
  ```
- **Old code to call:** `src/components/social/SocialView.jsx` `src/components/social/socialStore.js` `src/components/social/socialCore.js` `src/components/social/socialAlbum.js` `src/components/social/AlbumCard.jsx` `src/components/social/GenerateCard.jsx` `src/components/social/StyleLibraryCard.jsx` `src/components/social/PolicyCard.jsx` `src/components/social/publisherHealth.js`
- **Calls:** generateSocialPosts (paid, never in tests); the social store. NEVER approve a real post.
- **Take care:**
  - Segments: Queue, Album, Generate, Styles. Settings is its own screen.

## P29-cards

- **Start:** NOW
- **Lines:** A152 C196 C197 C223-C226 C229-C231
- **Screens, already in the registry:** `you.cards` `you.cost`
- **Screens to add in your package file, under `more`:**
  ```js
  "you.cards.terminals": { title: "Card Terminals", job: "Which machine stands where.", card: "card_recon", role: "card_recon" },
  ```
- **Old code to call:** `src/components/cardrecon/CardReconScreen.jsx` `src/components/cardrecon/TerminalSettings.jsx` `src/components/cardrecon/terminalRegistry.js` `src/components/cardrecon/portalAssign.js` `src/components/cardrecon/todaysArrivals.js` `src/components/admin/CostWatchCard.jsx`
- **Calls:** cardBatchCapture, cardTerminalAdmin; reads of cost_watch.
- **Take care:**
  - Shares helper files with P03. Only read them.

## P30-network

- **Start:** NOW
- **Lines:** A148-A151 C201 C202 C204 C208 C209 C240 C268-C270
- **Screens, already in the registry:** `you.network` `you.shipping` `you.mirror` `you.screens` `orders.online`
- **Old code to call:** `src/components/admin/NetworkSettingsCard.jsx` `src/components/admin/networkSettingsCore.js` `src/components/admin/ShippingCard.jsx` `src/components/admin/MirrorFleetCard.jsx` `src/components/admin/OnlineOrdersSettingsCard.jsx` `src/components/onlineOrders/attention.js` `src/components/onlineOrders/escalations.js` `src/components/online/ShelfProgressCard.jsx` `src/components/TvAdSettingsCard.jsx` `src/components/TvBackgroundsSection.jsx` `src/components/TvPromoSection.jsx`
- **Calls:** the writes of each settings card (network registry, config/shipping, config/onlineOrders, settings/tvAd), webShelfProgress.
- **Take care:**
  - All of these are for the owner, except you.screens and any the registry card opens to others. Keep each card's own check.
  - The website orders page is orders.online, not "you.onlineorders".
  - The TVs themselves stay as they are. Test nothing against a real screen.

## slice

The lead's part: the frame, sign-in, banners, the first screens of every area, order taking, the hub queue, settings lists, and the shared parts. Nobody claims it.

- **Lines:** A001-A004 A011-A013 A044 A048-A050 A052 A054-A057 A059-A065 A067-A074 A076-A078 A092-A094 A125-A129 A133-A139 A155-A162 C002 C028 C095 C157 C158 C160 C161 C169 C171-C173 C175-C185 C233 C236 C241 C255-C258 C260-C262 C264-C267 C271-C273 C316 C318 C319 C344 C345 C350-C358 C360-C362 C368-C388 C390 C391 T001 T005
- **Screens drawn already:** `shop.home` `shop.browse` `shop.settings` `shop.pick` `orders.home` `orders.hub` `orders.queue` `orders.detail` `stock.home` `products.home` `you.home` `you.account` `you.device`
- **Screens the lead still owns:** `orders.tv` `orders.settings` `stock.settings` `products.settings` (orders.tv only opens today's screen; it is never redrawn)
- **In the registry but not to be built:**
  - `shop.stock` (switched off today)
  - `shop.refill.tracking` (switched off today)

