# Lifting: using the logic inside an old screen

Some old screens keep their reads, sums and saves inside the component that draws them. You may not change those files and you may not copy from them. The lifter moves the first part of such a component (state, reads, handlers) **word for word** into a hook in a file beside it. The old screen calls that hook, and so do you. A test proves that no letter changed.

Lift only when BUILDING.md step 2 found no store, hook or exported function that already does it.

## How

**1. Look.** Nothing is written.
```
node scripts/diag/newapp/lift.mjs --look components/stock/CountSession.jsx
```
For each component it says where the drawing starts, which name to use as `last`, the early returns, the parameters, what moves along, and whether a lift is accepted. `App.jsx` works too. The table below has all old files.

**2. Write the entry** in `scripts/diag/newapp/lift/<package>.json`, a list:
```json
[{ "source": "components/stock/CountSession.jsx", "component": "CountSession", "hook": "useCountSessionEngine", "last": "commit", "what": "counting one place" }]
```
- `source`: the old file, from `src/`. Without it: `src/App.jsx`, and then the entry also needs `"file": "returns.jsx"`, its new file in `src/engine/`.
- `last`: the last name that moves. Everything in the component up to there moves, the drawing after it stays.
- Several components of one file: several entries with the same `source`.
- Only an unexported function or constant? `{ "source": "...", "helpers": ["thatName"] }`, no component needed.

- **A handler inside the drawing** (S145L-LIFT, 23 Dec): `{ "source": "...", "component": "InTransit", "hook": "makeCloseShort", "inner": { "prop": "onClick", "has": "close-short" } }`. `inner` is the handler's own name (`"ackNotice"`), or the prop it is written in plus words that stand only in that one. It becomes `makeCloseShort({ t, flash })`, which gives back the old handler itself; hand it the values the engine file lists. `component` may be there more than once. In `App.jsx` it needs its own `"file"`.
- **Something the engine does by itself on opening** (it starts sending unsent products, for one): add `"given": ["startProductOutbox"]`. The new app may then pass its own as a second argument: `useAdminEngine({ products, orders, onExit }, { startProductOutbox: () => {} })`. Today's screen passes nothing and keeps the real one. Only for a fixed function that the piece calls itself. The lifter refuses when a function that moves along uses the name too; a function in another file that uses it is NOT seen, so look there yourself.
- **The effect right after `last`** has no name: add `"effects": 1` (or 2) to the entry and it moves too. Then take your own copy of it out.

Do not copy such a handler or effect by hand. A sum inside the drawing cannot be lifted this way.

**3. Try it, then do it.**
```
node scripts/diag/newapp/lift.mjs --only <package> --dry
node scripts/diag/newapp/lift.mjs --only <package>
npx vitest run src/engine/lift.test.js
```
It writes `CountSession.engine.jsx` beside the old file, the old file without the piece, and `lift/<package>.sha.json`, the fingerprint of the original. Then run the old screen's own tests: they must pass as before.

**4. Commit** those files with your entry. For entries on `App.jsx` commit only the entry: the lead runs the lifter, because every lift changes that same file.

**5. Use it**, in a host if several screens share it (BUILDING.md, step 5):
```jsx
import { useCountSessionEngine } from "../../components/stock/CountSession.engine.jsx";
const E = useCountSessionEngine({ products, registry, actorRole });   // the same props the old parent gives
```
The hook returns every name the piece declares. Look at the end of the engine file for the list. It reads and listens as the old screen does, so mount it only while your screen is in front, and once.

### Early returns
If the piece can stop early (`if (!ready) return null;` or `return <Spinner/>`), the hook returns that instead, so the old screen draws exactly what it did. When it comes to its end, the result has `engineReady: true`:
```jsx
if (E?.engineReady !== true) return <SkeletonRows />;   // the old screen stopped here: draw your own state for it
```
Read in the old file why it stops, and draw that. Lifts of `App.jsx` made before this keep their older form (`isValidElement`).

## A real example

`DisplayRegistrationView.jsx` (838 lines) has two components with state. The entry, tried for real and then taken back:
```json
[
 { "source": "components/stock/DisplayRegistrationView.jsx", "component": "DisplayRegistrationWall", "hook": "useDisplayWallEngine", "last": "confirmAndPrint", "what": "registering what is on the wall" },
 { "source": "components/stock/DisplayRegistrationView.jsx", "component": "DisplayRegistrationView", "hook": "useDisplayLabelsEngine", "last": "setLabelsOpen", "what": "whether the label page is open" }
]
```
The lifter answered:
```
src/components/stock/DisplayRegistrationView.jsx (P14-displays): 838 -> 491 lines, DisplayRegistrationView.engine.jsx 414, new
  useDisplayWallEngine: 351 lines, 83 names, the old drawing uses 47
  useDisplayLabelsEngine: 2 lines, 2 names, the old drawing uses 2
  moves along: PAGE
```
What is left in the old file:
```jsx
export default function DisplayRegistrationView({ products = [], orders = [], ordersScope = null, myShop = null, onExit }) {/*@lifted useDisplayLabelsEngine (DisplayRegistrationView.engine.jsx)*/
  const {
    labelsOpen, setLabelsOpen,
  } = useDisplayLabelsEngine({ products, orders, ordersScope, myShop, onExit });/*@back*/
  if (labelsOpen) {          // from here on nothing changed
```
Its tests, and those that go through all of `src/`, gave the same result one by one before and after.

## What it refuses

It writes nothing unless everything is accepted. It says which line, and why:

| It says | Why | What to do |
|---|---|---|
| its parameters cannot be passed on unchanged | More than one; taken apart twice; given a new value inside; a default that calls something (allowed: a function of the same file that always gives something back, and that no other parameter is named like); `...rest` used by the piece. Accepted: `{ a, b }`, `{ a: b }`, plain defaults, `props`, and `...rest` that only the drawing uses | An earlier `last` if the `...rest` is the reason. Else ask the lead |
| the handler uses "x", which has no value yet, or is given a new value | It gets its values when it is made, not when it is tapped | That button opens today's app |
| the handler sits in a function that is called before the names it needs, or in another `case` of a `switch` | The names would have no value there | That button opens today's app |
| returns something that is not a drawing | A hook inside another one, or a plain function | It is probably a hook already: import it, or use `helpers` |
| is given a new value after the cut, or inside a function | The drawing would keep an old value | Another `last` |
| uses "x", which comes only after the cut | The handler needs something declared later | A later `last` |
| It would have to exist twice | A changing value of the whole file (`let`) that the drawing sets | A later `last`, so that the drawing part no longer sets it |
| needs the component itself | One piece draws the other one whole | Lift only one of them |
| the default export and cannot move | The logic needs it | Import that export; lift less |
| named by two packages | Every old file has one owner | Agree with the other package; the lead decides |
| is a guarded file | See below | Import what it exports, or copy word for word with the two tests |
| put back together is not the file | The old file was changed after the lift | "After main moved" |

It does not refuse, but says: what **runs when the file loads** and stays behind (an event listener, a setup call). The new app does not get that by importing the engine file. Read those lines.

## Guarded files

`.github/scripts/junid-approved-guard.sh` names files that are never lifted, because a pure move changes the file. The lifter refuses to write them (`--dry` and `--look` work, and show you the lines). Do not use `--owner-said-yes`. How the new screens share their logic instead: "Guarded files" in BUILDING.md (Junid's answer of 23 Dec 2026).

The guard also reads the changed lines of all other files. If the piece names requests, targets or policy, the pull request needs the owner's label, although nothing changed in what the code does. `--look` and the lifter say so.

A lift made in memory while building is not one of the two allowed ways. Do not build it.

## After main moved

- **App.jsx:** the lead runs `lift.mjs --from <main's App.jsx>` and puts the new hash into `src/engine/lift.test.js`.
- **Any other lifted file:** never merge it by hand. Take main's whole file and lift again; the new fingerprint is written for you:
```
git checkout origin/main -- src/components/stock/X.jsx
node scripts/diag/newapp/lift.mjs --only <package>
```
Then read what changed in main: your screen may need it too.

## Undo
Put the old file back as it was before the lift (`git checkout <commit before> -- src/...`), delete its `.engine.jsx`, take the entry out, and run the lifter with `--only <package>`.

## Tests that read old files as text
They keep seeing the original: `src/engine/testSetup.js` answers a read of a lifted file with every piece in its place. `X.engine.jsx` read as text gives one line, because its text has been seen in the old file already. To read a lifted file whole elsewhere: `wholeSource("components/stock/X.jsx")` from `src/engine/appSource.js`. Tests in `functions/` do not go through this setup.

## All old files

Made with `node scripts/diag/newapp/lift.mjs --table` on 23 December 2026. Listed: components with 10 lines or more to move, and refusals. "Drawing at" is the line where the drawing starts. "Moves" is the number of lines of the component that move with that `last`; in brackets the furthest name that is accepted too, with its line: it takes pieces of the drawing along. "yes" means the lifter would accept it; each file was also lifted in memory with all its components at once (AgePill, useSneakerRequest and useProductSolve cannot be combined with the piece that uses them).

| File in src/ | Package | Component | Lines | Drawing at | "last" | Moves | Early returns | Lift |
|---|---|---|---|---|---|---|---|---|
| components/assistant/AssistantLabelFinder.jsx | P01 | AssistantLabelFinder | 40-250 | 182 | searchRows | 141 | - | yes |
| components/stock/TongueLabelReader.jsx | P01 P08 P13 | LabelCamera | 73-169 | 134 | shoot | 55 | - | yes |
| components/stock/TongueLabelReader.jsx | P01 P08 P13 | TongueLabelReader | 179-400 | 332 | applyTyped | 152 | - | yes |
| components/bfCandidates/BfSaleStoreList.jsx | P01 | BfSaleStoreList | 13-70 | 26 | shown | 13 | - | yes |
| pages/DisplayChecks/index.jsx | P02 | DisplayChecks | 109-326 | 210 | activeLabel (or bodies, 250) | 99 | - | yes |
| pages/DisplayChecks/TodayView.jsx | P02 | TodayView | 84-196 | 100 | codeProgress (or nothingYet, 126) | 11 | 101 drawing, 113 drawing | yes |
| pages/DisplayChecks/AvailabilityView.jsx | P02 | SizeTable | 129-159 | 140 | keys | 10 | 140 drawing, 142 drawing, 143 drawing | yes |
| pages/DisplayChecks/AvailabilityView.jsx | P02 | ResultCard | 162-221 | 190 | img | 28 | - | yes |
| pages/DisplayChecks/AvailabilityView.jsx | P02 | AvailabilityView | 224-390 | 302 | onScanDetected (or resultPanel, 372) | 76 | - | yes |
| pages/DisplayChecks/AnalyticsView.jsx | P02 | AnalyticsView | 49-145 | 87 | heldProducts | 37 | 87 drawing | yes |
| pages/DisplayChecks/CheckSheet.jsx | P02 | CheckSheet | 47-243 | 125 | btn | 77 | - | yes |
| pages/DisplayChecks/StyleCodeCapture.jsx | P02 | StyleCodeCapture | 34-190 | 48 | canSave (or save, 98) | 11 | 49 drawing, 101 drawing, 115 drawing | yes |
| pages/DisplayChecks/SettingsView.jsx | P02 | SettingsView | 41-241 | 139 | saveSwitch | 97 | 139 drawing, 140 drawing | yes |
| pages/DisplayChecks/WebsiteOrdersStrip.jsx | P02 | Row | 76-144 | 97 | note | 21 | - | yes |
| components/cardrecon/CardSlipScreen.jsx | P03 | CardSlipScreen | 126-177 | 165 | stale | 37 | - | yes |
| components/cardrecon/CardSlipScreen.jsx | P03 | TillSlip | 186-378 | 280 | submit | 93 | 281 drawing | yes |
| components/layby/LaybyTab.jsx | P05 | PullCard | 111-242 | 149 | doReject | 37 | - | yes |
| components/layby/LaybyTab.jsx | P05 | LaybyTab | 285-397 | 333 | onManual | 47 | - | yes |
| components/stock/Hub3PullTab.jsx | P05 | Hub3PullView | 59-202 | 99 | openCard | 38 | - | yes |
| components/stock/RefillQueue.jsx | P07 | SupplyPanel | 221-330 | 278 | confirm | 55 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/RefillQueue.jsx | P07 | RefillQueue | 393-1199 | 1041 | goneLabel (or completedBlock, 1182) | 644 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/RefillHistory.jsx | P07 | RefillHistory | 114-344 | 225 | dayForward | 110 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/Transfer.jsx | P08 | Transfer | 94-809 | 566 | doTransfer | 471 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/SetQuantity.jsx | P08 | SetQuantity | 53-289 | 165 | commit | 111 | 165 drawing | yes |
| components/stock/Adjust.jsx | P08 | Adjust | 24-143 | 54 | matches (or submit, 76) | 29 | 54 drawing | yes |
| components/stock/InitialDistributionWizard.jsx | P08 P20 | InitialDistributionWizard | 78-405 | 228 | retryLines | 149 | - | yes |
| components/stock/IntakeRefillSheet.jsx | P09 | IntakeRefillSheet | 134-424 | 182 | ackPutBack (or leaveButton, 291) | 48 | 183 drawing, 196 null, 201 null, 296 other, 306 other, 330 other | yes |
| components/stock/IntroduceExisting.jsx | P09 | IntroduceExisting | 19-147 | 67 | apply | 47 | 69 drawing, 86 drawing, 94 drawing | GUARDED: never lifted, see BUILDING.md |
| components/stock/InTransit.jsx | P10 | InTransit | 74-333 | 206 | flipTransit | 131 | - | yes |
| components/stock/ExcessHubToCentral.jsx | P10 | ExcessHubToCentral | 78-389 | 319 | indices | 238 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/MoveExcess.jsx | P10 | MoveExcess | 53-408 | 259 | pill | 205 | - | yes |
| components/stock/StockHoldRelease.jsx | P10 | StockHoldRelease | 36-290 | 139 | flipDelegate | 102 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/MovementHistory.jsx | P10 | MovementHistory | 66-149 | 80 | matches | 13 | - | yes |
| components/online/ShelfChecksPanel.jsx | P10 | ShelfChecksPanel | 120-233 | 203 | webRows | 83 | 200 null, 204 drawing, 211 drawing, 213 null | yes |
| components/stockLocator/StockLocator.jsx | P11 | ProductResult | 70-161 | 84 | list | 13 | - | yes |
| components/stockLocator/StockLocator.jsx | P11 | StockLocator | 180-316 | 233 | q | 52 | - | yes |
| components/stock/NetworkTotals.jsx | P11 | NetworkTotals | 49-215 | 150 | hasObserver | 89 | - | yes |
| components/stock/StockAuditView.jsx | P11 | StockAuditView | 110-252 | 179 | stale | 68 | - | yes |
| components/stock/HubSneakerCount.jsx | P12 | HubSneakerCount | 95-510 | 422 | writesBlocked | 326 | - | yes |
| components/stock/HubSneakerCount.jsx | P12 | SizeRow | 641-734 | 669 | doneColor | 27 | - | yes |
| components/stock/CountModeToggle.jsx | P12 | CountModeToggle | 12-51 | 33 | flip | 21 | - | yes |
| components/stock/EnginePauseToggle.jsx | P12 | EnginePauseToggle | 10-47 | 29 | flip | 19 | - | yes |
| components/stock/CountSession.jsx | P12 | CountSession | 30-172 | 103 | commit | 72 | - | yes |
| components/stock/CountedStockReview.jsx | P12 | CountedStockReview | 38-433 | 233 | zeroCell | 194 | - | yes |
| components/stock/HubCleanup.jsx | P13 | HubCleanup | 249-1958 | 1301 | doLinkNote (or header, 1319) | 1049 | 1302 drawing, 1323 drawing | yes |
| components/stock/HubCleanup.jsx | P13 | LinkPanel | 1972-2154 | 2062 | everything | 89 | - | yes |
| components/stock/HubCleanup.jsx | P13 | ChoosePanel | 2185-2385 | 2296 | rows | 110 | - | yes |
| components/stock/HubCleanup.jsx | P13 | RegisterPanel | 2393-2843 | 2524 | SKIP_LABELS | 129 | - | yes |
| components/stock/HubCleanup.jsx | P13 | CountPanel | 2852-3046 | 2927 | record_ | 74 | - | yes |
| components/stock/DuplicatesReview.jsx | P13 | DuplicatesReview | 130-321 | 268 | afterMerged | 137 | 269 drawing | yes |
| components/stock/DuplicatesTab.jsx | P13 | DuplicatesTab | 94-211 | 133 | openMerge (or shown, 149) | 38 | 134 drawing, 144 drawing | yes |
| components/stock/MergeProducts.jsx | P13 | OutcomePlan | 137-202 | 139 | survivorAt | 27 | 138 null, 140 drawing, 147 drawing | yes |
| components/stock/MergeProducts.jsx | P13 | MergeProducts | 223-651 | 446 | commit | 219 | - | yes |
| components/stock/DisplayRegistrationView.jsx | P14 | DisplayRegistrationWall | 220-837 | 573 | confirmAndPrint (or recordCard, 659) | 351 | - | yes |
| components/stock/DisplayRecordsTab.jsx | P14 | DisplayRecordsTab | 93-447 | 243 | toggle | 149 | 244 drawing, 250 drawing | yes |
| components/LabelPrintView.jsx | P14 | LabelPrintView | 47-368 | 150 | printBatch (or queueEl, 289) | 101 | 293 drawing | yes |
| components/stock/HealthView.jsx | P15 | AutoRefillSummary | 86-170 | 125 | pill (or summaryCard, 139) | 38 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/HealthView.jsx | P15 | NegativeFixChip | 180-209 | 197 | fix | 17 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/HealthView.jsx | P15 | RecountChip | 218-258 | 238 | routed | 20 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/HealthView.jsx | P15 | HealthView | 271-986 | 410 | modeTone (or detail, 850) | 137 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/NoTargetQueue.jsx | P15 | NoTargetQueue | 107-579 | 261 | migratableCount (or newCount, 416) | 153 | 262 drawing, 405 drawing | GUARDED: never lifted, see BUILDING.md |
| components/stock/AttentionView.jsx | P15 | AttentionView | 140-345 | 201 | activeView | 60 | - | yes |
| components/stock/AttentionView.jsx | P15 | AddToList | 500-602 | 541 | below | 40 | - | yes |
| components/stock/AttentionView.jsx | P15 | LocChip | 617-704 | 651 | left | 33 | - | yes |
| components/stock/MissingProductsScreen.jsx | P16 | MissingProductsScreen | 173-314 | 303 | report | 130 | - | yes |
| components/stock/MissingProductsScreen.jsx | P16 | Body | 336-1222 | 1061 | box | 724 | - | NO: share it as a guarded file, see BUILDING.md |
| components/stock/MissingRow.jsx | P16 | MissingRow | 140-254 | 161 | tapDivision | 21 | - | yes |
| components/stock/MissingFootwear.jsx | P16 | useSneakerRequest | 126-689 | 569 | solveDivision (or api, 687) | 441 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/NetworkTransfer.jsx | P16 | useProductSolve | 127-1871 | 1407 | canUndo (or api, 1869) | 1280 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/HiddenProducts.jsx | P16 | HiddenProducts | 39-126 | 73 | unhide (or pill, 84) | 31 | 76 drawing | yes |
| components/stock/AutoSolveHistory.jsx | P16 | AutoSolveHistory | 39-78 | 49 | onUndo | 10 | 49 drawing | yes |
| components/stock/EnginePolicyCard.jsx | P17 | EnginePolicyAuthed | 228-1036 | 884 | oldRows | 655 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/EnginePolicyCard.jsx | P17 | Chip | 1056-1072 | 1069 | style | 13 | 1069 drawing | GUARDED: never lifted, see BUILDING.md |
| components/stock/EnginePolicyCard.jsx | P17 | MemberList | 1342-1409 | 1355 | sorted | 13 | - | GUARDED: never lifted, see BUILDING.md |
| components/stock/ArmingTab.jsx | P17 | ArmingTab | 64-371 | 266 | page | 188 | - | yes |
| components/stock/ArmingTab.jsx | P17 | ProductSeating | 437-517 | 482 | rows | 42 | 480 null | yes |
| components/stock/SeatingTab.jsx | P17 | SeatingTab | 66-318 | 207 | seatedCount | 140 | - | yes |
| components/stock/SeatingActions.jsx | P17 | SeatingActions | 47-342 | 129 | offToo | 82 | 130 drawing | GUARDED: never lifted, see BUILDING.md |
| components/stock/ProductActions.jsx | P17 | ProductActionSheet | 97-302 | 199 | openMerge | 101 | 200 drawing | yes |
| components/stock/ProductTargetEditor.jsx | P17 | ProductTargetEditor | 71-296 | 189 | rpInherited | 117 | - | yes |
| components/stock/BarcodeCatalog.jsx | P18 | BarcodeCatalog | 59-547 | 221 | doPrint | 159 | 230 drawing | yes |
| components/stock/BarcodePrint.jsx | P18 | BarcodePrint | 21-151 | 62 | doPrint | 40 | - | yes |
| components/stock/BarcodeView.jsx | P18 | Barcode | 10-45 | 13 | quiet (or textH, 23) | 11 | 11 null, 17 drawing | yes. A later "last": Barcode: "modules" is given a new value after the cut (line 14). |
| components/stock/PriceLabels.jsx | P18 | PriceLabels | 26-114 | 56 | print | 29 | - | yes |
| components/stock/PrinterStatus.jsx | P18 | PrinterStatus | 16-71 | 38 | copy | 21 | - | yes |
| components/admin/ProductNameEditor.jsx | P19 | ProductNameEditor | 22-114 | 72 | bad | 50 | - | yes |
| components/shared/FindBox.jsx | P19 | UploadBox | 73-125 | 102 | save | 29 | - | yes |
| components/shared/FindBox.jsx | P19 | FindBox | 134-300 | 237 | kind | 103 | - | yes |
| components/shared/IdentityLine.jsx | P19 | Chip | 57-87 | 70 | t | 13 | - | yes |
| components/admin/StyleCodeGate.jsx | P20 | StyleCodeGate | 114-887 | 438 | claimedProduct | 323 | - | yes |
| components/admin/NewProductForm.jsx | P20 | NewProductForm | 74-470 | 126 | sizeCount | 39 | - | yes |
| components/admin/GuidedPhotoCamera.jsx | P20 | GuidedPhotoCamera | 81-223 | 169 | frameH | 87 | - | yes |
| components/admin/DuplicateSuggestPanel.jsx | P20 | DuplicateSuggestPanel | 115-249 | 177 | choice (or createNew, 209) | 59 | 171 null, 213 drawing | yes |
| components/admin/PrintedBarcodeCapture.jsx | P20 | PrintedBarcodeCapture | 77-353 | 245 | label (or busyText, 298) | 161 | 246 drawing, 271 drawing | yes |
| components/admin/BulkPricingTab.jsx | P21 | BulkPricingTab | 39-369 | 191 | doRestore | 142 | - | yes |
| components/admin/SpecialsTab.jsx | P21 | SpecialsTab | 29-260 | 129 | doEnd | 99 | - | yes |
| components/admin/AssignCategoriesTab.jsx | P21 | AssignCategoriesTab | 138-697 | 389 | pickerStyle (or catOptions, 400) | 248 | - | yes |
| components/admin/TaxonomyTab.jsx | P21 | SizesPanel | 103-130 | 118 | usedBy | 14 | - | yes |
| components/admin/TaxonomyTab.jsx | P21 | RunCard | 132-229 | 183 | add | 50 | - | yes |
| components/admin/TaxonomyCategoriesPanel.jsx | P21 | CreateCard | 67-184 | 108 | create | 40 | - | yes |
| components/admin/TaxonomyCategoriesPanel.jsx | P21 | CatRow | 187-268 | 229 | save | 41 | - | yes |
| components/stock/MarketingView.jsx | P21 | MarketingView | 42-343 | 165 | undoLastBatch | 122 | - | yes |
| components/stock/MarketingView.jsx | P21 | PriceEditModal | 348-425 | 390 | save | 41 | - | yes |
| components/AiSpendTab.jsx | P22 | AiSpendTab | 68-208 | 125 | label | 56 | 126 drawing, 138 drawing, 141 drawing | yes |
| components/newArrivals/NewArrivalsScreen.jsx | P22 | PhotoViewer | 100-157 | 136 | nav (or view, 153) | 36 | 134 null | yes |
| components/newArrivals/NewArrivalsScreen.jsx | P22 | Photos | 292-386 | 311 | failedStages (or how, 315) | 19 | - | yes |
| components/newArrivals/NewArrivalsScreen.jsx | P22 | ItemCard | 388-479 | 402 | uploaded | 14 | - | yes |
| components/newArrivals/NewArrivalsScreen.jsx | P22 | NewArrivalsScreen | 541-1165 | 1068 | - | - | - | NO: NewArrivalsScreen: its parameters cannot be passed on unchanged: the default of "storage" runs something. |
| components/photoReplacement/PhotoReplacementScreen.jsx | P22 | PhotoReplacementScreen | 82-283 | 182 | totalDone | 99 | - | yes |
| components/houseStyles/HouseStylesPage.jsx | P22 | Slot | 28-99 | 63 | plateSlot | 35 | - | yes |
| components/houseStyles/HouseStylesPage.jsx | P22 | HouseStylesPage | 101-174 | 123 | groups | 22 | - | yes |
| components/concrete/ConcreteProductsCard.jsx | P22 | ConcreteProductsCard | 75-215 | 148 | confirm | 72 | - | yes |
| components/concrete/AllProductsList.jsx | P22 | AllProductsList | 52-148 | 76 | run | 23 | - | yes |
| components/concrete/HouseStylePanel.jsx | P22 | HouseStylePanel | 20-179 | 37 | est (or act, 61) | 16 | 38 drawing | yes |
| components/concrete/ConcretePlates.jsx | P22 | ConcretePlates | 170-232 | 217 | keys | 47 | - | yes |
| components/shopify/ShopifyPublishTabs.jsx | P23 | ShopifyPublishTabs | 20-65 | 37 | choose (or tabs, 55) | 17 | - | yes |
| components/shopify/ShopifyPublishView.jsx | P23 | ProductListRow | 214-374 | 242 | setGrade | 27 | - | yes |
| components/shopify/ShopifyPublishView.jsx | P23 | ShopifyPublishView | 406-1358 | 1120 | runBatch | 709 | 1131 drawing, 1145 drawing | yes |
| components/shopify/ShopifyProductPage.jsx | P23 | ShopifyProductPage | 182-588 | 322 | price (or section, 327) | 139 | - | yes |
| components/shopify/MediaStrip.jsx | P23 | MediaStrip | 115-378 | 229 | uploading (or photoCount, 242) | 113 | - | yes |
| components/shopify/AiStudioCard.jsx | P23 | AiStudioCard | 91-437 | 276 | useIt (or chip, 281) | 184 | 283 null, 286 drawing | yes |
| components/blackFriday/BlackFridayScreen.jsx | P24 | ZoomView | 208-260 | 247 | onEnd | 39 | - | yes |
| components/blackFriday/BlackFridayScreen.jsx | P24 | PhotoViewer | 266-360 | 313 | img | 47 | - | yes |
| components/blackFriday/BlackFridayScreen.jsx | P24 | Row | 459-555 | 476 | btn | 17 | - | yes |
| components/blackFriday/BlackFridayScreen.jsx | P24 | Block | 681-740 | 724 | e | 43 | 722 null | yes |
| components/blackFriday/BlackFridayScreen.jsx | P24 | PostNowButton | 755-819 | 809 | look | 54 | - | yes |
| components/blackFriday/BlackFridayScreen.jsx | P24 | BlackFridayScreen | 880-2045 | 1914 | tabDone | 1034 | - | yes |
| components/bfCandidates/BfCandidatesScreen.jsx | P24 | BfCandidatesScreen | 196-652 | 537 | endsLine | 340 | - | yes |
| components/UserManagement.jsx | P25 | UserManagementAuthed | 176-326 | 283 | grantSelfStock | 106 | - | yes |
| components/UserManagement.jsx | P25 | UserDetailView | 522-906 | 733 | permSet | 210 | - | yes |
| components/UserManagement.jsx | P25 | ResetPinModal | 1068-1113 | 1084 | submit | 15 | - | yes |
| components/UserManagement.jsx | P25 | AddStaffModal | 1117-1289 | 1179 | submit | 61 | - | yes |
| device/DeviceCodesCard.jsx | P25 | DeviceCodesCard | 74-270 | 135 | oldDevices | 60 | - | yes |
| push/PushAssignmentsCard.jsx | P25 | PushAssignmentsAuthed | 178-657 | 503 | silenced | 324 | - | yes |
| push/PushAssignmentsCard.jsx | P25 | StaffRow | 667-778 | 682 | scopeText | 14 | - | yes |
| components/social/SocialView.jsx | P28 | PublisherStrip | 69-113 | 99 | colour | 29 | 92 null | yes |
| components/social/SocialView.jsx | P28 | PostRow | 202-479 | 245 | run | 42 | - | yes |
| components/social/SocialView.jsx | P28 | Queue | 482-580 | 530 | onChanged | 47 | - | yes |
| components/social/AlbumCard.jsx | P28 | AlbumCard | 35-208 | 90 | copy | 54 | - | yes |
| components/social/GenerateCard.jsx | P28 | GenerateCard | 55-240 | 109 | run | 53 | - | yes |
| components/social/StyleLibraryCard.jsx | P28 | StyleLibraryCard | 176-361 | 268 | shown | 91 | - | yes |
| components/social/PolicyCard.jsx | P28 | PolicyCard | 116-330 | 191 | save | 74 | 192 drawing, 199 drawing | yes |
| components/cardrecon/CardReconScreen.jsx | P29 | CardReconScreen | 225-763 | 523 | submitTypedOnly | 297 | - | yes |
| components/cardrecon/TerminalSettings.jsx | P29 | MoveForm | 102-140 | 118 | pickTill | 16 | - | yes |
| components/cardrecon/TerminalSettings.jsx | P29 | TerminalForm | 194-333 | 225 | submit | 30 | - | yes |
| components/cardrecon/TerminalSettings.jsx | P29 | TerminalSettings | 335-491 | 393 | setAssignDone | 51 | - | yes |
| components/admin/CostWatchCard.jsx | P29 | CostWatchCard | 160-353 | 236 | load (or shown, 250) | 58 | 237 drawing | yes |
| components/admin/NetworkSettingsCard.jsx | P30 | NetworkSettingsCard | 78-232 | 90 | setNaming (or pos, 119) | 10 | 91 drawing | yes |
| components/admin/ShippingCard.jsx | P30 | ShippingCard | 122-553 | 255 | requestQuotes (or unmeasuredCount, 269) | 132 | 256 drawing, 264 drawing | yes |
| components/admin/MirrorFleetCard.jsx | P30 | MirrorFleetCard | 268-626 | 421 | flip (or rowProps, 447) | 152 | 422 drawing | yes |
| components/admin/OnlineOrdersSettingsCard.jsx | P30 | OnlineOrdersSettingsCard | 63-280 | 118 | setMsg (or openRows, 156) | 29 | 119 drawing | yes |
| components/TvAdSettingsCard.jsx | P30 | TvAdSettingsCard | 32-244 | 111 | loaded | 78 | - | yes |
| components/TvBackgroundsSection.jsx | P30 | DivisionBackgrounds | 108-359 | 149 | shown (or dayTagged, 234) | 40 | 149 drawing | yes |

No piece of 10 lines or more in: components/layby/QrScanner.jsx (P05), components/stock/PineDesignerTab.jsx (P05), components/stock/CameraScanner.jsx (P08,P13), components/online/ShelfProgressCard.jsx (P10,P30), components/stock/DuplicatesHome.jsx (P13), components/stock/healthWidgets.jsx (P15), components/stock/MissingCard.jsx (P16), components/stock/NotListed.jsx (P16), components/stock/FilterPicker.jsx (P18), components/shared/CandidateCards.jsx (P19), components/admin/CategoryFirstStep.jsx (P20), components/admin/SizeQtyBoxes.jsx (P20), components/admin/BulkPricePreview.jsx (P21), components/TvPromoSection.jsx (P30).

One old file has one owner. `TongueLabelReader.jsx` is used as it is, as the camera part (P01, P08, P13 import it, nobody lifts it). `InitialDistributionWizard.jsx` belongs to P20; P08 imports the result.
