import { useState, useEffect, useRef, useMemo, useCallback, useContext, useDeferredValue, useLayoutEffect, Fragment } from "react";
import { ref, onValue, set, update, remove, push, runTransaction, get, query, orderByChild, orderByKey, equalTo, startAt, endAt } from "firebase/database";
import AiSpendTab from "./components/AiSpendTab";
import { isAiPhotoUrl } from "./utils/aiPhoto";
import { useActiveStore, requestSwitch as requestActiveStoreSwitch, activeStoreStamp } from "./utils/activeStore";
import { ref as storageRef, uploadBytes, getDownloadURL, getBlob, deleteObject } from "firebase/storage";
import { signInAnonymously, signInWithPopup, signOut, onAuthStateChanged } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { database, storage, auth, googleProvider, functions, functionsUS } from "./firebase";
import FindBox, { UploadBox, hasBoxTools, boxKindOf } from "./components/shared/FindBox";
import { labelNumberFirst, numberRank } from "./utils/productSearch";
import { adminListFilter, missingPricesFilter, reviewCategoriesFilter, reviewPhotosPick } from "./components/admin/adminSearch";
import { isDeactivated, orderSizeOut, browsableProducts, REACTIVATED_EVENT } from "./utils/deactivation";
import { ProductActionsButton, DeactivatedChip } from "./components/stock/ProductActions.jsx";
import { showsDeactivated } from "./config/assistantVisibility";
import { useAssistantVisibility } from "./config/useAssistantVisibility";
import { assistantCatalogue } from "./components/assistant/assistantCatalogue";
import { heldProductKey, heldPredicate, stockedHerePredicate, hubReadState, unavailableProductIds, unavailableHint, unavailableLast } from "./components/assistant/divisionAvailability";
import { reactiveRefillHubs, isReactiveRefillHub } from "./components/stock/reactiveRefillHubs";
import { SEARCH_IDENTITY_PATH, buildRecordIdentity, shouldReplaceIdentity } from "./utils/searchIdentity";
import { filterMergedProducts, followMerge, isMergedAway } from "./utils/mergedProducts";
import { stockCellPath, decodedCellKey, encodeSizeKey, decodeSizeKey, assertSafeSegment } from "./utils/sizeKey";
import { productPhotoObjectPath } from "./utils/productPhotoPaths";
import { dataURLToBlob, loadImageFile, encodeCompressed, prepareProductPhoto } from "./utils/productPhotoEncode";
import { guideFor, missingPhotoSteps } from "./components/admin/photoGuides.js";
import { writeProductThumb, writeApprovedThumbFromUrl } from "./utils/productThumb";
import { setPrimaryPhotoInApp, undoPrimaryPhotoInApp } from "./utils/primaryPhotoBrowser";
import { uploadPhotoMasterBestEffort } from "./utils/photoMasterBrowser";
import { masterHistoryExtra } from "./utils/photoMaster";
import PhotoReplacementScreen from "./components/photoReplacement/PhotoReplacementScreen";
import { photoReplacementQueue } from "./utils/photoReplacement";
import { replaceProductPhotoInApp, keepProductPhotoInApp, staffName } from "./utils/photoReplacementBrowser";
const photoReplacementActions = { replace: replaceProductPhotoInApp, keep: keepProductPhotoInApp, nameOf: staffName };
import { undoTarget } from "./utils/primaryPhoto";
import { setServerTimeOffsetMs, serverNowMs, serverNowIso, saDateString, saHour } from "./utils/serverTime";
import { getTodayKey, getNextOrderNumber, getNextRefillNumber } from "./utils/orderCounter";
import { getDeviceId } from "./device/deviceId";
import { InsightsLogContext } from "./insights/InsightsLogContext";
import { markScreenReady } from "./offline/screenReady";
import { AssistantEmptyNote } from "./components/assistant/AssistantEmptyNote";
import { useMirroredPath, useMirrorLeg } from "./offline/useMirroredPath";
import { MirrorDot } from "./offline/MirrorDot.jsx";
import { ResumeUpdatingMarker } from "./offline/ResumeUpdatingMarker.jsx";
import { EmptyListText } from "./offline/EmptyListText.jsx";
import { useOrdersGap } from "./offline/useOrdersGap.js";
import { applyOrdersGap } from "./offline/ordersGap.js";
import { bounceSocket } from "./offline/resumeReconnect.js";
import { useNewestOrdersWindow } from "./offline/newestOrdersWindow.js";
import { MirroredImg } from "./offline/MirroredImg.jsx";
import { PrimaryPhoto } from "./components/shared/PrimaryPhoto.jsx";
import KeepAlivePanes, { usePaneShown } from "./components/shared/KeepAlivePanes.jsx";
import { useStableList } from "./components/shared/useStableList";
import { StableRow, NewRowsBar, KeepHeight } from "./components/shared/StableRow.jsx";
import ShelfChecksPanel from "./components/online/ShelfChecksPanel.jsx";
import SavingProductsList from "./createProduct/SavingProductsList.jsx";
import PhotoQueuePill from "./createProduct/PhotoQueuePill.jsx";
import IntakeRefillSheet from "./components/stock/IntakeRefillSheet.jsx";
import SaveIssuesList from "./createProduct/SaveIssuesList.jsx";
import { acceptProductDraft, startProductOutbox, outbox as productOutbox } from "./createProduct/outboxBrowser";
import { serverCreateProductOn } from "./createProduct/flag";
import { runPerCell } from "./utils/perCellParallel";
import { stockSizeKey } from "./utils/sizeKey";
import { lazyScreen } from "./utils/lazyScreen.jsx";
import { notePendingUpdate } from "./offline/pendingWrites";
import { InsightsLogProvider } from "./insights/InsightsLogProvider";
import { recentDaysStartKey } from "./insights/insightsLogRange";
import { useInsightsWindow } from "./insights/useInsightsWindow";
import { subscribeLivePath, subscribeLiveQuery, childQueryKey } from "./utils/sharedLiveRead";
import { buildCustomerIndex, byMostRecentOrder } from "./insights/customerIndex";
import { detectPlatform, narrowBreakpointFor } from "./device/platform";
import UpdateBanner from "./update/UpdateBanner";
import { setUpdateBusy, setTvBoardMounted } from "./update/updateChecker";
import ClockWarningBanner from "./components/ClockWarningBanner";
import { brandOnRename } from "./utils/brands.js";
import { eventsForProduct } from "./utils/productActivity.js";
import { categorize, brandOf, brandInfo, CATEGORY_TREE, TOP_CATEGORIES, UNCATEGORIZED, UNCATEGORIZED_TOP, topCategory, isPerfume } from "./utils/productCategory";
import { uploadBroadcastMedia } from "./broadcastStorage";
import AuthGate from "./components/AuthGate";
import { usePermissions } from "./components/PermissionsContext";
import AllProductsList from "./components/concrete/AllProductsList";
import BrandCheckTab, { useBrandCheckCount } from "./components/concrete/BrandCheckTab";
import { canVerifyBrand, useConcreteLiveSet } from "./components/concrete/concreteStore";
import { BRAND_CHECK_TAB, CONCRETE_PRODUCTS_CARD } from "./config/temporaryCards";
import ConcreteProductsCard from "./components/concrete/ConcreteProductsCard";
import { isSuperAdmin as isSuperAdminEmail } from "./config/superAdmins";
import { toAuthPassword } from "./utils/auth-utils";
import { normalizeSAPhone, isValidLocalSAPhone, toLocalSA, saSignificantDigits, phoneKeyVariants, phoneGroupKey } from "./utils/phone";
import { filterCustomerList } from "./utils/customerSearch";
import { resolveCustomerKey, resolveOrderCustomer } from "./utils/orderCustomer";
import { formatSize } from "./utils/sizeLabel";
import { SizeTag } from "./components/SizeTag";
import { kidsBothLabel } from "./utils/kidsSizeChart";
import UserManagement from "./components/UserManagement";
import EnginePolicyCard from "./components/stock/EnginePolicyCard";
import CardSlipScreen from "./components/cardrecon/CardSlipScreen";
import { hasSlipScope } from "./components/cardrecon/slipScope";
import { usePrefetchSlipTerminals } from "./components/cardrecon/slipTerminals";
import { newArrivalsApi } from "./components/newArrivals/newArrivalsApi";
import { useStageAsk } from "./components/shared/StageAsk";
import { startLookFor, defaultLookForAll, concreteCapable, MARATHON_ONLY_NOTE, LOOK_LABEL, concretePlateNeed } from "./utils/genLook";
import { concretePlateStatus } from "./utils/concretePlateStatus";
import { blackFridayApi } from "./components/blackFriday/blackFridayApi";
import BfSaleStoreList from "./components/bfCandidates/BfSaleStoreList";
import { bfCandidatesApi } from "./components/bfCandidates/bfCandidatesApi";
import { enginePolicyVisibleForViewer } from "./config/enginePolicy";
import TvDisplayMockup from "./components/TvDisplayMockup";
import { createVoiceKeeper, isKioskLaunch, readVoiceArmed, shouldShowVoiceHint, voiceWanted } from "./components/tv/tvVoiceKeeper";
import { useSpecials } from "./components/TvSpecialsRail";
import AppErrorBoundary from "./AppErrorBoundary";
import DisplayChecks from "./pages/DisplayChecks";
import { displayChecksVisibleForViewer, primeDisplayCheckSwitches } from "./config/displayChecks";
import StockView from "./components/stock/StockView";
// TEMPORARY — hub sneaker stock-take. Both of these render nothing once
// HUB_SNEAKER_COUNT_ENABLED is flipped off; removing the feature is deleting
// these three lines plus the two src/components/stock/hubCount* modules.
import IdentityLine from "./components/shared/IdentityLine.jsx";
import { identityFor } from "./utils/labelIdentity";
import { useLabelIdentity } from "./utils/labelIdentityStore";
import HubCleanupCard from "./components/stock/HubCleanupCard";
import { hubSneakerCountVisibleForViewer } from "./config/hubSneakerCount";
// COUNT-INTEGRITY (owner spec 2026-08-12) — the display SLOT: which size is on
// which shop's floor, informational only, read by the hub count as "1 on
// display at Marathon PE". Slot writes are one-liners on the existing display
// flows; they move no stock. Beside it, TEMPORARY like the count card: the
// Shipment Release surface for the central→hub held-credit lane — the card and
// route render nothing once STOCK_HOLD_ENABLED is off.
import { setDisplaySlot, clearDisplaySlot } from "./components/stock/displaySlots";
import { divisionSlotShops, divisionSlotPath, combineDivisionSlots } from "./components/stock/divisionSlotsFeed";
import StockHoldCard from "./components/stock/StockHoldCard";
import DisplayRegistrationCard from "./components/stock/DisplayRegistrationCard";
// Stock Audit — the daily shelf-walk lists (Out of Stock / Not Selling). Both
// are precomputed once a day inside refillHealthScan; the screen reads one
// small node per store and nothing else.
import StockAuditView from "./components/stock/StockAuditView";
import { WebOrderBanner } from "./components/online/WebOrderBadge.jsx";
import { hubQueueDay } from "./utils/onlineOrders.js";
import { compareHubQueue, leadsInToday } from "./utils/hubQueueOrder.js";
import { stockAuditVisibleForViewer } from "./config/stockAudit";
import DisplayRegistrationView from "./components/stock/DisplayRegistrationView";
import { useShopifyAwaitingCount } from "./components/shopify/ShopifyPublishView";
import ShopifyPublishTabs from "./components/shopify/ShopifyPublishTabs";
import TvAdSettingsCard from "./components/TvAdSettingsCard";
import { isCardHidden, isRoleHidden } from "./components/hiddenCards";
// The photo regenerator's vocabulary and call-shaping, shared with the same
// tool on the Shopify product page so the two can never offer different fixes
// or send differently-shaped requests (src/components/shopify/aiStudioCore.js).
import { FIX_PRESETS, PHOTO_ENGINES, NOTE_MAX, buildGenerateRequest, costByEngineStr,
         photoFailureSuffix, toggleFix, fixFits } from "./components/shopify/aiStudioCore";
import StockHoldRelease from "./components/stock/StockHoldRelease";
import { STOCK_HOLD_ENABLED } from "./config/stockHold";
import RefillQueue from "./components/stock/RefillQueue";
import Hub3PullTab from "./components/stock/Hub3PullTab";
import { allowPageZoom } from "./pageZoom.js";
import WarehouseTabRow from "./components/stock/WarehouseTabRow";
import { countByDest } from "./components/stock/hub3PullCore";
import PineDesignerTab from "./components/stock/PineDesignerTab";
import { concreteCount, isPineDesignerRow } from "./components/stock/pineDesignerCore";
import { countsTowardSourceQueue, isHub3PullRow } from "./components/stock/firstBatchCore";
import { hubLineCounts as countHubLines, defaultHubLine } from "./components/stock/hubLineCounts";
import NotificationSettingsRow from "./push/NotificationSettingsRow";
import PushBanner from "./push/PushBanner";
import { usePushRegistration } from "./push/usePush";
import { usePushMute } from "./push/useMute";
import PushAssignmentsCard from "./push/PushAssignmentsCard";
import CostWatchCard from "./components/admin/CostWatchCard";
import MirrorFleetCard from "./components/admin/MirrorFleetCard";
import NetworkSettingsCard from "./components/admin/NetworkSettingsCard";
import OnlineOrdersSettingsCard from "./components/admin/OnlineOrdersSettingsCard";
import ShippingCard from "./components/admin/ShippingCard";
import DeviceCodesCard from "./device/DeviceCodesCard";
import { changeProductType, saveProductPatch, useLiveProduct } from "./components/admin/productSave";
import { ProductNameEditor } from "./components/admin/ProductNameEditor.jsx";
import { deviceStamp, orderActionName, stampPatch, stampRecord } from "./device/deviceStamp";
import { countReject, thisDevicePaused } from "./device/rejectCount";
import { PAUSED_MESSAGE } from "./device/deviceRejects";
import { useForegroundPush } from "./push/useForegroundPush";
import { useFocusOrder } from "./push/useFocusOrder";
import { orderCardKey } from "./push/deepLink";
import { earliestSaleTs, pendingSaleRows } from "./components/stock/refillQueueCore";
import RefillHistory from "./components/stock/RefillHistory";
import HealthView from "./components/stock/HealthView";
import MissingProductsScreen from "./components/stock/MissingProductsScreen";
import { isMissingProductsHash } from "./utils/missingProductsRoute";
import NetworkTotals from "./components/stock/NetworkTotals";
import StockLocator from "./components/stockLocator/StockLocator";
import { assistantTextSearch, buildAssistantFuse } from "./components/assistant/assistantTextSearch";
import AttentionView from "./components/stock/AttentionView";
import { hasStockAccess } from "./components/stock/stockAccess";
import AssistantLabelFinder from "./components/assistant/AssistantLabelFinder";
import OrderLinesPanel from "./components/assistant/OrderLinesPanel.jsx";
import { nameSuggestionsAllowed } from "./components/assistant/nameSuggestionRule";
import { SplitButton, SplitBar, DisplayOnlyBadge, toggledSplit } from "./components/assistant/SplitSearch";
import { applySplit, emptySplit, sameSplitResult, isSplitActive, warmBrands } from "./components/assistant/splitSearchCore";
import SneakerWall from "./components/assistant/SneakerWall.jsx";
import { HiResPhoto } from "./components/assistant/HiResPhoto.jsx";
import { WallPair } from "./components/assistant/WallPair.jsx";
import { generatedTileSrc, useWallManifest, wallPhotoList } from "./components/assistant/wallTiles.js";
import { isWallPreviewOn, isWallPreviewFromUrl, canTogglePreview, setWallPreview } from "./components/assistant/orderViewPreview";
import WallAlternatives, { quietBlockLine, ALT_PANEL_MAX } from "./components/assistant/WallAlternatives.jsx";
import { buildBrandIndex, matchBrandQuery, brandResults } from "./components/assistant/brandSearch";
import { useAssistantOrderModel, quickAddSizeState, sizeOrderState, sneakerBlockNoteText, sizesOf, fmtR, AD_PAGE } from "./components/assistant/assistantOrderModel";
import { retailPriceOf } from "./utils/retailPrice";
import { usePriceRecheck } from "./components/assistant/usePriceRecheck";
import { popularTopIds, popularFirst, nameMatchesFirst } from "./components/assistant/popularSneakers";
import { StudioPhoto, withStudioFirst } from "./components/assistant/StudioPhoto.jsx";
import { usePopularSneakers } from "./components/assistant/usePopularSneakers";
import { answerStyleCodeSibling, recordLabelCodes } from "./components/stock/hubCleanupStore";
import { extractDominantColours } from "./utils/dominantColours";
import { displaySendNeedsSize } from "./utils/displaySend";
import { sendFlowInit, sendFlowReduce, sendConfirmCopy, sentBannerCopy } from "./utils/sendConfirm";
import { applyMovement, setCellState } from "./components/stock/applyMovement";
import { fetchCentralAvailability, tomorrowTapOutcome, centralFedRow } from "./components/stock/tomorrowGate";
import { readyPromisedByCell, cellAvailability, cellBlockInfo, isFootwearProduct, promisedKey, availableUnits, gatedSneakerHub, resolveSneakerSourcing, resolveSneakerSourcingHub, allocateSneakerCart, GATED_SNEAKER_HUBS, DISPLAY_PAIR_HUB, sneakerAlternates } from "./components/stock/availabilityCore";
import { alternativesForSize, alternativeSelection, MAX_ALTERNATIVES_SHOWN } from "./components/stock/alternativesCore";
import { NEIGHBOURS_FIELD } from "./utils/productNeighbours";
import { phoneSizeChipStyle, quickViewSizeChipStyle, hoverGridSizeChipStyle } from "./components/stock/sizeChipTheme";
import AlternativesStrip from "./components/stock/AlternativesStrip.jsx";
import { shownEntry, pickedEntry, ALTERNATIVES_LOG_PATH } from "./components/stock/alternativesTelemetry";
import { input as stockInput } from "./components/stock/ui";
import { sellableLocations, labelFor, transferTargets, warehouseLocations, withSeedGaps } from "./components/stock/locations";
import { useNetwork } from "./utils/useNetwork";
import { TV_ORDER_KEY_START, TV_ORDER_KEY_END } from "./utils/tvOrdersRange";
import { tvBoardOrders, tvDivisionForSection } from "./utils/tvBoardOrders";
import { listenerRetryDelay, subscribeRangesWithRetry } from "./utils/listenerRetry";
import { feedAnswered, REFUSED_SHOW_MS } from "./components/tv/boardHealth";
import { currentNetwork } from "./utils/networkStore";
import { wallAllows, storesOf, backStockHubsOf, sectionOf as registrySectionOf, listLocations as registryListLocations } from "./utils/networkRegistry";
import { divisionSendShop } from "./components/stock/displayDivisions";
import { useMySections } from "./utils/useMySections";
import {
  fallbackHub, hubOfRecord, placementHub, servingHubFor, usesSection2Hubs, stockHubIds, crHubIds, hubLabel as registryHubLabel,
  warehouseHubGroups, hubAllowedForViewer, shopsOfHub, orderIsAtHub, hubOrderField, orderPlacementCheck, sectionStamp,
  dispatchHoldMs, sourceTabsFor, TRIAL_HUB, shopOfRecord, storedHubVerdict, warehouseTabKeys,
  insightsStoreOptions, insightsBucketKey, insightsStoreMatcher,
} from "./utils/sectionRouting";
import { tvOrderKeyRanges, keyInOrderRanges, tvSectionFromSearch, isSharedSequenceOrderKey } from "./utils/orderNumbering";
import { lookupOrderByNumber, rankOrdersForNumber, parseTypedOrderNumber, saDayOf, orderWhenLabel, shortCustomerName, trackableOrders, liveKeysForTyped, overlayLiveOrders } from "./utils/orderNumberLookup";
import { readTypedOrder, liveReadForShop } from "./utils/trackingLiveRead";
import { siblingOrderShop, mergeSharedOrders, withSharedRange, boardShowsOrder, tvSectionForShop } from "./utils/sharedOrders";
import { useStockCells, useStockCellsState, useDisplaySlots, useDisplaySlotsState, useDisplayRowsState, useLocations, useRefillRequests, useEngineConfig, usePathState } from "./components/stock/useStock";
import { policyKeepFor } from "./components/stock/saleRowPolicyCap";
import { useExplicitTargetRows } from "./components/stock/useExplicitTargetRows";
import { SALE_RAISED_REQUESTS } from "./config/saleRaisedRequests";
import { DisplaySellPrompt, DisplaySellCounter } from "./components/assistant/DisplaySell";
import { withIndexedRequests } from "./components/stock/displayRequestCore";
import { isPullLine, refusedDisplayLines, refusedLinesMessage } from "./components/stock/partnerCheckout";
import { useOpenDisplayIndex, useAllOpenDisplayIndex, readOpenIndexSoon } from "./components/stock/displayOpenIndexStore";
import { agedDisplayPair, displayPullLine, displaySaleEntryPath, displaySaleEntry, displaySellDayPath, countDisplaySales, DISPLAY_SELL_TARGET } from "./components/stock/displaySellCore";
import { displayUnitsByCell, slotsAfterOrderExits, displaySlotRepairs, displayRepairKey, pendingDisplayPullsByCell, mergePromised, displaySlotStoreFor, depletedTaskRevivable } from "./components/stock/displayPairCore";
import { sendDisplayRow, closeDisplayRow, closeDisplayRowForPartnerSale } from "./components/stock/displayRowStore";
import { hasOpenDisplayRequest, otherOpenDisplayRequests, requestStoreFor, openRowsFor, displayRowHubs, displayRequestBadge, awaitsDisplaySale, isDivisionDisplayRequest } from "./components/stock/displayRowCore";
import { recordDivisionSend, clearDivisionSend } from "./components/stock/displaySentStore";
import { DISPLAY_SENT_ROOT, oneDisplayPerDivision, sectionMarkerUnits, divisionSentUnits, displayMarkerFor, lastPairDisplay } from "./components/stock/displayMarkerCore";
import { shopUniverse, shopLabelOf, shopIdsOf } from "./utils/stores";
import {
  clothingSoldEventsForPeriod, clothingSectionLabel, saDateOf,
  saStartIso, CLOTHING_SOLD_BACKLOG_DAYS, CLOTHING_SOLD_STORES, CLOTHING_SOLD_MAX_RANGE_DAYS,
  CLOTHING_REFILL_REASON, CLOTHING_REFILL_UNDO_REASON,
} from "./utils/clothingSold";
import { LocationPicker } from "./components/stock/widgets";
import BarcodePrint from "./components/stock/BarcodePrint";
import InitialDistributionWizard from "./components/stock/InitialDistributionWizard";
import { intakeDistributes } from "./components/stock/intakeKinds";
import { requestIntakePopup } from "./components/stock/intakeRestock";
import { ensureBarcodes } from "./components/stock/barcodeStore";
import { attachPrintedBarcode, readBarcodeOwners, inspectPrintedBarcode, labelIsRedundant } from "./components/stock/printedBarcodeStore";
import { PRINTED_ALREADY, PRINTED_CONFLICT, PRINTED_SIZE_MISMATCH } from "./utils/eanBarcode";
import { printDispatchLabel, SEND_PRINTS_LABEL } from "./components/stock/printDispatch";
import { withoutUndefined } from "./utils/withoutUndefined";
import LaybyTab, { LaybyExceptionsBanner, PullCard } from "./components/layby/LaybyTab";
import { useLaybys, useLaybyPulls } from "./components/layby/useLayby";
import { dispatchSkipsStock } from "./utils/dispatchStockPolicy";
import { storageHubOf, pullOnTvBoard, PULL_STATUS, LAYBY_STATUS, DISPOSITION, dispositionOf, laybyQueueRow, QUEUE_INCOMING, QUEUE_READY } from "./components/layby/contract";
import { inferProductType, dedupeByOrderNumber, excludeReturnedOrderNumbers, oosEventsForPeriod, readyEventsForPeriod, clothingRefillEventsForPeriod, computeRestockCounts, soldPairEntries, sourceResponsePath, sourceResponseDatePath } from "./utils/insights";
import { buildProductIdIndex, resolveProductId, buildPhotoIndex, photoForProduct, canFulfilCard } from "./utils/productIdentity";
import { holdReleaseUpdate } from "./components/stock/onHoldRefill";
import { crMovementId, crLineCreatedAt, mergeActiveCRBatches, pendingUnits } from "./components/stock/crQueueGrouping";
import { sizeRank as hubSizeRankOf } from "./components/stock/hubSizeRank";
import { clearSourceResponseCells } from "./components/stock/sourceResponseWrites";
import { printOrderSlips } from "./print/orderSlip";
// ── New product taxonomy (31 categories, RTDB-backed registry) ───────────────
// The registry lives at /settings/productTaxonomy and is read LIVE, so adding a
// category later is a data edit — no code change, no deploy. `legacyFor` is the
// derivation that keeps newly-created products inside every existing automation.
import { isFittedCap, fittedCapChoices, canAddFittedCapSize, fittedCapSizesValid } from "./utils/fittedCapSizes";
import { catByKey, isOneSize, legacyFor, needsAssignment, isAssignable } from "./utils/productTaxonomy";
import { headwearCategoryKeyFor, headwearRenamePatch } from "./utils/headwearCategory.js";
import { sizesForCat, sizeRunsOf, runSizes, compareSizes, sizeFamily } from "./utils/sizeRuns";
import { orderSizesForDisplay } from "./utils/sizeDisplayOrder";
import { findSubmitShortfall, submitShortfallMessage, reservedUnitsAt } from "./components/stock/orderSubmitGuard";
import { mergeReservedPromised, reservedCellInfo } from "./components/stock/reservedSizes";
import { useReservedSizes } from "./components/stock/useReservedSizes";
import { sectionSneakerHubs, sneakerPlacementHub, clothingHubFor, extraClothingHub, shopShelfFor, readsShopShelf, shopHeldView, shopHeldBookings } from "./utils/sectionSneakerHubs";
import { buildNewProduct, stampStyleCodeProvenance } from "./utils/newProductRecord";
import { saveFailureMessage } from "./utils/saveFailureMessage";
// The cross-app footwear gate. MIRRORED in marathon-pos-app/src/shared/footwearLine.js —
// if the two ever disagree, stock is deducted in one app and never credited in the other.
import { isFootwearLine, productIsFootwear } from "./utils/footwearLine";
// May a customer-order dispatch drive the source hub negative? Allow-list, keyed
// on the CATALOGUE — see utils/dispatchNegativeGate.js for why neither the order's
// nor the catalogue's `productType` can be the key.
import { dispatchAllowsNegative } from "./utils/dispatchNegativeGate";
import { useTaxonomy } from "./components/admin/useTaxonomy";
import CategorySelect from "./components/admin/CategorySelect";
import { receiveEntries, zeroEntries } from "./components/admin/SizeQtyBoxes";
import NewProductForm from "./components/admin/NewProductForm";
import DuplicateSuggestPanel from "./components/admin/DuplicateSuggestPanel";
import { exactRowsOf, createAnywayPrompt, splitPrefillSizes, gatherExactTotals, prefillIsFresh } from "./components/admin/duplicateGate";
import { rankCandidates } from "./utils/productDupMatch";
import { onceAtATime } from "./utils/onceAtATime";
import { productTotals } from "./components/stock/networkTotalsStore";
import PrintedBarcodeCapture from "./components/admin/PrintedBarcodeCapture";
import AssignCategoriesTab from "./components/admin/AssignCategoriesTab";
import TaxonomyTab from "./components/admin/TaxonomyTab";
// ── SNEAKER INTAKE — style code first ────────────────────────────────────────
// Sneakers arrive without boxes, so there is no barcode. The inside-tongue style
// code is the identity, and it is now the FIRST question intake asks — which is
// what makes "do we already have this shoe?" answerable BEFORE anyone fills in a
// form. Uniqueness is CLAIMED (create-once on /style_code_index), never checked:
// a check-then-write race lets two tablets create two records for one shoe.
import StyleCodeGate from "./components/admin/StyleCodeGate";
import CategoryFirstStep from "./components/admin/CategoryFirstStep";
import { useStyleCodeConfig } from "./components/admin/useStyleCodeConfig";
import { isCategoryEnforced } from "./components/admin/styleCodeGateLogic";
import { styleCodeProgress } from "./utils/styleCodeCapture";
/*@engine*/
import { isValidElement as isDrawing } from "react";
import {
  ProductIcon, _normPhotoKey, PHOTO_MAP_BY_ID, ProductPhoto, productPhotos, isStudioTile, STUDIO_GROUND, ROLES, ROLE_TO_PERMISSION, STATUS,
  subSizeOptions, sourceDisplaySize, FONT, BG, CARD, BLUE, BLUE_L, BORDER, RADIUS, GLOW, STATUS_CONFIG, usePersistedTab, useAuthReady,
  resolveProductById, seedSearchIdentityFrom, HUB_LABELS, SHOP_LABELS, getSADateString, dateStrToLocal, useRestockLogRaw, tsMs, useReturnsLog,
  setCustomerOptIn, matchCustomers, holdHub2Ready, RoleIcons, RECENT_DAYS, RECENT_CAP, saDay, STYLE_KIT_KINDS, STYLE_KIT_MAX_SENT,
  NAME_HIGH_CONFIDENCE, useIsNarrow, orderShopLabel, relTime, absTime, getSAPastDateString, INSIGHT_ACTION, _MONTHS, MAX_PHOTOS, MAX_VIDEOS,
  bcastRelTime, useNameProposals, usePhotoProposals,
} from "./engine/core";
import { useHomeEngine } from "./engine/home";
import { useAssistantEngine } from "./engine/assistant";
import { useWarehouseEngine } from "./engine/warehouse";
import { useAppEngine } from "./engine/root";
import { useClothingRefillsEngine } from "./engine/clothingRefills";
import { useCRFulfillEngine } from "./engine/crFulfil";
import { useCRUndoEngine } from "./engine/crUndo";
import { useTrackEngine } from "./engine/track";
import { useSourceEngine } from "./engine/source";
import { useAdminEngine } from "./engine/admin";
import { useProductDetailEngine } from "./engine/productDetail";
import { useNameReviewEngine } from "./engine/names";
import { useMissingPricesEngine } from "./engine/missingPrices";
import { useCategoryReviewEngine } from "./engine/categoryReview";
import { useReviewPhotosEngine } from "./engine/aiPhotos";
import { useRegenerateEngine } from "./engine/aiRegenerate";
import { useStyleKitEngine } from "./engine/styleKit";
import { useInsightsEngine } from "./engine/insights";
import { useInsightsDateEngine } from "./engine/insightsDate";
import { useInsightOverviewEngine } from "./engine/insightsOverview";
import { useInsightSalesEngine } from "./engine/insightsSales";
import { useInsightSearchEngine } from "./engine/insightsSearch";
import { useInsightOosEngine } from "./engine/insightsOos";
import { useInsightSizesEngine } from "./engine/insightsSizes";
import { useInsightTimesEngine } from "./engine/insightsTimes";
import { useInsightReturnsEngine } from "./engine/insightsReturns";
import { useInsightClothingEngine } from "./engine/insightsClothing";
import { useInsightDepletedEngine } from "./engine/insightsDepleted";
import { useInsightReorderEngine } from "./engine/insightsReorder";
import { useCustomersEngine } from "./engine/customers";
import { useCustomerDrillEngine } from "./engine/customerDrill";
import { useBroadcastGroupsEngine } from "./engine/broadcastGroups";
export {
  useBroadcastHistory, useNameProposals, usePhotoProposals,
} from "./engine/core";
/*@engine end*/
import { claimStyleCode, claimFailureMessage, writeProductThenClaim, CLAIM_OK, CLAIM_TAKEN } from "./utils/styleCodeClaim";
/*@lifted core1: sendWhatsAppTemplate, compressImageFile, uploadThumbObject, removeThumbObject, downloadByUrl, writeApprovedProposalThumb (engine/core.jsx)*/

// FIND BOX / UPLOAD BOX (S38-BOXFIX): the boxFind callable (functions/boxFinder) for the product page.
const productBoxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };
/*@lifted core2: uploadBoxPhoto, ProductIcon, _normPhotoKey, PHOTO_MAP_BY_ID (engine/core.jsx)*/
function ProductThumb({ name, photoMap, size = 40, product = null, productId = null }) {
  const normName = _normPhotoKey(name);
  const byId = product || (productId != null ? photoMap?.[PHOTO_MAP_BY_ID]?.[productId] : undefined);
  const p   = byId ?? photoMap?.[name] ?? (normName ? photoMap?.[normName] : undefined);
  if (!p) console.warn("[ProductThumb] no map entry for:", JSON.stringify(name));
  const url = p?.photoUrl;
  if (url && (url.startsWith("http") || url.startsWith("data:"))) {
    return (
      <PrimaryPhoto product={p} productId={productId ?? p.id} alt={name}
        style={{ width:size, height:size, objectFit:"cover", borderRadius:RADIUS, flexShrink:0, border:"1px solid rgba(60,110,255,.12)" }}
        onError={e => { console.warn("[ProductThumb] photoUrl load failed:", name, url); e.currentTarget.style.display = "none"; }} />
    );
  }
  const emoji = p?.photo;
  if (emoji && (emoji.startsWith("data:") || emoji.startsWith("http"))) {
    return (
      <img src={emoji} alt={name}
        style={{ width:size, height:size, objectFit:"cover", borderRadius:RADIUS, flexShrink:0, border:"1px solid rgba(60,110,255,.12)" }}
        onError={e => { console.warn("[ProductThumb] photo load failed:", name, emoji.slice(0, 80)); e.currentTarget.style.display = "none"; }} />
    );
  }
  if (p) console.warn("[ProductThumb] unusable photo fields for:", name, { photoUrl: url, photo: (p.photo || "").slice(0, 40) });
  return (
    <div style={{ width:size, height:size, borderRadius:8, background:"rgba(60,110,255,.08)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, border:"1px solid rgba(60,110,255,.12)" }}>
      <ProductIcon size={Math.round(size * 0.55)} />
    </div>
  );
}
/*@lifted core3: ProductPhoto (engine/core.jsx)*/

// The live product for an id, from a products array (one Map per array, cached).
const _liveProductMaps = new WeakMap();
function liveProductOf(products, id) {
  if (!Array.isArray(products) || id == null) return null;
  let m = _liveProductMaps.get(products);
  if (!m) { m = new Map(products.filter(p => p && p.id).map(p => [p.id, p])); _liveProductMaps.set(products, m); }
  return m.get(id) || null;
}
/*@lifted core4: productPhotos, isStudioTile, STUDIO_GROUND (engine/core.jsx)*/

// Full-screen photo viewer: shows a product's photos (primary + extra angles) with
// prev/next arrows, swipe, dots + a thumbnail strip. Accepts an array of URLs (or a
// single URL string for back-compat). Reused by assistant view, admin, etc.
function GalleryLightbox({ photos, onClose }) {
  const list = Array.isArray(photos) ? photos.filter(Boolean) : (photos ? [photos] : []);
  const [i, setI] = useState(0);
  const touch = useRef(null);
  if (!list.length) return null;
  const idx = Math.min(i, list.length - 1);
  const go = (d) => setI((cur) => (((cur + d) % list.length) + list.length) % list.length);
  const multi = list.length > 1;
  const nav = (side) => ({ position:"absolute", top:"50%", [side]:10, transform:"translateY(-50%)", width:44, height:44, borderRadius:"50%", border:"none", cursor:"pointer", background:"rgba(255,255,255,.12)", color:"#fff", fontSize:26, lineHeight:1, display:"flex", alignItems:"center", justifyContent:"center" });
  return (
    <div onClick={onClose}
         onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
         onTouchEnd={(e) => { const s = touch.current, en = e.changedTouches[0]?.clientX; if (multi && s != null && en != null && Math.abs(en - s) > 45) go(en < s ? 1 : -1); touch.current = null; }}
         style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.93)", zIndex:2000, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:24 }}>
      {/* A generated wall tile is a transparent PNG: give it the wall's light studio ground so its soft shadow reads on the dark backdrop. */}
      <img src={list[idx]} alt="" onClick={e => e.stopPropagation()} style={{ maxWidth:"100%", maxHeight: multi ? "74vh" : "84vh", objectFit:"contain", borderRadius:10, ...(isStudioTile(list[idx]) ? STUDIO_GROUND : null) }} />
      {multi && (
        <>
          <button onClick={e => { e.stopPropagation(); go(-1); }} aria-label="Previous" style={nav("left")}>‹</button>
          <button onClick={e => { e.stopPropagation(); go(1); }} aria-label="Next" style={nav("right")}>›</button>
          <div onClick={e => e.stopPropagation()} style={{ display:"flex", gap:8, marginTop:14, flexWrap:"wrap", justifyContent:"center", maxWidth:"100%" }}>
            {list.map((u, k) => (
              <img key={k} src={u} alt="" onClick={() => setI(k)}
                   style={{ width:52, height:52, objectFit:"cover", borderRadius:9, cursor:"pointer", background:"#fff", border: k === idx ? "2px solid #fff" : "2px solid transparent", opacity: k === idx ? 1 : .55 }} />
            ))}
          </div>
          <div onClick={e => e.stopPropagation()} style={{ color:"rgba(255,255,255,.6)", fontSize:12, marginTop:10 }}>{idx + 1} / {list.length}</div>
        </>
      )}
      <button onClick={e => { e.stopPropagation(); onClose(); }} aria-label="Close"
              style={{ position:"absolute", top:"max(16px, env(safe-area-inset-top))", right:16, width:40, height:40, borderRadius:"50%", border:"none", cursor:"pointer", background:"rgba(255,255,255,.12)", color:"#fff", fontSize:20, display:"flex", alignItems:"center", justifyContent:"center" }}>✕</button>
    </div>
  );
}
/*@lifted core5: ROLES, ROLE_TO_PERMISSION, STATUS, SIZE_MIN, SIZE_MAX and 8 more (engine/core.jsx)*/
const BORDER_BRIGHT = "1px solid rgba(60,110,255,.6)";
/*@lifted core6: RADIUS, GLOW, STATUS_CONFIG (engine/core.jsx)*/

// Button style presets
const bGreen    = { background:"rgba(0,150,70,.2)",    border:"1px solid rgba(0,150,70,.5)",    color:"#4ADE80",  borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bRed      = { background:"rgba(150,20,20,.15)",  border:"1px solid rgba(150,20,20,.4)",   color:"#F87171",  borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bBlue     = { background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.25)", color:BLUE,       borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bTomorrow = { background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.35)", color:BLUE_L,     borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bGray     = { background:"rgba(100,100,100,.12)",border:"1px solid rgba(100,100,100,.25)",color:"#9CA3AF",  borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bGhost    = { background:"transparent",          border:`1px solid rgba(60,110,255,.25)`, color:BLUE,       borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
const bDanger   = { ...bRed };
const bPrimary  = { ...bGreen };

// Tab presets
const tabOn  = { background:"rgba(60,110,255,.12)", border:"2px solid rgba(60,110,255,.4)",  color:BLUE_L, borderRadius:"999px", fontWeight:"600", cursor:"pointer", padding:"0.45rem 1.1rem", fontSize:"0.85rem" };
const tabOff = { background:CARD,                   border:"2px solid rgba(60,110,255,.08)", color:"#555", borderRadius:"999px", fontWeight:"600", cursor:"pointer", padding:"0.45rem 1.1rem", fontSize:"0.85rem" };

// Underline tab presets (used in Insights, Customers, Source)
const ulTabOn  = { background:"transparent", border:"none", borderBottom:`2px solid ${BLUE}`, color:BLUE,  padding:"0.9rem 1.1rem", cursor:"pointer", fontWeight:"600", fontSize:"0.83rem" };
const ulTabOff = { background:"transparent", border:"none", borderBottom:"2px solid transparent", color:"#555", padding:"0.9rem 1.1rem", cursor:"pointer", fontWeight:"600", fontSize:"0.83rem" };

// ─── CIRCUIT LINE DECORATION ─────────────────────────────────────────────────
function CircuitLine() {
  return (
    <div style={{ width:"100%", height:12, overflow:"hidden" }}>
      <svg width="100%" height="12" viewBox="0 0 600 12" preserveAspectRatio="none" style={{ display:"block" }}>
        <line x1="0" y1="6" x2="600" y2="6" stroke={BLUE} strokeWidth="0.5" strokeOpacity="0.3"/>
        {[60,150,240,330,420,510].map(x => (
          <g key={x}>
            <line x1={x} y1="6" x2={x} y2={x%120===60?"0":"12"} stroke={BLUE} strokeWidth="0.5" strokeOpacity="0.3"/>
            <circle cx={x} cy="6" r="2" fill={BLUE} opacity="0.35"/>
          </g>
        ))}
      </svg>
    </div>
  );
}

const inputStyle = {
  background: CARD, border: "1px solid rgba(60,110,255,.2)", borderRadius: "10px",
  padding: "0.65rem 1rem", color: "#fff", fontSize: "0.95rem", outline: "none",
  width: "100%", boxSizing: "border-box",
};
/*@lifted core7: usePersistedTab, useAuthReady, ALL_PRODUCTS_BY_ID, resolveProductById, useProducts and 9 more (engine/core.jsx)*/

function updateProductSizes(id, sizes) {
  if (!id) return Promise.resolve();
  return update(ref(database, `products/${id}`), { sizes })
    .catch(err => console.warn("updateProductSizes failed:", err));
}
/*@lifted core8: CLOTHING_SIZES, BOTTOMS_SIZES, isWaistSizeSet, KIDS_SIZES, isKidsSizeSet and 5 more (engine/core.jsx)*/

// The submit-time stock guard's refusal on the checkout sheet — the same red
// family as the sheet's other blocking notes.
const SUBMIT_REFUSAL_STYLE = { background: "rgba(255,80,80,.1)", border: "1px solid rgba(255,80,80,.4)", color: "#FF8A8A", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, fontWeight: 600, marginBottom: 10 };
/*@lifted core9: crHubsNow, getProductHubs (engine/core.jsx)*/

// Hubs that hold sellable stock (hubC is a clothing-trial destination, NOT a
// stock location). Used to validate a return's origin hub before any reversal.
const isStockHub = (hub) => stockHubIds(currentNetwork()).includes(hub);

// resolveReturnDestination — where a returned order's stock belongs WHEN no
// recorded disp_ transfer exists to reverse. Mirrors recordDispatchTransfer's
// origin logic (destShop = the shop it shipped to; placedAtHub = the origin hub).
//   • "stay"              — clothing / accessories / perfume (incl. hubC trials):
//                           these never moved as a tracked hub→shop transfer, so a
//                           return has nothing to reverse in the hub ledger (the
//                           shop reconciles its own cell). Processed as success.
//   • "footwear_no_ledger"— a shoe with no disp_ record: the outbound leg was
//                           never ledgered (pre-transfer-era or a failed dispatch),
//                           so firing a reverse would credit a hub that never lost
//                           the unit — a phantom +1 that HIDES a shortage. We surface
//                           it for manual routing instead; historical restock is the
//                           reconciliation pass's job. originHub (when resolvable) is
//                           returned so staff know where the shoe belongs.
function resolveReturnDestination(order, productCategory) {
  // The size-based classifier is authoritative for everything EXCEPT kids sneaker
  // sizes 28–35, which it misreads as waist/Clothing (WAIST_MIN=28) and would wrongly
  // keep a returned kids shoe at the shop. The product's own stored category — pinned
  // to "Footwear" for kids at admin-save, and corrected by the review-categories tool —
  // is trusted ONLY to fix that one misfire: flipping a Clothing classification to
  // Footwear. We deliberately do NOT trust the stored category wholesale, because
  // admins can mint custom top-level categories that must not be blanket-routed as
  // footwear. (Orders don't carry productCategory, so the caller resolves it via
  // order.productId; trusting productType alone is also wrong — accessories/perfume
  // default to productType "sneaker" and would be mis-routed as footwear.)
  let cat = categorize(order.productName, [order.size]).category;
  if (cat === "Clothing" && productCategory === "Footwear") cat = "Footwear";
  const staysAtShop =
    order.productType === "clothing" ||
    cat === "Clothing" || cat === "Accessories" || cat === "Perfume";
  if (staysAtShop) return { mode: "stay", reason: `${String(cat).toLowerCase()}_stays_at_shop` };
  const to = order.placedAtHub || order.hub;
  return { mode: "footwear_no_ledger", originHub: isStockHub(to) ? to : null };
}

// inferProductType, dedupeByOrderNumber, returnedOrderNumberSet,
// excludeReturnedOrderNumbers + oosEventsForPeriod now live in ./utils/insights
// (single definition, unit-testable). Imported at the top of this file.

function updateProductHubs(id, hubs) {
  if (!id) return Promise.resolve();
  return update(ref(database, `products/${id}`), { hubs })
    .catch(err => console.warn("updateProductHubs failed:", err));
}
/*@lifted core10: useOrders, useHubOrders (engine/core.jsx)*/

// ─── TV ORDERS (BANDWIDTH-SCOPED) ────────────────────────────────────────────
// The always-on TV kiosk's variant of useOrders: an orderByKey range that
// keeps customer orders (numeric daily keys "001"…"999") and excludes the
// clothing-refill carts (keys "R###-…") SERVER-SIDE. The TV never showed
// refill rows anyway (TvWithAutoCollect drops customerName === "Shop Refill"),
// but the full-node listen still downloaded them — measured 2026-08-13:
// 2,150 KB per sync, of which only 465 KB were customer orders, re-paid on
// every kiosk boot/auto-update reload. See src/utils/tvOrdersRange.js for
// the range's correctness argument. Key queries need no .indexOn, and the
// live /orders rule allows any query for users with no destShop pin (the
// anonymous TV session). Same sorted-array shape as useOrders; the legacy
// {items:[…]} migration is long done (every live key is per-id), so the
// migration branch is deliberately absent here.
function useTvOrders() {
  const authReady = useAuthReady();
  const [orders, setOrders] = useState([]);

  const shapeTvOrders = useCallback((data) => (
    data
      ? Object.values(data).filter((o) => o?.status !== "cancelled").filter(Boolean)
          .sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt))
      : []
  ), []);

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // THE TV IS THE WORST CASE THIS WORK EXISTS FOR. It is always on, it
  // auto-reloads, and every reload re-pays the key range — 465 KB of customer
  // orders out of the 2,150 KB the unscoped listen used to cost (measured
  // 2026-08-13). On a mirrored device the range is applied to the LOCAL copy
  // of /orders instead, by the same key comparison the server query uses, so
  // the rows are identical and the reload costs nothing.
  const mirrored = useMirroredPath("orders", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    const data = mirrored.value;
    if (!data) { setOrders(Object.assign([], { answered: true })); return; }   // an empty answer is still an answer
    // The SAME bound as the server query. TV_ORDER_KEY_END's \uf8ff is
    // invisible in an editor and must never be "tidied" — see
    // src/utils/tvOrdersRange.js for why the range is what it is.
    const inRange = {};
    for (const [key, value] of Object.entries(data)) {
      // Numeric keys only: website orders (code keys) are on no TV board since
      // 30 Nov 2026 (utils/tvBoardOrders.js), so the kiosk no longer reads them.
      if (key >= TV_ORDER_KEY_START && key <= TV_ORDER_KEY_END) inRange[key] = value;
    }
    setOrders(Object.assign(shapeTvOrders(Object.keys(inRange).length ? inRange : null), { answered: true }));
  }, [live, mirrored.settled, mirrored.value, shapeTvOrders]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // The numeric range only — a key range, no index. The two website-order
    // code ranges it used to read too are gone: website orders are on no TV
    // board since 30 Nov 2026 (utils/tvBoardOrders.js), so not downloading
    // them is the first half of that rule; tvBoardOrders is the second.
    const ranges = [[TV_ORDER_KEY_START, TV_ORDER_KEY_END]];
    // Each range has its own listener and its own retry (utils/listenerRetry.js):
    // a refused range never tears down or re-downloads one that is answering,
    // and its last rows stay on screen while it is retried.
    return subscribeRangesWithRetry({
      ranges,
      open: ([a, b], i, onSnap, onErr) => onValue(
        query(ref(database, "orders"), orderByKey(), startAt(a), endAt(b)),
        (snap) => onSnap(snap.val() || {}),
        onErr,
      ),
      // A range answering while another is refused is a working board with
      // real rows (partial), not a refused one (Sonnet review, #1027).
      // Answered once no range is still loading; a refused one beside answering
      // ones is "partial" (CodeRabbit, #1027).
      onRows: (parts, failing, loading) => setOrders(Object.assign(shapeTvOrders(Object.assign({}, ...parts.filter(Boolean))),
        { answered: loading === 0, partial: failing > 0 })),
      onError: (err) => {
        console.warn("Firebase read error on /orders (TV key range):", err);
        setOrders((prev) => (prev.answered
          ? Object.assign(prev.slice(), { answered: true, partial: true })
          : Object.assign(prev.slice(), { error: true, errorCode: err?.code || "error" })));
      },
    });
  }, [authReady, live, shapeTvOrders]);
  return orders;
}

// ─── A SECTION'S OWN TV BOARD ────────────────────────────────────────────────
// useTvOrders above is the board every kiosk runs today, and Section 2's: the
// shared 001–999 keys, untouched. A store with its own number sequence keys
// its orders with a prefix ("P001", "C001"), which that range never reaches —
// so Section 2's board shows exactly what it always has, and a Section 1 board
// (kiosk URL ?section=1#tv) reads one key range per prefixed store in its
// section instead. Same two sources, same bound on both, same row shape;
// refill carts ("R…") are outside every range. Ranges: utils/orderNumbering.js.
function useSectionTvOrders(section) {
  const authReady = useAuthReady();
  const [orders, setOrders] = useState([]);
  // The LIVE registry (a kiosk mounts nothing else that reads it): a prefix
  // the owner changes, or a store added later, reaches this board.
  const { registry: tvNetwork } = useNetwork();
  const ranges = useMemo(() => withSharedRange(tvOrderKeyRanges(tvNetwork, section), section), [tvNetwork, section]);
  const shape = useCallback((data) => (
    Object.values(data || {}).filter((o) => o?.status !== "cancelled").filter(Boolean).filter((o) => boardShowsOrder(tvNetwork, section, o)).sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt))
  ), [tvNetwork, section]);
  const mirrored = useMirroredPath("orders", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    const inRange = {};
    for (const [key, value] of Object.entries(mirrored.value || {})) {
      if (keyInOrderRanges(key, ranges)) inRange[key] = value;
    }
    setOrders(Object.assign(shape(inRange), { answered: true }));
  }, [live, mirrored.settled, mirrored.value, shape, ranges]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // One listener per range, merged by key before shaping.
    // One listener per range, each with its own retry (utils/listenerRetry.js).
    return subscribeRangesWithRetry({
      ranges,
      open: (r, i, onSnap, onErr) => onValue(
        query(ref(database, "orders"), orderByKey(), startAt(r.start), endAt(r.end)),
        (snap) => onSnap(snap.val()),
        onErr,
      ),
      // Answered once no range is still loading; a refused one beside answering
      // ones is "partial" (CodeRabbit, #1027).
      onRows: (parts, failing, loading) => setOrders(Object.assign(shape(Object.assign({}, ...parts.map((p) => p || {}))),
        { answered: loading === 0, partial: failing > 0 })),
      onError: (err) => {
        console.warn("Firebase read error on /orders (section TV key range):", err);
        setOrders((prev) => (prev.answered
          ? Object.assign(prev.slice(), { answered: true, partial: true })
          : Object.assign(prev.slice(), { error: true, errorCode: err?.code || "error" })));
      },
    });
  }, [authReady, live, shape, ranges]);
  return orders;
}
/*@lifted core11: writeOrder, updateOrder, logInsight (engine/core.jsx)*/

// Whole-node readers share ONE subscription via InsightsLogProvider — this hook
// only registers interest in it. Same signature and same newest-first ordering
// as the bare per-consumer onValue it replaces; the 18.73 MB is downloaded once
// while at least one consumer is mounted, and released ~5 min after the last one
// unmounts. See src/insights/InsightsLogProvider.jsx.
//
// Consumers that render a BOUNDED period must not use this — see
// useInsightsLogRecentDays below.
function useInsightsLog() {
  const { log, retain, release } = useContext(InsightsLogContext);
  useEffect(() => {
    retain();
    return release;
  }, [retain, release]);
  return log;
}

// Bounded reader: only the last `days` SA days, via an orderByKey() range.
// /insights_log has no `.indexOn` in the live rules, so orderByChild is not
// available — push keys encode write time, so a key range IS a time range
// (src/insights/insightsLogRange.js documents the measured key/timestamp skew
// and the 48h padding that covers it). Callers still filter on `timestamp`,
// so the range can only ever change what is DOWNLOADED, never what is rendered.
function useInsightsLogRecentDays(days) {
  const authReady = useAuthReady();
  const [log, setLog] = useState([]);
  // The range anchor is a function of TODAY, and a till is left open all day —
  // often across midnight. Without re-anchoring, a terminal opened on Monday
  // still asks for Monday's window on Tuesday, so the newest day silently falls
  // outside the query and the Source screen loses a day of history. Re-stamp the
  // SA day key on a slow tick (the same pattern useLiveOrders uses); setState
  // with an unchanged key is a no-op, so this costs nothing until the day flips.
  const [saDay, setSaDay] = useState(() => saDateString());
  useEffect(() => {
    const t = setInterval(() => setSaDay(saDateString()), 60_000);
    return () => clearInterval(t);
  }, []);
  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // The local copy answers the SAME key range, against the same push keys, so
  // the window is identical — and the caller still filters on `timestamp`
  // afterwards, as it always has. mirrorVersion re-reads when the feed brings
  // new entries; without it a screen left open would never see today's.
  // useMirrorLeg, NOT useMirroredPath: this reader wants a RANGE, and asking
  // for the whole node just to learn that it changed would rebuild 112,968
  // rows in memory every time the feed moved — which is the cost the ranged
  // local read exists to avoid, moved onto the device.
  const { serving: insightsServing, version: insightsVersion } = useMirrorLeg("insights", authReady);
  const liveInsights = !insightsServing;

  useEffect(() => {
    if (liveInsights) return undefined;
    let cancelled = false;
    (async () => {
      const { startKey } = recentDaysStartKey(days, serverNowMs());
      const { getMirrorDbHandle } = await import("./offline/mirrorDbHandle");
      const { readInsightsFromKey } = await import("./offline/localReads");
      try {
        const data = await readInsightsFromKey(await getMirrorDbHandle(), startKey);
        if (cancelled) return;
        setLog(!data ? [] : Object.values(data).filter(Boolean)
          .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp)));
      } catch (err) {
        // Not an empty window — a local read that failed. Leaving the last
        // rendered log in place is the honest thing; the next pass re-reads.
        console.warn("offline mirror: local /insights_log range failed:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [liveInsights, insightsVersion, days, saDay]);

  useEffect(() => {
    if (!authReady || !liveInsights) return undefined;
    const { startKey } = recentDaysStartKey(days, serverNowMs());
    const q = query(ref(database, "insights_log"), orderByKey(), startAt(startKey));
    const unsub = onValue(q, snap => {
      const data = snap.val();
      if (!data) { setLog([]); return; }
      setLog(
        Object.values(data)
          .filter(Boolean)
          .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp))
      );
    });
    return () => unsub();
    // saDay is a DEPENDENCY, not decoration: when the SA date rolls over the
    // query re-anchors to the new day's window.
  }, [authReady, days, saDay, liveInsights]);
  return log;
}
/*@lifted core12: ALL_TIME_START, ALL_TIME_END, useSaDayTick, getSADateString (engine/core.jsx)*/
const getSAHour = saHour;
/*@lifted core13: dateStrToLocal (engine/core.jsx)*/

// (toKey, the old name→RTDB-key sanitizer, moved to utils/insights.js as
// sourceNameKey — it now only labels LEGACY pre-cutover cells; Source group
// keys are product ids via sourceGroupKey.)

// ─── INSIGHTS AGGREGATION HELPERS (Phase 13A integrity pass) ─────────────────
// Two corrections applied uniformly across every "fulfilment-side" Insights
// tab (Overview · Net Sales / Out of Stock, Sales Summary, OOS Tracker) AND
// the AI Reorder Planner backend. Both helpers are pure and operate on
// whatever pre-window-filtered slice the caller passes — so a tab scopes to
// its date window first, then dedupes / excludes (cheap on a small slice).
//
// IMPORTANT: orderNumber is daily-scoped at Marathon — staff write a 3-digit
// number (001–999) on each product and the counter RESETS every morning.
// Two unrelated orders on different days can share orderNumber "001".
// Therefore every uniqueness key in this file is the composite
// `${SA-date}::${orderNumber}`, NOT orderNumber alone.
//
// 1. dedupeByOrderNumber — keep the EARLIEST event per (date, orderNumber).
//    An order whose ready / out_of_stock / placed transition was flipped
//    (Undo → re-do via the warehouse UI) writes multiple log entries with
//    the same orderNumber on the same day. Without dedupe, the live-order
//    count for today drifts away from the historical log count.
//
// 2. excludeReturnedOrderNumbers — drop every event whose (date, orderNumber)
//    composite matches a return for the same window. Returns carry their own
//    `date` field; that's used directly.
//
// Size Popularity intentionally does NOT call excludeReturnedOrderNumbers:
// it measures DEMAND at checkout time (action === "placed"), and a later
// return doesn't retroactively erase the customer's expressed intent. It
// still calls dedupeByOrderNumber so multi-fire placed events (rare but
// possible) don't inflate the histogram.

// saDateOf / composite-key / dedupeByOrderNumber / returnedOrderNumberSet /
// excludeReturnedOrderNumbers moved to ./utils/insights (imported above).

// ─── DAY-GROUPED COLLAPSIBLE (Phase 10) ───────────────────────────────────────
// Reusable across Warehouse queue / Display Refills / Returns. Buckets items
// into Today / Yesterday / 2 days ago (SA timezone), with an optional Older
// catch-all. Visual language mirrors the existing On Hold panel exactly —
// blue title, blue pill badge, blue chevron. Open state persists per
// sectionKey in sessionStorage; default: Today open, others closed.
//
// Props:
//   sectionKey   — string, used as the sessionStorage key for open state
//   items        — array of items to bucket
//   dateOf       — (item) => ISO timestamp string, used to compute the bucket
//   renderItem   — (item) => ReactNode for the row body
//   emptyMessage — string shown when all buckets are empty
//   includeOlder — when true, items older than 2-days-ago land in an "Older"
//                  bucket (default collapsed). When false, they're dropped.
function DayCollapsible({ sectionKey, items, dateOf, renderItem, emptyMessage, includeOlder = false, keyOf = null, columns = 1, overflowing = null, loading = false, failed = false }) {
  // Read initial open state from sessionStorage. Default: today open, rest closed.
  const STORAGE_KEY = `dayCollapsible:${sectionKey}`;
  const [openMap, setOpenMap] = useState(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* fall through */ }
    return { today: true, yesterday: false, twoDays: false, older: false };
  });
  const toggle = (key) => setOpenMap(prev => {
    const next = { ...prev, [key]: !prev[key] };
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });

  // Bucket items. Date comparisons use SA-time YYYY-MM-DD slices.
  const today     = getSADateString();
  const yesterday = getSAPastDateString(1);
  const twoDays   = getSAPastDateString(2);
  const buckets = { today: [], yesterday: [], twoDays: [], older: [] };
  (items || []).forEach(item => {
    const iso = dateOf(item);
    if (!iso) return;
    // SA-time date string: shift by +2h before slicing — same convention as
    // orderSaleDate / orderOOSDate elsewhere in the file.
    const saDate = new Date(new Date(iso).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if      (saDate === today)     buckets.today.push(item);
    else if (saDate === yesterday) buckets.yesterday.push(item);
    else if (saDate === twoDays)   buckets.twoDays.push(item);
    else if (includeOlder)         buckets.older.push(item);
    // else: drop (>3 days old and includeOlder=false)
  });

  const sections = [
    { key:"today",     label:"Today",        items: buckets.today },
    { key:"yesterday", label:"Yesterday",    items: buckets.yesterday },
    { key:"twoDays",   label:"2 days ago",   items: buckets.twoDays },
  ];
  if (includeOlder) sections.push({ key:"older", label:"Older", items: buckets.older });

  const totalShown = sections.reduce((n, s) => n + s.items.length, 0);
  if (totalShown === 0) {
    return (
      <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem", fontSize:"0.95rem" }}>
        <EmptyListText loading={loading} failed={failed}>{emptyMessage || "Nothing to show."}</EmptyListText>
      </div>
    );
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
      {sections.map(s => {
        if (s.items.length === 0) return null;
        const open = !!openMap[s.key];
        return (
          <div key={s.key} style={{ background:"rgba(20,40,100,.3)", border:"1px solid rgba(60,110,255,.3)", borderRadius:14, overflow:"hidden" }}>
            <div onClick={() => toggle(s.key)}
                 style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 14px", cursor:"pointer" }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <div style={{ fontSize:13, fontWeight:700, color:"#4A7FFF", letterSpacing:"0.3px" }}>{s.label}</div>
                <div style={{ background:"rgba(60,110,255,.15)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.3)", borderRadius:999, padding:"2px 10px", fontSize:11, fontWeight:700 }}>
                  {s.items.length}
                </div>
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                   style={{ transition:"transform 150ms ease", transform: open ? "rotate(180deg)" : "rotate(0deg)", flexShrink:0 }}>
                <polyline points="6 9 12 15 18 9"/>
              </svg>
            </div>
            {/* SMOOTH ON HUB TABLETS (Junid, 26 Nov 2026). A closed day renders
                nothing (it used to build every card hidden: Hub 2 had ~300 cards
                in Yesterday re-rendered on each update), and an open day has no
                height cap (the old 5000px max-height cut the end of a long list
                off — staff could not scroll to the last orders). Each card skips
                layout and paint while off screen (content-visibility), so a long
                list scrolls like a short one and still scrolls to its very end. */}
            {open && (
              <div style={{ borderTop:"1px solid rgba(60,110,255,.1)", padding:"10px 8px 12px", ...(columns > 1
                     ? { display:"grid", gridTemplateColumns:`repeat(${columns}, minmax(0,1fr))`, gap:12, alignItems:"start" }
                     : { display:"flex", flexDirection:"column", gap:10 }) }}>
                {/* keyOf gives STATEFUL cards a stable identity — the date-index
                    fallback reuses component state across neighbours when items
                    sharing a timestamp shift position (fine for stateless rows). */}
                {s.items.map((item, i) => (
                  <div key={keyOf ? keyOf(item) : (dateOf(item) ? `${dateOf(item)}-${i}` : i)}
                       // A card with a menu open hangs outside its box; paint
                       // containment would clip it, so it renders normally then.
                       style={overflowing && overflowing(item) ? undefined : { contentVisibility:"auto", containIntrinsicSize:"auto 240px" }}>
                    {renderItem(item)}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── RESTOCK LOG + REQUESTS ───────────────────────────────────────────────────
// Every OOS event is permanently logged. Never deleted.
// Returns a Promise — callers await this before updating UI so the log write
// completes before the order status changes.
// RETAINED, NOT WIRED (2026-07-30). Nothing in this app calls it any more: the
// POS is the only restock trigger, writing restock_log itself for order
// collections and walk-ins. Kept as the reference for the entry shape both apps
// must agree on — Source reads this node and does not care which app wrote a
// row, so the shape is a cross-app contract even though only one side writes it
// today. If a store-app-side restock ever returns, it writes through here.
// eslint-disable-next-line no-unused-vars
async function logRestock(entry) {
  return push(ref(database, `restock_log/${entry.date}`), entry);
}

// Normalizes a Source response leaf to { response, respondedOn } | null.
// Legacy entries are bare strings ("available"/"out_of_stock"); new entries
// are objects { response, respondedOn }. Always read via this shim.
function normalizeSourceResponse(v) {
  if (v == null) return null;
  if (typeof v === "string") return { response: v, respondedOn: null };
  if (typeof v === "object" && typeof v.response === "string") {
    return { response: v.response, respondedOn: v.respondedOn || null };
  }
  return null;
}

// Live listener for all Source responses.
// Returns { responses, progress }:
//   responses — { "YYYY-MM-DD": { productKey: { size: { response, respondedOn } } } }
//   progress  — { "YYYY-MM-DD": { productKey: { size: { fulfilledQty } } } }
// A progress leaf is a PARTIAL Transfer & Fulfil: some units already moved but the
// cell is still open. It deliberately has NO `response` field, so normalize
// returns null and every completed/badge check keeps treating the cell as
// pending — partials stay visible until the last unit ships.
// Old compiled nodes (with createdAt/date/products keys) are filtered out gracefully.
function useAllSourceResponses() {
  const authReady = useAuthReady();
  const [responses, setResponses] = useState({});
  const [progress, setProgress] = useState({});

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /restock_requests is 1.4 MB and carries base64 photos inline. Six screens
  // read it. The shaping below is the SAME function on both paths, so what
  // they render cannot depend on where the rows came from.
  const applySourceResponses = useCallback((data) => {
      const result = {};
      const prog = {};
      Object.entries(data).forEach(([date, dateNode]) => {
        if (!dateNode || typeof dateNode !== "object") return;
        result[date] = {};
        Object.entries(dateNode).forEach(([key, val]) => {
          // Skip old compiled-format artifact keys
          if (key === "createdAt" || key === "date" || key === "products") return;
          if (typeof val !== "object" || val === null) return;
          const sizes = {};
          Object.entries(val).forEach(([sizeKey, raw]) => {
            // Stored keys are RTDB-encoded ("5_5"); in-memory maps use the raw
            // catalogue size ("5.5") so every lookup site compares like with
            // like. Legacy raw whole/letter keys decode to themselves.
            const size = decodeSizeKey(sizeKey);
            const norm = normalizeSourceResponse(raw);
            if (norm) sizes[size] = norm;
            else if (raw && typeof raw === "object" && Number(raw.fulfilledQty) > 0) {
              if (!prog[date]) prog[date] = {};
              if (!prog[date][key]) prog[date][key] = {};
              prog[date][key][size] = { fulfilledQty: Number(raw.fulfilledQty) };
            }
          });
          if (Object.keys(sizes).length) result[date][key] = sizes;
        });
      });
      setResponses(result);
      setProgress(prog);
  }, []);

  const mirrored = useMirroredPath("restock_requests", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    applySourceResponses(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value, applySourceResponses]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    const unsub = onValue(ref(database, "restock_requests"), snap => {
      applySourceResponses(snap.val() || {});
    });
    return () => unsub();
  }, [authReady, live, applySourceResponses]);

  return { responses, progress };
}

// Saves Source's Available / OOS response for a product size on a given date.
// Path: restock_requests/{date}/{productKey}/{size}
// `date` is the request's ORIGINAL day (today for Today's Request, day-N for
// History stragglers). `respondedOn` is always now — that field is the
// "stamp with today's date" the warehouse-response model needs.
// `extra` (optional) rides along for the audit trail — e.g. fulfilledQty +
// transferred flags from Transfer & Fulfil. Readers only consume
// response/respondedOn, so extras are DB-only forensics.
// SIZE KEYS ARE ENCODED (half-size fix 2026-08-08). A raw "5.5" used as an
// update key throws SYNCHRONOUSLY inside Firebase's key validation — before the
// promise exists — so the .catch below never saw it and the error escaped to
// the operator AFTER the stock transfer had already applied: stock moved, the
// cell never closed. Every write below goes through encodeSizeKey ("5.5"→"5_5",
// whole/letter sizes unchanged), every read through useAllSourceResponses
// decodes back, so in-memory code keeps comparing raw catalogue sizes. Existing
// leaves are raw whole/letter sizes, which encode to themselves — no migration.
function saveSourceResponse(date, productKey, size, response, extra) {
  update(ref(database, sourceResponsePath(date, productKey)), {
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { response, respondedOn: serverNowIso(), ...(extra || {}), by: deviceStamp(`source-${response}`) }
  }).catch(err => console.warn("saveSourceResponse failed:", err));
}

// Records PARTIAL Transfer & Fulfil progress on a still-open cell. No `response`
// field on purpose (see useAllSourceResponses) — the cell stays pending with a
// "n of m sent" badge until the remainder ships and saveSourceResponse closes it.
function saveSourceFulfilProgress(date, productKey, size, fulfilledQty, meta) {
  update(ref(database, sourceResponsePath(date, productKey)), {
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { fulfilledQty, lastFulfilledAt: serverNowIso(), ...(meta || {}), by: deviceStamp("source-fulfil-part") }
  }).catch(err => console.warn("saveSourceFulfilProgress failed:", err));
}

// Reverses a Source response — clears the (size) leaf under EVERY key the cell
// can live under, so it returns to the active pending list. Used by Undo on a
// completed card.
//
// During the pid-key cutover a cell has TWO homes: its productId key and the
// legacy name key a pre-cutover response was written under. They MUST clear
// together, in ONE multi-path update rooted at the shared date node. Two
// independent removes could half-apply — and the failure would be invisible,
// because the dual-read (the queue's sale rows / hubBadges) finds
// the surviving leaf and keeps rendering the card as completed. The user would
// see Undo do nothing, with only a console line to explain it.
//
// Errors REJECT rather than being swallowed: the caller surfaces them. A silent
// catch here is what let the half-apply hide in the first place.
//
// The patch-building and single-update behaviour live in
// components/stock/sourceResponseWrites so they can be exercised with an
// injected transport — a regression to two calls fails a test instead of
// quietly returning.
function clearSourceResponse(date, productKeys, size) {
  return clearSourceResponseCells({
    updatePaths: (path, patch) => update(ref(database, path), patch),
    date, productKeys, size,
  });
}

// ─── CLOTHING-SOLD REFILL: TRANSFERS + SKIPS ──────────────────────────────────
// Completion is now LEDGER-DERIVED: refilling a size fires a REAL hub→store
// `transfer_out` (reason=CLOTHING_REFILL_REASON) via applyMovement, and the card's
// outstanding = sold − refilled comes straight from /stock_movements (see
// utils/clothingSold). The `clothing_sold_refills` node no longer stores a
// completion timestamp — it holds ONLY "OUT from hub" flags:
//   clothing_sold_refills/{store}/{productId}/{size} = { outHub, at, by }
// An out-flag records that the picked hub didn't have this size. It NEVER clears
// the demand (the size stays outstanding so it can be sourced elsewhere) and never
// touches stock — it's a visible "Out at <hub>" note only.

// Live listener for all out-flags. Shape: { store: { productId: { size: {outHub,at,by} } } }
function useClothingOos() {
  const authReady = useAuthReady();
  const [oos, setOos] = useState({});

  // Same shaping on both paths — see useAllSourceResponses.
  const applyClothingOos = useCallback((data) => {
      const result = {};
      Object.entries(data).forEach(([store, storeNode]) => {
        if (!storeNode || typeof storeNode !== "object") return;
        const byProduct = {};
        Object.entries(storeNode).forEach(([pid, sizesNode]) => {
          if (!sizesNode || typeof sizesNode !== "object") return;
          const bySize = {};
          Object.entries(sizesNode).forEach(([sizeKey, leaf]) => {
            // Stored keys are encoded ("5_5"); decode so lookups by raw size match.
            if (leaf && typeof leaf === "object" && leaf.outHub) bySize[decodeSizeKey(sizeKey)] = leaf;
          });
          if (Object.keys(bySize).length) byProduct[pid] = bySize;
        });
        if (Object.keys(byProduct).length) result[store] = byProduct;
      });
      setOos(result);
  }, []);

  const mirrored = useMirroredPath("clothing_sold_refills", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    applyClothingOos(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value, applyClothingOos]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // One shared listener for the path (utils/sharedLiveRead): the Source
    // screen and the Home badge read the same node, and a tab change no
    // longer opens it again.
    const unsub = subscribeLivePath("clothing_sold_refills", snap => {
      applyClothingOos(snap.val() || {});
    });
    return () => unsub();
  }, [authReady, live, applyClothingOos]);

  return oos;
}

// Flag / clear a (store, product, size) as OUT from `hub`.
function saveClothingOut(store, productId, size, hub) {
  const uid = auth.currentUser?.uid || null;
  update(ref(database, `clothing_sold_refills/${store}/${productId}`), {
    // Encoded key (same half-size fix as saveSourceResponse): a "." size here
    // threw synchronously; a "." in clearClothingOut's path silently addressed
    // a child node instead. Reader (useClothingOos) decodes back to raw.
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { outHub: hub || null, at: serverNowIso(), by: uid, device: deviceStamp("clothing-out") }
  }).catch(err => console.warn("saveClothingOut failed:", err));
}
function clearClothingOut(store, productId, size) {
  return remove(ref(database, `clothing_sold_refills/${store}/${productId}/${assertSafeSegment(encodeSizeKey(size), "size key")}`))
    .catch(err => console.warn("clearClothingOut failed:", err));
}

// Fire ONE size's refill as a real hub→store transfer through the single stock
// writer. from = picked source location, to = the sale's store. Negative-guarded
// by applyMovement (returns insufficient_stock rather than driving a cell < 0).
// Returns applyMovement's result: { ok } | { ok:false, reason, available? }.
async function fireClothingRefill({ store, productId, size, qty, from, actorRole }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from, to: store,
    reason: CLOTHING_REFILL_REASON,
    actorRole: actorRole || null,
    link: { refillId: `clth_${store}_${productId}` },
  });
}

// Reverse ONE size of a just-made refill: a store→hub transfer_out tagged
// CLOTHING_REFILL_UNDO_REASON (netted against the forward refill in tallyRefills).
// `movementId` is keyed to the undo batch so a double-tap can't double-reverse, and
// applyMovement's negative floor still refuses to drive the store cell below zero.
async function reverseClothingRefill({ store, productId, size, qty, hub, batchId, actorRole }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from: store, to: hub,
    reason: CLOTHING_REFILL_UNDO_REASON,
    actorRole: actorRole || null,
    link: { refillId: `clth_${store}_${productId}` },
    // Encoded — a raw "." in a movementId is an illegal /stock_movements key.
    movementId: `clthundo_${batchId}_${encodeSizeKey(size)}`,
  });
}
/*@lifted core14: CLOTHING_CR_REASON, CLOTHING_CR_UNDO_REASON, CLOTHING_CR_UNCOUNTED_REASON, CLOTHING_CR_UNCOUNTED_UNDO_REASON, fireCRRefill and 6 more (engine/core.jsx)*/

// Bounded read of /stock_movements: a ts-windowed query over the last
// CLOTHING_SOLD_BACKLOG_DAYS days — NEVER an unbounded whole-ledger subscription.
// Requires the stock_movements `.indexOn:["ts"]` rule (server-side sort); without
// it Firebase falls back to reading the entire node and sorting client-side.
function useClothingSoldMovements(fromSaDate) {
  const authReady = useAuthReady();
  const [movements, setMovements] = useState([]);
  // Clamp the window start to [today-MAX, today-BACKLOG_DAYS]: never reach past
  // the hard cap, and never read LESS than the default window (daily tabs + the
  // default backlog always need it). Open-ended to now covers today's sales.
  const maxBack = getSAPastDateString(CLOTHING_SOLD_MAX_RANGE_DAYS);
  const dflt    = getSAPastDateString(CLOTHING_SOLD_BACKLOG_DAYS);
  let start = fromSaDate || dflt;
  if (start < maxBack) start = maxBack;   // cap: never before today-90
  if (start > dflt)    start = dflt;      // floor: always cover the default window
  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /stock_movements is 31.8 MB and 90,922 rows. The local copy answers the
  // same ts range through an IndexedDB index on the same field, so the window
  // is identical — and the walk stays an indexed one rather than becoming a
  // scan of every row, which would only move the cost onto the device.
  // useMirrorLeg for the same reason as useInsightsLogRecentDays above: a
  // range reader must not rebuild 90,922 rows to find out the leg moved.
  const { serving: mvServing, version: mvVersion } = useMirrorLeg("movements", authReady);
  const liveMv = !mvServing;

  const shapeMovements = useCallback((data) => {
    const arr = [];
    Object.entries(data || {}).forEach(([mvId, m]) => {
      if (m && typeof m === "object") arr.push({ mvId, ...m });
    });
    return arr;
  }, []);

  useEffect(() => {
    if (liveMv) return undefined;
    let cancelled = false;
    (async () => {
      const { getMirrorDbHandle } = await import("./offline/mirrorDbHandle");
      const { readMovementsFromTs } = await import("./offline/localReads");
      try {
        const data = await readMovementsFromTs(await getMirrorDbHandle(), saStartIso(start));
        if (!cancelled) setMovements(shapeMovements(data));
      } catch (err) {
        console.warn("offline mirror: local /stock_movements range failed:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [liveMv, mvVersion, start, shapeMovements]);

  useEffect(() => {
    if (!authReady || !liveMv) return undefined;
    const startIso = saStartIso(start);
    const q = query(ref(database, "stock_movements"), orderByChild("ts"), startAt(startIso));
    const unsub = onValue(q, snap => {
      setMovements(shapeMovements(snap.val()));
    }, err => console.warn("stock_movements read error:", err));
    return () => unsub();
  }, [authReady, start, liveMv, shapeMovements]);
  return movements;
}

// Compact relative-time label for a card ("just now", "3h ago", "2d ago").
function relativeTimeFromIso(iso) {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const mins = Math.floor((serverNowMs() - then) / 60000);
  if (mins < 1)  return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
/*@lifted core15: useRestockLogRaw, EMPTY_RESTOCK_ROWS (engine/core.jsx)*/

// computeRestockCounts (today's-sales group builder) lives in utils/insights.js
// beside restockCountsFromLog — the two feeds meet at the same
// restock_requests/{date}/{key}/{size} cells, so their sourceGroupKey MUST stay
// identical, and co-location is what enforces that. Groups are keyed by
// productId (name only for pid-less legacy rows): identically-named twin
// products get separate cards, separate response cells and separate movement
// ids. (computeCollectedCounts, the retired order-driven builder this file used
// before Source went sale-driven on 2026-07-30, is deleted rather than left
// dangling — it still carried the name-merge collision bug, and the 07-30
// redesign's own precedent is to delete retired paths so nobody re-wires them.)

// Returns the SA-timezone YYYY-MM-DD date the warehouse marked the order READY.
// Source uses this so its "Today's Request" matches Net Sales exactly:
// both count items that hit READY on a specific day.
// STRICT: returns null if readyAt is missing. NO FALLBACK to collectedAt/updatedAt
// because that lets in orders edited today for unrelated reasons. Legacy orders
// without readyAt simply won't appear in today's Source — which is correct,
// since we can't prove they were marked Ready today.
function orderReadyDate(order) {
  if (!order.readyAt) return null;
  return new Date(new Date(order.readyAt).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
/*@lifted core16: tsMs (engine/core.jsx)*/

function orderSaleDate(order) {
  const r = order.readyAt     ? new Date(order.readyAt).getTime()     : null;
  const c = order.collectedAt ? new Date(order.collectedAt).getTime() : null;
  const ts = (r && c) ? Math.min(r, c) : (r || c);
  if (!ts) return null;
  return new Date(ts + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// (orderOOSDate removed — its only callers were the live-orders "today" OOS
// branches in the Overview card + OOS Tracker, now replaced by oosEventsForPeriod
// which counts from insights_log. orderSaleDate above stays — Net Sales uses it.)

// Set of orderNumbers returned on a specific SA day. Used by Source to net
// out returns from its restock pull list, mirroring the same-period
// returnedNums Set the Insights Net Sales card builds inline.
function returnedOrderIdsOnSADate(returnsLog, saDate) {
  const set = new Set();
  (returnsLog || []).forEach(r => {
    if (!r.orderNumber || !r.timestamp) return;
    const d = new Date(new Date(r.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (d === saDate) set.add(r.orderNumber);
  });
  return set;
}

// Composite "this exact order was SUCCESSFULLY returned" lookup —
// `${SA-date}::${orderNumber}`. orderNumber is DAILY-SCOPED (it resets each day),
// so a bare all-time set of returned numbers wrongly flags today's freshly-SOLD
// #001 as returned just because some PAST day's #001 was returned. Keying by the
// return's own SA-date (same basis as returnedOrderIdsOnSADate above) and matching
// on the order side via orderSaleDate(o) confines each match to a single day.
// Only rows that actually LEDGERED (ledgered === true — a reversed transfer, an
// idempotent re-tap, or a clothing/accessory "stays at shop" that needs no move)
// mark the card green. A failed reverse (write error) or an unresolved footwear
// return stays actionable so it can be RETRIED — otherwise a silent failure would
// read as "Returned" and could never be re-run (the original PE-negative bug).
function returnedCompositeKeySet(returnsLog) {
  const set = new Set();
  (returnsLog || []).forEach(r => {
    if (!r.orderNumber || !r.timestamp) return;
    if (r.ledgered !== true) return;   // failures / unledgered stay actionable
    const d = new Date(new Date(r.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    set.add(`${d}::${r.orderNumber}`);
  });
  return set;
}

// Reads the entire restock_log across ALL dates.
// Returns { "YYYY-MM-DD": { pushKey: entry, ... }, ... }
function useRestockLogAll() {
  const authReady = useAuthReady();
  const [log, setLog] = useState({});
  // /restock_log is 8.0 MB read whole.
  const mirrored = useMirroredPath("restock_log", authReady);
  const live = mirrored.verdict === "fallback";
  useEffect(() => {
    if (live || !mirrored.settled) return;
    setLog(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value]);
  useEffect(() => {
    if (!authReady || !live) return undefined;
    const unsub = onValue(ref(database, "restock_log"), snap => {
      setLog(snap.val() || {});
    });
    return () => unsub();
  }, [authReady, live]);
  return log;
}

// ─── RETURNS LOG ─────────────────────────────────────────────────────────────
function logReturn(entry) {
  push(ref(database, "returns_log"), entry)
    .catch(err => console.warn("logReturn failed:", err));
}
/*@lifted core17: useReturnsLog, phoneToKey, setCustomerOptIn, useCustomersDb, useCustomerIndex, matchCustomers (engine/core.jsx)*/

// Floating dropdown rendered absolutely under an input. `onPick` receives
// the chosen customer; `onAddNew` is the manual-entry escape hatch.
export function CustomerSuggestionDropdown({ query, mode, customers, onPick, onAddNew, phone = "" }) {
  // S97: a name box beside a filled phone box suggests nothing (shared rule).
  if (mode === "name" && !nameSuggestionsAllowed(phone)) return null;
  const matches = matchCustomers(customers, query, mode);
  if (!query || query.trim().length === 0) return null;
  return (
    <div style={{
      position:"absolute", left:0, right:0, top:"calc(100% + 4px)",
      background:"#11162A", border:"1px solid rgba(60,110,255,.25)",
      borderRadius:12, boxShadow:"0 6px 24px rgba(0,0,0,.45)",
      zIndex:1100, overflow:"hidden",
    }}>
      {matches.map((c, i) => (
        <div key={c.phone}
             onMouseDown={(e) => { e.preventDefault(); onPick(c); }}
             style={{
               padding:"10px 14px", cursor:"pointer",
               borderBottom:"1px solid rgba(255,255,255,.05)",
               background: "transparent",
             }}>
          <div style={{ fontSize:14, fontWeight:500, color:"#fff" }}>{c.name}</div>
          <div style={{ fontSize:12, color:"rgba(255,255,255,.5)", marginTop:2 }}>
            {c.phone} · {c.orderCount} past order{c.orderCount === 1 ? "" : "s"}
          </div>
        </div>
      ))}
      <div onMouseDown={(e) => { e.preventDefault(); onAddNew(); }}
           style={{
             padding:"10px 14px", cursor:"pointer",
             fontSize:13, color:"#4A7FFF", fontWeight:500,
             background: matches.length > 0 ? "rgba(60,110,255,.04)" : "transparent",
           }}>
        + Add new customer "{query.trim()}"
      </div>
    </div>
  );
}
/*@lifted core18: useBroadcastHistory, saveBroadcast, useGroupBroadcastHistory (engine/core.jsx)*/

// ─── SERVER TIME BINDING ──────────────────────────────────────────────────────
// The ONE place /.info/serverTimeOffset is read. Everything that writes a
// timestamp goes through src/utils/serverTime.js, which this feeds — see the
// rationale there. Bound at module load (the firebase handle is live from
// import) so the offset is settled before the first order of the day; until it
// lands the offset is 0, i.e. the old device-clock behaviour, never a blocked
// sale. `database` is imported above, so this cannot run before init.
onValue(ref(database, ".info/serverTimeOffset"), (snap) => setServerTimeOffsetMs(snap.val()));
/*@lifted core19: HUB2_DISPATCH_HOLD_MS, HELD_DISPATCH_HUBS, holdHub2Ready (engine/core.jsx)*/

// ─── CUSTOMERS VIEW ───────────────────────────────────────────────────────────
const CUSTOMERS_SESSION_KEY = "customersAuth";

function CustomersView({ onExit }) {/*@lifted useCustomersEngine (engine/customers.jsx)*/
  const {
    tab, setTab, broadcasts, isWide, period, setPeriod, drill, setDrill, customerList, optedInList, broadcastMsg, setBroadcastMsg, sending, sendResult,
    sendBroadcast, search, setSearch, displayList, fmt, handleExit, stats, DOW, drillDetail,
  } = useCustomersEngine({ onExit });/*@back*/

  const content = (
    <>
        {/* ── TAB 0: INSIGHTS ── */}
        {tab === "insights" && (
          <CustomerInsights stats={stats} period={period} setPeriod={setPeriod} isWide={isWide} DOW={DOW} onDrill={setDrill} fmt={fmt} />
        )}

        {/* ── TAB 1: CUSTOMER LIST ── */}
        {tab === "list" && (
          <div>
            <input placeholder="Search by name or phone…" value={search} onChange={e => setSearch(e.target.value)}
              style={{ ...inputStyle, marginBottom:"1.25rem" }} />
            {displayList.length === 0 ? (
              <div style={{ textAlign:"center", color:"#444", padding:"4rem", fontSize:"0.9rem" }}>
                {customerList.length === 0 ? "No customers yet — orders will appear here." : "No customers match your search."}
              </div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:"0.75rem" }}>
                {displayList.map((c, i) => (
                  <div key={i} style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.1rem 1.25rem", display:"flex", alignItems:"center", gap:"1rem" }}>
                    <div style={{ width:40, height:40, borderRadius:"50%", background:"rgba(60,110,255,.1)", border:BORDER, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"1.1rem", color:BLUE_L, flexShrink:0 }}>
                      {(c.name || "?")[0].toUpperCase()}
                    </div>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontWeight:"700", color:"#fff", fontSize:"0.95rem" }}>{c.name}</div>
                      <div style={{ color:"#555", fontSize:"0.78rem" }}>{c.phone || "No phone"}</div>
                      <div style={{ color:"#444", fontSize:"0.72rem", marginTop:"0.2rem" }}>
                        {c.orderCount} order{c.orderCount !== 1 ? "s" : ""} · First: {fmt(c.firstOrderAt)} · Last: {fmt(c.lastOrderAt)}
                      </div>
                    </div>
                    {/* Opt-in toggle */}
                    <label style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"0.25rem", cursor:"pointer", flexShrink:0 }}>
                      <div style={{
                        width:44, height:24, borderRadius:"999px", position:"relative", cursor:"pointer",
                        background: c.optedIn ? BLUE : "#333", transition:"background 0.2s",
                      }} onClick={() => setCustomerOptIn(c.phone, !c.optedIn)}>
                        <div style={{
                          width:18, height:18, borderRadius:"50%", background:"#fff",
                          position:"absolute", top:3, left: c.optedIn ? 23 : 3,
                          transition:"left 0.2s",
                        }} />
                      </div>
                      <span style={{ fontSize:"0.6rem", color: c.optedIn ? BLUE_L : "#444" }}>
                        {c.optedIn ? "Marketing on" : "No marketing"}
                      </span>
                    </label>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── TAB 2: BROADCAST ── */}
        {tab === "broadcast" && (
          <div>
            {/* Opted-in count */}
            <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.25rem 1.5rem", marginBottom:"1.5rem", display:"flex", alignItems:"center", gap:"1rem" }}>
              <div style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"3rem", color:BLUE, lineHeight:1, letterSpacing:"0.05em" }}>{optedInList.length}</div>
              <div>
                <div style={{ fontWeight:"700", color:"#fff" }}>Opted-in customers</div>
                <div style={{ color:"#555", fontSize:"0.8rem" }}>These customers will receive your broadcast</div>
              </div>
            </div>

            {/* Note about template */}
            <div style={{ background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.3)", borderRadius:RADIUS, padding:"0.85rem 1rem", marginBottom:"1.25rem", color:"#4A7FFF", fontSize:"0.8rem" }}>
              ⚠️ Broadcasts use WhatsApp template <strong>marathon_broadcast</strong> with your message as the first variable. Create this template in Meta Business Manager to enable sending.
            </div>

            {/* Message compose */}
            <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.25rem", marginBottom:"1rem" }}>
              <div style={{ color:"#888", fontSize:"0.8rem", marginBottom:"0.5rem" }}>Message</div>
              <textarea
                placeholder="Type your broadcast message here…"
                value={broadcastMsg} onChange={e => setBroadcastMsg(e.target.value)}
                rows={4}
                style={{ ...inputStyle, resize:"vertical", fontFamily:"inherit" }}
              />
              <button
                onClick={sendBroadcast}
                disabled={!broadcastMsg.trim() || !optedInList.length || sending}
                style={{
                  marginTop:"0.85rem", width:"100%", padding:"0.85rem",
                  ...(broadcastMsg.trim() && optedInList.length && !sending ? bGreen : bGray),
                  fontSize:"1rem",
                }}>
                {sending ? "Sending…" : `Send to ${optedInList.length} customer${optedInList.length !== 1 ? "s" : ""} →`}
              </button>
              {sendResult && <div style={{ marginTop:"0.65rem", color:"#4ADE80", fontSize:"0.85rem", textAlign:"center" }}>{sendResult}</div>}
            </div>

            {/* Broadcast history */}
            <div style={{ fontWeight:"700", color:"#fff", marginBottom:"0.75rem" }}>Broadcast History</div>
            {broadcasts.length === 0 ? (
              <div style={{ color:"#444", textAlign:"center", padding:"2rem", fontSize:"0.85rem" }}>No broadcasts sent yet</div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:"0.65rem" }}>
                {broadcasts.map((b, i) => (
                  <div key={i} style={{ background:CARD, border:BORDER, borderRadius:"12px", padding:"1rem 1.25rem" }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"0.4rem" }}>
                      <span style={{ color:"#888", fontSize:"0.75rem" }}>
                        {new Date(b.sentAt).toLocaleString([], { day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" })}
                      </span>
                      <span style={{ background:"rgba(60,110,255,.12)", color:BLUE_L, border:BORDER, borderRadius:"999px", padding:"1px 8px", fontSize:"0.72rem", fontWeight:"600" }}>
                        {b.recipientCount} sent
                      </span>
                    </div>
                    <div style={{ color:"#ccc", fontSize:"0.87rem" }}>{b.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
    </>
  );

  // ── FULL-SCREEN DESKTOP WORKSPACE (>=1024px) — nav rail + wide main pane ──
  if (isWide) {
    const NAV = [["insights", "Insights"], ["list", "Customer List"], ["broadcast", "Broadcast"]];
    const NAV_ICON = {
      insights: <><rect x="3" y="12" width="4" height="9" rx="1" /><rect x="10" y="6" width="4" height="15" rx="1" /><rect x="17" y="9" width="4" height="12" rx="1" /></>,
      list:     <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /></>,
      broadcast:<><path d="M3 11l18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>,
    };
    const navItem = ([key, label]) => {
      const on = tab === key;
      return (
        <button key={key} onClick={() => setTab(key)}
          style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", textAlign: "left", cursor: "pointer", fontFamily: FONT, fontSize: 13, fontWeight: 600, borderRadius: 10, padding: "9px 11px",
                   background: on ? "rgba(74,127,255,.13)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition: "background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, opacity: .9 }}>{NAV_ICON[key]}</svg>
          <span style={{ flex: 1 }}>{label}</span>
        </button>
      );
    };
    return (
      <div style={{ height: "100vh", maxHeight: "100dvh", background: "#000", color: "#f3f6ff", fontFamily: FONT, display: "grid", gridTemplateColumns: "240px minmax(0,1fr)", overflow: "hidden" }}>
        <aside style={{ background: "rgba(255,255,255,.015)", borderRight: "1px solid rgba(255,255,255,.08)", padding: "22px 13px 16px", display: "flex", flexDirection: "column", gap: 3, overflow: "auto" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "0 9px 10px" }}>
            <span style={{ fontSize: 19, fontWeight: 800, fontStyle: "italic", letterSpacing: "-0.6px" }}>marathon</span>
            <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 5, color: "#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={handleExit} style={{ display: "flex", alignItems: "center", gap: 8, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)", color: "rgba(233,238,255,.6)", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: FONT, marginBottom: 8 }}>&larr; Exit</button>
          <div style={{ fontSize: 9, letterSpacing: ".2em", textTransform: "uppercase", color: "rgba(233,238,255,.3)", padding: "6px 9px", fontWeight: 700 }}>Customers</div>
          {NAV.map(navItem)}
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ flex: 1, background: "rgba(255,255,255,.022)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 11, padding: "9px 10px" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#9DBCFF", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{customerList.length}</div>
              <div style={{ fontSize: 9.5, color: "rgba(233,238,255,.45)", marginTop: 3, letterSpacing: ".04em", textTransform: "uppercase", fontWeight: 600 }}>Total</div>
            </div>
            <div style={{ flex: 1, background: "rgba(255,255,255,.022)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 11, padding: "9px 10px" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#4ADE80", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{optedInList.length}</div>
              <div style={{ fontSize: 9.5, color: "rgba(233,238,255,.45)", marginTop: 3, letterSpacing: ".04em", textTransform: "uppercase", fontWeight: 600 }}>Opt-in</div>
            </div>
          </div>
        </aside>
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ padding: "20px 32px 16px", borderBottom: "1px solid rgba(255,255,255,.08)", background: "radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize: 23, fontWeight: 800, letterSpacing: "-0.4px" }}>{tab === "insights" ? "Customer Insights" : tab === "list" ? "Customer List" : "Broadcast"}</div>
            <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.55)", marginTop: 3 }}>{tab === "insights" ? "Who your customers are, how they behave, and who to keep." : tab === "list" ? "Every customer, searchable, with marketing opt-in." : "Message your opted-in customers on WhatsApp."}</div>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "22px 32px 56px" }}>
            <div style={{ maxWidth: 1400, margin: "0 auto" }}>
              {content}
            </div>
          </div>
        </div>
        {drill && <CustomerDrillModal drill={drill} detail={drillDetail} onClose={() => setDrill(null)} fmt={fmt} />}
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth: isWide ? 1120 : 430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding: isWide ? "34px 24px 10px" : "50px 14px 10px" }}>
        <div onClick={handleExit} style={{ color:"#4A7FFF", fontSize:13, fontWeight:500, cursor:"pointer" }}>← Exit</div>
        <div style={{ display:"flex", alignItems:"center", gap:5 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
          <div style={{ fontSize:13, fontWeight:600, color:"#fff" }}>CUSTOMERS</div>
        </div>
        <div style={{ fontSize:10, color:"rgba(255,255,255,.4)" }}>{customerList.length} · {optedInList.length} opt-in</div>
      </div>
      <div style={{ borderBottom:"1px solid rgba(60,110,255,.08)", padding: isWide ? "0 24px" : "0 1.5rem", display:"flex" }}>
        {[["insights","Insights"],["list","Customer List"],["broadcast","Broadcast"]].map(([k,l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ ...(tab===k ? ulTabOn : ulTabOff) }}>
            {l}
          </button>
        ))}
      </div>

      <div style={{ padding: isWide ? "1.5rem 24px" : "1.5rem" }}>

        {content}
      </div>
      {drill && <CustomerDrillModal drill={drill} detail={drillDetail} onClose={() => setDrill(null)} fmt={fmt} />}
    </div>
  );
}

// ─── CUSTOMER INSIGHTS ────────────────────────────────────────────────────────
function CustomerInsights({ stats, period, setPeriod, isWide, DOW, onDrill, fmt }) {
  const card = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 16, boxShadow: "0 16px 40px -30px rgba(0,0,0,.85)" };
  const kpi = (value, label, sub, color) => (
    <div style={{ ...card, padding: "16px 18px" }}>
      <div style={{ fontSize: 30, fontWeight: 800, color: color || "#9DBCFF", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff", marginTop: 8 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: "rgba(233,238,255,.45)", marginTop: 2 }}>{sub}</div>}
    </div>
  );
  const rankRow = (i, name, sub, value, onClick) => (
    <button key={i + name} onClick={onClick} disabled={!onClick}
      style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", textAlign: "left", padding: "10px 14px", background: "transparent", border: "none", borderTop: i > 0 ? "1px solid rgba(255,255,255,.05)" : "none", cursor: onClick ? "pointer" : "default", fontFamily: FONT }}>
      <span style={{ width: 18, fontSize: 12, fontWeight: 800, color: i < 3 ? "#9DBCFF" : "rgba(233,238,255,.3)", textAlign: "right", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{i + 1}</span>
      <div style={{ width: 30, height: 30, borderRadius: "50%", background: "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.25)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, color: "#9DBCFF", flexShrink: 0 }}>{(name || "?")[0].toUpperCase()}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
        {sub && <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>}
      </div>
      <div style={{ fontSize: 14, fontWeight: 800, color: "#fff", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{value}</div>
      {onClick && <span style={{ color: "rgba(233,238,255,.3)", flexShrink: 0, fontSize: 15 }}>›</span>}
    </button>
  );
  const board = (title, subtitle, items, render) => (
    <div style={{ ...card, overflow: "hidden" }}>
      <div style={{ padding: "14px 16px 11px", borderBottom: "1px solid rgba(255,255,255,.06)" }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: "#fff" }}>{title}</div>
        {subtitle && <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", marginTop: 2 }}>{subtitle}</div>}
      </div>
      <div>
        {items.length === 0 ? <div style={{ padding: 22, textAlign: "center", color: "rgba(233,238,255,.35)", fontSize: 12.5 }}>Nothing yet in this window.</div> : items.map((it, i) => render(it, i))}
      </div>
    </div>
  );

  const repeatPct = stats.total ? Math.round(stats.repeat.length / stats.total * 100) : 0;
  const recentActive = stats.recentActive;

  // Area chart for the new-customer trend.
  const TrendChart = ({ data }) => {
    const max = Math.max(...data.map(d => d.value), 1);
    const W = 720, H = 150, pad = 8;
    const x = i => data.length > 1 ? (i / (data.length - 1)) * (W - pad * 2) + pad : W / 2;
    const y = v => H - 10 - (v / max) * (H - 26);
    const pts = data.map((d, i) => [x(i), y(d.value)]);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const area = `${line} L${x(data.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z`;
    return (
      <div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={150} style={{ display: "block" }}>
          <defs><linearGradient id="ctGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4A7FFF" stopOpacity=".38" /><stop offset="1" stopColor="#4A7FFF" stopOpacity="0" /></linearGradient></defs>
          <path d={area} fill="url(#ctGrad)" />
          <path d={line} fill="none" stroke="#6A9FFF" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={2.6} fill="#9DBCFF" />)}
        </svg>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
          {data.map((d, i) => <div key={i} style={{ flex: 1, textAlign: "center", fontSize: 9.5, color: "rgba(233,238,255,.4)", overflow: "hidden" }}>{data.length <= 12 || i % 3 === 0 ? d.label : ""}</div>)}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Period toggle */}
      <div style={{ display: "inline-flex", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12, padding: 3, alignSelf: "flex-start" }}>
        {[["all", "All time"], ["month", "This month"]].map(([k, l]) => {
          const on = period === k;
          return <button key={k} onClick={() => setPeriod(k)} style={{ padding: "7px 16px", borderRadius: 10, border: "none", cursor: "pointer", fontSize: 12.5, fontWeight: 700, fontFamily: FONT, background: on ? "rgba(74,127,255,.22)" : "transparent", color: on ? "#cfe0ff" : "rgba(233,238,255,.5)" }}>{l}</button>;
        })}
      </div>

      {/* KPIs */}
      <div style={{ display: "grid", gridTemplateColumns: isWide ? "repeat(4,1fr)" : "repeat(2,1fr)", gap: 12 }}>
        {kpi(stats.total, "Total customers", "all time")}
        {kpi(stats.newInPeriod.length, period === "month" ? "New this month" : "New (all-time)", period === "month" ? "joined this month" : "distinct customers")}
        {kpi(stats.avgNewPerDay.toFixed(1), "New / day", period === "month" ? "avg this month" : "avg all-time", "#4ADE80")}
        {kpi(`${repeatPct}%`, "Repeat rate", `${stats.repeat.length} with 2+ orders`, "#FBBF24")}
      </div>

      {/* New-customer trend + weekday, side by side on desktop */}
      <div style={{ display: "grid", gridTemplateColumns: isWide ? "1.55fr 1fr" : "1fr", gap: 16 }}>
      <div style={{ ...card, padding: "16px 18px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#fff" }}>New customers over time</div>
          <div style={{ fontSize: 12, color: "rgba(233,238,255,.5)" }}>{period === "month" ? "this month, by day" : "last 12 months"}</div>
        </div>
        <TrendChart data={stats.trend} />
      </div>

      {/* Busiest weekday */}
      <div style={{ ...card, padding: "16px 18px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#fff" }}>By weekday</div>
          <div style={{ fontSize: 12, color: "rgba(233,238,255,.5)" }}>Busiest: <b style={{ color: "#9DBCFF" }}>{stats.newInPeriod.length ? DOW[stats.peakDow] : "—"}</b></div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 128 }}>
          {stats.dow.map((v, d) => {
            const peak = d === stats.peakDow && v > 0;
            const h = v === 0 ? 0 : Math.max(6, v / stats.dowMax * 100);
            return (
              <div key={d} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: peak ? "#9DBCFF" : "rgba(233,238,255,.5)", marginBottom: 4 }}>{v || ""}</div>
                <div style={{ width: "100%", height: `${h}%`, borderRadius: "6px 6px 0 0", background: peak ? "linear-gradient(180deg,#6A9FFF,#4A7FFF)" : "linear-gradient(180deg,rgba(74,127,255,.5),rgba(74,127,255,.14))", boxShadow: peak ? "0 0 14px rgba(74,127,255,.5)" : "none" }} />
                <div style={{ fontSize: 10.5, color: peak ? "#9DBCFF" : "rgba(233,238,255,.4)", marginTop: 6, fontWeight: peak ? 700 : 500 }}>{DOW[d]}</div>
              </div>
            );
          })}
        </div>
      </div>
      </div>

      {/* Leaderboards */}
      <div style={{ display: "grid", gridTemplateColumns: isWide ? "1fr 1fr" : "1fr", gap: 16 }}>
        {board("Most orders", "Top customers — tap to dig in", stats.mostOrders, (c, i) => rankRow(i, c.name, c.phone || "no phone", c[stats.orderKey], () => onDrill(c)))}
        {board("Most returns", "Returns per customer — tap to dig in", stats.mostReturns, (c, i) => rankRow(i, c.name, `${c.all} order${c.all !== 1 ? "s" : ""} · ${Math.round(c.returns / Math.max(1, c.all) * 100)}% returned`, c.returns, () => onDrill(c)))}
        {board("Newest customers", period === "month" ? "Joined this month" : "Most recent first order", stats.newest, (c, i) => rankRow(i, c.name, fmt(c.first), `${c.all}×`, () => onDrill(c)))}
        {board("Recently active", "Last order first", recentActive, (c, i) => rankRow(i, c.name, fmt(c.last), `${c.all}×`, () => onDrill(c)))}
      </div>
    </div>
  );
}

// Drill-in sheet for a single customer — their orders + returns.
function CustomerDrillModal({ drill, detail, onClose, fmt }) {/*@lifted useCustomerDrillEngine (engine/customerDrill.jsx)*/
  const {
    orders, rets,
  } = useCustomerDrillEngine({ drill, detail, onClose, fmt });/*@back*/
  const chip = (label, value) => (
    <div style={{ flex: 1, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 12, padding: "10px 12px", minWidth: 0 }}>
      <div style={{ fontSize: 18, fontWeight: 800, color: "#fff", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: 10.5, color: "rgba(233,238,255,.45)", marginTop: 4, textTransform: "uppercase", letterSpacing: ".04em", fontWeight: 600 }}>{label}</div>
    </div>
  );
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,.62)", backdropFilter: "blur(5px)", WebkitBackdropFilter: "blur(5px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "84vh", overflow: "auto", background: "#0b0f18", border: "1px solid rgba(255,255,255,.12)", borderRadius: 20, boxShadow: "0 40px 100px -30px rgba(0,0,0,.9)", fontFamily: FONT }}>
        <div style={{ display: "flex", alignItems: "center", gap: 13, padding: "18px 18px 14px", borderBottom: "1px solid rgba(255,255,255,.07)", position: "sticky", top: 0, background: "#0b0f18", zIndex: 1 }}>
          <div style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(74,127,255,.14)", border: "1px solid rgba(74,127,255,.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#9DBCFF", flexShrink: 0 }}>{(drill.name || "?")[0].toUpperCase()}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{drill.name || "Unknown"}</div>
            <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.5)" }}>{drill.phone || "No phone on file"}</div>
          </div>
          <button onClick={onClose} style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.12)", color: "rgba(233,238,255,.7)", borderRadius: 9, width: 30, height: 30, cursor: "pointer", fontSize: 16, lineHeight: 1, fontFamily: FONT }}>×</button>
        </div>
        <div style={{ padding: 16 }}>
          <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
            {chip("Orders", orders.length)}
            {chip("Returns", rets.length)}
            {chip("First", orders.length ? fmt(orders[orders.length - 1].timestamp) : "—")}
            {chip("Last", orders.length ? fmt(orders[0].timestamp) : "—")}
          </div>
          <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", margin: "4px 0 8px" }}>Orders</div>
          {orders.length === 0 ? <div style={{ color: "rgba(233,238,255,.35)", fontSize: 12.5, padding: "8px 0" }}>No orders on record.</div> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {orders.slice(0, 40).map((o, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.07)", borderRadius: 11, padding: "9px 12px" }}>
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: "#9DBCFF", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>#{o.orderNumber || "—"}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.productName}{o.size ? ` · Sz ${o.size}` : ""}</div>
                  </div>
                  <span style={{ fontSize: 11, color: "rgba(233,238,255,.4)", flexShrink: 0 }}>{new Date(o.timestamp).toLocaleDateString([], { day: "numeric", month: "short" })}</span>
                </div>
              ))}
            </div>
          )}
          {rets.length > 0 && (
            <>
              <div style={{ fontSize: 11, color: "rgba(248,113,113,.7)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", margin: "16px 0 8px" }}>Returns</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {rets.slice(0, 20).map((r, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(248,113,113,.07)", border: "1px solid rgba(248,113,113,.2)", borderRadius: 11, padding: "9px 12px" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 800, color: "#F87171", flexShrink: 0 }}>#{r.orderNumber || "—"}</span>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.productName}{r.size ? ` · Sz ${r.size}` : ""}</div>
                    <span style={{ fontSize: 11, color: "rgba(233,238,255,.4)", flexShrink: 0 }}>{r.timestamp ? new Date(r.timestamp).toLocaleDateString([], { day: "numeric", month: "short" }) : ""}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
/*@lifted core20: RoleIcons (engine/core.jsx)*/

// Section header svg icons
const GroupIcons = {
  Operations: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{filter:"drop-shadow(0 0 4px rgba(60,110,255,.6))"}}>
      <rect x="2" y="3" width="9" height="9" rx="1"/><rect x="13" y="3" width="9" height="9" rx="1"/><rect x="2" y="13" width="9" height="9" rx="1"/><rect x="13" y="13" width="9" height="9" rx="1"/>
    </svg>
  ),
  "Insights & Display": (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{filter:"drop-shadow(0 0 4px rgba(60,110,255,.6))"}}>
      <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
    </svg>
  ),
  Administration: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{filter:"drop-shadow(0 0 4px rgba(60,110,255,.6))"}}>
      <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
    </svg>
  ),
};

function RoleCard({ icon, name, desc, badge, onClick, last }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: hover ? "rgba(255,255,255,.055)" : "rgba(4,5,10,1)",
        padding:"12px 13px",
        display:"flex",
        alignItems:"center",
        gap:"11px",
        cursor:"pointer",
        transition:"all .15s",
        borderBottom: last ? "none" : "1px solid rgba(255,255,255,.04)",
      }}>
      <div style={{ width:52, height:52, borderRadius:14, background:"rgba(8,12,30,.98)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
        {icon}
      </div>
      <div style={{ flex:1 }}>
        <div style={{ fontSize:15, fontWeight:500, color:"rgba(255,255,255,.9)" }}>{name}</div>
        <div style={{ fontSize:11, color:"rgba(255,255,255,.3)", marginTop:1 }}>{desc}</div>
      </div>
      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
        {badge != null && badge !== 0 && (
          <div style={{
            minWidth:28, height:28, padding:"0 8px", boxSizing:"border-box", borderRadius:999,
            display:"flex", alignItems:"center", justifyContent:"center",
            fontSize:11, fontWeight:600, fontVariantNumeric:"tabular-nums",
            background:"rgba(60,110,255,.18)", color:"#6A9FFF",
            boxShadow:"0 0 8px rgba(60,110,255,.3),inset 0 0 6px rgba(60,110,255,.15)",
          }}>{badge}</div>
        )}
        <span style={{ color:"rgba(255,255,255,.18)", fontSize:14 }}>›</span>
      </div>
    </div>
  );
}

function GroupSection({ label, children }) {
  return (
    <div style={{ marginBottom:22 }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, padding:"0 2px 8px" }}>
        {GroupIcons[label]}
        <span style={{ fontSize:12, fontWeight:800, color:"#4A7FFF", letterSpacing:"2px", textTransform:"uppercase" }}>{label}</span>
        <div style={{ flex:1, height:1, background:"linear-gradient(90deg,rgba(60,110,255,.3),transparent)", marginLeft:4 }}/>
      </div>
      <div style={{ background:"rgba(6,9,20,1)", border:"1px solid rgba(60,110,255,.18)", borderRadius:16, overflow:"hidden", boxShadow:"0 0 24px rgba(60,110,255,.07),0 2px 12px rgba(0,0,0,.4)" }}>
        {children}
      </div>
    </div>
  );
}

// Desktop home tiles (bento) — the featured HeroTile spends the one moment of
// colour; HomeTile is the standard workspace tile; MiniTile the dense secondary
// row. Mobile keeps the hero image + RoleCard list.
function HeroTile({ icon, name, desc, badge, onClick }) {
  return (
    <button className="hm-tile hm-hero" onClick={onClick}>
      <span className="hm-ic">{icon}</span>
      {badge > 0 && <span className="hm-bd">{badge} today</span>}
      <span>
        <span className="hm-nm">{name}</span>
        <span className="hm-ds">{desc}</span>
        <span className="hm-cta">Open workspace →</span>
      </span>
    </button>
  );
}
function HomeTile({ icon, name, desc, badge, onClick }) {
  return (
    <button className="hm-tile" onClick={onClick}>
      <span className="hm-ic">{icon}</span>
      {badge > 0 && <span className="hm-bd">{badge}</span>}
      <span className="hm-nm">{name}</span>
      <span className="hm-ds">{desc}</span>
      <span className="hm-ar">→</span>
    </button>
  );
}
function MiniTile({ icon, name, desc, badge, onClick }) {
  return (
    <button className="hm-mini" onClick={onClick}>
      <span className="hm-mic">{icon}</span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="hm-mnm">{name}</span>
        <span className="hm-mds">{desc}</span>
      </span>
      {badge > 0 && (
        <span style={{ flexShrink:0, fontSize:12, fontWeight:800, color:"#9DBCFF", background:"rgba(74,127,255,.2)", borderRadius:999, padding:"2px 10px", fontVariantNumeric:"tabular-nums" }}>{badge}</span>
      )}
    </button>
  );
}

function RoleSelector({ onSelect, orders, returnsLog, products, hasPermission, canAccessStock, isSuperAdmin, push, mute }) {/*@lifted useHomeEngine (engine/home.jsx)*/
  const {
    isDesktop, homePerm, homeSignOut, name, incoming, sourceBadge, assistantBadge, hubCountCard, stockHoldCard, displayRegCard, groups, anyCards,
  } = useHomeEngine({ onSelect, orders, returnsLog, products, hasPermission, canAccessStock, isSuperAdmin, push, mute });/*@back*/

  // ── DESKTOP HOME (≥1024px) — a live retail-ops dashboard: greeting, today's
  //    numbers, and a BENTO of workspaces (featured primary + weighted rest).
  //    Mobile keeps the hero image + RoleCard list. ──
  if (isDesktop) {
    const hr = new Date().getHours();
    const greet = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
    const dateStr = new Date().toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" });
    const ops = groups[0].cards;                                   // Operations
    const featured = ops.find(c => c.key === "assistant") || ops[0] || null;
    const opsRest = ops.filter(c => c !== featured);
    const others = groups.slice(1).filter(g => g.cards.length > 0); // Insights, Admin
    const stats = [
      { k: "Orders today", v: assistantBadge, role: ROLES.WAREHOUSE },
      { k: "In queue", v: incoming, role: ROLES.WAREHOUSE },
      { k: "To restock", v: sourceBadge, warn: sourceBadge > 0, role: ROLES.SOURCE },
      // "Returns" stat removed with the tile — it linked into the same module and
      // would have been the one remaining door to a screen with nothing to do.
    // A one-shop account (destShop) without Source doesn't see "To restock":
    // it counts /restock_log across EVERY shop (owner, 2026-10-17: a PE
    // assistant sees nothing of Trophy). The order figures are already theirs
    // alone — they come off the destShop-scoped order feed.
    ].filter((s) => !(s.role === ROLES.SOURCE && homePerm?.destShop && !hasPermission(ROLE_TO_PERMISSION[ROLES.SOURCE])));
    return (
      <div style={{ minHeight:"100vh", background:"#000", color:"#f3f6ff", fontFamily:FONT, position:"relative" }}>
        <div style={{ position:"absolute", inset:0, pointerEvents:"none", background:"radial-gradient(1200px 560px at 84% -12%, rgba(60,110,255,.12), transparent 58%), radial-gradient(900px 520px at 4% 0%, rgba(127,90,240,.09), transparent 52%)" }} />
        <style>{`
          @keyframes hmRise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
          .hm-r{opacity:0;animation:hmRise .55s cubic-bezier(.2,.7,.2,1) forwards}
          .hm-stat{position:relative;width:100%;text-align:left;font-family:inherit;color:#f3f6ff;background:rgba(255,255,255,.022);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:14px 15px}
          .hm-stat.clk{cursor:pointer;transition:transform .18s cubic-bezier(.2,.7,.2,1),border-color .18s,box-shadow .18s}
          .hm-stat.clk:hover,.hm-stat.clk:focus-visible{transform:translateY(-3px);border-color:rgba(74,127,255,.5);box-shadow:0 14px 30px -20px rgba(60,110,255,.55);outline:none}
          .hm-sgo{position:absolute;top:13px;right:14px;color:#4A7FFF;font-size:13px;opacity:0;transform:translateX(-3px);transition:.18s}
          .hm-stat.clk:hover .hm-sgo,.hm-stat.clk:focus-visible .hm-sgo{opacity:1;transform:none}
          .hm-tile{position:relative;display:flex;flex-direction:column;justify-content:flex-end;gap:5px;width:100%;text-align:left;cursor:pointer;font-family:inherit;color:#f3f6ff;
            background:linear-gradient(180deg,rgba(255,255,255,.02),transparent 60%),rgba(255,255,255,.022);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:16px;overflow:hidden;
            transition:transform .22s cubic-bezier(.2,.7,.2,1),border-color .22s,box-shadow .22s}
          .hm-tile:hover,.hm-tile:focus-visible{transform:translateY(-5px);border-color:rgba(74,127,255,.5);box-shadow:0 20px 46px -22px rgba(60,110,255,.6);outline:none}
          .hm-ic{position:absolute;top:15px;left:15px;width:40px;height:40px;border-radius:12px;display:grid;place-items:center;color:#9DBCFF;background:rgba(74,127,255,.12);border:1px solid rgba(74,127,255,.28)}
          .hm-ic svg{width:20px;height:20px}
          .hm-nm{font-size:15px;font-weight:750;letter-spacing:-.01em;color:#fff}
          .hm-ds{display:block;font-size:11.5px;color:rgba(233,238,255,.5)}
          .hm-bd{position:absolute;top:16px;right:15px;font-size:12px;font-weight:800;color:#9DBCFF;background:rgba(74,127,255,.2);border-radius:999px;padding:2px 10px;font-variant-numeric:tabular-nums}
          .hm-ar{position:absolute;bottom:15px;right:16px;color:#4A7FFF;font-size:15px;opacity:0;transform:translateX(-4px);transition:.2s}
          .hm-tile:hover .hm-ar,.hm-tile:focus-visible .hm-ar{opacity:1;transform:none}
          .hm-hero{grid-column:span 2;grid-row:span 2;justify-content:space-between;padding:22px;
            background:radial-gradient(120% 120% at 100% 0,rgba(127,90,240,.22),transparent 55%),linear-gradient(160deg,rgba(74,127,255,.14),rgba(10,12,22,.4));border-color:rgba(122,110,255,.4)}
          .hm-hero .hm-ic{position:static;width:52px;height:52px;border-radius:15px;background:linear-gradient(135deg,#6e7bff,#7f5af0);color:#fff;border:0;box-shadow:0 10px 26px -8px rgba(127,90,240,.7)}
          .hm-hero .hm-ic svg{width:26px;height:26px}
          .hm-hero .hm-nm{font-size:23px;font-weight:800;letter-spacing:-.02em}
          .hm-hero .hm-ds{font-size:13px;margin-top:2px}
          .hm-hero .hm-bd{top:22px;right:20px;background:rgba(255,255,255,.14);color:#fff}
          .hm-cta{display:inline-flex;align-items:center;margin-top:13px;font-size:12.5px;font-weight:800;color:#fff;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:8px 13px}
          .hm-mini{position:relative;display:flex;align-items:center;gap:12px;width:100%;text-align:left;cursor:pointer;font-family:inherit;color:#f3f6ff;
            background:rgba(255,255,255,.022);border:1px solid rgba(255,255,255,.08);border-radius:15px;padding:13px 14px;transition:transform .2s,border-color .2s,box-shadow .2s}
          .hm-mini:hover,.hm-mini:focus-visible{transform:translateY(-3px);border-color:rgba(74,127,255,.45);box-shadow:0 14px 32px -20px rgba(60,110,255,.55);outline:none}
          .hm-mic{width:38px;height:38px;flex:0 0 auto;border-radius:11px;display:grid;place-items:center;color:#9DBCFF;background:rgba(74,127,255,.1);border:1px solid rgba(74,127,255,.24)}
          .hm-mic svg{width:18px;height:18px}
          .hm-mnm{display:block;font-size:13.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
          .hm-mds{display:block;font-size:11px;color:rgba(233,238,255,.5);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
          @media(prefers-reduced-motion:reduce){.hm-r{animation:none;opacity:1}.hm-tile,.hm-mini,.hm-ar,.hm-stat{transition:none}}
        `}</style>
        <div style={{ position:"relative", maxWidth:1100, margin:"0 auto", padding:"28px 30px 72px" }}>
          {/* Top bar */}
          <div className="hm-r" style={{ display:"flex", alignItems:"center", gap:14, marginBottom:38, animationDelay:".02s" }}>
            <span style={{ fontSize:20, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:10, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
            <div style={{ flex:1 }} />
            <span style={{ fontSize:12.5, color:"rgba(233,238,255,.5)" }}>{dateStr}</span>
            {/* Identity pill only — Sign Out moved to the BOTTOM of this page
                (owner directive 2026-08-08): the top-right control was too easy
                to hit in passing, and one logout in one place is the rule now. */}
            <div style={{ display:"flex", alignItems:"center", gap:9, padding:"6px 12px 6px 6px", border:"1px solid rgba(255,255,255,.08)", borderRadius:999, background:"rgba(255,255,255,.022)" }}>
              <span style={{ width:26, height:26, borderRadius:"50%", background:"rgba(74,127,255,.2)", border:"1px solid rgba(74,127,255,.5)", color:"#9DBCFF", fontSize:11, fontWeight:800, display:"grid", placeItems:"center" }}>{(name[0] || "?").toUpperCase()}</span>
              <span style={{ fontSize:12, fontWeight:700 }}>{name}</span>
            </div>
          </div>

          {/* Greeting */}
          <div className="hm-r" style={{ animationDelay:".08s" }}>
            <div style={{ fontSize:"clamp(26px,3.4vw,38px)", fontWeight:800, letterSpacing:"-.02em", lineHeight:1.05, textWrap:"balance" }}>
              {greet}, <span style={{ background:"linear-gradient(90deg,#6e7bff,#8a6dff,#7f5af0)", WebkitBackgroundClip:"text", backgroundClip:"text", WebkitTextFillColor:"transparent" }}>{name}</span>.
            </div>
            <div style={{ fontSize:13.5, color:"rgba(233,238,255,.5)", marginTop:9 }}>Here's what's moving at Marathon today.</div>
          </div>

          {/* Today's numbers — each jumps to its queue when you have access. */}
          <div className="hm-r" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:12, margin:"22px 0 34px", animationDelay:".14s" }}>
            {stats.map(s => {
              const can = hasPermission(ROLE_TO_PERMISSION[s.role]);
              const El = can ? "button" : "div";
              return (
                <El key={s.k} className={"hm-stat" + (can ? " clk" : "")} onClick={can ? () => onSelect(s.role) : undefined}>
                  {can && <span className="hm-sgo">→</span>}
                  <div style={{ fontSize:10.5, letterSpacing:".14em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", fontWeight:700 }}>{s.k}</div>
                  <div style={{ fontSize:28, fontWeight:800, letterSpacing:"-.02em", fontVariantNumeric:"tabular-nums", marginTop:6, color: s.warn ? "#F5A623" : "#fff" }}>{s.v}</div>
                </El>
              );
            })}
          </div>

          {/* [S127-DUPLICATES] Display Registration is the top card on the home
              page (Junid, 19 Dec 2026). */}
          {displayRegCard && <div className="hm-r" style={{ maxWidth:430, marginBottom:26, animationDelay:".18s" }}>{displayRegCard}</div>}

          {!anyCards ? (
            <div style={{ textAlign:"center", color:"#555", padding:"4rem 1rem", fontSize:14 }}>
              No tools assigned to your account yet. Ask an admin to update your permissions.
            </div>
          ) : (
            <>
              <div className="hm-r" style={{ fontSize:11, letterSpacing:".22em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", fontWeight:700, margin:"0 2px 14px", animationDelay:".2s" }}>Workspaces</div>
              <div className="hm-r" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gridAutoRows:118, gridAutoFlow:"dense", gap:13, marginBottom:34, animationDelay:".24s" }}>
                {featured && <HeroTile icon={featured.icon} name={featured.name} desc={featured.desc} badge={featured.badge} onClick={featured.onClick} />}
                {opsRest.map(c => <HomeTile key={c.key} icon={c.icon} name={c.name} desc={c.desc} badge={c.badge} onClick={c.onClick} />)}
              </div>

              {others.map((g, gi) => (
                <div key={g.label} className="hm-r" style={{ animationDelay: `${.3 + gi * .06}s` }}>
                  <div style={{ fontSize:11, letterSpacing:".22em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", fontWeight:700, margin:"0 2px 14px" }}>{g.label}</div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(224px, 1fr))", gap:12, marginBottom:30 }}>
                    {g.cards.map(c => <MiniTile key={c.key} icon={c.icon} name={c.name} desc={c.desc} badge={c.badge} onClick={c.onClick} />)}
                  </div>
                </div>
              ))}
            </>
          )}
          {/* [S127-DUPLICATES] TEMPORARY — hub sneaker stock-take and Shipment
              Release now sit below the groups (Junid, 19 Dec 2026). Still
              outside the anyCards branch so an admin with no other tiles sees them. */}
          {hubCountCard && <div className="hm-r" style={{ maxWidth:430, marginTop:8, marginBottom:26, animationDelay:".4s" }}>{hubCountCard}</div>}
          {stockHoldCard && <div className="hm-r" style={{ maxWidth:430, marginBottom:26, animationDelay:".42s" }}>{stockHoldCard}</div>}
          <NotificationSettingsRow push={push} mute={mute} />
          <HomeSignOutRow name={name} onSignOut={homeSignOut} />
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden" }}>
      {/* MARATHON HERO */}
      <div style={{ position:"relative", height:260, overflow:"hidden" }}>
        <img src="/hero/marathon.jpg" alt="Marathon" style={{ position:"absolute", top:0, left:0, width:"100%", height:"100%", objectFit:"contain", objectPosition:"center", zIndex:0 }}/>
        <div style={{ position:"absolute", bottom:0, left:0, right:0, height:100, background:"linear-gradient(transparent,#000)", zIndex:1 }}/>
        {/* The bare signed-in name, under the Marathon logo — the one who-am-I
            signal now that the floating "Signed in:" pill is gone. Name only:
            no wrapper text, no pill chrome, no sign-out (that's the red row at
            the bottom of this page). */}
        <div style={{ position:"absolute", bottom:12, left:0, right:0, textAlign:"center", zIndex:2, color:"#f3f6ff", fontSize:15, fontWeight:700, letterSpacing:".01em", textShadow:"0 1px 8px rgba(0,0,0,.8)" }}>{name}</div>
        <div style={{ position:"absolute", top:0, left:0, right:0, display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 16px 0", zIndex:5 }}>
          <button style={{ width:34, height:34, borderRadius:"50%", background:"rgba(0,0,0,.5)", backdropFilter:"blur(10px)", border:"none", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" stroke="rgba(255,255,255,.65)" fill="none" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <div style={{ display:"flex", gap:7 }}>
            <button style={{ width:34, height:34, borderRadius:"50%", background:"rgba(0,0,0,.5)", backdropFilter:"blur(10px)", border:"none", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="rgba(255,255,255,.65)" fill="none" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
            </button>
            <button style={{ width:34, height:34, borderRadius:"50%", background:"rgba(0,0,0,.5)", backdropFilter:"blur(10px)", border:"none", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="rgba(255,255,255,.65)" fill="none" strokeWidth="2" strokeLinecap="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"/></svg>
            </button>
          </div>
        </div>
      </div>

      {/* ROLE GROUPS — each tile gated by hasPermission (shared `groups` data).
          Empty groups are hidden so staff with limited permissions don't see
          empty headings. Inventory Health lives in the Administration group above. */}
      <div style={{ padding:"10px 14px 36px", background:"#000" }}>
        {/* [S127-DUPLICATES] Display Registration first (Junid, 19 Dec 2026);
            hub count and Shipment Release follow the groups below. */}
        {displayRegCard}
        {anyCards ? groups.filter(g => g.cards.length > 0).map(g => (
          <GroupSection key={g.label} label={g.label}>
            {g.cards.map((c, i) => (
              <RoleCard key={c.key} icon={c.icon} name={c.name} desc={c.desc} badge={c.badge} onClick={c.onClick} last={i === g.cards.length - 1} />
            ))}
          </GroupSection>
        )) : (
          <div style={{ textAlign:"center", color:"#555", padding:"3rem 1rem", fontSize:14 }}>
            No tools assigned to your account yet. Ask an admin to update your permissions.
          </div>
        )}
        {/* [S127-DUPLICATES] TEMPORARY — hub sneaker stock-take + Shipment Release,
            lower down, outside the anyCards branch (Junid, 19 Dec 2026). */}
        {hubCountCard}
        {stockHoldCard}
        <NotificationSettingsRow push={push} mute={mute} />
        <HomeSignOutRow name={name} onSignOut={homeSignOut} />
      </div>
    </div>
  );
}

// THE one logout in the app (owner directive 2026-08-08): every top-right
// sign-out control was removed — the global floating pill included — and this
// row at the BOTTOM of the home page is what replaced them all. 48px tall
// (thumb-safe), destructive-red on tap-through only, shows who it signs out.
function HomeSignOutRow({ name, onSignOut }) {
  // Same cleanup the old top-right pill did: dropping the #admin hash after
  // sign-out lands super-admin on the Login screen, not the Google popup gate.
  const signOut = async () => {
    await onSignOut();
    if (window.location.hash === "#admin") window.location.hash = "";
  };
  return (
    <div style={{ marginTop: 34, paddingTop: 18, borderTop: "1px solid rgba(255,255,255,.07)" }}>
      <button
        onClick={signOut}
        style={{
          width: "100%", minHeight: 48, borderRadius: 13, cursor: "pointer",
          border: "1px solid rgba(248,113,113,.35)", background: "rgba(248,113,113,.07)",
          color: "#F87171", fontSize: 14, fontWeight: 700,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 9,
        }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>
        Sign out{name ? ` — ${name}` : ""}
      </button>
    </div>
  );
}
/*@lifted core21: SNEAKER_SIZES, parseProductHash, useNameProposals, usePhotoProposals, RECENT_DAYS and 3 more (engine/core.jsx)*/
const RECENT_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const recentDayLabel = (day) => {
  if (day === saDay(serverNowMs())) return "Today";
  if (day === saDay(serverNowMs() - 864e5)) return "Yesterday";
  return `${Number(day.slice(8, 10))} ${RECENT_MONTHS[Number(day.slice(5, 7)) - 1]}`;
};

// Keyframes for the Recent-grid shimmer. A module-level element keeps its
// identity across re-renders, so React never remounts the <style> tag.
const RECENT_SHIMMER_STYLE = (
  <style>{`@keyframes recentShimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }`}</style>
);

// One card in the Recent grid: square photo, name strip, green selection ring
// (same selected-green as the list rows). Shimmer placeholder + fade-in so the
// grid doesn't pop as thumbnails arrive.
function RecentPickCard({ p, selected, onToggle }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div onClick={onToggle} title={p.name}
         style={{ position:"relative", borderRadius:12, overflow:"hidden", cursor:"pointer",
                  background:"rgba(255,255,255,.04)",
                  border:"1px solid " + (selected ? "rgba(74,202,122,.65)" : "rgba(255,255,255,.08)"),
                  boxShadow: selected ? "0 0 0 1px rgba(74,202,122,.65), 0 4px 18px rgba(74,202,122,.14)" : "none",
                  transition:"border-color .15s ease, box-shadow .15s ease" }}>
      <PrimaryPhoto product={p} alt="" onLoad={() => setLoaded(true)} fallback={<div style={{ width:"100%", aspectRatio:"1" }}/>}
           style={{ width:"100%", aspectRatio:"1", objectFit:"cover", display:"block",
                    opacity: loaded ? 1 : 0, transition:"opacity .25s ease" }}/>
      {!loaded && (
        <div style={{ position:"absolute", inset:0,
                      background:"linear-gradient(110deg, rgba(255,255,255,.03) 30%, rgba(255,255,255,.09) 50%, rgba(255,255,255,.03) 70%)",
                      backgroundSize:"200% 100%", animation:"recentShimmer 1.4s linear infinite" }}/>
      )}
      <div style={{ position:"absolute", left:0, right:0, bottom:0, padding:"14px 7px 5px",
                    background:"linear-gradient(transparent, rgba(0,0,0,.72))",
                    fontSize:10, fontWeight:600, color:"rgba(255,255,255,.88)",
                    overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
      {selected && (
        <span style={{ position:"absolute", top:5, right:5, width:20, height:20, borderRadius:"50%",
                       background:"#4ACA7A", color:"#04150B", fontSize:12, fontWeight:900,
                       display:"flex", alignItems:"center", justifyContent:"center" }}>✓</span>
      )}
    </div>
  );
}

function AdminReviewPhotosTab({ products = [] }) {/*@lifted useReviewPhotosEngine (engine/aiPhotos.jsx)*/
  const {
    busyId, regenIds, dlIds, regenFor, setRegenFor, bulkBusy, quality, setQuality, engine, setEngine, style, setStyle, house, lookSheet, runBusy, runMsg,
    lightbox, setLightbox, picking, setPicking, pickSearch, setPickSearch, pickFilter, setPickFilter, selectedIds, setSelectedIds, includeDone,
    setIncludeDone, handledIds, pickList, recentGroups, availBuckets, toggleSel, PICK_CAP, PICK_RENDER_CAP, selectAllShown, generateSelected, pending,
    decidedCount, approve, galleryOf, keepExtra, removeExtra, downloadPhoto, reject, approveAll, regenerate, imgBox,
  } = useReviewPhotosEngine({ products });/*@back*/

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 12px" }}>
        <span style={{ fontSize:18, fontWeight:700, color:"#fff", letterSpacing:-.2 }}>AI Photo Studio</span>
        <span style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.12)", color:"rgba(255,255,255,.6)", fontSize:11.5, fontWeight:600, padding:"3px 10px", borderRadius:999 }}>{pending.length} to review</span>
      </div>
      {lookSheet}
      <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:10 }}>
        <span style={{ fontSize:12, color:"rgba(255,255,255,.6)" }}>Quality</span>
        <select value={quality} onChange={e => setQuality(e.target.value)} title="OpenAI image quality (cost rises with quality; Gemini ignores it)"
                style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"7px 9px", fontSize:13 }}>
          <option value="low">low (~$0.01)</option>
          <option value="medium">medium (~$0.04)</option>
          <option value="high">high (~$0.17)</option>
        </select>
        <select value={engine} onChange={e => setEngine(e.target.value)} disabled={house}
                title={house ? "House style always runs on Nano Banana Pro" : "Engine: Auto routes Footwear→Gemini, else OpenAI. Force one to compare."}
                style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"7px 9px", fontSize:13, opacity: house ? .45 : 1 }}>
          <option value="auto">Auto (by category)</option>
          <option value="gemini">Gemini (~$0.067)</option>
          <option value="openai">OpenAI</option>
        </select>
        {/* Style: classic white background vs the Marathon house-style scene
            (Style Kit references + Nano Banana Pro — manage refs in Style Kit). */}
        <div style={{ display:"flex", borderRadius:9, overflow:"hidden", border:"1px solid rgba(255,255,255,.15)" }}>
          {[["white", "⬜ White bg", "Classic white-background re-shoot"], ["house", "⌗ House style", "Marathon scene from the Style Kit references — Nano Banana Pro, ~$0.14/image"]].map(([val, label, hint]) => {
            const on = style === val;
            return (
              <button key={val} onClick={() => setStyle(val)} title={hint}
                      style={{ background: on ? (val === "house" ? "rgba(167,139,250,.28)" : "rgba(74,127,255,.28)") : "rgba(255,255,255,.04)",
                               color: on ? (val === "house" ? "#C4B5FD" : "#9DBCFF") : "rgba(255,255,255,.5)",
                               border:"none", padding:"8px 12px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
                {label}
              </button>
            );
          })}
        </div>
        {/* Photos are made ONLY for products Junid picked (3 Oct) — no "generate the next N" sweep. */}
        <button onClick={generateSelected} disabled={runBusy || !selectedIds.size}
                title={selectedIds.size ? "Generate the products you picked — one photo each" : "Pick the products to generate first"}
                style={{ background:"#4A7FFF", color:"#fff", border:"none", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor: runBusy ? "wait" : selectedIds.size ? "pointer" : "not-allowed", opacity: runBusy || !selectedIds.size ? .6 : 1 }}>
          {runBusy ? "Generating…" : selectedIds.size ? `Generate ${selectedIds.size} picked (${quality})` : "Pick products to generate"}
        </button>
        <button onClick={() => setPicking(v => !v)}
                style={{ background: picking ? "#4A7FFF" : "rgba(74,127,255,.14)", color: picking ? "#fff" : "#7AA7FF", border:"1px solid rgba(74,127,255,.4)", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer" }}>
          {picking ? "Close picker" : "Choose products…"}
        </button>
        {pending.length > 0 && (
          <button onClick={approveAll} disabled={bulkBusy}
                  style={{ background:"rgba(0,150,70,.22)", color:"#4ACA7A", border:"1px solid rgba(0,180,80,.45)", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:800, cursor: bulkBusy ? "wait" : "pointer", opacity: bulkBusy ? .6 : 1 }}>
            {bulkBusy ? "Approving…" : `Approve all (${pending.length})`}
          </button>
        )}
      </div>
      {runMsg && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.6)", marginBottom:10 }}>{runMsg}</div>}
      {decidedCount > 0 && <div style={{ fontSize:11, color:"rgba(255,255,255,.35)", marginBottom:10 }}>{decidedCount} already decided (hidden).</div>}

      {/* PRODUCT PICKER — search, tap to select as many as you want, then generate exactly those. */}
      {picking && (
        <div style={{ background:"rgba(8,11,20,.95)", border:"1px solid rgba(74,127,255,.3)", borderRadius:12, padding:12, marginBottom:14 }}>
          {RECENT_SHIMMER_STYLE}
          {/* View chips — "Recent" (newest uploads across all categories, the
              default) vs "Browse categories" (the grouped dropdown below). */}
          <div style={{ display:"flex", gap:8, marginBottom:8 }}>
            {[["recent", "✦ Recent"], ["", "Browse categories"]].map(([val, label]) => {
              const active = (pickFilter === "recent") === (val === "recent");
              return (
                <button key={val || "browse"} onClick={() => setPickFilter(val)}
                        style={{ background: active ? "rgba(74,127,255,.22)" : "rgba(255,255,255,.05)",
                                 color: active ? "#9DBCFF" : "rgba(255,255,255,.55)",
                                 border:"1px solid " + (active ? "rgba(74,127,255,.55)" : "rgba(255,255,255,.12)"),
                                 borderRadius:999, padding:"7px 14px", fontSize:12, fontWeight:700, cursor:"pointer",
                                 transition:"background .15s ease, color .15s ease, border-color .15s ease" }}>
                  {label}
                </button>
              );
            })}
          </div>
          <input value={pickSearch} onChange={e => setPickSearch(e.target.value)} placeholder="Search products by name or barcode…"
                 style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"9px 11px", fontSize:16, marginBottom:8 }}/>
          {/* Category filter — ONE grouped dropdown: every top-level AND every subcategory
              (Caps & Hats, T-Shirts, Sneakers…) directly pickable, grouped by top level. */}
          {pickFilter !== "recent" && (
          <select value={pickFilter} onChange={e => setPickFilter(e.target.value)} aria-label="Filter by category"
                  style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"8px 9px", fontSize:12.5, marginBottom:8 }}>
            <option value="">All categories</option>
            {Object.entries(CATEGORY_TREE).map(([top, subs]) => (
              <optgroup key={top} label={top}>
                <option value={`cat:${top}`}>All {top} ({availBuckets.cat[top] || 0})</option>
                {subs.map(s => <option key={s} value={`sub:${s}`}>{s} ({availBuckets.sub[s] || 0})</option>)}
              </optgroup>
            ))}
          </select>
          )}
          {/* Re-run already-done products (e.g. redo earlier batches through the improved
              engine). Counts + list switch to include them when on. */}
          <label style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8, cursor:"pointer", fontSize:12, color:"rgba(255,255,255,.75)" }}>
            <input type="checkbox" checked={includeDone} onChange={e => { setIncludeDone(e.target.checked); setSelectedIds(new Set()); }} style={{ width:15, height:15, accentColor:"#4A7FFF", cursor:"pointer" }}/>
            Include already-done products <span style={{ color:"rgba(255,255,255,.4)" }}>(re-generate)</span>
          </label>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:8 }}>
            <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>
              {pickFilter === "recent"
                ? <>{pickList.length} upload{pickList.length===1?"":"s"} · last {RECENT_DAYS} days{pickList.length >= RECENT_CAP ? ` (newest ${RECENT_CAP})` : ""}{selectedIds.size ? ` · ${selectedIds.size} selected` : ""}</>
                : <>{pickList.length} product{pickList.length===1?"":"s"} {includeDone ? "available (incl. done)" : "not yet done"}{!includeDone && handledIds.size ? ` · ${handledIds.size} hidden` : ""}{selectedIds.size ? ` · ${selectedIds.size} selected` : ""}</>}
            </span>
            {pickList.length > 0 && (
              <button onClick={selectAllShown}
                      style={{ background:"rgba(74,127,255,.16)", color:"#7AA7FF", border:"1px solid rgba(74,127,255,.4)", borderRadius:7, padding:"4px 10px", fontSize:11.5, fontWeight:700, cursor:"pointer", whiteSpace:"nowrap" }}>
                + Select all {Math.min(pickList.length, PICK_CAP)}
              </button>
            )}
          </div>
          {/* RECENT — day-grouped grid of newest uploads, tap to select. */}
          {pickFilter === "recent" && (
            <div style={{ maxHeight:420, overflowY:"auto" }}>
              {recentGroups.map(g => (
                <div key={g.day}>
                  <div style={{ display:"flex", alignItems:"center", gap:8, margin:"10px 2px 7px" }}>
                    <span style={{ fontSize:11, fontWeight:800, letterSpacing:.4, textTransform:"uppercase", color:"rgba(157,188,255,.85)" }}>{recentDayLabel(g.day)}</span>
                    <span style={{ flex:1, height:1, background:"linear-gradient(90deg, rgba(74,127,255,.28), transparent)" }}/>
                    <span style={{ fontSize:10.5, color:"rgba(255,255,255,.35)" }}>{g.items.length}</span>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(92px, 1fr))", gap:8 }}>
                    {g.items.map(p => <RecentPickCard key={p.id} p={p} selected={selectedIds.has(p.id)} onToggle={() => toggleSel(p.id)}/>)}
                  </div>
                </div>
              ))}
              {pickList.length === 0 && (
                <div style={{ textAlign:"center", padding:"28px 10px 22px" }}>
                  <div style={{ fontSize:22, marginBottom:6, opacity:.5 }}>✦</div>
                  <div style={{ fontSize:13, fontWeight:700, color:"rgba(255,255,255,.75)" }}>No recent uploads</div>
                  <div style={{ fontSize:11.5, color:"rgba(255,255,255,.4)", marginTop:4 }}>
                    {pickSearch.trim() ? `Nothing in the last ${RECENT_DAYS} days matches that search.` : `Nothing uploaded in the last ${RECENT_DAYS} days${!includeDone ? " that isn't already done — tick “Include already-done” to see everything" : ""}.`}
                  </div>
                </div>
              )}
            </div>
          )}
          {pickFilter !== "recent" && (
          <div style={{ maxHeight:380, overflowY:"auto", display:"flex", flexDirection:"column", gap:6 }}>
            {pickList.slice(0, PICK_RENDER_CAP).map(p => {
              const on = selectedIds.has(p.id);
              return (
                <div key={p.id} onClick={() => toggleSel(p.id)}
                     style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 8px", borderRadius:9, cursor:"pointer",
                              background: on ? "rgba(74,202,122,.16)" : "rgba(255,255,255,.03)", border:"1px solid "+(on ? "rgba(74,202,122,.5)" : "rgba(255,255,255,.07)") }}>
                  <PrimaryPhoto product={p} alt="" fallback={<span style={{ width:38, height:38, borderRadius:7, background:"rgba(255,255,255,.08)", flexShrink:0 }}/>}
                       style={{ width:38, height:38, borderRadius:7, objectFit:"cover", background:"rgba(255,255,255,.08)", flexShrink:0 }}/>
                  <span style={{ flex:1, minWidth:0, fontSize:12.5, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</span>
                  <span style={{ fontSize:15, color: on ? "#4ACA7A" : "rgba(255,255,255,.25)" }}>{on ? "✓" : "+"}</span>
                </div>
              );
            })}
            {pickList.length === 0 && <div style={{ color:"#555", fontSize:12, padding:"12px 4px" }}>{(pickSearch.trim() || pickFilter) ? "No products match these filters (those products may have no source photo, or are already done)." : "All products already generated 🎉"}</div>}
          </div>
          )}
          {pickList.length > PICK_RENDER_CAP && pickFilter !== "recent" && (
            <div style={{ fontSize:10.5, color:"rgba(255,255,255,.4)", marginTop:6 }}>
              Showing first {PICK_RENDER_CAP} of {pickList.length} — narrow with a subcategory or search. “Select all” still grabs up to {PICK_CAP}.
            </div>
          )}
          <div style={{ fontSize:10.5, color:"rgba(255,255,255,.3)", marginTop:4 }}>Tip: each batch caps at 200; for a big run, select in groups.</div>
          <div style={{ display:"flex", gap:8, marginTop:10 }}>
            <button onClick={generateSelected} disabled={!selectedIds.size || runBusy}
                    style={{ flex:1, background:"#4A7FFF", color:"#fff", border:"none", borderRadius:9, padding:"10px 0", fontSize:12.5, fontWeight:800, cursor: (!selectedIds.size||runBusy) ? "not-allowed" : "pointer", opacity: (!selectedIds.size||runBusy) ? .5 : 1 }}>
              {runBusy ? "Generating…" : `Generate ${selectedIds.size || ""} selected (${quality})`}
            </button>
            {selectedIds.size > 0 && (
              <button onClick={() => setSelectedIds(new Set())}
                      style={{ background:"rgba(255,255,255,.06)", color:"rgba(255,255,255,.7)", border:"1px solid rgba(255,255,255,.15)", borderRadius:9, padding:"10px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer" }}>Clear</button>
            )}
          </div>
        </div>
      )}

      {pending.length === 0 && !picking && (
        <div style={{ textAlign:"center", color:"#555", padding:"2.5rem 1rem", fontSize:"0.9rem" }}>
          No photo proposals to review. Pick products with “Choose products…” to re-shoot them on a white background — one photo each.
        </div>
      )}

      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        {pending.map(row => {
          const busy = busyId === row.id;
          const regen = regenIds.has(row.id);
          const extras = galleryOf(row.id);
          return (
            <div key={row.id} style={{ background:"rgba(255,255,255,.025)", border:"1px solid rgba(255,255,255,.08)", borderRadius:16, padding:14 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12 }}>
                <span style={{ fontSize:14, fontWeight:600, color:"#fff", letterSpacing:-.1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1, minWidth:0 }}>{row.name || "(no name)"}</span>
                {row.style === "house" && (
                  <span title={`House style · ${row.template || "?"} template · ${row.refsUsed ?? 0} reference${row.refsUsed === 1 ? "" : "s"}`}
                        style={{ background:"rgba(167,139,250,.18)", border:"1px solid rgba(167,139,250,.45)", color:"#C4B5FD", fontSize:10, fontWeight:800, padding:"2px 8px", borderRadius:999, flexShrink:0 }}>
                    ⌗ HOUSE
                  </span>
                )}
                {row.qualityFlag === "blurred_bottom" && (
                  <span data-testid={`blurred-${row.id}`} style={{ background:"#F59E0B", color:"#000", fontSize:10, fontWeight:800, padding:"2px 8px", borderRadius:999, flexShrink:0 }}>Blurred bottom</span>
                )}
                {(row.houseStyle || row.style === "concrete") && (
                  <span data-testid={`house-${row.id}`} style={{ background: (row.houseStyle || row.style) === "concrete" ? "#E5E5E5" : "rgba(74,127,255,.25)", color: (row.houseStyle || row.style) === "concrete" ? "#000" : "#9DBCFF", fontSize:10, fontWeight:800, padding:"2px 8px", borderRadius:999, flexShrink:0 }}>
                    {(row.houseStyle || row.style) === "concrete" ? "Concrete" : "Marathon"}
                  </span>
                )}
                {row.engine && (
                  <span style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:11, fontWeight:600, color:"rgba(255,255,255,.45)", flexShrink:0 }}>
                    <span style={{ width:6, height:6, borderRadius:"50%", background: row.engine === "gemini" ? "#F59E0B" : row.engine === "nbpro" ? "#A78BFA" : "#7AA7FF" }}/>
                    {row.engine === "gemini" ? "Gemini" : row.engine === "nbpro" ? "NB Pro" : "OpenAI"}{Number(row.costUSD) > 0 ? ` · $${Number(row.costUSD).toFixed(3)}` : ""}
                  </span>
                )}
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12 }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:9, fontWeight:700, color:"rgba(255,255,255,.3)", marginBottom:5, letterSpacing:1 }}>BEFORE</div>
                  <img src={row.originalUrl} alt="" onClick={() => setLightbox(row.originalUrl)} style={imgBox}/>
                </div>
                <span style={{ color:"rgba(255,255,255,.2)", fontSize:16, marginTop:18, flexShrink:0 }}>→</span>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:9, fontWeight:700, color:"rgba(123,167,255,.7)", marginBottom:5, letterSpacing:1 }}>AFTER</div>
                  <img src={row.proposedUrl} alt="" onClick={() => setLightbox(row.proposedUrl)} style={imgBox}/>
                </div>
              </div>
              {/* Extras + keep on one quiet line: kept angles on the left, a ghost
                  "Keep angle" chip on the right. Tap a thumb to zoom; × to remove. */}
              <div style={{ display:"flex", alignItems:"center", gap:7, flexWrap:"wrap", marginBottom:12 }}>
                {extras.length > 0 && <span style={{ fontSize:9, fontWeight:700, color:"rgba(255,255,255,.35)", letterSpacing:1 }}>EXTRAS</span>}
                {extras.map((u) => (
                  <div key={u} style={{ position:"relative" }}>
                    <img src={u} alt="" onClick={() => setLightbox(u)} style={{ width:34, height:34, borderRadius:8, objectFit:"cover", background:"#fff", border:"1px solid rgba(255,255,255,.12)", cursor:"zoom-in", display:"block" }}/>
                    <button onClick={() => removeExtra(row, u)} aria-label="Remove extra angle"
                            style={{ position:"absolute", top:-5, right:-5, width:15, height:15, borderRadius:"50%", background:"rgba(10,12,20,.9)", color:"rgba(255,255,255,.7)", border:"1px solid rgba(255,255,255,.2)", fontSize:10, lineHeight:1, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>×</button>
                  </div>
                ))}
                <button onClick={() => keepExtra(row)} disabled={busy || regen} title="Save this photo as an extra angle (no extra cost)"
                        style={{ marginLeft:"auto", display:"inline-flex", alignItems:"center", gap:5, background:"transparent", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.65)", borderRadius:999, padding:"5px 11px", fontSize:11, fontWeight:600, cursor:(busy||regen)?"wait":"pointer" }}>
                  <span style={{ fontSize:12 }}>＋</span> Keep angle
                </button>
                <button onClick={() => downloadPhoto(row)} disabled={dlIds.has(row.id)} title="Download the AI-generated photo to this device"
                        style={{ display:"inline-flex", alignItems:"center", gap:5, background:"transparent", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.65)", borderRadius:999, padding:"5px 11px", fontSize:11, fontWeight:600, cursor: dlIds.has(row.id) ? "wait" : "pointer", opacity: dlIds.has(row.id) ? .55 : 1 }}>
                  <span style={{ fontSize:12 }}>⬇</span> {dlIds.has(row.id) ? "Saving…" : "Download"}
                </button>
              </div>
              <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                <button onClick={() => approve(row)} disabled={busy || regen}
                        style={{ flex:"1.4 1 100px", background:"rgba(74,202,122,.16)", border:"1px solid rgba(74,202,122,.35)", color:"#5FD894", borderRadius:11, padding:"11px 0", fontSize:13, fontWeight:700, cursor: (busy||regen) ? "wait" : "pointer", opacity: (busy||regen) ? .55 : 1 }}>
                  {busy ? "…" : "Approve"}
                </button>
                <button onClick={() => setRegenFor(row)} disabled={busy || regen}
                        title="Open regenerate options"
                        style={{ flex:1, display:"inline-flex", alignItems:"center", justifyContent:"center", gap:6, background:"rgba(255,255,255,.045)", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,255,255,.8)", borderRadius:11, padding:"11px 0", fontSize:13, fontWeight:600, cursor: (busy||regen) ? "wait" : "pointer", opacity: (busy||regen) ? .55 : 1 }}>
                  <span style={{ fontSize:13 }}>↻</span>{regen ? "…" : "Regenerate"}
                </button>
                <button onClick={() => reject(row)} disabled={busy || regen} title="Reject"
                        style={{ flexShrink:0, background:"transparent", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,120,120,.75)", borderRadius:11, padding:"11px 16px", fontSize:13, fontWeight:600, cursor: (busy||regen) ? "wait" : "pointer", opacity: (busy||regen) ? .55 : 1 }}>
                  Reject
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {lightbox && (
        <div onClick={() => setLightbox(null)} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.9)", zIndex:9999, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <img src={lightbox} alt="" style={{ maxWidth:"100%", maxHeight:"100%", objectFit:"contain", borderRadius:10 }}/>
        </div>
      )}
      {regenFor && (
        <RegenerateModal
          row={regenFor}
          quality={quality}
          house={house}
          product={products.find(p => p.id === regenFor.id)}
          extraCount={galleryOf(regenFor.id).length}
          onClose={() => setRegenFor(null)}
          onSubmit={async (opts) => { const r = regenFor; setRegenFor(null); if (opts.keepFirst) await keepExtra(r); regenerate(r, opts); }}
        />
      )}
    </div>
  );
}

// Regenerate popup — opens from a card's Regenerate button. Holds its OWN choices
// (AI + fixes + comment) in local state, so they reset every time it opens and
// nothing stays selected after a send. onSubmit closes it and fires the re-shoot.
// In house mode the engine picker is hidden (the function forces Nano Banana Pro)
// and sneakers get a box-photo slot: the product's real box shot is attached to
// every house generation so the AI reproduces the actual box, not a guess.
function RegenerateModal({ row, quality, house = false, product = null, extraCount = 0, onClose, onSubmit }) {/*@lifted useRegenerateEngine (engine/aiRegenerate.jsx)*/
  const {
    engine, setEngine, note, setNote, keepFirst, setKeepFirst, isSneaker, boxUrl, boxBusy, boxErr, boxFileRef, handleBoxFile, toggle, lbl, ENGINES,
  } = useRegenerateEngine({ row, quality, onClose, onSubmit, house, product, extraCount });/*@back*/  // shared — the local copy had already drifted
  return (
    <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(4,6,12,.72)", backdropFilter:"blur(6px)", WebkitBackdropFilter:"blur(6px)", zIndex:10000, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width:"100%", maxWidth:440, maxHeight:"90vh", overflowY:"auto", background:"linear-gradient(180deg, rgba(18,22,38,.98), rgba(10,13,24,.98))", border:"1px solid rgba(74,127,255,.28)", borderRadius:18, boxShadow:"0 24px 80px rgba(0,0,0,.6)", padding:18 }}>
        <div style={{ display:"flex", alignItems:"center", gap:11, marginBottom:16 }}>
          <img src={row.proposedUrl} alt="" style={{ width:54, height:54, borderRadius:11, objectFit:"cover", border:"1px solid rgba(255,255,255,.12)", background:"#fff", flexShrink:0 }}/>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:10.5, fontWeight:800, letterSpacing:1, color:"#7AA7FF" }}>✦ REGENERATE</div>
            <div style={{ fontSize:14.5, fontWeight:700, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{row.name || "(no name)"}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.12)", color:"rgba(255,255,255,.6)", borderRadius:8, width:30, height:30, fontSize:17, cursor:"pointer", lineHeight:1, flexShrink:0 }}>×</button>
        </div>

        {!house && (<>
        <div style={lbl}>CHOOSE AI</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:7, marginBottom:16 }}>
          {ENGINES.map(([val, lab, hint]) => {
            const sel = engine === val;
            return (
              <button key={val} type="button" onClick={() => setEngine(val)}
                      style={{ flex:1, background: sel ? "linear-gradient(180deg,rgba(74,127,255,.32),rgba(74,127,255,.15))" : "rgba(255,255,255,.04)",
                               border:"1px solid "+(sel ? "rgba(74,127,255,.6)" : "rgba(255,255,255,.1)"), borderRadius:12, padding:"10px 6px", cursor:"pointer" }}>
                <div style={{ fontSize:12.5, fontWeight:800, color: sel ? "#fff" : "rgba(255,255,255,.75)" }}>{lab}</div>
                <div style={{ fontSize:9.5, color: sel ? "#9DBBFF" : "rgba(255,255,255,.4)", marginTop:2 }}>{hint}</div>
              </button>
            );
          })}
        </div>
        </>)}
        {house && (
          <div style={{ background:"rgba(167,139,250,.1)", border:"1px solid rgba(167,139,250,.35)", borderRadius:12, padding:"10px 12px", marginBottom:16 }}>
            <div style={{ fontSize:11.5, fontWeight:800, color:"#C4B5FD" }}>⌗ HOUSE STYLE · Nano Banana Pro</div>
            <div style={{ fontSize:10.5, color:"rgba(255,255,255,.55)", marginTop:3 }}>
              Re-shot in the Marathon scene using the Style Kit references (~$0.14/image).
            </div>
          </div>
        )}
        {house && isSneaker && (
          <>
            <div style={lbl}>BOX PHOTO <span style={{ fontWeight:500, color:"rgba(255,255,255,.3)" }}>attached automatically</span></div>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16, padding:"10px 12px", borderRadius:12,
                          background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.12)" }}>
              {boxUrl
                ? <img src={boxUrl} alt="Box" style={{ width:46, height:46, borderRadius:9, objectFit:"cover", background:"#fff", border:"1px solid rgba(255,255,255,.12)", flexShrink:0 }}/>
                : <span style={{ width:46, height:46, borderRadius:9, border:"1px dashed rgba(255,255,255,.25)", color:"rgba(255,255,255,.3)", fontSize:17, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>▣</span>}
              <span style={{ flex:1, minWidth:0, fontSize:11, color:"rgba(255,255,255,.55)", lineHeight:1.4 }}>
                {boxErr ? <span style={{ color:"#FF8A8A" }}>{boxErr}</span>
                        : boxUrl ? "This box shot is sent with the re-shoot so the AI reproduces the real box."
                                 : "No box photo yet — the AI will render this model's retail box from its knowledge. Add a real shot for an exact match."}
              </span>
              <input ref={boxFileRef} type="file" accept="image/*" onChange={handleBoxFile} style={{ display:"none" }}/>
              <button type="button" onClick={() => boxFileRef.current?.click()} disabled={boxBusy || !product?.id}
                      style={{ background:"rgba(167,139,250,.16)", color:"#C4B5FD", border:"1px solid rgba(167,139,250,.45)", borderRadius:9, padding:"7px 12px", fontSize:11.5, fontWeight:700, cursor: boxBusy ? "wait" : "pointer", flexShrink:0, opacity: boxBusy ? .6 : 1 }}>
                {boxBusy ? "Uploading…" : boxUrl ? "Replace" : "＋ Add box photo"}
              </button>
            </div>
          </>
        )}

        <div style={lbl}>WHAT NEEDS FIXING? <span style={{ fontWeight:500, color:"rgba(255,255,255,.3)" }}>tap any</span></div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:16 }}>
          {FIX_PRESETS.map(([label, instr]) => {
            const on = note.includes(instr);
            // Without this the chip renders enabled once the note is full, and
            // the tap silently does nothing — a dead button, not a full box.
            const fits = fixFits(note, instr);
            return (
              <button key={label} type="button" onClick={() => toggle(instr)} disabled={!fits}
                      title={fits ? undefined : `No room left — the instruction is capped at ${NOTE_MAX} characters.`}
                      style={{ background: on ? "rgba(74,127,255,.25)" : "rgba(255,255,255,.05)", color: on ? "#cdddff" : "rgba(255,255,255,.7)",
                               border:"1px solid "+(on ? "rgba(74,127,255,.6)" : "rgba(255,255,255,.13)"), borderRadius:999, padding:"6px 12px", fontSize:11.5, fontWeight:700,
                               cursor: fits ? "pointer" : "not-allowed", opacity: fits ? 1 : .4 }}>
                {on ? "✓ " : ""}{label}
              </button>
            );
          })}
        </div>

        <div style={lbl}>COMMENT <span style={{ fontWeight:500, color:"rgba(255,255,255,.3)" }}>optional</span></div>
        <textarea value={note} onChange={e => setNote(e.target.value.slice(0, NOTE_MAX))} maxLength={NOTE_MAX} rows={2}
                  placeholder="Tell the AI exactly what to change…"
                  style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid "+(note.trim() ? "rgba(74,127,255,.5)" : "rgba(255,255,255,.14)"), borderRadius:10, color:"#fff", padding:"10px 12px", fontSize:12.5, resize:"vertical", fontFamily:"inherit" }}/>

        {/* Keep the current photo as an extra angle before re-shooting — so a good
            angle you already paid for isn't lost. No extra generation cost. */}
        <label style={{ display:"flex", alignItems:"flex-start", gap:9, marginTop:16, padding:"11px 12px", borderRadius:11, cursor:"pointer",
                        background: keepFirst ? "rgba(74,202,122,.1)" : "rgba(255,255,255,.04)", border:"1px solid "+(keepFirst ? "rgba(74,202,122,.4)" : "rgba(255,255,255,.12)") }}>
          <input type="checkbox" checked={keepFirst} onChange={e => setKeepFirst(e.target.checked)} style={{ width:16, height:16, accentColor:"#4ACA7A", cursor:"pointer", marginTop:1 }}/>
          <span style={{ fontSize:12.5, color:"#fff", lineHeight:1.35 }}>
            Keep the current photo as an extra angle first
            <span style={{ display:"block", fontSize:10.5, color:"rgba(255,255,255,.5)", marginTop:2 }}>
              Saves it onto the product (no extra cost) so this re-shoot can't lose it{extraCount ? ` · ${extraCount} already kept` : ""}.
            </span>
          </span>
        </label>
        <div style={{ display:"flex", gap:9, marginTop:14 }}>
          <button type="button" onClick={onClose}
                  style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.7)", borderRadius:11, padding:"11px 16px", fontSize:13, fontWeight:700, cursor:"pointer" }}>Cancel</button>
          <button type="button" onClick={() => onSubmit({ engine: house ? "auto" : engine, note, keepFirst })}
                  style={{ flex:1, background: house ? "linear-gradient(180deg,#A78BFA,#7C5CE0)" : "linear-gradient(180deg,#5A8BFF,#3D6BFF)", border:"none", color:"#fff", borderRadius:11, padding:"11px 0", fontSize:13.5, fontWeight:800, cursor:"pointer", boxShadow: house ? "0 6px 18px rgba(124,92,224,.4)" : "0 6px 18px rgba(61,107,255,.4)" }}>
            {house ? "⌗ Regenerate in house style" : `✦ Regenerate at ${quality}`}
          </button>
        </div>
      </div>
    </div>
  );
}
/*@lifted core22: STYLE_KIT_KINDS, STYLE_KIT_MAX_SENT (engine/core.jsx)*/ // the generators' "first 6 sent" (lib/style-kit-catalogue.mjs)

function StyleKitPanel({ products = [] }) {/*@lifted useStyleKitEngine (engine/styleKit.jsx)*/
  const {
    kit, setTemplate, uploadKind, setUploadKind, uploading, msg, fileRef, draft, setDraft, savingPrompt, showCats, setShowCats, prodQ, setProdQ, defs,
    liveOf, children, topKits, coverTotal, sel, selDef, refsArr, enabled, sentIds, fallbackFor, isCustomPrompt, shownPrompt, promptDirty, handleFiles,
    toggleRef, setRefKind, deleteRef, moveRef, savePrompt, resetPrompt, addSubKit, deleteSubKit, assignCategory, assignProduct, productRoutes,
    assignedHere, prodHits, catRows, kitOptions, groups, chip,
  } = useStyleKitEngine({ products });/*@back*/
  const kitChip = (d, depth = 0) => {
    const on = sel === d.key;
    const live = liveOf(d.key);
    return (
      <Fragment key={d.key}>
        <button onClick={() => setTemplate(d.key)} title={live ? `${live} enabled photos` : `No photos yet — its products use ${fallbackFor(d.key)}`}
                style={{ ...chip(on, "#A78BFA"), ...(depth ? { padding: "5px 11px", fontSize: 11.5 } : {}), opacity: live || on ? 1 : .72 }}>
          {depth ? "› " : ""}{d.label} <span style={{ opacity:.65, fontWeight:600 }}>· {live} live · {coverTotal(d.key)} products</span>
        </button>
        {children(d.key).map(c => kitChip(c, depth + 1))}
      </Fragment>
    );
  };

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 4px", flexWrap:"wrap" }}>
        <span style={{ fontSize:18, fontWeight:700, color:"#fff", letterSpacing:-.2 }}>Style Kit</span>
        <span style={{ background:"rgba(167,139,250,.14)", border:"1px solid rgba(167,139,250,.4)", color:"#C4B5FD", fontSize:11.5, fontWeight:600, padding:"3px 10px", borderRadius:999 }}>
          drives ⌗ House style
        </span>
      </div>
      <div style={{ fontSize:12, color:"rgba(255,255,255,.5)", marginBottom:12, lineHeight:1.5 }}>
        One kit per catalogue category. Every Generate — Photo Studio, Shopify, New Arrivals, Black Friday, Regenerate — uses the
        kit for the product's category: its own kit first, then the parent kit, then the house-style default. A kit with no
        enabled photos is skipped. Each generation sends the product photo (+ box photo for sneakers) plus the first {STYLE_KIT_MAX_SENT} enabled
        references, then checks the result against the original photo.
      </div>

      {/* The Catalogue: every kit, its sub-categories, what it covers */}
      <div style={{ fontSize:11, fontWeight:800, letterSpacing:.6, textTransform:"uppercase", color:"rgba(196,181,253,.85)", margin:"4px 2px 8px" }}>Catalogue</div>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:10 }}>
        {topKits.map(d => kitChip(d))}
      </div>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:14 }}>
        <button onClick={addSubKit} style={{ ...chip(false), padding:"6px 12px", fontSize:11.5 }}>＋ Sub-category under {selDef.label}</button>
        <button onClick={() => setShowCats(v => !v)} style={{ ...chip(showCats), padding:"6px 12px", fontSize:11.5 }}>{showCats ? "Hide" : "Show"} categories → kits</button>
        {selDef.custom && <button onClick={deleteSubKit} style={{ ...chip(false), padding:"6px 12px", fontSize:11.5, color:"rgba(255,140,140,.9)" }}>Delete {selDef.label}</button>}
      </div>

      {showCats && (
        <div style={{ background:"rgba(8,11,20,.95)", border:"1px solid rgba(255,255,255,.1)", borderRadius:12, padding:"8px 10px", marginBottom:14 }}>
          <div style={{ fontSize:10.5, color:"rgba(255,255,255,.4)", margin:"2px 2px 8px" }}>
            Every category in the product catalogue and the kit it uses. Pick a kit to move a whole category.
          </div>
          {catRows.map(c => (
            <div key={c.key} style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 2px", borderTop:"1px solid rgba(255,255,255,.05)" }}>
              <span style={{ flex:1, fontSize:12, color:"rgba(255,255,255,.8)" }}>{c.label} <span style={{ color:"rgba(255,255,255,.35)" }}>· {c.n}</span></span>
              <select value={kit._routes?.categories?.[c.key] && defs[kit._routes.categories[c.key]] ? kit._routes.categories[c.key] : ""} onChange={e => assignCategory(c.key, e.target.value)}
                      style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.14)", borderRadius:8, color:"rgba(255,255,255,.8)", padding:"4px 6px", fontSize:11.5, maxWidth:190 }}>
                <option value="">{SK_CATEGORY_KIT[c.key] ? `automatic (${defs[SK_CATEGORY_KIT[c.key]]?.label || SK_CATEGORY_KIT[c.key]})` : "house-style default"}</option>
                {kitOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {/* The selected kit */}
      <div style={{ display:"flex", alignItems:"baseline", gap:8, margin:"6px 2px 8px", flexWrap:"wrap" }}>
        <span style={{ fontSize:15, fontWeight:800, color:"#fff" }}>{selDef.parent ? `${defs[selDef.parent]?.label} › ` : ""}{selDef.label}</span>
        <span style={{ fontSize:11.5, color:"rgba(255,255,255,.45)" }}>covers {coverTotal(sel)} product{coverTotal(sel) === 1 ? "" : "s"}</span>
      </div>

      {/* Upload row */}
      <div style={{ background:"rgba(8,11,20,.95)", border:"1px solid rgba(167,139,250,.3)", borderRadius:12, padding:12, marginBottom:14 }}>
        {sel === "clothing" && (
          <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap", marginBottom:10 }}>
            <span style={{ fontSize:11, fontWeight:700, color:"rgba(255,255,255,.45)", marginRight:2 }}>LABEL UPLOADS AS</span>
            {STYLE_KIT_KINDS.map(k => (
              <button key={k} onClick={() => setUploadKind(k)} style={{ ...chip(uploadKind === k, "#A78BFA"), padding:"5px 11px", fontSize:11 }}>
                {k}
              </button>
            ))}
            <span style={{ fontSize:10, color:"rgba(255,255,255,.35)", width:"100%", marginTop:2 }}>
              Labels only organise this grid — the generator uses all enabled clothing refs regardless.
            </span>
          </div>
        )}
        <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
          <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{ display:"none" }}/>
          <button onClick={() => fileRef.current?.click()} disabled={uploading}
                  style={{ background:"linear-gradient(180deg,#A78BFA,#7C5CE0)", color:"#fff", border:"none", borderRadius:9, padding:"9px 16px", fontSize:12.5, fontWeight:800, cursor: uploading ? "wait" : "pointer", opacity: uploading ? .6 : 1 }}>
            {uploading ? "Uploading…" : "＋ Add reference photos"}
          </button>
          <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>
            {enabled.length} enabled · first {Math.min(enabled.length, STYLE_KIT_MAX_SENT)} sent per generation
          </span>
        </div>
        {enabled.length === 0 && (
          <div style={{ marginTop:8, fontSize:11.5, color:"#FFC46B" }}>
            {skBaseKits.includes(sel)
              ? "⚠ No enabled references — house-style runs for this kit will fail until you add some."
              : `No photos yet — its products use ${fallbackFor(sel)} until you add some.`}
          </div>
        )}
      </div>
      {msg && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.6)", marginBottom:10 }}>{msg}</div>}

      {/* Reference grid (clothing: grouped by garment-type label) */}
      {groups.map(g => (
        <div key={g.kind || "all"} style={{ marginBottom:6 }}>
          {g.kind && (
            <div style={{ display:"flex", alignItems:"center", gap:8, margin:"10px 2px 7px" }}>
              <span style={{ fontSize:11, fontWeight:800, letterSpacing:.6, textTransform:"uppercase", color:"rgba(196,181,253,.85)" }}>{g.kind}</span>
              <span style={{ flex:1, height:1, background:"linear-gradient(90deg, rgba(167,139,250,.28), transparent)" }}/>
              <span style={{ fontSize:10.5, color:"rgba(255,255,255,.35)" }}>{g.items.length}</span>
            </div>
          )}
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(130px, 1fr))", gap:10 }}>
            {g.items.map(r => {
              const on = r.enabled !== false;
              const sent = sentIds.has(r.id);
              return (
                <div key={r.id} style={{ borderRadius:12, overflow:"hidden", background:"rgba(255,255,255,.04)",
                                          border:"1px solid " + (sent ? "rgba(167,139,250,.55)" : "rgba(255,255,255,.09)") }}>
                  <div style={{ position:"relative" }}>
                    <img src={r.url} alt="" loading="lazy" decoding="async"
                         style={{ width:"100%", aspectRatio:"1", objectFit:"cover", display:"block", opacity: on ? 1 : .35, transition:"opacity .15s ease" }}/>
                    {sent && (
                      <span style={{ position:"absolute", top:6, left:6, background:"rgba(124,92,224,.85)", color:"#fff", fontSize:9, fontWeight:800, letterSpacing:.6, padding:"2px 7px", borderRadius:999 }}>SENT</span>
                    )}
                    {!on && (
                      <span style={{ position:"absolute", top:6, left:6, background:"rgba(10,12,20,.8)", color:"rgba(255,255,255,.6)", fontSize:9, fontWeight:800, letterSpacing:.6, padding:"2px 7px", borderRadius:999 }}>OFF</span>
                    )}
                    <button onClick={() => deleteRef(r)} aria-label="Delete reference" title="Delete reference"
                            style={{ position:"absolute", top:5, right:5, width:20, height:20, borderRadius:"50%", background:"rgba(10,12,20,.85)", color:"rgba(255,140,140,.9)", border:"1px solid rgba(255,255,255,.2)", fontSize:12, lineHeight:1, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>×</button>
                  </div>
                  <div style={{ display:"flex", alignItems:"center", gap:6, padding:"7px 8px 4px" }}>
                    <button onClick={() => toggleRef(r)}
                            style={{ flex:1, background: on ? "rgba(74,202,122,.14)" : "rgba(255,255,255,.05)", color: on ? "#5FD894" : "rgba(255,255,255,.5)",
                                     border:"1px solid " + (on ? "rgba(74,202,122,.4)" : "rgba(255,255,255,.13)"), borderRadius:8, padding:"5px 0", fontSize:10.5, fontWeight:800, cursor:"pointer" }}>
                      {on ? "✓ Enabled" : "Off"}
                    </button>
                    {sel === "clothing" && (
                      <select value={r.kind || "other"} onChange={e => setRefKind(r, e.target.value)} title="Garment-type label (organisation only)"
                              style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.14)", borderRadius:8, color:"rgba(255,255,255,.75)", padding:"4px 5px", fontSize:10.5, maxWidth:86 }}>
                        {STYLE_KIT_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
                      </select>
                    )}
                  </div>
                  <div style={{ padding:"0 8px 7px" }}>
                    <select value="" onChange={e => moveRef(r, e.target.value)} title="Move this photo to another kit"
                            style={{ width:"100%", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", borderRadius:8, color:"rgba(255,255,255,.55)", padding:"3px 5px", fontSize:10.5 }}>
                      <option value="">Move to kit…</option>
                      {kitOptions.filter(o => o.key !== sel).map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {refsArr.length === 0 && (
        <div style={{ textAlign:"center", color:"#555", padding:"2rem 1rem", fontSize:"0.9rem" }}>
          No {selDef.label} references yet — add the photos that define the Marathon look for this kit.
        </div>
      )}

      {/* Products assigned to this kit (one tap) */}
      <div style={{ display:"flex", alignItems:"center", gap:8, margin:"18px 0 8px" }}>
        <span style={{ fontSize:13.5, fontWeight:800, color:"#fff" }}>Products assigned to {selDef.label}</span>
        <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>{assignedHere.length} by hand · the rest come from their category</span>
      </div>
      {assignedHere.length > 0 && (
        <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:8 }}>
          {assignedHere.map(p => (
            <span key={p.id} style={{ ...chip(true, "#A78BFA"), cursor:"default", padding:"4px 6px 4px 11px", fontSize:11, display:"inline-flex", alignItems:"center", gap:6 }}>
              {p.name || p.id}
              <button onClick={() => assignProduct(p.id, null)} aria-label="Unassign" style={{ background:"transparent", border:"none", color:"rgba(255,160,160,.9)", cursor:"pointer", fontSize:13, padding:"0 4px" }}>×</button>
            </span>
          ))}
        </div>
      )}
      <input value={prodQ} onChange={e => setProdQ(e.target.value)} placeholder={`Find a product to put in ${selDef.label}…`}
             style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.13)", borderRadius:10, color:"#fff", padding:"9px 12px", fontSize:16 }}/>
      {prodHits.map(p => {
        const here = productRoutes[p.id] === sel;
        const now = skCoveringKit(p, p.id, kit);
        return (
          <div key={p.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"6px 2px", borderBottom:"1px solid rgba(255,255,255,.05)" }}>
            {p.photoUrl ? <img src={p.photoUrl} alt="" style={{ width:34, height:34, borderRadius:7, objectFit:"cover" }}/> : <span style={{ width:34 }}/>}
            <span style={{ flex:1, fontSize:12, color:"rgba(255,255,255,.8)" }}>{p.name || p.id} <span style={{ color:"rgba(255,255,255,.35)" }}>· now {defs[now]?.label || now}</span></span>
            <button onClick={() => assignProduct(p.id, here ? null : sel)} style={{ ...chip(here, "#A78BFA"), padding:"5px 12px", fontSize:11 }}>
              {here ? "✓ In this kit" : `Put in ${selDef.label}`}
            </button>
          </div>
        );
      })}

      {/* Locked prompt editor */}
      <div style={{ display:"flex", alignItems:"center", gap:8, margin:"18px 0 8px" }}>
        <span style={{ fontSize:13.5, fontWeight:800, color:"#fff" }}>Locked prompt · {selDef.label}</span>
        <span style={{ background: isCustomPrompt ? "rgba(167,139,250,.16)" : "rgba(255,255,255,.06)", border:"1px solid " + (isCustomPrompt ? "rgba(167,139,250,.45)" : "rgba(255,255,255,.13)"),
                       color: isCustomPrompt ? "#C4B5FD" : "rgba(255,255,255,.5)", fontSize:10.5, fontWeight:700, padding:"2px 9px", borderRadius:999 }}>
          {isCustomPrompt ? "custom" : "built-in default"}
        </span>
      </div>
      <textarea value={shownPrompt} onChange={e => setDraft(e.target.value)} rows={9} spellCheck={false}
                style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.05)", border:"1px solid " + (promptDirty ? "rgba(167,139,250,.55)" : "rgba(255,255,255,.13)"),
                         borderRadius:12, color:"rgba(255,255,255,.85)", padding:"12px 13px", fontSize:12, lineHeight:1.55, resize:"vertical", fontFamily:"inherit" }}/>
      <div style={{ display:"flex", gap:8, marginTop:8 }}>
        <button onClick={savePrompt} disabled={savingPrompt || !promptDirty}
                style={{ background: promptDirty ? "linear-gradient(180deg,#A78BFA,#7C5CE0)" : "rgba(255,255,255,.06)", color: promptDirty ? "#fff" : "rgba(255,255,255,.4)",
                         border: promptDirty ? "none" : "1px solid rgba(255,255,255,.12)", borderRadius:9, padding:"9px 18px", fontSize:12.5, fontWeight:800, cursor: (savingPrompt || !promptDirty) ? "default" : "pointer" }}>
          {savingPrompt ? "Saving…" : "Save prompt"}
        </button>
        {(isCustomPrompt || draft !== null) && (
          <button onClick={resetPrompt} disabled={savingPrompt}
                  style={{ background:"transparent", border:"1px solid rgba(255,255,255,.14)", color:"rgba(255,255,255,.6)", borderRadius:9, padding:"9px 14px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
            Reset to default
          </button>
        )}
      </div>
      <div style={{ fontSize:10.5, color:"rgba(255,255,255,.35)", marginTop:8, lineHeight:1.5 }}>
        The prompt locks scene rules (product identity, layout, no reference-product leakage); the reference photos are
        the authority on the exact backdrop, angle, lighting and framing — never on the product. Product name + any
        regenerate fix-note are added automatically per product.
      </div>
    </div>
  );
}
/*@lifted core23: NAME_HIGH_CONFIDENCE (engine/core.jsx)*/
const confColor = (c) => (c >= NAME_HIGH_CONFIDENCE ? "#4ACA7A" : c >= 0.6 ? "#F59E0B" : "#FF6B6B");

// ── REVIEW UNCATEGORIZED ───────────────────────────────────────────────────────
// Admin screen to sort the "Clothing — Uncategorized" stragglers the classifier
// couldn't type (unbranded supplier codes / branded items with no type word). Each
// ── ORGANISER: bulk-sort the catalog into real categories ──────────────────────
// Work-queue for products the auto-classifier left as UNCATEGORIZED. Enhancements
// over the old one-at-a-time picker: multi-select + select-all-matching, one-shot
// BULK assign gated behind a before/after confirm table (never mass-write
// silently), single-action UNDO, and a progress bar. Writes ONLY subcategory +
// category (top-level) — NEVER productType, which is the behaviour cliff (refill /
// display-checks key off productType, so leaving it untouched keeps every product's
// refill + display-check behaviour exactly as it was). Reuses the existing
// `products` prop — no new RTDB listeners.
function AdminReviewCategoriesTab({ products = [] }) {/*@lifted useCategoryReviewEngine (engine/categoryReview.jsx)*/
  const {
    q, setQ, sel, bulkSub, setBulkSub, confirmOpen, setConfirmOpen, busy, savingId, undo, setUndo, baseline, SELECT_CAP, subToTop, remaining, organised,
    pct, list, subCount, toggle, selectAllMatching, clearSel, selectedList, applyAssign, assignOne, doUndo,
  } = useCategoryReviewEngine({ products });/*@back*/

  const catOptions = Object.entries(CATEGORY_TREE).map(([top, subs]) => (
    <optgroup key={top} label={top}>
      {subs.filter(s => s !== UNCATEGORIZED).map(s => <option key={s} value={s}>{s}</option>)}
    </optgroup>
  ));

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 8px" }}>
        <span style={{ fontSize:18, fontWeight:700, color:"#fff" }}>Sort Uncategorized</span>
        <span style={{ background:"rgba(245,158,11,.15)", border:"1px solid rgba(245,158,11,.35)", color:"#F59E0B", fontSize:12, fontWeight:700, padding:"3px 10px", borderRadius:12 }}>{remaining} to sort</span>
      </div>

      {/* Progress — organised N of the starting backlog */}
      {baseline > 0 && (
        <div style={{ marginBottom:12 }}>
          <div style={{ fontSize:12, color:"rgba(255,255,255,.6)", marginBottom:4 }}>Organised <b style={{ color:"#4ACA7A" }}>{organised}</b> of {baseline}</div>
          <div style={{ height:6, borderRadius:4, background:"rgba(255,255,255,.08)", overflow:"hidden" }}>
            <div style={{ width:`${pct}%`, height:"100%", background:"#4ACA7A", transition:"width .3s" }}/>
          </div>
        </div>
      )}

      <div style={{ fontSize:12, color:"rgba(255,255,255,.45)", marginBottom:10 }}>
        Items the auto-classifier couldn’t type. Tick several (or “Select all matching”), pick one category, and assign in a single confirmed step. Only the category label changes — product type is untouched, so refill and display checks are unaffected.
      </div>

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search these items… (e.g. “bag”)"
             style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:9, color:"#fff", padding:"9px 12px", fontSize:16, marginBottom:10 }}/>

      {/* Select-all-matching row */}
      {list.length > 0 && (
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10, flexWrap:"wrap" }}>
          <button onClick={selectAllMatching}
                  style={{ background:"rgba(74,127,255,.15)", border:"1px solid rgba(74,127,255,.45)", color:"#9DBCFF", borderRadius:8, padding:"6px 10px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
            Select all matching ({Math.min(list.length, SELECT_CAP)})
          </button>
          {sel.size > 0 && (
            <button onClick={clearSel} style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"rgba(255,255,255,.65)", borderRadius:8, padding:"6px 10px", fontSize:12, cursor:"pointer" }}>Clear ({sel.size})</button>
          )}
        </div>
      )}

      {/* Bulk assign toolbar — visible once something is selected */}
      {sel.size > 0 && (
        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12, padding:"10px 12px", borderRadius:10, background:"rgba(74,127,255,.08)", border:"1px solid rgba(74,127,255,.3)", flexWrap:"wrap" }}>
          <span style={{ fontSize:13, fontWeight:700, color:"#fff" }}>{selectedList.length} selected →</span>
          <select value={bulkSub} onChange={e => setBulkSub(e.target.value)}
                  style={{ background:"rgba(255,255,255,.08)", border:"1px solid rgba(255,255,255,.2)", color:"#fff", borderRadius:8, padding:"7px 8px", fontSize:12, flex:"1 1 160px", minWidth:140 }}>
            <option value="" disabled>Assign to category…</option>
            {catOptions}
          </select>
          <button disabled={!bulkSub || busy || selectedList.length === 0} onClick={() => setConfirmOpen(true)}
                  style={{ background: bulkSub ? "#4A7FFF" : "rgba(255,255,255,.08)", color:"#fff", border:"none", borderRadius:8, padding:"8px 14px", fontSize:12, fontWeight:700, cursor: bulkSub && !busy ? "pointer" : "default", opacity: bulkSub && !busy ? 1 : .5 }}>
            Review &amp; assign
          </button>
        </div>
      )}

      {/* Undo banner — last action reversible */}
      {undo && (
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, marginBottom:12, padding:"9px 12px", borderRadius:10, background:"rgba(74,202,122,.1)", border:"1px solid rgba(74,202,122,.3)" }}>
          <span style={{ fontSize:12.5, color:"#B7F0CD" }}>Moved {undo.items.length} to <b>{undo.sub}</b>.</span>
          <div style={{ display:"flex", gap:8 }}>
            <button disabled={busy} onClick={doUndo} style={{ background:"rgba(255,255,255,.1)", border:"1px solid rgba(255,255,255,.2)", color:"#fff", borderRadius:7, padding:"5px 12px", fontSize:12, fontWeight:700, cursor: busy ? "default":"pointer" }}>Undo</button>
            <button onClick={() => setUndo(null)} style={{ background:"transparent", border:"none", color:"rgba(255,255,255,.5)", fontSize:16, cursor:"pointer", lineHeight:1 }}>×</button>
          </div>
        </div>
      )}

      {list.length === 0 && <div style={{ color:"#4ACA7A", fontSize:13, padding:"18px 4px", textAlign:"center" }}>{q ? "No matches." : "All sorted 🎉"}</div>}

      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {list.map(p => {
          const checked = sel.has(p.id);
          return (
          <div key={p.id} onClick={() => toggle(p.id)}
               style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 10px", borderRadius:10, cursor:"pointer",
                        background: checked ? "rgba(74,127,255,.12)" : "rgba(255,255,255,.03)",
                        border: checked ? "1px solid rgba(74,127,255,.5)" : "1px solid rgba(255,255,255,.07)" }}>
            <input type="checkbox" checked={checked} readOnly
                   style={{ width:17, height:17, accentColor:"#4A7FFF", flexShrink:0, cursor:"pointer" }}/>
            <PrimaryPhoto product={p} alt="" fallback={<span style={{ width:40, height:40, borderRadius:7, background:"rgba(255,255,255,.08)", flexShrink:0 }}/>}
                 style={{ width:40, height:40, borderRadius:7, objectFit:"cover", background:"rgba(255,255,255,.08)", flexShrink:0 }}/>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
              <div style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>{p.brand ? p.brand + " · " : ""}{Array.isArray(p.sizes) ? p.sizes.slice(0,6).join("/") : ""}</div>
            </div>
            {/* Per-row quick single assign (instant, still undoable) */}
            <select disabled={savingId === p.id} value="" onClick={e => e.stopPropagation()} onChange={e => assignOne(p, e.target.value)}
                    style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"#fff", padding:"7px 8px", fontSize:12, borderRadius:8, maxWidth:132, opacity: savingId === p.id ? .5 : 1 }}>
              <option value="" disabled>Move to…</option>
              {catOptions}
            </select>
          </div>
          );
        })}
      </div>

      {/* Before/after confirm — mandatory before any bulk write */}
      {confirmOpen && bulkSub && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.75)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:16 }}
             onClick={() => !busy && setConfirmOpen(false)}>
          <div onClick={e => e.stopPropagation()}
               style={{ background:"#111", border:"1px solid rgba(255,255,255,.15)", borderRadius:14, padding:20, maxWidth:440, width:"100%", maxHeight:"85vh", overflow:"auto" }}>
            <div style={{ fontSize:16, fontWeight:700, color:"#fff", marginBottom:4 }}>Confirm bulk assign</div>
            <div style={{ fontSize:13, color:"rgba(255,255,255,.6)", marginBottom:14 }}>
              Move <b style={{ color:"#fff" }}>{selectedList.length}</b> product{selectedList.length===1?"":"s"} to <b style={{ color:"#9DBCFF" }}>{bulkSub}</b> <span style={{ color:"rgba(255,255,255,.4)" }}>(under {subToTop[bulkSub]})</span>.
            </div>

            {/* Before / after counts */}
            <div style={{ border:"1px solid rgba(255,255,255,.1)", borderRadius:10, overflow:"hidden", marginBottom:14 }}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr auto auto", fontSize:12, fontWeight:700, color:"rgba(255,255,255,.5)", padding:"8px 12px", borderBottom:"1px solid rgba(255,255,255,.08)" }}>
                <span>Category</span><span style={{ textAlign:"right", width:64 }}>Before</span><span style={{ textAlign:"right", width:64 }}>After</span>
              </div>
              {[
                ["Uncategorized", remaining, remaining - selectedList.length],
                [bulkSub, subCount(bulkSub), subCount(bulkSub) + selectedList.length],
              ].map(([label, before, after]) => (
                <div key={label} style={{ display:"grid", gridTemplateColumns:"1fr auto auto", fontSize:13, color:"#fff", padding:"8px 12px" }}>
                  <span>{label}</span>
                  <span style={{ textAlign:"right", width:64, color:"rgba(255,255,255,.6)" }}>{before}</span>
                  <span style={{ textAlign:"right", width:64, fontWeight:700, color:"#4ACA7A" }}>{after}</span>
                </div>
              ))}
            </div>

            {/* Side-effect statement (per governance) */}
            <div style={{ fontSize:11.5, color:"rgba(255,255,255,.45)", background:"rgba(255,255,255,.03)", borderRadius:8, padding:"8px 10px", marginBottom:14 }}>
              Product <b>type</b> is unchanged — auto-refill and display checks follow product type, so they are <b>unaffected</b>. Only the category label changes. Reversible with Undo.
            </div>

            {/* Sample of what moves */}
            <div style={{ fontSize:11, color:"rgba(255,255,255,.5)", marginBottom:14 }}>
              {selectedList.slice(0,6).map(p => p.name).join(" · ")}{selectedList.length > 6 ? ` · +${selectedList.length - 6} more` : ""}
            </div>

            <div style={{ display:"flex", gap:8 }}>
              <button disabled={busy || selectedList.length === 0} onClick={() => applyAssign(selectedList, bulkSub)}
                      style={{ flex:1, background:"#4A7FFF", color:"#fff", border:"none", borderRadius:8, padding:"10px", fontSize:13, fontWeight:700, cursor: (busy||!selectedList.length)?"default":"pointer", opacity: (busy||!selectedList.length)?.6:1 }}>
                {busy ? "Assigning…" : `Assign ${selectedList.length}`}
              </button>
              <button disabled={busy} onClick={() => setConfirmOpen(false)}
                      style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"rgba(255,255,255,.6)", borderRadius:8, padding:"10px 14px", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { draftsFor, outOfLineWithKind } from "./utils/priceCarryOver";
import { needsCost, needsRetail, needsAny, typeOf, createdAt, updatedAt, buildUpdates, validatePrices, emptyKind, clampPage } from "./utils/missingPrices";
// EVERY product price write goes through the guarded batch path (audit trail +
// specials interlock + restore-by-batchId) — never a bare update() on
// products/{id}/stockPrice|retailPrice. See priceStore.js.
import { applyPriceBatch, restorePriceBatch } from "./components/admin/priceStore";
import { saveMissingPrice } from "./components/admin/missingPriceSave";
import PriceFlag from "./components/admin/PriceFlag";
import { saveProductPrices, planProductPriceEdit } from "./components/admin/productPriceSave";
import { buildBulkFillPlan } from "./utils/bulkPricing";
import BulkPricePreview from "./components/admin/BulkPricePreview";
import BulkPricingTab from "./components/admin/BulkPricingTab";
import SpecialsTab from "./components/admin/SpecialsTab";
import { btHandoff } from "./btHandoff/handoff.js";
import BtHandoffStatus from "./btHandoff/BtHandoffStatus.jsx";
import { STOCK_LOCATOR_NAME } from "./components/stockLocator/locatorName.js";
// The Style Kit Catalogue's routing — the SAME module the generators import (functions/lib).
import {
  kitDefs as skKitDefs, kitCounts as skKitCounts, enabledRefs as skEnabledRefs, promptFor as skPromptFor,
  slugKitKey as skSlugKitKey, categoryKitOf as skCategoryKitOf, coveringKit as skCoveringKit,
  CATEGORY_KIT as SK_CATEGORY_KIT, BASE_KITS as skBaseKits, MAX_REFS_SENT as SK_MAX_REFS_SENT,
} from "../functions/lib/style-kit-catalogue.mjs";

// ── SCREENS FETCHED WHEN FIRST OPENED (utils/lazyScreen.jsx) ─────────────────
// Whole screens that most phones never open in a day. Each is its own file
// now, fetched on first use and pre-fetched in the background after start —
// so the Home screen no longer waits on them, and neither does a deploy.
const CardReconScreen = lazyScreen(() => import("./components/cardrecon/CardReconScreen"), "CardReconScreen");
const NewArrivalsScreen = lazyScreen(() => import("./components/newArrivals/NewArrivalsScreen"), "NewArrivalsScreen");
const BlackFridayScreen = lazyScreen(() => import("./components/blackFriday/BlackFridayScreen"), "BlackFridayScreen");
const HouseStylesPage = lazyScreen(() => import("./components/houseStyles/HouseStylesPage"), "HouseStylesPage");
const BfCandidatesScreen = lazyScreen(() => import("./components/bfCandidates/BfCandidatesScreen"), "BfCandidatesScreen");
const HubCleanup = lazyScreen(() => import("./components/stock/HubCleanup"), "HubCleanup");
// [S127-DUPLICATES] the route wrapper: Duplicates list + the unchanged HubCleanup.
const DuplicatesHome = lazyScreen(() => import("./components/stock/DuplicatesHome"), "DuplicatesHome");
const SocialView = lazyScreen(() => import("./components/social/SocialView"), "SocialView");
const MarketingView = lazyScreen(() => import("./components/stock/MarketingView"), "MarketingView");
const BarcodeCatalog = lazyScreen(() => import("./components/stock/BarcodeCatalog"), "BarcodeCatalog");
const PriceLabels = lazyScreen(() => import("./components/stock/PriceLabels"), "PriceLabels");
/*@lifted core24: MISSING_PRICE_FILTERS (engine/core.jsx)*/

function MissingPricesTab({ products = [] }) {/*@lifted useMissingPricesEngine (engine/missingPrices.jsx)*/
  const {
    search, setSearch, sort, setSort, filter, setFilter, setPage, editProduct, setEditProduct, costDraft, setCostDraft, retailDraft, setRetailDraft,
    saving, photoView, setPhotoView, setSelected, bulkStock, setBulkStock, bulkRetail, setBulkRetail, bulkOverwrite, setBulkOverwrite, bulkPreviewOpen,
    setBulkPreviewOpen, bulkBusy, lastBatch, setLastBatch, CATEGORY_FILTERS, list, totalPages, page, pageItems, summary, empty, fmtDate, openEdit,
    savePrice, liveSelected, toggleSelect, pageAllSelected, togglePage, bulkPlan, openBulkPreview, applyBulkFill, undoLastBatch,
  } = useMissingPricesEngine({ products });/*@back*/

  return (
    <div style={{ padding: "0 14px 30px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0 12px" }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>Missing Prices</span>
        <span style={{ background: "rgba(251,191,36,.15)", border: "1px solid rgba(251,191,36,.35)", color: "#FBBF24", fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 12 }}>{list.length}</span>
      </div>
      <div style={{ fontSize: 12, color: "rgba(255,255,255,.45)", marginBottom: 12 }}>
        Products without a selling price. Assign prices immediately — saving opens the next one automatically. Tick several to fill one price across all of them.
      </div>

      {/* Undo banner — the last bulk batch stays reversible in one action */}
      {lastBatch && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(74,202,122,.08)", border: "1px solid rgba(74,202,122,.35)", borderRadius: 10, padding: "9px 12px", marginBottom: 12 }}>
          <span style={{ flex: 1, fontSize: 12, color: "#4ACA7A", fontWeight: 600 }}>
            Prices applied to {lastBatch.count} product{lastBatch.count === 1 ? "" : "s"} (batch {lastBatch.batchId.slice(0, 20)}…)
          </span>
          <button onClick={undoLastBatch} disabled={bulkBusy}
            style={{ background: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.2)", borderRadius: 8, color: "#fff", padding: "6px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
            {bulkBusy ? "Undoing…" : "Undo"}
          </button>
          <button onClick={() => setLastBatch(null)} disabled={bulkBusy}
            style={{ background: "none", border: "none", color: "rgba(255,255,255,.4)", fontSize: 14, cursor: "pointer" }}>✕</button>
        </div>
      )}

      {/* Category summary */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {CATEGORY_FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => { setFilter(k); setPage(1); }}
            style={{ background: filter === k ? "rgba(74,127,255,.2)" : "rgba(255,255,255,.04)", border: filter === k ? "1px solid rgba(74,127,255,.5)" : "1px solid rgba(255,255,255,.1)", borderRadius: 8, color: filter === k ? "#9DBCFF" : "rgba(255,255,255,.6)", padding: "6px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
            {l} <span style={{ color: filter === k ? "#fff" : "#FBBF24", fontWeight: 800 }}>{summary[k] ?? 0}</span>
          </button>
        ))}
      </div>

      {/* Controls */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <select value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}
          style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12, cursor: "pointer" }}>
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
        </select>
        <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, SKU, barcode…"
          style={{ flex: 1, minWidth: 140, background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 16 }} />
        {list.length > 0 && (
          <button onClick={togglePage}
            style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "rgba(255,255,255,.75)", padding: "8px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            {pageAllSelected ? "Unselect page" : "Select page"}
          </button>
        )}
      </div>

      {/* Bulk fill bar — one stock and/or one retail price for the whole selection */}
      {liveSelected.size > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", background: "rgba(74,127,255,.07)", border: "1px solid rgba(74,127,255,.35)", borderRadius: 10, padding: "9px 10px", marginBottom: 12 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "#9DBCFF" }}>{liveSelected.size} selected</span>
          <input value={bulkStock} onChange={e => setBulkStock(e.target.value)} placeholder="Stock price (R)" inputMode="decimal"
            style={{ width: 110, background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12 }} />
          <input value={bulkRetail} onChange={e => setBulkRetail(e.target.value)} placeholder="Retail price (R)" inputMode="decimal"
            style={{ width: 110, background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12 }} />
          <button onClick={openBulkPreview}
            style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
            Preview…
          </button>
          <button onClick={() => setSelected(new Set())}
            style={{ background: "none", border: "none", color: "rgba(255,255,255,.45)", fontSize: 12, cursor: "pointer" }}>Clear</button>
        </div>
      )}

      {/* Empty state */}
      {empty && (
        <div style={{ textAlign: "center", padding: "60px 20px", color: empty === "allPriced" ? "#4ACA7A" : "rgba(255,255,255,.6)", fontSize: 15, fontWeight: 600 }}>
          {empty === "loading" ? "Loading products…" : empty === "noMatch" ? "Nothing here matches. Other products still need a price: tap All or clear the search." : "✅ All products have prices."}
        </div>
      )}

      {/* Table */}
      {list.length > 0 && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {pageItems.map(p => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, background: liveSelected.has(p.id) ? "rgba(74,127,255,.08)" : "rgba(255,255,255,.03)", border: "1px solid " + (liveSelected.has(p.id) ? "rgba(74,127,255,.4)" : "rgba(255,255,255,.07)") }}>
                <input type="checkbox" checked={liveSelected.has(p.id)} onChange={() => toggleSelect(p.id)}
                  style={{ width: 16, height: 16, accentColor: "#4A7FFF", cursor: "pointer", flexShrink: 0 }} />
                <PrimaryPhoto product={p} alt="" fallback={<span style={{ width: 44, height: 44, borderRadius: 8, background: "rgba(255,255,255,.08)", flexShrink: 0 }} />}
                  style={{ width: 44, height: 44, borderRadius: 8, objectFit: "cover", background: "rgba(255,255,255,.08)", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.4)", marginTop: 2 }}>
                    {p.brand ? `${p.brand} · ` : ""}{p.category || "—"} · SKU {p.sku || "—"}
                  </div>
                  <div style={{ fontSize: 10, color: "rgba(255,255,255,.3)", marginTop: 2 }}>
                    Created {fmtDate(createdAt(p))} · Updated {fmtDate(updatedAt(p))}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontSize: 12, color: "#FBBF24", fontWeight: 700, marginBottom: 4 }}>
                    {needsCost(p) && needsRetail(p) ? "No Cost/Retail" : needsCost(p) ? "No Cost" : "No Retail"}
                  </div>
                  <button onClick={() => openEdit(p)}
                    style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                    Edit Price
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 16 }}>
              <button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}
                style={{ background: page === 1 ? "rgba(255,255,255,.03)" : "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: page === 1 ? "rgba(255,255,255,.3)" : "#fff", padding: "7px 12px", fontSize: 12, cursor: page === 1 ? "default" : "pointer" }}>
                ← Prev
              </button>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,.5)" }}>Page {page} of {totalPages} · {list.length} products</span>
              <button onClick={() => setPage(Math.min(totalPages, page + 1))} disabled={page === totalPages}
                style={{ background: page === totalPages ? "rgba(255,255,255,.03)" : "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: page === totalPages ? "rgba(255,255,255,.3)" : "#fff", padding: "7px 12px", fontSize: 12, cursor: page === totalPages ? "default" : "pointer" }}>
                Next →
              </button>
            </div>
          )}
        </>
      )}

      {/* Quick price-edit modal */}
      {editProduct && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}
          onClick={() => setEditProduct(null)}>
          <div style={{ background: "#111", border: "1px solid rgba(255,255,255,.15)", borderRadius: 14, padding: 20, maxWidth: 380, width: "100%" }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
              {/* Tap the photo to expand it; tap the expanded photo again to close. */}
              <PrimaryPhoto product={editProduct} alt=""
                fallback={<span style={{ width: 48, height: 48, borderRadius: 8, background: "rgba(255,255,255,.08)", flexShrink: 0 }} />}
                onClick={() => editProduct.photoUrl && setPhotoView({ url: editProduct.photoUrl, name: editProduct.name })}
                title={editProduct.photoUrl ? "Tap to expand" : ""}
                style={{ width: 48, height: 48, borderRadius: 8, objectFit: "cover", background: "rgba(255,255,255,.08)", cursor: editProduct.photoUrl ? "zoom-in" : "default", flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{editProduct.name}</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.4)" }}>{editProduct.brand ? `${editProduct.brand} · ` : ""}{editProduct.category || "—"}</div>
              </div>
            </div>
            {/* Pricing section — mirrors the product editor's "Pricing (ZAR)"
                block ("Stock Price" / "Retail Price" labels) but shows only the
                field(s) this product is actually missing, so Save & Next stays
                a fast single-field entry when only one price is absent. */}
            <div style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,.5)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>Pricing (ZAR)</div>
            <div style={{ display: "flex", background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, overflow: "hidden", marginBottom: 14 }}>
              {needsCost(editProduct) && (
                <div style={{ flex: 1, padding: "12px 14px", borderRight: needsRetail(editProduct) ? "1px solid rgba(255,255,255,.06)" : "none" }}>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.45)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>Stock Price</div>
                  <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={costDraft}
                    onChange={e => setCostDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") savePrice(); }}
                    autoFocus={needsCost(editProduct)}
                    style={{ width: "100%", background: "transparent", border: "none", outline: "none", color: "#fff", padding: 0, fontSize: 17, fontWeight: 500, fontFamily: "inherit", boxSizing: "border-box" }} />
                </div>
              )}
              {needsRetail(editProduct) && (
                <div style={{ flex: 1, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.45)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>Retail Price</div>
                  <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={retailDraft}
                    onChange={e => setRetailDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") savePrice(); }}
                    autoFocus={!needsCost(editProduct)}
                    style={{ width: "100%", background: "transparent", border: "none", outline: "none", color: "#fff", padding: 0, fontSize: 17, fontWeight: 500, fontFamily: "inherit", boxSizing: "border-box" }} />
                </div>
              )}
            </div>
            <PriceFlag pid={editProduct.id} categoryKey={editProduct.categoryKey} stockPrice={costDraft} retailPrice={retailDraft} />
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={savePrice} disabled={saving}
                style={{ flex: 1, background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "10px", fontSize: 13, fontWeight: 700, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
                {saving ? "Saving…" : "Save & Next"}
              </button>
              <button onClick={() => setEditProduct(null)}
                style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "rgba(255,255,255,.6)", padding: "10px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expanded photo overlay — opened by tapping the small photo in the Edit
          Price card. Tapping the expanded photo (or the backdrop / ✕) closes it,
          so the same photo tap toggles it back. Above the modal (zIndex 1100). */}
      {photoView && (
        <div onClick={() => setPhotoView(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.9)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 20 }}>
          <button onClick={() => setPhotoView(null)} aria-label="Close"
            style={{ position: "absolute", top: 16, right: 16, width: 40, height: 40, borderRadius: 20, background: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.2)", color: "#fff", fontSize: 20, lineHeight: 1, cursor: "pointer" }}>×</button>
          <img src={photoView.url} alt={photoView.name || ""}
            title="Tap to close"
            style={{ maxWidth: "100%", maxHeight: "82vh", objectFit: "contain", borderRadius: 10, boxShadow: "0 20px 60px -20px rgba(0,0,0,.9)", cursor: "zoom-out" }} />
          {photoView.name && (
            <div style={{ marginTop: 14, color: "#fff", fontSize: 14, fontWeight: 600, textAlign: "center", maxWidth: 520 }}>{photoView.name}</div>
          )}
        </div>
      )}

      {/* Bulk-fill preview — the operator confirms EXACTLY this plan or nothing */}
      {bulkPreviewOpen && (
        <BulkPricePreview
          title="Fill missing prices"
          subtitle={[bulkStock.trim() && `Stock R${bulkStock.trim()}`, bulkRetail.trim() && `Retail R${bulkRetail.trim()}`].filter(Boolean).join(" · ")}
          plan={bulkPlan?.ok ? bulkPlan : null}
          overwrite={bulkOverwrite}
          onOverwriteChange={setBulkOverwrite}
          busy={bulkBusy}
          confirmLabel="Apply"
          onConfirm={applyBulkFill}
          onCancel={() => setBulkPreviewOpen(false)}
        />
      )}
    </div>
  );
}

function AdminReviewNamesTab({ products }) {/*@lifted useNameReviewEngine (engine/names.jsx)*/
  const {
    edits, setEdits, busyId, bulkBusy, runN, setRunN, runBusy, runMsg, pending, decidedCount, highCount, finalName, approve, reject, approveAllHigh,
    approveAll, runAI,
  } = useNameReviewEngine({ products });/*@back*/

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 12px" }}>
        <span style={{ fontSize:18, fontWeight:700, color:"#fff" }}>AI Name Cleanup</span>
        <span style={{ background:"rgba(74,202,122,.15)", border:"1px solid rgba(74,202,122,.35)", color:"#4ACA7A", fontSize:12, fontWeight:700, padding:"3px 10px", borderRadius:12 }}>{pending.length} to review</span>
      </div>

      {/* Generate suggestions (calls the cleanProductNames function once deployed). */}
      <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:10 }}>
        <span style={{ fontSize:12, color:"rgba(255,255,255,.6)" }}>Run AI on next</span>
        <input type="number" min={1} max={500} value={runN} onChange={e => setRunN(e.target.value)}
               style={{ width:64, background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:8, color:"#fff", padding:"7px 9px", fontSize:13 }}/>
        <button onClick={runAI} disabled={runBusy}
                style={{ background:"#4A7FFF", color:"#fff", border:"none", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor: runBusy ? "wait" : "pointer", opacity: runBusy ? .6 : 1 }}>
          {runBusy ? "Running…" : "Generate suggestions"}
        </button>
        {highCount > 0 && (
          <button onClick={approveAllHigh} disabled={bulkBusy}
                  style={{ background:"rgba(74,202,122,.16)", color:"#4ACA7A", border:"1px solid rgba(74,202,122,.4)", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:700, cursor: bulkBusy ? "wait" : "pointer", opacity: bulkBusy ? .6 : 1 }}>
            {bulkBusy ? "Approving…" : `Approve ${highCount} high-confidence (≥85%)`}
          </button>
        )}
        {pending.length > 0 && (
          <button onClick={approveAll} disabled={bulkBusy}
                  style={{ background:"rgba(0,150,70,.22)", color:"#4ACA7A", border:"1px solid rgba(0,180,80,.45)", borderRadius:9, padding:"8px 14px", fontSize:12.5, fontWeight:800, cursor: bulkBusy ? "wait" : "pointer", opacity: bulkBusy ? .6 : 1 }}>
            {bulkBusy ? "Approving…" : `Approve all (${pending.length})`}
          </button>
        )}
      </div>
      {runMsg && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.6)", marginBottom:10 }}>{runMsg}</div>}
      {decidedCount > 0 && <div style={{ fontSize:11, color:"rgba(255,255,255,.35)", marginBottom:10 }}>{decidedCount} already decided (hidden).</div>}

      {pending.length === 0 && (
        <div style={{ textAlign:"center", color:"#555", padding:"2.5rem 1rem", fontSize:"0.9rem" }}>
          No name suggestions to review. Use “Generate suggestions” to run the AI over products that don’t have a proposal yet.
        </div>
      )}

      <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
        {pending.map(row => {
          const busy = busyId === row.id;
          const pct = Math.round((row.confidence || 0) * 100);
          const changed = (row.suggested || "") !== (row.current || "");
          return (
            <div key={row.id} style={{ display:"flex", gap:11, background:"rgba(8,11,20,.9)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:11 }}>
              <ProductPhoto productId={row.id} url={row.photoUrl} size={64} radius={10}/>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                  <span style={{ fontSize:10, fontWeight:800, color: confColor(row.confidence || 0), background:"rgba(255,255,255,.05)", border:`1px solid ${confColor(row.confidence || 0)}55`, borderRadius:10, padding:"2px 8px" }}>{pct}% sure</span>
                  {!changed && <span style={{ fontSize:10, color:"rgba(255,255,255,.35)" }}>no change suggested</span>}
                </div>
                <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", textDecoration: changed ? "line-through" : "none", marginBottom:4 }}>{row.current || "(no name)"}</div>
                <input
                  value={edits[row.id] ?? row.suggested ?? ""}
                  onChange={e => setEdits(s => ({ ...s, [row.id]: e.target.value }))}
                  style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(74,127,255,.35)", borderRadius:8, color:"#fff", padding:"8px 10px", fontSize:13.5, fontWeight:600, marginBottom:8 }}
                  aria-label="Suggested name (editable)"
                />
                <div style={{ display:"flex", gap:8 }}>
                  <button onClick={() => approve(row)} disabled={busy || !finalName(row)}
                          style={{ flex:1, background:"rgba(0,150,70,.22)", border:"1px solid rgba(0,180,80,.4)", color:"#4ACA7A", borderRadius:9, padding:"9px 0", fontSize:12.5, fontWeight:700, cursor: busy ? "wait" : "pointer", opacity: busy ? .6 : 1 }}>
                    {busy ? "…" : "Approve"}
                  </button>
                  <button onClick={() => reject(row)} disabled={busy}
                          style={{ flex:1, background:"rgba(150,30,30,.18)", border:"1px solid rgba(200,60,60,.35)", color:"#FF6B6B", borderRadius:9, padding:"9px 0", fontSize:12.5, fontWeight:700, cursor: busy ? "wait" : "pointer", opacity: busy ? .6 : 1 }}>
                    Reject
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Shared size→quantity entry grid — used by BOTH the Add-Product "Opening stock"
// and the product-detail "Receive stock" blocks (identical layout, previously
// copy-pasted). `sizes` is the already-filtered list; values/onChange bind to the
// caller's qty state.
function SizeQtyGrid({ sizes, values, onChange }) {
  return (
    <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(64px, 1fr))", gap:10 }}>
      {sizes.map(s => (
        <div key={s} style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:2 }}>
          <div style={{ fontSize:13, fontWeight:700, color:"#6A9FFF" }}><SizeTag size={s} /></div>
          <div style={{ color:"rgba(120,150,255,.5)", fontSize:14, lineHeight:1 }}>↓</div>
          <input type="number" inputMode="numeric" min="0" placeholder="0"
            value={values[s] ?? ""}
            onChange={e => onChange(s, e.target.value)}
            style={{ ...inputStyle, width:"100%", boxSizing:"border-box", textAlign:"center", padding:"8px 4px" }} />
        </div>
      ))}
    </div>
  );
}

// ─── AI STUDIO ────────────────────────────────────────────────────────────────
// Super-admin-only home for every AI tool: Photo Studio (Gemini/OpenAI),
// Name Cleanup (Claude), Reorder Planner (Claude) and the pickup-board voice
// engine (OpenAI/ElevenLabs TTS). Pure relocation + shell: the four tool
// components mount here UNCHANGED — zero behavior changes inside them.
// Laptop-first per the redesign reference: left sidebar (wordmark, icon+label
// nav, electric-blue active state), stat-card row, frosted cards on black;
// below 980px the sidebar gives way to a chip row (tablet).
// Access: the role tile renders only for isSuperAdmin AND the view mount
// re-checks isSuperAdmin (route guard) — plus every money callable is
// assertAdmin server-side, so a spoofed client still can't run anything.

// Tool nav icons take currentColor so active/inactive tinting is pure CSS.
const AI_TOOL_ICON = {
  // Spend — a banknote. Distinct from every other tool icon here (the repo has a
  // guard that home tiles keep distinct icons; the same courtesy applies inside
  // the studio, where four look-alike glyphs would make the rail unreadable).
  spend: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>
    </svg>
  ),
  photos: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>
    </svg>
  ),
  names: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>
    </svg>
  ),
  reorder: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
    </svg>
  ),
  stylekit: (
    <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>
    </svg>
  ),
};
// `photoPerm: true` = a tool a `photo_generation` holder may also see. Exactly
// one tool carries it. Everything else is super-admin only, so granting photo
// generation opens the Photo Studio and nothing beside it — including Spend,
// which is the owner's own view of the bill and not a staff surface.
const AI_TOOLS = [
  { id: "photos",   label: "Photo Studio", desc: "White-bg + house-style shots", photoPerm: true },
  { id: "stylekit", label: "Style Kit",    desc: "House-style references" },
  { id: "names",    label: "Name Cleanup", desc: "Tidy product names" },
  { id: "reorder",  label: "Reorder",      desc: "Plan + slow movers" },
  { id: "spend",    label: "Spend",        desc: "What AI is costing, and who spent it" },
];
/*@lifted core25: useIsNarrow (engine/core.jsx)*/

// Tolerant epoch-ms parse for status timestamps that may be ISO strings or ms.
const aiTsMs = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);

function AiStatCard({ label, value, sub, tint, icon }) {
  return (
    <div style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.08)", borderRadius:16, padding:"14px 16px", minWidth:0 }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
        <span style={{ fontSize:12, fontWeight:600, color:"rgba(255,255,255,.55)" }}>{label}</span>
        <span style={{ width:30, height:30, borderRadius:9, background:`${tint}22`, border:`1px solid ${tint}55`, color:tint, display:"flex", alignItems:"center", justifyContent:"center" }}>{icon}</span>
      </div>
      <div style={{ fontSize:24, fontWeight:800, letterSpacing:-.4, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{value}</div>
      {sub && <div style={{ fontSize:11.5, color:"rgba(255,255,255,.4)", marginTop:3 }}>{sub}</div>}
    </div>
  );
}

function AiStudioView({ products, onExit }) {
  const { user, isSuperAdmin } = usePermissions();
  const [tool, setTool] = usePersistedTab("aistudio", "photos");
  // The tool list this viewer may use. A `photo_generation` holder gets the one
  // tool their permission buys; the super-admin gets all of them.
  const tools = useMemo(() => (isSuperAdmin ? AI_TOOLS : AI_TOOLS.filter((t) => t.photoPerm)), [isSuperAdmin]);
  // usePersistedTab restores whatever was last open — including, for an account
  // that used to be super-admin or that simply has a stale localStorage entry, a
  // tool this viewer is no longer allowed. Fall back to the first tool they DO
  // have rather than rendering a body the gate above already refused.
  const activeId = tools.some((t) => t.id === tool) ? tool : tools[0].id;
  const narrow = useIsNarrow(980);

  // Stat-row data — live, same sources the tools themselves use.
  const nameProposals  = useNameProposals();
  const photoProposals = usePhotoProposals();
  const pendingPhotos = useMemo(() => Object.values(photoProposals || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [photoProposals]);
  const pendingNames  = useMemo(() => Object.values(nameProposals  || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [nameProposals]);
  const [reorderStatus, setReorderStatus] = useState(null);
  useEffect(() => {
    const unsub = onValue(ref(database, "insights/reorderPlan/status"),
      snap => setReorderStatus(snap.val()),
      err  => console.warn("reorderPlan/status read error:", err.message));
    return () => unsub();
  }, []);
  const reorderValue = useMemo(() => {
    if (reorderStatus?.state === "running") return "Running…";
    const t = aiTsMs(reorderStatus?.finishedAt) || aiTsMs(reorderStatus?.startedAt);
    return t ? new Date(t).toLocaleDateString("en-ZA", { day:"numeric", month:"short" }) : "Never run";
  }, [reorderStatus]);

  // Same name → photo lookup InsightsView builds for InsightReorderTab.
  const productPhotoMap = useMemo(() => {
    const normKey = s => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*-\s*/g, '-');
    const map = {}, byId = {};
    (products || []).forEach(p => {
      if (!p.name) return;
      const entry = { id: p.id, photoUrl: p.photoUrl || null, photo: p.photo || "", photoUpdatedAt: p.photoUpdatedAt, thumbAt: p.thumbAt };
      map[p.name] = entry;
      map[normKey(p.name)] = entry;
      if (p.id) byId[p.id] = entry;
    });
    map[PHOTO_MAP_BY_ID] = byId;
    return map;
  }, [products]);

  const badgeOf = (id) => id === "photos" ? pendingPhotos : id === "names" ? pendingNames : 0;

  const navItem = (t) => {
    const on = activeId === t.id;
    const badge = badgeOf(t.id);
    return (
      <button key={t.id} onClick={() => setTool(t.id)}
              style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", boxSizing:"border-box",
                       background: on ? "rgba(74,127,255,.12)" : "transparent",
                       border:"1px solid " + (on ? "rgba(74,127,255,.45)" : "transparent"),
                       color: on ? "#9DBCFF" : "rgba(255,255,255,.6)",
                       borderRadius:11, padding:"11px 13px", fontSize:13.5, fontWeight:600, cursor:"pointer",
                       transition:"background .15s ease, color .15s ease, border-color .15s ease" }}>
        {AI_TOOL_ICON[t.id]}
        <span style={{ flex:1 }}>{t.label}</span>
        {badge > 0 && <span style={{ background:"rgba(74,127,255,.25)", color:"#9DBCFF", fontSize:11, fontWeight:800, borderRadius:999, padding:"1px 8px" }}>{badge}</span>}
      </button>
    );
  };

  const switchViewBtn = (
    <button onClick={onExit}
            style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.12)",
                     color:"rgba(255,255,255,.7)", borderRadius:10, padding:"9px 14px", fontSize:12.5, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>
      ⇄ Switch View
    </button>
  );

  const sidebar = (
    <aside style={{ width:224, flexShrink:0, position:"sticky", top:"env(safe-area-inset-top, 0px)", height:"100vh", boxSizing:"border-box",
                    display:"flex", flexDirection:"column", gap:4, padding:"24px 14px 18px",
                    background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.07)" }}>
      <div style={{ padding:"0 10px 20px" }}>
        <div style={{ fontSize:22, fontWeight:800, fontStyle:"italic", letterSpacing:-.6, color:"#fff" }}>marathon</div>
        <div style={{ fontSize:10.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF", marginTop:1 }}>CLUB</div>
      </div>
      {tools.map(navItem)}
      <div style={{ flex:1 }}/>
      {switchViewBtn}
      <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, padding:"10px 12px", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", borderRadius:12 }}>
        <span style={{ width:30, height:30, borderRadius:"50%", flexShrink:0, background:"rgba(74,127,255,.2)", border:"1px solid rgba(74,127,255,.5)", color:"#9DBCFF", fontSize:13, fontWeight:800, display:"flex", alignItems:"center", justifyContent:"center" }}>
          {(user?.email || "?")[0].toUpperCase()}
        </span>
        <span style={{ minWidth:0 }}>
          <span style={{ display:"block", fontSize:12, fontWeight:700, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{(user?.email || "").split("@")[0]}</span>
          <span style={{ display:"block", fontSize:10.5, color:"rgba(255,255,255,.4)" }}>{isSuperAdmin ? "Super admin" : "Photo generation"}</span>
        </span>
      </div>
    </aside>
  );

  const chips = (
    <div style={{ display:"flex", gap:8, flexWrap:"wrap", margin:"16px 0 0" }}>
      {tools.map(t => {
        const on = activeId === t.id;
        const badge = badgeOf(t.id);
        return (
          <button key={t.id} onClick={() => setTool(t.id)}
                  style={{ display:"flex", alignItems:"center", gap:7,
                           background: on ? "rgba(74,127,255,.22)" : "rgba(255,255,255,.05)",
                           color: on ? "#9DBCFF" : "rgba(255,255,255,.55)",
                           border:"1px solid " + (on ? "rgba(74,127,255,.55)" : "rgba(255,255,255,.12)"),
                           borderRadius:999, padding:"8px 15px", fontSize:12.5, fontWeight:700, cursor:"pointer" }}>
            {AI_TOOL_ICON[t.id]}{t.label}
            {badge > 0 && <span style={{ background:"rgba(74,127,255,.3)", color:"#BDD2FF", fontSize:10.5, fontWeight:800, borderRadius:999, padding:"0 7px" }}>{badge}</span>}
          </button>
        );
      })}
    </div>
  );

  const activeTool = tools.find(t => t.id === activeId) || tools[0];
  // Dispatch on activeId, never on the raw persisted `tool`: the fallback above
  // is what keeps a stale tab from mounting a super-admin tool for someone who
  // only holds photo_generation.
  const toolBody =
    activeId === "names"    ? <AdminReviewNamesTab products={products} /> :
    activeId === "reorder"  ? <InsightReorderTab productPhotoMap={productPhotoMap} /> :
    activeId === "stylekit" ? <StyleKitPanel products={products} /> :
    activeId === "spend"    ? <AiSpendTab /> :
                              <AdminReviewPhotosTab products={products} />;

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, display:"flex" }}>
      {!narrow && sidebar}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ maxWidth:1160, margin:"0 auto", padding: narrow ? "26px 16px 50px" : "30px 30px 60px", boxSizing:"border-box" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 }}>
            <div>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <span style={{ color:"#4A7FFF" }}>{RoleIcons.ai_studio}</span>
                <span style={{ fontSize:25, fontWeight:800, letterSpacing:-.5 }}>AI Studio</span>
              </div>
              <div style={{ fontSize:13, color:"rgba(255,255,255,.5)", marginTop:4 }}>{isSuperAdmin ? "Every AI tool in one place — super admin only." : "Regenerate product photos. Every image is logged with its cost."}</div>
            </div>
            {narrow && switchViewBtn}
          </div>

          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(175px, 1fr))", gap:12, marginTop:20 }}>
            <AiStatCard label="Photos to review" value={pendingPhotos} sub="awaiting approve / reject" tint="#4A7FFF" icon={AI_TOOL_ICON.photos}/>
            <AiStatCard label="Names to review"  value={pendingNames}  sub="awaiting approve / reject" tint="#A78BFA" icon={AI_TOOL_ICON.names}/>
            <AiStatCard label="Reorder plan"     value={reorderValue}  sub={reorderStatus?.state === "running" ? "analysis in progress" : "last analysis run"} tint="#4ACA7A" icon={AI_TOOL_ICON.reorder}/>
          </div>

          {narrow && chips}

          <section style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.08)", borderRadius:18, marginTop:18, overflow:"hidden" }}>
            <div style={{ display:"flex", alignItems:"center", gap:9, padding:"14px 16px 0" }}>
              <span style={{ color:"#4A7FFF" }}>{AI_TOOL_ICON[activeTool.id]}</span>
              <span style={{ fontSize:14.5, fontWeight:800 }}>{activeTool.label}</span>
              <span style={{ fontSize:11.5, color:"rgba(255,255,255,.35)" }}>· {activeTool.desc}</span>
            </div>
            <div style={{ padding:"6px 2px 14px" }}>
              {toolBody}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function AdminView({ products, orders, onExit }) {/*@lifted useAdminEngine (engine/admin.jsx)*/
  const {
    canBrandCheck, showBrandCheck, brandCheckCount, concreteLive, showAdd, setShowAdd, form, setForm, intake, setIntake, categoryChosen,
    setCategoryChosen, styleCodeConfig, styleCodeStats, recvQtys, setRecvQtys, recvLoc, setRecvLoc, saveAttempted, saving, lastReceived, printOpen,
    setPrintOpen, distribProduct, setDistribProduct, distribUsesPrintedBarcode, recvRegistry, dupLocationIds, receivePrefill, setReceivePrefill,
    fileInputRef, productSearch, setProductSearch, typeFilter, setTypeFilter, adminSection, setAdminSection, pendingCategoryCount, missingPriceCount,
    assignCategoryCount, detailId, insightsLog, isWide, taxonomy, taxonomySource, selectedCat, formSizes, formOneSize, formIsClothing, formIsPerfume,
    useAutoBarcode, onFixDraft, onDraftReceived, addProduct, toggleHub, selectCategory, toggleShoebox, filteredProducts, productRows, categoryTabs,
    handleImageUpload, handleGuidedPhoto, detailProduct,
  } = useAdminEngine({ products, orders, onExit });/*@back*/
  useEffect(() => {
    if (detailId && products.length > 0 && !detailProduct) {
      window.history.back();
    }
  }, [detailId, products.length, detailProduct]);

  // When the detail page is mounted, render JUST the detail (no list chrome).
  // Desktop: the detail carries its own full-width workspace shell, so skip the
  // 640px mobile column wrapper.
  if (detailProduct) {
    const detail = (
      <AdminProductDetail
        product={detailProduct}
        allProducts={products}
        insightsLog={insightsLog}
        receivePrefill={receivePrefill && receivePrefill.productId === detailProduct.id && prefillIsFresh(receivePrefill, serverNowMs()) ? receivePrefill : null}
        onPrefillConsumed={() => setReceivePrefill(null)}
        onBack={() => window.history.back()}
      />
    );
    if (isWide) return detail;
    return (
      <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:640, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
        {detail}
      </div>
    );
  }

  // Section toggle (Products ↔ Categories ↔ Missing Prices) — the AI tabs live in AI Studio now.
  // NO count badges here (owner call 2026-08-28): on a phone the numbers
  // spilled outside the chips. The counts still live on the desktop rail.
  const sectionToggle = (
    <div style={{ display:"flex", flexWrap:"wrap", gap:8, padding:"0 14px 4px" }}>
      {[["products","Products"],["all-products","All products"],...(showBrandCheck ? [["brand-check","Brand Check"]] : []),["assign-categories","Assign"],["review-categories","Categories"],["missing-prices","Missing Prices"],["bulk-pricing","Pricing"],["specials","Specials"],["taxonomy","Taxonomy"]]
        .map(([val, label]) => {
        const on = adminSection === val;
        return (
          <button key={val} onClick={() => setAdminSection(val)}
            style={{ flex:"1 1 88px", minWidth:88, background: on ? "#4A7FFF" : "rgba(255,255,255,.05)", color: on ? "#fff" : "rgba(255,255,255,.6)", border:"1px solid "+(on ? "#4A7FFF" : "rgba(255,255,255,.1)"), borderRadius:10, padding:"9px 6px", fontSize:13, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}>
            {label}
          </button>
        );
      })}
    </div>
  );

  // Shared admin chrome (was copy-pasted across the four tab branches).
  const ADMIN_WRAP = { minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:640, margin:"0 auto", overflowX:"hidden", paddingBottom:40 };
  const adminTopBar = (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 12px" }}>
      <div onClick={onExit} style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.1)", borderRadius:10, padding:"8px 14px", fontSize:12, color:"rgba(255,255,255,.7)", cursor:"pointer" }}>← Switch View</div>
      <div style={{ textAlign:"center" }}>
        <div style={{ fontSize:10, color:"rgba(255,255,255,.4)", letterSpacing:"0.5px" }}>Viewing as:</div>
        <div style={{ fontSize:15, fontWeight:700, color:"#4A7FFF", letterSpacing:"0.5px" }}>ADMIN</div>
      </div>
      <div style={{ width:90 }}/>
    </div>
  );
  // A review tab (Names / Photos / Categories) is the same shell: wrapper → top bar
  // → section toggle → the tab body.
  const reviewShell = (tab) => (
    <div style={ADMIN_WRAP}>
      {adminTopBar}
      <div style={{ height:6 }}/>
      {sectionToggle}
      <div style={{ height:10 }}/>
      {tab}
    </div>
  );

  // Products body — header + add form + type filter + search + list + print sheet.
  // Shared by the mobile column and the desktop main pane.
  const productsBody = (
    <>
      <div>
        {/* PRODUCTS HEADER ROW */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"16px 14px 12px" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:20, fontWeight:700, color:"#fff" }}>Products</span>
            <span style={{ background:"rgba(60,110,255,.15)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:700, padding:"3px 10px", borderRadius:12 }}>{products.length}</span>
            {/* ── THE BYPASS RATE, WHERE IT CAN BE ACTED ON ──────────────────
                Shown next to the product count, in the screen where products are
                added — so a climbing exemption rate is visible to the people
                creating them, not buried in a report nobody opens. Amber past
                10%: at that point the bypass has stopped being the exception. */}
            {styleCodeStats.exempt > 0 && (
              <span title={Object.entries(styleCodeStats.exemptByReason)
                            .map(([r, n]) => `${r}: ${n}`).join("  ·  ")}
                    style={{ background: styleCodeStats.exemptPct >= 10 ? "rgba(251,191,36,.15)" : "rgba(255,255,255,.06)",
                             border: `1px solid ${styleCodeStats.exemptPct >= 10 ? "rgba(251,191,36,.45)" : "rgba(255,255,255,.12)"}`,
                             color: styleCodeStats.exemptPct >= 10 ? "#FBBF24" : "rgba(233,238,255,.55)",
                             fontSize:11, fontWeight:700, padding:"3px 9px", borderRadius:12, cursor:"help" }}>
                {styleCodeStats.exempt} no-code ({styleCodeStats.exemptPct}%)
              </span>
            )}
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <button onClick={() => setShowAdd(!showAdd)} style={{ background:"#4A7FFF", color:"#fff", border:"none", borderRadius:10, padding:"10px 18px", fontSize:13, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", gap:6, boxShadow:"0 0 14px rgba(60,110,255,.3)" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Product
            </button>
          </div>
        </div>


        <div style={{ padding:"0 14px" }}>

      {/* ── STEP 0: WHAT ARE YOU ADDING? ──────────────────────────────────
          Category first. It is the one answer that decides everything after it
          — sizes, refill behaviour, POS behaviour, and whether a style code is
          asked for at all. The gate used to run BEFORE this, which made every
          non-sneaker product impossible to create. */}
      {showAdd && !categoryChosen && (
        <CategoryFirstStep
          taxonomy={taxonomy}
          taxonomySource={taxonomySource}
          value={form.categoryKey}
          onChange={selectCategory}
          enforced={styleCodeConfig.enforced}
          configReady={styleCodeConfig.ready}
          onCancel={() => { setShowAdd(false); setCategoryChosen(false); }}
          onContinue={() => {
            setCategoryChosen(true);
            // NOT ENFORCED → straight to the product form, no gate and no
            // style-code fields, exactly as before this feature existed.
            if (!isCategoryEnforced(form.categoryKey, styleCodeConfig.enforced)) {
              setIntake({ styleCode: "", styleCodeNormalised: "", exempt: null,
                          suggestedName: "", suggestedBrand: null, suggestedImageUrl: null, model: null });
            }
          }}
        />
      )}

      {/* ── STEP 1: THE STYLE CODE GATE — enforced categories only ─────────
          Confirming a catalogue match prefills name / brand / image; rejecting
          keeps the code and opens a blank form. Category is already chosen and
          is never inferred from the code — Nike apparel prints the same format
          as Nike footwear. */}
      {showAdd && categoryChosen && !intake && (
        <StyleCodeGate
          products={products}
          onCancel={() => { setShowAdd(false); setCategoryChosen(false); }}
          onAddStock={(productId) => {
            setShowAdd(false); setIntake(null); setCategoryChosen(false);
            if (productId) window.location.hash = "product/" + productId;
          }}
          onProceed={(payload) => {
            setIntake(payload);
            if (payload.suggestedName) setForm((f) => ({ ...f, name: payload.suggestedName }));
          }}
        />
      )}

      {showAdd && intake && (
        <NewProductForm
          styleCode={intake.styleCode}
          suggestedImageUrl={intake.suggestedImageUrl}
          onChangeStyleCode={() => setIntake(null)}
          form={form} setForm={setForm}
          taxonomy={taxonomy} taxonomySource={taxonomySource}
          selectedCat={selectedCat} formSizes={formSizes} formOneSize={formOneSize}
          formIsClothing={formIsClothing}
          selectCategory={selectCategory} toggleHub={toggleHub} toggleShoebox={toggleShoebox}
          recvQtys={recvQtys} setRecvQtys={setRecvQtys}
          recvLoc={recvLoc} setRecvLoc={setRecvLoc} recvRegistry={recvRegistry}
          fileInputRef={fileInputRef} handleImageUpload={handleImageUpload} onGuidedPhoto={handleGuidedPhoto}
          products={products}
          isPerfume={formIsPerfume}
          nameSuggestions={
            <DuplicateSuggestPanel
              typed={form.name}
              products={products}
              locationIds={dupLocationIds}
              onPick={(p) => {
                if (!p?.id) return;
                // Everything already typed travels with them. Sizes are filtered
                // against the TARGET product on arrival (splitPrefillSizes), and
                // anything it cannot hold is named on screen rather than dropped.
                setReceivePrefill({ productId: p.id, loc: recvLoc, qtys: recvQtys, at: serverNowMs() });
                setShowAdd(false); setIntake(null); setCategoryChosen(false);
                window.location.hash = "product/" + p.id;
              }}

            />
          }
          onCapturePrintedBarcode={(code) => setForm((f) => ({ ...f, printedBarcode: code, printedBarcodeAuto: false }))}
          onClearPrintedBarcode={() => setForm((f) => ({ ...f, printedBarcode: null }))}
          onUseAutoBarcode={useAutoBarcode}
          saving={saving} saveAttempted={saveAttempted} onSave={addProduct}
        />
      )}

      {/* CATEGORY TABS — one per real top-level category (+ Uncategorized when
          needed). Wraps to a second row on narrow screens so longer labels
          ("Accessories") stay readable. */}
      <div style={{ display:"flex", flexWrap:"wrap", background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:3, gap:2, marginBottom:14 }}>
        {categoryTabs.map(([val, label, count]) => {
          const on = typeFilter === val;
          return (
            <button key={val} onClick={() => setTypeFilter(val)}
              style={{ flex:"1 1 78px", minWidth:78, padding:"8px 6px", borderRadius:9, border:"none", cursor:"pointer", fontSize:13, fontWeight:700,
                       background: on ? "rgba(60,110,255,.25)" : "transparent",
                       color: on ? "#fff" : "rgba(255,255,255,.5)",
                       boxShadow: on ? "0 0 6px rgba(60,110,255,.35)" : "none" }}>
              {label} <span style={{ opacity:.7, fontWeight:600 }}>({count})</span>
            </button>
          );
        })}
      </div>

      {/* Products the form has handed over and the server is finishing. */}
      <SavingProductsList onFix={onFixDraft} onReceived={onDraftReceived} />
      {/* Saved products whose background steps are overdue — for a person (S25-FASTSAVE). */}
      <SaveIssuesList />

      {/* PRODUCT SEARCH BAR (Phase 12A) */}
      <div style={{ marginBottom:14 }}>
        <input
          placeholder="Search name, code or photo number…"
          value={productSearch}
          onChange={e => setProductSearch(e.target.value)}
          style={{ ...inputStyle, fontSize:16, padding:"10px 14px" }}
        />
      </div>

      {/* CLEAN PRODUCT LIST — each row is a navigation target (taps push
          #product/{id} via AdminProductRow). All edit affordances moved to
          AdminProductDetail. */}
      <div>
        {filteredProducts.length === 0 && (
          <div style={{ textAlign:"center", color:"#555", padding:"2.5rem 1rem", fontSize:"0.9rem" }}>
            {productSearch.trim() ? "No products match your search." : `No ${typeFilter} products yet. Add one above.`}
          </div>
        )}
        <div style={isWide ? { display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(320px, 1fr))", gap:10, alignItems:"start" } : undefined}>
          {productRows}
        </div>
      </div>
      <div style={{ height:20 }}/>
        </div>
      </div>

      {/* Initial Distribution Wizard — after a new-product save with opening
          stock at Central. Closing it (skip or done) opens the print sheet. */}
      {distribProduct && (
        <InitialDistributionWizard
          product={distribProduct}
          // The no-label rule is stated HERE, not left to depend on
          // lastReceived being null. A product that carries the barcode
          // printed on its own box never gets a print sheet: opening one calls
          // ensureBarcodes, which would mint exactly the shop code this
          // feature exists to avoid. (CodeRabbit, PR #340.)
          onClose={() => {
            setDistribProduct(null);
            if (!distribUsesPrintedBarcode) setPrintOpen(true);
          }}
        />
      )}
      {/* Inline Print-barcodes sheet (#73), surfaced after a save with opening
          stock. Lives here (not in the unmounting New Product form) so it persists. */}
      {printOpen && lastReceived && (
        <BarcodePrint
          product={{ id: lastReceived.productId, name: lastReceived.productName, photoUrl: lastReceived.photoUrl }}
          items={lastReceived.items}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — rail of sections + titled main pane.
  //    Handles both admin sections; mobile keeps the single column below. ──
  if (isWide) {
    const NAV = [["products", "Products", products.length], ["all-products", "All products", 0], ...(showBrandCheck ? [["brand-check", "Brand Check", brandCheckCount]] : []), ["assign-categories", "Assign Categories", assignCategoryCount], ["review-categories", "Categories", pendingCategoryCount], ["missing-prices", "Missing Prices", missingPriceCount], ["bulk-pricing", "Bulk Pricing", 0], ["specials", "Specials", 0], ["taxonomy", "Taxonomy", 0]];
    const navItem = ([key, label, count]) => {
      const on = adminSection === key;
      return (
        <button key={key} onClick={() => setAdminSection(key)}
          style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                   background: on ? "rgba(74,127,255,.13)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition:"background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0, opacity:.9 }}>
            {key === "products"
              ? <><path d="M20 7h-9M20 12h-9M20 17h-9" /><circle cx="4" cy="7" r="1.6" /><circle cx="4" cy="12" r="1.6" /><circle cx="4" cy="17" r="1.6" /></>
              : key === "assign-categories"
              ? <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>
              : key === "review-categories"
              ? <><path d="M3 7h4l2 3h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" /></>
              : key === "bulk-pricing"
              ? <><path d="M20.59 13.41 12 22l-8.59-8.59A2 2 0 0 1 3 12V4a1 1 0 0 1 1-1h8a2 2 0 0 1 1.41.59L22 12z" /><circle cx="7.5" cy="7.5" r="1.2" /></>
              : key === "specials"
              ? <><line x1="19" y1="5" x2="5" y2="19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></>
              : <><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></>}
          </svg>
          <span style={{ flex:1 }}>{label}</span>
          {count > 0 && (
            <span style={{ background: on ? "rgba(74,127,255,.3)" : key === "missing-prices" ? "rgba(251,191,36,.15)" : "rgba(255,255,255,.06)", color: on ? "#fff" : key === "missing-prices" ? "#FBBF24" : "rgba(233,238,255,.5)", fontSize:11, fontWeight:800, minWidth:20, textAlign:"center", borderRadius:999, padding:"1px 6px", fontVariantNumeric:"tabular-nums" }}>{count}</span>
          )}
        </button>
      );
    };
    const title = adminSection === "all-products" ? "All products"
      : adminSection === "brand-check" ? "Brand Check"
      : adminSection === "assign-categories" ? "Assign Categories"
      : adminSection === "review-categories" ? "Categories"
      : adminSection === "missing-prices" ? "Missing Prices"
      : adminSection === "bulk-pricing" ? "Bulk Pricing"
      : adminSection === "specials" ? "Specials"
      : adminSection === "taxonomy" ? "Taxonomy" : "Products";
    const subtitle = adminSection === "all-products"
      ? "Every product. Mark which ones are Concrete-only (sold on the Concrete website only)."
      : adminSection === "brand-check"
      ? "New and re-marked products waiting for a brand check."
      : adminSection === "assign-categories"
      ? "Give every product its real category. Nothing else changes."
      : adminSection === "review-categories"
      ? "Sort uncategorised products into the browse tree."
      : adminSection === "missing-prices"
      ? "Products without a selling price — assign prices immediately."
      : adminSection === "bulk-pricing"
      ? "Reprice many products at once — fixed values or a percentage, previewed and undoable."
      : adminSection === "specials"
      ? "Run specials: the till charges the sale price; the normal price comes back exactly when you end it."
      : adminSection === "taxonomy"
      ? "Add sizes to a size run, and add categories — no code change, live everywhere at once."
      : "Add products, set sizes & pricing, and manage the catalogue.";
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:6 }}>&larr; Exit</button>
          <button onClick={() => { setAdminSection("products"); setShowAdd(true); }}
            style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:7, background:"rgba(74,127,255,.14)", border:"1px solid rgba(74,127,255,.4)", color:"#9DBCFF", borderRadius:10, padding:"10px 12px", fontSize:12.5, fontWeight:700, cursor:"pointer", fontFamily:FONT, marginBottom:8 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New product
          </button>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"6px 9px", fontWeight:700 }}>Manage</div>
          {NAV.map(navItem)}
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color:"#9DBCFF", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{products.length}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>Products</div>
            </div>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: pendingCategoryCount ? "#FBBF24" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{pendingCategoryCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>To sort</div>
            </div>
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 16px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{title}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>{subtitle}</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"18px 30px 48px" }}>
            <div style={{ maxWidth:1160, margin:"0 auto" }}>
              {adminSection === "all-products" ? <AllProductsList products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />
                : adminSection === "brand-check" && showBrandCheck ? <BrandCheckTab products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />
                : adminSection === "assign-categories" ? <AssignCategoriesTab products={products} registry={taxonomy} />
                : adminSection === "review-categories" ? <AdminReviewCategoriesTab products={products} />
                : adminSection === "missing-prices" ? <MissingPricesTab products={products} />
                : adminSection === "bulk-pricing" ? <BulkPricingTab products={products} />
                : adminSection === "specials" ? <SpecialsTab products={products} />
                : adminSection === "taxonomy" ? <TaxonomyTab registry={taxonomy} source={taxonomySource} />
                : productsBody}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (adminSection === "all-products") return reviewShell(<AllProductsList products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />);
  if (adminSection === "brand-check" && showBrandCheck) return reviewShell(<BrandCheckTab products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />);
  if (adminSection === "assign-categories") return reviewShell(<AssignCategoriesTab products={products} registry={taxonomy} />);
  if (adminSection === "review-categories") return reviewShell(<AdminReviewCategoriesTab products={products} />);
  if (adminSection === "missing-prices") return reviewShell(<MissingPricesTab products={products} />);
  if (adminSection === "bulk-pricing") return reviewShell(<BulkPricingTab products={products} />);
  if (adminSection === "specials") return reviewShell(<SpecialsTab products={products} />);
  if (adminSection === "taxonomy") return reviewShell(<TaxonomyTab registry={taxonomy} source={taxonomySource} />);

  return (
    <div style={ADMIN_WRAP}>
      {/* TOP BAR with Switch View */}
      {adminTopBar}

      {/* ADMIN HERO IMAGE */}
      <div style={{ position:"relative", height:200, overflow:"hidden" }}>
        <img src="/hero/admin.jpg" alt="Admin Panel" style={{ position:"absolute", top:0, left:0, width:"100%", height:"100%", objectFit:"cover", objectPosition:"left center" }}/>
        <div style={{ position:"absolute", bottom:0, left:0, right:0, height:70, background:"linear-gradient(transparent,#000)" }}/>
      </div>

      <div style={{ height:12 }}/>
      {sectionToggle}

      {productsBody}
    </div>
  );
}
/*@lifted core26: AdminProductRow, setProductTypeCall (engine/core.jsx)*/
const setProductNameCall = httpsCallable(functions, "setProductName");

function AdminProductDetail({ product: listProduct, allProducts = [], insightsLog, receivePrefill = null, onPrefillConsumed, onBack }) {/*@lifted useProductDetailEngine (engine/productDetail.jsx)*/
  const {
    product, saveError, setSaveError, isClothing, productSizes, productHubs, isWide, sizeChoices, galleryView, setGalleryView, photos, extras, identity,
    nameExtras, fileRef, photoUploading, handlePhotoFile, removePhoto, canUndoPhoto, undoPhoto, recapture, savingPrintedBarcode, indexWarning,
    indexCheck, printedCode, savePrintedBarcode, clearPrintedBarcode, isSneakerForBox, boxFileRef, boxUploading, handleBoxFile, removeBoxPhoto, typeBusy,
    setType, toggleSize, toggleHub, stockPriceDraft, setStockPriceDraft, retailPriceDraft, setRetailPriceDraft, priceSaving, savePrice, toggleShoebox,
    handleDelete, activity, recvOpen, setRecvOpen, recvQtys, setRecvQtys, recvLoc, setRecvLoc, prefillDropped, recvBusy, recvMsg, lastReceived,
    printOpen, setPrintOpen, distribOpen, setDistribOpen, recvRegistry, doReceive, sectionTitle, card, cardInner,
  } = useProductDetailEngine({ product: listProduct, allProducts, insightsLog, receivePrefill, onPrefillConsumed, onBack });/*@back*/

  // Section cards — shared by the mobile column and the desktop two-column flow.
  const detailSections = (
    <>
      <div style={{ breakInside:"avoid" }}>
      {/* PHOTO */}
      <div style={sectionTitle}>Photo{photos.length > 1 ? ` · ${photos.length}` : ""}</div>
      <div style={card}>
        <div style={{ ...cardInner, display:"flex", alignItems:"center", gap:14 }}>
          <div onClick={photos.length ? () => setGalleryView(photos) : undefined}
               title={photos.length > 1 ? `View ${photos.length} photos` : (photos.length ? "View photo" : undefined)}
               style={{ cursor: photos.length ? "zoom-in" : "default" }}>
            <ProductPhoto productId={product.id} product={product} url={product.photoUrl} photo={product.photo} size={140} radius={12} full/>
          </div>
          <div style={{ flex:1, display:"flex", flexDirection:"column", gap:8 }}>
            <input ref={fileRef} type="file" accept="image/*" onChange={handlePhotoFile} style={{ display:"none" }} />
            <button onClick={() => fileRef.current?.click()} disabled={photoUploading}
                    style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:14, fontWeight:600, padding:"10px 14px", borderRadius:10, cursor: photoUploading ? "not-allowed" : "pointer", textAlign:"center", opacity: photoUploading ? 0.5 : 1 }}>
              {photoUploading ? "Uploading…" : "Replace photo"}
            </button>
            {product.photoUrl && (
              <button onClick={removePhoto} disabled={photoUploading}
                      style={{ background:"rgba(180,40,40,.08)", border:"1px solid rgba(180,40,40,.25)", color:"#FF8888", fontSize:14, fontWeight:600, padding:"10px 14px", borderRadius:10, cursor: photoUploading ? "not-allowed" : "pointer", textAlign:"center", opacity: photoUploading ? 0.5 : 1 }}>
                Remove photo
              </button>
            )}
            {canUndoPhoto && (
              <button onClick={undoPhoto} disabled={photoUploading} title="Put the previous photo back"
                      style={{ background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.18)", color:"rgba(255,255,255,.8)", fontSize:14, fontWeight:600, padding:"10px 14px", borderRadius:10, cursor: photoUploading ? "not-allowed" : "pointer", textAlign:"center", opacity: photoUploading ? 0.5 : 1 }}>
                ↶ Undo photo
              </button>
            )}
          </div>
        </div>
        {extras.length > 0 && (
          <div style={{ ...cardInner, paddingTop:0, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            <span style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.35)", letterSpacing:1 }}>EXTRA ANGLES</span>
            {extras.map((u, k) => (
              <img key={u} src={u} alt="" onClick={() => setGalleryView(photos.length ? photos : [u])}
                   style={{ width:46, height:46, objectFit:"cover", borderRadius:9, background:"#fff", border:"1px solid rgba(255,255,255,.12)", cursor:"zoom-in" }} />
            ))}
          </div>
        )}
        {/* BOX PHOTO — sneakers only. Attached automatically to house-style AI
            re-shoots so the generated scene shows the REAL retail box. */}
        {isSneakerForBox && (
          <div style={{ ...cardInner, display:"flex", alignItems:"center", gap:10, borderTop:"1px solid rgba(255,255,255,.05)", paddingTop:12 }}>
            {product.photoBoxUrl
              ? <img src={product.photoBoxUrl} alt="Box" onClick={() => setGalleryView([product.photoBoxUrl])}
                     style={{ width:46, height:46, objectFit:"cover", borderRadius:9, background:"#fff", border:"1px solid rgba(255,255,255,.12)", cursor:"zoom-in", flexShrink:0 }}/>
              : <span style={{ width:46, height:46, borderRadius:9, border:"1px dashed rgba(255,255,255,.22)", color:"rgba(255,255,255,.28)", fontSize:16, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>▣</span>}
            <span style={{ flex:1, minWidth:0 }}>
              <span style={{ display:"block", fontSize:12.5, fontWeight:600, color:"rgba(255,255,255,.8)" }}>Box photo</span>
              <span style={{ display:"block", fontSize:10.5, color:"rgba(255,255,255,.4)", marginTop:1 }}>Used by AI house-style shots to show the real retail box.</span>
            </span>
            <input ref={boxFileRef} type="file" accept="image/*" onChange={handleBoxFile} style={{ display:"none" }}/>
            <button onClick={() => boxFileRef.current?.click()} disabled={boxUploading}
                    style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor: boxUploading ? "not-allowed" : "pointer", opacity: boxUploading ? 0.5 : 1, flexShrink:0 }}>
              {boxUploading ? "Uploading…" : product.photoBoxUrl ? "Replace" : "＋ Add"}
            </button>
            {product.photoBoxUrl && (
              <button onClick={removeBoxPhoto} disabled={boxUploading}
                      style={{ background:"transparent", border:"1px solid rgba(180,40,40,.25)", color:"#FF8888", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor: boxUploading ? "not-allowed" : "pointer", flexShrink:0 }}>
                Remove
              </button>
            )}
          </div>
        )}
        {/* FIND BOX / UPLOAD BOX (S38-BOXFIX, 6 Dec 2026): the brand box library's box for this shoe, or a photo of
            its box (saved here and, if ticked, for every shoe of the brand). Never the product's own photo. */}
        {hasBoxTools(product) && product.id && (
          <div data-testid="product-boxtools" style={{ ...cardInner, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", paddingTop:4 }}>
            <FindBox r={{ pid: product.id, name: product.name }} kind={boxKindOf(product)} api={productBoxApi} style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor:"pointer" }} />
            <UploadBox pid={product.id} kind={boxKindOf(product)} api={productBoxApi} style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor:"pointer" }} />
          </div>
        )}
      </div>
      {galleryView && <GalleryLightbox photos={galleryView} onClose={() => setGalleryView(null)} />}

      {/* NAME */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Name</div>
      <div style={card}>
        <div style={cardInner}>
          <ProductNameEditor key={product.id} product={product} allProducts={allProducts} call={setProductNameCall}
                             deviceId={getDeviceId()} buildExtras={nameExtras}
                             beforeSave={() => seedSearchIdentityFrom(product)} />
        </div>
      </div>

      {/* STYLE CODE AND LABEL ALIASES ─────────────────────────────────────
          Owner spec 2026-08-23: the code has to be readable off the product
          page, not only off the label, so a code can be read here and its twin
          found in the merge search. Every code this product answers to — its
          own field, its /style_code_index claim, sibling claims and code
          aliases — plus every label wording filed against it. Each chip copies
          itself in one tap. Read-only: this page never files an identity, the
          register and count passes do. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Style code</div>
      <div style={card}>
        <div style={cardInner}>
          <IdentityLine {...identityFor(product, identity.map)}
                        emptyText={identity.ready ? "No style code, claim or label alias on record" : "Loading…"} />
        </div>
      </div>

      {/* TYPE */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Type</div>
      <div style={card}>
        <div style={{ display:"flex", padding:"6px" }}>
          {[["sneaker","Sneaker"],["clothing","Clothing"]].map(([val, label]) => {
            const on = (product.productType || "sneaker") === val;
            return (
              <button key={val} onClick={() => setType(val)} disabled={typeBusy}
                      style={{ flex:1, padding:"10px 0", borderRadius:10, border:"none", cursor: typeBusy ? "default" : "pointer", fontSize:14, fontWeight:600, opacity: typeBusy ? 0.6 : 1,
                               background: on ? "rgba(60,110,255,.18)" : "transparent",
                               color: on ? "#4A7FFF" : "rgba(255,255,255,.55)" }}>
                {label}
              </button>
            );
          })}
        </div>
        <div style={{ padding:"0 12px 10px", fontSize:11.5, color:"rgba(255,255,255,.4)", lineHeight:1.4 }}>
          {typeBusy ? "Changing…" : "A product with stock or sales can only change Type by Junid, Jafer or MC. Every change is logged."}
        </div>
      </div>

      {/* SIZES */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Available sizes</div>
      <div style={card}>
        <div style={{ ...cardInner, display:"flex", gap:6, flexWrap:"wrap" }}>
          {sizeChoices.map(s => {
            const on = productSizes.includes(s);
            return (
              <button key={s} onClick={() => toggleSize(s)}
                      style={{ padding:"7px 14px", borderRadius:8, border:`1px solid ${on ? "#4A7FFF" : "rgba(255,255,255,.1)"}`, background: on ? "rgba(60,110,255,.18)" : "rgba(255,255,255,.03)", color: on ? "#4A7FFF" : "rgba(255,255,255,.7)", cursor:"pointer", fontSize:13, fontWeight:600 }}><SizeTag size={s} item={product} /></button>
            );
          })}
        </div>
      </div>

      {/* RECEIVE STOCK (restock existing) — Stock rework. Optional per-size
          receive into a chosen location for a re-order; independent of the edits
          above, never required. Mirrors the product-add opening-stock section. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Receive stock</div>
      <div style={card}>
        <div style={cardInner}>
          <button onClick={() => setRecvOpen(o => !o)}
            style={{ display:"flex", alignItems:"center", gap:8, width:"100%", textAlign:"left", background:"transparent", border:"none", color:"#bbb", cursor:"pointer", fontSize:13, fontWeight:600, padding:0 }}>
            <span style={{ color:"#6A9FFF", transform: recvOpen ? "rotate(90deg)" : "none", transition:"transform .15s", display:"inline-block" }}>▸</span>
            Add re-order quantities <span style={{ color:"#555", fontWeight:500, fontStyle:"italic" }}>· optional</span>
          </button>
          {recvOpen && (
            <div style={{ marginTop:14 }}>
              {/* Destination — required, no default. Must be picked before receiving. */}
              <div style={{ marginBottom:12 }}>
                <div style={{ fontSize:11, color:"#888", textTransform:"uppercase", letterSpacing:".04em", marginBottom:4 }}>Receive into <span style={{ color:"#F87171" }}>*required</span></div>
                <LocationPicker registry={recvRegistry} value={recvLoc} onChange={setRecvLoc} filter={transferTargets} />
              </div>
              {productSizes.length === 0 ? (
                <div style={{ color:"#666", fontSize:13 }}>Add sizes above first.</div>
              ) : (
                <SizeQtyGrid sizes={sizeChoices.filter(s => productSizes.includes(s))} values={recvQtys} onChange={(s, v) => setRecvQtys(q => ({ ...q, [s]: v }))} />
              )}
              <button onClick={doReceive} disabled={recvBusy || !recvLoc}
                style={{ ...bBlue, padding:"0.55rem 1.25rem", marginTop:14, opacity: (recvBusy || !recvLoc) ? 0.5 : 1 }}>
                {recvBusy ? "Receiving…" : recvLoc ? `Receive into ${labelFor(recvLoc, recvRegistry)}` : "Pick a destination first"}
              </button>
              {prefillDropped.length > 0 && (
                <div style={{ marginTop:10, fontSize:12.5, fontWeight:600, color:"#FBBF24", lineHeight:1.5 }}>
                  {prefillDropped.join(", ")} could not be carried over — this product does not have {prefillDropped.length === 1 ? "that size" : "those sizes"}.
                  Add {prefillDropped.length === 1 ? "it" : "them"} to its size list above first if it should.
                </div>
              )}
              {recvMsg && <div style={{ marginTop:10, fontSize:12.5, fontWeight:600, color: recvMsg.ok ? "#4ADE80" : "#FF9B9B" }}>{recvMsg.text}</div>}
              <div style={{ fontSize:11, color:"#666", marginTop:8 }}>
                Posts <span style={{ color:"#4ADE80" }}>received</span> movements; changes nothing else on this product.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PRICING — POS Phase 2. Two optional ZAR price inputs (saved on blur)
          plus a shoebox checkbox. Blank input is allowed and writes null. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Pricing (ZAR)</div>
      <div style={card}>
        <div style={{ display:"flex", padding:"0", borderBottom:"1px solid rgba(255,255,255,.06)" }}>
          <div style={{ flex:1, padding:"14px 16px", borderRight:"1px solid rgba(255,255,255,.06)" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>Stock Price</div>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="—"
                   value={stockPriceDraft} disabled={priceSaving}
                   onChange={e => setStockPriceDraft(e.target.value)}
                   onBlur={() => savePrice("stockPrice", stockPriceDraft)}
                   onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                   style={{ width:"100%", background:"transparent", border:"none", outline:"none", color:"#fff", fontSize:17, fontWeight:500, padding:0, fontFamily:"inherit" }}/>
          </div>
          <div style={{ flex:1, padding:"14px 16px" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>Retail Price</div>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="—"
                   value={retailPriceDraft} disabled={priceSaving}
                   onChange={e => setRetailPriceDraft(e.target.value)}
                   onBlur={() => savePrice("retailPrice", retailPriceDraft)}
                   onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                   style={{ width:"100%", background:"transparent", border:"none", outline:"none", color:"#fff", fontSize:17, fontWeight:500, padding:0, fontFamily:"inherit" }}/>
          </div>
        </div>
        <div style={{ padding:"0 16px" }}><PriceFlag pid={product.id} categoryKey={product.categoryKey} stockPrice={stockPriceDraft} retailPrice={retailPriceDraft} /></div>
        {/* Shoebox option — sneakers only; clothing never ships with one. */}
        {!isClothing && (
        <div onClick={toggleShoebox}
             style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"14px 16px", cursor:"pointer" }}>
          <div style={{ fontSize:15, color:"#fff", fontWeight:500 }}>Shoebox option</div>
          <div style={{
            width:24, height:24, borderRadius:6,
            background: product.hasShoeBoxOption === true ? "#4A7FFF" : "rgba(255,255,255,.06)",
            border:     product.hasShoeBoxOption === true ? "none" : "1px solid rgba(255,255,255,.18)",
            display:"flex", alignItems:"center", justifyContent:"center",
          }}>
            {product.hasShoeBoxOption === true && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
            )}
          </div>
        </div>
        )}
      </div>

      {/* IDENTIFIERS — POS Phase 2 (scanner workflow). Read-only display of
          the sku + barcode auto-assigned at create time. Editing is
          intentionally not exposed: a manual change would break the
          sequential invariant the POS scanner workflow depends on. Legacy
          products that pre-date the backfill render "—" until PR B runs. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Identifiers</div>
      <div style={card}>
        <div style={{ display:"flex", padding:"0" }}>
          <div style={{ flex:1, padding:"14px 16px", borderRight:"1px solid rgba(255,255,255,.06)" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>Barcode</div>
            <div style={{ color:"#fff", fontSize:17, fontWeight:500, fontFamily:"'SF Mono', Menlo, monospace" }}>
              {(typeof product.barcode === "string" && product.barcode.trim().length > 0) ? product.barcode : "—"}
            </div>
          </div>
          <div style={{ flex:1, padding:"14px 16px" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>SKU</div>
            <div style={{ color:"#fff", fontSize:17, fontWeight:500, fontFamily:"'SF Mono', Menlo, monospace" }}>
              {(typeof product.sku === "string" && product.sku.trim().length > 0) ? product.sku : "—"}
            </div>
          </div>
        </div>
        {/* ── THE PRINTED BARCODE — PERFUME ONLY ─────────────────────────────
            Perfume that pre-dates this feature already has an auto-generated
            shop code; capturing the manufacturer's EAN here ADDS a second
            /barcodes entry pointing at the same product and size. The shop code
            is never removed or replaced, so labels already stuck on stock keep
            scanning, and either number resolves to this product. */}
        {isPerfume(product) && (
          <div style={{ borderTop:"1px solid rgba(255,255,255,.06)", padding:"14px 16px" }}>
            {indexWarning && (
              <div style={{ marginBottom:10, background:"rgba(248,113,113,.09)", border:"1px solid rgba(248,113,113,.4)",
                            borderRadius:11, padding:"10px 12px", fontSize:12.5, color:"#FFC9C9", lineHeight:1.5 }}>
                ⚠️ {indexWarning}
              </div>
            )}
            <PrintedBarcodeCapture
              productId={product.id}
              products={allProducts}
              value={(recapture || !printedCode) ? null : printedCode}
              busy={savingPrintedBarcode}
              onCapture={savePrintedBarcode}
              onClear={clearPrintedBarcode}
            />
          </div>
        )}
      </div>

      {/* HUBS — iOS-style grouped list */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Hubs</div>
      <div style={card}>
        {/* Sections: every hub in the network registry (Hub 3 serves Pine and Concrete). */}
        {warehouseHubGroups(currentNetwork()).flatMap((g) => g.items).filter((h) => h.id !== TRIAL_HUB).map(({ id: val, label }, i) => {
          const disabled = isClothing && val === "hub1";
          const on       = productHubs.includes(val) && !disabled;
          const isLast   = i === 2;
          return (
            <div key={val}>
              <div onClick={() => !disabled && toggleHub(val)}
                   style={{
                     display:"flex", alignItems:"center", justifyContent:"space-between",
                     padding:"14px 16px",
                     cursor: disabled ? "not-allowed" : "pointer",
                     opacity: disabled ? 0.4 : 1,
                   }}>
                <div style={{ fontSize:15, color:"#fff", fontWeight:500 }}>{label}</div>
                <div style={{
                  width:24, height:24, borderRadius:6,
                  background: on ? "#4A7FFF" : "rgba(255,255,255,.06)",
                  border: on ? "none" : "1px solid rgba(255,255,255,.18)",
                  display:"flex", alignItems:"center", justifyContent:"center",
                }}>
                  {on && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </div>
              </div>
              {!isLast && <div style={{ height:1, background:"rgba(255,255,255,.06)", margin:"0 16px" }}/>}
            </div>
          );
        })}
      </div>
      {isClothing && (
        <div style={{ padding:"8px 18px 0", fontSize:12, color:"rgba(255,255,255,.4)", fontStyle:"italic" }}>
          Clothing cannot be stocked at Hub 1.
        </div>
      )}

      {/* DELETE */}
      <div style={{ height:1, background:"rgba(255,255,255,.08)", margin:"32px 14px 16px" }}/>
      <div style={{ padding:"0 14px 28px" }}>
        <button onClick={handleDelete}
                style={{ width:"100%", background:"rgba(220,38,38,.1)", border:"1px solid rgba(220,38,38,.35)", color:"#F87171", fontSize:15, fontWeight:600, padding:"14px", borderRadius:12, cursor:"pointer" }}>
          Delete product
        </button>
      </div>

      {/* Initial Distribution Wizard — after a receive into Central. Closing
          it (skip or done) opens the print sheet. */}
      {distribOpen && (
        <InitialDistributionWizard
          product={product}
          // Same no-label rule, stated explicitly here too: a product carrying
          // the barcode printed on its box never gets a print sheet, because
          // opening one mints a shop code via ensureBarcodes.
          onClose={() => {
            setDistribOpen(false);
            // Re-decided HERE, from the status as it stands NOW — the product
            // may have changed in another session while the wizard was open.
            if (!labelIsRedundant(printedCode, indexCheck)) setPrintOpen(true);
          }}
        />
      )}
      {/* Inline Print-barcodes sheet (#73), surfaced after a re-order receive. */}
      {printOpen && lastReceived && (
        <BarcodePrint
          product={{ id: lastReceived.productId, name: lastReceived.productName, photoUrl: lastReceived.photoUrl }}
          items={lastReceived.items}
          onClose={() => setPrintOpen(false)}
        />
      )}
      </div>
    </>
  );
  // Two-column CSS multi-column on desktop (each section kept intact via
  // break-inside), single column on mobile.
  const detailColumns = (
    <>
      {/* A save that did not land says so, in red, until the next one does. */}
      {saveError && (
        <div role="alert" data-product-save-error=""
             style={{ margin:"0 16px 12px", padding:"10px 12px", borderRadius:10, background:"rgba(248,113,113,.1)",
                      border:"1px solid rgba(248,113,113,.45)", color:"#F87171", fontSize:13.5, lineHeight:1.4,
                      display:"flex", gap:10, alignItems:"flex-start" }}>
          <span style={{ flex:1 }}>{saveError}</span>
          <button onClick={() => setSaveError(null)} aria-label="Dismiss"
                  style={{ background:"transparent", border:"none", color:"#F87171", fontSize:16, cursor:"pointer", padding:0 }}>✕</button>
        </div>
      )}
      <div style={{ columnCount: isWide ? 2 : 1, columnGap: 28 }}>
        {detailSections}
      </div>
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — rail with product summary + main pane. ──
  if (isWide) {
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"250px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 15px 18px", display:"flex", flexDirection:"column", gap:12, overflow:"auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 3px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={onBack} style={{ display:"flex", alignItems:"center", gap:7, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.65)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            All products
          </button>
          <div style={{ display:"flex", justifyContent:"center", padding:"4px 0" }}>
            <div onClick={photos.length ? () => setGalleryView(photos) : undefined} style={{ cursor: photos.length ? "zoom-in" : "default" }}>
              <ProductPhoto productId={product.id} product={product} url={product.photoUrl} photo={product.photo} size={168} radius={16} full/>
            </div>
          </div>
          <div>
            <div style={{ fontSize:15, fontWeight:800, color:"#fff", lineHeight:1.25 }}>{product.name}</div>
            <div style={{ fontSize:11.5, color:"rgba(233,238,255,.45)", marginTop:5, lineHeight:1.4 }}>{activity}</div>
          </div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            <span style={{ fontSize:10.5, fontWeight:700, color:"#9DBCFF", background:"rgba(74,127,255,.12)", border:"1px solid rgba(74,127,255,.25)", borderRadius:7, padding:"3px 9px", textTransform:"capitalize" }}>{product.productType || "sneaker"}</span>
            <span style={{ fontSize:10.5, fontWeight:700, color:"rgba(233,238,255,.6)", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", borderRadius:7, padding:"3px 9px" }}>{productSizes.length} size{productSizes.length !== 1 ? "s" : ""}</span>
            <span style={{ fontSize:10.5, fontWeight:700, color:"rgba(233,238,255,.6)", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", borderRadius:7, padding:"3px 9px" }}>{productHubs.length} hub{productHubs.length !== 1 ? "s" : ""}</span>
          </div>
          <div style={{ flex:1 }} />
          <button onClick={handleDelete} style={{ background:"rgba(220,38,38,.1)", border:"1px solid rgba(220,38,38,.35)", color:"#F87171", fontSize:12.5, fontWeight:700, padding:"10px", borderRadius:11, cursor:"pointer", fontFamily:FONT }}>Delete product</button>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 32px 16px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4, lineHeight:1.2 }}>{product.name}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>{activity}</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"14px 32px 48px" }}>
            <div style={{ maxWidth:980, margin:"0 auto" }}>
              {detailColumns}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* TOP BAR with back chevron */}
      <div style={{ padding:"44px 8px 8px", display:"flex", alignItems:"center" }}>
        <button onClick={onBack}
                style={{ display:"flex", alignItems:"center", gap:4, background:"transparent", border:"none", color:"#4A7FFF", fontSize:15, fontWeight:500, cursor:"pointer", padding:"6px 10px" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6"/>
          </svg>
          Products
        </button>
      </div>

      {/* HEADER */}
      <div style={{ padding:"4px 18px 8px" }}>
        <div style={{ fontSize:22, fontWeight:700, color:"#fff", lineHeight:1.2 }}>{product.name}</div>
        <div style={{ fontSize:13, color:"rgba(255,255,255,.45)", marginTop:6 }}>{activity}</div>
      </div>

      {detailColumns}
    </div>
  );
}

// ─── ASSISTANT VIEW ───────────────────────────────────────────────────────────
// Multi-item cart flow:
//   1. Tap product → size picker sheet → "Add to Cart"
//   2. Repeat for more items, or tap "Checkout"
//   3. Checkout sheet: review cart, enter customer details once, Place Order
//   4. One Firebase order per cart item, own order number + WA message each.
// ─── ASSISTANT: CLOTHING PRODUCT CARD (Phase 12B) ─────────────────────────────
// Renders one clothing product with per-size qty steppers. Each card owns its
// own draft qty state. Tapping "Add to Cart" reports cart lines back to the
// parent (one per non-zero size) and resets the draft to zeros.
function ClothingCard({ product, onAdd, onViewPhoto, allProducts = [] }) {
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  // Initial state: every available size starts at 0.
  const [qty, setQty] = useState(() => sizes.reduce((m, s) => (m[s] = 0, m), {}));
  // If the product's size list changes (admin edit), preserve any existing
  // counts for sizes that remain and zero out the rest.
  useEffect(() => {
    setQty(prev => sizes.reduce((m, s) => (m[s] = prev[s] || 0, m), {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes.join("|")]);

  const total = Object.values(qty).reduce((n, v) => n + (v || 0), 0);
  const bump = (sz, delta) => setQty(prev => ({ ...prev, [sz]: Math.max(0, (prev[sz] || 0) + delta) }));
  const handleAdd = () => {
    const lines = Object.entries(qty)
      .filter(([, n]) => n > 0)
      .map(([size, n]) => ({ product, size, qty: n, productType: "clothing" }));
    if (lines.length === 0) return;
    onAdd(lines);
    setQty(sizes.reduce((m, s) => (m[s] = 0, m), {}));
  };

  return (
    <div style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.06)", borderRadius:12, overflow:"hidden" }}>
      <div style={{ display:"flex", gap:12, padding:"12px 13px 0" }}>
        <div onClick={product.photoUrl && onViewPhoto ? () => onViewPhoto(productPhotos(product)) : undefined}
             title={product.photoUrl ? (product.gallery?.length ? `View ${productPhotos(product).length} photos` : "View full photo") : undefined}
             style={{ position:"relative", width:96, height:96, flexShrink:0, background:"rgba(255,255,255,.05)", borderRadius:10, overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center", cursor: product.photoUrl && onViewPhoto ? "zoom-in" : "default" }}>
          {product.photoUrl
            ? <PrimaryPhoto product={product} alt={product.name} style={{ width:"100%", height:"100%", objectFit:"cover" }}/>
            : <span style={{ fontSize:36 }}>{product.photo}</span>}
          {product.gallery?.length > 0 && (
            <span style={{ position:"absolute", bottom:5, left:5, display:"inline-flex", alignItems:"center", gap:3, background:"rgba(0,0,0,.6)", color:"#fff", fontSize:10, fontWeight:600, padding:"2px 6px", borderRadius:999 }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
              {productPhotos(product).length}
            </span>
          )}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ display:"flex", alignItems:"flex-start", gap:8, marginBottom:8 }}>
            <div style={{ flex:1, minWidth:0, fontSize:15, fontWeight:700, color:"#fff" }}>
              {product.name}{isDeactivated(product) && <DeactivatedChip small />}
            </div>
            <ProductActionsButton product={product} products={allProducts} style={{ flexShrink:0 }} />
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            {sizes.map(sz => {
              const n = qty[sz] || 0;
              return (
                <div key={sz} style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <div style={{ minWidth:42, padding:"3px 8px", borderRadius:7, background:"rgba(60,110,255,.1)", border:"1px solid rgba(60,110,255,.25)", color:BLUE_L, fontSize:12, fontWeight:700, textAlign:"center" }}><SizeTag size={sz} item={product} /></div>
                  <button onClick={() => bump(sz, -1)} disabled={n === 0}
                    style={{ width:28, height:28, borderRadius:7, border:"1px solid rgba(255,255,255,.12)", background: n === 0 ? "rgba(255,255,255,.02)" : "rgba(60,110,255,.08)", color: n === 0 ? "rgba(255,255,255,.25)" : BLUE_L, fontSize:16, fontWeight:700, cursor: n === 0 ? "not-allowed" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", lineHeight:1 }}>
                    −
                  </button>
                  <div style={{ minWidth:24, textAlign:"center", fontSize:14, fontWeight:700, color: n > 0 ? "#fff" : "rgba(255,255,255,.4)" }}>{n}</div>
                  <button onClick={() => bump(sz, 1)}
                    style={{ width:28, height:28, borderRadius:7, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.12)", color:BLUE_L, fontSize:16, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", lineHeight:1 }}>
                    +
                  </button>
                </div>
              );
            })}
            {sizes.length === 0 && (
              <div style={{ color:"rgba(255,255,255,.4)", fontSize:12, fontStyle:"italic" }}>No sizes set up for this product yet.</div>
            )}
          </div>
        </div>
      </div>
      <div style={{ padding:"10px 13px 12px" }}>
        <button onClick={handleAdd} disabled={total === 0}
          style={{ width:"100%", padding:"9px 12px", borderRadius:10, fontSize:13, fontWeight:700, cursor: total === 0 ? "not-allowed" : "pointer",
                   background: total === 0 ? "rgba(255,255,255,.03)" : "rgba(0,150,70,.2)",
                   border: total === 0 ? "1px solid rgba(255,255,255,.06)" : "1px solid rgba(0,180,80,.4)",
                   color: total === 0 ? "rgba(255,255,255,.3)" : "#4ADE80",
                   display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          {total === 0 ? "Add quantities to add" : `Add ${total} item${total !== 1 ? "s" : ""} to cart`}
        </button>
      </div>
    </div>
  );
}

// ─── SHOP STOCK (read-only) ───────────────────────────────────────────────────
// Splits the old single shop view into the three physical shops — Marathon PE,
// Trophy, Pine — each reading its OWN /stock/{shopId} location (the sellable
// store locations from the registry: marathon-pe / trophy / marathon-pine). This
// is visibility ONLY: per-size on-hand per shop, no writes, no movement logic,
// and entirely separate from the Central/Pine order-routing toggle (which is
// unchanged). Reads the same /stock cells the Set Qty / Locator / POS use, so the
// numbers can't disagree.
function ShopStockList({ shopId, products, registry }) {
  const cells = useStockCells(shopId);   // /stock/{shopId} → { pid: { size: cell } }
  const rows = useMemo(() => {
    return [...(products || [])]
      .filter(p => p && p.id && p.name && cells?.[p.id])
      .map(p => {
        const bySize = cells[p.id] || {};
        const sizes = Object.keys(bySize)
          .map(sz => ({ sz, qty: typeof bySize[sz]?.qty === "number" ? bySize[sz].qty : 0 }))
          .sort((a, b) => String(a.sz).localeCompare(String(b.sz), undefined, { numeric: true }));
        return { id: p.id, name: p.name, sizes, total: sizes.reduce((s, x) => s + x.qty, 0) };
      })
      .filter(r => r.sizes.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [cells, products]);

  if (!rows.length) {
    return (
      <div style={{ color:"rgba(255,255,255,.4)", fontSize:12.5, textAlign:"center", padding:"16px 8px" }}>
        No stock recorded at {labelFor(shopId, registry)} yet.
      </div>
    );
  }
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
      {rows.map(r => (
        <div key={r.id} style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(60,110,255,.15)", borderRadius:10, padding:"9px 11px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", marginBottom:5 }}>
            <span style={{ color:"#fff", fontSize:13, fontWeight:600 }}>{r.name}</span>
            <span style={{ color:"rgba(255,255,255,.45)", fontSize:11 }}>{r.total} on hand</span>
          </div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            {r.sizes.map(({ sz, qty }) => (
              <span key={sz} style={{ fontSize:11, color: qty > 0 ? "#fff" : "rgba(255,255,255,.35)",
                background: qty > 0 ? "rgba(60,110,255,.12)" : "rgba(255,255,255,.03)",
                border:"1px solid rgba(60,110,255,.18)", borderRadius:7, padding:"2px 7px" }}>
                <SizeTag size={sz} item={r} />: {qty}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ShopStockPanel({ products }) {
  const [open, setOpen] = useState(false);
  const registry = useLocations();
  const shops = sellableLocations(registry);   // marathon-pe, trophy, marathon-pine
  const [shopId, setShopId] = useState(() => shops[0]?.id || shopIdsOf()[0]);
  useEffect(() => {
    if (shops.length && !shops.some(s => s.id === shopId)) setShopId(shops[0].id);
  }, [shops, shopId]);

  return (
    <div style={{ padding:"0 14px 8px" }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between",
                 background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12,
                 padding:"10px 14px", color:"#fff", cursor:"pointer", fontSize:12.5, fontWeight:700 }}>
        <span>Shop stock <span style={{ color:"rgba(255,255,255,.4)", fontWeight:500 }}>· view only</span></span>
        <span style={{ color:"#6A9FFF", transform: open ? "rotate(90deg)" : "none", transition:"transform .15s" }}>▸</span>
      </button>
      {open && (
        <div style={{ marginTop:8 }}>
          {/* Three shops — the split of the old single combined view. Each reads
              its own /stock location below. */}
          <div style={{ display:"flex", justifyContent:"center", marginBottom:10 }}>
            <div style={{ display:"flex", background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:3, gap:2 }}>
              {shops.map(s => {
                const on = shopId === s.id;
                return (
                  <button key={s.id} onClick={() => setShopId(s.id)}
                    style={{ padding:"6px 16px", borderRadius:9, border:"none", cursor:"pointer", fontSize:11.5, fontWeight:700,
                             background: on ? "rgba(60,110,255,.25)" : "transparent",
                             color: on ? "#fff" : "rgba(255,255,255,.5)" }}>
                    {labelFor(s.id, registry)}
                  </button>
                );
              })}
            </div>
          </div>
          <ShopStockList shopId={shopId} products={products} registry={registry} />
        </div>
      )}
    </div>
  );
}

// ── REFILL TRACKING CARD ──────────────────────────────────────────────────────
// Read-only status view for the requesting shop. After a store places a CR
// (Clothing Refill) request the staff were "blind" — the confirmation banner is
// transient and gone on reload, and all live status lived on the warehouse side.
// This card reads the SAME /orders the warehouse resolves (customerName ===
// "Shop Refill", scoped to this shop) and surfaces each line's status so staff can
// see what's ready, what's still pending, and what the warehouse couldn't fill.
//   clothingRefillStatus:  null → Pending  ·  "available" → Ready  ·  "outOfStock" → Out of stock
const REFILL_STATUS = {
  pending: { label: "Pending",      fg: "#F5C451", bg: "rgba(245,196,81,.12)",  bd: "rgba(245,196,81,.35)" },
  ready:   { label: "Ready",        fg: "#4ADE80", bg: "rgba(74,222,128,.12)",  bd: "rgba(74,222,128,.4)"  },
  oos:     { label: "Rejected",     fg: "#FF8B8B", bg: "rgba(255,90,90,.12)",   bd: "rgba(255,90,90,.4)"   },
};
const refillStatusOf = (o) => {
  const st = o.clothingRefillStatus;
  return st === "available" ? "ready" : (st === "rejected" || st === "outOfStock") ? "oos" : "pending";
};

// One collapsible card per product (Marathon Glass, matching Source/Clothing-Sold):
// photo (tap → shared lightbox) + name + status-count chips; expand for per-size
// status rows. Waiting-on (pending) sizes first.
function RefillTrackingProductCard({ group, onViewPhoto }) {
  // Auto-open while the shop has pending lines; a manual toggle overrides until
  // the pending state CHANGES (new request / resolution), which resets the
  // override so fresh activity is never hidden behind a stale collapse.
  const [userOpen, setUserOpen] = useState(null);
  const hasPending = group.counts.pending > 0;
  useEffect(() => { setUserOpen(null); }, [hasPending]);
  const open = userOpen ?? hasPending;
  const setOpen = (fn) => setUserOpen(prev => fn(prev ?? hasPending));
  const hasPhotos = onViewPhoto && group.photos.length > 0;

  // Combine identical (size, status) lines — a shop that re-requested the same
  // size across days shows as ONE chip with the summed qty — then lay them out
  // sideways (wrap) instead of a long vertical run. Pending first, then ready,
  // then rejected.
  const combined = useMemo(() => {
    const map = new Map();
    for (const r of group.lines) {
      const key = `${r.size}__${r.status}`;
      if (!map.has(key)) map.set(key, { key, size: r.size, status: r.status, qty: 0, sent: 0, sentUnknown: false });
      const c = map.get(key);
      c.qty += r.qty;
      if (r.status === "ready") { if (r.sentQty == null) c.sentUnknown = true; else c.sent += r.sentQty; }
    }
    const rank = { pending: 0, ready: 1, oos: 2 };
    // Within a status, sizes read in run order (S, M, L… / footwear numeric),
    // never in request-arrival or lexical order — same rule as the hub queues.
    return [...map.values()].sort((a, b) =>
      (rank[a.status] - rank[b.status]) || (hubSizeRankOf(a.size) - hubSizeRankOf(b.size)));
  }, [group.lines]);
  return (
    <div style={{ background:CARD, border:"1px solid rgba(60,110,255,.45)", borderRadius:RADIUS, boxShadow:"0 0 10px rgba(60,110,255,.12)", overflow:"hidden" }}>
      <div style={{ display:"flex", alignItems:"center", gap:11, padding:11 }}>
        <div onClick={hasPhotos ? (e) => { e.stopPropagation(); onViewPhoto(group.photos); } : undefined}
             title={hasPhotos ? "Tap to enlarge" : undefined}
             style={{ position:"relative", flexShrink:0, cursor: hasPhotos ? "zoom-in" : "default", borderRadius:10 }}>
          <ProductPhoto productId={group.productId} url={group.photoUrl} photo={group.photo} size={48} radius={10}/>
          {hasPhotos && (
            <div style={{ position:"absolute", right:-4, bottom:-4, width:18, height:18, borderRadius:9, background:"rgba(4,5,10,.9)", border:"1px solid rgba(60,110,255,.5)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#6A9FFF" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </div>
          )}
        </div>
        <div onClick={() => setOpen(o => !o)} style={{ flex:1, minWidth:0, cursor:"pointer" }}>
          <div style={{ fontSize:14, fontWeight:700, color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{group.name}</div>
          <div style={{ display:"flex", gap:5, marginTop:5, flexWrap:"wrap" }}>
            {(["pending","ready","oos"]).filter(k => group.counts[k] > 0).map(k => (
              <span key={k} style={{ fontSize:10.5, fontWeight:700, color:REFILL_STATUS[k].fg, background:REFILL_STATUS[k].bg, border:`1px solid ${REFILL_STATUS[k].bd}`, borderRadius:999, padding:"2px 8px" }}>
                {group.counts[k]} {REFILL_STATUS[k].label}
              </span>
            ))}
          </div>
        </div>
        <span onClick={() => setOpen(o => !o)} style={{ color:"#4A7FFF", transform: open ? "rotate(90deg)" : "none", transition:"transform .15s", fontSize:14, cursor:"pointer", padding:"0 4px" }}>▸</span>
      </div>
      {open && (
        <div style={{ padding:"2px 11px 10px", display:"flex", flexWrap:"wrap", gap:6, borderTop:"1px solid rgba(255,255,255,.06)" }}>
          {combined.map(c => {
            const s = REFILL_STATUS[c.status];
            const qtyText = c.status === "ready"
              ? (c.sentUnknown || c.sent >= c.qty ? `✓${c.qty}` : `✓${c.sent}/${c.qty}`)
              : c.status === "oos" ? `✕${c.qty}` : `×${c.qty}`;
            return (
              <span key={c.key} title={s.label}
                    style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:12, fontWeight:700, color:s.fg, background:s.bg, border:`1px solid ${s.bd}`, borderRadius:8, padding:"4px 9px" }}>
                <SizeTag size={c.size} item={group} /><span style={{ fontSize:10.5 }}>{qtyText}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RefillTrackingCard({ orders = [], shop, registry, products = [], onViewPhoto, showEmpty = false }) {
  const groups = useMemo(() => {
    const rank = { pending: 0, oos: 1, ready: 2 };
    const byProduct = new Map();
    (orders || [])
      .filter(o => o && o.customerName === "Shop Refill" && o.destShop === shop)
      .forEach(o => {
        const status = refillStatusOf(o);
        const ts = (status === "ready" ? o.clothingRefilledAt : status === "oos" ? o.clothingOutOfStockAt : o.createdAt) || o.createdAt;
        if (!byProduct.has(o.productId)) {
          const product = (products || []).find(p => p.id === o.productId);
          byProduct.set(o.productId, {
            productId: o.productId, name: o.productName,
            photoUrl: o.productPhotoUrl, photo: o.productPhoto,
            photos: product ? productPhotos(product) : (o.productPhotoUrl ? [o.productPhotoUrl] : []),
            lines: [], counts: { pending: 0, ready: 0, oos: 0 }, latestTs: ts,
          });
        }
        const g = byProduct.get(o.productId);
        g.lines.push({ id: o.id, size: o.size, qty: o.qty || 1, sentQty: o.clothingRefilledQty ?? null, status, ts });
        g.counts[status]++;
        if (String(ts) > String(g.latestTs)) g.latestTs = ts;
      });
    const list = [...byProduct.values()];
    list.forEach(g => g.lines.sort((a, b) => (rank[a.status] - rank[b.status]) || String(b.ts).localeCompare(String(a.ts))));
    // Products with pending lines first (what the shop is waiting on), then recent.
    list.sort((a, b) => (Number(b.counts.pending > 0) - Number(a.counts.pending > 0)) || String(b.latestTs).localeCompare(String(a.latestTs)));
    return list.slice(0, 30);
  }, [orders, shop, products]);
  // THE ORDER IS FROZEN WHILE THE PAGE IS OPEN (Junid, 6 Dec 2026): a line turning Ready no longer re-sorts the
  // cards under his finger. A product that newly appears waits behind the floating "N new, tap to show" bar
  // when it would land above the cards shown; one that drops off stays, greyed, until then.
  const tracked = useStableList(groups, { getKey: (g) => g.productId, resetKey: shop });

  if (groups.length === 0 && tracked.rows.length === 0) {
    if (!showEmpty) return null;
    return (
      <div style={{ textAlign:"center", padding:"3rem 1rem" }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/></svg>
        <div style={{ fontSize:"0.95rem", marginTop:"0.75rem", color:"rgba(255,255,255,.55)" }}>No refill requests yet.</div>
        <div style={{ fontSize:"0.8rem", color:"#333", marginTop:"0.4rem" }}>Placed refills will show their live status here.</div>
      </div>
    );
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
      {/* Refresh: the cards as they are now (greyed ones go, waiting ones join). The bar floats at the bottom. */}
      <div style={{ display:"flex", justifyContent:"flex-end" }}>
        <button onClick={tracked.refresh} style={{ minHeight:36, padding:"0 14px", borderRadius:999, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.1)", color:"#9CB8FF", fontWeight:700, fontSize:12, cursor:"pointer" }}>Refresh</button>
      </div>
      <NewRowsBar count={tracked.newCount} onShow={tracked.showNew} />
      {tracked.rows.map(({ item: g, ...row }) => (
        <StableRow key={g.productId} row={row} goneText="No longer listed">
          <RefillTrackingProductCard group={g} onViewPhoto={onViewPhoto} />
        </StableRow>
      ))}
    </div>
  );
}

// Full-screen TRACKING PAGE (shop side) — reached via the "Track requests" button
// in the CR tab, not inlined there. Header + back, then the per-product status
// cards. Sits under the GalleryLightbox (z 2000) so photo taps still enlarge.
function RefillTrackingPage({ orders, shop, registry, products, onViewPhoto, onClose }) {
  return (
    <div style={{ position:"fixed", inset:0, zIndex:1500, background:BG, overflowY:"auto", fontFamily:FONT, paddingTop:"env(safe-area-inset-top, 0px)", paddingBottom:"env(safe-area-inset-bottom, 0px)" }}>
      <div style={{ position:"sticky", top:"env(safe-area-inset-top, 0px)", zIndex:1, background:"rgba(0,0,0,.85)", backdropFilter:"blur(14px)", WebkitBackdropFilter:"blur(14px)", borderBottom:"1px solid rgba(60,110,255,.2)", display:"flex", alignItems:"center", gap:10, padding:"14px 14px" }}>
        <button onClick={onClose} aria-label="Back"
                style={{ width:34, height:34, borderRadius:10, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.1)", color:"#9CB8FF", fontSize:16, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
          ←
        </button>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:14, fontWeight:800, color:"#fff", letterSpacing:".02em" }}>Refill tracking</div>
          <div style={{ fontSize:10.5, color:"rgba(255,255,255,.45)" }}>{labelFor(shop, registry)} · live status &amp; availability</div>
        </div>
      </div>
      <div style={{ padding:"12px 13px 40px" }}>
        <RefillTrackingCard orders={orders} shop={shop} registry={registry} products={products} onViewPhoto={onViewPhoto} showEmpty />
      </div>
    </div>
  );
}

// ─── ASSISTANT · DESKTOP WORKSPACE ────────────────────────────────────────────
// Full-screen laptop layout (AI Studio shell): sidebar (shop + flow) · sneaker
// catalog (search · brand-from-data · sort · hover quick-add) · live order drawer
// · quick-view stage. Rendered by AssistantView only when NOT narrow; phone/iPad
// keep the existing tap→sheet flow. Reuses AssistantView's cart + checkout via
// props (onQuickAdd/onRemoveOne/onCheckout); clothing is CR-only, so the catalog
// is sneakers only. Committed dark — the POS's world.
// AD_PAGE, sneakerBlockNoteText and the cart grouping live in
// components/assistant/assistantOrderModel.js (shared with the sneaker wall).

// S70: a size whose stock has not loaded yet — dimmed and pulsing, never ✕.
const SIZE_LOADING_STYLE = { opacity: 0.45, cursor: "progress", animation: "mcSizeLoading 1.1s ease-in-out infinite" };
const SIZE_LOADING_NOTE_STYLE = { color: "rgba(255,255,255,.6)", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.5rem" };
if (typeof document !== "undefined" && !document.getElementById("mc-size-loading-kf")) {
  const st = document.createElement("style");
  st.id = "mc-size-loading-kf";
  st.textContent = "@keyframes mcSizeLoading{0%,100%{opacity:.35}50%{opacity:.7}}";
  document.head.appendChild(st);
}

// Exported for orderViewRestore.render.test.jsx only.
export function AssistantDesktop({ products, searchResults, effectiveShop, availableShops, onSelectShop, confirmShopLocally = true, shopRegistry,
                            search, setSearch, onLabelFind, cart, onQuickAdd, onRemoveOne, onAddDisplayPartner,
                            onViewPhoto, onSwitchView, userEmail, mode, setMode,
                            customerName, setCustomerName, customerPhone, setCustomerPhone,
                            marketingOptIn, setMarketingOptIn, submitting, onPlaceOrder, submitRefusal = "",
                            customerIndex, onPickCustomer,
                            onAddClothing, onPlaceRefill, onOpenTracking, trackingPending, onAgedDisplay = null, displaySoldToday = null, splitUi = null,
                            hubQty, servingHubLabel, clothingHubLabelOf = null, sneakerOut, sneakerOutWhy, sneakerDisplayInfo, sneakerLoading = null,
                            onQuickViewProduct = null,
                            alternativesFor, onAlternativesShown, onAlternativePicked,
                            unavailableIds = null, unavailableHintFor = null,
                            deadForOrder = isDeactivated, wallPreview = false }) {
  const flow = mode === "cr" ? "refill" : "order";   // the two workspace flows
  // The hub a clothing note names: the product's own back-stock hub when the
  // caller can say (a shop with a category flipped to a second hub), else the
  // serving hub's label — which is all Marathon PE / Trophy ever get.
  const hubLabelFor = (pid) => (clothingHubLabelOf ? clothingHubLabelOf(pid) : servingHubLabel);
  // Clothing customer mode: same "order" flow as sneakers, but browsing the
  // clothing catalog with live per-size availability at the serving CR hub
  // (hubQty/servingHubLabel from AssistantView) greying out zero-stock sizes.
  const clothingOrder = mode === "clothing";
  // THE CLASSIC LAYOUT IS THE DEFAULT (Junid, 2026-10-20). The sneaker wall
  // mounts only with the preview on (?view=wall or mc.orderView = "wall" —
  // components/assistant/orderViewPreview.js); everyone else gets the sidebar,
  // card grid and Order panel staff know.
  const wallMode = wallPreview && mode === "sneaker";
  // Junid and MC see a toggle for that preview; nobody else does.
  const previewToggle = canTogglePreview(userEmail);
  // The classic grid's size gate (quickAddSizeState), memoised.
  const sizeGate = useMemo(
    () => ({ clothingOrder, hubQty, sneakerOut, sneakerOutWhy, sneakerDisplayInfo, deadForOrder, hubLabelFor, sneakerLoading }),
    // hubLabelFor is derived from the last two.
    [clothingOrder, hubQty, sneakerOut, sneakerOutWhy, sneakerDisplayInfo, deadForOrder, clothingHubLabelOf, servingHubLabel, sneakerLoading]);
  // Cart units of a clothing product+size — mirrors AssistantView's helper so
  // the quick-view can explain adds blocked by cart-vs-hub availability.
  const clothingInCart = (pid, size) =>
    (cart || []).filter(l => l.productType === "clothing" && l.product?.id === pid && l.size === size).length;
  const [brand, setBrand] = useState("All");
  const [sort, setSort]   = useState("feat");
  const [qv, setQv]       = useState(null);   // quick-view product
  // S115: tell the owner which product's size sheet is open so it can read that
  // product's reservations (and no other).
  useEffect(() => { onQuickViewProduct?.(qv || null); return () => onQuickViewProduct?.(null); }, [qv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The quick view holds the product as it was when opened. Its PRICE is read
  // from the current catalogue, so a price that lands while it is open (the
  // change feed, or the one-row recheck) shows at once. If the product has
  // left the catalogue, the opened copy stands. docs/ASSISTANT-NO-PRICE-SET.md
  // `qvLive` is that current record, and it is also what an order add from the
  // quick view hands on, so the order line carries the price on screen.
  const qvLive = useMemo(() => {
    if (!qv) return null;
    return (products || []).find((x) => x && x.id === qv.id) || qv;
  }, [qv, products]);
  const qvPrice = qvLive ? retailPriceOf(qvLive) : null;
  // Generated studio tiles (staff wall): the popup's photo is a swipeable pair,
  // generated first, original second; the lightbox opens in the same order.
  const wallManifest = useWallManifest(wallMode);   // off the wall: no fetch, no timer
  const [qvSize, setQvSize] = useState(null);
  const [qvQty, setQvQty] = useState(1);
  const [qvDP, setQvDP]   = useState(false);  // request Display Partner (sneakers)
  const [coOpen, setCoOpen] = useState(false); // desktop checkout modal
  // A stock-guard refusal always lands on an OPEN panel. The destination-
  // confirm path closes it before the guard runs (placeOrders returns
  // undefined to the button, then the modal re-invokes it), so the refusal
  // reopens it rather than being set on a panel nobody can see.
  useEffect(() => { if (submitRefusal) setCoOpen(true); }, [submitRefusal]);
  const [nameDD, setNameDD] = useState(false);
  const [phoneDD, setPhoneDD] = useState(false);
  const [pendingShop, setPendingShop] = useState(null); // shop-switch confirm
  // ONE confirmation per switch: an account with a home shop gets the app-wide
  // full-screen modal (onSelectShop opens it), so this screen's own confirm is
  // only for accounts with no home shop.
  const pickShop = (id) => { if (!id || id === effectiveShop) return; if (confirmShopLocally) setPendingShop(id); else onSelectShop(id); };
  const searchRef = useRef(null);

  // Catalog by MODE — the mode/hub-filtered candidate set, computed ONCE by
  // AssistantView and passed in as `catalog`. It used to be re-derived here from
  // the raw product list, which (a) skipped AssistantView's hub filter and (b)
  // re-filtered the whole ~3.9k catalog on every keystroke, twice per render.
  const catalog = products || [];

  // Brand dropdown options FROM the data (product.brand), counted, most-stocked
  // first; unbranded/code-only (brand == null) collapse into "Other". Products
  // whose brand was NOT recognised (brandFlag) get their own "Needs brand"
  // entry — the list someone works through to set the missing brands.
  const brandOpts = useMemo(() => {
    const m = new Map();
    let needs = 0;
    catalog.forEach(p => {
      if (!p.brand && p.brandFlag === "unrecognised") { needs++; return; }
      const k = p.brand || "Other"; m.set(k, (m.get(k) || 0) + 1);
    });
    const other = m.get("Other") || 0; m.delete("Other");
    const ranked = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const out = [["All", catalog.length], ...ranked];
    if (needs) out.push(["Needs brand", needs]);
    if (other) out.push(["Other", other]);
    return out;
  }, [catalog]);

  // SEARCH RESULTS come from AssistantView's `searchResults` — the ONE search
  // implementation, shared with the phone layout: barcode + SKU + per-size code
  // matching (a scan jumps straight to the product) then Fuse fuzzy name/category
  // matching. The desktop grid used to do its own `p.name.includes(query)`, which
  // is why SCANNING A BARCODE FOUND NOTHING here while it worked on the phone.
  // Everything below is just the workspace's own brand filter + sort on top.
  const shown = useMemo(() => {
    const results = searchResults || catalog;   // defensive: never render undefined
    let list = brand === "All"
      ? results
      : results.filter(p => (brand === "Needs brand" ? !p.brand && p.brandFlag === "unrecognised"
        : brand === "Other" ? !p.brand && p.brandFlag !== "unrecognised" : p.brand === brand));
    if (sort === "ph") list = [...list].sort((a, b) => (retailPriceOf(b) || 0) - (retailPriceOf(a) || 0));
    else if (sort === "pl") list = [...list].sort((a, b) => (retailPriceOf(a) || 0) - (retailPriceOf(b) || 0));
    else if (sort === "az") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    // UNAVAILABLE LAST (Junid, 27 Nov 2026), after the chosen sort so each
    // group keeps it. Same Set as the card badge; the wall shares this list.
    // S104: with a price in the second bar the order is nearest price first, kept as is.
    return splitUi?.priceOrder && sort === "feat" ? list : unavailableLast(list, unavailableIds);
  }, [searchResults, catalog, brand, sort, unavailableIds, splitUi?.priceOrder]);

  // Reset the brand filter when switching modes (brands differ per catalog).
  // The wall has neither control, so entering it drops a sort left over from
  // the clothing layout — the wall is always the featured order.
  useEffect(() => { setBrand("All"); if (wallPreview && mode === "sneaker") setSort("feat"); }, [mode, wallPreview]);

  // Cart grouping, the running total and the render cap — shared with the
  // sneaker wall (components/assistant/assistantOrderModel.js).
  const { grouped, groupedRefill, units, refillUnits, total, visible, showMore } =
    useAssistantOrderModel({ cart, shown, resetKeys: [searchResults, brand, sort, mode] });

  useEffect(() => {
    const h = e => {
      if (e.key === "/" && document.activeElement !== searchRef.current) { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "Escape") setQv(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const [qvRefill, setQvRefill] = useState({});   // { size: qty } for refill quick-view
  // Quick-view availability note — { size, left } (mirrors the mobile sheet's
  // naNote; live via hubQty/cart every render).
  const [qvNa, setQvNa] = useState(null);
  // THE WALL'S "← back to …" (round 3, item 10): the shoe — and the size it
  // had no stock in — that the popup came from when an alternative in its
  // strip swapped in. Every close path (✕, backdrop, Escape, an add) only
  // clears qv, so drop it with qv; openQv drops it too.
  const [qvFrom, setQvFrom] = useState(null);
  useEffect(() => { if (!qv) setQvFrom(null); }, [qv]);
  const openQv = (p) => {
    setQvFrom(null);
    setQv(p); setQvSize(null); setQvQty(1); setQvDP(false); setQvNa(null);
    setQvRefill((Array.isArray(p.sizes) ? p.sizes : []).reduce((m, s) => (m[s] = 0, m), {}));
  };
  // Taking an alternative from the ✕ sheet. The quick-view SWAPS to the chosen
  // shoe rather than closing — the assistant is mid-sentence with a customer,
  // and sending them back to the catalogue to find it again is how the
  // suggestion stops being used. openQv already clears every piece of state
  // that belonged to the previous shoe (the display-pair claim, the partner
  // toggle, the quantity), so the size is set AFTER it.
  const pickQvAlternative = (row, requestedSize) => {
    const pick = alternativeSelection(row, requestedSize);
    if (!pick) return;
    openQv(pick.product);
    if (pick.size) setQvSize(pick.size);
  };
  // objectFit CONTAIN, not cover: live product photos are predominantly
  // 600×800 portrait (13-sample survey of /orders productPhotoUrl,
  // 2026-08-13 — 11×600×800, 1×1500×1500 AI catalogue, 1 landscape). A
  // portrait photo in a landscape cover box lost ~half the shoe on laptops;
  // contain shows the whole product on the card's dark stage instead.
  const Photo = ({ p, big }) => p.photoUrl
    ? <MirroredImg productId={p.id} src={p.photoUrl} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} onError={e => { e.currentTarget.style.display = "none"; }} />
    : <span style={{ fontSize: big ? 110 : 52 }}>{p.photo || "👟"}</span>;

  // SNEAKER ORDER = THE PHOTO WALL (Junid's design, 2026-10-19). Clothing
  // order and the CR fallback keep the three-pane layout below, untouched.
  // Both share this root's quick-view, checkout and shop-switch confirm.
  const wall = wallMode;
  // S104: the wall preview has no second search bar, so one left open on the grid
  // must not follow staff onto it unseen.
  useEffect(() => { if (wall && splitUi && (splitUi.split.open || isSplitActive(splitUi.split))) splitUi.setSplit(emptySplit()); }, [wall, splitUi?.split]);   // eslint-disable-line react-hooks/exhaustive-deps
  // An alternative tapped in the wall popup's strip swaps the popup to that
  // shoe in place, remembering where it came from for the back link. One
  // level: from a second swap, back goes to the shoe before it, not the first.
  const pickWallAlternative = (row, size) => {
    if (!alternativeSelection(row, size)) return;
    const from = { p: qv, size };
    pickQvAlternative(row, size);
    setQvFrom(from);
  };
  // On the wall the popup is the only way in, so it takes focus when it opens
  // or swaps (the wall hands it back to the tile on close).
  const qvCloseRef = useRef(null);
  useEffect(() => { if (wall && qv) qvCloseRef.current?.focus?.(); }, [wall, qv]);
  // aria-modal means it: Tab and Shift-Tab cycle inside the wall's popup.
  const trapQvTab = (e) => {
    if (!wall || e.key !== "Tab") return;
    const els = [...e.currentTarget.querySelectorAll('button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter(el => el.offsetParent !== null);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const backToQvFrom = () => {
    const f = qvFrom;
    if (!f) return;
    openQv(f.p);
    setQvNa({ size: f.size, left: 0, snk: true });
  };

  return (
    <div className={wall ? "ad-root ad-root--wall" : "ad-root"}>
      <style>{`
        .ad-root{position:fixed;inset:0;z-index:50;background:#000;color:#f4f6ff;font-family:${FONT.replace(/`/g,"")};display:grid;grid-template-columns:184px minmax(0,1fr) 288px;overflow:hidden}
        .ad-root *{box-sizing:border-box}
        .ad-root.ad-root--wall{display:block}
        @media(max-width:1180px){.ad-root{grid-template-columns:184px minmax(0,1fr)} .ad-drawer{position:fixed;right:0;top:0;bottom:0;width:288px}}
        .ad-side{background:rgba(255,255,255,.015);border-right:1px solid rgba(255,255,255,.08);padding:22px 12px 16px;display:flex;flex-direction:column;gap:4px;overflow:auto}
        .ad-wm .m{font-size:21px;font-weight:800;font-style:italic;letter-spacing:-.6px;color:#fff}
        .ad-wm .c{font-size:10px;font-weight:700;letter-spacing:5px;color:#4A7FFF;margin-top:1px}
        .ad-lab{font-size:9px;letter-spacing:.22em;text-transform:uppercase;color:rgba(233,238,255,.3);padding:14px 10px 6px}
        .ad-nav{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:rgba(233,238,255,.55);border-radius:10px;padding:9px 11px;font-size:13px;font-weight:600;cursor:pointer;transition:.15s;font-family:inherit}
        .ad-nav:hover{background:rgba(255,255,255,.04);color:#fff}
        .ad-nav[aria-current="true"]{background:rgba(74,127,255,.14);border-color:rgba(74,127,255,.45);color:#9DBCFF}
        .ad-nav .ic{width:16px;height:16px;flex:0 0 auto;opacity:.9}
        .ad-who{display:flex;align-items:center;gap:9px;margin-top:8px;padding:9px 11px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:11px}
        .ad-av{width:28px;height:28px;border-radius:50%;flex:0 0 auto;background:rgba(74,127,255,.2);border:1px solid rgba(74,127,255,.5);color:#9DBCFF;font-size:12px;font-weight:800;display:grid;place-items:center}
        .ad-main{min-width:0;display:flex;flex-direction:column;overflow:hidden}
        .ad-top{padding:16px 22px 13px;border-bottom:1px solid rgba(255,255,255,.08);display:flex;gap:10px;align-items:center;background:radial-gradient(900px 260px at 18% -60%,rgba(74,127,255,.08),transparent)}
        .ad-search{flex:1;position:relative;min-width:0}
        .ad-search svg{position:absolute;left:13px;top:50%;transform:translateY(-50%);opacity:.4}
        .ad-search input{width:100%;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:12px;color:#fff;font-size:13.5px;padding:11px 14px 11px 38px;outline:none;font-family:inherit}
        .ad-search input:focus{border-color:rgba(74,127,255,.6);box-shadow:0 0 0 3px rgba(74,127,255,.12)}
        .ad-sel{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:12px;color:rgba(233,238,255,.75);font-size:12.5px;font-weight:600;padding:10px 12px;cursor:pointer;font-family:inherit}
        .ad-scroll{flex:1;overflow:auto;padding:16px 22px 40px}
        .ad-count{font-size:11px;color:rgba(233,238,255,.3);margin:0 2px 12px}
        .ad-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px}
        /* Skip layout/paint for cards scrolled out of view. contain-intrinsic-size
           reserves each card's box so the scrollbar stays honest. Worth ~10x on the
           till's integrated graphics; harmless everywhere else. */
        .ad-card{content-visibility:auto;contain-intrinsic-size:auto 360px}
        .ad-more{width:100%;margin-top:16px;padding:13px;border-radius:13px;cursor:pointer;font-family:inherit;
                 background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:#cfd6e4;
                 font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:10px}
        .ad-more:hover{background:rgba(74,127,255,.12);border-color:rgba(74,127,255,.45);color:#9DBCFF}
        .ad-more-n{font-size:11px;font-weight:600;color:rgba(233,238,255,.35)}
        .ad-card{position:relative;background:linear-gradient(180deg,rgba(255,255,255,.02),transparent 45%),rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.08);border-radius:16px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;transition:transform .2s cubic-bezier(.2,.7,.2,1),border-color .2s,box-shadow .2s}
        .ad-card:hover,.ad-card:focus-visible{transform:translateY(-5px);border-color:rgba(74,127,255,.55);box-shadow:0 18px 42px -20px rgba(60,110,255,.6);outline:none}
        /* 1/1 box (was 16/11): most photos are 3:4 portrait — in the old
           landscape box even object-fit:contain would shrink them to ~half
           the card width. A square box keeps a portrait photo at 75% width
           while the contained image (see Photo) always shows the whole shoe. */
        .ad-thumb{aspect-ratio:1/1;position:relative;overflow:hidden;background:#0a1020;display:grid;place-items:center}
        .ad-cat{position:absolute;top:9px;left:9px;font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#9DBCFF;background:rgba(4,6,14,.72);border:1px solid rgba(255,255,255,.08);padding:3px 8px;border-radius:999px}
        .ad-zoom{position:absolute;top:8px;right:8px;width:29px;height:29px;border:0;border-radius:9px;background:rgba(0,0,0,.5);color:#fff;display:grid;place-items:center;cursor:pointer;opacity:0;transform:translateY(-4px);transition:.18s}
        .ad-card:hover .ad-zoom,.ad-card:focus-within .ad-zoom{opacity:1;transform:none}
        .ad-body{padding:11px 12px 12px;display:flex;flex-direction:column;gap:6px;flex:1}
        .ad-name{font-size:13.5px;font-weight:650;line-height:1.25;min-height:2.5em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
        .ad-crow{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:auto}
        /* The shimmering price gradient runs ONLY on the hovered card. As an
           always-on animation it was one compositor layer per card animating
           forever — on the till's UHD 600 that alone pinned the GPU and made
           typing in the search box stutter. Same look on the card you're
           pointing at, no cost on the other 59. */
        .ad-price{font-size:17px;font-weight:800;font-variant-numeric:tabular-nums;background:linear-gradient(90deg,#6e7bff,#5d8bff,#8a6dff,#7f5af0,#8a6dff,#5d8bff,#6e7bff);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent}
        .ad-card:hover .ad-price,.ad-card:focus-within .ad-price{animation:adSiri 4s linear infinite}
        @media (prefers-reduced-motion: reduce){.ad-card:hover .ad-price,.ad-card:focus-within .ad-price{animation:none}}
        @keyframes adSiri{from{background-position:0 0}to{background-position:300% 0}}
        .ad-price.no{-webkit-text-fill-color:initial;color:rgba(233,238,255,.3);font-size:12px}
        .ad-szn{font-size:10px;color:rgba(233,238,255,.3);font-weight:700}
        .ad-hint{font-size:12px;font-weight:600;color:#4A7FFF}
        .ad-quick{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .22s ease,opacity .18s}
        .ad-card:hover .ad-quick,.ad-card:focus-within .ad-quick{grid-template-rows:1fr;opacity:1}
        .ad-card:hover .ad-hint,.ad-card:focus-within .ad-hint{display:none}
        .ad-quick>div{overflow:hidden;min-height:0}
        .ad-qlab{font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:rgba(233,238,255,.3);margin:2px 0 6px}
        .ad-szrow{display:flex;flex-wrap:wrap;gap:5px}
        .ad-sz{font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;padding:6px 9px;min-width:34px;text-align:center;border-radius:8px;cursor:pointer;color:#dfe7ff;background:rgba(74,127,255,.08);border:1px solid rgba(255,255,255,.12);transition:.13s;font-family:inherit}
        .ad-sz:hover{background:rgba(74,127,255,.24);border-color:rgba(74,127,255,.6);color:#fff;transform:translateY(-1px)}
        .ad-sz.flash{background:#4ADE80;border-color:#4ADE80;color:#04120a}
        .ad-drawer{background:rgba(255,255,255,.015);border-left:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;overflow:hidden;z-index:40}
        .ad-dhead{padding:18px 16px 13px;border-bottom:1px solid rgba(255,255,255,.08);display:flex;align-items:center;gap:9px}
        .ad-dhead h2{margin:0;font-size:15px;font-weight:800}
        .ad-dn{font-size:11px;font-weight:800;background:rgba(74,127,255,.2);color:#9DBCFF;border-radius:999px;padding:2px 9px;font-variant-numeric:tabular-nums}
        .ad-dlist{flex:1;overflow:auto;padding:12px 13px;display:flex;flex-direction:column;gap:9px}
        .ad-empty{margin:auto;text-align:center;color:rgba(233,238,255,.3);padding:36px 16px;font-size:12.5px}
        .ad-line{display:flex;gap:10px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:8px}
        .ad-li{width:44px;height:44px;border-radius:9px;background:#0a1020;display:grid;place-items:center;font-size:20px;flex:0 0 auto;overflow:hidden}
        .ad-ln{font-size:12px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .ad-lm{font-size:10px;color:rgba(233,238,255,.5);margin-top:1px}
        .ad-step{display:inline-flex;align-items:center;border:1px solid rgba(255,255,255,.12);border-radius:8px;overflow:hidden;margin-top:5px}
        .ad-step button{width:22px;height:22px;border:0;background:rgba(255,255,255,.04);color:#fff;cursor:pointer;font-size:13px}
        .ad-step span{min-width:24px;text-align:center;font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums}
        .ad-lp{font-size:12px;font-weight:800;font-variant-numeric:tabular-nums;color:#9DBCFF;text-align:right}
        .ad-dfoot{border-top:1px solid rgba(255,255,255,.08);padding:15px 16px 16px;display:flex;flex-direction:column;gap:11px}
        .ad-trow{display:flex;justify-content:space-between;font-size:12.5px;color:rgba(233,238,255,.55)}
        .ad-trow.tot{color:#fff;font-size:15px;font-weight:800}
        .ad-place{width:100%;padding:13px;border:0;border-radius:12px;font-size:13.5px;font-weight:800;color:#04120a;background:linear-gradient(90deg,#6e7bff,#7f5af0);cursor:pointer;box-shadow:0 8px 22px -8px rgba(127,90,240,.7)}
        .ad-place:disabled{opacity:.4;box-shadow:none;cursor:not-allowed;filter:grayscale(.5)}
        .ad-stage{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:26px}
        .ad-sv{width:min(820px,100%);max-height:86vh;overflow:auto;background:#06080f;border:1px solid rgba(255,255,255,.12);border-radius:22px;display:grid;grid-template-columns:1.1fr 1fr;box-shadow:0 40px 120px rgba(0,0,0,.7);position:relative}
        @media(max-width:680px){.ad-sv{grid-template-columns:1fr}}
        .ad-svimg{position:relative;background:#0a1020;min-height:320px;display:grid;place-items:center;overflow:hidden}
        .ad-svbody{padding:24px 24px 22px;display:flex;flex-direction:column;gap:15px}
        .ad-svname{font-size:21px;font-weight:800;letter-spacing:-.4px;line-height:1.15}
        .ad-svprice{font-size:25px;font-weight:800;font-variant-numeric:tabular-nums;background:linear-gradient(90deg,#6e7bff,#5d8bff,#8a6dff,#7f5af0,#8a6dff,#5d8bff,#6e7bff);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:adSiri 5s linear infinite}
        .ad-svsz button{min-width:46px;padding:11px 12px;border-radius:10px;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;cursor:pointer;color:#dfe7ff;background:rgba(74,127,255,.06);border:1px solid rgba(255,255,255,.12);transition:.13s;font-family:inherit}
        .ad-svsz button[aria-pressed="true"]{background:rgba(74,127,255,.22);border-color:#4A7FFF;color:#fff}
        .ad-svadd{flex:1;padding:14px;border:0;border-radius:12px;font-size:14px;font-weight:800;color:#04120a;background:linear-gradient(90deg,#6e7bff,#7f5af0);cursor:pointer;box-shadow:0 8px 22px -8px rgba(127,90,240,.7)}
        .ad-svadd:disabled{opacity:.4;cursor:not-allowed;filter:grayscale(.5);box-shadow:none}
        .ad-svclose{position:absolute;top:12px;right:12px;width:34px;height:34px;border:0;border-radius:10px;background:rgba(0,0,0,.5);color:#fff;font-size:16px;cursor:pointer;z-index:2}
        .ad-danger{border:1px solid rgba(255,70,70,.55)!important;box-shadow:0 40px 120px rgba(0,0,0,.7),0 0 60px rgba(255,40,40,.28)!important;animation:adShake .5s cubic-bezier(.36,.07,.19,.97)}
        @keyframes adShake{10%,90%{transform:translateX(-1px)}20%,80%{transform:translateX(2px)}30%,50%,70%{transform:translateX(-5px)}40%,60%{transform:translateX(5px)}}
        .ad-warnpulse{animation:adPulse 1.3s ease-in-out infinite}
        @keyframes adPulse{0%,100%{box-shadow:0 0 0 0 rgba(255,60,60,.45)}50%{box-shadow:0 0 0 12px rgba(255,60,60,0)}}
        @keyframes adFade{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}
        .ad-scroll{animation:adFade .26s ease}
        .ad-dbody{display:flex;flex-direction:column;flex:1;overflow:hidden;animation:adFade .26s ease}
        .ad-trackbar{width:100%;display:flex;align-items:center;gap:10px;padding:11px 13px;margin-bottom:14px;border-radius:12px;cursor:pointer;background:rgba(60,110,255,.08);border:1px solid rgba(60,110,255,.35);color:#fff;font-family:inherit;font-size:13px;font-weight:700}
        .ad-trackbar:hover{background:rgba(60,110,255,.14)}
        .ad-trackn{background:rgba(245,196,81,.15);color:#F5C451;border:1px solid rgba(245,196,81,.4);border-radius:999px;padding:2px 9px;font-size:11px;font-weight:700}
        .ad-hint2{font-size:12px;font-weight:600;color:#4A7FFF}
        .ad-rqty{display:inline-flex;align-items:center;border:1px solid rgba(255,255,255,.12);border-radius:8px;overflow:hidden}
        .ad-rqty button{width:28px;height:32px;border:0;background:rgba(255,255,255,.04);color:#fff;cursor:pointer;font-size:15px}
        .ad-rqty input{width:40px;height:32px;text-align:center;border:0;background:rgba(0,0,0,.3);color:#fff;font-size:13px;font-weight:700;outline:none;font-family:inherit}
        @media(prefers-reduced-motion:reduce){.ad-price,.ad-svprice{animation:none} .ad-card,.ad-quick,.ad-scroll,.ad-dbody,.ad-danger,.ad-warnpulse{animation:none;transition:none}}
      `}</style>

      {wall ? (
        <SneakerWall
          availableShops={availableShops} effectiveShop={effectiveShop} shopRegistry={shopRegistry}
          onPickShop={pickShop}
          mode={mode} setMode={setMode} onSwitchView={onSwitchView} userEmail={userEmail}
          // Anyone who arrived by a ?view=wall link can leave it too — the
          // query survives hash navigation, so a till would otherwise stay
          // on the wall (CodeRabbit, #770).
          onLeavePreview={previewToggle || isWallPreviewFromUrl() ? () => setWallPreview(false) : null}
          search={search} setSearch={setSearch} searchRef={searchRef} onLabelFind={onLabelFind}
          shownCount={shown.length} visible={visible} onShowMore={showMore}
          // A modal over the wall (quick-view, checkout, shop switch) owns
          // Escape; the wall leaves its tile/drawer alone underneath it.
          modalOpen={!!qv || coOpen || !!pendingShop} popupOpen={!!qv}
          // A tile tap opens the popup — the only place sizes live.
          onQuickAdd={onQuickAdd} onOpenDetails={openQv}
          grouped={grouped} units={units} total={total}
          onRemoveOne={onRemoveOne} onAddDisplayPartner={onAddDisplayPartner}
          onCheckout={() => setCoOpen(true)} />
      ) : (<>
      {/* SIDEBAR */}
      <aside className="ad-side">
        <div className="ad-wm" style={{ padding: "0 8px 14px" }}><div className="m">marathon</div><div className="c">CLUB</div></div>
        <div className="ad-lab">Order for</div>
        {(availableShops || []).map(s => (
          <button key={s.id} className="ad-nav" aria-current={effectiveShop === s.id}
                  onClick={() => pickShop(s.id)}>
            <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
            {labelFor(s.id, shopRegistry)}
          </button>
        ))}
        <div className="ad-lab">Flow</div>
        <button className="ad-nav" aria-current={mode === "sneaker"} onClick={() => setMode("sneaker")}>
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg>
          Sneaker order
        </button>
        {/* Clothing customer orders (restored 2026-07-16) — same order flow,
            clothing catalog, routed to the serving CR hub with live per-size
            availability. */}
        <button className="ad-nav" aria-current={mode === "clothing"} onClick={() => setMode("clothing")}>
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>
          Clothing order
        </button>
        {/* "Refill tracking" rail slot REMOVED (owner decision 2026-07-16) —
            engine refills are the warehouse's concern, not the shop's. The
            onOpenTracking/trackingPending props stay threaded for the CR
            fallback's trackbar (unreachable while CR is retired). */}
        <div style={{ flex: 1 }} />
        <button className="ad-nav" onClick={onSwitchView}>
          <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M18 2l4 4-9 9H9v-4z"/></svg>
          Switch view
        </button>
        {/* The sneaker wall preview (2026-10-20) — Junid and MC only. Sets
            mc.orderView in this browser and reloads. */}
        {previewToggle && (
          <button className="ad-nav" data-testid="preview-toggle" onClick={() => setWallPreview(true)}>
            <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
            Preview new design
          </button>
        )}
        {/* Identity only — the sign-out icon here was removed with every other
            scattered logout (owner directive 2026-08-08). The ONE logout lives
            at the bottom of the home page; leave via "Switch view" to reach it. */}
        <div className="ad-who">
          <span className="ad-av">{(userEmail || "?")[0].toUpperCase()}</span>
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{(userEmail || "").split("@")[0] || "assistant"}</span>
            <span style={{ display: "block", fontSize: 10, color: "rgba(233,238,255,.4)" }}>Store assistant</span>
          </span>
        </div>
      </aside>

      {/* MAIN */}
      <div className="ad-main">
        <div className="ad-top" style={splitUi?.split.open && flow !== "refill" ? { alignItems: "flex-start" } : undefined}>
          <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ad-search" style={{ flex: "none" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/></svg>
            <input ref={searchRef} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products…  ( / )" autoComplete="off" />
            {splitUi && flow !== "refill" && (
              // S104: the S100 pop-up is gone; this button shows/hides the second bar
              // under this one (hiding it clears it).
              <span style={{ marginLeft: 8, display: "inline-flex" }}>
                <SplitButton split={splitUi.split} onToggle={() => splitUi.setSplit(toggledSplit(splitUi.split))} style={{ borderRadius: 10, minHeight: 32 }} />
              </span>
            )}
            {onLabelFind && !(splitUi && flow !== "refill") && (
              // S105: with the second bar available the camera lives at its right end;
              // Clothing Refill keeps it here as before.
              <button type="button" onClick={onLabelFind} title="Find by the tongue label" aria-label="Find by the tongue label"
                style={{ background:"rgba(74,127,255,.12)", border:"1px solid rgba(74,127,255,.3)", color:"#9DBCFF",
                         borderRadius:10, minWidth:38, minHeight:32, fontSize:14, cursor:"pointer", marginLeft:8, flexShrink:0 }}>
                📷
              </button>
            )}
          </div>
          {splitUi && flow !== "refill" && <SplitBar split={splitUi.split} setSplit={splitUi.setSplit} onLabelFind={onLabelFind} variant="desktop" style={{ marginTop: 8 }} />}
          </div>
          <select className="ad-sel" value={brand} onChange={e => setBrand(e.target.value)} aria-label="Brand">
            {brandOpts.map(([b, n]) => <option key={b} value={b}>{b === "All" ? "All brands" : b} ({n})</option>)}
          </select>
          <select className="ad-sel" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">
            <option value="feat">Featured</option>
            <option value="ph">Price · high</option>
            <option value="pl">Price · low</option>
            <option value="az">Name · A–Z</option>
          </select>
          <DisplaySellCounter sold={displaySoldToday} style={{ marginLeft: 8, alignSelf: splitUi?.split.open && flow !== "refill" ? "flex-start" : "center" }} />
        </div>
        <div className="ad-scroll" key={flow}>
          {flow === "refill" && (
            <button className="ad-trackbar" onClick={onOpenTracking}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6A9FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
              <span style={{ flex: 1, textAlign: "left" }}>Track requests</span>
              {trackingPending > 0 && <span className="ad-trackn">{trackingPending} pending</span>}
              <span style={{ color: "#4A7FFF" }}>→</span>
            </button>
          )}
          <div className="ad-count">
            {shown.length} {flow === "refill" ? "clothing item" : "product"}{shown.length !== 1 ? "s" : ""}
            {visible.length < shown.length && ` · showing ${visible.length}`}
          </div>
          {shown.length === 0 ? (
            <div style={{ textAlign: "center", color: "#444", padding: "3rem", fontSize: 14 }}>{flow === "refill" ? "No clothing products yet." : splitUi?.loading ? "Checking stock…" : "No products match."}</div>
          ) : (
            <div className="ad-grid">
              {visible.map(p => {
                const price = retailPriceOf(p);   // docs/ASSISTANT-NO-PRICE-SET.md
                const priced = price !== null;
                const szs = sizesOf(p);
                return (
                  <article key={p.id} className="ad-card" tabIndex={0}
                           onClick={() => openQv(p)} onKeyDown={e => { if (e.key === "Enter") openQv(p); }}>
                    <div className="ad-thumb">
                      <span className="ad-cat">{p.brand || p.subcategory || (mode !== "sneaker" ? "Clothing" : "Sneakers")}</span>
                      {p.photoUrl && (
                        <button className="ad-zoom" aria-label="Quick view" onClick={e => { e.stopPropagation(); onViewPhoto(withStudioFirst(p, productPhotos(p))); }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                        </button>
                      )}
                      {/* FULL-RESOLUTION PHOTO (kept from the wall, 2026-10-20):
                          the product's own photoUrl — the file the lightbox
                          opens — not the mirror's 300px thumbnail, which is
                          its offline fallback. Called directly, not through
                          the inline Photo, so a re-render never remounts it. */}
                      <StudioPhoto product={p} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "contain" }}
                                   fallback={<HiResPhoto key={p.photoUrl || ""} p={p} alt={p.name}
                                                         style={{ width: "100%", height: "100%", objectFit: "contain" }}
                                                         fallback={<span style={{ fontSize: 52 }}>{p.photo || "👟"}</span>} />} />
                      {/* Deactivate / reactivate / merge, right on the card the
                          operator is looking at (owner spec 2026-08-31).
                          Renders nothing for a non-admin. */}
                      <ProductActionsButton product={p} products={products}
                                            style={{ position: "absolute", top: 8, left: 8, zIndex: 3 }} />
                      {/* Every size out at this shop's own hub — Pine and
                          Concrete only (the set is empty for Marathon PE and
                          Trophy). The card still opens: the sizes inside say
                          why, and a tap on one lists what IS there. */}
                      {splitUi?.lastPairIds?.has(p.id) && <DisplayOnlyBadge style={{ bottom: 8, left: 8 }} />}
                      {unavailableIds?.has(p.id) && (
                        <span data-testid="card-unavailable" style={{ position: "absolute", bottom: 8, right: 8, zIndex: 3, background: "rgba(20,14,4,.82)", border: "1px solid rgba(255,170,40,.5)", color: "#FFC46B", fontSize: 11, fontWeight: 800, letterSpacing: ".04em", padding: "3px 8px", borderRadius: 999 }}>
                          UNAVAILABLE
                        </span>
                      )}
                    </div>
                    <div className="ad-body">
                      <div className="ad-name">{p.name}
                        {isDeactivated(p) && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, letterSpacing: ".06em", padding: "2px 6px", borderRadius: 6, background: "rgba(150,160,190,.18)", border: "1px solid rgba(150,160,190,.4)", color: "#B9C0D4", verticalAlign: "middle" }}>DEACTIVATED</span>}
                      </div>
                      <div className="ad-crow">
                        {priced ? <span className="ad-price">{fmtR(price)}</span> : <span className="ad-price no">No price set</span>}
                        <span className="ad-szn">{szs.length} size{szs.length !== 1 ? "s" : ""}</span>
                      </div>
                      {/* Order flow: hover reveals per-size quick-add. Refill flow:
                          multi-size qty is set in the quick-view (tap the card). */}
                      {flow === "order" ? (
                        <div className="ad-quick"><div>
                          <div className="ad-qlab">Add a size</div>
                          <div className="ad-szrow">
                            {szs.map(sz => {
                              // The one quick-add size gate (assistantOrderModel):
                              // clothing greys a zero-at-hub size; sneakers (Hub 1
                              // and Hub 2) take the shared resolver's ✕, composed
                              // with the deactivation rule (#445). THE GLYPH IS
                              // INFORMATIONAL AND NOTHING ELSE. THE THIRD
                              // SIZE-CHIP SURFACE: an out sneaker chip stays
                              // tappable and opens the quick-view's note with the
                              // alternatives already up (#456's route).
                              const { out, tappable: snkTappable, dInfo, title, loading: szLoading } = quickAddSizeState(p, sz, sizeGate);
                              return (
                                <button key={sz} className="ad-sz" disabled={out && !snkTappable}
                                  // No tooltip on a no-stock pill (Junid,
                                  // 2026-10-20): the strike-through says it,
                                  // and a tap on a sneaker opens the reason.
                                  title={out ? undefined : title}
                                  // Struck through again since 2026-10-20
                                  // (sizeChipTheme's header). And the same
                                  // FOUR-AXIS container difference the
                                  // other two surfaces use — opacity alone left
                                  // this tile reading as an ordinary blue chip
                                  // at 32%, a fifth of a signal (CodeRabbit).
                                  style={out ? { ...hoverGridSizeChipStyle({ out: true, tappable: snkTappable }), ...(dInfo ? { position:"relative" } : null) }
                                    : szLoading ? SIZE_LOADING_STYLE
                                    : dInfo ? { position:"relative" } : undefined}
                                  aria-busy={szLoading || undefined}
                                  onClick={e => {
                                    e.stopPropagation();
                                    if (szLoading) return;   // S70: stock still loading
                                    // The unavailable tap OPENS the quick-view's
                                    // note. It still selects nothing and still
                                    // cannot raise a request — openQv clears
                                    // qvSize, and the note is raised through the
                                    // same qvNa the quick-view's own out-tap uses.
                                    if (snkTappable && dInfo && onAgedDisplay?.(p, sz, () => { openQv(p); setQvNa({ size: sz, left: 0, snk: true }); })) return;   // S95: out size with the sign
                                    if (snkTappable) { openQv(p); setQvNa({ size: sz, left: 0, snk: true }); return; }
                                    if (out) return;
                                    // quickAdd returns 0 when the cart already
                                    // holds everything the hub has — no ✓ flash
                                    // for an add that didn't happen.
                                    if (!onQuickAdd(p, sz, 1)) return;
                                    // Class-only flash for EVERY tile: the old
                                    // textContent swap destroyed any child
                                    // span (glyph, ✕) that mounted during the
                                    // 430 ms window — React never repaints a
                                    // manually-mutated node. .flash's solid
                                    // green is the feedback; the ✓ added
                                    // nothing worth that failure mode.
                                    const b = e.currentTarget;
                                    b.classList.add("flash");
                                    setTimeout(() => b.classList.remove("flash"), 430);
                                  }}>{kidsBothLabel(sz, p) ?? (sz === "Free Size" ? "OS" : sz)}{dInfo ? <span aria-hidden="true" style={{ position:"absolute", top:0, right:1, lineHeight:1 }}><svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="rgba(157,188,255,.75)" strokeWidth="3"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg></span> : null}</button>
                              );
                            })}
                          </div>
                        </div></div>
                      ) : (
                        <div className="ad-hint2">Set quantities →</div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {visible.length < shown.length && (
            <button className="ad-more" onClick={showMore}>
              Show {Math.min(AD_PAGE, shown.length - visible.length)} more
              <span className="ad-more-n">{shown.length - visible.length} left</span>
            </button>
          )}
        </div>
      </div>

      {/* DRAWER — order cart (→ checkout) or refill cart (→ place refill request),
          cross-fading with the flow. */}
      <aside className="ad-drawer">
        <div className="ad-dhead"><h2>{flow === "refill" ? "Refill request" : "Order"}</h2><span className="ad-dn">{flow === "refill" ? refillUnits : units}</span></div>
        <div className="ad-dbody" key={flow}>
          {flow === "order" ? (
            <OrderLinesPanel grouped={grouped} units={units} onRemoveOne={onRemoveOne} onQuickAdd={onQuickAdd}
                             onAddDisplayPartner={onAddDisplayPartner} onCheckout={() => setCoOpen(true)} />
          ) : (
            <>
              <div className="ad-dlist">
                {groupedRefill.length === 0 ? (
                  <div className="ad-empty">
                    <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ opacity: .5, marginBottom: 10 }}><path d="M20 7h-9M14 17H5M17 3l3 4-3 4M7 21l-3-4 3-4"/></svg>
                    <div style={{ fontWeight: 600 }}>No refills yet</div>
                    <div style={{ marginTop: 4, fontSize: 11 }}>Open a product and set per-size quantities.</div>
                  </div>
                ) : groupedRefill.map(g => (
                  <div key={g.key} className="ad-line">
                    <div className="ad-li">{g.product?.photoUrl ? <StudioPhoto product={g.product} style={{ width: "100%", height: "100%", objectFit: "cover" }} fallback={<PrimaryPhoto product={g.product} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />} /> : (g.product?.photo || "👕")}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="ad-ln">{g.product?.name}</div>
                      <div className="ad-lm">Size {formatSize(g.size, g.product)}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: "#9DBCFF", fontVariantNumeric: "tabular-nums" }}>×{g.qty}</span>
                      <button onClick={() => onRemoveOne(g.product.id, g.size)} aria-label="Remove" style={{ background: "transparent", border: 0, color: "rgba(233,238,255,.4)", cursor: "pointer", fontSize: 14 }}>✕</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="ad-dfoot">
                <div className="ad-trow"><span>{refillUnits} unit{refillUnits !== 1 ? "s" : ""}</span><span>{groupedRefill.length} line{groupedRefill.length !== 1 ? "s" : ""}</span></div>
                <button className="ad-place" disabled={!refillUnits || submitting} onClick={() => onPlaceRefill()}>{submitting ? "Placing…" : "Place refill request"}</button>
              </div>
            </>
          )}
        </div>
      </aside>
      </>)}

      {/* QUICK-VIEW STAGE */}
      {qv && (
        <div className="ad-stage" onClick={e => { if (e.currentTarget === e.target) setQv(null); }}>
          {/* The dialog semantics and the Tab trap belong to the wall's popup;
              the classic quick-view stays as it was. */}
          <div className="ad-sv" {...(wall ? { role: "dialog", "aria-modal": "true", "aria-label": qv.name, onKeyDown: trapQvTab } : {})}>
            <button className="ad-svclose" ref={qvCloseRef} onClick={() => setQv(null)} aria-label="Close">✕</button>
            {/* Deactivate / reactivate / merge (owner spec 2026-08-31): off the
                wall's tiles since round 3, into the popup header. Renders
                nothing for a non-admin. */}
            {wall && <div className="ad-svacts"><ProductActionsButton product={qv} products={products} /></div>}
            <div className="ad-svimg" onClick={() => { const ph = wall ? wallPhotoList(qv, productPhotos(qv), wallManifest) : productPhotos(qv); if (ph.length) onViewPhoto(ph); }} style={{ cursor: qv.photoUrl || (wall && generatedTileSrc(qv, wallManifest)) ? "zoom-in" : "default" }}>
              <span className="ad-cat" style={{ top: 14, left: 14 }}>{qv.brand || (mode !== "sneaker" ? "Clothing" : "Sneakers")}</span>
              {/* The wall's popup draws the full-resolution original — the
                  file the lightbox opens — with the cached thumbnail as its
                  offline fallback (round 3, item 2). Called directly, not
                  through the inline Photo, so a re-render never remounts it. */}
              {wall
                ? <WallPair key={qv.id} p={qv} gen={generatedTileSrc(qv, wallManifest)}
                            // the lightbox opens on the slide on screen: studio first, or the original first
                            onOpen={(i, genOk) => {
                              const orig = productPhotos(qv);
                              const ph = genOk ? wallPhotoList(qv, orig, wallManifest) : orig;   // a tile that failed to load stays out
                              // from the original slide: original, then studio, then any gallery photos (the pair stays adjacent)
                              if (ph.length) onViewPhoto(genOk && i === 1 && ph.length > 1 ? [ph[1], ph[0], ...ph.slice(2)] : ph);
                            }}
                            fallback={<span style={{ fontSize: 110 }}>{qv.photo || "👟"}</span>} />
                : <StudioPhoto product={qv} alt={qv.name} style={{ width: "100%", height: "100%", objectFit: "contain", cursor: "zoom-in" }}
                               onClick={(e) => { e.stopPropagation(); onViewPhoto(withStudioFirst(qv, productPhotos(qv))); }}
                               fallback={<Photo p={qv} big />} />}
            </div>
            <div className="ad-svbody">
              <div>
                {wall && qvFrom && (
                  <button type="button" className="ad-svback" onClick={backToQvFrom}>← back to {qvFrom.p.name}</button>
                )}
                <div className="ad-svname">{qv.name}
                  {isDeactivated(qv) && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 800, letterSpacing: ".06em", padding: "2px 7px", borderRadius: 6, background: "rgba(150,160,190,.18)", border: "1px solid rgba(150,160,190,.4)", color: "#B9C0D4", verticalAlign: "middle" }}>DEACTIVATED</span>}
                </div>
                {qvPrice !== null
                  ? <div className="ad-svprice" style={{ marginTop: 6 }}>{fmtR(qvPrice)}</div>
                  : <div className="ad-noprice" style={{ marginTop: 6, color: "rgba(233,238,255,.35)", fontWeight: 700 }}>No price set</div>}
              </div>
              {flow === "order" ? (
                <>
                  <div>
                    <div className="ad-qlab">Select a size</div>
                    {/* Inline availability note — above the size row, shown when
                        a greyed (zero-at-hub) size is tapped or an add asked for
                        more than the hub can still cover. Live: recomputes
                        remaining (hub minus cart) every render and hides once
                        more is addable than when it was raised. */}
                    {qvNa && (clothingOrder || deadForOrder(qv) || qvNa.snk) && (() => {
                      // Sneaker ✕ note (2026-09-01): raised by tapping a ✕
                      // tile; says WHY (empty vs reserved vs already-in-cart)
                      // instead of leaving "reserved" indistinguishable from
                      // "doesn't exist". Self-hides once the size frees up.
                      if (qvNa.snk && !deadForOrder(qv)) {
                        // The wall's strip under the pills says it, quietly.
                        if (wall) return null;
                        // Belt on the toggle's clear: partner mode lifts the
                        // grey-out, so the note must never outlive it either way.
                        if (qvDP || !sneakerOut?.(qv, qvNa.size)) return null;
                        return (
                          <>
                            <div style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, marginBottom:8 }}>
                              {sneakerBlockNoteText(qvNa.size, sneakerOutWhy?.(qv, qvNa.size))}
                            </div>
                            {/* The desktop twin of the phone sheet's strip. The
                                reason above is unchanged; this only adds what
                                can be sold instead. */}
                            {(() => {
                              const full = alternativesFor?.(qv, qvNa.size) ?? null;
                              const alt = full && { ...full, rows: full.rows.slice(0, MAX_ALTERNATIVES_SHOWN) };
                              return (
                                <AlternativesStrip compact key={`${qv.id}|${qvNa.size}`} rows={alt ? alt.rows : null}
                                                   requestedSize={qvNa.size}
                                                   onShown={() => onAlternativesShown?.("quickview", qv, qvNa.size, alt)}
                                                   onPick={(row) => { onAlternativePicked?.("quickview", qv, qvNa.size, row); pickQvAlternative(row, qvNa.size); }} />
                              );
                            })()}
                          </>
                        );
                      }
                      const have = hubQty(qv.id, qvNa.size);
                      const rem = have - clothingInCart(qv.id, qvNa.size);
                      // Deactivation is not a stock condition — its note never
                      // self-hides on availability.
                      if (!deadForOrder(qv) && rem > qvNa.left) return null;
                      const text = deadForOrder(qv)
                        ? `${qv.name} is deactivated — a finished line. Its sizes can't be ordered.`
                        : have <= 0
                        ? `Size ${formatSize(qvNa.size, qv)} isn't available at ${hubLabelFor(qv.id)} right now — it can't be ordered.`
                        : rem <= 0
                          ? `Your cart already has all ${have} of size ${formatSize(qvNa.size, qv)} that ${hubLabelFor(qv.id)} holds.`
                          : `Only ${rem} more of size ${formatSize(qvNa.size, qv)} can be added — ${hubLabelFor(qv.id)} holds ${have}.`;
                      return (
                        <div style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, marginBottom:8 }}>
                          {text}
                        </div>
                      );
                    })()}
                    {!qvNa && !qvDP && unavailableIds?.has(qv.id) && (
                      <div data-testid="qv-unavailable" style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, marginBottom:8 }}>
                        {unavailableHintFor?.(qv)}
                      </div>
                    )}
                    <div className="ad-svsz" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {sizesOf(qv).map(sz => {
                        // Clothing (and a deactivated line, #445) keeps its
                        // note-raising tap; a sneaker size its serving hub has
                        // none available of (Hub 1 or Hub 2) is simply not
                        // tappable (✕). The Display Partner toggle lifts the
                        // ✕ — a partner request exists to ask for what Hub 1
                        // lacks, and that lane stays Hub 1's.
                        // S70: still loading → never ✕, and the tap waits.
                        const szLoading = !clothingOrder && !qvDP && !deadForOrder(qv) && !!sneakerLoading?.(qv, sz);
                        const snkOut = !clothingOrder && !qvDP && !deadForOrder(qv) && !szLoading && !!sneakerOut?.(qv, sz);
                        const out = orderSizeOut(qv, { clothingOrder, hubQty: hubQty(qv.id, sz), deactivated: deadForOrder(qv) }) || snkOut;
                        // The glyph gates nothing. S95 (Junid, 17 Dec 2026):
                        // it IS drawn on a ✕ size (never a deactivated one), and
                        // a tap on that size opens the display pop-up.
                        // S95: drawn on an out size too (Junid, 17 Dec 2026).
                        const dInfo = !clothingOrder && !deadForOrder(qv)
                          ? sneakerDisplayInfo?.(qv, sz, out) : null;
                        return (
                          <button key={sz} aria-pressed={qvSize === sz} aria-disabled={out}
                            // The ✕ is gone here too. sizeChipTheme carries the
                            // four-axis container difference and, since
                            // 2026-10-20, the strike-through on a no-stock size.
                            // ONE STYLE FOR EVERY AVAILABLE CHIP. A marked size
                            // is not a different kind of chip; the glyph in the
                            // corner is the whole difference (it is absolutely
                            // positioned, and quickViewSizeChipStyle already
                            // carries the position:relative it needs).
                            style={szLoading ? { ...quickViewSizeChipStyle({ out: false }), ...SIZE_LOADING_STYLE } : quickViewSizeChipStyle({ out })}
                            aria-busy={szLoading || undefined} title={szLoading ? "Checking stock…" : undefined}
                            onClick={() => {
                              if (szLoading) return;
                              // Deselect FIRST — before the out gate — so a
                              // size that went ✕ while selected can still be
                              // un-stuck.
                              if (qvSize === sz) {
                                setQvNa(null); setQvSize(null);
                                return;
                              }
                              // A sneaker ✕ tap raises the why-note (snk flag)
                              // instead of dying silently — reserved stock
                              // otherwise reads as "size doesn't exist".
                              if (out && snkOut && dInfo && onAgedDisplay?.(qv, sz, () => { setQv((cur) => cur || qv); setQvNa({ size: sz, left: 0, snk: true }); })) { setQvNa(null); return; }
                              if (out) {
                                const snk = !(clothingOrder || deadForOrder(qv));
                                setQvNa(snk ? { size: sz, left: 0, snk: true } : { size: sz, left: 0 });
                                return;
                              }
                              if (!qvDP && onAgedDisplay?.(qv, sz)) { setQvNa(null); return; }
                              setQvNa(null); setQvSize(sz);
                            }}>
                            {kidsBothLabel(sz, qv) ?? (sz === "Free Size" ? "One size" : formatSize(sz, qv))}{snkOut && sneakerOutWhy?.(qv, sz)?.reservedHolders?.length ? <span style={{ display:"block", fontSize:"0.55rem", fontWeight:700, lineHeight:1.1, opacity:.85 }}>Reserved</span> : null}{snkOut ? <span style={{ position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)", whiteSpace:"nowrap" }}>not available</span> : null}
                            {dInfo ? (
                              <span aria-label="this size is on a display" style={{ position:"absolute", top:1, right:2, lineHeight:1 }}>
                                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="rgba(157,188,255,.75)" strokeWidth="3"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    {/* THESE HAVE IT (wall, round 3 item 10): a ✕ size's
                        alternatives as a strip INSIDE the popup, under the
                        pills — a suggestion, not a screen. Raised by the same
                        ✕ tap as the classic note (qvNa.snk); Display Partner
                        lifts every ✕, so it lifts the strip too. A tile swaps
                        this popup to that shoe in place. */}
                    {wall && qvNa?.snk && !clothingOrder && !deadForOrder(qv) && (() => {
                      const alt = alternativesFor?.(qv, qvNa.size) ?? null;
                      const stillOut = !!sneakerOut?.(qv, qvNa.size);
                      return (
                        // Hidden, not unmounted, under Display Partner: a remount
                        // would log "shown" again on every toggle.
                        <WallAlternatives key={`${qv.id}|${qvNa.size}`} hidden={qvDP} rows={alt ? alt.rows : null} requestedSize={qvNa.size}
                          line={quietBlockLine(qvNa.size, sneakerOutWhy?.(qv, qvNa.size), stillOut)}
                          // Its own surface: it shows up to 18, the strip 8, and
                          // /alternatives_log must be able to tell them apart.
                          onShown={() => onAlternativesShown?.("wall", qv, qvNa.size, alt)}
                          // Logged only when the pick really swaps the popup.
                          onPicked={(row) => { if (!alternativeSelection(row, qvNa.size)) return; onAlternativePicked?.("wall", qv, qvNa.size, row); pickWallAlternative(row, qvNa.size); }} />
                      );
                    })()}
                  </div>
                  {/* Display Partner request — sneakers only; one line, size optional. */}
                  {!clothingOrder && (
                  <div>
                    <div className="ad-qlab">Display Partner (optional)</div>
                    {/* The toggle drops any sneaker ✕ note: partner mode lifts
                        every ✕, and a note still saying "can't be ordered"
                        above a now-selectable size contradicts the screen
                        (adversarial review). */}
                    <button onClick={() => { setQvDP(v => !v); setQvNa(null); }}
                            style={{ padding: "9px 15px", borderRadius: 10, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                                     border: `1px solid ${qvDP ? "#4A7FFF" : "rgba(255,255,255,.14)"}`,
                                     background: qvDP ? "rgba(74,127,255,.18)" : "rgba(255,255,255,.03)",
                                     color: qvDP ? "#9DBCFF" : "rgba(233,238,255,.55)", display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span style={{ width: 15, height: 15, borderRadius: 4, border: `1px solid ${qvDP ? "#4A7FFF" : "rgba(255,255,255,.25)"}`, background: qvDP ? "#4A7FFF" : "transparent", color: "#04120a", fontSize: 11, fontWeight: 900, display: "grid", placeItems: "center" }}>{qvDP ? "✓" : ""}</span>
                      Request Display Partner
                    </button>
                  </div>
                  )}
                  {(() => {
                    // Clothing: size mandatory, no Display Partner (its UI is
                    // hidden above; ignore any lingering qvDP from sneaker mode).
                    const dp = !clothingOrder && qvDP;
                    const canAdd = clothingOrder ? !!qvSize : (!!qvSize || dp);
                    const doAdd = () => {
                      if (!canAdd) return;
                      if (dp) { onAddDisplayPartner(qv, qvSize || null); setQv(null); return; }
                      // Clothing: quickAdd caps at hub-minus-cart availability
                      // and returns what it actually added — a short add keeps
                      // the quick-view open with the explanatory note.
                      const added = onQuickAdd(qvLive, qvSize, qvQty);
                      if (clothingOrder && added < qvQty) { setQvNa({ size: qvSize, left: 0 }); return; }
                      // A ZERO add (a sneaker size that went ✕ while the panel
                      // was open) must not close the panel as if it succeeded.
                      if (!added) return;
                      setQv(null);
                    };
                    const label = dp
                      ? (qvSize ? `Add size ${formatSize(qvSize, qv)} + Display Partner` : "Add Display Partner request")
                      : (qvSize ? `Add ${qvQty} × ${qvSize === "Free Size" ? "OS" : formatSize(qvSize, qv)} to order` : (clothingOrder ? "Select a size" : "Select a size or Display Partner"));
                    return (
                      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: "auto" }}>
                        <div className="ad-step" style={{ height: 48, opacity: dp ? .4 : 1 }}>
                          <button style={{ width: 34, height: 46, fontSize: 18 }} disabled={dp} onClick={() => setQvQty(q => Math.max(1, q - 1))}>−</button>
                          <span style={{ minWidth: 34, fontSize: 14 }}>{qvQty}</span>
                          <button style={{ width: 34, height: 46, fontSize: 18 }} disabled={dp} onClick={() => setQvQty(q => Math.min(10, q + 1))}>+</button>
                        </div>
                        <button className="ad-svadd" disabled={!canAdd} onClick={doAdd}>{label}</button>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <>
                  {/* Refill: multi-size quantity grid (mirrors ClothingCard). */}
                  <div>
                    <div className="ad-qlab">Quantities per size</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(118px,1fr))", gap: 8 }}>
                      {sizesOf(qv).map(sz => {
                        const n = qvRefill[sz] || 0;
                        const setN = v => setQvRefill(q => ({ ...q, [sz]: Math.max(0, Math.min(99, Math.floor(Number(v) || 0))) }));
                        return (
                          <div key={sz} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, background: "rgba(255,255,255,.03)", border: `1px solid ${n ? "rgba(74,222,128,.4)" : "rgba(255,255,255,.1)"}`, borderRadius: 10, padding: "6px 8px" }}>
                            <span style={{ fontSize: 12.5, fontWeight: 700, color: "#dfe7ff" }}>{sz === "Free Size" ? "OS" : formatSize(sz, qv)}</span>
                            <div className="ad-rqty">
                              <button onClick={() => setN(n - 1)}>−</button>
                              <input value={n || ""} placeholder="0" inputMode="numeric" onChange={e => setN(e.target.value)} />
                              <button onClick={() => setN(n + 1)}>+</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {(() => {
                    const totalR = Object.values(qvRefill).reduce((s, v) => s + (v || 0), 0);
                    const doAddR = () => {
                      const lines = Object.entries(qvRefill).filter(([, n]) => n > 0).map(([size, n]) => ({ product: qv, size, qty: n, productType: "clothing" }));
                      if (!lines.length) return;
                      onAddClothing(lines); setQv(null);
                    };
                    return (
                      <button className="ad-svadd" style={{ marginTop: "auto" }} disabled={!totalR} onClick={doAddR}>
                        {totalR ? `Add ${totalR} unit${totalR !== 1 ? "s" : ""} to refill` : "Set a quantity"}
                      </button>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHECKOUT — ordering system (NO money total). Summary + customer + place. */}
      {coOpen && (
        <div className="ad-stage" style={{ overflow: "auto" }} onClick={e => { if (e.currentTarget === e.target && !submitting) setCoOpen(false); }}>
          {/* FIXED SIZE, NO REFLOW (2026-10-20). The panel's size never
              depends on what is typed or how many lines the cart has: the
              summary box is a fixed height (it scrolls inside), the phone hint
              has its line reserved, and the panel does not clip — so a
              customer dropdown floats over it instead of pushing in a
              scrollbar that shifted every field sideways. No max-height
              either: on a short screen the STAGE scrolls (the grid row grows
              with the panel), so nothing spills out of reach. */}
          <div className="ad-sv" data-testid="confirm-order" style={{ gridTemplateColumns: "1fr", width: "min(460px,100%)", overflow: "visible", maxHeight: "none" }}>
            <button className="ad-svclose" onClick={() => !submitting && setCoOpen(false)} aria-label="Close">✕</button>
            <div className="ad-svbody" style={{ gap: 13 }}>
              <div className="ad-svname" style={{ fontSize: 19 }}>Confirm order</div>
              <div data-testid="confirm-summary" style={{ background: "rgba(74,127,255,.05)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 12, padding: "9px 12px", height: 172, boxSizing: "border-box", overflow: "auto" }}>
                <div className="ad-qlab" style={{ margin: "0 0 6px" }}>Order · {units} item{units !== 1 ? "s" : ""}</div>
                {grouped.map(g => (
                  <div key={g.key} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5, color: "#dfe7ff", padding: "4px 0" }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.product?.name}</span>
                    <span style={{ color: "#9DBCFF", fontWeight: 700, flexShrink: 0 }}>{g.dp ? "Display" : `Sz ${formatSize(g.size, g.product)}`}{g.qty > 1 ? ` ×${g.qty}` : ""}</span>
                  </div>
                ))}
              </div>
              <div style={{ position: "relative" }}>
                <div className="ad-qlab">Customer name *</div>
                <input value={customerName} placeholder="e.g. Ahmed" style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                       onChange={e => { setCustomerName(e.target.value); setNameDD(true); }}
                       onFocus={() => setNameDD(true)} onBlur={() => setTimeout(() => setNameDD(false), 150)} />
                {nameDD && <CustomerSuggestionDropdown query={customerName} mode="name" phone={customerPhone} customers={customerIndex} onPick={p => { onPickCustomer(p); setNameDD(false); }} onAddNew={() => setNameDD(false)} />}
              </div>
              <div style={{ position: "relative" }}>
                <div className="ad-qlab">Phone *</div>
                <input value={customerPhone} placeholder="0712345678" inputMode="numeric" maxLength={10} style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                       onChange={e => { setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10)); setPhoneDD(true); }}
                       onFocus={() => setPhoneDD(true)} onBlur={() => setTimeout(() => setPhoneDD(false), 150)} />
                {phoneDD && <CustomerSuggestionDropdown query={customerPhone} mode="phone" customers={customerIndex} onPick={p => { onPickCustomer(p); setPhoneDD(false); }} onAddNew={() => setPhoneDD(false)} />}
                <div data-testid="phone-hint" style={{ color: "#FF6B6B", fontSize: 11, marginTop: 5, minHeight: 15, lineHeight: "15px" }}>
                  {customerPhone && !isValidLocalSAPhone(customerPhone) ? "Enter a 10-digit number starting with 0." : null}
                </div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontSize: 12.5, color: "#dfe7ff" }}>
                <input type="checkbox" checked={marketingOptIn} onChange={e => setMarketingOptIn(e.target.checked)} style={{ width: 17, height: 17, accentColor: "#4A7FFF" }} />
                Customer wants Marathon Club deals
              </label>
              {(() => {
                const phoneOk = isValidLocalSAPhone(customerPhone);
                const canPlace = customerName && phoneOk && units && !submitting;
                const label = !customerName ? "Enter customer name" : !phoneOk ? "Enter a valid phone" : `Place ${grouped.length} order${grouped.length > 1 ? "s" : ""}`;
                // A stock-guard refusal returns false and KEEPS the panel open,
                // so the reason stays on screen beside the cart it names.
                return <>
                  {submitRefusal && <div role="alert" style={SUBMIT_REFUSAL_STYLE}>{submitRefusal}</div>}
                  <button className="ad-svadd" disabled={!canPlace} onClick={async () => { if ((await onPlaceOrder()) !== false) setCoOpen(false); }}>{submitting ? "Placing…" : label}</button>
                </>;
              })()}
            </div>
          </div>
        </div>
      )}

      {/* SHOP SWITCH — a deliberately ALARMING confirm: changing shop re-routes
          every order to a different physical store. */}
      {pendingShop && (
        <div className="ad-stage" onClick={e => { if (e.currentTarget === e.target) setPendingShop(null); }}>
          <div className="ad-sv ad-danger" style={{ gridTemplateColumns: "1fr", width: "min(430px,100%)" }}>
            <div className="ad-svbody" style={{ gap: 15, alignItems: "center", textAlign: "center", padding: "30px 26px 26px" }}>
              <span className="ad-warnpulse" style={{ width: 64, height: 64, borderRadius: "50%", flexShrink: 0, background: "rgba(255,60,60,.14)", border: "2px solid rgba(255,70,70,.6)", display: "grid", placeItems: "center" }}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#FF5A5A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="14"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
              </span>
              <div style={{ fontSize: 11, letterSpacing: ".18em", textTransform: "uppercase", color: "#FF6B6B", fontWeight: 800 }}>Warning · this re-routes orders</div>
              <div className="ad-svname" style={{ fontSize: 21, color: "#fff" }}>Change shop to {labelFor(pendingShop, shopRegistry)}?</div>
              <div style={{ fontSize: 13.5, color: "rgba(233,238,255,.72)", lineHeight: 1.55 }}>
                You're ordering for <b style={{ color: "#fff" }}>{labelFor(effectiveShop, shopRegistry)}</b> right now. Every order you place next goes to <b style={{ color: "#FF8B8B" }}>{labelFor(pendingShop, shopRegistry)}</b> — <b style={{ color: "#fff" }}>if this is a mistake, the wrong store gets the stock.</b>{units ? ` Your ${units} unplaced item${units !== 1 ? "s" : ""} will be removed from the cart.` : ""}
              </div>
              <div style={{ display: "flex", gap: 10, width: "100%", marginTop: 4 }}>
                <button onClick={() => setPendingShop(null)} style={{ flex: 1, padding: 13, borderRadius: 11, border: "1px solid rgba(255,255,255,.2)", background: "rgba(255,255,255,.05)", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
                <button onClick={() => { onSelectShop(pendingShop); setPendingShop(null); }} style={{ flex: "0 0 auto", padding: "13px 20px", borderRadius: 11, border: "1px solid rgba(255,80,80,.7)", background: "rgba(230,40,40,.92)", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", boxShadow: "0 8px 26px -8px rgba(255,50,50,.75)" }}>Yes, switch</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── ASSISTANT LABEL FINDER — lives in components/assistant/AssistantLabelFinder.jsx
// (lifted out 2026-08-23 so it renders in a test like every other label surface).

// Exported for assistantView.allStores.render.test.jsx only.
export function AssistantView({ products, onExit, orders = [] }) {/*@lifted useAssistantEngine (engine/assistant.jsx)*/
  const {
    labelFinderOpen, setLabelFinderOpen, search, setSearch, mode, setMode, wantsClothing, isRefillMode, shopRegistry, assistantUser, isDesktop, homeShop,
    availableShops, noStoreAccess, singleShop, effectiveShop, servingHub, clothingHubLabelOf, hubQty, pendingShopSwitch, setPendingShopSwitch,
    requestShopSwitch, commitShopDirect, confirmShopSwitch, destConfirm, setDestConfirm, runDestConfirm, selected, setSelected, setQvSheetProduct,
    fullPhoto, setFullPhoto, trackingOpen, setTrackingOpen, trackingPending, showScrollTop, scrollToTop, pendingSize, setPendingSize, naNote, setNaNote,
    selectedSizes, pendingQty, setPendingQty, pendingDisplayPartner, setPendingDisplayPartner, cart, split, setSplit, clothingInCart, checkoutOpen,
    setCheckoutOpen, customerName, setCustomerName, customerPhone, setCustomerPhone, marketingOptIn, setMarketingOptIn, lastOrders, setLastOrders,
    submitting, cartClearedNote, setCartClearedNote, submitRefusal, nameDropdownOpen, setNameDropdownOpen, phoneDropdownOpen, setPhoneDropdownOpen,
    customerIndex, pickCustomer, base, browse, deadForOrder, deferredSearch, wallPreview, sneakerOut, sneakerLoading, sneakerOutWhy, sneakerDisplayInfo,
    displaySellPrompt, setDisplaySellPrompt, askAgedDisplay, orderDisplayPair, displaySoldToday, unavailableIds, splitOn, splitShown, filtered, ordered,
    photoGrid, unavailableHintFor, alternativesFor, logAlternativesShown, logAlternativePicked, isCustomerLine, hasCustomerInCart, customerCount,
    refillCount, resetSheet, pickAlternative, addToCart, addClothingLines, quickAdd, removeOneLine, addDisplayPartner, removeFromCart, openCheckout,
    closeCheckout, placeOrders, placeRefillRequests,
  } = useAssistantEngine({ products, onExit, orders });/*@back*/

  const sheetStyle = {
    background:CARD, border:BORDER,
    borderTopLeftRadius:RADIUS, borderTopRightRadius:RADIUS,
    padding:"2rem", width:"100%", maxWidth:"520px", maxHeight:"85vh", overflowY:"auto",
    boxShadow: "0 -4px 30px rgba(60,110,255,.12)",
  };

  // Phase 15: a user assigned to zero stores can't place orders anywhere. Block
  // the whole order surface with a clear message rather than showing an empty
  // store toggle + product grid that would route nowhere.
  if (noStoreAccess) {
    return (
      <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto",
                    display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:18, padding:"0 28px", textAlign:"center" }}>
        <div style={{ fontSize:40 }}>🔒</div>
        <div style={{ fontSize:18, fontWeight:700 }}>No store assigned</div>
        <div style={{ fontSize:14, color:"rgba(255,255,255,.5)", lineHeight:1.5, maxWidth:300 }}>
          Your account isn't assigned to any store yet, so you can't place orders. Contact an admin to get access.
        </div>
        <button onClick={onExit}
                style={{ marginTop:6, background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)",
                         borderRadius:10, padding:"10px 18px", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:FONT }}>
          ← Switch View
        </button>
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:880, margin:"0 auto", overflowX:"hidden", paddingBottom: cart.length > 0 ? 90 : 40 }}>
      {/* Desktop workspace (≥1024px, sneaker + clothing customer orders) —
          full-screen overlay reusing this view's cart + checkout. Phone/iPad
          + CR fall through to the existing layout below. The shared Checkout
          sheet and photo lightbox (rendered later) surface over it. */}
      {/* The tongue-label finder overlay — surfaces over BOTH layouts. */}
      <BtHandoffStatus />
      <DisplaySellPrompt prompt={displaySellPrompt} onOrder={orderDisplayPair} onClose={() => setDisplaySellPrompt(null)}
        onShowAlternatives={() => { const pr = displaySellPrompt; setDisplaySellPrompt(null); pr?.showAlternatives?.(); }} />
      {labelFinderOpen && (
        <AssistantLabelFinder products={base}
          onFound={(p) => { setLabelFinderOpen(false); resetSheet(); setSelected(p); }}
          onClose={() => setLabelFinderOpen(false)} />
      )}
      {isDesktop && !noStoreAccess && (
        <AssistantDesktop
          products={browse} searchResults={ordered} effectiveShop={effectiveShop} availableShops={availableShops}
          deadForOrder={deadForOrder}
          onSelectShop={homeShop ? requestShopSwitch : commitShopDirect} confirmShopLocally={!homeShop} shopRegistry={shopRegistry}
          search={search} setSearch={setSearch} onLabelFind={() => setLabelFinderOpen(true)}
          cart={cart} onQuickAdd={quickAdd} onRemoveOne={removeOneLine} onAddDisplayPartner={addDisplayPartner}
          onAgedDisplay={askAgedDisplay} displaySoldToday={displaySoldToday}
          splitUi={{ split, setSplit, priceOrder: splitShown.priceOrder, loading: splitShown.loading && filtered.length === 0,
                     lastPairIds: splitShown.lastPairIds }}
          onViewPhoto={setFullPhoto} onSwitchView={onExit}
          userEmail={assistantUser?.email || ""} mode={mode} setMode={setMode} wallPreview={wallPreview}
          customerName={customerName} setCustomerName={setCustomerName}
          customerPhone={customerPhone} setCustomerPhone={setCustomerPhone}
          marketingOptIn={marketingOptIn} setMarketingOptIn={setMarketingOptIn}
          submitting={submitting} onPlaceOrder={placeOrders} submitRefusal={submitRefusal}
          customerIndex={customerIndex} onPickCustomer={pickCustomer}
          onAddClothing={addClothingLines} onPlaceRefill={placeRefillRequests}
          onOpenTracking={() => setTrackingOpen(true)} trackingPending={trackingPending}
          hubQty={hubQty} servingHubLabel={HUB_LABELS[servingHub] || servingHub} clothingHubLabelOf={clothingHubLabelOf} sneakerOut={sneakerOut} sneakerOutWhy={sneakerOutWhy} sneakerDisplayInfo={sneakerDisplayInfo} sneakerLoading={sneakerLoading} onQuickViewProduct={setQvSheetProduct}
          alternativesFor={alternativesFor}
          unavailableIds={unavailableIds} unavailableHintFor={unavailableHintFor}
          onAlternativesShown={logAlternativesShown} onAlternativePicked={logAlternativePicked} />
      )}
      {/* Responsive product-grid columns: phone stays 2-up (photo) / 1-up (refill);
          iPad (≥768px) goes 5-up (photo) / 2-up (refill). Fixed counts (not auto-fill)
          so it's exactly 5 across on tablet regardless of orientation. */}
      <style>{`
        .mc-grid-photo  { grid-template-columns: repeat(2, 1fr); }
        .mc-grid-refill { grid-template-columns: 1fr; }
        @media (min-width: 768px) {
          .mc-grid-photo  { grid-template-columns: repeat(5, 1fr); }
          .mc-grid-refill { grid-template-columns: repeat(2, 1fr); }
        }
        /* Siri-style price: all 4 candidate hues mixed into one animated,
           iridescent gradient that drifts across the text. */
        .mc-price-siri {
          background: linear-gradient(90deg, #6E7BFF, #5D8BFF, #8A6DFF, #7F5AF0, #8A6DFF, #5D8BFF, #6E7BFF);
          background-size: 300% 100%;
          -webkit-background-clip: text; background-clip: text;
          -webkit-text-fill-color: transparent; color: transparent;
          animation: mcPriceSiri 4s linear infinite;
        }
        @keyframes mcPriceSiri { from { background-position: 0% 0; } to { background-position: 300% 0; } }
        @media (prefers-reduced-motion: reduce) { .mc-price-siri { animation: none; } }
      `}</style>
      {/* TOP BAR */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 12px" }}>
        <div onClick={onExit}
             style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.1)", borderRadius:10, padding:"8px 14px", display:"flex", alignItems:"center", gap:6, cursor:"pointer" }}>
          <span style={{ fontSize:12, color:"rgba(255,255,255,.7)" }}>← Switch View</span>
        </div>
        <div style={{ textAlign:"center" }}>
          <div style={{ fontSize:10, color:"rgba(255,255,255,.4)", letterSpacing:"0.5px" }}>Viewing as:</div>
          <div style={{ fontSize:15, fontWeight:700, color:"#4A7FFF", letterSpacing:"0.5px" }}>ASSISTANT</div>
        </div>
        {/* Spacer balances the ← Switch View button so "ASSISTANT" stays
            centred; the product mode selector now lives in its own row below. */}
        <div style={{ width:92 }} />
      </div>

      {/* Product mode — Sneakers / Clothing, both CUSTOMER order flows.
          Clothing was restored 2026-07-16, now routed to the universe's CR hub
          (hub2/hub3) with live per-size availability. The CR (manual Clothing
          Refill) option stays RETIRED (owner decision 2026-07-12, engine
          go-live) — the auto-refill engine detects sales and creates refill
          requests itself; the CR plumbing (ClothingCard / addClothingLines /
          placeRefillRequests) is kept intact behind mode==="cr" as the manual
          fallback if automation ever needs bypassing. */}
      <div style={{ display:"flex", justifyContent:"center", padding:"0 14px 8px" }}>
        <div style={{ display:"flex", width:"100%", maxWidth:360, background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:3, gap:2 }}>
          {[["sneaker","Sneakers"],["clothing","Clothing"]].map(([val, label]) => {
            const on = mode === val;
            return (
              <button key={val} onClick={() => { setMode(val); resetSheet(); }}
                style={{ flex:1, padding:"7px 6px", borderRadius:9, border:"none", cursor:"pointer", fontSize:12, fontWeight:700,
                         background: on ? "rgba(60,110,255,.25)" : "transparent",
                         color: on ? "#fff" : "rgba(255,255,255,.5)",
                         boxShadow: on ? "0 0 6px rgba(60,110,255,.35)" : "none" }}>
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SHOP toggle — the assistant picks which physical shop (Marathon PE /
          Trophy / Pine) the order is for; this is recorded as order.destShop and
          drives the warehouse→shop transfer on dispatch. Per-device localStorage.
          Only renders shops this user is assigned to (expanded from their
          central/pine assignment); hidden entirely when they have exactly one
          (auto-selected by the clamp effect) so there's zero chance of mis-picking. */}
      {!singleShop && (
      <div style={{ display:"flex", justifyContent:"center", padding:"0 14px 8px" }}>
        <div style={{ display:"flex", flexWrap:"wrap", justifyContent:"center", maxWidth:"100%", background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:3, gap:2 }}>
          {availableShops.map((s) => {
            const on = effectiveShop === s.id;
            return (
              <button key={s.id} onClick={() => requestShopSwitch(s.id)}
                style={{ padding:"6px 14px", borderRadius:9, border:"none", cursor:"pointer", fontSize:11.5, fontWeight:700,
                         background: on ? "rgba(60,110,255,.25)" : "transparent",
                         color: on ? "#fff" : "rgba(255,255,255,.5)",
                         boxShadow: on ? "0 0 6px rgba(60,110,255,.35)" : "none" }}>
                {labelFor(s.id, shopRegistry)}
              </button>
            );
          })}
        </div>
      </div>
      )}

      {cartClearedNote && (
        <div role="status" data-testid="cart-cleared-note"
             style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:96, zIndex:99980, width:"min(560px, calc(100vw - 28px))", boxSizing:"border-box",
                      padding:"12px 14px", borderRadius:12, display:"flex", gap:10, alignItems:"center",
                      background:"rgba(40,26,4,.96)", border:"1px solid rgba(255,159,10,.7)", color:"#fff", fontSize:13.5, boxShadow:"0 10px 30px rgba(0,0,0,.6)" }}>
          <span style={{ flex:1 }}>
            Shop changed to {labelFor(cartClearedNote.to, shopRegistry)} — the {cartClearedNote.n} item{cartClearedNote.n > 1 ? "s" : ""} in the cart for {labelFor(cartClearedNote.from, shopRegistry)} were removed. Add them again if they are for {labelFor(cartClearedNote.to, shopRegistry)}.
          </span>
          <button onClick={() => setCartClearedNote(null)} aria-label="Dismiss"
                  style={{ background:"transparent", border:"none", color:"#fff", cursor:"pointer", fontSize:16 }}>✕</button>
        </div>
      )}
      {/* ── SHOP-SWITCH WARNING MODAL ──────────────────────────────────────────
          Red, blocking, deliberately alarming. Fires when the assistant taps a
          DIFFERENT shop on the toggle. Names the from/to shops in plain words,
          spells out that every future order routes to the new store, and flags
          any cart lines that would go with it. Only "Yes, switch" commits. */}
      {pendingShopSwitch && (() => {
        const fromLabel = labelFor(effectiveShop, shopRegistry);
        const toLabel   = labelFor(pendingShopSwitch, shopRegistry);
        const cartCount = cart.length;
        return (
          <div onClick={() => setPendingShopSwitch(null)}
               style={{ position:"fixed", inset:0, zIndex:9999, background:"rgba(0,0,0,.8)", backdropFilter:"blur(3px)",
                        display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
            <div onClick={e => e.stopPropagation()}
                 style={{ width:"100%", maxWidth:380, background:"#1c0e0e", border:"2px solid rgba(255,70,70,.6)",
                          borderRadius:18, padding:"26px 22px", textAlign:"center", fontFamily:FONT,
                          boxShadow:"0 0 44px rgba(255,45,45,.4)" }}>
              <div style={{ fontSize:46, lineHeight:1, marginBottom:12 }}>⚠️</div>
              <div style={{ color:"#FF5C5C", fontWeight:800, fontSize:19, letterSpacing:".4px", marginBottom:12 }}>
                CHANGING STORE
              </div>
              <div style={{ color:"#fff", fontSize:14.5, lineHeight:1.55, marginBottom:9 }}>
                Switching from <strong style={{ color:"#FFD166" }}>{fromLabel}</strong> to{" "}
                <strong style={{ color:"#FF8A8A" }}>{toLabel}</strong>.
              </div>
              <div style={{ color:"rgba(255,255,255,.78)", fontSize:13.5, lineHeight:1.55, marginBottom: cartCount ? 12 : 22 }}>
                Every order you place will now go to <strong style={{ color:"#FF8A8A" }}>{toLabel}</strong>.
                If this is the wrong store, the stock ships to the wrong branch.
              </div>
              {cartCount > 0 && (
                <div style={{ color:"#FFD166", fontSize:12.5, fontWeight:700, marginBottom:22, lineHeight:1.5,
                              background:"rgba(245,196,81,.1)", border:"1px solid rgba(245,196,81,.35)",
                              borderRadius:10, padding:"9px 11px" }}>
                  You have {cartCount} item{cartCount > 1 ? "s" : ""} in the cart — switching empties it; add them again for {toLabel}.
                </div>
              )}
              <div style={{ display:"flex", gap:10 }}>
                <button onClick={() => setPendingShopSwitch(null)}
                        style={{ flex:1, padding:"13px 0", borderRadius:11, border:"1px solid rgba(255,255,255,.28)",
                                 background:"transparent", color:"#fff", fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:FONT }}>
                  Cancel
                </button>
                <button onClick={confirmShopSwitch}
                        style={{ flex:1.4, padding:"13px 8px", borderRadius:11, border:"none",
                                 background:"#E03131", color:"#fff", fontWeight:800, fontSize:14, cursor:"pointer", fontFamily:FONT }}>
                  Switch to {toLabel}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Placement destination confirm ── fires on the FIRST order of a shop-
          session for multi-shop users (see PLACEMENT DESTINATION GUARD). Calmer
          than the red switch modal — it's a routine "confirm where this ships",
          the backstop for a device left on the wrong shop that never switched. */}
      {destConfirm && (() => {
        const toLabel = labelFor(effectiveShop, shopRegistry);
        return (
          <div onClick={() => { setDestConfirm(null); setCheckoutOpen(false); }}
               style={{ position:"fixed", inset:0, zIndex:9999, background:"rgba(0,0,0,.8)", backdropFilter:"blur(3px)",
                        display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
            <div onClick={e => e.stopPropagation()}
                 style={{ width:"100%", maxWidth:380, background:"#0c1730", border:"2px solid rgba(74,127,255,.6)",
                          borderRadius:18, padding:"26px 22px", textAlign:"center", fontFamily:FONT,
                          boxShadow:"0 0 44px rgba(60,110,255,.35)" }}>
              <div style={{ fontSize:42, lineHeight:1, marginBottom:12 }}>🏬</div>
              <div style={{ color:"#6A9FFF", fontWeight:800, fontSize:18, letterSpacing:".4px", marginBottom:12 }}>
                CONFIRM STORE
              </div>
              <div style={{ color:"#fff", fontSize:14.5, lineHeight:1.55, marginBottom:9 }}>
                This order ships to <strong style={{ color:"#FFD166" }}>{toLabel}</strong>.
              </div>
              <div style={{ color:"rgba(255,255,255,.72)", fontSize:13, lineHeight:1.55, marginBottom:22 }}>
                If the customer is at a different branch, tap <strong style={{ color:"#fff" }}>Wrong store</strong> and switch
                stores first — otherwise the stock ships to the wrong shop.
              </div>
              <div style={{ display:"flex", gap:10 }}>
                <button onClick={() => { setDestConfirm(null); setCheckoutOpen(false); }}
                        style={{ flex:1, padding:"13px 0", borderRadius:11, border:"1px solid rgba(255,255,255,.28)",
                                 background:"transparent", color:"#fff", fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:FONT }}>
                  Wrong store
                </button>
                <button onClick={runDestConfirm}
                        style={{ flex:1.4, padding:"13px 8px", borderRadius:11, border:"none",
                                 background:"#2F6FE0", color:"#fff", fontWeight:800, fontSize:14, cursor:"pointer", fontFamily:FONT }}>
                  Send to {toLabel}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mode hint line — clarifies where CR refill orders go. (The customer
          "Clothing → Hub C" mode was removed; only Sneakers + CR remain.) */}
      {mode === "cr" && (
        <div style={{ textAlign:"center", fontSize:10, color:"rgba(255,255,255,.4)", letterSpacing:"0.3px", padding:"0 14px 8px" }}>
          Store refill — set quantities per size
        </div>
      )}

      {/* "Shop stock · view only" card REMOVED from the assistant view (owner
          decision 2026-07-16). The ShopStockPanel/ShopStockList components are
          kept intact above in case the card returns elsewhere. */}

      {/* PLACE ORDER HERO */}
      <div style={{ position:"relative", width:"100%", height:160, overflow:"hidden", marginBottom:4 }}>
        <img src="/hero/place-order.jpg" alt="Place Order" style={{ position:"absolute", top:0, left:0, width:"100%", height:"100%", objectFit:"cover", objectPosition:"center" }}/>
        <div style={{ position:"absolute", inset:0, background:"linear-gradient(to right,rgba(0,0,0,.3),transparent 30%,transparent 60%,rgba(0,0,0,.3))" }}/>
        <div style={{ position:"absolute", bottom:0, left:0, right:0, height:50, background:"linear-gradient(transparent,#000)" }}/>
        <div style={{ position:"absolute", top:0, left:0, right:0, height:30, background:"linear-gradient(#000,transparent)" }}/>
      </div>
      <div style={{ fontSize:14, color:"rgba(255,255,255,.35)", padding:"2px 14px 14px" }}>Tap a product to add it to the cart</div>

      <div style={{ padding:"0 13px" }}>
      {/* ── Confirmation banner ── */}
      {lastOrders.length > 0 && (() => {
        // Clothing now appears in both flows, so key the headline off the
        // refill marker rather than productType (customer clothing → Hub C
        // reads as a normal customer order).
        const isRefill = lastOrders[0].customerName === "Shop Refill";
        const headline = isRefill
          ? `Refill request placed — ${lastOrders.length} line${lastOrders.length > 1 ? "s" : ""}`
          : `${lastOrders.length} order${lastOrders.length > 1 ? "s" : ""} placed for ${lastOrders[0].customerName}`;
        return (
          <div style={{ background:"rgba(0,150,70,.1)", border:"1px solid rgba(0,150,70,.3)", borderRadius:RADIUS, padding:"1.25rem", marginBottom:"1.5rem", display:"flex", alignItems:"flex-start", gap:"1rem" }}>
            <div style={{ flex:1 }}>
              <div style={{ color:"#4ADE80", fontWeight:"600", marginBottom:"0.3rem", fontSize:"0.9rem" }}>
                {headline}
              </div>
              {lastOrders.map(o => (
                <div key={o.id} style={{ color:"#888", fontSize:"0.82rem" }}>
                  <strong style={{ color:"#ccc" }}>#{o.id}</strong> — {o.productName}{o.size ? ` Sz ${formatSize(o.size, o)}` : ""}{o.qty && o.qty > 1 ? ` × ${o.qty}` : ""}
                </div>
              ))}
            </div>
            <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:8 }}>
              <button onClick={() => setLastOrders([])} style={{ background:"transparent", border:"none", color:"#555", cursor:"pointer", fontSize:"1rem" }}>✕</button>
              {/* Reprint the slip if the auto-print was dismissed or failed — the
                  only recovery path for a physical hand-to-customer receipt.
                  Desktop-only, matching the auto-print: no thermal printer on phones. */}
              {isDesktop && !isRefill && (
                <button onClick={() => printOrderSlips(lastOrders).catch(err => console.warn("reprint slip failed:", err))}
                        title="Reprint the order slip"
                        style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.14)", borderRadius:8, color:"#cfd6e4", cursor:"pointer", fontSize:"0.72rem", fontFamily:FONT, padding:"5px 10px", whiteSpace:"nowrap" }}>
                  🖨 Reprint slip
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* "Track requests" (refill tracking) button REMOVED from the assistant
          view (owner decision 2026-07-16) — the engine's refill requests are
          the warehouse's concern; shop staff don't need the card. The tracking
          page (RefillTrackingPage / trackingOpen) is kept intact below in case
          an entry point ever returns. */}


      {/* Inline cart summary removed (Phase 12B) — the floating bottom bar
          below the screen is now the single cart trigger. Sneaker users still
          see the cart review inside the Checkout sheet. */}

      {/* SEARCH BAR — desktop has its own in the workspace top bar. */}
      <div style={{ paddingBottom:14, display: isDesktop ? "none" : undefined }}>
        <div style={{ background:"rgba(255,255,255,.04)", border:"1px solid rgba(60,110,255,.3)", borderRadius:22, padding:"12px 16px", display:"flex", alignItems:"center", gap:10 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" stroke="rgba(255,255,255,.35)" fill="none" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products..." style={{ background:"transparent", border:"none", outline:"none", color:"#fff", fontSize:14, flex:1 }}/>
          {isRefillMode ? (
            // Clothing Refill keeps its camera button exactly as it was.
            <button type="button" onClick={() => setLabelFinderOpen(true)} title="Find by the tongue label"
              aria-label="Find by the tongue label"
              style={{ background:"rgba(74,127,255,.12)", border:"1px solid rgba(74,127,255,.3)", color:"#9DBCFF",
                       borderRadius:14, minWidth:40, minHeight:34, fontSize:15, cursor:"pointer", flexShrink:0 }}>
              📷
            </button>
          ) : (
            // S105: ONE button in the camera's place; the camera moved to the right end of the second bar.
            <SplitButton split={split} onToggle={() => setSplit(toggledSplit(split))} />
          )}
        </div>
        {!isRefillMode && <SplitBar split={split} setSplit={setSplit} onLabelFind={() => setLabelFinderOpen(true)} variant="phone" style={{ marginTop: 8 }} />}
      </div>

      {/* PRODUCT GRID — Sneakers AND clothing-for-customer use the 2-col
          tappable photo grid + size-picker sheet. CR (Clothing Refill) uses the
          1-col bulk list with inline qty steppers per size.
          SKIPPED ON DESKTOP: AssistantDesktop is a full-screen overlay drawn OVER
          this layout, so both grids used to build on every render — thousands of
          invisible cards re-rendering behind the workspace on each keystroke.
          The sheets below (size picker, checkout, lightbox) are shared and still
          render for both. */}
      {isDesktop ? null : filtered.length === 0 ? (
        <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem", fontSize:14 }}>
          <AssistantEmptyNote poolEmpty={products.length === 0} stockLoading={!!splitShown.loading} splitOn={splitOn}
            searchTyped={!!deferredSearch.trim()} wantsClothing={wantsClothing} />
        </div>
      ) : isRefillMode ? (
        // Responsive: 1 column on a phone, 2 on iPad (see .mc-grid-refill above).
        <div className="mc-grid-refill" style={{ display:"grid", gap:10 }}>
          {filtered.map(p => (
            <ClothingCard key={p.id} product={p} onAdd={addClothingLines} onViewPhoto={setFullPhoto} allProducts={products} />
          ))}
        </div>
      ) : (
        <>
        {Number.isFinite(displaySoldToday) && (
          <div style={{ margin: "0 0 8px" }}><DisplaySellCounter sold={displaySoldToday} /></div>
        )}
        {/* Responsive: 2 columns on a phone, 5 on iPad (see .mc-grid-photo above). */}
        <div className="mc-grid-photo" style={{ display:"grid", gap:10 }}>
          {photoGrid.map(p => {
            const isSel = selected && selected.id === p.id;
            // Every size out at this shop's own hub (Pine / Concrete only —
            // always false for Marathon PE / Trophy; see unavailableIds).
            const unavail = unavailableIds.has(p.id);
            const cardPrice = retailPriceOf(p);   // docs/ASSISTANT-NO-PRICE-SET.md
            return (
              <div key={p.id} onClick={() => { resetSheet(); setSelected(p); }}
                   style={{ background: isSel ? "rgba(20,40,100,.25)" : "rgba(255,255,255,.03)",
                            border: isSel ? "2px solid #4A7FFF" : "1px solid rgba(255,255,255,.06)",
                            borderRadius:12, overflow:"hidden", cursor:"pointer", position:"relative",
                            boxShadow: isSel ? "0 0 16px rgba(60,110,255,.2)" : "none" }}>
                <div style={{ width:"100%", height:140, position:"relative", background: isSel ? "rgba(60,110,255,.05)" : "rgba(255,255,255,.05)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:52 }}>
                  {/* contain (was cover): photos are mostly 3:4 portrait — cover
                      cropped ~45% of the shoe in this 140px-tall box on phone
                      and tablet too, not just the desktop grid. */}
                  {p.photoUrl
                    ? <StudioPhoto product={p} alt={p.name} style={{ width:"100%", height:"100%", objectFit:"contain", ...(unavail ? { opacity:.38 } : null) }}
                        fallback={<PrimaryPhoto product={p} alt={p.name} style={{ width:"100%", height:"100%", objectFit:"contain", ...(unavail ? { opacity:.38 } : null) }}/>}/>
                    : <span>{p.photo}</span>}
                  {splitShown.lastPairIds.has(p.id) && <DisplayOnlyBadge style={{ bottom: 40, left: 8 }} />}
                  {unavail && (
                    <span data-testid="card-unavailable" style={{ position:"absolute", bottom:8, right:8, background:"rgba(20,14,4,.82)", border:"1px solid rgba(255,170,40,.5)", color:"#FFC46B", fontSize:11, fontWeight:800, letterSpacing:".04em", padding:"3px 8px", borderRadius:999 }}>
                      UNAVAILABLE
                    </span>
                  )}
                  {/* View full photo(s) — opens the gallery viewer (primary + extra
                      angles) without triggering the card's add-to-cart tap. */}
                  {p.photoUrl && (
                    <button onClick={(e) => { e.stopPropagation(); setFullPhoto(withStudioFirst(p, productPhotos(p))); }}
                      title={p.gallery?.length ? `View ${productPhotos(p).length} photos` : "View full photo"}
                      style={{ position:"absolute", top:8, right:8, width:30, height:30, borderRadius:8, border:"none", cursor:"pointer",
                               background:"rgba(0,0,0,.55)", color:"#fff", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>
                    </button>
                  )}
                  {p.gallery?.length > 0 && (
                    <span style={{ position:"absolute", bottom:8, left:8, display:"inline-flex", alignItems:"center", gap:4, background:"rgba(0,0,0,.6)", color:"#fff", fontSize:11, fontWeight:600, padding:"3px 8px", borderRadius:999 }}>
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
                      {productPhotos(p).length}
                    </span>
                  )}
                </div>
                {/* ADMIN ACTIONS ON THE CARD ITSELF (owner spec 2026-08-31):
                    deactivate / reactivate / merge, right where the product is
                    seen. Renders nothing for a non-admin. */}
                <ProductActionsButton product={p} products={products}
                                      style={{ position:"absolute", top:8, left:8, zIndex:2 }} />
                <div style={{ padding:"12px 13px 14px" }}>
                  <div style={{ fontSize:15, fontWeight:700, color:"#fff", marginBottom:4 }}>
                    {p.name}{isDeactivated(p) && <DeactivatedChip small />}
                  </div>
                  {cardPrice !== null ? (
                    <div className="mc-price-siri" style={{ fontSize:16, fontWeight:800, marginBottom:4, width:"fit-content" }}>
                      R{cardPrice.toLocaleString("en-ZA", { minimumFractionDigits:0, maximumFractionDigits:2 })}
                    </div>
                  ) : (
                    <div style={{ fontSize:12, fontWeight:600, color:"rgba(255,255,255,.35)", marginBottom:4 }}>No price set</div>
                  )}
                  <div style={{ fontSize:13, fontWeight:500, color: deadForOrder(p) ? "#B9C0D4" : unavail ? "#FFC46B" : "#4A7FFF" }}>
                    {deadForOrder(p) ? "Deactivated — no sizes on offer" : unavail ? ((p.productType || "sneaker") === "clothing" ? "No sizes right now" : "Tap for similar →") : "Tap to add →"}
                  </div>
                </div>
                <div style={{ position:"absolute", bottom:12, right:12, width:28, height:28,
                              background: isSel ? "rgba(60,110,255,.2)" : "rgba(60,110,255,.1)",
                              border: isSel ? "1px solid #4A7FFF" : "1px solid rgba(60,110,255,.3)",
                              borderRadius:8, display:"flex", alignItems:"center", justifyContent:"center", color:"#4A7FFF", fontSize:16, fontWeight:600 }}>+</div>
              </div>
            );
          })}
        </div>
        </>
      )}
      <div style={{ height:20 }}/>
      </div>

      {/* ── Size picker bottom sheet ── */}
      {selected && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.85)", display:"flex", alignItems:"flex-end", justifyContent:"center", zIndex:1000, paddingBottom:"env(safe-area-inset-bottom, 0px)" }}>
          <div style={sheetStyle}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:"1.5rem" }}>
              <div style={{ display:"flex", alignItems:"center", gap:"1rem" }}>
                {selected.photoUrl
                  ? <div style={{ position:"relative" }}>
                      <StudioPhoto product={selected} alt={selected.name} onClick={() => setFullPhoto(withStudioFirst(selected, productPhotos(selected)))}
                           title="View full photo"
                           style={{ width:"56px", height:"56px", objectFit:"cover", borderRadius:RADIUS, cursor:"zoom-in" }}
                           fallback={<PrimaryPhoto product={selected} alt={selected.name} onClick={() => setFullPhoto(productPhotos(selected))}
                                       title={selected.gallery?.length ? `View ${productPhotos(selected).length} photos` : "View full photo"}
                                       style={{ width:"56px", height:"56px", objectFit:"cover", borderRadius:RADIUS, cursor:"zoom-in" }} />} />
                      {selected.gallery?.length > 0 && (
                        <span style={{ position:"absolute", bottom:-4, right:-4, background:"#4A7FFF", color:"#fff", fontSize:10, fontWeight:700, padding:"1px 6px", borderRadius:999, border:"2px solid #0b0e18" }}>{productPhotos(selected).length}</span>
                      )}
                    </div>
                  : <div style={{ fontSize:"2.8rem" }}>{selected.photo}</div>}
                <div>
                  <div style={{ fontWeight:"700", fontSize:"1.05rem" }}>{selected.name}
                    {isDeactivated(selected) && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, letterSpacing: ".06em", padding: "2px 6px", borderRadius: 6, background: "rgba(150,160,190,.2)", border: "1px solid rgba(150,160,190,.45)", color: "#7A8194", verticalAlign: "middle" }}>DEACTIVATED</span>}
                  </div>
                  <div style={{ color:"#555", fontSize:"0.8rem" }}>{selected.category}</div>
                </div>
              </div>
              <button onClick={resetSheet}
                style={{ ...bGray, borderRadius:"50%", width:"32px", height:"32px", padding:0, display:"flex", alignItems:"center", justifyContent:"center" }}>✕</button>
            </div>

            <div style={{ color:"#888", fontSize:"0.75rem", marginBottom:"0.5rem", textTransform:"uppercase", letterSpacing:"0.08em" }}>Select Size</div>
            {/* Inline availability note — shows ABOVE the size row when a
                greyed (zero-at-hub) size is tapped or an Add asks for more
                than the hub can still cover. Live: it recomputes remaining
                (hub qty minus cart) every render and hides the moment more
                stock is actually addable than when it was raised. */}
            {naNote && ((selected.productType || "sneaker") === "clothing" || deadForOrder(selected) || naNote.snk) && (() => {
              // Sneaker ✕ note (2026-09-01) — the phone-sheet twin of the
              // quick-view's: tapping a ✕ tile says WHY (empty vs reserved
              // vs already-in-cart). Self-hides once the size frees up.
              if (naNote.snk && !deadForOrder(selected)) {
                // Belt on the toggle's clear: partner mode lifts the grey-out,
                // so the note must never outlive it either way.
                if (pendingDisplayPartner || !sneakerOut(selected, naNote.size)) return null;
                return (
                  <>
                    <div style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:"0.82rem", fontWeight:600, marginBottom:"0.65rem" }}>
                      {sneakerBlockNoteText(naNote.size, sneakerOutWhy(selected, naNote.size))}
                    </div>
                    {/* THE REASON IS UNCHANGED. This sits BELOW it and adds
                        nothing to what the refusal says — the X gate blocks
                        exactly what it blocked yesterday, and the only new
                        action on this sheet is choosing a different shoe. */}
                    {(() => {
                      // The phone sheet shows eight; log exactly what it shows.
                      const full = alternativesFor(selected, naNote.size);
                      const alt = full && { ...full, rows: full.rows.slice(0, MAX_ALTERNATIVES_SHOWN) };
                      return (
                        <AlternativesStrip key={`${selected.id}|${naNote.size}`} rows={alt ? alt.rows : null}
                                           requestedSize={naNote.size}
                                           onShown={() => logAlternativesShown("sheet", selected, naNote.size, alt)}
                                           onPick={(row) => { logAlternativePicked("sheet", selected, naNote.size, row); pickAlternative(row); }} />
                      );
                    })()}
                  </>
                );
              }
              const have = hubQty(selected.id, naNote.size);
              const rem = have - clothingInCart(selected.id, naNote.size);
              // A deactivated product's note never self-hides on stock — stock
              // is not the reason its sizes are blocked.
              if (!deadForOrder(selected) && rem > naNote.left) return null;
              const label = clothingHubLabelOf(selected.id);
              const text = deadForOrder(selected)
                ? `${selected.name} is deactivated — a finished line. Its sizes can't be ordered.`
                : have <= 0
                ? `Size ${formatSize(naNote.size, selected)} isn't available at ${label} right now — it can't be ordered.`
                : rem <= 0
                  ? `Your cart already has all ${have} of size ${formatSize(naNote.size, selected)} that ${label} holds.`
                  : `Only ${rem} more of size ${formatSize(naNote.size, selected)} can be added — ${label} holds ${have}.`;
              return (
                <div style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:"0.82rem", fontWeight:600, marginBottom:"0.65rem" }}>
                  {text}
                </div>
              );
            })()}
            {/* An unavailable product (every size out at this shop's own hub):
                say so before a size is tapped, and say what a tap will do. */}
            {!pendingDisplayPartner && (selected.productType || "sneaker") !== "clothing" && !deadForOrder(selected)
              && selectedSizes.some((sz) => sneakerLoading(selected, sz)) && (
              <div data-testid="sheet-stock-loading" style={SIZE_LOADING_NOTE_STYLE}>Checking stock…</div>
            )}
            {!naNote && !pendingDisplayPartner && unavailableIds.has(selected.id) && (
              <div data-testid="sheet-unavailable" style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:"0.82rem", fontWeight:600, marginBottom:"0.65rem" }}>
                {unavailableHintFor(selected)}
              </div>
            )}
            <div style={{ display:"flex", gap:"0.5rem", flexWrap:"wrap", marginBottom:"1.25rem" }}>
              {selectedSizes.map(s => {
                // Clothing sizes the serving hub has ZERO of are greyed out and
                // not selectable — tapping one raises the note above instead of
                // silently ordering into nothing. Hub 1 sneakers get the same
                // treatment from the shared availability resolver (✕, truly
                // not tappable) — Hub 1 and, since 2026-09-05, Hub 2; hub3
                // sneakers stay untouched, and the deactivation rule (#445)
                // disables everywhere. A Display
                // Partner request EXISTS to ask for what Hub 1 lacks (it
                // becomes a request, not a pull), so the partner toggle lifts
                // the ✕ — the addToCart belt has the same exemption.
                const clothing = (selected.productType || "sneaker") === "clothing";
                // S70: a size still loading is never drawn ✕ ("no size").
                const sizeLoading = !clothing && !pendingDisplayPartner && !deadForOrder(selected) && sneakerLoading(selected, s);
                const snkOut = !clothing && !pendingDisplayPartner && !deadForOrder(selected) && !sizeLoading && sneakerOut(selected, s);
                const out = orderSizeOut(selected, { clothingOrder: clothing, hubQty: hubQty(selected.id, s), deactivated: deadForOrder(selected) }) || snkOut;
                // ── THE MARKER IS INFORMATIONAL, FULL STOP ──────────────
                // Any AVAILABLE size that has a unit standing on a floor
                // carries the corner glyph. It says so and nothing else: the
                // tile selects, adds and steps exactly like an unmarked one,
                // and availability is governed by quantity through sneakerOut
                // alone. A display pair IS hub stock (#324), so one pair out
                // on a wall must never cost the shop the other three in the
                // box — which is precisely what the old divert did.
                // S95 (Junid, 17 Dec 2026) REVERSES the old "never on a ✕ tile"
                // rule: a size with no stock but a LIVE display pair on a wall
                // keeps its dashed ✕ look AND carries the glyph, because the
                // pair is standing in a shop and may be sold. The ✕ still wins
                // for ordering: the size can never be added as a plain order.
                // Do not put the old rule back.
                // S95: the sign IS drawn on an out size (Junid, 17 Dec 2026).
                const dispInfo = !clothing && !deadForOrder(selected)
                  ? sneakerDisplayInfo(selected, s, out) : null;
                return (
                  // No `disabled` on a ✕ tile: the tap must land so it can
                  // raise the why-note below (selection is still blocked by
                  // the `out` guard in the handler). aria keeps the truth.
                  <button key={s} aria-disabled={out && pendingSize !== s}
                    onClick={() => {
                      // Tapping the ALREADY-SELECTED size deselects it — a
                      // mis-tapped size was otherwise stuck (owner bug report
                      // 2026-08-26; it matters most on a size-optional Display
                      // Partner request). It stays tappable even when the size
                      // went ✕ while selected (the disabled attr exempts the
                      // selected size for exactly this escape).
                      if (pendingSize === s) {
                        setNaNote(null); setPendingSize("");
                        return;
                      }
                      // A sneaker ✕ tap raises the why-note (snk flag) —
                      // reserved stock must not read as "size doesn't exist".
                      if (sizeLoading) return;   // stock still loading: no order on a guess
                      if (out && snkOut && dispInfo && askAgedDisplay(selected, s, () => setNaNote({ size: s, left: 0, snk: true }))) { setNaNote(null); return; }
                      if (out) { setNaNote(clothing || deadForOrder(selected) ? { size: s, left: 0 } : { size: s, left: 0, snk: true }); return; }
                      if (!pendingDisplayPartner && askAgedDisplay(selected, s)) { setNaNote(null); return; }
                      setNaNote(null); setPendingSize(s);
                    }}
                    style={out
                      // THE GLYPH IS GONE (owner spec 2026-09-06). The
                      // container alone carries the signal now, and it was
                      // widened to carry it: dashed instead of solid, grey
                      // instead of blue, faintly filled instead of transparent,
                      // and dimmer text — four independent differences, pinned
                      // by sizeChipTheme.test.js so a later edit cannot quietly
                      // converge them. The size number reads clearly, which is
                      // the whole reason the glyph could go.
                      ? phoneSizeChipStyle({ out: true, selected: pendingSize === s })
                      // ONE STYLE FOR EVERY AVAILABLE CHIP — marked or not.
                      // The glyph is the whole difference.
                      : sizeLoading ? { ...phoneSizeChipStyle({ out: false, selected: false }), ...SIZE_LOADING_STYLE }
                      : phoneSizeChipStyle({ out: false, selected: pendingSize === s })}
                    aria-busy={sizeLoading || undefined} title={sizeLoading ? "Checking stock…" : undefined}>
                    {kidsBothLabel(s, selected) ?? <SizeTag size={s} item={selected} />}{snkOut && sneakerOutWhy(selected, s).reservedHolders?.length ? <span style={{ display:"block", fontSize:"0.58rem", fontWeight:700, letterSpacing:".04em", lineHeight:1.1, marginTop:2, opacity:.85 }}>Reserved</span> : null}{snkOut ? <span className="sr-only" style={{ position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)", whiteSpace:"nowrap" }}>not available</span> : null}
                    {dispInfo ? (
                      <span aria-label="this size is on a display" style={{ position:"absolute", top:2, right:3, lineHeight:1 }}>
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="rgba(157,188,255,.75)" strokeWidth="3"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Quantity stepper — same-size, multiple-pair shortcut. Pushes
                N identical cart lines on Add to Cart (one box per pair). */}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:"1.25rem", padding:"4px 0" }}>
              <div style={{ color:"#ccc", fontSize:"0.95rem", fontWeight:600 }}>Quantity</div>
              <div style={{ display:"flex", alignItems:"center", gap:"0.5rem" }}>
                <button onClick={() => setPendingQty(q => Math.max(1, q - 1))} disabled={pendingQty <= 1}
                        style={{ width:36, height:36, borderRadius:10, border:"1px solid rgba(60,110,255,.25)", background:"rgba(60,110,255,.08)", color: pendingQty <= 1 ? "rgba(255,255,255,.25)" : "#4A7FFF", fontSize:18, fontWeight:700, cursor: pendingQty <= 1 ? "not-allowed" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", lineHeight:1 }}>−</button>
                <div style={{ minWidth:34, textAlign:"center", color:"#fff", fontSize:"1.05rem", fontWeight:700, fontVariantNumeric:"tabular-nums" }}>{pendingQty}</div>
                <button onClick={() => setPendingQty(q => Math.min(10, q + 1))} disabled={pendingQty >= 10}
                        style={{ width:36, height:36, borderRadius:10, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.12)", color: pendingQty >= 10 ? "rgba(255,255,255,.25)" : "#4A7FFF", fontSize:18, fontWeight:700, cursor: pendingQty >= 10 ? "not-allowed" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", lineHeight:1 }}>+</button>
              </div>
            </div>

            {/* Display Partner request — sneakers only (it routes to Hub 1, which
                clothing can't use). Hidden for clothing customer orders. */}
            {(selected.productType || "sneaker") !== "clothing" && (
            <div style={{ marginBottom:"1.25rem" }}>
              <div style={{ color:"#555", fontSize:"0.72rem", marginBottom:"0.5rem", textTransform:"uppercase", letterSpacing:"0.08em" }}>Display Partner (optional)</div>
              <div style={{ display:"flex", gap:"0.5rem", flexWrap:"wrap" }}>
                <button onClick={() => {
                  setPendingDisplayPartner(v => !v);
                  // Partner mode lifts every ✕ — a lingering "can't be
                  // ordered" note would contradict the now-selectable tiles.
                  setNaNote(null);
                }}
                  style={{ padding:"8px 16px", borderRadius:"10px", border:`2px solid ${pendingDisplayPartner?BLUE_L:"rgba(60,110,255,.15)"}`, background:pendingDisplayPartner?"rgba(60,110,255,.12)":"transparent", color:pendingDisplayPartner?BLUE_L:"#666", cursor:"pointer", fontWeight:"600", fontSize:"0.85rem" }}>
                  Request Display Partner
                </button>
              </div>
            </div>
            )}

            {(() => {
              const canAdd = !!(pendingSize || pendingDisplayPartner);
              const qtyOnly = pendingSize && !pendingDisplayPartner;
              // Display Partner adds exactly one cart line regardless of pendingQty
              // (addToCart forces reps=1 — one-off by nature). Drop the "N ×"
              // prefix so the CTA doesn't promise a quantity the cart will ignore.
              const btnLabel = pendingDisplayPartner
                ? (pendingSize
                    ? `Add Size ${formatSize(pendingSize, selected)} + Display Partner to Cart`
                    : "Add Display Partner Request to Cart")
                : pendingSize
                  ? (qtyOnly && pendingQty > 1
                      ? `Add ${pendingQty} × Size ${formatSize(pendingSize, selected)} to Cart`
                      : `Add Size ${formatSize(pendingSize, selected)} to Cart`)
                  : ((selected.productType || "sneaker") === "clothing" ? "Select a size" : "Select a size or display option");
              return (
                <button onClick={addToCart} disabled={!canAdd}
                  style={{ width:"100%", ...bBlue, borderRadius:"10px", padding:"0.9rem", fontSize:"1rem", marginBottom:"0.65rem", opacity:canAdd?1:0.4, cursor:canAdd?"pointer":"not-allowed" }}>
                  {btnLabel}
                </button>
              );
            })()}

            {cart.length > 0 && (
              <button onClick={() => { resetSheet(); (hasCustomerInCart ? openCheckout() : placeRefillRequests()); }}
                style={{ width:"100%", ...bGhost, borderRadius:"10px", padding:"0.75rem", fontSize:"0.95rem" }}>
                {hasCustomerInCart
                  ? `Checkout (${customerCount} item${customerCount > 1 ? "s" : ""}) →`
                  : `Place Refill Request (${refillCount} item${refillCount > 1 ? "s" : ""}) →`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Checkout bottom sheet ── */}
      {checkoutOpen && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.85)", display:"flex", alignItems:"flex-end", justifyContent:"center", zIndex:1000, paddingBottom:"env(safe-area-inset-bottom, 0px)" }}>
          <div style={sheetStyle}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
              <span style={{ fontWeight:"800", fontSize:"1.2rem" }}>Checkout</span>
              <button onClick={closeCheckout} style={{ ...bGray, borderRadius:"50%", width:"32px", height:"32px", padding:0, display:"flex", alignItems:"center", justifyContent:"center" }}>✕</button>
            </div>

            {/* Cart review */}
            <div style={{ background:"rgba(60,110,255,.04)", borderRadius:"12px", padding:"0.85rem 1rem", marginBottom:"1.25rem", border:BORDER }}>
              <div style={{ color:"#555", fontSize:"0.72rem", marginBottom:"0.5rem", textTransform:"uppercase", letterSpacing:"0.08em" }}>Order Summary</div>
              {/* Only the lines this Checkout will place (sneakers + clothing
                  customer). Clothing refill lines stay in the cart for the
                  Place Refill Request bar, so they're not listed here. Remove
                  by index against the full cart to delete the right line. */}
              {cart.map((item, idx) => ({ item, idx })).filter(({ item }) => isCustomerLine(item)).map(({ item, idx }, i, arr) => (
                <div key={idx} style={{ display:"flex", alignItems:"center", gap:"0.75rem", padding:"0.45rem 0", borderBottom: i < arr.length-1 ? "1px solid rgba(60,110,255,.06)" : "none" }}>
                  {item.product.photoUrl
                    ? <StudioPhoto product={item.product} style={{ width:34, height:34, objectFit:"cover", borderRadius:6, flexShrink:0 }}
                        fallback={<PrimaryPhoto product={item.product} alt="" style={{ width:34, height:34, objectFit:"cover", borderRadius:6, flexShrink:0 }} />} />
                    : <span style={{ fontSize:"1.3rem", flexShrink:0 }}>{item.product.photo}</span>}
                  <span style={{ flex:1, color:"#ccc", fontSize:"0.87rem" }}>{item.product.name}</span>
                  <span style={{ color:BLUE_L, fontWeight:"700", fontSize:"0.87rem", flexShrink:0 }}>{item.size ? `Sz ${kidsBothLabel(item.size, item.product) ?? item.size}` : "Display"}{item.qty > 1 ? ` × ${item.qty}` : ""}</span>
                  <button onClick={() => removeFromCart(idx)} style={{ background:"transparent", border:"none", color:"#444", cursor:"pointer", fontSize:"0.9rem", flexShrink:0 }}>✕</button>
                </div>
              ))}
            </div>

            <div style={{ marginBottom:"1rem", position:"relative" }}>
              <div style={{ color:"#888", fontSize:"0.78rem", marginBottom:"0.4rem" }}>Customer Name *</div>
              <input placeholder="e.g. Ahmed" value={customerName}
                     onChange={e => { setCustomerName(e.target.value); setNameDropdownOpen(true); }}
                     onFocus={() => setNameDropdownOpen(true)}
                     onBlur={() => setTimeout(() => setNameDropdownOpen(false), 150)}
                     style={inputStyle} />
              {nameDropdownOpen && (
                <CustomerSuggestionDropdown
                  query={customerName} mode="name" phone={customerPhone} customers={customerIndex}
                  onPick={pickCustomer}
                  onAddNew={() => setNameDropdownOpen(false)}
                />
              )}
            </div>
            <div style={{ marginBottom:"1rem", position:"relative" }}>
              <div style={{ color:"#888", fontSize:"0.78rem", marginBottom:"0.4rem" }}>Phone *</div>
              {/* Required for customer orders. Input is restricted to digits and
                  capped at 10 so a short/overlong number can't be entered; it
                  must be the standard 10-digit SA mobile starting with 0. */}
              <input placeholder="0712345678" inputMode="numeric" maxLength={10} value={customerPhone}
                     onChange={e => { setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10)); setPhoneDropdownOpen(true); }}
                     onFocus={() => setPhoneDropdownOpen(true)}
                     onBlur={() => setTimeout(() => setPhoneDropdownOpen(false), 150)}
                     style={inputStyle} />
              {phoneDropdownOpen && (
                <CustomerSuggestionDropdown
                  query={customerPhone} mode="phone" customers={customerIndex}
                  onPick={pickCustomer}
                  onAddNew={() => setPhoneDropdownOpen(false)}
                />
              )}
              {customerPhone && !isValidLocalSAPhone(customerPhone) && (
                <div style={{ color:"#FF6B6B", fontSize:"0.72rem", marginTop:"0.35rem" }}>
                  Enter a 10-digit number starting with 0 (e.g. 0712345678).
                </div>
              )}
            </div>
            <label style={{ display:"flex", alignItems:"center", gap:"0.6rem", marginBottom:"1.5rem", cursor:"pointer", padding:"0.75rem", background:"rgba(60,110,255,.04)", borderRadius:"10px", border:BORDER }}>
              <input type="checkbox" checked={marketingOptIn} onChange={e => setMarketingOptIn(e.target.checked)}
                style={{ width:18, height:18, accentColor:BLUE, cursor:"pointer" }} />
              <span style={{ color:"#ccc", fontSize:"0.88rem" }}>Customer wants to receive Marathon Club deals?</span>
            </label>

            {(() => {
              // Button label reflects the qty shortcut: if every cart line
              // is the same product + size (the "3 pairs of size 8" case),
              // show "Place order — size 8 × 3". Mixed carts fall back to
              // the count.
              // Count only the lines this Checkout places (sneakers + clothing
              // customer); clothing refill lines are placed separately.
              const customerLines = cart.filter(isCustomerLine);
              const sample = customerLines[0];
              const singleSku = sample && customerLines.every(it =>
                it.product?.id === sample.product?.id &&
                it.size === sample.size &&
                !it.requestDisplay && !it.requestDisplayPartner
              );
              const n = customerLines.length;
              const phoneOk = isValidLocalSAPhone(customerPhone);
              const canPlace = customerName && phoneOk && customerLines.length && !submitting;
              // Multi-shop users see the destination shop on the button itself —
              // a persistent, un-missable reminder of where this order ships.
              const shopTag = singleShop ? "" : ` · ${labelFor(effectiveShop, shopRegistry)}`;
              const placeLabel = !customerName
                ? "Enter customer name"
                : !phoneOk
                  ? "Enter a valid phone number"
                  : singleSku && sample.size
                    ? (n > 1 ? `Place order${shopTag} — size ${formatSize(sample.size, sample.product)} × ${n}` : `Place order${shopTag} — size ${formatSize(sample.size, sample.product)}`)
                    : `Place ${n} Order${n > 1 ? "s" : ""}${shopTag} →`;
              return (<>
                {submitRefusal && <div role="alert" style={SUBMIT_REFUSAL_STYLE}>{submitRefusal}</div>}
                <button onClick={() => placeOrders()} disabled={!canPlace}
                  style={{ ...bBlue, borderRadius:"10px", padding:"0.9rem 2rem", fontSize:"1rem", width:"100%", opacity:canPlace?1:0.4, cursor:canPlace?"pointer":"not-allowed" }}>
                  {submitting ? "Placing orders…" : placeLabel}
                </button>
              </>);
            })()}
          </div>
        </div>
      )}

      {/* ── Refill tracking page ── full-screen, opened from the CR tab button.
          Rendered below the lightbox so photo taps inside it still enlarge. */}
      {trackingOpen && (
        <RefillTrackingPage orders={orders} shop={effectiveShop} registry={shopRegistry}
                            products={products} onViewPhoto={setFullPhoto} onClose={() => setTrackingOpen(false)} />
      )}

      {/* ── Full-photo lightbox ── tap a product photo to see the complete,
          uncropped image; tap anywhere (or ✕) to dismiss. */}
      {fullPhoto && <GalleryLightbox photos={fullPhoto} onClose={() => setFullPhoto(null)} />}

      {/* ── Phase 12B: Floating cart trigger ── (desktop has its own drawer) */}
      {cart.length > 0 && !checkoutOpen && !selected && !isDesktop && (
        <div style={{ position:"fixed", bottom:0, left:0, right:0, padding:"12px 14px calc(14px + env(safe-area-inset-bottom, 0px))", background:"linear-gradient(transparent, rgba(0,0,0,.92) 30%)", zIndex:50, pointerEvents:"none" }}>
          <div style={{ maxWidth:880, margin:"0 auto", pointerEvents:"auto" }}>
            <button
              onClick={hasCustomerInCart ? openCheckout : () => placeRefillRequests()}
              disabled={submitting}
              style={{ width:"100%", padding:"13px 16px", borderRadius:12, border:"1px solid rgba(60,110,255,.55)",
                       background:"#4A7FFF", color:"#fff",
                       fontSize:14, fontWeight:700, cursor:"pointer",
                       display:"flex", alignItems:"center", justifyContent:"center", gap:8,
                       boxShadow:"0 4px 20px rgba(60,110,255,.45)",
                       opacity: submitting ? 0.7 : 1 }}>
              <span>
                {submitting
                  ? (hasCustomerInCart ? "Placing orders…" : "Placing refill…")
                  : (hasCustomerInCart
                      ? `Checkout (${customerCount})`
                      : `Place Refill Request (${refillCount})${singleShop ? "" : ` · ${labelFor(effectiveShop, shopRegistry)}`}`)
                }
              </span>
              <span style={{ fontSize:16 }}>→</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Scroll-to-top FAB ── appears after scrolling down; one tap returns
          to the search box. Sits above the floating cart bar when it's shown. */}
      {showScrollTop && !isDesktop && (
        <button onClick={scrollToTop} aria-label="Scroll to top"
          style={{ position:"fixed", right:16, bottom: cart.length > 0 && !checkoutOpen && !selected ? 92 : 24, zIndex:60,
                   width:46, height:46, borderRadius:"50%", cursor:"pointer",
                   background:"#4A7FFF", border:"1px solid rgba(60,110,255,.55)", color:"#fff",
                   boxShadow:"0 4px 16px rgba(0,0,0,.45)", display:"flex", alignItems:"center", justifyContent:"center" }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
        </button>
      )}
    </div>
  );
}

// Per-queue nav glyphs for the desktop workspace rail (mirrors the mobile tab
// strip icons). Keyed by the same tab keys used in tabDefs.
const WH_TAB_ICON = {
  queue:    <><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></>,
  clothing: <path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/>,
  refills:  <><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></>,
  layby:    <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-14L4 7m8 4v10m0-10L4 7v10l8 4"/>,
};

// ─── WAREHOUSE VIEW ───────────────────────────────────────────────────────────
// ─── THE TOMORROW ACTION, DATA-DRIVEN (2026-08-25; Hub 2 joined 2026-09-05) ──
// One button per warehouse row where "Schedule for Tomorrow" used to be. The
// label comes from a one-time single-cell read of Central's availability for
// this order's product+size (via tomorrowGate.js — never a subtree read, cost
// note there): Central holds some → the Tomorrow promise is offered; Central
// holds none → the row offers "Out of stock" instead, and taking it sends the
// out-of-stock outcome automatically (the existing updateStatus path — OOS
// WhatsApp, insight row, hold-release — nothing new; the same call the
// "Mark as Out of Stock" button next to it makes, so the approved
// notification templates are reused untouched, at Hub 2 exactly as at Hub 1).
//
// THE TAP RE-CHECKS the same cell FRESH, so a screen left open cannot send a
// promise that has expired: an expired Tomorrow converts SILENTLY to
// out-of-stock, and a stale "Out of stock" whose stock reappeared converts to
// the Tomorrow promise — one action, outcome decided by the data at the tap.
// An unresolvable row (no productId/size, unreadable cell) keeps today's
// Tomorrow behaviour — fail-open, because a false OOS wrongly messages the
// customer while a false Tomorrow merely keeps the human's own promise.
function TomorrowActionButton({ order, product, onOutcome, hideWhenOOS = false }) {
  // sentSize is what physically left when a substitute was sent; the promise
  // (and the refill request updateStatus raises) draws on the same cell.
  const gateSize = order.sentSize ?? order.size ?? null;
  // CENTRAL-FED ROWS ONLY — hub1 (2026-08-25) and hub2 (2026-09-05). The
  // warehouse queue is hub-switched and this card is shared; hub3/hubC
  // replenish from hub stock Central may never carry, so a missing Central
  // cell there would read as a false "Out of stock". Hub 2 is not in that
  // class: it is a Central-fed hub, the same replenishment Hub 1 draws on, so
  // the same question ("does Central hold this?") is the right one to ask
  // before promising a Hub 2 customer a pair tomorrow.
  //
  // The hub rule matches the app's orderInHub verbatim: hub3/hubC live in
  // placedAtHub, hub1/hub2 in `hub` (defaulted hub1). Hub 1's answer is
  // unchanged, character for character — hub2 is added as a disjunct and
  // nothing else moved. Pinned by hubIsolation.test.js.
  // centralFedRow lives in tomorrowGate.js beside the read it guards, so this
  // row rule is testable on its own (hubIsolation.test.js).
  // `product` is the catalogue record for this row, from the map WarehouseView
  // already builds — no read. Absent (an order for a deleted/unknown product)
  // means the hub2 arm cannot tell footwear from perfume, so it does not probe.
  //
  // A RAW LOOKUP, NOT resolveProductById — deliberately, and the two reviewers
  // split on it. Following the merge pointer would classify the row correctly,
  // but the PROBE still reads order.productId's own Central cell, and a merged
  // loser's cell is empty by definition (its stock moved to the survivor). So
  // resolving the merge would turn a silently-unprobed row into a confident
  // false "Out of stock" — the one answer this feature must never invent. Not
  // probing is the safe direction: it keeps the promise a human just made.
  const gatedRow = centralFedRow(order, product);
  const [avail, setAvail] = useState(undefined);   // undefined=probing, null=unknown
  const [busy, setBusy]   = useState(false);
  const busyRef = useRef(false);                   // state lags a frame; the ref doesn't
  useEffect(() => {
    if (!gatedRow) return undefined;
    let on = true;
    setAvail(undefined);   // a reused instance must not wear its neighbour's label
    fetchCentralAvailability(order.productId, gateSize).then((a) => {
      // Never let the mount probe overwrite a fresher tap-time answer.
      if (on && !busyRef.current) setAvail(a);
    });
    return () => { on = false; };
  }, [order.productId, gateSize, gatedRow]);   // gatedRow already folds in the product
  const offersOOS = gatedRow && avail !== undefined && avail !== null && avail <= 0;
  const tap = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (!gatedRow) { await onOutcome("tomorrow"); return; }   // hub3/hubC: yesterday's behaviour, verbatim
      const fresh = await fetchCentralAvailability(order.productId, gateSize, { fresh: true });
      setAvail(fresh);
      await onOutcome(tomorrowTapOutcome(fresh));
    } catch (err) {
      console.warn(`Tomorrow action failed for #${order.id}:`, err?.message || err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  // The card's own "Out of stock" button is the one reject button (Junid 26 Nov 2026).
  if (hideWhenOOS && offersOOS && !busy) return null;
  return (
    <button onClick={tap} disabled={busy}
            title={offersOOS ? "Central has none of this size — this will mark the order out of stock" : undefined}
            style={offersOOS
              ? { padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor: busy ? "wait" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B", opacity: busy ? .6 : 1 }
              : { padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor: busy ? "wait" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.2)", color:"#4A7FFF", opacity: busy ? .6 : 1 }}>
      {offersOOS ? (
        <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      ) : (
        <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      )}
      {offersOOS ? "Out of stock" : "Schedule for Tomorrow"}
    </button>
  );
}
/*@lifted core27: SEND_CONFIRM_MS (engine/core.jsx)*/
function WarehouseView({ products = [], onExit }) {/*@lifted useWarehouseEngine (engine/warehouse.jsx)*/
  const engine_ = useWarehouseEngine({ onExit, products });
  if (isDrawing(engine_)) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    mainTab, setMainTab, filter, setFilter, onHoldExpanded, setOnHoldExpanded, whNet, setSelectedHub, selectedHub, liveOrders, pickerOpenId,
    setPickerOpenId, sendFlows, sentBanner, setSentBanner, sendFlowKey, sendFlowDispatch, menuOpenId, setMenuOpenId, focusOrderKey, printToast,
    setPrintToast, showPausedToast, nowTick, laybys, laybyPulls, laybySub, setLaybySub, laybyPhoto, setLaybyPhoto, whProductsById, setDismissedRevived,
    dueWithRevived, completedSansRevived, showRefilledCompleted, setShowRefilledCompleted, clothingActiveBatches, clothingCompletedBatches, canFulfilCR,
    crHubCells, crPhoto, setCrPhoto, isWide, updateStatus, markSentWithTransfer, markSentAndPrint, reprintDispatchLabel, setDisplayRefillStatus,
    undoDisplayRefill, fulfillCRBatch, undoClothingRefill, onHoldOrders, queueFilters, queueDateOf, webWaitingPick, filtered, incomingCount, tabDefs,
  } = engine_;/*@back*/

  // ON-HOLD card — actionable next-day follow-up list, shared by both layouts.
  const onHoldCard = (
    <>
      {onHoldOrders.length > 0 && (
        <div style={{ margin:"0 13px 10px", background:"rgba(20,40,100,.3)", border:"1px solid rgba(60,110,255,.3)", borderRadius:14, padding:"13px 14px" }}>
          <div onClick={() => setOnHoldExpanded(e => !e)} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", cursor:"pointer" }}>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 4px rgba(60,110,255,.5))" }}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <div style={{ fontSize:14, fontWeight:700, color:"#4A7FFF", letterSpacing:"0.3px" }}>ON HOLD</div>
              <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(60,110,255,.25)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:12, fontWeight:700, color:"#6A9FFF", boxShadow:"0 0 8px rgba(60,110,255,.4)" }}>{onHoldOrders.length}</div>
              <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", lineHeight:1.4 }}>Next-day<br/>follow-up</div>
            </div>
            <div style={{ fontSize:12, color:"#4A7FFF", fontWeight:600 }}>{onHoldExpanded ? "Hide ∧" : "Show all ∨"}</div>
          </div>
          {!onHoldExpanded && onHoldOrders[0] && (
            <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, paddingTop:10, borderTop:"1px solid rgba(255,255,255,.06)" }}>
              <ProductPhoto productId={onHoldOrders[0].productId} product={whProductsById[onHoldOrders[0].productId]} url={onHoldOrders[0].productPhotoUrl} photo={onHoldOrders[0].productPhoto} size={44} radius={8}/>
              <div style={{ fontSize:13, fontWeight:700, color:"#4A7FFF" }}>#{onHoldOrders[0].id}</div>
              <div style={{ fontSize:13, color:"rgba(255,255,255,.8)", flex:1 }}>{onHoldOrders[0].productName}{onHoldOrders[0].size ? ` — Size ${onHoldOrders[0].size}` : ""}</div>
              {onHoldOrders.length > 1 && <div style={{ fontSize:12, color:"#4A7FFF", fontWeight:600 }}>+{onHoldOrders.length - 1} more</div>}
            </div>
          )}
          {onHoldExpanded && (
            <div style={{ marginTop:10, paddingTop:10, borderTop:"1px solid rgba(255,255,255,.06)", display:"flex", flexDirection:"column", gap:10 }}>
              {onHoldOrders.map(order => (
                <div key={order.id} style={{ background:"rgba(60,110,255,.05)", border:"1px solid rgba(60,110,255,.15)", borderRadius:12, padding:12, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                  <ProductPhoto productId={order.productId} product={whProductsById[order.productId]} url={order.productPhotoUrl} photo={order.productPhoto} size={40} radius={8}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontWeight:800, color:"#6A9FFF", fontSize:14 }}>#{order.id}</div>
                    <div style={{ fontWeight:600, fontSize:13 }}>{order.productName}{order.size ? ` — Sz ${order.size}` : ""}</div>
                    <div style={{ color:"#555", fontSize:11 }}>{order.customerName}</div>
                  </div>
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                    {/* A2 (stock-integrity): "Available" is a dispatch — route it through the
                        SAME transfer-then-status path as Mark-as-Sent (it previously flipped the
                        status directly and never moved stock, one of the −534 leak paths).
                        No label here — PR #92 removed auto-print on this path on purpose. */}
                    <button onClick={() => markSentWithTransfer(order)} style={{ background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.3)", color:"#4ACA7A", borderRadius:8, padding:"6px 10px", fontSize:11, fontWeight:700, cursor:"pointer" }}>Available</button>
                    <button onClick={() => updateStatus(order, STATUS.OUT_OF_STOCK)} style={{ background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B", borderRadius:8, padding:"6px 10px", fontSize:11, fontWeight:700, cursor:"pointer" }}>Still OOS</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );

  // Active-tab content — shared by the mobile column and the desktop main pane.
  const content = (
    <>
      {mainTab === "queue" && (
        <>
          {/* PILLS */}
          <div style={{ display:"flex", gap:7, padding:"0 13px 12px", overflowX:"auto", scrollbarWidth:"none" }}>
            {queueFilters.map(t => {
              const on = filter === t.key;
              return (
                <div key={t.key} onClick={() => setFilter(t.key)}
                     style={{ padding:"6px 14px", borderRadius:20, fontSize:12, fontWeight:600, whiteSpace:"nowrap", cursor:"pointer", display:"flex", alignItems:"center", gap:5,
                              background: on ? "rgba(60,110,255,.12)" : "rgba(6,9,20,1)",
                              border:"1px solid " + (on ? "rgba(60,110,255,.4)" : "rgba(255,255,255,.07)"),
                              color: on ? "#4A7FFF" : "rgba(255,255,255,.35)" }}>
                  {t.label}
                  {t.count > 0 && (
                    <span style={{ background: on ? "#4A7FFF" : "rgba(255,255,255,.15)", color: on ? "#000" : "#fff", fontSize:10, fontWeight:on?800:700, width:18, height:18, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center" }}>{t.count}</span>
                  )}
                </div>
              );
            })}
          </div>

          {laybyPhoto && <GalleryLightbox photos={laybyPhoto} onClose={() => setLaybyPhoto(null)}/>}
          {/* ORDER CARDS — grouped by day, last 3 days only (Phase 10) */}
          <div style={{ padding:"0 13px" }}>
            {/* This hub's daily shelf checks (Junid, 24 Nov 2026). Website picks still to be pulled are NOT
                repeated in a box of their own (Junid, 24 Nov 2026 evening): they are in the list below, in the
                Today group whatever day they came in, bold, with their three-letter code and waiting time. */}
            {/* SHELF CHECK card removed (Junid, 26 Nov 2026 11:15: routine off everywhere). */}
            <DayCollapsible
              sectionKey={`wh-${filter}`}
              items={filtered}
              dateOf={(o) => hubQueueDay(o, (x) => leadsInToday(x, webWaitingPick, queueDateOf, serverNowIso()), queueDateOf, serverNowIso())}
              columns={isWide ? 2 : 1}
              // Cards here are STATEFUL now (TomorrowActionButton holds a
              // Central probe); the date-index fallback key would hand one
              // row's probe state to its neighbour when the list shifts.
              // A layby row keys on its PULL: a pending pull's date is "now" on
              // every render, so a date key would remount its card each tick and
              // drop a half-typed reject reason (CodeRabbit, #830).
              keyOf={(o) => (o.isLayby ? `layby:${o._pull?.pullId || o._pull?.key || o.id}` : `${queueDateOf(o) || ""}:${o.id}`)}
              overflowing={(o) => menuOpenId === o.id || pickerOpenId === o.id}
              emptyMessage="No orders in the last 3 days."
              loading={liveOrders.settled === false}
              failed={liveOrders.error === true}
              renderItem={(order) => {
            // Layby pull request — render the real PullCard inline (same L-xxxxx
            // invoice + Sent/Reject/Return); it actions via markPullSent, never the
            // order print flow.
            if (order.isLayby) {
              return (
                <PullCard pull={order._pull} selectedHub={selectedHub} nowMs={nowTick}
                  productsById={whProductsById} onOpenPhoto={setLaybyPhoto}
                  onSent={()   => { setPrintToast({ kind:"ok", text:`${order.id} marked sent to store.` }); setTimeout(() => setPrintToast(null), 4000); }}
                  onReject={() => { setPrintToast({ kind:"ok", text:`${order.id} rejected — store notified.` });  setTimeout(() => setPrintToast(null), 4000); }}
                  onReturn={() => { setPrintToast({ kind:"ok", text:`${order.id} returned to stock.` });          setTimeout(() => setPrintToast(null), 4000); }}/>
              );
            }
            const status = order.status;
            const incoming = status === STATUS.INCOMING;
            const ready    = status === STATUS.READY;
            const oos      = status === STATUS.OUT_OF_STOCK;
            // A website pick still to be pulled: its code is the headline of the red box, not the header (Junid, 24 Nov 2026, 21:05).
            const webPick  = order.channel === "online" && incoming;
            // Card backgrounds + bar by status
            const cardBg = incoming ? "rgba(15,25,60,.5)"
                          : ready   ? "rgba(0,30,15,.4)"
                          : oos     ? "rgba(40,10,10,.4)"
                                    : "rgba(6,9,20,1)";
            const cardBorder = incoming && order.channel === "online" ? "2px solid #FF453A"
                              : incoming ? "1px solid rgba(60,110,255,.2)"
                              : ready   ? "1px solid rgba(0,180,80,.15)"
                              : oos     ? "1px solid rgba(200,40,40,.15)"
                                        : "1px solid rgba(255,255,255,.07)";
            const barColor = incoming ? "rgba(60,110,255,.8)"
                            : ready   ? "rgba(0,180,80,.8)"
                            : oos     ? "rgba(200,40,40,.8)"
                                      : "rgba(200,140,0,.8)";
            const chipBg = incoming ? "rgba(60,110,255,.15)" : ready ? "rgba(0,180,80,.12)" : oos ? "rgba(200,40,40,.12)" : "rgba(255,255,255,.05)";
            const chipColor = incoming ? "#6A9FFF" : ready ? "#4ACA7A" : oos ? "#FF6B6B" : "#888";
            const chipLabel = incoming ? "Incoming" : ready ? "Ready" : oos ? "Out of Stock" : (STATUS_CONFIG[status]?.label || status);
            // The card's identity for a push focus marker: id AND createdAt,
            // because order numbers are recycled daily and the bare id would
            // ring an unrelated card from a previous day at the same number.
            const cardKey = orderCardKey(order.id, order.createdAt);
            const focused = focusOrderKey != null && focusOrderKey === cardKey;
            return (
              <div data-order-card={cardKey}
                   style={{ borderRadius:14, overflow:"hidden", position:"relative", background:cardBg,
                            border: focused ? "1px solid rgba(74,127,255,.95)" : cardBorder,
                            boxShadow: focused ? "0 0 0 3px rgba(74,127,255,.35)" : undefined,
                            transition:"box-shadow .25s ease, border-color .25s ease" }}>
                {/* color bar */}
                <div style={{ position:"absolute", left:0, top:0, bottom:0, width:3, background:`linear-gradient(180deg,transparent,${barColor},transparent)` }}/>
                <div style={{ padding:"12px 12px 12px 16px", display:"flex", alignItems:"flex-start", gap:11 }}>
                  <ProductPhoto productId={order.productId} product={whProductsById[order.productId]} url={order.productPhotoUrl} photo={order.productPhoto} size={60} radius={10}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:4 }}>
                      {!webPick && <div style={{ fontSize:13, fontWeight:800, color:"#4A7FFF", letterSpacing:"0.5px" }}>#{order.id}</div>}
                      <div style={{ fontSize:10, fontWeight:600, padding:"2px 8px", borderRadius:10, display:"flex", alignItems:"center", gap:4, background:chipBg, color:chipColor }}>
                        {incoming && <span style={{ width:5, height:5, borderRadius:"50%", background:"#4A7FFF", boxShadow:"0 0 3px #4A7FFF", display:"inline-block" }}/>}
                        {chipLabel}
                      </div>
                      {ready ? (
                        // Ready-tab ⋮ menu — reprint the dispatch label if the original
                        // auto-print was lost to a printer trip (print-only; no re-deduct).
                        // Styled as a clearly tappable bordered control, not a faint dot.
                        <div style={{ marginLeft:"auto", position:"relative" }}>
                          <button onClick={() => setMenuOpenId(menuOpenId === order.id ? null : order.id)}
                                  aria-label="Order actions"
                                  style={{ display:"flex", alignItems:"center", justifyContent:"center", minWidth:34, height:28, background:"rgba(74,202,128,.14)", border:"1px solid rgba(74,202,128,.45)", borderRadius:8, color:"#4ACA7A", fontSize:18, fontWeight:800, lineHeight:1, cursor:"pointer", padding:"0 8px" }}>⋮</button>
                          {menuOpenId === order.id && (
                            <>
                              {/* click-away backdrop */}
                              <div onClick={() => setMenuOpenId(null)} style={{ position:"fixed", inset:0, zIndex:40 }}/>
                              <div style={{ position:"absolute", right:0, top:32, zIndex:50, minWidth:160, background:"#0d1322", border:"1px solid rgba(255,255,255,.14)", borderRadius:10, boxShadow:"0 8px 24px rgba(0,0,0,.5)", overflow:"hidden" }}>
                                <button onClick={() => reprintDispatchLabel(order)}
                                        style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"11px 13px", background:"none", border:"none", color:"#fff", fontSize:12.5, fontWeight:600, textAlign:"left", cursor:"pointer" }}>
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                                  Reprint label
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ) : (
                        <div style={{ marginLeft:"auto", color:"rgba(255,255,255,.2)", fontSize:16 }}>···</div>
                      )}
                    </div>
                    {/* A website pick still to be pulled: red, bold, with how long it has waited (Junid, 24 Nov 2026). */}
                    {webPick && <WebOrderBanner since={order.createdAt} code={order.id} />}
                    {/* Moved here by the system from another place (Junid, 26 Nov 2026). */}
                    {order.movedNote && <div data-testid="moved-note" style={{ display:"inline-block", margin:"4px 0 6px", padding:"3px 9px", borderRadius:8, fontSize:12, fontWeight:800, color:"#FBBF24", background:"rgba(251,191,36,.12)", border:"1px solid rgba(251,191,36,.35)" }}>{order.movedNote}</div>}
                    <div style={{ fontSize: webPick ? 17 : 15, fontWeight: webPick ? 800 : 600, color:"#fff" }}>{order.productName}{order.size ? ` — Size ${order.size}` : ""}{order.qty > 1 ? ` × ${order.qty}` : ""}</div>
                    <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", marginTop:3, display:"flex", alignItems:"center", gap:4 }}>
                      <svg width="10" height="10" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      {order.customerName}{order.customerPhone ? ` · ${order.customerPhone}` : ""}
                    </div>
                    {/* A website order the hub already marked Out of Stock once —
                        escalation round 2 (docs/ONLINE-ORDERS.md § Escalation). */}
                    {/* A website order swapped after the hub sent this pair (scripts/lib/swap-line.mjs). */}
                    {order.channel === "online" && order.returnToShelf && !order.returnToShelf.doneAt && (
                      <div role="alert" data-testid="hub-return-to-shelf" style={{ marginTop:6, padding:"6px 9px", borderRadius:8, background:"rgba(74,202,128,.14)", border:"2px solid #4ACA7A", color:"#4ACA7A", fontSize:12, fontWeight:900, letterSpacing:".04em" }}>
                        RETURN TO SHELF — the website customer swapped it; put this pair back
                      </div>
                    )}
                    {order.channel === "online" && order.checkProperly === true && (
                      <div role="alert" style={{ marginTop:6, padding:"6px 9px", borderRadius:8, background:"rgba(255,107,107,.14)", border:"2px solid #FF6B6B", color:"#FF6B6B", fontSize:12, fontWeight:900, letterSpacing:".04em" }}>
                        CHECK PROPERLY — website order
                      </div>
                    )}
                    {(order.requestDisplay || order.requestDisplayPartner) && (
                      <div style={{ display:"flex", gap:4, flexWrap:"wrap", marginTop:3 }}>
                        {order.requestDisplay && <span style={{ background:"rgba(60,110,255,.1)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.25)", borderRadius:10, padding:"1px 7px", fontSize:9, fontWeight:600 }}>Display</span>}
                        {order.requestDisplayPartner && <span style={{ background:"rgba(60,110,255,.12)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.3)", borderRadius:10, padding:"1px 7px", fontSize:9, fontWeight:600 }}>Partner</span>}
                      </div>
                    )}
                    <div style={{ fontSize:10, color:"rgba(255,255,255,.25)", marginTop:1 }}>{new Date(order.createdAt).toLocaleTimeString()}</div>
                  </div>
                </div>

                {incoming && (() => {
                  const { below, above } = subSizeOptions(order.size);
                  const subAvailable = !!(below || above);
                  const pickerOpen = pickerOpenId === order.id;
                  const commitSub = (chosen) => {
                    setPickerOpenId(null);
                    markSentAndPrint(order, { sentSize: chosen });
                  };
                  // ── DISPLAY SEND — SIZE IS MANDATORY (owner spec 2026-08-06) ─
                  // On a display pair request the size is captured at SEND time,
                  // from the picker holding the actual pair — required, not
                  // optional, EVEN when the order carries a requested size: the
                  // request is what the shop asked for, sentSize is what
                  // physically leaves. That captured size is what any deduction
                  // keys on and what the POS uses to know which size the
                  // display is when it sells. The rule itself is pure
                  // (src/utils/displaySend.js) so the "cannot send without a
                  // size" proof tests the exact predicate this button consults.
                  const guardProduct = resolveProductById(order.productId);
                  const needsSentSize = displaySendNeedsSize(order, guardProduct)
                    // Non-display footwear orders keep the original 2026-07-29
                    // rule: demand a size only when the order carries none.
                    || (!order.requestDisplayPartner && !order.size && !order.sentSize && productIsFootwear(guardProduct));
                  // Real sizes only — the "_" one-size sentinel is not a choice.
                  const sizeChoices = (Array.isArray(guardProduct?.sizes) ? guardProduct.sizes : [])
                    .map(String).map((s) => s.trim()).filter((s) => s && s !== "_");
                  // DISPLAY-PAIR PULL banner (2026-08-26), hoisted ABOVE the
                  // branch split: the staged send flow only renders when
                  // productIsFootwear agrees (categoryKey allow-list), and a
                  // divergently-keyed product (designer-shoes today) or a
                  // missing product record falls to the plain 2×2 grid —
                  // where "Mark as Out of Stock" is one tap away, the exact
                  // false outcome this banner exists to kill. So the banner
                  // rides the ORDER FLAG alone and renders on BOTH branches.
                  const displayPairBanner = order.displayPairRequest === true ? (
                    <div style={{ background:"rgba(251,191,36,.12)", border:"1px solid rgba(251,191,36,.5)", borderRadius:10, padding:"9px 12px", marginBottom:8 }}>
                      <div style={{ color:"#FBBF24", fontSize:12.5, fontWeight:800, letterSpacing:".04em" }}>
                        DISPLAY PAIR — it is ON THE DISPLAY{order.displayPairStore ? ` at ${labelFor(order.displayPairStore)}` : " (shop not recorded — check the display walls)"}
                      </div>
                      <div style={{ color:"#E8D5A8", fontSize:11.5, fontWeight:600, marginTop:2 }}>
                        The shelf is empty on purpose: take size {formatSize(order.size)} off the display and send it. Do not mark it out of stock.
                      </div>
                    </div>
                  ) : null;
                  if (needsSentSize) {
                    // ── STAGED, CONFIRMED SEND (owner fix 2026-08-06) ────────
                    // No inline size buttons: the card shows SEND; sizes appear
                    // only in the prompt; ONLY the explicit Confirm commits.
                    const flow = sendFlows[sendFlowKey(order)] || sendFlowInit();
                    const d = (action) => sendFlowDispatch(order, action);
                    const hubLabel = HUB_LABELS[order.placedAtHub || order.hub] || selectedHub || "the hub";
                    const commitFlow = async () => {
                      const done = sendFlowReduce(flow, { type: "CONFIRM" });
                      d({ type: "CONFIRM" });
                      if (!done.commit) return;
                      // A paused phone gets the paused message, never a
                      // "sent" banner beside it (src/device/deviceRejects.js).
                      if (await thisDevicePaused()) { showPausedToast(); return; }
                      if (done.commit.kind === "send") {
                        markSentAndPrint(order, { sentSize: done.commit.size });
                      } else {
                        updateStatus(order, STATUS.OUT_OF_STOCK);
                      }
                      setSentBanner({
                        text: sentBannerCopy(done.commit, { productName: order.productName || guardProduct?.name, hubLabel }),
                        until: Date.now() + 6000,
                      });
                    };
                    return (
                      <div style={{ padding:"0 12px 10px 16px" }}>
                        {displayPairBanner}
                        {flow.step === "idle" && (
                          <div style={{ display:"flex", gap:8 }}>
                            <button onClick={() => d({ type: "OPEN_SEND" })}
                              style={{ flex:2, padding:"14px 10px", borderRadius:10, fontSize:14, fontWeight:800, cursor:"pointer",
                                       background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.35)", color:"#4ACA7A" }}>
                              Send display pair…
                            </button>
                            <button onClick={() => d({ type: "OPEN_OOS" })}
                              style={{ flex:1, padding:"14px 10px", borderRadius:10, fontSize:12.5, fontWeight:700, cursor:"pointer",
                                       background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B" }}>
                              Out of Stock…
                            </button>
                          </div>
                        )}
                        {flow.step === "size" && (
                          <div>
                            <div style={{ fontSize:12, fontWeight:800, color:"#FBBF24", marginBottom:8 }}>
                              WHICH SIZE ARE YOU SENDING?{order.size ? ` (the shop asked for ${order.size})` : ""}
                            </div>
                            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                              {sizeChoices.length ? sizeChoices.map((s) => (
                                <button key={s} onClick={() => d({ type: "PICK_SIZE", size: s })}
                                  style={{ padding:"12px 16px", borderRadius:10, fontSize:14, fontWeight:800, cursor:"pointer",
                                           background: String(order.size) === s ? "rgba(74,222,128,.16)" : "rgba(60,110,255,.14)",
                                           border: String(order.size) === s ? "1px solid rgba(74,222,128,.55)" : "1px solid rgba(74,127,255,.45)",
                                           color: String(order.size) === s ? "#B7F0CC" : "#9DBCFF", minWidth:56 }}>
                                  {kidsBothLabel(s, guardProduct) ?? <SizeTag size={s} item={guardProduct} />}
                                </button>
                              )) : (
                                <div style={{ fontSize:11.5, color:"rgba(255,255,255,.45)", fontStyle:"italic" }}>
                                  This product has no sizes on record — fix the product first, then send.
                                </div>
                              )}
                              <button onClick={() => d({ type: "CANCEL" })}
                                style={{ padding:"12px 14px", borderRadius:10, fontSize:12.5, fontWeight:700, cursor:"pointer",
                                         background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.16)", color:"rgba(255,255,255,.65)" }}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                        {(flow.step === "confirm" || flow.step === "oos-confirm") && (
                          <div style={{ background:"rgba(12,16,30,.75)", border:"1px solid rgba(120,150,255,.3)", borderRadius:12, padding:"14px 14px" }}>
                            <div style={{ fontSize:17, fontWeight:800, color:"#fff", lineHeight:1.4, marginBottom:12 }}>
                              {flow.step === "confirm"
                                ? sendConfirmCopy({ productName: order.productName || guardProduct?.name, size: flow.size, hubLabel })
                                : `Mark ${order.productName || guardProduct?.name || "this product"} as Out of Stock?`}
                            </div>
                            <div style={{ display:"flex", gap:8 }}>
                              <button onClick={commitFlow}
                                style={{ flex:2, padding:"14px 10px", borderRadius:10, fontSize:14.5, fontWeight:800, cursor:"pointer",
                                         background: flow.step === "confirm" ? "rgba(0,150,70,.25)" : "rgba(150,20,20,.22)",
                                         border: flow.step === "confirm" ? "1px solid rgba(0,180,80,.5)" : "1px solid rgba(180,40,40,.45)",
                                         color: flow.step === "confirm" ? "#4ACA7A" : "#FF8B8B" }}>
                                {flow.step === "confirm" ? "✓ CONFIRM SEND" : "✓ Confirm Out of Stock"}
                              </button>
                              <button onClick={() => d({ type: "CANCEL" })}
                                style={{ flex:1, padding:"14px 10px", borderRadius:10, fontSize:13, fontWeight:700, cursor:"pointer",
                                         background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.16)", color:"rgba(255,255,255,.7)" }}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div style={{ padding:"0 12px 10px 16px" }}>
                      {displayPairBanner}
                      {!pickerOpen ? (
                        // 2×2 action grid — Sent / OOS on top row, Tomorrow / Substitute on bottom.
                        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                          <button onClick={() => markSentAndPrint(order)}
                                  style={{ padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.3)", color:"#4ACA7A" }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                            Mark as Sent
                          </button>
                          <button onClick={() => updateStatus(order, STATUS.OUT_OF_STOCK)}
                                  style={{ padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B" }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                            Out of stock
                          </button>
                          {/* "Schedule for Tomorrow" REMOVED (Junid, 26 Nov 2026 11:32): no on-hold orders. */}
                          <button onClick={() => subAvailable && setPickerOpenId(order.id)}
                                  disabled={!subAvailable}
                                  title={subAvailable ? "" : "No valid substitute size in range"}
                                  style={{ padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor: subAvailable ? "pointer" : "not-allowed", display:"flex", alignItems:"center", justifyContent:"center", gap:5,
                                           background: subAvailable ? "rgba(245,158,11,.12)" : "rgba(255,255,255,.03)",
                                           border:"1px solid " + (subAvailable ? "rgba(245,158,11,.35)" : "rgba(255,255,255,.06)"),
                                           color: subAvailable ? "#F59E0B" : "rgba(255,255,255,.25)",
                                           opacity: subAvailable ? 1 : 0.6 }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>
                            </svg>
                            Substitute Size
                          </button>
                        </div>
                      ) : (
                        // Inline picker — pick a size below/above the requested, or cancel.
                        <div style={{ background:"rgba(245,158,11,.06)", border:"1px solid rgba(245,158,11,.25)", borderRadius:10, padding:"10px 10px 8px" }}>
                          <div style={{ fontSize:11, fontWeight:600, color:"#F59E0B", marginBottom:8, display:"flex", alignItems:"center", gap:6 }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
                            Pick a substitute for Size <SizeTag size={order.size} item={order} />
                          </div>
                          <div style={{ display:"flex", gap:8 }}>
                            {below && (
                              <button onClick={() => commitSub(below)}
                                      style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(245,158,11,.15)", border:"1px solid rgba(245,158,11,.4)", color:"#F59E0B" }}>
                                <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="19 12 12 19 5 12"/><line x1="12" y1="5" x2="12" y2="19"/></svg>
                                Size <SizeTag size={below} item={order} />
                              </button>
                            )}
                            {above && (
                              <button onClick={() => commitSub(above)}
                                      style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(245,158,11,.15)", border:"1px solid rgba(245,158,11,.4)", color:"#F59E0B" }}>
                                <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="5 12 12 5 19 12"/><line x1="12" y1="19" x2="12" y2="5"/></svg>
                                Size <SizeTag size={above} item={order} />
                              </button>
                            )}
                            <button onClick={() => setPickerOpenId(null)}
                                    style={{ padding:"11px 12px", borderRadius:10, fontSize:12, fontWeight:600, cursor:"pointer", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,255,255,.7)" }}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* Manual "Mark as Collected" removed — an order is collected ONLY by
                    a real POS sale (marathon-pos-app sell-by-order-number). The
                    warehouse view no longer hand-retires orders, so a still-browsing
                    customer's order can't be collected out from under the POS. */}
              </div>
            );
              }}
            />
          </div>
        </>
      )}

      {mainTab === "marathon" && (
        <div style={{ padding:"0 13px" }}>
          <Hub3PullTab productsById={whProductsById}
            renderPhoto={(pid, size) => <ProductPhoto productId={pid} product={whProductsById[pid]} size={size} radius={8}/>} />
        </div>
      )}

      {mainTab === "concrete" && (selectedHub === "hub1" || selectedHub === "hub2") && (
        <div style={{ padding:"0 13px" }}>
          <PineDesignerTab hub={selectedHub} productsById={whProductsById}
            renderPhoto={(pid, size) => <ProductPhoto productId={pid} product={whProductsById[pid]} size={size} radius={8}/>} />
        </div>
      )}

      {mainTab === "clothing" && (
        <div style={{ padding:"0 13px" }}>
          <ClothingRefillsTab
            shops={shopsOfHub(whNet, selectedHub)}
            activeBatches={clothingActiveBatches}
            completedBatches={clothingCompletedBatches}
            onFulfill={fulfillCRBatch}
            onUndo={undoClothingRefill}
            hubCells={crHubCells}
            hubLabel={HUB_LABELS[selectedHub] || selectedHub}
            canFulfil={canFulfilCR}
            onViewPhoto={setCrPhoto}
            products={products}
            focusOrderKey={focusOrderKey}
          />
        </div>
      )}

      {crPhoto && <GalleryLightbox photos={crPhoto} onClose={() => setCrPhoto(null)} />}

      {mainTab === "refills" && (
        <div style={{ padding:"0 13px" }}>
          <DisplayRefillsTab
            dueRefills={dueWithRevived}
            completedRefills={completedSansRevived}
            showCompleted={showRefilledCompleted}
            setShowCompleted={setShowRefilledCompleted}
            onSetStatus={(order, status, size) => {
              // Stock Depleted on a revived card also dismisses it locally —
              // the operator's judgement must be able to override the probe.
              if (order._revivedDepleted && status === "stockDepleted") {
                setDismissedRevived((d) => ({ ...d, [order.id]: true }));
              }
              setDisplayRefillStatus(order, status, size);
            }}
            onUndo={undoDisplayRefill}
            products={products}
            nowTick={nowTick}
            selectedHub={selectedHub}
          />
        </div>
      )}

      {mainTab === "layby" && (
        // Keyed on laybySub so the exceptions-banner tap remounts straight to the
        // Exceptions sub-queue. nowTick (30s) drives age/exception recomputation.
        <LaybyTab
          key={`layby-${laybySub}`}
          selectedHub={selectedHub}
          laybys={laybys}
          pulls={laybyPulls}
          nowMs={nowTick}
          initialSub={laybySub}
        />
      )}
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — left rail of queues + titled main pane.
  //    Mobile keeps the single-column layout below. ──
  if (isWide) {
    const activeTab = tabDefs.some(([k]) => k === mainTab) ? mainTab : "queue";
    const activeLabel = (tabDefs.find(([k]) => k === activeTab) || [null, "Order Queue"])[1];
    const navItem = ([key, label, badge]) => {
      const on = activeTab === key;
      return (
        <button key={key} onClick={() => setMainTab(key)}
          style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                   background: on ? "rgba(74,127,255,.13)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition:"background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0, opacity:.9 }}>{WH_TAB_ICON[key]}</svg>
          <span style={{ flex:1 }}>{label}</span>
          {badge != null && badge > 0 && (
            <span style={{ background:"#F59E0B", color:"#000", fontSize:10.5, fontWeight:800, minWidth:19, height:19, borderRadius:"50%", padding:"0 5px", display:"inline-flex", alignItems:"center", justifyContent:"center" }}>{badge}</span>
          )}
        </button>
      );
    };
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {printToast && (
          <div style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:"calc(24px + env(safe-area-inset-bottom, 0px))", zIndex:9999, maxWidth:400, width:"90%",
                        background: printToast.kind === "ok" ? "rgba(6,20,12,.97)" : "rgba(24,8,8,.97)",
                        border:"1px solid " + (printToast.kind === "ok" ? "rgba(74,222,128,.4)" : "rgba(248,113,113,.4)"),
                        color:"#fff", borderRadius:12, padding:"12px 16px", fontSize:13, fontWeight:600, boxShadow:"0 20px 50px -20px rgba(0,0,0,.8)" }}>
            {printToast.text}
          </div>
        )}
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:6 }}>&larr; Exit</button>
          {/* Hub chip + switch */}
          <div style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(74,127,255,.1)", border:"1px solid rgba(74,127,255,.32)", borderRadius:11, padding:"9px 12px", marginBottom:8 }}>
            <span style={{ width:7, height:7, borderRadius:"50%", background:"#4A7FFF", boxShadow:"0 0 8px #4A7FFF", flexShrink:0 }}/>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:9, letterSpacing:".14em", textTransform:"uppercase", color:"rgba(233,238,255,.4)", fontWeight:700 }}>Hub</div>
              <div style={{ fontSize:13.5, fontWeight:800, color:"#cfe0ff", lineHeight:1.1 }}>{HUB_LABELS[selectedHub] || selectedHub}</div>
            </div>
            <button onClick={() => { localStorage.removeItem("warehouseHub"); setSelectedHub(null); }} title="Switch hub"
              style={{ background:"transparent", border:"none", color:"#9DBCFF", cursor:"pointer", padding:4, display:"flex" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/></svg>
            </button>
          </div>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"6px 9px", fontWeight:700 }}>Queues</div>
          {tabDefs.map(navItem)}
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color:"#9DBCFF", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{incomingCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>Incoming</div>
            </div>
            {/* "On hold" tile removed (Junid 26 Nov 2026). */}
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 16px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{activeLabel}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>{HUB_LABELS[selectedHub] || selectedHub} &middot; real-time order status</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"18px 30px 48px" }}>
            <div style={{ maxWidth:1200, margin:"0 auto" }}>
              {selectedHub !== "hubC" && (
                <LaybyExceptionsBanner laybys={laybys} selectedHub={selectedHub} nowMs={nowTick}
                  onOpen={() => { setLaybySub("exceptions"); setMainTab("layby"); }} />
              )}
              {/* On-Hold card on EVERY desktop tab (matches mobile) — it holds
                  live "Available"/"Still OOS" actions, so gating it to the Queue
                  tab stranded those actions on desktop. Self-hides when empty. */}
              {onHoldCard}
              {content}
            </div>
          </div>
        </div>
      </div>
    );
  }


  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* What was just sent — visible for a few seconds after the card leaves,
          so the operator can SEE what they did (owner fix 2026-08-06). */}
      {sentBanner && (
        <div style={{ position:"sticky", top:0, zIndex:60, margin:"0 10px", padding:"12px 14px",
                      background:"rgba(0,150,70,.95)", borderRadius:"0 0 12px 12px",
                      fontSize:14, fontWeight:800, color:"#fff", textAlign:"center",
                      boxShadow:"0 8px 24px rgba(0,0,0,.45)" }}>
          ✓ {sentBanner.text}
        </div>
      )}
      {/* Dispatch-label print toast — auto-print result on "Mark as Sent" (non-blocking). */}
      {printToast && (
        <div style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:"calc(24px + env(safe-area-inset-bottom, 0px))", zIndex:9999, maxWidth:400, width:"90%",
                      padding:"11px 14px", borderRadius:10, fontSize:12, fontWeight:600, textAlign:"center",
                      background: printToast.kind === "ok" ? "rgba(0,150,70,.92)" : "rgba(150,30,30,.94)",
                      color:"#fff", border:"1px solid rgba(255,255,255,.18)", boxShadow:"0 6px 24px rgba(0,0,0,.4)" }}>
          {printToast.text}
          {printToast.retry && (
            <button onClick={printToast.retry} style={{ marginLeft:10, padding:"5px 12px", borderRadius:8, border:"1px solid rgba(255,255,255,.5)", background:"rgba(255,255,255,.15)", color:"#fff", fontWeight:800, fontSize:12, cursor:"pointer" }}>Retry</button>
          )}
          {printToast.retry && (
            <button onClick={() => setPrintToast(null)} aria-label="Dismiss" style={{ marginLeft:6, padding:"5px 8px", borderRadius:8, border:0, background:"transparent", color:"#fff", fontSize:13, cursor:"pointer" }}>✕</button>
          )}
        </div>
      )}
      {/* TOP BAR */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 10px" }}>
        <div onClick={onExit}
             style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.1)", borderRadius:10, padding:"8px 14px", fontSize:12, color:"rgba(255,255,255,.7)", cursor:"pointer" }}>
          ← Switch View
        </div>
        <div style={{ textAlign:"center" }}>
          <div style={{ fontSize:10, color:"rgba(255,255,255,.4)", letterSpacing:"0.5px" }}>Viewing as:</div>
          <div style={{ fontSize:15, fontWeight:700, color:"#fff", letterSpacing:"0.5px" }}>WAREHOUSE</div>
        </div>
        <div style={{ background:"rgba(20,40,100,.6)", border:"1px solid rgba(60,110,255,.35)", borderRadius:12, padding:"7px 12px", display:"flex", alignItems:"center", gap:6, cursor:"pointer" }}>
          <div style={{ width:7, height:7, background:"#4A7FFF", borderRadius:"50%", boxShadow:"0 0 6px rgba(60,110,255,.8)" }}/>
          <div>
            <div style={{ fontSize:14, fontWeight:700, color:"#fff", lineHeight:1 }}>{incomingCount}</div>
            <div style={{ fontSize:9, color:"rgba(255,255,255,.5)" }}>incoming</div>
          </div>
          <span style={{ color:"#4A7FFF", fontSize:13 }}>›</span>
        </div>
      </div>

      {/* CIRCUIT LINE */}
      <div style={{ height:20, padding:"0 14px", margin:"4px 0 2px", overflow:"hidden" }}>
        <svg width="100%" height="100%" viewBox="0 0 400 20" preserveAspectRatio="none">
          <path d="M0,10 L60,10 L80,3 L140,3 L160,10 L220,10 L240,17 L300,17 L320,10 L400,10" stroke="rgba(60,110,255,.4)" strokeWidth="1" fill="none" strokeLinecap="round"/>
          <circle cx="80" cy="3" r="2.5" fill="rgba(74,127,255,.7)"/>
          <circle cx="160" cy="10" r="2.5" fill="rgba(74,127,255,.7)"/>
          <circle cx="240" cy="17" r="2.5" fill="rgba(74,127,255,.7)"/>
          <circle cx="320" cy="10" r="2.5" fill="rgba(74,127,255,.7)"/>
        </svg>
      </div>

      {/* WAREHOUSE QUEUE HERO IMAGE */}
      <div style={{ position:"relative", width:"100%", height:130, overflow:"hidden", margin:"4px 0 0" }}>
        <img src="/hero/warehouse.jpg" alt="Warehouse Queue" style={{ position:"absolute", top:0, left:0, width:"100%", height:"100%", objectFit:"cover", objectPosition:"center" }}/>
        <div style={{ position:"absolute", bottom:0, left:0, right:0, height:50, background:"linear-gradient(transparent,#000)" }}/>
        <div style={{ position:"absolute", top:0, left:0, right:0, height:20, background:"linear-gradient(#000,transparent)" }}/>
      </div>

      {/* HUB ROW */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"0 14px 10px" }}>
        <div style={{ background:"rgba(20,40,120,.5)", border:"1px solid rgba(60,110,255,.5)", borderRadius:10, padding:"7px 16px", color:"#4A7FFF", fontSize:13, fontWeight:700 }}>
          {HUB_LABELS[selectedHub] || selectedHub}
        </div>
        <div onClick={() => { localStorage.removeItem("warehouseHub"); setSelectedHub(null); }}
             style={{ background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.1)", borderRadius:10, padding:"7px 16px", color:"rgba(255,255,255,.7)", fontSize:12, fontWeight:500, cursor:"pointer", display:"flex", alignItems:"center", gap:6 }}>
          <svg width="11" height="11" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2">
            <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/>
          </svg>
          Switch Hub
        </div>
      </div>

      <div style={{ fontSize:12, color:"rgba(255,255,255,.3)", padding:"2px 14px 10px" }}>Update order status in real time.</div>

      {/* ON HOLD CARD */}
      {onHoldCard}

      {/* LAYBY EXCEPTIONS — loud banner above the tabs on every tab. Self-hides
          when there are no missing-in-transit parcels. Tap → Layby tab,
          Exceptions sub-queue. (hubC never stores laybys, so skip it there.) */}
      {selectedHub !== "hubC" && (
        <LaybyExceptionsBanner laybys={laybys} selectedHub={selectedHub} nowMs={nowTick}
          onOpen={() => { setLaybySub("exceptions"); setMainTab("layby"); }} />
      )}

      {/* TABS — same hub→tabs wiring as the desktop rail; tabDefs is the single
          source of truth (CR Orders on the CR hubs: hub2 for PE/Trophy, hub3 for
          Pine — see CR_HUB_BY_UNIVERSE). Only the mobile chrome differs below. */}
      <WarehouseTabRow tabs={tabDefs} active={mainTab} onPick={setMainTab} />

      {content}
    </div>
  );
}

// ─── DISPLAY REFILLS TAB (Phase 9 / 9.5) ──────────────────────────────────────
// Hub-scoped list of partner-order refill tasks that have crossed the 15-min
// post-send threshold. Each due task resolves to one of two terminal states:
// 'refilled' (display replenished) or 'stockDepleted' (no inventory left to
// refill — feeds Phase 11 Insights by filtering orders). Show Completed
// toggle reveals both kinds with status-colored borders and a per-row Undo.
// nowTick is the parent's 30s ticker — used for "waiting Xm" chips so they
// update live without a render storm.
function DisplayRefillsTab({ dueRefills, completedRefills, showCompleted, setShowCompleted, onSetStatus, onUndo, nowTick, selectedHub, products = [] }) {
  // Does this refill need a size picked before it can be marked done? Only for
  // FOOTWEAR that carries no size anywhere on the order — clothing and one-size
  // items are untouched, and a partner order that already named a size just uses it.
  // Two-step confirm for a size-less footwear refill. A single tap on a size
  // button marked the task done irreversibly — too easy to fumble on a phone in
  // a warehouse. Pick, see it selected, then Send.
  const [sizeSheet, setSizeSheet] = useState(null);   // { order, options, picked }

  // ── THE ABSOLUTE RULE: NOTHING PICKS THE DISPLAY SIZE BUT THE OPERATOR ─────
  // (Owner directive, 2026-09-08 — no default, no last-used, no most-available,
  // no auto-fill, and no pre-selection.)
  //
  // EVERY footwear refill asks which size is going ON THE DISPLAY NOW. It used
  // to ask only when the order carried no size — the staged send always stamps
  // sentSize, so the sheet never appeared and the SENT size was silently
  // recorded as the display size while staff routinely put a different one out.
  // That was fixed on 2026-08-26 by always asking, but the sent size was left
  // PRESELECTED in the sheet, which is the same mistake wearing a smaller hat:
  // a preselected answer is the one that gets confirmed, so the record still
  // says "the size we sent" rather than "the size on the wall".
  //
  // So there is no `known` any more, at all. Not as a default, not as a
  // highlight, not as a sort order. The sheet opens with nothing chosen and the
  // Send button is dead until a human touches a size.
  //
  // A footwear order whose product declares NO sizes no longer falls through to
  // a direct write either: it opens the sheet, which says the product has no
  // sizes on record and offers no way through. Writing the order's size there
  // would be exactly the guess this rule forbids, and a product with no sizes
  // is a catalogue fault to fix, not a display record to invent.
  //
  // NON-FOOTWEAR IS UNCHANGED and is not an exception to the rule. A clothing
  // partner order names one size and there is no second size to choose between,
  // so nothing is being picked FOR the operator — there is nothing to pick. The
  // rule governs the shoe wall, where the sheet is the whole point.
  const refillSizeChoices = (order) => {
    const prod = resolveProductById(order.productId);
    if (!productIsFootwear(prod)) return { needed: false, options: [], known: order.sentSize || order.size || null };
    const options = (Array.isArray(prod?.sizes) ? prod.sizes : [])
      .map(String).map((x) => x.trim()).filter((x) => x && x !== "_");
    return { needed: true, options, known: null };
  };
  const fmtWaiting = (iso) => {
    const ms = nowTick - new Date(iso).getTime();
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  };

  if (!dueRefills.length && !completedRefills.length) return (
    <div style={{ textAlign:"center", color:"#444", padding:"4rem" }}>
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
      <div style={{ fontSize:"1rem", marginTop:"0.75rem", color:"rgba(255,255,255,.55)" }}>No display refills pending.</div>
      <div style={{ fontSize:"0.85rem", color:"#333", marginTop:"0.5rem" }}>Partner orders sent from {HUB_LABELS[selectedHub] || selectedHub} appear here 15 minutes after they're marked sent.</div>
    </div>
  );

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
      {/* Header: count + instruction */}
      {dueRefills.length > 0 && (
        <div style={{ background:"rgba(245,158,11,.06)", border:"1px solid rgba(245,158,11,.3)", borderRadius:14, padding:"12px 14px", display:"flex", alignItems:"center", gap:12 }}>
          <div style={{ fontWeight:800, fontSize:30, color:"#F59E0B", lineHeight:1, letterSpacing:"-1px" }}>{dueRefills.length}</div>
          <div style={{ flex:1 }}>
            <div style={{ fontWeight:700, color:"#fff", fontSize:13 }}>Display Refill{dueRefills.length !== 1 ? "s" : ""} Due</div>
            <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:2 }}>Put each item back on the display shelf, then tap Refilled.</div>
          </div>
        </div>
      )}

      {/* Show / Hide Completed toggle */}
      {completedRefills.length > 0 && (
        <button onClick={() => setShowCompleted(v => !v)}
                style={{ alignSelf:"flex-start", display:"flex", alignItems:"center", gap:6, padding:"7px 11px", borderRadius:999,
                         border: showCompleted ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
                         background: showCompleted ? "rgba(60,110,255,.12)" : "rgba(255,255,255,.03)",
                         color: showCompleted ? BLUE_L : "rgba(255,255,255,.55)",
                         fontWeight:600, fontSize:12, cursor:"pointer" }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {showCompleted
              ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></>
              : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>}
          </svg>
          {showCompleted ? "Hide" : "Show"} Completed ({completedRefills.length})
        </button>
      )}

      {/* All-caught-up state */}
      {dueRefills.length === 0 && completedRefills.length > 0 && !showCompleted && (
        <div style={{ background:CARD, border:"1px solid rgba(74,222,128,.4)", borderRadius:14, padding:"22px 18px", textAlign:"center", boxShadow:"0 0 12px rgba(74,222,128,.12)" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 6px rgba(74,222,128,.35))" }}>
            <circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/>
          </svg>
          <div style={{ color:"#fff", fontSize:14, fontWeight:700, marginTop:10 }}>All caught up</div>
          <div style={{ color:"rgba(255,255,255,.55)", fontSize:12, marginTop:4 }}>{completedRefills.length} task{completedRefills.length !== 1 ? "s" : ""} resolved.</div>
        </div>
      )}

      {/* ── SIZE CONFIRM SHEET ──────────────────────────────────────────────
          Pick a size, see it selected, then Send. Two deliberate actions, so a
          mis-tap costs nothing — it was one tap and irreversible before. */}
      {sizeSheet && (
        <div onClick={() => setSizeSheet(null)}
             style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.78)", backdropFilter:"blur(4px)",
                      display:"flex", alignItems:"center", justifyContent:"center", padding:16, zIndex:80 }}>
          <div onClick={(e) => e.stopPropagation()}
               style={{ background:"rgba(10,13,24,.97)", border:"1px solid rgba(74,127,255,.32)", borderRadius:18,
                        padding:"20px 20px 16px", maxWidth:420, width:"100%", boxShadow:"0 24px 60px rgba(0,0,0,.6)" }}>
            <div style={{ fontSize:16.5, fontWeight:800, color:"#fff", marginBottom:3 }}>
              Which size is going on the display?
            </div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", lineHeight:1.5, marginBottom:14 }}>
              #{sizeSheet.order.id} · {sizeSheet.order.productName}
              <br />
              The size of the pair you are putting out NOW — not the one that was sent.
              It goes on the display register, and the till uses it to take the sale off the right hub.
            </div>

            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:16 }}>
              {sizeSheet.options.length ? sizeSheet.options.map((sz) => {
                const on = sizeSheet.picked === sz;
                return (
                  <button key={sz} onClick={() => setSizeSheet((v) => ({ ...v, picked: sz }))}
                    style={{ padding:"13px 17px", borderRadius:12, fontSize:15, fontWeight:800, cursor:"pointer", minWidth:56,
                             background: on ? "#4A7FFF" : "rgba(74,127,255,.10)",
                             border: `2px solid ${on ? "#4A7FFF" : "rgba(74,127,255,.30)"}`,
                             color: on ? "#fff" : "#9DBCFF",
                             boxShadow: on ? "0 0 16px rgba(74,127,255,.35)" : "none",
                             transition:"background .12s, border-color .12s" }}>
                    <SizeTag size={sz} item={sizeSheet.order} />
                  </button>
                );
              }) : (
                <div style={{ fontSize:12.5, color:"#FBBF24" }}>
                  This product has no sizes on record — fix the product first.
                </div>
              )}
            </div>

            <div style={{ display:"flex", gap:9, justifyContent:"flex-end", flexWrap:"wrap" }}>
              <button onClick={() => setSizeSheet(null)}
                style={{ background:"transparent", border:"1px solid rgba(255,255,255,.18)", color:"rgba(233,238,255,.7)",
                         borderRadius:11, padding:"11px 17px", fontSize:13, fontWeight:700, cursor:"pointer" }}>
                Cancel
              </button>
              <button
                disabled={!sizeSheet.picked}
                onClick={() => { const { order, picked } = sizeSheet; setSizeSheet(null); onSetStatus(order, "refilled", picked); }}
                style={{ background: sizeSheet.picked ? "#4ADE80" : "rgba(255,255,255,.06)",
                         border:"none", color: sizeSheet.picked ? "#04351a" : "rgba(233,238,255,.32)",
                         borderRadius:11, padding:"11px 22px", fontSize:13.5, fontWeight:800,
                         cursor: sizeSheet.picked ? "pointer" : "not-allowed" }}>
                {sizeSheet.picked ? `Size ${formatSize(sizeSheet.picked)} is on the display` : "Pick a size"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Due cards — grouped by day, oldest-first within each bucket.
          includeOlder=true preserves the Phase 9.5 "never lose a due refill"
          semantic by collapsing >3-day-old tasks into a separate Older bucket. */}
      {dueRefills.length > 0 && (
        <DayCollapsible
          sectionKey="refills-due"
          items={dueRefills}
          dateOf={(o) => o._revivedAt || o.displayRefillScheduledAt}
          includeOlder={true}
          emptyMessage="No display refills due."
          renderItem={(order) => (
            <div style={{ background:CARD, border:"1px solid rgba(245,158,11,.4)", borderLeft:"3px solid #F59E0B", borderRadius:RADIUS, padding:14, boxShadow:"0 0 12px rgba(245,158,11,.1)" }}>
              <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:10 }}>
                <ProductPhoto productId={order.productId} url={order.productPhotoUrl} photo={order.productPhoto} size={48} radius={10}/>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                    <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:800, fontSize:"1.1rem", color:BLUE_L, lineHeight:1 }}>#{order.id}</span>
                    <span style={{ background:"rgba(245,158,11,.15)", color:"#F59E0B", border:"1px solid rgba(245,158,11,.35)", borderRadius:999, padding:"1px 8px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>Partner</span>
                    {/* A wall-walk "Not on the wall" request has no customer behind
                        it — say whose wall it is for, since that is the whole job. */}
                    {order.wallWalk === true && (
                      <span style={{ background:"rgba(74,127,255,.12)", color:"#4A7FFF", border:"1px solid rgba(74,127,255,.3)", borderRadius:999, padding:"1px 8px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>
                        {/* A new-stock request is for the DIVISION, not a shop
                            (Junid, 9 Dec 2026): one pair per side, registered
                            to a shop at "On the wall". Never print a shop. */}
                        {displayRequestBadge(order, labelFor)}
                      </span>
                    )}
                    <span style={{ marginLeft:"auto", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.55)", border:"1px solid rgba(255,255,255,.08)", borderRadius:999, padding:"1px 8px", fontSize:10, fontWeight:600 }}>
                      waiting {fmtWaiting(order.displayRefillScheduledAt)}
                    </span>
                  </div>
                  <div style={{ fontWeight:700, color:"#fff", fontSize:13 }}>{order.productName}{order.size || order.sentSize ? ` — Size ${formatSize(sourceDisplaySize(order), order)}` : ""}</div>
                </div>
              </div>
              {/* A revived Stock Depleted task: the engine's replenishment has
                  landed, so the display can be refilled now. */}
              {order._revivedDepleted && (
                <div style={{ background:"rgba(74,222,128,.1)", border:"1px solid rgba(74,222,128,.4)", borderRadius:8, padding:"6px 10px", marginBottom:10, color:"#4ADE80", fontSize:11.5, fontWeight:700 }}>
                  Stock has arrived — this display was waiting on stock. Put a pair on the display and tap Refilled.
                </div>
              )}
              {/* A cross-store pull: the replacement pair belongs on the
                  slot's own floor, which is not the ordering shop's. */}
              {order.displayPairRequest === true && order.displayPairStore && order.displayPairStore !== order.destShop && (
                <div style={{ background:"rgba(251,191,36,.08)", border:"1px solid rgba(251,191,36,.35)", borderRadius:8, padding:"6px 10px", marginBottom:10, color:"#FBBF24", fontSize:11.5, fontWeight:700 }}>
                  The display this refill replaces is on {labelFor(order.displayPairStore)}'s floor — the new pair goes there.
                </div>
              )}
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={() => {
                          const sz = refillSizeChoices(order);
                          // Footwear ALWAYS opens the sheet, with NOTHING picked
                          // (the absolute rule above). Clothing and one-size
                          // items have no display size to record and keep the
                          // direct action.
                          if (sz.needed) setSizeSheet({ order, options: sz.options, picked: null });
                          else onSetStatus(order, "refilled", sz.known || null);
                        }}
                        style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6, background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.4)", color:"#4ADE80" }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                  Refilled
                </button>
                <button onClick={() => onSetStatus(order, "stockDepleted")}
                        style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6, background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.4)", color:"#F87171" }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  Stock Depleted
                </button>
              </div>
            </div>
          )}
        />
      )}

      {/* Completed cards — revealed by toggle. Day-grouped (24h cap upstream
          means at most today + yesterday will ever have items). */}
      {showCompleted && completedRefills.length > 0 && (
        <>
          <div style={{ marginTop:10, marginBottom:2, display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
            <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.4)", letterSpacing:"1.2px" }}>COMPLETED</div>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
          </div>
          <DayCollapsible
            sectionKey="refills-done"
            items={completedRefills}
            dateOf={(o) => o.displayRefilledAt || o.displayRefillStockDepletedAt}
            // Depleted tasks stay listed 7 days at hub1 — without includeOlder
            // the collapsible dropped anything past 2 days while the header
            // still counted it ("Show Completed (3)" over an empty list).
            includeOlder={true}
            emptyMessage="No completed refills."
            renderItem={(order) => {
              const isDepleted = order.displayRefillStatus === "stockDepleted";
              const accent = isDepleted ? "rgba(248,113,113,.5)"  : "rgba(74,222,128,.5)";
              const tint   = isDepleted ? "rgba(248,113,113,.1)"  : "rgba(74,222,128,.1)";
              const text   = isDepleted ? "#F87171"               : "#4ADE80";
              return (
                <div style={{ background:CARD, border:`1px solid ${accent}`, borderLeft:`3px solid ${accent}`, borderRadius:RADIUS, padding:14, opacity:0.85 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:8 }}>
                    <ProductPhoto productId={order.productId} product={liveProductOf(products, order.productId)} url={order.productPhotoUrl} photo={order.productPhoto} size={44} radius={10}/>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                        <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:800, fontSize:"1rem", color:"rgba(255,255,255,.85)", lineHeight:1 }}>#{order.id}</span>
                        <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:tint, color:text, border:`1px solid ${accent}`, borderRadius:999, padding:"1px 7px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>
                          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                            {isDepleted
                              ? <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>
                              : <polyline points="20 6 9 17 4 12"/>}
                          </svg>
                          {isDepleted ? "Stock Depleted" : "Refilled"}
                        </span>
                      </div>
                      <div style={{ fontWeight:600, color:"rgba(255,255,255,.85)", fontSize:12 }}>{order.productName}{order.size || order.sentSize ? ` — Size ${formatSize(sourceDisplaySize(order))}` : ""}</div>
                    </div>
                  </div>
                  <div style={{ display:"flex", justifyContent:"flex-end" }}>
                    <button onClick={() => onUndo(order)}
                            style={{ padding:"7px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:11, cursor:"pointer", display:"flex", alignItems:"center", gap:5 }}>
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
                      </svg>
                      Undo
                    </button>
                  </div>
                </div>
              );
            }}
          />
        </>
      )}
    </div>
  );
}

// ─── CR ORDERS TAB (per CR hub: hub2 = PE/Trophy, hub3 = Pine) ────────────────
// Each card represents one refill batch — clothing orders that share a
// (productId, createdAt) pair. The Phase 12B writer puts all sizes from one
// "Place Refill Request" tap into a single loop with one shared timestamp,
// so this groups by batch cleanly. Fulfilment is per size from the SELECTED
// hub's own stock (hubCells/hubLabel props); the same engine serves both hubs.
//
// Active list: last 3 days (strict, no Older bucket — clothing requests don't
// stay due indefinitely like display refills do).
// Completed list: 24h window after resolution (mirrors Phase 9.5 cleanup),
// applied upstream in the parent memo. Undo clears the status fields and
// returns the batch to the active list.
// Stepper button — verbatim copy of the Transfer screen's stepBtn
// (components/stock/Transfer.jsx) so the CR size boxes match it exactly.
// (Copied, not imported: Transfer.jsx is being modified on another branch.)
const crStepBtn = {
  width: 26, height: 30, flexShrink: 0, borderRadius: 8, border: "1px solid rgba(60,110,255,.3)",
  background: "rgba(60,110,255,.1)", color: "#9CB8FF", fontSize: 16, fontWeight: 700, cursor: "pointer",
  fontFamily: FONT, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center",
};

// Per-size status chips for a batch's items (green ✓ fulfilled · red ✕ rejected ·
// blue ×qty still pending). Shared by the active resolved-row and completed cards.
function SizeStatusChips({ items }) {
  return (
    <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:6 }}>
      {items.map(it => {
        const done = it.status === "available";
        const rej  = it.status === "rejected" || it.status === "outOfStock";
        const border = done ? "rgba(74,222,128,.4)" : rej ? "rgba(248,113,113,.4)" : "rgba(60,110,255,.25)";
        const bg     = done ? "rgba(74,222,128,.08)" : rej ? "rgba(248,113,113,.08)" : "rgba(60,110,255,.08)";
        const badge  = done ? { c:"#4ADE80", t:`✓${it.refilledQty ?? it.qty}${(it.refilledQty != null && it.refilledQty < it.qty) ? `/${it.qty}` : ""}` }
                     : rej  ? { c:"#F87171", t:"rejected" }
                     :        { c:BLUE_L, t:`×${it.qty}` };
        return (
          <span key={it.orderId} style={{ display:"inline-flex", alignItems:"center", gap:5, background:bg, border:`1px solid ${border}`, borderRadius:7, padding:"3px 8px", fontSize:11, fontWeight:600, color:"#fff" }}>
            <SizeTag size={it.size} item={it} />
            <span style={{ color:badge.c, fontSize:10, fontWeight:700 }}>{badge.t}</span>
          </span>
        );
      })}
    </div>
  );
}
/*@lifted core28: crSendsInFlight, noteCrSend (engine/core.jsx)*/
function CRFulfillCard({ batch, hubCells, hubLabel, canFulfil, onFulfill, onViewPhoto, products, fmtTime, open, onToggle, focusOrderKey = null }) {/*@lifted useCRFulfillEngine (engine/crFulfil.jsx)*/
  const {
    rejects, busy, msg, pending, resolved, capOf, displayQ, setQ, toggleReject, product, photos, hasPhotos, totalSend, totalReject, canSend, send,
    focusKeys, focusedHere,
  } = useCRFulfillEngine({ batch, hubCells, hubLabel, canFulfil, onFulfill, onViewPhoto, products, fmtTime, open, onToggle, focusOrderKey });/*@back*/

  return (
    <div data-order-card={focusKeys}
         style={{ background:CARD,
                  border: focusedHere ? "1px solid rgba(74,127,255,.95)"
                        : open ? "1px solid rgba(60,110,255,.55)" : "1px solid rgba(60,110,255,.3)",
                  borderLeft:"3px solid #4A7FFF", borderRadius:RADIUS,
                  boxShadow: focusedHere ? "0 0 0 3px rgba(74,127,255,.35)"
                           : open ? "0 0 12px rgba(60,110,255,.15)" : "none",
                  transition:"box-shadow .25s ease, border-color .25s ease", overflow:"hidden" }}>
      {/* Compact header row — always visible; tap to expand/collapse. */}
      <div onClick={onToggle} role="button" tabIndex={0} aria-expanded={open}
           onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
           style={{ display:"flex", alignItems:"center", gap:10, padding:"9px 11px", cursor:"pointer" }}>
        <div onClick={hasPhotos ? (e) => { e.stopPropagation(); onViewPhoto(photos); } : undefined}
             title={hasPhotos ? "Tap to enlarge" : undefined}
             style={{ position:"relative", flexShrink:0, cursor: hasPhotos ? "zoom-in" : "default", borderRadius:8 }}>
          <ProductPhoto productId={batch.productId} product={product} url={batch.productPhotoUrl} photo={batch.productPhoto} size={38} radius={8}/>
          {hasPhotos && (
            <div style={{ position:"absolute", right:-3, bottom:-3, width:14, height:14, borderRadius:7, background:"rgba(4,5,10,.9)", border:"1px solid rgba(60,110,255,.5)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="#6A9FFF" strokeWidth="3" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </div>
          )}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:13, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{batch.productName}</div>
          <div style={{ color:"rgba(255,255,255,.45)", fontSize:10, marginTop:1 }}>
            {batch.destShop ? `${labelFor(batch.destShop)} · ` : ""}{relativeTimeFromIso(batch.createdAt) || fmtTime(batch.createdAt)}
            {batch.autoRefill && (
              <span style={{ marginLeft:6, fontSize:9, fontWeight:700, color:"#FBBF24", border:"1px solid rgba(251,191,36,.4)", borderRadius:5, padding:"1px 5px", verticalAlign:"middle" }}>
                {batch.shadow ? "AUTO (SHADOW)" : "AUTO"}
              </span>
            )}
            {[...new Set((batch.items || []).map((it) => it.webRef).filter(Boolean))].map((r) => (
              <span key={r} data-web-ref style={{ marginLeft:6, fontSize:9, fontWeight:800, color:"#4ACA7A", border:"1px solid rgba(74,202,122,.45)", borderRadius:5, padding:"1px 5px", verticalAlign:"middle", letterSpacing:".06em" }}>
                WEBSITE · {r}
              </span>
            ))}
          </div>
        </div>
        <span style={{ flexShrink:0, fontSize:10.5, fontWeight:700, color:BLUE_L, background:"rgba(60,110,255,.1)", border:"1px solid rgba(60,110,255,.3)", borderRadius:999, padding:"3px 9px", whiteSpace:"nowrap" }}>
          {pending.length} size{pending.length === 1 ? "" : "s"} · {pendingUnits(pending)} unit{pendingUnits(pending) === 1 ? "" : "s"}
          {resolved.length > 0 ? ` · ${resolved.length} done` : ""}
        </span>
        <span style={{ color:"#4A7FFF", transform: open ? "rotate(90deg)" : "none", transition:"transform .15s", fontSize:13, flexShrink:0 }}>▸</span>
      </div>

      {open && batch.shadow && (
        // Shadow preview: exactly what Live Mode will create, but read-only.
        <div style={{ padding:"2px 11px 11px", borderTop:"1px solid rgba(251,191,36,.2)" }}>
          <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
            {pending.map(it => (
              <span key={it.orderId} style={{ border:"1px solid rgba(251,191,36,.35)", background:"rgba(251,191,36,.07)", borderRadius:10, padding:"6px 11px", fontSize:12.5 }}>
                <b style={{ color:"#fff" }}>{it.size}</b>
                <span style={{ color:"#FBBF24", fontWeight:700 }}> ×{it.qty}</span>
              </span>
            ))}
          </div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:10 }}>
            Shadow preview — the engine would create this request for real in Live Mode. Nothing to action yet.
          </div>
        </div>
      )}

      {open && !batch.shadow && (
        <div style={{ padding:"2px 11px 11px", borderTop:"1px solid rgba(60,110,255,.12)" }}>
          {resolved.length > 0 && <SizeStatusChips items={resolved} />}

          {/* Per-size stepper GRID — verbatim the Transfer screen's size boxes
              (Transfer.jsx expanded product: compact box per size, several per
              row, −/[number]/+ capped at hub stock) plus a corner ✕ to reject
              the size. Stepper is ALWAYS visible — 0-stock sizes just cap at 0
              ("0 here" in amber) instead of hiding the input. */}
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(118px, 1fr))", gap:8, marginTop:10 }}>
            {pending.map(it => {
              const cap = capOf(it);                           // = requested qty; the + button goes this high
              const rejected = !!rejects[it.orderId];
              const q = displayQ(it);
              return (
                <div key={it.orderId} style={{ position:"relative", background:CARD, borderRadius:10, padding:"7px 8px",
                       border: rejected ? "1px solid rgba(248,113,113,.5)" : q ? "1px solid rgba(74,222,128,.4)" : "1px solid rgba(60,110,255,.12)" }}>
                  {/* Corner ✕ — reject this size (tap again to undo). */}
                  <button onClick={() => toggleReject(it.orderId)} title={rejected ? "Undo reject" : "Reject this size"}
                          style={{ position:"absolute", top:-7, right:-7, width:20, height:20, borderRadius:10, fontSize:10, fontWeight:700, cursor:"pointer", lineHeight:1, display:"flex", alignItems:"center", justifyContent:"center", padding:0,
                                   border: rejected ? "1px solid rgba(248,113,113,.7)" : "1px solid rgba(180,40,40,.45)",
                                   background: rejected ? "rgba(248,113,113,.3)" : "rgba(15,6,6,.95)", color:"#F87171" }}>
                    ✕
                  </button>
                  <div style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", marginBottom:5 }}>
                    <span style={{ fontSize:12, color:BLUE_L, fontWeight:700 }}><SizeTag size={it.size} item={it} />{it.webRef && <span data-web-ref style={{ marginLeft:4, fontSize:8.5, fontWeight:800, color:"#4ACA7A" }}>{it.webRef}</span>}</span>
                    <span style={{ fontSize:9, color:"rgba(255,255,255,.4)" }}>×{it.qty}</span>
                  </div>
                  {rejected ? (
                    <div style={{ height:30, display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:700, color:"#F87171" }}>rejected</div>
                  ) : (
                    <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                      <button onClick={() => setQ(it.orderId, q - 1, cap)} style={{ ...crStepBtn, opacity: q <= 0 ? 0.4 : 1 }}>−</button>
                      <input type="number" inputMode="numeric" min="0" max={cap} value={q || ""} placeholder="0"
                             disabled={!canFulfil || cap <= 0}
                             onChange={(e) => setQ(it.orderId, e.target.value, cap)}
                             style={{ ...stockInput, width:"100%", minWidth:0, boxSizing:"border-box", textAlign:"center", padding:"6px 2px", opacity: (!canFulfil || cap <= 0) ? 0.5 : 1 }} />
                      <button onClick={() => setQ(it.orderId, q + 1, cap)} style={{ ...crStepBtn, opacity: q >= cap ? 0.4 : 1 }}>+</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {msg && <div style={{ marginTop:10, fontSize:11.5, color:"#F5A623" }}>{msg}</div>}

          <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:12 }}>
            <div style={{ flex:1, fontSize:11, color:"rgba(255,255,255,.45)" }}>
              {canFulfil
                ? `Send ${totalSend} unit(s)${totalReject ? ` · reject ${totalReject}` : ""} → ${batch.destShop ? labelFor(batch.destShop) : "shop"}`
                : "No stock role — you can Reject; transfers need a warehouse/admin stock role."}
            </div>
            <button onClick={send} disabled={!canSend}
                    style={{ padding:"11px 20px", borderRadius:10, fontSize:12.5, fontWeight:700, cursor: canSend ? "pointer" : "not-allowed",
                             background: canSend ? "rgba(0,150,70,.22)" : "rgba(255,255,255,.04)",
                             border: `1px solid ${canSend ? "rgba(0,180,80,.5)" : "rgba(255,255,255,.1)"}`,
                             color: canSend ? "#4ADE80" : "rgba(255,255,255,.35)", display:"flex", alignItems:"center", gap:6 }}>
              {busy ? "Sending…" : "Send"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Busy-guarded Undo for completed CR batches — undo now reverses REAL stock, so
// the button disables while in flight and surfaces refused reversals.
function UndoCRButton({ batch, onUndo }) {/*@lifted useCRUndoEngine (engine/crUndo.jsx)*/
  const {
    busy, run,
  } = useCRUndoEngine({ batch, onUndo });/*@back*/
  return (
    <button onClick={run} disabled={busy}
            style={{ padding:"7px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:11, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1, display:"flex", alignItems:"center", gap:5 }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
      </svg>
      {busy ? "Undoing…" : "Undo"}
    </button>
  );
}

function ClothingRefillsTab({ activeBatches, completedBatches, onFulfill, onUndo, hubCells, hubLabel, canFulfil, onViewPhoto, products, focusOrderKey = null, shops = ["marathon-pe", "trophy"] }) {/*@lifted useClothingRefillsEngine (engine/clothingRefills.jsx)*/
  const {
    openKey, setOpenKey, view, setView, storeFilter, setStoreFilter, storeCount, shownActive, shownCompleted, crList, leftAs, fmtTime,
  } = useClothingRefillsEngine({ activeBatches, completedBatches, onFulfill, onUndo, hubCells, hubLabel, canFulfil, onViewPhoto, products, focusOrderKey, shops });/*@back*/

  const pill = (on) => ({
    padding:"7px 16px", borderRadius:999, fontSize:12, fontWeight:700, cursor:"pointer",
    border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
    background: on ? "rgba(60,110,255,.14)" : "rgba(255,255,255,.03)",
    color: on ? BLUE_L : "rgba(255,255,255,.45)",
  });

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
      {/* Open / History pills (+ Refresh: the Open list as it is now — greyed cards go, waiting ones join) */}
      <div style={{ display:"flex", gap:6 }}>
        <button onClick={() => setView("open")} style={pill(view === "open")}>Open{shownActive.length ? ` (${shownActive.length})` : ""}</button>
        <button onClick={() => setView("history")} style={pill(view === "history")}>History{shownCompleted.length ? ` (${shownCompleted.length})` : ""}</button>
        {view === "open" && <button onClick={crList.refresh} style={{ ...pill(false), marginLeft:"auto" }}>Refresh</button>}
      </div>
      {view === "open" && <NewRowsBar count={crList.newCount} onShow={crList.showNew} style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 90px)" }} />}
      {/* Store pills — Marathon PE / Trophy refills never mix */}
      <div style={{ display:"flex", gap:6 }}>
        {[["all", "All stores"], ...shops.map((s) => [s, SHOP_LABELS[s] || s])].map(([val, label]) => (
          <button key={val} onClick={() => setStoreFilter(val)} style={pill(storeFilter === val)}>
            {label}{val !== "all" && storeCount(activeBatches, val) ? ` (${storeCount(activeBatches, val)})` : ""}
          </button>
        ))}
      </div>

      {/* OPEN — the working queue, ONE flat list (owner directive 2026-07-13):
          this is operational work, not a history view. Every unfulfilled
          request stays visible until fulfilled, withdrawn, or cancelled —
          sorted oldest-first so nothing rots at the bottom of a collapsed
          "yesterday" section. Age shows on each card; day-grouping lives only
          in History below. */}
      {view === "open" && (activeBatches.length > 0 || crList.rows.length > 0 ? (
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          {crList.rows.map(({ item: batch, ...row }) => {
            const left = row.gone ? leftAs(batch) : { label: null, recs: [] };
            return (
              <StableRow key={batch.batchKey} row={{ ...row, done: left.label }} goneText="No longer open"
                         undo={left.recs.length ? <span style={{ display:"flex", gap:6 }}>{left.recs.map((rec) => <UndoCRButton key={rec.batchKey} batch={rec} onUndo={onUndo} />)}</span> : null}>
                <CRFulfillCard batch={batch} hubCells={hubCells} hubLabel={hubLabel} canFulfil={canFulfil}
                               onFulfill={onFulfill} onViewPhoto={onViewPhoto} products={products} fmtTime={fmtTime}
                               focusOrderKey={focusOrderKey}
                               open={openKey === batch.batchKey}
                               onToggle={() => setOpenKey(k => k === batch.batchKey ? null : batch.batchKey)} />
              </StableRow>
            );
          })}
        </div>
      ) : (
        <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem" }}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeOpacity="0.6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>
          <div style={{ fontSize:"0.95rem", marginTop:"0.75rem", color:"rgba(255,255,255,.55)" }}>No open CR requests.</div>
          <div style={{ fontSize:"0.8rem", color:"#333", marginTop:"0.4rem" }}>Shop refill requests appear here; resolved ones move to History.</div>
        </div>
      ))}

      {/* HISTORY — resolved requests (fulfilled / partial / rejected), day-grouped. */}
      {view === "history" && (completedBatches.length === 0 ? (
        <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem", fontSize:"0.9rem" }}>Nothing resolved recently.</div>
      ) : (
        <DayCollapsible
          sectionKey="clothing-done"
          items={shownCompleted}
          dateOf={(b) => b.resolvedAt || b.createdAt}
          keyOf={(b) => b.batchKey}
          emptyMessage="No completed clothing refills."
          renderItem={(batch) => {
            const st = batch.status;                         // "available" | "partial" | "rejected"
            const accent = st === "rejected" ? "rgba(248,113,113,.5)" : st === "partial" ? "rgba(245,166,35,.5)" : "rgba(74,222,128,.5)";
            const tint   = st === "rejected" ? "rgba(248,113,113,.1)"  : st === "partial" ? "rgba(245,166,35,.1)"  : "rgba(74,222,128,.1)";
            const text   = st === "rejected" ? "#F87171"              : st === "partial" ? "#F5A623"              : "#4ADE80";
            const label  = st === "rejected" ? "Rejected" : st === "partial" ? "Partial" : "Fulfilled";
            return (
              <div style={{ background:CARD, border:`1px solid ${accent}`, borderLeft:`3px solid ${accent}`, borderRadius:RADIUS, padding:14, opacity:0.85 }}>
                <div style={{ display:"flex", alignItems:"flex-start", gap:12, marginBottom:8 }}>
                  <ProductPhoto productId={batch.productId} product={liveProductOf(products, batch.productId)} url={batch.productPhotoUrl} photo={batch.productPhoto} size={48} radius={10}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                      <span style={{ fontWeight:700, color:"rgba(255,255,255,.85)", fontSize:13 }}>{batch.productName}</span>
                      <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:tint, color:text, border:`1px solid ${accent}`, borderRadius:999, padding:"1px 7px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>
                        {label}
                      </span>
                    </div>
                    <div style={{ color:"rgba(255,255,255,.4)", fontSize:10 }}>
                      Submitted {fmtTime(batch.createdAt)}{batch.destShop ? ` · → ${labelFor(batch.destShop)}` : ""}
                    </div>
                    <SizeStatusChips items={batch.items} />
                  </div>
                </div>
                <div style={{ display:"flex", justifyContent:"flex-end" }}>
                  <UndoCRButton batch={batch} onUndo={onUndo} />
                </div>
              </div>
            );
          }}
        />
      ))}
    </div>
  );
}
/*@lifted core29: orderShopLabel, relTime, absTime (engine/core.jsx)*/


function CustomerView({ orders, shop = null, onExit }) {/*@lifted useTrackEngine (engine/track.jsx)*/
  const {
    orderId, setOrderId, found, searched, picks, isWide, checking, heldOrders, doSearch, pickOrder, reset, earlierMark, pickerList, cfg, steps, STEP_C,
    shopLabel, STATUS_MSG,
  } = useTrackEngine({ orders, onExit, shop });/*@back*/

  // ── FULL-SCREEN DESKTOP WORKSPACE (≥1024px) — search/recent rail + rich pane ──
  if (isWide) {
    const q = orderId.trim().toLowerCase();
    // A number lists only customer orders with that number (this shop first,
    // open first, newest first) — a substring of the key used to pull in every
    // refill line "R007-…" from other days. Anything else searches by name.
    const railList = (q
      ? (parseTypedOrderNumber(q) ? rankOrdersForNumber(heldOrders, q, { shop, nowMs: serverNowMs() }) : heldOrders.filter(o => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q)))
      : heldOrders).slice(0, 60);
    const statusAt = found ? ({ [STATUS.INCOMING]: found.createdAt, [STATUS.READY]: found.readyAt, [STATUS.OUT_OF_STOCK]: found.outOfStockAt, [STATUS.COMING_TOMORROW]: found.comingTomorrowAt, [STATUS.COLLECTED]: found.collectedAt }[found.status] || found.updatedAt) : null;
    const subbed = found && found.sentSize && found.sentSize !== found.size ? found.sentSize : null;
    const tags = [];
    if (found?.isLayby) tags.push("Layby");
    if (found?.requestDisplayPartner) tags.push("Display Partner");
    else if (found?.requestDisplay) tags.push("Display");
    const detailRow = (label, value) => value == null || value === "" ? null : (
      <div style={{ display: "flex", justifyContent: "space-between", gap: 14, padding: "11px 0", borderBottom: "1px solid rgba(255,255,255,.06)" }}>
        <span style={{ fontSize: 12.5, color: "rgba(233,238,255,.5)", flexShrink: 0 }}>{label}</span>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: "#fff", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</span>
      </div>
    );
    return (
      <div style={{ height: "100vh", maxHeight: "100dvh", background: "#000", color: "#f3f6ff", fontFamily: FONT, display: "grid", gridTemplateColumns: "340px minmax(0,1fr)", overflow: "hidden" }}>
        <style>{`@keyframes otPulse{0%,100%{box-shadow:0 0 0 0 rgba(74,127,255,.5)}50%{box-shadow:0 0 0 6px rgba(74,127,255,0)}}
          .ot-press{transition:transform .1s ease, filter .12s ease}.ot-press:active{transform:scale(.98)}.ot-press:hover{filter:brightness(1.08)}
          .ot-row{transition:background .12s ease, border-color .12s ease}.ot-row:hover{background:rgba(255,255,255,.05)}`}</style>
        {/* RAIL — search + orders */}
        <aside style={{ background: "rgba(255,255,255,.015)", borderRight: "1px solid rgba(255,255,255,.08)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ padding: "22px 16px 12px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 19, fontWeight: 800, fontStyle: "italic", letterSpacing: "-0.6px" }}>marathon</span>
                <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 5, color: "#4A7FFF" }}>CLUB</span>
              </div>
              {onExit && <button onClick={onExit} className="ot-press" style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", color: "rgba(233,238,255,.6)", borderRadius: 9, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>← Exit</button>}
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.3px", marginBottom: 12 }}>Order Tracking</div>
            <div style={{ position: "relative" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", opacity: .4 }}><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></svg>
              <input value={orderId} onChange={e => setOrderId(e.target.value)} onKeyDown={e => e.key === "Enter" && doSearch()} placeholder="Order # or customer…"
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px 10px 34px", borderRadius: 11, fontSize: 13.5, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.12)", color: "#fff", outline: "none", fontFamily: FONT }} />
            </div>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "4px 10px 16px", display: "flex", flexDirection: "column", gap: 7 }}>
            {railList.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "rgba(233,238,255,.4)", fontSize: 13 }}>No matching orders.</div>}
            {railList.map(o => {
              const c = STATUS_CONFIG[o.status];
              const on = found && found.id === o.id && found.createdAt === o.createdAt;
              return (
                <button key={`${o.id}:${o.createdAt || ""}`} className="ot-row" onClick={() => pickOrder(o)}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, borderRadius: 12, cursor: "pointer", textAlign: "left", fontFamily: FONT,
                           background: on ? "rgba(74,127,255,.14)" : "transparent", border: on ? "1px solid rgba(74,127,255,.45)" : "1px solid transparent" }}>
                  <ProductPhoto productId={o.productId} url={o.productPhotoUrl} photo={o.productPhoto} size={40} radius={9} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>#{o.id} · {o.productName}</div>
                    <div style={{ fontSize: 11, color: "rgba(233,238,255,.45)", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.customerName || "—"}</div>
                  </div>
                  {c && <span style={{ flexShrink: 0, width: 8, height: 8, borderRadius: "50%", background: c.color, boxShadow: `0 0 6px ${c.color}` }} title={c.label} />}
                </button>
              );
            })}
          </div>
        </aside>

        {/* MAIN — detail or empty state */}
        <div style={{ minWidth: 0, overflow: "auto" }}>
          {!found && picks ? (
            <div style={{ padding: "36px 40px 60px", maxWidth: 640, margin: "0 auto" }}>{pickerList}</div>
          ) : found && cfg ? (
            <div style={{ padding: "36px 40px 60px", maxWidth: 880, margin: "0 auto" }}>
              {earlierMark}
              {/* HERO — compact, cohesive */}
              <div style={{ display: "flex", gap: 20, alignItems: "center", background: "linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.02))", border: "1px solid rgba(255,255,255,.1)", borderRadius: 22, padding: 20, boxShadow: "0 26px 60px -36px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.08)", marginBottom: 16 }}>
                <div style={{ width: 116, height: 116, borderRadius: 18, overflow: "hidden", border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.06)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 50, flexShrink: 0 }}>
                  {found.productPhotoUrl ? <PrimaryPhoto product={{ id: found.productId, photoUrl: found.productPhotoUrl }} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={e => { e.currentTarget.style.display = "none"; }} /> : (found.productPhoto || "👟")}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: "#9DBCFF", letterSpacing: ".02em", fontVariantNumeric: "tabular-nums" }}>#{found.id}</span>
                    <span style={{ background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`, borderRadius: 999, padding: "5px 13px", fontWeight: 800, fontSize: 12.5, display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: cfg.color, boxShadow: `0 0 7px ${cfg.color}` }} />
                      {cfg.label}
                    </span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", marginTop: 7, lineHeight: 1.2 }}>{found.productName}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 12 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: "#cfe0ff", background: "rgba(74,127,255,.14)", border: "1px solid rgba(74,127,255,.28)", borderRadius: 8, padding: "3px 10px" }}>Size <SizeTag item={found} size={found.size} /></span>
                    {found.qty > 1 && <span style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(233,238,255,.7)", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, padding: "3px 10px" }}>×{found.qty}</span>}
                    {shopLabel && <span style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(233,238,255,.7)", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, padding: "3px 10px" }}>{shopLabel}</span>}
                    {tags.map(t => <span key={t} style={{ fontSize: 11.5, fontWeight: 700, color: "#FBBF24", background: "rgba(251,191,36,.12)", border: "1px solid rgba(251,191,36,.3)", borderRadius: 8, padding: "3px 10px" }}>{t}</span>)}
                  </div>
                </div>
              </div>

              {/* Status message strip */}
              <div style={{ background: `linear-gradient(90deg, ${cfg.color}22, transparent)`, borderLeft: `3px solid ${cfg.color}`, borderRadius: 12, padding: "13px 16px", marginBottom: 16, fontSize: 13.5, color: "rgba(233,238,255,.85)", lineHeight: 1.5 }}>
                <b style={{ color: cfg.color }}>{cfg.label}{statusAt ? ` · ${relTime(statusAt)}` : ""}</b> — {STATUS_MSG[found.status] || ""}
              </div>

              {/* Two columns: timeline + details */}
              <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 16, alignItems: "start" }}>
                <div style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 18, padding: "20px 22px 8px", boxShadow: "0 18px 44px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.05)" }}>
                  <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 18 }}>Progress</div>
                  {steps.map((st, i) => {
                    const c = STEP_C[st.state];
                    const last = i === steps.length - 1;
                    return (
                      <div key={st.label} style={{ display: "flex", gap: 15 }}>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
                          <div style={{ width: 20, height: 20, borderRadius: "50%", background: c.dot, border: `2px solid ${c.ring === "transparent" ? "rgba(255,255,255,.14)" : c.ring}`, display: "flex", alignItems: "center", justifyContent: "center", animation: st.state === "current" ? "otPulse 1.8s infinite" : "none" }}>
                            {st.state === "done" && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#04120a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                            {st.state === "error" && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#1a0606" strokeWidth="4" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>}
                          </div>
                          {!last && <div style={{ width: 2, flex: 1, minHeight: 30, background: st.state === "done" ? "rgba(74,222,128,.35)" : "rgba(255,255,255,.08)", margin: "4px 0" }} />}
                        </div>
                        <div style={{ flex: 1, paddingBottom: last ? 12 : 18, marginTop: -1 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                            <div style={{ fontSize: 15, fontWeight: 700, color: c.text }}>{st.label}</div>
                            {st.time && <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{absTime(st.time)}</div>}
                          </div>
                          <div style={{ fontSize: 12.5, color: st.state === "pending" ? "rgba(233,238,255,.3)" : "rgba(233,238,255,.55)", marginTop: 3 }}>{st.sub}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 18, padding: "20px 20px 8px", boxShadow: "0 18px 44px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.05)" }}>
                  <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 6 }}>Details</div>
                  {detailRow("Customer", found.customerName)}
                  {detailRow("Phone", found.customerPhone)}
                  {detailRow("Ordered from", shopLabel)}
                  {subbed && detailRow("Sent instead", <span style={{ color: "#FBBF24" }}><SizeTag size={subbed} item={found} /></span>)}
                  {detailRow("Placed", absTime(found.createdAt))}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, textAlign: "center", padding: 40, color: "rgba(233,238,255,.4)" }}>
              <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="rgba(74,127,255,.55)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
              <div style={{ fontSize: 17, fontWeight: 700, color: "rgba(233,238,255,.7)" }}>{searched ? `No order #${orderId} found` : "Select an order to track"}</div>
              <div style={{ fontSize: 13, maxWidth: 340, lineHeight: 1.5 }}>{searched ? "Double-check the number on the slip, or pick one from the list." : "Search by order number or customer, or pick one from the list on the left."}</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#000", color: "#fff", fontFamily: FONT, maxWidth: isWide ? 1120 : 480, margin: "0 auto", padding: isWide ? "40px 40px 64px" : "34px 18px 48px", boxSizing: "border-box" }}>
      <style>{`@keyframes otPulse{0%,100%{box-shadow:0 0 0 0 rgba(74,127,255,.5)}50%{box-shadow:0 0 0 6px rgba(74,127,255,0)}}
        .ot-press{transition:transform .1s ease, filter .12s ease}.ot-press:active{transform:scale(.98)}.ot-press:hover{filter:brightness(1.08)}`}</style>

      {/* Brand header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 22 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 20, fontWeight: 800, fontStyle: "italic", letterSpacing: "-0.6px" }}>marathon</span>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 5, color: "#4A7FFF" }}>CLUB</span>
        </div>
        {onExit && <button onClick={onExit} className="ot-press" style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", color: "rgba(233,238,255,.6)", borderRadius: 9, padding: "7px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>← Back</button>}
      </div>

      <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.5px", marginBottom: 4 }}>Order Tracking</h1>
      <div style={{ fontSize: 13, color: "rgba(233,238,255,.5)", marginBottom: 22 }}>Enter your order number to see live status.</div>

      {/* Search */}
      {!found && (
        <div style={{ maxWidth: isWide ? 460 : "100%" }}>
          <input placeholder="000" value={orderId} onChange={e => setOrderId(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^([A-Z]{0,3})(.*)$/, (_m, p, rest) => p + rest.replace(/[^0-9]/g, "")))}
                 onKeyDown={e => e.key === "Enter" && doSearch()} maxLength={4}
                 // The digit keypad, as always — unless a store's own sequence is in
                 // use (an order key like "P007" is on the board), when the customer
                 // needs the letter too.
                 inputMode={heldOrders.some(o => /^[A-QS-Z]/.test(String(o?.id ?? ""))) ? "text" : "numeric"}
                 style={{ width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.12)", borderRadius: 16, padding: "18px", color: "#fff", fontSize: 34, fontWeight: 800, textAlign: "center", letterSpacing: "12px", outline: "none", marginBottom: 10, fontVariantNumeric: "tabular-nums" }} />
          <button onClick={() => doSearch()} className="ot-press"
                  style={{ width: "100%", background: "linear-gradient(180deg, #5A8BFF, #4A7FFF)", color: "#fff", border: "none", borderRadius: 13, padding: 15, fontSize: 14.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, boxShadow: "0 10px 24px -10px rgba(74,127,255,.8)" }}>
            Track order →
          </button>
        </div>
      )}

      {!found && pickerList}

      {searched && !found && !picks && checking && (
        <div role="status" style={{ marginTop: 16, color: "rgba(233,238,255,.6)", fontSize: 13.5 }}>Checking…</div>
      )}

      {searched && !found && !picks && !checking && (
        <div style={{ maxWidth: isWide ? 460 : "100%", marginTop: 16, color: "#F87171", background: "rgba(248,113,113,.1)", border: "1px solid rgba(248,113,113,.35)", borderRadius: 14, padding: "14px 16px", fontSize: 13.5, textAlign: "center" }}>
          No order <b>#{orderId}</b> found. Double-check the number on your slip.
        </div>
      )}

      {/* Result */}
      {found && cfg && earlierMark}
      {found && cfg && (
        <div style={{ display: isWide ? "grid" : "block", gridTemplateColumns: isWide ? "minmax(0, 460px) minmax(0, 1fr)" : undefined, gap: isWide ? 18 : 0, alignItems: "start" }}>
          {/* Hero card — photo, product, shop, status */}
          <div style={{ background: "linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.02))", border: "1px solid rgba(255,255,255,.1)", borderRadius: 20, padding: isWide ? 22 : 18, boxShadow: "0 20px 50px -24px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.08)", marginBottom: isWide ? 0 : 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase" }}>Order</div>
                <div style={{ fontSize: 30, fontWeight: 800, color: "#fff", lineHeight: 1, letterSpacing: ".02em", fontVariantNumeric: "tabular-nums" }}>#{found.id}</div>
              </div>
              <div style={{ background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`, borderRadius: 999, padding: "7px 15px", fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: cfg.color, boxShadow: `0 0 8px ${cfg.color}` }} />
                {cfg.label}
              </div>
            </div>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <ProductPhoto productId={found.productId} url={found.productPhotoUrl} photo={found.productPhoto} size={78} radius={14} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", lineHeight: 1.25 }}>{found.productName}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 7, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#cfe0ff", background: "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.25)", borderRadius: 7, padding: "2px 9px" }}>Size <SizeTag size={found.size} item={found} /></span>
                  {found.qty > 1 && <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(233,238,255,.6)", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 7, padding: "2px 9px" }}>×{found.qty}</span>}
                </div>
              </div>
            </div>
            {/* Meta row: shop + placed time + customer */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", marginTop: 16, paddingTop: 14, borderTop: "1px solid rgba(255,255,255,.07)" }}>
              {shopLabel && (
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", marginBottom: 3, display: "flex", alignItems: "center", gap: 5 }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l1-5h16l1 5M4 9v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9M3 9h18" /></svg>
                    Ordered from
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>{shopLabel}</div>
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", marginBottom: 3 }}>Placed</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>{relTime(found.createdAt) || "—"}</div>
              </div>
              {found.customerName && (
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", marginBottom: 3 }}>Customer</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{found.customerName}</div>
                </div>
              )}
            </div>
          </div>

          {/* Timeline */}
          <div style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 18, padding: "18px 18px 8px" }}>
            <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 14 }}>Progress</div>
            {steps.map((st, i) => {
              const c = STEP_C[st.state];
              const last = i === steps.length - 1;
              return (
                <div key={st.label} style={{ display: "flex", gap: 14, position: "relative" }}>
                  {/* dot + connector */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: "50%", background: c.dot, border: `2px solid ${c.ring === "transparent" ? "rgba(255,255,255,.14)" : c.ring}`, display: "flex", alignItems: "center", justifyContent: "center",
                                  animation: st.state === "current" ? "otPulse 1.8s infinite" : "none" }}>
                      {st.state === "done" && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#04120a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                      {st.state === "error" && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#1a0606" strokeWidth="4" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>}
                    </div>
                    {!last && <div style={{ width: 2, flex: 1, minHeight: 26, background: st.state === "done" ? "rgba(74,222,128,.35)" : "rgba(255,255,255,.08)", margin: "3px 0" }} />}
                  </div>
                  {/* label + time */}
                  <div style={{ flex: 1, paddingBottom: last ? 10 : 16, marginTop: -2 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: c.text }}>{st.label}</div>
                      {st.time && <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{absTime(st.time)}</div>}
                    </div>
                    <div style={{ fontSize: 12, color: st.state === "pending" ? "rgba(233,238,255,.3)" : "rgba(233,238,255,.55)", marginTop: 2 }}>{st.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search another */}
          <button onClick={reset} className="ot-press"
                  style={{ gridColumn: isWide ? "1 / -1" : undefined, width: isWide ? "auto" : "100%", justifySelf: isWide ? "start" : undefined, marginTop: 16, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.12)", color: "rgba(233,238,255,.75)", borderRadius: 13, padding: isWide ? "12px 22px" : 14, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
            ← Track another order
          </button>
        </div>
      )}

      {/* Recent orders (before searching) */}
      {!found && !searched && heldOrders.length > 0 && (
        <div style={{ marginTop: 26 }}>
          <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 10 }}>Recent orders</div>
          <div style={{ display: "grid", gridTemplateColumns: isWide ? "repeat(auto-fill, minmax(320px, 1fr))" : "1fr", gap: 10 }}>
            {heldOrders.slice(0, isWide ? 12 : 5).map(o => {
              const c = STATUS_CONFIG[o.status];
              return (
                <button key={`${o.id}:${o.createdAt || ""}`} onClick={() => pickOrder(o)} className="ot-press"
                        style={{ width: "100%", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 14, padding: 10, cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 11, fontFamily: FONT }}>
                  <ProductPhoto productId={o.productId} url={o.productPhotoUrl} photo={o.productPhoto} size={44} radius={10} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>#{o.id} · {o.productName}</div>
                    <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", marginTop: 2 }}>{o.customerName || "—"}{orderShopLabel(o) ? ` · ${orderShopLabel(o)}` : ""}</div>
                  </div>
                  {c && <span style={{ flexShrink: 0, background: c.bg, color: c.color, border: `1px solid ${c.border}`, borderRadius: 999, padding: "3px 10px", fontSize: 11, fontWeight: 700 }}>{c.label}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── TV DISPLAY VIEW ──────────────────────────────────────────────────────────
// Customer-centric layout for a 1920×1080 TV. The single thing a waiting
// customer cares about is "is my order ready to collect?" — so READY gets a
// hero card occupying ~60% of the screen with very large numbers, while the
// other three statuses share a 3-up row of compact cards below.
//
// Layout (top → bottom, all flex with min-height:0 plumbing so nothing
// overflows 100vh):
//   - Header (70px): Marathon wordmark + shoe icon, time + date
//   - Hero READY card (flex 1.6) with checkmark icon, "Ready to Collect"
//     title, total count, and a number area whose layout adapts to count:
//        0       → "No orders ready right now"
//        1 or 2  → giant centered numbers (~180px)
//        3–8     → 8-column 1-row grid (larger numbers)
//        9–36    → 12-column grid with rows depending on count
//        > 36    → paginated 36 at a time, calm fade between pages
//   - Three-up secondary row (flex 1): Incoming, Out of Stock, Coming
//     Tomorrow each in a small card with icon + title + total + 6-column
//     number grid (paginated at 18 per page).
//
// Pagination: each section rotates pages every TV_PAGE_ROTATE_MS with a
// TV_PAGE_FADE_MS opacity fade. Sections cycle independently from a shared
// pageTick.
//
// Side effects: only IN-STOCK READY orders past TV_EXPIRY_MS are auto-moved to
// COLLECTED (with restock log). OUT-OF-STOCK orders are NEVER auto-collected and
// write no restock (we only restock what we have) — they stay OOS as kept demand
// and are merely display-hidden from the customer screen past TV_EXPIRY_MS, like
// Coming Tomorrow rows past TV_COMING_TOMORROW_VISIBLE_MS (no RTDB mutation).
// Ref-Sets dedupe across multiple TV screens and prune entries on daily reset.
const TV_HERO_PAGE_SIZE             = 36;
const TV_SECONDARY_PAGE_SIZE        = 18;
const TV_PAGE_ROTATE_MS             = 120 * 1000;
const TV_PAGE_FADE_MS               = 250;
const TV_EXPIRY_MS                  = 8 * 60 * 1000;
const TV_EXPIRY_CHECK_MS            = 10 * 1000;
const TV_COMING_TOMORROW_VISIBLE_MS = 10 * 60 * 1000;
const TV_COLORS = {
  incoming:       "#6FA8FF",
  ready:          "#4ADE80",
  outOfStock:     "#F87171",
  comingTomorrow: "#FBBF24",
};
const TV_DAY_NAMES   = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const TV_MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function DisplayView({ orders }) {
  // 1s tick — keeps the clock fresh and re-evaluates derived filters
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Page-rotation tick — each paginated section computes its page from this
  const [pageTick, setPageTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPageTick(n => n + 1), TV_PAGE_ROTATE_MS);
    return () => clearInterval(t);
  }, []);

  // Customer-facing TV clock — server-anchored so a TV with a wrong clock can't
  // display the wrong date/time to the shop floor.
  const now     = new Date(serverNowMs());
  const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const dateStr = `${TV_DAY_NAMES[now.getDay()]} ${now.getDate()} ${TV_MONTH_NAMES[now.getMonth()]}`;

  // Background sweep. IN-STOCK READY past 8 min → auto-collect + restock (the real
  // "order done" event — mutates RTDB). OUT-OF-STOCK is EXCLUDED from auto-collect:
  // we only restock what we HAVE, so an OOS order gets no restock and is never
  // collected — it stays OOS (unfulfilled-demand data, already logged to insights_log
  // at mark-OOS time) and remains in the warehouse OOS tab. OOS + Coming Tomorrow are
  // only DISPLAY-hidden from the customer TV after their windows (no RTDB write).
  // Ref-Sets dedupe across multiple TV screens; stale entries pruned on daily reset.
  const expiredRef           = useRef(new Set());  // READY orders already auto-collected
  const hiddenOos            = useRef(new Set());  // OOS hidden from the TV (display-only)
  const hiddenComingTomorrow = useRef(new Set());
  useEffect(() => {
    const check = () => {
      const nowMs = serverNowMs();
      const liveIds = new Set(orders.map(o => o.id));
      // Prune refs of orders no longer present (daily counter reset, etc.)
      for (const id of expiredRef.current)           if (!liveIds.has(id)) expiredRef.current.delete(id);
      for (const id of hiddenOos.current)            if (!liveIds.has(id)) hiddenOos.current.delete(id);
      for (const id of hiddenComingTomorrow.current) if (!liveIds.has(id)) hiddenComingTomorrow.current.delete(id);

      orders.forEach(o => {
        // NOTE: DisplayView is LEGACY/unused — the DISPLAY role renders
        // <TvWithAutoCollect> (above), not this. Auto-collect was removed here too
        // so this dead path can never flip READY→COLLECTED if it's ever re-mounted.
        // Collection is confirmed only by a real POS sale; the timer is display-only.
        if (o.status === STATUS.READY && !expiredRef.current.has(o.id)) {
          const ts = o.readyAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            expiredRef.current.add(o.id);   // display-only marker; no RTDB write
          }
        }
        // OUT-OF-STOCK → display-only hide from the customer TV (NO RTDB write; the
        // order stays OOS as kept demand). Same expiry window as Ready.
        if (o.status === STATUS.OUT_OF_STOCK && !hiddenOos.current.has(o.id)) {
          const ts = o.outOfStockAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            hiddenOos.current.add(o.id);
          }
        }
        // Coming Tomorrow → display-only hide
        if (o.status === STATUS.COMING_TOMORROW && !hiddenComingTomorrow.current.has(o.id)) {
          const ts = o.comingTomorrowAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_COMING_TOMORROW_VISIBLE_MS) {
            hiddenComingTomorrow.current.add(o.id);
          }
        }
      });
    };
    check();
    const id = setInterval(check, TV_EXPIRY_CHECK_MS);
    return () => clearInterval(id);
  }, [orders]);

  const incoming       = orders.filter(o => o.status === STATUS.INCOMING);
  const ready          = orders.filter(o => o.status === STATUS.READY);
  const outOfStock     = orders.filter(o => o.status === STATUS.OUT_OF_STOCK && !hiddenOos.current.has(o.id));
  const comingTomorrow = orders.filter(o =>
    o.status === STATUS.COMING_TOMORROW && !hiddenComingTomorrow.current.has(o.id)
  );

  return (
    <div style={{
      height:"100vh", width:"100vw",
      background:"#0B0F1A", color:"#fff", fontFamily:FONT,
      padding:"24px", boxSizing:"border-box",
      display:"flex", flexDirection:"column", overflow:"hidden",
    }}>
      <style>{`@keyframes tvFade { from { opacity: 0 } to { opacity: 1 } }`}</style>

      {/* HEADER */}
      <div style={{ height:"70px", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <div style={{ display:"flex", alignItems:"center", gap:"14px" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 17h13a4 4 0 003-1.4l3-3.4a2 2 0 00-1.5-3.3l-5.4-.1a2 2 0 01-1.5-.7l-1.7-2A3 3 0 008.4 5H4a2 2 0 00-2 2v10z"/>
            <line x1="2" y1="14" x2="20" y2="14"/>
          </svg>
          <span style={{ fontSize:"40px", fontWeight:700, color:"#fff", lineHeight:1 }}>Marathon</span>
        </div>
        <div style={{ textAlign:"right" }}>
          <div style={{ fontSize:"44px", fontWeight:700, color:"#fff", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{timeStr}</div>
          <div style={{ fontSize:"18px", fontWeight:400, color:"#9CA3AF", marginTop:"6px" }}>{dateStr}</div>
        </div>
      </div>

      {/* HERO READY — ~60% of remaining height */}
      <div style={{ flex:"1.6 1 0", minHeight:0, marginTop:"16px" }}>
        <HeroReadyCard orders={ready} pageTick={pageTick} />
      </div>

      {/* SECONDARY ROW — three compact cards sharing ~40% */}
      <div style={{ flex:"1 1 0", minHeight:0, marginTop:"16px", display:"flex", gap:"16px" }}>
        <SecondaryCard label="Incoming"        color={TV_COLORS.incoming}       orders={incoming}       Icon={IconShoppingBag} pageTick={pageTick} />
        <SecondaryCard label="Out of Stock"    color={TV_COLORS.outOfStock}     orders={outOfStock}     Icon={IconX}           pageTick={pageTick} />
        <SecondaryCard label="Coming Tomorrow" color={TV_COLORS.comingTomorrow} orders={comingTomorrow} Icon={IconClock}       pageTick={pageTick} />
      </div>
    </div>
  );
}

// ─── HERO READY CARD ─────────────────────────────────────────────────────────
// The dominant focal point. Title row at top; below it, a number area that
// switches layout by count to keep digits as large as possible:
//   0       → "no orders ready" muted text
//   1 or 2  → giant centered numbers (~180px)
//   3–8     → 8-column 1-row grid (very large numbers)
//   9–36    → 12-column grid (rows scale with count)
//   > 36    → paginated 36 at a time
function HeroReadyCard({ orders, pageTick }) {
  const color    = TV_COLORS.ready;
  const total    = orders.length;
  const numPages = Math.max(1, Math.ceil(total / TV_HERO_PAGE_SIZE));
  const page     = numPages === 1 ? 0 : pageTick % numPages;
  const visible  = orders.slice(page * TV_HERO_PAGE_SIZE, (page + 1) * TV_HERO_PAGE_SIZE);
  const count    = visible.length;
  // For 3–8 use a tighter 8-col grid so each number stays huge.
  const cols     = count <= 8 ? Math.min(8, count) : 12;

  const gridRef = useRef(null);
  const [cellFontSize, setCellFontSize] = useState(60);
  useEffect(() => {
    if (count <= 2) return;
    const el = gridRef.current;
    if (!el) return;
    const compute = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const gap  = 16;
      const rows = Math.max(1, Math.ceil(count / cols));
      const cellW = (w - (cols - 1) * gap) / cols;
      const cellH = rows === 1 ? h : (h - (rows - 1) * gap) / rows;
      const size  = Math.max(20, Math.min(220, Math.round(Math.min(cellW * 0.5, cellH * 0.85))));
      setCellFontSize(size);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [count, cols]);

  return (
    <div style={{
      width:"100%", height:"100%",
      background:"#141A2A", borderRadius:"24px",
      padding:"32px 40px", boxSizing:"border-box",
      display:"flex", flexDirection:"column", overflow:"hidden",
      position:"relative",
    }}>
      {/* Title bar */}
      <div style={{ flexShrink:0, display:"flex", alignItems:"center", gap:"16px", marginBottom:"16px" }}>
        <div style={{ color, display:"flex" }}>
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <div style={{ fontSize:"34px", fontWeight:700, color, lineHeight:1 }}>Ready to Collect</div>
        <div style={{ marginLeft:"auto", display:"flex", alignItems:"baseline", gap:"10px" }}>
          <div style={{ fontSize:"14px", color:"#9CA3AF", textTransform:"uppercase", letterSpacing:"0.1em", fontWeight:600 }}>Total</div>
          <div style={{ fontSize:"44px", fontWeight:800, color, lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{total}</div>
        </div>
        {numPages > 1 && (
          <div style={{ fontSize:"14px", color:"rgba(255,255,255,.4)", fontVariantNumeric:"tabular-nums", marginLeft:"12px" }}>
            {page + 1}/{numPages}
          </div>
        )}
      </div>

      {/* Number area */}
      <div style={{ flex:"1 1 0", minHeight:0 }}>
        {count === 0 ? (
          <div style={{
            height:"100%", display:"flex", alignItems:"center", justifyContent:"center",
            color:"rgba(255,255,255,.22)", fontSize:"28px", fontWeight:400,
          }}>
            No orders ready right now
          </div>
        ) : count <= 2 ? (
          <div key={page} style={{
            height:"100%", display:"flex", alignItems:"center", justifyContent:"center", gap:"80px",
            animation:`tvFade ${TV_PAGE_FADE_MS}ms ease`,
          }}>
            {visible.map(o => (
              <div key={o.id} style={{
                fontSize:"180px", fontWeight:800, color, lineHeight:1,
                fontVariantNumeric:"tabular-nums",
              }}>{o.id}</div>
            ))}
          </div>
        ) : (
          <div key={page} ref={gridRef} style={{
            width:"100%", height:"100%",
            display:"grid",
            gridTemplateColumns:`repeat(${cols}, minmax(0, 1fr))`,
            gridAutoRows:"minmax(0, 1fr)",
            gap:"16px", overflow:"hidden",
            animation:`tvFade ${TV_PAGE_FADE_MS}ms ease`,
          }}>
            {visible.map(o => (
              <div key={o.id} style={{
                minWidth:0, minHeight:0,
                display:"flex", alignItems:"center", justifyContent:"center",
                fontSize:`${cellFontSize}px`, fontWeight:800, color, lineHeight:1,
                fontVariantNumeric:"tabular-nums", overflow:"hidden",
              }}>{o.id}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── SECONDARY STATUS CARD ───────────────────────────────────────────────────
// Compact card for Incoming / Out of Stock / Coming Tomorrow. Title bar with
// icon + label + total, then a 6-column number grid below. Pages at 18.
function SecondaryCard({ label, color, orders, Icon, pageTick }) {
  const total    = orders.length;
  const numPages = Math.max(1, Math.ceil(total / TV_SECONDARY_PAGE_SIZE));
  const page     = numPages === 1 ? 0 : pageTick % numPages;
  const visible  = orders.slice(page * TV_SECONDARY_PAGE_SIZE, (page + 1) * TV_SECONDARY_PAGE_SIZE);
  const count    = visible.length;

  const gridRef = useRef(null);
  const [cellFontSize, setCellFontSize] = useState(28);
  useEffect(() => {
    if (count === 0) return;
    const el = gridRef.current;
    if (!el) return;
    const compute = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const cols = 6, gap = 10;
      const rows = Math.max(1, Math.ceil(count / cols));
      const cellW = (w - (cols - 1) * gap) / cols;
      const cellH = rows === 1 ? h : (h - (rows - 1) * gap) / rows;
      const size  = Math.max(14, Math.min(96, Math.round(Math.min(cellW * 0.45, cellH * 0.8))));
      setCellFontSize(size);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [count]);

  return (
    <div style={{
      flex:"1 1 0", minWidth:0,
      background:"#141A2A", borderRadius:"24px",
      padding:"22px 26px", boxSizing:"border-box",
      display:"flex", flexDirection:"column", overflow:"hidden",
      position:"relative",
    }}>
      {/* Title row */}
      <div style={{ flexShrink:0, display:"flex", alignItems:"center", gap:"12px", marginBottom:"14px" }}>
        <div style={{ color, display:"flex" }}>
          <Icon size={28} strokeWidth={2.6} />
        </div>
        <div style={{ fontSize:"22px", fontWeight:600, color, lineHeight:1 }}>{label}</div>
        <div style={{ marginLeft:"auto", fontSize:"32px", fontWeight:800, color, lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{total}</div>
      </div>

      {/* Number grid */}
      <div style={{ flex:"1 1 0", minHeight:0 }}>
        {count === 0 ? (
          <div style={{
            height:"100%", display:"flex", alignItems:"center", justifyContent:"center",
            color:"rgba(255,255,255,.2)", fontSize:"15px", fontWeight:400, fontStyle:"italic",
          }}>
            none
          </div>
        ) : (
          <div key={page} ref={gridRef} style={{
            width:"100%", height:"100%",
            display:"grid",
            gridTemplateColumns:"repeat(6, minmax(0, 1fr))",
            gridAutoRows:"minmax(0, 1fr)",
            gap:"10px", overflow:"hidden",
            animation:`tvFade ${TV_PAGE_FADE_MS}ms ease`,
          }}>
            {visible.map(o => (
              <div key={o.id} style={{
                minWidth:0, minHeight:0,
                display:"flex", alignItems:"center", justifyContent:"center",
                fontSize:`${cellFontSize}px`, fontWeight:700, color, lineHeight:1,
                fontVariantNumeric:"tabular-nums", overflow:"hidden",
              }}>{o.id}</div>
            ))}
          </div>
        )}
      </div>

      {/* Page indicator */}
      {numPages > 1 && (
        <div style={{
          position:"absolute", bottom:"10px", right:"18px",
          fontSize:"11px", color:"rgba(255,255,255,.3)",
          fontVariantNumeric:"tabular-nums", letterSpacing:"0.04em",
        }}>
          {page + 1}/{numPages}
        </div>
      )}
    </div>
  );
}

// ── TV display icons. Configurable size + strokeWidth; inherit accent via
//    currentColor on the parent. Used by both the hero (inline 40px check)
//    and the secondary cards (28px stroke 2.6) ──────────────────────────────
function IconShoppingBag({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/>
    <line x1="3" y1="6" x2="21" y2="6"/>
    <path d="M16 10a4 4 0 01-8 0"/>
  </svg>;
}
function IconCheck({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>;
}
function IconX({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/>
    <line x1="6" y1="6" x2="18" y2="18"/>
  </svg>;
}
function IconClock({ size = 28, strokeWidth = 2.6 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/>
    <polyline points="12 6 12 12 16 14"/>
  </svg>;
}

// ─── SOURCE VIEW + COMPONENTS ────────────────────────────────────────────────
//
// HUB-SCOPED SOURCE FLOW
// ----------------------
// SourceView owns the active hub (hub1/hub2). It pre-filters orders by hub
// before computing rawCounts, so each tab component renders only its hub's
// items and never sees the other hub's data. React keys include the hub
// prefix to keep DOM nodes from colliding even when SourceView re-renders
// at a moment React reconciles tabs in the wrong order.
//
// "Available" and "Out of Stock" responses live at:
//   restock_requests/{date}/{productKey}/{size} = { response, respondedOn }
// productKey is the sourceGroupKey (utils/insights): the PRODUCT ID, with the
// sanitized name only for pid-less legacy rows — identically-named twin
// products no longer share one cell. Cells written before the pid-key cutover
// used the name key, so every response/progress read below checks the new key
// FIRST and falls back to the group's nameKey; the fallback goes quiet on its
// own once the HISTORY_RETENTION_DAYS window is past-cutover only.
// Today's active list filters responded cells OUT. The Completed toggle reveals
// them with green/red indicators and an Undo button (clearSourceResponse).

// Inline pill toggle used by Today / On Hold to reveal completed items.
function CompletedTogglePill({ on, count, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        display:"flex", alignItems:"center", gap:6,
        padding:"7px 11px",
        borderRadius:999,
        border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
        background: on ? "rgba(60,110,255,.12)" : "rgba(255,255,255,.03)",
        color: on ? BLUE_L : "rgba(255,255,255,.55)",
        fontWeight:600, fontSize:12, cursor:"pointer",
        marginBottom:12,
      }}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {on
          ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></>
          : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>}
      </svg>
      {on ? "Hide" : "Show"} Completed ({count})
    </button>
  );
}

// ─── SOURCE: TRANSFER & FULFIL ───────────────────────────────────────────────
// The fulfil mechanics (supply chips, counted transfer_out with allowNegative,
// uncounted received, movement-id idempotency with the twin-safe legacy dedupe)
// moved to components/stock/RefillQueue.jsx — every request row, whatever
// raised it, fulfils through the ONE shared panel there (owner spec
// 2026-08-08: one list, one design).
const SOURCE_TRANSFER_ROLES   = ["store", "warehouse", "admin"];
// Catalog collisions already warned about this session. Module-level, matching
// _warnedNameCollisions in utils/insights.js: the identity index rebuilds on
// every /products snapshot, and the live catalog holds 177 duplicate-name
// groups — re-printing all of them per rebuild would bury every other console
// signal, including the per-fulfil legacy-movement warning below.
const _warnedCatalogCollisions = new Set();
/*@lifted core30: getSAPastDateString (engine/core.jsx)*/

const HISTORY_RETENTION_DAYS = 5;

// ─── CLOTHING-SOLD REFILL TAB ─────────────────────────────────────────────────
// One card per (store, product) with a per-size qty breakdown — NOT one per
// (sale,size) cell (which fragmented a popular item into dozens of ×1 cards). The
// data is /stock_movements-native; the action is a single "Refilled" confirm.

// Canonical section order — Clothing subcategories first (catalogue order), then
// any others (e.g. mis-tagged accessories) alphabetically after.
const CLOTHING_SECTION_ORDER = CATEGORY_TREE.Clothing || [];

// Buckets refill cards under collapsible category/subcategory headers (T-Shirts,
// Jackets, Tracksuits…) so the crew scans by section. Same collapsible furniture
// as DayCollapsible; open state persists in sessionStorage. Defaults all open.
// Flat, type-ordered worklist: products are grouped by clothing type (T-Shirts,
// Hoodies, …) in CLOTHING_SECTION_ORDER and listed one after another under a
// lightweight, ALWAYS-VISIBLE header — no collapsing. Same-type products follow
// each other so the refill crew reads straight down the rail.
function ClothingSoldSections({ items, sectionOf, renderItem, emptyMessage }) {
  const buckets = new Map();
  (items || []).forEach(item => {
    const label = sectionOf(item);
    if (!buckets.has(label)) buckets.set(label, []);
    buckets.get(label).push(item);
  });

  const orderIdx = (label) => {
    const i = CLOTHING_SECTION_ORDER.indexOf(label);
    return i >= 0 ? i : CLOTHING_SECTION_ORDER.length + 1;
  };
  const sections = Array.from(buckets.entries())
    .sort((a, b) => orderIdx(a[0]) - orderIdx(b[0]) || a[0].localeCompare(b[0]));

  if (!sections.length) {
    return <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem", fontSize:"0.95rem" }}><EmptyListText>{emptyMessage || "Nothing to show."}</EmptyListText></div>;
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:20 }}>
      {sections.map(([label, list]) => {
        const units = list.reduce((n, g) => n + (g.total || 0), 0);
        return (
          <div key={label}>
            {/* Non-collapsible type header — a labelled divider, always open. */}
            <div style={{ display:"flex", alignItems:"center", gap:8, margin:"0 2px 10px" }}>
              <div style={{ fontSize:11, fontWeight:800, color:"#4A7FFF", letterSpacing:"1px", textTransform:"uppercase" }}>{label}</div>
              <div style={{ background:"rgba(60,110,255,.12)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.3)", borderRadius:999, padding:"1px 8px", fontSize:10, fontWeight:700 }}>
                {list.length}{units !== list.length ? ` · ${units}u` : ""}
              </div>
              <div style={{ height:1, flex:1, background:"rgba(60,110,255,.12)" }} />
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {list.map((item, i) => <div key={item.key || i}>{renderItem(item)}</div>)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Product refill card. Pending → big "Refilled" button; done → Refilled tag + Undo.
// `group` is a clothingSoldGroups() row: { productName, photo, sizes:[{size,qty}],
// total, store, ts, ... }. `showStore` adds the store label (used in Backlog,
// where stores are merged; redundant in a single-store daily tab).
// Which SA-day(s) a daily-tab card covers. A card sums a (store, product) across
// the today+yesterday window, so it can span both days — label the actual span
// ("Today", "Yesterday", or "Yesterday → Today") instead of an ambiguous "20h ago".
// `fresh` (has a sale today) drives the accent so leftover-only cards read amber.
function clothingSoldDayLabel(group) {
  const today = getSAPastDateString(0);
  const yest  = getSAPastDateString(1);
  const name  = (d) => (d === today ? "Today" : d === yest ? "Yesterday" : d);
  const late  = saDateOf(group.ts);
  const early = saDateOf(group.earliestTs || group.ts);
  const label = early === late ? name(late) : `${name(early)} → ${name(late)}`;
  return { label, fresh: late === today };
}

// The inline refill sheet: the SOURCE is the tab-wide picked hub (fromLoc). For
// each outstanding size, set the qty to move (default = min(outstanding, available
// at the hub), capped at available so nothing goes negative), confirm → one tagged
// hub→store transfer per size via applyMovement. A per-size "Out" flags a size the
// hub is short on (it stays outstanding). The card updates itself from the ledger.
function ClothingRefillSheet({ group, fromLoc, fromLabel, availAt, storeQtyAt, actorRole, onMarkOut, onRefilled, onClose }) {
  const outSizes = group.sizes.filter(s => s.outstanding > 0);
  const [qtys, setQtys] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  // Seed per-size defaults from the picked hub's availability.
  useEffect(() => {
    const next = {};
    outSizes.forEach(s => { next[s.size] = Math.min(s.outstanding, availAt(s.size)); });
    setQtys(next);
    setMsg(null);
  }, [fromLoc]); // eslint-disable-line react-hooks/exhaustive-deps

  const setQ = (size, v, max) => setQtys(q => ({ ...q, [size]: Math.max(0, Math.min(max, Math.floor(Number(v) || 0))) }));
  const movingTotal = outSizes.reduce((n, s) => n + (qtys[s.size] || 0), 0);

  const confirm = async () => {
    if (busy || !fromLoc) return;
    setBusy(true); setMsg(null);
    let ok = 0; const fails = []; const moved = [];
    for (const s of outSizes) {
      const qty = qtys[s.size] || 0;
      if (qty <= 0) continue;
      const before = storeQtyAt(s.size);  // store qty pre-move → expected qty after
      const res = await fireClothingRefill({ store: group.store, productId: group.productId, size: s.size, qty, from: fromLoc, actorRole });
      if (res && res.ok) {
        ok++; moved.push({ size: s.size, qty, expect: before + qty });
        // Zero a moved size immediately: fireClothingRefill isn't idempotent, so if
        // the sheet stays open on a partial failure, a second Confirm must only send
        // the legs that still haven't moved — never re-send this one.
        setQtys(prev => ({ ...prev, [s.size]: 0 }));
      }
      else fails.push(`${s.size}: ${res && res.reason === "insufficient_stock" ? `only ${res.available} at source` : (res && res.reason) || "failed"}`);
    }
    setBusy(false);
    if (ok > 0 && onRefilled) onRefilled({ store: group.store, productId: group.productId, productName: group.productName, from: fromLoc, lines: moved });
    if (!fails.length && ok > 0) onClose();       // live ledger recomputes the card
    else if (!ok && !fails.length) setMsg("Enter a quantity for at least one size.");
    else setMsg(`${ok} moved · ${fails.length} failed — ${fails.join("; ")}`);
  };

  return (
    <div style={{ marginTop:10, background:"rgba(60,110,255,.05)", border:"1px solid rgba(60,110,255,.25)", borderRadius:12, padding:12 }}>
      <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.4)", letterSpacing:".6px", marginBottom:8 }}>PULL FROM <span style={{ color:BLUE_L }}>{fromLabel}</span></div>
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {outSizes.map(s => {
          const avail = availAt(s.size);
          const q = qtys[s.size] || 0;
          return (
            <div key={s.size} style={{ display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ minWidth:56 }}><span style={{ fontSize:13, fontWeight:700, color:"#fff" }}>Size <SizeTag size={s.size} item={group} /></span></div>
              <div style={{ fontSize:11, color: avail > 0 ? "rgba(255,255,255,.45)" : "#F5A623", flex:1 }}>
                need {s.outstanding}{s.refilled > 0 ? ` · ${s.refilled} done` : ""} · {avail} at {fromLabel}
              </div>
              {avail > 0 ? (
                <div style={{ display:"flex", alignItems:"center", gap:0, border:"1px solid rgba(60,110,255,.3)", borderRadius:8, overflow:"hidden" }}>
                  <button onClick={() => setQ(s.size, q - 1, avail)} disabled={q <= 0} style={{ width:28, height:30, border:"none", background:"rgba(255,255,255,.04)", color:"#fff", cursor: q<=0?"default":"pointer", fontSize:16 }}>−</button>
                  <input value={q} onChange={e => setQ(s.size, e.target.value, avail)} inputMode="numeric"
                         style={{ width:34, height:30, textAlign:"center", border:"none", background:"rgba(0,0,0,.3)", color: q>avail?"#F87171":"#fff", fontSize:13, fontWeight:700, outline:"none" }} />
                  <button onClick={() => setQ(s.size, q + 1, avail)} disabled={q >= avail} style={{ width:28, height:30, border:"none", background:"rgba(255,255,255,.04)", color:"#fff", cursor: q>=avail?"default":"pointer", fontSize:16 }}>+</button>
                </div>
              ) : (
                <button onClick={() => onMarkOut(group.store, group.productId, s.size)}
                        title={`${fromLabel} has none — flag this size out at ${fromLabel}`}
                        style={{ padding:"6px 11px", borderRadius:8, border:"1px solid rgba(245,166,35,.45)", background:"rgba(245,166,35,.1)", color:"#F5A623", fontWeight:700, fontSize:11, cursor:"pointer" }}>
                  Out here
                </button>
              )}
            </div>
          );
        })}
      </div>
      {msg && <div style={{ marginTop:10, fontSize:11, color:"#F59E0B", fontWeight:600 }}>{msg}</div>}
      <div style={{ display:"flex", gap:8, marginTop:12 }}>
        <button onClick={onClose} style={{ padding:"9px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:12, cursor:"pointer" }}>Cancel</button>
        <button onClick={confirm} disabled={busy || movingTotal <= 0}
                style={{ flex:1, padding:"9px 12px", borderRadius:10, border:"1px solid rgba(74,222,128,.5)", background: movingTotal>0?"rgba(74,222,128,.15)":"rgba(255,255,255,.03)", color: movingTotal>0?"#4ADE80":"rgba(255,255,255,.35)", fontWeight:700, fontSize:13, cursor: (busy||movingTotal<=0)?"default":"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          {busy ? "Transferring…" : `Transfer ${movingTotal} → ${SHOP_LABELS[group.store] || group.store}`}
        </button>
      </div>
    </div>
  );
}

// Product refill card. Shows per-size OUTSTANDING (sold − refilled) and a Refill
// button that opens the transfer sheet, sourced from the tab-wide picked hub.
// Sizes the hub is short on can be flagged "Out at <hub>" (stays outstanding).
// Done (every size fully refilled) shows a cleared state. `canTransfer` gates the
// transfer UI on a stock-capable role; `refillFrom` must be picked to transfer.
function ClothingSoldCard({ group, showStore, onViewPhoto, allCells, registry, actorRole, canTransfer, refillFrom, onMarkOut, onClearOut, onRefilled }) {
  const [openSheet, setOpenSheet] = useState(false);
  const done = group.done;
  const accent = done ? "rgba(74,222,128,.5)" : "rgba(60,110,255,.6)";
  const hasPhotos = onViewPhoto && Array.isArray(group.photos) && group.photos.length > 0;
  // Availability of THIS product at the tab-wide picked hub, per size.
  const hubCells = (refillFrom && allCells && allCells[refillFrom] && allCells[refillFrom][group.productId]) || {};
  const availAt = (size) => Number(hubCells[size] && hubCells[size].qty) || 0;
  // Current on-hand at the STORE — the baseline for the 60s undo's intact-check.
  const storeCells = (allCells && allCells[group.store] && allCells[group.store][group.productId]) || {};
  const storeQtyAt = (size) => Number(storeCells[size] && storeCells[size].qty) || 0;
  const hubLabel = refillFrom ? labelFor(refillFrom, registry) : null;

  return (
    <div style={{
      background:CARD, border:`1px solid ${accent}`,
      borderLeft: done ? `3px solid ${accent}` : `1px solid ${accent}`,
      borderRadius:14, padding:14,
      opacity: done ? 0.9 : 1,
      boxShadow: done ? "none" : "0 0 10px rgba(60,110,255,.15)",
    }}>
      <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:10 }}>
        <div onClick={hasPhotos ? () => onViewPhoto(group.photos) : undefined}
             title={hasPhotos ? "Tap to enlarge" : undefined}
             style={{ position:"relative", flexShrink:0, cursor: hasPhotos ? "zoom-in" : "default", borderRadius:10 }}>
          <ProductPhoto productId={group.productId} url={group.photoUrl} photo={group.photo} size={48} radius={10}/>
          {hasPhotos && (
            <div style={{ position:"absolute", right:-3, bottom:-3, width:16, height:16, borderRadius:"50%", background:"rgba(4,5,10,.95)", border:"1px solid rgba(60,110,255,.5)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#6A9FFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/></svg>
            </div>
          )}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>{group.productName}</div>
          <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:3, color:"rgba(255,255,255,.45)", fontSize:11 }}>
            {showStore && <><span style={{ color:BLUE_L, fontWeight:600 }}>{SHOP_LABELS[group.store] || group.store}</span><span style={{ opacity:.4 }}>·</span></>}
            {showStore ? (
              <span>{relativeTimeFromIso(group.ts)}</span>
            ) : (() => {
              // Daily tabs merge today+yesterday — mark the day(s) explicitly.
              const { label, fresh } = clothingSoldDayLabel(group);
              return (
                <span style={{
                  display:"inline-flex", alignItems:"center", padding:"1px 8px", borderRadius:999,
                  fontSize:10, fontWeight:700, letterSpacing:".3px", textTransform:"uppercase",
                  color: fresh ? "#4A7FFF" : "#F5A623",
                  background: fresh ? "rgba(60,110,255,.12)" : "rgba(245,166,35,.1)",
                  border: `1px solid ${fresh ? "rgba(60,110,255,.4)" : "rgba(245,166,35,.4)"}`,
                }}>{label}</span>
              );
            })()}
          </div>
        </div>
        <div style={{ textAlign:"center", flexShrink:0 }}>
          <div style={{ fontWeight:800, fontSize:22, color: done ? "#4ADE80" : "#4A7FFF", lineHeight:1 }}>{done ? "✓" : group.total}</div>
          <div style={{ fontSize:9, color:"rgba(255,255,255,.4)", fontWeight:700, letterSpacing:".5px" }}>{done ? "DONE" : "TO REFILL"}</div>
        </div>
      </div>

      {/* Per-size rows: outstanding, refill progress, out-flag. */}
      <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: done ? 0 : 10 }}>
        {group.sizes.map(s => {
          const zero = s.outstanding === 0;
          const border = s.outHub ? "rgba(245,166,35,.4)" : zero ? "rgba(74,222,128,.4)" : "rgba(60,110,255,.25)";
          const bg = s.outHub ? "rgba(245,166,35,.08)" : zero ? "rgba(74,222,128,.08)" : "rgba(60,110,255,.1)";
          return (
            <div key={s.size} title={`sold ${s.sold} · refilled ${s.refilled}${s.outHub ? ` · out at ${labelFor(s.outHub, registry)}` : ""}${refillFrom ? ` · ${availAt(s.size)} at ${hubLabel}` : ""}`}
                 style={{ display:"inline-flex", alignItems:"center", gap:5, background:bg, border:`1px solid ${border}`, borderRadius:8, padding:"4px 8px", opacity: zero ? 0.75 : 1 }}>
              <span style={{ fontSize:12, fontWeight:700, color:"#fff" }}><SizeTag size={s.size} item={group} /></span>
              {zero
                ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                : <span style={{ fontSize:11, color:BLUE_L, fontWeight:700 }}>×{s.outstanding}{s.refilled > 0 ? <span style={{ color:"rgba(255,255,255,.35)" }}> /{s.sold}</span> : null}</span>}
              {s.outHub && !zero && <span style={{ fontSize:9, color:"#F5A623", fontWeight:800, letterSpacing:".3px" }}>OUT</span>}
            </div>
          );
        })}
      </div>

      {!done && !openSheet && (
        <div style={{ display:"flex", gap:8 }}>
          {!canTransfer ? (
            <div style={{ flex:1, padding:"10px 12px", borderRadius:10, border:"1px dashed rgba(255,255,255,.15)", color:"rgba(255,255,255,.4)", fontSize:11.5, textAlign:"center" }}>
              Refill needs stock permission — ask an admin for a stock role.
            </div>
          ) : !refillFrom ? (
            <div style={{ flex:1, padding:"10px 12px", borderRadius:10, border:"1px dashed rgba(245,166,35,.35)", color:"#F5A623", fontSize:11.5, textAlign:"center" }}>
              Pick a “Refill from” hub above to transfer.
            </div>
          ) : (
            <button onClick={() => setOpenSheet(true)}
                    style={{ flex:1, padding:"11px 12px", borderRadius:10, border:"1px solid rgba(74,222,128,.5)", background:"rgba(74,222,128,.12)", color:"#4ADE80", cursor:"pointer", fontWeight:700, fontSize:13, display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
              Refill from {hubLabel}
            </button>
          )}
        </div>
      )}

      {!done && openSheet && (
        <ClothingRefillSheet group={group} fromLoc={refillFrom} fromLabel={hubLabel} availAt={availAt} storeQtyAt={storeQtyAt}
          actorRole={actorRole} onMarkOut={onMarkOut} onRefilled={onRefilled} onClose={() => setOpenSheet(false)} />
      )}

      {/* Out-flagged sizes — a tag naming the hub, tap to clear (pending or done). */}
      {group.sizes.some(s => s.outHub) && (
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:10, alignItems:"center" }}>
          <span style={{ fontSize:10, color:"#F5A623", fontWeight:800, letterSpacing:".4px" }}>OUT:</span>
          {group.sizes.filter(s => s.outHub).map(s => (
            <button key={s.size} onClick={() => onClearOut(group.store, group.productId, s.size)}
                    title={`Out at ${labelFor(s.outHub, registry)} — tap to clear`}
                    style={{ display:"inline-flex", alignItems:"center", gap:4, padding:"3px 8px", borderRadius:999, border:"1px solid rgba(245,166,35,.4)", background:"rgba(245,166,35,.08)", color:"#F5A623", fontSize:10.5, fontWeight:700, cursor:"pointer" }}>
              <SizeTag size={s.size} item={group} /> @{labelFor(s.outHub, registry)} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// One scope's worklist (a store's daily list, or the merged Backlog). Groups are
// split pending/done by ledger-derived outstanding (group.done); pending are laid
// out flat, type-ordered (ClothingSoldSections); done sit under a Show-Completed toggle.
function ClothingSoldScopePanel({ events, isBacklog, onViewPhoto, allCells, registry, actorRole, canTransfer, refillFrom, onMarkOut, onClearOut, onRefilled }) {
  const [showCompleted, setShowCompleted] = useState(false);

  // With a "Refill from" hub picked, the PENDING list is filtered to only what that
  // hub can actually fill: qty > 0 of at least one still-outstanding size. Partial
  // counts (needs M×2, hub has M×1 → shown; they send 1, the rest stays). A card the
  // hub has zero of every outstanding size is hidden — it reappears under a hub that
  // holds it. No hub picked → show the full pending list.
  const { pending, completed, hiddenByHub } = useMemo(() => {
    const pend = [], completed = [];
    events.forEach(g => (g.done ? completed : pend).push(g));
    const canFill = (g) => {
      if (!refillFrom) return true;
      // The section wall: a hub in the other section cannot fill this store.
      // (The writer refuses the move; the card is not offered it either.)
      if (!wallAllows(currentNetwork(), refillFrom, g.store)) return false;
      const cells = (allCells && allCells[refillFrom] && allCells[refillFrom][g.productId]) || {};
      return g.sizes.some(s => s.outstanding > 0 && (Number(cells[s.size] && cells[s.size].qty) || 0) > 0);
    };
    const pending = pend.filter(canFill);
    const hiddenByHub = refillFrom ? pend.length - pending.length : 0;
    pending.sort((a, b) => (b.ts || "").localeCompare(a.ts || ""));
    completed.sort((a, b) => (b.ts || "").localeCompare(a.ts || ""));
    return { pending, completed, hiddenByHub };
  }, [events, refillFrom, allCells]);
  const cardProps = { showStore: isBacklog, onViewPhoto, allCells, registry, actorRole, canTransfer, refillFrom, onMarkOut, onClearOut, onRefilled };

  if (!pending.length && !completed.length) return (
    <div style={{ textAlign:"center", color:"#444", padding:"4rem 1rem" }}>
      <ProductIcon size={32} opacity={0.5}/>
      <div style={{ fontSize:"1rem", marginTop:"0.75rem" }}>
        {hiddenByHub > 0
          ? `${labelFor(refillFrom, registry)} can't fill anything here — ${hiddenByHub} item${hiddenByHub !== 1 ? "s" : ""} need a different hub.`
          : isBacklog ? "No older clothing sales pending." : "No clothing sold here today or yesterday."}
      </div>
      <div style={{ fontSize:"0.85rem", color:"#333", marginTop:"0.5rem" }}>
        {hiddenByHub > 0 ? "Switch the “Refill from” hub above." : "Clothing sold at the till appears here for restocking."}
      </div>
    </div>
  );

  const pendingUnits = pending.reduce((n, g) => n + g.total, 0);

  return (
    <div>
      {/* Summary headline — pending units across pending products */}
      <div style={{ background:"rgba(4,5,10,1)", border:"1px solid rgba(60,110,255,.6)", borderRadius:14, padding:"14px 16px", marginBottom:14, display:"flex", alignItems:"center", gap:14, boxShadow:"0 0 16px rgba(60,110,255,.2)" }}>
        <div style={{ fontWeight:800, fontSize:36, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1px" }}>{pendingUnits}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Units to refill</div>
          <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:3, lineHeight:1.4 }}>
            {pending.length} product{pending.length !== 1 ? "s" : ""} {refillFrom ? `fillable from ${labelFor(refillFrom, registry)}` : "pending"}{completed.length ? ` · ${completed.length} refilled` : ""}{hiddenByHub > 0 ? ` · ${hiddenByHub} on other hubs` : ""}
          </div>
        </div>
      </div>

      {completed.length > 0 && (
        <CompletedTogglePill on={showCompleted} count={completed.length} onClick={() => setShowCompleted(v => !v)} />
      )}

      {pending.length === 0 && completed.length > 0 && !showCompleted && (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(74,222,128,.4)", borderRadius:16, padding:"22px 18px", textAlign:"center", boxShadow:"0 10px 30px -18px rgba(0,0,0,.55)" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 6px rgba(74,222,128,.35))" }}>
            <circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/>
          </svg>
          <div style={{ color:"#fff", fontSize:14, fontWeight:700, marginTop:10 }}>All caught up</div>
          <div style={{ color:"rgba(255,255,255,.55)", fontSize:12, marginTop:4 }}>{completed.length} product{completed.length !== 1 ? "s" : ""} refilled.</div>
          <button onClick={() => setShowCompleted(true)}
                  style={{ marginTop:14, padding:"8px 16px", borderRadius:10, border:"1px solid rgba(60,110,255,.5)", background:"rgba(60,110,255,.12)", color:BLUE_L, fontWeight:600, fontSize:12, cursor:"pointer" }}>
            Show Refilled
          </button>
        </div>
      )}

      {/* Active list — flat, type-ordered (T-Shirts, Hoodies, …), no collapsing. */}
      <ClothingSoldSections
        items={pending}
        sectionOf={clothingSectionLabel}
        emptyMessage="Nothing to refill."
        renderItem={g => <ClothingSoldCard group={g} {...cardProps} />}
      />

      {showCompleted && completed.length > 0 && (
        <>
          <div style={{ marginTop:18, marginBottom:10, display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
            <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.4)", letterSpacing:"1.2px" }}>REFILLED</div>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            {completed.map(g => <ClothingSoldCard key={g.key} group={g} {...cardProps} />)}
          </div>
        </>
      )}
    </div>
  );
}

// Clothing-Sold view mounted inside SOURCE's "Clothing Sold" top tab. Scope pills
// put the actionable per-store DAILY lists first; the merged aging "Backlog" is
// last and secondary. Reads the bounded movements window + products + refills once.
function ClothingSoldView({ products }) {
  // Sections: one tab per shop in the network registry, limited to the shops in
  // this viewer's sections. A persisted tab for a shop the viewer may not see
  // falls back to the first one they may.
  const { canSee: canSeeSold, registry: soldNet } = useMySections();
  const soldStores = useMemo(() => shopIdsOf(soldNet).filter((s) => canSeeSold(s)), [soldNet, canSeeSold]);
  const [rawScope, setScope] = usePersistedTab("clothingSold", CLOTHING_SOLD_STORES[0]);
  const scope = rawScope === "backlog" || soldStores.includes(rawScope) ? rawScope : (soldStores[0] || "backlog");
  const [fullPhoto, setFullPhoto] = useState(null); // GalleryLightbox photos array | null
  const [search, setSearch] = useState("");

  // Per-store daily tabs cover today + yesterday (the actionable "sold, refill it"
  // window); Backlog is everything strictly older than yesterday. So the split
  // cutoff the tabs filter on is YESTERDAY, not today.
  const perStoreCutoff = getSAPastDateString(1);   // yesterday — daily = saDate >= this
  const dayBeforeYest  = getSAPastDateString(2);   // backlog upper bound (strictly < yesterday)
  // Backlog date window (SA-dates). Default: the recent BACKLOG_DAYS window ending
  // the day before yesterday. The picker widens it back to the 90-day cap or
  // narrows to a single day (from === to).
  const maxBack   = getSAPastDateString(CLOTHING_SOLD_MAX_RANGE_DAYS);
  const defaultFrom = getSAPastDateString(CLOTHING_SOLD_BACKLOG_DAYS);
  const [backlogWindow, setBacklogWindow] = useState(() => ({ from: defaultFrom, to: dayBeforeYest }));

  // The movements query starts at the backlog window's `from` (clamped in the
  // hook to ≤ 90 days) and stays open-ended to now, so the daily tabs always see
  // today. Picking an older `from` re-subscribes to a wider (still bounded) window.
  const movements = useClothingSoldMovements(backlogWindow.from);
  const oos       = useClothingOos();
  const allCells  = useStockCells();     // { loc: { pid: { size: cell } } } — source availability
  const registry  = useLocations();      // location labels/kinds for the source picker
  const { permRecord: clothPerm, isSuperAdmin: clothSuper } = usePermissions();
  const actorRole = clothSuper ? "admin" : (clothPerm && clothPerm.stockRole) || null;
  const canTransfer = ["store", "warehouse", "admin"].includes(actorRole);

  // ONE "Refill from" hub for the whole tab — pick it once and every card refills
  // from it (required, no default). Options = every non-shop location, whether or
  // not it currently holds stock (availability shows per card).
  const [refillFrom, setRefillFrom] = useState("");
  const { registry: network } = useNetwork();
  const refillSourceOpts = useMemo(
    // Every non-store location that can fill at least one store: a refill a
    // person makes by hand works for a location that is not live too (Hub 3 →
    // Pine, as before sections). Which cards a source can fill is decided per
    // card by the wall (canFill above), so a hub is never offered a card in
    // the other section.
    () => transferTargets(registry).filter(l => l.kind !== "store")
      .filter(l => storesOf(network).some(s => wallAllows(network, l.id, s.id)))
      .map(l => ({ id: l.id, label: labelFor(l.id, registry) })),
    [registry, network]
  );

  const productsById = useMemo(() => {
    const m = {};
    (products || []).forEach(p => { if (p && p.id) m[p.id] = p; });
    return m;
  }, [products]);

  // Groups per scope. Daily tabs cover today + yesterday (saDate >= perStoreCutoff);
  // Backlog is everything strictly older than yesterday, bounded to the picked
  // [from, to] window. Outstanding = sold − refilled (ledger) with skips applied —
  // all derived inside clothingSoldEventsForPeriod.
  const eventsByScope = useMemo(() => {
    const out = {};
    soldStores.forEach(s => {
      out[s] = clothingSoldEventsForPeriod({ movements, productsById, cutoff: perStoreCutoff, store: s, oos });
    });
    out.backlog = clothingSoldEventsForPeriod({
      movements, productsById, cutoff: perStoreCutoff, store: null, stores: soldStores,
      fromSaDate: backlogWindow.from, toSaDate: backlogWindow.to, oos,
    });
    return out;
  }, [movements, productsById, perStoreCutoff, backlogWindow.from, backlogWindow.to, oos, soldStores]);

  const pendingUnits = (evs) => evs.reduce((n, g) => n + (g.done ? 0 : g.total), 0);

  // Backlog search filter (name + category/subcategory), live as you type.
  const backlogEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const evs = eventsByScope.backlog || [];
    if (!q) return evs;
    return evs.filter(g =>
      (g.productName || "").toLowerCase().includes(q) ||
      (g.subcategory || "").toLowerCase().includes(q) ||
      (g.category || "").toLowerCase().includes(q)
    );
  }, [eventsByScope, search]);

  // Daily per-store lists first (the crew's actual work), aging Backlog last.
  const SCOPES = [
    ...soldStores.map(s => ({ key: s, label: SHOP_LABELS[s] || s })),
    { key: "backlog", label: "Backlog" },
  ];

  // Mark a size OUT from the currently-picked hub (keeps it outstanding), or clear.
  const handleMarkOut = (store, pid, size) => saveClothingOut(store, pid, size, refillFrom);
  const handleClearOut = (store, pid, size) => clearClothingOut(store, pid, size);

  // 60-second accidental-transfer undo. A successful refill registers its moved
  // lines; within 60s "Undo" reverses each (store→hub) — but ONLY sizes whose store
  // cell is still EXACTLY what the refill left (nothing sold/moved since). Changed
  // sizes are left alone (reverse them by hand); after 60s the affordance is gone.
  const [undo, setUndo] = useState(null);   // { id, store, productId, productName, from, lines:[{size,qty,expect}], units }
  const [undoMsg, setUndoMsg] = useState(null);
  const [undoLeft, setUndoLeft] = useState(0);
  const undoTimer = useRef(null);
  const handleRefilled = (batch) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const units = batch.lines.reduce((n, l) => n + l.qty, 0);
    setUndoMsg(null);
    setUndo({ ...batch, id: String(serverNowMs()), units });
    setUndoLeft(60);
    undoTimer.current = setTimeout(() => setUndo(null), 60000);
  };
  useEffect(() => {
    if (!undo) return;
    const iv = setInterval(() => setUndoLeft(n => (n > 1 ? n - 1 : 0)), 1000);
    return () => clearInterval(iv);
  }, [undo]);
  const runUndo = async () => {
    if (!undo) return;
    const cur = (allCells && allCells[undo.store] && allCells[undo.store][undo.productId]) || {};
    let reversed = 0, blocked = 0;
    for (const ln of undo.lines) {
      const nowQty = Number(cur[ln.size] && cur[ln.size].qty) || 0;
      if (nowQty !== ln.expect) { blocked++; continue; }   // store cell changed → don't claw back
      const res = await reverseClothingRefill({ store: undo.store, productId: undo.productId, size: ln.size, qty: ln.qty, hub: undo.from, batchId: undo.id, actorRole });
      if (res && res.ok) reversed++; else blocked++;
    }
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
    setUndoMsg(blocked
      ? `Reversed ${reversed}; ${blocked} already moved since — reverse those with a manual transfer.`
      : `Reversed ${reversed} unit${reversed !== 1 ? "s" : ""} back to ${labelFor(undo.from, registry)}.`);
    setTimeout(() => setUndoMsg(null), 6000);
  };

  // Date-picker clamps: keep maxBack ≤ from ≤ to ≤ dayBeforeYest and the span ≤ cap.
  const addDays  = (d, n) => new Date(new Date(`${d}T00:00:00.000Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  const spanDays = (a, b) => Math.round((new Date(`${b}T00:00:00.000Z`).getTime() - new Date(`${a}T00:00:00.000Z`).getTime()) / 86400000);
  const clamp    = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
  const setFrom = (v) => setBacklogWindow(w => {
    let from = clamp(v, maxBack, w.to);
    if (spanDays(from, w.to) > CLOTHING_SOLD_MAX_RANGE_DAYS) from = addDays(w.to, -CLOTHING_SOLD_MAX_RANGE_DAYS);
    return { ...w, from };
  });
  const setTo = (v) => setBacklogWindow(w => {
    let to = clamp(v, w.from, dayBeforeYest);
    if (spanDays(w.from, to) > CLOTHING_SOLD_MAX_RANGE_DAYS) to = addDays(w.from, CLOTHING_SOLD_MAX_RANGE_DAYS);
    return { ...w, to };
  });
  const resetWindow    = () => { setBacklogWindow({ from: defaultFrom, to: dayBeforeYest }); setSearch(""); };
  const isDefaultWindow = backlogWindow.from === defaultFrom && backlogWindow.to === dayBeforeYest;

  const dateInput = { padding:"7px 9px", borderRadius:10, border:"1px solid rgba(60,110,255,.25)", background:"rgba(255,255,255,.03)", color:"#fff", fontSize:12, colorScheme:"dark", outline:"none" };
  const isBacklog = scope === "backlog";
  const backlogTotal = (eventsByScope.backlog || []).length;
  const panelEvents = isBacklog ? backlogEvents : (eventsByScope[scope] || []);

  return (
    <div>
      {/* Scope segmented pills — daily stores first, Backlog (secondary) last */}
      <div style={{ display:"flex", gap:8, marginBottom:8, overflowX:"auto" }}>
        {SCOPES.map(({ key, label }) => {
          const active = scope === key;
          const backlog = key === "backlog";
          const badge = pendingUnits(eventsByScope[key] || []);
          return (
            <button key={key} onClick={() => setScope(key)}
                    style={{
                      flex:"1 0 auto",
                      padding:"10px 12px",
                      borderRadius:14,
                      border: active ? "1px solid rgba(60,110,255,.6)" : "1px solid rgba(255,255,255,.08)",
                      background: active ? "rgba(60,110,255,.14)" : "rgba(255,255,255,.02)",
                      color: active ? BLUE_L : (backlog ? "rgba(255,255,255,.4)" : "rgba(255,255,255,.55)"),
                      fontWeight:700, fontSize:13, cursor:"pointer",
                      display:"flex", alignItems:"center", justifyContent:"center", gap:8, whiteSpace:"nowrap",
                      boxShadow: active ? "0 0 12px rgba(60,110,255,.18)" : "none",
                      transition:"background 120ms ease, border-color 120ms ease",
                    }}>
              <span>{label}</span>
              <span style={{
                background: active ? "rgba(60,110,255,.25)" : "rgba(255,255,255,.06)",
                color: active ? "#fff" : "rgba(255,255,255,.5)",
                borderRadius:999, padding:"1px 8px", fontSize:11, fontWeight:700, minWidth:22, textAlign:"center",
              }}>{badge}</span>
            </button>
          );
        })}
      </div>

      {/* ONE global "Refill from" hub — drives availability + transfers on every
          card. Required (no default); until it's picked, cards can't transfer. */}
      {canTransfer && (
        <div style={{ marginBottom:12 }}>
          <div style={{ fontSize:10, fontWeight:800, color:"rgba(255,255,255,.4)", letterSpacing:".6px", textTransform:"uppercase", marginBottom:6 }}>Refill from</div>
          <div style={{ display:"flex", gap:7, flexWrap:"wrap" }}>
            {refillSourceOpts.map(o => {
              const on = refillFrom === o.id;
              return (
                <button key={o.id} onClick={() => setRefillFrom(o.id)}
                        style={{ padding:"7px 12px", borderRadius:999, cursor:"pointer", fontSize:12, fontWeight:700,
                                 border: on ? "1px solid #4A7FFF" : "1px solid rgba(60,110,255,.22)",
                                 background: on ? "rgba(60,110,255,.2)" : "rgba(255,255,255,.03)", color: on ? "#fff" : "rgba(255,255,255,.55)" }}>
                  {o.label}
                </button>
              );
            })}
          </div>
          {!refillFrom && <div style={{ fontSize:11, color:"#F5A623", marginTop:6 }}>Pick a hub to refill from — availability shows on each card.</div>}
        </div>
      )}

      {isBacklog ? (
        <div style={{ marginBottom:14, display:"flex", flexDirection:"column", gap:10 }}>
          {/* Search — live filter by product name / category */}
          <div style={{ position:"relative" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                 style={{ position:"absolute", left:11, top:"50%", transform:"translateY(-50%)" }}><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
            <input value={search} onChange={e => setSearch(e.target.value)}
                   placeholder={`Search ${backlogTotal} products by name or category…`}
                   style={{ width:"100%", boxSizing:"border-box", padding:"10px 34px 10px 34px", borderRadius:12, border:"1px solid rgba(60,110,255,.25)", background:"rgba(255,255,255,.03)", color:"#fff", fontSize:13, outline:"none" }} />
            {search && (
              <button onClick={() => setSearch("")} aria-label="Clear search"
                      style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", width:22, height:22, borderRadius:"50%", border:"none", background:"rgba(255,255,255,.08)", color:"rgba(255,255,255,.6)", cursor:"pointer", fontSize:15, lineHeight:1 }}>×</button>
            )}
          </div>
          {/* Date range — bounded ts window, capped at 90 days */}
          <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>From</span>
            <input type="date" value={backlogWindow.from} min={maxBack} max={backlogWindow.to}
                   onChange={e => e.target.value && setFrom(e.target.value)} style={dateInput} />
            <span style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>to</span>
            <input type="date" value={backlogWindow.to} min={backlogWindow.from} max={dayBeforeYest}
                   onChange={e => e.target.value && setTo(e.target.value)} style={dateInput} />
            {!(isDefaultWindow && !search) && (
              <button onClick={resetWindow}
                      style={{ padding:"6px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:11, cursor:"pointer" }}>Reset</button>
            )}
          </div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", lineHeight:1.4 }}>
            {search
              ? `${backlogEvents.length} of ${backlogTotal} products match “${search}”`
              : `${backlogTotal} product${backlogTotal !== 1 ? "s" : ""} sold ${backlogWindow.from === backlogWindow.to ? `on ${backlogWindow.from}` : `${backlogWindow.from} → ${backlogWindow.to}`} — mostly already restocked; work the daily tabs first.`}
          </div>
        </div>
      ) : (
        <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", marginBottom:14, lineHeight:1.4 }}>
          {`Sold today & yesterday at ${SHOP_LABELS[scope] || scope} — refill it.`}
        </div>
      )}

      <ClothingSoldScopePanel
        events={panelEvents}
        isBacklog={isBacklog}
        onViewPhoto={setFullPhoto}
        allCells={allCells}
        registry={registry}
        actorRole={actorRole}
        canTransfer={canTransfer}
        refillFrom={refillFrom}
        onMarkOut={handleMarkOut}
        onClearOut={handleClearOut}
        onRefilled={handleRefilled}
      />

      {/* 60-second accidental-transfer undo — reverses only untouched store cells. */}
      {undo && (
        <div style={{ position:"fixed", left:12, right:12, bottom:"calc(16px + env(safe-area-inset-bottom, 0px))", zIndex:70, maxWidth:430, margin:"0 auto",
                      background:"rgba(4,5,10,.97)", border:"1px solid rgba(74,222,128,.5)", borderRadius:14, padding:"12px 14px",
                      display:"flex", alignItems:"center", gap:12, boxShadow:"0 10px 30px rgba(0,0,0,.5)" }}>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ color:"#fff", fontSize:13, fontWeight:700 }}>Refilled {undo.units} unit{undo.units !== 1 ? "s" : ""} → {SHOP_LABELS[undo.store] || undo.store}</div>
            <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:2 }}>{undo.productName} · from {labelFor(undo.from, registry)}</div>
          </div>
          <button onClick={runUndo}
                  style={{ padding:"8px 14px", borderRadius:10, border:"1px solid rgba(248,113,113,.5)", background:"rgba(248,113,113,.12)", color:"#F87171", fontWeight:800, fontSize:12.5, cursor:"pointer", whiteSpace:"nowrap" }}>
            Undo ({undoLeft}s)
          </button>
        </div>
      )}
      {undoMsg && !undo && (
        <div style={{ position:"fixed", left:12, right:12, bottom:"calc(16px + env(safe-area-inset-bottom, 0px))", zIndex:70, maxWidth:430, margin:"0 auto",
                      background:"rgba(4,5,10,.97)", border:"1px solid rgba(60,110,255,.4)", borderRadius:14, padding:"11px 14px",
                      color:"rgba(255,255,255,.85)", fontSize:12, boxShadow:"0 10px 30px rgba(0,0,0,.5)" }}>
          {undoMsg}
        </div>
      )}
      {fullPhoto && <GalleryLightbox photos={fullPhoto} onClose={() => setFullPhoto(null)} />}
    </div>
  );
}

// Per-tab nav glyphs for the Source desktop workspace rail.
const SOURCE_TAB_ICON = {
  clothing: <path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/>,
  // Hub 1 lane — a shoe, since this lane exists for sneakers. (CodeRabbit #291:
  // a missing entry renders an empty <svg> rather than falling back.)
  hub1refill: <><path d="M2 17h20v2a1 1 0 01-1 1H3a1 1 0 01-1-1v-2z"/><path d="M2 17l1.5-5A2 2 0 015.4 10.6L9 10l3 3h6a4 4 0 014 4"/></>,
  // Refill history — a calendar, since this lane is chosen by DATE RANGE. The
  // "history" glyph above is already taken by the customer-request history.
  refillhistory: <><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>,
};
// ── THE SOURCE CONSOLIDATION (owner directive 2026-08-08) ────────────────────
// Three tabs, down from six. Today's Request, History and On Hold are GONE as
// tabs — their content did not disappear, it folded into the two hub tabs:
//   • Hub 1 Refill — the refill queue + today's sold cells + 5-day stragglers
//     + held cards, everything routed hub1. Sneakers by construction (hub1
//     holds only footwear buffer).
//   • Hub 2 Refill — the same four sections routed hub2, split by a SNEAKERS /
//     CLOTHING toggle on the footwear classifier (utils/footwearLine.js).
//   • Refill History — unchanged home, redone screen.
// New holds raise a real refill request against their hub (onHoldRefill.js)
// and appear in the queue; held cards remain only for legacy holds and
// fail-closed ones (unroutable hub / no product id / write refused).
// NO MARATHON / TROPHY TABS (Junid, 5 Dec 2026, S27-HUBMOVE). From 17 Sep the
// Marathon and Trophy tabs listed those shops' first-batch requests from
// Central. Since 5 Dec Marathon PE and Trophy refill only from Hub 2
// (firstBatchOffStores) and Hub 2 refills from Central, so Central's tabs are
// Hub 1, Hub 2, Hub 3, Pine and Concrete (sectionRouting.js sourceTabsFor
// drops the two shops). Website orders are unaffected: they never listed on
// those tabs, and they show in the "Website orders" strip above every tab
// (ShelfChecksPanel stripOnly below).

function SourceView({ onExit, orders, returnsLog, products }) {/*@lifted useSourceEngine (engine/source.jsx)*/
  const {
    setTab, srcNet, viewTabs, sectionTabLoc, sectionShopLocs, tab,
  } = useSourceEngine({ onExit, orders, returnsLog, products });/*@back*/
  // Hub 2's SNEAKERS / CLOTHING toggle. "Clothing" = everything that is not
  // footwear per the isFootwearLine classifier — never a category-name match.
  // null = nobody has tapped the toggle: it opens on the half that HAS requests
  // (20 Dec 2026: Hub 3 opened on an empty Sneakers half — "Nothing to pick" —
  // while its 18 pickable lines sat behind Clothing, and staff read it as no
  // work). Once someone taps, their choice stands.
  const [hub2Line, setHub2Line] = useState(null);
  // Hub 3's own SNEAKERS / CLOTHING toggle (Junid, 10 Nov 2026): Hub 3 gets
  // Hub 2's refill screen with the location passed in. Its own state, so the
  // Hub 2 screen is exactly what it was.
  const [hub3Line, setHub3Line] = useState(null);
  const lineOf = (h) => {
    if (h !== "hub2" && h !== "hub3") return null;
    const chosen = h === "hub2" ? hub2Line : hub3Line;
    return chosen || defaultHubLine(hubLineCounts[h]);
  };
  const setLineOf = (h) => (h === "hub3" ? setHub3Line : setHub2Line);
  const todayDate   = getSADateString();
  // Desktop workspace gate (>=1024px). Mobile keeps the single-column layout.
  const isWide = !useIsNarrow(1024);

  // ── Transfer & Fulfil context (shared by all three tabs) ────────────────────
  // Same access gate as every other stock-writing surface (RefillQueue):
  // a stockRole is required to move inventory. Users without one keep the
  // original Available / Sent buttons — the tab never breaks for them.
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  const canTransfer = SOURCE_TRANSFER_ROLES.includes(actorRole);
  const locationsReg = useLocations();
  // Fallback productId resolution by (normalized) product name — ONLY for cells
  // rebuilt from log events or orders that predate the productId field. The
  // index REFUSES duplicated names (returns null) instead of guessing between
  // twins — a wrong guess here became a wrong /stock deduction (see
  // _twin-name-collision-forensic-report.md). A refused card simply keeps its
  // plain Available/Sent buttons (canFulfil goes false), which is always safe.
  const productIdIndex = useMemo(() => buildProductIdIndex(products), [products]);
  // The old collision warning compared names, so byte-identical twins never
  // tripped it. Warn from the catalog index instead — once per name per build.
  // BOTH collision kinds are reported: a name that only collides once
  // normalized ("Air Max 90" / "air  max 90") refuses to resolve exactly like an
  // exact duplicate does, so leaving it unwarned means a card silently loses
  // Fulfil with nothing in the console to explain why.
  useEffect(() => {
    // Warn once per distinct collision, not once per index rebuild.
    const once = (kind, name, ids, msg) => {
      const sig = `${kind}::${name}::${ids.slice().sort().join("|")}`;
      if (_warnedCatalogCollisions.has(sig)) return;
      _warnedCatalogCollisions.add(sig);
      console.warn(msg);
    };
    productIdIndex.duplicates.forEach(({ name, ids }) => {
      once("exact", name, ids,
        `[Source] ${ids.length} products share the exact name "${name}" (${ids.join(", ")}). ` +
        "Cards stay separate by id, but rename them — pid-less legacy cards for this name can never fulfil, and name-based analytics merge them.");
    });
    productIdIndex.normalizedDuplicates.forEach(({ name, ids }) => {
      once("norm", name, ids,
        `[Source] ${ids.length} products have names differing only in spacing/case ("${name}" once normalized: ${ids.join(", ")}). ` +
        "A pid-less card for any of them cannot fulfil — rename them apart.");
    });
  }, [productIdIndex]);
  const fulfilCtx = useMemo(() => ({
    canTransfer, actorRole, locationsReg,
    // A transfer destination must be a REGISTERED stock location — On Hold
    // items can carry hubC (clothing-customer routing), which has no /stock
    // presence; those cards keep the plain Sent button instead.
    knownLoc: (id) => !!id && transferTargets(locationsReg).some(l => l.id === id),
    resolveId: (product) => resolveProductId(product, productIdIndex),
  }), [canTransfer, actorRole, locationsReg, productIdIndex]);
  // Partial complete → progress leaf (cell stays open); final units → the exact
  // same response record the old Available button wrote, plus audit extras.
  const handleFulfilProgress = useCallback((date, key, size, newQty, complete, meta) => {
    if (complete) saveSourceResponse(date, key, size, "available", { fulfilledQty: newQty, transferred: true, ...(meta || {}) });
    else saveSourceFulfilProgress(date, key, size, newQty, meta);
  }, []);

  // Immutable insights_log — the durable source for PAST-day straggler cells.
  // Live /orders is keyed by the daily orderNumber (resets each morning), so
  // past-day requests read straight from /orders vanished. The log keeps every
  // ready transition forever, so past days survive.
  //
  // BOUNDED: this screen only ever looks back HISTORY_RETENTION_DAYS, so it
  // requests that range instead of the whole 18.73 MB node. The window is
  // derived from the constant the queue renders, so changing
  // HISTORY_RETENTION_DAYS moves the query with it.
  const insightsLog = useInsightsLogRecentDays(HISTORY_RETENTION_DAYS);

  // Photo lookup for log-reconstructed cards (the log carries no photo).
  // Joined BY PRODUCT ID first — the old name-keyed map (last duplicate wins)
  // put one twin's photo on all identically-named cards, which is how a correct
  // deduction could LOOK like the wrong product. Name join survives only as the
  // fallback for pid-less legacy records.
  const photoIndex = useMemo(() => buildPhotoIndex(products), [products]);
  const photoFor = useCallback((product) => photoForProduct(photoIndex, product), [photoIndex]);

  // Open refill requests — the hub tab badges count them next to the sale
  // cells, since both are rows in the ONE queue now. Same path the mounted
  // queue already subscribes to — the SDK shares one server subscription per
  // path, so this adds no second download.
  const allRefillRequests = useRefillRequests();

  // Returned-today orderIds: same-period subtraction the Insights Net Sales
  // card applies. Returned items are physically back in the warehouse, so
  // they generate no restock work — drop them from the pull list and the
  // headline / per-product / X-products counts that derive from it.
  const returnedTodayIds = useMemo(
    () => returnedOrderIdsOnSADate(returnsLog, todayDate),
    [returnsLog, todayDate]
  );

  // ── Restock data filter rules ─────────────────────────────────────────────
  // Source has 3 tabs, each with a strict status filter.
  // Today's Request: READY + COLLECTED today           (sold/sent today)
  // On Hold:         COMING_TOMORROW                   (committed for tomorrow)
  // History:         READY + COLLECTED past dates      (historical sales)
  // EVERY tab + the home-page badge MUST exclude OUT_OF_STOCK.
  // OOS items have been confirmed gone by the warehouse — they generate
  // zero restock work for Source.
  // All three tabs are then sliced by the active hub (hub1/hub2). Orders
  // without an explicit hub field default to "hub1", matching the rest of
  // the app.

  // (The old order-derived lists that lived here — todayRestockOrdersAll and its
  // per-hub slice, built from status READY|COLLECTED — are GONE. Every consumer
  // now reads the sale-driven feed below: the list, the hub tab badges and the
  // home-screen badge. Deleted rather than left dangling so nobody re-wires a
  // Ready-triggered count back in.)
  // ── SOURCE IS NOW SALE-DRIVEN (2026-07-30, owner) ─────────────────────────
  // It used to count ORDERS at status READY|COLLECTED. That meant a shoe entered
  // the restock list the moment the warehouse marked it Ready — before any
  // customer had touched it — so a pair that was fetched, shown and refused was
  // already a restock request. The only way one ever left the list was
  // `!returnedTodayIds.has(o.id)`, populated solely by the Return card. With
  // returns gone (nothing goes back to a hub any more) that escape hatch went
  // with it, and every fetched pair would have become a permanent phantom
  // request.
  //
  // The honest trigger is a SALE, and it already exists: the POS writes
  // restock_log/{SA-date} on every collected order (logOrderCollection.js,
  // source:"pos") carrying productName, size, hub and orderNumber — the same
  // shape computeRestockCounts already expects. Both helpers were in the file,
  // written and unused. So Source now counts what actually SOLD.
  //
  // A refused pair simply never generates an entry, which is why no reversal is
  // needed: there is nothing to undo, rather than something to remember to undo.
  const restockLogToday = useRestockLogRaw(todayDate);
  // ── PAST DAYS COUNT SALES TOO (Junid, 24 Oct 2026) ─────────────────────────
  // The note above made TODAY sale-driven on 30 Jul (#288). The past-day
  // stragglers were left counting insights_log "ready" events (#183), and
  // became pickable queue lines on 8 Aug (#337) — so every cell still open at
  // midnight was re-counted by readies. On 23 Oct one 16-pair order placed and
  // readied three times asked ×3 of every size against one POS sale. Past days
  // now read the SAME /restock_log the POS writes for today, one SA day each
  // (mirrored; HISTORY_RETENTION_DAYS = 5, so five fixed hooks).
  const restockLogPast1 = useRestockLogRaw(getSAPastDateString(1));
  const restockLogPast2 = useRestockLogRaw(getSAPastDateString(2));
  const restockLogPast3 = useRestockLogRaw(getSAPastDateString(3));
  const restockLogPast4 = useRestockLogRaw(getSAPastDateString(4));
  const restockLogPast5 = useRestockLogRaw(getSAPastDateString(5));
  const restockLogPast = useMemo(() => ({
    [getSAPastDateString(1)]: restockLogPast1, [getSAPastDateString(2)]: restockLogPast2,
    [getSAPastDateString(3)]: restockLogPast3, [getSAPastDateString(4)]: restockLogPast4,
    [getSAPastDateString(5)]: restockLogPast5,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [todayDate, restockLogPast1, restockLogPast2, restockLogPast3, restockLogPast4, restockLogPast5]);
  // One SA day's sold pairs at one hub: the POS rows filed under that hub,
  // one per pair (soldPairEntries), minus pairs whose order came back.
  const soldEntriesFor = useCallback((entries, h, returnedIds = null) =>
    soldPairEntries((entries || []).filter((e) => e
      && (e.hub || e.placedAtHub || fallbackHub(currentNetwork(), e.destShop, "hub1")) === h
      && !(returnedIds && e.orderNumber != null && returnedIds.has(e.orderNumber)))), []);
  // WHICH HUBS REACT is asked of the network registry (reactiveRefillHubs): the
  // LIVE hub behind each live shop's everyday stock. On the registry as it
  // stands that is ["hub2"] — the constant this name used to be imported as
  // (pinned equal in reactiveRefillHubs' own tests) — so Hub 2's rows and
  // badges are what they were. Hub 3 joins on the day it and a shop it serves
  // are made live, and not before: a sale row is a request the screen raises
  // by itself, and nothing automatic is raised for a location not yet live.
  const REACTIVE_REFILL_HUBS = useMemo(() => reactiveRefillHubs(srcNet), [srcNet]);
  // Per-hub sold-today counts — each hub tab renders its own slice directly
  // (the shared Hub 1/Hub 2 selector died with the standalone Today tab).
  const rawCountsByHub = useMemo(() => {
    const out = {};
    // REACTIVE hubs only (owner order 2026-08-25): hub1 is engine-only, so its
    // sale events never become queue rows or badge counts. Unlabelled legacy
    // entries used to default INTO hub1 (`|| "hub1"`) — they now surface
    // nowhere, which is the ordered behaviour: nothing reactive at hub1.
    REACTIVE_REFILL_HUBS.forEach((h) => {
      out[h] = computeRestockCounts(soldEntriesFor(restockLogToday, h));
    });
    return out;
  }, [restockLogToday, REACTIVE_REFILL_HUBS, soldEntriesFor]);

  // ── The SNEAKERS / CLOTHING line split (Hub 2 toggle) ──────────────────────
  // Classified by isFootwearLine on the CATALOGUE record + the line's size —
  // the same cross-app rule dispatch and the POS deduct on. A product the
  // catalogue can't resolve classifies as not-footwear, so it lands on the
  // CLOTHING side (deterministic, and the safe direction: nothing footwear-
  // routed on a guess).
  const productsById = useMemo(() => new Map((products || []).map((p) => [p.id, p])), [products]);
  // A footwear cell under Junid's policy is the hourly scan's (RefillQueue
  // scanOnly): its sale rows are never work, so the badge must not count them.
  // Explicit /stock_targets rows come from the SAME reader the queue uses, so
  // the badge and the list agree cell for cell (Sonnet architect, #784). Only
  // Hub 2 is reactive today; the reader is keyed to one destination.
  const badgeEngineConfig = useEngineConfig();
  const badgeHub = REACTIVE_REFILL_HUBS[0] || null;
  const badgePids = useMemo(() => {
    const out = new Set();
    for (const e of [...(restockLogToday || []), ...Object.values(restockLogPast).flat()]) if (e?.productId) out.add(e.productId);
    return [...out].sort();
  }, [restockLogToday, restockLogPast]);
  const badgeExplicitRows = useExplicitTargetRows(badgeHub, badgePids);
  // Sale-raised requests OFF (config/saleRaisedRequests.js): no sale cell is
  // work, so none counts on the badge.
  const scanOwnsCell = useCallback((h, pid, size) => !SALE_RAISED_REQUESTS || (!!pid
    && policyKeepFor({ config: badgeEngineConfig || {}, productsById, destCells: {},
      explicitRows: h === badgeHub ? badgeExplicitRows : null }, h, pid, size) != null),
  [badgeEngineConfig, productsById, badgeHub, badgeExplicitRows]);
  const productForKey = useCallback((key, cellProduct) => {
    const direct = productsById.get(key);
    if (direct) return direct;
    // pid-less legacy cell — resolve by (refusing-on-twins) name index.
    const rid = resolveProductId({ productName: cellProduct?.productName }, productIdIndex);
    return rid ? productsById.get(rid) : undefined;
  }, [productsById, productIdIndex]);
  const lineMatches = useCallback((product, size, mode) =>
    mode === "sneakers" ? isFootwearLine(product, size) : !isFootwearLine(product, size),
  []);
  // How many open requests sit behind each half of Hub 2's / Hub 3's toggle
  // (Junid, 24 Nov 2026: the tab opens on Sneakers, and 519 Hub 2 clothing
  // requests waited behind "Clothing" with nothing on the button to say so).
  // Same count as the tab badge (countsTowardSourceQueue), split by the
  // toggle's own classifier. Data the screen already holds — no read.
  const hubLineCounts = useMemo(
    () => countHubLines(allRefillRequests, (pid) => productsById.get(pid)),
    [allRefillRequests, productsById]);
  // All Source responses: { date: { productKey: { size: { response, respondedOn } } } }
  // History tab derives its straggler list from this + live orders (5-day window).
  // fulfilProgress carries the partial Transfer & Fulfil leaves (same node).
  const { responses: allResponses, progress: fulfilProgress } = useAllSourceResponses();

  // ── SALE-DRIVEN ROWS — "today's requests" + the past-day stragglers ────────
  // Sold cells are ordinary request lines in the ONE queue now (owner spec
  // 2026-08-08): same layout, same Fulfil / Out of Stock actions as every
  // /refill_requests row, and the same release windows. Today's cells are
  // dated by their EARLIEST sale (see earliestSaleTs) so the windows batch
  // them exactly like engine/manual/former-hold requests; a cell with no
  // parseable sale time is dated at the SA day start, which behaves released
  // for the whole trading day. Past-day stragglers predate every window and
  // are always released.
  const saDayStart = (dateStr) => Date.parse(`${dateStr}T00:00:00.000Z`) - 2 * 60 * 60 * 1000;
  const pastDates = useMemo(
    () => Array.from({ length: HISTORY_RETENTION_DAYS }, (_, i) => getSAPastDateString(i + 1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayDate]);
  const saleRowsFor = useCallback((h, cellFilter) => {
    const hubEntries = soldEntriesFor(restockLogToday, h);
    const rows = pendingSaleRows({
      counts: rawCountsByHub[h],
      responses: allResponses[todayDate] || {},
      progress: fulfilProgress[todayDate] || {},
      date: todayDate,
      tsBySize: earliestSaleTs(hubEntries),
      fallbackMs: saDayStart(todayDate),
      cellFilter,
    });
    pastDates.forEach((dateStr) => {
      const returned = returnedOrderIdsOnSADate(returnsLog, dateStr);
      const counts = computeRestockCounts(soldEntriesFor(restockLogPast[dateStr], h, returned));
      // The log carries no photo — join it from the catalog BY PRODUCT ID
      // (name join only for pid-less legacy records, twins refuse to guess).
      const withPhotos = {};
      Object.entries(counts).forEach(([key, product]) => {
        const ph = photoFor(product);
        // The catalogue's photo first; a /restock_log row carries its own, so a
        // pid-less or twin row the catalogue cannot place keeps it.
        withPhotos[key] = { ...product, photoUrl: ph.photoUrl ?? product.photoUrl ?? null, photo: ph.photo || product.photo || "" };
      });
      rows.push(...pendingSaleRows({
        counts: withPhotos,
        responses: allResponses[dateStr] || {},
        progress: fulfilProgress[dateStr] || {},
        date: dateStr,
        tsBySize: null,
        fallbackMs: saDayStart(dateStr),
        cellFilter,
      }));
    });
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restockLogToday, restockLogPast, soldEntriesFor, rawCountsByHub, allResponses, fulfilProgress, todayDate, pastDates, returnsLog, photoFor]);

  // Today's answered cells — the quiet "Completed today" list with Undo.
  const completedSaleFor = useCallback((h, cellFilter) => {
    const out = [];
    const todayResponses = allResponses[todayDate] || {};
    Object.entries(rawCountsByHub[h] || {}).forEach(([key, product]) => {
      const legacyKey = product.nameKey && product.nameKey !== key ? product.nameKey : null;
      Object.entries(product.sizes || {}).forEach(([size, count]) => {
        const resp = todayResponses[key]?.[size]?.response
                  || (legacyKey ? todayResponses[legacyKey]?.[size]?.response : undefined);
        if (!resp) return;
        if (cellFilter && !cellFilter(key, product, size)) return;
        out.push({ date: todayDate, key, legacyKey, size: String(size),
                   qty: typeof count === "number" ? count : 1,
                   productName: product.productName, photo: product.photo || "",
                   photoUrl: product.photoUrl || null, response: resp });
      });
    });
    return out;
  }, [rawCountsByHub, allResponses, todayDate]);

  // Per-hub badge for the Hub 1 / Hub 2 tabs: pending sale cells (today +
  // stragglers) plus open refill requests — everything the one queue lists.
  const hubBadges = useMemo(() => {
    const counts = { hub1: 0, hub2: 0 };
    const todayResponses = allResponses[todayDate] || {};

    REACTIVE_REFILL_HUBS.forEach(h => {
      const counts2 = computeRestockCounts(soldEntriesFor(restockLogToday, h));
      Object.entries(counts2).forEach(([key, product]) => {
        const legacyKey = product.nameKey && product.nameKey !== key ? product.nameKey : null;
        Object.entries(product.sizes || {}).forEach(([size, count]) => {
          // Same dual-read (pid key, then legacy name key) as the queue rows —
          // the badge must never promise work the list doesn't show.
          if (todayResponses[key]?.[size] || (legacyKey && todayResponses[legacyKey]?.[size])) return;
          if (scanOwnsCell(h, product.productId, size)) return;
          counts[h] = (counts[h] || 0) + (typeof count === "number" ? count : 1);
        });
      });
    });

    for (let daysAgo = 1; daysAgo <= HISTORY_RETENTION_DAYS; daysAgo++) {
      const dateStr  = getSAPastDateString(daysAgo);
      const returned = returnedOrderIdsOnSADate(returnsLog, dateStr);
      const dayResponses = allResponses[dateStr] || {};
      REACTIVE_REFILL_HUBS.forEach(h => {
        const counts2 = computeRestockCounts(soldEntriesFor(restockLogPast[dateStr], h, returned));
        Object.entries(counts2).forEach(([key, product]) => {
          const legacyKey = product.nameKey && product.nameKey !== key ? product.nameKey : null;
          Object.entries(product.sizes || {}).forEach(([size, count]) => {
            if (dayResponses[key]?.[size] || (legacyKey && dayResponses[legacyKey]?.[size])) return;
            if (scanOwnsCell(h, product.productId, size)) return;
            counts[h] = (counts[h] || 0) + (typeof count === "number" ? count : 1);
          });
        });
      });
    }

    // Open refill requests — rows in the same queue (holds included: they are
    // ordinary requests now, so they count here and nowhere else).
    // Hub 1 and Hub 2 only: Marathon PE and Trophy have no tab on Central
    // (Junid, 5 Dec 2026), so nothing of theirs is counted here.
    allRefillRequests.forEach((r) => {
      if (Object.prototype.hasOwnProperty.call(counts, r.requestingLocation) && countsTowardSourceQueue(r))
        counts[r.requestingLocation] += 1;
    });
    // The registry-added lanes (Section 1), by the same one predicate: a shop
    // counts its first-batch legs only, a hub its open requests.
    const sectionLocs = new Set(Object.values(sectionTabLoc));
    allRefillRequests.forEach((r) => {
      if (sectionLocs.has(r.requestingLocation) && countsTowardSourceQueue(r, sectionShopLocs))
        counts[r.requestingLocation] = (counts[r.requestingLocation] || 0) + 1;
    });

    return counts;
  }, [restockLogToday, restockLogPast, soldEntriesFor, scanOwnsCell, allResponses, todayDate, returnsLog, allRefillRequests, sectionTabLoc, sectionShopLocs, REACTIVE_REFILL_HUBS]);

  // DEBUG — paste in browser console to inspect counted vs leaked orders.
  // Removed once you've verified the math is right. Lives in useEffect so it
  // doesn't get reassigned every render.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.__sourceDebug = () => {
      const candidates = orders.filter(o =>
        (o.status === STATUS.READY || o.status === STATUS.COLLECTED) &&
        o.status !== STATUS.OUT_OF_STOCK
      );
      const today = todayDate;
      const counted = candidates.filter(o => orderSaleDate(o) === today && !returnedTodayIds.has(o.id));
      const noReadyAt = candidates.filter(o => !o.readyAt && !o.collectedAt);
      const otherDays = candidates.filter(o => orderSaleDate(o) && orderSaleDate(o) !== today);
      const returnedOut = candidates.filter(o => orderSaleDate(o) === today && returnedTodayIds.has(o.id));
      const onHold = orders.filter(o => o.status === STATUS.COMING_TOMORROW);
      console.log("=== SOURCE DEBUG ===");
      console.log("Today:", today, "Active tab:", tab);
      console.log("Counted in TODAY's request (all hubs):", counted.length, counted.map(o => ({id:o.id, hub:o.hub || "hub1", status:o.status, readyAt:o.readyAt, collectedAt:o.collectedAt})));
      console.log("Hub badges (pending):", hubBadges);
      console.log("Excluded — no readyAt:", noReadyAt.length);
      console.log("Excluded — readyAt on other day:", otherDays.length);
      console.log("Excluded — returned today:", returnedOut.length);
      console.log("On Hold (Tomorrow, all hubs):", onHold.length);
      console.log("By status:", {
        READY:     candidates.filter(o => o.status === STATUS.READY).length,
        COLLECTED: candidates.filter(o => o.status === STATUS.COLLECTED).length,
        OOS:       orders.filter(o => o.status === STATUS.OUT_OF_STOCK).length,
        TOMORROW:  onHold.length,
        INCOMING:  orders.filter(o => o.status === STATUS.INCOMING).length,
      });
    };
  }, [orders, todayDate, returnedTodayIds, tab, hubBadges]);

  const handleResponse = (date, productKey, size, response) => {
    saveSourceResponse(date, productKey, size, response);
  };
  // Both leaves (pid key + any legacy name key) clear atomically — see
  // clearSourceResponse. A failure is shown to the user rather than logged,
  // because a half-applied or failed undo leaves the card looking completed and
  // there is nothing else on screen to say otherwise.
  // (For a twin-shared legacy cell this can resurrect the twin's card too; that
  // record was ambiguous to begin with and ages out of the 5-day window.)
  const handleUndo = (date, productKey, size, legacyKey) => {
    clearSourceResponse(date, [productKey, legacyKey], size)
      .catch(err => alert(`Undo failed: ${err?.message || err}\n\nThe card may still show as completed. Retry, and if it keeps failing check your connection.`));
  };

  // One hub tab = ONE list (owner spec 2026-08-08). Engine/manual/former-hold
  // requests and the sale-driven cells all render as identical rows inside
  // RefillQueue — same layout, same Fulfil / Out of Stock actions, all batched
  // by the release windows, one quiet status line. The old separate sections
  // (queue / sold today / earlier days / on hold) are gone.
  //
  // The sale rows are memoised for the ACTIVE tab: the 5-day straggler rebuild
  // (restockCountsFromLog × HISTORY_RETENTION_DAYS + the photo join) is not
  // free, and calling it inline re-ran it on every unrelated SourceView render
  // (Sonnet architect, PR #337). Only the active hub's rows are ever needed.
  // A registry-added hub tab ("loc:hub3") carries sale rows too once that hub
  // is a reactive one — i.e. live. Until then it is null here and the tab
  // lists request rows only, as it has since it was added.
  const sectionReactiveHub = sectionTabLoc[tab] && REACTIVE_REFILL_HUBS.includes(sectionTabLoc[tab]) ? sectionTabLoc[tab] : null;
  const activeHub = tab === "hub1refill" ? "hub1" : tab === "clothing" ? "hub2" : sectionReactiveHub;
  const activeMode = lineOf(activeHub);   // hub1 is footwear by construction
  const activeCellFilter = useMemo(
    () => activeMode ? (key, product, size) => lineMatches(productForKey(key, product), size, activeMode) : null,
    [activeMode, lineMatches, productForKey]);
  // hub1 is engine-only: no sale-driven rows, no completed-sale list — the
  // Hub 1 tab shows /refill_requests rows (engine + in-flight legacy) alone.
  const activeSaleRows = useMemo(
    () => activeHub && isReactiveRefillHub(activeHub) ? saleRowsFor(activeHub, activeCellFilter) : [],
    [activeHub, activeCellFilter, saleRowsFor]);
  const activeCompletedSale = useMemo(
    () => activeHub && isReactiveRefillHub(activeHub) ? completedSaleFor(activeHub, activeCellFilter) : [],
    [activeHub, activeCellFilter, completedSaleFor]);
  // ONE hub refill screen: Hub 1 (footwear only), and Hub 2 / Hub 3 split by
  // the SNEAKERS / CLOTHING toggle. Sale-driven rows only for a reactive hub
  // (activeSaleRows is empty for any other — Hub 3 lists request rows).
  const hubTabContent = (h) => {
    const mode = lineOf(h);
    const lineFilter = mode ? (product, size) => lineMatches(product, size, mode) : null;
    return (
      <>
        {mode && (
          <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
            {[["sneakers", "Sneakers"], ["clothing", "Clothing"]].map(([val, label]) => {
              const active = mode === val;
              return (
                <button key={val} onClick={() => setLineOf(h)(val)} aria-pressed={active} data-hub-line={val}
                        style={{ flex: 1, minHeight: 44, padding: "10px 12px", borderRadius: 14, cursor: "pointer",
                                 border: active ? "1px solid rgba(60,110,255,.6)" : "1px solid rgba(255,255,255,.08)",
                                 background: active ? "rgba(60,110,255,.14)" : "rgba(255,255,255,.02)",
                                 color: active ? BLUE_L : "rgba(255,255,255,.55)", fontWeight: 700, fontSize: 13 }}>
                  {label}{hubLineCounts[h]?.[val] ? <span style={{ fontVariantNumeric: "tabular-nums" }}>{` · ${hubLineCounts[h][val]}`}</span> : null}
                </button>
              );
            })}
          </div>
        )}
        <RefillQueue products={products} dest={h} lineFilter={lineFilter} listKey={mode || "all"}
          saleRows={activeSaleRows}
          completedSale={activeCompletedSale}
          onSaleResponse={(row, resp) => handleResponse(row.date, row.key, row.size, resp)}
          onSaleProgress={(row, newSent, complete, meta) => handleFulfilProgress(row.date, row.key, row.size, newSent, complete, meta)}
          onSaleUndo={(c) => handleUndo(c.date, c.key, c.size, c.legacyKey)}
          fulfilCtx={fulfilCtx} />
      </>
    );
  };
  const content = (
    <>
        {/* WEBSITE ORDERS THAT REACHED CENTRAL (Junid, 24 Nov 2026): Central is the last stop of every
            website line's chain. The same strip as a shop's Display Checks — pull the piece, tap Found or
            Not found; a found piece goes on the next morning stock run. Shown above every tab. */}
        {/* The SHELF CHECK card stays removed (Junid, 26 Nov 2026) — stripOnly draws the website strip and
            nothing else. Removing the whole panel on 26 Nov took Central's website orders off Source; the
            pin in src/sourceCentralWebsiteStrip.pin.test.js keeps this mount (3 Dec 2026). */}
        {/* KEPT SPACE (Junid, 6 Dec 2026): the strip refreshes every minute; once it has been shown, its box never
            gets shorter while Source is open, so a row handled or gone never pulls the refill list up under the finger. */}
        <KeepHeight testid="source-web-strip-space">
        <ShelfChecksPanel loc="central" stripOnly />
        </KeepHeight>
        {/* S68 (Junid, 11 Dec 2026): the S66 "New stock → Marathon PE / Trophy" strip is gone. New stock is
            moved on the spot at intake (functions/lib/intake-autosolve.cjs) and never comes to Source. */}
        {/* EVERY SECTION VISITED STAYS MOUNTED, HIDDEN (Junid, 1 Dec 2026 — "go to the Hub 1 section, come
            back: it loads again from scratch"). The lines inside are unchanged; KeepAlivePanes keeps the
            section you leave, with its open cards, its line toggle and its scroll, and shows it again at
            once (components/shared/KeepAlivePanes.jsx). */}
        <KeepAlivePanes activeKey={tab}>
        {tab==="hub1refill" && hubTabContent("hub1")}
        {tab==="clothing" && hubTabContent("hub2")}
        {/* Section tabs from the registry (Hub 3, Pine, Concrete) — request rows only. */}
        {sectionTabLoc[tab] && (sectionReactiveHub
          ? hubTabContent(sectionReactiveHub)
          : sectionTabLoc[tab] === "hub3"
            ? hubTabContent("hub3")
            : <RefillQueue products={products} dest={sectionTabLoc[tab]} fulfilCtx={fulfilCtx} />)}
        {/* Refill History (2026-08-07, redone 2026-08-08). Every outcome, both
            hubs and the shops, over a chosen date range. */}
        {tab==="refillhistory" && <RefillHistory products={products} />}
        </KeepAlivePanes>
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — left rail of restock queues + main pane. ──
  if (isWide) {
    const activeTab = tab;                       // already normalised above
    const activeLabel = (viewTabs.find(([k]) => k === activeTab) || [null, "Hub 1 Refill"])[1];
    const totalPending = Object.values(hubBadges).reduce((t, n) => t + (n || 0), 0);
    const navItem = ([key, label]) => {
      const on = activeTab === key;
      // Per-hub pending work (sold cells + stragglers + open requests) on its hub tab.
      const badge = key === "hub1refill" ? (hubBadges.hub1 || 0) : key === "clothing" ? (hubBadges.hub2 || 0) : sectionTabLoc[key] ? (hubBadges[sectionTabLoc[key]] || 0) : 0;
      return (
        <button key={key} onClick={() => setTab(key)}
          style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                   background: on ? "rgba(74,127,255,.13)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition:"background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0, opacity:.9 }}>{SOURCE_TAB_ICON[key]}</svg>
          <span style={{ flex:1 }}>{label}</span>
          {badge > 0 && (
            <span style={{ background:"#F59E0B", color:"#000", fontSize:10.5, fontWeight:800, minWidth:19, height:19, borderRadius:"50%", padding:"0 5px", display:"inline-flex", alignItems:"center", justifyContent:"center" }}>{badge}</span>
          )}
        </button>
      );
    };
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:8 }}>&larr; Exit</button>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"6px 9px", fontWeight:700 }}>Restock</div>
          {viewTabs.map(navItem)}
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: totalPending ? "#9DBCFF" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{totalPending}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>To restock</div>
            </div>
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 14px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{activeLabel}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>What sold &mdash; and what to restock.</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"14px 30px 48px" }}>
            <div style={{ maxWidth:1160, margin:"0 auto", display:"flex", flexDirection:"column", gap:16 }}>
              {content}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* TOP BAR */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 10px", position:"relative" }}>
        <div onClick={onExit} style={{ color:"#4A7FFF", fontSize:13, fontWeight:500, cursor:"pointer" }}>← Exit</div>
        <div style={{ display:"flex", alignItems:"center", gap:5 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="1.6" strokeLinecap="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v16"/></svg>
          <div style={{ fontSize:13, fontWeight:600, color:"#fff" }}>SOURCE</div>
        </div>
        {/* Right side intentionally empty — the Held pill is gone: a hold is an
            ordinary refill request in the hub queues now (owner spec 2026-08-08). */}
        <div style={{ width:44 }} />
      </div>
      <div style={{ height:1, background:"linear-gradient(90deg,transparent,rgba(60,110,255,.25),transparent)", margin:"0 14px" }}/>
      {/* TOP TABS — driven by viewTabs, the SAME list the desktop nav uses.
          This was a hardcoded four-entry copy, so every tab added to the list
          (Hub 1 Refill) existed on desktop and was unreachable on mobile — the
          devices the shop floor actually uses. Never re-inline this list.
          (CodeRabbit, PR #291 — Major.) */}
      <div style={{ display:"flex", gap:0, padding:"0 13px 10px", borderBottom:"1px solid rgba(255,255,255,.05)", marginBottom:4, marginTop:8, overflowX:"auto" }}>
        {/* flex:"0 0 auto" + nowrap, NOT flex:1. The container is overflowX:auto,
            but a flex:1 item SHRINKS before its container ever scrolls — so with
            six tabs the labels compress and "Refill History" wraps on a 430px
            phone instead of the strip scrolling. Adding the sixth tab is what
            made this reachable. (CodeRabbit, PR #332.) */}
        {viewTabs.map(([key, label]) => {
          const badge = key === "hub1refill" ? (hubBadges.hub1 || 0) : key === "clothing" ? (hubBadges.hub2 || 0) : sectionTabLoc[key] ? (hubBadges[sectionTabLoc[key]] || 0) : 0;
          return (
            <div key={key} onClick={() => setTab(key)}
                 style={{ flex:"0 0 auto", whiteSpace:"nowrap", padding:"10px 11px", fontSize:12, fontWeight:600, textAlign:"center", cursor:"pointer", borderBottom:"2px solid " + (tab===key ? "#4A7FFF" : "transparent"), color: tab===key ? "#4A7FFF" : "rgba(255,255,255,.35)" }}>
              {label}{badge > 0 && ` ${badge}`}
            </div>
          );
        })}
      </div>
      <div style={{ padding:"1.5rem" }}>
        {content}
      </div>
    </div>
  );
}

// ─── RETURNS VIEW ────────────────────────────────────────────────────────────
const RETURN_REASONS = ["Too Small", "Too Big", "Wrong Item", "Other"];

function ReturnsView({ orders, products = [], onExit }) {
  const [search,      setSearch]      = useState("");
  const [expandedId,  setExpandedId]  = useState(null);
  const [failure,     setFailure]     = useState(null);  // { orderId, kind, message } — a return that did NOT ledger
  const [retFilter,   setRetFilter]   = useState("all"); // all | toreturn | returned
  const returnsLog = useReturnsLog();
  const todayDate  = getSADateString();
  // Desktop workspace gate (>=1024px). Mobile keeps the single column.
  const isWide = !useIsNarrow(1024);

  // Ready/Collected orders from the last 3 days (Phase 10). DayCollapsible
  // buckets these into Today / Yesterday / 2 days ago. SA-time slices match
  // the convention used elsewhere in the file (+2h shift before slicing).
  const last3DaysOrders = useMemo(() => {
    const allowed = new Set([todayDate, getSAPastDateString(1), getSAPastDateString(2)]);
    return orders
      .filter(o => {
        if (o.status !== STATUS.READY && o.status !== STATUS.COLLECTED) return false;
        const ts = o.readyAt || o.updatedAt;
        if (!ts) return false;
        const saDate = new Date(new Date(ts).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
        return allowed.has(saDate);
      })
      .sort((a, b) => tsMs(b.readyAt || b.updatedAt) - tsMs(a.readyAt || a.updatedAt));
  }, [orders, todayDate]);

  // Composite `${SA-date}::${orderNumber}` set of already-returned orders. NOT a
  // bare orderNumber set: numbers reset daily, so a bare set flags every later
  // day's same-numbered SALE as "Returned" (the false-positive bug). Matched
  // per-order below via orderSaleDate(order).
  const returnedKeys = useMemo(() => returnedCompositeKeySet(returnsLog), [returnsLog]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return last3DaysOrders;
    // A number finds the customer orders WITH that number — newest first,
    // open first (utils/orderNumberLookup.js, Junid 26 Nov 2026) — not every
    // key that happens to contain the digits. Anything else searches by name.
    if (parseTypedOrderNumber(q)) return rankOrdersForNumber(last3DaysOrders, q, { nowMs: serverNowMs() });
    return last3DaysOrders.filter(o => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q));
  }, [last3DaysOrders, search]);

  // R1 (stock-integrity) — a confirmed return MOVES THE LEDGER, not just the log.
  // The dispatch wrote a deterministic disp_ transfer (hub→shop); its id is
  // reconstructible from the order, so we reverse EXACTLY that movement
  // (shop→origin hub, same qty/size) — and ONLY when it exists. Orders whose
  // dispatch never transferred (pre-fix leaks, hubC, legacy) are logged
  // ledgered:false instead of guessing a move that would corrupt a hub cell.
  // returns_log keeps its role as the human report feed, now enriched with
  // productId/qty/ledgered so it can always be audited against the ledger.
  // RETAINED, NOT WIRED (2026-07-29, owner). The Returns list still renders and
  // returns_log still feeds Insights, but no UI calls this: nothing goes back to
  // a hub any more — sneakers never left it, and clothing that reaches the shop
  // stays as shop stock. Kept whole (with resolveReturnDestination, the disp_
  // reversal and logReturn) because "returning to a hub" is a policy that could
  // come back, and re-deriving this reversal logic from scratch — including the
  // date-scoped disp_ id and the negative-tolerant reversal — would be a far
  // bigger job than re-attaching a button. Do not delete as dead code.
  // eslint-disable-next-line no-unused-vars
  const submitReturn = async (order) => {
    const scrub = (s) => s.replace(/[.#$[\]/\s:]/g, "_");
    const dispId = scrub(`disp_${order.id}_${order.createdAt || ""}`);
    const retId  = scrub(`ret_${order.id}_${order.createdAt || ""}`);
    let ledgered = false;
    let ledgerNote = "no_dispatch_transfer";
    let failMsg = null;          // set → surfaced in the UI; card stays actionable
    let failKind = "error";      // "error" (retryable write fail) | "notice" (route by hand)
    try {
      const dispSnap = await get(ref(database, `stock_movements/${dispId}`));
      const disp = dispSnap.val();
      if (disp && disp.type === "transfer_out" && disp.from && disp.to) {
        // PRIMARY — reverse the recorded dispatch EXACTLY (shop→origin hub, same
        // qty/size). The unit demonstrably left the shop, so the shop cell may
        // legitimately pass through negative (allowNegative; the rule now permits
        // a transfer_out leg to go negative, matching sold/return).
        const res = await applyMovement({
          type: "transfer_out",
          productId: disp.productId,
          size: disp.size,            // the size that actually shipped (incl. substitutions)
          qty: disp.qty || 1,
          from: disp.to,              // shop the parcel was sent to…
          to: disp.from,              // …back to the hub the dispatch debited
          actorRole: "warehouse",
          reason: "order return (reverses dispatch)",
          link: { orderId: order.id, reverses: dispId },
          ts: serverNowIso(),
          movementId: retId,
          allowNegative: true,
        });
        if (res?.ok) { ledgered = true; ledgerNote = res.idempotent ? "already_reversed" : "reversed"; }
        else {
          ledgerNote = `reverse_failed:${res?.reason || "unknown"}`;
          failMsg = `Stock NOT returned (${res?.reason || "write failed"}). Not marked returned — tap Confirm again to retry.`;
        }
      } else {
        // FALLBACK — no recorded dispatch transfer to reverse. Resolve intent.
        // Read the product's stored category (orders don't carry it) so kids sneaker
        // sizes 26–35 aren't misread as clothing by the size-based classifier.
        const prod = resolveProductById(order.productId);
        const dest = resolveReturnDestination(order, prod?.category);
        if (dest.mode === "stay") {
          // Clothing / accessory / perfume: never a tracked hub→shop transfer, so
          // there is nothing to reverse in the hub ledger. Processed successfully.
          ledgered = true;
          ledgerNote = `no_transfer_needed:${dest.reason}`;
        } else if (isFootwearLine(prod, order.sentSize ?? order.size)) {
          // ── FOOTWEAR NOW SELLS FROM THE HUB (2026-07-29) ───────────────────
          // Send writes no transfer, so a return has NOTHING to reverse — the
          // stock never left the hub's books. This is the normal, expected path
          // for a shoe that came back, not an error: the pair physically goes
          // to the shelf and the ledger was already correct.
          //
          // This branch REPLACES the old "no dispatch to reverse — restock by
          // hand via Lightspeed" warning, which would now fire on every single
          // returned sneaker and train staff to ignore it.
          ledgered = true;
          ledgerNote = "footwear_no_transfer_to_reverse";
        } else {
          // Non-footwear with no disp_ record — do NOT fire a phantom hub credit
          // (would hide a shortage). Surface it for manual routing; the recon pass
          // restocks the backlog honestly.
          ledgerNote = "no_dispatch_transfer";
          failKind = "notice";
          const where = dest.originHub ? (HUB_LABELS[dest.originHub] || dest.originHub) : "its origin hub";
          failMsg = `No recorded dispatch to reverse. Restock this shoe to ${where} by hand (Lightspeed) — not marked returned.`;
        }
      }
    } catch (err) {
      ledgerNote = `reverse_failed:${String(err?.message || err).slice(0, 60)}`;
      failMsg = `Return error — stock not moved. Not marked returned.`;
    }
    logReturn({
      timestamp:   serverNowIso(),
      date:        todayDate,
      orderNumber: order.id,
      productName: order.productName,
      productId:   order.productId || null,
      qty:         order.qty || 1,
      size:        order.size,
      customerName:order.customerName,
      reason:      null,
      placedAtHub: hubOfRecord(currentNetwork(), order, "hub1"),
      destShop: order.destShop ?? null,
      ledgered,
      ledgerNote,
    });
    if (failMsg) {
      // Keep the card expanded so the operator sees the reason and can act/retry.
      setFailure({ orderId: order.id, kind: failKind, message: failMsg });
    } else {
      setFailure(f => (f && f.orderId === order.id ? null : f));
      setExpandedId(null);
    }
  };

  // Returned-state test + derived lists for the filter chips.
  const isRet = (o) => returnedKeys.has(`${orderSaleDate(o)}::${o.id}`);
  const returnedCount = filtered.filter(isRet).length;
  const toReturnCount = filtered.length - returnedCount;
  const viewList = retFilter === "returned" ? filtered.filter(isRet)
                 : retFilter === "toreturn" ? filtered.filter(o => !isRet(o))
                 : filtered;

  // Search box (icon + input) — sits in the header on desktop, in the body on mobile.
  const searchEl = (
    <div style={{ position:"relative", width:"100%", maxWidth: isWide ? 300 : 560 }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)", opacity:.4 }}><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/></svg>
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search order # or customer…"
        style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.14)", borderRadius:11, color:"#fff", fontSize:13.5, padding:"10px 12px 10px 36px", outline:"none" }}/>
    </div>
  );

  // Filter chips with live counts.
  const filterEl = (
    <div style={{ display:"flex", gap:7, marginBottom:16, flexWrap:"wrap" }}>
      {[["all","All",filtered.length],["toreturn","To return",toReturnCount],["returned","Returned",returnedCount]].map(([key,label,n]) => {
        const on = retFilter === key;
        return (
          <button key={key} onClick={() => setRetFilter(key)}
            style={{ display:"inline-flex", alignItems:"center", gap:7, padding:"7px 13px", borderRadius:999, fontSize:12.5, fontWeight:700, cursor:"pointer",
                     background: on ? "rgba(74,127,255,.16)" : "rgba(255,255,255,.03)",
                     border: "1px solid " + (on ? "rgba(74,127,255,.45)" : "rgba(255,255,255,.1)"),
                     color: on ? "#9DBCFF" : "rgba(233,238,255,.55)" }}>
            {label}
            <span style={{ fontSize:11, fontWeight:800, minWidth:18, textAlign:"center", borderRadius:999, padding:"1px 6px", fontVariantNumeric:"tabular-nums",
                           background: on ? "rgba(74,127,255,.3)" : "rgba(255,255,255,.06)", color: on ? "#fff" : "rgba(233,238,255,.5)" }}>{n}</span>
          </button>
        );
      })}
    </div>
  );

  const failureEl = failure ? (
    <div role="alert" style={{ marginBottom:16, padding:"11px 14px", borderRadius:12, fontSize:12.5, lineHeight:1.5, display:"flex", gap:10, alignItems:"flex-start",
        background: failure.kind === "notice" ? "rgba(245,158,11,.1)" : "rgba(239,68,68,.1)",
        border: "1px solid " + (failure.kind === "notice" ? "rgba(245,158,11,.35)" : "rgba(239,68,68,.35)"),
        color: failure.kind === "notice" ? "#FBBF24" : "#F87171" }}>
      <span style={{ flex:1 }}><strong>#{failure.orderId}</strong> — {failure.message}</span>
      <span onClick={() => setFailure(null)} style={{ cursor:"pointer", opacity:.7, fontWeight:700 }}>×</span>
    </div>
  ) : null;

  // Purpose-built return card — product photo, order/size/customer, status, and a
  // confirm panel that spells out exactly what the reversal does.
  const returnCard = (order) => {
    const isReturned = isRet(order);
    const isExpanded = expandedId === order.id;
    return (
      <div style={{ background:"rgba(255,255,255,.024)", border: isReturned ? "1px solid rgba(74,222,128,.28)" : isExpanded ? "1px solid rgba(74,127,255,.5)" : "1px solid rgba(255,255,255,.08)", borderRadius:16, overflow:"hidden", transition:"border-color .18s, box-shadow .18s", boxShadow: isExpanded ? "0 18px 44px -26px rgba(74,127,255,.55)" : "none", opacity: isReturned ? .78 : 1 }}>
        <div style={{ display:"flex", alignItems:"center", gap:13, padding:14 }}>
          <ProductPhoto productId={order.productId} product={liveProductOf(products, order.productId)} url={order.productPhotoUrl} photo={order.productPhoto} size={52} radius={11}/>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <span className="ret-siri" style={{ fontSize:14, fontWeight:800, letterSpacing:".04em", fontVariantNumeric:"tabular-nums" }}>#{order.id}</span>
              <span style={{ fontSize:9.5, fontWeight:700, color:"rgba(233,238,255,.4)", textTransform:"uppercase", letterSpacing:".07em" }}>{order.status === STATUS.COLLECTED ? "Collected" : "Ready"}</span>
            </div>
            <div style={{ fontSize:14, fontWeight:600, color:"#fff", marginTop:3, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{order.productName}</div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:6, minWidth:0 }}>
              <span style={{ flexShrink:0, fontSize:11, fontWeight:700, color:"#cfe0ff", background:"rgba(74,127,255,.12)", border:"1px solid rgba(74,127,255,.25)", borderRadius:7, padding:"2px 8px" }}>Size <SizeTag item={order} size={order.size}/></span>
              <span style={{ fontSize:11.5, color:"rgba(233,238,255,.5)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", minWidth:0 }}>{order.customerName || "—"}</span>
            </div>
          </div>
          <div style={{ flexShrink:0 }}>
            {isReturned ? (
              <span style={{ display:"inline-flex", alignItems:"center", gap:5, color:"#4ADE80", fontSize:12, fontWeight:700, background:"rgba(74,222,128,.12)", border:"1px solid rgba(74,222,128,.3)", borderRadius:999, padding:"5px 13px" }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                Returned
              </span>
            ) : (
              // The "Log Return" action is GONE (owner, 2026-07-29): nothing goes
              // back to a hub, so there is nothing to log. Leaving the button
              // while its confirm panel says "nothing to send back" was the worst
              // of both — a control that opens onto a dead end. The row is now
              // read-only history. submitReturn and the whole reversal path stay
              // in the file, deliberately unwired; see the note on submitReturn.
              <span style={{ display:"inline-flex", alignItems:"center", gap:5, color:"rgba(233,238,255,.4)", fontSize:11.5, fontWeight:600, background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.08)", borderRadius:999, padding:"5px 12px", whiteSpace:"nowrap" }}>
                Stock stays put
              </span>
            )}
          </div>
        </div>
        {/* ── RETURN ACTION REMOVED (2026-07-29, owner) ─────────────────────
            Nothing goes back to a hub, so there is nothing to return:
              • SNEAKERS were never transferred to the shop — the stock stayed
                booked at the hub, so a pair coming back has nothing to reverse.
              • CLOTHING that reaches the shop STAYS there as shop stock.
            Both the "Log Return" button and its confirm panel are gone; the row
            is read-only history now.

            THE CODE IS DELIBERATELY RETAINED — submitReturn, the date-scoped
            disp_ reversal, resolveReturnDestination, logReturn and the
            returns_log feed are untouched, and the Returns list still renders.
            See the note on submitReturn. This is a UI change, not a rebuild. */}
      </div>
    );
  };

  const listEl = (
    <DayCollapsible
      sectionKey="returns"
      items={viewList}
      columns={isWide ? 2 : 1}
      dateOf={(o) => o.readyAt || o.updatedAt}
      emptyMessage={
        last3DaysOrders.length === 0
          ? "No orders marked Ready or Collected in the last 3 days."
          : retFilter === "returned" ? "Nothing returned in this window yet."
          : retFilter === "toreturn" ? "Everything in view has been returned."
          : "No orders match your search."
      }
      renderItem={returnCard}
    />
  );

  const body = (
    <>
      <style>{`
        .ret-siri{background:linear-gradient(90deg,#6e7bff,#5d8bff,#8a6dff,#7f5af0,#8a6dff,#5d8bff,#6e7bff);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent;animation:retSiri 4s linear infinite}
        @keyframes retSiri{from{background-position:0 0}to{background-position:300% 0}}
        @media (prefers-reduced-motion: reduce){.ret-siri{animation:none}}
      `}</style>
      {failureEl}{filterEl}{listEl}
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px). Mobile keeps the single column below. ──
  if (isWide) {
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:10 }}>&larr; Exit</button>
          <div style={{ display:"flex", alignItems:"center", gap:10, background:"rgba(74,127,255,.1)", border:"1px solid rgba(74,127,255,.32)", borderRadius:11, padding:"10px 12px" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#9DBCFF" strokeWidth="2" strokeLinecap="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/></svg>
            <div style={{ fontSize:13.5, fontWeight:800, color:"#cfe0ff" }}>Returns</div>
          </div>
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: toReturnCount ? "#9DBCFF" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{toReturnCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>To return</div>
            </div>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: returnedCount ? "#4ADE80" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{returnedCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>Returned</div>
            </div>
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 18px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)", display:"flex", alignItems:"center", gap:24 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>Returns</div>
              <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>Find a recent sale, then confirm — it reverses the dispatch and restocks the item.</div>
            </div>
            {searchEl}
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"20px 30px 48px" }}>
            <div style={{ maxWidth:1160, margin:"0 auto" }}>
              {body}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* TOP BAR */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 10px" }}>
        <div onClick={onExit} style={{ color:"#4A7FFF", fontSize:13, fontWeight:500, cursor:"pointer" }}>← Exit</div>
        <div style={{ display:"flex", alignItems:"center", gap:5 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/></svg>
          <div style={{ fontSize:13, fontWeight:600, color:"#fff" }}>RETURNS</div>
        </div>
        <div style={{ fontSize:10, color:"rgba(255,255,255,.4)" }}>{last3DaysOrders.length} done</div>
      </div>

      <div style={{ padding:"1.25rem" }}>
        <div style={{ marginBottom:14 }}>{searchEl}</div>
        {body}
      </div>
    </div>
  );
}

// ─── INSIGHTS: HELPERS ───────────────────────────────────────────────────────
function periodStart(p) {
  // Server-anchored: these boundaries are compared against stored (server-stamped)
  // timestamps, so a wrong device clock would silently shift every Insights window.
  const d = new Date(serverNowMs());
  if (p === "today") { d.setHours(0,0,0,0); }
  if (p === "week")  { d.setDate(d.getDate() - ((d.getDay()+6)%7)); d.setHours(0,0,0,0); }
  if (p === "month") { d.setDate(1); d.setHours(0,0,0,0); }
  if (p === "year")  { d.setMonth(0,1); d.setHours(0,0,0,0); }
  return d.toISOString();
}
/*@lifted core31: groupCount, INSIGHT_ACTION (engine/core.jsx)*/

function InsightStatCard({ icon, label, value, color=BLUE, sub, photoEl }) {
  return (
    <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.25rem", boxShadow:GLOW }}>
      <div style={{ fontSize:"1.5rem", marginBottom:"0.25rem" }}>{photoEl || icon}</div>
      <div style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"2.2rem", color, lineHeight:1, letterSpacing:"0.02em" }}>{value}</div>
      {sub && <div style={{ color:"#888", fontSize:"0.75rem", marginTop:"0.2rem" }}>{sub}</div>}
      <div style={{ color:"#555", fontSize:"0.72rem", marginTop:"0.3rem", textTransform:"uppercase", letterSpacing:"0.05em" }}>{label}</div>
    </div>
  );
}

function InsightBarChart({ items, color=BLUE, emptyMsg="No data yet", photoMap }) {
  if (!items.length) return <div style={{ color:"rgba(233,238,255,.3)", textAlign:"center", padding:"2rem", fontSize:"0.9rem" }}>{emptyMsg}</div>;
  const max = Math.max(...items.map(i=>i.value), 1);
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
      {items.map(({ label, value }, idx) => {
        const lookupName = label.includes(" — Size ") ? label.split(" — Size ")[0] : label;
        return (
          <div key={label}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6, gap:8 }}>
              <div style={{ display:"flex", alignItems:"center", gap:9, flex:1, minWidth:0 }}>
                {idx < 3 && <span style={{ fontSize:10, fontWeight:800, color:"rgba(233,238,255,.3)", fontVariantNumeric:"tabular-nums", width:12 }}>{idx+1}</span>}
                {photoMap && <ProductThumb name={lookupName} photoMap={photoMap} size={28} />}
                <span style={{ color:"#e7ecff", fontSize:12.5, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{label}</span>
              </div>
              <span style={{ fontWeight:800, color:"#fff", fontSize:12.5, flexShrink:0, fontVariantNumeric:"tabular-nums" }}>{value}</span>
            </div>
            <div style={{ background:"rgba(255,255,255,.05)", borderRadius:5, height:8 }}>
              <div style={{ background:`linear-gradient(90deg, ${color}, ${color}cc)`, borderRadius:5, height:8, width:`${Math.max(3,(value/max)*100)}%`, transition:"width .5s cubic-bezier(.2,.7,.2,1)" }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
/*@lifted core32: _MONTHS (engine/core.jsx)*/

function InsightsDatePicker({ mode, setMode, dateStr, setDateStr }) {/*@lifted useInsightsDateEngine (engine/insightsDate.jsx)*/
  const {
    navigate,
  } = useInsightsDateEngine({ mode, setMode, dateStr, setDateStr });/*@back*/

  const base = dateStrToLocal(dateStr);
  let displayLabel = "";
  if (mode === "week") {
    const dow    = (base.getDay() + 6) % 7;
    const monday = new Date(base); monday.setDate(base.getDate() - dow);
    const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
    const fmt    = (d) => `${d.getDate()} ${_MONTHS[d.getMonth()].slice(0,3)}`;
    displayLabel = `${fmt(monday)} – ${fmt(sunday)} ${sunday.getFullYear()}`;
  } else if (mode === "month") {
    displayLabel = `${_MONTHS[base.getMonth()]} ${base.getFullYear()}`;
  } else if (mode === "year") {
    displayLabel = `${base.getFullYear()}`;
  }

  const modeBtn = (key) => ({
    ...(mode===key ? tabOn : tabOff),
    padding:"0.45rem 1rem", minHeight:"44px",
  });
  const navBtn = {
    background:CARD, border:BORDER, borderRadius:"8px",
    color:"#888", cursor:"pointer", fontSize:"1rem",
    padding:"0.4rem 0.75rem", minHeight:"44px", minWidth:"44px",
    display:"flex", alignItems:"center", justifyContent:"center",
  };

  return (
    <div style={{ background:BG, borderBottom:"1px solid rgba(60,110,255,.08)", padding:"0.75rem 1.5rem" }}>
      {/* Mode toggle */}
      <div style={{ display:"flex", gap:"0.4rem", marginBottom:"0.65rem", flexWrap:"wrap" }}>
        {[["day","Day"],["week","Week"],["month","Month"],["year","Year"],["all","All Time"]].map(([k, label]) => (
          <button key={k} onClick={() => setMode(k)} style={modeBtn(k)}>
            {label}
          </button>
        ))}
      </div>
      {/* Navigator — hidden in All Time mode (no period to advance/anchor). */}
      {mode === "all" ? (
        <div style={{ textAlign:"center", color:"#fff", fontWeight:"600", fontSize:"0.95rem", padding:"0.5rem 0", letterSpacing:"0.04em" }}>
          All Time
        </div>
      ) : (
        <div style={{ display:"flex", alignItems:"center", gap:"0.5rem" }}>
          <button onClick={() => navigate(-1)} style={navBtn}>◀</button>
          {mode === "day" ? (
            <input
              type="date"
              value={dateStr}
              onChange={e => e.target.value && setDateStr(e.target.value)}
              style={{
                flex:1, background:"#1a1a1a", border:"1px solid #333", borderRadius:"8px",
                color:"#fff", fontSize:"0.95rem", padding:"0.5rem 0.75rem",
                minHeight:"44px", outline:"none", colorScheme:"dark",
              }}
            />
          ) : (
            <div style={{ flex:1, textAlign:"center", color:"#fff", fontWeight:"600", fontSize:"0.95rem", padding:"0.5rem 0" }}>
              {displayLabel}
            </div>
          )}
          <button onClick={() => navigate(1)} style={navBtn}>▶</button>
        </div>
      )}
    </div>
  );
}

// ─── INSIGHTS: OVERVIEW TAB ───────────────────────────────────────────────────
// Trend chart — 1–2 aligned series (area for the first, line for the rest),
// recessive grid, a legend, and a hover crosshair whose tooltip lists every
// series. One y-axis (both series are the same unit: order counts).
function InsightTrendChart({ labels, series, height = 180 }) {
  const [hi, setHi] = useState(null);
  if (!labels || labels.length === 0) return <div style={{ color: "rgba(233,238,255,.3)", textAlign: "center", padding: "2.5rem 1rem", fontSize: 13 }}>No sales in this period.</div>;
  const W = 620, H = 150, PL = 6, PR = 6, PT = 10, PB = 8;
  const iw = W - PL - PR, ih = H - PT - PB;
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap(s => s.data));
  const X = i => (n === 1 ? PL + iw / 2 : PL + (i / (n - 1)) * iw);
  const Y = v => PT + ih - (v / max) * ih;
  const built = series.map(s => {
    const pts = s.data.map((v, i) => [X(i), Y(v)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const area = s.fill ? `M ${pts[0][0].toFixed(1)} ${(PT + ih).toFixed(1)} ` + pts.map(p => `L ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ") + ` L ${pts[n - 1][0].toFixed(1)} ${(PT + ih).toFixed(1)} Z` : null;
    return { ...s, pts, line, area };
  });
  const labelIdx = n <= 7 ? labels.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  return (
    <div>
      {series.length > 1 && (
        <div style={{ display: "flex", gap: 14, marginBottom: 10 }}>
          {series.map(s => <span key={s.name} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: "rgba(233,238,255,.6)" }}><span style={{ width: 9, height: 9, borderRadius: 3, background: s.color }} />{s.name}</span>)}
        </div>
      )}
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={height} preserveAspectRatio="none" style={{ display: "block", overflow: "visible" }}>
          <defs>{built.map((s, si) => s.area && <linearGradient key={si} id={`itg${si}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity="0.3" /><stop offset="100%" stopColor={s.color} stopOpacity="0" /></linearGradient>)}</defs>
          {[0.5, 1].map((f, i) => <line key={i} x1={PL} x2={W - PR} y1={PT + ih - f * ih} y2={PT + ih - f * ih} stroke="rgba(255,255,255,.06)" strokeWidth="1" />)}
          {built.map((s, si) => s.area && <path key={si} d={s.area} fill={`url(#itg${si})`} />)}
          {built.map((s, si) => <path key={si} d={s.line} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={s.fill ? 1 : 0.85} />)}
          {hi !== null && <line x1={X(hi)} x2={X(hi)} y1={PT} y2={PT + ih} stroke="rgba(255,255,255,.2)" strokeWidth="1" />}
          {hi !== null && built.map((s, si) => <circle key={si} cx={s.pts[hi][0]} cy={s.pts[hi][1]} r="4" fill="#fff" stroke={s.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
          {labels.map((d, i) => { const bw = iw / Math.max(1, n); return <rect key={i} x={X(i) - bw / 2} y={PT} width={bw} height={ih} fill="transparent" onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(null)} style={{ cursor: "crosshair" }} />; })}
        </svg>
        <div style={{ position: "relative", height: 14, marginTop: 4 }}>
          {labelIdx.map(i => <span key={i} style={{ position: "absolute", left: `${(X(i) / W) * 100}%`, transform: "translateX(-50%)", fontSize: 9.5, color: "rgba(233,238,255,.35)", whiteSpace: "nowrap" }}>{labels[i]}</span>)}
        </div>
        {hi !== null && (
          <div style={{ position: "absolute", top: -6, left: `${(X(hi) / W) * 100}%`, transform: "translate(-50%,-100%)", pointerEvents: "none", background: "rgba(10,14,24,.96)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 8, padding: "6px 10px", whiteSpace: "nowrap", fontSize: 11, boxShadow: "0 8px 20px rgba(0,0,0,.5)", minWidth: 120 }}>
            <div style={{ color: "rgba(233,238,255,.5)", marginBottom: 4 }}>{labels[hi]}</div>
            {series.map(s => <div key={s.name} style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 2 }}><span style={{ width: 7, height: 7, borderRadius: 2, background: s.color }} /><span style={{ color: "rgba(233,238,255,.6)" }}>{s.name}</span><b style={{ color: "#fff", marginLeft: "auto", paddingLeft: 14, fontVariantNumeric: "tabular-nums" }}>{s.data[hi]}</b></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

function InsightOverviewTab({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category = "both" }) {/*@lifted useInsightOverviewEngine (engine/insightsOverview.jsx)*/
  const {
    periodLog, filteredReturns, netSales, oosLog, topProd, hourData, topHour, topProducts, series, deltas, pct, lostPct, maxHour,
  } = useInsightOverviewEngine({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category });/*@back*/
  const GLASS_STOCK = { background: "rgba(255,255,255,.022)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 16 };

  const kpi = (color, glyph, value, label, sub, dv, goodUp) => {
    const show = deltas && dv !== null && dv !== 0;
    const good = (dv > 0) === goodUp;
    return (
      <div style={{ ...GLASS_STOCK, padding: "15px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 9 }}>
          <span style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 11, display: "grid", placeItems: "center", background: `${color}22`, border: `1px solid ${color}55`, color, overflow: "hidden" }}>{glyph}</span>
          <div style={{ fontSize: 30, fontWeight: 800, color: "#fff", letterSpacing: "-.02em", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
          {show && <span style={{ marginLeft: "auto", fontSize: 11.5, fontWeight: 800, color: good ? "#4ADE80" : "#F87171", fontVariantNumeric: "tabular-nums" }}>{dv > 0 ? "▲" : "▼"} {Math.abs(dv)}%</span>}
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff" }}>{label}</div>
        <div style={{ fontSize: 10.5, color: "rgba(233,238,255,.4)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}{deltas ? " · vs prev" : ""}</div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* KPI tiles */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(158px, 1fr))", gap: 12 }}>
        {kpi("#4ADE80", <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" /><line x1="3" y1="6" x2="21" y2="6" /><path d="M16 10a4 4 0 01-8 0" /></svg>, netSales.length, "Net Sales", "Ready − Returns", pct(netSales.length, deltas?.net), true)}
        {kpi("#F87171", <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg>, oosLog.length, "Out of Stock", filterLabel, pct(oosLog.length, deltas?.oos), false)}
        {kpi("#4A7FFF", <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 102.13-9.36L1 10" /></svg>, filteredReturns.length, "Returns", filterLabel, pct(filteredReturns.length, deltas?.ret), false)}
        <div style={{ ...GLASS_STOCK, padding: "15px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 9 }}>
            <span style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 11, display: "grid", placeItems: "center", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.12)", overflow: "hidden" }}>
              {topProd ? <ProductThumb name={topProd.label} photoMap={productPhotoMap} size={40} /> : <ProductIcon size={20} />}
            </span>
            <div style={{ fontSize: 30, fontWeight: 800, color: "#fff", letterSpacing: "-.02em", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{topProd?.value || "—"}</div>
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff" }}>Top Product</div>
          <div style={{ fontSize: 10.5, color: "rgba(233,238,255,.4)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{topProd?.label || "No orders yet"}</div>
        </div>
      </div>

      {/* Insight strip — demand lost to out-of-stock. */}
      {oosLog.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 13, padding: "13px 16px", borderRadius: 14, background: "linear-gradient(90deg, rgba(248,113,113,.12), rgba(255,255,255,.02))", border: "1px solid rgba(248,113,113,.3)" }}>
          <span style={{ width: 34, height: 34, flexShrink: 0, borderRadius: 10, display: "grid", placeItems: "center", background: "rgba(248,113,113,.16)", border: "1px solid rgba(248,113,113,.4)", color: "#F87171" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>Lost to out-of-stock</div>
            <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.55)" }}><b style={{ color: "#F87171" }}>{oosLog.length}</b> orders couldn't be filled — that's <b style={{ color: "#fff" }}>{lostPct}%</b> of demand this period.</div>
          </div>
        </div>
      )}

      {/* Sales vs OOS trend (hero) */}
      <div style={{ ...GLASS_STOCK, padding: "16px 17px 12px" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff" }}>Sales vs out-of-stock <span style={{ color: "rgba(233,238,255,.4)", fontWeight: 600 }}>· {filterLabel}</span></div>
          <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.5)" }}>{netSales.length} sold{topHour ? ` · peak ${topHour.label.toUpperCase()}` : ""}</div>
        </div>
        <InsightTrendChart labels={series.labels} series={[
          { name: "Net sales", color: "#4A7FFF", data: series.sales, fill: true },
          { name: "Out of stock", color: "#F87171", data: series.oos },
        ]} />
      </div>

      {/* Top products + busiest hours */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
        <div style={{ ...GLASS_STOCK, padding: "16px 17px" }}>
          <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff", marginBottom: 12 }}>Top products</div>
          <InsightBarChart items={topProducts} color={BLUE} emptyMsg="No sales yet" photoMap={productPhotoMap} />
        </div>
        <div style={{ ...GLASS_STOCK, padding: "16px 17px" }}>
          <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff", marginBottom: 14 }}>Busiest hours</div>
          {hourData.length === 0 ? <div style={{ color: "rgba(233,238,255,.3)", textAlign: "center", padding: "1.5rem", fontSize: 13 }}>No sales yet.</div> : (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 5, height: 120 }}>
              {hourData.map((h, i) => {
                const peak = topHour && h.label === topHour.label;
                return (
                  <div key={i} title={`${h.label} · ${h.value}`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5, minWidth: 0 }}>
                    <div style={{ fontSize: 9, color: peak ? "#9DBCFF" : "rgba(233,238,255,.35)", fontWeight: 700 }}>{h.value}</div>
                    <div style={{ width: "100%", height: `${Math.max(4, (h.value / maxHour) * 92)}px`, borderRadius: "4px 4px 2px 2px", background: peak ? "linear-gradient(180deg,#6A9FFF,#4A7FFF)" : "rgba(74,127,255,.35)" }} />
                    <div style={{ fontSize: 8.5, color: "rgba(233,238,255,.3)", whiteSpace: "nowrap" }}>{h.label}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent activity */}
      <div style={{ ...GLASS_STOCK, padding: "16px 17px" }}>
        <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff", marginBottom: 10 }}>Recent activity <span style={{ color: "rgba(233,238,255,.35)", fontWeight: 600 }}>· {filterLabel}</span></div>
        {periodLog.length === 0
          ? <div style={{ color: "rgba(233,238,255,.3)", textAlign: "center", padding: "1.5rem", fontSize: 13 }}>No activity in this period.</div>
          : periodLog.slice(0, 30).map((e, i) => {
              const ac = INSIGHT_ACTION[e.action] || { color: "#888", bg: "rgba(255,255,255,.06)", label: e.action };
              return (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderTop: i ? "1px solid rgba(255,255,255,.06)" : "none" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <ProductThumb name={e.productName} productId={e.productId} photoMap={productPhotoMap} size={34} />
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontWeight: 600, color: "#fff", fontSize: "0.88rem" }}>{e.productName}</span>
                      <span style={{ color: "rgba(233,238,255,.35)", marginLeft: "0.4rem", fontSize: "0.78rem" }}>Sz {e.size}</span>
                      <span style={{ marginLeft: "0.4rem", background: ac.bg, color: ac.color, borderRadius: "999px", padding: "1px 8px", fontSize: "0.7rem", fontWeight: 700 }}>{ac.label}</span>
                    </div>
                  </div>
                  <div style={{ color: "rgba(233,238,255,.35)", fontSize: "0.72rem", whiteSpace: "nowrap", flexShrink: 0 }}>
                    #{e.orderNumber} · {new Date(e.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              );
            })}
      </div>
    </div>
  );
}

// ─── INSIGHTS: PRODUCT SEARCH TAB ────────────────────────────────────────────
function InsightProductSearchTab({ log, productPhotoMap, filterStart, filterEnd, category = "both" }) {/*@lifted useInsightSearchEngine (engine/insightsSearch.jsx)*/
  const {
    query, setQuery, filtered, productCounts, sizeCounts,
  } = useInsightSearchEngine({ log, productPhotoMap, filterStart, filterEnd, category });/*@back*/

  return (
    <div>
      <div style={{ display:"flex", gap:"0.75rem", marginBottom:"1rem", flexWrap:"wrap" }}>
        <input placeholder="Search product name…" value={query} onChange={e=>setQuery(e.target.value)}
          style={{ ...inputStyle, flex:1, minWidth:"180px" }} />
      </div>
      {query.trim() && (
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"1rem", marginBottom:"1rem" }}>
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.25rem" }}>
            <div style={{ fontWeight:"700", marginBottom:"0.75rem", color:"#fff", fontSize:"0.9rem" }}>Orders by Product</div>
            <InsightBarChart items={productCounts} color={BLUE} emptyMsg="No orders found" photoMap={productPhotoMap} />
          </div>
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.25rem" }}>
            <div style={{ fontWeight:"700", marginBottom:"0.75rem", color:"#fff", fontSize:"0.9rem" }}>Size Breakdown</div>
            <InsightBarChart items={sizeCounts} color="#4A7FFF" emptyMsg="No orders found" />
          </div>
        </div>
      )}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.25rem" }}>
        <div style={{ fontWeight:"700", marginBottom:"0.75rem", color:"#fff", fontSize:"0.9rem" }}>
          Order History {query?`· "${query}"`:""}
          <span style={{ color:"#555", marginLeft:"0.5rem", fontWeight:"400", fontSize:"0.8rem" }}>{filtered.length} entries</span>
        </div>
        {filtered.length===0
          ? <div style={{ color:"#444", textAlign:"center", padding:"2rem", fontSize:"0.9rem" }}>No orders found</div>
          : <div style={{ maxHeight:"420px", overflowY:"auto" }}>
              {filtered.map((e,i)=>{
                const ac=INSIGHT_ACTION[e.action]||{color:"#666",bg:"#333",label:e.action};
                return (
                  <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"0.5rem 0", borderBottom:"1px solid rgba(60,110,255,.08)" }}>
                    <div style={{ display:"flex", alignItems:"center", gap:"0.45rem" }}>
                      <ProductThumb name={e.productName} productId={e.productId} photoMap={productPhotoMap} size={32} />
                      <div>
                        <span style={{ fontWeight:"600", color:"#fff", fontSize:"0.85rem" }}>{e.productName}</span>
                        <span style={{ color:"#555", fontSize:"0.78rem", marginLeft:"0.4rem" }}>Sz {e.size}</span>
                        <span style={{ marginLeft:"0.4rem", background:ac.bg, color:ac.color, borderRadius:"999px", padding:"1px 7px", fontSize:"0.7rem", fontWeight:"600" }}>{ac.label}</span>
                      </div>
                    </div>
                    <div style={{ textAlign:"right" }}>
                      <div style={{ color:"#888", fontSize:"0.75rem" }}>{e.customerName}</div>
                      <div style={{ color:"#555", fontSize:"0.7rem" }}>{new Date(e.timestamp).toLocaleString([],{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</div>
                    </div>
                  </div>
                );
              })}
            </div>
        }
      </div>
    </div>
  );
}

// ─── INSIGHTS: OOS TRACKER TAB ────────────────────────────────────────────────
function InsightOOSTrackerTab({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lifted useInsightOosEngine (engine/insightsOos.jsx)*/
  const {
    oosLog, openProduct, setOpenProduct, byProductData, totalOOS,
  } = useInsightOosEngine({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category });/*@back*/

  if (oosLog.length === 0) {
    return (
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
        <ProductIcon size={32} opacity={0.4}/>
        <div style={{ marginTop:12 }}>No out-of-stock events in this period</div>
      </div>
    );
  }

  return (
    <div>
      {/* SUMMARY BOX */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(74,127,255,.35)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 30px -18px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1.5px" }}>{totalOOS}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Total Out of Stock</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{byProductData.length} product{byProductData.length !== 1 ? "s" : ""} affected · {filterLabel}</div>
        </div>
      </div>

      {/* PRODUCT LIST — collapsible rows */}
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {byProductData.map(p => {
          const isOpen = openProduct === p.name;
          const sizes = Object.entries(p.sizes).sort((a, b) => b[1] - a[1]);
          return (
            <div key={p.name} style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:12, overflow:"hidden", transition:"all 0.2s" }}>
              <div onClick={() => setOpenProduct(isOpen ? null : p.name)}
                   style={{ display:"flex", alignItems:"center", padding:"12px 14px", cursor:"pointer", gap:12 }}>
                <ProductThumb name={p.name} photoMap={productPhotoMap} size={36}/>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:14, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
                  <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{Object.keys(p.sizes).length} size{Object.keys(p.sizes).length !== 1 ? "s" : ""} affected</div>
                </div>
                <div style={{ background:"rgba(60,110,255,.15)", color:"#4A7FFF", border:"1px solid rgba(255,255,255,.08)", borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700 }}>{p.total}</div>
                <span style={{ color:"#4A7FFF", fontSize:14, transition:"transform 0.2s", display:"inline-block", transform: isOpen ? "rotate(90deg)" : "rotate(0deg)" }}>›</span>
              </div>
              {isOpen && (
                <div style={{ borderTop:"1px solid rgba(60,110,255,.1)", padding:"10px 14px 14px", display:"flex", flexWrap:"wrap", gap:6 }}>
                  {sizes.map(([size, count]) => (
                    <div key={size} style={{ background:"rgba(60,110,255,.08)", border:"1px solid rgba(255,255,255,.08)", borderRadius:8, padding:"6px 10px", display:"flex", alignItems:"center", gap:6 }}>
                      <span style={{ fontSize:12, fontWeight:700, color:"#fff" }}>Size <SizeTag size={size} item={p} /></span>
                      <span style={{ background:"rgba(60,110,255,.2)", color:"#4A7FFF", borderRadius:999, padding:"2px 7px", fontSize:10, fontWeight:700 }}>×{count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── INSIGHTS: SIZE POPULARITY TAB ───────────────────────────────────────────
// Phase 12D correction: respects the global Sneaker/Clothing/Both toggle and
// drops entries with no size (Display / Display Partner orders are
// legitimately size-less but used to show up as a "Size undefined" bucket).
// In "Both" mode, sneaker and clothing sizes render as two separate charts
// with their own normalization — the two size systems (numeric 3..11 and
// letters S..XXXL) don't share a meaningful axis.
function InsightSizePopularityTab({ log, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lifted useInsightSizesEngine (engine/insightsSizes.jsx)*/
  const {
    catFilter, setCat, cats, sneakerSizes, clothingSizes, showSneaker, showClothing,
  } = useInsightSizesEngine({ log, filterStart, filterEnd, filterLabel, category });/*@back*/

  // One bar chart panel — shared by both sneaker and clothing renders. Each
  // panel normalizes to its own max so a small clothing group doesn't appear
  // dwarfed by a busy sneaker group when both are shown side-by-side.
  const Panel = ({ heading, sizes }) => {
    const max = sizes.length ? Math.max(...sizes.map(s => s.value)) : 1;
    return (
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:18 }}>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>{heading}</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{catFilter === "all" ? "All categories" : catFilter} · {sizes.reduce((n, s) => n + s.value, 0)} order{sizes.reduce((n, s) => n + s.value, 0) !== 1 ? "s" : ""} placed</div>
        </div>
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          {sizes.map(({ label, value }) => {
            const isPeak = value === max;
            const pct = (value / max) * 100;
            return (
              <div key={label} style={{ display:"flex", alignItems:"center", gap:12 }}>
                <div style={{ width:64, color: isPeak ? "#fff" : "rgba(255,255,255,.7)", fontSize:13, fontWeight: isPeak ? 700 : 500 }}>
                  Size <SizeTag size={label} />
                </div>
                <div style={{ flex:1, position:"relative", height:24, background:"rgba(60,110,255,.05)", borderRadius:6, overflow:"hidden" }}>
                  <div style={{
                    width:`${Math.max(2, pct)}%`,
                    height:"100%",
                    background: isPeak
                      ? "linear-gradient(90deg, rgba(60,110,255,.85), rgba(60,110,255,.3))"
                      : "linear-gradient(90deg, rgba(60,110,255,.6), rgba(60,110,255,.2))",
                    boxShadow: isPeak ? "0 0 10px rgba(60,110,255,.5)" : "none",
                    borderRadius:6,
                    transition:"width 0.4s",
                  }}/>
                </div>
                <div style={{ width:36, textAlign:"right", color: isPeak ? "#4A7FFF" : "rgba(255,255,255,.7)", fontSize:14, fontWeight: isPeak ? 800 : 600 }}>{value}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* productCategory free-text pills (existing) — orthogonal to the
          global productType toggle and cascade after it. */}
      <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:14 }}>
        {cats.map(cat => {
          const on = catFilter === cat;
          return (
            <button key={cat} onClick={() => setCat(cat)}
                    style={{ padding:"6px 14px", borderRadius:999, border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)", background: on ? "rgba(60,110,255,.15)" : "rgba(255,255,255,.04)", color: on ? "#4A7FFF" : "rgba(255,255,255,.5)", cursor:"pointer", fontWeight:600, fontSize:12, textTransform:"capitalize" }}>
              {cat}
            </button>
          );
        })}
      </div>

      {/* No data in either group → single empty state. */}
      {!showSneaker && !showClothing && (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          No orders in this period
        </div>
      )}

      {/* Demand-vs-fulfilment clarification — this tab counts cart checkouts
          (action === "placed"), NOT ready / collected sales. The label makes
          the distinction explicit so the totals here aren't mis-read against
          the Sales Summary / Overview · Net Sales totals. */}
      <div style={{ background:"rgba(60,110,255,.05)", border:"1px solid rgba(60,110,255,.18)", borderRadius:10, padding:"8px 12px", marginBottom:12, color:"rgba(255,255,255,.55)", fontSize:11, lineHeight:1.45 }}>
        Counts orders <strong style={{ color:"#fff" }}>placed at checkout</strong> (demand) — not ready / collected sales. A return doesn't erase the original demand, so totals here will differ from Net Sales.
      </div>

      {/* Two panels in Both mode; one panel in single-category mode. Heading
          carries the "(by demand)" suffix so the metric is unambiguous even
          when the user lands on this tab without reading the intro card. */}
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        {showSneaker && (
          <Panel heading={category === "both" ? "Sneaker Sizes (by demand)" : "Size Popularity (by demand)"} sizes={sneakerSizes} />
        )}
        {showClothing && (
          <Panel heading={category === "both" ? "Clothing Sizes (by demand)" : "Size Popularity (by demand)"} sizes={clothingSizes} />
        )}
      </div>
    </div>
  );
}

// ─── INSIGHTS: BUSIEST TIMES TAB ─────────────────────────────────────────────
function InsightBusiestTimesTab({ log, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lifted useInsightTimesEngine (engine/insightsTimes.jsx)*/
  const {
    placed, hourData, hourMax, peakHour, dayData, dayMax, peakDay,
  } = useInsightTimesEngine({ log, filterStart, filterEnd, filterLabel, category });/*@back*/

  return (
    <div>
      {/* BUSIEST HOURS — vertical bar chart */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:18, marginBottom:12 }}>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Busiest Hours</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>
            {placed.length === 0
              ? "No orders in this period"
              : <>Peak hour: <span style={{ color:"#4A7FFF", fontWeight:700 }}>{peakHour ? `${peakHour.hour % 12 || 12}${peakHour.hour < 12 ? "AM" : "PM"}` : "—"}</span> · {placed.length} order{placed.length !== 1 ? "s" : ""} total</>}
          </div>
        </div>
        {placed.length > 0 && (
          <div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:3, height:140, padding:"0 4px" }}>
              {hourData.map(d => {
                const isPeak = d.value === hourMax && d.value > 0;
                const pct = d.value === 0 ? 0 : Math.max(6, (d.value / hourMax) * 100);
                return (
                  <div key={d.hour} title={`${d.label} — ${d.value} order${d.value !== 1 ? "s" : ""}`}
                       style={{ flex:1, height:"100%", display:"flex", flexDirection:"column", justifyContent:"flex-end", alignItems:"center" }}>
                    <div style={{
                      width:"100%",
                      height:`${pct}%`,
                      background: d.value === 0 ? "rgba(60,110,255,.04)" : isPeak ? "linear-gradient(180deg, rgba(60,110,255,1), rgba(60,110,255,.4))" : "linear-gradient(180deg, rgba(60,110,255,.55), rgba(60,110,255,.15))",
                      borderRadius:"4px 4px 0 0",
                      boxShadow: isPeak ? "0 0 12px rgba(60,110,255,.6)" : "none",
                      transition:"height 0.4s",
                    }}/>
                  </div>
                );
              })}
            </div>
            <div style={{ display:"flex", gap:3, marginTop:6, padding:"0 4px" }}>
              {hourData.map(d => (
                <div key={d.hour} style={{ flex:1, textAlign:"center", color: d.value === hourMax && d.value > 0 ? "#4A7FFF" : "rgba(255,255,255,.3)", fontSize:9, fontWeight: d.value === hourMax && d.value > 0 ? 700 : 500 }}>
                  {d.hour % 3 === 0 ? d.label : ""}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* BUSIEST DAYS */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:18 }}>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Busiest Days</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>
            {placed.length === 0
              ? "No orders in this period"
              : <>Peak day: <span style={{ color:"#4A7FFF", fontWeight:700 }}>{peakDay?.value > 0 ? peakDay.label : "—"}</span></>}
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"flex-end", gap:8, height:120 }}>
          {dayData.map(d => {
            const isPeak = d.value === dayMax && d.value > 0;
            const pct = d.value === 0 ? 0 : Math.max(8, (d.value / dayMax) * 100);
            return (
              <div key={d.label} style={{ flex:1, height:"100%", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"flex-end" }}>
                <div style={{ color: isPeak ? "#4A7FFF" : "rgba(255,255,255,.5)", fontSize:11, fontWeight: isPeak ? 700 : 500, marginBottom:4 }}>{d.value}</div>
                <div style={{
                  width:"100%",
                  height:`${pct}%`,
                  background: d.value === 0 ? "rgba(60,110,255,.04)" : isPeak ? "linear-gradient(180deg, rgba(60,110,255,1), rgba(60,110,255,.4))" : "linear-gradient(180deg, rgba(60,110,255,.55), rgba(60,110,255,.15))",
                  borderRadius:"6px 6px 0 0",
                  boxShadow: isPeak ? "0 0 12px rgba(60,110,255,.6)" : "none",
                  transition:"height 0.4s",
                }}/>
                <div style={{ color: isPeak ? "#4A7FFF" : "rgba(255,255,255,.4)", fontSize:11, fontWeight: isPeak ? 700 : 500, marginTop:6 }}>{d.label}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── INSIGHTS: RETURNS TAB ───────────────────────────────────────────────────
function InsightReturnsTab({ returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lifted useInsightReturnsEngine (engine/insightsReturns.jsx)*/
  const {
    filtered, byProduct,
  } = useInsightReturnsEngine({ returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category });/*@back*/

  return (
    <div>
      {filtered.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          <ProductIcon size={32} opacity={0.4}/>
          <div style={{ marginTop:12 }}>No returns in this period</div>
        </div>
      ) : (
        <>
          {/* Summary card */}
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(74,127,255,.35)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 30px -18px rgba(0,0,0,.55)" }}>
            <div style={{ fontWeight:800, fontSize:42, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1.5px" }}>{filtered.length}</div>
            <div style={{ flex:1 }}>
              <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Total Returns</div>
              <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>Items logged via Returns view · {filterLabel}</div>
            </div>
          </div>

          {/* Most returned products bar chart */}
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:16, marginBottom:12 }}>
            <div style={{ fontWeight:700, marginBottom:12, color:"#fff", fontSize:13 }}>Most Returned Products</div>
            <InsightBarChart items={byProduct} color={BLUE} photoMap={productPhotoMap} />
          </div>

          {/* Return Log */}
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:16 }}>
            <div style={{ fontWeight:700, marginBottom:10, color:"#fff", fontSize:13 }}>Return Log <span style={{ color:"rgba(255,255,255,.4)", fontWeight:400, fontSize:11 }}>· {filtered.length} entries</span></div>
            <div style={{ maxHeight:"380px", overflowY:"auto" }}>
              {filtered.slice(0, 50).map((r, i) => (
                <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"8px 0", borderBottom:"1px solid rgba(60,110,255,.08)" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <ProductThumb name={r.productName} photoMap={productPhotoMap} size={32} />
                    <div>
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        <span style={{ fontWeight:800, fontSize:14, color:"#6A9FFF", letterSpacing:"0.5px" }}>#{r.orderNumber}</span>
                        <span style={{ color:"#ccc", fontWeight:600, fontSize:13 }}>{r.productName}</span>
                      </div>
                      <span style={{ color:"rgba(255,255,255,.4)", fontSize:11 }}>Size <SizeTag size={r.size} item={r} /></span>
                    </div>
                  </div>
                  <div style={{ textAlign:"right", flexShrink:0 }}>
                    <div style={{ color:"rgba(255,255,255,.5)", fontSize:11 }}>{r.customerName}</div>
                    <div style={{ color:"rgba(255,255,255,.3)", fontSize:10 }}>{new Date(r.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── INSIGHTS: CLOTHING REFILLS TAB (Phase 12D) ───────────────────────────────
// Demand-signal view of every clothing refill request placed in the active
// date window. Filters orders by productType==="clothing" and createdAt
// inside [filterStart, filterEnd). Read-only. Filters by createdAt only —
// immutable — so historical periods aren't affected by later resolutions or
// undos. Aggregates by (productId, productName); each row shows total units
// requested, per-size breakdown, and last-requested timestamp.
function InsightClothingRefillsTab({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate }) {/*@lifted useInsightClothingEngine (engine/insightsClothing.jsx)*/
  const {
    rows, totalUnits, totalRequests, distinctProducts, fmtAgo,
  } = useInsightClothingEngine({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate });/*@back*/

  return (
    <div>
      {/* SUMMARY CARD — mirrors OOS Tracker visual */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(74,127,255,.35)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 30px -18px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1.5px" }}>{totalUnits}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Clothing Units Requested</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{totalRequests} request{totalRequests !== 1 ? "s" : ""} · {distinctProducts} product{distinctProducts !== 1 ? "s" : ""} · {filterLabel}</div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          <ProductIcon size={32} opacity={0.4}/>
          <div style={{ marginTop:12 }}>No clothing refill requests in this period</div>
        </div>
      ) : (
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          {rows.map(r => {
            const sizeEntries = Object.entries(r.sizes).sort((a, b) => b[1] - a[1]);
            return (
              <div key={r.productName} style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderLeft:"3px solid rgba(60,110,255,.55)", borderRadius:12, padding:"12px 14px" }}>
                <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                  <ProductThumb name={r.productName} photoMap={productPhotoMap} size={40}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontWeight:700, fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r.productName}</div>
                    <div style={{ color:"rgba(255,255,255,.4)", fontSize:10, marginTop:2 }}>last {fmtAgo(r.lastAt)}</div>
                  </div>
                  <div style={{ background:"rgba(60,110,255,.15)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.35)", borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700 }}>×{r.total}</div>
                </div>
                {sizeEntries.length > 0 && (
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
                    {sizeEntries.map(([sz, count]) => (
                      <span key={sz} style={{ display:"inline-flex", alignItems:"center", gap:5, background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.22)", borderRadius:7, padding:"3px 9px", fontSize:11, fontWeight:600, color:"#fff" }}>
                        <span><SizeTag size={sz} item={r} /></span>
                        <span style={{ background:"rgba(60,110,255,.2)", color:BLUE_L, borderRadius:999, padding:"0 6px", fontSize:10, fontWeight:700 }}>{count}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── INSIGHTS: STOCK DEPLETED TAB (Phase 11) ──────────────────────────────────
// Reads partner-order refill tasks resolved as 'stockDepleted' from live orders
// (no separate Firebase log — Phase 9.5 wrote the depletion event onto the
// order itself, so Undo is a single field clear and there's nothing to keep in
// sync). Aggregates by (productName, size) so restock planning sees the most
// frequently depleted SKUs at the top. Sort: count desc, tiebreak by most
// recent depletion desc. Local filters: hub pills + product-name search.
function InsightStockDepletedTab({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate }) {/*@lifted useInsightDepletedEngine (engine/insightsDepleted.jsx)*/
  const {
    hubFilter, setHubFilter, searchTerm, setSearchTerm, rows, fmtAgo, hubLabel, depletedHubOpts, totalEvents, distinctSkus,
  } = useInsightDepletedEngine({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate });/*@back*/

  return (
    <div>
      {/* SUMMARY BOX — mirrors InsightOOSTrackerTab layout */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(248,113,113,.6)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 30px -18px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:"#F87171", lineHeight:1, letterSpacing:"-1.5px" }}>{totalEvents}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Stock Depleted Events</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{distinctSkus} product–size combo{distinctSkus !== 1 ? "s" : ""} · {filterLabel}</div>
        </div>
      </div>

      {/* HUB FILTER + SEARCH */}
      <div style={{ display:"flex", gap:6, marginBottom:10, flexWrap:"wrap" }}>
        {depletedHubOpts.map(([val, label]) => {
          const on = hubFilter === val;
          return (
            <button key={val} onClick={() => setHubFilter(val)}
                    style={{ padding:"7px 14px", borderRadius:999, fontSize:12, fontWeight:600, cursor:"pointer",
                             background: on ? "rgba(60,110,255,.14)" : "rgba(255,255,255,.03)",
                             border: "1px solid " + (on ? "rgba(60,110,255,.5)" : "rgba(255,255,255,.08)"),
                             color: on ? BLUE_L : "rgba(255,255,255,.55)" }}>
              {label}
            </button>
          );
        })}
      </div>
      <div style={{ marginBottom:12 }}>
        <input type="search" placeholder="Search product name…"
               value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
               style={{ width:"100%", boxSizing:"border-box", padding:"9px 12px", borderRadius:10, fontSize:13,
                        background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.1)", color:"#fff",
                        outline:"none" }}/>
      </div>

      {/* EMPTY STATE / LIST */}
      {rows.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          <ProductIcon size={32} opacity={0.4}/>
          <div style={{ marginTop:12 }}>No display stock depletions in this period{searchTerm || hubFilter !== "all" ? " for the current filters" : ""}.</div>
        </div>
      ) : (
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          {rows.map((r, i) => (
            <div key={`${r.productName}__${r.size}`} style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(248,113,113,.3)", borderLeft:"3px solid rgba(248,113,113,.6)", borderRadius:12, padding:"12px 14px", display:"flex", alignItems:"center", gap:12 }}>
              <ProductThumb name={r.productName} photoMap={productPhotoMap} size={36}/>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontWeight:700, fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r.productName}</div>
                <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:4, flexWrap:"wrap" }}>
                  <span style={{ background:"rgba(60,110,255,.1)", border:"1px solid rgba(255,255,255,.08)", color:"#fff", borderRadius:8, padding:"2px 8px", fontSize:11, fontWeight:600 }}>Size <SizeTag size={r.size} item={r} /></span>
                  {r.hubs.map(h => (
                    <span key={h} style={{ background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,255,255,.6)", borderRadius:8, padding:"2px 8px", fontSize:10, fontWeight:600 }}>{hubLabel(h)}</span>
                  ))}
                  <span style={{ color:"rgba(255,255,255,.4)", fontSize:10 }}>· last {fmtAgo(r.lastAt)}</span>
                </div>
              </div>
              <div style={{ background:"rgba(248,113,113,.15)", color:"#F87171", border:"1px solid rgba(248,113,113,.4)", borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700 }}>×{r.count}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── INSIGHTS: SALES SUMMARY TAB ─────────────────────────────────────────────
// Counts orders marked "ready" (not placed), deducts returns for the same
// period, then ranks products by net units sold. Cards are tappable to reveal
// a size breakdown for that product.
function InsightSalesSummaryTab({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category = "both" }) {/*@lifted useInsightSalesEngine (engine/insightsSales.jsx)*/
  const {
    expanded, sizesByProduct, ranked, totalNet, maxNet, toggleCard,
  } = useInsightSalesEngine({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category });/*@back*/

  return (
    <div>
      {/* ── Headline ── */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(74,127,255,.35)", borderRadius:14, padding:"16px 18px", marginBottom:14, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 30px -18px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:BLUE, lineHeight:1, flexShrink:0, letterSpacing:"-1.5px" }}>{totalNet}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Net Sales · {filterLabel}</div>
          <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:3, lineHeight:1.4 }}>Same as Net Sales total above, broken down by product. Ready orders minus returns. {ranked.length} product{ranked.length!==1?"s":""}.</div>
        </div>
      </div>

      {/* ── Ranked product list ── */}
      {ranked.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"3rem", textAlign:"center", color:"#444", fontSize:"0.9rem" }}>
          No sales recorded in this period
        </div>
      ) : (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.5rem", display:"flex", flexDirection:"column", gap:"0" }}>
          {ranked.map(({ name, net }, idx) => {
            const isOpen  = expanded.has(name);
            const sizes   = sizesByProduct[name] || {};
            const sizeRows = Object.entries(sizes)
              .sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
            const isLast  = idx === ranked.length - 1;

            return (
              <div key={name}
                style={{ borderBottom: isLast ? "none" : "1px solid #1e1e1e", paddingTop: idx===0?"0":"0.85rem", paddingBottom:"0.85rem", cursor:"pointer" }}
                onClick={() => toggleCard(name)}>

                {/* ── Card header row ── */}
                <div style={{ display:"flex", alignItems:"center", gap:"0.75rem" }}>
                  {/* Rank */}
                  <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", letterSpacing:"0.04em", fontSize:"1rem", color:"#444", width:"1.4rem", textAlign:"right", flexShrink:0 }}>
                    {idx + 1}
                  </span>
                  {/* Thumbnail */}
                  <ProductThumb name={name} photoMap={productPhotoMap} size={44} />
                  {/* Name + count + arrow */}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"0.35rem" }}>
                      <span style={{ fontWeight:"600", color:"#fff", fontSize:"0.9rem", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{name}</span>
                      <div style={{ display:"flex", alignItems:"center", gap:"0.45rem", flexShrink:0, marginLeft:"0.5rem" }}>
                        <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"1.15rem", color: idx===0 ? BLUE : "#ccc", letterSpacing:"0.03em" }}>
                          {net} sold
                        </span>
                        <span style={{ fontSize:"0.65rem", color:"#555", transition:"transform 0.2s", display:"inline-block", transform: isOpen?"rotate(90deg)":"rotate(0deg)" }}>▶</span>
                      </div>
                    </div>
                    <div style={{ background:"rgba(60,110,255,.08)", borderRadius:"4px", height:"8px" }}>
                      <div style={{
                        background: idx === 0 ? BLUE : "rgba(60,110,255,.4)",
                        borderRadius:"4px",
                        height:"8px",
                        width:`${Math.max(2, (net / maxNet) * 100)}%`,
                        transition:"width 0.4s",
                      }} />
                    </div>
                  </div>
                </div>

                {/* ── Expanded size breakdown ── */}
                {isOpen && (
                  <div style={{ marginTop:"0.75rem", marginLeft:"calc(1.4rem + 44px + 1.5rem)", background:"#0f0f0f", borderRadius:"10px", padding:"0.6rem 0.9rem" }}>
                    {sizeRows.length === 0 ? (
                      <div style={{ color:"#444", fontSize:"0.82rem" }}>No size data</div>
                    ) : sizeRows.map(([sz, count]) => (
                      <div key={sz} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"0.25rem 0", borderBottom:"1px solid rgba(60,110,255,.08)" }}>
                        <span style={{ color:"#888", fontSize:"0.82rem" }}>Size <SizeTag size={sz} /></span>
                        <span style={{ color:BLUE_L, fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"1rem", letterSpacing:"0.03em" }}>{count} sold</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── AI REORDER TAB ───────────────────────────────────────────────────────────
// Subscribes to /insights/reorderPlan/status and /insights/reorderPlan/latest
// (both written by the analyzeReorderNeeds Cloud Function in functions/index.js).
// A real run takes ~5 min — well past the 70 s httpsCallable client timeout —
// so the UI fires the call but does NOT await: status writes from the function
// drive the display via the onValue subscription.
//
// Status state machine (idle → running → idle | error) is the source of truth.
// Three steady displays:
//   • idle  + plan exists → render the cached plan + "Run Again"
//   • idle  + no plan     → empty state with first-run CTA
//   • running             → progress card; cached plan (if any) stays visible muted
//   • error               → error card with retry; cached plan stays visible muted
//
// Triggering: callable runs analyzeReorderNeeds (region europe-west1). The
// expected happy path returns deadline-exceeded after ~70 s while the function
// keeps running server-side; status subscription will flip to "running" on its
// own. Synchronous rejections (rate limit, concurrent run, permission) surface
// as triggerError. The Run buttons are super-admin-only because the function's
// assertAdmin only accepts a super-admin email.
function InsightReorderTab({ productPhotoMap }) {/*@lifted useInsightReorderEngine (engine/insightsReorder.jsx)*/
  const {
    isSuperAdmin, status, latest, triggering, triggerError, setTriggerError, runAnalysis, fmtDate, fmtDuration, allLoaded, running, errored, hasPlan,
    canRun, ACTION_STYLE, PRIORITY_COLOR, ACTION_ORDER, groupedRecs,
  } = useInsightReorderEngine({ productPhotoMap });/*@back*/

  // ── Style fragments reused inside the render below.
  const cardBase = { background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"14px 16px", marginBottom:10 };
  const sectionLabel = { fontSize:10, fontWeight:700, color:"rgba(255,255,255,.35)", textTransform:"uppercase", letterSpacing:"1.5px", marginBottom:8 };
  const runBtnStyle = (disabled) => ({
    background: disabled ? "rgba(60,110,255,.15)" : "rgba(60,110,255,.22)",
    color: disabled ? "rgba(255,255,255,.4)" : "#fff",
    border: "1px solid " + (disabled ? "rgba(60,110,255,.3)" : "rgba(60,110,255,.55)"),
    borderRadius: 10, padding: "9px 18px", fontSize: 13, fontWeight: 700,
    cursor: disabled ? "not-allowed" : "pointer",
    boxShadow: disabled ? "none" : "0 0 8px rgba(60,110,255,.3)",
  });

  // ── Loading skeleton: first paint before either subscription has fired.
  if (!allLoaded) {
    return (
      <div style={{ ...cardBase, borderColor:"rgba(60,110,255,.15)", padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:13 }}>
        Loading…
      </div>
    );
  }

  // ── Trigger error banner (renders above everything when present).
  const TriggerErrorBanner = () => triggerError ? (
    <div style={{ background:"rgba(248,113,113,.1)", border:"1px solid rgba(248,113,113,.45)", borderRadius:12, padding:"10px 14px", marginBottom:10, display:"flex", alignItems:"center", gap:10 }}>
      <div style={{ fontSize:12, color:"#F87171", flex:1 }}>{triggerError}</div>
      <button onClick={() => setTriggerError(null)} style={{ background:"transparent", border:"none", color:"#F87171", cursor:"pointer", fontSize:18, lineHeight:1, padding:0 }}>×</button>
    </div>
  ) : null;

  // ── Empty state — first-ever load, nothing cached, nothing running.
  if (!hasPlan && !running && !errored) {
    return (
      <div>
        <TriggerErrorBanner />
        <div style={{ ...cardBase, borderColor:"rgba(60,110,255,.3)", padding:"2.5rem 1.5rem", textAlign:"center" }}>
          <div style={{ marginBottom:14, display:"flex", justifyContent:"center" }}>
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 8px rgba(60,110,255,.45))" }}>
              <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          </div>
          <div style={{ fontWeight:700, color:"#fff", fontSize:15, marginBottom:6 }}>No reorder analysis yet</div>
          <div style={{ color:"rgba(255,255,255,.45)", fontSize:12, marginBottom:22, maxWidth:300, marginLeft:"auto", marginRight:"auto", lineHeight:1.5 }}>
            Run a fresh analysis to surface what to reorder for the next cycle and which products have gone quiet.
          </div>
          {isSuperAdmin ? (
            <button onClick={() => runAnalysis(false)} disabled={!canRun} style={runBtnStyle(!canRun)}>
              {triggering ? "Starting…" : "Run Analysis"}
            </button>
          ) : (
            <div style={{ color:"rgba(255,255,255,.35)", fontSize:11 }}>Only the super-admin can trigger a fresh analysis.</div>
          )}
        </div>
      </div>
    );
  }

  // ── Main render: status banner (if any) + cached plan body.
  const plan      = latest?.plan;
  const meta      = latest?.meta;
  const summary   = plan?.summary;
  const topSellers = Array.isArray(plan?.topSellers) ? plan.topSellers : [];
  const sleepers   = Array.isArray(plan?.sleepers)   ? plan.sleepers   : [];
  const qualityNotes = Array.isArray(plan?.dataQualityNotes) ? plan.dataQualityNotes : [];

  return (
    <div>
      <TriggerErrorBanner />

      {/* RUNNING BANNER */}
      {running && (
        <div style={{ background:"rgba(60,110,255,.1)", border:"1px solid rgba(60,110,255,.55)", borderRadius:14, padding:"14px 16px", marginBottom:10, display:"flex", alignItems:"center", gap:12, boxShadow:"0 0 12px rgba(60,110,255,.2)" }}>
          <div style={{ width:14, height:14, borderRadius:"50%", border:"2px solid rgba(60,110,255,.3)", borderTopColor:"#4A7FFF", animation:"spin 0.9s linear infinite", flexShrink:0 }} />
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontWeight:700, color:"#fff", fontSize:13 }}>Analysis in progress…</div>
            <div style={{ color:"rgba(255,255,255,.55)", fontSize:11, marginTop:2 }}>
              Started {fmtDate(status?.startedAt)} · typically 4–5 minutes
            </div>
          </div>
          {/* Inline keyframes (no global stylesheet to extend). */}
          <style>{"@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}"}</style>
        </div>
      )}

      {/* ERROR BANNER */}
      {errored && (
        <div style={{ background:"rgba(248,113,113,.1)", border:"1px solid rgba(248,113,113,.5)", borderRadius:14, padding:"14px 16px", marginBottom:10 }}>
          <div style={{ display:"flex", alignItems:"flex-start", gap:10 }}>
            <div style={{ fontSize:18, lineHeight:1 }}>⚠</div>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontWeight:700, color:"#F87171", fontSize:13 }}>Last analysis failed</div>
              <div style={{ color:"rgba(255,255,255,.6)", fontSize:11, marginTop:4, lineHeight:1.5, wordBreak:"break-word" }}>
                {status?.errorMessage || "Unknown error."}
              </div>
              <div style={{ color:"rgba(255,255,255,.35)", fontSize:10, marginTop:6 }}>
                Failed {fmtDate(status?.erroredAt)}
              </div>
              {isSuperAdmin && (
                <button onClick={() => runAnalysis(true)} disabled={!canRun}
                  style={{ ...runBtnStyle(!canRun), marginTop:12, padding:"7px 14px", fontSize:12 }}>
                  {triggering ? "Retrying…" : "Retry"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {hasPlan && (
        // Dim the cached plan while a run or error is active so it's obvious
        // the visible recommendations may be stale. CR finding #3.
        <div style={{ opacity: running || errored ? 0.55 : 1, transition:"opacity 150ms ease" }}>
          {/* HEADER: summary text + run-again button */}
          <div style={{ ...cardBase, borderColor:"rgba(60,110,255,.55)", boxShadow:"0 0 14px rgba(60,110,255,.15)" }}>
            <div style={sectionLabel}>Plan Summary</div>
            <div style={{ color:"#fff", fontSize:13, lineHeight:1.55, marginBottom:12 }}>
              {summary || "No summary provided."}
            </div>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 }}>
              <div style={{ color:"rgba(255,255,255,.4)", fontSize:11 }}>
                Generated {fmtDate(latest.generatedAt)}
              </div>
              {isSuperAdmin && !running && (
                <button onClick={() => runAnalysis(false)} disabled={!canRun}
                  style={{ ...runBtnStyle(!canRun), padding:"7px 14px", fontSize:12 }}>
                  {triggering ? "Starting…" : "Run Again"}
                </button>
              )}
            </div>
          </div>

          {/* META STRIP */}
          {meta && (
            <div style={{ ...cardBase, padding:"12px 14px" }}>
              <div style={sectionLabel}>Run Details</div>
              <div style={{ display:"grid", gridTemplateColumns:"repeat(2, 1fr)", gap:8, fontSize:11 }}>
                <MetaRow label="Cycle" value={`${meta.cycleDays ?? "?"} days`} />
                <MetaRow label="Active products" value={`${meta.activeProductsTotal ?? 0}${meta.paginatedActive ? " (top 200)" : ""}`} />
                <MetaRow label="Dormant products" value={`${meta.dormantProductsTotal ?? 0}${meta.paginatedDormant ? " (top 200)" : ""}`} />
                <MetaRow label="Analysed" value={`${meta.productsAnalyzed ?? 0} / ${meta.catalogTotal ?? 0}`} />
                <MetaRow label="Duration" value={fmtDuration(latest.durationMs ?? meta.durationMs)} />
                <MetaRow label="Cost (USD)" value={meta.estimatedCostUSD != null ? `$${meta.estimatedCostUSD.toFixed(4)}` : "—"} />
              </div>
            </div>
          )}

          {/* DATA QUALITY NOTES (model-emitted) */}
          {qualityNotes.length > 0 && (
            <div style={{ ...cardBase, borderColor:"rgba(245,158,11,.35)", background:"rgba(245,158,11,.05)" }}>
              <div style={{ ...sectionLabel, color:"#F59E0B" }}>Data Quality Notes</div>
              <ul style={{ margin:0, padding:"0 0 0 18px", color:"rgba(255,255,255,.7)", fontSize:11, lineHeight:1.6 }}>
                {qualityNotes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </div>
          )}

          {/* RECOMMENDATIONS — grouped by action, ordered reorder → review → slow_mover → skip */}
          {ACTION_ORDER.map(action => {
            const list = groupedRecs[action] || [];
            if (!list.length) return null;
            const style = ACTION_STYLE[action];
            return (
              <div key={action} style={{ marginBottom:14 }}>
                <div style={{ display:"flex", alignItems:"center", gap:8, padding:"4px 2px 8px" }}>
                  <span style={{ background:style.bg, border:`1px solid ${style.border}`, color:style.color, padding:"3px 10px", borderRadius:999, fontSize:11, fontWeight:700, textTransform:"uppercase", letterSpacing:"0.5px" }}>
                    {style.label}
                  </span>
                  <span style={{ color:"rgba(255,255,255,.45)", fontSize:11, fontWeight:600 }}>{list.length}</span>
                </div>
                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  {list.map(rec => {
                    const sizes = rec.suggestedQuantity && typeof rec.suggestedQuantity === "object"
                      ? Object.entries(rec.suggestedQuantity).filter(([, q]) => q > 0)
                      : [];
                    return (
                      <div key={rec.productId || rec.productName} style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(60,110,255,.22)", borderLeft:`3px solid ${style.border}`, borderRadius:12, padding:"12px 14px" }}>
                        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                          <ProductThumb name={rec.productName} productId={rec.productId} photoMap={productPhotoMap} size={40}/>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontWeight:700, fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{rec.productName || "(no name)"}</div>
                            <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:3 }}>
                              {rec.priority && (
                                <span style={{ fontSize:10, fontWeight:700, color:PRIORITY_COLOR[rec.priority] || PRIORITY_COLOR.low, textTransform:"uppercase", letterSpacing:"0.5px" }}>
                                  {rec.priority}
                                </span>
                              )}
                              {action === "reorder" && rec.totalSuggested != null && (
                                <span style={{ color:"rgba(255,255,255,.55)", fontSize:10 }}>· {rec.totalSuggested} units</span>
                              )}
                            </div>
                          </div>
                          {action === "reorder" && rec.totalSuggested != null && (
                            <div style={{ background:style.bg, color:style.color, border:`1px solid ${style.border}`, borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700, flexShrink:0 }}>
                              ×{rec.totalSuggested}
                            </div>
                          )}
                        </div>

                        {sizes.length > 0 && (
                          <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
                            {sizes.map(([sz, count]) => (
                              <span key={sz} style={{ display:"inline-flex", alignItems:"center", gap:5, background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.22)", borderRadius:7, padding:"3px 9px", fontSize:11, fontWeight:600, color:"#fff" }}>
                                <span><SizeTag size={sz} item={rec} /></span>
                                <span style={{ background:"rgba(60,110,255,.2)", color:BLUE_L, borderRadius:999, padding:"0 6px", fontSize:10, fontWeight:700 }}>{count}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {rec.reasoning && (
                          <div style={{ color:"rgba(255,255,255,.62)", fontSize:11, lineHeight:1.55, marginTop:sizes.length > 0 ? 10 : 8 }}>
                            {rec.reasoning}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* TOP SELLERS */}
          {topSellers.length > 0 && (
            <div style={{ ...cardBase }}>
              <div style={sectionLabel}>Top Sellers</div>
              <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
                {topSellers.map((t, i) => (
                  <div key={i} style={{ display:"flex", justifyContent:"space-between", padding:"5px 0", borderBottom: i < topSellers.length - 1 ? "1px solid rgba(255,255,255,.05)" : "none" }}>
                    <span style={{ color:"#fff", fontSize:12, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1, marginRight:8 }}>{t.productName}</span>
                    <span style={{ color:BLUE_L, fontSize:12, fontWeight:700, flexShrink:0 }}>{t.totalSales}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SLEEPERS */}
          {sleepers.length > 0 && (
            <div style={{ ...cardBase }}>
              <div style={sectionLabel}>Sleepers</div>
              <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                {sleepers.map((s, i) => (
                  <div key={i} style={{ padding:"6px 0", borderBottom: i < sleepers.length - 1 ? "1px solid rgba(255,255,255,.05)" : "none" }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", gap:8 }}>
                      <span style={{ color:"#fff", fontSize:12, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1 }}>{s.productName}</span>
                      <span style={{ color:"rgba(255,255,255,.45)", fontSize:10, flexShrink:0 }}>
                        last {s.lastSaleDate || "—"} · {s.totalSales ?? 0} sales
                      </span>
                    </div>
                    {s.note && <div style={{ color:"rgba(255,255,255,.55)", fontSize:11, marginTop:3, lineHeight:1.5 }}>{s.note}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Small label/value row used inside the AI Reorder meta strip.
function MetaRow({ label, value }) {
  return (
    <div style={{ display:"flex", justifyContent:"space-between", gap:6, alignItems:"baseline" }}>
      <span style={{ color:"rgba(255,255,255,.4)" }}>{label}</span>
      <span style={{ color:"#fff", fontWeight:600 }}>{value}</span>
    </div>
  );
}

// Insights auth persists for the session via sessionStorage.
// Cleared when the user taps Exit so the next visit re-asks for the password.
const INSIGHTS_SESSION_KEY = "insightsAuth";

// ─── INSIGHTS VIEW ────────────────────────────────────────────────────────────
// Sidebar icons for the desktop Insights workspace (one per report).
const INSIGHT_TAB_ICON = {
  overview:         <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  sales:            <><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></>,
  search:           <><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></>,
  oos:              <><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>,
  sizes:            <><path d="M2 12h20M6 12V8M10 12V6M14 12V6M18 12V8" /></>,
  times:            <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  returns:          <><polyline points="9 14 4 9 9 4" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></>,
  "clothing-refills": <path d="M16 4l-4 4-4-4M4 8v12a1 1 0 001 1h14a1 1 0 001-1V8" />,
  depleted:         <><path d="M21 8v13H3V8M1 3h22v5H1z" /><path d="M9 12h6" /></>,
  reorder:          <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15l-1.9-4.1L5.5 9l4.6-1.4L12 3z" />,
};

function InsightsView({ onExit, ordersHeld = false }) {/*@lifted useInsightsEngine (engine/insights.jsx)*/
  const {
    isDesktop, tab, setTab, filterMode, setFilterMode, filterDate, setFilterDate, category, storeFilter, setStoreFilter, auditOpen, setAuditOpen,
    touchStartX, filterStart, filterEnd, filterLabel, canSeeIns, insNet, filteredLog, allTimeEventCount, filteredReturnsLog, filteredOrders, audit,
    productPhotoMap, handleExit, TABS, handleSwipe,
  } = useInsightsEngine({ onExit, ordersHeld });/*@back*/

  // Shared tab content — rendered by both the desktop workspace and mobile.
  const content = (
    <>
      {tab==="overview"         && <InsightOverviewTab        log={filteredLog} returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} orders={filteredOrders} filterMode={filterMode} filterDate={filterDate} category={category} />}
      {tab==="sales"            && <InsightSalesSummaryTab    log={filteredLog} returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} orders={filteredOrders} filterMode={filterMode} filterDate={filterDate} category={category} />}
      {tab==="search"           && <InsightProductSearchTab   log={filteredLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} category={category} />}
      {tab==="oos"              && <InsightOOSTrackerTab      log={filteredLog} returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="sizes"            && <InsightSizePopularityTab  log={filteredLog} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="times"            && <InsightBusiestTimesTab    log={filteredLog} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="returns"          && <InsightReturnsTab         returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="clothing-refills" && <InsightClothingRefillsTab orders={filteredOrders} log={filteredLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} filterMode={filterMode} filterDate={filterDate} />}
      {tab==="depleted"         && <InsightStockDepletedTab   orders={filteredOrders} log={filteredLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} filterMode={filterMode} filterDate={filterDate} />}
      {tab==="reorder"          && <InsightReorderTab          productPhotoMap={productPhotoMap} />}
    </>
  );

  // Segmented control — one grouped track, active segment lit. Cleaner than a
  // row of separate pills, and reused for store + category.
  const STORE_OPTS = insightsStoreOptions(insNet, canSeeIns, (s) => SHOP_LABELS[s] || s);
  const seg = (options, val, setVal) => (
    <div style={{ display: "inline-flex", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12, padding: 3, gap: 2 }}>
      {options.map(([v, l]) => {
        const on = val === v;
        return (
          <button key={v} onClick={() => setVal(v)}
            style={{ border: 0, background: on ? "rgba(74,127,255,.22)" : "transparent", color: on ? "#fff" : "rgba(233,238,255,.5)",
                     fontSize: 12, fontWeight: 700, padding: "7px 14px", borderRadius: 9, cursor: "pointer", fontFamily: FONT,
                     boxShadow: on ? "0 0 8px rgba(60,110,255,.3)" : "none", whiteSpace: "nowrap" }}>{l}</button>
        );
      })}
    </div>
  );
  const storePills = () => (tab === "reorder" ? null : seg(STORE_OPTS, storeFilter, setStoreFilter));
  const auditBtn = (
    <button onClick={() => setAuditOpen(true)}
      style={{ background: audit.diff !== 0 ? "rgba(248,113,113,.12)" : "rgba(74,127,255,.08)",
               border: audit.diff !== 0 ? "1px solid rgba(248,113,113,.4)" : "1px solid rgba(74,127,255,.3)",
               color: audit.diff !== 0 ? "#F87171" : "#9DBCFF", borderRadius:11, padding:"9px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer",
               display:"flex", alignItems:"center", justifyContent:"center", gap:8, whiteSpace:"nowrap", fontFamily:FONT }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 9v2m0 4h.01M5 19h14a2 2 0 002-2v-1a8 8 0 10-16 0v1a2 2 0 002 2z"/></svg>
      Run Order Audit{audit.diff !== 0 && <span style={{ fontWeight:800 }}>· {audit.diff}</span>}
    </button>
  );

  // ── DESKTOP INSIGHTS WORKSPACE (≥1024px) — sidebar of views + a filter toolbar
  //    over the active report. Mobile keeps the tab strip below. ──
  if (isDesktop) {
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 6px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button onClick={handleExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:8 }}>← Exit</button>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"10px 9px 6px", fontWeight:700 }}>Reports</div>
          {TABS.map(t => {
            const on = tab === t.key;
            return (
              <button key={t.key} onClick={() => setTab(t.key)}
                style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                         background: on ? "rgba(74,127,255,.13)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                         color: on ? "#9DBCFF" : "rgba(233,238,255,.55)" }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink:0, opacity:.9 }}>{INSIGHT_TAB_ICON[t.key] || <path d="M4 20V10M10 20V4M16 20v-7" />}</svg>
                <span style={{ flex:1 }}>{t.label}</span>
              </button>
            );
          })}
          <div style={{ flex:1 }} />
          <div style={{ padding:"9px 11px", borderRadius:11, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", fontSize:11, color:"rgba(233,238,255,.5)" }}>
            <span style={{ color:"#9DBCFF", fontWeight:800, fontVariantNumeric:"tabular-nums" }}>{allTimeEventCount.toLocaleString()}</span> events in view
          </div>
        </aside>

        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 28px 14px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{(TABS.find(t=>t.key===tab)||{}).label || "Insights"}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.5)", marginTop:3 }}>Internal insights · {filterLabel}</div>
            <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", marginTop:14 }}>
              {storePills()}
              <div style={{ flex:1 }} />
              {auditBtn}
            </div>
            {tab !== "reorder" && (
              <div style={{ marginTop:12 }}>
                <InsightsDatePicker mode={filterMode} setMode={setFilterMode} dateStr={filterDate} setDateStr={setFilterDate} />
              </div>
            )}
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"18px 28px 48px" }}>
            <div style={{ maxWidth:1080, margin:"0 auto" }}>{content}</div>
          </div>
        </div>
        {auditOpen && <AuditModal audit={audit} onClose={() => setAuditOpen(false)} />}
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* TOP BAR */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 0" }}>
        <div onClick={handleExit} style={{ color:"#4A7FFF", fontSize:13, fontWeight:500, cursor:"pointer" }}>← Exit</div>
        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" style={{ filter:"drop-shadow(0 0 4px rgba(60,110,255,.5))" }}>
            <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
          </svg>
          <div style={{ fontSize:12, fontWeight:700, color:"#fff", letterSpacing:"0.5px" }}>INTERNAL INSIGHTS</div>
        </div>
        <div style={{ fontSize:10, color:"#4A7FFF", fontWeight:500 }}>{allTimeEventCount} entries</div>
      </div>
      {/* Store filter — All / Marathon PE / Trophy / Pine. Hidden on the AI
          Reorder tab (global analysis, not store-sliced). */}
      <div style={{ padding:"10px 14px 0", display:"flex", gap:6, overflowX:"auto", visibility: tab === "reorder" ? "hidden" : "visible" }}>
        {STORE_OPTS.map(([val, label]) => {
          const on = storeFilter === val;
          return (
            <button key={val} onClick={() => setStoreFilter(val)}
              style={{ flexShrink:0, padding:"7px 12px", borderRadius:999, fontSize:11.5, fontWeight:700, cursor:"pointer", whiteSpace:"nowrap",
                       background: on ? "rgba(60,110,255,.22)" : "rgba(255,255,255,.03)",
                       border: "1px solid " + (on ? "rgba(60,110,255,.55)" : "rgba(255,255,255,.08)"),
                       color: on ? "#fff" : "rgba(255,255,255,.5)",
                       boxShadow: on ? "0 0 6px rgba(60,110,255,.35)" : "none" }}>
              {label}
            </button>
          );
        })}
      </div>
      {/* TAB BAR */}
      <div style={{ display:"flex", overflowX:"auto", scrollbarWidth:"none", padding:"10px 14px 0", gap:0, borderBottom:"1px solid rgba(255,255,255,.06)", marginBottom:12 }}>
        {TABS.map(t => {
          const on = tab === t.key;
          return (
            <div key={t.key} onClick={() => setTab(t.key)}
                 style={{ padding:"8px 14px", fontSize:12, fontWeight: on ? 600 : 500, color: on ? "#4A7FFF" : "rgba(255,255,255,.3)", borderBottom: on ? "2px solid #4A7FFF" : "2px solid transparent", whiteSpace:"nowrap", cursor:"pointer", display:"flex", alignItems:"center", gap:5 }}>
              {t.icon ? <span style={{ fontSize:13 }}>{t.icon}</span> : null} {t.label}
            </div>
          );
        })}
      </div>
      {/* Date picker is hidden on the reorder tab — InsightReorderTab does not
          consume filterMode/filterDate, so showing it would imply a filter that
          is actually a no-op. CR finding (outside-diff). */}
      {tab !== "reorder" && (
        <InsightsDatePicker mode={filterMode} setMode={setFilterMode} dateStr={filterDate} setDateStr={setFilterDate} />
      )}

      {/* Order Audit button — admin-protected (Insights password gate already passed) */}
      <div style={{ padding:"0 14px 12px" }}>
        <button onClick={() => setAuditOpen(true)}
                style={{
                  width:"100%",
                  background: audit.diff !== 0 ? "rgba(248,113,113,.12)" : "rgba(60,110,255,.08)",
                  border: audit.diff !== 0 ? "1px solid rgba(248,113,113,.4)" : "1px solid rgba(60,110,255,.3)",
                  color: audit.diff !== 0 ? "#F87171" : "#4A7FFF",
                  borderRadius:10, padding:"10px 14px", fontSize:13, fontWeight:600, cursor:"pointer",
                  display:"flex", alignItems:"center", justifyContent:"center", gap:8,
                }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 9v2m0 4h.01M5 19h14a2 2 0 002-2v-1a8 8 0 10-16 0v1a2 2 0 002 2z"/></svg>
          Run Order Audit
          {audit.diff !== 0 && <span style={{ marginLeft:4, fontSize:11, fontWeight:700 }}>· {audit.diff} unaccounted</span>}
        </button>
      </div>

      <div style={{ padding:"0 14px 16px" }}
        onTouchStart={e => { touchStartX.current = e.touches[0].clientX; }}
        onTouchEnd={handleSwipe}>
        {content}
      </div>

      {/* AUDIT MODAL */}
      {auditOpen && <AuditModal audit={audit} onClose={() => setAuditOpen(false)} />}
    </div>
  );
}

// ─── AUDIT MODAL ──────────────────────────────────────────────────────────────
function AuditModal({ audit, onClose }) {
  const Section = ({ title, children, count, danger }) => (
    <div style={{ marginBottom:16, background:"rgba(4,5,10,1)", border: danger ? "1px solid rgba(248,113,113,.4)" : "1px solid rgba(60,110,255,.2)", borderRadius:10, padding:14 }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
        <div style={{ fontSize:12, fontWeight:700, color: danger ? "#F87171" : "#4A7FFF", textTransform:"uppercase", letterSpacing:"0.8px" }}>{title}</div>
        {count != null && <div style={{ fontSize:11, fontWeight:700, color:"#fff", background: danger ? "rgba(248,113,113,.2)" : "rgba(60,110,255,.2)", padding:"2px 9px", borderRadius:999 }}>{count}</div>}
      </div>
      {children}
    </div>
  );
  const Row = ({ label, value, highlight }) => (
    <div style={{ display:"flex", justifyContent:"space-between", padding:"4px 0", borderBottom:"1px solid rgba(255,255,255,.05)" }}>
      <span style={{ color:"rgba(255,255,255,.6)", fontSize:12 }}>{label}</span>
      <span style={{ color: highlight ? "#F87171" : "#fff", fontSize:12, fontWeight:600 }}>{value}</span>
    </div>
  );
  const fmt = (s) => s ? String(s).slice(0, 19).replace("T", " ") : "—";

  const OrderTable = ({ orders }) => {
    if (!orders.length) return <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, padding:"4px 0" }}>None.</div>;
    return (
      <div style={{ overflowX:"auto", marginTop:6 }}>
        <table style={{ width:"100%", fontSize:10, borderCollapse:"collapse", color:"#ddd" }}>
          <thead>
            <tr style={{ color:"rgba(255,255,255,.5)" }}>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>#</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>status</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>customer</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>product</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>created</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>readyAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>collectedAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>oosAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>tomorrowAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>flags</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id}>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)", color:"#6A9FFF", fontWeight:700 }}>{o.id}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)", color: o.status ? "#fff" : "#F87171" }}>{o.status === undefined ? "(undefined)" : (o.status || "(empty)")}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{o.customerName || "—"}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{(o.productName || "—") + (o.size ? ` Sz${formatSize(o.size, o)}` : "")}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.createdAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.readyAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.collectedAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.outOfStockAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.comingTomorrowAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)", fontSize:9, color:"#F87171" }}>
                  {[o.deleted&&"deleted", o.removed&&"removed", o.archived&&"archived"].filter(Boolean).join(",") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:9999, display:"flex", alignItems:"flex-start", justifyContent:"center", padding:"calc(20px + env(safe-area-inset-top, 0px)) 8px calc(20px + env(safe-area-inset-bottom, 0px))", overflowY:"auto" }}
         onClick={onClose}>
      <div onClick={e => e.stopPropagation()}
           style={{ width:"100%", maxWidth:560, background:"#000", border:"1px solid rgba(60,110,255,.4)", borderRadius:14, padding:16, color:"#fff", fontFamily:FONT, boxShadow:"0 0 32px rgba(60,110,255,.2)" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12, paddingBottom:10, borderBottom:"1px solid rgba(60,110,255,.2)" }}>
          <div>
            <div style={{ fontSize:14, fontWeight:800, color:"#fff" }}>Order Audit</div>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", marginTop:2 }}>{audit.today} · live snapshot</div>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"#fff", borderRadius:8, padding:"6px 12px", fontSize:12, cursor:"pointer" }}>Close</button>
        </div>

        {/* Reconciliation */}
        <Section title="Reconciliation (today)" danger={audit.diff !== 0} count={audit.diff !== 0 ? `Δ ${audit.diff}` : "OK"}>
          <Row label="Total orders in Firebase (all dates)" value={audit.totalAll} />
          <Row label="Orders created today (createdAt)" value={audit.totalToday} />
          <Row label="READY" value={audit.ready} />
          <Row label="COLLECTED" value={audit.collected} />
          <Row label="OUT_OF_STOCK" value={audit.oos} />
          <Row label="COMING_TOMORROW" value={audit.tomorrow} />
          <Row label="INCOMING" value={audit.incoming} />
          <Row label="Sum of all 5 statuses" value={audit.sumByStatus} />
          <Row label="Diff (unaccounted)" value={audit.diff} highlight={audit.diff !== 0} />
          <Row label="Returns logged today" value={audit.returnsToday} />
          <Row label="Net Sales (READY+COLLECTED − returns)" value={audit.netSales} />
        </Section>

        {/* Status distribution */}
        <Section title="Status distribution — today" count={audit.totalToday}>
          {Object.entries(audit.byStatusToday).sort((a,b) => b[1] - a[1]).map(([s, c]) => (
            <Row key={s} label={s} value={c} />
          ))}
        </Section>

        <Section title="Status distribution — all orders" count={audit.totalAll}>
          {Object.entries(audit.byStatusAll).sort((a,b) => b[1] - a[1]).map(([s, c]) => (
            <Row key={s} label={s} value={c} />
          ))}
        </Section>

        {/* Order number gaps + dups */}
        <Section title="Order number gaps (today)" count={audit.gaps.length} danger={audit.gaps.length > 0}>
          <Row label="Range" value={audit.minNum != null ? `#${audit.minNum} → #${audit.maxNum}` : "—"} />
          <Row label="Span" value={audit.minNum != null ? (audit.maxNum - audit.minNum + 1) : 0} />
          <Row label="Found" value={audit.totalToday} />
          <Row label="Missing" value={audit.gaps.length} highlight={audit.gaps.length > 0} />
          {audit.gaps.length > 0 && (
            <div style={{ marginTop:8, padding:8, background:"rgba(248,113,113,.06)", border:"1px solid rgba(248,113,113,.2)", borderRadius:6, color:"#F87171", fontSize:11, wordBreak:"break-all" }}>
              {audit.gaps.map(n => `#${n.toString().padStart(3,"0")}`).join("  ")}
            </div>
          )}
        </Section>

        <Section title="Duplicate order numbers" count={audit.dups.length} danger={audit.dups.length > 0}>
          {audit.dups.length === 0 ? <div style={{ color:"rgba(255,255,255,.4)", fontSize:11 }}>None.</div> :
            audit.dups.map(d => <Row key={d.orderNumber} label={`#${d.orderNumber}`} value={`${d.count}×`} highlight />)}
        </Section>

        {/* Anomaly tables */}
        <Section title="Orders with NO status" count={audit.ordersNoStatus.length} danger={audit.ordersNoStatus.length > 0}>
          <OrderTable orders={audit.ordersNoStatus} />
        </Section>

        <Section title="Orders with UNKNOWN/legacy status" count={audit.ordersUnknownStatus.length} danger={audit.ordersUnknownStatus.length > 0}>
          <OrderTable orders={audit.ordersUnknownStatus} />
        </Section>

        <Section title="Soft-deleted orders" count={audit.softDeleted.length} danger={audit.softDeleted.length > 0}>
          <OrderTable orders={audit.softDeleted} />
        </Section>

        <Section title="Multi-timestamp orders (changed mind)" count={audit.multiStamp.length}>
          <OrderTable orders={audit.multiStamp} />
        </Section>

        <Section title="UNACCOUNTED orders (the ghosts)" count={audit.unaccounted.length} danger={audit.unaccounted.length > 0}>
          {audit.unaccounted.length === 0
            ? <div style={{ color:"rgba(74,222,128,.7)", fontSize:11 }}>All today's orders fall into a known status. ✓</div>
            : <OrderTable orders={audit.unaccounted} />}
        </Section>

        <div style={{ textAlign:"center", paddingTop:8, color:"rgba(255,255,255,.3)", fontSize:10 }}>
          Tap outside or Close to dismiss · screenshot to share
        </div>
      </div>
    </div>
  );
}

// ─── PRIVACY POLICY PAGE ─────────────────────────────────────────────────────
function PrivacyPage() {
  const section = (num, title, children) => (
    <div style={{ marginBottom: "2rem" }}>
      <h2 style={{ fontSize: "1.1rem", fontWeight: "700", color: "#111", marginBottom: "0.5rem" }}>
        {num}. {title}
      </h2>
      <p style={{ color: "#444", lineHeight: "1.75", margin: 0 }}>{children}</p>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#fff", fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif", color: "#111" }}>
      <style>{`/* SF Pro Display — system font, no import needed */`}</style>

      {/* Header */}
      <div style={{ borderBottom: "1px solid #e5e7eb", padding: "1.25rem 1.5rem", display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <span style={{ fontFamily: "'Bebas Neue', system-ui", fontSize: "1.4rem", letterSpacing: "0.05em", color: "#111" }}>MARATHON CLUB</span>
      </div>

      {/* Content */}
      <div style={{ maxWidth: "680px", margin: "0 auto", padding: "2.5rem 1.5rem" }}>
        <h1 style={{ fontFamily: "'Bebas Neue'", fontSize: "2.2rem", letterSpacing: "0.04em", color: "#111", marginBottom: "0.4rem" }}>
          Privacy Policy
        </h1>
        <p style={{ color: "#9ca3af", fontSize: "0.88rem", marginBottom: "2.5rem" }}>Last updated: May 2026</p>

        {section(1, "Introduction",
          `Marathon Club ("we", "our", "us") is committed to protecting your privacy. This policy explains how we collect and use your information.`)}
        {section(2, "Information We Collect",
          "We collect your name and phone number when you place an order at our store. This information is provided by our store staff on your behalf.")}
        {section(3, "How We Use Your Information",
          "We use your phone number to send you WhatsApp notifications about your order status, including when your order is placed, ready for collection, out of stock, or available the next day.")}
        {section(4, "Data Storage",
          "Your order information is stored securely in Google Firebase. We retain order data for operational and business analytics purposes.")}
        {section(5, "WhatsApp Messages",
          "By placing an order at Marathon Club, you consent to receiving WhatsApp notifications about your order. Messages are sent via the Meta WhatsApp Business API.")}
        {section(6, "Your Rights",
          <>You may contact us at any time to request removal of your data by contacting us at{" "}
            <a href="mailto:distreda@gmail.com" style={{ color: "#FF3D00", textDecoration: "none" }}>distreda@gmail.com</a>.
          </>)}
        {section(7, "Contact",
          <>For any privacy-related questions, contact us at{" "}
            <a href="mailto:distreda@gmail.com" style={{ color: "#FF3D00", textDecoration: "none" }}>distreda@gmail.com</a>
            {" "}or visit us at Marathon Club, Durban, South Africa.
          </>)}
      </div>

      {/* Footer */}
      <div style={{ borderTop: "1px solid #e5e7eb", padding: "1.25rem 1.5rem", textAlign: "center" }}>
        <span style={{ color: "#9ca3af", fontSize: "0.8rem" }}>© {new Date().getFullYear()} Marathon Club. All rights reserved.</span>
      </div>
    </div>
  );
}

// ─── PWA: update banner + install prompts ────────────────────────────────────
// Listens for the custom events main.jsx dispatches on SW updates and the
// Android beforeinstallprompt capture. iOS prompt is detection-based.
// ── REACTIVATION NOTICE — "receiving stock woke this product up" ─────────────
// applyMovement auto-reactivates a deactivated product on any stock arrival
// and fires REACTIVATED_EVENT (src/utils/deactivation.js). This one global
// banner is how EVERY receive surface — restock, transfers in, returns,
// positive adjustments, count reviews — says so plainly on screen without each
// caller opting in. Auto-dismisses; tapping dismisses sooner.
function ReactivationNotice() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    let timer = null;
    const on = (e) => {
      const pid = e?.detail?.productId;
      const p = pid ? resolveProductById(pid) : null;
      setNotice({ name: p?.name || "A deactivated product" });
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 8000);
    };
    window.addEventListener(REACTIVATED_EVENT, on);
    return () => { window.removeEventListener(REACTIVATED_EVENT, on); clearTimeout(timer); };
  }, []);
  if (!notice) return null;
  return (
    <div onClick={() => setNotice(null)} role="status"
         style={{ position:"fixed", bottom:"calc(18px + env(safe-area-inset-bottom, 0px))", left:"50%", transform:"translateX(-50%)", zIndex:10000,
                  maxWidth:"min(92vw, 480px)", background:"#173B2A", border:"1px solid rgba(74,222,128,.55)",
                  color:"#C9F3D8", borderRadius:14, padding:"12px 16px", fontSize:13.5, fontWeight:600,
                  boxShadow:"0 4px 18px rgba(0,0,0,.45)", cursor:"pointer" }}>
      ▶ {notice.name} was deactivated — receiving stock reactivated it automatically. Refills and ordering resume.
    </div>
  );
}

function PWAUpdateBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onUpdate = () => setShow(true);
    window.addEventListener("pwa-update-available", onUpdate);
    return () => window.removeEventListener("pwa-update-available", onUpdate);
  }, []);
  if (!show) return null;
  const reload = () => {
    const w = window.__pwaWaiting;
    if (w) w.postMessage("skipWaiting"); // controllerchange in main.jsx triggers reload
    else window.location.reload();
  };
  return (
    <div onClick={reload} role="button"
         style={{ position:"fixed", top:"env(safe-area-inset-top, 0px)", left:0, right:0, zIndex:10000, background:"#4A7FFF", color:"#fff",
                  fontFamily:"-apple-system,BlinkMacSystemFont,'SF Pro Display',sans-serif", fontSize:13, fontWeight:600,
                  padding:"10px 14px", display:"flex", alignItems:"center", justifyContent:"center", gap:8,
                  cursor:"pointer", boxShadow:"0 2px 12px rgba(0,0,0,.4)" }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/>
      </svg>
      <span style={{ flex:1, textAlign:"center" }}>Update available — tap to refresh.</span>
      <span onClick={(e) => { e.stopPropagation(); setShow(false); }}
            style={{ padding:"0 6px", fontSize:18, lineHeight:1, opacity:0.85 }}>×</span>
    </div>
  );
}

function AndroidInstallChip() {
  const DISMISS_KEY = "pwa.installPrompt.dismissed";
  const [available, setAvailable] = useState(!!window.__pwaInstallPrompt);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1");
  useEffect(() => {
    const on = () => setAvailable(true);
    window.addEventListener("pwa-install-available", on);
    return () => window.removeEventListener("pwa-install-available", on);
  }, []);
  if (!available || dismissed) return null;
  const install = async () => {
    const e = window.__pwaInstallPrompt;
    if (!e) return;
    e.prompt();
    await e.userChoice.catch(() => {});
    window.__pwaInstallPrompt = null;
    setAvailable(false);
  };
  const dismiss = () => { localStorage.setItem(DISMISS_KEY, "1"); setDismissed(true); };
  return (
    <div style={{ position:"fixed", top:10, right:10, zIndex:9999, display:"flex", alignItems:"center", gap:6,
                  background:"rgba(60,110,255,.15)", border:"1px solid rgba(60,110,255,.5)", borderRadius:999,
                  padding:"6px 10px", backdropFilter:"blur(8px)" }}>
      <button onClick={install}
              style={{ background:"none", border:"none", color:"#4A7FFF", fontSize:12, fontWeight:700, cursor:"pointer", padding:0, display:"flex", alignItems:"center", gap:5 }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        Install Marathon
      </button>
      <span onClick={dismiss} style={{ color:"rgba(255,255,255,.5)", fontSize:14, cursor:"pointer", lineHeight:1, padding:"0 2px" }}>×</span>
    </div>
  );
}

function IOSInstallTooltip() {
  const DISMISS_KEY = "pwa.iosTooltip.dismissed";
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (localStorage.getItem(DISMISS_KEY) === "1") return;
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
    const isStandalone = window.navigator.standalone === true ||
      window.matchMedia("(display-mode: standalone)").matches;
    if (isIOS && isSafari && !isStandalone) setShow(true);
  }, []);
  if (!show) return null;
  const dismiss = () => { localStorage.setItem(DISMISS_KEY, "1"); setShow(false); };
  return (
    <div style={{ position:"fixed", left:10, right:10, bottom:"calc(14px + env(safe-area-inset-bottom, 0px))", zIndex:9999,
                  background:"rgba(4,5,10,.95)", border:"1px solid rgba(60,110,255,.5)", borderRadius:14,
                  padding:"12px 14px", display:"flex", alignItems:"center", gap:10,
                  boxShadow:"0 4px 24px rgba(0,0,0,.6)", backdropFilter:"blur(8px)",
                  fontFamily:"-apple-system,BlinkMacSystemFont,'SF Pro Display',sans-serif" }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
        <path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>
      </svg>
      <div style={{ flex:1, color:"#fff", fontSize:12, lineHeight:1.4 }}>
        Tap the share icon, then <strong style={{ color:"#4A7FFF" }}>Add to Home Screen</strong> to install Marathon.
      </div>
      <span onClick={dismiss} style={{ color:"rgba(255,255,255,.5)", fontSize:18, cursor:"pointer", lineHeight:1, padding:"0 4px" }}>×</span>
    </div>
  );
}
/*@lifted core33: MAX_PHOTOS, MAX_VIDEOS (engine/core.jsx)*/

function BroadcastGroupsView({ authUser, onExit }) {/*@lifted useBroadcastGroupsEngine (engine/broadcastGroups.jsx)*/
  const {
    groups, loadError, selectedIds, caption, setCaption, media, showConfirm, setShowConfirm, sending, sendError, sendSuccess, fileInputRef, history,
    fetchGroups, selectedGroups, totalRecipients, photoCount, videoCount, hasGroups, hasCaption, hasDoneMedia, anyMediaPending, canSend, toggleGroup,
    handleAddMedia, removeMedia, handleConfirmSend, closeModal,
  } = useBroadcastGroupsEngine({ authUser, onExit });/*@back*/

  return (
    <div style={{ minHeight:"100vh", background:BG, color:"#fff", fontFamily:FONT, paddingBottom:"3rem" }}>
      <BroadcastTopBar onExit={onExit} onRefresh={fetchGroups} refreshing={groups === null} />

      <div style={{ maxWidth:430, margin:"0 auto", padding:"1rem", display:"flex", flexDirection:"column", gap:"1rem" }}>

        <BroadcastSection title="Groups" trailing={hasGroups ? `${selectedIds.size} selected` : null}>
          {groups === null && !loadError && <div style={{ color:"#555", fontSize:"0.85rem", padding:"0.5rem 0" }}>Loading groups…</div>}
          {loadError && <BroadcastErrorBlock onRetry={fetchGroups}>{loadError}</BroadcastErrorBlock>}
          {groups && groups.length === 0 && !loadError && (
            <div style={{ color:"#666", fontSize:"0.85rem", padding:"0.5rem 0" }}>No groups returned by the broadcast service.</div>
          )}
          {groups && groups.map(g => (
            <BroadcastGroupRow key={g.id} group={g} selected={selectedIds.has(g.id)} onToggle={() => toggleGroup(g.id)} />
          ))}
        </BroadcastSection>

        <BroadcastSection title="Caption" trailing={`${caption.length}/1024`}>
          <textarea
            value={caption}
            onChange={e => setCaption(e.target.value.slice(0, 1024))}
            placeholder="Write your broadcast message…"
            rows={4}
            style={{ width:"100%", background:"transparent", color:"#fff", border:"none", outline:"none", padding:"0.25rem 0", fontSize:"0.95rem", fontFamily:FONT, resize:"vertical" }}
          />
        </BroadcastSection>

        <BroadcastSection
          title="Media"
          trailing={(photoCount < MAX_PHOTOS || videoCount < MAX_VIDEOS) ? (
            <button onClick={() => fileInputRef.current?.click()} style={{ ...bBlue, padding:"0.35rem 0.75rem" }}>+ Add</button>
          ) : null}
        >
          <input ref={fileInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/3gpp,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.3gp,.webm" onChange={handleAddMedia} style={{ display:"none" }} />
          <div style={{ fontSize:"0.75rem", color:"#9CA3AF", marginBottom: media.length > 0 ? "0.55rem" : "0.4rem" }}>
            Photos: <span style={{ color: photoCount >= MAX_PHOTOS ? "#F87171" : "#fff", fontWeight:600 }}>{photoCount}/{MAX_PHOTOS}</span>
            <span style={{ color:"#444", padding:"0 8px" }}>·</span>
            Videos: <span style={{ color: videoCount >= MAX_VIDEOS ? "#F87171" : "#fff", fontWeight:600 }}>{videoCount}/{MAX_VIDEOS}</span>
          </div>
          {media.length === 0 && (
            <div style={{ color:"#666", fontSize:"0.85rem" }}>Optional. Up to {MAX_PHOTOS} photos (JPG/PNG/WEBP, 16 MB each) and {MAX_VIDEOS} videos (MP4/MOV, 200 MB each).</div>
          )}
          {media.length > 0 && (
            <div style={{ display:"flex", flexWrap:"wrap", gap:"0.5rem" }}>
              {media.map(m => <BroadcastMediaThumb key={m.id} item={m} onRemove={() => removeMedia(m.id)} />)}
            </div>
          )}
        </BroadcastSection>

        {(hasGroups || hasCaption || hasDoneMedia) && (
          <BroadcastSection>
            <div style={{ color:"#9CA3AF", fontSize:"0.85rem", marginBottom:"0.75rem", lineHeight:1.4 }}>
              {hasGroups
                ? <>Sending to <span style={{ color:BLUE_L, fontWeight:600 }}>{selectedIds.size}</span> group{selectedIds.size === 1 ? "" : "s"} · ~<span style={{ color:BLUE_L, fontWeight:600 }}>{totalRecipients.toLocaleString()}</span> recipient{totalRecipients === 1 ? "" : "s"}</>
                : "Select at least one group to send."}
            </div>
            <button
              onClick={() => setShowConfirm(true)}
              disabled={!canSend}
              style={{
                width:"100%", padding:"0.9rem",
                background: canSend ? BLUE : "rgba(60,110,255,.15)",
                color: canSend ? "#fff" : "rgba(255,255,255,.4)",
                border:"none", borderRadius:RADIUS, fontSize:"1rem", fontWeight:600,
                cursor: canSend ? "pointer" : "default",
              }}>
              {anyMediaPending ? "Uploading media…" : "Send Broadcast"}
            </button>
          </BroadcastSection>
        )}

        <BroadcastSection title="Recent Broadcasts">
          {history.length === 0 && <div style={{ color:"#666", fontSize:"0.85rem" }}>No broadcasts yet.</div>}
          {history.map(item => <BroadcastHistoryRow key={item.id} item={item} />)}
        </BroadcastSection>
      </div>

      {showConfirm && (
        <BroadcastConfirmModal
          selectedGroups={selectedGroups}
          totalRecipients={totalRecipients}
          caption={caption.trim()}
          donePhotoCount={media.filter(m => m.status === "done" && m.kind === "image").length}
          doneVideoCount={media.filter(m => m.status === "done" && m.kind === "video").length}
          sending={sending}
          sendError={sendError}
          sendSuccess={sendSuccess}
          onCancel={closeModal}
          onConfirm={handleConfirmSend}
        />
      )}
    </div>
  );
}

function BroadcastTopBar({ onExit, onRefresh, refreshing }) {
  return (
    <div style={{ position:"sticky", top:"env(safe-area-inset-top, 0px)", zIndex:10, background:"rgba(0,0,0,.85)", backdropFilter:"blur(10px)", borderBottom:BORDER, padding:"0.75rem 1rem", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
      <button onClick={onExit} style={{ background:"transparent", border:"none", color:BLUE, cursor:"pointer", fontSize:"0.9rem", fontWeight:600, padding:"4px 8px", display:"flex", alignItems:"center", gap:6 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        Exit
      </button>
      <div style={{ fontSize:"0.95rem", fontWeight:600, color:"#fff" }}>Group Broadcast</div>
      <button onClick={onRefresh} disabled={refreshing} style={{ background:"transparent", border:"none", color:BLUE, cursor: refreshing ? "default" : "pointer", padding:"4px 8px", opacity: refreshing ? 0.4 : 1 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: refreshing ? "bcastSpin 1s linear infinite" : "none" }}>
          <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>
        </svg>
      </button>
    </div>
  );
}

function BroadcastSection({ title, trailing, children }) {
  return (
    <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"0.9rem", boxShadow:GLOW }}>
      {title && (
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:"0.6rem", gap:8 }}>
          <div style={{ fontSize:"0.7rem", fontWeight:800, color:BLUE, letterSpacing:"2px", textTransform:"uppercase" }}>{title}</div>
          {trailing != null && <div style={{ fontSize:"0.75rem", color:"#666" }}>{trailing}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

function BroadcastErrorBlock({ children, onRetry }) {
  return (
    <div style={{ background:"rgba(248,113,113,.08)", border:"1px solid rgba(248,113,113,.3)", borderRadius:10, padding:"0.7rem", color:"#F87171", fontSize:"0.85rem", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
      <div>{children}</div>
      {onRetry && (
        <button onClick={onRetry} style={{ background:"transparent", border:"1px solid rgba(248,113,113,.3)", color:"#F87171", borderRadius:10, padding:"0.35rem 0.75rem", fontWeight:600, fontSize:"0.8rem", cursor:"pointer" }}>Retry</button>
      )}
    </div>
  );
}

function BroadcastGroupRow({ group, selected, onToggle }) {
  return (
    <div onClick={onToggle} style={{ display:"flex", alignItems:"center", gap:10, padding:"0.6rem 0", borderBottom:"1px solid rgba(255,255,255,.04)", cursor:"pointer" }}>
      <div style={{ width:22, height:22, borderRadius:6, background: selected ? BLUE : "transparent", border: selected ? `1px solid ${BLUE}` : "1px solid rgba(255,255,255,.18)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
        {selected && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
      </div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:"0.9rem", color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{group.name || group.id}</div>
        <div style={{ fontSize:"0.75rem", color:"#666", display:"flex", alignItems:"center", gap:6, marginTop:2 }}>
          <span>{(group.participantCount || 0).toLocaleString()} {group.participantCount === 1 ? "person" : "people"}</span>
          {group.isAdmin && <span style={{ background:"rgba(60,110,255,.15)", color:BLUE_L, padding:"1px 7px", borderRadius:999, fontSize:"0.7rem", fontWeight:600 }}>admin</span>}
        </div>
      </div>
    </div>
  );
}

function BroadcastMediaThumb({ item, onRemove }) {
  return (
    <div style={{ position:"relative", width:72, height:72, borderRadius:10, overflow:"hidden", background:"rgba(255,255,255,.05)", border:BORDER, flexShrink:0 }}>
      {item.kind === "image"
        ? <img src={item.previewUrl} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
        : <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center" }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
          </div>}
      {item.status === "uploading" && (
        <div style={{ position:"absolute", inset:0, background:"rgba(0,0,0,.55)", display:"flex", alignItems:"center", justifyContent:"center", color:BLUE_L, fontSize:"0.7rem", fontWeight:600 }}>Uploading…</div>
      )}
      {item.status === "error" && (
        <div
          onClick={() => item.error && alert(item.error)}
          title={item.error || ""}
          style={{ position:"absolute", inset:0, background:"rgba(150,20,20,.7)", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", color:"#fff", textAlign:"center", padding:4, cursor: item.error ? "pointer" : "default" }}>
          <div style={{ fontSize:"0.7rem", fontWeight:600 }}>Failed</div>
          {item.error && (
            <div style={{ fontSize:"0.55rem", marginTop:2, opacity:0.9, lineHeight:1.15, display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden", padding:"0 2px" }}>
              {item.error}
            </div>
          )}
        </div>
      )}
      <button onClick={onRemove} style={{ position:"absolute", top:3, right:3, width:20, height:20, borderRadius:999, background:"rgba(0,0,0,.7)", border:"none", color:"#fff", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  );
}

function BroadcastHistoryRow({ item }) {
  const when = item.timestamp ? new Date(item.timestamp) : null;
  const rel  = when ? bcastRelTime(when) : "";
  const errored = item.status && item.status !== "ok";
  return (
    <div style={{ padding:"0.6rem 0", borderBottom:"1px solid rgba(255,255,255,.04)" }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8 }}>
        <div style={{ fontSize:"0.8rem", color:"#888" }}>{rel}</div>
        {errored && <span style={{ color:"#F87171", fontSize:"0.7rem", fontWeight:600 }}>FAILED</span>}
      </div>
      <div style={{ fontSize:"0.78rem", color:"#9CA3AF", marginTop:2 }}>
        {(item.groupCount || 0)} group{item.groupCount === 1 ? "" : "s"} · ~{(item.totalRecipients || 0).toLocaleString()} recipient{item.totalRecipients === 1 ? "" : "s"} · {(item.mediaCount || 0)} media
      </div>
      {item.captionPreview && (
        <div style={{ fontSize:"0.82rem", color:"#fff", marginTop:4, fontStyle:"italic" }}>"{item.captionPreview}"</div>
      )}
    </div>
  );
}
/*@lifted core34: bcastRelTime (engine/core.jsx)*/

function BroadcastConfirmModal({ selectedGroups, totalRecipients, caption, donePhotoCount, doneVideoCount, sending, sendError, sendSuccess, onCancel, onConfirm }) {
  const success = !!sendSuccess;
  return (
    <div style={{ position:"fixed", inset:0, zIndex:10000, background:"rgba(0,0,0,.7)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"1rem" }}>
      <div style={{ width:"100%", maxWidth:400, background:CARD, border:BORDER_BRIGHT, borderRadius:RADIUS, padding:"1.25rem", boxShadow:GLOW, fontFamily:FONT }}>
        <h2 style={{ margin:0, fontSize:"1.1rem", color:"#fff", fontWeight:600 }}>
          {success ? "Broadcast sent" : "Confirm broadcast"}
        </h2>

        {!success && (
          <>
            <div style={{ marginTop:"0.85rem", fontSize:"0.85rem", color:"#9CA3AF", lineHeight:1.4 }}>
              Sending to <span style={{ color:BLUE_L, fontWeight:600 }}>{selectedGroups.length}</span> group{selectedGroups.length === 1 ? "" : "s"}, ~<span style={{ color:BLUE_L, fontWeight:600 }}>{totalRecipients.toLocaleString()}</span> recipient{totalRecipients === 1 ? "" : "s"}:
            </div>
            <ul style={{ margin:"0.5rem 0 0", padding:"0 0 0 1rem", color:"#bbb", fontSize:"0.82rem", maxHeight:150, overflowY:"auto" }}>
              {selectedGroups.map(g => (
                <li key={g.id}>{g.name || g.id} ({(g.participantCount || 0).toLocaleString()})</li>
              ))}
            </ul>

            {caption && (
              <div style={{ marginTop:"0.85rem" }}>
                <div style={{ fontSize:"0.7rem", color:"#666", letterSpacing:"1.5px", textTransform:"uppercase", fontWeight:600 }}>Caption</div>
                <div style={{ marginTop:4, fontSize:"0.85rem", color:"#ddd", lineHeight:1.4, maxHeight:120, overflow:"auto", whiteSpace:"pre-wrap" }}>{caption}</div>
              </div>
            )}

            {(donePhotoCount > 0 || doneVideoCount > 0) && (
              <div style={{ marginTop:"0.6rem", fontSize:"0.8rem", color:"#9CA3AF" }}>
                Media: {donePhotoCount} photo{donePhotoCount === 1 ? "" : "s"}, {doneVideoCount} video{doneVideoCount === 1 ? "" : "s"}
              </div>
            )}

            {sendError && (
              <div style={{ marginTop:"0.85rem", color:"#F87171", fontSize:"0.85rem", background:"rgba(248,113,113,.08)", border:"1px solid rgba(248,113,113,.3)", borderRadius:10, padding:"0.6rem" }}>
                {sendError}
              </div>
            )}

            <div style={{ marginTop:"1rem", display:"flex", gap:"0.6rem" }}>
              <button onClick={onCancel} disabled={sending} style={{ flex:1, padding:"0.7rem", background:"transparent", border:"1px solid rgba(255,255,255,.18)", color:"#9CA3AF", borderRadius:RADIUS, fontSize:"0.9rem", fontWeight:600, cursor: sending ? "default" : "pointer", opacity: sending ? 0.5 : 1 }}>
                Cancel
              </button>
              <button onClick={onConfirm} disabled={sending} style={{ flex:1.4, padding:"0.7rem", background: sending ? "rgba(60,110,255,.4)" : BLUE, border:"none", color:"#fff", borderRadius:RADIUS, fontSize:"0.9rem", fontWeight:600, cursor: sending ? "default" : "pointer" }}>
                {sending ? "Sending…" : (sendError ? "Retry" : "Confirm & Send")}
              </button>
            </div>
          </>
        )}

        {success && (
          <>
            <div style={{ marginTop:"0.85rem", color:"#4ADE80", fontSize:"0.9rem" }}>
              Broadcast queued successfully.
            </div>
            <div style={{ marginTop:"0.6rem", fontSize:"0.78rem", color:"#666", lineHeight:1.5 }}>
              {sendSuccess.broadcastId && <div>Broadcast ID: <code style={{ color:"#9CA3AF" }}>{sendSuccess.broadcastId}</code></div>}
              {sendSuccess.durationMs != null && <div>Took {(sendSuccess.durationMs / 1000).toFixed(1)} s</div>}
            </div>
            <button onClick={onCancel} style={{ marginTop:"1rem", width:"100%", padding:"0.7rem", background:BLUE, border:"none", color:"#fff", borderRadius:RADIUS, fontSize:"0.9rem", fontWeight:600, cursor:"pointer" }}>
              Done
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// One-time global keyframe for the refresh-icon spin animation.
if (typeof document !== "undefined" && !document.getElementById("__bcast_spin")) {
  const s = document.createElement("style");
  s.id = "__bcast_spin";
  s.textContent = "@keyframes bcastSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}";
  document.head.appendChild(s);
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin Google Sign-In (Phase 1.5)
// ─────────────────────────────────────────────────────────────────────────────
// Triggered by visiting the site with #admin in the URL, e.g.
//   https://marathon-club.web.app/#admin
// Sign-in opens a Google popup. Only a super-admin email (Junid or Jafer) is allowed; any other Google
// account is signed out immediately and an error is shown.
//
// While admin is signed in:
//   • All views render normally (the home hero shows the bare name; the one
//     sign-out is the red row at the bottom of the home page).
//   • request.auth.token.email is a super admin → broadcast Cloud Functions
//     and broadcast-media writes are allowed.
//
// Sign-out drops back to anonymous (not fully out) so the database keeps
// working for the next visitor on the device.


// The TEMPORARY Concrete Products card's mount: the live taxonomy (labels for
// the subcategory filter) and the Concrete live set (unmarking one live there
// also switches its Concrete listing off). temporaryCards.js removes it.
function ConcreteProductsCardRoute({ products }) {
  const { registry } = useTaxonomy();
  const live = useConcreteLiveSet(true);
  return <ConcreteProductsCard products={products} ProductPhoto={ProductPhoto} registry={registry} liveOnConcrete={live} onExit={() => (window.location.hash = "")} />;
}

function AdminSignInScreen({ onCancel }) {
  const [busy,  setBusy]  = useState(false);
  const [error, setError] = useState(null);

  async function handleSignIn() {
    setBusy(true); setError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!isSuperAdminEmail(result.user.email)) {
        const wrong = result.user.email;
        await signOut(auth); // existing onAuthStateChanged effect re-signs anonymously
        setError(`Wrong account: ${wrong}. Sign in with an admin Google account.`);
        return;
      }
      window.location.hash = ""; // success → parent unmounts this screen
    } catch (err) {
      if (err.code === "auth/popup-closed-by-user") return;
      if (err.code === "auth/operation-not-allowed") {
        setError("Google Sign-In is not enabled in Firebase Console.");
        return;
      }
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight:"100vh", background:BG, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:FONT, padding:"1rem" }}>
      <div style={{ width:"100%", maxWidth:380, background:CARD, border:BORDER, borderRadius:RADIUS, padding:"2rem 1.5rem", boxShadow:GLOW }}>
        <h1 style={{ margin:0, fontSize:"1.5rem", color:"#fff", fontWeight:600 }}>Admin Sign In</h1>
        <p style={{ marginTop:"0.5rem", marginBottom:"1.5rem", color:"#888", fontSize:"0.875rem", lineHeight:1.5 }}>
          Use an admin Google account (Junid or Jafer).
        </p>
        <button
          onClick={handleSignIn}
          disabled={busy}
          style={{ width:"100%", padding:"0.875rem", background:BLUE, color:"#fff", border:"none", borderRadius:"10px", fontSize:"1rem", fontWeight:600, cursor:busy ? "default" : "pointer", opacity:busy ? 0.6 : 1 }}>
          {busy ? "Signing in…" : "Sign in with Google"}
        </button>
        {error && (
          <div style={{ marginTop:"1rem", color:"#F87171", fontSize:"0.875rem", lineHeight:1.4 }}>{error}</div>
        )}
        <div style={{ marginTop:"1.5rem", textAlign:"center" }}>
          <span onClick={onCancel} style={{ color:"#666", fontSize:"0.85rem", cursor:"pointer" }}>Cancel</span>
        </div>
      </div>
    </div>
  );
}

// The "Signed in: {name}" pill is GONE (owner directive 2026-08-08). It floated
// top-right over every phone route and some desktop ones; the who-am-I signal
// now lives in exactly one place — the bare name in the home hero (both
// branches of RoleSelector) — and the one sign-out stays HomeSignOutRow at the
// bottom of home.

// ─── APP INNER ────────────────────────────────────────────────────────────────
// The post-AuthGate shell. Auth state + permissions arrive via the
// PermissionsContext provided by <AuthGate>; we no longer manage anon sign-in
// here (AuthGate handles the #tv anon path; everything else requires real
// login). Junid's #admin Google popup path still works for super-admin —
// the wantAdmin/AdminSignInScreen render happens when an unauthenticated
// session navigates to #admin, *before* AuthGate has provided context
// (which means this branch only ever fires when isSuperAdmin === false from
// AuthGate's perspective, e.g. signed out from the Google session).
function AppInner() {/*@lifted useAppEngine (engine/root.jsx)*/
  const {
    authUser, permRecord, isSuperAdmin, hasPermission, deviceIdentity, push, mute, foregroundPush, insightsAuthReady, displayChecksRouteOpen, stockRole,
    canAccessStock, hubCountRouteOpen, stockHoldRouteOpen, displayRegRouteOpen, stockAuditRouteOpen, shopifyRouteOpen, socialRouteOpen, tvAdRouteOpen,
    aiStudioRouteOpen, canMint, hash, wantAdmin, wantUserMgmt, wantPushAssign, wantCostWatch, wantMirrorFleet, wantNewArrivals, wantBlackFriday,
    wantHouseStyles, wantBfCandidates, wantBfSaleList, wantPhotoReplacement, wantConcreteProducts, wantNetwork, wantOnlineOrders, wantShipping,
    wantDeviceCodes, role, setRole, orderNetwork, products, myShop, ordersHeld, orders, sharedOrders, returnsLog,
  } = useAppEngine();/*@back*/

  // ── ORDER AUDIT — runs on every render; logs only when numbers mismatch ────
  // Run window.__orderAudit() in the console for the full report.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const today = getSADateString();
    // "display_request" = a wall-walk display refill task (displayRequestCore.js):
    // a known state with no customer half, not a corrupt status.
    const KNOWN = new Set(["ready","collected","out_of_stock","tomorrow","on_hold","incoming","coming_tomorrow","display_request"]);

    const onTodayCreated  = orders.filter(o => o.createdAt && o.createdAt.slice(0,10) === today);
    const onTodayTouched  = orders.filter(o => {
      const ts = o.createdAt || o.updatedAt || o.readyAt || o.collectedAt;
      return ts && ts.slice(0,10) === today;
    });

    window.__orderAudit = () => {
      console.log("══════════════════════════════════════════════════════════════════");
      console.log("ORDER AUDIT — today =", today);
      console.log("══════════════════════════════════════════════════════════════════");

      console.log("Total orders in Firebase:", orders.length);
      console.log("Created today (createdAt):", onTodayCreated.length);
      console.log("Touched today (any timestamp):", onTodayTouched.length);

      // Status distribution across ALL orders + today only
      const byStatusAll = {};
      const byStatusToday = {};
      orders.forEach(o => {
        const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
        byStatusAll[s] = (byStatusAll[s] || 0) + 1;
      });
      onTodayCreated.forEach(o => {
        const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
        byStatusToday[s] = (byStatusToday[s] || 0) + 1;
      });
      console.log("Status distribution (all orders):", byStatusAll);
      console.log("Status distribution (today only):", byStatusToday);

      // Order number gaps — sneaker orders only (clothing "Shop Refill" ids are
      // R{n}-{i} on their own counter; digit-stripping them fakes gaps/dupes).
      const todayNums = onTodayCreated
        .filter(o => o.customerName !== "Shop Refill")
        .filter(o => isSharedSequenceOrderKey(o.id))   // shared sequence only — see the Insights audit
        .map(o => parseInt(String(o.id).replace(/[^0-9]/g, ""), 10))
        .filter(n => !isNaN(n));
      const minNum = todayNums.length ? Math.min(...todayNums) : null;
      const maxNum = todayNums.length ? Math.max(...todayNums) : null;
      const present = new Set(todayNums);
      const gaps = [];
      if (minNum !== null && maxNum !== null) {
        for (let i = minNum; i <= maxNum; i++) {
          if (!present.has(i)) gaps.push(i);
        }
      }
      console.log("Order number range today:", minNum, "→", maxNum, "(span:", maxNum - minNum + 1, ")");
      console.log("MISSING order numbers in range:", gaps.length, gaps);
      // Duplicates
      const dupCount = {};
      todayNums.forEach(n => dupCount[n] = (dupCount[n] || 0) + 1);
      const dups = Object.entries(dupCount).filter(([, c]) => c > 1);
      console.log("DUPLICATE order numbers today:", dups.length, dups);

      // Orders with no/empty/unknown status
      const ordersNoStatus = onTodayCreated.filter(o => !o.status || String(o.status).trim() === "");
      const ordersUnknownStatus = onTodayCreated.filter(o => o.status && !KNOWN.has(o.status));
      console.log("Orders today with NO status:", ordersNoStatus.length, ordersNoStatus.map(o => ({id:o.id, createdAt:o.createdAt, status:o.status})));
      console.log("Orders today with UNKNOWN/legacy status:", ordersUnknownStatus.length, ordersUnknownStatus.map(o => ({id:o.id, status:o.status, createdAt:o.createdAt})));

      // Soft-delete flags
      const softDeleted = onTodayCreated.filter(o => o.deleted === true || o.removed === true || o.archived === true);
      console.log("Orders flagged deleted/removed/archived:", softDeleted.length, softDeleted.map(o => ({id:o.id, deleted:o.deleted, removed:o.removed, archived:o.archived})));

      // Multi-timestamp anomalies
      const multiStamp = onTodayCreated.filter(o => {
        const stamps = [o.readyAt, o.outOfStockAt, o.comingTomorrowAt].filter(Boolean);
        return stamps.length > 1;
      });
      console.log("Orders with MULTIPLE status timestamps (changed mind):", multiStamp.length, multiStamp.map(o => ({id:o.id, status:o.status, readyAt:o.readyAt, outOfStockAt:o.outOfStockAt, comingTomorrowAt:o.comingTomorrowAt})));

      // Reconciliation math
      const ready     = onTodayCreated.filter(o => o.status === STATUS.READY).length;
      const collected = onTodayCreated.filter(o => o.status === STATUS.COLLECTED).length;
      const oos       = onTodayCreated.filter(o => o.status === STATUS.OUT_OF_STOCK).length;
      const tomorrow  = onTodayCreated.filter(o => o.status === STATUS.COMING_TOMORROW).length;
      const incoming  = onTodayCreated.filter(o => o.status === STATUS.INCOMING).length;
      const sum       = ready + collected + oos + tomorrow + incoming;
      const returnsToday = returnsLog.filter(r => (r.timestamp||"").slice(0,10) === today).length;
      console.log("══════════════════════════════════════════════════════════════════");
      console.log("RECONCILIATION (today, by status):");
      console.log("  READY            :", ready);
      console.log("  COLLECTED        :", collected);
      console.log("  OUT_OF_STOCK     :", oos);
      console.log("  COMING_TOMORROW  :", tomorrow);
      console.log("  INCOMING         :", incoming);
      console.log("  ─────────────────────");
      console.log("  Sum              :", sum);
      console.log("  Total today      :", onTodayCreated.length);
      console.log("  Diff (unaccounted):", onTodayCreated.length - sum);
      console.log("  Returns today    :", returnsToday);
      console.log("  Net Sales        : (ready+collected) − returns =", (ready + collected) - returnsToday);
      console.log("══════════════════════════════════════════════════════════════════");

      // Show every unaccounted-for order
      const accounted = new Set([STATUS.READY, STATUS.COLLECTED, STATUS.OUT_OF_STOCK, STATUS.COMING_TOMORROW, STATUS.INCOMING, "display_request"]);
      const unaccounted = onTodayCreated.filter(o => !accounted.has(o.status));
      if (unaccounted.length) {
        console.log("UNACCOUNTED-FOR ORDERS:", unaccounted.length);
        console.table(unaccounted.map(o => ({
          id: o.id,
          status: o.status === undefined ? "(undefined)" : (o.status || "(empty)"),
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
          readyAt: o.readyAt,
          collectedAt: o.collectedAt,
          outOfStockAt: o.outOfStockAt,
          comingTomorrowAt: o.comingTomorrowAt,
          deleted: o.deleted,
          customerName: o.customerName,
          productName: o.productName,
        })));
      }
      console.log("Tip: full data available as window.__orderAudit.data");
      window.__orderAudit.data = { today, orders, onTodayCreated, byStatusAll, byStatusToday, gaps, dups, ordersNoStatus, ordersUnknownStatus, softDeleted, multiStamp, unaccounted, returnsToday };
    };

    // Auto-run silent reconciliation on every render — only logs if numbers don't add up
    if (onTodayCreated.length > 0) {
      const ready     = onTodayCreated.filter(o => o.status === STATUS.READY).length;
      const collected = onTodayCreated.filter(o => o.status === STATUS.COLLECTED).length;
      const oos       = onTodayCreated.filter(o => o.status === STATUS.OUT_OF_STOCK).length;
      const tomorrow  = onTodayCreated.filter(o => o.status === STATUS.COMING_TOMORROW).length;
      const incoming  = onTodayCreated.filter(o => o.status === STATUS.INCOMING).length;
      const sum = ready + collected + oos + tomorrow + incoming;
      if (sum !== onTodayCreated.length) {
        console.warn("🚨 ORDER COUNT MISMATCH — run window.__orderAudit() for details", {
          total: onTodayCreated.length,
          sum,
          diff: onTodayCreated.length - sum,
        });
      }
    }
  }, [orders, returnsLog]);
  // ── END ORDER AUDIT ────────────────────────────────────────────────────────

  // ── Global edge-swipe-back gesture ──────────────────────────────────────────
  // Swipe right starting within 30px of the left edge → go back to role selector.
  // Attached at document level so it covers every view without modifying each one.
  const edgeSwipeStartX = useRef(null);
  useEffect(() => {
    if (!role) return; // only active when a view is showing

    const onTouchStart = (e) => {
      const x = e.touches[0].clientX;
      edgeSwipeStartX.current = x <= 30 ? x : null;
    };

    const onTouchEnd = (e) => {
      if (edgeSwipeStartX.current === null) return;
      const dx = e.changedTouches[0].clientX - edgeSwipeStartX.current;
      edgeSwipeStartX.current = null;
      if (dx > 80) {
        // Clear Insights/Customers auth so the password is required next time
        if (role === ROLES.INSIGHTS)     sessionStorage.removeItem(INSIGHTS_SESSION_KEY);
        if (role === ROLES.CUSTOMERS_DB) sessionStorage.removeItem(CUSTOMERS_SESSION_KEY);
        setRole(null);
      }
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchend",   onTouchEnd,   { passive: true });
    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchend",   onTouchEnd);
    };
  }, [role]);
  // ────────────────────────────────────────────────────────────────────────────

  // ── ALL CONDITIONAL RETURNS AFTER ALL HOOKS ─────────────────────────────────
  // (Privacy page handled by the outer App wrapper before AuthGate mounts.)

  // Helper: enforce permission on each role-keyed view. If user lacks the
  // permission (e.g. via direct hash navigation that bypassed the tile list),
  // render nothing so the role-reset effect above can drop them to the
  // selector. The UI alone is bypassable; server-side Rules (Phase 2) are
  // the real enforcement.
  const guard = (roleKey, node) => hasPermission(ROLE_TO_PERMISSION[roleKey]) ? node : null;

  let view = null;
  if (wantDeviceCodes) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    // Junid, or MC's enrolled code-making device. Anyone else signed in as a
    // real account gets the admin sign-in (which only Junid can pass).
    view = (isSuperAdmin || deviceIdentity?.canManageCodes === true)
      ? <DeviceCodesCard isOwner={isSuperAdmin} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantConcreteProducts) {
    view = canVerifyBrand(authUser, permRecord)
      ? <ConcreteProductsCardRoute products={products} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantBfCandidates) {
    view = isSuperAdmin
      ? <BfCandidatesScreen api={bfCandidatesApi} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantPhotoReplacement) {
    view = authUser
      ? <PhotoReplacementScreen products={products} uid={authUser.uid} actions={photoReplacementActions} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantBfSaleList) {
    view = authUser
      ? <BfSaleStoreList api={bfCandidatesApi} store={decodeURIComponent(hash.split("/")[1] || "") || null} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantHouseStyles) {
    view = isSuperAdmin
      ? <HouseStylesPage onExit={() => (window.location.hash = "#black-friday")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantBlackFriday) {
    view = isSuperAdmin
      ? <BlackFridayScreen api={blackFridayApi} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantNewArrivals) {
    view = (isSuperAdmin || hasPermission("shopify_publish"))
      ? <NewArrivalsScreen api={newArrivalsApi} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantOnlineOrders) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    view = isSuperAdmin
      ? <OnlineOrdersSettingsCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantNetwork) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    view = isSuperAdmin
      ? <NetworkSettingsCard authUser={authUser} products={products} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantShipping) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    view = isSuperAdmin
      ? <ShippingCard authUser={authUser} products={products} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantMirrorFleet) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    // A non-super-admin never gets the card mounted, so none of its reads
    // happen and the kill switch is never rendered. Layer 1 is the tile,
    // layer 3 the component's own identical check.
    view = isSuperAdmin
      ? <MirrorFleetCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantCostWatch) {
    // ── THE ROUTE GATE (layer 1 of 2) ──────────────────────────────────────
    // A non-super-admin never gets the card mounted, so none of its reads
    // happen. Layer 2 is the component's own identical check, evaluated
    // independently; deleting either still leaves a working client gate. The
    // enforcement that matters is the RTDB rule on /cost_watch.
    view = isSuperAdmin
      ? <CostWatchCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantPushAssign) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    // A non-super-admin never gets the card mounted at all, so none of its
    // reads happen. Layer 1 is the tile; layer 3 — the only one that is
    // ENFORCEMENT rather than UI — is the RTDB rule that refuses the write
    // (PUSH-ASSIGNMENT-RULES-DEPLOY.md). The component re-checks this same
    // condition independently, so deleting either client layer still leaves a
    // working client gate.
    view = isSuperAdmin
      ? <PushAssignmentsCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantUserMgmt) {
    // ── THE ROUTE GATE (layer 1 of 2) ──────────────────────────────────────
    // A REAL check: a non-super-admin never gets UserManagement mounted at all,
    // so none of its state, effects or subscriptions are created. They get the
    // admin sign-in screen instead — the same thing #admin shows, and the useful
    // response, since the usual way to reach this route unauthorized is to open
    // a deep link before signing in.
    //
    // Layer 2 is the component's own gate, which re-checks the identical
    // condition independently (src/components/UserManagement.jsx). Neither layer
    // relies on the other; deleting either one leaves a working gate. That was
    // NOT true before: both comments claimed the other side was gating, and only
    // the component actually was.
    //
    // Hash-routed sub-paths (/#admin/users/<uid>) are parsed inside the
    // component; this only decides whether it renders.
    view = isSuperAdmin
      ? <UserManagement authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantAdmin && !isSuperAdmin) {
    view = <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (!role) {
    view = <RoleSelector onSelect={setRole} orders={orders} returnsLog={returnsLog} products={products} hasPermission={hasPermission} canAccessStock={canAccessStock} isSuperAdmin={isSuperAdmin} push={push} mute={mute} />;
  } else if (role === ROLES.INSIGHTS)     view = guard(ROLES.INSIGHTS,     <InsightsView   onExit={() => setRole(null)} ordersHeld={ordersHeld} />);
  else if (role === ROLES.SOURCE)         view = guard(ROLES.SOURCE,       <SourceView     orders={orders} returnsLog={returnsLog} products={products} onExit={() => setRole(null)} />);
  else if (role === ROLES.RETURNS)        view = guard(ROLES.RETURNS,      <ReturnsView    orders={orders} products={products} onExit={() => setRole(null)} />);
  else if (role === ROLES.CUSTOMERS_DB)   view = guard(ROLES.CUSTOMERS_DB, <CustomersView  onExit={() => setRole(null)} />);
  else if (role === ROLES.DISPLAY) {
    // TV mode is chrome-free, but a hidden top-right DOUBLE-tap exits back to
    // the view picker (TvDisplayMockup renders the invisible zone from onExit).
    view = guard(ROLES.DISPLAY, <TvWithAutoCollect orders={sharedOrders} section={tvSectionForShop(orderNetwork, myShop)} onExit={() => setRole(null)} />);
  }
  else if (role === ROLES.ADMIN)     view = guard(ROLES.ADMIN,            <AdminView     products={products} orders={orders} onExit={() => setRole(null)} />);
  // AI Studio is route-guarded on the REAL isSuperAdmin flag (verified email),
  // not a grantable permission string — a non-super-admin who lands here via a
  // persisted role or manual state gets null and drops back to the selector.
  else if (role === ROLES.AI_STUDIO) view = aiStudioRouteOpen ? <AiStudioView products={products} onExit={() => setRole(null)} /> : null;
  // Display Checks — route-guarded on the module gate (master flag + super-admin
  // or store-scoped grant); a viewer who no longer qualifies gets null and the
  // reset effect drops them home. Shell only — reads no data.
  else if (role === ROLES.DISPLAY_CHECKS) view = displayChecksRouteOpen ? <DisplayChecks onExit={() => setRole(null)} products={products} /> : null;
  else if (role === ROLES.STOCK)     view = canAccessStock ? <StockView products={products} orders={orders} ordersScope={myShop} onExit={() => setRole(null)} /> : null;
  // TEMPORARY — hub sneaker stock-take. `products` is passed (not re-read): App
  // already holds the catalogue, and the count view freezes it on entry.
  // viewer.stockRole is the STORED role, deliberately NOT the super-admin-widened
  // `stockRole` above: the RTDB rules read /users/{uid}/stockRole and know nothing
  // about the client super-admin list, so the write gate must be told the truth or it would
  // promise corrections it cannot deliver.
  else if (role === ROLES.HUB_SNEAKER_COUNT) view = hubCountRouteOpen
    ? <DuplicatesHome products={products} actorRole={stockRole}
        viewer={{ email: authUser?.email, stockRole: permRecord?.stockRole || null }}
        onExit={() => setRole(null)} />
    : null;
  // TEMPORARY — Shipment Release (count-integrity hold lane). The view
  // re-checks owner/delegate against the live config; actorRole is the widened
  // stockRole because the release writes are transfer_in movements, which the
  // live rules allow for any stockRole holder.
  else if (role === ROLES.STOCK_HOLD) view = stockHoldRouteOpen
    ? <StockHoldRelease viewer={{ email: authUser?.email, uid: authUser?.uid }}
        actorRole={stockRole} onExit={() => setRole(null)} />
    : null;
  else if (role === ROLES.DISPLAY_REGISTRATION) view = displayRegRouteOpen
    // `orders`/`ordersScope` are for the Unregistered Displays tab that now
    // lives inside this card: the wall walk raises display requests, and its
    // one-open-request guard is only as wide as the order feed it can see, so
    // it needs the scope to refuse a wall it cannot read. Same two props the
    // Stock console passed it before the move.
    ? <DisplayRegistrationView products={products} orders={orders} ordersScope={myShop} myShop={myShop} onExit={() => setRole(null)} />
    : null;
  else if (role === ROLES.STOCK_AUDIT) view = stockAuditRouteOpen
    // `products` is the list App already streams for every screen — the row
    // photos come off it, so a picture costs the audit snapshot nothing.
    ? <StockAuditView products={products} myShop={myShop} onExit={() => setRole(null)} />
    : null;
  else if (role === ROLES.HEALTH)    view = canAccessStock ? <HealthView products={products} onExit={() => setRole(null)} onOpenMissingProducts={() => setRole(ROLES.MISSING_PRODUCTS)} /> : null;
  // Missing Products — its own route (22 Nov 2026). Same gate as Inventory Health.
  else if (role === ROLES.MISSING_PRODUCTS) view = canAccessStock ? <MissingProductsScreen products={products} onExit={() => setRole(null)}
    onOpenEnginePolicy={enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags }) ? () => setRole(ROLES.ENGINE_POLICY) : null} /> : null;
  else if (role === ROLES.TOTAL_STOCK) view = canAccessStock ? <NetworkTotals products={products} onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.STOCK_LOCATOR) view = canAccessStock ? <StockLocator products={products} onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.ATTENTION) view = canAccessStock ? <AttentionView products={products} onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.MARKETING) view = canAccessStock ? <MarketingView products={products} onExit={() => setRole(null)} /> : null;
  // The Display Register route is GONE (2026-08-06): displays are hub stock and
  // the register merged into HubCleanup behind ROLES.HUB_SNEAKER_COUNT above.
  // Shopify Publishing — the full-page review tab. Reads /shopify_publish in
  // partial slices only; writes only /shopify_publish (store-enforced).
  else if (role === ROLES.SHOPIFY_PUBLISH) view = shopifyRouteOpen
    ? <ShopifyPublishTabs products={products} onExit={() => setRole(null)} />
    : null;
  // Social — the content engine. Reads /social_posts in bounded per-status
  // queries and /social_style_refs one page at a time; writes only those two
  // nodes. It cannot post: the Mac mini publisher does that, and re-checks
  // approval itself at the moment of sending.
  else if (role === ROLES.SOCIAL) view = socialRouteOpen
    ? <SocialView products={products} onExit={() => setRole(null)} />
    : null;
  // TV Ad — writes /settings/tvAd only; the TV screen overlay reads it live.
  else if (role === ROLES.TV_AD) view = tvAdRouteOpen
    ? <TvAdSettingsCard onExit={() => setRole(null)} />
    : null;
  // ── ENGINE POLICY — GATE 2 OF 3: THE ROUTE ────────────────────────────────
  // Evaluated INDEPENDENTLY of the tile. A persisted role in localStorage, a
  // pasted hash, or hand-edited component state all arrive here, and none of
  // them reach the screen: the check is on the live Firebase Auth email and the
  // live /users record, neither of which a stored value can forge.
  //
  // The viewer object is built HERE, inline, from this component's own values —
  // it is deliberately not the tile's `enginePolicyViewer`. Two gates sharing
  // one object would be one gate with two call sites.
  //
  // `stockRole` rides along on the viewer PASSED TO THE CARD but is deliberately
  // NOT part of the gate: it decides only whether the Seating tab's three
  // direct-to-RTDB buttons can write, which is the question the live rules ask
  // (see enginePolicySeatingWritable). It opens nothing on its own.
  //
  // A refused viewer gets AdminSignInScreen, not a refusal — the same treatment
  // #admin/users has had since PR #302, and the useful response, because the
  // ordinary way to land here unauthorized is a deep link opened before signing
  // in with the owner's Google account. Deliberately NOT `null`: null would let
  // the role-reset effect bounce them home with no explanation of what to do.
  //
  // ROLES.ENGINE_POLICY is also deliberately absent from that reset effect, so
  // the sign-in screen stays up long enough to be used instead of being reset
  // out from under the viewer on the next render.
  //
  // Gate 3 (the server) and gate 2b (the component's own check, which holds no
  // hooks so a refused viewer opens nothing) are both real and independent.
  // Deleting any one of the three must fail tests.
  else if (role === ROLES.ENGINE_POLICY) view = enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags })
    ? <EnginePolicyCard viewer={{ email: authUser?.email, permFlags: permRecord?.permFlags, stockRole: permRecord?.stockRole }} products={products} onExit={() => setRole(null)} />
    : <AdminSignInScreen onCancel={() => setRole(null)} />;
  else if (role === ROLES.CARD_RECON) view = guard(ROLES.CARD_RECON, <CardReconScreen onExit={() => setRole(null)} />);
  // GATE 2 of 2 for Card Slip: the per-till scope on the person's own record.
  else if (role === ROLES.CARD_SLIP) view = hasSlipScope(permRecord) ? <CardSlipScreen onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.BARCODES)  view = <BarcodeCatalog products={products} canMint={canMint} myShop={myShop} onExit={() => setRole(null)} />;
  else if (role === ROLES.PRICE_LABELS) view = <PriceLabels onExit={() => setRole(null)} />;
  // ROLES.LABEL_PRINT has no route of its own any more (S46): Print Labels opens
  // inside Display Registration. A device that saved it as its last screen is
  // sent home (the effect above).
  else if (role === ROLES.ASSISTANT) view = guard(ROLES.ASSISTANT,        <AssistantView products={products} orders={sharedOrders} onExit={() => setRole(null)} />);
  else if (role === ROLES.WAREHOUSE) view = guard(ROLES.WAREHOUSE,        <WarehouseView products={products} onExit={() => setRole(null)} />);
  else if (role === ROLES.CUSTOMER)  view = guard(ROLES.CUSTOMER,         <CustomerView  orders={sharedOrders} shop={myShop} onExit={() => setRole(null)} />);
  else if (role === ROLES.BROADCAST_GROUPS) view = guard(ROLES.BROADCAST_GROUPS, <BroadcastGroupsView authUser={authUser} onExit={() => setRole(null)} />);

  // "This device's clock is wrong" — gated on ROLE, not on tree position. Being a
  // child of AuthGate is NOT enough to mean staff-only: ROLES.DISPLAY renders the
  // SAME TvWithAutoCollect the #tv shell does, right here inside AppInner, so a
  // tree-placed banner would paint across the customer queue board — DISPLAY is
  // customer-facing and carries no staff chrome. Sibling of the boundary, so a
  // crash in `view` still leaves it up.
  const showClockWarning = role !== ROLES.DISPLAY;

  return (
    <>
      <PWAUpdateBanner />
      <ReactivationNotice />
      {/* Sibling of the boundary, like the clock warning: a crash in `view`
          still leaves the alert on screen. */}
      <PushBanner banner={foregroundPush.banner} onOpen={foregroundPush.open} onDismiss={foregroundPush.dismiss} />
      {showClockWarning && <ClockWarningBanner />}
      {!role && <AndroidInstallChip />}
      {!role && <IOSInstallTooltip />}
      {/* One shared /insights_log subscription for the whole-node readers
          (Insights, Customers, Admin). LAZY — a session that never opens one of
          those screens downloads nothing — and released ~5 min after the last
          consumer unmounts so the 18.73 MB is not held on a tablet that has
          moved on. See src/insights/InsightsLogProvider.jsx. */}
      <InsightsLogProvider authReady={insightsAuthReady}>
        <AppErrorBoundary key={role || "home"}>{view}</AppErrorBoundary>
      </InsightsLogProvider>
    </>
  );
}

// ─── TV DISPLAY-TIDY WRAPPER ──────────────────────────────────────────────────
// Side-effects layer around <TvDisplayMockup>. This is now DISPLAY-ONLY — it
// never writes order state to RTDB. Collection is confirmed solely by a real POS
// sale (marathon-pos-app sell-by-order-number), so an order stays live in /orders
// until it's actually sold. Watches the live orders list purely to tidy the board:
// • IN-STOCK READY → display-hidden after TV_EXPIRY_MS = 8 min (NO DB write; the
//   order stays READY/live so a still-browsing customer can pay later). This used
//   to auto-flip READY→COLLECTED, which retired orders mid-visit and broke the POS
//   lookup — removed.
// • OUT-OF-STOCK → display-hidden after TV_EXPIRY_MS (stays OOS as kept demand).
// • COMING_TOMORROW → display-hidden after TV_TOMORROW_HIDE_MS = 15 min.
// All three are display-only; Ref-Sets dedupe across multiple TV screens and prune
// entries on order removal. Manual warehouse "Collected" (changeStatus) is separate
// and unchanged — a deliberate human action still collects + logs restock.
const TV_TOMORROW_HIDE_MS = 15 * 60 * 1000;

// TV display form of a layby invoice number: strip the padding zeros so the board
// shows "L-45" instead of "L-00045" (the padded form is too wide for the number
// slot). Falls back to the raw value for any non-standard / migrated invoice shape.
function laybyTvNumber(invoiceNo) {
  const s = String(invoiceNo || "").trim();
  const m = s.match(/^([A-Za-z]+)[-\s]?0*(\d+)$/);
  return m ? `${m[1].toUpperCase()}-${m[2]}` : s;
}

// ─── PICKUP-BOARD VOICE (preloaded OpenAI clips, network-free playback) ────────
// The board speaks "Order number <digits>, <phrase>" when an order NEWLY becomes
// ready / out-of-stock / tomorrow. The store network is always slow, so we DO NOT
// fetch audio at announcement time (a live callable + clip download stalls and the
// order never gets read). Instead the TV preloads a tiny FIXED vocabulary of
// OpenAI-generated clips ONCE at startup — "Order number", the ten digit words,
// and the three phrase clips — decodes them into a single Web Audio context, and
// then assembles every announcement LOCALLY (gapless, works even if the network
// later drops). The old robotic browser speechSynthesis engine and the per-clip
// callable playback are gone; the voice is a single hardcoded OpenAI voice.
// The browser's autoplay unlock is kept alive by tvVoiceKeeper (no tap on a
// TV launched from deploy/tv; any incidental touch re-arms it elsewhere).
const TV_VOICE_VOICE        = "nova"; // hardcoded OpenAI TTS voice for the board
const ANNOUNCE_REPEATS      = 2;      // say each announcement this many times
const ANNOUNCE_WORD_GAP_S   = 0.05;   // silence between words inside one announcement
const ANNOUNCE_REPEAT_GAP_S = 0.45;   // silence between repeats / back-to-back orders
const ANNOUNCE_MAX_AGE_MS   = 5 * 60 * 1000; // only read out a transition this recent — a late vocab load must not recite long-since-ready orders (margin also tolerates modest warehouse↔TV clock skew)
// Fixed vocabulary: token → the exact text each preloaded clip says. Digit-by-digit
// number reading keeps the whole set to ~15 tiny clips (vs a clip per 1–999 number).
// The pickupVoice callable's `vocab` mode generates + caches exactly these.
const VOICE_VOCAB = {
  order_number: "Order number",
  d0: "zero", d1: "one", d2: "two",   d3: "three", d4: "four",
  d5: "five", d6: "six", d7: "seven", d8: "eight", d9: "nine",
  ready:    "ready for collection",
  oos:      "out of stock",
  tomorrow: "scheduled for tomorrow",
  enabled:  "Pickup announcements on",
};

function TvWithAutoCollect({ orders: ordersRaw, onExit, section = null }) {
  // ── IS THE ORDERS READ LIVE? (28 Nov 2026) ──────────────────────────────────
  // Read off the list itself (its error / settled / answered flags — no extra
  // listener): the status line and the watchdog in TvDisplayMockup act on it.
  const [boardFeedOkAt, setBoardFeedOkAt] = useState(null);
  const feedOk = feedAnswered(ordersRaw);
  const feedErr = !!ordersRaw?.error;
  // The status is the CURRENT read's: a new scope's read that has not answered
  // yet (useOrders hands an unsettled list after a shop switch) is "Waiting
  // for orders", never "live" on the strength of the previous shop's answer
  // (CodeRabbit, #1027). Stamped on the first good answer of each read — not
  // on every order update.
  useEffect(() => {
    if (feedOk) setBoardFeedOkAt((at) => at ?? Date.now());
    else if (!feedErr) setBoardFeedOkAt(null);
  }, [feedOk, feedErr]);
  // A refusal shows red only once it has lasted REFUSED_SHOW_MS: the first
  // retry (3 s) usually mends a passing cancel.
  const [refusedShown, setRefusedShown] = useState(false);
  useEffect(() => {
    if (!feedErr) { setRefusedShown(false); return undefined; }
    const t = setTimeout(() => setRefusedShown(true), REFUSED_SHOW_MS);
    return () => clearTimeout(t);
  }, [feedErr]);
  const boardFeed = useMemo(() => ({ error: feedErr && refusedShown, lastOkAt: boardFeedOkAt }), [feedErr, refusedShown, boardFeedOkAt]);
  // The customer pickup board shows REAL customer orders only. "Shop Refill"
  // rows are internal clothing-refill (CR) requests that live in the SAME
  // /orders node — the warehouse Order Queue already excludes them (see the
  // hubOrders filter), but the TV historically merged everything, so fulfilled
  // refills leaked onto the customer board as stuck "Incoming" (their base
  // status stays "incoming"; the CR flow resolves via clothingRefillStatus).
  // Drop them here so they never reach the board, the announcer, or the timers.
  // Steady clock so the Hub 2 dispatch hold reveals on time (a held order flips
  // INCOMING → READY purely with the passage of time, not a data change).
  const [revealClock, setRevealClock] = useState(() => serverNowMs());
  useEffect(() => {
    const id = setInterval(() => setRevealClock(serverNowMs()), 10 * 1000);
    return () => clearInterval(id);
  }, []);
  // Each board shows its own division's orders only (Junid, 9 Nov 2026), and
  // no website order at all (Junid, 30 Nov 2026) — utils/tvBoardOrders.js.
  // Everything downstream (columns, timers, the pickup voice) reads `orders`,
  // so a website order is neither shown nor spoken.
  const { registry: boardNetwork } = useNetwork();
  const orders = useMemo(
    () => tvBoardOrders(ordersRaw, boardNetwork, section)
      .map(o => holdHub2Ready(o, revealClock)),      // hold Hub 2 "Ready" until its reveal instant
    [ordersRaw, revealClock, boardNetwork, section]
  );
  // Dedupe markers are keyed by a composite of order.id + createdAt rather
  // than id alone. order.id is daily-scoped (it's the orderNumber, which
  // resets each day — see project memory project_order_number_daily_reset),
  // so without the createdAt suffix yesterday's "001" marker would silently
  // carry over to today's brand-new "001" and either auto-collect it the
  // instant it appears or hide it forever from COMING_TOMORROW.
  const orderKey = (o) => `${o.id}:${o.createdAt || ""}`;
  const hiddenReadyRef    = useRef(new Set());  // READY rows hidden from the TV after 8 min (display-only — NO collect)
  const hiddenOosRef      = useRef(new Set());  // OOS hidden from the TV (display-only)
  const hiddenTomorrowRef = useRef(new Set());
  const [tick, setTick]   = useState(0);

  // ── VOICE PICKUP ANNOUNCEMENTS (preloaded OpenAI clips) ──────────────────────
  // Speak "Order number <digits>, <phrase>" when an order NEWLY becomes ready /
  // out-of-stock / tomorrow. The fixed vocabulary (VOICE_VOCAB) is fetched + decoded
  // ONCE at mount into a single Web Audio context, then every announcement is
  // assembled from those buffers and scheduled LOCALLY — no per-order network, so it
  // survives the store's slow link. TV device ONLY. Orders already terminal at load
  // are SEEDED (never read out). The audio unlock is owned by tvVoiceKeeper: it
  // starts audio on load with no gesture where the browser allows it (the kiosk
  // launcher's autoplay flag), re-arms on any touch/focus, and only reports
  // "blocked" when the browser really refused — the one case a hint is shown.
  const kiosk = useMemo(() => isKioskLaunch(typeof window === "undefined" ? "" : window.location.search), []);
  // Armed on an earlier load (localStorage): this screen tries to speak even
  // before audio is confirmed running — each announcement resumes it itself.
  const armedBefore = useMemo(() => { try { return readVoiceArmed(window.localStorage); } catch { return false; } }, []);
  const [voiceState, setVoiceState] = useState("starting");
  const voiceUnlocked = voiceWanted({ kiosk, state: voiceState, armedBefore }); // kiosk speaks on the first event, gesture or not
  const keeperRef    = useRef(null);
  const [hintGone, setHintGone] = useState(false); // the corner hint dismisses itself; comes back when audio is blocked again or an announcement is dropped
  const liveSrcRef   = useRef(new Set()); // every scheduled clip not yet ended, so a stuck queue can be cancelled whole
  const [vocabReady, setVocabReady] = useState(false); // true once the clip vocabulary is decoded — STATE (not just the ref) so a late load re-fires the announce effect and catches orders that went ready during the load window
  const announcedRef = useRef(null); // Set of announced order keys; null until seeded with the load-time backlog
  const audioCtxRef  = useRef(null); // shared AudioContext (created on mount for decode; resumed on the unlock tap)
  const bufsRef      = useRef(null); // Map token → decoded AudioBuffer; null until the vocabulary finishes loading
  const chainEndRef  = useRef(0);    // AudioContext time cursor so queued clips schedule back-to-back, never overlap
  const MAX_QUEUE_AHEAD_S = 25;      // never schedule more than this far past now — a batch of ready orders must not become a minutes-long recital (there is no mute)

  // Preload the vocabulary once: pull each clip's URL from the pickupVoice callable
  // (`vocab` mode generates + caches them server-side), fetch the bytes, and decode
  // into AudioBuffers. Retries a few times because startup may hit the slow network —
  // unlike a live announcement, startup has time to wait. No user gesture needed to
  // decode; only playback later requires the unlock tap.
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;                                  // no Web Audio → board runs silent (no crash)
    const ctx = audioCtxRef.current || (audioCtxRef.current = new Ctx());
    const TOKENS = Object.keys(VOICE_VOCAB);
    const decoded = new Map();                         // persists ACROSS retries — a flaky link only re-fetches the clips still missing, never the whole set again
    const load = async (attempt = 0) => {
      try {
        const res = await httpsCallable(functions, "pickupVoice")({ vocab: true, voice: TV_VOICE_VOICE });
        const urls = res?.data?.urls || {};
        await Promise.all(TOKENS.map(async (tok) => {
          if (decoded.has(tok)) return;                // already have this clip from a prior attempt
          const url = urls[tok];
          if (!url) return;
          const r = await fetch(url);
          if (!r.ok) throw new Error(`clip ${tok} http ${r.status}`); // don't hand an error body to decodeAudioData
          const ab = await r.arrayBuffer();
          const buf = await ctx.decodeAudioData(ab.slice(0));
          if (buf) decoded.set(tok, buf);              // legacy callback-style decode returns undefined — skip, don't store a dud
        }));
        if (cancelled) return;
        // Require the FULL vocabulary — a partial set would drop digits mid-number.
        if (decoded.size === TOKENS.length) {
          bufsRef.current = decoded;
          setVocabReady(true);                         // re-fires the announce effect → orders that went ready mid-load still get read
          return;
        }
        throw new Error(`vocab incomplete (${decoded.size}/${TOKENS.length})`);
      } catch (e) {
        if (cancelled) return;
        // Never give up permanently (the point is surviving a flaky link), but widen
        // the interval sharply once it's clearly a persistent failure (corrupt clip,
        // unsupported decoder) so a doomed load can't hammer the callable forever.
        const delay = attempt < 20 ? Math.min(120000, 4000 * (attempt + 1)) : 20 * 60000;
        retryTimer = setTimeout(() => load(attempt + 1), delay);
      }
    };
    load();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      // Close the context on unmount so scheduled clips stop (no ghost audio over the
      // admin UI after exit) and we don't leak toward Chrome's ~6-context ceiling.
      // close() REJECTS if already closed — swallow it (an unhandled rejection trips
      // the app's fatal error banner).
      try { const p = audioCtxRef.current?.close?.(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }
      audioCtxRef.current = null;
    };
  }, []);

  // Keep the audio unlock alive for the page's whole life (declared AFTER the
  // vocab effect so the context exists when the keeper first pokes it).
  useEffect(() => {
    const keeper = createVoiceKeeper({
      getCtx: () => audioCtxRef.current,
      storage: (() => { try { return window.localStorage; } catch { return null; } })(),
      win: window, doc: document,
      onChange: (st) => { setVoiceState(st); if (st === "blocked") setHintGone(false); },
      onDrop: () => setHintGone(false),
    });
    keeperRef.current = keeper;
    keeper.start();
    return () => { keeper.stop(); keeperRef.current = null; };
  }, []);

  // Tell the update checker a TV board is on screen — also when it is mounted
  // in-app for the DISPLAY role, where there is no #tv hash — so nothing
  // reloads it while the store is open (updateChecker.isTvScreen).
  useEffect(() => {
    setTvBoardMounted(true);
    return () => setTvBoardMounted(false);
  }, []);

  // The hint is small and goes away by itself; any touch re-arms regardless.
  const showHint = shouldShowVoiceHint({ kiosk, state: voiceState }) && !hintGone;
  useEffect(() => {
    if (!showHint) return undefined;
    const t = setTimeout(() => setHintGone(true), 60 * 1000);
    return () => clearTimeout(t);
  }, [showHint]);

  // Schedule a list of vocabulary tokens to play gaplessly, one after another, after
  // anything already queued (chainEndRef). Silently no-ops until the buffers are
  // loaded and voice is wanted, so a call before either is harmless. Waits for the
  // context to be running (resume + one retry), and if the audio clock has not
  // moved 3 s after scheduling, cancels the stuck queue and retries once.
  const playTokens = (tokens, label = tokens.join(" "), isRetry = false, gapBefore = 0) => {
    const keeper = keeperRef.current;
    if (!audioCtxRef.current || !bufsRef.current || !voiceUnlocked || !keeper) return;
    keeper.whenRunning(() => {
      const ctx = audioCtxRef.current, bufs = bufsRef.current;
      if (!ctx || !bufs) return;
      const sources = [];
      // The gap is applied HERE, when the clips are actually scheduled — not
      // up front, where a wait for audio to resume would stack the gaps.
      let t = Math.max(ctx.currentTime + 0.02, Math.max(chainEndRef.current, ctx.currentTime) + gapBefore);
      for (const tok of tokens) {
        const buf = bufs.get(tok);
        if (!buf) continue;
        try {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          src.start(t);
          sources.push(src);
          liveSrcRef.current.add(src);
          src.onended = () => liveSrcRef.current.delete(src);
        } catch (e) {
          console.warn(`TV voice: could not schedule "${tok}" for "${label}":`, e?.message || e);
          continue;
        }
        t += buf.duration + ANNOUNCE_WORD_GAP_S;
      }
      chainEndRef.current = t;
      keeper.guardStart({
        // The WHOLE queue on the frozen clock, not just this announcement — or
        // the earlier ones would play over the retry once the clock moves.
        sources: [...liveSrcRef.current], label,
        onCancel: () => { liveSrcRef.current.clear(); chainEndRef.current = 0; },
        retry: isRetry ? null : () => playTokens(tokens, label, true, gapBefore),
      });
    }, label);
  };

  const enableVoice = () => {
    // The corner hint was tapped. The capture-phase listener in tvVoiceKeeper
    // has already resumed the context inside this same gesture; this confirms
    // out loud that it worked (the only time the board says "Pickup
    // announcements on" — the silent re-arm on any other touch says nothing).
    setHintGone(true);
    keeperRef.current?.poke("hint tap");
    const ctx = audioCtxRef.current, bufs = bufsRef.current;
    if (ctx && bufs?.get("enabled")) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = bufs.get("enabled");
        src.connect(ctx.destination);
        src.start(ctx.currentTime + 0.05);
        chainEndRef.current = ctx.currentTime + 0.05 + bufs.get("enabled").duration;
      } catch { /* ignore */ }
    }
  };

  // Status → phrase-clip token. Keyed by orderKey:status so each TRANSITION is
  // announced once (e.g. Out-of-stock → Ready later gets both). The board's other
  // column (Incoming) is intentionally not announced.
  const ANNOUNCE_PHRASE = {
    [STATUS.READY]:           "ready",
    [STATUS.OUT_OF_STOCK]:    "oos",
    [STATUS.COMING_TOMORROW]: "tomorrow",
  };
  const announceKey = (o) => `${orderKey(o)}:${o.status}`;

  // Detect newly-announceable status transitions → announce once each.
  useEffect(() => {
    if (announcedRef.current === null) {
      if (!orders || orders.length === 0) return;                          // wait for the first populated load
      announcedRef.current = new Set(orders.filter(o => ANNOUNCE_PHRASE[o.status]).map(announceKey)); // seed backlog, don't read out
      return;
    }
    const seen = announcedRef.current;
    const liveKeys = new Set((orders || []).map(orderKey));
    for (const k of seen) if (!liveKeys.has(k.slice(0, k.lastIndexOf(":")))) seen.delete(k); // prune vanished orders
    for (const o of (orders || [])) {
      const phraseTok = ANNOUNCE_PHRASE[o.status];
      if (!phraseTok) continue;
      // A website order is on the board but is NEVER spoken: no customer is
      // waiting at the counter for it (Junid, 2026-10-21).
      if (o.channel === "online") continue;
      const k = announceKey(o);
      if (seen.has(k)) continue;
      // Unlocked but the vocabulary hasn't loaded yet → do NOT mark seen; leave the
      // order so this effect re-fires when vocabReady flips and reads it then. Without
      // this, an order that goes ready during the (slow-network) load window is marked
      // done and silently lost forever — the exact failure this feature exists to fix.
      if (voiceUnlocked && !vocabReady) continue;
      seen.add(k);                                                          // mark announced even when locked so unlocking later won't dump a backlog
      if (!voiceUnlocked) continue;
      // Freshness guard: only announce a RECENT transition. After a long vocab-load
      // outage (retry-forever) the catch-up would otherwise recite orders that went
      // ready many minutes ago — already collected or hidden from the board. Marked
      // seen above, so a stale one is skipped for good, not re-evaluated.
      // Key the timestamp to the status being ANNOUNCED — updateStatus stamps only the
      // new status and never clears the old ones, so a fixed readyAt||oosAt||… chain
      // would read a stale earlier stamp on a corrective 2nd transition (Ready→OOS)
      // and wrongly drop it. Only these 3 statuses reach here (ANNOUNCE_PHRASE gate).
      const ts = (o.status === STATUS.READY ? o.readyAt
                : o.status === STATUS.OUT_OF_STOCK ? o.outOfStockAt
                : o.comingTomorrowAt) || o.updatedAt;
      if (!ts || serverNowMs() - new Date(ts).getTime() > ANNOUNCE_MAX_AGE_MS) continue;
      const ctx = audioCtxRef.current;
      // Backlog cap: if clips are already queued far past now (a batch of orders just
      // went ready), skip rather than pile on — there's no mute, so an unbounded queue
      // would become a multi-minute recital. Skipped orders are already on-screen.
      if (ctx && chainEndRef.current - ctx.currentTime > MAX_QUEUE_AHEAD_S) continue;
      // Read the order number digit-by-digit from the preloaded clips (leading zeros
      // dropped, but a bare "0" kept). Customer order ids are numeric; a non-numeric
      // id (shouldn't reach here — laybys aren't announced) is skipped, not misread.
      const num = String(o.id ?? "").replace(/^0+(?=\d)/, "");
      const digits = num.split("").filter(c => /[0-9]/.test(c)).map(d => "d" + d);
      if (!digits.length) continue;
      const seq = ["order_number", ...digits, phraseTok];
      for (let i = 0; i < ANNOUNCE_REPEATS; i++) {                          // repeat so it's not missed
        playTokens(seq, `Order ${num}`, false, ANNOUNCE_REPEAT_GAP_S);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, voiceUnlocked, vocabReady]);
  // Layby collections tracked on the customer board exactly like orders: when the
  // cashier sends a pull request the invoice number appears in INCOMING; once the
  // warehouse marks it Sent it moves to READY and hides on the SAME 8-min timer as
  // orders. Only "collect" pulls (return_to_stock are internal cancellations).
  const laybyPulls = useLaybyPulls();
  const laybyOrders = useMemo(() => (laybyPulls || [])
    .filter(p => p && p.invoiceNo && dispositionOf(p) !== DISPOSITION.RETURN_TO_STOCK && pullOnTvBoard(p, section))
    .map(p => {
      const st = p.status || PULL_STATUS.PENDING;
      const num = laybyTvNumber(p.invoiceNo);
      if (st === PULL_STATUS.PENDING) {
        return { id: num, status: STATUS.INCOMING, isLayby: true,
                 createdAt: p.requestedAt || p.createdAt || p.updatedAt || "" };
      }
      if (st === PULL_STATUS.SENT) {
        return { id: num, status: STATUS.READY, isLayby: true,
                 readyAt: p.sentAt, updatedAt: p.sentAt, createdAt: p.sentAt || p.requestedAt || "" };
      }
      return null; // rejected / returnedToStock → not shown on the board
    })
    .filter(Boolean), [laybyPulls, section]);
  const allOrders = useMemo(() => [...(orders || []), ...laybyOrders], [orders, laybyOrders]);

  // Live specials for the advertising band (fail-open inside the hook: an
  // unreadable /specials just leaves the rail off). Subscribed here so BOTH
  // TV mounts (#tv kiosk and the in-app DISPLAY role) carry the ads.
  // The Concrete board draws no Marathon specials, so it does not read them.
  const boardDivision = tvDivisionForSection(section);
  const specials = useSpecials(boardDivision !== "concrete");

  // ── NO SELF-RELOAD ON THE TV ────────────────────────────────────────────────
  // This board used to poll index.html every 60 s and reload the page
  // the moment a new bundle was deployed. Every reload is a fresh page with no
  // user gesture, so Chrome re-locks audio — with 5–10 hosting deploys a day,
  // that is why the pickup voice switched on in the morning was silent by
  // midday. The TV route is now never force-reloaded (updateChecker exempts it
  // too): a new bundle reaches the TV when the deploy/tv launcher restarts
  // Chrome — at boot, after a crash, and once a night at 04:30 while the store
  // is shut — and that restart comes back with audio allowed by the kiosk flag.
  // Pinned by src/tvScreenWiring.pin.test.js.

  useEffect(() => {
    const check = () => {
      const nowMs    = serverNowMs();
      const liveKeys = new Set(allOrders.map(orderKey));
      for (const k of hiddenReadyRef.current)    if (!liveKeys.has(k)) hiddenReadyRef.current.delete(k);
      for (const k of hiddenOosRef.current)      if (!liveKeys.has(k)) hiddenOosRef.current.delete(k);
      for (const k of hiddenTomorrowRef.current) if (!liveKeys.has(k)) hiddenTomorrowRef.current.delete(k);

      let changed = false;
      allOrders.forEach(o => {
        const key = orderKey(o);
        // IN-STOCK READY → DISPLAY-ONLY hide after 8 min (NO RTDB write). The
        // order stays READY/live in /orders so a customer who's still in-store can
        // pay later: it is now ONLY a real POS sale that marks an order collected
        // (marathon-pos-app sell-by-order-number). This used to auto-flip
        // READY→COLLECTED on the timer, which retired the order while the customer
        // was still browsing — they'd then fail the POS lookup ("no live order").
        // The timer now just tidies the board; collection = a confirmed sale.
        if (o.status === STATUS.READY && !hiddenReadyRef.current.has(key)) {
          const ts = o.readyAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            hiddenReadyRef.current.add(key);
            changed = true;
          }
        }
        // OUT-OF-STOCK → display-only hide from the customer TV after 8 min (NO RTDB
        // write; the order stays OOS in /orders as unfulfilled-demand data).
        if (o.status === STATUS.OUT_OF_STOCK && !hiddenOosRef.current.has(key)) {
          const ts = o.outOfStockAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_EXPIRY_MS) {
            hiddenOosRef.current.add(key);
            changed = true;
          }
        }
        // Hide COMING_TOMORROW after 15 min (display-only)
        if (o.status === STATUS.COMING_TOMORROW && !hiddenTomorrowRef.current.has(key)) {
          const ts = o.comingTomorrowAt || o.updatedAt;
          if (ts && nowMs - new Date(ts).getTime() >= TV_TOMORROW_HIDE_MS) {
            hiddenTomorrowRef.current.add(key);
            changed = true;
          }
        }
      });
      if (changed) setTick(n => n + 1);
    };
    check();
    const id = setInterval(check, TV_EXPIRY_CHECK_MS);
    return () => clearInterval(id);
  }, [allOrders]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filteredOrders = useMemo(
    () => allOrders.filter(o =>
      (o.status !== STATUS.COMING_TOMORROW || !hiddenTomorrowRef.current.has(orderKey(o))) &&
      (o.status !== STATUS.OUT_OF_STOCK    || !hiddenOosRef.current.has(orderKey(o))) &&
      (o.status !== STATUS.READY           || !hiddenReadyRef.current.has(orderKey(o)))
    ),
    [allOrders, tick]
  );

  return (
    <>
      <TvDisplayMockup orders={filteredOrders} specials={specials} onExit={onExit} feed={boardFeed} division={boardDivision} />
      {/* Corner hint, ONLY when the browser really blocked audio and never on a
          ?kiosk=1 launch. Any touch anywhere re-arms (tvVoiceKeeper); the hint
          dismisses itself after a minute. There is no mute toggle. */}
      {showHint && (
        <button
          type="button"
          // pointerdown, not click: the keeper's capture listener arms audio on
          // this same pointerdown and the hint unmounts before a click lands.
          onPointerDown={enableVoice}
          aria-label="Enable pickup announcements"
          style={{
            position: "fixed", right: 14, bottom:"calc(14px + env(safe-area-inset-bottom, 0px))", zIndex: 400,
            display: "flex", alignItems: "center", gap: 6,
            background: "rgba(40,36,32,.62)", color: "rgba(247,243,238,.85)", border: "1px solid rgba(255,244,230,.2)", borderRadius: 999,
            padding: "6px 12px", fontSize: 11.5, fontWeight: 600, letterSpacing: 0.2, cursor: "pointer",
            fontFamily: FONT, backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
          }}
        >
          🔇 Touch the screen to turn on pickup voice
        </button>
      )}
    </>
  );
}

// ─── TV ONLY SHELL ────────────────────────────────────────────────────────────
// Mounted by AuthGate when hash === "#tv". Pulls orders via the anonymous
// auth that AuthGate kicks off; renders the bare TV display with no admin
// chrome, no role selector, no login screen.
function TvOnlyShell() {
  const orders = useTvOrders(); // key-range scoped — see useTvOrders
  // Hidden top-right double-tap leaves the #tv kiosk URL → back to the normal app.
  return <TvWithAutoCollect orders={orders} section={2} onExit={() => { window.location.hash = ""; }} />;
}

// The same shell for a Section 1 kiosk (?section=1#tv): its own stores' orders.
function SectionTvShell({ section }) {
  const orders = useSectionTvOrders(section);
  return <TvWithAutoCollect orders={orders} section={section} onExit={() => { window.location.hash = ""; }} />;
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
// Default export wraps AppInner in AuthGate. The renderTv callback returns
// the TV-only shell so it never mounts on non-TV routes. Privacy page is
// the only path that bypasses both AuthGate and the rest of the shell.
export default function App() {
  if (typeof window !== "undefined" && window.location.pathname === "/privacy") {
    return <PrivacyPage />;
  }
  return (
    <>
      {/* Deploy pickup for long-lived warehouse/TV tabs — banner + idle
          auto-reload (src/update/updateChecker.js). Outside AuthGate so the
          TV shell (which never navigates or re-auths) updates itself too. */}
      <UpdateBanner />
      {/* The offline mirror's status dot. Renders nothing at all unless this
          device is running the mirror, so it costs nothing everywhere else.
          Fixed rather than in a header because this app has several shells
          (warehouse, assistant, TV) and the one question it answers — "is what
          I am looking at current?" — is the same in all of them. */}
      <div style={{ position: "fixed", right: 10, top: 8, zIndex: 900, display: "flex", alignItems: "center", gap: 6 }}>
        {/* "Updating…" while a saved or mirrored copy catches up after the
            app comes back (src/offline/resumeFreshness.js). */}
        <ResumeUpdatingMarker />
        <MirrorDot />
      </div>
      <AuthGate renderTv={() => (tvSectionFromSearch(window.location.search) === 1 ? <SectionTvShell section={1} /> : <TvOnlyShell />)}>
        <AppErrorBoundary>
          <AppInner />
          {/* "N photos uploading" — the Add Product photo queue (S25-FASTSAVE). */}
          <PhotoQueuePill />
          {/* S66: the refill pop-up for a sneaker this device just saved. */}
          <IntakeRefillSheet />
        </AppErrorBoundary>
      </AuthGate>
    </>
  );
}
