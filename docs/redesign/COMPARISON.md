# Signal Studio redesign: live vs redesign, did behaviour change?

Written 23 Dec 2026. Live = `origin/main`. Redesign = `redesign/signal-studio`.

## Answer

- **By reading:** I found no changed handler, condition, database or function call,
  option or disabled state. Visible words are unchanged; some moved into a
  `title` prop. There are a few changes that are not pure colour (list below).
- **By running:** very little. **This is not the "same buttons on both" proof that
  was asked for.** One screen was compared cleanly, two more only with an older,
  faulty version of the comparison tool. Do not record the run as passed.

## What was RUN

Both builds against a fake database, iPhone size only. Redesign app code at that
time was `777603a2`, **older than the code read below**. Live was `f8c95f0e`.

| Screen | Controls | Presses | Result | Trust |
|---|---|---|---|---|
| returns | 8 / 8 | 8 | 0 differences, 0 layout shifts, 0 load errors, nothing written | Fixed tool, minified builds |
| login | 48 / 48 | 8 (40 not pressed: 38 repeat keyboard keys, 2 disabled in both) | 0 differences, 0 load errors | Older tool |
| warehouse-hub1-queue | 68 / 68 | 53 (68 not pressed: repeats, panels already pressed through, 1 disabled) | No load differences. Layout-shift flags, and write differences that did not reproduce | **Writes NOT proven equal** |

- Queue screen writes: the tool did not normalise timestamps inside some keys. The
  tool was fixed afterwards but this screen was never run again.
- Queue screen shift flags: the pressed control moved 77px on redesign and 70px on
  live (a "Today N" filter chip and presses after it). Not investigated.
- The run was stopped on the coordinator's instruction.

**Not run at all:** the other screens (of 161), desktop size, 5 rapid taps,
reduced motion, offline, long list. The one-command runner was not written.

Raw results are in `S145-REDESIGN/out/press/`: `smoke/` (login, queue),
`smoke2/` (returns). Build folders left in place: `build-live`, `build-new`,
`min-live`, `min-new`.

## What was READ

Plain `git diff` text, no parser. `samebehaviour.cjs` was not run.

1. `f8c95f0e` → `f54283ef`: the `src` diff (without tests and `src/theme`) with
   style and class text stripped, plus comparisons of attributes, hook / call /
   condition words, element tags, visible text and string literals.
2. `f54283ef` → `08f63c6c` (the redesign moved while I was reading): a lighter
   pass. Changes read with style-only and import hunks hidden; every changed line
   holding `on…=` or `disabled=` compared (identical once style and class are
   removed); visible text between tags compared (identical apart from a style
   string the pattern caught).

Live has since moved to `0c65da7c` (S143-BRANDNAMES). It changes nothing in
`src`, `public`, `functions` or `database.rules.json` compared with `f8c95f0e`.
Commits after `08f63c6c` or in unmerged worker branches are **not** covered.

## Differences worth a look

Line numbers are at `08f63c6c`. None changes what a handler does.

**What can be tapped, or where**
- `src/App.jsx:2902`: new invisible span enlarges a toggle's hit area (Customers).
- `src/App.jsx:16523`: clothing-refill remove "×" is now 28px (was 20px) and
  overhangs its corner. A bigger target can catch taps meant for a neighbour.
- `src/App.jsx:15502`: order-card menu opens at `top: 38` (was 32).
- Many buttons and fields are taller or wider (mostly to 44px), for example the
  quantity buttons in `LabelPrintView.jsx` (26×26 → 40×44). Things move.
- `src/update/UpdateBanner.jsx`: sits lower or higher by the safe-area inset.
- `src/components/stockLocator/locatorStyles.js:5`: decorative wave is hidden.

**Structure**
- `src/App.jsx`: five decorative gradient `<div/>` overlays on the two hero images
  removed, replaced by CSS masks. They had no handlers.
- Spinner added: `AuthGate.jsx:83`, `Login.jsx:150` (shown when `busy`),
  `lazyScreen.jsx:107`.
- Empty states wrapped in `StateBlock` (renders title and children unchanged, no
  handlers): `LabelPrintView.jsx:193,248`, `BfCandidatesScreen.jsx:594`,
  `BfSaleStoreList.jsx:42`, `LaybyTab.jsx:85`, `BarcodeCatalog.jsx:304,484`,
  `StockAuditView.jsx:106`, `StockHoldRelease.jsx:179`,
  `AvailabilityView.jsx:363,372`, `TodayView.jsx:117,143`. In the last three files
  the heading words are now a `title` prop.
- `WarehouseTabRow.jsx:28`: new `four` condition, used only for badge layout.

**Looks odd (appearance, not behaviour)**
- Some faint colours became much stronger: `App.jsx:19612,19615` (chart lines),
  `MarketingView.jsx:264` and `AttentionView.jsx:447` (no-photo letter). Looks
  like the recolour raised the alpha. Worth an eye check.
- Some colour meanings changed (blue → silver; intake step 3 blue → white).

**Global stylesheet, `src/theme/signal.css`**
- Press and hover change brightness only. Entrances animate opacity and transform
  and end at rest. Reduced motion swaps them for a fade.
- `filter` (press, hover) and `backdrop-filter` (`.sg-blur`) re-anchor any
  `position: fixed` element **inside** them. A text search of the first 28 lines
  of each blurred bar and 40 lines of each `role="button"` block found no fixed
  child. That is a narrow search, not proof. While an entrance animation runs
  (up to 320ms) the same applies to dialogs and sheets; not tested.

**Print:** `src/print/` is unchanged. `BarcodePrint.jsx`, `PriceLabels.jsx` and
`LabelPrintView.jsx` changed on screen only, as far as their diffs show. No print
output was produced or compared.

## Per file: did anything besides appearance change?

**Yes, in the limited sense above** (structure, size or position, no logic):
`src/App.jsx`, `AuthGate.jsx`, `Login.jsx`, `lazyScreen.jsx`, `LabelPrintView.jsx`,
`BfCandidatesScreen.jsx`, `BfSaleStoreList.jsx`, `LaybyTab.jsx`,
`BarcodeCatalog.jsx`, `StockAuditView.jsx`, `StockHoldRelease.jsx`,
`AvailabilityView.jsx`, `TodayView.jsx`, `WarehouseTabRow.jsx`,
`UpdateBanner.jsx`, `locatorStyles.js`. Also size changes (padding, min height) in
many of the files below.

**None found** (reading):

- `src/`: `AppErrorBoundary.jsx`, `main.jsx` (adds the `signal.css` import)
- `btHandoff/`: `BtHandoffStatus`
- `components/`: `ActiveStoreLayer`, `AiSpendTab`, `ClockWarningBanner`,
  `OnScreenKeyboard`, `TvAdSettingsCard`, `TvBackgroundsSection`,
  `TvPromoSection`, `UserManagement`
- `components/admin/`: `AssignCategoriesTab`, `BulkPricePreview`,
  `BulkPricingTab`, `CategoryFirstStep`, `CategorySelect`, `CostWatchCard`,
  `DuplicateSuggestPanel`, `GuidedPhotoCamera`, `MirrorFleetCard`,
  `NetworkSettingsCard`, `NewProductForm`, `OnlineOrdersSettingsCard`,
  `PriceFlag`, `PrintedBarcodeCapture`, `ProductNameEditor`, `ShippingCard`,
  `SizeQtyBoxes`, `SpecialsTab`, `StyleCodeBypass`, `StyleCodeGate`,
  `TaxonomyCategoriesPanel`, `TaxonomyTab`
- `components/assistant/`: `AssistantLabelFinder`, `DisplaySell`,
  `OrderLinesPanel`, `SneakerWall`, `SplitSearch`, `WallAlternatives`, `WallPair`
- `components/blackFriday/`: `BlackFridayScreen`
- `components/cardrecon/`: `CardReconScreen`, `CardSlipScreen`,
  `TerminalSettings`, `cardReconStyles.js`
- `components/concrete/`: `AllProductsList`, `BrandCheckTab`, `ConcretePlates`,
  `ConcreteProductsCard`, `HouseStylePanel`
- `components/houseStyles/`: `HouseStylesPage`
- `components/layby/`: `LaybyItemPhotos`, `QrScanner`
- `components/newArrivals/`: `NewArrivalsScreen`
- `components/online/`: `ShelfChecksPanel`, `ShelfProgressCard`, `WebOrderBadge`
- `components/photoReplacement/`: `PhotoReplacementScreen`
- `components/shared/`: `CandidateCards`, `FindBox`, `IdentityLine`, `LookAsk`,
  `StableRow`, `StageAsk`
- `components/shopify/`: `AiStudioCard`, `MediaStrip`, `ShopifyProductPage`,
  `ShopifyPublishTabs`, `ShopifyPublishView`
- `components/social/`: `AlbumCard`, `GenerateCard`, `PolicyCard`,
  `RowBoundary`, `SocialView`, `StyleLibraryCard`
- `components/stock/`: `Adjust`, `AlternativesStrip`, `ArmingTab`,
  `AttentionView`, `AutoSolveHistory`, `BarcodePrint`, `CameraScanner`,
  `CountModeToggle`, `CountSession`, `CountedStockReview`, `DisplayRecordsTab`,
  `DisplayRegistrationCard`, `DisplayRegistrationView`, `DuplicatesHome`,
  `DuplicatesReview`, `DuplicatesTab`, `EnginePauseToggle`, `EnginePolicyCard`,
  `ExcessHubToCentral`, `FilterPicker`, `HealthView`, `HiddenProducts`,
  `Hub3PullTab`, `HubCleanup`, `HubCleanupCard`, `HubSneakerCount`, `InTransit`,
  `InitialDistributionWizard`, `IntakeRefillSheet`, `IntroduceExisting`,
  `MarketingView`, `MergeProducts`, `MissingCard`, `MissingFootwear`,
  `MissingProductsScreen`, `MissingRow`, `MoveExcess`, `MovementHistory`,
  `NetworkTotals`, `NetworkTransfer`, `NoTargetQueue`, `NotListed`,
  `PriceLabels`, `PrinterStatus`, `ProductActions`, `ProductDisplayHistory`,
  `ProductTargetEditor`, `RefillHistory`, `RefillQueue`, `SeatingActions`,
  `SeatingTab`, `SetQuantity`, `StockErrorBoundary`, `StockHoldCard`,
  `StockView`, `TongueLabelReader`, `Transfer`, `displayRowUi`, `healthWidgets`,
  `sizeChipTheme.js`, `ui.js`, `widgets`
- `components/stockLocator/`: `StockLocator`
- `createProduct/`: `PhotoQueuePill`, `SaveIssuesList`, `SavingProductsList`
- `device/`: `DeviceCodesCard`, `DeviceQuarantine`, `EnrolmentGate`
- `offline/`: `MirrorDot`, `MirrorDownloadGate`
- `pages/DisplayChecks/`: `AnalyticsView`, `CheckCard`, `CheckSheet`,
  `SettingsView`, `StyleCodeCapture`, `WebsiteOrdersStrip`, `index.jsx`,
  `tokens.js`
- `push/`: `NotificationSettingsRow`, `PushAssignmentsCard`, `PushBanner`

**New or binary:** `src/theme/signal.css`, `ui.jsx` (presentation only);
`tokens.js`, `tokens.test.js` (not read); `src/theme/img/*.webp` and
`public/hero/*.jpg` (images, not viewed).

**Not reviewed:** the three changed test files, and `mobile/` (a new phone
wrapper; new code, not part of the web app).

## What neither method can show

What overlaps what on a real screen, taps during an animation, behaviour offline,
speed with long lists, real phones, printed output, and anything where the real
database behaves differently from the fake one.

## Kit changes left uncommitted in this worktree

In `scripts/diag/signal-studio/`: edits to `database.js`, `functions.js`,
`storage.js`, `auth.js`, `vite.config.mjs`; new `press.mjs`, `press-page.js`,
`build.sh`. `press.mjs` renames files when saving and its builds empty their
output folder, so change both before running it under the no-delete, no-move rule.
